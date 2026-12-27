/* 德惠实小校园 —— “蓝天白云”专属氛围（无音频文件）。
 * 仅当天气为 blue 时：
 *   1) 把常驻风声平滑压低（BLUE_BASE / BLUE_DEPTH）；
 *   2) 播放稀疏的程序化鸟叫（进入后约 1 秒首次）。
 * 切到 晴/雨/雪 时：风声平滑恢复原始值，鸟叫停止；其他天气音频完全不受影响。
 * 启动即响：加载后主动调用主音频 unlock()；配合启动器
 *   --autoplay-policy=no-user-gesture-required 可无需点击直接出声；
 *   若直接双击 html（无该参数），则在首次点击/按键后立即解锁。
 * 复用：window.__dhAudio、window.__dhWg（风声增益）、window.__dhWd（起伏深度）。
 * 幂等：window.__dhBlueAmbient。
 */
(function () {
  'use strict';
  if (window.__dhBlueAmbient) return;
  window.__dhBlueAmbient = true;

  var BLUE_WIND_BASE = 0.020;
  var BLUE_WIND_DEPTH = 0.007;
  var NORMAL_WIND_BASE = 0.050;
  var NORMAL_WIND_DEPTH = 0.018;
  var WIND_TAU = 0.9;
  var START_GATE = 2.8;

  var ctx = null;
  var master = null;
  var firstSeen = 0;
  var windKey = '';
  var birdsStarted = false;
  var birdTimer = null;

  function resolveAudio() {
    try {
      var un = window.__dhAudio;
      if (!un) return false;
      var c = un.ctx ? un.ctx() : null;
      // 尚未创建 AudioContext 时主动创建（启动器放开自动播放后可直接 running）
      if (!c && un.unlock) {
        try { un.unlock(); } catch (e) {}
        c = un.ctx ? un.ctx() : null;
      }
      if (c && c.state === 'suspended' && c.resume) {
        try { c.resume(); } catch (e) {}
      }
      if (!c) return false;
      ctx = c;
      master = (un.master && un.master()) || c.destination;
      return true;
    } catch (e) {
      return false;
    }
  }

  function audioRunning() {
    return !!(ctx && ctx.state === 'running');
  }

  function currentMode() {
    var on = document.querySelector('#weatherBar button.on');
    return on ? on.getAttribute('data-wx') : null;
  }

  function basketballOpen() {
    var f = document.querySelector('iframe[src*="basketball"]');
    if (!f) return false;
    return !!(f.offsetWidth || f.offsetHeight || f.getClientRects().length);
  }

  function visible() {
    return document.visibilityState === 'visible';
  }

  /* ---------- 风声 ---------- */
  function windLoop() {
    try {
      if (resolveAudio() && window.__dhWg && audioRunning()) {
        if (!firstSeen) firstSeen = ctx.currentTime || 0;
        var isBlue = currentMode() === 'blue';
        if ((ctx.currentTime || 0) - firstSeen >= START_GATE) {
          var key = isBlue ? 'blue' : 'other';
          if (key !== windKey) {
            var t = ctx.currentTime;
            window.__dhWg.setTargetAtTime(
              isBlue ? BLUE_WIND_BASE : NORMAL_WIND_BASE, t, WIND_TAU);
            if (window.__dhWd && window.__dhWd.setTargetAtTime) {
              window.__dhWd.setTargetAtTime(
                isBlue ? BLUE_WIND_DEPTH : NORMAL_WIND_DEPTH, t, WIND_TAU);
            }
            windKey = key;
          }
        }
      }
    } catch (e) {}
    setTimeout(windLoop, 700);
  }

  /* ---------- 鸟叫 ---------- */
  function chirp(time, freq, dur, peak, pan) {
    var c = ctx;
    var osc = c.createOscillator();
    var gain = c.createGain();
    osc.type = 'sine';

    var bendAt = time + dur * (0.35 + Math.random() * 0.3);
    var mid = Math.max(500, freq * (0.82 + Math.random() * 0.42));
    var endF = Math.max(500, freq * (0.9 + Math.random() * 0.28));
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(mid, bendAt);
    osc.frequency.exponentialRampToValueAtTime(endF, time + dur);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    var tail = gain;
    if (c.createStereoPanner) {
      var panner = c.createStereoPanner();
      panner.pan.value = pan;
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(master);
      tail = panner;
    } else {
      osc.connect(gain);
      gain.connect(master);
    }

    osc.start(time);
    osc.stop(time + dur + 0.04);
    osc.onended = function () {
      try {
        osc.disconnect();
        gain.disconnect();
        if (tail !== gain && tail.disconnect) tail.disconnect();
      } catch (e) {}
    };
  }

  function sing() {
    if (!ctx) return;
    var t = ctx.currentTime + 0.06;
    var base = 1900 + Math.random() * 1300;
    var pan = Math.random() * 1.6 - 0.8;
    var syllables = 2 + Math.floor(Math.random() * 4);

    for (var k = 0; k < syllables; k++) {
      var dur = 0.06 + Math.random() * 0.12;
      chirp(t, base * (0.9 + Math.random() * 0.22), dur,
            0.011 + Math.random() * 0.014,
            Math.max(-1, Math.min(1, pan + (Math.random() * 0.2 - 0.1))));
      t += dur + 0.05 + Math.random() * 0.12;
    }

    if (Math.random() < 0.35) {
      var t2 = t + 0.22 + Math.random() * 0.5;
      var base2 = base * (1.12 + Math.random() * 0.32);
      var pan2 = Math.max(-1, Math.min(1, -pan * 0.8));
      var n2 = 2 + Math.floor(Math.random() * 3);
      for (var j = 0; j < n2; j++) {
        var d2 = 0.06 + Math.random() * 0.1;
        chirp(t2, base2 * (0.9 + Math.random() * 0.2), d2,
              0.009 + Math.random() * 0.011, pan2);
        t2 += d2 + 0.05 + Math.random() * 0.1;
      }
    }
  }

  function scheduleBirds(ms) {
    if (birdTimer) clearTimeout(birdTimer);
    birdTimer = setTimeout(birdTick, ms);
  }

  function birdTick() {
    try {
      if (resolveAudio() && audioRunning() && currentMode() === 'blue' &&
          visible() && !basketballOpen()) {
        sing();
        scheduleBirds(7000 + Math.random() * 13000);
      } else {
        scheduleBirds(2000);
      }
    } catch (e) {
      scheduleBirds(3000);
    }
  }

  // 音频一旦 running 就启动鸟叫循环（自动播放或首次手势后均可）。
  function tryStartBirds() {
    if (birdsStarted) return;
    if (resolveAudio() && audioRunning()) {
      birdsStarted = true;
      scheduleBirds(700 + Math.random() * 800);
    }
  }

  window.addEventListener('pointerdown', function () {
    if (resolveAudio()) { try { ctx.resume(); } catch (e) {} tryStartBirds(); }
  });
  window.addEventListener('keydown', function () {
    if (resolveAudio()) { try { ctx.resume(); } catch (e) {} tryStartBirds(); }
  });

  windLoop();
  tryStartBirds();
  // 自动播放策略放开时，context 可能稍晚进入 running，轮询兜底启动。
  setInterval(tryStartBirds, 1000);
})();
