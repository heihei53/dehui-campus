'use strict';

/* ============================================================
   8-bit 音效：方波 / 三角波 / 噪声，全部运行时合成，无音频文件
   ============================================================ */

const SFX = (() => {
  let ac = null;
  let master = null;
  let noiseBuf = null;
  let muted = false;

  function ensure() {
    if (muted) return null;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain();
      // z45：手机外放/桌面扬声器都偏小，整体抬高 SFX 总线；压缩器避免欢呼、进球和哨声叠加时爆音。
      master.gain.value = 0.72;
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.16;
      master.connect(comp);
      comp.connect(ac.destination);
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }

  function getNoise() {
    if (!noiseBuf) {
      const len = Math.floor(ac.sampleRate * 0.4);
      noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }

  /* 单音（可滑音） */
  function tone(freq, endFreq, dur, type, vol, when) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + (when || 0);
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /* 噪声（带通） */
  function noise(dur, freq, q, vol, when) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + (when || 0);
    const src = c.createBufferSource();
    src.buffer = getNoise();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp).connect(g).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  /* 可扫频噪声：出手风声、抢断擦碰、球网摩擦都靠它 */
  function noiseSweep(dur, f0, f1, q, vol, when, filterType) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + (when || 0);
    const src = c.createBufferSource();
    src.buffer = getNoise();
    const filter = c.createBiquadFilter();
    filter.type = filterType || 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, f0), t0);
    if (f1 && f1 !== f0) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.03);
  }

  /* 循环带通人群声浪层（频率可扫动） */
  function crowd(dur, f0, f1, q, vol, when) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + (when || 0);
    const src = c.createBufferSource();
    src.buffer = getNoise();
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) bp.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.09);
    g.gain.setValueAtTime(vol, t0 + Math.max(0.12, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp).connect(g).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  return {
    unlock() { ensure(); },
    setMuted(v) { muted = !!v; if (muted && ac) ac.suspend(); },
    isMuted() { return muted; },

    /* 运球：低频球体触地 + 很短的表皮噪声，力度随落地速度变化 */
    dribble(power) {
      const k = Math.max(0.55, Math.min(1.15, power || 0.82));
      const jitter = 0.94 + Math.random() * 0.12;
      tone(168 * jitter, 72, 0.075, 'sine', 0.13 * k);
      noise(0.035, 820 + Math.random() * 180, 0.9, 0.045 * k);
    },
    /* 出手：衣物/手掌短促风声 + 柔和上扬音；扣篮更沉 */
    shoot(kind) {
      const dunk = kind === 'dunk';
      noiseSweep(dunk ? 0.12 : 0.18, 430, dunk ? 1450 : 2300, 0.65, dunk ? 0.075 : 0.09);
      tone(dunk ? 220 : 300, dunk ? 430 : 640, 0.1, 'triangle', 0.065);
    },
    /* 传球 */
    pass() {
      tone(420, 560, 0.07, 'triangle', 0.1);
      noiseSweep(0.07, 700, 1300, 0.8, 0.035);
    },
    /* 空心入网：双层球网摩擦声 + 轻微球体低频；扣篮额外加筐体冲击 */
    swish(points, opts) {
      opts = opts || {};
      const big = points >= 3;
      noiseSweep(big ? 0.31 : 0.25, big ? 3800 : 3200, 1450, 0.55, big ? 0.17 : 0.14);
      noise(0.15, 5200, 1.1, 0.07, 0.018);
      tone(210, 118, 0.09, 'triangle', 0.052);
      if (opts.dunk) {
        tone(155, 54, 0.18, 'sawtooth', 0.115);
        noise(0.12, 880, 1.35, 0.095);
      }
    },
    /* 打铁 */
    clank() {
      tone(720, 480, 0.14, 'square', 0.12);
      noise(0.08, 1800, 2.5, 0.1);
    },
    /* 抢断/捅球：横向擦碰扫频 + 球体变向低频 */
    steal() {
      noiseSweep(0.12, 1900, 520, 1.1, 0.15);
      tone(240, 104, 0.11, 'square', 0.09);
      noise(0.05, 2600, 1.4, 0.055, 0.012);
    },
    /* 抢球落空/对抗：很轻的擦风声，和真正断球区分开 */
    reach() {
      noiseSweep(0.07, 1250, 620, 0.9, 0.05);
    },
    /* 盖帽 */
    block() {
      tone(180, 70, 0.18, 'sawtooth', 0.13);
      noise(0.1, 600, 1.2, 0.12);
    },
    /* 得分 */
    score(points) {
      const base = [523, 659, 784, 1047];
      const n = points >= 3 ? 4 : 3;
      for (let i = 0; i < n; i++) tone(base[i], base[i], 0.12, 'square', 0.1, i * 0.055);
    },
    /* 观众欢呼：多层人群声浪 + 零星掌声，三分更热烈 */
    cheer(points) {
      const big = points >= 3;
      const dur = big ? 1.9 : 1.5;
      crowd(dur, 900, 1500, 0.55, 0.1, 0);
      crowd(dur * 0.92, 1700, 2500, 0.7, 0.055, 0.04);
      crowd(dur * 1.05, 520, 840, 0.5, 0.07, 0.02);
      const claps = big ? 11 : 7;
      for (let i = 0; i < claps; i++) {
        noise(0.05 + Math.random() * 0.05, 2600 + Math.random() * 1800, 1.2, 0.032,
          0.05 + Math.random() * dur * 0.7);
      }
    },
    /* 裁判哨：底线发球 / 回合开始 */
    whistle() {
      const c = ensure();
      if (!c) return;
      const t0 = c.currentTime;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(2150, t0);
      o.frequency.linearRampToValueAtTime(2360, t0 + 0.08);
      o.frequency.setValueAtTime(2300, t0 + 0.17);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.085, t0 + 0.02);
      g.gain.setValueAtTime(0.085, t0 + 0.17);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
      const lfo = c.createOscillator();
      const lg = c.createGain();
      lfo.frequency.value = 28;
      lg.gain.value = 55;
      lfo.connect(lg).connect(o.frequency);
      o.connect(g).connect(master);
      o.start(t0);
      lfo.start(t0);
      o.stop(t0 + 0.26);
      lfo.stop(t0 + 0.26);
    },
    /* 终场哨 */
    buzzer() {
      tone(220, 180, 0.7, 'square', 0.14);
      tone(110, 96, 0.7, 'sawtooth', 0.1, 0.01);
    },
    /* 胜利音 */
    win() {
      const seq = [523, 659, 784, 1047, 1319];
      seq.forEach((f, i) => tone(f, f, 0.2, 'square', 0.1, i * 0.11));
    },
    /* 失败音 */
    lose() {
      const seq = [392, 330, 262, 196];
      seq.forEach((f, i) => tone(f, f * 0.9, 0.26, 'square', 0.09, i * 0.15));
    }
  };
})();
