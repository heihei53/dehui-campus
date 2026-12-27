/* ===== 正门—主楼中轴花园：按实景航拍重排草坪、绿篱、花坛和路侧花盆 =====
 * 只做视觉层：隐藏旧的椭圆色环和低矮花坛，保留道路、路灯、雕塑、大树与碰撞。
 * 坐标口径与校园主场景一致：中轴 x=0，主楼在 -z，校门在 +z。
 */
(function () {
  'use strict';
  if (window.__dhEntranceGardenLoaded) return;
  var VERSION = '20261225y-south-willow-billboards';
  window.__dhEntranceGardenLoaded = VERSION;
  window.__dhEntranceGardenErrors = [];
  var removedWingPines = [];

  var root = null;
  var GARDEN_Z_MIN = -14;
  var GARDEN_Z_MAX = 58.2;
  var GARDEN_X_MAX = 53.5;

  function boot() {
    var C = window.__campus;
    if (!C || !C.scene || !C.camera) return false;
    var scene = C.scene;

    var T = {};
    var shapeCtor = null;
    scene.traverse(function (o) {
      if (o.isGroup && !T.Group) T.Group = o.constructor;
      if (!o.isMesh) return;
      if (!T.Mesh) T.Mesh = o.constructor;
      if (o.geometry) {
        var gt = o.geometry.type;
        if (gt && !T[gt]) T[gt] = o.geometry.constructor;
        if (gt === 'ShapeGeometry' && !shapeCtor) {
          var sh = o.geometry.parameters && o.geometry.parameters.shapes;
          var first = Array.isArray(sh) ? sh[0] : sh;
          if (first && first.constructor) shapeCtor = first.constructor;
        }
      }
      var mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      mats.forEach(function (m) {
        if (m && m.type && !T[m.type]) T[m.type] = m.constructor;
        if (m && m.map && !T.CanvasTexture) T.CanvasTexture = m.map.constructor;
      });
    });

    if (!T.Group || !T.Mesh || !T.BoxGeometry || !T.CylinderGeometry || !T.ConeGeometry ||
        !T.IcosahedronGeometry || !T.SphereGeometry || !T.MeshStandardMaterial) {
      return false;
    }

    function mat(color, roughness) {
      return new T.MeshStandardMaterial({ color: color, roughness: roughness == null ? .92 : roughness });
    }

    function makeGrassStickerTexture() {
      if (!T.CanvasTexture) return null;
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#57a84b';
      ctx.fillRect(0, 0, 256, 256);
      for (var i = 0; i < 5200; i++) {
        var x = Math.random() * 256, y = Math.random() * 256;
        ctx.fillStyle = Math.random() > .5 ? 'rgba(190,235,126,.16)' : 'rgba(24,86,34,.18)';
        ctx.fillRect(x, y, 1 + Math.random() * 1.4, 1 + Math.random() * 1.4);
      }
      ctx.lineWidth = 1;
      for (var b = 0; b < 850; b++) {
        var bx = Math.random() * 256, by = Math.random() * 256;
        ctx.strokeStyle = Math.random() > .45 ? 'rgba(174,226,105,.28)' : 'rgba(28,101,42,.24)';
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + (Math.random() - .5) * 3, by - 2 - Math.random() * 4);
        ctx.stroke();
      }
      var tex = new T.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = 10497;
      tex.repeat.set(2.1, 3.1);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
      }
      return tex;
    }

    var grassStickerTexture = makeGrassStickerTexture();

    var M = {
      lawn: mat('#58a94d', 1),
      lawnSticker: grassStickerTexture
        ? new T.MeshStandardMaterial({ map: grassStickerTexture, roughness: 1 })
        : mat('#58a94d', 1),
      lawnLight: mat('#69bb58', 1),
      lawnDark: mat('#3f873d', 1),
      curb: mat('#d9d3c6', .86),
      soil: mat('#754b34', 1),
      hedge: mat('#2f7138', .98),
      hedgeLight: mat('#438a42', .98),
      pot: mat('#8e3b32', .82),
      red: mat('#d94b54', .72),
      yellow: mat('#f4d35e', .72),
      purple: mat('#a64cc2', .72),
      pink: mat('#ef7aa8', .72),
      white: mat('#f7f4e8', .72)
    };

    // 中轴花园晚于主场景自然天气补丁创建；用材质颜色+自发光交叉到雪色，
    // 避免新增草坪、路缘和花境底贴在冬天留下一个个绿色圆/方形轮廓。
    var gardenSnowAmount = 0;
    var gardenSnowTarget = 0;
    var gardenGroundMeshes = [];
    var treeSnowMaterials = [];

    function rememberGardenGround(mesh) {
      if (!mesh || !mesh.material || !mesh.material.color) return;
      mesh.userData.__dhGardenGroundSnow = true;
      var m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (m && m.color) {
        mesh.userData.__dhGardenBaseColor = [m.color.r, m.color.g, m.color.b];
      }
      gardenGroundMeshes.push(mesh);
    }

    function updateGardenSnowTarget() {
      var snow = document.body.classList.contains('snow-active') ? 1 : 0;
      if (C.weather && typeof C.weather.cover === 'number' && C.weather.cover > .02) {
        snow = Math.max(snow, Math.min(1, C.weather.cover));
      }
      gardenSnowTarget = snow;
    }
    function tickGardenSnowMaterial() {
      gardenSnowAmount += (gardenSnowTarget - gardenSnowAmount) * .10;
      if (Math.abs(gardenSnowTarget - gardenSnowAmount) < .002) {
        gardenSnowAmount = gardenSnowTarget;
      }
      var t = gardenSnowAmount;
      var darken = 1 - .94 * t;
      for (var i = 0; i < gardenGroundMeshes.length; i++) {
        var mesh = gardenGroundMeshes[i];
        var base = mesh.userData.__dhGardenBaseColor;
        if (!base) continue;
        var materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (var j = 0; j < materials.length; j++) {
          var m = materials[j];
          if (!m || !m.color) continue;
          m.color.setRGB(base[0] * darken, base[1] * darken, base[2] * darken);
          if (m.emissive) {
            m.emissive.setRGB(.93 * t, .95 * t, .985 * t);
            m.emissiveIntensity = 1;
          }
        }
      }
      for (var ti = 0; ti < treeSnowMaterials.length; ti++) {
        var tm = treeSnowMaterials[ti];
        var tb = tm.userData.__dhTreeBaseColor;
        if (!tb || !tm.color) continue;
        var snowMix = t * .78;
        tm.color.setRGB(
          tb.r + (.84 - tb.r) * snowMix,
          tb.g + (.90 - tb.g) * snowMix,
          tb.b + (.94 - tb.b) * snowMix
        );
      }
    }
    updateGardenSnowTarget();
    tickGardenSnowMaterial();
    setInterval(updateGardenSnowTarget, 250);
    setInterval(tickGardenSnowMaterial, 90);

    root = new T.Group();
    root.name = 'dh-entrance-garden-20261224a';
    scene.add(root);

    var shrubGeo = new T.IcosahedronGeometry(.5, 1);
    var flowerGeo = new T.SphereGeometry(.13, 8, 6);
    var potGeo = new T.CylinderGeometry(.23, .17, .40, 10);
    var coneGeo = new T.ConeGeometry(.34, .72, 9);

    function add(geo, material, x, y, z, sx, sy, sz) {
      var m = new T.Mesh(geo, material);
      m.position.set(x || 0, y || 0, z || 0);
      if (sx != null) m.scale.set(sx, sy == null ? sx : sy, sz == null ? sx : sz);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.__dhEntranceGardenNew = VERSION;
      root.add(m);
      return m;
    }

    function roundedShape(w, d, r) {
      var s = new shapeCtor();
      var x = -w / 2, y = -d / 2;
      r = Math.min(r, w / 2, d / 2);
      s.moveTo(x + r, y);
      s.lineTo(x + w - r, y);
      s.quadraticCurveTo(x + w, y, x + w, y + r);
      s.lineTo(x + w, y + d - r);
      s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
      s.lineTo(x + r, y + d);
      s.quadraticCurveTo(x, y + d, x, y + d - r);
      s.lineTo(x, y + r);
      s.quadraticCurveTo(x, y, x + r, y);
      return s;
    }

    function flatShape(shape, material, x, z, y, sx, sz) {
      var geo;
      if (shapeCtor && T.ShapeGeometry) {
        geo = new T.ShapeGeometry(shape, 28);
      } else {
        geo = new T.CircleGeometry(1, 48);
      }
      geo.rotateX(-Math.PI / 2);
      var m = add(geo, material, x, y, z);
      if (sx != null) m.scale.set(sx, 1, sz == null ? sx : sz);
      m.castShadow = false;
      rememberGardenGround(m);
      return m;
    }

    function ellipse(x, z, rx, rz, material, y) {
      var geo = new T.CircleGeometry(1, 48);
      geo.rotateX(-Math.PI / 2);
      var m = add(geo, material, x, y == null ? .13 : y, z, rx, 1, rz);
      m.castShadow = false;
      rememberGardenGround(m);
      return m;
    }

    function roundedBed(x, z, w, d, r) {
      if (shapeCtor && T.ShapeGeometry) {
        flatShape(roundedShape(w + .55, d + .55, r + .25), M.curb, x, z, .085);
        flatShape(roundedShape(w, d, r), M.lawn, x, z, .112);
      } else {
        ellipse(x, z, w / 2 + .28, d / 2 + .28, M.curb, .085);
        ellipse(x, z, w / 2, d / 2, M.lawn, .112);
      }
    }

    function blobShape(rx, rz, seed, amount) {
      var s = new shapeCtor();
      var n = 30;
      var wobble = amount == null ? .085 : amount;
      for (var i = 0; i < n; i++) {
        var a = i / n * Math.PI * 2;
        var r = 1 +
          wobble * Math.sin(a * 3 + seed) +
          wobble * .52 * Math.sin(a * 5 + seed * 1.91) +
          wobble * .28 * Math.sin(a * 8 + seed * .73);
        var x = Math.cos(a) * rx * r;
        var y = Math.sin(a) * rz * r;
        if (i === 0) s.moveTo(x, y);
        else s.lineTo(x, y);
      }
      s.closePath();
      return s;
    }

    function organicBed(x, z, rx, rz, seed) {
      if (shapeCtor && T.ShapeGeometry) {
        flatShape(blobShape(rx + .34, rz + .34, seed, .07), M.curb, x, z, .085);
        flatShape(blobShape(rx, rz, seed, .07), M.lawn, x, z, .112);
      } else {
        ellipse(x, z, rx + .3, rz + .3, M.curb, .085);
        ellipse(x, z, rx, rz, M.lawn, .112);
      }
    }

    function organicPatch(x, z, rx, rz, seed, material, y) {
      if (shapeCtor && T.ShapeGeometry) {
        flatShape(blobShape(rx, rz, seed, .13), material, x, z, y == null ? .124 : y);
      } else {
        ellipse(x, z, rx, rz, material, y == null ? .124 : y);
      }
    }

    function treePit(x, z, radius) {
      ellipse(x, z, radius + .14, radius + .14, M.curb, .132);
      ellipse(x, z, radius * .82, radius * .82, M.soil, .135);
    }

    function trimmedMound(x, z, scale, material) {
      return shrub(x, z, scale, material || M.hedgeLight, .34 * scale);
    }

    function columnTopiary(x, z, scale) {
      add(potGeo, M.soil, x, .16 * scale, z, .34 * scale, .42 * scale, .34 * scale);
      add(coneGeo, M.hedge, x, .62 * scale, z, .82 * scale, 1.18 * scale, .82 * scale);
      add(shrubGeo, M.hedgeLight, x, 1.02 * scale, z, .42 * scale, .55 * scale, .42 * scale);
    }

    function shrub(x, z, scale, material, y) {
      var m = add(shrubGeo, material || M.hedge, x, y == null ? .43 * scale : y, z,
        scale * 1.08, scale * .72, scale);
      m.rotation.y = (x * 13.7 + z * 7.1) % Math.PI;
      return m;
    }

    function hedgeLine(x1, z1, x2, z2, step, scale, material) {
      var len = Math.hypot(x2 - x1, z2 - z1);
      var n = Math.max(2, Math.round(len / (step || .95)));
      for (var i = 0; i <= n; i++) {
        var t = i / n;
        var x = x1 + (x2 - x1) * t;
        var z = z1 + (z2 - z1) * t;
        shrub(x, z, (scale || .72) * (i % 3 === 0 ? 1.08 : .94), material || (i % 2 ? M.hedge : M.hedgeLight));
      }
    }

    function hedgeEllipse(cx, cz, rx, rz, count, scale) {
      for (var i = 0; i < count; i++) {
        var a = i / count * Math.PI * 2;
        var wobble = 1 + .035 * Math.sin(i * 2.17);
        shrub(cx + Math.cos(a) * rx * wobble, cz + Math.sin(a) * rz * wobble,
          (scale || .68) * (i % 4 === 0 ? 1.12 : .95), i % 2 ? M.hedge : M.hedgeLight);
      }
    }

    function hedgeArc(cx, cz, rx, rz, a0, a1, count, scale) {
      for (var i = 0; i <= count; i++) {
        var t = i / count;
        var a = a0 + (a1 - a0) * t;
        shrub(cx + Math.cos(a) * rx, cz + Math.sin(a) * rz,
          (scale || .62) * (i % 3 === 0 ? 1.1 : .94), i % 2 ? M.hedge : M.hedgeLight);
      }
    }

    function shrubCluster(cx, cz, scale) {
      shrub(cx, cz, scale || .9, M.hedgeLight);
      shrub(cx + .65, cz + .25, (scale || .9) * .72, M.hedge);
      shrub(cx - .55, cz + .35, (scale || .9) * .66, M.hedge);
    }

    function flowerDot(x, z, material, y, s) {
      return add(flowerGeo, material, x, y == null ? .27 : y, z, s || 1, s || 1, s || 1);
    }

    // ===== 低模野花公告板：同花色合并为一份顶点缓冲，相机移动时只更新朝向 =====
    var WILD_KINDS = ['daisy', 'warm', 'cool'];
    var wildflowerQueues = [[], [], []];
    var wildflowerMeshes = [];
    var wildflowerDummy = new T.Group();
    var wildflowerLastKey = '';
    var wildflowerRaf = 0;
    var WildInstancedMesh = T.InstancedMesh || null;
    var WildPlaneGeometry = T.PlaneGeometry || null;

    if (!WildInstancedMesh || !WildPlaneGeometry) {
      scene.traverse(function (o) {
        if (!WildInstancedMesh && (o.isInstancedMesh || o.instanceMatrix)) WildInstancedMesh = o.constructor;
        if (!WildPlaneGeometry && o.geometry && o.geometry.type === 'PlaneGeometry') {
          WildPlaneGeometry = o.geometry.constructor;
        }
      });
    }
    var wildflowerSupported = !!(T.CanvasTexture && WildInstancedMesh && WildPlaneGeometry);

    function detectVegetationQuality() {
      try {
        var coarse = !!(window.matchMedia &&
          window.matchMedia('(max-width: 820px), (pointer: coarse)').matches);
        var smooth = false;
        if (window.localStorage) smooth = localStorage.getItem('dh_perf_mode_v1') === 'smooth';
        if (!smooth && document.body && document.body.classList) {
          smooth = document.body.classList.contains('dh-perf-smooth');
        }
        if (smooth) return { label: 'smooth', grass: .46, flower: .66, windFps: 18 };
        if (coarse) return { label: 'touch', grass: .62, flower: .80, windFps: 24 };
      } catch (e) {}
      return { label: 'high', grass: 1, flower: 1, windFps: 30 };
    }

    var vegetationQuality = detectVegetationQuality();
    function scaledVegetationCount(count, factor, minimum) {
      return Math.max(minimum || 24, Math.round(count * factor));
    }

    // 同一片花境/草岛共用 group，再叠加很轻的空间传播，避免每株随机乱摆。
    function vegetationWind(x, z, timeSec, group) {
      var g = group || 0;
      var gust = .76 + .24 * Math.sin(timeSec * .43 + g * .17) +
        .10 * Math.sin(timeSec * 1.07 + g * .31);
      var wave = Math.sin(timeSec * 1.72 + g * .83 + x * .11 + z * .075) +
        .38 * Math.sin(timeSec * 2.63 + g * .37 - x * .06 + z * .13);
      return wave / 1.38 * gust;
    }

    function paintWildBloom(ctx, x, y, r, petal, center) {
      ctx.fillStyle = petal;
      for (var p = 0; p < 6; p++) {
        var a = p / 6 * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(
          x + Math.cos(a) * r * .50,
          y + Math.sin(a) * r * .50,
          r * .42, r * .30, a, 0, Math.PI * 2
        );
        ctx.fill();
      }
      ctx.fillStyle = center;
      ctx.beginPath();
      ctx.arc(x, y, r * .27, 0, Math.PI * 2);
      ctx.fill();
    }

    function makeWildflowerCardTexture(kind) {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      var ctx = cv.getContext('2d');
      var seed = kind === 'warm' ? 41 : kind === 'cool' ? 83 : 17;
      var rnd = function () {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      var palettes = {
        daisy: ['#fffdf2', '#fff1b3', '#ffffff'],
        warm: ['#ffd85c', '#ffa4cf', '#f47783'],
        cool: ['#d9a2ff', '#9fc9ff', '#ffadd9']
      };
      var colors = palettes[kind] || palettes.daisy;
      ctx.lineCap = 'round';

      for (var g = 0; g < 16; g++) {
        var gx = 18 + rnd() * 92;
        ctx.strokeStyle = g % 2 ? 'rgba(67,145,70,.70)' : 'rgba(91,178,75,.64)';
        ctx.lineWidth = 1.5 + rnd() * 1.8;
        ctx.beginPath();
        ctx.moveTo(gx, 126);
        ctx.quadraticCurveTo(gx + (rnd() - .5) * 18, 98, gx + (rnd() - .5) * 28, 66 + rnd() * 34);
        ctx.stroke();
      }

      for (var i = 0; i < 5; i++) {
        var x0 = 64 + (rnd() - .5) * 42;
        var x1 = x0 + (rnd() - .5) * 34;
        var yTop = 18 + rnd() * 38;
        ctx.strokeStyle = i % 2 ? '#3f9144' : '#57ad49';
        ctx.lineWidth = 3.1 + rnd() * 1.5;
        ctx.beginPath();
        ctx.moveTo(x0, 126);
        ctx.quadraticCurveTo((x0 + x1) / 2 + (rnd() - .5) * 14, 82, x1, yTop + 10);
        ctx.stroke();

        ctx.fillStyle = 'rgba(74,158,67,.98)';
        for (var leaf = 0; leaf < 2; leaf++) {
          var ly = 78 + rnd() * 34;
          var lx = x0 + (x1 - x0) * Math.max(0, Math.min(1, (126 - ly) / 108));
          ctx.beginPath();
          ctx.ellipse(lx + (leaf ? 9 : -9), ly, 10.5, 4.2, leaf ? -.48 : .48, 0, Math.PI * 2);
          ctx.fill();
        }
        paintWildBloom(ctx, x1, yTop, 6.8 + rnd() * 2.8, colors[i % colors.length], '#ffd94a');
      }

      var tex = new T.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
      }
      return tex;
    }

    var wildflowerMaterials = WILD_KINDS.map(function (kind) {
      var texture = makeWildflowerCardTexture(kind);
      return new T.MeshStandardMaterial({
        map: texture,
        alphaTest: .16,
        side: 2,
        fog: true,
        roughness: .92,
        metalness: 0,
        emissive: 0xffffff,
        emissiveMap: texture,
        emissiveIntensity: .38
      });
    });

    function wildflowerKind(palette, seed, i) {
      var has = function (name) { return palette.indexOf(name) >= 0; };
      var r = pseudo(seed * 1.73 + i * 2.31 + 7);
      if ((has('purple') || has('blue')) && r < .56) return 2;
      if ((has('red') || has('yellow') || has('pink')) && r < .72) return 1;
      return 0;
    }

    function queueWildflowerPatch(cx, cz, rx, rz, seed, count, palette, groundY) {
      var n = scaledVegetationCount((count || 12) * 12, vegetationQuality.flower, 64);
      var baseY = groundY == null ? .135 : groundY;
      for (var i = 0; i < n; i++) {
        var a = pseudo(i * 5.17 + seed * 1.31) * Math.PI * 2;
        var rr = Math.sqrt(pseudo(i * 2.93 + seed * .77));
        var h = .48 + pseudo(i * 1.91 + seed) * .30;
        wildflowerQueues[wildflowerKind(palette, seed, i)].push({
          x: cx + Math.cos(a) * rx * rr * 1.06,
          z: cz + Math.sin(a) * rz * rr * 1.06,
          y: baseY,
          w: h * (.78 + pseudo(i * 3.7 + seed) * .22),
          h: h,
          group: seed,
          flex: .72 + h * .75
        });
      }
    }

    function updateWildflowerInstances(mesh, items, timeMs) {
      var cam = C.camera;
      if (!cam || !mesh) return;
      var t = (timeMs || 0) * .001;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        wildflowerDummy.position.set(it.x, it.y, it.z);
        wildflowerDummy.lookAt(cam.position.x, it.y, cam.position.z);
        if (t) {
          wildflowerDummy.rotateZ(vegetationWind(it.x, it.z, t, it.group) * .19 * it.flex);
        }
        wildflowerDummy.scale.set(it.w, it.h, 1);
        wildflowerDummy.updateMatrix();
        mesh.setMatrixAt(i, wildflowerDummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    function buildWildflowerBoards() {
      if (!wildflowerSupported) return;
      var planeGeo = new WildPlaneGeometry(1, 1);
      planeGeo.translate(0, .5, 0);

      wildflowerQueues.forEach(function (items, kindIndex) {
        if (!items.length) return;
        var mesh = new WildInstancedMesh(planeGeo, wildflowerMaterials[kindIndex], items.length);
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhWildflower = VERSION;
        mesh.raycast = function () {};
        root.add(mesh);
        updateWildflowerInstances(mesh, items);
        wildflowerMeshes.push({ mesh: mesh, items: items });
      });

      var lastP = { x: 1e9, y: 1e9, z: 1e9 };
      var lastQ = { x: 0, y: 0, z: 0, w: 1 };
      var lastWindAt = 0;
      var windInterval = 1000 / vegetationQuality.windFps;
      function frame(nowMs) {
        wildflowerRaf = requestAnimationFrame(frame);
        if (!wildflowerMeshes.length || !C.camera) return;
        if (wildflowerMeshes[0].mesh.visible === false) return;
        var now = nowMs || performance.now();
        var p = C.camera.position, q = C.camera.quaternion;
        var moved = Math.abs(p.x - lastP.x) > .002 || Math.abs(p.y - lastP.y) > .002 ||
          Math.abs(p.z - lastP.z) > .002;
        var turned = Math.abs(q.x - lastQ.x) > .0008 || Math.abs(q.y - lastQ.y) > .0008 ||
          Math.abs(q.z - lastQ.z) > .0008 || Math.abs(q.w - lastQ.w) > .0008;
        var windTick = now - lastWindAt >= windInterval;
        if (!moved && !turned && !windTick) return;
        if (windTick) lastWindAt = now;
        lastP.x = p.x; lastP.y = p.y; lastP.z = p.z;
        lastQ.x = q.x; lastQ.y = q.y; lastQ.z = q.z; lastQ.w = q.w;
        for (var i = 0; i < wildflowerMeshes.length; i++) {
          updateWildflowerInstances(wildflowerMeshes[i].mesh, wildflowerMeshes[i].items, now);
        }
        if (windTick) updateGrassInstances(now);
      }
      cancelAnimationFrame(wildflowerRaf);
      frame();

      function updateSnow() {
        var snow = document.body.classList.contains('snow-active');
        if (!snow && C.weather) snow = C.weather.snow > .05 || C.weather.cover > .35;
        for (var i = 0; i < wildflowerMeshes.length; i++) wildflowerMeshes[i].mesh.visible = !snow;
        wildflowerLastKey = '';
      }
      updateSnow();
      setInterval(updateSnow, 900);
    }


    // ===== 密集草叶：静态交叉面片 + InstancedMesh，不占逐帧 CPU =====
    var grassItems = [];
    var grassMeshes = [];

    function makeGrassTuftTexture() {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      var ctx = cv.getContext('2d');
      var seed = 92731;
      var rnd = function () {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      ctx.lineCap = 'round';
      for (var i = 0; i < 30; i++) {
        var x0 = 64 + (rnd() - .5) * 86;
        var bend = (rnd() - .5) * 38;
        var topY = 14 + rnd() * 50;
        ctx.strokeStyle = i % 4 === 0 ? '#8ed66a' : (i % 4 === 1 ? '#4c9e43' : (i % 4 === 2 ? '#67bf52' : '#76cc5d'));
        ctx.lineWidth = 2.6 + rnd() * 2.5;
        ctx.beginPath();
        ctx.moveTo(x0, 128);
        ctx.quadraticCurveTo(x0 + bend * .35, 88, x0 + bend, topY);
        ctx.stroke();
      }
      var tex = new T.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
      }
      return tex;
    }

    function pushGrassTuft(x, z, seed, i, groundY) {
      var h = .13 + pseudo(seed * 2.17 + i * 1.93) * .18;
      grassItems.push({
        x: x,
        z: z,
        y: groundY == null ? .136 : groundY,
        h: h,
        w: h * (2.15 + pseudo(seed * 4.9 + i * .71) * 1.05),
        rot: pseudo(seed * 8.3 + i * 2.2) * Math.PI,
        group: seed,
        flex: .70 + h * 1.8
      });
    }

    function grassBlocked(x, z, exclusions) {
      if (!exclusions) return false;
      for (var i = 0; i < exclusions.length; i++) {
        var e = exclusions[i];
        if (Math.hypot(x - e.x, z - e.z) < e.r) return true;
      }
      return false;
    }

    function insideRoundedRect(dx, dz, hw, hd, r) {
      var qx = Math.abs(dx) - (hw - r);
      var qz = Math.abs(dz) - (hd - r);
      var ax = Math.max(qx, 0);
      var az = Math.max(qz, 0);
      return Math.min(Math.max(qx, qz), 0) + Math.sqrt(ax * ax + az * az) - r <= 0;
    }

    function queueGrassRect(cx, cz, hw, hd, radius, count, seed, exclusions) {
      var accepted = 0;
      var attempts = 0;
      while (accepted < count && attempts < count * 32) {
        var k = attempts++;
        var dx = (pseudo(seed + k * 1.713) - .5) * 2 * hw;
        var dz = (pseudo(seed + 91 + k * 2.371) - .5) * 2 * hd;
        if (!insideRoundedRect(dx, dz, hw, hd, radius)) continue;
        var x = cx + dx, z = cz + dz;
        if (grassBlocked(x, z, exclusions)) continue;
        pushGrassTuft(x, z, seed, accepted);
        accepted++;
      }
    }

    function queueGrassEllipse(cx, cz, rx, rz, count, seed, exclusions, groundY) {
      var accepted = 0;
      var attempts = 0;
      while (accepted < count && attempts < count * 24) {
        var i = attempts++;
        var a = pseudo(seed + i * 1.37) * Math.PI * 2;
        var rr = Math.sqrt(pseudo(seed + 17 + i * 2.91));
        var x = cx + Math.cos(a) * rx * rr;
        var z = cz + Math.sin(a) * rz * rr;
        if (grassBlocked(x, z, exclusions)) continue;
        pushGrassTuft(x, z, seed, accepted, groundY);
        accepted++;
      }
    }

    // 主楼东西两侧原有大椭圆草坪：草皮顶面约 y=.06，植被底部需单独压低。
    var SIDE_MEADOWS = [
      {
        x: -72, z: 16, rx: 13.6, rz: 22.6, y: .073, grass: 3800, seed: 930,
        exclusions: [
          { x: -84.1, z: 11.7, r: 1.15 },
          { x: -60.5, z: 19.0, r: 1.15 }
        ]
      },
      {
        x: 72, z: 18, rx: 12.7, rz: 20.6, y: .073, grass: 3400, seed: 970,
        exclusions: [
          { x: 77.5, z: 12.1, r: 1.15 },
          { x: 75.3, z: 24.4, r: 1.15 },
          { x: 79.4, z: 33.4, r: 1.15 },
          { x: 77.3, z: 34.5, r: 1.15 }
        ]
      }
    ];
    var SIDE_BLOOM_OFFSETS = [
      [8.0, -9.0, 2.30, 1.05, 11],
      [-8.0, 1.0, 2.15, .98, 10],
      [.5, 15.4, 2.25, 1.00, 11],
      [7.0, 9.2, 2.35, 1.05, 10],
      [-1.0, -15.2, 2.00, .92, 9]
    ];

    // 主楼西侧、楼后操场方向的近圆形草坪（主场景 Ei(-70,-34,13,12)）。
    var REAR_WEST_MEADOW = { x: -70, z: -34, rx: 11.7, rz: 10.7, y: .073, grass: 2600, seed: 990 };
    var REAR_WEST_BLOOMS = [
      [-4.6, -4.1, 2.10, 1.00, 10],
      [4.1, -2.4, 2.00, .95, 9],
      [-2.8, 3.9, 2.15, 1.00, 10],
      [4.5, 4.3, 1.70, .84, 8]
    ];

    // z23s/s2：高大茂盛低模树。树干/树冠/垂枝均共享几何并按部件 InstancedMesh。
    // 东墙树列沿椭圆草坪外缘布置，杨树高瘦、柳树宽冠，避开原有树池和花境中心。
    var INSTANCED_TREES = [
      { zone: 'west', species: 'broad', x: -79.6, z: 5.8, scale: 1.10, seed: 11 },
      { zone: 'west', species: 'broad', x: -64.5, z: 13.8, scale: 1.24, seed: 23 },
      { zone: 'west', species: 'broad', x: -77.8, z: 29.0, scale: 1.06, seed: 37 },
      { zone: 'east', species: 'broad', x: 64.8, z: 18.0, scale: 1.18, seed: 41 },
      { zone: 'east', species: 'broad', x: 68.8, z: 33.6, scale: 1.04, seed: 53 },
      { zone: 'east', species: 'broad', x: 66.9, z: 6.4, scale: 1.08, seed: 67 },
      { zone: 'east', species: 'poplar', x: 76.4, z: -.4, scale: 1.04, seed: 101 },
      { zone: 'east', species: 'willow', x: 80.8, z: 5.2, scale: 1.08, seed: 103 },
      { zone: 'east', species: 'poplar', x: 82.7, z: 11.8, scale: 1.12, seed: 107 },
      { zone: 'east', species: 'willow', x: 83.0, z: 18.6, scale: 1.16, seed: 109 },
      { zone: 'east', species: 'poplar', x: 82.3, z: 25.0, scale: 1.08, seed: 113 },
      { zone: 'east', species: 'willow', x: 80.8, z: 29.8, scale: 1.10, seed: 127 },
      { zone: 'rear', species: 'broad', x: -77.2, z: -31.0, scale: 1.16, seed: 79 },
      { zone: 'rear', species: 'broad', x: -63.2, z: -37.2, scale: 1.08, seed: 83 }
    ];
    function treeRootRadius(t) {
      var base = t.species === 'willow' ? 1.48 : (t.species === 'poplar' ? .98 : 1.18);
      return base * t.scale;
    }
    function treeTrunkRadius(t) {
      var base = t.species === 'willow' ? .50 : (t.species === 'poplar' ? .34 : .42);
      return base * t.scale + .28;
    }
    var treeColliders = INSTANCED_TREES.map(function (t) {
      return { x: t.x, z: t.z, r: treeTrunkRadius(t), species: t.species };
    });
    INSTANCED_TREES.forEach(function (t) {
      var exclusion = { x: t.x, z: t.z, r: treeRootRadius(t) };
      if (t.zone === 'rear') {
        REAR_WEST_MEADOW.exclusions = REAR_WEST_MEADOW.exclusions || [];
        REAR_WEST_MEADOW.exclusions.push(exclusion);
      } else {
        SIDE_MEADOWS.forEach(function (bed) {
          if ((t.zone === 'west' && bed.x < 0) || (t.zone === 'east' && bed.x > 0)) {
            bed.exclusions.push(exclusion);
          }
        });
      }
    });

    // z23t：只在关键位置放一棵高细节样板树。普通树仍用 z23s2 低开销体块方案。
    var HERO_TREES = [
      { zone: 'east', species: 'broad', x: 74.2, z: 18.8, y: .073, scale: 1.28, seed: 202 },
      // z23y：校门内南侧东草坪的大柳树，位置避开中轴路、现有大树池和主要花境。
      { zone: 'south', species: 'willow', x: 39.2, z: 51.4, y: .121, scale: 1.22, seed: 303 }
    ];
    HERO_TREES.forEach(function (t) {
      var colliderRadius = t.species === 'willow' ? .72 * t.scale + .30 : .62 * t.scale + .28;
      treeColliders.push({ x: t.x, z: t.z, r: colliderRadius, species: t.species || 'hero' });
      if (t.zone === 'east') {
        SIDE_MEADOWS.forEach(function (bed) {
          if (bed.x > 0) bed.exclusions.push({ x: t.x, z: t.z, r: 2.05 * t.scale });
        });
      }
    });

    // z23r：主楼两侧翼墙边界。只收缩与翼楼 z 段重叠的楼前上/中两座绿岛，
    // 南侧雕塑前区 z>14，不在该翼墙段内，保持原宽度。
    var FRONT_WING_EDGE = {
      '-1': { x: -26.8, zMin: -15.3, zMax: 10.3 },
      '1': { x: 25.7, zMin: -13.7, zMax: 11.6 }
    };
    function frontIslandLayout(kind, s) {
      var edge = FRONT_WING_EDGE[String(s)];
      var outerX = edge.x - s * .30;
      var innerX = s * (kind === 'top' ? 11.0 : 12.9);
      var width = Math.abs(outerX - innerX);
      var cx = (outerX + innerX) / 2;
      if (kind === 'top') {
        var half = width / 2;
        return {
          cx: cx, width: width, z: -3.4, depth: 12.8, radius: 5.8,
          darkRx: Math.max(3.8, half - 2.6), darkRz: 4.2,
          hedgeRx: Math.max(4.2, half - 1.3), hedgeRz: 4.9, hedgeCount: 34,
          grassRx: Math.max(4.0, half - 1.5), grassRz: 4.7, grass: 680,
          outerFlowerX: outerX - s * 3.15
        };
      }
      var midHalf = width / 2;
      return {
        cx: cx, width: width, z: 9.4, depth: 7.4, radius: 3.2,
        hedgeRx: Math.max(4.0, midHalf - 1.3), hedgeRz: 2.7, hedgeCount: 24,
        grassRx: Math.max(3.8, midHalf - 1.4), grassRz: 2.55, grass: 340
      };
    }

    function queueAllGrass() {
      function grassCount(n) {
        return scaledVegetationCount(n, vegetationQuality.grass, 120);
      }
      [-1, 1].forEach(function (s) {
        var gateTrees = [
          { x: s * 16.1, z: 28.1, r: 1.35 },
          { x: s * 27.1, z: 30.2, r: 1.45 },
          { x: s * 23.1, z: 49.3, r: 2.35 }
        ];
        queueGrassRect(s * 30.2, 42.5, 18.55, 14.35, 1.7, grassCount(4800), 700 + s * 37, gateTrees);

        var topBed = frontIslandLayout('top', s);
        var midBed = frontIslandLayout('middle', s);
        queueGrassEllipse(topBed.cx, topBed.z, topBed.grassRx, topBed.grassRz,
          grassCount(topBed.grass), 810 + s * 19);
        queueGrassEllipse(midBed.cx, midBed.z, midBed.grassRx, midBed.grassRz,
          grassCount(midBed.grass), 850 + s * 23);
        queueGrassEllipse(s * 21.0, 19.7, 7.9, 4.05, grassCount(700), 890 + s * 29,
          [{ x: s * 20.9, z: 18.2, r: 2.25 }]);
      });

      SIDE_MEADOWS.forEach(function (bed) {
        queueGrassEllipse(bed.x, bed.z, bed.rx, bed.rz, grassCount(bed.grass), bed.seed,
          bed.exclusions, bed.y);
      });

      queueGrassEllipse(
        REAR_WEST_MEADOW.x, REAR_WEST_MEADOW.z,
        REAR_WEST_MEADOW.rx, REAR_WEST_MEADOW.rz,
        grassCount(REAR_WEST_MEADOW.grass), REAR_WEST_MEADOW.seed,
        REAR_WEST_MEADOW.exclusions, REAR_WEST_MEADOW.y
      );
    }

    function updateGrassInstances(timeMs) {
      if (!grassMeshes.length) return;
      var t = (timeMs || 0) * .001;
      for (var j = 0; j < grassMeshes.length; j++) {
        var entry = grassMeshes[j];
        var mesh = entry.mesh;
        var crossAngle = entry.crossAngle;
        for (var i = 0; i < grassItems.length; i++) {
          var it = grassItems[i];
          wildflowerDummy.position.set(it.x, it.y, it.z);
          wildflowerDummy.rotation.set(0, it.rot + crossAngle, 0);
          if (t) {
            wildflowerDummy.rotateZ(vegetationWind(it.x, it.z, t, it.group) * .20 * it.flex);
          }
          wildflowerDummy.scale.set(it.w, it.h, 1);
          wildflowerDummy.updateMatrix();
          mesh.setMatrixAt(i, wildflowerDummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
    }

    function buildGrassCover() {
      if (!wildflowerSupported || !grassItems.length) return;
      var grassGeo = new WildPlaneGeometry(1, 1);
      grassGeo.translate(0, .5, 0);
      var grassTexture = makeGrassTuftTexture();
      var grassMat = new T.MeshStandardMaterial({
        map: grassTexture,
        alphaTest: .13,
        side: 2,
        fog: true,
        roughness: .96,
        metalness: 0,
        emissive: 0xffffff,
        emissiveMap: grassTexture,
        emissiveIntensity: .32
      });

      [0, Math.PI / 2].forEach(function (crossAngle) {
        var mesh = new WildInstancedMesh(grassGeo, grassMat, grassItems.length);
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhGrass = VERSION;
        mesh.raycast = function () {};
        root.add(mesh);
        grassMeshes.push({ mesh: mesh, crossAngle: crossAngle });
      });
      updateGrassInstances(0);

      function updateGrassSnow() {
        var snow = document.body.classList.contains('snow-active');
        if (!snow && C.weather) snow = C.weather.snow > .05 || C.weather.cover > .35;
        for (var i = 0; i < grassMeshes.length; i++) grassMeshes[i].mesh.visible = !snow;
      }
      updateGrassSnow();
      setInterval(updateGrassSnow, 900);
    }

    // ===== z23s 高大茂盛树：共享树干/树冠几何，按材质桶 InstancedMesh =====
    var treeMeshes = [];
    var treeInstanceStats = {
      canopyInstances: 0,
      strandInstances: 0,
      heroTrees: 0,
      heroCanopyInstances: 0,
      heroLeafCards: 0,
      species: { broad: 0, poplar: 0, willow: 0, hero: 0 }
    };

    function buildInstancedTrees() {
      if (!WildInstancedMesh || !T.CylinderGeometry || !T.IcosahedronGeometry) return;

      var trunkGeo = new T.CylinderGeometry(.18, .34, 2.55, 7);
      trunkGeo.translate(0, 1.275, 0);
      var canopyGeo = new T.IcosahedronGeometry(1, 1);
      var strandGeo = new T.CylinderGeometry(.022, .045, 1, 5);
      strandGeo.translate(0, -.5, 0);

      function treeMaterial(color) {
        var m = new T.MeshStandardMaterial({
          color: color,
          roughness: .96,
          metalness: 0
        });
        m.userData.__dhTreeBaseColor = m.color.clone();
        treeSnowMaterials.push(m);
        return m;
      }

      var trunkMat = new T.MeshStandardMaterial({ color: '#765033', roughness: 1 });
      var canopyMats = [
        treeMaterial('#2e7138'),
        treeMaterial('#3f8a42'),
        treeMaterial('#55a04b')
      ];
      var canopyLayouts = {
        broad: [
          [0, 3.18, 0, 1.55, 1.28, 1.50, 1],
          [-.82, 2.72, .16, 1.10, .92, 1.06, 0],
          [.84, 2.78, -.18, 1.14, .96, 1.08, 2],
          [.12, 3.92, -.04, 1.02, .88, .98, 1],
          [-.28, 2.42, -.72, .86, .72, .84, 0]
        ],
        poplar: [
          [0, 3.55, 0, .72, 1.72, .72, 1],
          [0, 4.72, 0, .54, 1.28, .54, 2],
          [-.28, 3.12, .10, .48, .92, .48, 0],
          [.30, 3.24, -.12, .50, .98, .50, 1],
          [.05, 5.55, 0, .34, .72, .34, 1]
        ],
        willow: [
          [0, 3.12, 0, 1.82, 1.02, 1.72, 1],
          [-1.04, 2.78, .16, 1.14, .80, 1.04, 0],
          [1.06, 2.82, -.14, 1.18, .84, 1.08, 2],
          [.12, 2.56, -1.04, 1.04, .74, .94, 0],
          [-.16, 2.52, 1.04, 1.00, .72, .92, 1]
        ]
      };
      var trunkShapes = {
        broad: [1, 1, 1],
        poplar: [.82, 1.24, .82],
        willow: [1.18, .92, 1.18]
      };

      var trunkItems = [];
      var canopyItems = [[], [], []];
      var strandItems = [];
      var speciesCount = { broad: 0, poplar: 0, willow: 0 };
      var canopyInstanceCount = 0;
      var dummy = new T.Group();

      function rotateLocal(lx, lz, cos, sin) {
        return {
          x: lx * cos + lz * sin,
          z: -lx * sin + lz * cos
        };
      }

      INSTANCED_TREES.forEach(function (tree) {
        var species = canopyLayouts[tree.species] ? tree.species : 'broad';
        var layout = canopyLayouts[species];
        var trunkShape = trunkShapes[species];
        var groundY = tree.y || .073;
        var yaw = pseudo(tree.seed * 3.17) * Math.PI * 2;
        var cos = Math.cos(yaw), sin = Math.sin(yaw);
        speciesCount[species]++;
        canopyInstanceCount += layout.length;

        trunkItems.push({
          x: tree.x, y: groundY, z: tree.z,
          sx: tree.scale * trunkShape[0],
          sy: tree.scale * trunkShape[1],
          sz: tree.scale * trunkShape[2],
          yaw: yaw
        });

        layout.forEach(function (b, bi) {
          var r = rotateLocal(b[0], b[2], cos, sin);
          var variant = (b[6] + (tree.seed % 2)) % canopyMats.length;
          canopyItems[variant].push({
            x: tree.x + r.x * tree.scale,
            y: groundY + b[1] * tree.scale,
            z: tree.z + r.z * tree.scale,
            sx: b[3] * tree.scale,
            sy: b[4] * tree.scale,
            sz: b[5] * tree.scale,
            yaw: yaw + bi * .37
          });
        });

        if (species === 'willow') {
          var strandCount = 12;
          for (var k = 0; k < strandCount; k++) {
            var a = k / strandCount * Math.PI * 2 +
              (pseudo(tree.seed * 7.1 + k * 1.9) - .5) * .22;
            var radX = 1.22 + pseudo(tree.seed * 3.3 + k * 2.7) * .48;
            var radZ = 1.12 + pseudo(tree.seed * 5.7 + k * 1.3) * .42;
            var r = rotateLocal(Math.cos(a) * radX, Math.sin(a) * radZ, cos, sin);
            var len = .72 + pseudo(tree.seed * 9.1 + k * 4.4) * .58;
            strandItems.push({
              x: tree.x + r.x * tree.scale,
              y: groundY + (2.62 + pseudo(tree.seed + k * 6.1) * .28) * tree.scale,
              z: tree.z + r.z * tree.scale,
              sx: tree.scale,
              sy: tree.scale * len,
              sz: tree.scale,
              yaw: yaw + a
            });
          }
        }
      });

      function makeBatch(geo, material, items, name) {
        if (!items.length) return null;
        var mesh = new WildInstancedMesh(geo, material, items.length);
        mesh.name = name;
        mesh.frustumCulled = false;
        mesh.castShadow = vegetationQuality.label !== 'smooth';
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhInstancedTree = VERSION;
        mesh.raycast = function () {};
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          dummy.position.set(it.x, it.y, it.z);
          dummy.rotation.set(0, it.yaw, 0);
          dummy.scale.set(it.sx, it.sy, it.sz);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        root.add(mesh);
        treeMeshes.push(mesh);
        return mesh;
      }

      treeInstanceStats.canopyInstances = canopyInstanceCount;
      treeInstanceStats.strandInstances = strandItems.length;
      treeInstanceStats.species = speciesCount;

      makeBatch(trunkGeo, trunkMat, trunkItems, 'dh-z23s-tree-trunks');
      canopyItems.forEach(function (items, i) {
        makeBatch(canopyGeo, canopyMats[i], items, 'dh-z23s-canopy-' + i);
      });
      makeBatch(strandGeo, canopyMats[0], strandItems, 'dh-z23s-willow-strands');
    }

    // ===== z23t 高细节样板树：低模体积冠 + 程序叶簇卡片，全部实例化 =====
    function makeHeroLeafTexture() {
      if (!T.CanvasTexture) return null;
      var cv = document.createElement('canvas');
      cv.width = cv.height = 256;
      var ctx = cv.getContext('2d');
      var seed = 73021;
      function rnd() {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      ctx.clearRect(0, 0, 256, 256);

      // 先铺不规则叶团底，避免卡片边缘过于零碎。
      for (var b = 0; b < 24; b++) {
        var bx = 52 + rnd() * 152;
        var by = 52 + rnd() * 152;
        var br = 24 + rnd() * 34;
        var grad = ctx.createRadialGradient(bx, by, br * .15, bx, by, br);
        grad.addColorStop(0, 'rgba(232,232,232,.34)');
        grad.addColorStop(1, 'rgba(232,232,232,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }

      // 再画成簇小叶，灰度纹理交给材质染色和雪天过渡。
      for (var i = 0; i < 168; i++) {
        var a = rnd() * Math.PI * 2;
        var rr = Math.sqrt(rnd()) * 92;
        var x = 128 + Math.cos(a) * rr * (1.02 + (rnd() - .5) * .18);
        var y = 128 + Math.sin(a) * rr * .82;
        var gray = 184 + Math.floor(rnd() * 68);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rnd() * Math.PI);
        ctx.fillStyle = 'rgba(' + gray + ',' + gray + ',' + gray + ',.96)';
        ctx.beginPath();
        ctx.ellipse(0, 0, 4.2 + rnd() * 7.4, 2.1 + rnd() * 3.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      var tex = new T.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
      }
      return tex;
    }

    function buildHeroTrees() {
      if (!HERO_TREES.length || !WildInstancedMesh || !T.CylinderGeometry ||
          !T.IcosahedronGeometry || !T.PlaneGeometry) return;

      var trunkGeo = new T.CylinderGeometry(.25, .52, 3.15, 8);
      trunkGeo.translate(0, 1.575, 0);
      var branchGeo = new T.CylinderGeometry(.08, .20, 2.25, 6);
      branchGeo.translate(0, 1.125, 0);
      // z23x：叶簇是居中的平面卡片，运行时逐实例面向相机，走和野花卡片相同的 alphaTest 路线。
      var cardGeo = new T.PlaneGeometry(1, 1);
      // 柳丝以顶端为轴下垂，几何轴心移到上边，摆动时更像从枝条垂下来。
      var strandGeo = new T.PlaneGeometry(1, 1);
      strandGeo.translate(0, -.5, 0);

      function makeHeroLeafTexture(variant) {
        var cv = document.createElement('canvas');
        cv.width = cv.height = 256;
        var ctx = cv.getContext('2d');
        var seed = 91023 + variant * 977;
        function rnd() {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        }
        var palettes = [
          ['#235f31', '#2b6e35', '#347b3a', '#3d8740'],
          ['#2f7838', '#3b8a3e', '#4b9a43', '#58a84a'],
          ['#3f8d3f', '#55a347', '#68b450', '#78c05a']
        ];
        var colors = palettes[variant % palettes.length];
        ctx.clearRect(0, 0, 256, 256);

        // 先铺重叠叶团，边缘由独立椭圆咬出，不使用整块矩形透明底。
        for (var i = 0; i < 132; i++) {
          var a = rnd() * Math.PI * 2;
          var rr = Math.sqrt(rnd()) * 98;
          var x = 128 + Math.cos(a) * rr * 1.08;
          var y = 128 + Math.sin(a) * rr * .82 + Math.max(0, Math.sin(a)) * 8;
          var rx = 10 + rnd() * 17;
          var ry = 5.5 + rnd() * 9;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(a + (rnd() - .5) * 1.4);
          ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
          ctx.globalAlpha = .94 + rnd() * .06;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // 少量亮叶提层次，避免远看糊成一个深色圆盘。
        for (var h = 0; h < 54; h++) {
          var ha = rnd() * Math.PI * 2;
          var hr = (30 + rnd() * 72);
          var hx = 128 + Math.cos(ha) * hr * 1.02;
          var hy = 126 + Math.sin(ha) * hr * .78;
          ctx.save();
          ctx.translate(hx, hy);
          ctx.rotate(ha + (rnd() - .5));
          ctx.fillStyle = variant === 0 ? 'rgba(83,151,70,.50)' : 'rgba(174,220,116,.42)';
          ctx.beginPath();
          ctx.ellipse(0, 0, 5 + rnd() * 7, 2.4 + rnd() * 3.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        var tex = new T.CanvasTexture(cv);
        if ('colorSpace' in tex) tex.colorSpace = 'srgb';
        if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
          tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
        }
        return tex;
      }

      function makeWillowStrandTexture(variant) {
        var cv = document.createElement('canvas');
        cv.width = 128;
        cv.height = 512;
        var ctx = cv.getContext('2d');
        var seed = 93077 + variant * 1319;
        function rnd() {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        }
        var palettes = [
          ['#2c6b35', '#397d3c', '#4b9142', '#66a94e'],
          ['#377d3d', '#4c9644', '#63ad50', '#80bf61']
        ];
        var colors = palettes[variant % palettes.length];
        ctx.clearRect(0, 0, 128, 512);
        ctx.lineCap = 'round';

        for (var s = 0; s < 46; s++) {
          var x0 = 12 + rnd() * 104;
          var len = 270 + rnd() * 238;
          var drift = (rnd() - .5) * 38;
          var swayPhase = rnd() * Math.PI * 2;
          ctx.strokeStyle = colors[Math.floor(rnd() * 2)];
          ctx.globalAlpha = .58 + rnd() * .28;
          ctx.lineWidth = 1.1 + rnd() * 1.8;
          ctx.beginPath();
          ctx.moveTo(x0, -12);
          ctx.quadraticCurveTo(x0 + drift * .25, len * .42, x0 + drift, len);
          ctx.stroke();

          var leafCount = Math.floor(10 + len / 24);
          for (var li = 0; li < leafCount; li++) {
            var t = .08 + li / leafCount * .88;
            var y = -8 + len * t;
            var x = x0 + drift * t * t + Math.sin(t * 5.2 + swayPhase) * 3.2;
            var side = li % 2 ? 1 : -1;
            ctx.save();
            ctx.translate(x + side * (2.2 + rnd() * 2.2), y);
            ctx.rotate(side * (.42 + rnd() * .42) + Math.sin(t * 4 + swayPhase) * .16);
            ctx.globalAlpha = .82 + rnd() * .18;
            ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
            ctx.beginPath();
            ctx.ellipse(0, 0, 2.2 + rnd() * 2.1, 1.0 + rnd() * 1.1, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
        ctx.globalAlpha = 1;

        var tex = new T.CanvasTexture(cv);
        if ('colorSpace' in tex) tex.colorSpace = 'srgb';
        if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
          tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
        }
        return tex;
      }

      function snowMaterial(color) {
        var m = new T.MeshStandardMaterial({
          color: color,
          roughness: .95,
          metalness: 0
        });
        m.userData.__dhTreeBaseColor = m.color.clone();
        treeSnowMaterials.push(m);
        return m;
      }

      function makeCardMaterial(texture, emissiveIntensity) {
        var m = snowMaterial('#ffffff');
        m.map = texture;
        m.alphaTest = .14;
        m.side = 2;
        m.fog = true;
        m.roughness = .94;
        m.metalness = 0;
        // 注意：emissive 是 Color 实例，不能直接赋数字，否则会破坏材质 uniform 并渲染成黑片。
        if (m.emissive && typeof m.emissive.set === 'function') m.emissive.set(0xffffff);
        m.emissiveMap = texture;
        m.emissiveIntensity = emissiveIntensity;
        m.needsUpdate = true;
        return m;
      }

      var barkMat = new T.MeshStandardMaterial({ color: '#4e3427', roughness: 1 });
      var leafMats = [0, 1, 2].map(function (variant) {
        return makeCardMaterial(makeHeroLeafTexture(variant), .18);
      });
      var strandMats = [0, 1].map(function (variant) {
        return makeCardMaterial(makeWillowStrandTexture(variant), .15);
      });
      var cardMaterials = leafMats.concat(strandMats);

      var broadBranchLayout = [
        [0, 2.20, 0, 1.28, 1.08, 1.28, .08, .12, 1.02],
        [.12, 2.55, .04, .92, .92, .92, -.14, 1.28, -.92],
        [-.10, 2.72, -.06, .82, .84, .82, .18, 2.48, .78],
        [.06, 2.92, .08, .68, .74, .68, -.08, 4.02, -.62],
        [0, 3.05, 0, .56, .68, .56, .14, 5.10, .30]
      ];
      var willowBranchLayout = [
        [0, 2.12, 0, 1.42, 1.18, 1.42, .05, .10, -.06],
        [.10, 2.48, .02, 1.02, .98, 1.02, .16, .72, .82],
        [-.12, 2.66, -.04, .96, .92, .96, -.10, 1.82, -.86],
        [.08, 2.86, .08, .86, .84, .86, .20, 2.92, .70],
        [-.06, 3.02, -.06, .78, .78, .78, -.18, 4.05, -.58],
        [.02, 3.14, 0, .62, .70, .62, .08, 5.20, .24]
      ];
      // z23w：不再放置大体积圆球冠，避免远看仍是“几个球拼起来”。
      var canopyLayout = [];

      var qualityFactor = vegetationQuality.label === 'smooth' ? .42 :
        (vegetationQuality.label === 'touch' ? .66 : 1);
      var broadCardCount = Math.max(80, Math.round(230 * qualityFactor));
      var willowCrownCount = Math.max(72, Math.round(168 * qualityFactor));
      var willowStrandCount = Math.max(30, Math.round(76 * qualityFactor));
      var dummy = new T.Group();
      var trunkItems = [];
      var branchItems = [];
      var canopyItems = cardMaterials.map(function () { return []; });
      var cardItems = cardMaterials.map(function () { return []; });
      var billboardBatches = [];

      function rotateLocal(lx, lz, cos, sin) {
        return { x: lx * cos + lz * sin, z: -lx * sin + lz * cos };
      }

      HERO_TREES.forEach(function (tree) {
        var isWillow = tree.species === 'willow';
        var groundY = tree.y || .073;
        var yaw = pseudo(tree.seed * 2.71) * Math.PI * 2;
        var cos = Math.cos(yaw), sin = Math.sin(yaw);
        var crownCount = isWillow ? willowCrownCount : broadCardCount;
        var strandCount = isWillow ? willowStrandCount : 0;
        treeInstanceStats.heroTrees++;
        treeInstanceStats.heroCanopyInstances += canopyLayout.length;
        treeInstanceStats.heroLeafCards += crownCount + strandCount;
        var speciesKey = isWillow ? 'willow' : 'hero';
        treeInstanceStats.species[speciesKey] = (treeInstanceStats.species[speciesKey] || 0) + 1;

        trunkItems.push({
          x: tree.x, y: groundY, z: tree.z,
          sx: tree.scale * (isWillow ? 1.56 : 1.42),
          sy: tree.scale * (isWillow ? 1.22 : 1.28),
          sz: tree.scale * (isWillow ? 1.56 : 1.42),
          rx: 0, yaw: yaw, rz: isWillow ? -.035 : -.055
        });

        (isWillow ? willowBranchLayout : broadBranchLayout).forEach(function (b, i) {
          var r = rotateLocal(b[0], b[2], cos, sin);
          branchItems.push({
            x: tree.x + r.x * tree.scale,
            y: groundY + b[1] * tree.scale,
            z: tree.z + r.z * tree.scale,
            sx: b[3] * tree.scale, sy: b[4] * tree.scale, sz: b[5] * tree.scale,
            rx: b[6], yaw: yaw + b[7], rz: b[8]
          });
        });

        canopyLayout.forEach(function (b, i) {
          var r = rotateLocal(b[0], b[2], cos, sin);
          var variant = (b[6] + (tree.seed % 2)) % leafMats.length;
          canopyItems[variant].push({
            x: tree.x + r.x * tree.scale,
            y: groundY + b[1] * tree.scale,
            z: tree.z + r.z * tree.scale,
            sx: b[3] * tree.scale, sy: b[4] * tree.scale, sz: b[5] * tree.scale,
            rx: .08 * Math.sin(i), yaw: yaw + i * .41, rz: .06 * Math.cos(i)
          });
        });

        var crownShape = isWillow ? {
          rx: 3.72, rz: 3.02, cy: 5.02, ry: .92, droop: .22,
          innerW: 1.24, outerW: 1.52, widthRnd: .78, hMin: .62, hRnd: .20
        } : {
          rx: 3.08, rz: 2.66, cy: 4.30, ry: 1.36, droop: .28,
          innerW: 1.35, outerW: 1.72, widthRnd: .92, hMin: .68, hRnd: .24
        };

        for (var i = 0; i < crownCount; i++) {
          var theta = pseudo(tree.seed * 4.1 + i * 1.37) * Math.PI * 2;
          var phi = Math.acos(2 * pseudo(tree.seed * 6.3 + i * 2.11) - 1);
          // 外层大卡片咬出轮廓，内层小卡片补层次；平面卡始终面向相机。
          var innerLayer = pseudo(tree.seed * 15.7 + i * .91) < .28;
          var shell = innerLayer
            ? .30 + .48 * Math.pow(pseudo(tree.seed * 8.9 + i * .73), 1 / 3)
            : .68 + .32 * Math.pow(pseudo(tree.seed * 8.9 + i * .73), 1 / 3);
          var edgeDroop = Math.max(0, Math.sin(phi)) * crownShape.droop * shell;
          var lx = Math.sin(phi) * Math.cos(theta) * crownShape.rx * shell;
          var ly = crownShape.cy + Math.cos(phi) * crownShape.ry * shell * .80 - edgeDroop;
          var lz = Math.sin(phi) * Math.sin(theta) * crownShape.rz * shell;
          var r = rotateLocal(lx, lz, cos, sin);
          var cardW = (innerLayer ? crownShape.innerW : crownShape.outerW) +
            pseudo(tree.seed * 11.7 + i * 3.3) * crownShape.widthRnd;
          var cardH = cardW * (crownShape.hMin + pseudo(i * 2.3 + tree.seed) * crownShape.hRnd);
          var colorRnd = pseudo(tree.seed * 13.1 + i * 1.9);
          var variant = innerLayer
            ? Math.floor(colorRnd * 1.4)
            : Math.min(leafMats.length - 1, 1 + Math.floor(colorRnd * 2));
          cardItems[variant].push({
            x: tree.x + r.x * tree.scale,
            y: groundY + ly * tree.scale,
            z: tree.z + r.z * tree.scale,
            w: cardW * tree.scale,
            h: cardH * tree.scale,
            phase: pseudo(tree.seed * 19.3 + i * .61) * Math.PI * 2,
            sway: isWillow ? .026 : .018
          });
        }

        // 垂柳丝主要沿宽冠外缘下垂，少量放在内层，避免远看只是一个绿色圆盘。
        for (var j = 0; j < strandCount; j++) {
          var sa = j / strandCount * Math.PI * 2 +
            (pseudo(tree.seed * 31.7 + j * 1.13) - .5) * .22;
          var outer = pseudo(tree.seed * 37.1 + j * 2.07) > .22;
          var radiusScale = outer
            ? .78 + .22 * pseudo(tree.seed * 41.3 + j * .77)
            : .42 + .34 * pseudo(tree.seed * 43.9 + j * 1.31);
          var sx = Math.cos(sa) * crownShape.rx * radiusScale;
          var sz = Math.sin(sa) * crownShape.rz * radiusScale;
          var sr = rotateLocal(sx, sz, cos, sin);
          var topY = crownShape.cy - .34 +
            pseudo(tree.seed * 47.2 + j * 2.41) * .62 -
            Math.max(0, Math.sin(sa)) * .10;
          var strandH = (outer ? 2.35 : 1.72) +
            pseudo(tree.seed * 51.8 + j * 3.17) * (outer ? 1.42 : .92);
          strandH *= tree.scale;
          var strandW = strandH * (.22 + pseudo(tree.seed * 57.4 + j * .91) * .08);
          var strandVariant = leafMats.length + (pseudo(tree.seed * 59.6 + j * 1.73) > .48 ? 1 : 0);
          cardItems[strandVariant].push({
            x: tree.x + sr.x * tree.scale,
            y: groundY + topY * tree.scale,
            z: tree.z + sr.z * tree.scale,
            w: strandW,
            h: strandH,
            phase: pseudo(tree.seed * 61.1 + j * .53) * Math.PI * 2,
            sway: .035 + pseudo(tree.seed * 67.3 + j * 1.9) * .030,
            strand: true
          });
        }
      });

      function batch(geo, material, items, name, castShadow) {
        if (!items.length) return;
        var mesh = new WildInstancedMesh(geo, material, items.length);
        mesh.name = name;
        mesh.frustumCulled = false;
        mesh.castShadow = castShadow !== false && vegetationQuality.label !== 'smooth';
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhHeroTree = VERSION;
        mesh.raycast = function () {};
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          dummy.position.set(it.x, it.y, it.z);
          if (it.w) {
            if (C.camera) dummy.lookAt(C.camera.position);
            dummy.scale.set(it.w, it.h, 1);
          } else {
            dummy.rotation.set(it.rx || 0, it.yaw || 0, it.rz || 0);
            dummy.scale.set(it.sx, it.sy, it.sz);
          }
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        root.add(mesh);
        treeMeshes.push(mesh);
        if (items.length && items[0].w) billboardBatches.push({ mesh: mesh, items: items });
      }

      batch(trunkGeo, barkMat, trunkItems, 'dh-z23y-hero-trunk', true);
      batch(branchGeo, barkMat, branchItems, 'dh-z23y-hero-branches', true);
      canopyItems.forEach(function (items, i) {
        batch(cardGeo, cardMaterials[i], items, 'dh-z23y-hero-canopy-' + i, false);
      });
      cardItems.forEach(function (items, i) {
        // 透明叶/柳丝卡不投影，阴影由树干/枝杈承担；每桶一次 draw call。
        var geo = i >= leafMats.length ? strandGeo : cardGeo;
        var partName = i >= leafMats.length ? 'willow-strands' : 'leaf-billboards';
        batch(geo, cardMaterials[i], items, 'dh-z23y-hero-' + partName + '-' + i, false);
      });

      var heroLastBillboardFrame = 0;
      function updateHeroBillboards(nowMs) {
        var cam = C.camera;
        if (!cam) return;
        var t = (nowMs || performance.now()) * .001;
        for (var b = 0; b < billboardBatches.length; b++) {
          var entry = billboardBatches[b];
          var mesh = entry.mesh, items = entry.items;
          if (!mesh.visible) continue;
          for (var i = 0; i < items.length; i++) {
            var it = items[i];
            dummy.position.set(it.x, it.y, it.z);
            dummy.lookAt(cam.position.x, cam.position.y, cam.position.z);
            dummy.rotateZ(Math.sin(t * (it.strand ? .68 : .82) + it.phase) *
              (it.sway || .018));
            dummy.scale.set(it.w, it.h, 1);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
          }
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
      function heroBillboardFrame(nowMs) {
        requestAnimationFrame(heroBillboardFrame);
        if (nowMs - heroLastBillboardFrame < 33) return;
        heroLastBillboardFrame = nowMs;
        updateHeroBillboards(nowMs);
      }
      updateHeroBillboards(performance.now());
      requestAnimationFrame(heroBillboardFrame);
    }

    function flowerPatch(cx, cz, rx, rz, color, seed, count, baseMaterial, palette) {
      if (baseMaterial === M.lawnSticker && wildflowerSupported) {
        ellipse(cx, cz, rx, rz, baseMaterial, .128);
        queueWildflowerPatch(cx, cz, rx, rz, seed, count,
          palette || [color, 'white', 'yellow']);
        return;
      }
      ellipse(cx, cz, rx, rz, baseMaterial || M.soil, .128);
      var fm = M[color] || M.red;
      var flowerMats = palette ? palette.map(function (c) { return M[c] || M.red; }) : null;
      var flowerCount = (count || 18) * 2;
      for (var i = 0; i < flowerCount; i++) {
        var a = pseudo(i + seed) * Math.PI * 2;
        var rr = Math.sqrt(pseudo(i * 3.1 + seed * 1.7));
        var x = cx + Math.cos(a) * rx * rr * .86;
        var z = cz + Math.sin(a) * rz * rr * .86;
        var material = flowerMats
          ? flowerMats[i % flowerMats.length]
          : (i % 5 === 0 ? M.yellow : fm);
        flowerDot(x, z, material, .25 + .05 * pseudo(i + 4), .9 + pseudo(i + 9) * .55);
      }
    }

    function pseudo(v) {
      var x = Math.sin(v * 127.1 + 311.7) * 43758.5453123;
      return x - Math.floor(x);
    }

    function roadPot(s, z) {
      var x = s * 8.55;
      add(potGeo, M.pot, x, .20, z);
      add(flowerGeo, M.purple, x, .49, z, 1.65, 1.15, 1.65);
      add(flowerGeo, M.pink, x + .13, .55, z + .06, .9, .8, .9);
      add(flowerGeo, M.red, x - .12, .53, z - .05, .82, .75, .82);
    }

    function whiteBush(x, z, scale) {
      shrub(x, z, scale || 1.15, M.hedgeLight, .48);
      for (var i = 0; i < 10; i++) {
        var a = i / 10 * Math.PI * 2;
        flowerDot(x + Math.cos(a) * .48 * scale, z + Math.sin(a) * .42 * scale, M.white,
          .62 + (i % 3) * .08, 1.25);
      }
    }

    var zRoadPots = [13.5, 19.5, 24.5];

    [-1, 1].forEach(function (s) {
      var topBed = frontIslandLayout('top', s);
      var midBed = frontIslandLayout('middle', s);

      // 楼前松柏岛：z23r 靠翼楼一侧内收，保留原有大树和内侧花境。
      roundedBed(topBed.cx, topBed.z, topBed.width, topBed.depth, topBed.radius);
      ellipse(topBed.cx, topBed.z, topBed.darkRx, topBed.darkRz, M.lawnDark, .126);
      hedgeEllipse(topBed.cx, topBed.z, topBed.hedgeRx, topBed.hedgeRz, topBed.hedgeCount, .62);
      flowerPatch(s * 14.4, -5.9, 1.85, .82, 'mixed', 210 + s, 15, M.lawnSticker,
        ['red', 'yellow', 'pink', 'white']);
      flowerPatch(topBed.outerFlowerX, -1.1, 1.55, .84, 'mixed', 230 + s, 14, M.lawnSticker,
        ['purple', 'pink', 'yellow', 'white']);

      // 楼前横向车道与前花园之间的过渡绿岛，同样避开翼楼外墙。
      roundedBed(midBed.cx, midBed.z, midBed.width, midBed.depth, midBed.radius);
      hedgeEllipse(midBed.cx, midBed.z, midBed.hedgeRx, midBed.hedgeRz, midBed.hedgeCount, .58);

      // 雕塑前区：参考秋季航拍中横向车行道旁的规则修剪花园，缩小为紧凑花境。
      roundedBed(s * 21.0, 19.7, 18.4, 10.8, 4.2);
      ellipse(s * 20.9, 18.2, 3.0, 2.25, M.curb, .126);
      // z23r2：按标注取消雕塑外侧两簇低模花团，保留雕塑基座和修剪灌木。

      [
        [24.9, 21.0, 2.05], [18.1, 22.8, 1.22], [26.7, 17.1, 1.12],
        [15.3, 17.0, .92], [22.4, 23.7, .82]
      ].forEach(function (p, i) {
        trimmedMound(s * p[0], p[1], p[2], i % 2 ? M.hedge : M.hedgeLight);
      });
      [
        [14.2, 16.1, .82], [14.7, 23.0, .72], [27.5, 23.1, .78]
      ].forEach(function (p) {
        columnTopiary(s * p[0], p[1], p[2]);
      });

      // 校门内左右两块横向大长方形绿地：内缘让开车行道，外缘拉开到门区树阵/围墙方向。
      roundedBed(s * 30.2, 42.5, 40.0, 31.0, 1.8);
      flatShape(roundedShape(38.6, 29.6, 1.35), M.lawnLight, s * 30.2, 42.5, .121);

      // 保留原有大树树池；不在空地上新增无树圆坑。
      treePit(s * 16.1, 28.1, 1.08);
      treePit(s * 27.1, 30.2, 1.18);
      treePit(s * 23.1, 49.3, 2.12);
      shrub(s * 23.1, 49.3, .82, M.hedgeLight, .52);
      if (s > 0) treePit(39.2, 51.4, 1.48);

      [
        [14.3, 34.0, .92], [25.8, 35.8, 1.12], [18.6, 40.1, 1.18],
        [27.0, 44.6, .96], [15.8, 47.2, 1.02], [24.9, 54.2, .86],
        [20.2, 55.8, .72], [19.2, 48.8, .78], [26.2, 50.8, .9],
        [16.8, 53.2, .82], [22.4, 37.2, .74],
        [33.4, 32.8, 1.02], [41.5, 39.4, 1.08], [34.8, 44.8, 1.16],
        [42.0, 47.6, .92], [33.8, 54.0, .98], [37.2, 55.6, .78],
        [47.0, 33.8, 1.04], [48.4, 41.6, 1.12], [46.8, 50.6, .96],
        [43.6, 55.0, .82]
      ].forEach(function (p, i) {
        if (i % 3 === 0) shrubCluster(s * p[0], p[1], p[2]);
        else trimmedMound(s * p[0], p[1], p[2], i % 2 ? M.hedge : M.hedgeLight);
      });
      [
        [31.6, 37.2, .82], [42.4, 33.0, .76], [36.2, 48.0, .88],
        [42.2, 55.0, .72], [48.2, 37.4, .84], [48.6, 47.2, .78]
      ].forEach(function (p) {
        columnTopiary(s * p[0], p[1], p[2]);
      });

      flowerPatch(s * 17.5, 33.2, 1.75, .92, 'mixed', s * 40 + 8, 12, M.lawnSticker,
        ['red', 'yellow', 'pink', 'white']);
      flowerPatch(s * 25.2, 39.6, 2.15, 1.05, s < 0 ? 'yellow' : 'pink', s * 80 + 5, 13,
        M.lawnSticker, ['red', 'yellow', 'pink', 'purple']);
      flowerPatch(s * 35.4, 42.2, 2.25, 1.05, s < 0 ? 'yellow' : 'pink', s * 120 + 9, 13,
        M.lawnSticker, ['red', 'yellow', 'pink', 'white']);
      flowerPatch(s * 44.8, 45.2, 2.05, .98, 'mixed', s * 160 + 4, 12, M.lawnSticker,
        ['red', 'yellow', 'pink', 'purple']);

      // 路侧花钵只保留在雕塑前区，避免从校门到主楼排成过长的装饰线。
      zRoadPots.forEach(function (z) { roadPot(s, z); });
    });

    // 中轴靠近楼前的两个小型端景花坛：草皮贴纸打底，再撒满混合花色。
    [-1, 1].forEach(function (s) {
      ellipse(s * 8.9, -8.8, 1.15, 2.0, M.curb, .10);
      flowerPatch(s * 8.9, -8.8, .84, 1.58, 'mixed', 100 + s, 12, M.lawnSticker,
        ['red', 'yellow', 'pink', 'purple', 'white']);
    });

    // 东西两侧大草坪只撒立体野花卡片，不额外抬高草皮底色，避免与原椭圆草坪形成双层贴面。
    var SIDE_FLOWER_PALETTES = [
      ['red', 'yellow', 'pink', 'white'],
      ['purple', 'pink', 'yellow', 'white'],
      ['yellow', 'white', 'pink'],
      ['red', 'pink', 'purple', 'white'],
      ['blue', 'purple', 'white', 'yellow']
    ];
    SIDE_MEADOWS.forEach(function (bed, bedIndex) {
      var s = bed.x < 0 ? -1 : 1;
      SIDE_BLOOM_OFFSETS.forEach(function (p, i) {
        var u = p[0], dz = p[1], rx = p[2], rz = p[3], count = p[4];
        queueWildflowerPatch(
          bed.x - s * u,
          bed.z + dz,
          rx, rz,
          bed.seed + 400 + i * 17 + bedIndex * 101,
          count,
          SIDE_FLOWER_PALETTES[(i + bedIndex) % SIDE_FLOWER_PALETTES.length],
          bed.y
        );
      });
    });

    REAR_WEST_BLOOMS.forEach(function (p, i) {
      queueWildflowerPatch(
        REAR_WEST_MEADOW.x + p[0],
        REAR_WEST_MEADOW.z + p[1],
        p[2], p[3],
        REAR_WEST_MEADOW.seed + 400 + i * 23,
        p[4],
        SIDE_FLOWER_PALETTES[(i + 2) % SIDE_FLOWER_PALETTES.length],
        REAR_WEST_MEADOW.y
      );
    });

    try {
      buildWildflowerBoards();
    } catch (e) {
      window.__dhEntranceGardenErrors.push('wildflower: ' + String(e && e.stack || e));
    }

    try {
      queueAllGrass();
      buildGrassCover();
    } catch (e) {
      window.__dhEntranceGardenErrors.push('grass: ' + String(e && e.stack || e));
    }

    try {
      buildInstancedTrees();
      buildHeroTrees();
    } catch (e) {
      window.__dhEntranceGardenErrors.push('trees: ' + String(e && e.stack || e));
    }

    // 两座原有雕塑对齐到花园小广场面层，避免视觉上悬在草皮/圈边之上。
    function groundSculpture(cx, cz) {
      var allowed = {
        BoxGeometry: 1, CylinderGeometry: 1, TorusGeometry: 1,
        ExtrudeGeometry: 1, DodecahedronGeometry: 1
      };
      var solids = [];
      var minY = Infinity;
      scene.updateMatrixWorld(true);
      scene.traverse(function (o) {
        if (!o.isMesh || !o.visible || !o.geometry || !allowed[o.geometry.type]) return;
        if (o.userData && (o.userData.__dhEntranceGardenNew ||
            o.userData.__dhOldEntranceGardenHidden ||
            o.userData.__dhEntranceGardenProtected)) return;
        var e = o.matrixWorld.elements;
        var wx = e[12], wz = e[14];
        if (Math.hypot(wx - cx, wz - cz) > 3.5) return;
        o.geometry.computeBoundingBox();
        var b = o.geometry.boundingBox;
        if (!b) return;
        var lo = Infinity;
        [[b.min.x, b.min.y, b.min.z], [b.max.x, b.max.y, b.max.z]].forEach(function (p) {
          var wy = e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13];
          lo = Math.min(lo, wy);
        });
        solids.push(o);
        minY = Math.min(minY, lo);
      });
      if (!solids.length || !isFinite(minY)) return false;

      var targetY = .128;
      var delta = Math.abs(minY - targetY) > .03 ? targetY - minY : 0;
      var roots = new Map();
      solids.forEach(function (o) {
        o.userData.__dhEntranceGardenProtected = VERSION;
        var p = o;
        while (p.parent && p.parent !== scene) {
          var pp = p.parent;
          if (pp.position &&
              Math.abs(pp.position.x - cx) < .28 &&
              Math.abs(pp.position.z - cz) < .28 &&
              Math.abs(pp.position.y) < .08) {
            p = pp;
            break;
          }
          p = pp;
        }
        p.userData.__dhEntranceGardenProtected = VERSION;
        roots.set(p.uuid, p);
      });
      if (delta) {
        roots.forEach(function (r) {
          r.position.y += delta;
          r.updateMatrixWorld(true);
        });
      }

      return true;
    }

    var sculptureTries = 0;
    var sculptureTimer = setInterval(function () {
      try {
        var leftOk = groundSculpture(-20.9, 18.2);
        var rightOk = groundSculpture(20.9, 18.2);
        if (leftOk && rightOk) clearInterval(sculptureTimer);
      } catch (e) {
        clearInterval(sculptureTimer);
        window.__dhEntranceGardenErrors.push('sculpture: ' + String(e && e.stack || e));
      }
      if (++sculptureTries > 100) clearInterval(sculptureTimer);
    }, 120);

    var flowerCount = wildflowerQueues.reduce(function (sum, items) {
      return sum + items.length;
    }, 0);
    window.__dhEntranceGarden = {
      version: VERSION,
      root: root,
      groundSculpture: groundSculpture,
      vegetation: {
        quality: vegetationQuality.label,
        grassTufts: grassItems.length,
        grassInstances: grassItems.length * 2,
        flowers: flowerCount,
        flowerBatches: wildflowerMeshes.length,
        grassBatches: grassMeshes.length,
        instancedTrees: INSTANCED_TREES.length,
        heroTrees: HERO_TREES.length,
        totalTrees: INSTANCED_TREES.length + HERO_TREES.length,
        treeBatches: treeMeshes.length,
        treeSpecies: treeInstanceStats.species,
        treeCanopyInstances: treeInstanceStats.canopyInstances,
        treeStrandInstances: treeInstanceStats.strandInstances,
        heroCanopyInstances: treeInstanceStats.heroCanopyInstances,
        heroLeafCards: treeInstanceStats.heroLeafCards,
        treeColliders: treeColliders,
        sideMeadows: SIDE_MEADOWS.length,
        rearWestMeadow: 1,
        frontWingClearance: FRONT_WING_EDGE,
        windMode: 'coherent-patch-field',
        windFps: vegetationQuality.windFps,
        lighting: 'standard-bright-emissive-receive-shadow',
        groundSnowMaterialFade: true,
        groundMeshes: gardenGroundMeshes.length,
        removedWingPines: removedWingPines,
        get snowAmount() { return gardenSnowAmount; }
      }
    };
    return true;
  }

  function hideOldGardenOnce() {
    var C = window.__campus;
    if (!C || !C.scene) return;
    var scene = C.scene;
    scene.updateMatrixWorld(true);

    function bounds(o) {
      if (!o.isMesh || !o.geometry) return null;
      try { o.geometry.computeBoundingBox(); } catch (e) { return null; }
      var b = o.geometry.boundingBox;
      if (!b) return null;
      var e = o.matrixWorld.elements;
      var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      var xs = [b.min.x, b.max.x], ys = [b.min.y, b.max.y], zs = [b.min.z, b.max.z];
      for (var xi = 0; xi < 2; xi++) {
        for (var yi = 0; yi < 2; yi++) {
          for (var zi = 0; zi < 2; zi++) {
            var x = xs[xi], y = ys[yi], z = zs[zi];
            var wx = e[0] * x + e[4] * y + e[8] * z + e[12];
            var wy = e[1] * x + e[5] * y + e[9] * z + e[13];
            var wz = e[2] * x + e[6] * y + e[10] * z + e[14];
            if (wx < mn[0]) mn[0] = wx; if (wx > mx[0]) mx[0] = wx;
            if (wy < mn[1]) mn[1] = wy; if (wy > mx[1]) mx[1] = wy;
            if (wz < mn[2]) mn[2] = wz; if (wz > mx[2]) mx[2] = wz;
          }
        }
      }
      return {
        mn: mn, mx: mx,
        cx: (mn[0] + mx[0]) / 2, cy: (mn[1] + mx[1]) / 2, cz: (mn[2] + mx[2]) / 2,
        sx: mx[0] - mn[0], sy: mx[1] - mn[1], sz: mx[2] - mn[2]
      };
    }

    var plantGeos = {
      IcosahedronGeometry: 1, SphereGeometry: 1, ConeGeometry: 1,
      CylinderGeometry: 1, DodecahedronGeometry: 1
    };

    // 雪人团长是天气系统按积雪显隐的 Group（主楼前右侧，交互坐标 12.8,10）。
    // 雪天未激活时它整体不可见，但子 Mesh 自身仍可能 visible=true，不能按低矮球体误删。
    function isProtectedSnowman(o, r) {
      var p = o;
      for (var i = 0; i < 6 && p; i++) {
        if (p.position &&
            Math.abs(p.position.x - 12.8) < .35 &&
            Math.abs(p.position.z - 10.0) < .35) {
          return true;
        }
        p = p.parent;
      }
      return r.cx > 11.3 && r.cx < 14.3 && r.cz > 8.6 && r.cz < 11.4 && r.cy < 3.3;
    }

    scene.traverse(function (o) {
      if (!o.isMesh || !o.visible) return;
      if (o.userData && (o.userData.__dhEntranceGardenNew ||
          o.userData.__dhSchoolGateNew || o.userData.__dhOldGateHiddenBySchoolGate)) return;
      var r = bounds(o);
      if (!r) return;
      if (r.cz < GARDEN_Z_MIN || r.cz > GARDEN_Z_MAX) return;
      if (Math.abs(r.cx) < 9.0 || Math.abs(r.cx) > GARDEN_X_MAX) return;
      if (isProtectedSnowman(o, r)) return;

      var area = r.sx * r.sz;
      var gtype = o.geometry.type;
      var flatGarden = r.cy < .48 && r.sy < .55 && area < 950 &&
        (['CircleGeometry', 'RingGeometry', 'ShapeGeometry', 'PlaneGeometry'].indexOf(gtype) >= 0 ||
         (gtype === 'BoxGeometry' && r.sy < .32 && area > 4));
      var oldFlowerBlob = r.cy < .75 && r.sy < 1.45 && r.sx > 3.2;
      var lowPlant = r.cy < 1.55 && r.sy < 1.65 && plantGeos[gtype] &&
        !(gtype === 'CylinderGeometry' && r.sy > 1.0);

      if (flatGarden || oldFlowerBlob || lowPlant) {
        o.visible = false;
        o.userData.__dhOldEntranceGardenHidden = VERSION;
      }
    });
  }

  var hideTries = 0;
  var hideTimer = setInterval(function () {
    var C = window.__campus;
    if (C && C.scene) {
      try { hideOldGardenOnce(); } catch (e) {
        window.__dhEntranceGardenErrors.push('hide: ' + String(e && e.stack || e));
      }
      clearInterval(hideTimer);
    } else if (++hideTries > 100) {
      clearInterval(hideTimer);
    }
  }, 60);

  // z23r2：按标注移除主楼前上草坪靠翼楼一侧的两棵原场景松树。
  // 只在 z≈[-11,4.5] 的楼前上岛范围内，每侧选择最靠外的 Cone 乔木，
  // 再隐藏同一树干/树冠组件；不影响南侧雕塑区和校门树阵。
  function removeWingPinesOnce() {
    var C = window.__campus;
    if (!C || !C.scene || !C.camera) return;
    var scene = C.scene;
    var V = C.camera.position.constructor;
    scene.updateMatrixWorld(true);

    var best = { '-1': null, '1': null };
    scene.traverse(function (o) {
      if (!o.isMesh || o.isInstancedMesh || !o.visible) return;
      var gt = o.geometry && o.geometry.type || '';
      if (!/ConeGeometry/.test(gt)) return;
      var wp = new V();
      o.getWorldPosition(wp);
      if (wp.z < -11 || wp.z > 4.5 || Math.abs(wp.x) < 19.0) return;
      var scale = new V();
      o.getWorldScale(scale);
      var baseRadius = (o.geometry.parameters && o.geometry.parameters.radius) || .65;
      var radius = baseRadius * Math.max(scale.x, scale.z);
      if (radius < .55) return;
      var side = wp.x < 0 ? '-1' : '1';
      if (!best[side] || Math.abs(wp.x) > Math.abs(best[side].x)) {
        best[side] = { x: wp.x, z: wp.z };
      }
    });

    ['-1', '1'].forEach(function (sideKey) {
      var target = best[sideKey];
      if (!target) return;
      var already = removedWingPines.some(function (p) {
        return Math.hypot(p.x - target.x, p.z - target.z) < 1.6;
      });
      if (already) return;

      var hidden = 0;
      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh) return;
        var gt = o.geometry && o.geometry.type || '';
        if (!/ConeGeometry|CylinderGeometry/.test(gt)) return;
        var wp = new V();
        o.getWorldPosition(wp);
        if (wp.y > 7.5) return;
        if (Math.hypot(wp.x - target.x, wp.z - target.z) > 1.55) return;
        o.visible = false;
        o.userData.__dhWingPineHidden = VERSION;
        hidden++;
      });
      removedWingPines.push({
        x: +target.x.toFixed(2), z: +target.z.toFixed(2), parts: hidden
      });
    });
  }
  [0, 700, 1800, 3600, 7000].forEach(function (delay) {
    setTimeout(function () {
      try { removeWingPinesOnce(); } catch (e) {
        window.__dhEntranceGardenErrors.push('wing-pines: ' + String(e && e.stack || e));
      }
    }, delay);
  });

  var tries = 0;
  var bootErrorLogged = false;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = boot(); } catch (e) {
      if (!bootErrorLogged) {
        bootErrorLogged = true;
        window.__dhEntranceGardenErrors.push(String(e && e.stack || e));
        console.error('[entrance-garden] boot error', e);
      }
    }
    if (ok || ++tries > 120) clearInterval(timer);
  }, 80);
})();
