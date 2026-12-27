/* 德惠实小校园 —— 太阳方位/高度 rig（v3）
 * 晴(blue)/雨(rain)/雪(snow)：正南稍偏东 15°，高度角 DAY_ELEV。
 * 黄昏(sunny)：东北，高度角 DUSK_ELEV（保持较高）。
 * 水平半径沿用主程序初始值；方位与高度在切换时一起平滑过渡。
 * 依赖内联补丁暴露 window.__dhSunRefs = {light:ni,disc:ti,glow:Hs}。
 * 不依赖全局 THREE，只写 position。幂等：window.__dhSunRigV3。
 */
(function () {
  'use strict';
  if (window.__dhSunRigV3) return;
  window.__dhSunRigV3 = true;

  var SPEED = 2.2;      // 过渡速率，与天气颜色插值(~2.1)接近
  var EAST_DEG = 15;    // 正南偏东角度
  var DAY_ELEV = 50;    // 晴/雨/雪太阳高度角（度），由 55 稍降
  var DUSK_ELEV = 55;   // 黄昏高度角（本轮不动）
  var DEG = Math.PI / 180;

  // 罗盘校准（与主程序罗盘模块一致）：+x≈北，+z≈东
  var NX = 0.9923, NZ = -0.1240;
  var EX = 0.1240, EZ = 0.9923;

  function unit(x, z) {
    var l = Math.hypot(x, z) || 1;
    return { x: x / l, z: z / l };
  }

  // 正南 = -北；东 = +东；从正南朝东转 EAST_DEG
  var S = unit(-NX, -NZ);
  var E = unit(EX, EZ);
  var er = EAST_DEG * DEG, ce = Math.cos(er), se = Math.sin(er);
  var dayDir = unit(ce * S.x + se * E.x, ce * S.z + se * E.z);
  // 东北 = 北 + 东
  var duskDir = unit(NX + EX, NZ + EZ);

  var DAY_AZ = Math.atan2(dayDir.z, dayDir.x);
  var DUSK_AZ = Math.atan2(duskDir.z, duskDir.x);
  var DAY_EL = DAY_ELEV * DEG;
  var DUSK_EL = DUSK_ELEV * DEG;

  var objects = [];
  var initialized = false;
  var last = 0;
  var diag = {
    state: 'boot', mode: null, dusk: false,
    eastDeg: EAST_DEG, dayElev: DAY_ELEV, duskElev: DUSK_ELEV,
    dayAzDeg: DAY_AZ / DEG, duskAzDeg: DUSK_AZ / DEG, count: 0
  };
  window.__dhSunRig = diag;

  function currentMode() {
    var b = document.querySelector('#weatherBar button.on');
    return (b && b.dataset && b.dataset.wx) || 'blue';
  }

  function apply(it) {
    var y = it.rh * Math.tan(it.elev);
    it.obj.position.set(
      it.rh * Math.cos(it.az), y, it.rh * Math.sin(it.az)
    );
  }

  function addObject(obj) {
    if (!obj || !obj.position) return;
    var x = obj.position.x, y = obj.position.y, z = obj.position.z;
    var rh = Math.hypot(x, z);
    objects.push({
      obj: obj,
      rh: rh,
      az: Math.atan2(z, x),
      elev: Math.atan2(y, rh)
    });
  }

  function snap(dusk) {
    var az = dusk ? DUSK_AZ : DAY_AZ;
    var elev = dusk ? DUSK_EL : DAY_EL;
    for (var i = 0; i < objects.length; i++) {
      var it = objects[i];
      it.az = az;
      it.elev = elev;
      apply(it);
    }
  }

  function init(refs) {
    objects = [];
    addObject(refs.light);
    addObject(refs.disc);
    addObject(refs.glow);
    initialized = objects.length > 0;
    diag.count = objects.length;
    if (initialized) {
      snap(currentMode() === 'sunny');
      diag.state = 'ready';
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!initialized) {
      var refs = window.__dhSunRefs;
      if (refs) {
        try { init(refs); }
        catch (e) { diag.state = 'init-error:' + (e && e.message); }
      } else {
        diag.state = 'waiting-refs';
        return;
      }
    }
    if (!initialized) return;

    if (!last) last = now;
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    var k = 1 - Math.exp(-dt * SPEED);

    var mode = currentMode();
    var dusk = mode === 'sunny';
    diag.mode = mode;
    diag.dusk = dusk;

    var targetAz = dusk ? DUSK_AZ : DAY_AZ;
    var targetEl = dusk ? DUSK_EL : DAY_EL;

    for (var i = 0; i < objects.length; i++) {
      var it = objects[i];
      var dAz = Math.atan2(
        Math.sin(targetAz - it.az),
        Math.cos(targetAz - it.az)
      );
      if (Math.abs(dAz) < 0.0008) it.az = targetAz;
      else it.az += dAz * k;

      var dEl = targetEl - it.elev;
      if (Math.abs(dEl) < 0.0008) it.elev = targetEl;
      else it.elev += dEl * k;

      apply(it);
    }
    diag.state = 'running';
  }

  requestAnimationFrame(frame);
})();
