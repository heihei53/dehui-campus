/* ===== 手机基础触控适配 mobile-touch.js v20261227z56-touch-snow-turn =====
 * 目标：手机能打开、能漫游、能靠近 NPC 按“交互”。
 * 做法（不改动压缩主程序）：
 *  - 复用 __campus.keys（即主程序按键表 Bt）写 W/A/S/D/Space/Shift；
 *  - 让 PointerLockControls 在触屏下进入“伪锁定”（isLocked=true + lock 事件），
 *    移动函数 Ax 与跳跃逻辑才会运行；滑动视角合成 mousemove；
 *  - 左下浮动摇杆，右下 跳/交互(E)/退出 按钮；
 *  - 交互统一派发 KeyE（快跑/雪人/篮球/扇子舞/长椅均听 E + 距离判定）；
 *  - 移动端限制 DPR、关实时阴影，提供 FPS/帧时浮层用于真机测帧率发热。
 * 桌面键鼠不受影响；?touch=1 可强制开启，?touch=0 关闭，?hq=1 保留高画质。
 */
(function () {
  'use strict';
  if (window.__dhMobileLoaded) return;
  window.__dhMobileLoaded = true;

  var params = new URLSearchParams(location.search);
  var UA = navigator.userAgent || '';
  var coarse = false;
  try { coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches; } catch (e) {}
  var mobileUA = /Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(UA);
  var smallScreen = Math.min(screen.width || innerWidth, innerWidth) < 860;
  var ENABLED = params.get('touch') === '1' ||
    (params.get('touch') !== '0' && (mobileUA || (coarse && smallScreen)));
  if (!ENABLED) return;

  var HQ = params.get('hq') === '1';
  var SHOW_FPS = params.get('fps') !== '0' &&
    (params.get('fps') === '1' || localStorage.getItem('dh-fps') !== '0');
  var LOOK_SENS = 1.55;          // 触屏滑动 -> 鼠标位移倍率
  var JOY_DEAD = 0.22;           // 摇杆死区
  var RUN_FULL = 0.93;           // 推满触发疾跑
  // 仅横握：真机（移动UA/粗指针）竖屏时提示旋转；?rotate=0 关闭，?rotate=1 强制
  var ROTATE_LOCK = params.get('rotate') !== '0' &&
    (mobileUA || coarse || params.get('rotate') === '1');

  // ---------- 样式 ----------
  var style = document.createElement('style');
  style.id = 'dh-mobile-style';
  style.textContent = [
    'html,body{-webkit-text-size-adjust:100%;}',
    'body.is-touch{overscroll-behavior:none;-webkit-tap-highlight-color:transparent;}',
    'body.is-touch #app canvas{touch-action:none;}',
    // 开始页/通用按钮在手机上更好点
    '@media (max-width:820px){',
    '  #walkEntryRow{bottom:calc(34px + env(safe-area-inset-bottom))!important;gap:12px!important;}',
    '  #walkEntryRow button{padding:15px 22px!important;font-size:15px!important;}',
    '  #viewbar{bottom:calc(96px + env(safe-area-inset-bottom))!important;flex-wrap:wrap;max-width:94vw;}',
    '  #weatherBar{top:calc(64px + env(safe-area-inset-top))!important;}',
    '  #runTip,#snowTip,[id$="Tip"]{bottom:calc(168px + env(safe-area-inset-bottom))!important;max-width:86vw;white-space:normal!important;text-align:center;}',
    '  #crosshair{opacity:.55;}',
    '}',
    // 触屏没有“指针锁定暂停”，不显示“点击继续”遮罩
    'body.is-touch.walking #pauseMask{display:none!important;}',
    // 触控层
    '#dhTouchUI{position:fixed;inset:0;z-index:32;pointer-events:none;user-select:none;-webkit-user-select:none;}',
    '#dhJoyZone{position:absolute;left:0;bottom:0;width:46%;height:52%;pointer-events:auto;touch-action:none;}',
    '#dhJoyBase{position:absolute;left:calc(env(safe-area-inset-left) + clamp(48px,7vw,84px));',
    '  bottom:calc(env(safe-area-inset-bottom) + clamp(34px,5vh,54px));width:128px;height:128px;border-radius:50%;',
    '  background:radial-gradient(circle,rgba(255,255,255,.08),rgba(255,255,255,.03));',
    '  border:2px solid rgba(255,255,255,.22);box-shadow:0 8px 30px rgba(0,0,0,.18);',
    '  display:block;pointer-events:none;transition:border-color .12s,background .12s;}',
    '#dhJoyBase.active{border-color:rgba(255,255,255,.42);',
    '  background:radial-gradient(circle,rgba(255,255,255,.14),rgba(255,255,255,.05));}',
    '.dh-joy-arr{position:absolute;color:rgba(255,255,255,.34);font:800 9px/1 "Microsoft YaHei",sans-serif;pointer-events:none;}',
    '.dh-ja-u{top:8px;left:50%;transform:translateX(-50%)}',
    '.dh-ja-d{bottom:8px;left:50%;transform:translateX(-50%)}',
    '.dh-ja-l{left:9px;top:50%;transform:translateY(-50%)}',
    '.dh-ja-r{right:9px;top:50%;transform:translateY(-50%)}',
    '#dhJoyKnob{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;',
    '  background:radial-gradient(circle at 35% 30%,rgba(245,248,252,.42),rgba(190,205,220,.16));',
    '  border:2px solid rgba(255,255,255,.34);box-shadow:0 6px 18px rgba(0,0,0,.20);',
    '  backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);}',
    '#dhBtns{position:absolute;right:calc(env(safe-area-inset-right) + clamp(40px,6vw,74px));',
    '  bottom:calc(env(safe-area-inset-bottom) + clamp(34px,5vh,54px));display:flex;flex-direction:column;align-items:center;gap:14px;pointer-events:none;}',
    '  #dhBtnRow{display:flex;gap:14px;align-items:flex-end;}',
    '.dhBtn{pointer-events:auto;touch-action:none;border:none;border-radius:50%;color:#fff;',
    '  font-family:inherit;font-weight:800;display:flex;flex-direction:column;align-items:center;justify-content:center;',
    '  box-shadow:0 10px 26px rgba(0,0,0,.32);border:2px solid rgba(255,255,255,.35);cursor:pointer;}',
    '.dhBtn:active{transform:scale(.92);filter:brightness(1.15);}',
    '#dhInteract{width:84px;height:84px;font-size:15px;line-height:1.15;',
    '  background:linear-gradient(145deg,#ffb347,#ff7a3d);}',
    '#dhInteract .e{font-size:22px;}',
    '#dhInteract.ready{background:linear-gradient(145deg,#5be08a,#1fae57);',
    '  box-shadow:0 0 0 6px rgba(91,224,138,.22),0 10px 26px rgba(0,0,0,.32);}',
    '#dhJump{width:70px;height:70px;font-size:14px;color:rgba(255,255,255,.86);',
    '  background:rgba(226,232,240,.14);border-color:rgba(255,255,255,.30);',
    '  box-shadow:0 8px 22px rgba(0,0,0,.20),inset 0 1px 0 rgba(255,255,255,.16);',
    '  backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}',
    '  #dhJump:active{background:rgba(255,255,255,.24);}',
    '#dhQuit{width:auto;min-width:58px;height:46px;padding:0 14px;font-size:13px;border-radius:14px;' +
    '  background:linear-gradient(145deg,#8b949e,#5d6670);border:1px solid rgba(255,255,255,.22);color:#fff;}',
    'body:not(.walking) #dhTouchUI{display:none!important;}',
    'body.running #dhTouchUI,body.bball-active #dhTouchUI,body.fan-active #dhTouchUI,',
    'body.fan-dialog #dhTouchUI,',
    'body.bball-dialog #dhTouchUI,',
    'body.snow-active #dhTouchUI,body.snow-dialog #dhTouchUI,body.dh-minigame #dhTouchUI{display:none!important;}',
    // FPS
    '#dhFps{position:fixed;z-index:60;left:calc(10px + env(safe-area-inset-left));',
    '  top:calc(10px + env(safe-area-inset-top));padding:6px 10px;border-radius:10px;',
    '  background:rgba(20,26,32,.55);color:#cfe8ff;font:700 11px/1.4 ui-monospace,Menlo,Consolas,monospace;',
    '  backdrop-filter:blur(6px);pointer-events:auto;max-width:46vw;}',
    '#dhFps.warn{color:#ffd27a;}#dhFps.bad{color:#ff9a9a;}',
    '#dhFps small{display:block;color:rgba(220,235,255,.72);font-weight:600;}',
    // FPS 移到顶部居中，给左上小地图让位
    'body.is-touch #dhFps{left:50%!important;top:calc(8px + env(safe-area-inset-top))!important;',
    '  transform:translateX(-50%);max-width:42vw;text-align:center;}',
    // ---------- 右上折叠坞（天气/位置/工具/声音） ----------
    '#dhMobileDock{position:fixed;z-index:46;top:calc(10px + env(safe-area-inset-top));',
    '  right:calc(10px + env(safe-area-inset-right));display:flex;flex-direction:column;align-items:flex-end;gap:8px;}',
    '#dhDockRow{display:flex;gap:8px;}',
    '.dhDockBtn{width:46px;height:46px;border-radius:14px;border:1px solid rgba(255,255,255,.22);',
    '  background:rgba(40,28,32,.62);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);',
    '  color:#ffe6c4;font-size:20px;display:flex;align-items:center;justify-content:center;',
    '  box-shadow:0 8px 22px rgba(20,10,10,.32);cursor:pointer;}',
    '.dhDockBtn.on{background:linear-gradient(135deg,#ef9a5f,#e0694f);color:#fff;}',
    '#dhMobileDock #soundBtn{position:static!important;top:auto!important;right:auto!important;',
    '  width:46px;height:46px;border-radius:14px;margin:0;}',
    '.dh-panel{display:none;min-width:168px;max-width:78vw;padding:6px;border-radius:16px;',
    '  background:rgba(40,28,32,.72);border:1px solid rgba(255,255,255,.14);',
    '  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 14px 36px rgba(20,10,10,.4);}',
    '.dh-panel.show{display:block;}',
    // 被收编的原工具条：去掉自身定位/背景，改为面板内竖排大按钮
    'body.is-touch .dh-panel #weatherBar,',
    'body.is-touch .dh-panel #viewbar,',
    'body.is-touch .dh-panel #tools{position:static!important;transform:none!important;top:auto!important;',
    '  left:auto!important;right:auto!important;bottom:auto!important;margin:0!important;padding:0!important;',
    '  background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0!important;',
    '  display:flex!important;flex-direction:column!important;flex-wrap:nowrap!important;gap:6px!important;max-width:none!important;}',
    'body.is-touch .dh-panel #tools{flex-direction:row!important;}',
    'body.is-touch .dh-panel #weatherBar button,',
    'body.is-touch .dh-panel #viewbar button{width:100%;padding:13px 16px!important;font-size:15px!important;',
    '  text-align:left;border-radius:11px!important;white-space:nowrap;}',
    'body.is-touch .dh-panel #tools .iconbtn{width:52px;height:48px;}',
    // 漫游时保留右上功能坞，并把“返回”收进同一排；小游戏使用各自的退出按钮。
    'body.is-touch.walking #dhMobileDock{display:flex!important;}',
    'body.is-touch.running #dhMobileDock,body.is-touch.bball-active #dhMobileDock,body.is-touch.bball-dialog #dhMobileDock,',
    'body.is-touch.fan-active #dhMobileDock,body.is-touch.fan-dialog #dhMobileDock,body.is-touch.snow-active #dhMobileDock,',
    'body.is-touch.snow-dialog #dhMobileDock,body.is-touch.dh-minigame #dhMobileDock{display:none!important;}',
    // 扇舞有自己的左右判定轨；隐藏漫游摇杆和动作键，避免与判定圈叠成黑芯/杂影。
    'body.is-touch.fan-active #dhJoyZone,body.is-touch.fan-active #dhBtns,',
    'body.is-touch.fan-dialog #dhJoyZone,body.is-touch.fan-dialog #dhBtns{display:none!important;}',
    '#dhMobileDock #dhQuit{display:none;}',
    'body.is-touch.walking #dhMobileDock #dhQuit{display:inline-flex;align-items:center;justify-content:center;}',
    // ---------- 小地图缩小到左上 ----------
    // 注意：minimap.js 的小 canvas 没有 id，不能用 #dhMiniCanvas，必须用 #dhMiniWrap canvas。
    // 否则高 DPR 手机上 canvas 按位图尺寸(168*dpr)布局，会大到近半屏。
    'body.is-touch #dhMiniWrap{top:calc(8px + env(safe-area-inset-top))!important;',
    '  left:calc(8px + env(safe-area-inset-left))!important;width:78px!important;z-index:31!important;}',
    'body.is-touch #dhMiniWrap>canvas{width:78px!important;height:78px!important;}',
    'body.is-touch .dh-mini-cap{display:none!important;}',
    'body.is-touch #dhBigMap .dh-map-panel{width:94vw!important;max-width:94vw!important;',
    '  height:82vh!important;max-height:82vh!important;}',
    // 隐藏桌面键位说明卡（WASD/鼠标/Esc/Q）
    'body.is-touch #walkHud .hint{display:none!important;}',
    // 去掉右下角常驻 E 交互键（改为点按屏幕上的交互提示胶囊）
    'body.is-touch #dhInteract{display:none!important;}',
    // 靠近后出现的交互提示：做成醒目的可点胶囊（点它=按 E）
    'body.is-touch .dh-tap-e{pointer-events:auto!important;cursor:pointer;',
    '  outline:3px solid rgba(255,209,102,.95)!important;outline-offset:3px;',
    '  box-shadow:0 12px 30px rgba(0,0,0,.42),0 0 22px rgba(255,176,64,.45)!important;',
    '  filter:brightness(1.08);}',
    'body.is-touch .dh-tap-e:active{filter:brightness(1.28);}',
    'body.is-touch .dh-tap-e .key{display:none!important;}',
    'body.is-touch .dh-tap-e::after{content:" 👆 点按";font-weight:900;color:#ffd45e;white-space:nowrap;}',
    // ---------- 竖屏旋转提示 ----------
    '#dhRotate{display:none;position:fixed;inset:0;z-index:9999;flex-direction:column;',
    '  align-items:center;justify-content:center;gap:20px;text-align:center;padding:28px;',
    '  background:radial-gradient(circle at 50% 34%,#3b2c31,#161115 72%);color:#ffe6c4;}',
    'body.is-touch.dh-portrait #dhRotate{display:flex;}',
    '#dhRotate .ricon{font-size:66px;line-height:1;animation:dhRot 1.5s ease-in-out infinite;}',
    '#dhRotate .rt{font-size:22px;font-weight:900;letter-spacing:1px;}',
    '#dhRotate .rs{font-size:14px;line-height:1.7;color:rgba(255,230,196,.72);max-width:320px;}',
    '#dhRotate .fsbtn{appearance:none;border:0;cursor:pointer;border-radius:15px;padding:15px 26px;',
    '  font:900 16px/1.2 "Microsoft YaHei",sans-serif;color:#3a1d08;',
    '  background:linear-gradient(135deg,#ffd45e,#ff944d);box-shadow:0 12px 30px rgba(255,150,60,.38);}',
    '#dhRotate .fsbtn:active{transform:scale(.96);}',
    '#dhRotate .fshint{font-size:12px;line-height:1.7;color:rgba(255,230,196,.58);max-width:330px;}',
    '#dhFsDock{font-size:19px;}',
    'html:fullscreen,html:-webkit-full-screen{width:100%;height:100%;background:#000;}',
    'html:fullscreen body,html:-webkit-full-screen body{width:100%;height:100%;overflow:hidden;}',
    '@keyframes dhRot{0%,35%{transform:rotate(0)}70%,100%{transform:rotate(90deg)}}',
    // ---------- 横屏矮高度紧凑化（手机横握高约 360~430px） ----------
    '@media (orientation:landscape) and (max-height:520px){',
    '  body.is-touch #dhJoyBase{left:calc(env(safe-area-inset-left) + clamp(34px,5.2vw,58px));',
    '    bottom:calc(env(safe-area-inset-bottom) + clamp(22px,4.2vh,34px));width:104px;height:104px;}',
    '  body.is-touch #dhJoyKnob{width:46px;height:46px;margin:-23px 0 0 -23px;}',
    '  body.is-touch #dhJoyZone{width:42%;height:60%;}',
    '  body.is-touch #dhBtns{right:calc(env(safe-area-inset-right) + clamp(28px,4.6vw,52px));',
    '    bottom:calc(env(safe-area-inset-bottom) + clamp(22px,4.2vh,34px));gap:8px;}',
    '  body.is-touch #dhBtnRow{gap:10px;}',
    '  body.is-touch #dhJump{width:60px;height:60px;font-size:13px;}',
    '  body.is-touch #dhMobileDock #dhQuit{width:auto;min-width:48px;height:40px;padding:0 11px;font-size:12px;border-radius:12px;}',
    '  body.is-touch #dhMiniWrap{width:62px!important;}',
    '  body.is-touch #dhMiniWrap>canvas{width:62px!important;height:62px!important;}',
    '  body.is-touch #dhMobileDock{top:calc(6px + env(safe-area-inset-top));',
    '    right:calc(8px + env(safe-area-inset-right));gap:6px;}',
    '  body.is-touch .dhDockBtn,',
    '  body.is-touch #dhMobileDock #soundBtn{width:40px;height:40px;font-size:18px;border-radius:12px;}',
    '  body.is-touch .dh-panel{min-width:150px;padding:5px;}',
    '  body.is-touch .dh-panel #weatherBar button,',
    '  body.is-touch .dh-panel #viewbar button{padding:10px 13px!important;font-size:14px!important;}',
    '  body.is-touch #dhFps{font-size:10px;padding:4px 8px;}',
    '  body.is-touch .dh-tap-e{margin-bottom:6px;}',
    '}'
  ].join('\n');
  document.head.appendChild(style);
  document.body.classList.add('is-touch');

  // ---------- DOM ----------
  var ui = document.createElement('div');
  ui.id = 'dhTouchUI';
  ui.innerHTML =
    '<div id="dhJoyZone"><div id="dhJoyBase">' +
      '<i class="dh-joy-arr dh-ja-u">▲</i><i class="dh-joy-arr dh-ja-l">◀</i>' +
      '<i class="dh-joy-arr dh-ja-r">▶</i><i class="dh-joy-arr dh-ja-d">▼</i>' +
      '<div id="dhJoyKnob"></div></div></div>' +
    '<div id="dhBtns">' +
    '  <div id="dhBtnRow">' +
    '    <button class="dhBtn" id="dhQuit" type="button">返回</button>' +
    '    <button class="dhBtn" id="dhJump" type="button">跳</button>' +
    '    <button class="dhBtn" id="dhInteract" type="button"><span class="e">E</span><span>交互</span></button>' +
    '  </div>' +
    '</div>';
  document.body.appendChild(ui);

  // ---------- 竖屏旋转提示（仅横握） ----------
  var rotateEl = document.createElement('div');
  rotateEl.id = 'dhRotate';
  rotateEl.innerHTML =
    '<div class="ricon">📱</div>' +
    '<div class="rt">请横握手机</div>' +
    '<div class="rs">旋转到横向，或点下面按钮进入全屏并尝试锁定横屏</div>' +
    '<button id="dhFsRotate" class="fsbtn" type="button">⛶ 全屏并锁定横屏</button>' +
    '<div class="fshint" id="dhFsHint">安卓 Chrome / Edge 效果最好；iPhone 需手动横握，或添加到主屏幕后打开。</div>';
  document.body.appendChild(rotateEl);

  // ---------- 全屏 + 横屏锁定（必须由点击手势触发） ----------
  function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function requestFullscreen() {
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
      if (o && typeof o.lock === 'function') {
        var p = o.lock('landscape');
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {}
  }
  function unlockOrientation() {
    try {
      var o = window.screen && window.screen.orientation;
      if (o && typeof o.unlock === 'function') o.unlock();
    } catch (e) {}
  }
  function enterLandscapeFullscreen() {
    var hint = document.getElementById('dhFsHint');
    return requestFullscreen().then(function () {
      lockLandscape();
      if (hint) hint.textContent = '已进入全屏；若画面没有自动转横，请手动旋转手机。';
    }).catch(function () {
      if (hint) hint.textContent = '当前浏览器不允许网页锁向：请手动横握；iPhone 可用 Safari「分享 → 添加到主屏幕」后从桌面打开。';
    });
  }
  function exitFullscreen() {
    try {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (e) {}
    unlockOrientation();
  }
  function toggleFullscreen() {
    if (fsElement()) exitFullscreen();
    else enterLandscapeFullscreen();
  }
  window.__dhFullscreen = {
    enter: enterLandscapeFullscreen,
    exit: exitFullscreen,
    toggle: toggleFullscreen
  };
  rotateEl.querySelector('#dhFsRotate').addEventListener('click', function (e) {
    e.preventDefault(); e.stopPropagation();
    enterLandscapeFullscreen();
  });
  document.addEventListener('fullscreenchange', updateFsIcon);
  document.addEventListener('webkitfullscreenchange', updateFsIcon);
  function updateFsIcon() {
    var b = document.getElementById('dhFsDock');
    if (b) {
      var on = !!fsElement();
      b.textContent = on ? '🗗' : '⛶';
      b.setAttribute('aria-label', on ? '退出全屏' : '全屏横屏');
      b.classList.toggle('on', on);
    }
  }
  var portraitMQ = window.matchMedia ? window.matchMedia('(orientation: portrait)') : null;
  function isPortrait() {
    if (portraitMQ) return portraitMQ.matches;
    return window.innerHeight > window.innerWidth;
  }
  function updateOrientation() {
    var locked = ROTATE_LOCK && isPortrait();
    document.body.classList.toggle('dh-portrait', !!locked);
    if (locked) { try { if (typeof clearMoveKeys === 'function') clearMoveKeys(); } catch (e) {} }
  }
  if (portraitMQ) {
    if (portraitMQ.addEventListener) portraitMQ.addEventListener('change', updateOrientation);
    else if (portraitMQ.addListener) portraitMQ.addListener(updateOrientation);
  }
  window.addEventListener('orientationchange', function () { setTimeout(updateOrientation, 140); });
  window.addEventListener('resize', updateOrientation);
  updateOrientation();

  var joyZone = ui.querySelector('#dhJoyZone');
  var joyBase = ui.querySelector('#dhJoyBase');
  var joyKnob = ui.querySelector('#dhJoyKnob');
  var btnJump = ui.querySelector('#dhJump');
  var btnInteract = ui.querySelector('#dhInteract');
  var btnQuit = ui.querySelector('#dhQuit');

  var fpsEl = document.createElement('div');
  fpsEl.id = 'dhFps';
  fpsEl.innerHTML = '<span id="dhFpsVal">-- FPS</span><small id="dhFpsSub"></small>';
  document.body.appendChild(fpsEl);
  fpsEl.addEventListener('click', function () {
    var hide = fpsEl.style.display !== 'none';
    localStorage.setItem('dh-fps', hide ? '0' : '1');
    fpsEl.style.display = hide ? 'none' : 'block';
  });
  if (!SHOW_FPS) fpsEl.style.display = 'none';

  // ---------- 状态 ----------
  var C = null, keys = null, controls = null;
  var joyId = null, joyCX = 0, joyCY = 0, joyX = 0, joyY = 0, joyMax = 50;
  var lookId = null, lookX = 0, lookY = 0, lookMoved = 0, lookT0 = 0, lookTarget = null;
  var jumpHeld = false;

  function isGameActive() {
    var b = document.body.classList;
    if (b.contains('running') || b.contains('bball-active') ||
        b.contains('fan-active') || b.contains('snow-active') ||
        b.contains('snow-dialog') || b.contains('farm-dialog') ||
        b.contains('dh-minigame')) return true;
    try { if (window.RunGame && window.RunGame.active) return true; } catch (e) {}
    try {
      var bb = window.__dhBballEntry;
      if (bb && (bb.active || bb.dialogOpen)) return true;
    } catch (e) {}
    try {
      var fd = window.__dhFanDance;
      if (fd && (fd.active || fd.dialogOpen)) return true;
    } catch (e) {}
    try {
      var si = window.__snowGame && window.__snowGame.info && window.__snowGame.info();
      if (si && (si.active || si.running || si.dialogOpen)) return true;
    } catch (e) {}
    try {
      var fm = window.__dhFarmGame;
      if (fm && fm.dialogOpen) return true;
    } catch (e) {}
    return false;
  }

  function clearMoveKeys() {
    if (!keys) return;
    ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
     'ShiftLeft', 'ShiftRight', 'Space'].forEach(function (k) {
      try { keys[k] = false; } catch (e) {}
    });
  }

  // ---------- 摇杆 ----------
  function joyStart(e) {
    if (joyId !== null) return;
    var t = e.changedTouches ? e.changedTouches[0] : e;
    joyId = t.identifier === undefined ? 'mouse' : t.identifier;
    // 固定摇杆：底座始终停在左下角；拖动原点取本次手指按下位置，避免旋钮起跳。
    joyCX = t.clientX;
    joyCY = t.clientY;
    joyMax = Math.max(28, joyBase.clientWidth * 0.39);
    joyBase.classList.add('active');
    joyMove(e);
    e.preventDefault();
  }
  function joyMove(e) {
    if (joyId === null) return;
    var t = null, list = e.changedTouches || [];
    for (var i = 0; i < list.length; i++) {
      var id = list[i].identifier === undefined ? 'mouse' : list[i].identifier;
      if (id === joyId) { t = list[i]; break; }
    }
    if (!t && e.clientX !== undefined && joyId === 'mouse') t = e;
    if (!t) return;
    var dx = t.clientX - joyCX, dy = t.clientY - joyCY;
    var max = joyMax || 50, len = Math.hypot(dx, dy);
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    joyX = dx / max; joyY = dy / max; // 上推为负
    joyKnob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    e.preventDefault();
  }
  function joyEnd() {
    joyId = null; joyX = 0; joyY = 0;
    joyKnob.style.transform = 'translate(0,0)';
    joyBase.classList.remove('active');
    applyMoveKeys();
  }
  joyZone.addEventListener('touchstart', joyStart, { passive: false });
  joyZone.addEventListener('touchmove', joyMove, { passive: false });
  joyZone.addEventListener('touchend', joyEnd, { passive: false });
  joyZone.addEventListener('touchcancel', joyEnd, { passive: false });

  function applyMoveKeys() {
    if (!keys) return;
    var fwd = -joyY, strafe = joyX;
    var mag = Math.hypot(fwd, strafe);
    var up = mag > JOY_DEAD && fwd > JOY_DEAD * 0.6;
    var down = mag > JOY_DEAD && fwd < -JOY_DEAD * 0.6;
    var right = mag > JOY_DEAD && strafe > JOY_DEAD * 0.6;
    var left = mag > JOY_DEAD && strafe < -JOY_DEAD * 0.6;
    keys.KeyW = up; keys.KeyS = down; keys.KeyD = right; keys.KeyA = left;
    var run = mag >= RUN_FULL;
    keys.ShiftLeft = run && (up || down || left || right);
  }
  setInterval(function () {
    // 铲雪模式的 WASD 由 snow-touch.js 摇杆持续维护，不能在这里当校园摇杆残留清掉。
    var snowOwnsMove = document.body.classList.contains('snow-active');
    if (document.body.classList.contains('walking') && !isGameActive() && !snowOwnsMove) applyMoveKeys();
    else if (!snowOwnsMove && keys && (keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD)) clearMoveKeys();
  }, 50);

  // 守护：手机无真实指针锁，若进入漫游后 isLocked 被浏览器事件意外置回 false，补回伪锁。
  setInterval(function () {
    if (!C || !controls || !ENABLED) return;
    if (document.body.classList.contains('walking') && !isGameActive() && !controls.isLocked) {
      try {
        controls.isLocked = true;
        controls.dispatchEvent({ type: 'lock' });
      } catch (e) {}
    }
  }, 400);

  // ---------- 按钮 ----------
  function bindHold(btn, onDown, onUp) {
    function down(e) { e.preventDefault(); e.stopPropagation(); onDown(); }
    function up(e) { e.preventDefault(); e.stopPropagation(); onUp && onUp(); }
    btn.addEventListener('touchstart', down, { passive: false });
    btn.addEventListener('touchend', up, { passive: false });
    btn.addEventListener('touchcancel', up, { passive: false });
    btn.addEventListener('mousedown', down);
    btn.addEventListener('mouseup', up);
    btn.addEventListener('mouseleave', function () { if (jumpHeld) up(); });
  }
  bindHold(btnJump, function () {
    jumpHeld = true;
    if (keys) keys.Space = true;
  }, function () {
    jumpHeld = false;
    if (keys) keys.Space = false;
  });

  function pressE() {
    try {
      var ev = new KeyboardEvent('keydown', {
        code: 'KeyE', key: 'e', keyCode: 69, which: 69, bubbles: true, cancelable: true
      });
      window.dispatchEvent(ev);
      // 部分入口监听 document 捕获
      document.dispatchEvent(ev);
    } catch (e) {}
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
  }
  btnInteract.addEventListener('touchstart', function (e) { e.preventDefault(); e.stopPropagation(); pressE(); }, { passive: false });
  btnInteract.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); pressE(); });

  btnQuit.addEventListener('touchstart', function (e) {
    e.preventDefault(); e.stopPropagation();
    var b = document.getElementById('exitWalk');
    if (b) b.click();
  }, { passive: false });
  btnQuit.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); });

  // ---------- 滑动转视角 + 轻点合成鼠标点击 ----------
  function isControlTarget(t) {
    return !!(t && t.closest && t.closest(
      '#dhTouchUI,#dhFps,#dhMobileDock,#dhMiniWrap,#dhBigMap,button,a,input,select,textarea,#pauseMask,.panel,#walkEntryRow,#viewbar,#tools,#weatherBar,.modal,.dialog,.dh-map-panel,#fanDialog,#fanHUD,#fanResult,#bballDialog,#bballOverlay,#snowDialog,#snowHUD,#snowWin,#snowCine,[id$="Tip"],.dh-tap-e,[data-touch-stop]'
    ));
  }
  function sendMouseMove(dx, dy) {
    if (!document) return;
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
  function synthesizeClick(x, y, target) {
    var el = target;
    try { el = el || document.elementFromPoint(x, y); } catch (e) { el = null; }
    if (!el) return;
    ['mousedown', 'mouseup', 'click'].forEach(function (type) {
      var ev;
      try {
        ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window });
      } catch (e) { ev = { type: type, bubbles: true, clientX: x, clientY: y }; }
      el.dispatchEvent(ev);
    });
  }
  window.addEventListener('touchstart', function (e) {
    if (!document.body.classList.contains('walking') || isGameActive()) return;
    if (lookId !== null) return;
    var t = e.changedTouches[0];
    if (!t || isControlTarget(e.target)) return;
    lookId = t.identifier; lookX = t.clientX; lookY = t.clientY;
    lookMoved = 0; lookT0 = performance.now(); lookTarget = e.target;
  }, { passive: true, capture: true });

  window.addEventListener('touchmove', function (e) {
    if (lookId === null) return;
    var t = null;
    for (var i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookId) { t = e.changedTouches[i]; break; }
    }
    if (!t) return;
    var dx = t.clientX - lookX, dy = t.clientY - lookY;
    lookX = t.clientX; lookY = t.clientY;
    lookMoved += Math.abs(dx) + Math.abs(dy);
    if (lookMoved > 6) {
      sendMouseMove(dx * LOOK_SENS, dy * LOOK_SENS);
      if (e.cancelable) e.preventDefault(); // 阻止页面滚动/下拉刷新
    }
  }, { passive: false });

  function lookEnd(e) {
    if (lookId === null) return;
    var t = null;
    for (var i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookId) { t = e.changedTouches[i]; break; }
    }
    if (t && lookMoved < 12 && performance.now() - lookT0 < 350) {
      synthesizeClick(t.clientX, t.clientY, lookTarget);
    }
    lookId = null; lookTarget = null;
  }
  window.addEventListener('touchend', lookEnd, { passive: true, capture: true });
  window.addEventListener('touchcancel', function () { lookId = null; }, { passive: true });

  // ---------- 交互按钮高亮：任一已知提示出现 ----------
  var TIP_SEL = '#runTip.show,#snowTip.show,#fanTip.show,#bballTip.show,[id$="Tip"].show,[class*="tip"].show';
  function refreshInteractReady() {
    var ready = false;
    try {
      var nodes = document.querySelectorAll(TIP_SEL);
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (n.offsetParent !== null && getComputedStyle(n).display !== 'none') { ready = true; break; }
      }
    } catch (e) {}
    btnInteract.classList.toggle('ready', ready);
  }
  setInterval(refreshInteractReady, 250);

  // ---------- 交互提示条点按（替代常驻 E 键，不自动触发） ----------
  // 各入口（NPC/雪人/长椅/扇子舞/篮球/跑步…）靠近后会显示 *Tip 胶囊并监听 E。
  // 手机端把这类可见小胶囊标记为 .dh-tap-e，用户主动点它才派发 E，避免路过自动进游戏。
  var TAP_SEL = '[id$="Tip"],[id*="tip"],[class*="tip"],[class*="prompt"],[id*="Prompt"],[class*="interact"]';
  var TAP_RE = /按\s*E|交互|交谈|对话|聊聊|坐下|起身|休息|进入|参加|挑战|开始|玩|跳舞|扇子|篮球|快跑|跑步|雪人|铲雪|堆放|投篮|报名|采摘|交付|领取订单|劳动老师|收购/;
  var lastTapE = 0;
  function isTapPrompt(n) {
    if (!n || n === btnInteract) return false;
    if (n.closest('#dhTouchUI,#dhFps,#dhMobileDock,#dhMiniWrap,#dhBigMap,#walkHud')) return false;
    // 对话框/结算/小游戏全屏层内的元素不算“靠近提示胶囊”
    if (n.closest('.modal,.dialog,[role="dialog"],.panel,#snowDialog,#snowHUD,#snowWin,#snowCine,#snowLock,#snowBar,#snowCarry,#fanDialog')) return false;
    var r = n.getBoundingClientRect();
    if (r.width < 30 || r.height < 14) return false;
    if (r.width > Math.min(560, window.innerWidth * 0.94) || r.height > 180) return false;
    var st = getComputedStyle(n);
    if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.18) return false;
    var txt = (n.textContent || '').replace(/\s+/g, '');
    if (!txt || txt.length > 46) return false;
    return TAP_RE.test(txt);
  }
  function refreshTapHints() {
    var old = document.querySelectorAll('.dh-tap-e');
    for (var i = 0; i < old.length; i++) old[i].classList.remove('dh-tap-e');
    if (!document.body.classList.contains('walking')) return;
    if (typeof isGameActive === 'function' && isGameActive()) return;
    var nodes;
    try { nodes = document.querySelectorAll(TAP_SEL); } catch (e) { return; }
    for (var j = 0; j < nodes.length; j++) {
      if (isTapPrompt(nodes[j])) nodes[j].classList.add('dh-tap-e');
    }
  }
  setInterval(refreshTapHints, 300);
  // 事件委托：点提示胶囊 = 按 E。click 由浏览器/合成点击统一触发一次。
  document.addEventListener('click', function (e) {
    if (!document.body.classList.contains('walking')) return;
    if (typeof isGameActive === 'function' && isGameActive()) return;
    var n = e.target && e.target.closest && e.target.closest('.dh-tap-e');
    if (!n) return;
    e.preventDefault();
    e.stopPropagation();
    var now = performance.now();
    if (now - lastTapE < 600) return; // 防止合成/原生重复
    lastTapE = now;
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) {} }
    // 扇子舞直接调开框接口，避免合成 E / 距离二次判定导致点不开
    if (n.id === 'fanTip' || (n.closest && n.closest('#fanTip'))) {
      try {
        if (window.__dhFanDance && typeof window.__dhFanDance.open === 'function') {
          window.__dhFanDance.open();
          return;
        }
      } catch (err) {}
    }
    pressE();
  }, true);

  // ---------- 伪指针锁：让主程序移动/视角在手机上运行 ----------
  function patchControls() {
    if (!C || !C.controls || C.controls.__dhTouchPatched) return;
    var fn = C.controls;
    var origLock = fn.lock, origUnlock = fn.unlock;
    fn.lock = function () {
      if (!ENABLED) { try { return origLock && origLock.call(fn); } catch (e) {} return; }
      try {
        fn.isLocked = true;
        fn.dispatchEvent({ type: 'lock' });
      } catch (e) {}
    };
    fn.unlock = function () {
      if (!ENABLED) { try { return origUnlock && origUnlock.call(fn); } catch (e) {} return; }
      try {
        fn.isLocked = false;
        fn.dispatchEvent({ type: 'unlock' });
      } catch (e) {}
      clearMoveKeys();
    };
    fn.__dhTouchPatched = 1;
  }

  // ---------- 性能基线 ----------
  var perfApplied = false;
  function applyPerf() {
    if (perfApplied || !C || !C.renderer) return;
    perfApplied = true;
    var r = C.renderer;
    var dpr = Math.min(window.devicePixelRatio || 1, HQ ? 1.8 : 1.35);
    try {
      r.setPixelRatio(dpr);
      r.setSize(innerWidth, innerHeight, false);
      if (C.composer && typeof C.composer.setPixelRatio === 'function') {
        C.composer.setPixelRatio(dpr);
        if (typeof C.composer.setSize === 'function') C.composer.setSize(innerWidth, innerHeight);
      }
      if (!HQ) {
        r.shadowMap.enabled = false;
        C.scene.traverse(function (o) {
          if (o.isLight && o.castShadow) { try { o.castShadow = false; } catch (e) {} }
        });
      }
    } catch (e) {}
    fpsSub.textContent = 'DPR ' + dpr.toFixed(2) + (HQ ? ' · 高清' : ' · 流畅(阴影关)');
  }

  // ---------- FPS ----------
  var fpsVal = fpsEl.querySelector('#dhFpsVal');
  var fpsSub = fpsEl.querySelector('#dhFpsSub');
  var frames = 0, acc = 0, last = performance.now(), fps = 0;
  function fpsLoop(now) {
    requestAnimationFrame(fpsLoop);
    var dt = now - last; last = now;
    acc += dt; frames++;
    if (acc >= 800) {
      fps = Math.round(frames * 1000 / acc);
      var ft = acc / frames;
      fpsVal.textContent = fps + ' FPS · ' + ft.toFixed(1) + 'ms';
      fpsEl.className = fps >= 50 ? '' : (fps >= 30 ? 'warn' : 'bad');
      frames = 0; acc = 0;
    }
  }
  requestAnimationFrame(fpsLoop);

  // ---------- 右上折叠坞：天气 / 位置 / 工具 / 声音 ----------
  function initHud() {
    if (document.getElementById('dhMobileDock')) return true;
    var wb = document.getElementById('weatherBar');
    var vb = document.getElementById('viewbar');
    var tb = document.getElementById('tools');
    var sb = document.getElementById('soundBtn');
    if (!wb || !vb || !tb || !sb) return false;

    var dock = document.createElement('div');
    dock.id = 'dhMobileDock';
    dock.innerHTML =
      '<div id="dhDockRow">' +
      '<button class="dhDockBtn" type="button" data-open="weather" aria-label="天气">🌤️</button>' +
      '<button class="dhDockBtn" type="button" data-open="views" aria-label="位置视角">🧭</button>' +
      '<button class="dhDockBtn" type="button" data-open="tools" aria-label="视角工具">🎛️</button>' +
      '</div>' +
      '<div class="dh-panel" data-panel="weather"></div>' +
      '<div class="dh-panel" data-panel="views"></div>' +
      '<div class="dh-panel" data-panel="tools"></div>';
    document.body.appendChild(dock);

    dock.querySelector('#dhDockRow').appendChild(sb); // 声音并入图标排（监听保留）

    var fsBtn = document.createElement('button');
    fsBtn.id = 'dhFsDock';
    fsBtn.className = 'dhDockBtn';
    fsBtn.type = 'button';
    fsBtn.textContent = '⛶';
    fsBtn.setAttribute('aria-label', '全屏横屏');
    fsBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (window.__dhFullscreen) window.__dhFullscreen.toggle();
    });
    dock.querySelector('#dhDockRow').appendChild(fsBtn);

    // 原右下“返回漫游”按钮并入右上功能坞；事件监听保持不变。
    if (btnQuit) {
      btnQuit.classList.add('dhDockQuit');
      btnQuit.setAttribute('aria-label', '退出漫游');
      dock.querySelector('#dhDockRow').appendChild(btnQuit);
    }

    dock.querySelector('[data-panel="weather"]').appendChild(wb);
    dock.querySelector('[data-panel="views"]').appendChild(vb);
    dock.querySelector('[data-panel="tools"]').appendChild(tb);

    var dockBtns = Array.prototype.slice.call(dock.querySelectorAll('.dhDockBtn'));
    var panels = Array.prototype.slice.call(dock.querySelectorAll('.dh-panel'));
    function closeAll() {
      panels.forEach(function (p) { p.classList.remove('show'); });
      dockBtns.forEach(function (b) { b.classList.remove('on'); });
    }
    dockBtns.forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var name = b.getAttribute('data-open');
        var panel = dock.querySelector('[data-panel="' + name + '"]');
        var willOpen = panel && !panel.classList.contains('show');
        closeAll();
        if (willOpen) { panel.classList.add('show'); b.classList.add('on'); }
      });
    });
    // 选择某项后自动收起（原按钮事件不受影响，节点只是换了父级）
    panels.forEach(function (p) {
      p.addEventListener('click', function (e) {
        if (e.target.closest('button')) setTimeout(closeAll, 140);
      });
    });
    // 点坞外收起
    document.addEventListener('touchstart', function (e) {
      if (!dock.querySelector('.dh-panel.show')) return;
      if (e.target.closest && e.target.closest('#dhMobileDock')) return;
      closeAll();
    }, { passive: true });
    // 进入第一人称漫游时收起
    new MutationObserver(function () {
      if (document.body.classList.contains('walking')) closeAll();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return true;
  }
  initHud();

  // ---------- 启动轮询 ----------
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    try { initHud(); } catch (e) {}
    try {
      C = window.__campus;
      if (C) {
        keys = C.keys || null;
        controls = C.controls || null;
        patchControls();
        applyPerf();
        if (keys && controls && perfApplied) clearInterval(timer);
      }
    } catch (e) {}
    if (tries > 200) clearInterval(timer);
  }, 200);

  // 退出漫游时清键
  var mo = new MutationObserver(function () {
    if (!document.body.classList.contains('walking')) clearMoveKeys();
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  window.__dhMobile = {
    version: '20261221m-joy',
    enabled: ENABLED,
    highQuality: HQ,
    pressE: pressE,
    clearMoveKeys: clearMoveKeys
  };
})();
