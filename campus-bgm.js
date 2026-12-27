/* ===== 校园背景音乐 campus-bgm.js（z60g 天气曲目切换） =====
 * 独立循环播放器，不改动原有 WebAudio 总线与各小游戏代码。
 * 1) 首次用户手势后起播（满足浏览器自动播放策略），跟随校园声音开关静音；
 * 2) 篮球 / 扇子舞 / 节奏跑 / 铲雪等小游戏真正开始时自动淡出避让，退出后淡入；
 * 3) 晴/雨沿用 campus-bgm.mp3；黄昏使用 campus-bgm-dusk.mp3；
 *    下雪/冬季使用 campus-bgm-winter.mp3，切歌时多轨交叉淡变；
 * 4) 对外 window.__dhCampusBGM：setVolume / duck / restore / setMuted / play / pause / setMode。
 *
 * 静音同步说明：#soundBtn 在主程序初始化时就绑定了原始 toggle，事后替换
 * __dhAudio.toggle 无法影响已注册的监听器；因此以主程序写入 localStorage 的
 * “dh-audio-muted” 作为权威静音状态（篮球临时 duck 不会写该键），并在点击
 * 声音按钮后立即同步，轮询作为兜底。
 */
(function () {
  'use strict';
  if (window.__dhCampusBGM) return;

  var MUTE_KEY = 'dh-audio-muted';
  var BASE_VOL = 0.30;      // 校园漫步时的音量
  var DUCK_VOL = 0.0001;   // 小游戏期间近乎静音
  var LERP = 0.14;         // 每 120ms 音量趋近系数（约 0.5s 淡变）
  var MODE_POLL_MS = 120;

  // blue=晴，rain=雨：保持原曲；sunny=黄昏（主程序历史内部 ID）；snow=雪/冬季。
  var TRACKS = {
    normal: { src: 'campus-bgm.mp3', audio: null, vol: 0 },
    dusk: { src: 'campus-bgm-dusk.mp3', audio: null, vol: 0 },
    winter: { src: 'campus-bgm-winter.mp3', audio: null, vol: 0 }
  };

  var activeMode = 'normal';
  var unlocked = false;    // 是否已发生用户手势
  var userMuted = false;   // 是否被校园声音开关静音
  var forcedDuck = false;  // 外部手动要求避让
  var gameDuck = false;    // 自动检测到小游戏进行中

  function ensureAudio(mode) {
    var track = TRACKS[mode] || TRACKS.normal;
    if (track.audio) return track.audio;
    try {
      var audio = new Audio(track.src);
      audio.loop = true;
      audio.preload = 'none';
      audio.volume = 0;
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', '');
      audio.addEventListener('error', function () { /* 加载失败不影响校园其它功能 */ });
      track.audio = audio;
    } catch (e) {
      track.audio = null;
    }
    return track.audio;
  }

  function tryPlay(mode) {
    var track = TRACKS[mode] || TRACKS.normal;
    var audio = track.audio;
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

  function detectWeatherMode() {
    try {
      var btn = document.querySelector('#weatherBar button.on');
      var wx = btn && btn.dataset ? btn.dataset.wx : null;

      if (wx === 'snow') return 'winter';
      if (wx === 'sunny') return 'dusk'; // “🌇 黄昏”按钮的历史 data-wx 为 sunny

      if (document.body && document.body.classList.contains('snow-active')) return 'winter';

      var weather = window.__campus && window.__campus.weather;
      if (weather && typeof weather.cover === 'number' && weather.cover > 0.35) return 'winter';
    } catch (e) {}
    return 'normal';
  }

  function setMode(mode) {
    if (!TRACKS[mode]) return activeMode;
    if (mode === activeMode) return activeMode;
    activeMode = mode;
    ensureAudio(activeMode);
    if (unlocked && !userMuted) tryPlay(activeMode);
    return activeMode;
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
    var nextMode = detectWeatherMode();
    if (nextMode !== activeMode) setMode(nextMode);

    syncMute();
    gameDuck = isGameActive();

    Object.keys(TRACKS).forEach(function (key) {
      var track = TRACKS[key];
      var audio = ensureAudio(key);
      if (!audio) return;

      var isActive = key === activeMode;
      var target = (!unlocked || userMuted)
        ? 0
        : (gameDuck ? DUCK_VOL : BASE_VOL);

      // 非当前曲目只负责淡出；当前曲目在小游戏期间也保留极低音量，便于恢复。
      if (!isActive) target = 0;

      track.vol += (target - track.vol) * LERP;
      if (Math.abs(target - track.vol) < 0.002) track.vol = target;
      try { audio.volume = track.vol; } catch (e) {}

      if (isActive) {
        if (unlocked && !userMuted && audio.paused && track.vol > DUCK_VOL + 0.01) {
          tryPlay(key);
        }
      } else if (track.vol < 0.003 && !audio.paused) {
        try { audio.pause(); } catch (e) {}
      }
    });
  }

  function onGesture() {
    unlocked = true;
    syncMute();
    ensureAudio(activeMode);
    tryPlay(activeMode);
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
    activeMode = detectWeatherMode();
    ensureAudio(activeMode);
    var initialMute = readStoredMute();
    if (initialMute !== null) userMuted = initialMute;

    ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
      window.addEventListener(ev, onGesture, { passive: true, capture: true });
    });
    window.addEventListener('click', onDocClick, false);
    window.addEventListener('storage', function (e) {
      if (e && e.key === MUTE_KEY) syncMute();
    });
    setInterval(tick, MODE_POLL_MS);
  }

  var API = {
    setVolume: function (v) { BASE_VOL = Math.max(0, Math.min(1, Number(v) || 0)); },
    duck: function () { forcedDuck = true; },
    restore: function () { forcedDuck = false; },
    setMuted: function (m) {
      userMuted = !!m;
      try { window.localStorage && window.localStorage.setItem(MUTE_KEY, userMuted ? '1' : '0'); } catch (e) {}
      if (!userMuted) { unlocked = true; ensureAudio(activeMode); tryPlay(activeMode); }
    },
    play: function () { unlocked = true; ensureAudio(activeMode); tryPlay(activeMode); },
    pause: function () {
      Object.keys(TRACKS).forEach(function (key) {
        var audio = TRACKS[key].audio;
        try { if (audio) audio.pause(); } catch (e) {}
      });
    },
    setMode: setMode,
    get mode() { return activeMode; },
    get playing() {
      var audio = TRACKS[activeMode] && TRACKS[activeMode].audio;
      return !!(audio && !audio.paused);
    },
    get currentSrc() {
      var track = TRACKS[activeMode];
      var audio = track && track.audio;
      return audio ? audio.currentSrc : (track ? track.src : '');
    },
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
