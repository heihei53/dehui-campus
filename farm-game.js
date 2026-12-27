/* ===== 菜园劳动课收购点 farm-game.js =====
 * 最小闭环：劳动老师发布订单 → 手持菜篮采摘 → 实时计数 → 回收购点交付
 * → 劳动积分 + 种子奖励；localStorage 保存货币/库存/订单。
 *
 * 菜园世界原点与内联 GARDEN-PATCH 对齐：GX=64, GZ=-82, GROUND=.06。
 * 本脚本只依赖 window.__campus，借用场景已有 Three 构造器；不修改压缩主程序。
 * 桌面按 E，手机端由 mobile-touch.js 把提示胶囊点击/交互键统一派发为 KeyE。
 */
(function () {
  'use strict';
  if (window.__dhFarmGameLoaded) return;
  window.__dhFarmGameLoaded = true;

  var SAVE_KEY = 'dh_farm_save_v1';
  var VERSION = '20261224a-plot-60s-cooldown';

  // 菜园南门本地 z≈67；门内两侧有樱桃树和曲廊收口，因此收购摊放在门外东侧空铺装。
  var GX = 64, GZ = -82, GROUND = .06;
  var STALL = { x: 5.4, z: 70.2, r: 3.4 };
  var PLOT_RANGE = 2.85; // 原有菜畦有碰撞，玩家会停在畦边，交互半径略放大

  var KINDS = {
    cabbage: { name: '白菜', emoji: '🥬', seedName: '白菜种子', color: 0x57a03c },
    carrot:  { name: '胡萝卜', emoji: '🥕', seedName: '胡萝卜种子', color: 0xef7d22 },
    tomato:  { name: '番茄', emoji: '🍅', seedName: '番茄种子', color: 0xe23b2e },
    corn:    { name: '玉米', emoji: '🌽', seedName: '玉米种子', color: 0xf2c94c },
    pumpkin: { name: '南瓜', emoji: '🎃', seedName: '南瓜种子', color: 0xe8842c },
    eggplant:{ name: '茄子', emoji: '🍆', seedName: '茄子种子', color: 0x7b3fa0 }
  };
  var KIND_IDS = ['cabbage', 'carrot', 'tomato', 'corn', 'pumpkin', 'eggplant'];
  var STARTER_VERSION = 'six-crops-v2';
  var PLOT_COOLDOWN_MS = 60000;

  var C = null;
  var T = {};
  var scene = null;
  var camera = null;
  var V3 = null;

  var root = null;
  var teacher = null;
  var basketRig = null;
  var basketFill = [];
  var cropNodes = [];
  var colliders = [];
  var gardenBounds = null;
  var plotsCache = null;
  var plotCooldowns = new Map();
  var winterCache = false;
  var winterCheckAt = 0;
  var lastFillSig = '';

  var tipEl = null, hudEl = null, modalEl = null, floatEl = null;
  var dialogOpen = false;
  var currentTarget = null;
  var lastActionAt = 0;
  var lastHudSig = '';
  var lastTipHtml = '';
  var frameStart = performance.now();

  var save = loadSave();
  persist(); // 把新增作物字段/首单迁移结果落盘

  function emptyBag() {
    var bag = {};
    KIND_IDS.forEach(function (k) { bag[k] = 0; });
    return bag;
  }

  function defaultSave() {
    return {
      version: 1,
      points: 0,
      seeds: emptyBag(),
      basket: emptyBag(),
      completed: 0,
      order: null,
      seenIntro: false
    };
  }

  function clampInt(v) {
    v = Math.floor(Number(v) || 0);
    return v < 0 ? 0 : v;
  }

  function isLegacyStarter(needs) {
    if (!needs) return false;
    var total = KIND_IDS.reduce(function (n, k) { return n + (needs[k] || 0); }, 0);
    return total === 3 && needs.cabbage === 2 && needs.carrot === 1 &&
      KIND_IDS.filter(function (k) { return k !== 'cabbage' && k !== 'carrot'; })
        .every(function (k) { return !needs[k]; });
  }

  function loadSave() {
    var d = defaultSave();
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return d;
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return d;
      d.points = clampInt(p.points);
      d.completed = clampInt(p.completed);
      ['seeds', 'basket'].forEach(function (bag) {
        if (p[bag] && typeof p[bag] === 'object') {
          KIND_IDS.forEach(function (k) { d[bag][k] = clampInt(p[bag][k]); });
        }
      });
      if (p.order && p.order.needs) {
        var needs = emptyBag();
        var has = false;
        KIND_IDS.forEach(function (k) {
          var n = clampInt(p.order.needs[k]);
          if (n > 0) has = true;
          needs[k] = n;
        });
        if (has) {
          d.order = {
            id: String(p.order.id || ('o' + Date.now())),
            needs: needs,
            reward: clampInt(p.order.reward) || 30,
            seedKind: KINDS[p.order.seedKind] ? p.order.seedKind : 'cabbage',
            seedQty: Math.max(1, clampInt(p.order.seedQty) || 1),
            starter: String(p.order.starter || '')
          };
        }
      }
      // 老版本第一单只有白菜/胡萝卜；未完成时平滑替换成六样新清单，已采数量仍保留在篮中。
      if (d.completed === 0 && d.order &&
          d.order.starter !== STARTER_VERSION && isLegacyStarter(d.order.needs)) {
        d.order = makeOrder(true);
      }
      // 没有进行中的订单时，菜篮/HUD 不应保留上一轮已交付或误采摘的余数。
      if (!d.order) d.basket = emptyBag();
      d.seenIntro = !!p.seenIntro;
    } catch (e) {
      console.warn('[farm] 存档读取失败，使用默认存档', e);
    }
    return d;
  }

  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {}
  }

  function basketTotal() {
    return KIND_IDS.reduce(function (n, k) { return n + save.basket[k]; }, 0);
  }

  function orderTotalNeed() {
    if (!save.order) return 0;
    return KIND_IDS.reduce(function (n, k) { return n + save.order.needs[k]; }, 0);
  }

  function canDeliver() {
    if (!save.order) return false;
    return KIND_IDS.every(function (k) {
      return save.basket[k] >= save.order.needs[k];
    });
  }

  function makeOrder(first) {
    var needs = emptyBag();
    var seedKind = KIND_IDS[Math.floor(Math.random() * KIND_IDS.length)];
    var seedQty = 1;
    var reward = 30;
    var starter = '';

    if (first) {
      // 第一单带同学认识菜园里的六种作物，每样只要 1 个。
      KIND_IDS.forEach(function (k) { needs[k] = 1; });
      reward = 90;
      seedKind = 'corn';
      seedQty = 3;
      starter = STARTER_VERSION;
    } else {
      var level = save.completed || 0;
      var kinds = KIND_IDS.slice();
      // 六种作物洗牌后取 1~3 种；完成越多，多品类订单概率略增。
      kinds.sort(function () { return Math.random() - .5; });
      var count = 1;
      if (level >= 1 && Math.random() < .62) count += 1;
      if (level >= 3 && Math.random() < .35) count += 1;
      count = Math.min(count, KIND_IDS.length);
      var totalQty = 0;
      for (var i = 0; i < count; i++) {
        var k = kinds[i];
        var qty = 1 + Math.floor(Math.random() * 2);
        if (level >= 4 && Math.random() < .35) qty += 1;
        needs[k] = qty;
        totalQty += qty;
      }
      reward = 24 + totalQty * 9 + Math.min(24, level * 2);
      seedQty = 1 + (Math.random() < .35 ? 1 : 0);
    }

    return {
      id: 'o' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      needs: needs,
      reward: reward,
      seedKind: seedKind,
      seedQty: seedQty,
      starter: starter
    };
  }

  function ensureCampus() {
    if (C) return true;
    C = window.__campus;
    if (!C || !C.scene || !C.camera) { C = null; return false; }
    scene = C.scene;
    camera = C.camera;
    V3 = camera.position.constructor;
    return true;
  }

  function collectConstructors() {
    if (T.Group && T.Mesh && T.BoxGeometry && T.MeshStandardMaterial) return true;
    var refMap = null;
    scene.traverse(function (o) {
      // Group 不是 Mesh，必须在 isMesh 提前返回之前收集。
      if (o.isGroup && !T.Group) T.Group = o.constructor;
      if (!o.isMesh) return;
      if (!T.Mesh) T.Mesh = o.constructor;
      if (o.geometry && o.geometry.type && !T[o.geometry.type]) {
        T[o.geometry.type] = o.geometry.constructor;
      }
      var ms = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      ms.forEach(function (m) {
        if (!m) return;
        if (!T[m.type]) T[m.type] = m.constructor;
        if (m.map && !refMap) refMap = m.map;
      });
    });
    if (!T.CanvasTexture && refMap) T.CanvasTexture = refMap.constructor;
    return !!(T.Group && T.Mesh && T.BoxGeometry && T.MeshStandardMaterial && T.CanvasTexture);
  }

  function std(color, opts) {
    return new T.MeshStandardMaterial(Object.assign({
      color: color, roughness: .86, metalness: 0
    }, opts || {}));
  }

  function addBox(parent, w, h, d, mat, x, y, z) {
    var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function addCyl(parent, rTop, rBottom, h, seg, mat, x, y, z) {
    var m = new T.Mesh(new T.CylinderGeometry(rTop, rBottom, h, seg || 10), mat);
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function addSphere(parent, r, mat, x, y, z, sx, sy, sz) {
    var m = new T.Mesh(new T.SphereGeometry(r, 12, 8), mat);
    m.position.set(x || 0, y || 0, z || 0);
    if (sx || sy || sz) m.scale.set(sx || 1, sy || 1, sz || 1);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function makeTextTexture(lines, bg, fg, border) {
    var cv = document.createElement('canvas');
    cv.width = 512; cv.height = 256;
    var g = cv.getContext('2d');
    g.fillStyle = bg || '#5b3a22';
    g.fillRect(0, 0, cv.width, cv.height);
    g.strokeStyle = border || 'rgba(255,226,160,.9)';
    g.lineWidth = 14;
    g.strokeRect(12, 12, cv.width - 24, cv.height - 24);
    g.fillStyle = fg || '#ffe9b8';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    var arr = Array.isArray(lines) ? lines : [lines];
    arr.forEach(function (line, i) {
      var size = i === 0 ? 64 : 34;
      g.font = '800 ' + size + 'px "Microsoft YaHei","PingFang SC",sans-serif';
      var y = arr.length === 1 ? 128 : (i === 0 ? 92 : 170);
      g.fillText(line, 256, y);
    });
    var tex = new T.CanvasTexture(cv);
    tex.anisotropy = 4;
    try {
      var anyMap = null;
      scene.traverse(function (o) {
        if (!anyMap && o.isMesh) {
          var ms = [].concat(o.material || []);
          for (var i = 0; i < ms.length; i++) if (ms[i] && ms[i].map) { anyMap = ms[i].map; break; }
        }
      });
      if (anyMap && anyMap.colorSpace) tex.colorSpace = anyMap.colorSpace;
    } catch (e) {}
    return tex;
  }

  function buildStall() {
    var wood = std('#8a5a32', { roughness: .92 });
    var woodDark = std('#5f3b22', { roughness: .95 });
    var cloth = std('#3f7d4e', { roughness: .9 });
    var skin = std('#f0c29a', { roughness: .72 });
    var shirt = std('#4f86b8', { roughness: .82 });
    var apron = std('#e8d7a8', { roughness: .9 });
    var hat = std('#d8b46a', { roughness: .95 });
    var signMat = new T.MeshStandardMaterial({
      map: makeTextTexture(['劳动课', '蔬菜收购点'], '#315c3a', '#fff0bd', '#d8c07a'),
      roughness: .7
    });

    var g = new T.Group();
    g.name = 'dh-farm-stall';
    g.position.set(GX + STALL.x, GROUND, GZ + STALL.z);
    scene.add(g);
    root.add(g);

    // 木桌和绿布
    addBox(g, 2.35, .14, .86, woodDark, 0, .82, .18);
    addBox(g, 2.18, .42, .08, cloth, 0, .58, .64);
    [[-1.02, -.28], [1.02, -.28], [-1.02, .58], [1.02, .58]].forEach(function (p) {
      addBox(g, .12, .78, .12, wood, p[0], .39, p[1]);
    });

    // 桌上的收货筐
    var basketMat = std('#a9713c', { roughness: .96 });
    addCyl(g, .34, .27, .28, 12, basketMat, -.62, 1.03, .18);
    addCyl(g, .30, .30, .04, 12, std('#6d4527'), -.62, 1.18, .18);
    addSphere(g, .11, std('#7cbf57'), -.72, 1.22, .18, 1.2, .7, 1.2);
    addSphere(g, .10, std('#cdeba6'), -.52, 1.22, .16, 1.1, .8, 1.1);
    addSphere(g, .09, std('#ef7d22'), -.60, 1.25, .30, .8, 1.2, .8);

    // 小秤
    addBox(g, .42, .08, .32, std('#d8d4c8', { metalness: .2, roughness: .45 }), .55, .94, .18);
    addCyl(g, .035, .035, .34, 8, std('#b9c0c2', { metalness: .4 }), .55, 1.12, .18);
    addBox(g, .46, .04, .30, std('#cfd6d8', { metalness: .35, roughness: .4 }), .55, 1.30, .18);

    // 招牌
    var sign = new T.Mesh(new T.PlaneGeometry(2.25, 1.12), signMat);
    sign.position.set(0, 2.18, -.34);
    sign.castShadow = true;
    g.add(sign);
    addBox(g, .10, 2.1, .10, woodDark, -.98, 1.35, -.38);
    addBox(g, .10, 2.1, .10, woodDark, .98, 1.35, -.38);

    // 劳动老师（面朝南门 +Z）
    teacher = new T.Group();
    teacher.name = 'dh-farm-teacher';
    teacher.position.set(0, 0, -.48);
    g.add(teacher);
    addCyl(teacher, .20, .24, .72, 10, shirt, 0, .78, 0);
    addBox(teacher, .34, .46, .06, apron, 0, .72, .21);
    addSphere(teacher, .20, skin, 0, 1.28, 0, .92, 1.05, .92);
    addCyl(teacher, .23, .23, .08, 14, hat, 0, 1.47, 0);
    addCyl(teacher, .15, .17, .16, 14, hat, 0, 1.57, 0);
    // 按要求做成没有五官的简洁劳动教师；头部只保留纯色体块和草帽。
    // 手臂
    var armL = addCyl(teacher, .055, .06, .55, 8, shirt, -.25, .82, .03);
    armL.rotation.z = -.28;
    var armR = addCyl(teacher, .055, .06, .55, 8, shirt, .25, .82, .03);
    armR.rotation.z = .28;

    colliders.push({
      x0: GX + STALL.x - 1.35, x1: GX + STALL.x + 1.35,
      z0: GZ + STALL.z - .62, z1: GZ + STALL.z + .72
    });
  }

  function makeCropModel(kind) {
    var g = new T.Group();
    var soil = std('#6b4426', { roughness: 1 });
    var ridge = std('#8a5a34', { roughness: 1 });
    addBox(g, 1.72, .20, .92, ridge, 0, .10, 0);
    addBox(g, 1.52, .12, .72, soil, 0, .22, 0);

    var leaf = std('#4f9440', { roughness: .9 });
    var leafLight = std('#7cbf57', { roughness: .9 });

    function cabbage(x, z) {
      addSphere(g, .15, std('#57a03c'), x, .39, z, 1.25, .72, 1.25);
      addSphere(g, .10, std('#cdeba6'), x, .45, z, 1, .78, 1);
      for (var i = 0; i < 4; i++) {
        var a = i / 4 * Math.PI * 2 + .4;
        var l = addSphere(g, .11, i % 2 ? leafLight : leaf,
          x + Math.cos(a) * .11, .34, z + Math.sin(a) * .11, 1.35, .45, 1.35);
        l.rotation.y = -a;
      }
    }
    function carrot(x, z) {
      var root = addCyl(g, .055, .012, .20, 7, std('#ef7d22'), x, .34, z);
      root.rotation.z = (Math.random() - .5) * .12;
      addCyl(g, 0, .10, .25, 7, leaf, x, .55, z);
      addSphere(g, .06, leafLight, x + .04, .52, z + .02, .8, 1.2, .8);
    }
    function tomato(x, z) {
      addSphere(g, .13, leaf, x, .43, z, 1.2, .8, 1.2);
      addSphere(g, .075, std('#e23b2e'), x - .08, .43, z + .08);
      addSphere(g, .075, std('#e23b2e'), x + .08, .42, z + .06);
      addSphere(g, .065, std('#c92f25'), x, .50, z - .08);
    }

    var fn = kind === 'carrot' ? carrot : (kind === 'tomato' ? tomato : cabbage);
    fn(-.42, -.12); fn(.02, .14); fn(.44, -.10);
    return g;
  }

  function buildCrops() {
    // 东西两侧各三箱，避开南门柱、樱桃树和最后一排大田。
    var layout = [
      [-10.2, 64.7, 'cabbage'], [-13.2, 64.7, 'carrot'], [-16.1, 64.7, 'tomato'],
      [10.2, 64.7, 'cabbage'], [13.2, 64.7, 'carrot'], [16.1, 64.7, 'tomato']
    ];
    layout.forEach(function (item, idx) {
      var lx = item[0], lz = item[1], kind = item[2];
      var g = makeCropModel(kind);
      g.name = 'dh-farm-crop-' + kind;
      g.position.set(GX + lx, GROUND, GZ + lz);
      scene.add(g);
      root.add(g);
      var node = {
        kind: kind, x: GX + lx, z: GZ + lz, group: g,
        ready: true, timer: 0, index: idx
      };
      cropNodes.push(node);
      colliders.push({
        x0: GX + lx - .92, x1: GX + lx + .92,
        z0: GZ + lz - .52, z1: GZ + lz + .52
      });
    });
  }

  function makeBasketStickerTexture() {
    var cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 128;
    var g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);

    function roundRect(x, y, w, h, r) {
      g.beginPath();
      g.moveTo(x + r, y);
      g.lineTo(x + w - r, y);
      g.quadraticCurveTo(x + w, y, x + w, y + r);
      g.lineTo(x + w, y + h - r);
      g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      g.lineTo(x + r, y + h);
      g.quadraticCurveTo(x, y + h, x, y + h - r);
      g.lineTo(x, y + r);
      g.quadraticCurveTo(x, y, x + r, y);
      g.closePath();
    }

    g.save();
    g.shadowColor = 'rgba(0,0,0,.28)';
    g.shadowBlur = 9;
    g.shadowOffsetY = 4;
    roundRect(10, 14, 492, 100, 24);
    g.fillStyle = '#fff1c7';
    g.fill();
    g.restore();

    roundRect(10, 14, 492, 100, 24);
    g.lineWidth = 7;
    g.strokeStyle = '#2f8f4e';
    g.stroke();

    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.font = '46px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
    g.fillText('🧺', 88, 66);
    g.textAlign = 'left';
    g.fillStyle = '#2f7040';
    g.font = '900 44px "PingFang SC","Microsoft YaHei",sans-serif';
    g.fillText('劳动菜篮', 145, 68);

    var tex = new T.CanvasTexture(cv);
    tex.anisotropy = 4;
    try {
      var anyMap = null;
      scene.traverse(function (o) {
        if (!anyMap && o.isMesh) {
          var ms = [].concat(o.material || []);
          for (var i = 0; i < ms.length; i++) if (ms[i] && ms[i].map) { anyMap = ms[i].map; break; }
        }
      });
      if (anyMap && anyMap.colorSpace) tex.colorSpace = anyMap.colorSpace;
    } catch (e) {}
    return tex;
  }

  function buildBasketRig() {
    basketRig = new T.Group();
    basketRig.name = 'dh-farm-hand-basket';
    basketRig.position.set(.31, -.30, -.78);
    basketRig.rotation.set(-.08, -.28, .06);
    basketRig.visible = false;
    camera.add(basketRig);
    if (!camera.parent) scene.add(camera);

    var basketMat = std('#b5793e', { roughness: .95, side: 2 });
    var dark = std('#6e4525', { roughness: .98 });
    var body = new T.Mesh(new T.CylinderGeometry(.27, .21, .30, 14, 1, true), basketMat);
    body.position.y = 0;
    body.castShadow = false;
    basketRig.add(body);
    addCyl(basketRig, .215, .215, .035, 14, dark, 0, -.15, 0);
    // 筐口箍：开口短圆柱，避免依赖场景中不一定存在的 TorusGeometry。
    var rim = new T.Mesh(new T.CylinderGeometry(.282, .272, .045, 14, 1, true), dark);
    rim.position.y = .15;
    rim.castShadow = false;
    basketRig.add(rim);
    // 提手用三段小方条拼成。
    addBox(basketRig, .035, .24, .035, dark, -.23, .27, 0);
    addBox(basketRig, .035, .24, .035, dark, .23, .27, 0);
    addBox(basketRig, .50, .035, .035, dark, 0, .39, 0);

    // 第一人称下篮身下半部贴近屏幕外，因此把弧形贴纸贴在可见的篮口外圈。
    var sticker = new T.Mesh(
      new T.CylinderGeometry(.289, .283, .052, 18, 1, true, -.31, .62),
      new T.MeshStandardMaterial({
        map: makeBasketStickerTexture(),
        transparent: true,
        alphaTest: .04,
        roughness: .82,
        metalness: 0,
        side: 2,
        polygonOffset: true,
        polygonOffsetFactor: -2
      })
    );
    sticker.position.y = .151;
    sticker.castShadow = false;
    basketRig.add(sticker);

    var colors = [0xcdeba6, 0x7cbf57, 0xef7d22, 0xe23b2e, 0xcdeba6, 0xef7d22, 0xe23b2e];
    colors.forEach(function (color, i) {
      var veg = addSphere(basketRig, .075, std(color),
        (i % 3 - 1) * .11, .16 + Math.floor(i / 3) * .055, (i % 2) * .08 - .04,
        1.1, .8, 1.1);
      veg.castShadow = false;
      veg.visible = false;
      basketFill.push(veg);
    });
  }

  function buildUI() {
    var style = document.createElement('style');
    style.textContent = [
      '#dhFarmHUD{position:fixed;left:14px;top:132px;z-index:45;display:none;pointer-events:none;',
      '  min-width:218px;max-width:286px;padding:10px 13px;border-radius:16px;',
      '  background:rgba(31,43,28,.76);color:#f4ffe8;border:1px solid rgba(190,230,140,.35);',
      '  box-shadow:0 10px 28px rgba(0,0,0,.32);backdrop-filter:blur(8px);',
      '  font:700 13px/1.45 "PingFang SC","Microsoft YaHei",sans-serif;}',
      '#dhFarmHUD .row{display:flex;align-items:center;gap:8px;}',
      '#dhFarmHUD .count{font-size:18px;color:#ffe08a;}',
      '#dhFarmHUD .chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px;}',
      '#dhFarmHUD .chip{padding:3px 8px;border-radius:999px;background:rgba(255,255,255,.10);font-size:12px;}',
      '#dhFarmHUD .chip.done{background:rgba(91,224,138,.24);color:#c9ffd8;}',
      '#dhFarmHUD .pts{margin-left:auto;color:#ffd86b;font-size:12px;}',
      '#dhFarmTip{position:fixed;left:50%;bottom:19%;transform:translateX(-50%);z-index:60;display:none;',
      '  pointer-events:none;padding:9px 16px;border-radius:999px;background:rgba(28,35,22,.78);',
      '  color:#f3ffd9;border:1px solid rgba(202,235,142,.38);white-space:nowrap;',
      '  box-shadow:0 8px 24px rgba(0,0,0,.35);backdrop-filter:blur(8px);',
      '  font:700 13px/1.4 "PingFang SC","Microsoft YaHei",sans-serif;}',
      '#dhFarmTip .key{display:inline-block;margin-right:6px;padding:1px 7px;border-radius:7px;',
      '  background:#ffe08a;color:#3d2b12;font-weight:900;}',
      '#dhFarmFloat{position:fixed;left:50%;top:57%;z-index:70;pointer-events:none;opacity:0;',
      '  transform:translate(-50%,8px) scale(.9);color:#fff3a6;font-size:22px;font-weight:1000;',
      '  text-shadow:0 3px 10px rgba(0,0,0,.55);font-family:"PingFang SC","Microsoft YaHei",sans-serif;}',
      '#dhFarmFloat.pop{animation:dhFarmFloatUp .72s ease-out;}',
      '@keyframes dhFarmFloatUp{0%{opacity:0;transform:translate(-50%,10px) scale(.82);}',
      '  18%{opacity:1;transform:translate(-50%,0) scale(1.08);}',
      '  72%{opacity:1;transform:translate(-50%,-18px) scale(1);}',
      '  100%{opacity:0;transform:translate(-50%,-34px) scale(.96);}}',
      '#dhFarmModal{position:fixed;inset:0;z-index:10000;display:none;align-items:center;justify-content:center;',
      '  padding:20px;background:rgba(15,20,12,.46);backdrop-filter:blur(3px);}',
      '#dhFarmModal.show{display:flex;}',
      '#dhFarmModal .card{width:min(440px,94vw);max-height:86vh;overflow:auto;border-radius:24px;',
      '  background:linear-gradient(180deg,#fff8e7,#f1e4c8);color:#3f2d1b;padding:24px 24px 20px;',
      '  border:3px solid #c79a55;box-shadow:0 24px 70px rgba(0,0,0,.45);',
      '  font-family:"PingFang SC","Microsoft YaHei",sans-serif;}',
      '#dhFarmModal .face{font-size:44px;line-height:1;text-align:center;}',
      '#dhFarmModal h2{margin:8px 0 4px;text-align:center;font-size:24px;color:#315c3a;}',
      '#dhFarmModal .sub{text-align:center;font-size:13px;color:#7b6244;margin-bottom:14px;}',
      '#dhFarmModal .order{background:rgba(255,255,255,.58);border:1px solid rgba(122,88,45,.18);',
      '  border-radius:16px;padding:13px 14px;margin:10px 0;}',
      '#dhFarmModal .line{display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-weight:800;}',
      '#dhFarmModal .ok{color:#238348;}',
      '#dhFarmModal .lack{color:#c25b2c;}',
      '#dhFarmModal .reward{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0;}',
      '#dhFarmModal .pill{padding:7px 11px;border-radius:999px;background:#e8f3d4;color:#315c3a;font-weight:900;font-size:13px;}',
      '#dhFarmModal .pill.seed{background:#fff0c8;color:#8a5a16;}',
      '#dhFarmModal .rowbtns{display:flex;gap:10px;margin-top:16px;}',
      '#dhFarmModal button{flex:1;border:0;border-radius:14px;padding:12px 14px;font-size:15px;font-weight:900;',
      '  cursor:pointer;font-family:inherit;}',
      '#dhFarmModal .primary{background:linear-gradient(145deg,#62bd68,#2f8f4e);color:#fff;',
      '  box-shadow:0 8px 18px rgba(47,143,78,.28);}',
      '#dhFarmModal .primary:disabled{filter:grayscale(.7);opacity:.55;cursor:not-allowed;box-shadow:none;}',
      '#dhFarmModal .ghost{background:#e3d4b7;color:#5e462b;}',
      '#dhFarmModal .note{font-size:12px;color:#8a7356;text-align:center;margin-top:10px;}',
      '@media (max-width:820px){',
      '  #dhFarmHUD{top:calc(126px + env(safe-area-inset-top));left:10px;min-width:190px;max-width:230px;padding:8px 10px;}',
      '  #dhFarmTip{bottom:calc(168px + env(safe-area-inset-bottom));max-width:88vw;white-space:normal;text-align:center;}',
      '  #dhFarmModal .card{padding:20px 17px 16px;border-radius:20px;}',
      '}'
    ].join('\n');
    document.head.appendChild(style);

    hudEl = document.createElement('div');
    hudEl.id = 'dhFarmHUD';
    hudEl.setAttribute('data-touch-stop', '1');
    document.body.appendChild(hudEl);

    tipEl = document.createElement('div');
    tipEl.id = 'dhFarmTip';
    document.body.appendChild(tipEl);

    floatEl = document.createElement('div');
    floatEl.id = 'dhFarmFloat';
    document.body.appendChild(floatEl);

    modalEl = document.createElement('div');
    modalEl.id = 'dhFarmModal';
    modalEl.className = 'modal dialog dh-farm-dialog';
    modalEl.setAttribute('data-touch-stop', '1');
    document.body.appendChild(modalEl);
  }

  function orderChips() {
    if (!save.order) return '';
    return KIND_IDS.filter(function (k) { return save.order.needs[k] > 0; }).map(function (k) {
      var need = save.order.needs[k];
      var have = Math.min(save.basket[k], need);
      var done = have >= need;
      return '<span class="chip ' + (done ? 'done' : '') + '">' +
        KINDS[k].emoji + ' ' + KINDS[k].name + ' ' + have + '/' + need + '</span>';
    }).join('');
  }

  function updateHUD() {
    if (!hudEl) return;
    var walking = document.body.classList.contains('walking');
    var total = basketTotal();
    // 菜篮任务卡只在“已接单且未交付”期间显示；雪季菜园停开，交付后也不常驻。
    var show = walking && !dialogOpen && !!save.order && !isWinter();
    var sig = show
      ? [total, save.points, save.completed, JSON.stringify(save.order.needs)].join('|')
      : 'hidden';

    if (sig !== lastHudSig) {
      lastHudSig = sig;
      hudEl.style.display = show ? 'block' : 'none';
      if (show) {
        hudEl.innerHTML =
          '<div class="row"><span>🧺 菜篮</span><span class="count">' + total + '</span>' +
          '<span class="pts">🏅 ' + save.points + '</span></div>' +
          '<div class="chips">' + orderChips() + '</div>';
      }
    }

    if (basketRig) {
      // 手持菜篮只属于当前订单；校外/雪季隐藏模型，菜园和收购点内可见。
      basketRig.visible = show && isInFarmZone();
      var fillSig = KIND_IDS.map(function (k) { return save.basket[k]; }).join(',');
      if (fillSig !== lastFillSig) {
        lastFillSig = fillSig;
        var shown = Math.min(basketFill.length, total);
        basketFill.forEach(function (m, i) {
          m.visible = i < shown;
          if (i < shown) {
            var acc = 0;
            var k = KIND_IDS[0];
            for (var ki = 0; ki < KIND_IDS.length; ki++) {
              var kid = KIND_IDS[ki];
              acc += save.basket[kid];
              if (i < acc) { k = kid; break; }
            }
            if (m.userData.kind !== k) {
              m.userData.kind = k;
              m.material.color.setHex(KINDS[k].color);
            }
          }
        });
      }
    }
  }

  function hideTip() {
    if (!tipEl) return;
    lastTipHtml = '';
    tipEl.style.display = 'none';
  }

  function showTip(html) {
    if (!tipEl || dialogOpen) return;
    if (lastTipHtml !== html) {
      lastTipHtml = html;
      tipEl.innerHTML = html;
    }
    tipEl.style.display = 'block';
  }

  function orderLinesDetailed() {
    if (!save.order) return '';
    return KIND_IDS.filter(function (k) { return save.order.needs[k] > 0; }).map(function (k) {
      var need = save.order.needs[k];
      var have = save.basket[k];
      var ok = have >= need;
      return '<div class="line ' + (ok ? 'ok' : 'lack') + '"><span>' +
        KINDS[k].emoji + ' ' + KINDS[k].name + '</span><span>' +
        Math.min(have, need) + ' / ' + need + (ok ? ' ✓' : '（还缺 ' + (need - Math.min(have, need)) + '）') +
        '</span></div>';
    }).join('');
  }

  function openModal(view) {
    if (isWinter(true)) return; // 雪季劳动课停开，不弹订单窗。
    dialogOpen = true;
    document.body.classList.add('farm-dialog');
    modalEl.classList.add('show');
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    clearMoveKeys();
    hideTip();
    renderModal(view || 'order');
    updateHUD();
  }

  function closeModal() {
    dialogOpen = false;
    document.body.classList.remove('farm-dialog');
    modalEl.classList.remove('show');
    updateHUD();
  }

  function renderModal(view) {
    if (view === 'reward') {
      var r = modalEl._lastReward || { points: 0, seedKind: 'cabbage', seedQty: 1 };
      modalEl.innerHTML =
        '<div class="card" data-touch-stop="1">' +
        '<div class="face">🧺✨</div><h2>交付完成！</h2>' +
        '<div class="sub">劳动老师把蔬菜送去了学校小厨房。</div>' +
        '<div class="reward">' +
          '<span class="pill">🏅 劳动积分 +' + r.points + '</span>' +
          '<span class="pill seed">🌱 ' + KINDS[r.seedKind].seedName + ' ×' + r.seedQty + '</span>' +
        '</div>' +
        '<div class="note">种子已记入种子柜，等种植玩法开放后就能播种。</div>' +
        '<div class="rowbtns"><button class="primary" id="dhFarmNext">接下一单</button>' +
        '<button class="ghost" id="dhFarmWalk">先逛会儿</button></div>' +
        '</div>';
      modalEl.querySelector('#dhFarmNext').onclick = function () {
        save.order = makeOrder(false);
        persist();
        renderModal('order');
      };
      modalEl.querySelector('#dhFarmWalk').onclick = closeModal;
      return;
    }

    if (!save.order) {
      var firstOrder = save.completed === 0;
      var introDetail = firstOrder
        ? '<div class="line"><span>第一单</span><span>六样蔬菜各 1 个</span></div>' +
          '<div class="line"><span>奖励</span><span class="ok">90 积分 + 玉米种子×3</span></div>'
        : '<div class="line"><span>下一单</span><span>劳动老师正在整理新清单</span></div>';
      modalEl.innerHTML =
        '<div class="card" data-touch-stop="1">' +
        '<div class="face">🧺</div><h2>劳动课收购点</h2>' +
        '<div class="sub">' + (firstOrder ? '六种蔬菜都成熟啦，按劳动清单采摘并送过来吧。' : '休息好了就来领取下一张劳动订单吧。') + '</div>' +
        '<div class="order">' + introDetail +
        '<div class="line"><span>当前积分</span><span>🏅 ' + save.points + '</span></div>' +
        '<div class="line"><span>已完成订单</span><span>' + save.completed + ' 单</span></div></div>' +
        '<div class="note">领取订单后才会出现菜篮和采摘提示；交付完成后自动收起。</div>' +
        '<div class="rowbtns"><button class="primary" id="dhFarmAccept">' + (firstOrder ? '领取第一份订单' : '领取新订单') + '</button>' +
        '<button class="ghost" id="dhFarmLater">再逛会儿</button></div>' +
        '</div>';
      modalEl.querySelector('#dhFarmAccept').onclick = function () {
        save.order = makeOrder(firstOrder);
        save.seenIntro = true;
        persist();
        renderModal('order');
      };
      modalEl.querySelector('#dhFarmLater').onclick = closeModal;
      return;
    }

    var deliverable = canDeliver();
    modalEl.innerHTML =
      '<div class="card" data-touch-stop="1">' +
      '<div class="face">📋</div><h2>今日劳动订单</h2>' +
      '<div class="sub">按清单采摘，凑齐后回到收购点交付；交付后菜篮自动清空收起。</div>' +
      '<div class="order">' + orderLinesDetailed() + '</div>' +
      '<div class="reward">' +
        '<span class="pill">🏅 ' + save.order.reward + ' 积分</span>' +
        '<span class="pill seed">🌱 ' + KINDS[save.order.seedKind].seedName + ' ×' + save.order.seedQty + '</span>' +
      '</div>' +
      '<div class="rowbtns"><button class="primary" id="dhFarmDeliver"' + (deliverable ? '' : ' disabled') + '>交付订单</button>' +
      '<button class="ghost" id="dhFarmClose">继续采摘</button></div>' +
      '<div class="note">进南门靠近菜畦按 E / 点提示采摘；每块地采完后需冷却 1 分钟，菜模型会保留。</div>' +
      '</div>';

    modalEl.querySelector('#dhFarmClose').onclick = closeModal;
    var btn = modalEl.querySelector('#dhFarmDeliver');
    if (deliverable) {
      btn.onclick = function () {
        var order = save.order;
        // 交付时把本篮蔬菜一并交给收购点，避免完成后仍残留计数和手持菜篮。
        save.basket = emptyBag();
        save.points += order.reward;
        save.seeds[order.seedKind] += order.seedQty;
        save.completed += 1;
        modalEl._lastReward = {
          points: order.reward,
          seedKind: order.seedKind,
          seedQty: order.seedQty
        };
        save.order = null;
        persist();
        updateHUD();
        renderModal('reward');
      };
    }
  }

  function clearMoveKeys() {
    try {
      var keys = C && C.keys;
      if (keys) {
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
         'ShiftLeft', 'ShiftRight', 'Space'].forEach(function (k) { keys[k] = false; });
      }
    } catch (e) {}
  }

  function otherGameActive() {
    var b = document.body.classList;
    if (b.contains('running') || b.contains('bball-active') || b.contains('fan-active') ||
        b.contains('snow-active') || b.contains('snow-dialog') || b.contains('dh-minigame')) return true;
    try { if (window.RunGame && window.RunGame.active) return true; } catch (e) {}
    try { if (window.__dhBballEntry && (window.__dhBballEntry.active || window.__dhBballEntry.dialogOpen)) return true; } catch (e) {}
    try { if (window.__dhFanDance && (window.__dhFanDance.active || window.__dhFanDance.dialogOpen)) return true; } catch (e) {}
    try {
      var si = window.__snowGame && window.__snowGame.info && window.__snowGame.info();
      if (si && (si.active || si.running || si.dialogOpen)) return true;
    } catch (e) {}
    return false;
  }

  function isControlLocked() {
    return !!document.pointerLockElement || document.body.classList.contains('is-touch');
  }

  function distanceTo(x, z) {
    var p = camera.position;
    return Math.hypot(p.x - x, p.z - z);
  }

  function gardenPlots() {
    if (plotsCache) return plotsCache;
    var plots = window.__dhGardenPlots;
    if (!plots || !plots.length) return [];
    plotsCache = plots.filter(function (p) { return p && KINDS[p.kind]; });
    return plotsCache;
  }

  function plotKey(p) {
    if (!p) return 'unknown';
    if (p.id != null) return 'id:' + p.id;
    if (p.key != null) return 'key:' + p.key;
    return 'xy:' + Math.round(p.x * 10) / 10 + ',' + Math.round(p.z * 10) / 10;
  }

  function plotCooldownRemaining(p, now) {
    if (!p) return 0;
    var key = plotKey(p);
    var until = plotCooldowns.get(key) || 0;
    var t = now == null ? performance.now() : now;
    var remain = until - t;
    if (remain <= 0) {
      if (until) plotCooldowns.delete(key);
      return 0;
    }
    return remain;
  }

  function activePlotCooldowns() {
    var now = performance.now();
    return gardenPlots().map(function (p) {
      return {
        kind: p.kind,
        x: p.x,
        z: p.z,
        remainingMs: plotCooldownRemaining(p, now)
      };
    }).filter(function (item) { return item.remainingMs > 0; });
  }

  // 与主程序/雪人入口一致：按下雪按钮或积雪 cover 足够高都视为冬季。
  function isWinter(force) {
    var now = performance.now();
    if (!force && now - winterCheckAt < 500) return winterCache;
    winterCheckAt = now;
    var buttonOn = false;
    var cover = 0;
    try {
      var btn = document.querySelector('#weatherBar [data-wx="snow"]');
      buttonOn = !!(btn && btn.classList.contains('on'));
      var weather = (C && C.weather) || (window.__campus && window.__campus.weather);
      if (weather && typeof weather.cover === 'number') cover = weather.cover;
    } catch (e) {}
    winterCache = buttonOn || cover > .5;
    return winterCache;
  }

  function isInFarmZone() {
    if (!camera) return false;
    var x = camera.position.x;
    var z = camera.position.z;
    // 南门外收购摊和门口缓冲区。
    if (Math.hypot(x - (GX + STALL.x), z - (GZ + STALL.z)) < 9) return true;

    var plots = gardenPlots();
    if (!plots.length) return false;
    if (!gardenBounds) {
      var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      plots.forEach(function (p) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
      });
      gardenBounds = { minX: minX - 7, maxX: maxX + 7, minZ: minZ - 7, maxZ: maxZ + 7 };
    }
    var b = gardenBounds;
    return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
  }

  function popFloat(text) {
    if (!floatEl) return;
    floatEl.textContent = text;
    floatEl.classList.remove('pop');
    void floatEl.offsetWidth; // 重置动画，支持连续采摘时重复播放
    floatEl.classList.add('pop');
  }

  function showHarvestFloat(kind) {
    popFloat(KINDS[kind].emoji + ' +1 ' + KINDS[kind].name);
  }

  function showCooldownFloat(remainMs) {
    popFloat('⏳ 这块地还需 ' + Math.ceil(remainMs / 1000) + ' 秒');
  }

  function harvestPlot(p) {
    if (isWinter(true) || !save.order || canDeliver()) return false;
    if (!p || !KINDS[p.kind]) return false;
    var remainMs = plotCooldownRemaining(p);
    if (remainMs > 0) {
      showCooldownFloat(remainMs);
      return false;
    }
    // 只增加篮子计数和轻量反馈，不隐藏、销毁或重建原有作物模型。
    save.basket[p.kind] += 1;
    plotCooldowns.set(plotKey(p), performance.now() + PLOT_COOLDOWN_MS);
    persist();
    updateHUD();
    showHarvestFloat(p.kind);
    if (navigator.vibrate) { try { navigator.vibrate(18); } catch (e) {} }
    return true;
  }

  function findTarget() {
    if (isWinter()) return null;
    var best = null, bestD = Infinity;
    var stallD = distanceTo(STALL.x + GX, STALL.z + GZ);
    if (stallD < STALL.r) {
      best = { type: 'stall', d: stallD };
      bestD = stallD;
    }
    // 未接单或本单已采齐时，菜畦不出现采摘提示，避免任务结束后仍可无目的采摘。
    if (save.order && !canDeliver()) {
      var readyD = Infinity, coolD = Infinity;
      var readyTarget = null, coolTarget = null;
      gardenPlots().forEach(function (p) {
        var d = distanceTo(p.x, p.z);
        if (d >= PLOT_RANGE || d >= bestD) return;
        // 身边有可采菜地时优先选它；都在冷却时才提示最近地块的倒计时。
        if (plotCooldownRemaining(p) > 0) {
          if (d < coolD) {
            coolD = d;
            coolTarget = { type: 'plot', plot: p, d: d };
          }
        } else if (d < readyD) {
          readyD = d;
          readyTarget = { type: 'plot', plot: p, d: d };
        }
      });
      best = readyTarget || coolTarget;
      if (best) bestD = best.d;
    }
    return best;
  }

  function actOnTarget() {
    if (isWinter(true) || !currentTarget) return;
    if (currentTarget.type === 'stall') {
      openModal('order');
    } else if (currentTarget.type === 'plot') {
      harvestPlot(currentTarget.plot);
    }
  }

  window.addEventListener('keydown', function (e) {
    if (e.code !== 'KeyE' || e.repeat) return;
    if (!ensureCampus() || !document.body.classList.contains('walking')) return;
    if (dialogOpen || otherGameActive()) return;
    if (!isControlLocked()) return;
    if (!currentTarget) return;
    e.preventDefault();
    e.stopPropagation();
    var now = performance.now();
    if (now - lastActionAt < 420) return;
    lastActionAt = now;
    actOnTarget();
  }, true);

  function resolveCollisions() {
    if (!colliders.length) return;
    var p = camera.position;
    if (Math.abs(p.y - 1.65) > .7) return;
    for (var i = 0; i < colliders.length; i++) {
      var b = colliders[i];
      if (p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1) {
        var dl = p.x - b.x0, dr = b.x1 - p.x;
        var dn = p.z - b.z0, ds = b.z1 - p.z;
        var m = Math.min(dl, dr, dn, ds);
        if (m === dl) p.x = b.x0;
        else if (m === dr) p.x = b.x1;
        else if (m === dn) p.z = b.z0;
        else p.z = b.z1;
      }
    }
  }

  function frame() {
    requestAnimationFrame(frame);
    if (!ensureCampus() || !root) return;

    var walking = document.body.classList.contains('walking');
    if (!walking) {
      currentTarget = null;
      hideTip();
      if (basketRig) basketRig.visible = false;
      if (dialogOpen) closeModal();
      return;
    }

    if (isWinter()) {
      currentTarget = null;
      hideTip();
      if (dialogOpen) closeModal();
      if (basketRig) basketRig.visible = false;
      updateHUD();
      return;
    }

    if (dialogOpen) {
      clearMoveKeys();
      currentTarget = null;
      hideTip();
      updateHUD();
      return;
    }

    if (otherGameActive() || !isControlLocked()) {
      currentTarget = null;
      hideTip();
      updateHUD();
      return;
    }

    resolveCollisions();
    currentTarget = findTarget();

    if (!currentTarget) {
      hideTip();
    } else if (currentTarget.type === 'stall') {
      showTip('<span class="key">E</span>' + (save.order ? '找劳动老师交付蔬菜' : '找劳动老师领取订单'));
    } else if (currentTarget.type === 'plot') {
      var p = currentTarget.plot;
      var remainMs = plotCooldownRemaining(p);
      if (remainMs > 0) {
        showTip('⏳ ' + KINDS[p.kind].name + '地冷却中 ' + Math.ceil(remainMs / 1000) + ' 秒');
      } else {
        showTip('<span class="key">E</span>采摘' + KINDS[p.kind].name);
      }
    }

    if (teacher) {
      var t = (performance.now() - frameStart) / 1000;
      teacher.rotation.y = Math.sin(t * .7) * .05;
    }
    if (basketRig && basketRig.visible) {
      var walk = Math.sin((performance.now() - frameStart) / 130) * .012;
      basketRig.rotation.z = .06 + walk;
      basketRig.position.y = -.30 + Math.abs(walk) * .6;
    }
    updateHUD();
  }

  function build() {
    if (!ensureCampus()) return false;
    if (!collectConstructors()) return false;
    try {
      root = new T.Group();
      root.name = 'dh-farm-game';
      scene.add(root);
      buildStall();
      // 采摘直接复用原有菜园作物模型与 window.__dhGardenPlots，不再额外创建菜箱。
      buildBasketRig();
      buildUI();
      updateHUD();
      frame();
      window.__dhFarmGame = {
        version: VERSION,
        get dialogOpen() { return dialogOpen; },
        info: function () {
          return {
            version: VERSION,
            points: save.points,
            completed: save.completed,
            basket: Object.assign({}, save.basket),
            order: save.order ? JSON.parse(JSON.stringify(save.order)) : null,
            dialogOpen: dialogOpen,
            winter: isWinter(true),
            target: currentTarget ? currentTarget.type : null,
            plotCooldowns: activePlotCooldowns(),
            position: [camera.position.x, camera.position.z]
          };
        },
        open: function () { openModal('order'); },
        harvest: function (kind) {
          var p = gardenPlots().find(function (item) {
            return !kind || item.kind === kind;
          });
          return p ? harvestPlot(p) : false;
        }
      };
      console.info('[farm] 劳动课收购点已生成', STALL);
      return true;
    } catch (e) {
      console.error('[farm] 构建失败', e);
      return true; // 构造错误重试无意义，停止轮询。
    }
  }

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = build(); } catch (e) { console.error('[farm] boot error', e); ok = true; }
    if (ok || ++tries > 160) clearInterval(timer);
  }, 250);
})();
