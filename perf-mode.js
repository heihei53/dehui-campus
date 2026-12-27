/* ===== 德惠实小 3D 校园：流畅/高清模式 perf-mode.js =====
 * 流畅模式只降低渲染负载：DPR、实时阴影、Bloom 泛光；不修改模型、玩法和存档。
 * 选择保存在 localStorage，刷新后自动恢复。
 */
(function () {
  'use strict';
  if (window.__dhPerfModeLoaded) return;
  window.__dhPerfModeLoaded = true;

  var KEY = 'dh_perf_mode_v1';
  var VERSION = '20261227z42-building-character-sharpness';
  var SMOOTH_DPR_DESKTOP = 1.0;
  var SMOOTH_DPR_MOBILE = 1.0;
  var HD_DPR_MOBILE_CAP = 1.8;
  var HD_DPR_MOBILE_START = 1.5;
  var HD_DPR_MOBILE_MIN = 1.35;
  var MOBILE_MSAA_SAMPLES = 2;
  var MOBILE_ANISOTROPY = 8;
  var ROAM_FRAME_INTERVAL_MS = 1000 / 30;
  var DPR_OVERRIDE = readDprOverride();
  var SHARP_ENABLED = readSharpEnabled();

  var C = null;
  var btn = null;
  var mode = readMode();
  var originals = null;
  var bloomPass = null;
  var appliedSignature = '';
  var adaptiveHdDpr = null;
  var governorInstalled = false;
  var governorInstalledAt = 0;
  var lastRenderAt = 0;
  var lowSamples = 0;
  var highSamples = 0;
  var lastDprChangeAt = 0;
  var renderMetrics = {
    fps: null, avgRenderMs: null, capped: false, adaptiveDpr: null,
    calls: null, triangles: null
  };
  var renderSample = { start: 0, frames: 0, renderMs: 0 };

  function readMode() {
    try {
      return localStorage.getItem(KEY) === 'smooth' ? 'smooth' : 'hd';
    } catch (e) {
      return 'hd';
    }
  }

  function persist() {
    try { localStorage.setItem(KEY, mode); } catch (e) {}
  }

  function readDprOverride() {
    try {
      var value = parseFloat(new URLSearchParams(window.location.search).get('dpr'));
      if (isFinite(value) && value >= 0.75 && value <= 3) return value;
    } catch (e) {}
    return null;
  }

  function readSharpEnabled() {
    try {
      return new URLSearchParams(window.location.search).get('sharp') !== '0';
    } catch (e) {
      return true;
    }
  }

  function isSmallTouchScreen() {
    try {
      return window.matchMedia('(max-width: 820px), (pointer: coarse)').matches;
    } catch (e) {
      return false;
    }
  }

  function isMobileRenderDevice() {
    try {
      if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) return true;
      return window.matchMedia('(pointer: coarse)').matches &&
        Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 820;
    } catch (e) {
      return false;
    }
  }

  function smoothDpr() {
    if (DPR_OVERRIDE != null) return DPR_OVERRIDE;
    var dpr = window.devicePixelRatio || 1;
    var cap = isMobileRenderDevice() ? SMOOTH_DPR_MOBILE : SMOOTH_DPR_DESKTOP;
    return Math.max(0.75, Math.min(dpr, cap));
  }

  function hdBasePixelRatio() {
    if (DPR_OVERRIDE != null) return DPR_OVERRIDE;
    var initial = originals && originals.dpr ? originals.dpr : (window.devicePixelRatio || 1);
    if (isMobileRenderDevice()) initial = Math.min(initial, HD_DPR_MOBILE_CAP);
    return initial;
  }

  function hdInitialPixelRatio() {
    return Math.min(hdBasePixelRatio(), HD_DPR_MOBILE_START);
  }

  function hdPixelRatio() {
    var base = hdBasePixelRatio();
    if (!isMobileRenderDevice()) return base;
    if (adaptiveHdDpr == null) adaptiveHdDpr = hdInitialPixelRatio();
    adaptiveHdDpr = Math.min(adaptiveHdDpr, base);
    return Math.max(HD_DPR_MOBILE_MIN, adaptiveHdDpr);
  }

  function isRoamFrameCapped() {
    if (!isMobileRenderDevice() || mode !== 'hd' || !document.body) return false;
    var cl = document.body.classList;
    if (!cl.contains('walking')) return false;
    return !(cl.contains('running') || cl.contains('bball-active') ||
      cl.contains('fan-active') || cl.contains('snow-active') ||
      cl.contains('dh-minigame') || cl.contains('snow-dialog') ||
      cl.contains('fan-dialog') || cl.contains('bball-dialog'));
  }

  function updateFpsSub() {
    try {
      var el = document.querySelector('#dhFpsSub');
      if (!el || !C || !C.renderer) return;
      var dpr = C.renderer.getPixelRatio ? C.renderer.getPixelRatio() : null;
      var parts = [];
      if (dpr != null) parts.push('DPR ' + dpr.toFixed(2));
      parts.push(mode === 'smooth' ? '流畅' : '自适应');
      if (renderMetrics.capped) parts.push('漫游30帧');
      if (renderMetrics.avgRenderMs != null && renderMetrics.avgRenderMs > 0) {
        parts.push(renderMetrics.avgRenderMs.toFixed(1) + 'ms');
      }
      if (renderMetrics.calls != null) parts.push(renderMetrics.calls + 'draw');
      if (renderMetrics.triangles != null) {
        var tri = renderMetrics.triangles;
        parts.push(tri >= 1000 ? (tri / 1000).toFixed(tri >= 10000 ? 0 : 1) + 'k tri' : tri + 'tri');
      }
      el.textContent = parts.join(' · ');
    } catch (e) {}
  }

  function adaptMobileDpr(now, elapsedMs, frames, avgRenderMs) {
    if (!isMobileRenderDevice() || mode !== 'hd' || !C || !C.renderer) return;
    if (DPR_OVERRIDE != null) return;
    if (!governorInstalledAt || now - governorInstalledAt < 8000) return;
    if (elapsedMs < 2200 || frames <= 0) return;

    var fps = frames * 1000 / elapsedMs;
    var current = C.renderer.getPixelRatio ? C.renderer.getPixelRatio() : hdPixelRatio();
    var base = hdBasePixelRatio();
    var low = fps < 25 || avgRenderMs > 27;
    var high = avgRenderMs < 17 && fps >= 29;

    if (low) {
      highSamples = 0;
      lowSamples++;
      // z41：楼体模糊反馈明确，降分辨率要更谨慎：连续 3 个采样窗口、间隔 5 秒、每次只降 0.12。
      if (lowSamples >= 3 && current > HD_DPR_MOBILE_MIN + 0.01 &&
          now - lastDprChangeAt > 5000) {
        adaptiveHdDpr = Math.max(HD_DPR_MOBILE_MIN, current - 0.12);
        resizeRenderTargets(adaptiveHdDpr);
        lastDprChangeAt = now;
        lowSamples = 0;
        renderMetrics.adaptiveDpr = adaptiveHdDpr;
      }
    } else if (high) {
      lowSamples = 0;
      highSamples++;
      if (highSamples >= 4 && current < base - 0.01 &&
          now - lastDprChangeAt > 7000) {
        adaptiveHdDpr = Math.min(base, current + 0.08);
        resizeRenderTargets(adaptiveHdDpr);
        lastDprChangeAt = now;
        highSamples = 0;
        renderMetrics.adaptiveDpr = adaptiveHdDpr;
      }
    } else {
      lowSamples = Math.max(0, lowSamples - 1);
      highSamples = Math.max(0, highSamples - 1);
    }
  }

  function installFrameGovernor() {
    if (governorInstalled || !C) return;
    var target = null;
    if (C.composer && typeof C.composer.render === 'function') target = C.composer;
    else if (C.renderer && typeof C.renderer.render === 'function') target = C.renderer;
    if (!target) return;

    var originalRender = target.render;
    governorInstalled = true;
    governorInstalledAt = performance.now();
    target.render = function () {
      var now = performance.now();
      var capped = isRoamFrameCapped();
      renderMetrics.capped = capped;

      // 漫游时限到约 30fps，给 GPU/发热留余量；小游戏和对话不节流。
      if (capped && lastRenderAt && now - lastRenderAt < ROAM_FRAME_INTERVAL_MS - 1.5) {
        return;
      }

      try {
        if (C.renderer.info) {
          C.renderer.info.autoReset = false;
          C.renderer.info.reset();
        }
      } catch (e) {}

      var start = now;
      var result = originalRender.apply(this, arguments);
      var end = performance.now();
      lastRenderAt = end;

      try {
        var info = C.renderer.info;
        if (info && info.render) {
          renderMetrics.calls = info.render.calls;
          renderMetrics.triangles = info.render.triangles;
        }
      } catch (e) {}

      if (!renderSample.start) renderSample.start = end;
      renderSample.frames++;
      renderSample.renderMs += Math.max(0, end - start);

      if (end - renderSample.start >= 2500) {
        var elapsed = end - renderSample.start;
        var frames = renderSample.frames;
        var avgMs = frames ? renderSample.renderMs / frames : 0;
        renderMetrics.fps = frames * 1000 / elapsed;
        renderMetrics.avgRenderMs = avgMs;
        renderMetrics.adaptiveDpr = C.renderer.getPixelRatio ? C.renderer.getPixelRatio() : null;
        adaptMobileDpr(end, elapsed, frames, avgMs);
        updateFpsSub();
        renderSample.start = end;
        renderSample.frames = 0;
        renderSample.renderMs = 0;
      }
      return result;
    };
  }

  function findBloomPass() {
    if (!C || !C.composer || !Array.isArray(C.composer.passes)) return null;
    for (var i = 0; i < C.composer.passes.length; i++) {
      var p = C.composer.passes[i];
      if (!p) continue;
      if (p.isUnrealBloomPass ||
          (typeof p.strength === 'number' && typeof p.radius === 'number' &&
           typeof p.threshold === 'number' && typeof p.setEnabled !== 'function')) {
        return p;
      }
    }
    return null;
  }

  function captureOriginals() {
    if (originals || !C || !C.renderer) return;
    bloomPass = findBloomPass();
    originals = {
      dpr: C.renderer.getPixelRatio ? C.renderer.getPixelRatio() : Math.min(window.devicePixelRatio || 1, 1.8),
      shadow: !!(C.renderer.shadowMap && C.renderer.shadowMap.enabled),
      bloomEnabled: bloomPass ? bloomPass.enabled !== false : true
    };
  }

  function resizeRenderTargets(dpr) {
    var w = window.innerWidth;
    var h = window.innerHeight;
    try {
      C.renderer.setPixelRatio(dpr);
      if (C.composer && typeof C.composer.setPixelRatio === 'function') {
        C.composer.setPixelRatio(dpr);
      }
      C.renderer.setSize(w, h);
      if (C.composer && typeof C.composer.setSize === 'function') {
        C.composer.setSize(w, h);
      }
    } catch (e) {
      console.warn('[perf] 分辨率调整失败', e);
    }
  }

  var sharpenedTextures = new WeakSet();
  var textureScanTimer = 0;

  function maxAnisotropy() {
    try {
      var caps = C && C.renderer && C.renderer.capabilities;
      return caps && typeof caps.getMaxAnisotropy === 'function'
        ? caps.getMaxAnisotropy() : 1;
    } catch (e) {
      return 1;
    }
  }

  function targetAnisotropy() {
    var max = maxAnisotropy();
    return isMobileRenderDevice() ? Math.min(MOBILE_ANISOTROPY, max) : max;
  }

  function sharpenSceneTextures() {
    if (!SHARP_ENABLED || !C || !C.scene || !C.renderer) return 0;
    var target = targetAnisotropy();
    if (!(target > 1)) return 0;
    var changed = 0;
    var textureKeys = [
      'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap',
      'alphaMap', 'aoMap', 'bumpMap', 'displacementMap'
    ];

    C.scene.traverse(function (obj) {
      if (!obj || !obj.material) return;
      var materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach(function (material) {
        if (!material) return;
        textureKeys.forEach(function (key) {
          var tex = material[key];
          if (!tex || !tex.isTexture || tex.isRenderTargetTexture) return;
          if (sharpenedTextures.has(tex)) return;
          sharpenedTextures.add(tex);
          if (tex.anisotropy < target) {
            tex.anisotropy = target;
            tex.needsUpdate = true;
            changed++;
          }
        });
      });
    });
    return changed;
  }

  function installTextureSharpener() {
    if (textureScanTimer || !SHARP_ENABLED) return;
    var scans = 0;
    sharpenSceneTextures();
    textureScanTimer = setInterval(function () {
      scans++;
      try { sharpenSceneTextures(); } catch (e) {}
      // 主要 NPC/建筑贴图都在开局加载；后续动态贴图自身通常已设置各向异性。
      if (scans >= 20) clearInterval(textureScanTimer);
    }, 2000);
  }

  function configureComposerSamples(enabled) {
    if (!C || !C.renderer || !C.composer) return;
    if (!('samples' in C.composer.renderTarget1)) return;
    var useMsaa = !!(enabled && SHARP_ENABLED && isMobileRenderDevice() &&
      C.renderer.capabilities && C.renderer.capabilities.isWebGL2);
    var samples = useMsaa ? MOBILE_MSAA_SAMPLES : 0;
    [C.composer.renderTarget1, C.composer.renderTarget2].forEach(function (rt) {
      if (!rt || rt.samples === samples) return;
      rt.samples = samples;
      try { rt.dispose(); } catch (e) {}
    });
  }

  function applyMode(force) {
    if (!C || !C.renderer) return false;
    captureOriginals();
    if (!originals) return false;

    bloomPass = findBloomPass() || bloomPass;
    var signature = mode + '|' + (bloomPass ? 'bloom' : 'no-bloom') + '|' +
      (isMobileRenderDevice() ? 'mobile' : 'desktop') + '|' + window.innerWidth + 'x' + window.innerHeight;
    if (!force && appliedSignature === signature) {
      updateButton();
      return true;
    }

    if (mode === 'smooth') {
      adaptiveHdDpr = null;
      resizeRenderTargets(smoothDpr());
      configureComposerSamples(false);
      if (C.renderer.shadowMap) C.renderer.shadowMap.enabled = false;
      if (bloomPass) bloomPass.enabled = false;
      document.body.classList.add('dh-perf-smooth');
      document.body.classList.remove('dh-perf-mobile-hd');
    } else {
      var mobileHd = isMobileRenderDevice();
      if (mobileHd && adaptiveHdDpr == null) adaptiveHdDpr = hdPixelRatio();
      resizeRenderTargets(mobileHd ? hdPixelRatio() : originals.dpr);
      configureComposerSamples(mobileHd);
      if (C.renderer.shadowMap) {
        C.renderer.shadowMap.enabled = mobileHd ? false : originals.shadow;
      }
      if (bloomPass) bloomPass.enabled = mobileHd ? false : originals.bloomEnabled;
      document.body.classList.remove('dh-perf-smooth');
      document.body.classList.toggle('dh-perf-mobile-hd', mobileHd);
    }

    appliedSignature = signature;
    updateButton();
    return true;
  }

  function usesMobileDock() {
    return document.body.classList.contains('is-touch') ||
      (isSmallTouchScreen() && !!document.getElementById('dhMobileDock'));
  }

  function mountMobileButton() {
    if (!btn) return false;
    if (!usesMobileDock()) return false;
    var row = document.querySelector('#dhMobileDock #dhDockRow');
    if (!row) return false;

    btn.classList.add('dh-dock-perf', 'dhDockBtn');
    if (btn.parentElement !== row) {
      // 放在声音按钮之后、全屏按钮之前；找不到全屏按钮时直接追加到图标排末尾。
      var fullscreenBtn = document.getElementById('dhFsDock');
      row.insertBefore(btn, fullscreenBtn || null);
    }
    updateButton();
    return true;
  }

  function scheduleMobileMount() {
    if (mountMobileButton()) return;
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (mountMobileButton() || tries > 80) clearInterval(timer);
    }, 200);
  }

  function updateButton() {
    if (!btn) return;
    var smooth = mode === 'smooth';
    var docked = btn.classList.contains('dh-dock-perf');
    btn.textContent = docked ? (smooth ? '✨' : '⚡') : (smooth ? '✨ 高清模式' : '⚡ 流畅模式');
    btn.classList.toggle('on', smooth);
    btn.setAttribute('aria-pressed', smooth ? 'true' : 'false');
    btn.setAttribute('aria-label', smooth ? '切换到高清模式' : '切换到流畅模式');
    btn.title = smooth
      ? '当前为流畅模式：低分辨率、关闭实时阴影和泛光。点击恢复高清。'
      : (isMobileRenderDevice()
        ? '手机高清优化：限制最高分辨率，并关闭实时阴影和泛光；如果仍卡，请切到流畅模式。'
        : '点击开启流畅模式：降低分辨率、关闭实时阴影和泛光，提升帧率。');
  }

  function toggleMode() {
    mode = mode === 'smooth' ? 'hd' : 'smooth';
    persist();
    adaptiveHdDpr = null;
    lowSamples = 0;
    highSamples = 0;
    appliedSignature = '';
    applyMode(true);
    try {
      if (navigator.vibrate) navigator.vibrate(12);
    } catch (e) {}
  }

  function buildButton() {
    if (btn || !document.body) return;
    var style = document.createElement('style');
    style.id = 'dh-perf-style';
    style.textContent =
      '#dhPerfBtn{position:fixed;z-index:41;top:18px;right:70px;min-height:38px;' +
      'padding:8px 13px;border-radius:999px;border:1px solid rgba(255,235,200,.28);' +
      'background:rgba(35,24,22,.58);color:#ffe6bd;font:800 13px/1 "Microsoft YaHei",sans-serif;' +
      'cursor:pointer;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);' +
      'box-shadow:0 8px 24px rgba(30,15,20,.28);transition:.18s;white-space:nowrap;user-select:none}' +
      '#dhPerfBtn:hover{transform:translateY(-1px);background:rgba(70,45,34,.72)}' +
      '#dhPerfBtn.on{color:#fff;border-color:transparent;background:linear-gradient(135deg,#4fa879,#2f805b)}' +
      'body.running #dhPerfBtn,body.bball-active #dhPerfBtn,body.fan-active #dhPerfBtn,' +
      'body.snow-active #dhPerfBtn,body.dh-minigame #dhPerfBtn{display:none!important}' +
      '@media(max-width:640px){#dhPerfBtn{top:14px;right:62px;min-height:34px;padding:7px 10px;font-size:12px}}' +
      'body.is-touch #dhPerfBtn.dh-dock-perf{position:static!important;top:auto!important;right:auto!important;' +
      'width:46px;height:46px;min-height:0;padding:0;margin:0;border-radius:14px;font-size:20px;line-height:1;' +
      'display:inline-flex;align-items:center;justify-content:center;' +
      'background:rgba(40,28,32,.62);border:1px solid rgba(255,255,255,.22);color:#ffe6c4;' +
      'box-shadow:0 8px 22px rgba(20,10,10,.32);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}' +
      'body.is-touch #dhPerfBtn.dh-dock-perf.on{color:#fff;border-color:transparent;' +
      'background:linear-gradient(135deg,#4fa879,#2f805b)}' +
      '@media(orientation:landscape) and (max-height:520px){' +
      'body.is-touch #dhPerfBtn.dh-dock-perf{width:40px;height:40px;font-size:18px;border-radius:12px}}';
    if (isMobileRenderDevice()) {
      style.textContent += 'body.dh-perf-mobile *{backdrop-filter:none!important;' +
        '-webkit-backdrop-filter:none!important;}';
    }
    document.head.appendChild(style);

    btn = document.createElement('button');
    btn.id = 'dhPerfBtn';
    btn.type = 'button';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggleMode();
    });
    document.body.appendChild(btn);
    updateButton();
    scheduleMobileMount();
  }

  function info() {
    return {
      version: VERSION,
      mode: mode,
      dpr: C && C.renderer ? C.renderer.getPixelRatio() : null,
      shadow: C && C.renderer && C.renderer.shadowMap ? C.renderer.shadowMap.enabled : null,
      bloom: bloomPass ? bloomPass.enabled !== false : null,
      mobile: isMobileRenderDevice(),
      targetDpr: C && C.renderer ? C.renderer.getPixelRatio() : null,
      renderFps: renderMetrics.fps,
      avgRenderMs: renderMetrics.avgRenderMs,
      drawCalls: renderMetrics.calls,
      triangles: renderMetrics.triangles,
      roamFrameCap: renderMetrics.capped,
      adaptiveDpr: adaptiveHdDpr,
      dprOverride: DPR_OVERRIDE,
      sharpEnabled: SHARP_ENABLED,
      msaaSamples: C.composer && C.composer.renderTarget1 ? C.composer.renderTarget1.samples : null,
      maxAnisotropy: maxAnisotropy(),
      targetAnisotropy: targetAnisotropy()
    };
  }

  window.__dhPerfMode = {
    version: VERSION,
    get mode() { return mode; },
    info: info,
    set: function (next) {
      mode = next === 'smooth' ? 'smooth' : 'hd';
      persist();
      adaptiveHdDpr = null;
      lowSamples = 0;
      highSamples = 0;
      appliedSignature = '';
      applyMode(true);
      return mode;
    },
    toggle: toggleMode,
    sharpenTextures: sharpenSceneTextures,
    apply: function () { appliedSignature = ''; return applyMode(true); }
  };

  function boot() {
    C = window.__campus;
    if (document.body && isMobileRenderDevice()) document.body.classList.add('dh-perf-mobile');
    buildButton();
    if (!C || !C.renderer || !C.composer) return false;
    applyMode(true);
    installFrameGovernor();
    installTextureSharpener();
    window.addEventListener('resize', function () {
      setTimeout(function () { applyMode(true); }, 120);
    });
    return true;
  }

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = boot(); } catch (e) { console.warn('[perf] boot failed', e); ok = true; }
    if (ok || ++tries > 160) clearInterval(timer);
  }, 250);
})();
