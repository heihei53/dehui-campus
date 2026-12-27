/* ===== 雨天积水 + 鱼塘涟漪 rain-water.js =====
 * 纯增量视觉补丁，不改动压缩主 bundle：
 *  - 在操场 / 大门中轴等开阔铺装加扁平积水潭，随 weather.wet 淡入；
 *  - 雨滴落在水潭与菜园鱼塘时生成扩散涟漪；
 *  - 校园五位固定人物在雨天撑伞：跑步入口老师、篮球老师、扇子舞老师、
 *    菜园老师、照相馆摄影师；雪天/晴天收伞，雪盖覆盖时也不撑伞。
 *  - 仅在雨天(wet)出现，雪天/晴天无新增效果；雪天鱼塘被雪盖覆盖时不生成。
 * 依赖：window.__campus.scene / weather、window.__dhPondStatus（可选）、
 *       window.__dhRunNpcObj 与各 NPC 的 Three 对象名。
 * Three 未暴露全局，构造器从现有场景 mesh 借用（与 bball-entry 同一做法）。
 */
(function () {
  'use strict';
  if (window.__dhRainWater) return;

  // 鱼塘椭圆南北拉伸系数（与内联 garden-pond 的 KZ 一致）
  var POND_KZ = 1.52;
  var POND_Y = 0.29; // 菜园 GROUND(.06)+水面顶(.28) 略上，避免 z-fight
  var GROUND_Y = 0.045;

  // 积水潭选点：操场跑道内外开阔处 + 大门中轴南段。rx/rz 为椭圆半轴(米)。
  var PUDDLES = [
    { x: -8, z: -58, rx: 2.7, rz: 1.6, rot: 0.2 },
    { x: -22, z: -64, rx: 2.2, rz: 1.35, rot: -0.5 },
    { x: 6, z: -66, rx: 2.9, rz: 1.7, rot: 0.8 },
    { x: -28, z: -76, rx: 2.0, rz: 1.25, rot: 0.1 },
    { x: -14, z: -84, rx: 3.1, rz: 1.85, rot: -0.3 },
    { x: 4, z: -88, rx: 2.4, rz: 1.5, rot: 0.6 },
    { x: -24, z: -92, rx: 2.2, rz: 1.4, rot: -0.7 },
    { x: 10, z: -78, rx: 1.8, rz: 1.15, rot: 0.3 },
    { x: -2, z: -100, rx: 2.6, rz: 1.6, rot: -0.15 },
    { x: -32, z: -66, rx: 1.9, rz: 1.2, rot: 0.9 },
    { x: 0, z: 58, rx: 3.3, rz: 1.8, rot: 0 },
    { x: 0, z: 47, rx: 2.5, rz: 1.5, rot: 0 }
  ];

  var RING_POOL = 80;
  var scene = null, MeshC = null, CircleGeoC = null, RingGeoC = null, StdMatC = null;
  var SphereGeoC = null, CylGeoC = null, GroupC = null, CanvasTexC = null;
  var puddleMeshes = [];
  var rings = [];
  var groundTimer = 0.2, pondTimer = 0.4;
  var lastTs = 0;
  var wetSmooth = 0;

  // 五位校园人物的抬臂撑伞参数。sx/sy 是肩膀，gx/gy/gz 是抬起来的握伞手；
  // side=1 用角色右侧，-1 用左侧，优先避开篮球、相机和扇子等手持道具。
  var UMBRELLA_TARGETS = [
    { key: 'run', runNpc: true, side: 1, sx: 0.34, sy: 1.34, gx: 0.29, gy: 1.57, gz: 0.08, scale: 1.00, color: 0xe2703a },
    { key: 'bball', name: 'dh-bball-coach', side: 1, sx: 0.38, sy: 1.38, gx: 0.32, gy: 1.60, gz: 0.08, scale: 0.98, color: 0x3f7fd6 },
    { key: 'fan', name: 'dh-fan-stage-teacher', side: -1, sx: -0.35, sy: 1.30, gx: -0.29, gy: 1.52, gz: 0.07, scale: 0.96, color: 0xe65a6a },
    { key: 'farm', name: 'dh-farm-teacher', side: 1, sx: 0.25, sy: 1.04, gx: 0.21, gy: 1.27, gz: 0.07, scale: 0.82, color: 0x4caf72 },
    { key: 'photo', name: 'dh-photo-npc', side: -1, sx: -0.40, sy: 1.34, gx: -0.32, gy: 1.56, gz: 0.10, scale: 0.96, color: 0x9b6be8 }
  ];
  var umbrellaStates = [];

  function rand(a, b) { return a + Math.random() * (b - a); }

  function borrowConstructors() {
    var C = window.__campus;
    if (!C || !C.scene) return false;
    scene = C.scene;
    try {
      scene.traverse(function (o) {
        if (!o) return;
        if (!GroupC && o.isObject3D && o.type === 'Group') GroupC = o.constructor;
        if (!o.isMesh) return;
        if (!MeshC) MeshC = o.constructor;
        var gt = o.geometry && o.geometry.type;
        if (!CircleGeoC && gt === 'CircleGeometry') CircleGeoC = o.geometry.constructor;
        if (!RingGeoC && gt === 'RingGeometry') RingGeoC = o.geometry.constructor;
        if (!SphereGeoC && gt === 'SphereGeometry') SphereGeoC = o.geometry.constructor;
        if (!CylGeoC && gt === 'CylinderGeometry') CylGeoC = o.geometry.constructor;
        var mat0 = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!StdMatC && mat0 && mat0.constructor) StdMatC = mat0.constructor;
        if (!CanvasTexC && mat0 && mat0.map && mat0.map.constructor) CanvasTexC = mat0.map.constructor;
      });
      if (!CanvasTexC && C.scene.background && C.scene.background.isTexture) {
        CanvasTexC = C.scene.background.constructor;
      }
    } catch (e) { return false; }
    return !!(MeshC && CircleGeoC && RingGeoC && StdMatC);
  }

  function hexStyle(hex) {
    return '#' + ('000000' + Number(hex || 0).toString(16)).slice(-6);
  }

  function shadeHex(hex, amt) {
    var r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    function ch(v) {
      v = Math.max(0, Math.min(255, Math.round(v + amt)));
      return ('0' + v.toString(16)).slice(-2);
    }
    return '#' + ch(r) + ch(g) + ch(b);
  }

  function drawUmbrellaStar(ctx, x, y, r, fill, stroke) {
    ctx.save();
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5;
      var rr = i % 2 === 0 ? r : r * 0.45;
      var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = 5;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 程序绘制八瓣伞面：深浅伞瓣、包边、圆点和小星星贴纸，避免纯色半球像锅盖。
  function makeUmbrellaTexture(color) {
    if (!CanvasTexC || typeof document === 'undefined') return null;
    var cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    var ctx = cv.getContext('2d');
    var panels = 8, w = cv.width / panels;
    for (var i = 0; i < panels; i++) {
      var grad = ctx.createLinearGradient(i * w, 0, (i + 1) * w, 512);
      grad.addColorStop(0, shadeHex(color, i % 2 ? -10 : 24));
      grad.addColorStop(0.62, hexStyle(color));
      grad.addColorStop(1, shadeHex(color, i % 2 ? -28 : -12));
      ctx.fillStyle = grad;
      ctx.fillRect(i * w, 0, w + 1, 512);
    }

    ctx.strokeStyle = 'rgba(255,255,255,.34)';
    ctx.lineWidth = 4;
    for (var s = 0; s <= panels; s++) {
      ctx.beginPath();
      ctx.moveTo(s * w, 0);
      ctx.bezierCurveTo(s * w + 8, 150, s * w - 8, 330, s * w, 512);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255,246,218,.88)';
    ctx.fillRect(0, 454, 512, 24);
    ctx.fillStyle = 'rgba(70,35,45,.16)';
    for (var d = 0; d < panels; d++) {
      ctx.beginPath();
      ctx.arc(d * w + w / 2, 478, w * 0.46, 0, Math.PI);
      ctx.fill();
    }

    var stickerYs = [142, 258, 372];
    for (var p = 0; p < panels; p++) {
      var cx = p * w + w / 2;
      var cy = stickerYs[p % stickerYs.length];
      if (p % 3 === 0) {
        drawUmbrellaStar(ctx, cx, cy, 17, 'rgba(255,244,170,.96)', 'rgba(255,255,255,.72)');
      } else if (p % 3 === 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, 12, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,.88)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx - 4, cy - 4, 4, 0, Math.PI * 2);
        ctx.fillStyle = shadeHex(color, 35);
        ctx.fill();
      } else {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.15);
        ctx.fillStyle = 'rgba(255,214,232,.94)';
        ctx.beginPath();
        ctx.arc(-6, -2, 7, 0, Math.PI * 2);
        ctx.arc(6, -2, 7, 0, Math.PI * 2);
        ctx.moveTo(-12, 1);
        ctx.quadraticCurveTo(0, 15, 12, 1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    var tex = new CanvasTexC(cv);
    if ('colorSpace' in tex) tex.colorSpace = 'srgb';
    tex.anisotropy = 4;
    return tex;
  }

  function makePuddle(def) {
    var geo = new CircleGeoC(1, 48);
    var mat = new StdMatC({
      color: 0x33525f,
      roughness: 0.06,
      metalness: 0.22,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -4;
    mat.polygonOffsetUnits = -4;
    var mesh = new MeshC(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = def.rot || 0; // 平面旋转后 z 旋转即地面朝向
    mesh.position.set(def.x, GROUND_Y, def.z);
    mesh.scale.set(def.rx, def.rz, 1);
    mesh.renderOrder = 5;
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    scene.add(mesh);
    return { def: def, mesh: mesh, mat: mat };
  }

  function makeRing() {
    var geo = new RingGeoC(0.8, 1.0, 30);
    var mat = new StdMatC({
      color: 0xd6eef6,
      emissive: 0x9fd4e6,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    var mesh = new MeshC(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 8;
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    scene.add(mesh);
    var r = { mesh: mesh, mat: mat, life: 0, dur: 1, from: 0.1, to: 1, op: 0.5, kz: 0, active: false };
    rings.push(r);
    return r;
  }

  function obtainRing() {
    for (var i = 0; i < rings.length; i++) {
      if (!rings[i].active) return rings[i];
    }
    if (rings.length < RING_POOL) return makeRing();
    return null;
  }

  // 地面水潭涟漪：作为水潭子节点，局部坐标/局部缩放（父级已做椭圆拉伸）
  function spawnGroundRing(p) {
    var r = obtainRing();
    if (!r) return;
    var d = p.def;
    var lx = rand(-0.78, 0.78) * d.rx;
    var ly = rand(-0.78, 0.78) * d.rz;
    r.active = true;
    r.life = 0;
    r.dur = rand(0.8, 1.35);
    r.from = 0.06;
    r.to = rand(0.34, 0.62);
    r.op = rand(0.32, 0.55);
    r.kz = 0; // 父水潭负责椭圆
    r.mesh.removeFromParent();
    p.mesh.add(r.mesh);
    r.mesh.rotation.set(0, 0, 0); // 继承水潭的放倒旋转，勿二次旋转
    r.mesh.position.set(lx / d.rx, ly / d.rz, 0.012);
    r.mesh.scale.setScalar(r.from);
    r.mat.opacity = 0;
    r.mesh.visible = true;
  }

  // 鱼塘涟漪：世界坐标椭圆环
  function spawnPondRing(ps) {
    var r = obtainRing();
    if (!r) return;
    var rx = Math.max(0.5, ps.rx - 0.5), rz = Math.max(0.8, ps.rz - 0.5);
    var a = Math.random() * Math.PI * 2;
    var rr = Math.sqrt(Math.random()) * 0.82;
    var x = ps.x + Math.cos(a) * rx * rr;
    var z = ps.z + Math.sin(a) * rz * rr;
    var target = rand(0.7, 1.7);
    r.active = true;
    r.life = 0;
    r.dur = rand(1.0, 1.7);
    r.from = 0.12;
    r.to = target;
    r.op = rand(0.34, 0.58);
    r.kz = POND_KZ;
    r.mesh.removeFromParent();
    scene.add(r.mesh);
    r.mesh.rotation.set(-Math.PI / 2, 0, 0);
    r.mesh.position.set(x, POND_Y, z);
    r.mesh.scale.set(r.from, r.from * POND_KZ, 1);
    r.mat.opacity = 0;
    r.mesh.visible = true;
  }

  function easeOut(k) { return 1 - Math.pow(1 - k, 2); }

  function updateRings(dt, wet) {
    for (var i = 0; i < rings.length; i++) {
      var r = rings[i];
      if (!r.active) continue;
      r.life += dt;
      var k = r.life / r.dur;
      if (k >= 1) {
        r.active = false;
        r.mesh.visible = false;
        r.mat.opacity = 0;
        continue;
      }
      var sc = r.from + (r.to - r.from) * easeOut(k);
      if (r.kz) r.mesh.scale.set(sc, sc * r.kz, 1);
      else r.mesh.scale.setScalar(sc);
      r.mat.opacity = r.op * Math.pow(1 - k, 1.7) * wet;
    }
  }

  // ===== 五位校园人物的抬臂雨伞 =====
  function buildUmbrella(cfg) {
    if (!GroupC || !MeshC || !StdMatC || !SphereGeoC || !CylGeoC) return null;
    var radius = 0.72;
    var g = new GroupC();

    var canopyTex = makeUmbrellaTexture(cfg.color);
    var canopyMat = new StdMatC({
      color: canopyTex ? 0xffffff : cfg.color,
      map: canopyTex || null,
      roughness: 0.68,
      metalness: 0.02,
      side: 2 // DoubleSide
    });
    var shaftMat = new StdMatC({ color: 0x4a3326, roughness: 0.5, metalness: 0.25 });

    // 伞面加大并抬高：伞边约在握伞手上方 .64 米，确保低模人物头顶落在遮幅内。
    var canopyY = 0.64;
    var canopy = new MeshC(
      new SphereGeoC(radius, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      canopyMat
    );
    canopy.scale.y = 0.52;
    canopy.position.y = canopyY;
    canopy.castShadow = false;
    g.add(canopy);

    // 伞顶小帽
    var tip = new MeshC(new CylGeoC(0.016, 0.016, 0.10, 8), shaftMat);
    tip.position.y = canopyY + radius * 0.52 + 0.03;
    g.add(tip);

    // 伞柄（握把到伞冠内）
    var shaftLen = canopyY + 0.08;
    var shaft = new MeshC(new CylGeoC(0.018, 0.018, shaftLen, 8), shaftMat);
    shaft.position.y = shaftLen / 2;
    g.add(shaft);

    // 握把处一小段加粗
    var grip = new MeshC(new CylGeoC(0.027, 0.027, 0.15, 8), shaftMat);
    grip.position.y = 0.015;
    g.add(grip);

    g.visible = false;
    g.scale.setScalar(0.001);
    g.userData.dhUmbrella = true;
    return g;
  }

  function resolvePerson(cfg) {
    try {
      if (cfg.runNpc) return window.__dhRunNpcObj || null;
      if (cfg.name && scene) return scene.getObjectByName(cfg.name);
    } catch (e) {}
    return null;
  }

  function isUmbrellaObject(o) {
    var cur = o;
    while (cur) {
      if (cur.userData && (cur.userData.dhUmbrella || cur.userData.dhUmbrellaRig)) return true;
      cur = cur.parent;
    }
    return false;
  }

  function rootLocalPosition(npc, Vec3C, o) {
    var p = new Vec3C();
    o.getWorldPosition(p);
    npc.worldToLocal(p);
    return p;
  }

  // 找到撑伞侧原本下垂的手臂单元。不同 NPC 有的是 Group，有的是直接 Mesh。
  function findArmUnit(npc, cfg) {
    if (!npc || !npc.traverse || !npc.position) return null;
    var Vec3C = npc.position.constructor;
    var candidates = [];
    try {
      npc.updateWorldMatrix(true, true);
      npc.traverse(function (o) {
        if (!o.isMesh || isUmbrellaObject(o)) return;
        var p = rootLocalPosition(npc, Vec3C, o);
        var params = (o.geometry && o.geometry.parameters) || {};
        var elongated = (params.height || 0) > 0.22 &&
          ((params.width || 0) < 0.25 || (params.radiusTop || 0) < 0.13 || (params.radiusBottom || 0) < 0.13);
        var sameSide = p.x * cfg.side > 0.18;
        var verticalRange = p.y > 0.60 && p.y < cfg.sy + 0.18;
        if (sameSide && verticalRange && (elongated || Math.abs(p.x) > 0.30)) {
          var score = Math.abs(p.x - cfg.sx) * 1.4 + Math.abs(p.y - (cfg.sy - 0.22));
          candidates.push({ obj: o, score: score });
        }
      });
    } catch (e) { return null; }
    if (!candidates.length) return null;
    candidates.sort(function (a, b) { return a.score - b.score; });

    var unit = candidates[0].obj;
    try {
      while (unit.parent && unit.parent !== npc) {
        var parent = unit.parent;
        var pp = rootLocalPosition(npc, Vec3C, parent);
        if (pp.x * cfg.side > 0.13 && pp.y > 0.56 && pp.y < cfg.sy + 0.28) unit = parent;
        else break;
      }
    } catch (e) {}
    return unit;
  }

  // 直接复制头部肤色并压暗一档，避免夜间灯光下抬臂比脸和腿亮得像白色布条。
  function resolveUmbrellaSkin(npc, cfg) {
    var Vec3C = npc.position.constructor;
    var src = null;
    var bestScore = Infinity;
    try {
      npc.updateWorldMatrix(true, true);
      npc.traverse(function (o) {
        if (!o.isMesh || !o.material) return;
        var mat = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!mat || !mat.color) return;
        var p = rootLocalPosition(npc, Vec3C, o);
        if (p.y < cfg.sy - 0.14 || p.y > cfg.sy + 0.58) return;
        var c = mat.color;
        var looksSkin = c.r > 0.34 && c.r >= c.g - 0.03 && c.g >= c.b - 0.06 && (c.r - c.b) > 0.06;
        if (!looksSkin) return;
        var score = Math.abs(p.y - (cfg.sy + 0.28));
        if (score < bestScore) {
          bestScore = score;
          src = mat;
        }
      });
    } catch (e) {}

    var color = 0xa86f48;
    if (src && src.color) {
      // 直接按 sRGB 通道压暗，并略降绿/蓝，避免抬臂受光后仍发白、发灰。
      var hex = src.color.getHex ? src.color.getHex() : 0xf0c19a;
      var r = Math.round(((hex >> 16) & 255) * 0.70);
      var g = Math.round(((hex >> 8) & 255) * 0.58);
      var b = Math.round((hex & 255) * 0.48);
      color = (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b);
    }
    return new StdMatC({ color: color, roughness: 0.96, metalness: 0 });
  }

  function setOriginalArmHidden(st, hidden) {
    if (!st || !st.armUnit) return;
    if (hidden && !st.armHidden) {
      st.savedArmVisible = st.armUnit.visible;
      st.armUnit.visible = false;
      st.armHidden = true;
    } else if (!hidden && st.armHidden) {
      st.armUnit.visible = st.savedArmVisible !== false;
      st.armHidden = false;
    }
  }

  // 抬臂支架：用一段低模手臂从肩膀连到握伞点，伞挂在手掌处；原下垂手臂临时隐藏。
  function buildUmbrellaRig(cfg, npc, armUnit) {
    var Vec3C = npc.position.constructor;
    var rig = new GroupC();
    rig.userData.dhUmbrellaRig = true;
    rig.visible = false;

    // 撑伞前臂从各角色头部取色并压暗，避免夜间灯光下亮成白色布条。
    var armMat = resolveUmbrellaSkin(npc, cfg);
    var handMat = armMat;

    var shoulder = new Vec3C(cfg.sx, cfg.sy, 0);
    var handPos = new Vec3C(cfg.gx, cfg.gy, cfg.gz);
    var dir = handPos.clone().sub(shoulder);
    var len = Math.max(0.22, dir.length());
    dir.normalize();

    var arm = new MeshC(new CylGeoC(0.052, 0.047, len, 10), armMat);
    arm.position.copy(shoulder).add(handPos).multiplyScalar(0.5);
    arm.quaternion.setFromUnitVectors(new Vec3C(0, 1, 0), dir);
    arm.castShadow = false;
    rig.add(arm);

    var hand = new MeshC(new SphereGeoC(0.064, 10, 8), handMat);
    hand.position.copy(handPos);
    rig.add(hand);

    var umbrella = buildUmbrella(cfg);
    if (umbrella) {
      umbrella.position.copy(handPos);
      umbrella.rotation.z = -cfg.side * 0.14;
      rig.add(umbrella);
    }

    npc.add(rig);
    return { rig: rig, umbrella: umbrella };
  }

  function updateUmbrellas(dt, wv, cover) {
    var want = (wv > 0.4 && cover < 0.4) ? 1 : 0;
    var rate = want ? 4.5 : 6.0;
    var t = performance.now() * 0.001;

    for (var i = 0; i < UMBRELLA_TARGETS.length; i++) {
      var cfg = UMBRELLA_TARGETS[i];
      var st = umbrellaStates[i];
      if (!st) {
        st = umbrellaStates[i] = { rig: null, umbrella: null, armUnit: null, armHidden: false, k: 0, missing: 0 };
      }

      var npc = resolvePerson(cfg);
      if (!npc || !npc.add) {
        if (st.rig) st.rig.visible = false;
        setOriginalArmHidden(st, false);
        st.missing += dt;
        continue;
      }
      st.missing = 0;

      if (!st.armUnit) st.armUnit = findArmUnit(npc, cfg);
      if (!st.rig || st.rig.parent !== npc) {
        setOriginalArmHidden(st, false);
        if (st.rig && st.rig.removeFromParent) st.rig.removeFromParent();
        var built = buildUmbrellaRig(cfg, npc, st.armUnit);
        st.rig = built.rig;
        st.umbrella = built.umbrella;
        st.armHidden = false;
      }

      var rig = st.rig, umbrella = st.umbrella;
      if (!rig || !umbrella) continue;

      st.k += (want - st.k) * Math.min(1, dt * rate);
      var k = easeOut(Math.max(0, Math.min(1, st.k)));

      if (st.k < 0.03 && want === 0) {
        rig.visible = false;
        setOriginalArmHidden(st, false);
        continue;
      }

      rig.visible = k > 0.10;
      setOriginalArmHidden(st, k > 0.20);
      umbrella.visible = true;
      umbrella.scale.setScalar(cfg.scale * (0.22 + 0.78 * k));
      umbrella.rotation.z = -cfg.side * 0.14 + Math.sin(t * 1.7 + i * 0.9) * 0.010 * k;
      umbrella.rotation.x = Math.sin(t * 1.1 + 1.3 + i) * 0.007 * k;
    }
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!scene) return;
    if (!lastTs) lastTs = ts;
    var dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    var wet = 0, cover = 0;
    try {
      var w = window.__campus && window.__campus.weather;
      if (w) {
        wet = typeof w.wet === 'number' ? w.wet : 0;
        cover = typeof w.cover === 'number' ? w.cover : 0;
      }
    } catch (e) {}
    wetSmooth += (wet - wetSmooth) * Math.min(1, dt * 3);
    var wv = wetSmooth;

    // 地面积水淡入淡出
    for (var i = 0; i < puddleMeshes.length; i++) {
      var p = puddleMeshes[i];
      p.mat.opacity = wv * 0.52;
      p.mesh.visible = wv > 0.02;
    }

    // 地面雨滴涟漪
    if (wv > 0.35) {
      groundTimer -= dt * wv;
      if (groundTimer <= 0) {
        var p = puddleMeshes[(Math.random() * puddleMeshes.length) | 0];
        if (p && p.mesh.visible) spawnGroundRing(p);
        groundTimer = rand(0.07, 0.2);
      }
    }

    // 鱼塘涟漪（仅雨天、且未被雪盖覆盖）
    var ps = window.__dhPondStatus;
    var pondUsable = ps && ps.built && wv > 0.25 && cover < 0.4;
    if (pondUsable) {
      pondTimer -= dt * wv;
      if (pondTimer <= 0) {
        spawnPondRing(ps);
        pondTimer = rand(0.1, 0.28);
      }
    }

    updateRings(dt, wv);
    updateUmbrellas(dt, wv, cover);
  }

  function boot() {
    if (!borrowConstructors()) return false;
    try {
      PUDDLES.forEach(function (d) { puddleMeshes.push(makePuddle(d)); });
      for (var i = 0; i < RING_POOL; i++) makeRing();
      requestAnimationFrame(frame);
      window.__dhRainWater = {
        version: '20261224f-arm-skin-warm',
        puddles: PUDDLES.length,
        rings: RING_POOL,
        people: UMBRELLA_TARGETS.length,
        get umbrellaOpenCount() {
          return umbrellaStates.filter(function (st) { return st && st.k > 0.6; }).length;
        }
      };
      return true;
    } catch (e) {
      console.error('[rain-water] init failed', e);
      return true; // 构造器已就绪但构建异常，不再重试刷屏
    }
  }

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = boot(); } catch (e) {}
    if (ok || ++tries > 100) clearInterval(timer);
  }, 220);
})();
