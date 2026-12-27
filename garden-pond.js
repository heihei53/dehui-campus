/* ===== 菜园东环廊中央：圆形水池 + 红/黄鲤鱼 =====
 * 与 index.html 菜园补丁中的 DH_POND 对齐（本地坐标 x0,z40.2）。
 * 优先挂到 window.__gardenPatch.group（菜园 dh-garden 组），否则按世界坐标落到场景。
 * 鱼群绕池缓游、摆尾；第一人称走近时用圆形碰撞挡在池沿外；雪天水面转薄冰色并隐藏鱼。
 */
(function () {
  'use strict';
  if (window.__dhGardenPond) return;
  window.__dhGardenPond = 1;

  // 菜园世界原点与地面（同 GX/GZ/GROUND）
  var GX = 64, GZ = -82, GROUND = 0.06;
  var POND = { x: 0, z: 40.2, plazaR: 4.8, pondR: 3.15 };
  var STAND_Y = 1.65;

  var C = null;
  var G = {};      // 几何构造器
  var StdMat = null;
  var pondGroup = null;
  var waterMat = null;
  var fishGroups = [];
  var lastT = 0;

  function ensureCampus() {
    if (C && G.Mesh && G.Cylinder && G.Group) return true;
    C = window.__campus;
    if (!C || !C.scene || !C.camera) { C = null; return false; }
    collectCtors();
    // geometry.type 是 “CylinderGeometry” 全名，这里补一组短名别名
    G.Cylinder = G.Cylinder || G.CylinderGeometry;
    G.Box = G.Box || G.BoxGeometry;
    G.Sphere = G.Sphere || G.SphereGeometry;
    return !!(G.Cylinder && G.Sphere && G.Box && G.Mesh && G.Group && StdMat);
  }

  function collectCtors() {
    try {
      C.scene.traverse(function (o) {
        if (o.isGroup && !G.Group) G.Group = o.constructor;
        if (o.isMesh) {
          if (o.geometry && o.geometry.type && !G[o.geometry.type]) G[o.geometry.type] = o.geometry.constructor;
          if (!G.Mesh) G.Mesh = o.constructor;
          var m = Array.isArray(o.material) ? o.material[0] : o.material;
          if (!StdMat && m && m.isMeshStandardMaterial) StdMat = m.constructor;
        }
      });
    } catch (e) {}
  }

  function mat(color, opts) {
    var o = { color: color, roughness: .8, metalness: 0 };
    if (opts) for (var k in opts) o[k] = opts[k];
    return new StdMat(o);
  }

  function addMesh(geo, material, x, y, z, parent) {
    var m = new G.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    (parent || pondGroup).add(m);
    return m;
  }

  function isSnowing() {
    try {
      var b = document.querySelector('#weatherBar [data-wx="snow"]');
      if (b && b.classList.contains('on')) return true;
      var w = window.__campus && window.__campus.weather;
      if (w && typeof w.cover === 'number' && w.cover > .5) return true;
    } catch (e) {}
    return false;
  }

  function build() {
    // 直接挂场景根并使用世界坐标（菜园组只有平移、无旋转缩放），避免异步挂载时序问题
    pondGroup = new G.Group();
    pondGroup.name = 'dh-garden-pond';
    C.scene.add(pondGroup);
    pondGroup.position.set(GX + POND.x, 0, GZ + POND.z);

    var plazaMat = mat('#b6a88b', { roughness: .95 });
    var stoneMat = mat('#9b9484', { roughness: .9 });
    var stoneMat2 = mat('#8a8375', { roughness: .92 });
    var bottomMat = mat('#33413c', { roughness: 1 });
    waterMat = mat('#3f9bb0', {
      roughness: .12, metalness: .08, transparent: true, opacity: .68,
      emissive: '#123a44', emissiveIntensity: .25, depthWrite: false
    });

    // 圆形铺装广场（盖住中央田埂路与跳过的田块）
    addMesh(new G.Cylinder(POND.plazaR, POND.plazaR + .08, .1, 56), plazaMat, 0, GROUND + .04, 0);
    // 池底
    addMesh(new G.Cylinder(POND.pondR, POND.pondR, .12, 48), bottomMat, 0, GROUND + .10, 0);
    // 水面
    var water = addMesh(new G.Cylinder(POND.pondR - .08, POND.pondR - .08, .16, 48), waterMat, 0, GROUND + .20, 0);
    water.castShadow = false;

    // 石砌池沿：一圈径向小石块
    var N = 38, rr = POND.pondR + .14;
    for (var i = 0; i < N; i++) {
      var a = i / N * Math.PI * 2;
      var st = addMesh(new G.Box(.48, .2, .32), i % 2 ? stoneMat : stoneMat2,
        Math.cos(a) * rr, GROUND + .30, Math.sin(a) * rr);
      st.rotation.y = -a - Math.PI / 2;
    }

    // 鲤鱼
    var palette = [0xe8502e, 0xf2b134, 0xe8502e, 0xf6e7c8, 0xf2b134, 0xd83a22,
                   0xf2b134, 0xe8502e, 0xf6e7c8, 0xef8a2c];
    var bodyGeo = new G.Sphere(1, 14, 10);
    var tailGeo = new G.Box(.05, .16, .18);
    for (var f = 0; f < palette.length; f++) {
      var fg = new G.Group();
      var body = new G.Mesh(bodyGeo, mat(palette[f], { roughness: .45, emissive: palette[f], emissiveIntensity: .10 }));
      body.scale.set(.11, .09, .27);
      body.castShadow = false;
      var tail = new G.Mesh(tailGeo, body.material);
      tail.position.set(0, 0, -.26);
      tail.scale.set(1, .8, 1);
      fg.add(body); fg.add(tail);
      pondGroup.add(fg);
      fishGroups.push({
        g: fg, tail: tail,
        r: .7 + Math.random() * (POND.pondR - 1.3),
        a: Math.random() * Math.PI * 2,
        speed: .35 + Math.random() * .35,
        dir: Math.random() < .5 ? 1 : -1,
        phase: Math.random() * Math.PI * 2,
        y: GROUND + .19 + Math.random() * .05
      });
    }
  }

  function updateFishDt(dt, t) {
    for (var i = 0; i < fishGroups.length; i++) {
      var f = fishGroups[i];
      f.a += f.speed * dt * f.dir;
      var rr = f.r + Math.sin(t * .5 + f.phase) * .28;
      f.g.position.set(Math.cos(f.a) * rr, f.y + Math.sin(t * 2 + f.phase) * .015, Math.sin(f.a) * rr);
      f.g.rotation.y = Math.atan2(-Math.sin(f.a) * f.dir, Math.cos(f.a) * f.dir);
      f.tail.rotation.y = Math.sin(t * 9 + f.phase) * .55;
    }
  }

  function pondCollision() {
    if (!document.body.classList.contains('walking') || !document.pointerLockElement) return;
    var cam = C.camera.position;
    if (Math.abs(cam.y - STAND_Y) > .7) return; // 跳跃/坐姿/其他模式不推
    var wx = GX + POND.x, wz = GZ + POND.z;
    var dx = cam.x - wx, dz = cam.z - wz;
    var d = Math.hypot(dx, dz);
    var minD = POND.pondR + .42;
    if (d < minD && d > 1e-4) {
      cam.x = wx + dx / d * minD;
      cam.z = wz + dz / d * minD;
    }
  }

  var snowState = false, snowCheck = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!pondGroup) return;
    var t = ts * .001;
    var dt = lastT ? Math.min(.05, t - lastT) : .016;
    lastT = t;

    updateFishDt(dt, t);
    pondCollision();

    snowCheck += dt;
    if (snowCheck > .5) {
      snowCheck = 0;
      var snow = isSnowing();
      if (snow !== snowState) {
        snowState = snow;
        if (snow) {
          waterMat.color.set('#cfe0ea');
          waterMat.opacity = .88;
          waterMat.emissive.set('#9fb6c4');
          fishGroups.forEach(function (f) { f.g.visible = false; });
        } else {
          waterMat.color.set('#3f9bb0');
          waterMat.opacity = .68;
          waterMat.emissive.set('#123a44');
          fishGroups.forEach(function (f) { f.g.visible = true; });
        }
      }
    }
  }

  var built = false, tries = 0;
  function start() {
    if (built) return true;
    if (!ensureCampus()) { if (++tries > 150) console.warn('[garden-pond] 等待场景构造器超时'); return false; }
    try {
      build();
      built = true;
      window.__dhPondStatus = {
        built: true, x: GX + POND.x, z: GZ + POND.z,
        fish: fishGroups.length, at: new Date().toISOString()
      };
      console.info('[garden-pond] 水池已生成于世界坐标', GX + POND.x, GZ + POND.z, '鲤鱼', fishGroups.length);
      requestAnimationFrame(frame);
      return true;
    } catch (e) {
      console.error('[garden-pond] 构建失败', e);
      window.__dhPondStatus = { built: false, error: String(e && e.message || e) };
      return true; // 构造错误重试也不会好，停止轮询避免刷屏
    }
  }

  if (!start()) {
    var timer = setInterval(function () {
      if (start()) clearInterval(timer);
    }, 200);
  }
})();
