/* ===== 德惠实小 校园小地图 / 坐标大地图 =====
 * 仅第一人称漫游时在左上角显示圆形实时小地图；
 * 按 M（或 Esc 释放鼠标后点击小地图）展开整个校园大地图：
 *   - X / Z 平面坐标网格（与 Three 世界坐标一致，Z 轴向屏幕下方）
 *   - 玩家实时位置与朝向
 *   - 鼠标移动读数、点击复制该点 (x, z)，便于按坐标精准放置物件
 * 底图由主场景 Mesh 的俯视投影一次性生成，不依赖外部图片。
 */
(function () {
  'use strict';
  if (window.__dhMinimap) return;
  window.__dhMinimap = { open: function () {}, close: function () {} };

  // 可走区域约 x[-97,97] z[-115,99]，这里略外扩；实际大平面会自动并入范围
  var B = { minX: -108, maxX: 108, minZ: -124, maxZ: 106 };
  var MINI_VIEW = 82;      // 小地图可见世界直径（米）
  var GRID_MAJOR = 10;     // 主网格 10m
  var GRID_MINOR = 5;      // 次网格 5m
  var MAX_BASE = 1600;     // 离屏底图长边像素

  var C = null;
  var baseCanvas = document.createElement('canvas');
  var baseCtx = baseCanvas.getContext('2d');
  var baseBuilt = false, baseBuilding = false, baseS = 1;

  var miniWrap, miniCanvas, miniCtx;
  var bigMask, bigCanvas, bigCtx, coordEl, playerEl, toastEl;
  var isOpen = false;

  var player = { x: 0, z: 0, yaw: 0 };
  var hover = null;          // {x,z,sx,sy}
  var marker = null;         // {x,z,t}
  var view = { cx: 0, cz: 0, m0: 1, zoom: 1 };
  var drag = null;

  var _dir = null;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function ensureCampus() {
    if (C) return true;
    C = window.__campus;
    if (!C || !C.scene || !C.camera) { C = null; return false; }
    _dir = new C.camera.position.constructor();
    return true;
  }

  /* ---------- 底图：场景俯视投影 ---------- */
  function buildBase() {
    if (baseBuilt || baseBuilding) return;
    baseBuilding = true;
    try {
      var scene = C.scene;
      scene.updateMatrixWorld(true);
      var V3 = C.camera.position.constructor;
      var boxes = [];
      var union = { minX: B.minX, maxX: B.maxX, minZ: B.minZ, maxZ: B.maxZ };

      scene.traverse(function (o) {
        if (!o.isMesh) return;
        if (o.isInstancedMesh || o.isPoints || o.isLineSegments || o.isLine) return;
        // 跳过扇子舞等动态注入组
        var p = o;
        while (p) {
          if (p.name && typeof p.name === 'string' && p.name.indexOf('dh-') === 0) return;
          p = p.parent;
        }
        var g = o.geometry;
        if (!g) return;
        if (!g.boundingBox) { try { g.computeBoundingBox(); } catch (e) { return; } }
        var bb = g.boundingBox;
        if (!bb) return;

        var mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
        var mny = Infinity, mxy = -Infinity;
        var v = new V3();
        for (var ix = 0; ix < 2; ix++) for (var iy = 0; iy < 2; iy++) for (var iz = 0; iz < 2; iz++) {
          v.set(ix ? bb.max.x : bb.min.x, iy ? bb.max.y : bb.min.y, iz ? bb.max.z : bb.min.z);
          v.applyMatrix4(o.matrixWorld);
          if (v.x < mnx) mnx = v.x; if (v.x > mxx) mxx = v.x;
          if (v.y < mny) mny = v.y; if (v.y > mxy) mxy = v.y;
          if (v.z < mnz) mnz = v.z; if (v.z > mxz) mxz = v.z;
        }
        var sx = mxx - mnx, sy = mxy - mny, sz = mxz - mnz;
        var cx = (mnx + mxx) / 2, cy = (mny + mxy) / 2;
        if (sy > 45 || cy > 32) return;            // 天空球 / 高空物
        var area = sx * sz;
        if (area < 18 || Math.max(sx, sz) < 2.5) return; // 树、人、小道具
        var mat = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!mat || !mat.color) return;
        if (mat.transparent && typeof mat.opacity === 'number' && mat.opacity < 0.3) return;

        var color = '#' + mat.color.getHexString();
        boxes.push({ x0: mnx, x1: mxx, z0: mnz, z1: mxz, top: mxy, h: sy, color: color });

        // 只用不太大的实体扩展范围，避免超远底板把校园缩成一团
        if (area < 14400 && sy < 30) {
          if (mnx < union.minX) union.minX = mnx;
          if (mxx > union.maxX) union.maxX = mxx;
          if (mnz < union.minZ) union.minZ = mnz;
          if (mxz > union.maxZ) union.maxZ = mxz;
        }
      });

      var pad = 8;
      B.minX = clamp(union.minX - pad, -180, 180);
      B.maxX = clamp(union.maxX + pad, -180, 180);
      B.minZ = clamp(union.minZ - pad, -180, 180);
      B.maxZ = clamp(union.maxZ + pad, -180, 180);
      var DX = B.maxX - B.minX, DZ = B.maxZ - B.minZ;

      baseS = Math.min(MAX_BASE / DX, MAX_BASE / DZ);
      baseCanvas.width = Math.max(2, Math.round(DX * baseS));
      baseCanvas.height = Math.max(2, Math.round(DZ * baseS));
      var w = baseCanvas.width, h = baseCanvas.height;

      baseCtx.fillStyle = '#dfe9d6';
      baseCtx.fillRect(0, 0, w, h);

      // 顶面低的先画，建筑/高台后画覆盖地面
      boxes.sort(function (a, b) { return a.top - b.top; });
      boxes.forEach(function (b) {
        var x = (b.x0 - B.minX) * baseS;
        var y = (b.z0 - B.minZ) * baseS;
        var rw = (b.x1 - b.x0) * baseS;
        var rh = (b.z1 - b.z0) * baseS;
        baseCtx.fillStyle = b.color;
        baseCtx.fillRect(x, y, rw, rh);
        if (b.h > 2.5) {
          baseCtx.strokeStyle = 'rgba(40,46,52,.28)';
          baseCtx.lineWidth = 1;
          baseCtx.strokeRect(x + .5, y + .5, Math.max(1, rw - 1), Math.max(1, rh - 1));
        }
      });

      baseBuilt = true;
      // 大地图若已打开，立即按新范围适配
      if (isOpen) fitBig();
    } catch (e) {
      console.warn('[minimap] 底图生成失败', e);
    } finally {
      baseBuilding = false;
    }
  }

  /* ---------- 玩家状态 ---------- */
  function updatePlayer() {
    var cam = C.camera;
    player.x = cam.position.x;
    player.z = cam.position.z;
    cam.getWorldDirection(_dir);
    player.yaw = Math.atan2(_dir.x, -_dir.z); // 屏幕朝上 = 世界 -Z
  }

  function drawGrid(ctx, x0, z0, x1, z1, step, color, lw, X, Y) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    var sx = Math.ceil(x0 / step) * step;
    for (var x = sx; x <= x1; x += step) {
      ctx.moveTo(X(x), Y(z0)); ctx.lineTo(X(x), Y(z1));
    }
    var sz = Math.ceil(z0 / step) * step;
    for (var z = sz; z <= z1; z += step) {
      ctx.moveTo(X(x0), Y(z)); ctx.lineTo(X(x1), Y(z));
    }
    ctx.stroke();
  }

  function drawArrow(ctx, x, y, yaw, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(yaw);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * .72, size * .82);
    ctx.lineTo(0, size * .46);
    ctx.lineTo(-size * .72, size * .82);
    ctx.closePath();
    ctx.fillStyle = '#e0533d';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, size * .16);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- 小地图 ---------- */
  var MINI_PX = 168;
  function drawMini() {
    if (!miniCtx) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (miniCanvas.width !== MINI_PX * dpr) {
      miniCanvas.width = MINI_PX * dpr;
      miniCanvas.height = MINI_PX * dpr;
    }
    var ctx = miniCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MINI_PX, MINI_PX);

    var m = MINI_PX / MINI_VIEW;
    var X = function (x) { return MINI_PX / 2 + (x - player.x) * m; };
    var Y = function (z) { return MINI_PX / 2 + (z - player.z) * m; };

    ctx.save();
    ctx.beginPath();
    ctx.arc(MINI_PX / 2, MINI_PX / 2, MINI_PX / 2 - 1, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#dfe9d6';
    ctx.fillRect(0, 0, MINI_PX, MINI_PX);

    if (baseBuilt) {
      ctx.drawImage(baseCanvas, X(B.minX), Y(B.minZ), (B.maxX - B.minX) * m, (B.maxZ - B.minZ) * m);
    }

    var h = MINI_VIEW / 2;
    drawGrid(ctx, player.x - h, player.z - h, player.x + h, player.z + h, GRID_MAJOR,
      'rgba(70,90,80,.18)', 1 / m, X, Y);

    // 范围边框
    ctx.strokeStyle = 'rgba(60,70,60,.35)';
    ctx.lineWidth = 2 / m;
    ctx.strokeRect(X(B.minX), Y(B.minZ), (B.maxX - B.minX) * m, (B.maxZ - B.minZ) * m);

    drawArrow(ctx, MINI_PX / 2, MINI_PX / 2, player.yaw, 3.1);
    ctx.restore();
  }

  /* ---------- 大地图 ---------- */
  function bigSize() {
    var r = bigCanvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(50, r.width), h = Math.max(50, r.height);
    if (bigCanvas.width !== Math.round(w * dpr) || bigCanvas.height !== Math.round(h * dpr)) {
      bigCanvas.width = Math.round(w * dpr);
      bigCanvas.height = Math.round(h * dpr);
    }
    return { w: w, h: h, dpr: dpr };
  }

  function fitBig() {
    var s = bigSize();
    view.m0 = Math.min((s.w - 56) / (B.maxX - B.minX), (s.h - 56) / (B.maxZ - B.minZ));
    view.zoom = 1;
    view.cx = (B.minX + B.maxX) / 2;
    view.cz = (B.minZ + B.maxZ) / 2;
  }

  function bigM() { return view.m0 * view.zoom; }
  function bx(x, w, m) { return w / 2 + (x - view.cx) * m; }
  function by(z, h, m) { return h / 2 + (z - view.cz) * m; }
  function sxToWorld(mx, w, m) { return view.cx + (mx - w / 2) / m; }
  function syToWorld(my, h, m) { return view.cz + (my - h / 2) / m; }

  function drawBig() {
    if (!bigCtx) return;
    var s = bigSize(), w = s.w, h = s.h, dpr = s.dpr, m = bigM();
    var ctx = bigCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#e7eedd';
    ctx.fillRect(0, 0, w, h);

    var X = function (x) { return bx(x, w, m); };
    var Y = function (z) { return by(z, h, m); };

    if (baseBuilt) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(baseCanvas, X(B.minX), Y(B.minZ), (B.maxX - B.minX) * m, (B.maxZ - B.minZ) * m);
    }

    var x0 = sxToWorld(0, w, m), x1 = sxToWorld(w, w, m);
    var z0 = syToWorld(0, h, m), z1 = syToWorld(h, h, m);

    drawGrid(ctx, x0, z0, x1, z1, GRID_MINOR, 'rgba(80,100,90,.10)', 1, X, Y);
    drawGrid(ctx, x0, z0, x1, z1, GRID_MAJOR, 'rgba(70,90,80,.28)', 1.4, X, Y);

    // 坐标数字标签（屏幕空间）
    ctx.fillStyle = 'rgba(50,60,55,.72)';
    ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
    ctx.textBaseline = 'top';
    var lx0 = Math.ceil(x0 / GRID_MAJOR) * GRID_MAJOR;
    for (var x = lx0; x <= x1; x += GRID_MAJOR) {
      var px = X(x);
      if (px > 24 && px < w - 30) ctx.fillText(String(x), px + 3, 4);
    }
    var lz0 = Math.ceil(z0 / GRID_MAJOR) * GRID_MAJOR;
    for (var z = lz0; z <= z1; z += GRID_MAJOR) {
      var py = Y(z);
      if (py > 18 && py < h - 16) ctx.fillText(String(z), 4, py + 3);
    }

    // 边界
    ctx.strokeStyle = 'rgba(50,60,55,.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(X(B.minX), Y(B.minZ), (B.maxX - B.minX) * m, (B.maxZ - B.minZ) * m);

    // 点击标记
    if (marker) {
      var age = (Date.now() - marker.t) / 1000;
      var mx = X(marker.x), my = Y(marker.z);
      var rr = 8 + (age % 1.2) * 16;
      ctx.strokeStyle = 'rgba(224,83,61,' + clamp(1 - (age % 1.2) / 1.2, .1, .9) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(mx, my, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#e0533d';
      ctx.beginPath(); ctx.arc(mx, my, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7a2a1d';
      ctx.font = 'bold 12px ui-monospace, Menlo, Consolas, monospace';
      ctx.textBaseline = 'bottom';
      ctx.fillText(marker.x.toFixed(1) + ', ' + marker.z.toFixed(1), mx + 8, my - 6);
    }

    // 鼠标十字
    if (hover) {
      ctx.strokeStyle = 'rgba(30,40,40,.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(hover.sx, 0); ctx.lineTo(hover.sx, h);
      ctx.moveTo(0, hover.sy); ctx.lineTo(w, hover.sy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(20,28,28,.85)';
      ctx.font = '12px ui-monospace, Menlo, Consolas, monospace';
      ctx.textBaseline = 'top';
      var label = 'X ' + hover.x.toFixed(1) + '   Z ' + hover.z.toFixed(1);
      var tw = ctx.measureText(label).width + 14;
      var lx = clamp(hover.sx + 12, 6, w - tw - 6);
      var ly = clamp(hover.sy + 12, 6, h - 26);
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.fillRect(lx, ly, tw, 22);
      ctx.strokeStyle = 'rgba(0,0,0,.12)';
      ctx.strokeRect(lx + .5, ly + .5, tw - 1, 21);
      ctx.fillStyle = '#22302c';
      ctx.fillText(label, lx + 7, ly + 5);
    }

    // 玩家点（屏幕恒定大小）
    drawArrow(ctx, X(player.x), Y(player.z), player.yaw, 11);

    if (playerEl) {
      playerEl.textContent = '玩家 X ' + player.x.toFixed(1) + ' / Z ' + player.z.toFixed(1);
    }
    if (coordEl && !hover) coordEl.textContent = '移动鼠标查看坐标，点击地图复制 (X, Z)';
  }

  function copyCoord(x, z) {
    var txt = '(' + x.toFixed(1) + ', ' + z.toFixed(1) + ')';
    var done = function () { showToast('已复制坐标 ' + txt); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(function () { fallbackCopy(txt); done(); });
    } else { fallbackCopy(txt); done(); }
  }
  function fallbackCopy(txt) {
    try {
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) {}
  }
  var toastTimer = null;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1800);
  }

  /* ---------- 开关 ---------- */
  function openBig() {
    if (isOpen) return;
    if (window.__dhFanDance && window.__dhFanDance.active) return;
    isOpen = true;
    document.body.classList.add('dh-map-open');
    if (document.pointerLockElement && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (e) {}
    }
    if (!baseBuilt && !baseBuilding) buildBase();
    requestAnimationFrame(function () { fitBig(); });
    setTimeout(fitBig, 140); // 面板布局完成后再适配一次，避免首帧尺寸为 0
  }
  function closeBig() {
    if (!isOpen) return;
    isOpen = false;
    hover = null; drag = null;
    document.body.classList.remove('dh-map-open');
  }

  /* ---------- DOM / 事件 ---------- */
  function injectCSS() {
    var css = '' +
      'body.walking #info{display:none!important}' +
      '#dhMiniWrap{position:fixed;top:18px;left:18px;z-index:30;width:168px;user-select:none;' +
      'display:none;cursor:pointer;font-family:inherit}' +
      'body.walking #dhMiniWrap{display:block}' +
      '#dhMiniCanvas{width:168px;height:168px;border-radius:50%;display:block;' +
      'border:2px solid rgba(255,255,255,.9);box-shadow:0 10px 30px rgba(20,30,40,.35);background:#dfe9d6}' +
      '.dh-mini-cap{margin:6px auto 0;width:max-content;max-width:100%;box-sizing:border-box;' +
      'background:rgba(30,24,28,.62);color:#ffe9c9;font-size:11px;letter-spacing:.5px;' +
      'padding:4px 10px;border-radius:999px;backdrop-filter:blur(10px);white-space:nowrap}' +
      '#dhBigMap{position:fixed;inset:0;z-index:1000;display:none;align-items:center;justify-content:center;' +
      'background:rgba(16,22,28,.58);backdrop-filter:blur(6px);font-family:inherit}' +
      'body.dh-map-open #dhBigMap{display:flex}' +
      'body.dh-map-open #pauseMask{display:none!important}' +
      '.dh-map-panel{width:min(94vw,1060px);height:min(90vh,840px);background:#f4f1e8;border:1px solid rgba(0,0,0,.08);' +
      'border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.45);display:flex;flex-direction:column;overflow:hidden}' +
      '.dh-map-head{display:flex;align-items:center;gap:14px;padding:13px 18px;border-bottom:1px solid rgba(0,0,0,.08);' +
      'background:linear-gradient(135deg,#fff8ec,#f0e7d6)}' +
      '.dh-map-head b{font-size:15px;color:#3a2c22;white-space:nowrap}' +
      '#dhMapCoord{flex:1;font-size:12px;color:#6b5d4f;font-family:ui-monospace,Menlo,Consolas,monospace;' +
      'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '#dhPlayerCoord{font-size:12px;color:#9a5a2c;font-family:ui-monospace,Menlo,Consolas,monospace;white-space:nowrap}' +
      '#dhMapClose{appearance:none;border:1px solid rgba(120,80,50,.35);background:#e0694f;color:#fff;' +
      'font-weight:700;font-size:13px;padding:8px 14px;border-radius:10px;cursor:pointer;font-family:inherit}' +
      '#dhBigCanvas{flex:1;width:100%;display:block;cursor:crosshair;touch-action:none}' +
      '.dh-map-foot{padding:9px 18px;font-size:11.5px;color:#8a7c6d;border-top:1px solid rgba(0,0,0,.07);background:#faf6ee}' +
      '#dhToast{position:fixed;left:50%;bottom:34px;transform:translateX(-50%) translateY(12px);z-index:1100;' +
      'background:rgba(28,22,18,.92);color:#ffe6bd;padding:10px 18px;border-radius:12px;font-size:13px;' +
      'opacity:0;pointer-events:none;transition:.22s;box-shadow:0 12px 30px rgba(0,0,0,.4);font-family:ui-monospace,Menlo,Consolas,monospace}' +
      '#dhToast.show{opacity:1;transform:translateX(-50%) translateY(0)}';
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
  }

  function buildDOM() {
    injectCSS();

    miniWrap = document.createElement('div');
    miniWrap.id = 'dhMiniWrap';
    miniWrap.title = '点击展开校园大地图（或按 M）';
    miniCanvas = document.createElement('canvas');
    miniCtx = miniCanvas.getContext('2d');
    var cap = document.createElement('div');
    cap.className = 'dh-mini-cap';
    cap.textContent = '🗺 校园地图 · M';
    miniWrap.appendChild(miniCanvas);
    miniWrap.appendChild(cap);
    document.body.appendChild(miniWrap);
    miniWrap.addEventListener('click', function () {
      if (!document.pointerLockElement) openBig();
    });

    bigMask = document.createElement('div');
    bigMask.id = 'dhBigMap';
    bigMask.innerHTML =
      '<div class="dh-map-panel">' +
        '<div class="dh-map-head">' +
          '<b>🗺 校园平面图</b>' +
          '<span id="dhMapCoord">移动鼠标查看坐标，点击复制 (X, Z)</span>' +
          '<span id="dhPlayerCoord"></span>' +
          '<button id="dhMapClose">关闭 (M)</button>' +
        '</div>' +
        '<canvas id="dhBigCanvas"></canvas>' +
        '<div class="dh-map-foot">滚轮缩放 · 拖拽平移 · 单击复制该点 X/Z 坐标 · 按 M 或 Esc 关闭</div>' +
      '</div>';
    document.body.appendChild(bigMask);
    bigCanvas = bigMask.querySelector('#dhBigCanvas');
    bigCtx = bigCanvas.getContext('2d');
    coordEl = bigMask.querySelector('#dhMapCoord');
    playerEl = bigMask.querySelector('#dhPlayerCoord');
    bigMask.querySelector('#dhMapClose').addEventListener('click', closeBig);
    bigMask.addEventListener('click', function (e) { if (e.target === bigMask) closeBig(); });

    toastEl = document.createElement('div');
    toastEl.id = 'dhToast';
    document.body.appendChild(toastEl);

    // 大地图指针交互
    function rect() { return bigCanvas.getBoundingClientRect(); }
    bigCanvas.addEventListener('pointerdown', function (e) {
      var r = rect();
      drag = { x: e.clientX - r.left, y: e.clientY - r.top, cx: view.cx, cz: view.cz, moved: false, id: e.pointerId };
      try { bigCanvas.setPointerCapture(e.pointerId); } catch (err) {}
    });
    bigCanvas.addEventListener('pointermove', function (e) {
      var r = rect(), mx = e.clientX - r.left, my = e.clientY - r.top, m = bigM();
      hover = { sx: mx, sy: my, x: sxToWorld(mx, r.width, m), z: syToWorld(my, r.height, m) };
      if (drag && e.pointerId === drag.id) {
        var dx = mx - drag.x, dy = my - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
        if (drag.moved) {
          view.cx = drag.cx - dx / m;
          view.cz = drag.cz - dy / m;
        }
      }
    });
    function endDrag(e) {
      if (!drag) return;
      var wasClick = !drag.moved;
      var r = rect(), mx = e.clientX - r.left, my = e.clientY - r.top, m = bigM();
      drag = null;
      if (wasClick && mx >= 0 && my >= 0 && mx <= r.width && my <= r.height) {
        var wx = sxToWorld(mx, r.width, m), wz = syToWorld(my, r.height, m);
        marker = { x: wx, z: wz, t: Date.now() };
        copyCoord(wx, wz);
      }
    }
    bigCanvas.addEventListener('pointerup', endDrag);
    bigCanvas.addEventListener('pointercancel', function () { drag = null; });
    bigCanvas.addEventListener('pointerleave', function () { if (!drag) hover = null; });
    bigCanvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = rect(), mx = e.clientX - r.left, my = e.clientY - r.top, m0 = bigM();
      var before = { x: sxToWorld(mx, r.width, m0), z: syToWorld(my, r.height, m0) };
      var factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
      view.zoom = clamp(view.zoom * factor, 0.6, 9);
      var m = bigM();
      view.cx = before.x - (mx - r.width / 2) / m;
      view.cz = before.z - (my - r.height / 2) / m;
    }, { passive: false });

    window.addEventListener('resize', function () { if (isOpen) fitBig(); });

    // M 开关；Esc 关闭
    window.addEventListener('keydown', function (e) {
      if (e.code === 'KeyM' && document.body.classList.contains('walking')) {
        if (window.__dhFanDance && window.__dhFanDance.active) return;
        e.preventDefault(); e.stopPropagation();
        if (isOpen) closeBig(); else openBig();
      } else if (e.code === 'Escape' && isOpen) {
        e.preventDefault();
        closeBig();
      }
    }, true);

    window.__dhMinimap = { open: openBig, close: closeBig, rebuild: function () { baseBuilt = false; buildBase(); } };
  }

  /* ---------- 主循环 ---------- */
  var baseScheduled = false;
  function loop() {
    requestAnimationFrame(loop);
    if (!ensureCampus()) return;
    var walking = document.body.classList.contains('walking');
    if (walking) {
      updatePlayer();
      drawMini();
      if (!baseBuilt && !baseBuilding && !baseScheduled) {
        baseScheduled = true;
        setTimeout(function () { baseScheduled = false; buildBase(); }, 700);
      }
    }
    if (isOpen) {
      if (!walking) updatePlayer();
      drawBig();
    }
  }

  function boot() {
    if (!ensureCampus()) return false;
    buildDOM();
    loop();
    return true;
  }
  if (!boot()) {
    var n = 0;
    var t = setInterval(function () {
      if (boot() || ++n > 100) clearInterval(t);
    }, 200);
  }
})();
