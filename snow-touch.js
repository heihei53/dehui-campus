/* ============================================================
 * snow-touch.js — 铲雪堆堆乐手游触控
 * 版本: 20261227z57-snow-cine-vertical
 *
 * 铲雪逻辑仍在内联主脚本中，本文件只做接入：
 * - 左摇杆写主程序 keys（WASD）；
 * - 右半屏滑动转视角（临时让 snow 的 pointerLock 判断认为画布持有锁，
 *   再派发带 movementX/Y 的 mousemove，不改压缩源码）；
 * - “铲雪”按住 = Space keydown/keyup；“堆放”点按 = KeyE；
 * - 放大对话框/HUD/结算按钮，隐藏手机上无意义的“点击继续指针锁”遮罩。
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '20261227z57-snow-cine-vertical';
  if (window.__dhSnowTouch) return;

  function touchEnabled() {
    try {
      var p = new URLSearchParams(location.search);
      var forced = p.get('touch');
      if (forced === '1') return true;
      if (forced === '0') return false;
      return !!(window.matchMedia && (
        window.matchMedia('(pointer: coarse)').matches ||
        Math.min(window.innerWidth, window.innerHeight) < 860
      ));
    } catch (e) {
      return false;
    }
  }
  if (!touchEnabled()) return;

  var body = document.body;
  body.classList.add('snow-touch');

  // ---------- 样式 ----------
  var style = document.createElement('style');
  style.id = 'snowTouchStyle';
  style.textContent = [
    '/* 手机端隐藏“请求指针锁”遮罩：触控不依赖 Pointer Lock */',
    'body.snow-touch.snow-active #snowLock{display:none!important;}',

    '/* 顶部信息紧凑化，进度/雪球量移到顶部下方，给底部摇杆和动作键留位 */',
    'body.snow-touch #snowQuit{top:calc(10px + env(safe-area-inset-top));',
    '  right:calc(10px + env(safe-area-inset-right));z-index:49;min-height:40px;',
    '  padding:9px 15px;font-size:13px;border-radius:13px;}',
    'body.snow-touch #snowTop{top:calc(8px + env(safe-area-inset-top));',
    '  width:min(340px,43vw);padding:9px 14px;border-radius:15px;}',
    'body.snow-touch #snowTop .t{font-size:13px;margin-bottom:6px;}',
    'body.snow-touch #snowBar{height:11px;}',
    'body.snow-touch #snowStage{font-size:11px;margin-top:5px;}',
    'body.snow-touch #snowCarry{top:calc(64px + env(safe-area-inset-top));bottom:auto;',
    '  width:min(280px,39vw);padding:6px 12px;font-size:11px;}',
    'body.snow-touch #snowCarry .cb{height:7px;margin-top:5px;}',
    'body.snow-touch #snowHint{top:calc(104px + env(safe-area-inset-top));bottom:auto;',
    '  max-width:42vw;white-space:normal;line-height:1.45;text-align:center;',
    '  padding:7px 12px;font-size:11px;border-radius:11px;}',

    '/* 对话框 / 结算 / 庆祝层：大按钮、可滚动、不超屏 */',
    'body.snow-touch #snowDialog .card{width:min(460px,94vw);max-height:92vh;overflow-y:auto;',
    '  padding:20px 22px;-webkit-overflow-scrolling:touch;}',
    'body.snow-touch #snowDialog p{font-size:13px;line-height:1.75;}',
    'body.snow-touch #snowDialog button{min-height:48px;font-size:16px;padding:13px 24px;}',
    'body.snow-touch #snowWin{width:min(460px,94vw);max-height:88vh;overflow-y:auto;',
    '  bottom:calc(18px + env(safe-area-inset-bottom));padding:18px 24px;}',
    'body.snow-touch #snowWin h2{font-size:20px;}',
    'body.snow-touch #snowWin p{font-size:13px;}',
    'body.snow-touch #snowWin button{min-height:48px;font-size:15px;padding:12px 22px;}',
    'body.snow-touch #snowCine{left:calc(14px + env(safe-area-inset-left));top:50%;',
    '  max-width:none;white-space:nowrap;text-align:left;line-height:1.5;',
    '  padding:14px 8px;font-size:13px;letter-spacing:1px;}',

    '/* 触控层 */',
    '#snowTouchUI{position:fixed;inset:0;z-index:44;display:none;pointer-events:none;',
    '  user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;',
    '  touch-action:none;overscroll-behavior:none;}',
    'body.snow-touch.snow-active:not(.snow-won):not(.snow-cine) #snowTouchUI{display:block;}',

    '#stLook{position:absolute;inset:0;pointer-events:auto;touch-action:none;}',

    '#stJoy{position:absolute;left:calc(18px + env(safe-area-inset-left));',
    '  bottom:calc(20px + env(safe-area-inset-bottom));width:148px;height:148px;',
    '  pointer-events:auto;touch-action:none;}',
    '#stJoyBase{position:absolute;left:50%;top:50%;width:118px;height:118px;margin:-59px 0 0 -59px;',
    '  border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.10),rgba(255,255,255,.04));',
    '  border:2px solid rgba(255,255,255,.28);box-shadow:0 8px 30px rgba(0,0,0,.25);}',
    '#stJoyKnob{position:absolute;left:50%;top:50%;width:54px;height:54px;margin:-27px 0 0 -27px;',
    '  border-radius:50%;background:radial-gradient(circle at 35% 30%,#eaf6ff,#8fb6cf 60%,#5d7f99);',
    '  border:2px solid rgba(255,255,255,.62);box-shadow:0 6px 18px rgba(0,0,0,.3);}',

    '#stActions{position:absolute;right:calc(20px + env(safe-area-inset-right));',
    '  bottom:calc(22px + env(safe-area-inset-bottom));display:flex;align-items:flex-end;',
    '  gap:15px;pointer-events:none;}',
    '.stBtn{pointer-events:auto;touch-action:none;border:2px solid rgba(255,255,255,.34);',
    '  color:#fff;font-family:inherit;font-weight:900;display:flex;align-items:center;justify-content:center;',
    '  box-shadow:0 12px 28px rgba(8,24,44,.42);cursor:pointer;}',
    '.stBtn:active,.stBtn.active{transform:scale(.93);filter:brightness(1.15);}',
    '#stDump{width:74px;height:74px;border-radius:50%;font-size:14px;line-height:1.15;',
    '  background:linear-gradient(145deg,#7d8b99,#51606e);}',
    '#stDump.ready{background:linear-gradient(145deg,#ffd66b,#ef8f3c);',
    '  border-color:rgba(255,240,190,.9);box-shadow:0 0 0 6px rgba(255,196,84,.2),0 12px 28px rgba(8,24,44,.42);}',
    '#stMine{width:94px;height:94px;border-radius:50%;font-size:17px;letter-spacing:1px;',
    '  background:linear-gradient(145deg,#7fd0ff,#3a7bff);}',
    '#stMine.active{background:linear-gradient(145deg,#b8ecff,#2f9dff);}',

    '@media (orientation:landscape) and (max-height:520px){',
    '  body.snow-touch #snowTop{width:min(310px,42vw);padding:7px 12px;}',
    '  body.snow-touch #snowTop .t{font-size:12px;margin-bottom:4px;}',
    '  body.snow-touch #snowStage{display:none;}',
    '  body.snow-touch #snowCarry{top:calc(54px + env(safe-area-inset-top));}',
    '  body.snow-touch #snowHint{top:calc(88px + env(safe-area-inset-top));font-size:10px;max-width:40vw;}',
    '  #stJoy{width:124px;height:124px;}',
    '  #stJoyBase{width:100px;height:100px;margin:-50px 0 0 -50px;}',
    '  #stJoyKnob{width:46px;height:46px;margin:-23px 0 0 -23px;}',
    '  #stActions{gap:11px;right:calc(14px + env(safe-area-inset-right));',
    '    bottom:calc(12px + env(safe-area-inset-bottom));}',
    '  #stDump{width:64px;height:64px;font-size:13px;}',
    '  #stMine{width:80px;height:80px;font-size:15px;}',
    '}',

    '@media (orientation:portrait){',
    '  body.snow-touch #snowTop{width:min(340px,86vw);}',
    '  body.snow-touch #snowCarry,body.snow-touch #snowHint{max-width:86vw;width:auto;left:50%;transform:translateX(-50%);}',
    '  body.snow-touch #snowHint{top:auto;bottom:150px;}',
    '}'
  ].join('\n');
  document.head.appendChild(style);

  // ---------- DOM ----------
  var ui = document.createElement('div');
  ui.id = 'snowTouchUI';
  ui.innerHTML =
    '<div id="stLook"></div>' +
    '<div id="stJoy"><div id="stJoyBase"><div id="stJoyKnob"></div></div></div>' +
    '<div id="stActions">' +
    '  <button id="stDump" class="stBtn" type="button">堆放</button>' +
    '  <button id="stMine" class="stBtn" type="button">铲雪</button>' +
    '</div>';
  document.body.appendChild(ui);

  var lookEl = ui.querySelector('#stLook');
  var joyEl = ui.querySelector('#stJoy');
  var knobEl = ui.querySelector('#stJoyKnob');
  var mineBtn = ui.querySelector('#stMine');
  var dumpBtn = ui.querySelector('#stDump');

  var keys = null;
  // 模拟摇杆向量：x 右为正，y 下为正；主程序用它做相机相对移动和自动转向。
  var moveInput = { x: 0, y: 0, active: false };
  window.__dhSnowMove = moveInput;

  function getKeys() {
    try {
      var C = window.__campus;
      if (C && C.keys) { keys = C.keys; return keys; }
    } catch (e) {}
    return keys;
  }

  function setKey(code, on) {
    var k = getKeys();
    if (k) k[code] = !!on;
  }
  function clearMoveKeys() {
    setKey('KeyW', false); setKey('KeyA', false);
    setKey('KeyS', false); setKey('KeyD', false);
    setKey('ArrowUp', false); setKey('ArrowLeft', false);
    setKey('ArrowDown', false); setKey('ArrowRight', false);
    moveInput.x = 0; moveInput.y = 0; moveInput.active = false;
    if (knobEl) knobEl.style.transform = 'translate(0,0)';
  }

  function sendKey(type, code, key) {
    try {
      var ev = new KeyboardEvent(type, {
        code: code, key: key || '', bubbles: true, cancelable: true
      });
      window.dispatchEvent(ev);
    } catch (e) {}
  }

  function vibrate(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {}
  }

  // ---------- 摇杆 ----------
  var joyId = null, joyCX = 0, joyCY = 0;
  var lastNX = 0, lastNY = 0;
  var JOY_R = 44;

  function applyJoy(nx, ny) {
    var dz = 0.32;
    lastNX = nx; lastNY = ny;
    moveInput.x = nx;
    moveInput.y = ny;
    moveInput.active = Math.hypot(nx, ny) > dz;
    setKey('KeyW', ny < -dz);
    setKey('KeyS', ny > dz);
    setKey('KeyA', nx < -dz);
    setKey('KeyD', nx > dz);
  }

  function joyMove(e) {
    if (e.pointerId !== joyId) return;
    var dx = e.clientX - joyCX, dy = e.clientY - joyCY;
    var d = Math.hypot(dx, dy);
    if (d > JOY_R) { dx = dx / d * JOY_R; dy = dy / d * JOY_R; }
    knobEl.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    applyJoy(dx / JOY_R, dy / JOY_R);
  }
  function joyEnd(e) {
    if (e.pointerId !== joyId) return;
    joyId = null;
    knobEl.style.transform = 'translate(0,0)';
    applyJoy(0, 0);
  }
  joyEl.addEventListener('pointerdown', function (e) {
    e.preventDefault(); e.stopPropagation();
    try { joyEl.setPointerCapture(e.pointerId); } catch (err) {}
    joyId = e.pointerId;
    var r = joyEl.getBoundingClientRect();
    joyCX = r.left + r.width / 2;
    joyCY = r.top + r.height / 2;
    joyMove(e);
  });
  joyEl.addEventListener('pointermove', joyMove);
  joyEl.addEventListener('pointerup', joyEnd);
  joyEl.addEventListener('pointercancel', joyEnd);

  // ---------- 右半屏滑屏视角 ----------
  var lookId = null, lastX = 0, lastY = 0;
  var LOOK_SCALE = 1.12;

  function emitLook(dx, dy) {
    var ev;
    try {
      ev = new MouseEvent('mousemove', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'movementX', { value: dx });
      Object.defineProperty(ev, 'movementY', { value: dy });
    } catch (e) {
      ev = { movementX: dx, movementY: dy, bubbles: true };
    }
    document.dispatchEvent(ev);
  }

  lookEl.addEventListener('pointerdown', function (e) {
    e.preventDefault(); e.stopPropagation();
    try { lookEl.setPointerCapture(e.pointerId); } catch (err) {}
    lookId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  });
  lookEl.addEventListener('pointermove', function (e) {
    if (e.pointerId !== lookId) return;
    var dx = (e.clientX - lastX) * LOOK_SCALE;
    var dy = (e.clientY - lastY) * LOOK_SCALE;
    lastX = e.clientX; lastY = e.clientY;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) emitLook(dx, dy);
  });
  function lookEnd(e) { if (e.pointerId === lookId) lookId = null; }
  lookEl.addEventListener('pointerup', lookEnd);
  lookEl.addEventListener('pointercancel', lookEnd);

  // ---------- 动作键 ----------
  var mining = false;
  function setMining(on) {
    if (mining === on) return;
    mining = on;
    mineBtn.classList.toggle('active', on);
    sendKey(on ? 'keydown' : 'keyup', 'Space', ' ');
    if (on) vibrate(10);
  }
  mineBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault(); e.stopPropagation();
    try { mineBtn.setPointerCapture(e.pointerId); } catch (err) {}
    setMining(true);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (name) {
    mineBtn.addEventListener(name, function (e) {
      e.preventDefault(); e.stopPropagation();
      setMining(false);
    });
  });

  var lastDumpAt = 0;
  dumpBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault(); e.stopPropagation();
    var now = performance.now();
    if (now - lastDumpAt < 350) return;
    lastDumpAt = now;
    sendKey('keydown', 'KeyE', 'e');
    vibrate(14);
  });

  // ---------- 状态 / 伪 PointerLock ----------
  function info() {
    try {
      return window.__snowGame && window.__snowGame.info ? window.__snowGame.info() : null;
    } catch (e) { return null; }
  }
  function isActive() {
    var i = info();
    return !!(i && i.active) || body.classList.contains('snow-active');
  }

  var fakeInstalled = false;
  var fakeCanvas = null;
  var oldPointerDesc = null;

  function installFakeLock() {
    if (fakeInstalled) return;
    var cv = null;
    try { cv = window.__campus && window.__campus.renderer && window.__campus.renderer.domElement; } catch (e) {}
    if (!cv) return;
    if (document.pointerLockElement === cv) return; // 真机/桌面已持锁，不覆盖
    try {
      fakeCanvas = cv;
      oldPointerDesc = Object.getOwnPropertyDescriptor(document, 'pointerLockElement');
      Object.defineProperty(document, 'pointerLockElement', {
        configurable: true,
        get: function () { return fakeCanvas; }
      });
      fakeInstalled = true;
    } catch (e) { fakeInstalled = false; }
  }
  function restoreFakeLock() {
    if (!fakeInstalled) return;
    try {
      if (oldPointerDesc) Object.defineProperty(document, 'pointerLockElement', oldPointerDesc);
      else delete document.pointerLockElement;
    } catch (e) {}
    fakeInstalled = false;
    fakeCanvas = null;
    oldPointerDesc = null;
  }

  function markTouchStop() {
    ['snowDialog', 'snowHUD', 'snowWin', 'snowCine'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && !el.hasAttribute('data-touch-stop')) el.setAttribute('data-touch-stop', '');
    });
  }

  function tick() {
    getKeys();
    markTouchStop();
    var active = isActive();

    if (active) {
      installFakeLock();
      // 按住不动时浏览器不一定持续派发 pointermove，周期续上摇杆状态，避免按键被其他触控脚本清掉。
      if (joyId !== null) applyJoy(lastNX, lastNY);
      var i = info();
      var canDump = !!(i && i.inDump && i.carry >= 1);
      dumpBtn.classList.toggle('ready', canDump);
    } else {
      if (mining) setMining(false);
      clearMoveKeys();
      restoreFakeLock();
      dumpBtn.classList.remove('ready');
    }
  }
  setInterval(tick, 160);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      setMining(false);
      clearMoveKeys();
    }
  });
  window.addEventListener('pagehide', function () {
    setMining(false);
    clearMoveKeys();
    restoreFakeLock();
  });

  window.__dhSnowTouch = {
    version: VERSION,
    clearMoveKeys: clearMoveKeys,
    emitLook: emitLook
  };
})();
