/* ===== 跳跃时不播放脚步声 =====
 * 主程序的移动音频 window.__dhAudio.move(dist, running) 按水平累计里程触发脚步；
 * 跳跃腾空时水平位移仍在累计，导致空中也响脚步。
 * 这里在 window.__dhJump.ground === false（腾空）期间跳过累计与播放，
 * 落地后自动恢复。零侵入压缩主 bundle。
 */
(function () {
  'use strict';
  if (window.__dhFootJumpFix) return;
  window.__dhFootJumpFix = 1;

  function install() {
    var audio = window.__dhAudio;
    if (!audio || typeof audio.move !== 'function' || audio.__dhJumpPatched) return false;
    var origMove = audio.move;
    audio.move = function (dist, running) {
      try {
        var j = window.__dhJump;
        // ground 明确为 false 表示正在空中；状态不存在时保持原逻辑
        if (j && j.ground === false) return;
      } catch (e) {}
      return origMove.apply(this, arguments);
    };
    audio.__dhJumpPatched = 1;
    return true;
  }

  if (!install()) {
    var tries = 0;
    var timer = setInterval(function () {
      if (install() || ++tries > 100) clearInterval(timer); // 最多等 20s
    }, 200);
  }
})();
