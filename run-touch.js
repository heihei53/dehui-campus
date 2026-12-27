/* ============================================================
 * run-touch.js — 节奏快跑手游触控适配
 * 版本: 20261221a-run
 *
 * 设计：
 * - 不改动 index.html 内联跑步判定，只把手机屏幕上的点按转发为
 *   #runLane 的原生 pointerdown（游戏原本就监听该事件）。
 * - 跑步中增加透明大热区，拇指不必精确点在窄轨道上。
 * - 横屏矮高度紧凑布局；结算按钮加大；提供二次确认的中途退出。
 * - 不自动开始、不自动按 E；入口仍由 mobile-touch.js 的提示胶囊处理。
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '20261221a-run';
  var FLAG = '__dhRunTouch';

  if (window[FLAG]) return;

  function queryTouchEnabled() {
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

  if (!queryTouchEnabled()) return;

  var lane = null;
  var hit = null;
  var quitBtn = null;
  var readyTip = null;
  var lastJudgeAt = 0;
  var lastQuitAt = 0;
  var quitResetTimer = 0;
  var wasActive = false;
  var readyTimer = 0;

  function getGame() {
    return window.RunGame || window.__runGame || null;
  }

  function isActive() {
    var g = getGame();
    if (g) {
      try {
        if (typeof g.active === 'boolean') return g.active;
        if (typeof g.active === 'function') return !!g.active();
      } catch (e) {}
    }
    return document.body.classList.contains('running') &&
      !document.body.classList.contains('finished');
  }

  function isPlaying() {
    var g = getGame();
    if (g) {
      try {
        var st = g.state;
        if (typeof st === 'string') return st === 'play';
      } catch (e) {}
    }
    return document.body.classList.contains('running') &&
      !document.body.classList.contains('counting') &&
      !document.body.classList.contains('finished');
  }

  function vibrate(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (e) {}
  }

  /* 转发为轨道原生 pointerdown；跑步模块只调用 preventDefault()+fe()，
   * 不读取坐标，因此合成事件即可命中原有判定。 */
  function sendJudge() {
    if (!lane) lane = document.getElementById('runLane');
    if (!lane) return;

    var ev;
    try {
      ev = new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true
      });
    } catch (e) {
      ev = new Event('pointerdown', { bubbles: true, cancelable: true });
    }
    lane.dispatchEvent(ev);
  }

  function onHitPointerDown(e) {
    // 倒计时/结算阶段也吞掉触摸，避免穿透到 3D 画布误触灯光或视角。
    e.preventDefault();
    e.stopPropagation();

    if (!isActive() || !isPlaying()) return;

    var now = performance.now();
    if (now - lastJudgeAt < 45) return; // 多指/抖动节流；音符间隔远大于此
    lastJudgeAt = now;

    if (readyTip) readyTip.classList.remove('show');
    sendJudge();
    vibrate(8);
  }

  function quitGame() {
    var g = getGame();
    try {
      if (window.__runGame && typeof window.__runGame.quit === 'function') {
        window.__runGame.quit();
        return;
      }
      if (g && typeof g.quit === 'function') g.quit();
    } catch (e) {}
  }

  function resetQuitBtn() {
    if (!quitBtn) return;
    quitBtn.textContent = '退出';
    quitBtn.classList.remove('confirm');
  }

  function onQuitClick(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!isActive()) return;

    var now = Date.now();
    if (now - lastQuitAt > 2600) {
      lastQuitAt = now;
      quitBtn.textContent = '确认退出';
      quitBtn.classList.add('confirm');
      clearTimeout(quitResetTimer);
      quitResetTimer = setTimeout(resetQuitBtn, 2600);
      vibrate(10);
      return;
    }

    clearTimeout(quitResetTimer);
    resetQuitBtn();
    quitGame();
  }

  function showReadyTip() {
    if (!readyTip) return;
    clearTimeout(readyTimer);
    readyTip.classList.add('show');
    readyTimer = setTimeout(function () {
      if (readyTip) readyTip.classList.remove('show');
    }, 3200);
  }

  function syncState() {
    var active = isActive();
    document.body.classList.toggle('run-touch-active', active);

    if (active && !wasActive) showReadyTip();
    if (!active) {
      clearTimeout(readyTimer);
      if (readyTip) readyTip.classList.remove('show');
      resetQuitBtn();
    }
    wasActive = active;
  }

  function injectStyle() {
    if (document.getElementById('runTouchStyle')) return;
    var css = '' +
      'body.run-touch #runHint{display:none!important}' +

      // 透明全屏击打层：只在跑步进行中存在并接收事件；结算层 z-index 更高。
      '#runTouchHit{position:fixed;inset:0;z-index:41;display:none;' +
        'touch-action:none;-webkit-user-select:none;user-select:none;' +
        '-webkit-tap-highlight-color:transparent;overscroll-behavior:none;' +
        'background:transparent;cursor:pointer}' +
      'body.run-touch.run-touch-active #runTouchHit{display:block}' +
      'body.run-touch.finished #runTouchHit{display:none!important}' +

      // 中途退出：左上角小按钮，二次确认，避免误触。
      '#runTouchQuit{position:fixed;left:calc(12px + env(safe-area-inset-left));' +
        'top:calc(10px + env(safe-area-inset-top));z-index:46;display:none;' +
        'min-height:38px;padding:8px 14px;border-radius:999px;' +
        'border:1px solid rgba(255,255,255,.22);' +
        'background:rgba(14,18,28,.62);color:#dcecff;' +
        'font:800 13px/1 "Microsoft YaHei",sans-serif;letter-spacing:1px;' +
        'backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);' +
        'touch-action:manipulation}' +
      '#runTouchQuit.confirm{background:rgba(224,83,72,.88);border-color:rgba(255,180,170,.7);color:#fff}' +
      'body.run-touch.run-touch-active #runTouchQuit{display:block}' +
      'body.run-touch.finished #runTouchQuit{display:none!important}' +

      // 首次进入提示：不拦截触摸。
      '#runTouchReady{position:fixed;left:50%;top:calc(50% + 72px);' +
        'transform:translateX(-50%) translateY(8px);z-index:45;pointer-events:none;' +
        'opacity:0;transition:opacity .18s ease,transform .18s ease;' +
        'padding:9px 18px;border-radius:999px;white-space:nowrap;' +
        'background:rgba(14,18,28,.72);border:1px solid rgba(125,220,255,.45);' +
        'color:#eaf7ff;font:800 14px/1.2 "Microsoft YaHei",sans-serif;' +
        'box-shadow:0 12px 34px rgba(0,0,0,.38)}' +
      '#runTouchReady.show{opacity:1;transform:translateX(-50%) translateY(0)}' +

      // 横屏矮高度：压缩顶部信息、判定字和轨道，避免挡住跑道。
      '@media (max-height:560px){' +
        'body.run-touch.running #runTop{top:calc(7px + env(safe-area-inset-top));' +
          'padding:5px 13px;gap:10px;font-size:12px}' +
        'body.run-touch.running #runTime{font-size:17px;min-width:42px}' +
        'body.run-touch.running #runRank{min-width:52px}' +
        'body.run-touch.running #runCombo{' +
          'bottom:clamp(82px,21vh,126px);font-size:23px}' +
        'body.run-touch.running #runJudge{' +
          'bottom:clamp(72px,18vh,112px);font-size:21px}' +
        'body.run-touch.running #runLane{' +
          'bottom:calc(14px + env(safe-area-inset-bottom));' +
          'height:clamp(66px,17vh,92px);border-radius:17px}' +
        'body.run-touch.running #runLane .hitline{left:72px}' +
        'body.run-touch.running #runLane .hitring{' +
          'left:49px;width:46px;height:46px;margin-top:-23px;font-size:16px}' +
        '#runTouchReady{top:calc(50% + 54px);font-size:12px;padding:7px 14px}' +
        '#runTouchQuit{min-height:34px;padding:7px 12px;font-size:12px}' +
      '}' +

      // 普通手机竖屏（若用户关闭强制旋转提示）也保证基本可点。
      '@media (orientation:portrait){' +
        'body.run-touch.running #runLane{width:96vw;height:92px}' +
        '#runTouchReady{white-space:normal;width:86vw;text-align:center}' +
      '}' +

      // 结算页：矮横屏可滚动，按钮满足手指热区。
      'body.run-touch.finished #runResult .runCard{' +
        'width:min(520px,94vw);max-height:94vh;overflow-y:auto;' +
        'padding:18px 22px 18px;-webkit-overflow-scrolling:touch}' +
      'body.run-touch.finished #runResult .runCard h2{font-size:22px;margin-bottom:4px}' +
      'body.run-touch.finished #runResult .runCard .sub{margin-bottom:12px}' +
      'body.run-touch.finished #runResult .podium{margin:4px 0 16px;gap:8px}' +
      'body.run-touch.finished #runResult .podium .p{width:92px;padding:9px 6px 8px}' +
      'body.run-touch.finished #runResult .podium .p.first{height:108px}' +
      'body.run-touch.finished #runResult .podium .p.second{height:94px}' +
      'body.run-touch.finished #runResult .podium .p.third{height:86px}' +
      'body.run-touch.finished #runResult .runBtns{gap:10px;flex-wrap:wrap}' +
      'body.run-touch.finished #runResult .runBtns button{' +
        'min-height:50px;padding:13px 24px;font-size:16px;flex:1 1 180px}' +

      '@media (max-height:430px){' +
        'body.run-touch.finished #runResult .podium{display:none}' +
        'body.run-touch.finished #runResult .runCard{padding:14px 18px}' +
      '}';

    var style = document.createElement('style');
    style.id = 'runTouchStyle';
    style.textContent = css;
    document.head.appendChild(style);
  }

  function buildUI() {
    if (!document.body) return false;
    if (document.getElementById('runTouchHit')) return true;

    document.body.classList.add('run-touch');

    hit = document.createElement('div');
    hit.id = 'runTouchHit';
    hit.setAttribute('aria-hidden', 'true');
    hit.addEventListener('pointerdown', onHitPointerDown, { passive: false });
    hit.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    quitBtn = document.createElement('button');
    quitBtn.id = 'runTouchQuit';
    quitBtn.type = 'button';
    quitBtn.textContent = '退出';
    quitBtn.addEventListener('click', onQuitClick);
    quitBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

    readyTip = document.createElement('div');
    readyTip.id = 'runTouchReady';
    readyTip.textContent = '节拍进入左侧光圈时，点按屏幕';

    document.body.appendChild(hit);
    document.body.appendChild(quitBtn);
    document.body.appendChild(readyTip);

    lane = document.getElementById('runLane');

    setInterval(syncState, 200);
    try {
      var mo = new MutationObserver(syncState);
      mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
    syncState();
    return true;
  }

  function init() {
    injectStyle();
    if (!buildUI()) {
      document.addEventListener('DOMContentLoaded', function () {
        injectStyle();
        buildUI();
      });
    }
  }

  window[FLAG] = {
    version: VERSION,
    tap: sendJudge,
    quit: quitGame,
    isPlaying: isPlaying
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
