/* ===== 西南角厕所 toilet.js（单层黄色横条平房） =====
 * 参考边 A(-86.4,-78.5) → B(-54.7,-104.5)：东偏北，约 39°。
 * 初版长轴平行该边，用户反馈方向反了，要求楼体逆时针转 90°；
 * 最终角 = 39.36° + 90° = 129.36°，长立面（长窗面）朝东北。
 * 样式参考用户照片：姜黄横向压型壁板、白色长排窗框、浅灰平屋顶压顶、
 *   红褐勒脚、白色落水管、墙根红褐花池。
 * 西北端(本地 +X)为男女入口；东南端(本地 -X)保留一扇出口门，另一扇出口门按标注
 * 移至相邻长立面最靠东南端的第一窗位；其余长窗连续。
 * 按用户要求：取消楼周白色铺装、与校园地面共用；整体北移靠近后二楼；
 * 移除与楼体穿模的松树（按树干定位整组隐藏，含冠幅判定），并移除厕所与后二楼之间
 * z≈-108、x=-70/-57/-44 的三棵松树。
 * 仅依赖 window.__campus，借用场景已有 Three 构造器，不使用全局 THREE。
 * 碰撞：第一人称漫游时把相机推出建筑 AABB（与体育馆同一做法）。
 */
(function () {
  'use strict';
  if (window.__dhToiletLoaded) return;
  window.__dhToiletLoaded = true;

  // ---------- 布局参数（均可微调） ----------
  var X0 = -86.4, X1 = -54.7;
  var Z0 = -104.5, Z1 = -78.5;
  var CX = (X0 + X1) / 2;          // -70.55
  // 用户要求整体往北（-Z）挪一些，靠近后二楼；-6 后楼体最北约 z=-110.6，仍在校园边界 -115 内。
  var MOVE_Z = -6.0;
  var CZ = (Z0 + Z1) / 2 + MOVE_Z; // -97.5
  var W = 27.0;                   // 沿走势方向的楼长
  var D = 8.4;                    // 进深
  var H = 3.9;                    // 檐口高
  var COLLIDE_PAD = 0.9;          // 碰撞外扩（含勒脚/花池/散水）
  var MOVED_EXIT_X = -11.4;       // 东南出口门迁入长立面后对应的原第一窗位
  var SIDE_DOOR_HALF = 1.55;      // 侧门台阶的碰撞放行半宽
  var SIDE_STEP_PAD = 1.9;        // 侧门台阶外缘外扩
  // 参考边 A→B 的方位角；Three 绕 Y 旋转 θ 会把本地 +X 映到 (cosθ, -sinθ)。
  // 用户反馈初版长轴方向反了，要求楼体在俯视地图上逆时针转 90°（θ + π/2）。
  var DX = X1 - X0, DZ = Z1 - Z0;
  var EDGE_ANGLE = Math.atan2(-DZ, DX);
  var THETA = EDGE_ANGLE + Math.PI / 2;
  var COS_T = Math.cos(THETA), SIN_T = Math.sin(THETA);
  var ROT_Y = THETA;

  function boot() {
    var C = window.__campus;
    if (!C || !C.scene || !C.camera) return false;
    var scene = C.scene;

    var T = {};
    var refMap = null;
    scene.traverse(function (o) {
      if (o.isMesh) {
        if (!T.Mesh) T.Mesh = o.constructor;
        if (o.geometry && o.geometry.type && !T[o.geometry.type]) T[o.geometry.type] = o.geometry.constructor;
        var ms = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        ms.forEach(function (m) {
          if (!m) return;
          if (m.type && !T[m.type]) T[m.type] = m.constructor;
          if (m.map && !refMap) refMap = m.map;
        });
      }
      if (o.isGroup && !T.Group) T.Group = o.constructor;
    });
    if (!T.Mesh || !T.BoxGeometry || !T.PlaneGeometry || !T.MeshStandardMaterial) return false;

    var TexCtor = (refMap && refMap.constructor) || T.CanvasTexture;
    var COLOR_SPACE = refMap ? refMap.colorSpace : '';
    var ANISO = 4;
    try { ANISO = C.renderer.capabilities.getMaxAnisotropy(); } catch (e) {}

    function std(color, o) {
      return new T.MeshStandardMaterial(Object.assign({ color: color, roughness: .86, metalness: 0 }, o || {}));
    }

    var group = new T.Group();
    group.name = 'dh-toilet';
    group.position.set(CX, 0, CZ);
    group.rotation.y = ROT_Y;
    scene.add(group);

    function box(w, h, d, mat, x, y, z, parent) {
      var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
      m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = true; m.receiveShadow = true;
      (parent || group).add(m);
      return m;
    }

    // ---------- 姜黄横向压型壁板 ----------
    function sidingTexture() {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 512;
      var g = cv.getContext('2d');
      g.fillStyle = '#c7954f';
      g.fillRect(0, 0, 512, 512);
      var rowH = 26;
      for (var y = 0; y < 512; y += rowH) {
        // 每块板轻微色差
        var shade = Math.random() * 14 - 7;
        g.fillStyle = shade > 0
          ? 'rgba(255,235,190,' + (shade / 120) + ')'
          : 'rgba(96,60,24,' + (-shade / 120) + ')';
        g.fillRect(0, y, 512, rowH);
        // 板缝：上暗下亮，形成压型层次
        g.fillStyle = 'rgba(84,54,22,.55)';
        g.fillRect(0, y, 512, 2);
        g.fillStyle = 'rgba(255,232,180,.35)';
        g.fillRect(0, y + 2, 512, 1);
        g.fillStyle = 'rgba(84,54,22,.18)';
        g.fillRect(0, y + rowH - 2, 512, 1);
      }
      // 竖向板缝（较长间距）
      for (var x = 0; x < 512; x += 128) {
        g.fillStyle = 'rgba(90,60,26,.28)';
        g.fillRect(x, 0, 2, 512);
        g.fillStyle = 'rgba(255,235,190,.22)';
        g.fillRect(x + 2, 0, 1, 512);
      }
      // 细微颗粒
      for (var i = 0; i < 1600; i++) {
        g.fillStyle = Math.random() > .5 ? 'rgba(255,240,210,.05)' : 'rgba(70,44,18,.05)';
        g.fillRect(Math.random() * 512, Math.random() * 512, 1.5, 1.5);
      }
      var tex = new TexCtor(cv);
      tex.wrapS = tex.wrapT = 1000;
      tex.anisotropy = ANISO;
      if (COLOR_SPACE) tex.colorSpace = COLOR_SPACE;
      return tex;
    }
    var baseSiding = sidingTexture();
    function sidingMat(rx, ry) {
      var tex = baseSiding.clone();
      tex.needsUpdate = true;
      tex.wrapS = tex.wrapT = 1000;
      tex.repeat.set(rx, ry);
      tex.anisotropy = ANISO;
      if (COLOR_SPACE) tex.colorSpace = COLOR_SPACE;
      return new T.MeshStandardMaterial({ map: tex, roughness: .9, metalness: 0 });
    }

    var matCore = std('#c7954f');
    var matPlinth = std('#7a4a3c', { roughness: .95 });     // 红褐勒脚
    var matRoof = std('#cfd2cd', { roughness: .95 });       // 浅灰屋面
    var matCap = std('#e7e9e4', { roughness: .7 });         // 浅色压顶
    var matFrame = std('#f2f6f5', { roughness: .45, metalness: .05 });
    var matHole = std('#4c443c', { roughness: .9 });
    var matGlass = new T.MeshStandardMaterial({
      color: '#5d7e8c', roughness: .18, metalness: .12,
      emissive: '#17323e', emissiveIntensity: .45
    });
    var matDoor = std('#3a4a52', { roughness: .4, metalness: .12 });
    var matDoorW = std('#5a3a44', { roughness: .45, metalness: .08 });
    var matPipe = std('#eef1ee', { roughness: .5, metalness: .1 });
    var matPave = std('#b9b6ad', { roughness: .96 });
    var matPlanter = std('#8a4638', { roughness: .9 });
    var matSoil = std('#3a2c20', { roughness: 1 });
    var matShrub = std('#4f7a3a', { roughness: .9 });
    var matSnow = new T.MeshStandardMaterial({ color: '#f4f8ff', roughness: .96, transparent: true, opacity: 0 });
    var snowCaps = [];
    function cap(w, h, d, x, y, z, parent) {
      var m = box(w, h, d, matSnow, x, y, z, parent);
      m.castShadow = false;
      snowCaps.push(m);
      return m;
    }

    // ---------- 周边地坪 ----------
    // 按用户要求取消楼周白色铺装广场，直接与校园地面共用；
    // 仅保留两端入口的小台阶（matPave）与红褐散水勒脚。

    // ---------- 主体 / 勒脚 / 屋面 ----------
    box(W + 1.2, .24, D + 1.2, matPlinth, 0, .12, 0);           // 散水基座
    box(W, H, D, matCore, 0, H / 2, 0);                          // 主体
    box(W + .12, .62, D + .12, matPlinth, 0, .31, 0);            // 红褐勒脚

    function addFacade(w, h, rx, ry, x, y, z, rotY) {
      var p = new T.Mesh(new T.PlaneGeometry(w, h), sidingMat(rx, ry));
      p.position.set(x, y, z);
      p.rotation.y = rotY || 0;
      p.receiveShadow = true;
      group.add(p);
      return p;
    }
    addFacade(W, H, W / 3.2, H / 3.2, 0, H / 2, D / 2 + .02, 0);
    addFacade(W, H, W / 3.2, H / 3.2, 0, H / 2, -D / 2 - .02, Math.PI);
    addFacade(D, H, D / 3.2, H / 3.2, W / 2 + .02, H / 2, 0, Math.PI / 2);
    addFacade(D, H, D / 3.2, H / 3.2, -W / 2 - .02, H / 2, 0, -Math.PI / 2);

    // 平屋面 + 女儿墙 + 浅色压顶
    box(W - .4, .16, D - .4, matRoof, 0, H + .04, 0);
    var PAR = .46;
    box(W + .2, PAR, .24, matCore, 0, H + PAR / 2, D / 2 - .02);
    box(W + .2, PAR, .24, matCore, 0, H + PAR / 2, -D / 2 + .02);
    box(.24, PAR, D + .2, matCore, W / 2 - .02, H + PAR / 2, 0);
    box(.24, PAR, D + .2, matCore, -W / 2 + .02, H + PAR / 2, 0);
    box(W + .55, .16, .42, matCap, 0, H + PAR + .08, D / 2 - .02);
    box(W + .55, .16, .42, matCap, 0, H + PAR + .08, -D / 2 + .02);
    box(.42, .16, D + .55, matCap, W / 2 - .02, H + PAR + .08, 0);
    box(.42, .16, D + .55, matCap, -W / 2 - .02, H + PAR + .08, 0);
    // 雪盖
    cap(W - .8, .12, D - .8, 0, H + .18, 0);
    var CY = H + PAR + .2;
    cap(W + .4, .08, .34, 0, CY, D / 2 - .02);
    cap(W + .4, .08, .34, 0, CY, -D / 2 + .02);
    cap(.34, .08, D + .4, W / 2 - .02, CY, 0);
    cap(.34, .08, D + .4, -W / 2 - .02, CY, 0);

    // ---------- 窗（白框多格长窗） ----------
    function makeWindow(w, h, cols) {
      var g = new T.Group();
      function b(w0, h0, d0, mat, x, y, z) {
        var m = new T.Mesh(new T.BoxGeometry(w0, h0, d0), mat);
        m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
      }
      b(w + .16, h + .16, .08, matHole, 0, 0, -.02);
      b(w, h, .05, matGlass, 0, 0, .03);
      var t = .08;
      b(w + .18, t, .12, matFrame, 0, h / 2 + .04, .06);
      b(w + .18, t, .12, matFrame, 0, -h / 2 - .04, .06);
      b(t, h + .18, .12, matFrame, -w / 2 - .04, 0, .06);
      b(t, h + .18, .12, matFrame, w / 2 + .04, 0, .06);
      cols = cols || 3;
      for (var i = 1; i < cols; i++) {
        var lx = -w / 2 + (w * i) / cols;
        b(.055, h, .1, matFrame, lx, 0, .07);
      }
      b(w, .05, .1, matFrame, 0, 0, .07);
      b(w + .28, .08, .2, matFrame, 0, -h / 2 - .12, .08); // 窗台
      return g;
    }
    function placeWindow(x, y, z, rotY, w, h, cols) {
      var win = makeWindow(w, h, cols);
      win.position.set(x, y, z);
      win.rotation.y = rotY || 0;
      group.add(win);
    }

    var SF = D / 2 + .06, NF = -D / 2 - .06, EF = W / 2 + .06, WF = -W / 2 - .06;
    // 南立面：东南端第一组窗（x=-11.4）改为侧墙出口门，其余保留 6 组长窗。
    [-7.6, -3.8, 0, 3.8, 7.6, 11.4].forEach(function (x) {
      placeWindow(x, 2.28, SF, 0, 2.7, 1.28, 3);
    });
    // 北立面：偏高的隐私窗
    [-9, -3, 3, 9].forEach(function (x) {
      placeWindow(x, 2.72, NF, Math.PI, 1.7, .62, 2);
    });
    // 西北端(+X)：门间高窗；东南端(-X)按用户要求改为两个出口门（见出口段），仅留门间高窗。
    placeWindow(EF, 2.7, 0, Math.PI / 2, 1.1, .7, 2);

    // ---------- 门 + 标牌（东入口，朝操场） ----------
    function textPlane(w, h, draw) {
      var cv = document.createElement('canvas');
      cv.width = 512; cv.height = Math.round(512 * h / w);
      var g = cv.getContext('2d');
      draw(g, cv.width, cv.height);
      var tex = new TexCtor(cv);
      tex.anisotropy = ANISO;
      if (COLOR_SPACE) tex.colorSpace = COLOR_SPACE;
      var m = new T.Mesh(
        new T.PlaneGeometry(w, h),
        new T.MeshStandardMaterial({ map: tex, roughness: .6, metalness: 0 })
      );
      return m;
    }
    function makeDoor(kind) {
      var isWomen = kind === 'women';
      var isExit = kind === 'exit';
      var g = new T.Group();
      function b(w0, h0, d0, mat, x, y, z) {
        var m = new T.Mesh(new T.BoxGeometry(w0, h0, d0), mat);
        m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
      }
      var dw = 1.18, dh = 2.32;
      b(dw + .2, dh + .18, .1, matHole, 0, dh / 2 + .05, -.02);
      b(dw, dh, .07, isWomen ? matDoorW : matDoor, 0, dh / 2, .04);
      b(dw + .16, .09, .13, matFrame, 0, dh + .08, .07);
      b(.09, dh + .1, .13, matFrame, -dw / 2 - .05, dh / 2, .07);
      b(.09, dh + .1, .13, matFrame, dw / 2 + .05, dh / 2, .07);
      // 门上小气窗
      b(dw - .2, .42, .05, matGlass, 0, dh - .32, .09);
      // 把手
      b(.05, .16, .08, matPipe, dw / 2 - .16, 1.1, .12);
      // 门牌（男 / 女 / 出口）
      var sign = textPlane(.5, .62, function (ctx, cw, ch) {
        ctx.fillStyle = isExit ? '#2e7d4f' : (isWomen ? '#c15a78' : '#2f6fb2');
        ctx.fillRect(0, 0, cw, ch);
        ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 10;
        ctx.strokeRect(8, 8, cw - 16, ch - 16);
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (isExit) {
          ctx.font = '700 ' + Math.round(ch * .30) + 'px "Microsoft YaHei",sans-serif';
          ctx.fillText('出口', cw / 2, ch * .40);
          ctx.font = '700 ' + Math.round(ch * .12) + 'px "Microsoft YaHei",sans-serif';
          ctx.fillText('EXIT', cw / 2, ch * .80);
        } else {
          ctx.font = '700 ' + Math.round(ch * .42) + 'px "Microsoft YaHei",sans-serif';
          ctx.fillText(isWomen ? '女' : '男', cw / 2, ch * .42);
          ctx.font = '700 ' + Math.round(ch * .13) + 'px "Microsoft YaHei",sans-serif';
          ctx.fillText(isWomen ? 'WOMEN' : 'MEN', cw / 2, ch * .8);
        }
      });
      sign.position.set(0, dh + .42, .1);
      g.add(sign);
      return g;
    }
    [-1.75, 1.75].forEach(function (z, i) {
      var door = makeDoor(i === 0 ? 'men' : 'women');
      door.position.set(EF, 0, z);
      door.rotation.y = Math.PI / 2;
      group.add(door);
      // 门前台阶
      box(1.5, .16, 1.7, matPave, W / 2 + .72, .08, z);
      box(.9, .1, 1.9, matPave, W / 2 + 1.35, .05, z);
    });
    // 总匾
    var plaque = textPlane(2.8, .62, function (ctx, cw, ch) {
      ctx.fillStyle = '#274b5a';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = 'rgba(231,200,120,.9)'; ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, cw - 12, ch - 12);
      ctx.fillStyle = '#f0d488';
      ctx.font = '700 ' + Math.round(ch * .5) + 'px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('卫 生 间', cw / 2, ch / 2 + 2);
    });
    plaque.position.set(EF + .04, 3.42, 0);
    plaque.rotation.y = Math.PI / 2;
    group.add(plaque);

    // ---------- 东南端出口（本地 -X，随旋转朝东南）：保留 z=-1.75 一门 + 台阶 + 高窗 + 横匾 ----------
    (function () {
      var z = -1.75;
      var door = makeDoor('exit');
      door.position.set(WF, 0, z);
      door.rotation.y = -Math.PI / 2; // 门面朝本地 -X（东南）
      group.add(door);
      box(1.5, .16, 1.7, matPave, -(W / 2 + .72), .08, z);
      box(.9, .1, 1.9, matPave, -(W / 2 + 1.35), .05, z);
    })();

    // 按用户标注，将原 z=+1.75 的东南出口门迁到相邻长立面第一窗位（x=-11.4）。
    (function () {
      var door = makeDoor('exit');
      door.position.set(MOVED_EXIT_X, 0, SF);
      group.add(door); // 长立面 SF 朝本地 +Z，门默认朝向即 +Z
      box(1.7, .16, 1.5, matPave, MOVED_EXIT_X, .08, D / 2 + .72);
      box(1.9, .1, .9, matPave, MOVED_EXIT_X, .05, D / 2 + 1.35);
    })();

    placeWindow(WF, 2.7, 0, -Math.PI / 2, 1.1, .7, 2);
    var exitPlaque = textPlane(2.8, .62, function (ctx, cw, ch) {
      ctx.fillStyle = '#1f5c3c';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = 'rgba(190,235,205,.9)'; ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, cw - 12, ch - 12);
      ctx.fillStyle = '#d8f5e2';
      ctx.font = '700 ' + Math.round(ch * .46) + 'px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('出 口', cw / 2, ch / 2 + 2);
    });
    exitPlaque.position.set(WF - .04, 3.42, -1.75);
    exitPlaque.rotation.y = -Math.PI / 2;
    group.add(exitPlaque);

    // ---------- 白色落水管（南立面） ----------
    [-12.8, -4.6, 4.6, 12.8].forEach(function (x) {
      box(.09, H - .2, .09, matPipe, x, (H - .2) / 2 + .1, SF + .06);
      box(.16, .1, .16, matPipe, x, H - .12, SF + .06);
    });

    // ---------- 墙根红褐花池 + 绿篱 ----------
    // 东南端 x≈-9 花池会压住迁出的侧门台阶，因此只保留中、西两组。
    [0, 9].forEach(function (x) {
      var z = D / 2 + .5;
      box(3.4, .5, .72, matPlanter, x, .25, z);
      box(3.1, .1, .5, matSoil, x, .52, z);
      box(3.0, .42, .46, matShrub, x, .74, z);
      cap(3.0, .08, .46, x, .98, z);
    });

    // ---------- 清理建筑 footprint 内的小型障碍物（灌木/灯/椅等） ----------
    var hidden = [];
    function worldBox(o) {
      try {
        if (!o.geometry) return null;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        var bb = o.geometry.boundingBox;
        if (!bb) return null;
        var v = new (C.camera.position.constructor)();
        var mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity, mny = Infinity, mxy = -Infinity;
        for (var ix = 0; ix < 2; ix++) for (var iy = 0; iy < 2; iy++) for (var iz = 0; iz < 2; iz++) {
          v.set(ix ? bb.max.x : bb.min.x, iy ? bb.max.y : bb.min.y, iz ? bb.max.z : bb.min.z);
          v.applyMatrix4(o.matrixWorld);
          if (v.x < mnx) mnx = v.x; if (v.x > mxx) mxx = v.x;
          if (v.y < mny) mny = v.y; if (v.y > mxy) mxy = v.y;
          if (v.z < mnz) mnz = v.z; if (v.z > mxz) mxz = v.z;
        }
        return { x0: mnx, x1: mxx, z0: mnz, z1: mxz, y0: mny, y1: mxy,
          cx: (mnx + mxx) / 2, cz: (mnz + mxz) / 2, dy: mxy - mny,
          dx: mxx - mnx, dz: mxz - mnz };
      } catch (e) { return null; }
    }
    try {
      scene.updateMatrixWorld(true);
      scene.traverse(function (o) {
        if (!o.isMesh) return;
        if (o.isInstancedMesh || o.isPoints || o.isLineSegments || o.isLine) return;
        var p = o;
        while (p) { if (p === group || (p.name && p.name === 'dh-toilet')) return; p = p.parent; }
        var w = worldBox(o);
        if (!w) return;
        // 转到斜楼本地坐标做 OBB 包含判定，避免轴对齐大盒误伤
        var rwx = w.cx - CX, rwz = w.cz - CZ;
        var lcx = rwx * COS_T - rwz * SIN_T;
        var lcz = rwx * SIN_T + rwz * COS_T;
        if (Math.abs(lcx) > W / 2 || Math.abs(lcz) > D / 2) return;
        // 只清理独立小物件，避免误伤大楼墙面/大地
        var maxd = Math.max(w.dx, w.dz);
        if (w.dy > .4 && w.dy < 7.5 && maxd < 5.5) {
          o.visible = false;
          hidden.push(o);
        }
      });
    } catch (e) {}

    // ---------- 移除北移后与楼体穿模的松树/乔木（整组隐藏） ----------
    var hiddenTrees = [];
    var V3Ctor = C.camera.position.constructor;
    function insideToiletSubtree(o) {
      var p = o;
      while (p) { if (p === group) return true; p = p.parent; }
      return false;
    }
    function treeRootOf(o) {
      var p = o;
      while (p && p !== scene && !p.isGroup) p = p.parent;
      return (p && p.isGroup) ? p : o;
    }
    function rootBounds(root) {
      var mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
      var mny = Infinity, mxy = -Infinity, any = false;
      root.updateMatrixWorld(true);
      root.traverse(function (o) {
        if (!o.isMesh || !o.geometry) return;
        var bb = o.geometry.boundingBox;
        if (!bb) { try { o.geometry.computeBoundingBox(); bb = o.geometry.boundingBox; } catch (e) { return; } }
        if (!bb) return;
        any = true;
        for (var ix = 0; ix < 2; ix++) for (var iy = 0; iy < 2; iy++) for (var iz = 0; iz < 2; iz++) {
          var v = new V3Ctor(ix ? bb.max.x : bb.min.x, iy ? bb.max.y : bb.min.y, iz ? bb.max.z : bb.min.z);
          v.applyMatrix4(o.matrixWorld);
          if (v.x < mnx) mnx = v.x; if (v.x > mxx) mxx = v.x;
          if (v.y < mny) mny = v.y; if (v.y > mxy) mxy = v.y;
          if (v.z < mnz) mnz = v.z; if (v.z > mxz) mxz = v.z;
        }
      });
      if (!any) return null;
      return { dx: mxx - mnx, dz: mxz - mnz, dy: mxy - mny };
    }
    function clearPines() {
      var n = 0;
      try {
        scene.updateMatrixWorld(true);
        scene.traverse(function (o) {
          if (!o.isMesh || o.isInstancedMesh) return;
          if (insideToiletSubtree(o)) return;
          var gt = (o.geometry && o.geometry.type) || '';
          var lowTrunk = /Cylinder/.test(gt) && o.position.y < 1.3;
          var taggedPine = false;
          var ap = o;
          while (ap && ap !== scene) {
            if (ap.userData && ap.userData.__dhTreeKind === 'pine') { taggedPine = true; break; }
            ap = ap.parent;
          }
          if (!lowTrunk && !taggedPine) return;

          var root = treeRootOf(o);
          if (!root || root === group || (root.userData && root.userData.__dhToiletTreeHidden)) return;
          var bd = rootBounds(root);
          // 排除路灯/细杆：乔木需有足够高度与冠幅（被标记为 pine 的除外）
          if (!taggedPine && bd && !(bd.dy >= 2.6 && Math.max(bd.dx, bd.dz) >= 1.25)) return;

          var wp = new V3Ctor();
          o.getWorldPosition(wp);
          var rx = wp.x - CX, rz = wp.z - CZ;
          var lx = rx * COS_T - rz * SIN_T;
          var lz = rx * SIN_T + rz * COS_T;
          var crownR = bd ? Math.max(1.25, Math.min(3.2, Math.max(bd.dx, bd.dz) * .42)) : 1.8;
          var dx = Math.max(Math.abs(lx) - W / 2, 0);
          var dz = Math.max(Math.abs(lz) - D / 2, 0);
          var dist = Math.sqrt(dx * dx + dz * dz);
          var trunkInside = Math.abs(lx) < W / 2 && Math.abs(lz) < D / 2;
          // 用户指定移除的“厕所—后二楼间隙”三棵松（原场景 z=-108 一排）。
          var gapTrees = [
            { x: -70, z: -108, r: 2.8 },
            { x: -57, z: -108, r: 2.8 },
            { x: -44, z: -108, r: 2.8 }
          ];
          var forcedGap = gapTrees.some(function (t) {
            return Math.hypot(wp.x - t.x, wp.z - t.z) <= t.r;
          });
          if (forcedGap || trunkInside || dist <= crownR + .25) {
            root.userData.__dhToiletTreeHidden = true;
            root.visible = false;
            hiddenTrees.push(root);
            n++;
          }
        });
      } catch (e) {}
      return n;
    }
    clearPines();
    setTimeout(clearPines, 900);
    setTimeout(clearPines, 2600);
    setTimeout(clearPines, 6000);

    // ---------- 碰撞 OBB（随楼一起旋转的有向盒） ----------
    // 本地 +X 男女入口、-X 剩余出口均外扩到台阶外缘；
    // +Z 长墙仅迁出的侧门门廊放宽，其余位置含勒脚/花池/散水。
    var STEP_PAD = 1.9;
    var LOC = {
      xmin: -W / 2 - STEP_PAD, xmax: W / 2 + STEP_PAD,
      zmin: -D / 2 - COLLIDE_PAD, zmax: D / 2 + COLLIDE_PAD
    };
    function gameActive() {
      var b = document.body.classList;
      if (b.contains('running') || b.contains('bball-active') ||
          b.contains('fan-active') || b.contains('snow-active')) return true;
      try { if (window.RunGame && window.RunGame.active) return true; } catch (e) {}
      try {
        var si = window.__snowGame && window.__snowGame.info && window.__snowGame.info();
        if (si && (si.active || si.running)) return true;
      } catch (e) {}
      try { if (window.__dhBballEntry && window.__dhBballEntry.active) return true; } catch (e) {}
      try { if (window.__dhFanDance && window.__dhFanDance.active) return true; } catch (e) {}
      return false;
    }
    var alive = true;
    function collisionLoop() {
      if (!alive) return;
      requestAnimationFrame(collisionLoop);
      try {
        if (!document.body.classList.contains('walking') || gameActive()) return;
        var p = C.camera.position;
        if (Math.abs(p.y - 1.65) > .7) return; // 跳跃/坐下/第三人称
        // 世界 → 斜楼本地（旋转 -THETA）
        var wx = p.x - CX, wz = p.z - CZ;
        var lx = wx * COS_T - wz * SIN_T;
        var lz = wx * SIN_T + wz * COS_T;
        // 侧墙迁出门的台阶处放宽碰撞，其余长墙仍按花池/散水外扩。
        var southPad = (lx > MOVED_EXIT_X - SIDE_DOOR_HALF &&
                        lx < MOVED_EXIT_X + SIDE_DOOR_HALF)
          ? SIDE_STEP_PAD : COLLIDE_PAD;
        var zmax = D / 2 + southPad;
        if (lx > LOC.xmin && lx < LOC.xmax && lz > LOC.zmin && lz < zmax) {
          var dl = lx - LOC.xmin, dr = LOC.xmax - lx;
          var dn = lz - LOC.zmin, ds = zmax - lz;
          var m = Math.min(dl, dr, dn, ds);
          if (m === dl) lx = LOC.xmin;
          else if (m === dr) lx = LOC.xmax;
          else if (m === dn) lz = LOC.zmin;
          else lz = zmax;
          // 本地 → 世界（旋转 +THETA）
          p.x = CX + (lx * COS_T + lz * SIN_T);
          p.z = CZ + (-lx * SIN_T + lz * COS_T);
        }
      } catch (e) {}
    }
    collisionLoop();

    // ---------- 雪天屋顶积雪 ----------
    var snowTarget = 0, snowK = 0;
    try {
      var w0 = window.__campus.weather;
      if (w0 && typeof w0.cover === 'number') snowTarget = w0.cover;
    } catch (e) {}
    var weatherTimer = setInterval(function () {
      try {
        var w = window.__campus.weather;
        snowTarget = (w && typeof w.cover === 'number') ? w.cover : 0;
      } catch (e) {}
    }, 250);
    function snowLoop() {
      if (!alive) return;
      requestAnimationFrame(snowLoop);
      snowK += (snowTarget - snowK) * .06;
      matSnow.opacity = snowK * .96;
      for (var i = 0; i < snowCaps.length; i++) snowCaps[i].visible = snowK > .02;
    }
    snowLoop();

    window.__dhToilet = {
      version: '20261222b-exit-side-door',
      group: group,
      collider: { obb: true, cx: CX, cz: CZ, theta: THETA, local: LOC },
      bounds: { refX0: X0, refX1: X1, refZ0: Z0, refZ1: Z1, moveZ: MOVE_Z, cx: CX, cz: CZ, w: W, d: D, theta: THETA },
      hiddenCount: hidden.length,
      hiddenTreeCount: hiddenTrees.length,
      setSnow: function (v) { snowTarget = v; }
    };
    return true;
  }

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = boot(); } catch (e) { console.error('[toilet] boot error', e); ok = true; }
    if (ok || ++tries > 120) clearInterval(timer);
  }, 250);
})();
