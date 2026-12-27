/* ===== 校门前广场：融合草坪 + 复层花境 =====
 * 1) 把原有椭圆花坛的米色“圈边”统一染成草色，消除一个个孤立白圈；
 * 2) 自然曲线主草坪 + 加宽连接绿带，同色微高差搭接，视觉融为一体；
 * 3) 簇状花团 / 花缘 / 灌木 / 色叶乔木形成高中低层次，软化草坪边缘。
 * 所有坐标为世界坐标；仅依赖 window.__campus，运行时反查 Three 构造器。
 */
(function () {
  'use strict';
  if (window.__dhFrontGreen) return;
  window.__dhFrontGreen = 1;

  var LAYOUT = {
    sides: [-1, 1],
    lawnY: 0.0615,          // 略高于原草盘(.06)与圈边(.04)，低于楼前花坛图案(.075)
    plantY: 0.066,
    // 右半主草坪轮廓 [x,z]，左半镜像
    rightOutline: [
      [15, 40],
      [18, 37.6], [25, 37.0], [31, 38.2], [35, 40.8],
      [42, 42.4], [51, 42.6], [57, 41.2],
      [62, 39.0], [70, 38.4], [77, 39.6], [81.5, 42.2],
      [83.5, 48], [82.5, 56], [79.5, 60.6],
      [73, 62.8], [64, 62.3], [54, 63.1], [44, 62.5], [34, 63.1], [25, 62.5], [18.5, 62.2],
      [15, 58.5], [14.4, 50]
    ],
    // 连接绿带骨架（右半）：南圆坛—大椭圆—南草坪；楼前两圆；外侧南北椭圆
    links: [
      { w: 14, path: [[22, 33], [35, 38], [51, 39], [65, 35], [72, 30]] },
      { w: 9, path: [[21, -3], [20, 6], [22, 15], [21, 22]] },
      { w: 10, path: [[71, -29], [72, -16], [72, -4], [72, 12]] }
    ],
    // 需要去掉米色圈边的原有椭圆花坛中心
    mergeRings: [
      [-21, 24], [21, 24], [-21, -4], [21, -4],
      [-72, 16], [72, 18], [-70, -34], [72, -30]
    ],
    // 楼前带红色图案的装饰花坛：内部不种高植物，只沿外圈做矮花缘
    decorBeds: [
      { x: 21, z: 24, rx: 10.2, rz: 12.2 },
      { x: 21, z: -4, rx: 9.2, rz: 7.2 }
    ],
    outerBed: { x: 72, z: 17, rx: 13.2, rz: 21.5 }
  };

  var C = null, G = {}, Std = null, root = null;
  var sphereGeo = null;
  var matCache = {};
  var lawnMat = null, patchMats = [];
  var grassHex = 0x5aa044;
  var colliders = [];
  var count = 0;
  var fusedRings = 0;

  function ensureCampus() {
    if (C && G.Sphere && G.Mesh && G.Group && Std && G.Shape && G.ShapeGeometry && G.CircleGeometry) return true;
    C = window.__campus;
    if (!C || !C.scene) { C = null; return false; }
    try {
      C.scene.traverse(function (o) {
        if (o.isGroup && !G.Group) G.Group = o.constructor;
        if (o.isMesh) {
          var gt = o.geometry && o.geometry.type;
          if (gt && !G[gt]) G[gt] = o.geometry.constructor;
          if (!G.Mesh) G.Mesh = o.constructor;
          var m = Array.isArray(o.material) ? o.material[0] : o.material;
          if (!Std && m && (m.isMeshStandardMaterial || m.type === 'MeshStandardMaterial')) Std = m.constructor;
          if (!G.Shape && o.geometry && o.geometry.parameters && o.geometry.parameters.shapes) {
            var sh = o.geometry.parameters.shapes;
            sh = Array.isArray(sh) ? sh[0] : sh;
            if (sh && sh.constructor) G.Shape = sh.constructor;
          }
        }
      });
    } catch (e) {}
    G.Sphere = G.Sphere || G.SphereGeometry;
    G.Circle = G.Circle || G.CircleGeometry;
    G.Cylinder = G.Cylinder || G.CylinderGeometry;
    return !!(G.Sphere && G.Circle && G.Mesh && G.Group && Std && G.Shape && G.ShapeGeometry);
  }

  function material(color) {
    var key = String(color);
    if (!matCache[key]) matCache[key] = new Std({ color: color, roughness: .95, metalness: 0 });
    return matCache[key];
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rnd = mulberry32(20261220);
  function rr(a, b) { return a + (b - a) * rnd(); }
  function ri(a, b) { return Math.floor(rr(a, b + 1)); }
  function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }

  // 读取原草坪颜色，并把目标椭圆的米色圈边染成同色（克隆材质，不影响其他物体）
  function fuseExistingLawns() {
    var centers = LAYOUT.mergeRings.map(function (p) { return { x: p[0], z: p[1] }; });
    var grassColorObj = null;
    var borders = [];
    // 第一遍：读真实草色，收集米色圈边
    C.scene.traverse(function (o) {
      if (!o.isMesh || !o.geometry || o.geometry.type !== 'CircleGeometry') return;
      if (Math.abs(o.rotation.x + Math.PI / 2) > .05) return;
      var near = false;
      for (var i = 0; i < centers.length; i++) {
        if (Math.hypot(o.position.x - centers[i].x, o.position.z - centers[i].z) < 2.5) { near = true; break; }
      }
      if (!near) return;
      var y = o.position.y;
      var mat = Array.isArray(o.material) ? o.material[0] : o.material;
      if (y > .05 && y < .07 && mat && mat.color) {
        grassHex = mat.color.getHex();
        grassColorObj = mat.color.clone();
      }
      if (y > .03 && y < .052 && mat && mat.color) borders.push(o);
    });
    // 第二遍：统一染成草色（克隆材质，不影响其他物体）
    borders.forEach(function (o) {
      var mat = Array.isArray(o.material) ? o.material[0] : o.material;
      var cloned = mat.clone();
      cloned.color.setHex(grassHex);
      o.material = cloned;
      fusedRings++;
    });
    if (grassColorObj) {
      var light = grassColorObj.clone(); light.offsetHSL(0, -.04, .055);
      var dark = grassColorObj.clone(); dark.offsetHSL(0, .03, -.06);
      patchMats = [
        new Std({ color: light.getHex(), roughness: 1 }),
        new Std({ color: dark.getHex(), roughness: 1 })
      ];
    }
    lawnMat = new Std({ color: grassHex, roughness: 1, metalness: 0, side: 2 });
  }

  function addMesh(geo, mat, x, y, z, sx, sy, sz, shadow) {
    var m = new G.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (sx || sy || sz) m.scale.set(sx || 1, sy || 1, sz || 1);
    m.castShadow = !!shadow;
    m.receiveShadow = true;
    root.add(m);
    count++;
    return m;
  }

  function dist(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function expandPoints(pts, cx, cz, d) {
    return pts.map(function (p) {
      var dx = p.x - cx, dz = p.z - cz, len = Math.hypot(dx, dz) || 1;
      return { x: p.x + dx / len * d, z: p.z + dz / len * d };
    });
  }

  function roundedShape(pts, radius) {
    var shape = new G.Shape();
    var n = pts.length;
    for (var i = 0; i < n; i++) {
      var p = pts[i], prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
      var dP = dist(p.x, p.z, prev.x, prev.z), dN = dist(p.x, p.z, next.x, next.z);
      var r = Math.min(radius, dP / 2, dN / 2);
      var ax = lerp(p.x, prev.x, r / dP), az = lerp(p.z, prev.z, r / dP);
      var bx = lerp(p.x, next.x, r / dN), bz = lerp(p.z, next.z, r / dN);
      if (i === 0) shape.moveTo(ax, -az); else shape.lineTo(ax, -az);
      shape.quadraticCurveTo(p.x, -p.z, bx, -bz);
    }
    shape.closePath();
    return shape;
  }

  function addShape(pts, radius, mat, y) {
    var geo = new G.ShapeGeometry(roundedShape(pts, radius), 20);
    return addMesh(geo, mat, 0, y, 0, 1, 1, 1, false);
  }

  function ribbonOutline(path, width) {
    var half = width / 2, left = [], right = [];
    for (var i = 0; i < path.length; i++) {
      var p = path[i], pv = path[i - 1] || p, nx = path[i + 1] || p;
      var tx = nx.x - pv.x, tz = nx.z - pv.z, len = Math.hypot(tx, tz);
      if (len < 1e-6) { tx = 1; tz = 0; len = 1; }
      tx /= len; tz /= len;
      var ox = -tz * half, oz = tx * half;
      left.push({ x: p.x + ox, z: p.z + oz });
      right.push({ x: p.x - ox, z: p.z - oz });
    }
    return left.concat(right.reverse());
  }

  // 沿折线按间距采样，返回位置与单位法线
  function samplePath(path, spacing) {
    var out = [];
    for (var i = 0; i < path.length - 1; i++) {
      var a = path[i], b = path[i + 1];
      var len = dist(a.x, a.z, b.x, b.z);
      var tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
      for (var d = 0; d < len; d += spacing) {
        var t = d / len;
        out.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), nx: -tz, nz: tx });
      }
    }
    return out;
  }

  function buildLawnBase() {
    var li = 0;
    LAYOUT.sides.forEach(function (s) {
      var main = LAYOUT.rightOutline.map(function (p) { return { x: s * p[0], z: p[1] }; });
      addShape(main, 2.6, lawnMat, LAYOUT.lawnY);
      LAYOUT.links.forEach(function (link) {
        var path = link.path.map(function (p) { return { x: s * p[0], z: p[1] }; });
        addShape(ribbonOutline(path, link.w), link.w / 2, lawnMat, LAYOUT.lawnY + .0008 * (li++ + 1));
      });

      // 大块柔和草色变化（修剪/地被层次），无描边
      var patches = [
        [s * 30, 52, 12, 7, 0], [s * 60, 54, 15, 8, 1],
        [s * 48, 37, 13, 5, 1], [s * 72, 17, 11, 18, 0]
      ];
      patches.forEach(function (q) {
        if (!patchMats[q[4]]) return;
        var geo = G.Circle ? new G.Circle(1, 40) : sphereGeo;
        var m = addMesh(geo, patchMats[q[4]], q[0], LAYOUT.lawnY + .006, q[1], q[2], q[3], 1, false);
        m.rotation.x = -Math.PI / 2;
      });
    });
  }

  // ---------- 植物 ----------
  var FLOWERS = [0xf2a0b4, 0xe06a86, 0xf6d77a, 0xf8f1de, 0xb39ae0, 0x93a0e6, 0xf0b26b, 0xd9577c];
  var GREENS = [0x356b3f, 0x437c46, 0x56914a, 0x6fa857, 0x7fae52];
  var FOLIAGE = [0xb5524a, 0xcf8a3e, 0xd8b24a, 0x8a5a9e];
  var TRUNK = 0x6e4527;

  function inDecor(x, z, pad) {
    for (var s = -1; s <= 1; s += 2) {
      for (var i = 0; i < LAYOUT.decorBeds.length; i++) {
        var b = LAYOUT.decorBeds[i];
        var rx = b.rx + pad, rz = b.rz + pad;
        var dx = (x - s * b.x) / rx, dz = (z - b.z) / rz;
        if (dx * dx + dz * dz < 1) return true;
      }
    }
    return false;
  }

  function shrub(x, z, r, color) {
    var sy = r * .66;
    addMesh(sphereGeo, material(color || pick(GREENS)), x, LAYOUT.plantY + sy * .9, z, r, sy, r, true);
  }

  function flower(x, z, r, color) {
    addMesh(sphereGeo, material(color), x, LAYOUT.plantY + r * .85, z, r, r * .8, r, true);
  }

  function grassTuft(x, z, r) {
    addMesh(sphereGeo, material(pick([0x6fa857, 0x87b35a, 0x5d9448])),
      x, LAYOUT.plantY + r * .55, z, r * .5, r * 1.1, r * .5, true);
  }

  function tree(x, z, kind) {
    var h = rr(1.25, 1.55), tr = rr(.1, .14);
    addMesh(new G.Cylinder(1, 1, 1, 7), material(TRUNK), x, LAYOUT.plantY + h / 2, z, tr, h, tr, true);
    var crown = kind === 'foliage' ? pick(FOLIAGE) : pick([0x356b3f, 0x437c46, 0x56914a]);
    var r1 = rr(.85, 1.15), y0 = LAYOUT.plantY;
    addMesh(sphereGeo, material(crown), x, y0 + h + r1 * .75, z, r1, r1 * .9, r1, true);
    addMesh(sphereGeo, material(crown), x + r1 * .55, y0 + h + r1 * .55, z + .15, r1 * .62, r1 * .56, r1 * .62, true);
    addMesh(sphereGeo, material(crown), x - r1 * .5, y0 + h + r1 * .6, z - .12, r1 * .58, r1 * .54, r1 * .58, true);
    colliders.push({ x: x, z: z, r: .42 });
  }

  // 一簇同色系花团，夹杂灌木与草，形成团块层次
  function cluster(cx, cz, n, spread) {
    var palette = [pick(FLOWERS), pick(FLOWERS), pick(FLOWERS)];
    for (var i = 0; i < n; i++) {
      var a = rnd() * Math.PI * 2, rad = Math.sqrt(rnd()) * spread;
      var x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      if (inDecor(x, z, -.5)) continue;
      var roll = rnd();
      if (roll < .16) shrub(x, z, rr(.26, .5), rnd() < .3 ? pick(FOLIAGE) : pick(GREENS));
      else if (roll < .28) grassTuft(x, z, rr(.16, .28));
      else flower(x, z, rr(.1, .22), pick(palette));
    }
  }

  function buildPlanting() {
    // 1) 南片大草坪：错落花簇
    LAYOUT.sides.forEach(function (s) {
      var centers = [
        [22, 58], [34, 50], [46, 59], [58, 51], [70, 58], [74, 45], [28, 44]
      ];
      centers.forEach(function (c, i) {
        cluster(s * c[0] + rr(-1.2, 1.2), c[1] + rr(-1.2, 1.2), ri(10, 16), rr(1.4, 2.4));
      });

      // 2) 连接带两侧花缘
      LAYOUT.links.forEach(function (link) {
        var path = link.path.map(function (p) { return { x: s * p[0], z: p[1] }; });
        var pts = samplePath(path, 1.9);
        pts.forEach(function (q) {
          [-1, 1].forEach(function (side) {
            if (rnd() > .62) return;
            var off = link.w / 2 - rr(.15, .7);
            var x = q.x + q.nx * off * side + rr(-.3, .3);
            var z = q.z + q.nz * off * side + rr(-.3, .3);
            if (Math.abs(x) < 14.6 || inDecor(x, z, -.8)) return;
            if (rnd() < .22) shrub(x, z, rr(.24, .42), pick(GREENS));
            else flower(x, z, rr(.1, .2), pick(FLOWERS));
          });
        });
      });

      // 3) 外侧大椭圆内缘断续花境
      var ob = LAYOUT.outerBed;
      for (var a = 0; a < Math.PI * 2; a += .16) {
        if (rnd() > .6) continue;
        var x = s * ob.x + Math.cos(a) * (ob.rx - rr(.5, 1.1));
        var z = ob.z + Math.sin(a) * (ob.rz - rr(.5, 1.1));
        if (rnd() < .25) shrub(x, z, rr(.26, .44), pick(GREENS));
        else flower(x, z, rr(.1, .2), pick(FLOWERS));
      }

      // 4) 楼前装饰花坛外圈矮花缘（不挡内部图案）
      LAYOUT.decorBeds.forEach(function (b) {
        for (var t = 0; t < Math.PI * 2; t += .14) {
          if (rnd() > .72) continue;
          var fx = s * b.x + Math.cos(t) * (b.rx + rr(.1, .5));
          var fz = b.z + Math.sin(t) * (b.rz + rr(.1, .5));
          flower(fx, fz, rr(.09, .16), pick([0xf8f1de, 0xf6d77a, 0xf2a0b4, 0xb39ae0]));
        }
      });

      // 5) 少量乔木点景
      tree(s * 18.5, 60.5, 'foliage');
      tree(s * 33, 47.5, 'green');
      tree(s * 78, 33, rnd() < .5 ? 'foliage' : 'green');
    });
  }

  var last = 0;
  function frame() {
    requestAnimationFrame(frame);
    try {
      if (!document.body.classList.contains('walking') || !document.pointerLockElement) return;
      var cam = C.camera.position;
      if (Math.abs(cam.y - 1.65) > .7) return;
      for (var i = 0; i < colliders.length; i++) {
        var c = colliders[i];
        var dx = cam.x - c.x, dz = cam.z - c.z, d = Math.hypot(dx, dz), md = c.r + .35;
        if (d < md && d > 1e-4) {
          cam.x = c.x + dx / d * md;
          cam.z = c.z + dz / d * md;
        }
      }
    } catch (e) {}
  }

  function build() {
    root = new G.Group();
    root.name = 'dh-front-green';
    C.scene.add(root);
    sphereGeo = new G.Sphere(1, 9, 7);
    fuseExistingLawns();
    buildLawnBase();
    buildPlanting();
    window.__dhFrontGreen = {
      built: true, count: count, fusedRings: fusedRings,
      grass: '#' + grassHex.toString(16), colliders: colliders.length
    };
    console.info('[front-greenery] 融合绿化完成', window.__dhFrontGreen);
    requestAnimationFrame(frame);
  }

  var tries = 0;
  function start() {
    if (window.__dhFrontGreen && window.__dhFrontGreen.built) return true;
    if (!ensureCampus()) { if (++tries > 150) console.warn('[front-greenery] 等待场景超时'); return false; }
    try { build(); return true; }
    catch (e) {
      console.error('[front-greenery] 构建失败', e);
      window.__dhFrontGreen = { built: false, error: String((e && e.message) || e) };
      return true;
    }
  }
  if (!start()) {
    var timer = setInterval(function () { if (start()) clearInterval(timer); }, 200);
  }
})();
