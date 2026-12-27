/* ===== 网页版漫游降级视角 web-walk-fallback.js v20261226z38 =====
 * 部分内嵌网页 / iframe / 远程浏览器会拒绝 Pointer Lock。
 * 真实指针锁可用时完全不介入；锁定失败后改为“按住画面拖动视角”，
 * 继续复用主程序的 WASD、碰撞、跳跃和 Q/返回逻辑。
 * 触屏由 mobile-touch.js 的虚拟摇杆方案负责，本脚本默认不接管。
 */
(function () {
  'use strict';
  if (window.__dhWebWalkFallbackLoaded) return;
  window.__dhWebWalkFallbackLoaded = '20261226z38-drag-look';

  var params = new URLSearchParams(location.search);
  var forcedOn = params.get('webwalk') === '1';
  var forcedOff = params.get('webwalk') === '0';
  var coarse = false;
  try { coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e) {}
  if (forcedOff || (!forcedOn && coarse && window.__dhMobileLoaded)) return;

  var GAME_BODY = [
    'running', 'bball-active', 'bball-dialog', 'fan-active', 'fan-dialog',
    'snow-active', 'snow-dialog', 'dh-minigame'
  ];
  var state = {
    fallback: false,
    dragging: false,
    pointerId: null,
    lastX: 0,
    lastY: 0,
    lockTimer: 0,
    hint: null,
    hintTimer: 0
  };

  function isGameActive() {
    var b = document.body.classList;
    for (var i = 0; i < GAME_BODY.length; i++) {
      if (b.contains(GAME_BODY[i])) return true;
    }
    try {
      if (window.RunGame && window.RunGame.active) return true;
      if (window.__runGame && window.__runGame.active) return true;
    } catch (e) {}
    return false;
  }

  function sendMouseMove(dx, dy) {
    var ev;
    try {
      ev = new MouseEvent('mousemove', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'movementX', { value: dx });
      Object.defineProperty(ev, 'movementY', { value: dy });
    } catch (e) {
      ev = { type: 'mousemove', movementX: dx, movementY: dy, bubbles: true };
    }
    document.dispatchEvent(ev);
  }

  function ensureStyle() {
    if (document.getElementById('dhWebWalkStyle')) return;
    var style = document.createElement('style');
    style.id = 'dhWebWalkStyle';
    style.textContent = [
      'body.dh-web-drag-walk.walking #app canvas{cursor:grab;touch-action:none;}',
      'body.dh-web-drag-walk.dh-dragging #app canvas{cursor:grabbing!important;}',
      'body.dh-web-drag-walk.walking #pauseMask{display:none!important;}',
      '#dhWebWalkHint{position:fixed;left:50%;bottom:calc(88px + env(safe-area-inset-bottom));',
      'transform:translateX(-50%);z-index:42;max-width:88vw;padding:10px 16px;border-radius:14px;',
      'background:rgba(24,20,22,.72);color:#ffe7c7;font:700 13px/1.5 "Microsoft YaHei",sans-serif;',
      'box-shadow:0 10px 28px rgba(0,0,0,.28);pointer-events:none;text-align:center;',
      'opacity:0;transition:opacity .22s ease;}',
      '#dhWebWalkHint.show{opacity:1;}',
      '@media (max-width:820px){#dhWebWalkHint{bottom:calc(150px + env(safe-area-inset-bottom));font-size:12px;}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function showHint(text) {
    ensureStyle();
    if (!state.hint) {
      state.hint = document.createElement('div');
      state.hint.id = 'dhWebWalkHint';
      document.body.appendChild(state.hint);
    }
    state.hint.textContent = text || '当前网页不支持鼠标锁定：按住画面拖动视角，WASD 移动，Q 返回';
    state.hint.classList.add('show');
    clearTimeout(state.hintTimer);
    state.hintTimer = setTimeout(function () {
      if (state.hint) state.hint.classList.remove('show');
    }, 7000);
  }

  function enterFallback(controls) {
    if (state.fallback || !controls) return;
    if (!document.body.classList.contains('walking') || isGameActive()) return;
    state.fallback = true;
    ensureStyle();
    try {
      controls.isLocked = true;
      controls.dispatchEvent({ type: 'lock' });
    } catch (e) {}
    document.body.classList.add('dh-web-drag-walk');
    showHint();
  }

  function leaveFallback(controls, silentEvent) {
    if (!state.fallback) return;
    state.fallback = false;
    state.dragging = false;
    document.body.classList.remove('dh-web-drag-walk', 'dh-dragging');
    if (state.hint) state.hint.classList.remove('show');
    if (!silentEvent && controls) {
      try {
        controls.isLocked = false;
        controls.dispatchEvent({ type: 'unlock' });
      } catch (e) {}
    }
  }

  function patchControls(C) {
    var fn = C.controls;
    if (!fn || fn.__dhWebWalkPatched) return !!fn;
    fn.__dhWebWalkPatched = 1;

    var origLock = fn.lock;
    var origUnlock = fn.unlock;

    document.addEventListener('pointerlockchange', function () {
      var realLocked = false;
      try { realLocked = document.pointerLockElement === fn.domElement; } catch (e) {}
      if (realLocked) {
        clearTimeout(state.lockTimer);
        if (state.fallback) {
          state.fallback = false;
          document.body.classList.remove('dh-web-drag-walk', 'dh-dragging');
        }
      }
    });

    document.addEventListener('pointerlockerror', function () {
      clearTimeout(state.lockTimer);
      state.lockTimer = setTimeout(function () { enterFallback(fn); }, 120);
    });

    fn.lock = function () {
      clearTimeout(state.lockTimer);
      if (state.fallback) {
        try {
          fn.isLocked = true;
          fn.dispatchEvent({ type: 'lock' });
        } catch (e) {}
        return undefined;
      }

      var ret;
      try {
        ret = origLock ? origLock.call(fn) : undefined;
      } catch (e) {
        enterFallback(fn);
        return undefined;
      }
      if (ret && typeof ret.catch === 'function') {
        ret.catch(function () { enterFallback(fn); });
      }
      clearTimeout(state.lockTimer);
      state.lockTimer = setTimeout(function () {
        if (document.body.classList.contains('walking') &&
            !fn.isLocked &&
            !isGameActive()) {
          enterFallback(fn);
        }
      }, 450);
      return ret;
    };

    fn.unlock = function () {
      clearTimeout(state.lockTimer);
      if (state.fallback) {
        leaveFallback(fn, false);
        return undefined;
      }
      try { return origUnlock ? origUnlock.call(fn) : undefined; } catch (e) {}
      return undefined;
    };

    var el = fn.domElement;
    if (el) {
      el.addEventListener('pointerdown', function (e) {
        if (!state.fallback || !document.body.classList.contains('walking') || isGameActive()) return;
        if (e.pointerType === 'touch' && !forcedOn) return;
        state.dragging = true;
        state.pointerId = e.pointerId;
        state.lastX = e.clientX;
        state.lastY = e.clientY;
        document.body.classList.add('dh-dragging');
        try { el.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });

      el.addEventListener('pointermove', function (e) {
        if (!state.dragging || (state.pointerId != null && e.pointerId !== state.pointerId)) return;
        var dx = e.clientX - state.lastX;
        var dy = e.clientY - state.lastY;
        state.lastX = e.clientX;
        state.lastY = e.clientY;
        if (Math.abs(dx) > 0 || Math.abs(dy) > 0) sendMouseMove(dx, dy);
        e.preventDefault();
      });

      function endDrag(e) {
        if (!state.dragging) return;
        if (e && state.pointerId != null && e.pointerId !== state.pointerId) return;
        state.dragging = false;
        state.pointerId = null;
        document.body.classList.remove('dh-dragging');
        try { if (e && el.releasePointerCapture) el.releasePointerCapture(e.pointerId); } catch (err) {}
      }
      el.addEventListener('pointerup', endDrag);
      el.addEventListener('pointercancel', endDrag);
      el.addEventListener('pointerleave', function (e) { if (e.buttons === 0) endDrag(e); });
    }

    setInterval(function () {
      if (!state.fallback) return;
      if (!document.body.classList.contains('walking') || isGameActive()) {
        leaveFallback(fn, false);
      } else if (!fn.isLocked) {
        try {
          fn.isLocked = true;
          fn.dispatchEvent({ type: 'lock' });
        } catch (e) {}
      }
    }, 400);

    return true;
  }

  var tries = 0;
  var timer = setInterval(function () {
    var C = window.__campus;
    var ready = false;
    try { ready = !!(C && C.controls && C.controls.domElement); } catch (e) {}
    if (ready) {
      if (patchControls(C)) clearInterval(timer);
    } else if (++tries > 240) {
      clearInterval(timer);
    }
  }, 100);
})();
