/* ===== 体育馆 · 校园篮球赛入口（门外触发 / E 对话 / iframe 覆盖） =====
 * 依赖：window.__campus（camera/renderer/composer）、body.walking、#walkEntry。
 * 篮球页面位于同级 basketball-3v3/index.html。
 * 与铲雪(__snowGame)、跑酷(RunGame) 模式互斥；本模块不改动体育馆碰撞与场景。
 */
(function () {
  'use strict';
  if (window.__dhBballEntry) return;

  var API = { active: false, dialogOpen: false, near: false };
  window.__dhBballEntry = API;

  // 体育馆 v7 西入口：group(33.7,-100.5)，门局部 z=7，门外朝 -x。
  // 运行时优先用 __gymPatch.collider/bounds 修正。
  var DOOR = { x: 22.8, z: -93.5, r: 3.9 };
  var GAME_URL = 'basketball-3v3/index.html?v=20261227z45-bball-loud-fan-white';

  var tipEl = null, dlgEl = null, wrapEl = null, frameEl = null, ring = null;
  var savedCompRender = null, savedRendRender = null;
  var coachRoot = null, winterParts = [], winterOn = false, winterCheckAt = 0;

  function doorFromGym() {
    try {
      var g = window.__gymPatch;
      if (g && g.bounds) {
        var cz = g.bounds.cz;
        var x0 = (g.collider && g.collider.x0) || (g.bounds.cx - g.bounds.w / 2 - 0.42);
        DOOR.z = cz + 7.0;
        DOOR.x = x0 - 2.0; // 台阶外的触发点
      }
    } catch (e) {}
  }

  function otherModeActive() {
    try {
      if (window.RunGame && window.RunGame.active) return true;
      var s = window.__snowGame && window.__snowGame.info && window.__snowGame.info();
      if (s && (s.active || s.dialogOpen)) return true;
    } catch (e) {}
    return false;
  }

  function setTip(show) {
    if (!tipEl) return;
    tipEl.classList.toggle('show', !!show);
  }

  function clearKeys(C) {
    try {
      var k = C && C.keys;
      if (k) Object.keys(k).forEach(function (name) { k[name] = false; });
    } catch (e) {}
  }

  // ---------- 3D 引导光圈（失败不影响 DOM 触发） ----------
  function buildRing(C) {
    try {
      var scene = C.scene;
      var MeshC = null, CylGeo = null, StdMat = null;
      scene.traverse(function (o) {
        if (!o.isMesh) return;
        if (!MeshC) MeshC = o.constructor;
        if (!CylGeo && o.geometry && /Cylinder/.test(o.geometry.type)) CylGeo = o.geometry.constructor;
        if (!StdMat) {
          var m = Array.isArray(o.material) ? o.material[0] : o.material;
          if (m && m.constructor) StdMat = m.constructor;
        }
      });
      if (!MeshC || !CylGeo || !StdMat) return;
      var mat = new StdMat({
        color: 0xff8a2a, emissive: 0xff6a00, emissiveIntensity: 0.85,
        transparent: true, opacity: 0.18, roughness: 0.45, metalness: 0
      });
      ring = new MeshC(new CylGeo(1.5, 1.5, 0.06, 44), mat);
      ring.position.set(DOOR.x, 0.09, DOOR.z);
      ring.castShadow = false; ring.receiveShadow = false;
      scene.add(ring);
    } catch (e) { ring = null; }
  }

  // ---------- 体育馆门口的篮球服体育老师 ----------
  function resolveThree(scene) {
    var T = window.THREE || {};
    var out = {
      Group: T.Group,
      Mesh: T.Mesh,
      Box: T.BoxGeometry,
      Sphere: T.SphereGeometry,
      Cylinder: T.CylinderGeometry,
      Std: T.MeshStandardMaterial
    };
    try {
      scene.traverse(function (o) {
        if (!o.isMesh) return;
        if (!out.Mesh) out.Mesh = o.constructor;
        var geo = o.geometry;
        if (geo) {
          if (!out.Box && geo.type === 'BoxGeometry') out.Box = geo.constructor;
          if (!out.Sphere && geo.type === 'SphereGeometry') out.Sphere = geo.constructor;
          if (!out.Cylinder && geo.type === 'CylinderGeometry') out.Cylinder = geo.constructor;
        }
        var m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!out.Std && m && m.isMeshStandardMaterial) out.Std = m.constructor;
      });
    } catch (e) {}
    return out;
  }

  function isWinterWeather() {
    try {
      if (document.body.classList.contains('snow-active')) return true;
      var btn = document.querySelector('#weatherBar button.on');
      if (btn && btn.dataset && btn.dataset.wx === 'snow') return true;
      var C = window.__campus;
      var cover = C && C.weather && C.weather.cover;
      if (typeof cover === 'number' && cover > 0.35) return true;
    } catch (e) {}
    return false;
  }

  function setCoachWinter(on) {
    winterOn = !!on;
    for (var i = 0; i < winterParts.length; i++) {
      winterParts[i].visible = winterOn;
    }
  }

  function updateCoachWinter(force) {
    var now = performance.now();
    if (!force && now < winterCheckAt) return;
    winterCheckAt = now + 450;
    setCoachWinter(isWinterWeather());
  }

  function buildCoach(C) {
    try {
      if (!C || !C.scene || C.scene.getObjectByName('dh-bball-coach')) return;
      var T = resolveThree(C.scene);
      if (!T.Group) T.Group = T.Mesh;
      if (!T.Mesh || !T.Box || !T.Sphere || !T.Std) return;

      function material(color, extra) {
        return new T.Std(Object.assign({ color: color, roughness: 0.78, metalness: 0 }, extra || {}));
      }
      var skin = material(0xf0c19a);
      var jersey = material(0x1f6fd1);
      var shorts = material(0x174a91);
      var white = material(0xf4f8ff);
      var hair = material(0x241a14);
      var ballMat = material(0xe87522, { roughness: 0.62 });
      var dark = material(0x20242b);
      var whistleMat = material(0xffd45e, { roughness: 0.38, metalness: 0.18 });
      var coatMat = material(0x243b68, { roughness: 0.88 });
      var coatDarkMat = material(0x172846, { roughness: 0.9 });
      var coatZipMat = material(0xc9d8f4, { roughness: 0.45, metalness: 0.12 });

      winterParts = [];
      var root = new T.Group();
      root.name = 'dh-bball-coach';
      coachRoot = root;

      function add(geo, mat, x, y, z, parent) {
        var m = new T.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        m.receiveShadow = true;
        (parent || root).add(m);
        return m;
      }
      function box(w, h, d, mat, x, y, z, parent) {
        return add(new T.Box(w, h, d), mat, x, y, z, parent);
      }
      function winterBox(w, h, d, mat, x, y, z, parent) {
        var m = box(w, h, d, mat, x, y, z, parent);
        m.visible = false;
        winterParts.push(m);
        return m;
      }

      // 腿、球鞋、蓝色球裤
      box(0.15, 0.50, 0.17, skin, -0.15, 0.43, 0);
      box(0.15, 0.50, 0.17, skin, 0.15, 0.43, 0);
      box(0.21, 0.10, 0.30, white, -0.15, 0.10, 0.055);
      box(0.21, 0.10, 0.30, white, 0.15, 0.10, 0.055);
      box(0.56, 0.30, 0.33, shorts, 0, 0.78, 0);

      // 蓝色篮球背心和白色镶边
      box(0.60, 0.66, 0.34, jersey, 0, 1.15, 0);
      box(0.62, 0.08, 0.36, white, 0, 1.46, 0.01);
      box(0.08, 0.50, 0.035, white, -0.245, 1.16, 0.185);
      box(0.08, 0.50, 0.035, white, 0.245, 1.16, 0.185);
      box(0.18, 0.10, 0.035, white, 0, 1.36, 0.185);

      // 手臂
      var armL = new T.Group();
      var armR = new T.Group();
      armL.position.set(-0.38, 1.40, 0);
      armR.position.set(0.38, 1.40, 0);
      root.add(armL, armR);
      box(0.14, 0.52, 0.16, skin, 0, -0.24, 0, armL);
      box(0.14, 0.52, 0.16, skin, 0, -0.24, 0, armR);

      // 头、短发、运动发带
      add(new T.Sphere(0.205, 18, 12), skin, 0, 1.68, 0);
      var hairCap = add(
        new T.Sphere(0.212, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        hair, 0, 1.725, -0.005
      );
      hairCap.scale.set(1.02, 1.0, 0.96);
      box(0.39, 0.045, 0.035, white, 0, 1.72, 0.185);

      // 哨子和挂绳
      box(0.025, 0.25, 0.018, dark, 0, 1.31, 0.19);
      box(0.09, 0.055, 0.05, whistleMat, 0, 1.16, 0.205);

      // 冬季加厚棉衣：身体、下摆、领子、帽子、拉链、口袋和两条袖管。
      // 袖管直接挂在手臂组上，后续若做教练动作仍能跟随手臂。
      winterBox(0.68, 0.72, 0.43, coatMat, 0, 1.13, 0);
      winterBox(0.70, 0.18, 0.44, coatDarkMat, 0, 0.80, 0);
      winterBox(0.52, 0.12, 0.40, coatDarkMat, 0, 1.49, 0.01);
      winterBox(0.44, 0.30, 0.18, coatDarkMat, 0, 1.66, -0.17);
      winterBox(0.026, 0.56, 0.024, coatZipMat, 0, 1.12, 0.226);
      winterBox(0.17, 0.045, 0.024, coatZipMat, -0.17, 0.96, 0.226);
      winterBox(0.17, 0.045, 0.024, coatZipMat, 0.17, 0.96, 0.226);
      winterBox(0.19, 0.54, 0.20, coatMat, 0, -0.24, 0.005, armL);
      winterBox(0.19, 0.54, 0.20, coatMat, 0, -0.24, 0.005, armR);
      winterBox(0.20, 0.08, 0.21, coatDarkMat, 0, -0.49, 0.005, armL);
      winterBox(0.20, 0.08, 0.21, coatDarkMat, 0, -0.49, 0.005, armR);

      // 左手边夹一颗篮球
      var ball = add(new T.Sphere(0.135, 18, 12), ballMat, -0.43, 0.88, 0.08);
      ball.rotation.z = 0.2;
      if (T.Cylinder) {
        var seam1 = add(new T.Cylinder(0.137, 0.137, 0.012, 24), dark, -0.43, 0.88, 0.08);
        seam1.rotation.x = Math.PI / 2;
        var seam2 = add(new T.Cylinder(0.137, 0.137, 0.012, 24), dark, -0.43, 0.88, 0.08);
        seam2.rotation.z = Math.PI / 2;
      }

      var x = DOOR.x - 1.45;
      var z = DOOR.z + 2.15;
      root.position.set(x, 0.02, z);
      root.rotation.y = Math.atan2(DOOR.x - x, DOOR.z - z) + Math.PI;
      root.scale.setScalar(1.08);
      C.scene.add(root);
      updateCoachWinter(true);
    } catch (e) {
      console.warn('[bball-entry] coach build failed', e);
    }
  }

  // ---------- DOM ----------
  function buildDOM() {
    var style = document.createElement('style');
    style.textContent = [
      '#bballTip{position:fixed;z-index:120;left:50%;bottom:22%;transform:translateX(-50%) translateY(10px);',
      ' display:none;align-items:center;gap:12px;padding:12px 20px;border-radius:14px;',
      ' background:rgba(46,32,18,.78);border:1px solid rgba(255,190,120,.4);color:#fff4e6;',
      ' font:800 15px/1.4 "Microsoft YaHei",sans-serif;box-shadow:0 14px 40px rgba(60,30,8,.5);',
      ' backdrop-filter:blur(10px);opacity:0;transition:.2s;white-space:nowrap}',
      '#bballTip.show{display:flex;opacity:1;transform:translateX(-50%) translateY(0)}',
      '#bballTip .key{display:inline-grid;place-items:center;min-width:32px;height:32px;padding:0 9px;border-radius:9px;',
      ' background:linear-gradient(135deg,#ffb15a,#f0741f);color:#fff;font-weight:900;box-shadow:0 5px 16px rgba(240,120,30,.5)}',
      '#bballDialog{position:fixed;inset:0;z-index:121;display:none;align-items:center;justify-content:center;',
      ' background:rgba(24,16,8,.46);backdrop-filter:blur(3px)}',
      '#bballDialog.show{display:flex}',
      '#bballDialog .card{width:min(450px,calc(100vw - 40px));background:linear-gradient(165deg,rgba(58,40,24,.97),rgba(34,24,16,.97));',
      ' border:1px solid rgba(255,190,120,.34);border-radius:22px;padding:26px 28px;color:#fff4e6;',
      ' box-shadow:0 24px 70px rgba(20,10,2,.66);text-align:center;font-family:"Microsoft YaHei",sans-serif}',
      '#bballDialog .face{font-size:52px;line-height:1;margin-bottom:8px}',
      '#bballDialog h2{margin:4px 0 10px;font-size:21px;letter-spacing:1px}',
      '#bballDialog p{margin:0 0 20px;font-size:13.5px;line-height:1.95;color:#f3ddc6}',
      '#bballDialog .row{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}',
      '#bballDialog button{appearance:none;border:0;border-radius:13px;padding:12px 22px;font:800 14px "Microsoft YaHei",sans-serif;cursor:pointer}',
      '#bballStart{background:linear-gradient(135deg,#ffb15a,#f0741f);color:#fff;box-shadow:0 10px 26px rgba(240,120,30,.5)}',
      '#bballLater{background:rgba(255,255,255,.12);color:#ffe9d2;border:1px solid rgba(255,200,150,.28)!important}',
      '#bballOverlay{position:fixed;inset:0;z-index:2147483000;display:none;background:#0b1410;',
      ' font-family:"Microsoft YaHei",sans-serif}',
      '#bballOverlay.show{display:block}',
      '#bballFrame{position:absolute;inset:0;width:100%;height:100%;border:0;background:#0b1410}',
      '#bballBack{position:absolute;top:14px;right:16px;z-index:2;appearance:none;cursor:pointer;',
      ' background:rgba(30,22,14,.72);color:#ffe9d2;border:1px solid rgba(255,190,120,.4);border-radius:12px;',
      ' padding:10px 16px;font:800 13px "Microsoft YaHei",sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.4)}',
      '#bballBack:hover{background:rgba(240,116,31,.85);color:#fff}',
      '#bballBrand{position:absolute;top:16px;left:18px;z-index:2;pointer-events:none;',
      ' color:rgba(255,233,210,.82);font-weight:900;font-size:13px;letter-spacing:1px;text-shadow:0 2px 8px #000}',
      'body.bball-dialog #pauseMask,body.bball-active #pauseMask{display:none!important}'
    ].join('\n');
    document.head.appendChild(style);

    tipEl = document.createElement('div');
    tipEl.id = 'bballTip';
    tipEl.innerHTML = '<span class="key">E</span><span>进入体育馆 · 3v3 篮球赛</span>';
    document.body.appendChild(tipEl);

    dlgEl = document.createElement('div');
    dlgEl.id = 'bballDialog';
    dlgEl.innerHTML =
      '<div class="card">' +
        '<div class="face">🏀</div>' +
        '<h2>体育馆篮球场</h2>' +
        '<p>馆里正在组队打 <b style="color:#ffc98a">3v3 班级赛</b>，就差你一个！<br>' +
        '方向键 / WASD 跑动 · <b>J</b> 投篮抢断 · <b>空格</b> 跳投 / 篮下扣篮 · <b>K</b> 传球换人</p>' +
        '<div class="row">' +
          '<button id="bballStart">开始比赛</button>' +
          '<button id="bballLater">再逛会儿</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(dlgEl);

    wrapEl = document.createElement('div');
    wrapEl.id = 'bballOverlay';
    wrapEl.innerHTML =
      '<div id="bballBrand">校园篮球赛 · 3v3</div>' +
      '<button id="bballBack" type="button">← 返回校园</button>';
    frameEl = document.createElement('iframe');
    frameEl.id = 'bballFrame';
    frameEl.setAttribute('allow', 'autoplay; fullscreen');
    frameEl.setAttribute('allowfullscreen', '');
    frameEl.title = '校园篮球赛';
    wrapEl.appendChild(frameEl);
    document.body.appendChild(wrapEl);

    document.getElementById('bballStart').addEventListener('click', enterGame);
    document.getElementById('bballLater').addEventListener('click', closeDialog);
    document.getElementById('bballBack').addEventListener('click', exitGame);
  }

  function openDialog() {
    if (API.dialogOpen || API.active) return;
    if (!API.near || otherModeActive()) return;
    API.dialogOpen = true;
    dlgEl.classList.add('show');
    document.body.classList.add('bball-dialog');
    setTip(false);
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  }

  function closeDialog() {
    API.dialogOpen = false;
    if (dlgEl) dlgEl.classList.remove('show');
    document.body.classList.remove('bball-dialog');
  }

  function pauseCampusRender(C) {
    try {
      if (C.composer && typeof C.composer.render === 'function') {
        savedCompRender = C.composer.render;
        C.composer.render = function () {};
      }
      if (C.renderer && typeof C.renderer.render === 'function') {
        savedRendRender = C.renderer.render;
        C.renderer.render = function () {};
      }
    } catch (e) {}
  }

  function resumeCampusRender(C) {
    try {
      if (C.composer && savedCompRender) C.composer.render = savedCompRender;
      if (C.renderer && savedRendRender) C.renderer.render = savedRendRender;
    } catch (e) {}
    savedCompRender = savedRendRender = null;
  }

  var savedCampusGain = null;
  // 进入篮球：把校园 WebAudio 主音量淡出到近静音（所有校园声都走 __dhAudio.master）
  function duckCampusAudio() {
    try {
      var au = window.__dhAudio;
      var g = au && au.master && au.master();
      if (!g || !g.gain) return;
      if (savedCampusGain === null) savedCampusGain = g.gain.value;
      var ac = au.ctx && au.ctx();
      var now = ac ? ac.currentTime : 0;
      if (g.gain.cancelScheduledValues) {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0.0001, now + 0.25);
      } else {
        g.gain.value = 0.0001;
      }
    } catch (e) {}
  }

  // 退出篮球：恢复进入前的校园主音量
  function restoreCampusAudio() {
    try {
      var au = window.__dhAudio;
      var g = au && au.master && au.master();
      if (g && g.gain && savedCampusGain !== null) {
        var v = savedCampusGain;
        var ac = au.ctx && au.ctx();
        var now = ac ? ac.currentTime : 0;
        if (g.gain.cancelScheduledValues) {
          g.gain.cancelScheduledValues(now);
          g.gain.setValueAtTime(Math.max(g.gain.value, 0.0001), now);
          g.gain.linearRampToValueAtTime(v, now + 0.3);
        } else {
          g.gain.value = v;
        }
      }
    } catch (e) {}
    savedCampusGain = null;
  }

  function enterGame() {
    var C = window.__campus;
    closeDialog();
    API.active = true;
    clearKeys(C);
    document.body.classList.add('bball-active');
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    if (wrapEl) wrapEl.classList.add('show');
    if (frameEl) {
      // 每次进入重新加载，退出即销毁，避免隐藏页继续跑 rAF/声音
      frameEl.src = new URL(GAME_URL, document.baseURI).href;
      setTimeout(function () { try { frameEl.focus(); } catch (e) {} }, 120);
    }
    if (C) pauseCampusRender(C);
    duckCampusAudio();
  }

  function exitGame() {
    if (!API.active) return;
    var C = window.__campus;
    API.active = false;
    if (wrapEl) wrapEl.classList.remove('show');
    document.body.classList.remove('bball-active');
    if (frameEl) frameEl.src = 'about:blank';
    if (C) { clearKeys(C); resumeCampusRender(C); }
    restoreCampusAudio();
    // 回到体育馆西门外；点击画面即由主程序重新锁定鼠标继续漫游
  }

  function onKeyDown(e) {
    if (API.active) {
      // 焦点在 iframe 内时按键不会到父窗口；这里只兜底焦点仍在父层的情况
      if (e.code === 'Escape') { e.preventDefault(); exitGame(); }
      return;
    }
    if (API.dialogOpen) {
      if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); enterGame(); }
      else if (e.code === 'Escape') { e.preventDefault(); closeDialog(); }
      return;
    }
    if (e.code === 'KeyE' && !e.repeat && API.near) {
      e.preventDefault();
      openDialog();
    }
  }

  function tick() {
    var C = window.__campus;
    if (!C || !C.camera) return;
    updateCoachWinter(false);

    if (API.active) { setTip(false); return; }

    if (API.dialogOpen) {
      setTip(false);
      return;
    }

    if (otherModeActive()) {
      API.near = false;
      setTip(false);
      if (ring) ring.material.opacity += (0.12 - ring.material.opacity) * 0.08;
      return;
    }

    var walking = document.body.classList.contains('walking');
    var p = C.camera.position;
    var heightOk = Math.abs(p.y - 1.65) < 0.95;
    var dx = p.x - DOOR.x, dz = p.z - DOOR.z;
    var dist = Math.hypot(dx, dz);
    var xOk = p.x < DOOR.x + 2.4; // 只在门外/门廊一侧触发

    API.near = !!(walking && heightOk && xOk && dist < DOOR.r);
    setTip(API.near);

    if (ring) {
      var target = API.near ? 0.62 : 0.16;
      ring.material.opacity += (target - ring.material.opacity) * 0.1;
      var s = API.near ? 1 + Math.sin(performance.now() * 0.006) * 0.05 : 1;
      ring.scale.set(s, 1, s);
    }
  }

  function boot() {
    var C = window.__campus;
    if (!C || !C.camera || !C.scene) return false;
    doorFromGym();
    buildDOM();
    buildRing(C);
    buildCoach(C);
    window.addEventListener('keydown', onKeyDown, true);
    setInterval(tick, 90);
    return true;
  }

  // 调试/外部入口
  API.openDialog = openDialog;
  API.enter = enterGame;
  API.exit = exitGame;
  API.setCoachWinter = setCoachWinter;
  API.isWinterWeather = isWinterWeather;

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = boot(); } catch (e) { console.error('[bball-entry] boot error', e); }
    if (ok || ++tries > 100) clearInterval(timer);
  }, 200);
})();
