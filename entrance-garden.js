/* ===== 正门—主楼中轴花园：按实景航拍重排草坪、绿篱、花坛和路侧花盆 =====
 * 只做视觉层：隐藏旧的椭圆色环和低矮花坛，保留道路、路灯、雕塑、大树与碰撞。
 * 坐标口径与校园主场景一致：中轴 x=0，主楼在 -z，校门在 +z。
 */
(function () {
  'use strict';
  if (window.__dhEntranceGardenLoaded) return;
  var VERSION = '20261227z47-winter-shrub-snow';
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
    hedgeWinterColors = [
      { base: M.hedge.color.clone(), withered: M.hedge.color.clone().set('#75583b') },
      { base: M.hedgeLight.color.clone(), withered: M.hedgeLight.color.clone().set('#8a6842') }
    ];

    // 中轴花园晚于主场景自然天气补丁创建；用材质颜色+自发光交叉到雪色，
    // 避免新增草坪、路缘和花境底贴在冬天留下一个个绿色圆/方形轮廓。
    var gardenSnowAmount = 0;
    var gardenSnowTarget = 0;
    var gardenGroundMeshes = [];
    var treeSnowMaterials = [];
    var winterLeafMeshes = [];
    var pineSnowMeshes = [];
    var winterShrubCardMeshes = [];
    var shrubSnowItems = [];
    var shrubSnowMesh = null;
    var hedgeWinterColors = null;

    function winterSmoothRange(value, start, end) {
      var x = Math.max(0, Math.min(1, (value - start) / (end - start)));
      return x * x * (3 - 2 * x);
    }

    // 落叶树冬季淡出时不能共用灌木材质：克隆一份只给乔木叶卡/柳幕使用。
    function getWinterLeafMaterial(source) {
      if (!source) return source;
      if (source.userData && source.userData.__dhWinterLeafMaterial) {
        return source.userData.__dhWinterLeafMaterial;
      }
      var m = source.clone();
      m.userData.__dhWinterLeaf = true;
      m.opacity = 1;
      m.transparent = false;
      m.depthWrite = true;
      m.needsUpdate = true;
      if (source.userData) source.userData.__dhWinterLeafMaterial = m;
      return m;
    }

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

      // z46：柳树/方片落叶树在积雪成型时落光叶卡，只保留真实枝干；淡出后关闭批次以省 draw call。
      var leafDrop = winterSmoothRange(t, .26, .60);
      var leafOpacity = 1 - leafDrop;
      for (var li = 0; li < winterLeafMeshes.length; li++) {
        var lm = winterLeafMeshes[li];
        if (!lm || !lm.material) continue;
        var leafVisible = leafOpacity > .012;
        if (lm.visible !== leafVisible) lm.visible = leafVisible;
        if (!leafVisible) continue;
        var leafMat = lm.material;
        var leafFading = leafDrop > .004;
        if (leafMat.transparent !== leafFading) {
          leafMat.transparent = leafFading;
          leafMat.needsUpdate = true;
        }
        leafMat.opacity = leafOpacity;
        leafMat.depthWrite = leafDrop < .03;
        // 淡出时关闭 alpha 裁剪，避免贴图被 alphaTest 咬成越来越碎的孔洞。
        leafMat.alphaTest = leafFading ? 0 : .14;
      }

      // z46：松树不秃枝，按雪量显示与松针卡片同姿态的上层雪冠贴片。
      var pineSnowAmount = winterSmoothRange(t, .36, .82);
      for (var psi = 0; psi < pineSnowMeshes.length; psi++) {
        var psm = pineSnowMeshes[psi];
        if (!psm || !psm.material) continue;
        var snowVisible = pineSnowAmount > .012;
        if (psm.visible !== snowVisible) psm.visible = snowVisible;
        if (snowVisible) psm.material.opacity = pineSnowAmount;
      }

      // z47：低矮绿篱和草团先褪成枯褐色，厚雪后由共享雪丘盖住，避免雪地里留着鲜绿团块。
      var shrubWither = winterSmoothRange(t, .10, .46);
      if (hedgeWinterColors) {
        for (var hci = 0; hci < hedgeWinterColors.length; hci++) {
          var hedgeMaterial = hci === 0 ? M.hedge : M.hedgeLight;
          var hedgePalette = hedgeWinterColors[hci];
          if (!hedgeMaterial || !hedgeMaterial.color || !hedgePalette) continue;
          hedgeMaterial.color.copy(hedgePalette.base)
            .lerp(hedgePalette.withered, shrubWither * (hci ? .72 : .86));
        }
      }

      var shrubMoundAmount = winterSmoothRange(t, .30, .74);
      ensureShrubSnowMesh();
      if (shrubSnowMesh) {
        shrubSnowMesh.visible = shrubMoundAmount > .012;
        shrubSnowMesh.material.opacity = shrubMoundAmount;
      }

      // 桌面完整植被档的灌木公告板没有真实枝条可留，积雪成型时直接淡出，由雪丘接位。
      var shrubCardDrop = winterSmoothRange(t, .20, .56);
      var shrubCardOpacity = 1 - shrubCardDrop;
      for (var sci = 0; sci < winterShrubCardMeshes.length; sci++) {
        var scm = winterShrubCardMeshes[sci];
        if (!scm || !scm.material) continue;
        var shrubCardVisible = shrubCardOpacity > .012;
        if (scm.visible !== shrubCardVisible) scm.visible = shrubCardVisible;
        if (!shrubCardVisible) continue;
        var shrubCardMaterial = scm.material;
        if (!shrubCardMaterial.userData.__dhZ47Original) {
          shrubCardMaterial.userData.__dhZ47Original = {
            transparent: shrubCardMaterial.transparent,
            depthWrite: shrubCardMaterial.depthWrite,
            alphaTest: shrubCardMaterial.alphaTest,
            opacity: shrubCardMaterial.opacity
          };
        }
        if (shrubCardDrop <= .004) {
          if (shrubCardMaterial.userData.__dhZ47Touched) {
            var restored = shrubCardMaterial.userData.__dhZ47Original;
            shrubCardMaterial.transparent = restored.transparent;
            shrubCardMaterial.depthWrite = restored.depthWrite;
            shrubCardMaterial.alphaTest = restored.alphaTest;
            shrubCardMaterial.opacity = restored.opacity;
            shrubCardMaterial.needsUpdate = true;
            shrubCardMaterial.userData.__dhZ47Touched = false;
          }
          continue;
        }
        shrubCardMaterial.userData.__dhZ47Touched = true;
        if (shrubCardMaterial.transparent !== true) {
          shrubCardMaterial.transparent = true;
          shrubCardMaterial.needsUpdate = true;
        }
        shrubCardMaterial.opacity = shrubCardOpacity;
        shrubCardMaterial.depthWrite = shrubCardDrop < .03;
        shrubCardMaterial.alphaTest = 0;
      }
    }

    function addShrubSnowMound(x, z, options) {
      var o = options || {};
      var rx = o.rx != null ? o.rx : (o.sx != null ? o.sx : .55);
      var rz = o.rz != null ? o.rz : (o.sz != null ? o.sz : rx);
      var ry = o.ry != null ? o.ry : (o.sy != null ? o.sy : .30);
      var y = o.y != null ? o.y : ry * .52;
      shrubSnowItems.push({
        x: x, y: y, z: z, rx: rx, ry: ry, rz: rz,
        rot: o.rot || 0
      });
    }

    function ensureShrubSnowMesh() {
      if (!root || !shrubSnowItems.length || !WildInstancedMesh || !T.SphereGeometry) return;
      if (shrubSnowMesh && shrubSnowMesh.userData.__dhCount === shrubSnowItems.length) return;

      // 桌面灌木卡片由延迟扫描追加；数量变化时重建一次低模雪丘批次，稳定后不再分配。
      if (shrubSnowMesh) {
        root.remove(shrubSnowMesh);
        if (shrubSnowMesh.geometry) shrubSnowMesh.geometry.dispose();
        if (shrubSnowMesh.material) shrubSnowMesh.material.dispose();
        shrubSnowMesh = null;
      }

      var geo = new T.SphereGeometry(1, 14, 8);
      var material = new T.MeshStandardMaterial({
        color: 0xf4f9ff,
        roughness: .96,
        metalness: 0,
        emissive: 0xdcecff,
        emissiveIntensity: .10,
        transparent: true,
        opacity: gardenSnowAmount
      });
      var mesh = new WildInstancedMesh(geo, material, shrubSnowItems.length);
      mesh.name = 'dh-z47-shrub-snow-mounds';
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.visible = gardenSnowAmount > .012;
      mesh.userData.__dhCount = shrubSnowItems.length;
      mesh.raycast = function () {};
      var dummy = new T.Group();
      for (var i = 0; i < shrubSnowItems.length; i++) {
        var it = shrubSnowItems[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rot || 0, 0);
        dummy.scale.set(it.rx, it.ry, it.rz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      root.add(mesh);
      shrubSnowMesh = mesh;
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
    var potSoilGeo = new T.CylinderGeometry(.205, .19, .045, 10);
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
      var centerY = y == null ? .43 * scale : y;
      var m = add(shrubGeo, material || M.hedge, x, centerY, z,
        scale * 1.08, scale * .72, scale);
      m.rotation.y = (x * 13.7 + z * 7.1) % Math.PI;
      m.userData.__dhGardenShrub = VERSION;
      addShrubSnowMound(x, z, {
        y: centerY + .10 * scale,
        rx: scale * 1.15,
        ry: scale * .48,
        rz: scale * 1.06,
        rot: m.rotation.y
      });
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
      var m = add(flowerGeo, material, x, y == null ? .27 : y, z, s || 1, s || 1, s || 1);
      m.userData.__dhGardenFlower = VERSION;
      return m;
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

    function isMobileVegetationDevice() {
      try {
        if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) return true;
        return !!(window.matchMedia &&
          window.matchMedia('(pointer: coarse)').matches &&
          Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 820);
      } catch (e) {
        return false;
      }
    }

    function detectVegetationQuality() {
      var vegOverride = null;
      try {
        vegOverride = new URLSearchParams(window.location.search).get('dhveg');
      } catch (e) {}
      var forceFull = vegOverride === 'full';
      var forceLite = vegOverride === 'lite' || vegOverride === 'mobile';
      var mobile = isMobileVegetationDevice();
      var smooth = false;
      try {
        if (window.localStorage) smooth = localStorage.getItem('dh_perf_mode_v1') === 'smooth';
        if (!smooth && document.body && document.body.classList) {
          smooth = document.body.classList.contains('dh-perf-smooth');
        }
      } catch (e) {}

      if (!forceFull && (forceLite || mobile)) {
        if (smooth) {
          return {
            label: 'smooth', grass: 0, flower: .14, windFps: 8, minCount: .16,
            heroCards: .08, pineNeedles: .08, pineCards: .10, broadCards: .08,
            skipTreeCards: true, animateGrass: false, animateTreeCards: false
          };
        }
        // z27 真机在中轴花园仅 7-10FPS：草簇双面透明卡片和树卡 overdraw/CPU 矩阵更新是主要嫌疑。
        // 手机默认保留草坪底色和少量花，不再生成整片草簇，也不把旧树替换成密集叶卡。
        return {
          label: 'touch', grass: 0, flower: .22, windFps: 10, minCount: .24,
          heroCards: .12, pineNeedles: .12, pineCards: .14, broadCards: .12,
          skipTreeCards: true, animateGrass: false, animateTreeCards: false
        };
      }
      return {
        label: 'high', grass: 1, flower: 1, windFps: 30, minCount: 1,
        heroCards: 1, pineNeedles: 1, pineCards: .82, broadCards: .70,
        skipTreeCards: false, animateGrass: true, animateTreeCards: true
      };
    }

    var vegetationQuality = detectVegetationQuality();
    function scaledVegetationCount(count, factor, minimum) {
      if (!(factor > 0)) return 0;
      var floorFactor = vegetationQuality.minCount == null ? 1 : vegetationQuality.minCount;
      var floor = (minimum || 24) * floorFactor;
      return Math.max(Math.round(floor), Math.round(count * factor));
    }

    function cardFrameInterval() {
      if (vegetationQuality.label === 'smooth') return 180;
      if (vegetationQuality.label === 'touch') return 120;
      return 33;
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

    function queuePotWildflowers(cx, cz, seed) {
      // 每张卡片本身是一小束五瓣花；花盆口径小，只放少量交叉卡片即可形成饱满花簇。
      var count = vegetationQuality.label === 'smooth' ? 2 :
        (vegetationQuality.label === 'touch' ? 3 : 9);
      var palette = ['purple', 'pink', 'red', 'yellow', 'white'];
      for (var i = 0; i < count; i++) {
        var a = pseudo(seed * 1.37 + i * 2.11) * Math.PI * 2;
        var rr = Math.sqrt(pseudo(seed * 2.91 + i * 1.73)) * .13;
        var h = .34 + pseudo(seed * 4.17 + i * 2.39) * .14;
        wildflowerQueues[wildflowerKind(palette, seed, i)].push({
          x: cx + Math.cos(a) * rr,
          z: cz + Math.sin(a) * rr,
          y: .392,
          w: h * (.82 + pseudo(seed + i * 3.1) * .20),
          h: h,
          group: seed,
          flex: .58 + h * .55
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
        if (windTick && vegetationQuality.animateGrass !== false && grassItems.length) {
          updateGrassInstances(now);
        }
      }
      cancelAnimationFrame(wildflowerRaf);
      frame();

      function updateSnow() {
        var snow = document.body.classList.contains('snow-active') || gardenSnowTarget > .20;
        if (!snow && C.weather) snow = C.weather.snow > .05 || C.weather.cover > .20;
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

    function inCentralRoadCorridor(x, z, pad) {
      // z14：北界覆盖主楼门口台阶前（门约 z=-12.6），但避开 z=-34 的楼前绿篱带。
      return Math.abs(x) < 4.6 + (pad || 0) && z > -25.0 - (pad || 0) && z < 31.5 + (pad || 0);
    }

    function grassBlocked(x, z, exclusions) {
      // z13：中轴车行道不允许撒草，避免路中间出现草团。
      if (inCentralRoadCorridor(x, z)) return true;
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
      { zone: 'east-meadow', species: 'broad', x: 74.2, z: 18.8, y: .073, scale: 1.28, seed: 202 },
      // z23z5：小地图中 +Z 为大门/实际东墙方向；柳群沿校门内围墙横向布置，避开伸缩门和门卫室。
      { zone: 'gate', species: 'willow', x: -34.0, z: 56.8, y: .121, scale: 1.16, seed: 501 },
      { zone: 'gate', species: 'willow', x: -45.0, z: 57.4, y: .121, scale: 1.22, seed: 503 },
      { zone: 'gate', species: 'willow', x: 32.0, z: 56.9, y: .121, scale: 1.18, seed: 505 },
      { zone: 'gate', species: 'willow', x: 44.2, z: 57.5, y: .121, scale: 1.26, seed: 507 },
      // z23z6：中轴过道两侧自然错开，垂柳与 2.5D 阔叶卡片树穿插，位置避开路侧花钵和主路。
      { zone: 'avenue', species: 'willow', x: -13.5, z: 37.2, y: .121, scale: 1.10, seed: 601 },
      { zone: 'avenue', species: 'broad', x: 13.7, z: 37.8, y: .121, scale: 1.12, seed: 603 },
      { zone: 'avenue', species: 'broad', x: -13.8, z: 45.0, y: .121, scale: 1.08, seed: 605 },
      { zone: 'avenue', species: 'willow', x: 13.4, z: 45.6, y: .121, scale: 1.16, seed: 607 },
      { zone: 'avenue', species: 'willow', x: -13.3, z: 52.4, y: .121, scale: 1.14, seed: 609 },
      { zone: 'avenue', species: 'broad', x: 13.9, z: 52.8, y: .121, scale: 1.10, seed: 611 },
      // z35：按标注移除 10 号草坪内侧柳树 (39.2,51.4)，只保留门区边缘大树。
      // z34：6/10 号草坪临大门一侧补满空缺，垂柳、阔叶和窄冠树高低错开；
      // 与中轴路、门卫室、门区树阵和原有树池保持间距。
      { zone: 'gate', species: 'willow', x: -46.2, z: 53.4, y: .121, scale: .92, seed: 701 },
      { zone: 'gate', species: 'poplar', x: -37.0, z: 54.8, y: .121, scale: 1.24, seed: 703, narrowCrown: true },
      { zone: 'gate', species: 'broad', x: -27.6, z: 52.6, y: .121, scale: 1.06, seed: 705 },
      { zone: 'gate', species: 'willow', x: -19.2, z: 54.2, y: .121, scale: .84, seed: 707 },
      { zone: 'gate', species: 'broad', x: 20.4, z: 53.4, y: .121, scale: .88, seed: 711 }
      // z35：移除 10 号草坪内侧垂柳 (29.0,54.6)。
      // z36：柳丛中的两棵方片冠树 (35.4,54.0)、(46.0,54.4) 移除，保留边缘垂柳。
    ];
    // z11：z23s 树阵保留原实例树干，只把低模球冠/杨树冠替换成 z23x/z23z 卡片。
    var CONFIGURED_CARD_TREES = INSTANCED_TREES.map(function (t) {
      var visualScale = t.scale * (t.species === 'willow' ? .72 : (t.species === 'poplar' ? .80 : .84));
      return {
        zone: t.zone,
        species: t.species === 'willow' ? 'willow' : 'broad',
        x: t.x, z: t.z, y: .073,
        scale: visualScale,
        seed: 9000 + t.seed * 13,
        reuseTrunk: true,
        narrowCrown: t.species === 'poplar'
      };
    });
    HERO_TREES.forEach(function (t) {
      var colliderRadius = t.species === 'willow' ? .72 * t.scale + .30 : .62 * t.scale + .28;
      treeColliders.push({ x: t.x, z: t.z, r: colliderRadius, species: t.species || 'hero' });
      if (t.zone === 'east-meadow' || t.zone === 'east') {
        var eastExclusionRadius = (t.species === 'willow' ? 3.05 : 2.05) * t.scale;
        SIDE_MEADOWS.forEach(function (bed) {
          if (bed.x > 0) bed.exclusions.push({ x: t.x, z: t.z, r: eastExclusionRadius });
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
        HERO_TREES.forEach(function (t) {
          if (t.zone !== 'avenue' && t.zone !== 'south' && t.zone !== 'gate') return;
          gateTrees.push({
            x: t.x,
            z: t.z,
            r: (t.species === 'willow' ? 1.55 : 1.35) * t.scale
          });
        });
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
        var snow = document.body.classList.contains('snow-active') || gardenSnowTarget > .20;
        if (!snow && C.weather) snow = C.weather.snow > .05 || C.weather.cover > .20;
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
    // z10：复用 z23x/z23z 已验收的方片叶卡和柳幕材质，避免重新画一套树贴图。
    var heroCardAssets = null;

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
      // z11：树冠和柳丝不再生成低模体块，统一由 buildHeroTrees 的 2.5D 卡片承接。
      treeInstanceStats.replacedCanopyInstances = canopyInstanceCount;
      treeInstanceStats.replacedStrandInstances = strandItems.length;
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
      // 柳幕卡片以顶端为轴下垂，几何轴心移到上边，摆动时更像从枝条垂下来。
      var boughGeo = new T.PlaneGeometry(1, 1);
      boughGeo.translate(0, -.5, 0);
      // 顶部叶团使用真正的圆形面片几何，避免透明纹理边缘残留时仍呈方片。
      var crownGeo = new T.CircleGeometry(.5, 22);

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

      function makeWillowBoughTexture(variant) {
        var cv = document.createElement('canvas');
        cv.width = 256;
        cv.height = 512;
        var ctx = cv.getContext('2d');
        var seed = 93077 + variant * 1319;
        function rnd() {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        }
        var palettes = [
          { stem: '#477733', leaf: ['#5b9637', '#76b642', '#a6d85a', '#d0eb82'] },
          { stem: '#3f7132', leaf: ['#43843a', '#61a844', '#83c45a', '#b7df78'] },
          { stem: '#315f2e', leaf: ['#2f6b32', '#47873a', '#62a348', '#86c461'] }
        ];
        var palette = palettes[variant % palettes.length];
        var colors = palette.leaf;
        ctx.clearRect(0, 0, 256, 512);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        function cubic(p0, p1, p2, p3, t) {
          var u = 1 - t, uu = u * u, tt = t * t;
          return {
            x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x,
            y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y
          };
        }
        function tangent(p0, p1, p2, p3, t) {
          var u = 1 - t;
          return {
            x: 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
            y: 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y)
          };
        }
        function paintLeaf(x, y, angle, len, wid, color, alpha) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(angle);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // 先画从顶部同一叶冠伸出的拱形长枝，再沿枝点叶，避免“圆球冠 + 独立线条”两层割裂。
        var branchCount = variant === 2 ? 24 : 28;
        for (var b = 0; b < branchCount; b++) {
          var x0 = 16 + rnd() * 224;
          var y0 = -20 + rnd() * 78;
          var len = 285 + rnd() * 225;
          var outward = (x0 - 128) * (.10 + rnd() * .20) + (rnd() - .5) * 34;
          var p0 = { x: x0, y: y0 };
          var p1 = { x: x0 + outward * .12, y: y0 - 24 - rnd() * 24 };
          var p2 = { x: x0 + outward * .72 + (rnd() - .5) * 16, y: len * .43 };
          var p3 = { x: x0 + outward + (rnd() - .5) * 18, y: len * (.82 + rnd() * .20) };

          ctx.strokeStyle = palette.stem;
          ctx.globalAlpha = .48 + rnd() * .28;
          ctx.lineWidth = 1.0 + rnd() * 2.1;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
          ctx.stroke();

          var leaves = Math.floor(24 + len / 10);
          for (var li = 0; li < leaves; li++) {
            var t = .055 + li / leaves * .93;
            var pos = cubic(p0, p1, p2, p3, t);
            var tan = tangent(p0, p1, p2, p3, t);
            var angle = Math.atan2(tan.y, tan.x);
            var side = li % 2 ? 1 : -1;
            var topWeight = Math.max(0, 1 - t / .42);
            var leafLen = (2.0 + rnd() * 2.0) * (1 + topWeight * .72);
            var leafWid = (.85 + rnd() * .85) * (1 + topWeight * .35);
            var colorIndex = t > .58
              ? 2 + Math.floor(rnd() * 2)
              : Math.floor(rnd() * colors.length);
            paintLeaf(
              pos.x + side * (1.4 + rnd() * 2.4),
              pos.y + (rnd() - .5) * 2.2,
              angle + side * (.58 + rnd() * .55),
              leafLen, leafWid,
              colors[Math.min(colors.length - 1, colorIndex)],
              .76 + rnd() * .24
            );
          }
        }

        // 顶部加密成蓬松、不规则的拱状叶幕；下沿仍由长枝和叶片自然咬出。
        for (var c = 0; c < 300; c++) {
          var cx = 10 + rnd() * 236;
          var edge = Math.abs(cx - 128) / 128;
          var cy = -8 + rnd() * (112 - edge * 28);
          var ca = (rnd() - .5) * Math.PI;
          var cl = 2.6 + rnd() * 3.4;
          var cw = 1.1 + rnd() * 1.5;
          paintLeaf(cx, cy, ca, cl, cw, colors[Math.floor(rnd() * colors.length)], .82 + rnd() * .18);
        }
        ctx.globalAlpha = 1;

        var tex = new T.CanvasTexture(cv);
        if ('colorSpace' in tex) tex.colorSpace = 'srgb';
        if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
          tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
        }
        return tex;
      }

      function makeWillowCrownTexture(variant) {
        var cv = document.createElement('canvas');
        cv.width = 256;
        cv.height = 256;
        var ctx = cv.getContext('2d');
        var seed = 77123 + variant * 1731;
        function rnd() {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        }
        var palettes = [
          ['#4f8b35', '#6cab3f', '#91cc52', '#c8e879'],
          ['#3f7d38', '#579b40', '#79bd52', '#b1dc72'],
          ['#316b31', '#43843a', '#61a348', '#8cc964']
        ];
        var colors = palettes[variant % palettes.length];
        ctx.clearRect(0, 0, 256, 256);
        ctx.lineCap = 'round';

        function leaf(x, y, angle, len, wid, color, alpha) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(angle);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // 圆形叶团只负责冠顶体积：边界用多频波浪和散叶咬碎，避免几何圆边。
        for (var i = 0; i < 1050; i++) {
          var a = rnd() * Math.PI * 2;
          var boundary = 101 +
            Math.sin(a * 3.0 + variant * 1.7) * 8 +
            Math.sin(a * 7.0 + variant * .8) * 5 +
            (rnd() - .5) * 10;
          var rr = Math.sqrt(rnd()) * boundary;
          var x = 128 + Math.cos(a) * rr;
          var y = 124 + Math.sin(a) * rr * .84;
          var lower = Math.max(0, Math.sin(a));
          var angle = a + (rnd() - .5) * 1.5 + lower * .55;
          var len = 2.4 + rnd() * 3.4 + (rnd() > .86 ? 1.8 : 0);
          var wid = .9 + rnd() * 1.35;
          var colorIndex = y > 142 && rnd() > .45
            ? 2 + Math.floor(rnd() * 2)
            : Math.floor(rnd() * colors.length);
          leaf(x, y, angle, len, wid, colors[Math.min(3, colorIndex)], .84 + rnd() * .16);
        }

        // 下沿补少量短垂枝，和长柳幕衔接，但不把圆卡拉回方形。
        for (var s = 0; s < 24; s++) {
          var sa = Math.PI * (.12 + rnd() * .76);
          var sx = 128 + Math.cos(sa) * (82 + rnd() * 18);
          var sy = 132 + Math.sin(sa) * (62 + rnd() * 12);
          var ey = sy + 16 + rnd() * 30;
          ctx.strokeStyle = variant === 2 ? '#315f2e' : '#477733';
          ctx.globalAlpha = .42 + rnd() * .22;
          ctx.lineWidth = .9 + rnd() * 1.2;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(sx + (rnd() - .5) * 10, sy + 18, sx + (rnd() - .5) * 8, ey);
          ctx.stroke();
          for (var li = 0; li < 7; li++) {
            var t = li / 6;
            var ly = sy + (ey - sy) * t;
            var lx = sx + Math.sin(t * 2.2) * 3;
            leaf(lx + (li % 2 ? 2 : -2), ly,
              Math.PI / 2 + (li % 2 ? .55 : -.55),
              1.7 + rnd() * 1.5, .75 + rnd() * .7,
              colors[2 + Math.floor(rnd() * 2)], .78 + rnd() * .2);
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
      var willowMats = [0, 1, 2].map(function (variant) {
        return makeCardMaterial(makeWillowBoughTexture(variant), .16);
      });
      var crownMats = [0, 1, 2].map(function (variant) {
        return makeCardMaterial(makeWillowCrownTexture(variant), .17);
      });
      var cardMaterials = leafMats.concat(willowMats);
      heroCardAssets = {
        leafMats: leafMats,
        willowMats: willowMats,
        crownMats: crownMats,
        cardGeo: cardGeo,
        boughGeo: boughGeo,
        crownGeo: crownGeo
      };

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

      var qualityFactor = vegetationQuality.heroCards == null ? 1 : vegetationQuality.heroCards;
      var desktopCards = vegetationQuality.label === 'high';
      function heroCardBudget(isWillow, reuseTrunk) {
        if (desktopCards) {
          return isWillow
            ? {
                crown: Math.max(26, Math.round(62 * qualityFactor)),
                curtain: Math.max(44, Math.round(112 * qualityFactor))
              }
            : { crown: Math.max(80, Math.round(230 * qualityFactor)), curtain: 0 };
        }
        if (vegetationQuality.label === 'smooth') {
          return reuseTrunk
            ? (isWillow ? { crown: 2, curtain: 3 } : { crown: 5, curtain: 0 })
            : (isWillow ? { crown: 4, curtain: 7 } : { crown: 10, curtain: 0 });
        }
        // z41 手机档：校门/中轴重点树保留轮廓，背景复用树干树阵进一步减少透明叶卡 overdraw。
        return reuseTrunk
          ? (isWillow ? { crown: 4, curtain: 7 } : { crown: 9, curtain: 0 })
          : (isWillow ? { crown: 8, curtain: 12 } : { crown: 18, curtain: 0 });
      }
      var dummy = new T.Group();
      var trunkItems = [];
      var branchItems = [];
      var canopyItems = cardMaterials.map(function () { return []; });
      var cardItems = cardMaterials.map(function () { return []; });
      var crownItems = crownMats.map(function () { return []; });
      var billboardBatches = [];

      function rotateLocal(lx, lz, cos, sin) {
        return { x: lx * cos + lz * sin, z: -lx * sin + lz * cos };
      }

      var allCardTrees = HERO_TREES.concat(CONFIGURED_CARD_TREES);
      allCardTrees.forEach(function (tree) {
        var isWillow = tree.species === 'willow';
        var groundY = tree.y || .073;
        var yaw = pseudo(tree.seed * 2.71) * Math.PI * 2;
        var cos = Math.cos(yaw), sin = Math.sin(yaw);
        var cardBudget = heroCardBudget(isWillow, !!tree.reuseTrunk);
        var crownCount = cardBudget.crown;
        var curtainCount = cardBudget.curtain;
        if (tree.reuseTrunk) {
          treeInstanceStats.configuredCardTrees = (treeInstanceStats.configuredCardTrees || 0) + 1;
          treeInstanceStats.configuredLeafCards = (treeInstanceStats.configuredLeafCards || 0) + crownCount + curtainCount;
        } else {
          treeInstanceStats.heroTrees++;
          treeInstanceStats.heroLeafCards += crownCount + curtainCount;
        }
        treeInstanceStats.heroCanopyInstances += canopyLayout.length;
        var speciesKey = isWillow ? 'willow' : (tree.reuseTrunk ? 'broad' : 'hero');
        treeInstanceStats.species[speciesKey] = (treeInstanceStats.species[speciesKey] || 0) + 1;

        if (!tree.reuseTrunk) {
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
        }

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

        var broadShape = tree.narrowCrown ? {
          rx: 1.72, rz: 1.52, cy: 4.28, ry: 2.02, droop: .16,
          innerW: .82, outerW: 1.08, widthRnd: .52, hMin: .72, hRnd: .20
        } : tree.reuseTrunk ? {
          rx: 2.52, rz: 2.20, cy: 3.72, ry: 1.34, droop: .24,
          innerW: 1.10, outerW: 1.42, widthRnd: .72, hMin: .68, hRnd: .22
        } : {
          rx: 3.08, rz: 2.66, cy: 4.30, ry: 1.36, droop: .28,
          innerW: 1.35, outerW: 1.72, widthRnd: .92, hMin: .68, hRnd: .24
        };
        var willowShape = tree.reuseTrunk
          ? { rx: 3.18, rz: 2.62, cy: 4.55 }
          : { rx: 3.86, rz: 3.12, cy: 5.24 };

        function willowRelief(angle, radial) {
          // 同一组低频峰谷同时驱动顶部和柳幕起点，避免各层起伏互不相干。
          return .42 * Math.cos(angle - tree.seed * .61) +
            .34 * Math.sin(angle * 2.05 + tree.seed * .37) +
            .18 * Math.sin(angle * 4.8 - radial * 3.4 + tree.seed * .19) +
            .12 * Math.cos(angle * 7.1 + radial * 2.2 + tree.seed * .23);
        }

        if (!isWillow) {
          for (var i = 0; i < crownCount; i++) {
            var theta = pseudo(tree.seed * 4.1 + i * 1.37) * Math.PI * 2;
            var phi = Math.acos(2 * pseudo(tree.seed * 6.3 + i * 2.11) - 1);
            // 外层大卡片咬出轮廓，内层小卡片补层次；平面卡始终面向相机。
            var innerLayer = pseudo(tree.seed * 15.7 + i * .91) < .28;
            var shell = innerLayer
              ? .30 + .48 * Math.pow(pseudo(tree.seed * 8.9 + i * .73), 1 / 3)
              : .68 + .32 * Math.pow(pseudo(tree.seed * 8.9 + i * .73), 1 / 3);
            var edgeDroop = Math.max(0, Math.sin(phi)) * broadShape.droop * shell;
            var lx = Math.sin(phi) * Math.cos(theta) * broadShape.rx * shell;
            var ly = broadShape.cy + Math.cos(phi) * broadShape.ry * shell * .80 - edgeDroop;
            var lz = Math.sin(phi) * Math.sin(theta) * broadShape.rz * shell;
            var r = rotateLocal(lx, lz, cos, sin);
            var cardW = (innerLayer ? broadShape.innerW : broadShape.outerW) +
              pseudo(tree.seed * 11.7 + i * 3.3) * broadShape.widthRnd;
            var cardH = cardW * (broadShape.hMin + pseudo(i * 2.3 + tree.seed) * broadShape.hRnd);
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
              sway: .018
            });
          }
        } else {
          // 顶部用圆形叶团卡填满拱顶；高低起伏只改中心位置，不改变卡片尺寸。
          for (var ti = 0; ti < crownCount; ti++) {
            var ta = pseudo(tree.seed * 71.1 + ti * 1.27) * Math.PI * 2;
            var trr = Math.sqrt(pseudo(tree.seed * 73.6 + ti * 2.13));
            var tx = Math.cos(ta) * willowShape.rx * trr;
            var tz = Math.sin(ta) * willowShape.rz * trr;
            var tr = rotateLocal(tx, tz, cos, sin);
            var topH = (1.34 + pseudo(tree.seed * 79.2 + ti * 1.71) * .78) * tree.scale;
            var topW = topH * (.92 + pseudo(tree.seed * 83.4 + ti * .93) * .22);
            var topVariant = Math.floor(pseudo(tree.seed * 89.8 + ti) * 3);
            var topRelief = willowRelief(ta, trr) * (.42 + .58 * trr) +
              (pseudo(tree.seed * 91.2 + ti * .41) - .5) * .18;
            var topAnchorY = willowShape.cy + (1 - trr) * .50 + topRelief;
            crownItems[topVariant].push({
              x: tree.x + tr.x * tree.scale,
              y: groundY + topAnchorY * tree.scale - topH * .5,
              z: tree.z + tr.z * tree.scale,
              w: topW,
              h: topH,
              phase: pseudo(tree.seed * 97.5 + ti * .77) * Math.PI * 2,
              sway: .014,
              upright: false
            });
          }

          // 外圈长柳幕沿宽冠下垂，内层少量短幕补纵深；Y 轴公告板保持柳条竖直。
          for (var j = 0; j < curtainCount; j++) {
            var sa = j / curtainCount * Math.PI * 2 +
              (pseudo(tree.seed * 31.7 + j * 1.13) - .5) * .20;
            var outer = pseudo(tree.seed * 37.1 + j * 2.07) > .24;
            var radiusScale = outer
              ? .76 + .24 * pseudo(tree.seed * 41.3 + j * .77)
              : .34 + .38 * pseudo(tree.seed * 43.9 + j * 1.31);
            var sx = Math.cos(sa) * willowShape.rx * radiusScale;
            var sz = Math.sin(sa) * willowShape.rz * radiusScale;
            var sr = rotateLocal(sx, sz, cos, sin);
            var topY = willowShape.cy - .22 +
              pseudo(tree.seed * 47.2 + j * 2.41) * .30 -
              Math.max(0, Math.sin(sa)) * .10;
            // 与顶部叶群共用峰谷；内层错位更强，外层略收，长度 curtainH 保持不变。
            topY += willowRelief(sa, radiusScale) * (outer ? .58 : .92);
            if (!outer) {
              topY += (pseudo(tree.seed * 48.6 + j * 1.77) - .5) * .10;
            }
            var curtainH = (outer ? 3.18 : 2.34) +
              pseudo(tree.seed * 51.8 + j * 3.17) * (outer ? 1.38 : .92);
            curtainH *= tree.scale;
            var curtainW = curtainH * (.42 + pseudo(tree.seed * 57.4 + j * .91) * .16);
            var curtainRnd = pseudo(tree.seed * 59.6 + j * 1.73);
            var curtainVariant = leafMats.length +
              (!outer ? 2 : (curtainRnd > .52 ? 1 : 0));
            cardItems[curtainVariant].push({
              x: tree.x + sr.x * tree.scale,
              y: groundY + topY * tree.scale,
              z: tree.z + sr.z * tree.scale,
              w: curtainW,
              h: curtainH,
              phase: pseudo(tree.seed * 61.1 + j * .53) * Math.PI * 2,
              sway: .026 + pseudo(tree.seed * 67.3 + j * 1.9) * .026,
              upright: true
            });
          }
        }
      });

      function batch(geo, material, items, name, castShadow) {
        if (!items.length) return;
        var winterLeaf = /(canopy|leaf-billboards|willow-curtain|willow-round-crown)/.test(name);
        var renderMaterial = winterLeaf ? getWinterLeafMaterial(material) : material;
        var mesh = new WildInstancedMesh(geo, renderMaterial, items.length);
        mesh.name = name;
        mesh.frustumCulled = false;
        mesh.castShadow = castShadow !== false && vegetationQuality.label !== 'smooth';
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhHeroTree = VERSION;
        if (winterLeaf) {
          mesh.userData.__dhWinterLeaf = VERSION;
          winterLeafMeshes.push(mesh);
        }
        mesh.raycast = function () {};
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          dummy.position.set(it.x, it.y, it.z);
          if (it.w) {
            if (C.camera) {
              if (it.upright) dummy.lookAt(C.camera.position.x, it.y, C.camera.position.z);
              else dummy.lookAt(C.camera.position);
            }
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

      batch(trunkGeo, barkMat, trunkItems, 'dh-z23z-hero-trunk', true);
      batch(branchGeo, barkMat, branchItems, 'dh-z23z-hero-branches', true);
      canopyItems.forEach(function (items, i) {
        batch(cardGeo, cardMaterials[i], items, 'dh-z23z-hero-canopy-' + i, false);
      });
      cardItems.forEach(function (items, i) {
        // 透明叶/柳幕卡不投影，阴影由树干/枝杈承担；每桶一次 draw call。
        var isWillowCardBucket = i >= leafMats.length;
        var geo = isWillowCardBucket ? boughGeo : cardGeo;
        var partName = isWillowCardBucket ? 'willow-curtain' : 'leaf-billboards';
        batch(geo, cardMaterials[i], items, 'dh-z23z-hero-' + partName + '-' + i, false);
      });
      crownItems.forEach(function (items, i) {
        batch(crownGeo, crownMats[i], items, 'dh-z23z-hero-willow-round-crown-' + i, false);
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
            if (it.upright) dummy.lookAt(cam.position.x, it.y, cam.position.z);
            else dummy.lookAt(cam.position.x, cam.position.y, cam.position.z);
            dummy.rotateZ(Math.sin(t * (it.upright ? .62 : .82) + it.phase) *
              (it.sway || .018));
            dummy.scale.set(it.w, it.h, 1);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
          }
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
      function heroBillboardFrame(nowMs) {
        // z41 手机端首帧定版后不再逐帧更新叶卡朝向/摆动，避免大量实例矩阵回写。
        if (vegetationQuality.animateTreeCards !== false) requestAnimationFrame(heroBillboardFrame);
        if (nowMs - heroLastBillboardFrame < cardFrameInterval()) return;
        heroLastBillboardFrame = nowMs;
        updateHeroBillboards(nowMs);
      }
      updateHeroBillboards(performance.now());
      requestAnimationFrame(heroBillboardFrame);
    }

    // z23z7：原场景松树是几层低模圆锥。保留圆锥作为深色内芯和树干碰撞，
    // 在每层锥面/檐口补一圈面向镜头的松针枝簇卡，咬碎几何边。
    var pineNeedleState = {
      materials: null,
      geo: null,
      dummy: null,
      batches: [],
      hosts: {},
      centers: [],
      cards: 0,
      rafStarted: false,
      lastFrame: 0
    };

    function makePineNeedleTexture(variant) {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 256;
      var ctx = cv.getContext('2d');
      var seed = 74019 + variant * 1423;
      function rnd() {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      var palettes = [
        { stem: '#173c27', needle: ['#1d5230', '#28673a', '#367a43', '#4d8d4d'] },
        { stem: '#1d452b', needle: ['#245d34', '#32743d', '#438849', '#65a354'] },
        { stem: '#21492d', needle: ['#2b6536', '#397b40', '#50924b', '#78ad5e'] }
      ];
      var pal = palettes[variant % palettes.length];
      ctx.clearRect(0, 0, 256, 256);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.translate(128, 220);

      // 从底部枝轴向上扇形伸出多条松枝，再沿枝成对画细针，避免整块三角贴图。
      var branchCount = 19;
      for (var b = 0; b < branchCount; b++) {
        var spread = (b / (branchCount - 1) - .5) * 2.42;
        var angle = -Math.PI / 2 + spread + (rnd() - .5) * .16;
        var len = 58 + rnd() * 88 * (1 - Math.abs(spread) * .16);
        var ex = Math.cos(angle) * len;
        var ey = Math.sin(angle) * len;
        var cx = ex * (.46 + rnd() * .12) + (rnd() - .5) * 12;
        var cy = ey * (.50 + rnd() * .12);

        ctx.strokeStyle = pal.stem;
        ctx.globalAlpha = .48 + rnd() * .24;
        ctx.lineWidth = 1.1 + rnd() * 1.8;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(cx, cy, ex, ey);
        ctx.stroke();

        var needles = Math.floor(20 + len / 5.5);
        for (var j = 2; j < needles; j++) {
          var t = j / needles;
          var u = 1 - t;
          var px = 2 * u * t * cx + t * t * ex;
          var py = 2 * u * t * cy + t * t * ey;
          var tx = 2 * u * cx + 2 * t * (ex - cx);
          var ty = 2 * u * cy + 2 * t * (ey - cy);
          var tan = Math.atan2(ty, tx);
          for (var sideIndex = 0; sideIndex < 2; sideIndex++) {
            var side = sideIndex ? 1 : -1;
            var na = tan + side * (.72 + rnd() * .58);
            var nl = (5.0 + rnd() * 7.5) * (.72 + .38 * (1 - t));
            ctx.strokeStyle = pal.needle[Math.floor(rnd() * pal.needle.length)];
            ctx.globalAlpha = .70 + rnd() * .28;
            ctx.lineWidth = .85 + rnd() * 1.15;
            ctx.beginPath();
            ctx.moveTo(px + (rnd() - .5) * 1.8, py + (rnd() - .5) * 1.8);
            ctx.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl);
            ctx.stroke();
          }
        }
      }

      // 枝簇中心补短针，盖住枝轴交汇处的透明空隙。
      for (var c = 0; c < 180; c++) {
        var ca = -Math.PI / 2 + (rnd() - .5) * 2.5;
        var cr = Math.pow(rnd(), .62) * 42;
        var sx = Math.cos(ca) * cr * 1.15;
        var sy = Math.sin(ca) * cr * .82;
        var la = ca + (rnd() - .5) * .9;
        var ll = 4 + rnd() * 8;
        ctx.strokeStyle = pal.needle[Math.floor(rnd() * pal.needle.length)];
        ctx.globalAlpha = .62 + rnd() * .32;
        ctx.lineWidth = .8 + rnd() * 1.1;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(la) * ll, sy + Math.sin(la) * ll);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      var tex = new T.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
      }
      return tex;
    }

    function pineIsGreenFoliage(o) {
      var mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      var green = false;
      var textured = false;
      mats.forEach(function (m) {
        if (!m) return;
        if (m.map || m.vertexColors) textured = true;
        var c = m.color;
        if (c && c.g >= c.r * .80 && c.g >= c.b * .88 && c.g > .16) green = true;
      });
      return green || textured;
    }

    function pineCenterFor(x, y, z, groundY, topY, radius) {
      var found = null;
      for (var i = 0; i < pineNeedleState.centers.length; i++) {
        var p = pineNeedleState.centers[i];
        if (Math.hypot(p.x - x, p.z - z) < 2.4) { found = p; break; }
      }
      if (!found) {
        found = { x: x, z: z, y: groundY, topY: topY, radius: radius };
        pineNeedleState.centers.push(found);
      } else {
        found.y = Math.min(found.y, groundY);
        found.topY = Math.max(found.topY, topY);
        found.radius = Math.max(found.radius, radius);
      }
      return found;
    }

    function updatePineNeedleBillboards(nowMs) {
      var cam = C.camera;
      if (!cam) return;
      var t = (nowMs || performance.now()) * .001;
      var d = pineNeedleState.dummy;
      pineNeedleState.batches.forEach(function (batch) {
        var mesh = batch.mesh, items = batch.items;
        if (!mesh.visible) return;
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          d.position.set(it.x, it.y, it.z);
          d.lookAt(cam.position);
          d.rotateZ(it.tilt + Math.sin(t * .72 + it.phase) * it.sway);
          d.scale.set(it.w, it.h, 1);
          d.updateMatrix();
          mesh.setMatrixAt(i, d.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      });
    }

    function pineNeedleFrame(nowMs) {
      requestAnimationFrame(pineNeedleFrame);
      if (nowMs - pineNeedleState.lastFrame < cardFrameInterval()) return;
      pineNeedleState.lastFrame = nowMs;
      updatePineNeedleBillboards(nowMs);
    }

    function buildPineNeedleOverlays() {
      if (!root || !WildInstancedMesh || !T.PlaneGeometry || !T.ConeGeometry) return;
      if (!pineNeedleState.materials) {
        pineNeedleState.geo = new T.PlaneGeometry(1, 1);
        pineNeedleState.dummy = new T.Group();
        pineNeedleState.materials = [0, 1, 2].map(function (variant) {
          var m = new T.MeshStandardMaterial({
            color: 0xffffff,
            map: makePineNeedleTexture(variant),
            alphaTest: .13,
            side: 2,
            fog: true,
            roughness: .96,
            metalness: 0,
            emissive: 0xffffff,
            emissiveMap: null,
            emissiveIntensity: .13
          });
          m.emissiveMap = m.map;
          m.userData.__dhTreeBaseColor = m.color.clone();
          treeSnowMaterials.push(m);
          return m;
        });
      }

      var q = vegetationQuality.pineNeedles == null ? 1 : vegetationQuality.pineNeedles;
      var newItems = [[], [], []];
      var V = C.camera.position.constructor;
      scene.updateMatrixWorld(true);

      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry) return;
        var ud = o.userData || {};
        if (!o.visible && !ud.__dhBatched) return;
        if (ud.__dhPineNeedleHost === VERSION ||
            ud.__dhWingPineHidden ||
            ud.__dhOldEntranceGardenHidden ||
            ud.__dhEntranceGardenNew) return;
        if (o.geometry.type !== 'ConeGeometry') return;
        var p = o.geometry.parameters || {};
        var r0 = p.radius || 0, h0 = p.height || 0;
        if (r0 <= 0 || h0 <= 0) return;
        if (!pineIsGreenFoliage(o)) return;

        var wp = new V();
        var sc = new V();
        o.getWorldPosition(wp);
        o.getWorldScale(sc);
        var rw = r0 * Math.max(sc.x, sc.z);
        var hw = h0 * sc.y;
        if (rw < .68 || hw < .86 || hw / rw > 2.45) return;
        if (wp.y > 12.5 || wp.z < -15.5 || wp.z > 59.2 || Math.abs(wp.x) > 55.5) return;

        o.userData.__dhPineNeedleHost = VERSION;
        var bottomY = wp.y - hw * .5;
        var topY = wp.y + hw * .5;
        pineCenterFor(wp.x, wp.y, wp.z, bottomY, topY, rw);

        var count = Math.max(10, Math.min(30, Math.round(rw * 10.5 * q)));
        var hostSeed = Math.abs(Math.round(wp.x * 91.7 + wp.z * 57.3 + wp.y * 13.1));
        for (var i = 0; i < count; i++) {
          var k = hostSeed + i * 17.31;
          var a = pseudo(k) * Math.PI * 2;
          var rim = pseudo(k + 3.7) < .68;
          var v = rim
            ? .035 + pseudo(k + 7.1) * .29
            : .18 + pseudo(k + 9.4) * .70;
          var localY = -h0 * .5 + v * h0;
          var coneR = r0 * (1 - v);
          var radial = coneR * (.91 + pseudo(k + 11.2) * .18);
          var x = wp.x + Math.cos(a) * radial * sc.x;
          var z = wp.z + Math.sin(a) * radial * sc.z;
          var y = wp.y + localY * sc.y;
          if (rim) y -= (.04 + pseudo(k + 13.8) * .10) * sc.y;
          var w = (.58 + rw * .31) * (.78 + pseudo(k + 15.9) * .44);
          var h = w * (.82 + pseudo(k + 19.2) * .30);
          var variant = Math.floor(pseudo(k + 23.6) * 3);
          newItems[variant].push({
            x: x, y: y, z: z, w: w, h: h,
            tilt: (pseudo(k + 29.1) - .5) * .52,
            phase: pseudo(k + 31.4) * Math.PI * 2,
            sway: .010 + pseudo(k + 37.8) * .018
          });
          pineNeedleState.cards++;
        }
      });

      newItems.forEach(function (items, variant) {
        if (!items.length) return;
        var mesh = new WildInstancedMesh(pineNeedleState.geo, pineNeedleState.materials[variant], items.length);
        mesh.name = 'dh-z23z7-pine-needle-billboards-' + variant;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhHeroTree = VERSION;
        mesh.userData.__dhPineNeedles = VERSION;
        mesh.raycast = function () {};
        pineNeedleState.dummy.position.set(0, -999, 0);
        pineNeedleState.dummy.updateMatrix();
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          pineNeedleState.dummy.position.set(it.x, it.y, it.z);
          if (C.camera) pineNeedleState.dummy.lookAt(C.camera.position);
          pineNeedleState.dummy.scale.set(it.w, it.h, 1);
          pineNeedleState.dummy.updateMatrix();
          mesh.setMatrixAt(i, pineNeedleState.dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        root.add(mesh);
        treeMeshes.push(mesh);
        pineNeedleState.batches.push({ mesh: mesh, items: items });
      });

      if (!pineNeedleState.rafStarted && pineNeedleState.batches.length) {
        pineNeedleState.rafStarted = true;
        requestAnimationFrame(pineNeedleFrame);
      }
    }

    // z23z8b：先只重做截图前景对应的左侧内圈大松（-15.5,-7，缩放 1.35）。
    // 明确不扫描 x≈±26,z≈-4 的两棵已按 z23r2 删除的翼楼松。
    var PINE_SAMPLE = { x: -15.5, z: -7.0, scale: 1.35 };
    var pineSampleState = {
      built: false,
      cards: 0,
      hiddenCones: 0,
      batches: [],
      trees: [],
      materials: null,
      geo: null,
      dummy: null,
      rafStarted: false,
      lastFrame: 0
    };

    function makePineBoughTexture(variant) {
      var cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 256;
      var ctx = cv.getContext('2d');
      var seed = 81031 + variant * 1913;
      function rnd() {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      var palettes = [
        { stem: '#173824', needle: ['#173f29', '#1f5532', '#2d6a3a', '#477f43', '#6ea35a'] },
        { stem: '#1b4028', needle: ['#1d4a2e', '#286138', '#367740', '#508d49', '#79ad60'] },
        { stem: '#203f2b', needle: ['#244f31', '#30683a', '#407d42', '#5b9850', '#8abb6d'] }
      ];
      var pal = palettes[variant % palettes.length];
      ctx.clearRect(0, 0, 512, 256);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      function arch(t) {
        var u = 1 - t;
        return {
          x: 24 + 464 * t,
          y: 104 * u * u + 2 * 52 * u * t + 96 * t * t
        };
      }

      ctx.strokeStyle = pal.stem;
      ctx.globalAlpha = .72;
      ctx.lineWidth = 5.2;
      ctx.beginPath();
      ctx.moveTo(24, 104);
      ctx.quadraticCurveTo(256, 52, 488, 96);
      ctx.stroke();

      var twigCount = 25;
      for (var b = 0; b < twigCount; b++) {
        var t = (b + .45 + rnd() * .2) / twigCount;
        var p = arch(t);
        var outward = (t - .5) * 42 + (rnd() - .5) * 18;
        var len = 34 + rnd() * 70 * (1 - Math.abs(t - .5) * .28);
        var ex = p.x + outward;
        var ey = p.y + len;
        var cx = p.x + outward * .25 + (rnd() - .5) * 16;
        var cy = p.y + len * .48;

        ctx.strokeStyle = pal.stem;
        ctx.globalAlpha = .42 + rnd() * .22;
        ctx.lineWidth = 1.2 + rnd() * 1.8;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.quadraticCurveTo(cx, cy, ex, ey);
        ctx.stroke();

        var needles = Math.floor(12 + len / 5.2);
        for (var j = 1; j < needles; j++) {
          var q = j / needles;
          var u = 1 - q;
          var px = 2 * u * q * cx + q * q * ex;
          var py = 2 * u * q * cy + q * q * ey;
          var tx = 2 * u * cx + 2 * q * (ex - cx);
          var ty = 2 * u * cy + 2 * q * (ey - cy);
          var tan = Math.atan2(ty, tx);
          for (var sideIndex = 0; sideIndex < 2; sideIndex++) {
            var side = sideIndex ? 1 : -1;
            var na = tan + side * (.62 + rnd() * .62);
            var nl = (5.2 + rnd() * 9.5) * (.72 + .34 * (1 - q));
            ctx.strokeStyle = pal.needle[Math.floor(rnd() * pal.needle.length)];
            ctx.globalAlpha = .72 + rnd() * .26;
            ctx.lineWidth = .85 + rnd() * 1.25;
            ctx.beginPath();
            ctx.moveTo(px + (rnd() - .5) * 1.6, py + (rnd() - .5) * 1.6);
            ctx.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl);
            ctx.stroke();
          }
        }
      }

      // 主枝上沿补短针，让枝层更厚，避免只看到下垂线条。
      for (var n = 0; n < 420; n++) {
        var at = rnd();
        var ap = arch(at);
        var nx = ap.x + (rnd() - .5) * 20;
        var ny = ap.y + (rnd() - .5) * 16;
        var na = -Math.PI / 2 + (rnd() - .5) * 1.7;
        var nl = 4 + rnd() * 9;
        ctx.strokeStyle = pal.needle[Math.floor(rnd() * pal.needle.length)];
        ctx.globalAlpha = .62 + rnd() * .32;
        ctx.lineWidth = .8 + rnd() * 1.15;
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(nx + Math.cos(na) * nl, ny + Math.sin(na) * nl);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      var tex = new T.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
      }
      return tex;
    }

    function makePineTuftTexture(variant) {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 256;
      var ctx = cv.getContext('2d');
      var seed = 82177 + variant * 1429;
      function rnd() {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      var colors = [
        ['#173f29', '#245d34', '#32743d', '#4b8a49'],
        ['#1d4a2e', '#2d6838', '#3d7d42', '#609c52'],
        ['#244f31', '#356f3a', '#4a8846', '#76aa60']
      ][variant % 3];
      ctx.clearRect(0, 0, 256, 256);
      ctx.lineCap = 'round';
      ctx.translate(128, 218);
      for (var b = 0; b < 20; b++) {
        var a = -Math.PI / 2 + (b / 19 - .5) * 2.35 + (rnd() - .5) * .12;
        var len = 58 + rnd() * 88;
        var ex = Math.cos(a) * len, ey = Math.sin(a) * len;
        ctx.strokeStyle = '#173824';
        ctx.globalAlpha = .42 + rnd() * .22;
        ctx.lineWidth = 1 + rnd() * 1.8;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(ex * .45, ey * .52, ex, ey);
        ctx.stroke();
        for (var j = 2; j < 24; j++) {
          var q = j / 24;
          var px = ex * q * q * .55 + ex * q * .45;
          var py = ey * q * q * .55 + ey * q * .45;
          for (var si = 0; si < 2; si++) {
            var side = si ? 1 : -1;
            var na = a + side * (.70 + rnd() * .55);
            var nl = 4.5 + rnd() * 8.5;
            ctx.strokeStyle = colors[Math.floor(rnd() * colors.length)];
            ctx.globalAlpha = .70 + rnd() * .28;
            ctx.lineWidth = .85 + rnd() * 1.1;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;
      var tex = new T.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      return tex;
    }

    function pineSampleMaterial(texture) {
      var m = new T.MeshStandardMaterial({
        color: 0xffffff,
        map: texture,
        alphaTest: .12,
        side: 2,
        fog: true,
        roughness: .97,
        metalness: 0,
        emissive: 0xffffff,
        emissiveMap: texture,
        emissiveIntensity: .12
      });
      m.userData.__dhTreeBaseColor = m.color.clone();
      treeSnowMaterials.push(m);
      return m;
    }

    // z46：复用松针卡片自身 alpha 裁出“上沿积雪”，避免在透明区域画独立白斑。
    function makePineSnowTexture(sourceTexture, kind) {
      var img = sourceTexture && sourceTexture.image;
      var isTuft = kind === 'tuft';
      var w = img && img.width || (isTuft ? 256 : 512);
      var h = img && img.height || 256;
      var cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      var ctx = cv.getContext('2d');

      var fade = ctx.createLinearGradient(0, 0, 0, h);
      if (isTuft) {
        fade.addColorStop(0, 'rgba(255,255,255,.98)');
        fade.addColorStop(.42, 'rgba(246,251,255,.88)');
        fade.addColorStop(.70, 'rgba(232,244,255,.30)');
        fade.addColorStop(1, 'rgba(232,244,255,0)');
      } else {
        fade.addColorStop(0, 'rgba(255,255,255,.98)');
        fade.addColorStop(.24, 'rgba(246,251,255,.90)');
        fade.addColorStop(.48, 'rgba(232,244,255,.42)');
        fade.addColorStop(.72, 'rgba(232,244,255,.08)');
        fade.addColorStop(1, 'rgba(232,244,255,0)');
      }
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'destination-in';
      if (img) ctx.drawImage(img, 0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';

      var tex = new T.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      if (C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
      }
      return tex;
    }

    var pineSnowMaterialCache = null;
    function getPineSnowMaterials(sourceMaterials) {
      if (!pineSnowMaterialCache) {
        pineSnowMaterialCache = sourceMaterials.map(function (material, i) {
          var tex = makePineSnowTexture(material.map, i < 3 ? 'bough' : 'tuft');
          var m = new T.MeshStandardMaterial({
            color: 0xffffff,
            map: tex,
            transparent: true,
            opacity: 0,
            alphaTest: 0,
            side: 2,
            fog: true,
            roughness: 1,
            metalness: 0,
            emissive: 0xeaf6ff,
            emissiveMap: tex,
            emissiveIntensity: .24
          });
          m.depthWrite = false;
          m.polygonOffset = true;
          m.polygonOffsetFactor = -2;
          m.polygonOffsetUnits = -2;
          return m;
        });
      }
      return pineSnowMaterialCache;
    }

    function addPineSnowBatch(geo, list, bucket, dummy, namePrefix) {
      if (!list || !list.length || !pineSnowMaterialCache || !dummy) return null;
      var mesh = new WildInstancedMesh(geo, pineSnowMaterialCache[bucket], list.length);
      mesh.name = namePrefix + '-snow-' + bucket + '-' + pineSampleState.batches.length;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 4;
      mesh.visible = false;
      mesh.userData.__dhEntranceGardenNew = VERSION;
      mesh.userData.__dhPineSnow = VERSION;
      mesh.raycast = function () {};

      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        if (C.camera) dummy.lookAt(C.camera.position);
        dummy.scale.set(it.w, it.h, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      root.add(mesh);
      pineSnowMeshes.push(mesh);
      pineSampleState.batches.push({ mesh: mesh, items: list, snow: true });
      return mesh;
    }

    function hidePineSampleCones() {
      if (!C || !C.scene) return;
      var V = C.camera.position.constructor;
      scene.updateMatrixWorld(true);
      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry || o.geometry.type !== 'ConeGeometry') return;
        var wp = new V();
        o.getWorldPosition(wp);
        if (Math.abs(wp.x - PINE_SAMPLE.x) > 1.55 ||
            Math.abs(wp.z - PINE_SAMPLE.z) > 1.55 ||
            wp.y > 9.0) return;
        if (!o.userData.__dhPineSampleHidden) {
          o.userData.__dhPineSampleHidden = VERSION;
          pineSampleState.hiddenCones++;
        }
        // 只隐藏松针圆锥冠；树干和原场景斜撑圆柱保留。
        o.visible = false;
      });
    }

    function updatePineSampleBillboards(nowMs) {
      var cam = C.camera;
      if (!cam || !pineSampleState.dummy) return;
      var t = (nowMs || performance.now()) * .001;
      var d = pineSampleState.dummy;
      pineSampleState.batches.forEach(function (batch) {
        var mesh = batch.mesh, items = batch.items;
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          d.position.set(it.x, it.y, it.z);
          d.lookAt(cam.position);
          d.rotateZ(it.tilt + Math.sin(t * .66 + it.phase) * it.sway);
          d.scale.set(it.w, it.h, 1);
          d.updateMatrix();
          mesh.setMatrixAt(i, d.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      });
    }

    function pineSampleFrame(nowMs) {
      requestAnimationFrame(pineSampleFrame);
      if (nowMs - pineSampleState.lastFrame < cardFrameInterval()) return;
      pineSampleState.lastFrame = nowMs;
      updatePineSampleBillboards(nowMs);
    }

    function buildPineSample() {
      if (pineSampleState.built || !root || !WildInstancedMesh || !T.PlaneGeometry) return;
      pineSampleState.built = true;
      pineSampleState.dummy = new T.Group();
      pineSampleState.geo = new T.PlaneGeometry(1, 1);

      var materials = [0, 1, 2].map(function (v) {
        return pineSampleMaterial(makePineBoughTexture(v));
      }).concat([0, 1, 2].map(function (v) {
        return pineSampleMaterial(makePineTuftTexture(v));
      }));
      var items = materials.map(function () { return []; });
      var s = PINE_SAMPLE.scale;

      // 层位按原 Ra() 三层圆锥轮廓加密：下宽、外垂、顶尖。
      var layers = [
        { y: 1.42, r: 2.58, n: 15, w: 2.42, h: 1.24, off: .10 },
        { y: 2.02, r: 2.42, n: 15, w: 2.34, h: 1.20, off: .34 },
        { y: 2.66, r: 2.12, n: 13, w: 2.10, h: 1.10, off: .02 },
        { y: 3.24, r: 1.82, n: 12, w: 1.86, h: 1.00, off: .31 },
        { y: 3.82, r: 1.52, n: 11, w: 1.62, h: .90, off: .12 },
        { y: 4.34, r: 1.22, n: 10, w: 1.38, h: .80, off: .43 },
        { y: 4.82, r: .92, n: 8, w: 1.12, h: .70, off: .18 },
        { y: 5.24, r: .62, n: 7, w: .88, h: .60, off: .52 },
        { y: 5.58, r: .34, n: 5, w: .62, h: .50, off: .22 }
      ];

      function pushCard(localX, localY, localZ, w, h, bucket, seedValue) {
        items[bucket].push({
          x: PINE_SAMPLE.x + localX * s,
          y: localY * s,
          z: PINE_SAMPLE.z + localZ * s,
          w: w * s,
          h: h * s,
          tilt: (pseudo(seedValue + 2.1) - .5) * .34,
          phase: pseudo(seedValue + 4.7) * Math.PI * 2,
          sway: .008 + pseudo(seedValue + 8.2) * .014
        });
        pineSampleState.cards++;
      }

      layers.forEach(function (layer, li) {
        for (var j = 0; j < layer.n; j++) {
          var seedValue = 83000 + li * 97 + j * 13;
          var a = j / layer.n * Math.PI * 2 + layer.off +
            (pseudo(seedValue) - .5) * .16;
          var radial = layer.r * (.80 + pseudo(seedValue + 1.3) * .24);
          var lx = Math.cos(a) * radial;
          var lz = Math.sin(a) * radial;
          var ly = layer.y + (pseudo(seedValue + 2.7) - .5) * .20 -
            (.06 + pseudo(seedValue + 3.9) * .12);
          var w = layer.w * (.86 + pseudo(seedValue + 5.1) * .30);
          var h = layer.h * (.86 + pseudo(seedValue + 6.3) * .28);
          var bucket = Math.floor(pseudo(seedValue + 7.7) * 3);
          pushCard(lx, ly, lz, w, h, bucket, seedValue);
        }

        // 内层短枝填实，避免移除圆锥后透过树心看到楼。
        var innerCount = Math.max(4, Math.round(layer.n * .72));
        for (var k = 0; k < innerCount; k++) {
          var innerSeed = 84000 + li * 83 + k * 17;
          var ia = k / innerCount * Math.PI * 2 + layer.off * 1.7;
          var ir = layer.r * (.28 + pseudo(innerSeed + 2.2) * .42);
          var ix = Math.cos(ia) * ir;
          var iz = Math.sin(ia) * ir;
          var iy = layer.y + .12 + (pseudo(innerSeed + 4.4) - .5) * .18;
          var iw = layer.w * (.52 + pseudo(innerSeed + 6.6) * .20);
          var ih = layer.h * (.62 + pseudo(innerSeed + 8.8) * .22);
          var ibucket = 3 + Math.floor(pseudo(innerSeed + 9.9) * 3);
          pushCard(ix, iy, iz, iw, ih, ibucket, innerSeed);
        }
      });

      materials.forEach(function (material, bucket) {
        if (!items[bucket].length) return;
        var mesh = new WildInstancedMesh(pineSampleState.geo,
          material, items[bucket].length);
        mesh.name = 'dh-z23z8-single-pine-' + bucket;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhHeroTree = VERSION;
        mesh.userData.__dhPineSample = VERSION;
        mesh.raycast = function () {};
        for (var i = 0; i < items[bucket].length; i++) {
          var it = items[bucket][i];
          pineSampleState.dummy.position.set(it.x, it.y, it.z);
          if (C.camera) pineSampleState.dummy.lookAt(C.camera.position);
          pineSampleState.dummy.scale.set(it.w, it.h, 1);
          pineSampleState.dummy.updateMatrix();
          mesh.setMatrixAt(i, pineSampleState.dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        root.add(mesh);
        treeMeshes.push(mesh);
        pineSampleState.batches.push({ mesh: mesh, items: items[bucket] });
      });

      if (!pineSampleState.rafStarted) {
        pineSampleState.rafStarted = true;
        requestAnimationFrame(pineSampleFrame);
      }
    }

    // z23z9：把 z8b 的枝层卡片按每棵树的实际冠高/冠幅归一化，批量替换全部原场景松树。
    var PINE_ALL_PROFILE = [
      { v: .14, rf: 1.03, n: 14, wf: .97, hf: .26 },
      { v: .27, rf: .97, n: 14, wf: .94, hf: .25 },
      { v: .40, rf: .85, n: 13, wf: .84, hf: .23 },
      { v: .52, rf: .73, n: 12, wf: .74, hf: .21 },
      { v: .65, rf: .61, n: 11, wf: .65, hf: .19 },
      { v: .76, rf: .49, n: 10, wf: .55, hf: .17 },
      { v: .86, rf: .37, n: 8, wf: .45, hf: .15 },
      { v: .95, rf: .25, n: 7, wf: .35, hf: .13 },
      { v: 1.02, rf: .14, n: 5, wf: .25, hf: .11 }
    ];

    function pineAncestorBlocked(o) {
      var p = o, depth = 0;
      while (p && depth < 7) {
        var ud = p.userData || {};
        if (ud.__dhWingPineHidden ||
            ud.__dhOldEntranceGardenHidden ||
            ud.__dhToiletTreeRemoved ||
            ud.__dhPineReplaced ||
            ud.__dhPineNeedleHost ||
            ud.__dhPineSampleHidden) return true;
        p = p.parent;
        depth++;
      }
      return false;
    }

    function pineRemovedWingPosition(x, z) {
      // z23r2 已删除的两棵外侧翼楼松；z9 全量扫描也不能把卡片加回去。
      return ((Math.abs(x + 26.0) < 2.3 && Math.abs(z + 4.0) < 2.3) ||
              (Math.abs(x - 26.0) < 2.3 && Math.abs(z + 4.0) < 2.3));
    }

    // z38：厕所斜楼周边红圈乔木。使用与 toilet.js 相同的楼体局部坐标，
    // 只外扩到路边树冠；最右下方未圈的远树不在盒内。
    var TOILET_TREE_CX = -70.55;
    var TOILET_TREE_CZ = -97.5;
    var TOILET_TREE_ANGLE = Math.atan2(26, 31.7) + Math.PI / 2;
    var TOILET_TREE_COS = Math.cos(TOILET_TREE_ANGLE);
    var TOILET_TREE_SIN = Math.sin(TOILET_TREE_ANGLE);
    var TOILET_GAP_TREES = [
      { x: -70, z: -108, r: 3.2 },
      { x: -57, z: -108, r: 3.2 },
      { x: -44, z: -108, r: 3.2 }
    ];

    function insideToiletGroup(o) {
      var p = o;
      while (p) {
        if (p.name === 'dh-toilet' || (p.userData && p.userData.__dhToilet)) return true;
        p = p.parent;
      }
      return false;
    }

    function toiletTreeZone(x, z) {
      var rx = x - TOILET_TREE_CX, rz = z - TOILET_TREE_CZ;
      var lx = rx * TOILET_TREE_COS - rz * TOILET_TREE_SIN;
      var lz = rx * TOILET_TREE_SIN + rz * TOILET_TREE_COS;
      if (Math.abs(lx) < 17.4 && Math.abs(lz) < 9.6) return true;
      for (var i = 0; i < TOILET_GAP_TREES.length; i++) {
        var t = TOILET_GAP_TREES[i];
        if (Math.hypot(x - t.x, z - t.z) <= t.r) return true;
      }
      return false;
    }

    function hideToiletTreeRoot(o) {
      if (!o || insideToiletGroup(o)) return;
      var root = o;
      while (root.parent && root.parent !== scene && root.parent.isGroup) root = root.parent;
      root.userData.__dhToiletTreeRemoved = VERSION;
      root.visible = false;
    }

    // z39：树体隐藏后，个别树干/实例或晚生成的静态合批仍可能保留投影。
    // 只处理厕所 OBB/固定间隙树圈内、树尺度的投影体；不碰厕所自身和大面积地面。
    var toiletShadowPurged = 0;
    function toiletAncestorRemoved(o) {
      var p = o, depth = 0;
      while (p && depth < 8) {
        var ud = p.userData || {};
        if (ud.__dhToiletTreeRemoved || ud.__dhToiletTreeHidden ||
            ud.__dhPineReplaced || ud.__dhBroadReplaced ||
            ud.__dhPineNeedleHost || ud.__dhPineSampleHidden ||
            ud.__dhTreeKind === 'pine') return true;
        p = p.parent;
        depth++;
      }
      return false;
    }

    function purgeToiletTreeShadows() {
      if (!C || !C.scene) return 0;
      var V = C.camera.position.constructor;
      var treeGeoRe = /ConeGeometry|CylinderGeometry|IcosahedronGeometry|SphereGeometry|DodecahedronGeometry/;
      var killed = 0;
      var instanceKilled = 0;
      scene.updateMatrixWorld(true);

      scene.traverse(function (o) {
        if (!o.isMesh || insideToiletGroup(o)) return;
        var ud = o.userData || {};
        var gt = (o.geometry && o.geometry.type) || '';

        if (o.isInstancedMesh) {
          if (!o.castShadow || !treeGeoRe.test(gt) || !o.instanceMatrix) return;
          var im = o.instanceMatrix;
          var m = new T.Matrix4();
          var wp = new V();
          var changed = false;
          for (var ii = 0; ii < im.count; ii++) {
            m.fromArray(im.array, ii * 16);
            wp.set(m.elements[12], m.elements[13], m.elements[14]).applyMatrix4(o.matrixWorld);
            if (toiletTreeZone(wp.x, wp.z)) {
              m.makeScale(0, 0, 0);
              m.toArray(im.array, ii * 16);
              changed = true;
              instanceKilled++;
            }
          }
          if (changed) {
            im.needsUpdate = true;
            ud.__dhToiletShadowPurged = VERSION;
            killed++;
          }
          return;
        }

        var ancestorRemoved = toiletAncestorRemoved(o);
        if (!o.castShadow && !ancestorRemoved && !ud.dhStaticBatch) return;

        var r = meshWorldBounds(o, V);
        if (!r || !toiletTreeZone(r.cx, r.cz)) return;

        var horizontalSize = Math.max(r.sx, r.sz);
        var treeSized = r.sy >= 1.05 && r.sy <= 9.5 && horizontalSize <= 7.8;
        var foliagePart = /ConeGeometry|IcosahedronGeometry|SphereGeometry|DodecahedronGeometry/.test(gt) && treeSized;
        var trunkPart = gt === 'CylinderGeometry' && treeSized &&
          horizontalSize >= .16 && horizontalSize <= 1.5 &&
          r.sy / Math.max(horizontalSize, .001) >= 1.25;
        var isTreePart = ancestorRemoved || foliagePart || trunkPart ||
          (ud.__dhToiletTreeRemoved || ud.__dhToiletTreeHidden);
        // 场景优化器可能在 z38 标记前把同一父组的小树件合成一个局部 batch。
        var isLocalMergedTreeBatch = !!ud.dhStaticBatch && treeSized &&
          r.sy <= 8.2 && Math.max(r.sx, r.sz) <= 8.2;

        if (isTreePart || isLocalMergedTreeBatch) {
          o.castShadow = false;
          ud.__dhToiletShadowPurged = VERSION;
          killed++;
        }
      });

      if (killed) {
        toiletShadowPurged += killed;
        try {
          if (C.renderer && C.renderer.shadowMap) C.renderer.shadowMap.needsUpdate = true;
        } catch (e) {}
      }
      return killed + instanceKilled;
    }

    function collectPineClusters() {
      var V = C.camera.position.constructor;
      var clusters = [];
      scene.updateMatrixWorld(true);

      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry || o.geometry.type !== 'ConeGeometry') return;
        var ud = o.userData || {};
        if (ud.__dhPineReplaced || ud.__dhPineNeedleHost || ud.__dhPineSampleHidden) return;
        if (!o.visible && !ud.__dhBatched) return;
        if (pineAncestorBlocked(o)) return;
        if (!pineIsGreenFoliage(o)) return;

        var p = o.geometry.parameters || {};
        var r0 = p.radius || 0, h0 = p.height || 0;
        if (r0 <= 0 || h0 <= 0) return;

        var wp = new V(), sc = new V();
        o.getWorldPosition(wp);
        o.getWorldScale(sc);
        var rw = r0 * Math.max(sc.x, sc.z);
        var hw = h0 * sc.y;
        if (rw < .45 || hw < .55 || hw / rw > 2.65) return;
        if (wp.y > 12.5 || wp.z < -112 || wp.z > 66 || wp.x < -94 || wp.x > 96) return;
        if (pineRemovedWingPosition(wp.x, wp.z)) return;
        if (toiletTreeZone(wp.x, wp.z)) {
          hideToiletTreeRoot(o);
          return;
        }

        var bottomY = wp.y - hw * .5;
        var topY = wp.y + hw * .5;
        var found = null;
        for (var i = 0; i < clusters.length; i++) {
          if (Math.hypot(clusters[i].x - wp.x, clusters[i].z - wp.z) < 2.35) {
            found = clusters[i];
            break;
          }
        }
        if (!found) {
          found = {
            x: wp.x, z: wp.z, bottomY: bottomY, topY: topY,
            radius: rw, meshes: [], seed: Math.abs(Math.round(wp.x * 971 + wp.z * 577 + wp.y * 131))
          };
          clusters.push(found);
        } else {
          found.bottomY = Math.min(found.bottomY, bottomY);
          found.topY = Math.max(found.topY, topY);
          found.radius = Math.max(found.radius, rw);
        }
        found.meshes.push(o);
      });
      return clusters;
    }

    function addPineClusterItems(cluster, items, quality) {
      var H = cluster.topY - cluster.bottomY;
      var R = cluster.radius;
      if (H < 1.0 || R < .42) return 0;
      var sizeFactor = Math.max(.58, Math.min(1.22, R / 2.25));
      var countScale = quality * sizeFactor;
      var added = 0;

      PINE_ALL_PROFILE.forEach(function (layer, li) {
        var n = Math.max(4, Math.round(layer.n * countScale));
        for (var j = 0; j < n; j++) {
          var seedValue = cluster.seed + li * 101 + j * 17;
          var a = j / n * Math.PI * 2 + li * .31 + (pseudo(seedValue) - .5) * .16;
          var radial = R * layer.rf * (.80 + pseudo(seedValue + 1.3) * .24);
          var y = cluster.bottomY + H * layer.v +
            (pseudo(seedValue + 2.7) - .5) * H * .035 - H * .018;
          var w = R * layer.wf * (.86 + pseudo(seedValue + 5.1) * .30);
          var h = H * layer.hf * (.86 + pseudo(seedValue + 6.3) * .28);
          var bucket = Math.floor(pseudo(seedValue + 7.7) * 3);
          items[bucket].push({
            x: cluster.x + Math.cos(a) * radial,
            y: y,
            z: cluster.z + Math.sin(a) * radial,
            w: w, h: h,
            tilt: (pseudo(seedValue + 2.1) - .5) * .34,
            phase: pseudo(seedValue + 4.7) * Math.PI * 2,
            sway: .007 + pseudo(seedValue + 8.2) * .013
          });
          added++;
        }

        var innerCount = Math.max(3, Math.round(n * .66));
        for (var k = 0; k < innerCount; k++) {
          var innerSeed = cluster.seed + 9000 + li * 83 + k * 19;
          var ia = k / innerCount * Math.PI * 2 + li * .53;
          var ir = R * layer.rf * (.28 + pseudo(innerSeed + 2.2) * .42);
          var iy = cluster.bottomY + H * (layer.v + .025) +
            (pseudo(innerSeed + 4.4) - .5) * H * .03;
          var iw = R * layer.wf * (.52 + pseudo(innerSeed + 6.6) * .20);
          var ih = H * layer.hf * (.62 + pseudo(innerSeed + 8.8) * .22);
          var bucket = 3 + Math.floor(pseudo(innerSeed + 9.9) * 3);
          items[bucket].push({
            x: cluster.x + Math.cos(ia) * ir,
            y: iy,
            z: cluster.z + Math.sin(ia) * ir,
            w: iw, h: ih,
            tilt: (pseudo(innerSeed + 12.1) - .5) * .30,
            phase: pseudo(innerSeed + 14.7) * Math.PI * 2,
            sway: .006 + pseudo(innerSeed + 18.2) * .011
          });
          added++;
        }
      });
      return added;
    }

    function flushPineItems(items) {
      if (!pineSampleState.materials) {
        pineSampleState.materials = [0, 1, 2].map(function (v) {
          return pineSampleMaterial(makePineBoughTexture(v));
        }).concat([0, 1, 2].map(function (v) {
          return pineSampleMaterial(makePineTuftTexture(v));
        }));
        pineSampleState.geo = new T.PlaneGeometry(1, 1);
        pineSampleState.dummy = new T.Group();
      }
      getPineSnowMaterials(pineSampleState.materials);

      pineSampleState.materials.forEach(function (material, bucket) {
        var list = items[bucket];
        if (!list || !list.length) return;
        var mesh = new WildInstancedMesh(pineSampleState.geo, material, list.length);
        mesh.name = 'dh-z23z9-all-pine-' + bucket + '-' + pineSampleState.batches.length;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhHeroTree = VERSION;
        mesh.userData.__dhPineAll = VERSION;
        mesh.raycast = function () {};

        for (var i = 0; i < list.length; i++) {
          var it = list[i], d = pineSampleState.dummy;
          d.position.set(it.x, it.y, it.z);
          if (C.camera) d.lookAt(C.camera.position);
          d.scale.set(it.w, it.h, 1);
          d.updateMatrix();
          mesh.setMatrixAt(i, d.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        root.add(mesh);
        treeMeshes.push(mesh);
        pineSampleState.batches.push({ mesh: mesh, items: list });
        addPineSnowBatch(pineSampleState.geo, list, bucket, pineSampleState.dummy, 'dh-z46-all-pine');
      });

      if (!pineSampleState.rafStarted) {
        pineSampleState.rafStarted = true;
        requestAnimationFrame(pineSampleFrame);
      }
    }

    function upgradeAllPines() {
      if (!root || !WildInstancedMesh || !T.PlaneGeometry || !T.ConeGeometry) return;
      if (!C || !C.scene) return;

      var quality = vegetationQuality.pineCards == null ? .82 : vegetationQuality.pineCards;
      var clusters = collectPineClusters();
      if (!clusters.length) return;

      var items = [[], [], [], [], [], []];
      clusters.forEach(function (cluster) {
        var added = addPineClusterItems(cluster, items, quality);
        if (!added) return;

        cluster.meshes.forEach(function (o) {
          o.userData.__dhPineReplaced = VERSION;
          o.visible = false;
          pineSampleState.hiddenCones++;
        });

        pineSampleState.trees.push({
          x: +cluster.x.toFixed(2),
          z: +cluster.z.toFixed(2),
          bottomY: +cluster.bottomY.toFixed(2),
          topY: +cluster.topY.toFixed(2),
          radius: +cluster.radius.toFixed(2),
          cards: added
        });
        pineSampleState.cards += added;
      });

      flushPineItems(items);
    }

    // z23z10：原场景圆冠落叶树（Ea 等）统一换成 z23x 方片叶卡。
    // 只隐藏树冠 Mesh，保留原树干、斜撑和碰撞；卡片尺寸按每棵树真实包围盒缩放。
    var broadCardState = {
      batches: [],
      trees: [],
      shrubs: [],
      cards: 0,
      shrubCards: 0,
      hiddenCrowns: 0,
      hiddenShrubs: 0,
      lastShrubScan: null,
      rafStarted: false,
      lastFrame: 0
    };

    function broadAncestorBlocked(o) {
      var p = o, depth = 0;
      while (p && depth < 7) {
        var ud = p.userData || {};
        if (ud.__dhOldEntranceGardenHidden ||
            ud.__dhWingPineHidden ||
            ud.__dhToiletTreeRemoved ||
            ud.__dhPineReplaced ||
            ud.__dhBroadReplaced ||
            ud.__dhShrubReplaced ||
            ud.__dhEntranceGardenNew) return true;
        p = p.parent;
        depth++;
      }
      return false;
    }

    function shrubAncestorBlocked(o) {
      var p = o, depth = 0;
      while (p && depth < 8) {
        var ud = p.userData || {};
        // 注意：不能把 __dhEntranceGardenNew 当作阻断，因为 z23r2 自己生成的圆球灌木也带这个标记。
        if (ud.__dhOldEntranceGardenHidden ||
            ud.__dhWingPineHidden ||
            ud.__dhToiletTreeRemoved ||
            ud.__dhPineReplaced ||
            ud.__dhBroadReplaced ||
            ud.__dhShrubReplaced ||
            ud.__dhSchoolGateNew) return true;
        p = p.parent;
        depth++;
      }
      return false;
    }

    function meshWorldBounds(o, V) {
      if (!o.geometry) return null;
      try { o.geometry.computeBoundingBox(); } catch (e) { return null; }
      var b = o.geometry.boundingBox;
      if (!b) return null;
      var e = o.matrixWorld.elements;
      var mn = [Infinity, Infinity, Infinity];
      var mx = [-Infinity, -Infinity, -Infinity];
      var corners = [
        [b.min.x, b.min.y, b.min.z], [b.max.x, b.min.y, b.min.z],
        [b.min.x, b.max.y, b.min.z], [b.max.x, b.max.y, b.min.z],
        [b.min.x, b.min.y, b.max.z], [b.max.x, b.min.y, b.max.z],
        [b.min.x, b.max.y, b.max.z], [b.max.x, b.max.y, b.max.z]
      ];
      for (var i = 0; i < corners.length; i++) {
        var p = corners[i];
        var x = e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12];
        var y = e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13];
        var z = e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14];
        if (x < mn[0]) mn[0] = x; if (y < mn[1]) mn[1] = y; if (z < mn[2]) mn[2] = z;
        if (x > mx[0]) mx[0] = x; if (y > mx[1]) mx[1] = y; if (z > mx[2]) mx[2] = z;
      }
      return {
        minX: mn[0], minY: mn[1], minZ: mn[2],
        maxX: mx[0], maxY: mx[1], maxZ: mx[2],
        cx: (mn[0] + mx[0]) / 2, cy: (mn[1] + mx[1]) / 2, cz: (mn[2] + mx[2]) / 2,
        sx: mx[0] - mn[0], sy: mx[1] - mn[1], sz: mx[2] - mn[2]
      };
    }

    function collectTreeTrunks() {
      var V = C.camera.position.constructor;
      var trunks = [];
      scene.updateMatrixWorld(true);
      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry ||
            o.geometry.type !== 'CylinderGeometry') return;
        var ud = o.userData || {};
        if (ud.__dhEntranceGardenNew || ud.__dhWingPineHidden || ud.__dhToiletTreeRemoved) return;
        if (!o.visible && !ud.__dhBatched) return;
        var r = meshWorldBounds(o, V);
        if (!r) return;
        if (toiletTreeZone(r.cx, r.cz)) {
          hideToiletTreeRoot(o);
          return;
        }
        var radius = Math.max(r.sx, r.sz) * .5;
        if (r.sy < .95 || r.sy > 4.6 || radius > .58) return;
        if (r.maxY > 5.2) return;
        trunks.push({ x: r.cx, z: r.cz, baseY: r.minY, topY: r.maxY });
      });
      return trunks;
    }

    function collectBroadClusters(trunks) {
      var V = C.camera.position.constructor;
      var clusters = [];
      var broadTypes = {
        DodecahedronGeometry: 1,
        IcosahedronGeometry: 1,
        SphereGeometry: 1,
        OctahedronGeometry: 1
      };

      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry ||
            !broadTypes[o.geometry.type]) return;
        var ud = o.userData || {};
        if (ud.__dhBroadReplaced || ud.__dhPineReplaced ||
            ud.__dhOldEntranceGardenHidden || ud.__dhWingPineHidden ||
            ud.__dhEntranceGardenNew) return;
        if (broadAncestorBlocked(o)) return;
        if (!o.visible && !ud.__dhBatched) return;
        if (!pineIsGreenFoliage(o)) return;

        var r = meshWorldBounds(o, V);
        if (!r) return;
        // 绿篱/修剪球通常贴地且扁宽；只处理有明显高度、树冠中心较高的乔木冠。
        if (r.sx < .82 || r.sy < .82 || r.sz < .82) return;
        if (r.maxY < 1.75 || r.cy < 1.18) return;

        var hasTrunk = false;
        for (var i = 0; i < trunks.length; i++) {
          var tr = trunks[i];
          if (Math.abs(tr.baseY) > .9) continue;
          if (Math.hypot(tr.x - r.cx, tr.z - r.cz) < Math.max(1.55, r.sx * .52)) {
            hasTrunk = true;
            break;
          }
        }
        if (!hasTrunk) return;
        if (toiletTreeZone(r.cx, r.cz)) {
          hideToiletTreeRoot(o);
          return;
        }

        var found = null;
        for (var j = 0; j < clusters.length; j++) {
          var c = clusters[j];
          if (Math.hypot(c.x - r.cx, c.z - r.cz) < 2.45) { found = c; break; }
        }
        if (!found) {
          found = {
            x: r.cx, z: r.cz,
            minX: r.minX, maxX: r.maxX,
            minY: r.minY, maxY: r.maxY,
            minZ: r.minZ, maxZ: r.maxZ,
            meshes: [],
            seed: Math.abs(Math.round(r.cx * 811 + r.cz * 613 + r.cy * 157))
          };
          clusters.push(found);
        } else {
          found.minX = Math.min(found.minX, r.minX);
          found.maxX = Math.max(found.maxX, r.maxX);
          found.minY = Math.min(found.minY, r.minY);
          found.maxY = Math.max(found.maxY, r.maxY);
          found.minZ = Math.min(found.minZ, r.minZ);
          found.maxZ = Math.max(found.maxZ, r.maxZ);
        }
        found.meshes.push(o);
      });
      return clusters;
    }

    function collectShrubClusters() {
      var V = C.camera.position.constructor;
      var clusters = [];
      var shrubTypes = {
        DodecahedronGeometry: 1,
        IcosahedronGeometry: 1,
        SphereGeometry: 1,
        OctahedronGeometry: 1
      };
      var dbg = {
        polyhedra: 0,
        hardMarked: 0,
        protectedParts: 0,
        ancestorBlocked: 0,
        invisible: 0,
        nonGreen: 0,
        wrongSize: 0,
        acceptedMeshes: 0,
        gardenMarked: 0,
        samples: []
      };
      broadCardState.lastShrubScan = dbg;

      function sample(reason, o, r) {
        if (dbg.samples.length >= 12) return;
        dbg.samples.push({
          reason: reason,
          geometry: o.geometry && o.geometry.type,
          gardenShrub: !!(o.userData && o.userData.__dhGardenShrub),
          x: r ? +r.cx.toFixed(2) : null,
          y: r ? +r.cy.toFixed(2) : null,
          z: r ? +r.cz.toFixed(2) : null,
          sx: r ? +r.sx.toFixed(2) : null,
          sy: r ? +r.sy.toFixed(2) : null,
          sz: r ? +r.sz.toFixed(2) : null,
          maxY: r ? +r.maxY.toFixed(2) : null
        });
      }

      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry ||
            !shrubTypes[o.geometry.type]) return;
        dbg.polyhedra++;
        var ud = o.userData || {};
        if (ud.__dhShrubReplaced || ud.__dhBroadReplaced ||
            ud.__dhPineReplaced || ud.__dhOldEntranceGardenHidden ||
            ud.__dhWingPineHidden) {
          dbg.hardMarked++;
          return;
        }
        if (ud.__dhGardenFlower || ud.__dhGrass || ud.__dhWildflower ||
            ud.__dhInstancedTree || ud.__dhHeroTree ||
            ud.__dhPineNeedles || ud.__dhPineSample || ud.__dhPineAll ||
            ud.__dhBroadAll) {
          dbg.protectedParts++;
          return;
        }
        if (shrubAncestorBlocked(o)) {
          dbg.ancestorBlocked++;
          return;
        }
        if (!o.visible && !ud.__dhBatched) {
          dbg.invisible++;
          return;
        }
        if (!pineIsGreenFoliage(o)) {
          dbg.nonGreen++;
          return;
        }

        var r = meshWorldBounds(o, V);
        if (!r) return;
        if (r.sx < .34 || r.sz < .34 || r.sy < .20 ||
            r.sx > 3.6 || r.sz > 3.6 || r.sy > 1.9 ||
            r.maxY > 2.2 || r.cy > 1.45) {
          dbg.wrongSize++;
          sample('size', o, r);
          return;
        }

        var found = null;
        for (var j = 0; j < clusters.length; j++) {
          var c = clusters[j];
          if (Math.hypot(c.x - r.cx, c.z - r.cz) < .82) { found = c; break; }
        }
        if (!found) {
          found = {
            x: r.cx, z: r.cz,
            minX: r.minX, maxX: r.maxX,
            minY: r.minY, maxY: r.maxY,
            minZ: r.minZ, maxZ: r.maxZ,
            meshes: [],
            seed: Math.abs(Math.round(r.cx * 911 + r.cz * 733 + r.sx * 97))
          };
          clusters.push(found);
        } else {
          found.minX = Math.min(found.minX, r.minX);
          found.maxX = Math.max(found.maxX, r.maxX);
          found.minY = Math.min(found.minY, r.minY);
          found.maxY = Math.max(found.maxY, r.maxY);
          found.minZ = Math.min(found.minZ, r.minZ);
          found.maxZ = Math.max(found.maxZ, r.maxZ);
        }
        found.meshes.push(o);
        dbg.acceptedMeshes++;
        if (ud.__dhGardenShrub) dbg.gardenMarked++;
      });
      dbg.clusters = clusters.length;
      return clusters;
    }

    function addShrubClusterItems(cluster, items, quality) {
      var W = cluster.maxX - cluster.minX;
      var H = cluster.maxY - cluster.minY;
      var D = cluster.maxZ - cluster.minZ;
      if (W < .42 || H < .24 || D < .42) return 0;

      var rx = W * .56, rz = D * .56, ry = Math.max(H * .50, .16);
      var cy = (cluster.minY + cluster.maxY) * .5;
      var targetCount = Math.round((W * D * 15 + W * H * 9) * quality);
      var count = Math.max(16, Math.min(72, targetCount));
      var added = 0;

      for (var i = 0; i < count; i++) {
        var seedValue = cluster.seed + i * 29.73;
        var theta = pseudo(seedValue) * Math.PI * 2;
        var phi = Math.acos(2 * pseudo(seedValue + 2.1) - 1);
        var shell = .52 + .48 * Math.pow(pseudo(seedValue + 4.4), 1 / 3);
        var lx = Math.sin(phi) * Math.cos(theta) * rx * shell;
        var ly = cy + Math.cos(phi) * ry * shell;
        var lz = Math.sin(phi) * Math.sin(theta) * rz * shell;
        var cardW = W * (.24 + pseudo(seedValue + 6.8) * .16);
        var cardH = cardW * (.62 + pseudo(seedValue + 8.9) * .24);
        var colorRnd = pseudo(seedValue + 11.2);
        var variant = Math.min(2, Math.floor(colorRnd * 3));

        items[variant].push({
          x: cluster.x + lx,
          y: ly,
          z: cluster.z + lz,
          w: cardW,
          h: cardH,
          phase: pseudo(seedValue + 13.6) * Math.PI * 2,
          sway: .010 + pseudo(seedValue + 15.9) * .008
        });
        added++;
      }
      return added;
    }

    var roadWeedState = {
      removed: [], instanceRemoved: 0, instanceBatches: [],
      scanned: 0, lastCandidates: [], picks: [], pickMode: false
    };

    function roadWeedCharacterBlocked(o) {
      var p = o, depth = 0;
      var token = /npc|player|avatar|coach|teacher|student|character|photo|basketball|bball|run|farm|fan|snow|bench/i;
      while (p && depth < 8) {
        if (p.isSkinnedMesh) return true;
        if (p.name && token.test(String(p.name))) return true;
        var ud = p.userData || {};
        var keys = Object.keys(ud);
        for (var i = 0; i < keys.length; i++) {
          if (token.test(keys[i])) return true;
        }
        p = p.parent;
        depth++;
      }
      return false;
    }

    function roadWeedSpriteBounds(o, V) {
      try {
        var pos = new V();
        o.getWorldPosition(pos);
        var sx = Math.abs((o.scale && o.scale.x) || .5);
        var sy = Math.abs((o.scale && o.scale.y) || .5);
        return {
          minX: pos.x - sx / 2, maxX: pos.x + sx / 2,
          minY: pos.y - sy / 2, maxY: pos.y + sy / 2,
          minZ: pos.z - .02, maxZ: pos.z + .02,
          cx: pos.x, cy: pos.y, cz: pos.z,
          sx: sx, sy: sy, sz: .04
        };
      } catch (e) { return null; }
    }

    function removeCentralRoadWeeds() {
      if (!C || !C.scene || !T) return roadWeedState.removed.length;
      var V = C.camera ? C.camera.position.constructor : T.Vector3;
      roadWeedState.lastCandidates = [];
      try { C.scene.updateMatrixWorld(true); } catch (e) {}

      C.scene.traverse(function (o) {
        if ((!o.isMesh && !o.isSprite) || o.isInstancedMesh || roadWeedCharacterBlocked(o)) return;
        var ud = o.userData || {};
        if (ud.__dhRoadWeedRemoved) return;
        if (!o.visible && !ud.__dhBatched) return;
        if (!pineIsGreenFoliage(o)) return;

        var r = o.isSprite ? roadWeedSpriteBounds(o, V) : meshWorldBounds(o, V);
        if (!r) return;

        var broadX = Math.abs(r.cx) < 7.2;
        var broadZ = r.cz > -27.0 && r.cz < 33.0;
        if (broadX && broadZ && r.maxY < 2.2 && roadWeedState.lastCandidates.length < 16) {
          roadWeedState.lastCandidates.push({
            x: +r.cx.toFixed(2), z: +r.cz.toFixed(2),
            sx: +r.sx.toFixed(2), sy: +r.sy.toFixed(2),
            y: +r.maxY.toFixed(2),
            type: o.isSprite ? 'Sprite' : (o.geometry && o.geometry.type) || 'Mesh',
            instanced: !!o.isInstancedMesh
          });
        }

        if (!inCentralRoadCorridor(r.cx, r.cz, .35)) return;
        // 不限制几何类型：这团草可能是多面体、贴片、圆形地被或自定义 BufferGeometry。
        // 尺寸上限仍会挡住楼体、台阶、路缘、车行道和两侧花箱。
        if (r.sx > 1.55 || r.sz > 1.55 || r.sy > 1.05 ||
            r.maxY > 1.28 || r.cy > .82) return;

        ud.__dhRoadWeedRemoved = VERSION;
        o.visible = false;
        roadWeedState.removed.push({
          x: +r.cx.toFixed(2), z: +r.cz.toFixed(2),
          sx: +r.sx.toFixed(2), sy: +r.sy.toFixed(2),
          geometry: o.isSprite ? 'Sprite' : (o.geometry && o.geometry.type) || 'Mesh',
          instanced: !!o.isInstancedMesh
        });
      });
      roadWeedState.scanned++;
      return roadWeedState.removed.length;
    }

    function cullCentralRoadInstances() {
      if (!C || !C.scene || !C.camera || !C.camera.matrixWorld) return roadWeedState.instanceRemoved;
      var V3 = C.camera.position.constructor;
      var M4 = C.camera.matrixWorld.constructor;
      var local = new M4();
      var kill = new M4();
      var pos = new V3();
      var zero = new V3(0, 0, 0);

      C.scene.updateMatrixWorld(true);
      C.scene.traverse(function (mesh) {
        if (!mesh.isInstancedMesh || !mesh.instanceMatrix || roadWeedCharacterBlocked(mesh)) return;
        if (!pineIsGreenFoliage(mesh)) return;
        var count = mesh.count || 0;
        if (!count || count > 20000) return;
        var removedHere = 0;

        for (var i = 0; i < count; i++) {
          mesh.getMatrixAt(i, local);
          var e = local.elements;
          var sx = Math.hypot(e[0], e[1], e[2]);
          var sy = Math.hypot(e[4], e[5], e[6]);
          var sz = Math.hypot(e[8], e[9], e[10]);
          if (sx < .001 && sy < .001 && sz < .001) continue;

          pos.set(e[12], e[13], e[14]).applyMatrix4(mesh.matrixWorld);
          if (!inCentralRoadCorridor(pos.x, pos.z, .35) || pos.y > 1.75) continue;

          kill.identity().scale(zero).setPosition(e[12], e[13], e[14]);
          mesh.setMatrixAt(i, kill);
          removedHere++;
        }

        if (removedHere) {
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.computeBoundingSphere) {
            try { mesh.computeBoundingSphere(); } catch (err) {}
          }
          roadWeedState.instanceRemoved += removedHere;
          roadWeedState.instanceBatches.push({
            name: mesh.name || mesh.geometry.type || 'InstancedMesh',
            count: removedHere
          });
        }
      });
      return roadWeedState.instanceRemoved;
    }

    function roadPickMaterialInfo(o) {
      var mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      return mats.slice(0, 2).map(function (m) {
        return {
          color: m.color ? '#' + m.color.getHexString() : '',
          map: !!m.map,
          opacity: m.opacity
        };
      });
    }

    function roadPickGroundPoint(clientX, clientY, V3) {
      var canvas = C.renderer && C.renderer.domElement;
      var rect = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
      var nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      var ny = -((clientY - rect.top) / rect.height) * 2 + 1;
      var camPos = C.camera.position;
      var far = new V3(nx, ny, .5).unproject(C.camera);
      var dir = far.sub(camPos).normalize();
      var yPlanes = [.35, .12, .72];
      for (var i = 0; i < yPlanes.length; i++) {
        var t = (yPlanes[i] - camPos.y) / dir.y;
        if (isFinite(t) && t > 0) {
          return { x: camPos.x + dir.x * t, z: camPos.z + dir.z * t, y: yPlanes[i] };
        }
      }
      var fallback = 10;
      return { x: camPos.x + dir.x * fallback, z: camPos.z + dir.z * fallback, y: camPos.y + dir.y * fallback };
    }

    function roadPlanarDistance(x, z, r) {
      var dx = Math.max(r.minX - x, 0, x - r.maxX);
      var dz = Math.max(r.minZ - z, 0, z - r.maxZ);
      return Math.hypot(dx, dz);
    }

    function killPickedRegular(o, r) {
      o.userData.__dhRoadPickRemoved = VERSION;
      o.visible = false;
      roadWeedState.removed.push({
        x: +r.cx.toFixed(2), z: +r.cz.toFixed(2),
        sx: +r.sx.toFixed(2), sy: +r.sy.toFixed(2),
        geometry: o.isSprite ? 'Sprite' : ((o.geometry && o.geometry.type) || o.type || 'Mesh'),
        instanced: false,
        pick: true
      });
      return {
        killed: true, mode: o.isSprite ? 'sprite' : 'mesh',
        type: o.isSprite ? 'Sprite' : ((o.geometry && o.geometry.type) || o.type || 'Mesh'),
        name: o.name || '', x: +r.cx.toFixed(2), z: +r.cz.toFixed(2),
        sx: +r.sx.toFixed(2), sy: +r.sy.toFixed(2), maxY: +r.maxY.toFixed(2),
        material: roadPickMaterialInfo(o)
      };
    }

    function killPickedInstance(o, instanceId, x, z) {
      var M4 = C.camera.matrixWorld.constructor;
      var m = new M4();
      var km = new M4();
      var zero = new (C.camera.position.constructor)(0, 0, 0);
      o.getMatrixAt(instanceId, m);
      var e = m.elements;
      km.identity().scale(zero).setPosition(e[12], e[13], e[14]);
      o.setMatrixAt(instanceId, km);
      o.instanceMatrix.needsUpdate = true;
      if (o.computeBoundingSphere) {
        try { o.computeBoundingSphere(); } catch (err) {}
      }
      roadWeedState.instanceRemoved++;
      return {
        killed: true, mode: 'instance', type: o.geometry ? o.geometry.type : 'InstancedMesh',
        name: o.name || '', instanceId: instanceId, x: +x.toFixed(2), z: +z.toFixed(2),
        material: roadPickMaterialInfo(o)
      };
    }

    function pickRoadWeedAt(clientX, clientY) {
      if (!C || !C.scene || !C.camera || !C.camera.position || !C.camera.matrixWorld) {
        var notReady = { killed: false, reason: 'not-ready' };
        roadWeedState.picks.unshift(notReady);
        return notReady;
      }
      var V3 = C.camera.position.constructor;
      var M4 = C.camera.matrixWorld.constructor;
      var ground = roadPickGroundPoint(clientX, clientY, V3);
      var best = null;
      var nearestLarge = null;
      var local = new M4();
      var pos = new V3();

      try { C.scene.updateMatrixWorld(true); } catch (e) {}
      C.scene.traverse(function (o) {
        if (!o.visible || (!o.isMesh && !o.isSprite) || roadWeedCharacterBlocked(o)) return;

        if (o.isInstancedMesh && o.instanceMatrix) {
          var n = Math.min(o.count || 0, 20000);
          for (var i = 0; i < n; i++) {
            o.getMatrixAt(i, local);
            var e = local.elements;
            var sx = Math.hypot(e[0], e[1], e[2]);
            var sy = Math.hypot(e[4], e[5], e[6]);
            var sz = Math.hypot(e[8], e[9], e[10]);
            if (sx < .001 && sy < .001 && sz < .001) continue;
            pos.set(e[12], e[13], e[14]).applyMatrix4(o.matrixWorld);
            if (pos.y > 1.8 || pos.y < -1) continue;
            var id = Math.hypot(pos.x - ground.x, pos.z - ground.z);
            if (id < 1.15) {
              var iscore = id + Math.max(sx, sz) * .08 + sy * .08;
              if (!best || iscore < best.score) {
                best = { kind: 'instance', score: iscore, object: o, instanceId: i, x: pos.x, z: pos.z, y: pos.y, sx: sx, sy: sy };
              }
            }
          }
          return;
        }

        var r = o.isSprite ? roadWeedSpriteBounds(o, V3) : meshWorldBounds(o, V3);
        if (!r) return;
        var d = roadPlanarDistance(ground.x, ground.z, r);
        var small = r.sx <= 2.3 && r.sz <= 2.3 && r.sy <= 1.45 && r.maxY <= 1.8;
        if (d < 1.25 && small) {
          var score = d + Math.max(r.sx, r.sz) * .10 + r.sy * .08;
          if (!best || score < best.score) {
            best = { kind: 'mesh', score: score, object: o, bounds: r };
          }
        } else if (d < 2.6 && (!nearestLarge || d < nearestLarge.distance)) {
          nearestLarge = {
            distance: d, x: +r.cx.toFixed(2), z: +r.cz.toFixed(2),
            sx: +r.sx.toFixed(2), sy: +r.sy.toFixed(2), maxY: +r.maxY.toFixed(2),
            type: o.isSprite ? 'Sprite' : ((o.geometry && o.geometry.type) || o.type || 'Mesh'),
            material: roadPickMaterialInfo(o)
          };
        }
      });

      var result;
      if (best && best.kind === 'instance') {
        result = killPickedInstance(best.object, best.instanceId, best.x, best.z);
      } else if (best && best.kind === 'mesh') {
        result = killPickedRegular(best.object, best.bounds);
      } else {
        result = {
          killed: false, reason: nearestLarge ? 'only-large-or-merged' : 'no-near-object',
          x: +ground.x.toFixed(2), z: +ground.z.toFixed(2),
          nearest: nearestLarge
        };
      }
      result.ground = { x: +ground.x.toFixed(2), z: +ground.z.toFixed(2) };
      roadWeedState.picks.unshift(result);
      roadWeedState.picks = roadWeedState.picks.slice(0, 8);
      return result;
    }

    function setRoadPickMode(on) {
      roadWeedState.pickMode = !!on;
      if (roadWeedState.pickMode && !roadWeedState.pickListenerInstalled) {
        roadWeedState.pickListenerInstalled = true;
        window.addEventListener('pointerdown', function (ev) {
          if (!roadWeedState.pickMode) return;
          if (ev.target && ev.target.closest && ev.target.closest('#dh-z23z-panel,[data-dh-ui]')) return;
          roadWeedState.pickMode = false;
          try {
            ev.preventDefault();
            ev.stopImmediatePropagation();
          } catch (e) {}
          var result = pickRoadWeedAt(ev.clientX, ev.clientY);
          try {
            var label = document.getElementById('dhRoadPickResult');
            if (label) {
              label.textContent = result.killed
                ? '已点删：' + result.type + ' (' + result.x + ',' + result.z + ')'
                : '未删除：' + (result.reason || 'unknown') + ' ' + (result.type || '');
            }
          } catch (e) {}
        }, true);
      }
      return roadWeedState.pickMode;
    }

    function addBroadClusterItems(cluster, items, quality) {
      var W = cluster.maxX - cluster.minX;
      var H = cluster.maxY - cluster.minY;
      var D = cluster.maxZ - cluster.minZ;
      if (W < 1.0 || H < .9 || D < 1.0) return 0;

      var rx = W * .54;
      var rz = D * .54;
      var ry = H * .47;
      var cy = (cluster.minY + cluster.maxY) * .5;
      var targetCount = Math.round((W * D * 5.4 + W * H * 4.8) * quality);
      var count = Math.max(38, Math.min(178, targetCount));
      var added = 0;

      for (var i = 0; i < count; i++) {
        var seedValue = cluster.seed + i * 37.19;
        var theta = pseudo(seedValue) * Math.PI * 2;
        var phi = Math.acos(2 * pseudo(seedValue + 2.1) - 1);
        var innerLayer = pseudo(seedValue + 4.4) < .28;
        var shell = innerLayer
          ? .30 + .48 * Math.pow(pseudo(seedValue + 6.8), 1 / 3)
          : .68 + .32 * Math.pow(pseudo(seedValue + 8.9), 1 / 3);
        var edgeDroop = Math.max(0, Math.sin(phi)) * H * .075 * shell;
        var lx = Math.sin(phi) * Math.cos(theta) * rx * shell;
        var ly = cy + Math.cos(phi) * ry * shell - edgeDroop;
        var lz = Math.sin(phi) * Math.sin(theta) * rz * shell;
        var cardW = W * (innerLayer ? .205 : .275) *
          (.84 + pseudo(seedValue + 11.2) * .34);
        var cardH = cardW * (.68 + pseudo(seedValue + 13.6) * .24);
        var colorRnd = pseudo(seedValue + 15.9);
        var variant = innerLayer
          ? Math.floor(colorRnd * 1.4)
          : Math.min(2, 1 + Math.floor(colorRnd * 2));

        items[variant].push({
          x: cluster.x + lx,
          y: ly,
          z: cluster.z + lz,
          w: cardW,
          h: cardH,
          phase: pseudo(seedValue + 18.2) * Math.PI * 2,
          sway: .014 + pseudo(seedValue + 21.7) * .010
        });
        added++;
      }
      return added;
    }

    function updateBroadBillboards(nowMs) {
      var cam = C.camera;
      if (!cam || !broadCardState.dummy) return;
      var t = (nowMs || performance.now()) * .001;
      var d = broadCardState.dummy;
      broadCardState.batches.forEach(function (batch) {
        var mesh = batch.mesh, items = batch.items;
        if (!mesh.visible) return;
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          d.position.set(it.x, it.y, it.z);
          d.lookAt(cam.position);
          d.rotateZ(Math.sin(t * .78 + it.phase) * it.sway);
          d.scale.set(it.w, it.h, 1);
          d.updateMatrix();
          mesh.setMatrixAt(i, d.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      });
    }

    function broadFrame(nowMs) {
      requestAnimationFrame(broadFrame);
      if (nowMs - broadCardState.lastFrame < cardFrameInterval()) return;
      broadCardState.lastFrame = nowMs;
      updateBroadBillboards(nowMs);
    }

    function flushBroadItems(items, kind) {
      if (!heroCardAssets) return false;
      if (!broadCardState.dummy) broadCardState.dummy = new T.Group();
      var isShrub = kind === 'shrub';
      var geo = heroCardAssets.cardGeo;
      heroCardAssets.leafMats.forEach(function (material, bucket) {
        var list = items[bucket];
        if (!list || !list.length) return;
        var renderMaterial = isShrub ? material : getWinterLeafMaterial(material);
        var mesh = new WildInstancedMesh(geo, renderMaterial, list.length);
        mesh.name = (isShrub ? 'dh-z46-shrub-card-' : 'dh-z23z10-broad-card-') +
          bucket + '-' + broadCardState.batches.length;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.userData.__dhEntranceGardenNew = VERSION;
        mesh.userData.__dhHeroTree = VERSION;
        mesh.userData.__dhBroadAll = VERSION;
        if (isShrub) {
          mesh.userData.__dhWinterShrub = VERSION;
          winterShrubCardMeshes.push(mesh);
        } else {
          mesh.userData.__dhWinterLeaf = VERSION;
          winterLeafMeshes.push(mesh);
        }
        mesh.raycast = function () {};

        for (var i = 0; i < list.length; i++) {
          var it = list[i], d = broadCardState.dummy;
          d.position.set(it.x, it.y, it.z);
          if (C.camera) d.lookAt(C.camera.position);
          d.scale.set(it.w, it.h, 1);
          d.updateMatrix();
          mesh.setMatrixAt(i, d.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        root.add(mesh);
        treeMeshes.push(mesh);
        broadCardState.batches.push({ mesh: mesh, items: list });
      });

      if (!broadCardState.rafStarted && broadCardState.batches.length) {
        broadCardState.rafStarted = true;
        requestAnimationFrame(broadFrame);
      }
      return true;
    }

    function upgradeBroadleafTrees(options) {
      if (!root || !WildInstancedMesh || !T.PlaneGeometry) return;
      if (!C || !C.scene || !heroCardAssets) return;
      options = options || {};

      var quality = vegetationQuality.broadCards == null ? .70 : vegetationQuality.broadCards;
      var trunks = collectTreeTrunks();
      var clusters = collectBroadClusters(trunks);
      var shrubClusters = options.shrubs ? collectShrubClusters() : [];
      if (!clusters.length && !shrubClusters.length) return;

      var treeItems = [[], [], []];
      var shrubItems = [[], [], []];
      clusters.forEach(function (cluster) {
        var added = addBroadClusterItems(cluster, treeItems, quality);
        if (!added) return;

        cluster.meshes.forEach(function (o) {
          o.userData.__dhBroadReplaced = VERSION;
          o.visible = false;
          broadCardState.hiddenCrowns++;
        });

        broadCardState.trees.push({
          x: +cluster.x.toFixed(2),
          z: +cluster.z.toFixed(2),
          minY: +cluster.minY.toFixed(2),
          maxY: +cluster.maxY.toFixed(2),
          width: +Math.max(cluster.maxX - cluster.minX, cluster.maxZ - cluster.minZ).toFixed(2),
          cards: added
        });
        broadCardState.cards += added;
      });

      shrubClusters.forEach(function (cluster) {
        var added = addShrubClusterItems(cluster, shrubItems, quality);
        if (!added) return;

        cluster.meshes.forEach(function (o) {
          o.userData.__dhShrubReplaced = VERSION;
          o.visible = false;
          broadCardState.hiddenShrubs++;
        });

        var shrubWidth = +Math.max(cluster.maxX - cluster.minX, cluster.maxZ - cluster.minZ).toFixed(2);
        broadCardState.shrubs.push({
          x: +cluster.x.toFixed(2),
          z: +cluster.z.toFixed(2),
          width: shrubWidth,
          cards: added
        });
        if (!cluster.__dhShrubSnowMoundAdded) {
          cluster.__dhShrubSnowMoundAdded = true;
          addShrubSnowMound(cluster.x, cluster.z, {
            y: Math.max(.34, shrubWidth * .20),
            rx: shrubWidth * .56,
            ry: Math.max(.30, shrubWidth * .20),
            rz: shrubWidth * .46
          });
        }
        broadCardState.shrubCards += added;
        broadCardState.cards += added;
      });

      flushBroadItems(treeItems, 'tree');
      flushBroadItems(shrubItems, 'shrub');
    }

    function upgradeAllLowPolyTrees(options) {
      options = options || {};
      // z27：手机端保留原始低模树，不替换成数千张透明叶卡；?dhveg=full 或 API force 可恢复。
      if (vegetationQuality.skipTreeCards && !options.force) return;
      upgradeAllPines();
      upgradeBroadleafTrees(options);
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
      add(potSoilGeo, M.soil, x, .392, z);
      queuePotWildflowers(x, z, 7300 + (s > 0 ? 1000 : 0) + Math.round(z * 13));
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
      // z35：39.2,51.4 的内侧柳树已移除，树池一并去掉。

      // z23z6：过道树阵树池与 HERO_TREES 坐标一一对应。
      [
        [-13.5, 37.2, 1.20], [13.7, 37.8, 1.22],
        [-13.8, 45.0, 1.16], [13.4, 45.6, 1.24],
        [-13.3, 52.4, 1.22], [13.9, 52.8, 1.18]
      ].forEach(function (p) {
        if (Math.sign(p[0]) === s) treePit(p[0], p[1], p[2]);
      });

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
      for (var roadGrassIndex = grassItems.length - 1; roadGrassIndex >= 0; roadGrassIndex--) {
        if (inCentralRoadCorridor(grassItems[roadGrassIndex].x, grassItems[roadGrassIndex].z)) {
          grassItems.splice(roadGrassIndex, 1);
        }
      }
      buildGrassCover();
    } catch (e) {
      window.__dhEntranceGardenErrors.push('grass: ' + String(e && e.stack || e));
    }

    // z35：10 号草坪内侧原场景方片阔叶树 (23.1,49.3)。在卡片替换和静态合并前
    // 隐藏同一棵树的树干/树冠，并复用既有“已移除树”标记避免再次生成叶卡。
    function hideRemovedLawn10Tree() {
      var target = { x: 23.1, z: 49.3, r: 2.25 };
      var V3 = C.camera.position.constructor;
      scene.updateMatrixWorld(true);
      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh) return;
        var ud = o.userData || {};
        if (ud.__dhEntranceGardenNew || ud.__dhGateLawnRemoved) return;
        var gt = o.geometry && o.geometry.type || '';
        if (!/CylinderGeometry|SphereGeometry|IcosahedronGeometry|DodecahedronGeometry|OctahedronGeometry|ConeGeometry/.test(gt)) return;
        var p = new V3();
        o.getWorldPosition(p);
        if (p.y > 9.5 || Math.hypot(p.x - target.x, p.z - target.z) > target.r) return;
        o.visible = false;
        ud.__dhGateLawnRemoved = VERSION;
        ud.__dhWingPineHidden = VERSION;
      });
    }
    hideRemovedLawn10Tree();

    try {
      buildInstancedTrees();
      buildHeroTrees();
    } catch (e) {
      window.__dhEntranceGardenErrors.push('trees: ' + String(e && e.stack || e));
    }

    [0, 180, 700, 1500, 3200, 7000, 12000, 20000, 26000].forEach(function (delay) {
      setTimeout(function () {
        try {
          hideRemovedLawn10Tree();
          removeCentralRoadWeeds();
          // 灌木要等旧花园隐藏定时器跑完，避免把 z23r2 已移除的中心绿篱重新补成叶卡。
          upgradeAllLowPolyTrees({ shrubs: delay >= 700 });
          // z15：灌木/野花/草被是 InstancedMesh，普通 Mesh 隐藏无法去掉单个实例。
          cullCentralRoadInstances();
          purgeToiletTreeShadows();
        } catch (e) {
          window.__dhEntranceGardenErrors.push('all-trees: ' + String(e && e.stack || e));
        }
      }, delay);
    });

    // z39：scene-optimize 在约 24s 后静态合批，之后再清一轮残留树影。
    [28000, 32000, 40000].forEach(function (delay) {
      setTimeout(function () {
        try { purgeToiletTreeShadows(); } catch (e) {
          window.__dhEntranceGardenErrors.push('toilet-shadow: ' + String(e && e.stack || e));
        }
      }, delay);
    });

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
      upgradePines: function () { return upgradeAllLowPolyTrees({ shrubs: true, force: true }); },
      purgeToiletTreeShadows: function () { return purgeToiletTreeShadows(); },
      get toiletShadowPurged() { return toiletShadowPurged; },
      upgradeAllTrees: function () { return upgradeAllLowPolyTrees({ shrubs: true, force: true }); },
      upgradeBroadleafTrees: function () { return upgradeBroadleafTrees({ shrubs: true }); },
      upgradeShrubCards: function () { return upgradeBroadleafTrees({ shrubs: true }); },
      removeRoadWeeds: function () {
        var meshCount = removeCentralRoadWeeds();
        var instanceCount = cullCentralRoadInstances();
        return { meshes: meshCount, instances: instanceCount };
      },
      cullRoadInstances: cullCentralRoadInstances,
      pickRoadWeedAt: pickRoadWeedAt,
      setRoadPickMode: setRoadPickMode,
      pineSample: { mode: 'all-lowpoly-z24' },
      vegetation: {
        quality: vegetationQuality.label,
        skipTreeCards: !!vegetationQuality.skipTreeCards,
        animateTreeCards: vegetationQuality.animateTreeCards !== false,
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
        configuredCardTrees: CONFIGURED_CARD_TREES.length,
        configuredLeafCards: treeInstanceStats.configuredLeafCards || 0,
        configuredCenters: CONFIGURED_CARD_TREES,
        get pineNeedleCards() { return pineSampleState.cards; },
        get pineTrees() { return pineSampleState.trees.length; },
        pineCenters: pineSampleState.trees,
        pineSampleCards: pineSampleState.cards,
        pineSampleHiddenCones: pineSampleState.hiddenCones,
        get broadTrees() { return broadCardState.trees.length; },
        get broadLeafCards() { return broadCardState.cards; },
        broadCenters: broadCardState.trees,
        broadHiddenCrowns: broadCardState.hiddenCrowns,
        get shrubCount() { return broadCardState.shrubs.length; },
        get shrubCards() { return broadCardState.shrubCards; },
        shrubCenters: broadCardState.shrubs,
        hiddenShrubCrowns: broadCardState.hiddenShrubs,
        get shrubScanDebug() { return broadCardState.lastShrubScan; },
        get roadWeedsRemoved() { return roadWeedState.removed.length; },
        get roadWeedInstancesRemoved() { return roadWeedState.instanceRemoved; },
        roadWeedInstanceBatches: roadWeedState.instanceBatches,
        roadWeedPicks: roadWeedState.picks,
        roadWeedPickMode: roadWeedState.pickMode,
        roadWeeds: roadWeedState.removed,
        roadWeedCandidates: roadWeedState.lastCandidates,
        treeColliders: treeColliders,
        sideMeadows: SIDE_MEADOWS.length,
        rearWestMeadow: 1,
        frontWingClearance: FRONT_WING_EDGE,
        windMode: 'coherent-patch-field',
        windFps: vegetationQuality.windFps,
        lighting: 'standard-bright-emissive-receive-shadow',
        groundSnowMaterialFade: true,
        groundMeshes: gardenGroundMeshes.length,
        winterLeafBatches: winterLeafMeshes.length,
        pineSnowBatches: pineSnowMeshes.length,
        winterShrubCardBatches: winterShrubCardMeshes.length,
        shrubSnowMounds: shrubSnowItems.length,
        shrubSnowMeshReady: !!shrubSnowMesh,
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
