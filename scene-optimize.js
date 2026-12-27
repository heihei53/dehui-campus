/* ===== 德惠实小 3D 校园：静态合批 + 小物件投影精简 scene-optimize.js =====
 * 设计原则：
 * 1. 只合并同一父组、同一材质、同一顶点格式的静态网格；合并后仍挂在原父组下，
 *    因此父组移动/显隐和天气材质 uniform 仍然生效。
 * 2. 会动、会随季节显隐、带交互/动画 userData、透明、蒙皮、实例化、多材质的对象不合并。
 * 3. 原始网格只隐藏、不删除，几何/材质/碰撞坐标仍保留；可通过 __dhSceneOptimize.restore() 还原。
 * 4. 小物件关闭 castShadow，减少阴影贴图渲染；不影响 receiveShadow 和碰撞。
 */
(function () {
  'use strict';
  if (window.__dhSceneOptimizeLoaded) return;
  window.__dhSceneOptimizeLoaded = true;

  var VERSION = '20261223d-photo-exclude';
  var SETTINGS_KEY = 'dh_scene_opt_v1';
  var MIN_BATCH = 4;
  var SHADOW_DELAY = 8000;
  var AUTO_DELAY = 24000; // 等绿化避让、天气和各模块的延迟遍历完成。
  var IDLE_RETRY = 2000;
  var SAMPLE_MS = 1200;
  var SHADOW_RADIUS_DESKTOP = 0.42;
  var SHADOW_RADIUS_TOUCH = 0.55;

  // 这些模块有独立动画、季节显隐、采摘状态或手持模型，不做静态合批。
  var BLOCK_NAME = /dh-(farm|farm-game|farm-stall|farm-teacher|farm-crop|farm-hand|garden-crops|garden-pond|garden-lights|winter|back-lights|birds|clouds|sun|rain|snow|fan|bball|run|mobile|player|basket|photo)/i;

  var C = null;
  var scene = null;
  var Matrix4Ctor = null;
  var MeshCtor = null;
  var AttrCtor = null;
  var IndexAttrCtor = null;

  var batches = [];
  var prunedShadows = 0;
  var shadowOriginals = new WeakMap();
  var running = false;
  var merged = false;
  var shadowTimer = 0;
  var idleTimer = 0;

  function loadSettings() {
    var d = { merge: true, shadow: true, auto: true };
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && typeof p === 'object') {
          if (typeof p.merge === 'boolean') d.merge = p.merge;
          if (typeof p.shadow === 'boolean') d.shadow = p.shadow;
          if (typeof p.auto === 'boolean') d.auto = p.auto;
        }
      }
    } catch (e) {}
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('dhmerge') === '0') d.merge = false;
      if (q.get('dhshadow') === '0') d.shadow = false;
    } catch (e) {}
    return d;
  }

  var settings = loadSettings();

  function isTouchLike() {
    try {
      return window.matchMedia('(max-width: 820px), (pointer: coarse)').matches;
    } catch (e) {
      return false;
    }
  }

  function isCameraChild(o) {
    var cam = C && C.camera;
    if (!cam) return false;
    var p = o;
    while (p) {
      if (p === cam) return true;
      p = p.parent;
    }
    return false;
  }

  function blockedReason(o) {
    var p = o;
    while (p && p !== scene) {
      if (p.name && BLOCK_NAME.test(p.name)) return 'name:' + p.name;
      // 角色骨骼、草叶摆动、冬季叶材状态、隐藏树标记等都保存在 userData。
      if (p.userData && Object.keys(p.userData).length) return 'userData';
      p = p.parent;
    }
    return null;
  }

  function attributeSignature(g) {
    var names = Object.keys(g.attributes || {}).sort();
    var parts = names.map(function (name) {
      var a = g.attributes[name];
      return [
        name,
        a.itemSize,
        a.normalized ? 1 : 0,
        a.isInterleavedBufferAttribute ? 1 : 0,
        a.array ? a.array.constructor.name : 'arr'
      ].join(':');
    });
    return parts.join('|') + ';idx=' + (g.index ? (g.index.array ? g.index.array.constructor.name : 'idx') : 'none');
  }

  function geometryEligible(g) {
    if (!g || !g.attributes || !g.attributes.position) return false;
    if (g.morphAttributes && Object.keys(g.morphAttributes).length) return false;
    var names = Object.keys(g.attributes);
    for (var i = 0; i < names.length; i++) {
      var a = g.attributes[names[i]];
      if (!a || a.isInterleavedBufferAttribute) return false;
    }
    return true;
  }

  function snapshotMatrices() {
    var map = new Map();
    scene.updateMatrixWorld(true);
    scene.traverse(function (o) {
      if (o.isMesh) map.set(o.uuid, Array.prototype.slice.call(o.matrixWorld.elements));
    });
    return map;
  }

  function matricesChanged(a, b) {
    if (!a || !b || a.length !== b.length) return true;
    for (var i = 0; i < a.length; i++) {
      if (Math.abs(a[i] - b[i]) > 1e-5) return true;
    }
    return false;
  }

  function sampleDynamicMeshes() {
    var before = snapshotMatrices();
    return new Promise(function (resolve) {
      setTimeout(function () {
        var after = snapshotMatrices();
        var dynamic = new Set();
        before.forEach(function (m, uuid) {
          var n = after.get(uuid);
          if (matricesChanged(m, n)) dynamic.add(uuid);
        });
        resolve(dynamic);
      }, SAMPLE_MS);
    });
  }

  function collectGroups(dynamic) {
    var groups = new Map();
    var excluded = {};
    var attrNames = null;

    scene.traverse(function (o) {
      if (!o.isMesh) return;
      if (o.userData && o.userData.dhStaticBatch) return;
      if (o.userData && o.userData.__dhBatched) return;

      var reason = blockedReason(o);
      if (reason) {
        var key0 = reason.indexOf('userData') === 0 ? 'userData' : reason;
        excluded[key0] = (excluded[key0] || 0) + 1;
        return;
      }
      if (!o.visible) { excluded.invisible = (excluded.invisible || 0) + 1; return; }
      if (dynamic && dynamic.has(o.uuid)) { excluded.dynamic = (excluded.dynamic || 0) + 1; return; }
      if (isCameraChild(o)) { excluded.camera = (excluded.camera || 0) + 1; return; }
      if (Array.isArray(o.material) || !o.material) { excluded.materialArray = (excluded.materialArray || 0) + 1; return; }

      var mat = o.material;
      if (mat.transparent) { excluded.transparent = (excluded.transparent || 0) + 1; return; }
      if (mat.isShaderMaterial) { excluded.shader = (excluded.shader || 0) + 1; return; }
      if (o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh) { excluded.specialMesh = (excluded.specialMesh || 0) + 1; return; }
      if (o.morphTargetInfluences && o.morphTargetInfluences.length) { excluded.morph = (excluded.morph || 0) + 1; return; }
      if (!geometryEligible(o.geometry)) { excluded.geometry = (excluded.geometry || 0) + 1; return; }
      if (o.layers && o.layers.mask !== 1) { excluded.layers = (excluded.layers || 0) + 1; return; }

      var g = o.geometry;
      var sig = attributeSignature(g);
      if (!attrNames) attrNames = Object.keys(g.attributes).sort();

      var key = [
        o.parent.uuid,
        mat.uuid,
        sig,
        o.renderOrder || 0,
        o.castShadow ? 1 : 0,
        o.receiveShadow ? 1 : 0,
        o.frustumCulled === false ? 0 : 1
      ].join('|');

      if (!groups.has(key)) {
        groups.set(key, {
          parent: o.parent,
          material: mat,
          sig: sig,
          attrNames: Object.keys(g.attributes).sort(),
          indexed: !!g.index,
          renderOrder: o.renderOrder || 0,
          castShadow: !!o.castShadow,
          receiveShadow: !!o.receiveShadow,
          frustumCulled: o.frustumCulled !== false,
          meshes: []
        });
      }
      groups.get(key).meshes.push(o);
    });

    var ready = [];
    groups.forEach(function (grp) {
      if (grp.meshes.length >= MIN_BATCH) ready.push(grp);
    });
    return { groups: ready, excluded: excluded };
  }

  function buildBatch(grp) {
    var parent = grp.parent;
    var first = grp.meshes[0];
    var attrNames = grp.attrNames;
    var totalVertices = 0;
    var totalIndices = 0;
    var indexed = grp.indexed;

    grp.meshes.forEach(function (m) {
      totalVertices += m.geometry.attributes.position.count;
      if (indexed) totalIndices += m.geometry.index.count;
    });

    var arrays = {};
    attrNames.forEach(function (name) {
      var srcAttr = first.geometry.attributes[name];
      arrays[name] = new srcAttr.array.constructor(totalVertices * srcAttr.itemSize);
    });
    var indexArray = indexed ? new Uint32Array(totalIndices) : null;

    var inverseParent = parent.matrixWorld.clone().invert();
    var vertexOffset = 0;
    var indexOffset = 0;

    grp.meshes.forEach(function (mesh) {
      var localMatrix = new Matrix4Ctor().multiplyMatrices(inverseParent, mesh.matrixWorld);
      var g = mesh.geometry.clone();
      g.applyMatrix4(localMatrix);

      attrNames.forEach(function (name) {
        var src = g.attributes[name];
        var dst = arrays[name];
        dst.set(src.array, vertexOffset * src.itemSize);
      });

      if (indexed) {
        var idx = g.index.array;
        for (var i = 0; i < idx.length; i++) {
          indexArray[indexOffset + i] = idx[i] + vertexOffset;
        }
        indexOffset += idx.length;
      }

      vertexOffset += g.attributes.position.count;
      g.dispose();
    });

    // 以第一个几何体为模板拿到正确的 BufferGeometry 运行时类型，再清空重建。
    var ng = first.geometry.clone();
    Object.keys(ng.attributes).forEach(function (name) { ng.deleteAttribute(name); });
    ng.setIndex(null);
    if (typeof ng.clearGroups === 'function') ng.clearGroups();

    attrNames.forEach(function (name) {
      var srcAttr = first.geometry.attributes[name];
      ng.setAttribute(name, new AttrCtor(arrays[name], srcAttr.itemSize, !!srcAttr.normalized));
    });
    if (indexed) ng.setIndex(new IndexAttrCtor(indexArray, 1));
    ng.computeBoundingBox();
    ng.computeBoundingSphere();

    var batch = new MeshCtor(ng, grp.material);
    batch.name = 'dh-static-batch';
    batch.castShadow = grp.castShadow;
    batch.receiveShadow = grp.receiveShadow;
    batch.renderOrder = grp.renderOrder;
    batch.frustumCulled = grp.frustumCulled;
    batch.userData.dhStaticBatch = true;
    batch.userData.sourceCount = grp.meshes.length;
    parent.add(batch);

    var sources = grp.meshes.slice();
    var oldRaycasts = [];
    sources.forEach(function (m) {
      oldRaycasts.push(m.raycast);
      m.visible = false;
      m.userData.__dhBatched = true;
      // 隐藏的源网格不应再参与射线检测；碰撞和玩法距离判定不依赖 raycast。
      m.raycast = function () {};
    });

    batches.push({ batch: batch, sources: sources, oldRaycasts: oldRaycasts });
    return sources.length;
  }

  function mergeStatic(dynamic) {
    if (merged) return { skipped: 'already-merged', batches: batches.length };
    scene.updateMatrixWorld(true);
    var collected = collectGroups(dynamic);
    var mergedMeshes = 0;
    var builtGroups = 0;
    var errors = [];

    collected.groups.forEach(function (grp) {
      try {
        mergedMeshes += buildBatch(grp);
        builtGroups++;
      } catch (e) {
        errors.push(String(e && e.message || e));
      }
    });

    merged = true;
    return {
      candidateGroups: collected.groups.length,
      batches: builtGroups,
      mergedMeshes: mergedMeshes,
      excluded: collected.excluded,
      errors: errors.slice(0, 5)
    };
  }

  function worldRadius(o) {
    var g = o.geometry;
    if (!g) return 0;
    if (!g.boundingSphere) {
      try { g.computeBoundingSphere(); } catch (e) { return 0; }
    }
    if (!g.boundingSphere) return 0;
    var s = o.scale;
    var maxScale = Math.max(Math.abs(s.x || 1), Math.abs(s.y || 1), Math.abs(s.z || 1));
    return g.boundingSphere.radius * maxScale;
  }

  function pruneSmallShadows() {
    if (!settings.shadow || !C || !C.renderer) return { skipped: 'disabled' };
    var threshold = isTouchLike() ? SHADOW_RADIUS_TOUCH : SHADOW_RADIUS_DESKTOP;
    var before = prunedShadows;

    scene.traverse(function (o) {
      if (!o.isMesh || !o.castShadow) return;
      if (o.userData && (o.userData.dhStaticBatch || o.userData.keepShadow || o.userData.dhNoShadowPrune)) return;
      if (isCameraChild(o)) return;
      var r = worldRadius(o);
      if (r > 0 && r < threshold) {
        if (!shadowOriginals.has(o)) shadowOriginals.set(o, true);
        o.castShadow = false;
        prunedShadows++;
      }
    });

    return { threshold: threshold, newlyPruned: prunedShadows - before, totalPruned: prunedShadows };
  }

  function restore() {
    batches.forEach(function (item) {
      try {
        if (item.batch.parent) item.batch.parent.remove(item.batch);
        item.batch.geometry.dispose();
      } catch (e) {}
      item.sources.forEach(function (m, i) {
        m.visible = true;
        delete m.userData.__dhBatched;
        if (item.oldRaycasts[i]) m.raycast = item.oldRaycasts[i];
      });
    });
    batches = [];
    merged = false;

    shadowOriginals.forEach(function (cast, o) { o.castShadow = cast; });
    shadowOriginals = new WeakMap();
    prunedShadows = 0;
    return { restored: true };
  }

  function info() {
    return {
      version: VERSION,
      settings: settings,
      merged: merged,
      batches: batches.length,
      hiddenSourceMeshes: batches.reduce(function (n, b) { return n + b.sources.length; }, 0),
      prunedShadows: prunedShadows,
      running: running
    };
  }

  function run(opts) {
    opts = opts || {};
    if (running) return Promise.resolve({ skipped: 'running' });
    C = window.__campus;
    if (!C || !C.scene) return Promise.resolve({ skipped: 'no-campus' });

    scene = C.scene;
    if (!Matrix4Ctor) Matrix4Ctor = C.camera.matrixWorld.constructor;

    return new Promise(function (resolve) {
      try {
        scene.traverse(function (o) {
          if (o.isMesh) {
            MeshCtor = o.constructor;
            if (o.geometry && o.geometry.attributes && o.geometry.attributes.position) {
              AttrCtor = o.geometry.attributes.position.constructor;
            }
            if (o.geometry && o.geometry.index) {
              IndexAttrCtor = o.geometry.index.constructor;
            }
          }
        });

        if (!MeshCtor || !Matrix4Ctor || !AttrCtor || !IndexAttrCtor) {
          resolve({ skipped: 'constructors-missing' });
          return;
        }

        running = true;
        var sampleMs = typeof opts.sampleMs === 'number' ? opts.sampleMs : SAMPLE_MS;
        var doMerge = opts.merge !== undefined ? !!opts.merge : settings.merge;
        var doShadow = opts.shadow !== undefined ? !!opts.shadow : settings.shadow;

        var finish = function (dynamic) {
          var mergeStats = { skipped: 'disabled' };
          var shadowStats = { skipped: 'disabled' };
          try {
            if (doMerge) mergeStats = mergeStatic(dynamic);
          } catch (e) {
            mergeStats = { error: String(e && e.stack || e) };
          }
          try {
            if (doShadow) shadowStats = pruneSmallShadows();
          } catch (e) {
            shadowStats = { error: String(e && e.stack || e) };
          }
          running = false;
          var result = { merge: mergeStats, shadow: shadowStats, info: info() };
          try {
            document.documentElement.dataset.dhSceneOptimize = JSON.stringify(result);
          } catch (e) {}
          resolve(result);
        };

        if (doMerge && sampleMs > 0) {
          sampleDynamicMeshes().then(finish);
        } else {
          finish(null);
        }
      } catch (e) {
        running = false;
        resolve({ error: String(e && e.stack || e) });
      }
    });
  }

  window.__dhSceneOptimize = {
    version: VERSION,
    run: run,
    mergeNow: function (opts) { return run(Object.assign({ sampleMs: 0 }, opts || {})); },
    pruneShadows: pruneSmallShadows,
    restore: restore,
    info: info
  };

  function isUserBusy() {
    try {
      return /(^|\s)(walking|running|bball-active|fan-active|snow-active|farm-dialog)(\s|$)/.test(document.body.className);
    } catch (e) {
      return false;
    }
  }

  function boot() {
    C = window.__campus;
    if (!C || !C.scene || !C.camera) return false;
    if (!settings.auto) return true;

    clearTimeout(shadowTimer);
    shadowTimer = setTimeout(function () {
      run({ merge: false }).then(function (r) {
        try { console.info('[scene-optimize:shadow]', r); } catch (e) {}
      });
    }, SHADOW_DELAY);

    var waited = 0;
    clearInterval(idleTimer);
    idleTimer = setInterval(function () {
      waited += IDLE_RETRY;
      if (merged) {
        clearInterval(idleTimer);
        return;
      }
      if (waited < AUTO_DELAY || isUserBusy() || running) return;
      clearInterval(idleTimer);
      run({ shadow: false }).then(function (r) {
        try { console.info('[scene-optimize:merge]', r); } catch (e) {}
      });
    }, IDLE_RETRY);
    return true;
  }

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = boot(); } catch (e) { ok = true; }
    if (ok || ++tries > 200) clearInterval(timer);
  }, 250);
})();
