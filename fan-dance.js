/* ===== 演讲台 · 晴天扇子舞节奏游戏（按需生成人群 / 退出移除） =====
 * 依赖：window.__campus(camera/scene/renderer/composer/controls/keys/weather)、
 *       window.__dhAudio（可选）、body.walking、#weatherBar。
 * 玩法：仅晴天(blue)在演讲台按 E；台上主角挥大红扇，台下 5x10 方阵跟随；
 *       命中越稳方阵越整齐，Miss 会让方阵错拍乱舞。
 * 音乐/谱面：暂用内置 BPM 测试拍；后续可用 window.__fanDance.loadChart/loadMusic 替换。
 * 与跑步(RunGame)、篮球(__dhBballEntry)、铲雪(__snowGame) 互斥。
 */
(function () {
  'use strict';
  if (window.__dhFanDance) return;

  var API = { version: '20261227z52-fan-pure-blue', active: false, dialogOpen: false, near: false };
  window.__dhFanDance = API;

  // ---------- 可调布局（世界坐标；演讲台中心约 (9.6,-43.2)，台面高 1.13） ----------
  var CFG = {
    stageX: 9.6, stageZ: -43.2, stageTop: 1.13,
    triggerX: 9.6, triggerZ: -48.0, triggerR: 3.6,
    exitX: 9.6, exitZ: -48.6, eyeY: 1.65,
    footOffset: 0.11, // 低模脚底相对 group 原点的高度
    // 方阵铺在跑道内足球场草坪（中心约 -8,-73，地面 y≈0.02）
    fieldCX: -8, fieldCZ: -73, fieldY: 0.02,
    // 10×10：横向间距不变；排距压缩到 2.31，使 10 排总纵深≈原 5 排(9*2.31≈4*5.2)，方阵仍是原长方形
    squareCols: 10, squareRows: 10, gapX: 3.4, gapZ: 2.31,
    heroDX: 0, heroDZ: 12.8, // 领舞在方阵朝向演讲台(+z)一侧的前方
    camPos: [12.0, 26.0, -40.0], camLook: [-8.0, 1.0, -73.0],
    // 手机屏幕小：用更近、更低的机位聚焦领舞与前排，避免远景人物糊成一片
    // z43：机位和注视点同步向右小幅平移，保持原俯仰与纵深，修正画面偏台。
    touchCamPos: [5.7, 10.5, -51.5], touchCamLook: [-5.8, 1.2, -64.5],
    bubbleScale: 1, // 音符球全程等大，不做由远及近缩放
    bpm: 100, beats: 64, judgeWindow: { perfect: 0.16, good: 0.30, miss: 0.46 },
    approach: 1.8, // 气泡从远处飘到判定线所需秒数
    approachEase: 1.38, // 远端略慢、近判定线加速，模拟透视趋近；判定时间仍严格对齐节拍
    musicOffset: 0, // 音频时间整体偏移（秒）：判定偏晚/偏早时微调
    // 方阵波浪蹲起：spread 为波浪从一端传到另一端的总时长；kinds 为轮换的传播方向
    wave: {
      dur: 0.95, spread: 0.72, compress: 0.34, tilt: 0.22, every: 16, at: 8,
      kinds: ['lr', 'rl', 'out', 'in', 'fb', 'bf']
    }
  };
  var DIRS = ['L', 'U', 'R'];
  var DIR_LABEL = { L: '←', U: '↑', R: '→' };

  var C = null, R = null;
  var tipEl, dlgEl, hudEl, judgeEl, comboEl, scoreEl, progEl, promptEl, resultEl;
  var laneLayers = [], laneHits = [], bubbleEls = [];
  var ring = null;
  var rafId = 0, lastT = 0;
  var crowd = null, hero = null, students = [], teachers = [], stageTeacher = null;
  var instanceMeshes = []; // 学生分桶 InstancedMesh，退出时释放实例缓冲
  var state = null;
  var savedCam = null;
  var chart = null;   // {bpm, duration, beats:[{t,dir}]}
  var musicUrl = (typeof window !== 'undefined' && window.__DH_FAN_MUSIC__) || null;
  var musicEl = null;

  // ---------- THREE 构造器反查（外部脚本无全局 THREE） ----------
  function collectTHREE(scene) {
    var r = { Geo: {}, V3: C.camera.position.constructor };
    scene.traverse(function (o) {
      if (o.isMesh) {
        if (!r.Mesh) r.Mesh = o.constructor;
        if (o.geometry && o.geometry.type) r.Geo[o.geometry.type] = o.geometry.constructor;
        var m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (m) {
          if (m.isMeshStandardMaterial && !r.StdMat) r.StdMat = m.constructor;
          if (!r.Mat) r.Mat = m.constructor;
        }
      }
      if (o.isGroup && !r.Group) r.Group = o.constructor;
    });
    r.Mat = r.StdMat || r.Mat;
    return r;
  }
  function mat(color, opts) {
    var o = { color: color, roughness: 0.82, metalness: 0 };
    if (opts) for (var k in opts) o[k] = opts[k];
    return new R.Mat(o);
  }
  function mesh(geo, material, x, y, z, parent) {
    var m = new R.Mesh(geo, material);
    if (x || y || z) m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true; m.receiveShadow = true;
    (parent || crowd).add(m);
    return m;
  }

  // 共享几何/材质（人群只创建 mesh，不重复建资源；退出仅移除 group）
  var RES = null;
  function buildResources() {
    if (RES) return RES;
    var G = R.Geo;
    RES = {
      leg: new G.BoxGeometry(0.17, 0.56, 0.19),
      arm: new G.BoxGeometry(0.14, 0.50, 0.16),
      torso: new G.BoxGeometry(0.54, 0.62, 0.30),
      head: new G.SphereGeometry(0.19, 14, 10),
      hair: new G.SphereGeometry(0.20, 14, 8),
      // 展开的扇面：薄扇形柱（thetaLength≈137°），默认平放在 XZ，挂载时绕 X 立起
      fanFace: new G.CylinderGeometry(0.32, 0.32, 0.03, 28, 1, false, -1.2, 2.4),
      fanRib: new G.BoxGeometry(0.028, 0.32, 0.02),
      fanHandle: new G.CylinderGeometry(0.022, 0.022, 0.18, 8),
      shoe: new G.BoxGeometry(0.18, 0.10, 0.28)
    };
    return RES;
  }
  var MAT = null;
  function buildMaterials(heroLook) {
    if (MAT) return MAT;
    MAT = {
      skin: mat(0xf2c9a0, { roughness: 0.7 }),
      hair: mat(0x241a14, { roughness: 0.9 }),
      shoe: mat(0x22262e, { roughness: 0.8 }),
      fan: mat(0xd81e2a, { roughness: 0.55, emissive: 0x5a0a10, emissiveIntensity: 0.25 }),
      fanGold: mat(0xffd45e, { roughness: 0.4, metalness: 0.25, emissive: 0x6b4a08, emissiveIntensity: 0.3 }),
      heroCloth: mat(0xf5f7fb, { roughness: 0.85 }),
      heroPants: mat(0xe6ebf3, { roughness: 0.88 }),
      heroShoe: mat(0xffffff, { roughness: 0.68 }),
      heroTrim: mat(0xd6deea, { roughness: 0.82 }),
      heroHat: mat(0xffffff, { roughness: 0.72 }),
      stuCloth: mat(0x2f6fb4, { roughness: 0.82 }),
      stuPants: mat(0x26344a, { roughness: 0.85 }),
      stuTrim: mat(0xeaf2ff, { roughness: 0.8 }),
      teacherPants: mat(0x2c3038, { roughness: 0.88 }),
      teacherCloths: [0x9a4444, 0x356b52, 0x3f4d80, 0x9a7434, 0x6e4a7e].map(function (c) {
        return mat(c, { roughness: 0.85 });
      })
    };
    return MAT;
  }

  // 低模人物；isHero 时红金舞服 + 大红扇，否则蓝白校服 + 小扇
  function makePerson(isHero) {
    var G = RES, M = MAT;
    var root = new R.Group();
    var cloth = isHero ? M.heroCloth : M.stuCloth;
    var pants = isHero ? M.heroPants : M.stuPants;
    var trim = isHero ? M.heroTrim : M.stuTrim;
    var shoeMat = isHero ? M.heroShoe : M.shoe;

    function pivot(x, y, z) { var g = new R.Group(); g.position.set(x, y, z); root.add(g); return g; }

    var legL = pivot(-0.15, 0.72, 0), legR = pivot(0.15, 0.72, 0);
    mesh(G.leg, pants, 0, -0.28, 0, legL);
    mesh(G.leg, pants, 0, -0.28, 0, legR);
    mesh(G.shoe, shoeMat, 0, -0.56, 0.05, legL);
    mesh(G.shoe, shoeMat, 0, -0.56, 0.05, legR);

    mesh(G.torso, cloth, 0, 1.06, 0, root);
    mesh(new R.Geo.BoxGeometry(0.56, 0.12, 0.32), trim, 0, 1.34, 0, root); // 领口/肩饰
    mesh(new R.Geo.BoxGeometry(0.56, 0.10, 0.32), trim, 0, 0.78, 0, root);  // 腰摆

    mesh(G.head, M.skin, 0, 1.52, 0, root);
    mesh(G.hair, M.hair, 0, 1.60, -0.02, root);

    if (isHero) {
      // 女老师：白色棒球帽（半球帽冠 + 前伸微弯帽檐 + 顶扣）
      mesh(new R.Geo.SphereGeometry(0.198, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.heroHat, 0, 1.685, 0, root);
      var capBrim = mesh(new R.Geo.BoxGeometry(0.25, 0.026, 0.30), M.heroHat, 0, 1.682, 0.205, root);
      capBrim.rotation.x = 0.10;
      mesh(new R.Geo.SphereGeometry(0.026, 10, 8), M.heroTrim, 0, 1.882, 0, root);
      // 脑后一条麻花辫（垂到上背）+ 金色发绳
      var braid = mesh(new R.Geo.CylinderGeometry(0.046, 0.026, 0.40, 8), M.hair, 0, 1.33, -0.205, root);
      braid.rotation.x = 0.06;
      mesh(new R.Geo.SphereGeometry(0.042, 8, 6), M.hair, 0, 1.115, -0.218, root);
      mesh(new R.Geo.CylinderGeometry(0.053, 0.053, 0.03, 10), M.fanGold, 0, 1.535, -0.19, root);
    }

    var armL = pivot(-0.35, 1.32, 0), armR = pivot(0.35, 1.32, 0);
    mesh(G.arm, cloth, 0, -0.23, 0, armL);
    mesh(G.arm, cloth, 0, -0.23, 0, armR);

    // 右手扇子（扇形红面 + 金色中骨 + 柄）
    var fan = new R.Group();
    fan.position.set(0, -0.44, 0.05);
    // 整体调头：扇尖(扇钉汇聚的圆心)收在手中，圆弧朝手指外侧
    fan.rotation.z = Math.PI;
    armR.add(fan);
    var face = mesh(G.fanFace, M.fan, 0, 0, 0, fan);
    face.rotation.x = -Math.PI / 2; // 由水平扇形立为竖直扇面
    mesh(G.fanRib, M.fanGold, 0, 0.16, 0.02, fan);
    mesh(G.fanHandle, M.fanGold, 0, -0.1, 0.01, fan);
    fan.visible = true;

    root.scale.setScalar(isHero ? 1.1 : 0.92);
    return { root: root, armL: armL, armR: armR, legL: legL, legR: legR, fan: fan, phase: Math.random() * 6.28 };
  }

  // 班主任：站立的低模老师（不拿扇、不参与方阵动画）
  function makeTeacher(clothMat) {
    var G = RES, M = MAT;
    var root = new R.Group();
    function pivot(x, y, z) { var g = new R.Group(); g.position.set(x, y, z); root.add(g); return g; }
    var legL = pivot(-0.15, 0.72, 0), legR = pivot(0.15, 0.72, 0);
    mesh(G.leg, M.teacherPants, 0, -0.28, 0, legL);
    mesh(G.leg, M.teacherPants, 0, -0.28, 0, legR);
    mesh(G.shoe, M.shoe, 0, -0.56, 0.05, legL);
    mesh(G.shoe, M.shoe, 0, -0.56, 0.05, legR);
    mesh(G.torso, clothMat, 0, 1.06, 0, root);
    mesh(new R.Geo.BoxGeometry(0.56, 0.12, 0.32), M.stuTrim, 0, 1.34, 0, root);
    mesh(G.head, M.skin, 0, 1.52, 0, root);
    mesh(G.hair, M.hair, 0, 1.60, -0.02, root);
    var armL = pivot(-0.35, 1.32, 0), armR = pivot(0.35, 1.32, 0);
    mesh(G.arm, clothMat, 0, -0.23, 0, armL);
    mesh(G.arm, clothMat, 0, -0.23, 0, armR);
    root.scale.setScalar(1.06);
    return root;
  }

  // 演讲台上的固定领舞老师：保持挥扇造型，作为扇子舞入口的视觉标志。
  function buildStageTeacher() {
    if (stageTeacher || !C || !C.scene) return;
    RES = buildResources();
    MAT = buildMaterials(true);
    var rig = makePerson(true);
    stageTeacher = rig.root;
    stageTeacher.name = 'dh-fan-stage-teacher';
    stageTeacher.position.set(
      CFG.stageX + 1.75,
      CFG.stageTop - CFG.footOffset,
      CFG.stageZ - 0.15
    );
    stageTeacher.rotation.y = Math.PI; // 按现场朝向要求转身 180°
    rig.armR.rotation.set(-1.12, 0.10, -0.48);
    rig.armL.rotation.set(-0.24, 0, 0.42);
    C.scene.add(stageTeacher);
  }

  // ---------- 布局 ----------
  // 运行时反查 Three.InstancedMesh 构造器（主程序自身也在用实例化网格）
  function resolveInstancedCtor() {
    if (R.InstancedMesh) return R.InstancedMesh;
    try {
      C.scene.traverse(function (o) {
        if (!R.InstancedMesh && o.isInstancedMesh) R.InstancedMesh = o.constructor;
      });
    } catch (e) {}
    try {
      if (!R.InstancedMesh && window.THREE && window.THREE.InstancedMesh) R.InstancedMesh = window.THREE.InstancedMesh;
    } catch (e) {}
    return R.InstancedMesh;
  }

  // 学生按“同几何尺寸 + 同材质”分桶为 InstancedMesh。
  // 每个学生保留不挂场景的关节骨架用于矩阵计算，挥手/蹲起/波浪逻辑完全不变。
  function buildStudentInstances(rigs) {
    var IM = resolveInstancedCtor();
    if (!IM) { // 兜底：拿不到实例化类时退回普通独立网格，功能不崩
      rigs.forEach(function (u) { crowd.add(u.root); });
      return false;
    }

    var buckets = new Map();
    function matUuid(m) { var mm = Array.isArray(m) ? m[0] : m; return mm ? mm.uuid : 'm'; }
    rigs.forEach(function (u) {
      u.root.traverse(function (m) {
        if (!m.isMesh) return;
        var p = m.geometry.parameters;
        var geoKey = m.geometry.type + ':' + (p ? JSON.stringify(p) : m.geometry.uuid);
        var key = geoKey + '|' + matUuid(m.material);
        var bk = buckets.get(key);
        if (!bk) { bk = { geo: m.geometry, mat: m.material, items: [] }; buckets.set(key, bk); }
        bk.items.push(m);
      });
    });

    instanceMeshes = [];
    buckets.forEach(function (bk) {
      var im = new IM(bk.geo, bk.mat, bk.items.length);
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false; // 实例分布范围大，禁用基于基础几何包围球的剔除
      try { im.instanceMatrix.setUsage(35048); } catch (e) {} // 35048 = DynamicDrawUsage
      bk.items.forEach(function (mesh, iid) {
        mesh.userData.__im = im;
        mesh.userData.__iid = iid;
      });
      im.instanceMatrix.needsUpdate = true;
      crowd.add(im);
      instanceMeshes.push(im);
    });

    // 记录每个学生每个部件对应的实例对象与下标，避免每帧 traverse 查桶
    rigs.forEach(function (u) {
      var parts = [];
      u.root.traverse(function (m) {
        if (m.isMesh) parts.push({ mesh: m, im: m.userData.__im, iid: m.userData.__iid });
      });
      u._parts = parts;
    });
    commitInstances();
    return true;
  }

  // 每帧把骨架世界矩阵写入各 InstancedMesh
  function commitInstances() {
    if (!instanceMeshes.length || !students.length) return;
    for (var i = 0; i < students.length; i++) {
      var u = students[i];
      u.root.updateMatrixWorld(true);
      var ps = u._parts;
      if (!ps) continue;
      for (var j = 0; j < ps.length; j++) {
        var p = ps[j];
        p.im.setMatrixAt(p.iid, p.mesh.matrixWorld);
      }
    }
    for (var k = 0; k < instanceMeshes.length; k++) {
      instanceMeshes[k].instanceMatrix.needsUpdate = true;
    }
  }

  function buildCrowd() {
    RES = buildResources(); MAT = buildMaterials(true);
    crowd = new R.Group(); crowd.name = 'dh-fan-crowd'; C.scene.add(crowd);
    students = []; instanceMeshes = [];

    var groundY = CFG.fieldY - CFG.footOffset;

    hero = makePerson(true);
    var heroX = CFG.fieldCX + CFG.heroDX, heroZ = CFG.fieldCZ + CFG.heroDZ;
    hero.root.position.set(heroX, groundY, heroZ);
    hero.root.rotation.y = Math.PI; // 面向方阵(-z)
    hero.baseYaw = Math.PI; hero.homeY = groundY;
    crowd.add(hero.root);

    var cols = CFG.squareCols, rows = CFG.squareRows;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var u = makePerson(false);
        var x = CFG.fieldCX + (c - (cols - 1) / 2) * CFG.gapX;
        var z = CFG.fieldCZ + (r - (rows - 1) / 2) * CFG.gapZ;
        u.root.position.set(x, groundY, z);
        u.root.rotation.y = 0; // 面向领舞/演讲台方向(+z)
        u.baseYaw = 0; u.homeY = groundY;
        u.homeX = x; u.homeZ = z;
        u.row = r; u.col = c;
        students.push(u);
      }
    }
    buildStudentInstances(students);

    // 5 位班主任：与方阵同宽均匀分布在最后一排后方(-z)，同向站立
    teachers = [];
    var tSpan = (cols - 1) * CFG.gapX;
    var tZ = CFG.fieldCZ - (rows - 1) / 2 * CFG.gapZ - CFG.gapZ * 1.1;
    for (var ti = 0; ti < 5; ti++) {
      var teacher = makeTeacher(MAT.teacherCloths[ti % MAT.teacherCloths.length]);
      var tX = CFG.fieldCX - tSpan / 2 + tSpan * ti / 4;
      teacher.position.set(tX, groundY, tZ);
      teacher.rotation.y = 0;
      crowd.add(teacher);
      teachers.push(teacher);
    }
  }
  function removeCrowd() {
    if (crowd) {
      try {
        // 只释放实例缓冲；几何/材质为共享资源，不在此 dispose
        crowd.traverse(function (o) { if (o.isInstancedMesh && o.dispose) { try { o.dispose(); } catch (e) {} } });
        C.scene.remove(crowd);
      } catch (e) {}
    }
    crowd = null; hero = null; students = []; teachers = []; instanceMeshes = [];
  }

  // ---------- 姿态 ----------
  function poseUnit(u, dir, age, strength, now, chaotic) {
    var sw = 0;
    if (age >= 0 && age < 0.46) sw = Math.sin(Math.PI * (age / 0.46));
    var idle = Math.sin(now * 2.1 + u.phase) * 0.05;
    var zL = 0.14 + idle, zR = -0.14 - idle;
    var bodyY = 0, bodyX = 0;
    var raise = 0;

    if (sw > 0) {
      var amp = sw * strength;
      if (dir === 'L') { zR += amp * 1.9; zL += amp * 0.7; bodyY = amp * 0.28; }
      else if (dir === 'R') { zR -= amp * 1.9; zL -= amp * 0.7; bodyY = -amp * 0.28; }
      else { zL = 0.14 + amp * 2.5; zR = -0.14 - amp * 2.5; bodyX = -amp * 0.18; }
    }
    if (chaotic) { bodyY += (u.jitY || 0) * 0.25; bodyX += (u.jitX || 0) * 0.18; }

    // 波浪蹲起（仅方阵学生）：叠加前倾与纵向压缩，脚底以 group 原点为锚不穿地
    var crouch = waveCrouch(u, now);
    bodyX += crouch * CFG.wave.tilt;

    u.armL.rotation.z += (zL - u.armL.rotation.z) * 0.5;
    u.armR.rotation.z += (zR - u.armR.rotation.z) * 0.5;
    u.root.rotation.y += ((u.baseYaw || 0) + bodyY - u.root.rotation.y) * 0.5;
    u.root.rotation.x += (bodyX - u.root.rotation.x) * 0.5;
    var bounce = sw * 0.06 * strength;
    u.root.position.y = (u.homeY || 0) + bounce;
    var bs = u.baseScale || (u.baseScale = u.root.scale.x);
    var sy = 1 - crouch * CFG.wave.compress;
    u.root.scale.set(bs, bs * sy, bs);
  }

  // 波浪传播次序 q∈[0,1]：lr 左→右，rl 右→左，out 中间向外，in 外边向中间，fb/bf 前/后排
  function waveOrder(u, kind) {
    var cols = CFG.squareCols, rows = CFG.squareRows;
    var cx = (cols - 1) / 2, cy = (rows - 1) / 2;
    if (kind === 'lr') return u.col / (cols - 1);
    if (kind === 'rl') return 1 - u.col / (cols - 1);
    if (kind === 'fb') return u.row / (rows - 1);
    if (kind === 'bf') return 1 - u.row / (rows - 1);
    var dx = (u.col - cx) / cx, dy = (u.row - cy) / cy;
    var d = Math.sqrt(dx * dx + dy * dy) / Math.SQRT2; // 中心 0，角部约 1
    if (kind === 'in') return 1 - d;
    return d; // 'out'
  }

  // 某学生当前的波浪蹲伏量 0..1；按传播次序错开，正弦蹲下起立
  function waveCrouch(u, now) {
    if (!state || !state.waves || u.row == null) return 0;
    var W = CFG.wave, c = 0;
    for (var i = 0; i < state.waves.length; i++) {
      var w = state.waves[i];
      var q = waveOrder(u, w.kind || 'fb');
      var t = (now - w.t - q * W.spread) / W.dur;
      if (t >= 0 && t <= 1) c = Math.max(c, Math.sin(Math.PI * t));
    }
    return c;
  }

  // 触发一趟波浪；kind 不传则按 CFG.wave.kinds 轮换，也可显式传 lr/rl/out/in/fb/bf
  function startWave(kind) {
    if (!state) return;
    var k = kind;
    if (k === 'forward') k = 'fb';
    else if (k === 'reverse') k = 'bf';
    if (!k) {
      var kinds = CFG.wave.kinds || ['fb'];
      k = kinds[(state.waveCount || 0) % kinds.length];
    }
    state.waveCount = (state.waveCount || 0) + 1;
    state.waves.push({ t: performance.now() / 1000, kind: k });
  }

  function updateDancers(now) {
    if (!state) return;
    // 清理已经传完的波浪
    if (state.waves && state.waves.length) {
      var maxLife = CFG.wave.spread + CFG.wave.dur + 0.2;
      state.waves = state.waves.filter(function (w) { return now - w.t < maxLife; });
    }
    // 主角：跟随玩家命中动作
    var ha = hero.act;
    var hAge = ha ? now - ha.t : 99;
    poseUnit(hero, ha ? ha.dir : null, hAge, ha ? ha.str : 1, now, false);

    // 方阵：每拍调度结果存在 state.cue（按拍），学生带延迟/错拍
    for (var i = 0; i < students.length; i++) {
      var u = students[i];
      var act = u.act;
      var age = act ? now - act.t : 99;
      poseUnit(u, act ? act.dir : null, age, act ? act.str : 1, now, state.chaos > 0.35);
    }
    commitInstances(); // 学生骨架姿态计算完，统一写入实例矩阵
  }

  // ---------- 谱面 / 节拍 ----------
  // 轨道归属：0=左 1=右；兼容旧的 dir 谱面（L/U 归左，R 归右）
  function laneOf(b) {
    if (b.lane === 0 || b.lane === 1) return b.lane;
    if (b.lane === 'L') return 0;
    if (b.lane === 'R') return 1;
    return b.dir === 'R' ? 1 : 0;
  }

  function normalizeChart(src) {
    // 复制成全新 beat，避免“再来一次”时残留 judged；兼容 lane/dir 两种记法
    return {
      bpm: src.bpm || CFG.bpm,
      duration: src.duration || (CFG.beats * 60 / CFG.bpm + 1.2),
      offset: src.offset || 0,
      beats: (src.beats || []).map(function (b) {
        var lane = laneOf(b);
        return {
          t: b.t, lane: lane, dir: lane === 1 ? 'R' : 'L',
          wave: !!b.wave, waveDir: b.waveDir
        };
      })
    };
  }

  function buildChart() {
    if (chart && chart.beats && chart.beats.length) return normalizeChart(chart);
    var embedded = (typeof window !== 'undefined' && window.__DH_FAN_CHART__);
    if (embedded && embedded.beats && embedded.beats.length) return normalizeChart(embedded);
    var beats = [];
    var step = 60 / CFG.bpm;
    // 0=左轨 1=右轨；左右交替中穿插同轨连击
    var seq = [0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1, 0, 0, 1];
    for (var i = 0; i < CFG.beats; i++) {
      var lane = seq[i % seq.length];
      beats.push({
        t: i * step,
        lane: lane,
        dir: lane === 1 ? 'R' : 'L',
        wave: (i % CFG.wave.every === CFG.wave.at) // 占位：每 16 拍的第 9 拍起浪
      });
    }
    return { bpm: CFG.bpm, duration: CFG.beats * step + 1.2, beats: beats };
  }

  function clickSound(strong) {
    try {
      var au = window.__dhAudio;
      var ctx = au && au.ctx && au.ctx();
      if (!ctx) return;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = strong ? 880 : 520;
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12);
      o.connect(g); g.connect(au.master());
      o.start(); o.stop(ctx.currentTime + 0.14);
    } catch (e) {}
  }

  // z43：命中彩球时的短促“气球爆破”。优先复用校园音频总线，缺失时自建上下文。
  // z50：提高击破音增益，并经过轻量压峰，避免双轨同时命中时手机端爆音。
  var popNoiseBuffer = null, popNoiseCtx = null;
  var popBus = null, popBusCtx = null;
  function playBalloonPop(grade) {
    try {
      var au = window.__dhAudio;
      var ctx = au && au.ctx ? au.ctx() : null;
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = playBalloonPop._ctx || (playBalloonPop._ctx = new AC());
      }
      if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (resumeErr) {} }

      var out = ctx.destination;
      if (au && au.master) {
        try { var master = au.master(); if (master) out = master; } catch (masterErr) {}
      }

      if (!popBus || popBusCtx !== ctx) {
        popBus = ctx.createDynamicsCompressor();
        popBus.threshold.value = -18;
        popBus.knee.value = 16;
        popBus.ratio.value = 6;
        popBus.attack.value = 0.002;
        popBus.release.value = 0.12;
        popBus.connect(out);
        popBusCtx = ctx;
      }
      var soundOut = popBus;

      var t = ctx.currentTime;
      var pitch = grade === 'perfect' ? 1.08 : 0.96;
      var jitter = 0.94 + Math.random() * 0.12;

      // 低频“啵”的腔体收尾
      var osc = ctx.createOscillator();
      var og = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(430 * pitch * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(82, t + 0.095);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(0.34, t + 0.006);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.115);
      osc.connect(og); og.connect(soundOut);
      osc.start(t); osc.stop(t + 0.13);

      // 高频气流/破裂噪声
      if (!popNoiseBuffer || popNoiseCtx !== ctx) {
        var len = Math.max(1, Math.floor(ctx.sampleRate * 0.055));
        popNoiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
        var data = popNoiseBuffer.getChannelData(0);
        for (var n = 0; n < len; n++) data[n] = (Math.random() * 2 - 1) * (1 - n / len);
        popNoiseCtx = ctx;
      }
      var noise = ctx.createBufferSource();
      noise.buffer = popNoiseBuffer;
      var filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1500 + Math.random() * 900, t);
      filter.Q.value = 0.75;
      var ng = ctx.createGain();
      ng.gain.setValueAtTime(0.27, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      noise.connect(filter); filter.connect(ng); ng.connect(soundOut);
      noise.start(t); noise.stop(t + 0.06);
    } catch (e) {}
  }

  // 点击/按下某一侧轨道：只在该轨找离判定线最近的未判气泡
  function judgeLane(lane) {
    if (!state || state.ended) return;
    var now = state.musicTime();
    var beats = state.chart.beats;
    var best = -1, bestDt = 1e9;
    for (var i = 0; i < beats.length; i++) {
      var b = beats[i];
      if (now - b.t < -CFG.judgeWindow.miss) break; // 后面的音更早，无需再看
      if (b.judged || laneOf(b) !== lane) continue;
      var dt = now - b.t;
      if (Math.abs(dt) < Math.abs(bestDt)) { bestDt = dt; best = i; }
    }
    var inWindow = best >= 0 && Math.abs(bestDt) <= CFG.judgeWindow.good;
    tapLane(lane, inWindow);
    if (best < 0 || Math.abs(bestDt) > CFG.judgeWindow.miss) return; // 空击/太早：忽略
    if (Math.abs(bestDt) <= CFG.judgeWindow.perfect) registerHit(best, 'perfect');
    else if (Math.abs(bestDt) <= CFG.judgeWindow.good) registerHit(best, 'good');
    else registerMiss(best, false);
  }

  function registerHit(idx, grade) {
    var beat = state.chart.beats[idx];
    beat.judged = grade;
    state.score += grade === 'perfect' ? 100 : 60;
    state.combo++; state.maxCombo = Math.max(state.maxCombo, state.combo);
    state.counts[grade]++;
    state.chaos = Math.max(0, state.chaos - (grade === 'perfect' ? 0.16 : 0.09));
    hero.act = { dir: beat.dir, t: performance.now() / 1000, str: grade === 'perfect' ? 1 : 0.8 };
    flashJudge(grade === 'perfect' ? 'PERFECT' : 'GOOD', grade);
    popBubble(idx, grade);
    playBalloonPop(grade);
    cueSquare(idx, false);
    updateHUD();
  }
  function registerMiss(idx, wrongDir) {
    var beat = state.chart.beats[idx];
    if (beat.judged) return;
    beat.judged = 'miss';
    state.combo = 0; state.counts.miss++;
    state.chaos = Math.min(1, state.chaos + 0.18);
    flashJudge('MISS', 'miss');
    missBubble(idx);
    cueSquare(idx, true);
    updateHUD();
  }

  // 方阵在某一拍的动作：chaos 越高，越多学生错方向/延迟/无力
  function cueSquare(idx, forcedMiss) {
    var beat = state.chart.beats[idx];
    var now = performance.now() / 1000;
    var chaos = forcedMiss ? Math.min(1, state.chaos + 0.2) : state.chaos;
    for (var i = 0; i < students.length; i++) {
      var u = students[i];
      var wrong = Math.random() < chaos * 0.9;
      var dir = beat.dir;
      var delay = 0, str = 1;
      if (wrong) {
        dir = DIRS[(Math.random() * 3) | 0];
        delay = Math.random() * 0.34 * chaos;
        str = 0.45 + Math.random() * 0.4;
        u.jitY = (Math.random() - 0.5) * 2;
        u.jitX = (Math.random() - 0.5) * 2;
      } else {
        u.jitY = 0; u.jitX = 0;
        delay = Math.random() * 0.05;
      }
      u.act = { dir: dir, t: now + delay, str: str };
    }
  }

  function flashJudge(text, grade) {
    if (!judgeEl) return;
    judgeEl.textContent = text;
    judgeEl.className = 'show ' + (grade === 'perfect' ? 'pf' : grade === 'good' ? 'gd' : 'ms');
    clearTimeout(flashJudge._t);
    flashJudge._t = setTimeout(function () { judgeEl.className = ''; }, 420);
  }

  function updateHUD() {
    if (!state) return;
    scoreEl.textContent = state.score;
    comboEl.innerHTML = state.combo >= 2 ? '<b>' + state.combo + '</b> COMBO' : '';
    var total = state.chart.beats.length;
    var done = state.chart.beats.filter(function (b) { return !!b.judged; }).length;
    progEl.style.width = (done / total * 100) + '%';
    // 开场倒计时；进入演奏后由双轨气泡引导，不再显示中央方向字
    if (promptEl) {
      var mt0 = state.musicTime();
      if (mt0 < 0) { promptEl.textContent = String(Math.ceil(-mt0)); promptEl.className = 'show count'; }
      else promptEl.className = '';
    }
  }

  // ---------- 双轨彩色气泡 ----------
  var laneGeom = null;
  function measureLanes() {
    laneGeom = laneLayers.map(function (layer) {
      var H = (layer && layer.clientHeight) || window.innerHeight;
      var hit = layer && layer.parentElement.querySelector('.fan-hit');
      var nearY = hit ? hit.offsetTop + hit.offsetHeight / 2 : H * 0.83;
      return { H: H, farY: H * 0.10, nearY: nearY };
    });
  }
  function buildBubbles(ch) {
    clearBubbles();
    if (!laneLayers.length || !ch) return;
    measureLanes();
    var beats = ch.beats;
    for (var i = 0; i < beats.length; i++) {
      var lane = laneOf(beats[i]);
      var el = document.createElement('div');
      el.className = 'fan-bubble';
      el.style.setProperty('--h', String((i * 47 + lane * 130) % 360));
      // z52：音符只保留纯蓝实体，不放置白色高光/圆心，避免旧 WebView 或缓存节点叠出黑心。
      el.style.background = '#2fb8f0';
      el.style.backgroundImage = 'none';
      el.style.border = '2px solid #8be7ff';
      el.style.boxShadow = '0 0 16px rgba(79,195,247,.62)';
      el.innerHTML = '';
      el.style.display = 'none';
      laneLayers[lane].appendChild(el);
      bubbleEls[i] = el;
    }
  }
  function clearBubbles() {
    bubbleEls = [];
    laneGeom = null;
    laneLayers.forEach(function (l) { if (l) l.innerHTML = ''; });
  }
  function updateBubbles(mt) {
    if (!bubbleEls.length || !state) return;
    if (!laneGeom) measureLanes();
    var beats = state.chart.beats, W = CFG.approach, missW = CFG.judgeWindow.miss;
    for (var i = 0; i < beats.length; i++) {
      var b = beats[i], el = bubbleEls[i];
      if (!el || b.judged) continue;
      var g = laneGeom[laneOf(b)];
      if (!g) continue;
      var remain = b.t - mt; // >0：距到点的秒数
      if (remain > W || remain < -missW) { el.style.opacity = 0; el.style.display = 'none'; continue; }
      if (el.style.display === 'none') el.style.display = 'block';
      // 时间判定仍线性对齐节拍；视觉位移用轻缓的透视加速曲线，避免“匀速贴片”的生硬感。
      var pRaw = 1 - remain / W;
      var ease = CFG.approachEase || 1.35;
      var pMove = pRaw <= 1
        ? Math.pow(Math.max(0, pRaw), ease)
        : 1 + (pRaw - 1) * 1.12;
      var y = g.farY + (g.nearY - g.farY) * pMove;
      var s = CFG.bubbleScale || 1;
      el.classList.toggle('near', remain <= 0.15 && remain > -missW);
      var op = pRaw < 0.1
        ? Math.max(0, pRaw / 0.1)
        : (remain < 0 ? Math.max(0, 1 + remain / missW) : 1);
      el.style.opacity = op.toFixed(3);
      el.style.transform = 'translateY(' + y.toFixed(1) + 'px) scale(' + s.toFixed(3) + ')';
      el._y = y; el._s = s;
    }
  }
  function popBubble(idx) {
    var el = bubbleEls[idx];
    if (!el) return;
    var y = el._y || 0, s = el._s || 1;
    try {
      var anim = el.animate([
        { transform: 'translateY(' + y + 'px) scale(' + s + ')', opacity: 1 },
        { transform: 'translateY(' + y + 'px) scale(' + (s * 1.5) + ')', opacity: 0 }
      ], { duration: 230, easing: 'ease-out' });
      anim.onfinish = function () { el.style.display = 'none'; };
    } catch (e) { el.style.display = 'none'; }
  }
  function missBubble(idx) {
    var el = bubbleEls[idx];
    if (!el) return;
    var y = el._y || 0, s = el._s || 1;
    try {
      var anim = el.animate([
        { transform: 'translateY(' + y + 'px) scale(' + s + ')', opacity: 0.9 },
        { transform: 'translateY(' + (y + 26) + 'px) scale(' + (s * 0.7) + ')', opacity: 0 }
      ], { duration: 260, easing: 'ease-in' });
      anim.onfinish = function () { el.style.display = 'none'; };
    } catch (e) { el.style.display = 'none'; }
  }
  function tapLane(lane, hit) {
    var h = laneHits[lane];
    // 真机点按反馈：命中窗口内稍强，空击/偏早轻震；不支持 Vibration API 时忽略
    try { if (navigator.vibrate) navigator.vibrate(hit ? 18 : 8); } catch (vibErr) {}
    if (!h) return;
    try {
      h.animate([
        { transform: 'translateX(-50%) scale(1)' },
        { transform: 'translateX(-50%) scale(' + (hit ? 1.16 : 0.94) + ')' },
        { transform: 'translateX(-50%) scale(1)' }
      ], { duration: 170, easing: 'ease-out' });
    } catch (e) {}
  }

  // ---------- 主循环（独立 rAF；主程序渲染循环会绘制场景） ----------
  var tmpPos = null, tmpLook = null;
  function isTouchUI() {
    try {
      return document.body.classList.contains('is-touch') ||
        !!(window.matchMedia && window.matchMedia('(pointer:coarse)').matches);
    } catch (e) { return false; }
  }
  function camRig() {
    if (isTouchUI() && CFG.touchCamPos) {
      return { p: CFG.touchCamPos, l: CFG.touchCamLook || CFG.camLook };
    }
    return { p: CFG.camPos, l: CFG.camLook };
  }
  function frame() {
    rafId = requestAnimationFrame(frame);
    if (!API.active || !state) return;
    var nowMs = performance.now();
    var dt = Math.min(0.05, (nowMs - lastT) / 1000 || 0.016);
    lastT = nowMs;
    var now = nowMs / 1000;
    var mt = state.musicTime();

    // 倒计时结束后启动真实音乐；加载/播放失败则回退到虚拟时钟
    if (musicUrl && !state.musicStarted && !state.musicFailed && mt >= 0) {
      state.musicStarted = true;
      startMusic();
    }

    // 拍点推进 + 超时 Miss（有真实音乐时不再播放占位节拍器）
    var beats = state.chart.beats;
    while (state.beatCursor < beats.length && mt >= beats[state.beatCursor].t) {
      var idx = state.beatCursor;
      if (!musicUrl || state.musicFailed) clickSound(idx % 4 === 0);
      // 方阵动作改由命中 registerHit / 超时 registerMiss 驱动，到点不自动齐舞
      if (beats[idx].wave) startWave(beats[idx].waveDir);
      state.beatCursor++;
    }
    for (var i = 0; i < beats.length; i++) {
      var b = beats[i];
      if (!b.judged && mt - b.t > CFG.judgeWindow.miss) registerMiss(i, false);
    }

    updateBubbles(mt);
    updateDancers(now);
    updateHUD();

    // 固定演出机位（lerp；触屏使用更近的机位）
    if (tmpPos) {
      var rig = camRig();
      tmpPos.set(rig.p[0], rig.p[1], rig.p[2]);
      C.camera.position.lerp(tmpPos, 1 - Math.exp(-dt * 3.2));
      tmpLook.set(rig.l[0], rig.l[1], rig.l[2]);
      C.camera.lookAt(tmpLook);
    }

    if (mt >= state.chart.duration && !state.ended) endGame();
  }

  // ---------- 进入 / 退出 ----------
  function clearKeys() {
    try {
      var k = C.keys;
      if (k) Object.keys(k).forEach(function (n) { k[n] = false; });
    } catch (e) {}
  }

  // 手机端没有真实 PointerLock：document.exitPointerLock() 不会触发 pointerlockchange，
  // controls.isLocked 可能仍为 true，主循环 Ax() 会继续贴地并做讲台碰撞，
  // 与演出固定机位对抗，表现为“卡在讲台后面”。这里手动解除伪锁并清移动输入。
  function releaseWalkControl() {
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    try {
      var ct = C && C.controls;
      if (ct && ct.isLocked) {
        ct.isLocked = false;
        if (ct.dispatchEvent) ct.dispatchEvent({ type: 'unlock' });
      }
    } catch (e) {}
    clearKeys();
    try {
      if (window.__dhMobile && window.__dhMobile.clearMoveKeys) window.__dhMobile.clearMoveKeys();
    } catch (e) {}
  }

  function startGame() {
    if (API.active) return;
    if (!isSunny()) { openDialog(); return; }
    if (otherModeActive()) return;
    closeDialog();
    API.active = true;
    document.body.classList.add('fan-active');
    releaseWalkControl();

    savedCam = { x: C.camera.position.x, y: C.camera.position.y, z: C.camera.position.z };
    buildCrowd();
    if (stageTeacher) stageTeacher.visible = false;
    tmpPos = new R.V3(); tmpLook = new R.V3();

    // 触屏端直接落到高空演出机位，避免起飞 lerp 的前几帧仍处于贴地碰撞高度，
    // 被讲台/台基碰撞推回而卡在讲台后。桌面端保留原有平滑飞镜。
    if (isTouchUI()) {
      var startRig = camRig();
      C.camera.position.set(startRig.p[0], startRig.p[1], startRig.p[2]);
      C.camera.lookAt(startRig.l[0], startRig.l[1], startRig.l[2]);
    }

    var ch = buildChart();
    var t0 = performance.now() / 1000 + 2.2; // 2.2s 准备，倒计时结束(mt=0)再放音乐
    state = {
      chart: ch, t0: t0, score: 0, combo: 0, maxCombo: 0, chaos: 0.15,
      counts: { perfect: 0, good: 0, miss: 0 }, beatCursor: 0, ended: false,
      waves: [], waveCount: 0, musicStarted: false, musicFailed: !musicUrl,
      musicTime: function () {
        // 始终由性能时钟驱动谱面：部分手机会暂停/挂起 HTMLAudio 且不触发 error，
        // 若改用 musicEl.currentTime，节拍时间会冻结，气泡停在轨道中段不下落。
        // 音频只负责播放，并在起播点与 mt=0 对齐。
        return performance.now() / 1000 - t0 + (CFG.musicOffset || 0) + (ch.offset || 0);
      }
    };
    // 准备期倒计时由 updateHUD 驱动
    resultEl.classList.remove('show');
    hudEl.classList.add('show');
    buildBubbles(ch); // 需在 HUD 显示后测量轨道尺寸
    lastT = performance.now();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(frame);
    // 音乐由 frame 在倒计时结束(mt>=0)时启动
  }

  function startMusic() {
    try {
      stopMusic();
      musicEl = new Audio(musicUrl);
      musicEl.loop = false;
      musicEl.preload = 'auto';
      musicEl.volume = 0.30; // z50：端手同步降低背景音乐，给击破音留出空间
      musicEl.addEventListener('error', function () { if (state) state.musicFailed = true; });
      musicEl.addEventListener('ended', function () { if (state && API.active && !state.ended) endGame(); });
      try { musicEl.currentTime = 0; } catch (seekErr) {}
      var p = musicEl.play();
      if (p && p.catch) p.catch(function () { if (state) state.musicFailed = true; });
    } catch (e) { if (state) state.musicFailed = true; }
  }
  function stopMusic() {
    if (musicEl) { try { musicEl.pause(); musicEl.src = ''; } catch (e) {} musicEl = null; }
  }

  function endGame() {
    if (!state || state.ended) return;
    state.ended = true;
    stopMusic();
    var c = state.counts, total = state.chart.beats.length;
    var acc = Math.round((c.perfect + c.good * 0.6) / total * 100);
    resultEl.querySelector('.r-score').textContent = state.score;
    resultEl.querySelector('.r-combo').textContent = state.maxCombo;
    resultEl.querySelector('.r-acc').textContent = acc + '%';
    resultEl.querySelector('.r-detail').textContent =
      'PERFECT ' + c.perfect + ' · GOOD ' + c.good + ' · MISS ' + c.miss;
    resultEl.classList.add('show');
  }

  function exitGame() {
    if (!API.active) { closeDialog(); return; }
    API.active = false;
    cancelAnimationFrame(rafId);
    stopMusic();
    hudEl.classList.remove('show');
    resultEl.classList.remove('show');
    document.body.classList.remove('fan-active');
    removeCrowd();
    if (stageTeacher) stageTeacher.visible = true;
    clearBubbles();
    clearKeys();
    // 回到演讲台台阶下，重新锁定鼠标继续漫游
    try {
      C.camera.position.set(CFG.exitX, CFG.eyeY, CFG.exitZ);
      if (C.controls && C.controls.lock) { var p = C.controls.lock(); if (p && p.catch) p.catch(function () {}); }
    } catch (e) {}
    state = null;
  }

  // ---------- 天气 / 互斥 ----------
  function isSunny() {
    var b = document.querySelector('#weatherBar [data-wx="blue"]');
    return !!(b && b.classList.contains('on'));
  }
  function otherModeActive() {
    try {
      if (window.RunGame && window.RunGame.active) return true;
      if (window.__dhBballEntry && window.__dhBballEntry.active) return true;
      var s = window.__snowGame && window.__snowGame.info && window.__snowGame.info();
      if (s && (s.active || s.dialogOpen)) return true;
    } catch (e) {}
    return false;
  }

  // ---------- DOM ----------
  function buildDOM() {
    var style = document.createElement('style');
    style.textContent = [
      '#fanTip{position:fixed;z-index:120;left:50%;bottom:22%;transform:translateX(-50%) translateY(10px);',
      ' display:none;align-items:center;gap:12px;padding:12px 20px;border-radius:14px;',
      ' background:rgba(60,16,22,.80);border:1px solid rgba(255,150,160,.42);color:#ffeef0;',
      ' font:800 15px/1.4 "Microsoft YaHei",sans-serif;box-shadow:0 14px 40px rgba(80,10,20,.5);',
      ' opacity:0;transition:.2s;white-space:nowrap}',
      '#fanTip.show{display:flex;opacity:1;transform:translateX(-50%) translateY(0)}',
      '#fanTip .key{display:inline-grid;place-items:center;min-width:32px;height:32px;padding:0 9px;border-radius:9px;',
      ' background:linear-gradient(135deg,#ff6a78,#d81e2a);color:#fff;font-weight:900;box-shadow:0 5px 16px rgba(216,30,42,.5)}',
      '#fanDialog{position:fixed;inset:0;z-index:121;display:none;align-items:center;justify-content:center;',
      ' background:rgba(40,10,16,.46);backdrop-filter:blur(3px)}',
      '#fanDialog.show{display:flex}',
      '#fanDialog .card{width:min(460px,calc(100vw - 40px));background:linear-gradient(165deg,rgba(74,20,28,.97),rgba(38,12,18,.97));',
      ' border:1px solid rgba(255,170,180,.34);border-radius:22px;padding:26px 28px;color:#fff0f2;',
      ' box-shadow:0 24px 70px rgba(30,4,10,.66);text-align:center;font-family:"Microsoft YaHei",sans-serif}',
      '#fanDialog .face{font-size:52px;line-height:1;margin-bottom:8px}',
      '#fanDialog h2{margin:4px 0 10px;font-size:21px;letter-spacing:2px}',
      '#fanDialog p{margin:0 0 20px;font-size:13.5px;line-height:1.95;color:#f6d9de}',
      '#fanDialog .row{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}',
      '#fanDialog button{appearance:none;border:0;border-radius:13px;padding:12px 22px;font:800 14px "Microsoft YaHei",sans-serif;cursor:pointer}',
      '#fanStart{background:linear-gradient(135deg,#ff6a78,#d81e2a);color:#fff;box-shadow:0 10px 26px rgba(216,30,42,.5)}',
      '#fanLater{background:rgba(255,255,255,.12);color:#ffe3e7;border:1px solid rgba(255,180,190,.28)!important}',
      '#fanHUD{position:fixed;inset:0;z-index:118;display:none;pointer-events:auto;font-family:"Microsoft YaHei",sans-serif}',
      '#fanHUD.show{display:block}',
      '#fanTop{position:absolute;top:18px;left:50%;transform:translateX(-50%);text-align:center;color:#fff;z-index:6;',
      ' text-shadow:0 3px 14px rgba(0,0,0,.6)}',
      '#fanScore{font-size:30px;font-weight:900;letter-spacing:1px}',
      '#fanCombo{font-size:16px;color:#ffd45e;min-height:22px}',
      '#fanProg{width:min(520px,70vw);height:8px;border-radius:99px;background:rgba(0,0,0,.35);margin:8px auto 0;overflow:hidden}',
      '#fanProg i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ff8a95,#ffd45e);border-radius:99px}',
      '#fanPrompt{position:absolute;left:50%;top:32%;z-index:5;transform:translate(-50%,-50%) scale(.8);opacity:0;',
      ' font-size:96px;font-weight:900;color:#ffd45e;text-shadow:0 8px 34px rgba(0,0,0,.7);transition:.12s;pointer-events:none}',
      '#fanPrompt.show{opacity:1;transform:translate(-50%,-50%) scale(1)}',
      '#fanJudge{position:absolute;left:50%;bottom:30%;z-index:5;transform:translateX(-50%) scale(.8);font-size:36px;font-weight:900;opacity:0;',
      ' text-shadow:0 4px 18px rgba(0,0,0,.65);transition:.12s;pointer-events:none;white-space:nowrap}',
      '#fanJudge.show{opacity:1;transform:translateX(-50%) scale(1)}',
      '#fanJudge.pf{color:#ffd45e}#fanJudge.gd{color:#9ff0c0}#fanJudge.ms{color:#ff9aa6}',
      '#fanLanes{position:absolute;inset:0;pointer-events:none;z-index:1}',
      '.fan-lane{position:absolute;top:74px;bottom:0;width:150px;pointer-events:auto;cursor:pointer;-webkit-tap-highlight-color:transparent}',
      '.fan-lane.left{left:clamp(8px,7vw,120px)}.fan-lane.right{right:clamp(8px,7vw,120px)}',
      '.fan-rail{position:absolute;left:50%;top:12%;bottom:17%;width:8px;transform:translateX(-50%);border-radius:99px;',
      ' background:linear-gradient(to bottom,rgba(255,255,255,0),rgba(255,255,255,.16))}',
      '.fan-hit{position:absolute;left:50%;bottom:15%;width:96px;height:96px;transform:translateX(-50%);border-radius:50%;',
      ' border:4px solid #8be7ff;box-shadow:0 0 24px rgba(79,195,247,.55),inset 0 0 18px rgba(79,195,247,.28);',
      ' background:#2fb8f0;display:block;}',
      '.fan-hit>i{display:none!important;width:0!important;height:0!important;background:transparent!important;box-shadow:none!important;}',
      '.fan-lane.left{--lc:#4fc3f7;--lg:rgba(79,195,247,.72);--bc:#4fc3f7}',
      '.fan-lane.right{--lc:#4fc3f7;--lg:rgba(79,195,247,.72);--bc:#4fc3f7}',
      '.fan-notes{position:absolute;inset:0;overflow:visible}',
      '.fan-bubble{position:absolute;left:50%;top:0;width:64px;height:64px;margin-left:-32px;margin-top:-32px;border-radius:50%;',
      ' opacity:0;will-change:transform,opacity;pointer-events:none;border:2px solid #8be7ff;',
      ' background:#2fb8f0!important;background-image:none!important;',
      ' box-shadow:0 0 18px rgba(79,195,247,.55);}',
      '.fan-bubble>i{display:none!important;}',
      '.fan-bubble.near{box-shadow:0 0 30px rgba(79,195,247,.82);}',
      '#fanBuild{position:absolute;left:10px;bottom:7px;z-index:7;pointer-events:none;',
      ' font:700 10px/1 -apple-system,BlinkMacSystemFont,"Microsoft YaHei",sans-serif;',
      ' color:rgba(255,255,255,.34);letter-spacing:.08em;text-shadow:0 1px 4px rgba(0,0,0,.5);}',
      '#fanExit{position:absolute;top:16px;right:18px;z-index:6;pointer-events:auto;appearance:none;cursor:pointer;',
      ' background:rgba(40,12,18,.72);color:#ffe3e7;border:1px solid rgba(255,170,180,.4);border-radius:12px;padding:10px 16px;font:800 13px "Microsoft YaHei"}',
      '#fanResult{position:fixed;inset:0;z-index:122;display:none;align-items:center;justify-content:center;background:rgba(30,6,12,.55);font-family:"Microsoft YaHei"}',
      '#fanResult.show{display:flex}',
      '#fanResult .card{width:min(420px,calc(100vw - 40px));background:linear-gradient(165deg,rgba(74,20,28,.98),rgba(34,10,16,.98));',
      ' border:1px solid rgba(255,190,198,.4);border-radius:22px;padding:28px;color:#fff0f2;text-align:center}',
      '#fanResult .r-score{font-size:46px;font-weight:900;color:#ffd45e;margin:6px 0}',
      '#fanResult .grid{display:flex;justify-content:space-around;margin:14px 0;font-size:14px;color:#f6d9de}',
      '#fanResult .r-detail{font-size:13px;color:#e9bcc4;margin-bottom:20px}',
      '#fanResult .row{display:flex;gap:12px;justify-content:center}',
      '#fanResult button{border:0;border-radius:13px;padding:12px 22px;font:800 14px "Microsoft YaHei";cursor:pointer}',
      '#fanAgain{background:linear-gradient(135deg,#ff6a78,#d81e2a);color:#fff}',
      '#fanBack{background:rgba(255,255,255,.12);color:#ffe3e7;border:1px solid rgba(255,180,190,.28)}',
      'body.fan-active #pauseMask,body.fan-dialog #pauseMask{display:none!important}',
      'body.fan-active #walkHud,body.fan-dialog #walkHud{display:none!important}',
      // ---------- 手机横屏矮高度：对话框可滚动、HUD/轨道收紧、触控更跟手 ----------
      '@media (orientation:landscape) and (max-height:540px){',
      ' body.is-touch #fanDialog .card,body.is-touch #fanResult .card{',
      '   width:min(560px,94vw);max-height:94vh;overflow-y:auto;-webkit-overflow-scrolling:touch;',
      '   padding:14px 20px;border-radius:18px;}',
      ' body.is-touch #fanDialog .face{font-size:38px;margin-bottom:2px;}',
      ' body.is-touch #fanDialog h2{font-size:17px;margin:2px 0 6px;}',
      ' body.is-touch #fanDialog p{font-size:12.5px;line-height:1.65;margin-bottom:12px;}',
      ' body.is-touch #fanDialog button,body.is-touch #fanResult button{padding:10px 18px;font-size:13px;}',
      ' body.is-touch #fanResult .r-score{font-size:34px;margin:2px 0;}',
      ' body.is-touch #fanResult .grid{margin:8px 0;}',
      ' body.is-touch #fanResult .r-detail{margin-bottom:12px;}',
      ' body.is-touch #fanTop{top:8px;}',
      ' body.is-touch #fanScore{font-size:22px;}',
      ' body.is-touch #fanCombo{font-size:13px;min-height:18px;}',
      ' body.is-touch #fanProg{margin-top:4px;height:6px;}',
      ' body.is-touch #fanPrompt{font-size:58px;top:27%;}',
      ' body.is-touch #fanJudge{font-size:26px;bottom:23%;}',
      ' body.is-touch #fanExit{top:8px;right:10px;padding:8px 13px;font-size:12px;}',
      ' body.is-touch .fan-lane{top:50px;touch-action:none;-webkit-user-select:none;user-select:none;}',
      ' body.is-touch .fan-lane.left{left:clamp(6px,5vw,90px);}',
      ' body.is-touch .fan-lane.right{right:clamp(6px,5vw,90px);}',
      ' body.is-touch .fan-hit{width:74px;height:74px;bottom:12%;',
      '   background:#2fb8f0!important;background-image:none!important;',
      '   border-color:#8be7ff!important;box-shadow:0 0 22px rgba(79,195,247,.72)!important;}',
      ' body.is-touch .fan-hit>i{display:none!important;}',
      ' body.is-touch .fan-bubble{width:50px;height:50px;margin-left:-25px;margin-top:-25px;',
      '   background:#2fb8f0!important;background-image:none!important;',
      '   border:2px solid #8be7ff!important;box-shadow:0 0 16px rgba(79,195,247,.62)!important;}',
      ' body.is-touch .fan-bubble>i{display:none!important;}',
      ' body.is-touch #fanBuild{bottom:5px;font-size:9px;}',
      '}'
    ].join('\n');
    document.head.appendChild(style);

    tipEl = document.createElement('div'); tipEl.id = 'fanTip';
    tipEl.innerHTML = '<span class="key">E</span><span id="fanTipText">参加扇子舞</span>';
    document.body.appendChild(tipEl);

    dlgEl = document.createElement('div'); dlgEl.id = 'fanDialog';
    dlgEl.innerHTML =
      '<div class="card"><div class="face">🪭</div><h2 id="fanDlgTitle">扇子舞</h2>' +
      '<p id="fanDlgText">节奏一响，扇浪就起。</p>' +
      '<div class="row"><button id="fanStart">开始起舞</button><button id="fanLater">再逛会儿</button></div></div>';
    document.body.appendChild(dlgEl);

    hudEl = document.createElement('div'); hudEl.id = 'fanHUD';
    hudEl.innerHTML =
      '<button id="fanExit" type="button">← 返回校园</button>' +
      '<div id="fanBuild">z52</div>' +
      '<div id="fanTop"><div id="fanScore">0</div><div id="fanCombo"></div>' +
      '<div id="fanProg"><i></i></div></div>' +
      '<div id="fanPrompt"></div><div id="fanJudge"></div>' +
      '<div id="fanLanes">' +
        '<div class="fan-lane left" data-lane="0"><div class="fan-rail"></div><div class="fan-notes"></div><div class="fan-hit"></div></div>' +
        '<div class="fan-lane right" data-lane="1"><div class="fan-rail"></div><div class="fan-notes"></div><div class="fan-hit"></div></div>' +
      '</div>';
    document.body.appendChild(hudEl);
    judgeEl = hudEl.querySelector('#fanJudge');
    comboEl = hudEl.querySelector('#fanCombo');
    scoreEl = hudEl.querySelector('#fanScore');
    progEl = hudEl.querySelector('#fanProg i');
    promptEl = hudEl.querySelector('#fanPrompt');
    laneLayers = [hudEl.querySelector('.fan-lane.left .fan-notes'), hudEl.querySelector('.fan-lane.right .fan-notes')];
    laneHits = [hudEl.querySelector('.fan-lane.left .fan-hit'), hudEl.querySelector('.fan-lane.right .fan-hit')];

    resultEl = document.createElement('div'); resultEl.id = 'fanResult';
    resultEl.innerHTML =
      '<div class="card"><h2>舞蹈结束</h2><div class="r-score">0</div>' +
      '<div class="grid"><div>最大连击<br><b class="r-combo">0</b></div><div>准确率<br><b class="r-acc">0%</b></div></div>' +
      '<div class="r-detail"></div><div class="row">' +
      '<button id="fanAgain" type="button">再来一次</button><button id="fanBack" type="button">返回校园</button>' +
      '</div></div>';
    document.body.appendChild(resultEl);

    document.getElementById('fanStart').addEventListener('click', function () { startGame(); });
    document.getElementById('fanLater').addEventListener('click', closeDialog);
    document.getElementById('fanBack').addEventListener('click', exitGame);
    document.getElementById('fanExit').addEventListener('click', exitGame);
    document.getElementById('fanAgain').addEventListener('click', function () {
      API.active = false;
      cancelAnimationFrame(rafId);
      resultEl.classList.remove('show');
      stopMusic(); removeCrowd(); state = null;
      startGame();
    });
    hudEl.querySelectorAll('.fan-lane').forEach(function (el) {
      el.addEventListener('pointerdown', function (e) { e.preventDefault(); judgeLane(Number(el.dataset.lane)); });
    });
  }

  function openDialog() {
    if (API.dialogOpen || API.active) return;
    API.dialogOpen = true;
    var sunny = isSunny();
    document.getElementById('fanDlgTitle').textContent = sunny ? '扇子舞' : '扇子舞 · 仅晴天开放';
    document.getElementById('fanDlgText').innerHTML = sunny
      ? '节奏一响，扇浪就起。'
      : '扇子舞只在 <b style="color:#ffd45e">☀️ 晴天</b> 开场。<br>请把天气切到「晴」后再来演讲台找我。';
    document.getElementById('fanStart').style.display = sunny ? '' : 'none';
    dlgEl.classList.add('show');
    document.body.classList.add('fan-dialog');
    setTip(false);
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  }
  function closeDialog() {
    API.dialogOpen = false;
    if (dlgEl) dlgEl.classList.remove('show');
    document.body.classList.remove('fan-dialog');
  }
  function setTip(show) { if (tipEl) tipEl.classList.toggle('show', !!show); }

  // ---------- 引导光圈 ----------
  function buildRing() {
    try {
      var MeshC = R.Mesh, Cyl = R.Geo.CylinderGeometry, Std = R.StdMat || R.Mat;
      if (!MeshC || !Cyl || !Std) return;
      var m = new Std({ color: 0xff3b4d, emissive: 0xd81e2a, emissiveIntensity: 0.9, transparent: true, opacity: 0.18 });
      ring = new MeshC(new Cyl(1.7, 1.7, 0.06, 44), m);
      ring.position.set(CFG.triggerX, 0.09, CFG.triggerZ);
      C.scene.add(ring);
    } catch (e) { ring = null; }
  }

  // ---------- 输入 ----------
  var BLOCK_KEYS = {
    Space: 1, ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1,
    KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, KeyQ: 1, KeyE: 1, KeyF: 1, KeyJ: 1, Enter: 1
  };
  function onKeyDown(e) {
    // 模态期间彻底拦住主程序按键（尤其 Q 会退出漫游、空格会触发按钮）
    if (API.active || API.dialogOpen) {
      e.stopPropagation();
      if (BLOCK_KEYS[e.code]) e.preventDefault();
    }
    if (API.active) {
      var laneMap = { ArrowLeft: 0, KeyA: 0, ArrowRight: 1, KeyD: 1 };
      if (laneMap[e.code] != null) { if (!e.repeat) judgeLane(laneMap[e.code]); return; }
      if (e.code === 'Escape') { exitGame(); }
      return;
    }
    if (API.dialogOpen) {
      if (e.code === 'Enter' || e.code === 'Space') { if (isSunny()) startGame(); }
      else if (e.code === 'Escape') { closeDialog(); }
      return;
    }
    if (e.code === 'KeyE' && !e.repeat && API.near) {
      e.preventDefault(); e.stopPropagation(); openDialog();
    }
  }

  // ---------- 距离轮询 ----------
  function tick() {
    if (!C || !C.camera) return;
    if (API.active || API.dialogOpen) { setTip(false); return; }
    if (otherModeActive()) { API.near = false; setTip(false); return; }

    var walking = document.body.classList.contains('walking');
    var p = C.camera.position;
    // 手机摇杆难精确停位：触屏端放宽触发半径与高度差
    var touch = document.body.classList.contains('is-touch');
    var radius = touch ? 5.4 : CFG.triggerR;
    var yTol = touch ? 2.2 : 1.1;
    var heightOk = Math.abs(p.y - CFG.eyeY) < yTol;
    var dist = Math.hypot(p.x - CFG.triggerX, p.z - CFG.triggerZ);
    API.near = !!(walking && heightOk && dist < radius);
    setTip(API.near);
    var txt = document.getElementById('fanTipText');
    if (txt) txt.textContent = isSunny() ? '参加扇子舞' : '扇子舞仅晴天开放';

    if (ring) {
      var target = API.near ? 0.6 : 0.15;
      ring.material.opacity += (target - ring.material.opacity) * 0.1;
      var s = API.near ? 1 + Math.sin(performance.now() * 0.006) * 0.05 : 1;
      ring.scale.set(s, 1, s);
    }
  }

  // ---------- 启动 ----------
  function boot() {
    C = window.__campus;
    if (!C || !C.scene || !C.camera) return false;
    R = collectTHREE(C.scene);
    if (!R.Group || !R.Geo.BoxGeometry || !R.Geo.SphereGeometry) return false;
    buildDOM();
    buildRing();
    buildStageTeacher();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', function () { laneGeom = null; });
    setInterval(tick, 90);
    return true;
  }

  // 供后续接音乐/谱面
  API.loadChart = function (ch) { chart = ch; };
  API.loadMusic = function (url) { musicUrl = url; };
  API.start = startGame;
  API.open = openDialog;
  API.exit = exitGame;
  API.wave = function (dir) { startWave(dir); };

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = boot(); } catch (e) { console.error('[fan-dance] boot error', e); }
    if (ok || ++tries > 100) clearInterval(timer);
  }, 200);
})();
