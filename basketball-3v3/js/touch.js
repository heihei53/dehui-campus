/* ===== 校园篮球赛 · 手机触控层 touch.js v20261221a-touch =====
 * 仅在触屏/窄屏启用（?touch=1 强制，?touch=0 关闭，?rotate=0 关竖屏提示）。
 * 不改动比赛逻辑：摇杆/按钮统一合成 window KeyboardEvent，
 * 对应 game.js 的方向键、J（投篮/抢断）、空格（跳投/扣篮）、K（传球/换人）。
 */
(function () {
  'use strict';
  if (window.__BBALL_TOUCH__) return;
  window.__BBALL_TOUCH__ = '20261221b-fs';

  var params = new URLSearchParams(window.location.search);
  var forced = params.get('touch');
  var coarse = !!(window.matchMedia && window.matchMedia('(pointer:coarse)').matches);
  var narrow = Math.min(window.innerWidth, window.innerHeight) < 860;
  var ENABLED = forced === '1' || (forced !== '0' && (coarse || narrow));
  if (!ENABLED) return;

  var KEYS = {
    left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
    action: 'j', jump: ' ', pass: 'k'
  };

  // ---------- 样式 ----------
  var style = document.createElement('style');
  style.textContent = [
    'body.is-bball-touch{padding:0!important;display:block;background:#05080f;}',
    'body.is-bball-touch #cabinet{width:100vw;height:100vh;height:100dvh;}',
    'body.is-bball-touch #screen-wrap{position:fixed;inset:0;padding:0!important;border:0!important;',
    ' box-shadow:none!important;background:#05080f;display:flex;align-items:center;justify-content:center;}',
    'body.is-bball-touch #game{width:100%!important;height:100%!important;object-fit:contain;',
    ' image-rendering:pixelated;image-rendering:crisp-edges;touch-action:none;}',
    'body.is-bball-touch #panel{display:none!important;}',

    'body.is-bball-touch .overlay{padding:10px;overflow-y:auto;-webkit-overflow-scrolling:touch;}',
    'body.is-bball-touch .card{padding:16px 18px;max-height:96vh;overflow-y:auto;}',
    '@media (max-height:540px){',
    ' body.is-bball-touch .card{padding:12px 16px;}',
    ' body.is-bball-touch h1{margin:6px 0 2px;font-size:20px;}',
    ' body.is-bball-touch h2{margin:6px 0 2px;font-size:18px;}',
    ' body.is-bball-touch .sub{margin-bottom:8px;font-size:11px;}',
    ' body.is-bball-touch .rules{margin-bottom:10px;font-size:11px;line-height:1.45;}',
    ' body.is-bball-touch .rules li{padding:2px 0;}',
    ' body.is-bball-touch .btn{padding:9px;font-size:14px;}',
    ' body.is-bball-touch .foot{margin-top:8px;}',
    '}',

    '#bbTouch{position:fixed;inset:0;z-index:10;pointer-events:none;',
    ' font-family:"Microsoft YaHei",sans-serif;-webkit-user-select:none;user-select:none;',
    ' -webkit-tap-highlight-color:transparent;}',
    '#bbJoy{position:absolute;left:max(20px,env(safe-area-inset-left));',
    ' bottom:max(20px,env(safe-area-inset-bottom));width:118px;height:118px;border-radius:50%;',
    ' background:radial-gradient(circle,rgba(20,34,58,.42),rgba(8,14,26,.28));',
    ' border:2px solid rgba(159,176,200,.34);box-shadow:inset 0 0 24px rgba(0,0,0,.35);',
    ' pointer-events:auto;touch-action:none;}',
    '#bbJoyKnob{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px 0 0 -26px;',
    ' border-radius:50%;background:radial-gradient(circle at 35% 30%,rgba(120,170,255,.92),rgba(47,111,208,.82));',
    ' border:2px solid rgba(220,235,255,.55);box-shadow:0 6px 18px rgba(0,0,0,.45);',
    ' transform:translate(0,0);transition:transform .05s linear;}',
    '#bbBtns{position:absolute;right:max(18px,env(safe-area-inset-right));',
    ' bottom:max(18px,env(safe-area-inset-bottom));display:flex;align-items:flex-end;gap:12px;',
    ' pointer-events:none;}',
    '.bb-b{pointer-events:auto;touch-action:none;appearance:none;border:0;cursor:pointer;',
    ' display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.15;',
    ' border-radius:50%;color:#fff;font-weight:900;text-align:center;',
    ' text-shadow:0 2px 4px rgba(0,0,0,.55);box-shadow:0 8px 20px rgba(0,0,0,.42),inset 0 2px 0 rgba(255,255,255,.22);',
    ' transition:transform .06s ease,filter .06s ease;}',
    '.bb-b small{font-size:10px;font-weight:700;opacity:.86;margin-top:2px;}',
    '.bb-b.held,.bb-b:active{transform:scale(.92);filter:brightness(1.25);}',
    '.bb-k{width:62px;height:62px;font-size:14px;background:linear-gradient(160deg,#46587a,#26344f);',
    ' border:2px solid rgba(190,205,230,.35);}',
    '.bb-jump{width:70px;height:70px;font-size:14px;background:linear-gradient(160deg,#3f86ff,#1d4fb8);',
    ' border:2px solid rgba(190,220,255,.45);}',
    '.bb-shot{width:84px;height:84px;font-size:16px;background:linear-gradient(160deg,#ffb15a,#ef741f);',
    ' border:2px solid rgba(255,226,170,.55);}',
    '@media (max-height:430px){',
    ' #bbJoy{width:96px;height:96px;} #bbJoyKnob{width:44px;height:44px;margin:-22px 0 0 -22px;}',
    ' .bb-k{width:54px;height:54px;font-size:12px;} .bb-jump{width:60px;height:60px;font-size:12px;}',
    ' .bb-shot{width:72px;height:72px;font-size:14px;} #bbBtns{gap:9px;}',
    '}',
    '#bbRotate{display:none;position:fixed;inset:0;z-index:30;background:rgba(5,8,15,.94);',
    ' color:#e8eef8;align-items:center;justify-content:center;flex-direction:column;gap:16px;',
    ' font-family:"Microsoft YaHei",sans-serif;text-align:center;padding:24px;}',
    '#bbRotate .phone{font-size:54px;animation:bbRot 1.5s ease-in-out infinite;}',
    '#bbRotate b{font-size:18px;letter-spacing:.12em;}',
    '#bbRotate span{font-size:13px;color:#9fb0c8;}',
    '@keyframes bbRot{0%,35%{transform:rotate(0)}65%,100%{transform:rotate(90deg)}}',
    '#bbRotate .bb-fs{appearance:none;border:0;cursor:pointer;border-radius:14px;padding:14px 24px;',
    ' font:900 15px/1.2 "Microsoft YaHei",sans-serif;color:#3a1d08;',
    ' background:linear-gradient(135deg,#ffd45e,#ff944d);box-shadow:0 12px 30px rgba(255,150,60,.38);}',
    '#bbRotate .bb-fs-hint{font-size:11.5px;line-height:1.7;color:#9fb0c8;max-width:320px;}',
    '#bbFs{position:absolute;left:22px;bottom:150px;width:42px;height:42px;border-radius:12px;',
    ' pointer-events:auto;touch-action:none;cursor:pointer;color:#ffe9d2;font-size:18px;',
    ' background:rgba(30,22,14,.55);border:1px solid rgba(255,190,120,.38);',
    ' box-shadow:0 6px 18px rgba(0,0,0,.35);backdrop-filter:blur(8px);}',
    '#bbFs:active{transform:scale(.92);background:rgba(240,116,31,.85);color:#fff;}',
    '@media (max-height:430px){#bbFs{left:18px;bottom:116px;width:36px;height:36px;font-size:16px;}}',
    '@media (orientation:portrait){body.is-bball-touch #bbRotate{display:flex;} body.is-bball-touch #bbFs{display:none;}}'
  ].join('\n');
  document.head.appendChild(style);

  document.body.classList.add('is-bball-touch');

  // ---------- DOM ----------
  var touch = document.createElement('div');
  touch.id = 'bbTouch';
  touch.innerHTML =
    '<button id="bbFs" type="button" aria-label="全屏横屏">⛶</button>' +
    '<div id="bbJoy"><div id="bbJoyKnob"></div></div>' +
    '<div id="bbBtns">' +
      '<button class="bb-b bb-k" type="button" data-k="k">传球<small>换人</small></button>' +
      '<button class="bb-b bb-jump" type="button" data-k=" ">跳投<small>扣篮</small></button>' +
      '<button class="bb-b bb-shot" type="button" data-k="j">投篮<small>抢断</small></button>' +
    '</div>';
  document.body.appendChild(touch);

  var rotate = document.createElement('div');
  rotate.id = 'bbRotate';
  rotate.innerHTML =
    '<div class="phone">📱</div><b>请横握手机</b>' +
    '<button class="bb-fs" type="button">⛶ 全屏并锁定横屏</button>' +
    '<span class="bb-fs-hint">安卓 Chrome / Edge 效果最好；iPhone 请手动横握，或添加到主屏幕后打开。</span>';
  if (params.get('rotate') !== '0') document.body.appendChild(rotate);

  // ---------- 全屏 + 横屏锁定 ----------
  // 优先让父页面整页全屏：篮球 iframe 全屏会盖住外层“返回校园”按钮。
  function parentFsApi() {
    try {
      if (window.parent && window.parent !== window && window.parent.__dhFullscreen) {
        return window.parent.__dhFullscreen;
      }
    } catch (e) {}
    return null;
  }
  function selfFsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function parentFsElement() {
    try {
      var d = window.parent && window.parent.document;
      return !!(d && (d.fullscreenElement || d.webkitFullscreenElement));
    } catch (e) { return false; }
  }
  function requestFs() {
    var el = document.documentElement;
    if (el.requestFullscreen) return el.requestFullscreen();
    if (el.webkitRequestFullscreen) {
      try { el.webkitRequestFullscreen(); return Promise.resolve(); } catch (e) { return Promise.reject(e); }
    }
    return Promise.reject(new Error('fullscreen unsupported'));
  }
  function lockLandscape() {
    try {
      var o = window.screen && window.screen.orientation;
      if (o && o.lock) { var p = o.lock('landscape'); if (p && p.catch) p.catch(function () {}); }
    } catch (e) {}
  }
  function enterFs() {
    var api = parentFsApi();
    if (api) { api.enter(); return; }
    var hint = rotate.querySelector('.bb-fs-hint');
    requestFs().then(function () {
      lockLandscape();
      if (hint) hint.textContent = '已进入全屏；若未自动转横，请手动旋转手机。';
    }).catch(function () {
      if (hint) hint.textContent = '当前浏览器不允许网页锁向，请手动横握；iPhone 可添加到主屏幕后打开。';
    });
  }
  function exitFs() {
    var api = parentFsApi();
    if (api) { api.exit(); return; }
    try {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (e) {}
  }
  function toggleFs() {
    if (parentFsApi()) { if (parentFsElement()) exitFs(); else enterFs(); return; }
    if (selfFsElement()) exitFs(); else enterFs();
  }
  function syncFsIcon() {
    var on = parentFsApi() ? parentFsElement() : !!selfFsElement();
    fsBtn.textContent = on ? '🗗' : '⛶';
  }
  var fsBtn = touch.querySelector('#bbFs');
  fsBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); }, { passive: false });
  fsBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggleFs(); });
  var rotateFsBtn = rotate.querySelector('.bb-fs');
  if (rotateFsBtn) rotateFsBtn.addEventListener('click', function (e) {
    e.preventDefault(); e.stopPropagation(); enterFs();
  });
  document.addEventListener('fullscreenchange', syncFsIcon);
  document.addEventListener('webkitfullscreenchange', syncFsIcon);
  try {
    if (window.parent && window.parent.document) {
      window.parent.document.addEventListener('fullscreenchange', syncFsIcon);
      window.parent.document.addEventListener('webkitfullscreenchange', syncFsIcon);
    }
  } catch (e) {}

  // ---------- 合成键盘 ----------
  function sendKey(type, key) {
    var ev;
    try {
      ev = new KeyboardEvent(type, { key: key, bubbles: true, cancelable: true });
    } catch (e) {
      try {
        ev = document.createEvent('KeyboardEvent');
        ev.initKeyboardEvent(type, true, true, window, key, 0, '', false, '');
      } catch (e2) { return; }
    }
    window.dispatchEvent(ev);
  }

  // ---------- 摇杆（八方向，数字移动） ----------
  var joy = touch.querySelector('#bbJoy');
  var knob = touch.querySelector('#bbJoyKnob');
  var joyId = null, cx = 0, cy = 0;
  var dirs = { left: false, right: false, up: false, down: false };
  var RADIUS = 42, DEAD = 0.30;

  function setDir(name, on) {
    if (dirs[name] === on) return;
    dirs[name] = on;
    sendKey(on ? 'keydown' : 'keyup', KEYS[name]);
  }

  function updateJoy(clientX, clientY) {
    var dx = clientX - cx, dy = clientY - cy;
    var len = Math.hypot(dx, dy);
    if (len > RADIUS) { dx = dx / len * RADIUS; dy = dy / len * RADIUS; }
    knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    var nx = dx / RADIUS, ny = dy / RADIUS;
    setDir('left', nx < -DEAD);
    setDir('right', nx > DEAD);
    setDir('up', ny < -DEAD);
    setDir('down', ny > DEAD);
  }

  function resetJoy() {
    joyId = null;
    knob.style.transform = 'translate(0,0)';
    setDir('left', false); setDir('right', false);
    setDir('up', false); setDir('down', false);
  }

  joy.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (joyId !== null) return;
    joyId = e.pointerId;
    var r = joy.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    try { joy.setPointerCapture(e.pointerId); } catch (_) {}
    updateJoy(e.clientX, e.clientY);
  });
  joy.addEventListener('pointermove', function (e) {
    if (e.pointerId !== joyId) return;
    e.preventDefault();
    updateJoy(e.clientX, e.clientY);
  });
  joy.addEventListener('pointerup', function (e) {
    if (e.pointerId === joyId) resetJoy();
  });
  joy.addEventListener('pointercancel', resetJoy);
  joy.addEventListener('lostpointercapture', resetJoy);

  // ---------- 动作按钮 ----------
  var heldButtons = [];
  var buttons = Array.prototype.slice.call(touch.querySelectorAll('.bb-b'));

  function releaseButton(btn) {
    if (!btn.__held) return;
    btn.__held = false;
    btn.classList.remove('held');
    sendKey('keyup', btn.dataset.k);
  }

  buttons.forEach(function (btn) {
    btn.__held = false;
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (btn.__held) return;
      btn.__held = true;
      btn.classList.add('held');
      heldButtons.push(btn);
      try { btn.setPointerCapture(e.pointerId); } catch (_) {}
      sendKey('keydown', btn.dataset.k);
    });
    btn.addEventListener('pointerup', function (e) { e.preventDefault(); releaseButton(btn); });
    btn.addEventListener('pointercancel', function () { releaseButton(btn); });
    btn.addEventListener('lostpointercapture', function () { releaseButton(btn); });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  });

  function releaseAll() {
    resetJoy();
    buttons.forEach(releaseButton);
    heldButtons.length = 0;
  }
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) releaseAll();
  });
})();
