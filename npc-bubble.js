/*
 * npc-bubble.js — 20261227z54-desktop-35-40
 * 五位固定校园人物的走近氛围气泡：
 *  - 漫游时以第一人称相机水平坐标为准；手机端放宽触发半径；
 *  - 只展示台词，不提供按钮，不接管 E 交互；
 *  - 玩法对话框 / 小游戏激活时自动隐藏。
 */
(function () {
  'use strict';

  if (window.__dhNpcBubbles) return;

  var VERSION = '20261227z54-desktop-35-40';
  var ENTER_DESKTOP = 3.5;
  var EXIT_DESKTOP = 4.0;
  var ENTER_TOUCH = 3.8;
  var EXIT_TOUCH = 4.35;
  var SWITCH_ADVANTAGE = 0.45;
  var TICK_MS = 50;

  // 与 rain-water.js 中 root-local 的肩部/头部尺度保持一致；
  // 劳动老师模型更小，单独压低气泡锚点。
  var HEAD_Y = {
    principal: 1.94,
    pe: 1.98,
    fan: 1.90,
    farm: 1.60,
    photo: 1.94
  };

  var NPCS = [
    {
      key: 'photo',
      name: '校园摄影师',
      objectName: 'dh-photo-npc',
      lines: [
        '看镜头，三、二、一——今天的你也很上镜！',
        '校园里的每个角落，都值得被认真记录。',
        '今天的风、阳光和笑容，都很适合拍照。'
      ]
    },
    {
      key: 'farm',
      name: '劳动老师',
      objectName: 'dh-farm-teacher',
      lines: [
        '小菜园里的每一份收获，都离不开耐心。',
        '今天的蔬菜喝饱了水，正晒着太阳长呢。',
        '一粥一饭，都值得我们好好珍惜。'
      ]
    },
    {
      key: 'pe',
      name: '体育老师',
      objectName: 'dh-bball-coach',
      lines: [
        '先热身，再上场，安全永远是第一位。',
        '篮球是团队运动，记得多看看队友。',
        '今天流下的汗，都会变成明天的力气。'
      ]
    },
    {
      key: 'fan',
      name: '扇子舞老师',
      objectName: 'dh-fan-stage-teacher',
      lines: [
        '跟着节拍，一二三四，把笑容也打开。',
        '动作慢一点没关系，整齐比快更重要。',
        '把每个动作，都跳成校园里的光。'
      ]
    },
    {
      key: 'principal',
      name: '校长',
      runNpc: true,
      lines: [
        '跟上节奏，摆起手臂，我们一起跑起来！',
        '快慢不重要，坚持到终点就是胜利。',
        '今天多活动一会儿，明天更有精神。'
      ]
    }
  ];

  var byKey = {};
  NPCS.forEach(function (cfg) {
    cfg.headY = HEAD_Y[cfg.key] || 1.9;
    cfg.obj = null;
    cfg.near = false;
    cfg.dist = Infinity;
    cfg.lastIndex = -1;
    byKey[cfg.key] = cfg;
  });

  var enabled = true;
  var campus = null;
  var camera = null;
  var orbit = null;
  var controls = null;
  var scene = null;
  var debugInfo = {};

  var layer = null;
  var ui = {};
  var activeKey = null;
  var lastTick = 0;
  var previewKey = null;
  var previewUntil = 0;

  var anchorVec = null;
  var dirVec = null;
  var toVec = null;
  var projVec = null;
  var worldVec = null;
  var playerVec = null;

  function injectStyle() {
    var style = document.createElement('style');
    style.id = 'dhNpcBubbleStyle';
    style.textContent = [
      '#dhNpcBubbleLayer{',
      'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:1100;',
      '}',
      '.dh-npc-bubble{',
      'position:absolute;left:0;top:0;max-width:min(272px,62vw);',
      'opacity:0;visibility:hidden;',
      'transform:translate3d(-9999px,-9999px,0);',
      'transition:opacity .20s ease,visibility 0s linear .20s;',
      'will-change:transform,opacity;',
      '}',
      '.dh-npc-bubble.is-show{',
      'opacity:1;visibility:visible;',
      'transition:opacity .20s ease,visibility 0s linear 0s;',
      '}',
      '.dh-npc-bubble.is-off{opacity:0!important;}',
      '.dh-npc-bubble-card{',
      'position:relative;display:inline-block;width:max-content;max-width:100%;',
      'box-sizing:border-box;padding:9px 13px 10px;border-radius:15px;',
      'background:rgba(255,255,255,.97);',
      'border:1px solid rgba(35,72,110,.13);',
      'box-shadow:0 9px 24px rgba(20,43,72,.20);',
      'color:#263445;text-align:center;',
      '-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);',
      '}',
      '.dh-npc-bubble-text{',
      'display:block;font:600 14px/1.52 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;',
      'letter-spacing:.01em;word-break:break-word;',
      '}',
      '.dh-npc-bubble-card::after{',
      'content:"";position:absolute;left:50%;bottom:-7px;width:13px;height:13px;',
      'background:rgba(255,255,255,.97);',
      'border-right:1px solid rgba(35,72,110,.10);',
      'border-bottom:1px solid rgba(35,72,110,.10);',
      'transform:translateX(-50%) rotate(45deg);',
      'border-bottom-right-radius:3px;',
      '}',
      '@media (max-width:760px),(pointer:coarse){',
      '.dh-npc-bubble{max-width:58vw;}',
      '.dh-npc-bubble-card{padding:8px 11px 9px;border-radius:13px;}',
      '.dh-npc-bubble-text{font-size:13px;line-height:1.46;}',
      '}',
      '@media (prefers-reduced-motion:reduce){',
      '.dh-npc-bubble,.dh-npc-bubble.is-show{transition:none;}',
      '}'
    ].join('');
    document.head.appendChild(style);
  }

  function createLayer() {
    if (layer) return;
    layer = document.createElement('div');
    layer.id = 'dhNpcBubbleLayer';
    layer.setAttribute('aria-hidden', 'true');

    NPCS.forEach(function (cfg) {
      var el = document.createElement('div');
      el.className = 'dh-npc-bubble';
      el.dataset.npc = cfg.key;

      var card = document.createElement('div');
      card.className = 'dh-npc-bubble-card';

      var text = document.createElement('span');
      text.className = 'dh-npc-bubble-text';
      text.textContent = cfg.lines[0];

      card.appendChild(text);
      el.appendChild(card);
      layer.appendChild(el);

      ui[cfg.key] = { el: el, text: text };
    });

    document.body.appendChild(layer);
  }

  function ensureCampus() {
    if (!campus) campus = window.__campus || null;
    if (campus) {
      camera = campus.camera || camera;
      orbit = campus.orbit || orbit;
      controls = campus.controls || controls;
      scene = campus.scene || scene;
    }
    if (camera && !anchorVec) {
      anchorVec = camera.position.clone();
      dirVec = camera.position.clone();
      toVec = camera.position.clone();
      projVec = camera.position.clone();
      worldVec = camera.position.clone();
      playerVec = camera.position.clone();
    }
  }

  function resolveObject(cfg) {
    if (cfg.obj && cfg.obj.parent) return cfg.obj;
    cfg.obj = null;
    try {
      if (cfg.runNpc) {
        cfg.obj = window.__dhRunNpcObj || null;
      } else if (scene) {
        cfg.obj = scene.getObjectByName(cfg.objectName);
      }
    } catch (e) {
      cfg.obj = null;
    }
    return cfg.obj;
  }

  function isHierarchyVisible(obj) {
    var cur = obj;
    while (cur) {
      if (cur.visible === false) return false;
      cur = cur.parent;
    }
    return true;
  }

  function gameplayBusy() {
    try {
      if (window.__runGame && window.__runGame.active) return true;
      var cl = document.body && document.body.classList;
      if (!cl) return true;
      return cl.contains('running') ||
        cl.contains('bball-active') ||
        cl.contains('bball-dialog') ||
        cl.contains('fan-active') ||
        cl.contains('fan-dialog') ||
        cl.contains('farm-dialog') ||
        cl.contains('dh-photo-dialog') ||
        cl.contains('photo-active') ||
        cl.contains('dh-minigame');
    } catch (e) {
      return false;
    }
  }

  function isTouchMode() {
    try {
      return !!(document.body && document.body.classList.contains('is-touch'));
    } catch (e) {
      return false;
    }
  }

  function getDistanceLimits(touch) {
    return touch
      ? { enter: ENTER_TOUCH, exit: EXIT_TOUCH }
      : { enter: ENTER_DESKTOP, exit: EXIT_DESKTOP };
  }

  function resolvePlayerPosition() {
    var walking = false;
    try {
      walking = !!(document.body && document.body.classList.contains('walking')) ||
        !!(controls && controls.isLocked);
    } catch (e) {
      walking = false;
    }

    // 第一人称漫游时 orbit.target 仍是俯瞰镜头焦点，不会跟随玩家；
    // 手机伪指针锁也会保持 controls.isLocked=true，因此统一以相机水平坐标为准。
    if (walking) {
      playerVec.set(camera.position.x, 0, camera.position.z);
    } else if (orbit && orbit.target) {
      playerVec.set(orbit.target.x, 0, orbit.target.z);
    } else {
      playerVec.set(camera.position.x, 0, camera.position.z);
    }

    return {
      walking: walking,
      touch: isTouchMode(),
      x: playerVec.x,
      z: playerVec.z
    };
  }

  function pickLineIndex(cfg) {
    if (cfg.lines.length <= 1) {
      cfg.lastIndex = 0;
      return 0;
    }
    var idx = Math.floor(Math.random() * cfg.lines.length);
    while (idx === cfg.lastIndex) {
      idx = Math.floor(Math.random() * cfg.lines.length);
    }
    cfg.lastIndex = idx;
    return idx;
  }

  function setActive(nextKey) {
    if (nextKey === activeKey) return;

    if (activeKey && ui[activeKey]) {
      var oldUi = ui[activeKey];
      oldUi.el.classList.remove('is-show');
      oldUi.el.classList.remove('is-off');
    }

    activeKey = nextKey;

    if (activeKey && ui[activeKey]) {
      var cfg = byKey[activeKey];
      var bubble = ui[activeKey];
      bubble.text.textContent = cfg.lines[pickLineIndex(cfg)];
      bubble.el.classList.remove('is-off');
      // 文本更换后再加入显示态，保证淡出/淡入过渡稳定。
      void bubble.el.offsetWidth;
      bubble.el.classList.add('is-show');
    }
  }

  function placeBubble(cfg) {
    var bubble = ui[cfg.key];
    var obj = cfg.obj;
    if (!bubble || !obj || !camera) return false;

    try {
      obj.updateWorldMatrix(true, false);
      anchorVec.set(0, cfg.headY, 0);
      obj.localToWorld(anchorVec);

      camera.getWorldDirection(dirVec);
      toVec.subVectors(anchorVec, camera.position);
      if (dirVec.dot(toVec) <= 0) return false;

      projVec.copy(anchorVec).project(camera);
      if (projVec.z < -1 || projVec.z > 1) return false;

      var w = window.innerWidth || 1;
      var h = window.innerHeight || 1;
      var x = (projVec.x * 0.5 + 0.5) * w;
      var y = (-projVec.y * 0.5 + 0.5) * h;

      var halfW = (bubble.el.offsetWidth || 132) / 2 + 8;
      var minY = (bubble.el.offsetHeight || 76) + 14;
      x = Math.max(halfW, Math.min(w - halfW, x));
      y = Math.max(minY, Math.min(h - 12, y));

      bubble.el.style.transform =
        'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0) translate(-50%,-100%)';
      return true;
    } catch (e) {
      return false;
    }
  }

  function update(now) {
    if (!enabled) {
      if (activeKey) setActive(null);
      return;
    }

    ensureCampus();
    if (!camera) return;

    var move = resolvePlayerPosition();
    var limits = getDistanceLimits(move.touch);
    var busy = gameplayBusy();
    var previewing = !!(previewKey && now < previewUntil);
    var proximityAllowed = move.walking || previewing;
    var best = null;

    for (var i = 0; i < NPCS.length; i++) {
      var cfg = NPCS[i];
      var obj = resolveObject(cfg);
      if (!obj || !obj.getWorldPosition || !isHierarchyVisible(obj)) {
        cfg.near = false;
        cfg.dist = Infinity;
        continue;
      }

      obj.getWorldPosition(worldVec);
      var dx = playerVec.x - worldVec.x;
      var dz = playerVec.z - worldVec.z;
      var dist = Math.sqrt(dx * dx + dz * dz);
      cfg.dist = dist;

      if (cfg.near) {
        if (dist > limits.exit) cfg.near = false;
      } else if (dist <= limits.enter) {
        cfg.near = true;
      }

      if (proximityAllowed && !busy && cfg.near && (!best || dist < best.dist)) {
        best = { key: cfg.key, dist: dist };
      }
    }

    var nextKey = null;

    if (previewing) {
      nextKey = previewKey;
    } else if (!busy && move.walking) {
      if (activeKey) {
        var current = byKey[activeKey];
        if (current && current.near && current.dist <= limits.exit &&
          (!best || current.dist <= best.dist + SWITCH_ADVANTAGE)) {
          nextKey = activeKey;
        }
      }
      if (!nextKey && best) nextKey = best.key;
    }

    if (!previewing && previewKey && now >= previewUntil) {
      previewKey = null;
    }

    debugInfo = {
      version: VERSION,
      walking: move.walking,
      touch: move.touch,
      busy: busy,
      allowed: proximityAllowed,
      player: { x: Number(move.x.toFixed(2)), z: Number(move.z.toFixed(2)) },
      limits: limits,
      active: nextKey,
      npcs: NPCS.map(function (cfg) {
        return {
          key: cfg.key,
          found: !!cfg.obj,
          visible: cfg.obj ? isHierarchyVisible(cfg.obj) : false,
          near: cfg.near,
          dist: Number.isFinite(cfg.dist) ? Number(cfg.dist.toFixed(2)) : null
        };
      })
    };

    setActive(nextKey);

    if (activeKey) {
      var activeCfg = byKey[activeKey];
      var activeUi = ui[activeKey];
      if (activeCfg && activeUi) {
        var onScreen = placeBubble(activeCfg);
        activeUi.el.classList.toggle('is-off', !onScreen);
      }
    }
  }

  function loop(now) {
    window.requestAnimationFrame(loop);
    if (now - lastTick < TICK_MS) return;
    lastTick = now;
    try {
      update(now);
    } catch (e) {
      // 气泡是纯氛围层，任何异常都不能影响主循环和玩法。
      if (window && window.__dhNpcBubbleError !== e) {
        window.__dhNpcBubbleError = e;
      }
    }
  }

  function start() {
    if (!document.body) {
      window.setTimeout(start, 60);
      return;
    }
    injectStyle();
    createLayer();
    window.requestAnimationFrame(loop);
  }

  window.__dhNpcBubbles = {
    version: VERSION,
    get enterDistance() { return getDistanceLimits(isTouchMode()).enter; },
    get exitDistance() { return getDistanceLimits(isTouchMode()).exit; },
    get active() { return activeKey; },
    get debug() { return debugInfo; },
    getState: function () { return debugInfo; },
    configs: NPCS.map(function (cfg) {
      return { key: cfg.key, name: cfg.name, lines: cfg.lines.slice() };
    }),
    setEnabled: function (v) {
      enabled = !!v;
      if (!enabled) {
        previewKey = null;
        previewUntil = 0;
        setActive(null);
      }
    },
    preview: function (key, ms) {
      if (!byKey[key] || !ui[key]) return false;
      enabled = true;
      previewKey = key;
      previewUntil = performance.now() + (ms || 4200);
      setActive(null);
      setActive(key);
      return true;
    },
    hide: function () {
      previewKey = null;
      previewUntil = 0;
      setActive(null);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
