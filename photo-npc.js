/* ===== 德惠实小 3D 校园：校园照相馆 photo-npc.js =====
 * 闭环：摄影师 NPC → 拍照视角 → 预设姿势 → 头部虚线引导 →
 * 上传大头贴并包裹到 3D 圆脑袋 → 合成出片下载。
 * 照片只在本地浏览器处理，不上传服务器。
 */
(function () {
  'use strict';
  if (window.__dhPhotoGameLoaded) return;
  window.__dhPhotoGameLoaded = true;

  var VERSION = '20261225z21b-dense-cone-bouquet';
  var NPC_POS = { x: 12.2, z: 25.5 };
  var TALK_RANGE = 3.8;
  var FOLLOW_DIST = 10;
  var FOLLOW_DEADZONE = 0.9;
  var FOLLOW_SPEED = 3.0;
  var FOLLOW_LERP = 0.9;
  var FOLLOW_TELEPORT = 24;

  // yaw=0 时角色面朝 +Z，相机在 +Z 一侧，适合以 -Z 方向的校园主景为背景。
  var PHOTO_SPOTS = [
    { id: 'main-gate', name: '主楼广场', x: 0, z: 20, yaw: 0, r: 6.8 },
    { id: 'school-road', name: '校门林荫道', x: 0, z: 55, yaw: 0, r: 6.8 },
    { id: 'farm-stall', name: '菜园小摊', x: 64, z: -7.2, yaw: 0, r: 6.4 },
    { id: 'garden-pond', name: '东廊水池', x: 72.7, z: -38.7, y: 0.27, yaw: 1.25, r: 5.2 },
    { id: 'playground', name: '楼后操场', x: -8, z: -66, yaw: 0, r: 7.2 }
  ];

  var C = null;
  var scene = null;
  var T = {};
  var root = null;
  var npc = null;
  var avatar = null;
  var headGroup = null;
  var photoPatch = null;
  var headCanvas = null;
  var headTexture = null;
  var headScreen = null;
  var maskMaterial = null;
  var maskRT = null;
  var spotMarkers = [];
  var HEAD_TEX = 1024;

  var dialogEl, tipEl, modeEl, stage, stageCtx, fileInput, followPillEl, resumeEl;
  var clipCanvas = document.createElement('canvas');
  var clipCtx = clipCanvas.getContext('2d');
  var maskCanvas = document.createElement('canvas');
  var edgeCanvas = document.createElement('canvas');

  var active = false;
  var dialogOpen = false;
  var following = false;
  var awaitResume = false;
  var currentSpot = null;
  var avatarGroundY = 0;
  var poseLift = 0;
  var tipAction = null;
  var rafId = 0;
  var lastFrameT = performance.now();
  var maskTimer = 0;
  var lastMaskAt = 0;

  var orbit = { yaw: 0, pitch: 0.08, dist: 4.7, targetY: 1.25 };
  var avatarYaw = 0;
  var avatarTurn = 0;
  var drag = null;

  var photo = {
    img: null,
    name: '',
    cx: 0,
    cy: 0,
    tx: 0,
    ty: 0,
    scale: 1,
    baseW: 500,
    baseH: 700,
    rot: 0,
    sx: 1,
    sy: 1,
    flip: 1,
    opacity: 1,
    hasBBox: false
  };

  var POSES = {
    stand: { label: '🧍 站立', hipsY: 0.82, head: [0, 0, 0], armL: [0.05, 0, -0.10], armR: [0.05, 0, 0.10], legL: [0, 0, 0], legR: [0, 0, 0] },
    wave: { label: '👋 挥手', hipsY: 0.82, head: [0, 0, 0.08], armL: [0.05, 0, -0.10], armR: [-0.28, 0.12, 2.35], legL: [0, 0, 0], legR: [0, 0, 0] },
    victory: { label: '✌️ 比耶', hipsY: 0.82, head: [0, 0, -0.05], armL: [0.05, 0, -0.10], armR: [-0.20, 0.08, 2.42], legL: [0, 0, 0.04], legR: [0, 0, -0.04] },
    bouquet: { label: '💐 捧花', hipsY: 0.82, head: [0.06, 0, 0], armL: [-1.18, 0, 0.30], armR: [-1.18, 0, -0.30], legL: [0, 0, 0.03], legR: [0, 0, -0.03] },
    jump: { label: '🤸 跳跃', hipsY: 0.82, lift: 0.46, head: [-0.08, 0, 0], armL: [-0.25, 0, -2.55], armR: [-0.25, 0, 2.55], legL: [-0.82, 0, 0.18], legR: [0.52, 0, -0.12] },
    cheer: { label: '🎉 欢呼', hipsY: 0.82, head: [0.04, 0, 0], armL: [-0.34, 0.10, -2.72], armR: [-0.34, -0.10, 2.72], legL: [0, 0, 0.05], legR: [0, 0, -0.05] },
    run: { label: '🏃 奔跑', hipsY: 0.80, head: [0.08, 0, 0], armL: [-0.92, 0, -0.18], armR: [0.72, 0, 0.18], legL: [0.78, 0, 0], legR: [-0.58, 0, 0] },
    dance: { label: '💃 跳舞', hipsY: 0.80, head: [0, 0.10, 0.08], armL: [-0.22, 0, -2.25], armR: [0.48, 0, 1.08], legL: [0, 0, 0.18], legR: [0, 0, -0.18] },
    kick: { label: '🦵 踢腿', hipsY: 0.82, head: [0, 0, -0.04], armL: [-0.18, 0, -0.72], armR: [-0.12, 0, 0.72], legL: [0, 0, 0], legR: [-1.34, 0, 0.08] }
  };
  var currentPose = 'stand';
  var gender = 'boy';
  try {
    if (localStorage.getItem('dh_photo_gender_v1') === 'girl') gender = 'girl';
  } catch (e) {}

  function ensureCampus() {
    C = window.__campus;
    if (!C || !C.scene || !C.camera || !C.renderer) return false;
    scene = C.scene;
    return true;
  }

  function collectConstructors() {
    if (T.Group && T.Mesh && T.BoxGeometry && T.CylinderGeometry && T.SphereGeometry && T.MeshStandardMaterial) return true;
    var map = null;
    scene.traverse(function (o) {
      if (o.isGroup && !T.Group) T.Group = o.constructor;
      if (!o.isMesh) return;
      if (!T.Mesh) T.Mesh = o.constructor;
      if (o.geometry) {
        var gt = o.geometry.type;
        if (gt && !T[gt]) T[gt] = o.geometry.constructor;
      }
      var mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      mats.forEach(function (m) {
        if (!m) return;
        if (m.isMeshStandardMaterial && !T.MeshStandardMaterial) T.MeshStandardMaterial = m.constructor;
        if (m.isMeshBasicMaterial && !T.MeshBasicMaterial) T.MeshBasicMaterial = m.constructor;
        if (m.map && !map) map = m.map;
      });
    });
    if (map && !T.CanvasTexture) T.CanvasTexture = map.constructor;
    if (!T.MeshBasicMaterial && T.MeshStandardMaterial) T.MeshBasicMaterial = T.MeshStandardMaterial;
    return !!(T.Group && T.Mesh && T.BoxGeometry && T.MeshStandardMaterial && T.MeshBasicMaterial && T.CanvasTexture);
  }

  function std(color, opts) {
    return new T.MeshStandardMaterial(Object.assign({ color: color, roughness: 0.84, metalness: 0.02 }, opts || {}));
  }

  function addBox(parent, w, h, d, mat, x, y, z) {
    var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function addCyl(parent, rt, rb, h, seg, mat, x, y, z) {
    var m = new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg || 12), mat);
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function makeTextTexture(lines, bg, fg, accent) {
    var cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 512;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = bg || '#263238';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = accent || '#ffd166';
    ctx.lineWidth = 18;
    ctx.strokeRect(28, 28, cv.width - 56, cv.height - 56);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var arr = Array.isArray(lines) ? lines : [lines];
    arr.forEach(function (txt, i) {
      ctx.font = (i === 0 ? '900 118px' : '800 72px') + ' "Microsoft YaHei",sans-serif';
      ctx.fillStyle = i === 0 ? fg || '#fff4cf' : accent || '#ffd166';
      var y = arr.length === 1 ? 256 : (i === 0 ? 205 : 330);
      ctx.fillText(txt, 512, y);
    });
    var tex = new T.CanvasTexture(cv);
    tex.colorSpace = (C.renderer.outputColorSpace) || tex.colorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function drawCartoonFlower(ctx, x, y, r, petalColor, centerColor) {
    ctx.save();
    ctx.translate(x, y);
    for (var i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.fillStyle = petalColor;
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.56, r * 0.34, r * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = centerColor;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.30, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function makeBouquetTexture(kind) {
    var cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    var ctx = cv.getContext('2d');
    var seed = kind === 'top' ? 91827 : 246813;
    function rnd() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    var petals = ['#ff7ab8', '#ef5b7d', '#ffd166', '#c792ea', '#fff1f4', '#ff9f68'];

    if (kind === 'top') {
      var topBg = ctx.createRadialGradient(256, 256, 30, 256, 256, 270);
      topBg.addColorStop(0, '#5aa85f');
      topBg.addColorStop(1, '#2f7d46');
      ctx.fillStyle = topBg;
      ctx.fillRect(0, 0, 512, 512);
      for (var ti = 0; ti < 34; ti++) {
        var angle = rnd() * Math.PI * 2;
        var dist = Math.sqrt(rnd()) * 225;
        var tx = 256 + Math.cos(angle) * dist;
        var ty = 256 + Math.sin(angle) * dist;
        if (rnd() > 0.45) {
          ctx.fillStyle = rnd() > 0.5 ? '#3f9d57' : '#2f7d46';
          ctx.beginPath();
          ctx.ellipse(tx + 12, ty + 8, 18, 8, angle, 0, Math.PI * 2);
          ctx.fill();
        }
        drawCartoonFlower(ctx, tx, ty, 18 + rnd() * 15, petals[Math.floor(rnd() * petals.length)], '#ffd86b');
      }
    } else {
      var paper = ctx.createLinearGradient(0, 250, 0, 512);
      paper.addColorStop(0, '#ffd5e5');
      paper.addColorStop(0.55, '#f3a9c8');
      paper.addColorStop(1, '#df7fab');
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, 512, 512);

      var leafBg = ctx.createLinearGradient(0, 0, 0, 310);
      leafBg.addColorStop(0, '#4c9a58');
      leafBg.addColorStop(1, '#2f7d46');
      ctx.fillStyle = leafBg;
      ctx.fillRect(0, 0, 512, 310);

      for (var li = 0; li < 42; li++) {
        var lx = rnd() * 512;
        var ly = 25 + rnd() * 270;
        var lr = 14 + rnd() * 18;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(rnd() * Math.PI);
        ctx.fillStyle = rnd() > 0.5 ? '#3f9d57' : '#276b3d';
        ctx.beginPath();
        ctx.ellipse(0, 0, lr, lr * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      for (var fi = 0; fi < 30; fi++) {
        var fx = 24 + rnd() * 464;
        var fy = 24 + rnd() * 255;
        var fr = 17 + rnd() * 18;
        drawCartoonFlower(ctx, fx, fy, fr, petals[Math.floor(rnd() * petals.length)], '#ffd86b');
      }

      ctx.beginPath();
      ctx.moveTo(0, 286);
      for (var wx = 0; wx <= 512; wx += 64) {
        ctx.quadraticCurveTo(wx + 32, 266 + (wx % 128 === 0 ? 10 : -4), wx + 64, 286);
      }
      ctx.lineTo(512, 512);
      ctx.lineTo(0, 512);
      ctx.closePath();
      ctx.fillStyle = paper;
      ctx.fill();

      ctx.strokeStyle = 'rgba(176,70,116,.22)';
      ctx.lineWidth = 5;
      for (var fold = -2; fold <= 2; fold++) {
        ctx.beginPath();
        ctx.moveTo(256 + fold * 22, 292);
        ctx.lineTo(256 + fold * 72, 512);
        ctx.stroke();
      }
      ctx.fillStyle = '#e85d8a';
      ctx.fillRect(0, 350, 512, 34);
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.fillRect(0, 354, 512, 7);
    }

    var tex = new T.CanvasTexture(cv);
    if ('colorSpace' in tex) tex.colorSpace = (C.renderer && C.renderer.outputColorSpace) || tex.colorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function buildNPC() {
    npc = new T.Group();
    npc.name = 'dh-photo-npc';
    npc.position.set(NPC_POS.x, 0, NPC_POS.z);
    scene.add(npc);

    var skin = std('#f0c29b');
    var vest = std('#315a8a');
    var shirt = std('#f4f1e8');
    var pants = std('#303846');
    var cap = std('#e85d4a');
    var black = std('#20242b', { roughness: 0.55 });
    var metal = std('#8d99a6', { metalness: 0.35, roughness: 0.38 });

    addCyl(npc, 0.13, 0.15, 0.72, 10, pants, -0.16, 0.38, 0);
    addCyl(npc, 0.13, 0.15, 0.72, 10, pants, 0.16, 0.38, 0);
    addBox(npc, 0.62, 0.78, 0.34, shirt, 0, 1.08, 0);
    addBox(npc, 0.68, 0.46, 0.37, vest, 0, 1.12, 0.02);
    addCyl(npc, 0.23, 0.23, 0.24, 14, skin, 0, 1.62, 0);
    addCyl(npc, 0.25, 0.25, 0.10, 14, cap, 0, 1.78, 0);
    addBox(npc, 0.34, 0.05, 0.22, cap, 0, 1.75, 0.18);

    var armL = addBox(npc, 0.14, 0.62, 0.14, shirt, -0.43, 1.08, 0.03);
    armL.rotation.z = 0.22;
    var armR = addBox(npc, 0.14, 0.62, 0.14, shirt, 0.43, 1.10, 0.08);
    armR.rotation.z = -0.55;
    // 手里只保留一台相机，不立提示牌和三脚架。
    addBox(npc, 0.36, 0.23, 0.22, black, 0.50, 1.28, 0.27);
    addBox(npc, 0.16, 0.10, 0.12, black, 0.50, 1.43, 0.25);
    addCyl(npc, 0.078, 0.078, 0.09, 16, metal, 0.50, 1.28, 0.41).rotation.x = Math.PI / 2;
    addCyl(npc, 0.045, 0.045, 0.10, 12, std('#18202a'), 0.50, 1.28, 0.47).rotation.x = Math.PI / 2;

    npc.rotation.y = Math.PI * 1.92;
    npc.userData.baseY = 0;
  }

  function buildSpotMarkers() {
    PHOTO_SPOTS.forEach(function (spot) {
      var g = new T.Group();
      g.name = 'dh-photo-spot';
      g.position.set(spot.x, 0, spot.z);
      g.visible = false;
      g.userData.spot = spot;

      var ringMat = new T.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.34,
        side: 2,
        depthWrite: false
      });
      var disc = new T.Mesh(new T.CylinderGeometry(2.15, 2.15, 0.055, 48), ringMat);
      disc.position.y = 0.07;
      g.add(disc);

      var innerMat = new T.MeshBasicMaterial({
        color: 0x67b7ff,
        transparent: true,
        opacity: 0.16,
        side: 2,
        depthWrite: false
      });
      var inner = new T.Mesh(new T.CylinderGeometry(1.42, 1.42, 0.06, 48), innerMat);
      inner.position.y = 0.085;
      g.add(inner);

      addCyl(g, 0.045, 0.045, 1.75, 8, std('#39465c'), 0, 0.88, 0);
      var labelMat = new T.MeshBasicMaterial({
        map: makeTextTexture(['📷 ' + spot.name, '走到光圈按 E'], '#263238', '#fff4cf', '#ffd166'),
        side: 2,
        transparent: true
      });
      var label = new T.Mesh(new T.PlaneGeometry(2.75, 1.38), labelMat);
      label.position.y = 2.42;
      g.add(label);

      g.userData.disc = disc;
      g.userData.inner = inner;
      g.userData.label = label;
      scene.add(g);
      spotMarkers.push(g);
    });
  }

  function buildAvatar() {
    avatar = new T.Group();
    avatar.name = 'dh-photo-avatar';
    avatar.visible = false;
    scene.add(avatar);

    var isGirl = gender === 'girl';
    var skin = std('#f2c6a0');
    var shirt = std(isGirl ? '#e86aa7' : '#2f74c0');
    var collar = std('#f7f4e8');
    var pants = std(isGirl ? '#60446f' : '#273247');
    var skirtMat = std('#c94f86');
    var shoes = std('#f4f4f0');
    var hair = std(isGirl ? '#5a3424' : '#503326');
    var red = std('#e85d4a');
    var bodyW = isGirl ? 0.50 : 0.64;
    var bodyD = isGirl ? 0.30 : 0.34;
    var hipW = isGirl ? 0.48 : 0.56;
    var hipD = isGirl ? 0.28 : 0.32;
    var strapX = isGirl ? 0.13 : 0.18;
    var strapZ = bodyD / 2 + 0.02;
    var armX = isGirl ? 0.30 : 0.40;
    var armW = isGirl ? 0.14 : 0.17;
    var armD = isGirl ? 0.155 : 0.18;
    var shoulderR = isGirl ? 0.122 : 0.145;
    var shoulderSX = isGirl ? 1.06 : 1.18;
    var shoulderSY = isGirl ? 0.76 : 0.82;
    var legX = isGirl ? 0.13 : 0.16;
    var legW = isGirl ? 0.175 : 0.21;
    var legD = isGirl ? 0.205 : 0.23;

    var hips = new T.Group();
    hips.position.y = 0.82;
    avatar.add(hips);

    addBox(hips, hipW, 0.30, hipD, pants, 0, -0.05, 0);
    if (isGirl) addCyl(hips, 0.235, 0.345, 0.31, 18, skirtMat, 0, 0.02, 0);
    addBox(hips, bodyW, 0.64, bodyD, shirt, 0, 0.32, 0);
    addBox(hips, bodyW + 0.014, 0.065, bodyD + 0.010, collar, 0, 0.600, 0.004);
    addBox(hips, 0.085, 0.46, 0.035, red, -strapX, 0.38, strapZ);
    addBox(hips, 0.085, 0.46, 0.035, red, strapX, 0.38, strapZ);

    var head = new T.Group();
    head.position.set(0, 0.90, 0);
    hips.add(head);
    headGroup = head;

    var faceGeo = T.SphereGeometry
      ? new T.SphereGeometry(0.245, 24, 16)
      : new T.BoxGeometry(0.46, 0.54, 0.42);
    var face = new T.Mesh(faceGeo, skin);
    face.scale.set(0.96, 1.12, 0.90);
    face.castShadow = true;
    face.receiveShadow = true;
    head.add(face);

    // 发帽比头部略小一圈，避免发型在头部占比过大。
    var hairRadius = isGirl ? 0.252 : 0.254;
    var hairGeo = T.SphereGeometry
      ? new T.SphereGeometry(hairRadius, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)
      : new T.BoxGeometry(isGirl ? 0.47 : 0.48, isGirl ? 0.16 : 0.17, isGirl ? 0.43 : 0.44);
    var hairCap = new T.Mesh(hairGeo, hair);
    hairCap.position.set(0, 0.050, -0.004);
    hairCap.scale.set(isGirl ? 0.99 : 1.0, isGirl ? 1.02 : 1.03, 0.94);
    hairCap.castShadow = true;
    hairCap.userData.headAccessory = true;
    hairCap.userData.keepWithPhoto = true;
    head.add(hairCap);

    // 后半球单独包一层头发，避免转头时露出后脑皮肤；作为发帽子物体跟随男女发帽微调。
    if (T.SphereGeometry) {
      var backHairGeo = new T.SphereGeometry(
        hairRadius * 1.018, 24, 14,
        Math.PI * 0.84, Math.PI * 1.32,
        Math.PI * 0.10, Math.PI * 0.88
      );
      var backHair = new T.Mesh(backHairGeo, hair);
      backHair.scale.set(1.0, 1.0, 1.0);
      backHair.castShadow = true;
      backHair.receiveShadow = true;
      backHair.userData.headAccessory = true;
      backHair.userData.keepWithPhoto = true;
      hairCap.add(backHair);

      // 发帽整体上移且纵向略小，单独补一块贴合脸球的中下部后发，避免后颈/下颌后侧露肤色。
      var napeHairGeo = new T.SphereGeometry(
        hairRadius * 0.985, 24, 12,
        Math.PI * 0.84, Math.PI * 1.32,
        Math.PI * 0.42, Math.PI * 0.56
      );
      var napeHair = new T.Mesh(napeHairGeo, hair);
      napeHair.scale.set(0.98, 1.12, 0.92);
      napeHair.castShadow = true;
      napeHair.receiveShadow = true;
      napeHair.userData.headAccessory = true;
      napeHair.userData.keepWithPhoto = true;
      head.add(napeHair);
    }

    if (isGirl) {
      // 恢复 z7 的中分斜刘海和脸侧细绺；只把 z 向外移并轻微前倾，避免埋进大头贴曲面。
      hairCap.rotation.x = -0.20;

      var fringeGeo = T.CylinderGeometry ? new T.CylinderGeometry(0.044, 0.025, 0.235, 14) : new T.BoxGeometry(0.064, 0.235, 0.04);
      var fringeTipGeo = T.SphereGeometry ? new T.SphereGeometry(0.026, 14, 10) : new T.BoxGeometry(0.042, 0.042, 0.035);
      var sideLockGeo = T.CylinderGeometry ? new T.CylinderGeometry(0.035, 0.018, 0.215, 12) : new T.BoxGeometry(0.05, 0.215, 0.035);

      function markGirlHair(mesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.headAccessory = true;
        mesh.userData.keepWithPhoto = true;
        return mesh;
      }

      [-1, 1].forEach(function (side) {
        var fringePivot = new T.Group();
        fringePivot.position.set(side * 0.015, 0.226, 0.198);
        fringePivot.rotation.set(-0.22, 0, side * 0.58);
        head.add(fringePivot);

        var fringe = markGirlHair(new T.Mesh(fringeGeo, hair));
        fringe.position.y = -0.115;
        fringe.scale.z = 0.62;
        fringePivot.add(fringe);

        var fringeTip = markGirlHair(new T.Mesh(fringeTipGeo, hair));
        fringeTip.position.y = -0.232;
        fringeTip.scale.z = 0.62;
        fringePivot.add(fringeTip);

        var lockPivot = new T.Group();
        lockPivot.position.set(side * 0.202, 0.064, 0.146);
        lockPivot.rotation.set(-0.10, 0, -side * 0.055);
        head.add(lockPivot);

        var sideLock = markGirlHair(new T.Mesh(sideLockGeo, hair));
        sideLock.position.y = -0.106;
        sideLock.scale.z = 0.58;
        lockPivot.add(sideLock);
      });
    }

    if (!isGirl) {
      // 男生短碎侧分：用一整片贴合额头的弧面刘海，底边做长短错落，避免一根根圆豆发束。
      hairCap.rotation.x = -0.08;
      var fringeArc = Math.PI * 1.18;
      var fringeH = 0.18;
      var boyFringeGeo = T.CylinderGeometry
        ? new T.CylinderGeometry(0.252, 0.242, fringeH, 28, 3, true, -fringeArc / 2, fringeArc)
        : new T.BoxGeometry(0.42, 0.16, 0.04);

      if (boyFringeGeo.attributes && boyFringeGeo.attributes.position) {
        var fpos = boyFringeGeo.attributes.position;
        for (var fi = 0; fi < fpos.count; fi++) {
          var fy = fpos.getY(fi);
          if (fy < -fringeH / 2 + 0.001) {
            var fx = fpos.getX(fi);
            var fz = fpos.getZ(fi);
            var fa = Math.atan2(fx, fz);
            var fu = Math.max(0, Math.min(1, (fa + fringeArc / 2) / fringeArc));
            var seg = (fu * 4.15) % 1;
            var triangle = seg < 0.5 ? seg * 2 : (1 - seg) * 2;
            var sideSweep = (0.5 - fu) * 0.044;
            var outward = 0.006 + Math.pow(triangle, 0.7) * 0.010;
            fpos.setY(fi, fy - 0.014 - Math.pow(triangle, 0.62) * 0.040 - sideSweep);
            var radial = Math.sqrt(fx * fx + fz * fz) || 1;
            fpos.setX(fi, fx + fx / radial * outward);
            fpos.setZ(fi, fz + fz / radial * outward);
          }
        }
        fpos.needsUpdate = true;
        boyFringeGeo.computeVertexNormals();
      }

      var boyFringe = new T.Mesh(boyFringeGeo, hair);
      boyFringe.position.set(0, 0.142, -0.002);
      boyFringe.scale.set(0.99, 1, 0.94);
      boyFringe.castShadow = true;
      boyFringe.receiveShadow = true;
      boyFringe.userData.headAccessory = true;
      boyFringe.userData.keepWithPhoto = true;
      head.add(boyFringe);
    }

    if (isGirl) {
      var ponyGeo = T.CylinderGeometry
        ? new T.CylinderGeometry(0.068, 0.026, 0.36, 14)
        : new T.BoxGeometry(0.115, 0.34, 0.115);
      var ponyTail = new T.Mesh(ponyGeo, hair);
      ponyTail.position.set(0, -0.132, -0.214);
      ponyTail.rotation.x = 0.16;
      ponyTail.castShadow = true;
      ponyTail.userData.headAccessory = true;
      ponyTail.userData.keepWithPhoto = true;
      // 马尾在脑后下垂，不能算进正面头部虚线包围盒，否则框底会低于下巴。
      ponyTail.userData.maskExclude = true;
      head.add(ponyTail);

      var tieMat = std('#ff7ab8');
      var tieGeo = T.CylinderGeometry
        ? new T.CylinderGeometry(0.073, 0.073, 0.04, 14)
        : new T.BoxGeometry(0.13, 0.045, 0.13);
      var ponyTie = new T.Mesh(tieGeo, tieMat);
      ponyTie.position.set(0, 0.052, -0.190);
      ponyTie.rotation.x = Math.PI / 2 + 0.16;
      ponyTie.castShadow = true;
      ponyTie.userData.headAccessory = true;
      ponyTie.userData.keepWithPhoto = true;
      ponyTie.userData.maskExclude = true;
      head.add(ponyTie);
    }

    var earGeo = T.SphereGeometry ? new T.SphereGeometry(0.055, 12, 8) : new T.BoxGeometry(0.08, 0.10, 0.07);
    [-1, 1].forEach(function (side) {
      var ear = new T.Mesh(earGeo, skin);
      ear.position.set(side * 0.235, -0.01, 0.01);
      ear.scale.set(0.75, 1, 0.65);
      ear.castShadow = true;
      ear.userData.headAccessory = true;
      head.add(ear);
    });

    // 大头贴不是全屏贴片，而是贴在椭圆脑袋前侧的曲面片；透明区域外仍显示原头部。
    headCanvas = document.createElement('canvas');
    headCanvas.width = HEAD_TEX;
    headCanvas.height = HEAD_TEX;
    headTexture = new T.CanvasTexture(headCanvas);
    if (C.renderer.outputColorSpace) headTexture.colorSpace = C.renderer.outputColorSpace;
    headTexture.anisotropy = Math.min(8, C.renderer.capabilities.getMaxAnisotropy ? C.renderer.capabilities.getMaxAnisotropy() : 4);
    var patchPhi = Math.PI * 1.14;
    var patchThetaStart = Math.PI * 0.14;
    // 一直包到下颌底部，避免照片椭圆结束后露出一截原色下巴，和领口形成空隙。
    var patchThetaLength = Math.PI * 0.86;
    var patchGeo = T.SphereGeometry
      ? new T.SphereGeometry(0.252, 36, 24, Math.PI / 2 - patchPhi / 2, patchPhi, patchThetaStart, patchThetaLength)
      : new T.BoxGeometry(0.46, 0.54, 0.04);
    var patchMat = new T.MeshStandardMaterial({
      map: headTexture,
      transparent: true,
      alphaTest: 0.015,
      depthWrite: false,
      depthTest: true,
      roughness: 0.62,
      metalness: 0,
      emissive: 0xffffff,
      emissiveMap: headTexture,
      emissiveIntensity: 0.10,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    photoPatch = new T.Mesh(patchGeo, patchMat);
    photoPatch.name = 'dh-photo-head-wrap';
    photoPatch.scale.set(0.97, 1.13, 0.91);
    photoPatch.visible = false;
    photoPatch.renderOrder = 3;
    head.add(photoPatch);

    var shoulderGeo = T.SphereGeometry ? new T.SphereGeometry(shoulderR, 18, 12) : null;
    function arm(side) {
      var p = new T.Group();
      p.position.set(side * armX, 0.66, 0);
      hips.add(p);
      if (shoulderGeo) {
        var shoulder = new T.Mesh(shoulderGeo, shirt);
        shoulder.position.set(0, -0.035, 0);
        shoulder.scale.set(shoulderSX, shoulderSY, 1.02);
        shoulder.castShadow = true;
        shoulder.receiveShadow = true;
        p.add(shoulder);
      }
      addBox(p, armW, 0.62, armD, shirt, 0, -0.28, 0);
      addBox(p, armW - 0.01, 0.16, armD - 0.01, skin, 0, -0.62, 0);
      return p;
    }
    var armL = arm(-1), armR = arm(1);

    // 比耶时才显示的两根 V 字手指，挂在右手末端并跟随手臂旋转。
    var peaceFingers = new T.Group();
    peaceFingers.position.set(0, -0.690, 0.018);
    peaceFingers.visible = false;
    armR.add(peaceFingers);
    [-1, 1].forEach(function (side) {
      var finger = addCyl(peaceFingers, 0.014, 0.011, 0.115, 8, skin, side * 0.026, -0.052, 0);
      finger.rotation.z = side * 0.24;
    });

    // z21：花茎/包装/缎带仍用 z14a 低模；花头复用校园野花的透明 Canvas 卡片思路，
    // 每个花头用两张交叉面片，避免近景或侧身时变成单张纸片，也不退回整束贴图锥台。
    var bouquet = new T.Group();
    var stemMat = std('#3f9d57');
    var wrapMat = std('#f3b6cf');
    var ribbonMat = std('#e85d8a');

    function makeBouquetBloomTexture(kind) {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      var ctx = cv.getContext('2d');
      var palettes = [
        ['#ff8fc6', '#ff6fae', '#ffd6ea'],
        ['#ffd85c', '#ffe98a', '#fff4c2'],
        ['#f47783', '#ef5b68', '#ffb0b8'],
        ['#c792ea', '#d9a2ff', '#ead0ff']
      ];
      var colors = palettes[kind % palettes.length];
      ctx.clearRect(0, 0, 128, 128);
      ctx.save();
      ctx.translate(64, 62);
      for (var p = 0; p < 8; p++) {
        var a = p / 8 * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = colors[p % colors.length];
        ctx.beginPath();
        ctx.ellipse(0, -25, 13, 23, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#ffd94a';
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(126,79,24,.35)';
      for (var d = 0; d < 7; d++) {
        var da = d / 7 * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(da) * 6, Math.sin(da) * 6, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      var tex = new T.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = 'srgb';
      if (C && C.renderer && C.renderer.capabilities && C.renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(4, C.renderer.capabilities.getMaxAnisotropy());
      }
      return tex;
    }

    var bouquetBloomGeo = T.PlaneGeometry ? new T.PlaneGeometry(1, 1) : new T.BoxGeometry(0.075, 0.075, 0.012);
    var bouquetBloomMats = [0, 1, 2, 3].map(function (kind) {
      var tex = makeBouquetBloomTexture(kind);
      return new T.MeshStandardMaterial({
        map: tex,
        alphaTest: .14,
        side: 2,
        fog: true,
        roughness: .92,
        metalness: 0,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: .30
      });
    });
    var bouquetFlowers = [
      [-0.075, 0.176, -0.020, 0], [0.000, 0.207, -0.030, 1], [0.075, 0.176, -0.020, 2],
      [-0.088, 0.145, 0.012, 3], [-0.043, 0.160, 0.045, 1], [0.038, 0.162, 0.047, 0],
      [0.088, 0.145, 0.012, 2], [0.000, 0.150, -0.055, 3],
      [-0.062, 0.116, 0.060, 0], [0.000, 0.126, 0.075, 1], [0.062, 0.116, 0.060, 3],
      [-0.032, 0.096, 0.032, 2], [0.034, 0.096, 0.032, 0], [0.000, 0.100, -0.012, 1]
    ];
    bouquetFlowers.forEach(function (cfg, i) {
      addCyl(bouquet, 0.007, 0.009, 0.270, 7, stemMat, cfg[0] * 0.45, 0.045, cfg[2] * 0.45);
      var head = new T.Group();
      head.position.set(cfg[0], cfg[1], cfg[2]);
      head.scale.setScalar(i === 1 ? 1.08 : 1);
      head.rotation.set((i % 3 - 1) * .055, cfg[3] * .31 + (i % 2) * .18, (i % 3 - 1) * .075);
      for (var cross = 0; cross < 2; cross++) {
        var bloom = new T.Mesh(bouquetBloomGeo, bouquetBloomMats[cfg[3]]);
        var bloomSize = .096 + (i % 3) * .008;
        bloom.scale.set(bloomSize, bloomSize, bloomSize);
        bloom.rotation.y = cross * Math.PI / 2;
        bloom.castShadow = false;
        bloom.receiveShadow = true;
        head.add(bloom);
      }
      bouquet.add(head);
    });
    // 包装做成上宽下窄的倒圆锥：花团在宽口处聚拢，底部收成手握的锥形柄。
    addCyl(bouquet, 0.088, 0.026, 0.250, 14, wrapMat, 0, -0.055, 0);
    addCyl(bouquet, 0.052, 0.043, 0.028, 14, ribbonMat, 0, -0.108, 0);
    addBox(bouquet, 0.074, 0.026, 0.018, ribbonMat, 0, -0.108, 0.047);
    var ribbonTailL = addBox(bouquet, 0.018, 0.070, 0.012, ribbonMat, -0.018, -0.148, 0.038);
    var ribbonTailR = addBox(bouquet, 0.018, 0.064, 0.012, ribbonMat, 0.020, -0.145, 0.037);
    ribbonTailL.rotation.z = 0.20;
    ribbonTailR.rotation.z = -0.16;
    bouquet.position.set(0, 0.390, 0.600);
    bouquet.rotation.x = -0.10;
    bouquet.scale.setScalar(isGirl ? 1.06 : 1.14);
    bouquet.visible = false;
    hips.add(bouquet);

    // z17：男生同一个双手前抬姿势改为抱篮球；女生仍显示上面的低模捧花。
    var basketball = new T.Group();
    var ballMat = std('#e87924', { roughness: 0.72 });
    var seamMat = std('#241815', { roughness: 0.9 });
    var ballMesh = new T.Mesh(
      T.SphereGeometry ? new T.SphereGeometry(0.132, 18, 12) : new T.BoxGeometry(0.24, 0.24, 0.24),
      ballMat
    );
    ballMesh.castShadow = true;
    ballMesh.receiveShadow = true;
    basketball.add(ballMesh);
    if (T.TorusGeometry) {
      [
        [0, 0, 0],
        [0, Math.PI / 2, 0],
        [Math.PI / 2, 0, 0]
      ].forEach(function (rot) {
        var seam = new T.Mesh(new T.TorusGeometry(0.133, 0.005, 8, 30), seamMat);
        seam.rotation.set(rot[0], rot[1], rot[2]);
        basketball.add(seam);
      });
    } else {
      addBox(basketball, 0.252, 0.012, 0.008, seamMat, 0, 0, 0.132);
      addBox(basketball, 0.012, 0.252, 0.008, seamMat, 0, 0, 0.132);
    }
    basketball.position.set(0, 0.425, 0.615);
    basketball.rotation.set(-0.08, 0.18, -0.10);
    basketball.scale.setScalar(isGirl ? 1.08 : 1.14);
    basketball.visible = false;
    hips.add(basketball);

    function leg(side) {
      var p = new T.Group();
      p.position.set(side * legX, -0.16, 0);
      hips.add(p);
      addBox(p, legW, 0.66, legD, pants, 0, -0.34, 0);
      addBox(p, legW + 0.02, 0.12, 0.34, shoes, 0, -0.70, 0.05);
      return p;
    }
    var legL = leg(-1), legR = leg(1);

    avatar.userData.joints = { hips: hips, head: head, armL: armL, armR: armR, legL: legL, legR: legR };
    avatar.userData.props = { bouquet: bouquet, basketball: basketball, peaceFingers: peaceFingers };
    avatar.traverse(function (o) {
      o.layers.enable(1);
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    // 头部剪影单独放在 layer 2，遮罩相机只渲染头，不渲染身体。
    head.traverse(function (o) { o.layers.enable(2); });
  }

  function disposeAvatar() {
    if (!avatar) return;
    scene.remove(avatar);
    avatar.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) {
          if (m && m.map && m.map !== headTexture) m.map.dispose();
          if (m) m.dispose();
        });
      }
    });
    if (headTexture) headTexture.dispose();
    avatar = null;
    headGroup = null;
    photoPatch = null;
    headCanvas = null;
    headTexture = null;
    headScreen = null;
  }

  function applyPose() {
    if (!avatar) return;
    var p = POSES[currentPose];
    var j = avatar.userData.joints;
    poseLift = p.lift || 0;
    avatar.position.y = avatarGroundY + poseLift;
    j.hips.position.y = p.hipsY;
    [['head', p.head], ['armL', p.armL], ['armR', p.armR], ['legL', p.legL], ['legR', p.legR]].forEach(function (pair) {
      j[pair[0]].rotation.set(pair[1][0], pair[1][1], pair[1][2]);
    });
    var props = avatar.userData.props;
    if (props) {
      var holding = currentPose === 'bouquet';
      if (props.bouquet) props.bouquet.visible = holding && gender === 'girl';
      if (props.basketball) props.basketball.visible = holding && gender === 'boy';
      if (props.peaceFingers) props.peaceFingers.visible = currentPose === 'victory';
    }
  }

  function setPose(name) {
    currentPose = POSES[name] ? name : 'stand';
    applyPose();
    scheduleMask(60);
    updatePoseButtons();
  }

  function setGender(next) {
    next = next === 'girl' ? 'girl' : 'boy';
    if (next === gender && avatar) return;
    gender = next;
    try { localStorage.setItem('dh_photo_gender_v1', gender); } catch (e) {}

    var wasActive = active;
    var savedPosition = avatar ? avatar.position.clone() : null;
    var savedYaw = avatar ? avatar.rotation.y : orbit.yaw;
    disposeAvatar();
    buildAvatar();
    if (!avatar) return;
    if (savedPosition) avatar.position.copy(savedPosition);
    avatar.rotation.y = savedYaw;
    avatar.visible = wasActive;
    applyPose();
    if (photo.img) updateHeadTexture();
    updateGenderButtons();
    updatePoseButtons();
    if (wasActive) {
      resizeStage();
      updateCamera();
      scheduleMask(80);
    }
  }

  function setAvatarTurn(deg) {
    var n = Number(deg);
    if (!isFinite(n)) return;
    avatarTurn = n * Math.PI / 180;
    if (avatar) avatar.rotation.y = avatarYaw + avatarTurn;
    syncCameraInputs();
    scheduleMask(30);
  }

  function distanceToNPC() {
    var p = C.camera.position;
    var n = npc ? npc.position : NPC_POS;
    return Math.hypot(p.x - n.x, p.z - n.z);
  }

  function horizontalForward() {
    var v = new C.camera.position.constructor();
    C.camera.getWorldDirection(v);
    v.y = 0;
    if (v.lengthSq() < 0.0001) v.set(0, 0, -1);
    return v.normalize();
  }

  function nearestSpot() {
    if (!following) return null;
    var p = C.camera.position;
    var best = null;
    var bestD = Infinity;
    PHOTO_SPOTS.forEach(function (s) {
      var d = Math.hypot(p.x - s.x, p.z - s.z);
      if (d < s.r && d < bestD) {
        best = s;
        bestD = d;
      }
    });
    return best;
  }

  function setMarkersVisible(v) {
    spotMarkers.forEach(function (m) { m.visible = v; });
    if (followPillEl) followPillEl.classList.toggle('show', !!v && !active);
  }

  function startFollowing() {
    if (!npc) return;
    following = true;
    awaitResume = false;
    currentSpot = null;
    closeDialog();
    npc.visible = true;
    // 不立刻瞬移到身后，也不按相机朝向绕圈；保留对话结束位置，再按玩家与摄影师的实际距离慢慢调整。
    var dx0 = C.camera.position.x - npc.position.x;
    var dz0 = C.camera.position.z - npc.position.z;
    if (Math.hypot(dx0, dz0) > 0.001) npc.rotation.y = Math.atan2(dx0, dz0);
    setMarkersVisible(true);
    showTip('跟着黄色景点光圈走，到位置后按 E 拍照');
    tipAction = null;
    setTimeout(function () { if (following && !currentSpot) hideTip(); }, 3600);
  }

  function stopFollowing() {
    following = false;
    currentSpot = null;
    setMarkersVisible(false);
    hideTip();
    tipAction = null;
  }

  function updateFollow(dt, t) {
    if (!npc) return;
    var p = C.camera.position;

    // 只根据玩家位置做径向距离保持；玩家转视角不会改变目标点，摄影师不会绕着玩家转。
    var awayX = npc.position.x - p.x;
    var awayZ = npc.position.z - p.z;
    var dist = Math.hypot(awayX, awayZ);
    if (dist < 0.001) {
      awayX = 0;
      awayZ = 1;
      dist = 1;
    }
    var radialX = awayX / dist;
    var radialZ = awayZ / dist;
    var tx = p.x + radialX * FOLLOW_DIST;
    var tz = p.z + radialZ * FOLLOW_DIST;
    var dx = tx - npc.position.x;
    var dz = tz - npc.position.z;
    var moveDist = Math.hypot(dx, dz);
    var moving = moveDist > FOLLOW_DEADZONE;

    if (dist > FOLLOW_TELEPORT) {
      npc.position.set(tx, 0, tz);
    } else if (moving) {
      var k = 1 - Math.exp(-dt * FOLLOW_LERP);
      var step = Math.min(moveDist * k, FOLLOW_SPEED * dt);
      npc.position.x += dx / moveDist * step;
      npc.position.z += dz / moveDist * step;
    }

    // 朝向只跟随玩家的实际位置变化，不跟随相机转身。
    var faceX = p.x - npc.position.x;
    var faceZ = p.z - npc.position.z;
    if (Math.hypot(faceX, faceZ) > 0.001) {
      var targetYaw = Math.atan2(faceX, faceZ);
      var dy = Math.atan2(Math.sin(targetYaw - npc.rotation.y), Math.cos(targetYaw - npc.rotation.y));
      npc.rotation.y += dy * Math.min(1, dt * 5);
    }
    npc.position.y = moving ? Math.abs(Math.sin(t * 0.010)) * 0.045 : 0;

    spotMarkers.forEach(function (m, i) {
      if (!m.visible) return;
      var pulse = 1 + Math.sin(t * 0.004 + i) * 0.045;
      m.userData.disc.scale.set(pulse, 1, pulse);
      m.userData.inner.rotation.y += dt * 0.8;
      m.userData.label.quaternion.copy(C.camera.quaternion);
    });

    var spot = nearestSpot();
    currentSpot = spot;
    if (spot) {
      showTip('<span class="key">E</span>在「' + spot.name + '」拍照');
      tipAction = function () { enterPhotoMode(spot); };
    } else if (!awaitResume) {
      hideTip();
      tipAction = null;
    }
  }

  function controlLocked() {
    return !!document.pointerLockElement ||
      document.body.classList.contains('locked') ||
      document.body.classList.contains('is-touch');
  }

  function otherUiBusy() {
    var b = document.body.classList;
    return b.contains('running') || b.contains('bball-active') || b.contains('fan-active') ||
      b.contains('snow-active') || b.contains('farm-dialog') || b.contains('dh-minigame');
  }

  function clearMoveKeys() {
    try {
      if (C.keys) {
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].forEach(function (k) {
          C.keys[k] = false;
        });
      }
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD' }));
    } catch (e) {}
  }

  function showTip(html) {
    if (!tipEl) return;
    tipEl.innerHTML = html;
    tipEl.style.display = 'block';
  }

  function hideTip() {
    if (tipEl) tipEl.style.display = 'none';
  }

  function renderDialog() {
    if (!dialogEl) return;
    if (following) {
      dialogEl.querySelector('.dh-photo-card').innerHTML =
        '<h2>📷 摄影师跟随中</h2>' +
        '<p>我跟着你走。地面上的黄色光圈是推荐景点，走到光圈后按 <b>E</b> 或点击提示就能开拍。' +
        '你也可以先结束跟随，之后再到主楼前找我。</p>' +
        '<div class="dh-photo-actions">' +
        '<button class="dh-btn red" data-action="stop-follow" type="button">结束跟随</button>' +
        '<button class="dh-btn blue" data-action="close" type="button">继续选景</button>' +
        '</div>';
    } else {
      dialogEl.querySelector('.dh-photo-card').innerHTML =
        '<h2>📷 校园照相馆</h2>' +
        '<p>想拍照的时候，我可以陪你逛校园 —— 主楼、校门、菜园、水池、操场，每个景点都留着一个拍照光圈。' +
        '挑好喜欢的姿势站定，再上传一张自己的大头贴，最后合成校园留念照片。' +
        '（照片只在你的设备上处理，不会离开本机。）</p>' +
        '<div class="dh-photo-actions">' +
        '<button class="dh-btn secondary" data-action="close" type="button">先不拍</button>' +
        '<button class="dh-btn blue" data-action="start-follow" type="button">带我选景</button>' +
        '</div>';
    }
  }

  function openDialog() {
    if (active) return;
    dialogOpen = true;
    awaitResume = false;
    document.body.classList.add('dh-photo-dialog');
    renderDialog();
    if (dialogEl) dialogEl.classList.add('show');
    hideTip();
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    clearMoveKeys();
  }

  function closeDialog() {
    dialogOpen = false;
    document.body.classList.remove('dh-photo-dialog');
    if (dialogEl) dialogEl.classList.remove('show');
  }

  function enterPhotoMode(spot) {
    if (!avatar) return;
    spot = spot || currentSpot;
    currentSpot = spot || null;
    closeDialog();
    active = true;
    awaitResume = false;
    document.body.classList.add('photo-active', 'dh-minigame');
    if (modeEl) modeEl.classList.add('show');
    if (npc) npc.visible = false;
    setMarkersVisible(false);
    hideTip();
    if (followPillEl) followPillEl.classList.remove('show');
    var label = modeEl && modeEl.querySelector('#dhPhotoTopLabel');
    if (label) label.textContent = spot ? ('校园照相馆 · ' + spot.name) : '校园照相馆 · 自由拍照';
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    clearMoveKeys();
    if (C.controls) {
      C.controls.enabled = false;
      if (typeof C.controls.update === 'function' && !C.controls.__dhPhotoPatched) {
        var originalUpdate = C.controls.update.bind(C.controls);
        C.controls.__dhPhotoPatched = true;
        C.controls.update = function () {
          if (active) return false;
          return originalUpdate();
        };
      }
    }
    if (C.composer && typeof C.composer.render === 'function' && !C.composer.__dhPhotoPatched) {
      var originalComposerRender = C.composer.render.bind(C.composer);
      C.composer.__dhPhotoPatched = true;
      C.composer.render = function (delta) {
        if (active) updateCamera();
        return originalComposerRender(delta);
      };
    }

    var cam = C.camera;
    // 隐藏挂在第一人称相机上的菜篮/手持道具，避免它们挡住角色或被拍进成片。
    cam.visible = false;
    orbit.pitch = 0.06;
    orbit.dist = 4.4;
    avatarTurn = 0;
    if (spot) {
      orbit.yaw = spot.yaw || 0;
      avatarYaw = orbit.yaw;
      avatarGroundY = spot.y || 0;
      avatar.position.set(spot.x, avatarGroundY, spot.z);
    } else {
      var dir = horizontalForward();
      orbit.yaw = Math.atan2(-dir.x, -dir.z);
      avatarYaw = orbit.yaw;
      avatarGroundY = 0;
      avatar.position.set(
        cam.position.x + dir.x * 2.35,
        avatarGroundY,
        cam.position.z + dir.z * 2.35
      );
    }
    syncCameraInputs();
    avatar.visible = true;
    setPose(currentPose);
    resizeStage();
    updateCamera();
    scheduleMask(80);
    scheduleMask(360);
  }

  function resumeWalkLock() {
    if (!document.body.classList.contains('walking')) return;
    clearMoveKeys();
    try {
      if (!document.body.classList.contains('is-touch') && C.renderer && C.renderer.domElement.requestPointerLock) {
        var p = C.renderer.domElement.requestPointerLock();
        if (p && p.catch) p.catch(function () { showResumeHint(); });
      }
    } catch (e) {
      showResumeHint();
    }
  }

  function showResumeHint() {
    if (!document.body.classList.contains('walking') || document.body.classList.contains('is-touch')) return;
    awaitResume = true;
    showTip('点击继续漫游');
    tipAction = resumeWalkLock;
  }

  function exitPhotoMode() {
    active = false;
    currentSpot = null;
    document.body.classList.remove('photo-active', 'dh-minigame');
    if (modeEl) modeEl.classList.remove('show');
    if (avatar) avatar.visible = false;
    if (C.camera) C.camera.visible = true;
    if (npc) npc.visible = following;
    setMarkersVisible(following);
    if (C.controls) C.controls.enabled = !document.body.classList.contains('walking');
    clearMoveKeys();
    hideTip();
    tipAction = null;
    if (following) {
      // 退出按钮本身是用户手势，尝试立刻恢复第一人称指针锁；失败则显示点击继续。
      setTimeout(function () {
        if (document.pointerLockElement || document.body.classList.contains('is-touch')) {
          awaitResume = false;
        } else {
          showResumeHint();
        }
      }, 120);
      resumeWalkLock();
    }
  }

  function updateCamera() {
    if (!active || !avatar) return;
    var cam = C.camera;
    cam.visible = false;
    var target = avatar.position;
    var cp = Math.cos(orbit.pitch);
    var cameraY = orbit.targetY + poseLift * 0.38;
    cam.position.set(
      target.x + Math.sin(orbit.yaw) * orbit.dist * cp,
      cameraY + Math.sin(orbit.pitch) * orbit.dist,
      target.z + Math.cos(orbit.yaw) * orbit.dist * cp
    );
    cam.lookAt(target.x, cameraY, target.z);
    avatar.rotation.y = avatarYaw + avatarTurn;
  }

  function scheduleMask(delay) {
    clearTimeout(maskTimer);
    maskTimer = setTimeout(function () {
      var now = performance.now();
      if (now - lastMaskAt < 40) {
        scheduleMask(80);
        return;
      }
      refreshMask(false);
    }, delay == null ? 90 : delay);
  }

  function ensureMaskTarget(w, h) {
    var src = C.composer && C.composer.renderTarget1;
    var RT = maskRT ? maskRT.constructor : (src ? src.constructor : null);
    if (!RT || !src) return false;
    if (!maskRT || maskRT.width !== w || maskRT.height !== h) {
      if (maskRT) maskRT.dispose();
      maskRT = new RT(w, h, {
        minFilter: 9729,
        magFilter: 9729,
        format: 1023,
        type: 1009,
        depthBuffer: true,
        stencilBuffer: false
      });
    }
    return true;
  }

  function refreshMask(fullRes) {
    if (!active || !avatar || !C) return null;
    var renderer = C.renderer;
    var W = renderer.domElement.width;
    var H = renderer.domElement.height;
    var scale = fullRes ? 1 : 0.5;
    var w = Math.max(64, Math.floor(W * scale));
    var h = Math.max(64, Math.floor(H * scale));
    if (!ensureMaskTarget(w, h)) return null;

    if (!maskMaterial) {
      maskMaterial = new T.MeshBasicMaterial({ color: 0xffffff, side: 2 });
    }
    var oldTarget = renderer.getRenderTarget();
    var oldOverride = scene.overrideMaterial;
    var oldMask = C.camera.layers.mask;
    var oldPatchVisible = photoPatch ? photoPatch.visible : false;
    var accessoryStates = [];
    if (headGroup) {
      headGroup.children.forEach(function (o) {
        if (o.userData && o.userData.headAccessory) {
          accessoryStates.push([o, o.visible]);
          o.visible = !o.userData.maskExclude;
        }
      });
    }
    var ColorCtor = maskMaterial.color.constructor;
    var oldClearColor = renderer.getClearColor(new ColorCtor());
    var oldClearAlpha = renderer.getClearAlpha();

    try {
      avatar.visible = true;
      // 遮罩使用原始头部几何，避免曲面贴片的方形 UV 边界影响黄色头轮廓。
      if (photoPatch) photoPatch.visible = false;
      avatar.updateMatrixWorld(true);
      C.camera.updateMatrixWorld(true);
      scene.overrideMaterial = maskMaterial;
      C.camera.layers.set(headGroup ? 2 : 1);
      renderer.setRenderTarget(maskRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, true);
      var infoBefore = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      renderer.render(scene, C.camera);
      var infoAfter = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };

      var pixels = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(maskRT, 0, 0, w, h, pixels);
      var rawAlpha = 0;
      var firstPixel = -1;
      for (var pi = 3; pi < pixels.length; pi += 4) {
        if (pixels[pi] > 20) {
          rawAlpha++;
          if (firstPixel < 0) firstPixel = pi - 3;
        }
      }

      var img = maskCanvas.getContext('2d').createImageData(w, h);
      var edge = edgeCanvas.getContext('2d');
      edgeCanvas.width = w;
      edgeCanvas.height = h;
      edge.clearRect(0, 0, w, h);
      var edgeImg = edge.createImageData(w, h);
      var minX = w, minY = h, maxX = 0, maxY = 0;

      function alphaAt(x, y) {
        if (x < 0 || y < 0 || x >= w || y >= h) return 0;
        return pixels[((h - 1 - y) * w + x) * 4 + 3];
      }

      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
          var si = ((h - 1 - y) * w + x) * 4;
          var di = (y * w + x) * 4;
          var a = pixels[si + 3];
          if (a > 90) {
            img.data[di] = 255; img.data[di + 1] = 255; img.data[di + 2] = 255; img.data[di + 3] = 255;
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;

            var boundary = alphaAt(x - 1, y) < 90 || alphaAt(x + 1, y) < 90 ||
              alphaAt(x, y - 1) < 90 || alphaAt(x, y + 1) < 90;
            if (boundary && ((x + y + Math.floor(performance.now() / 180)) % 14) < 8) {
              edgeImg.data[di] = 255;
              edgeImg.data[di + 1] = 214;
              edgeImg.data[di + 2] = 88;
              edgeImg.data[di + 3] = 255;
            }
          }
        }
      }
      maskCanvas.width = w;
      maskCanvas.height = h;
      maskCanvas.getContext('2d').putImageData(img, 0, 0);
      edge.putImageData(edgeImg, 0, 0);

      if (maxX > minX && maxY > minY) {
        var sx = W / w, sy = H / h;
        var bx = (minX + maxX) / 2 * sx;
        var by = (minY + maxY) / 2 * sy;
        var bw = (maxX - minX) * sx;
        var bh = (maxY - minY) * sy;
        // 头部屏幕包围盒只用于把拖动距离换算成贴图 UV 距离；贴图本身长在 3D 脑袋上。
        headScreen = { cx: bx, cy: by, w: bw, h: bh };
        photo.cx = bx;
        photo.cy = by;
        photo.baseW = Math.max(80, bw);
        photo.baseH = Math.max(80, bh);
        photo.hasBBox = true;
      }
      lastMaskAt = performance.now();
      drawStage();
      return {
        w: w, h: h, bbox: [minX, minY, maxX, maxY], rawAlpha: rawAlpha, firstPixel: firstPixel,
        avatar: {
          position: avatar.position.toArray(),
          visible: avatar.visible,
          layerMask: avatar.children[0] ? avatar.children[0].layers.mask : null,
          cameraMask: C.camera.layers.mask,
          childCount: avatar.children.length
        },
        render: {
          before: infoBefore,
          after: infoAfter,
          target: { w: maskRT.width, h: maskRT.height, format: maskRT.texture.format, type: maskRT.texture.type, samples: maskRT.samples },
          autoClear: renderer.autoClear
        }
      };
    } catch (e) {
      console.warn('[photo] mask failed', e);
      return { error: String(e && e.message || e) };
    } finally {
      renderer.setRenderTarget(oldTarget);
      renderer.setClearColor(oldClearColor, oldClearAlpha);
      C.camera.layers.mask = oldMask;
      scene.overrideMaterial = oldOverride;
      if (photoPatch) photoPatch.visible = oldPatchVisible;
      accessoryStates.forEach(function (pair) { pair[0].visible = pair[1]; });
    }
  }

  function updateHeadTexture() {
    if (!headCanvas || !headTexture) return;
    var ctx = headCanvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, HEAD_TEX, HEAD_TEX);

    if (photo.img) {
      var img = photo.img;
      var cover = Math.max(HEAD_TEX / img.width, HEAD_TEX / img.height);
      var baseW = img.width * cover;
      var baseH = img.height * cover;
      var cx = HEAD_TEX / 2;
      var cy = HEAD_TEX * 0.508;
      var rx = HEAD_TEX * 0.430;
      var ry = HEAD_TEX * 0.474;

      function headOvalPath() {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      }

      // 先按头部椭圆裁剪，避免照片矩形边角和肩部背景贴到脖子上。
      ctx.save();
      headOvalPath();
      ctx.clip();
      ctx.translate(cx + photo.tx, cy + photo.ty);
      ctx.rotate(photo.rot);
      ctx.scale(photo.flip * photo.scale * photo.sx, photo.scale * photo.sy);
      ctx.drawImage(img, -baseW / 2, -baseH / 2, baseW, baseH);
      ctx.restore();

      // 轻微球面明暗，让平面大头贴更像包在圆脑袋上。
      ctx.save();
      headOvalPath();
      ctx.clip();
      var shade = ctx.createRadialGradient(
        HEAD_TEX * 0.40, HEAD_TEX * 0.32, HEAD_TEX * 0.08,
        HEAD_TEX * 0.50, HEAD_TEX * 0.52, HEAD_TEX * 0.58
      );
      shade.addColorStop(0, 'rgba(255,255,255,.12)');
      shade.addColorStop(0.52, 'rgba(255,255,255,0)');
      shade.addColorStop(1, 'rgba(24,12,8,.22)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, HEAD_TEX, HEAD_TEX);
      ctx.restore();
    }

    headTexture.needsUpdate = true;
    if (headGroup) {
      headGroup.children.forEach(function (o) {
        if (!o.userData || !o.userData.headAccessory) return;
        // 发帽、马尾和发绳属于角色发型，贴大头贴时也保留，避免变成光头。
        o.visible = !photo.img || !!o.userData.keepWithPhoto;
      });
    }
    if (photoPatch) {
      photoPatch.visible = !!photo.img;
      photoPatch.material.opacity = photo.opacity;
    }
  }

  function composeLayer(W, H, withOutline) {
    var out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    var ctx = out.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    // 照片已经作为 3D 曲面贴图渲染，这里只保留黄色头部虚线作为调整引导。
    if (withOutline && edgeCanvas.width) {
      ctx.save();
      ctx.shadowColor = 'rgba(255,190,60,.9)';
      ctx.shadowBlur = 8;
      ctx.drawImage(edgeCanvas, 0, 0, W, H);
      ctx.restore();
    }
    return out;
  }

  function drawStage() {
    if (!stage || !active) return;
    var W = stage.width, H = stage.height;
    stageCtx.clearRect(0, 0, W, H);
    var layer = composeLayer(W, H, true);
    stageCtx.drawImage(layer, 0, 0);
  }

  function resizeStage() {
    if (!stage || !C) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    var w = Math.floor(window.innerWidth * dpr);
    var h = Math.floor(window.innerHeight * dpr);
    if (stage.width !== w || stage.height !== h) {
      stage.width = w;
      stage.height = h;
    }
    scheduleMask(60);
  }

  function setPhotoFromURL(url, name) {
    var img = new Image();
    img.onload = function () {
      photo.img = img;
      photo.name = name || 'photo';
      photo.scale = 1;
      photo.rot = 0;
      photo.sx = 1;
      photo.sy = 1;
      photo.flip = 1;
      photo.opacity = 1;
      photo.tx = 0;
      photo.ty = 0;
      photo.hasBBox = false;
      syncPhotoInputs();
      updateHeadTexture();
      refreshMask(false);
    };
    img.onerror = function () { alert('图片读取失败，请换一张照片。'); };
    img.src = url;
  }

  function capture() {
    if (!active) return;
    var renderer = C.renderer;
    try {
      refreshMask(true);
      var W = renderer.domElement.width;
      var H = renderer.domElement.height;
      updateCamera();
      if (C.composer && C.composer.render) C.composer.render();
      else renderer.render(scene, C.camera);

      var out = document.createElement('canvas');
      out.width = W;
      out.height = H;
      var ctx = out.getContext('2d');
      ctx.drawImage(renderer.domElement, 0, 0, W, H);

      var layer = composeLayer(W, H, false);
      ctx.drawImage(layer, 0, 0);
      drawPhotoFrame(ctx, W, H);

      var a = document.createElement('a');
      var stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
      a.download = 'dehui-photo-' + stamp + '.png';
      a.href = out.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      a.remove();

      refreshMask(false);
      flashShutter();
      return true;
    } catch (e) {
      console.error('[photo] capture failed', e);
      alert('出片失败：' + (e && e.message ? e.message : e));
      return false;
    }
  }

  function drawPhotoFrame(ctx, W, H) {
    var m = Math.round(W * 0.028);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,248,224,.96)';
    ctx.lineWidth = Math.max(8, W * 0.012);
    ctx.strokeRect(m, m, W - m * 2, H - m * 2);

    var barH = Math.max(74, H * 0.085);
    var g = ctx.createLinearGradient(0, H - barH - m * 2, 0, H);
    g.addColorStop(0, 'rgba(20,24,32,0)');
    g.addColorStop(1, 'rgba(20,24,32,.72)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H - barH * 1.8, W, barH * 1.8);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff6d8';
    ctx.font = '900 ' + Math.round(W * 0.030) + 'px "Microsoft YaHei",sans-serif';
    ctx.fillText('德惠市实验小学 · 校园照相馆', m * 1.6, H - barH * 1.05);
    ctx.fillStyle = 'rgba(255,232,170,.9)';
    ctx.font = '700 ' + Math.round(W * 0.017) + 'px "Microsoft YaHei",sans-serif';
    var date = new Date().toLocaleDateString('zh-CN');
    ctx.fillText(date + '  ·  大头贴包裹纪念版', m * 1.6, H - barH * 0.52);

    ctx.textAlign = 'right';
    ctx.font = '800 ' + Math.round(W * 0.022) + 'px "Microsoft YaHei",sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('📷 DH PHOTO', W - m * 1.6, H - barH * 0.82);
    ctx.restore();
  }

  function flashShutter() {
    var f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:10003;opacity:.9;pointer-events:none;transition:opacity .35s';
    document.body.appendChild(f);
    requestAnimationFrame(function () { f.style.opacity = '0'; });
    setTimeout(function () { f.remove(); }, 420);
  }

  function updatePoseButtons() {
    if (!modeEl) return;
    modeEl.querySelectorAll('[data-pose]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.pose === currentPose);
      if (b.dataset.pose === 'bouquet') {
        b.textContent = gender === 'girl' ? '💐 捧花' : '🏀 篮球';
      }
    });
  }

  function updateGenderButtons() {
    if (!modeEl) return;
    modeEl.querySelectorAll('[data-gender]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.gender === gender);
    });
  }

  function syncCameraInputs() {
    if (!modeEl) return;
    var yaw = modeEl.querySelector('#dhCamYaw');
    var turn = modeEl.querySelector('#dhAvatarYaw');
    var pitch = modeEl.querySelector('#dhCamPitch');
    var dist = modeEl.querySelector('#dhCamDist');
    var yawDeg = Math.round(orbit.yaw * 180 / Math.PI);
    var turnDeg = Math.round(avatarTurn * 180 / Math.PI);
    var pitchDeg = Math.round(orbit.pitch * 180 / Math.PI);
    if (yaw) yaw.value = String(yawDeg);
    if (turn) turn.value = String(turnDeg);
    if (pitch) pitch.value = String(pitchDeg);
    if (dist) dist.value = orbit.dist.toFixed(1);
    setCameraLabel('dhCamYawVal', yawDeg + '°');
    setCameraLabel('dhAvatarYawVal', turnDeg + '°');
    setCameraLabel('dhCamPitchVal', pitchDeg + '°');
    setCameraLabel('dhCamDistVal', orbit.dist.toFixed(1));
  }

  function setCameraLabel(id, text) {
    var el = modeEl && modeEl.querySelector('#' + id);
    if (el) el.textContent = text;
  }

  function syncPhotoInputs() {
    if (!modeEl) return;
    var map = {
      dhScale: photo.scale,
      dhRotate: photo.rot * 180 / Math.PI,
      dhSX: photo.sx,
      dhSY: photo.sy,
      dhOpacity: photo.opacity
    };
    Object.keys(map).forEach(function (id) {
      var el = modeEl.querySelector('#' + id);
      if (el) el.value = map[id];
      var out = modeEl.querySelector('#' + id + 'Val');
      if (out) out.textContent = formatInput(id, map[id]);
    });
    var flip = modeEl.querySelector('#dhFlip');
    if (flip) flip.classList.toggle('on', photo.flip < 0);
  }

  function formatInput(id, v) {
    if (id === 'dhRotate') return Math.round(v) + '°';
    if (id === 'dhOpacity') return Math.round(v * 100) + '%';
    return Number(v).toFixed(2);
  }

  function buildUI() {
    var style = document.createElement('style');
    style.id = 'dh-photo-style';
    style.textContent = [
      '#dhPhotoTip{position:fixed;z-index:9000;left:50%;bottom:118px;transform:translateX(-50%);',
      'display:none;padding:11px 18px;border-radius:999px;background:rgba(28,32,44,.82);color:#fff3cf;',
      'font:800 15px/1.2 "Microsoft YaHei",sans-serif;box-shadow:0 12px 34px rgba(0,0,0,.32);',
      'border:1px solid rgba(255,214,104,.45);cursor:pointer;white-space:nowrap;backdrop-filter:blur(12px)}',
      '#dhPhotoTip .key{display:inline-grid;place-items:center;min-width:24px;height:24px;margin-right:7px;padding:0 6px;',
      'border-radius:7px;background:#ffd166;color:#263238;font-weight:900}',
      '#dhFollowPill{position:fixed;z-index:9000;top:18px;left:50%;transform:translate(-50%,-8px);display:none;align-items:center;gap:10px;',
      'padding:9px 12px 9px 16px;border-radius:999px;background:rgba(28,32,44,.76);color:#fff3cf;',
      'font:900 13px/1 "Microsoft YaHei";border:1px solid rgba(255,214,104,.38);backdrop-filter:blur(12px);opacity:0;transition:.2s}',
      '#dhFollowPill.show{display:flex;opacity:1;transform:translate(-50%,0)}',
      '#dhFollowStop{border:0;border-radius:999px;padding:7px 11px;background:rgba(255,255,255,.13);color:#fff;cursor:pointer;font:900 12px "Microsoft YaHei"}',
      '#dhPhotoDialog{position:fixed;inset:0;z-index:10001;display:none;align-items:center;justify-content:center;',
      'background:rgba(12,16,24,.48);backdrop-filter:blur(5px);padding:20px}',
      '#dhPhotoDialog.show{display:flex}',
      '.dh-photo-card{width:min(440px,94vw);border-radius:24px;padding:26px 26px 22px;color:#fff4d8;',
      'background:linear-gradient(160deg,rgba(43,58,88,.97),rgba(28,34,52,.97));border:1px solid rgba(255,214,104,.35);',
      'box-shadow:0 28px 90px rgba(0,0,0,.45);font-family:"Microsoft YaHei",sans-serif}',
      '.dh-photo-card h2{margin:0 0 10px;font-size:25px}.dh-photo-card p{margin:0 0 20px;line-height:1.7;color:#d9e4f5;font-size:14px}',
      '.dh-photo-actions{display:flex;gap:12px;justify-content:flex-end;flex-wrap:wrap}',
      '.dh-btn{border:0;border-radius:999px;padding:11px 18px;font:900 14px "Microsoft YaHei";cursor:pointer;',
      'color:#263238;background:#ffd166;box-shadow:0 8px 20px rgba(255,190,70,.25)}',
      '.dh-btn.secondary{background:rgba(255,255,255,.12);color:#fff4d8;box-shadow:none}',
      '.dh-btn.blue{background:linear-gradient(135deg,#67b7ff,#4779e6);color:#fff}',
      '.dh-btn.red{background:linear-gradient(135deg,#ff8a70,#e8503f);color:#fff}',
      '#dhPhotoMode{position:fixed;inset:0;z-index:10000;display:none;overflow:hidden;background:transparent}',
      '#dhPhotoMode.show{display:block}',
      '#dhPhotoStage{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab}',
      '#dhPhotoStage:active{cursor:grabbing}',
      '.dh-photo-top{position:absolute;top:14px;left:14px;right:14px;display:flex;justify-content:space-between;gap:10px;pointer-events:none}',
      '.dh-photo-pill{pointer-events:auto;border:1px solid rgba(255,255,255,.16);background:rgba(20,26,38,.68);',
      'color:#fff3cf;border-radius:999px;padding:10px 15px;font:900 13px "Microsoft YaHei";backdrop-filter:blur(14px)}',
      '#dhPhotoExit{pointer-events:auto;position:relative;z-index:2}',
      '.dh-photo-panel{position:absolute;left:14px;bottom:14px;width:min(390px,calc(100vw - 28px));max-height:52vh;overflow:auto;',
      'padding:15px;border-radius:22px;background:rgba(20,26,38,.76);border:1px solid rgba(255,255,255,.14);',
      'box-shadow:0 18px 60px rgba(0,0,0,.42);backdrop-filter:blur(16px);color:#eaf2ff;font-family:"Microsoft YaHei";',
      'scrollbar-width:thin}',
      '.dh-group{margin-bottom:13px}.dh-group h3{margin:0 0 8px;font-size:13px;color:#ffd166;letter-spacing:.5px}',
      '.dh-row{display:flex;flex-wrap:wrap;gap:7px;align-items:center}',
      '.dh-row + .dh-row{margin-top:8px}',
      '.dh-mini{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.09);color:#eef5ff;',
      'border-radius:12px;padding:8px 10px;font:800 12px "Microsoft YaHei";cursor:pointer}',
      '.dh-mini.on{background:linear-gradient(135deg,#ffd166,#ff9f43);color:#263238;border-color:transparent}',
      '.dh-slider{display:grid;grid-template-columns:58px 1fr 48px;gap:8px;align-items:center;width:100%;margin:7px 0;font-size:12px}',
      '.dh-slider input{width:100%;accent-color:#ffd166}',
      '.dh-slider b{text-align:right;color:#cfe0f7;font-weight:800}',
      '.dh-shutter{position:absolute;right:22px;bottom:28px;width:78px;height:78px;border-radius:50%;border:7px solid rgba(255,255,255,.9);',
      'background:radial-gradient(circle,#ff7b68 0 58%,#b92d2b 60% 100%);cursor:pointer;box-shadow:0 16px 40px rgba(0,0,0,.45)}',
      '.dh-shutter:active{transform:scale(.94)}',
      '.dh-hint{font-size:11px;line-height:1.55;color:#b9c8df;margin:7px 0 0}',
      '@media(max-width:720px){.dh-photo-panel{max-height:46vh;padding:12px}.dh-shutter{right:16px;bottom:calc(46vh + 22px);width:64px;height:64px;border-width:6px}}',
      'body.dh-photo-dialog #pauseMask,body.dh-photo-dialog #exitWalk,',
      'body.photo-active #weatherBar,body.photo-active #viewbar,body.photo-active #walkEntryRow,',
      'body.photo-active #exitWalk,body.photo-active #pauseMask,body.photo-active #dhPerfBtn,',
      'body.photo-active #dhTouchUI,body.photo-active #dhFarmHUD,body.photo-active #dhFarmTip,',
      'body.photo-active #dhInteract,body.photo-active #dhBigMap,body.photo-active #dhMapBtn,',
      'body.photo-active #dhFollowPill,body.photo-active #minimap,body.photo-active .dh-map-wrap{display:none!important}'
    ].join('\n');
    document.head.appendChild(style);

    tipEl = document.createElement('div');
    tipEl.id = 'dhPhotoTip';
    document.body.appendChild(tipEl);

    followPillEl = document.createElement('div');
    followPillEl.id = 'dhFollowPill';
    followPillEl.innerHTML = '<span>📷 摄影师跟随中 · 找黄色景点光圈</span><button id="dhFollowStop" type="button">结束</button>';
    document.body.appendChild(followPillEl);
    followPillEl.querySelector('#dhFollowStop').addEventListener('click', stopFollowing);

    dialogEl = document.createElement('div');
    dialogEl.id = 'dhPhotoDialog';
    dialogEl.innerHTML =
      '<div class="dh-photo-card">' +
      '<h2>📷 校园照相馆</h2>' +
      '<p>想拍照的时候，我可以陪你逛校园 —— 主楼、校门、菜园、水池、操场，每个景点都留着一个拍照光圈。' +
      '挑好喜欢的姿势站定，再上传一张自己的大头贴，最后合成校园留念照片。' +
      '（照片只在你的设备上处理，不会离开本机。）</p>' +
      '<div class="dh-photo-actions">' +
      '<button class="dh-btn secondary" id="dhPhotoLater" type="button">先不拍</button>' +
      '<button class="dh-btn blue" id="dhPhotoStart" type="button">开始拍照</button>' +
      '</div></div>';
    document.body.appendChild(dialogEl);

    modeEl = document.createElement('div');
    modeEl.id = 'dhPhotoMode';
    modeEl.innerHTML =
      '<canvas id="dhPhotoStage"></canvas>' +
      '<div class="dh-photo-top"><div class="dh-photo-pill" id="dhPhotoTopLabel">校园照相馆 · 上传大头贴包到圆脑袋</div>' +
      '<button class="dh-btn red" id="dhPhotoExit" type="button">退出</button></div>' +
      '<div class="dh-photo-panel">' +
      '<div class="dh-group"><h3>1. 性别与姿势</h3>' +
      '<div class="dh-row" id="dhGenders"></div>' +
      '<div class="dh-row" id="dhPoses" style="margin-top:8px"></div></div>' +
      '<div class="dh-group"><h3>2. 相机与转身</h3>' +
      '<label class="dh-slider"><span>镜头环绕</span><input id="dhCamYaw" type="range" min="-180" max="180" value="0"><b id="dhCamYawVal">0°</b></label>' +
      '<label class="dh-slider"><span>角色转身</span><input id="dhAvatarYaw" type="range" min="-180" max="180" value="0"><b id="dhAvatarYawVal">0°</b></label>' +
      '<label class="dh-slider"><span>俯仰</span><input id="dhCamPitch" type="range" min="-25" max="35" value="5"><b id="dhCamPitchVal">5°</b></label>' +
      '<label class="dh-slider"><span>远近</span><input id="dhCamDist" type="range" min="2.6" max="8.5" step="0.1" value="4.7"><b id="dhCamDistVal">4.7</b></label>' +
      '</div>' +
      '<div class="dh-group"><h3>3. 大头贴</h3>' +
      '<div class="dh-row">' +
      '<button class="dh-btn blue" id="dhUpload" type="button">选择头部照片</button>' +
      '<button class="dh-mini" id="dhFlip" type="button">↔ 翻转</button>' +
      '<button class="dh-mini" id="dhResetPhoto" type="button">复位</button>' +
      '</div>' +
      '<input id="dhFile" type="file" accept="image/*" style="display:none">' +
      '<label class="dh-slider"><span>大小</span><input id="dhScale" type="range" min="0.4" max="2.6" step="0.01" value="1"><b id="dhScaleVal">1.00</b></label>' +
      '<label class="dh-slider"><span>旋转</span><input id="dhRotate" type="range" min="-180" max="180" step="1" value="0"><b id="dhRotateVal">0°</b></label>' +
      '<label class="dh-slider"><span>横向</span><input id="dhSX" type="range" min="0.4" max="2.4" step="0.01" value="1"><b id="dhSXVal">1.00</b></label>' +
      '<label class="dh-slider"><span>纵向</span><input id="dhSY" type="range" min="0.4" max="2.4" step="0.01" value="1"><b id="dhSYVal">1.00</b></label>' +
      '<label class="dh-slider"><span>透明</span><input id="dhOpacity" type="range" min="0.25" max="1" step="0.01" value="1"><b id="dhOpacityVal">100%</b></label>' +
      '<p class="dh-hint">只需上传头部照片；可直接在画面上拖动、滚轮缩放。黄色虚线是头部范围，成片不会保留虚线，身体保持原 3D 模型。</p>' +
      '</div></div>' +
      '<button class="dh-shutter" id="dhShutter" type="button" aria-label="拍摄"></button>';
    document.body.appendChild(modeEl);

    stage = modeEl.querySelector('#dhPhotoStage');
    stageCtx = stage.getContext('2d');
    fileInput = modeEl.querySelector('#dhFile');

    var genderRow = modeEl.querySelector('#dhGenders');
    [['boy', '👦 男生'], ['girl', '👧 女生']].forEach(function (item) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dh-mini';
      b.dataset.gender = item[0];
      b.textContent = item[1];
      b.addEventListener('click', function () { setGender(item[0]); });
      genderRow.appendChild(b);
    });

    var poseRow = modeEl.querySelector('#dhPoses');
    Object.keys(POSES).forEach(function (key) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dh-mini';
      b.dataset.pose = key;
      b.textContent = POSES[key].label;
      b.addEventListener('click', function () { setPose(key); });
      poseRow.appendChild(b);
    });
    updateGenderButtons();

    dialogEl.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.dataset.action;
      if (action === 'start-follow') startFollowing();
      else if (action === 'stop-follow') { stopFollowing(); closeDialog(); }
      else if (action === 'enter-here') enterPhotoMode();
      else closeDialog();
    });
    modeEl.querySelector('#dhPhotoExit').addEventListener('click', exitPhotoMode);
    modeEl.querySelector('#dhUpload').addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      var url = URL.createObjectURL(f);
      setPhotoFromURL(url, f.name);
    });
    modeEl.querySelector('#dhFlip').addEventListener('click', function () {
      photo.flip *= -1;
      syncPhotoInputs();
      updateHeadTexture();
    });
    modeEl.querySelector('#dhResetPhoto').addEventListener('click', function () {
      photo.tx = 0; photo.ty = 0; photo.scale = 1; photo.rot = 0;
      photo.sx = 1; photo.sy = 1; photo.flip = 1; photo.opacity = 1;
      photo.hasBBox = false;
      syncPhotoInputs();
      updateHeadTexture();
      refreshMask(false);
    });
    modeEl.querySelector('#dhShutter').addEventListener('click', capture);

    bindSlider('dhCamYaw', function (v) { orbit.yaw = v * Math.PI / 180; scheduleMask(30); }, function (v) { return Math.round(v) + '°'; });
    bindSlider('dhAvatarYaw', function (v) {
      avatarTurn = v * Math.PI / 180;
      if (avatar) avatar.rotation.y = avatarYaw + avatarTurn;
      scheduleMask(30);
    }, function (v) { return Math.round(v) + '°'; });
    bindSlider('dhCamPitch', function (v) { orbit.pitch = v * Math.PI / 180; scheduleMask(30); }, function (v) { return Math.round(v) + '°'; });
    bindSlider('dhCamDist', function (v) { orbit.dist = v; scheduleMask(30); }, function (v) { return Number(v).toFixed(1); });
    bindSlider('dhScale', function (v) { photo.scale = v; updateHeadTexture(); }, function (v) { return Number(v).toFixed(2); });
    bindSlider('dhRotate', function (v) { photo.rot = v * Math.PI / 180; updateHeadTexture(); }, function (v) { return Math.round(v) + '°'; });
    bindSlider('dhSX', function (v) { photo.sx = v; updateHeadTexture(); }, function (v) { return Number(v).toFixed(2); });
    bindSlider('dhSY', function (v) { photo.sy = v; updateHeadTexture(); }, function (v) { return Number(v).toFixed(2); });
    bindSlider('dhOpacity', function (v) { photo.opacity = v; updateHeadTexture(); }, function (v) { return Math.round(v * 100) + '%'; });

    stage.addEventListener('pointerdown', function (e) {
      if (!photo.img) return;
      drag = { x: e.clientX, y: e.clientY, tx: photo.tx, ty: photo.ty };
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var rect = stage.getBoundingClientRect();
      var stageK = stage.width / rect.width;
      var rendererH = C.renderer.domElement.height || stage.height;
      var headStageH = headScreen && headScreen.h
        ? headScreen.h * stage.height / rendererH
        : stage.height * 0.22;
      var texK = HEAD_TEX / Math.max(80, headStageH);
      photo.tx = drag.tx + (e.clientX - drag.x) * stageK * texK;
      photo.ty = drag.ty + (e.clientY - drag.y) * stageK * texK;
      updateHeadTexture();
    });
    function endDrag() { drag = null; }
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', function (e) {
      if (!photo.img) return;
      e.preventDefault();
      photo.scale = Math.max(0.4, Math.min(2.6, photo.scale * (e.deltaY > 0 ? 0.94 : 1.06)));
      syncPhotoInputs();
      updateHeadTexture();
    }, { passive: false });

    window.addEventListener('resize', function () { if (active) resizeStage(); });
    updatePoseButtons();
    syncCameraInputs();
    syncPhotoInputs();
  }

  function bindSlider(id, onInput, format) {
    var el = modeEl.querySelector('#' + id);
    var out = modeEl.querySelector('#' + id + 'Val');
    if (!el) return;
    el.addEventListener('input', function () {
      var v = parseFloat(el.value);
      if (out) out.textContent = format ? format(v) : String(v);
      onInput(v);
    });
  }

  function onKeyDown(e) {
    if (e.code !== 'KeyE' || e.repeat) return;
    if (active || dialogOpen) return;
    if (!document.body.classList.contains('walking') || otherUiBusy()) return;
    if (!controlLocked()) return;

    if (following) {
      var spot = nearestSpot();
      if (spot) {
        e.preventDefault();
        e.stopPropagation();
        enterPhotoMode(spot);
      }
      return;
    }

    if (distanceToNPC() < TALK_RANGE) {
      e.preventDefault();
      e.stopPropagation();
      openDialog();
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!ensureCampus()) return;
    var dt = Math.min(0.05, (now - lastFrameT) / 1000 || 0.016);
    lastFrameT = now;

    if (active) {
      updateCamera();
      return;
    }
    if (dialogOpen) return;

    var walking = document.body.classList.contains('walking');
    if (!walking || otherUiBusy()) {
      if (!awaitResume) hideTip();
      if (followPillEl) followPillEl.classList.remove('show');
      spotMarkers.forEach(function (m) { m.visible = false; });
      return;
    }

    if (awaitResume && !document.pointerLockElement && !document.body.classList.contains('is-touch')) {
      showTip('点击继续漫游');
      tipAction = resumeWalkLock;
      return;
    }

    if (!controlLocked()) {
      hideTip();
      return;
    }

    if (following) {
      setMarkersVisible(true);
      updateFollow(dt, now);
      return;
    }

    currentSpot = null;
    if (distanceToNPC() < TALK_RANGE) {
      showTip('<span class="key">E</span>和校园摄影师对话');
      tipAction = openDialog;
    } else {
      hideTip();
      tipAction = null;
    }
  }

  function build() {
    if (!ensureCampus()) return false;
    if (!collectConstructors()) return false;
    try {
      root = new T.Group();
      root.name = 'dh-photo-game';
      scene.add(root);
      buildNPC();
      buildSpotMarkers();
      buildAvatar();
      buildUI();
      window.addEventListener('keydown', onKeyDown, true);
      if (tipEl) tipEl.addEventListener('click', function () {
        if (typeof tipAction === 'function') tipAction();
      });
      document.addEventListener('pointerlockchange', function () {
        if (document.pointerLockElement) {
          awaitResume = false;
          if (!active && !dialogOpen) hideTip();
        }
      });
      frame(performance.now());

      window.__dhPhotoGame = {
        version: VERSION,
        info: function () {
          return {
            version: VERSION,
            active: active,
            dialogOpen: dialogOpen,
            following: following,
            currentSpot: currentSpot && currentSpot.id,
            spots: PHOTO_SPOTS.map(function (s) { return { id: s.id, name: s.name, x: s.x, z: s.z, r: s.r }; }),
            pose: currentPose,
            gender: gender,
            turn: avatarTurn * 180 / Math.PI,
            lift: poseLift,
            npc: npc ? { x: npc.position.x, y: npc.position.y, z: npc.position.z, yaw: npc.rotation.y } : NPC_POS,
            distance: C ? distanceToNPC() : null,
            hasPhoto: !!photo.img,
            photo: { tx: photo.tx, ty: photo.ty, scale: photo.scale, rot: photo.rot }
          };
        },
        open: openDialog,
        startFollow: startFollowing,
        stopFollow: stopFollowing,
        enter: enterPhotoMode,
        enterAt: function (id) {
          var s = PHOTO_SPOTS.filter(function (x) { return x.id === id; })[0];
          if (s) enterPhotoMode(s);
        },
        exit: exitPhotoMode,
        setPose: setPose,
        setGender: setGender,
        setTurn: setAvatarTurn,
        capture: capture,
        loadImageURL: setPhotoFromURL,
        refreshMask: function () { return refreshMask(false); }
      };
      console.info('[photo] 校园照相馆已生成', NPC_POS);
      return true;
    } catch (e) {
      console.error('[photo] build failed', e);
      return true;
    }
  }

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = build(); } catch (e) { console.error('[photo] boot error', e); ok = true; }
    if (ok || ++tries > 160) clearInterval(timer);
  }, 250);
})();
