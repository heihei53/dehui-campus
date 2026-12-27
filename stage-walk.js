/* ===== 德惠校园 z55：演讲台可行走台阶 =====
 * 演讲台中心 (9.6,-43.2)，台面高 1.13；台前三级台阶高 .72/.48/.24。
 * 主程序仍负责水平移动、跳跃和相机眼高；这里只提供当前 x/z 对应的地面高度。
 * 同时 index.html 已移除台基/台阶的旧 AABB 隐形阻挡。
 */
(function () {
  'use strict';

  var VERSION = '20261227z55-stage-walkable';
  var EYE_HEIGHT = 1.65;

  // 与 index.html 中演讲台建模尺寸保持一致，边界略微外扩避免接缝漏判。
  var TOP = {
    x0: 4.35,
    x1: 14.85,
    z0: -45.38,
    z1: -41.02,
    h: 1.13
  };

  // z 越小越靠操场/触发点；三级台阶由高到低向南展开。
  var STEPS = [
    { x0: 5.55, x1: 13.65, z0: -45.99, z1: -45.08, h: 0.72 },
    { x0: 5.55, x1: 13.65, z0: -46.73, z1: -45.89, h: 0.48 },
    { x0: 5.55, x1: 13.65, z0: -47.49, z1: -46.63, h: 0.24 }
  ];

  function inside(x, z, r) {
    return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  }

  function groundHeightAt(x, z) {
    if (typeof x !== 'number' || typeof z !== 'number' || !isFinite(x) || !isFinite(z)) return 0;

    var h = 0;
    if (inside(x, z, TOP)) h = TOP.h;

    // 台阶与台基有少量重叠，取较高面，避免接缝处被较低台阶拉下去。
    for (var i = 0; i < STEPS.length; i++) {
      if (inside(x, z, STEPS[i]) && STEPS[i].h > h) h = STEPS[i].h;
    }
    return h;
  }

  // 主程序跳跃/贴地逻辑每帧调用；无状态，避免同一帧多次取值造成高度漂移。
  window.__dhWalkGroundY = groundHeightAt;

  window.__dhStageWalk = {
    version: VERSION,
    eyeHeight: EYE_HEIGHT,
    top: TOP,
    steps: STEPS,
    heightAt: groundHeightAt
  };

  try {
    console.info('[dh-stage-walk]', VERSION, '演讲台台阶可行走');
  } catch (e) {}
})();
