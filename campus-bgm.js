/* ===== 校园背景音乐（卡农） campus-bgm.js =====
 * 独立循环播放器，不改动原有 WebAudio 总线与各小游戏代码。
 * 1) 首次用户手势后起播（满足浏览器自动播放策略），跟随校园声音开关静音；
 * 2) 篮球 / 扇子舞 / 节奏跑 / 铲雪等小游戏真正开始时自动淡出避让，退出后淡入；
 * 3) 对外 window.__dhCampusBGM：setVolume / duck / restore / setMuted / play / pause。
 *
 * 静音同步说明：#soundBtn 在主程序初始化时就绑定了原始 toggle，事后替换
 * __dhAudio.toggle 无法影响已注册的监听器；因此以主程序写入 localStorage 的
 * “dh-audio-muted” 作为权威静音状态（篮球临时 duck 不会写该键），并在点击
 * 声音按钮后立即同步，轮询作为兜底。
 */
(function () {
  'use strict';
  if (window.__dhCampusBGM) return;

  var SRC = 'campus-bgm.mp3';
  var MUTE_KEY = 'dh-audio-muted';
  var BASE_VOL = 0.30;      // 校园漫步时的音量
  var DUCK_VOL = 0.0001;   // 小游戏期间近乎静音
  var LERP = 0.14;         // 每 120ms 音量趋近系数（约 0.5s 淡变）

  var audio = null;
  var unlocked = false;    // 是否已发生用户手势
  var userMuted = false;   // 是否被校园声音开关静音
  var forcedDuck = false;  // 外部手动要求避让
  var gameDuck = false;    // 自动检测到小游戏进行中
  var curVol = 0;

  function createAudio() {
    if (audio) return;
    try {
      audio = new Audio(SRC);
      audio.loop = true;
      audio.preload = 'none';
      audio.volume = 0;
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', '');
      audio.addEventListener('error', function () { /* 加载失败不影响校园其它功能 */ });
    } catch (e) { audio = null; }
  }

  function tryPlay() {
    if (!audio || !unlocked || userMuted) return;
    try {
      var p = audio.play();
      if (p && p.catch) p.catch(function () { /* 等下一次手势再试 */ });
    } catch (e) {}
  }

  // 读取主程序持久化的静音状态；返回 null 表示不可用/未设置。
  function readStoredMute() {
    try {
      var v = window.localStorage && window.localStorage.getItem(MUTE_KEY);
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (e) {}
    return null;
  }

  function syncMute() {
    var m = readStoredMute();
    if (m !== null) userMuted = m;
  }

  function isGameActive() {
    if (forcedDuck) return true;
    try {
      var b = window.__dhBballEntry;      // 篮球（iframe）
      if (b && b.active) return true;
      var f = window.__dhFanDance;        // 扇子舞
      if (f && f.active) return true;
      if (window.RunGame && window.RunGame.active) return true; // 节奏快跑
      var s = window.__snowGame && window.__snowGame.info && window.__snowGame.info();
      if (s && s.active) return true;     // 铲雪
    } catch (e) {}
    try {
      var cl = document.body.classList;
      if (cl.contains('bball-active') || cl.contains('fan-active')) return true;
    } catch (e) {}
    return false;
  }

  function tick() {
    if (!audio) return;
    syncMute();
    gameDuck = isGameActive();
    var target = (!unlocked || userMuted) ? 0 : (gameDuck ? DUCK_VOL : BASE_VOL);
    curVol += (target - curVol) * LERP;
    if (Math.abs(target - curVol) < 0.002) curVol = target;
    try { audio.volume = curVol; } catch (e) {}
    if (unlocked && !userMuted && audio.paused && curVol > DUCK_VOL + 0.01) tryPlay();
  }

  function onGesture() {
    unlocked = true;
    syncMute();
    tryPlay();
  }

  // 声音按钮点击：主程序的 click 监听会同步写入 localStorage，这里在其后立即读一次。
  function onDocClick(e) {
    try {
      var t = e.target;
      if (t && t.closest && t.closest('#soundBtn')) {
        syncMute();
        setTimeout(syncMute, 60);
      }
    } catch (err) {}
  }

  function init() {
    createAudio();
    var initialMute = readStoredMute();
    if (initialMute !== null) userMuted = initialMute;
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
      window.addEventListener(ev, onGesture, { passive: true, capture: true });
    });
    window.addEventListener('click', onDocClick, false);
    window.addEventListener('storage', function (e) {
      if (e && e.key === MUTE_KEY) syncMute();
    });
    setInterval(tick, 120);
  }

  var API = {
    setVolume: function (v) { BASE_VOL = Math.max(0, Math.min(1, Number(v) || 0)); },
    duck: function () { forcedDuck = true; },
    restore: function () { forcedDuck = false; },
    setMuted: function (m) {
      userMuted = !!m;
      try { window.localStorage && window.localStorage.setItem(MUTE_KEY, userMuted ? '1' : '0'); } catch (e) {}
      if (!userMuted) { unlocked = true; tryPlay(); }
    },
    play: function () { unlocked = true; tryPlay(); },
    pause: function () { try { if (audio) audio.pause(); } catch (e) {} },
    get playing() { return !!(audio && !audio.paused); },
    get muted() { return userMuted; },
    get ducked() { return gameDuck || forcedDuck; }
  };
  window.__dhCampusBGM = API;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
