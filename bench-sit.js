/* ===== 菜园 S 廊长椅：靠近按 E 坐下休息，再按 E 起身 =====
 * 座位/朝向锚点由 index.html 菜园补丁在 bench() 内注册到
 * window.__dhSitSpots = [{ eye:Object3D, look:Object3D, r:Number }]。
 * 坐姿不改进压缩移动闭包：每帧清空移动按键并把相机固定到座位，
 * 鼠标仍可环视；起身时把人放到椅子正面，避免卡进椅模。
 */
(function () {
  'use strict';
  if (window.__dhBenchSit) return;
  window.__dhBenchSit = 1;

  var EYE_STAND_Y = 1.65; // 与主程序第一人称眼高一致
  var C = null;
  var tip = null;
  var current = null;
  var sitting = false;
  var activeSpot = null;
  var _eye = null, _look = null, _dir = null;

  function ensureCampus() {
    if (C) return true;
    C = window.__campus;
    if (!C || !C.scene || !C.camera) { C = null; return false; }
    _eye = new C.camera.position.constructor();
    _look = new C.camera.position.constructor();
    _dir = new C.camera.position.constructor();
    return true;
  }

  function spots() {
    return (window.__dhSitSpots && window.__dhSitSpots.length) ? window.__dhSitSpots : null;
  }

  function otherGameActive() {
    try {
      if (window.__dhFanDance && window.__dhFanDance.active) return true;
    } catch (e) {}
    return false;
  }

  function buildTip() {
    if (tip) return;
    tip = document.createElement('div');
    tip.id = 'dhSitTip';
    tip.style.cssText = [
      'position:fixed', 'left:50%', 'bottom:19%', 'transform:translateX(-50%)',
      'z-index:60', 'display:none', 'pointer-events:none',
      'padding:9px 16px', 'border-radius:999px',
      'background:rgba(28,22,18,.72)', 'color:#ffe7c2',
      'font:600 13px/1.4 "PingFang SC","Microsoft YaHei",sans-serif',
      'border:1px solid rgba(255,214,150,.35)',
      'box-shadow:0 8px 24px rgba(0,0,0,.35)', 'backdrop-filter:blur(8px)',
      'white-space:nowrap'
    ].join(';');
    document.body.appendChild(tip);
  }
  function showTip(html) {
    buildTip();
    tip.innerHTML = html;
    tip.style.display = 'block';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }

  function clearMoveKeys() {
    var k = C && C.keys;
    if (k) {
      ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
       'ShiftLeft', 'ShiftRight', 'Space'].forEach(function (c) { k[c] = false; });
    }
    try {
      var j = window.__dhJump;
      if (j) { j.vy = 0; j.ground = true; }
    } catch (e) {}
  }

  function nearestSpot() {
    var arr = spots();
    if (!arr) return null;
    var cam = C.camera.position;
    var best = null, bestD = Infinity;
    for (var i = 0; i < arr.length; i++) {
      var s = arr[i];
      if (!s || !s.eye) continue;
      s.eye.getWorldPosition(_eye);
      var d = Math.hypot(cam.x - _eye.x, cam.z - _eye.z);
      var range = s.r || 2.2;
      if (d < range && d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  function sit(s) {
    activeSpot = s;
    sitting = true;
    clearMoveKeys();
    s.eye.getWorldPosition(_eye);
    s.look.getWorldPosition(_look);
    // 入座瞬间朝向椅子正面；之后鼠标可自由环视
    C.camera.position.copy(_eye);
    C.camera.lookAt(_look.x, _eye.y, _look.z);
    showTip(sitTipText());
  }

  function stand() {
    var s = activeSpot;
    if (s) {
      s.eye.getWorldPosition(_eye);
      s.look.getWorldPosition(_look);
      var dx = _look.x - _eye.x, dz = _look.z - _eye.z;
      var len = Math.hypot(dx, dz) || 1;
      // 放到椅子正面约 0.95m 的站立点，避免站起时卡进椅背/座板
      C.camera.position.set(_eye.x + dx / len * .95, EYE_STAND_Y, _eye.z + dz / len * .95);
    }
    sitting = false;
    activeSpot = null;
    current = null;
    hideTip();
  }

  function isTouchMode() {
    return document.body.classList.contains('is-touch');
  }

  function walkInputActive() {
    if (!document.body.classList.contains('walking')) return false;
    if (document.pointerLockElement) return true;
    // 手机端没有真实 Pointer Lock，mobile-touch.js 会维护伪锁定和触屏视角。
    if (isTouchMode()) return true;
    try {
      var controls = window.__campus && window.__campus.controls;
      return !!(controls && controls.isLocked);
    } catch (e) {}
    return false;
  }

  function sitTipText() {
    return isTouchMode() ? '点按「起身」 · 滑动屏幕环视' : '按 <b>E</b> 起身 · 移动鼠标可环视';
  }

  function nearTipText() {
    return isTouchMode() ? '点按「坐下休息」' : '按 <b>E</b> 坐下休息';
  }

  // E 键：靠近椅子 / 坐姿时拦截，避免触发其他交互
  window.addEventListener('keydown', function (e) {
    if (e.code !== 'KeyE') return;
    if (!ensureCampus() || otherGameActive()) return;
    if (!document.body.classList.contains('walking')) return;

    if (sitting) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      stand();
      return;
    }
    if (current && walkInputActive()) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      sit(current);
    }
  }, true);

  function frame() {
    requestAnimationFrame(frame);
    if (!ensureCampus()) return;

    var walking = document.body.classList.contains('walking');

    if (sitting) {
      if (!walking) { // Q 退出漫游等：结束坐姿，位置交给主程序/俯瞰相机
        sitting = false; activeSpot = null; hideTip();
        return;
      }
      // 固定在座位上，清空移动/跳跃输入；视角不锁定
      clearMoveKeys();
      activeSpot.eye.getWorldPosition(_eye);
      C.camera.position.copy(_eye);
      showTip(sitTipText());
      return;
    }

    if (!walkInputActive() || otherGameActive()) {
      current = null;
      hideTip();
      return;
    }

    current = nearestSpot();
    if (current) showTip(nearTipText());
    else hideTip();
  }

  // 菜园补丁异步构建，锚点稍后才注册；帧循环里直接读全局数组即可
  if (ensureCampus()) frame();
  else {
    var n = 0;
    var t = setInterval(function () {
      if (ensureCampus()) { clearInterval(t); frame(); }
      else if (++n > 100) clearInterval(t);
    }, 200);
  }
})();
