/* DH-MATERIAL-SKINS v20261227z60
 * 菜园木作木纹（调浅）、土地颗粒/凹凸、树干树皮纹、体育馆石纹。
 * 只替换材质贴图、bumpMap 和几何 UV，不重建模型、不改碰撞。
 */
(function () {
  'use strict';
  if (window.__dhMaterialSkins) return;

  var VERSION = '20261227z60b-bark-srgb-detect';
  var WOOD_TILE_M = 1.75;
  var STONE_TILE_M = 2.35;
  var SOIL_TILE_M = 1.15;
  var BARK_AROUND_M = 1.05;
  var BARK_HEIGHT_M = 2.1;

  var WOOD_COLORS = {
    '9a6b3d': 'wood',
    '74491f': 'wood-dark',
    'c8b27a': 'bamboo',
    '6f5b46': 'wood-roof',
    '8a5a32': 'stall-wood',
    '5f3b22': 'stall-dark'
  };

  var WOOD_LIGHTEN = {
    'wood': 0.22,
    'wood-dark': 0.29,
    'bamboo': 0.12,
    'wood-roof': 0.20,
    'stall-wood': 0.21,
    'stall-dark': 0.27
  };

  var SOIL_COLORS = {
    '8d8377': 'soil-path',
    'b09468': 'soil-dry',
    'c2a878': 'soil-road',
    '54371f': 'soil-bed',
    '6b4426': 'soil-field',
    '8a5a34': 'soil-ridge'
  };

  var STONE_COLORS = {
    'cfd2ce': 'stone-light',
    'c4c9c4': 'stone-light',
    'd2d5d1': 'stone-light',
    '8b857d': 'stone-dark'
  };

  var BUMP_SCALE = {
    'soil-path': 0.018,
    'soil-dry': 0.024,
    'soil-road': 0.022,
    'soil-bed': 0.052,
    'soil-field': 0.043,
    'soil-ridge': 0.034,
    'bark': 0.065
  };

  var stats = {
    woodMaterials: 0,
    soilMaterials: 0,
    barkMaterials: 0,
    stoneMaterials: 0,
    wallMaterials: 0,
    boxUvs: 0,
    cylinderUvs: 0
  };
  var colorCanvasCache = {};
  var bumpCanvasCache = {};
  var texCtor = null;

  function hexToRgb(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (!isFinite(n)) return { r: 154, g: 107, b: 61 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function clamp255(v) { return Math.max(0, Math.min(255, Math.round(v))); }

  function shade(rgb, t) {
    if (t >= 0) {
      return {
        r: clamp255(rgb.r + (255 - rgb.r) * t),
        g: clamp255(rgb.g + (255 - rgb.g) * t),
        b: clamp255(rgb.b + (255 - rgb.b) * t)
      };
    }
    var k = 1 + t;
    return { r: clamp255(rgb.r * k), g: clamp255(rgb.g * k), b: clamp255(rgb.b * k) };
  }

  function css(rgb, a) {
    if (a === undefined) return 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')';
    return 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + a + ')';
  }

  function hashString(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function seeded(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeCanvas(size) {
    var c = document.createElement('canvas');
    c.width = c.height = size;
    return c;
  }

  function drawWood(hex, kind) {
    var S = 512;
    var cv = makeCanvas(S);
    var ctx = cv.getContext('2d');
    var raw = hexToRgb(hex);
    var base = shade(raw, WOOD_LIGHTEN[kind] || 0.18);
    var rnd = seeded(hashString('wood-z60:' + hex + ':' + kind));

    ctx.fillStyle = css(base);
    ctx.fillRect(0, 0, S, S);

    for (var b = 0; b < 24; b++) {
      var y = rnd() * S;
      var h = 10 + rnd() * 30;
      var col = shade(base, (rnd() - 0.5) * 0.11);
      ctx.fillStyle = css(col, 0.045 + rnd() * 0.055);
      ctx.fillRect(0, y, S, h);
    }

    for (var wb = 0; wb < 22; wb++) {
      var wy = rnd() * S;
      var wamp = 2 + rnd() * 5;
      var wf = 1 + Math.floor(rnd() * 3);
      var wp = rnd() * Math.PI * 2;
      var wc = shade(base, rnd() > 0.5 ? 0.14 : -0.15);
      ctx.strokeStyle = css(wc, 0.03 + rnd() * 0.045);
      ctx.lineWidth = 3 + rnd() * 7;
      ctx.beginPath();
      for (var wx = -16; wx <= S + 16; wx += 18) {
        var wyy = wy + Math.sin((wx / S) * Math.PI * 2 * wf + wp) * wamp;
        if (wx === -16) ctx.moveTo(wx, wyy); else ctx.lineTo(wx, wyy);
      }
      ctx.stroke();
    }

    var lineCount = kind === 'bamboo' ? 60 : 96;
    for (var i = 0; i < lineCount; i++) {
      var y0 = rnd() * S;
      var amp = 1.2 + rnd() * (kind === 'bamboo' ? 3.0 : 6.0);
      var f1 = 1 + Math.floor(rnd() * 4);
      var f2 = 2 + Math.floor(rnd() * 5);
      var p1 = rnd() * Math.PI * 2;
      var p2 = rnd() * Math.PI * 2;
      var dark = rnd() > 0.54;
      var lc = shade(base, dark ? (-0.08 - rnd() * 0.13) : (0.08 + rnd() * 0.12));
      ctx.strokeStyle = css(lc, 0.055 + rnd() * 0.095);
      ctx.lineWidth = 0.5 + rnd() * (kind === 'bamboo' ? 1.0 : 2.0);
      ctx.beginPath();
      for (var x = -16; x <= S + 16; x += 14) {
        var yy = y0 +
          Math.sin((x / S) * Math.PI * 2 * f1 + p1) * amp +
          Math.sin((x / S) * Math.PI * 2 * f2 + p2) * amp * 0.25;
        if (x === -16) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }

    if (kind !== 'bamboo') {
      var knots = kind === 'wood-roof' ? 2 : 4;
      for (var k = 0; k < knots; k++) {
        var kx = 48 + rnd() * (S - 96);
        var ky = 42 + rnd() * (S - 84);
        var rx = 9 + rnd() * 17;
        var ry = 3 + rnd() * 7;
        ctx.save();
        ctx.translate(kx, ky);
        ctx.rotate((rnd() - 0.5) * 0.35);
        for (var ring = 0; ring < 3; ring++) {
          var kc = shade(base, -0.10 - ring * 0.035);
          ctx.strokeStyle = css(kc, 0.06 + ring * 0.028);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx + ring * 5, ry + ring * 2.1, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (kind === 'bamboo') {
      for (var nx = 64; nx < S; nx += 96 + rnd() * 30) {
        ctx.fillStyle = css(shade(base, -0.13), 0.10);
        ctx.fillRect(nx, 0, 3, S);
        ctx.fillStyle = css(shade(base, 0.18), 0.09);
        ctx.fillRect(nx + 3, 0, 2, S);
      }
    }

    if (kind === 'wood-roof') {
      var rowH = 64;
      for (var ry0 = rowH; ry0 < S; ry0 += rowH) {
        ctx.strokeStyle = css(shade(base, -0.16), 0.11);
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, ry0);
        ctx.lineTo(S, ry0);
        ctx.stroke();
      }
    }

    for (var n = 0; n < 2400; n++) {
      var pc = shade(base, rnd() > 0.5 ? 0.12 : -0.12);
      ctx.fillStyle = css(pc, 0.016 + rnd() * 0.022);
      ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 1.4, 1 + rnd() * 1.4);
    }
    return cv;
  }

  function drawSoil(hex, kind) {
    var S = 512;
    var cv = makeCanvas(S);
    var ctx = cv.getContext('2d');
    var base = hexToRgb(hex);
    var rnd = seeded(hashString('soil-z60:' + hex + ':' + kind));
    var rough = (kind === 'soil-bed' || kind === 'soil-field') ? 1 : 0.58;

    ctx.fillStyle = css(base);
    ctx.fillRect(0, 0, S, S);

    for (var i = 0; i < Math.round(260 * rough); i++) {
      var x = rnd() * S, y = rnd() * S, r = 8 + rnd() * 42 * rough;
      var col = shade(base, rnd() > 0.52 ? 0.13 : -0.17);
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, css(col, 0.08 + rnd() * 0.10 * rough));
      g.addColorStop(1, css(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 小土块和石粒。
    var clods = Math.round(1500 * rough);
    for (var c = 0; c < clods; c++) {
      var cx = rnd() * S, cy = rnd() * S;
      var rw = 1.2 + rnd() * (kind.indexOf('road') >= 0 ? 2.2 : 4.2) * rough;
      var rh = rw * (0.45 + rnd() * 0.55);
      var dark = rnd() > 0.45;
      ctx.fillStyle = css(shade(base, dark ? (-0.12 - rnd() * 0.18) : (0.10 + rnd() * 0.14)), 0.10 + rnd() * 0.18);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rw, rh, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    for (var n = 0; n < 6200; n++) {
      var nc = shade(base, rnd() > 0.5 ? 0.18 : -0.22);
      ctx.fillStyle = css(nc, 0.025 + rnd() * 0.05);
      ctx.fillRect(rnd() * S, rnd() * S, 1 + (rnd() > 0.9 ? 1 : 0), 1);
    }
    return cv;
  }

  function drawSoilHeight(hex, kind) {
    var S = 256;
    var cv = makeCanvas(S);
    var ctx = cv.getContext('2d');
    var rnd = seeded(hashString('soil-h-z60:' + hex + ':' + kind));
    var rough = (kind === 'soil-bed' || kind === 'soil-field') ? 1 : 0.55;
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 0, S, S);

    for (var i = 0; i < Math.round(520 * rough); i++) {
      var x = rnd() * S, y = rnd() * S, r = 2 + rnd() * 13 * rough;
      var up = rnd() > 0.48;
      var v = up ? 178 + rnd() * 55 : 52 + rnd() * 55;
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + v + ',' + v + ',' + v + ',' + (0.18 + rnd() * 0.28) + ')');
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (var n = 0; n < 2600; n++) {
      var v = rnd() > 0.5 ? 210 : 55;
      ctx.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.05 + rnd() * 0.12) + ')';
      ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    return cv;
  }

  function drawBark(hex) {
    var S = 512;
    var cv = makeCanvas(S);
    var ctx = cv.getContext('2d');
    var base = hexToRgb(hex);
    var rnd = seeded(hashString('bark-z60:' + hex));

    ctx.fillStyle = css(base);
    ctx.fillRect(0, 0, S, S);

    // 纵向树皮纹。圆柱 V 是树高方向，所以纹路沿 canvas Y。
    for (var i = 0; i < 115; i++) {
      var x0 = rnd() * S;
      var amp = 2 + rnd() * 8;
      var f1 = 1 + Math.floor(rnd() * 5);
      var p1 = rnd() * Math.PI * 2;
      var dark = rnd() > 0.42;
      var col = shade(base, dark ? (-0.16 - rnd() * 0.20) : (0.08 + rnd() * 0.14));
      ctx.strokeStyle = css(col, 0.10 + rnd() * 0.18);
      ctx.lineWidth = 0.8 + rnd() * (dark ? 3.2 : 1.8);
      ctx.beginPath();
      for (var y = -16; y <= S + 16; y += 16) {
        var x = x0 + Math.sin((y / S) * Math.PI * 2 * f1 + p1) * amp;
        if (y === -16) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // 裂纹和少量横向断口。
    for (var c = 0; c < 24; c++) {
      var cx = rnd() * S, cy = rnd() * S;
      ctx.strokeStyle = css(shade(base, -0.34), 0.22 + rnd() * 0.18);
      ctx.lineWidth = 1 + rnd() * 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      var len = 24 + rnd() * 80;
      for (var step = 0; step < 5; step++) {
        cx += (rnd() - 0.5) * 12;
        cy += len / 5;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }

    for (var n = 0; n < 3000; n++) {
      var nc = shade(base, rnd() > 0.5 ? 0.13 : -0.18);
      ctx.fillStyle = css(nc, 0.025 + rnd() * 0.04);
      ctx.fillRect(rnd() * S, rnd() * S, 1, 1 + rnd() * 3);
    }
    return cv;
  }

  function drawBarkHeight(hex) {
    var S = 256;
    var cv = makeCanvas(S);
    var ctx = cv.getContext('2d');
    var rnd = seeded(hashString('bark-h-z60:' + hex));
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 0, S, S);
    for (var i = 0; i < 90; i++) {
      var x = rnd() * S;
      var light = rnd() > 0.5;
      var v = light ? 190 + rnd() * 45 : 42 + rnd() * 55;
      ctx.strokeStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.16 + rnd() * 0.28) + ')';
      ctx.lineWidth = 1 + rnd() * 4;
      ctx.beginPath();
      ctx.moveTo(x, -10);
      for (var y = -10; y <= S + 10; y += 18) {
        ctx.lineTo(x + Math.sin(y * 0.035 + i) * (2 + rnd() * 3), y);
      }
      ctx.stroke();
    }
    return cv;
  }

  function drawStone(hex, dark) {
    var S = 512;
    var cv = makeCanvas(S);
    var ctx = cv.getContext('2d');
    var base = hexToRgb(hex);
    var rnd = seeded(hashString('stone-z60:' + hex));

    ctx.fillStyle = css(base);
    ctx.fillRect(0, 0, S, S);

    var y = -10;
    var rowIndex = 0;
    while (y < S) {
      var rowH = 58 + rnd() * 42;
      var x = -(rowIndex % 2) * (50 + rnd() * 70) - 20;
      while (x < S) {
        var w = 78 + rnd() * 105;
        var blockCol = shade(base, (rnd() - 0.5) * (dark ? 0.10 : 0.075));
        ctx.fillStyle = css(blockCol, 0.24 + rnd() * 0.16);
        ctx.fillRect(x + 3, y + 3, w - 6, rowH - 6);
        x += w;
      }
      y += rowH;
      rowIndex++;
    }

    for (var b = 0; b < 260; b++) {
      var bx = rnd() * S, by = rnd() * S, br = 7 + rnd() * 54;
      var bc = shade(base, rnd() > 0.52 ? 0.12 : -0.14);
      var grad = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      grad.addColorStop(0, css(bc, 0.035 + rnd() * 0.06));
      grad.addColorStop(1, css(bc, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    for (var v = 0; v < 16; v++) {
      var sx = rnd() * S, sy = rnd() * S;
      ctx.strokeStyle = css(shade(base, rnd() > 0.5 ? 0.18 : -0.20), 0.055 + rnd() * 0.05);
      ctx.lineWidth = 0.8 + rnd() * 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      for (var step = 0; step < 5; step++) {
        sx += (rnd() - 0.5) * 54;
        sy += 18 + rnd() * 34;
        ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    for (var n = 0; n < 5200; n++) {
      var nc = shade(base, rnd() > 0.5 ? 0.16 : -0.18);
      ctx.fillStyle = css(nc, 0.02 + rnd() * 0.045);
      var sz = rnd() > 0.88 ? 2 : 1;
      ctx.fillRect(rnd() * S, rnd() * S, sz, sz);
    }

    y = 0;
    rowIndex = 0;
    ctx.lineCap = 'round';
    while (y <= S + 1) {
      var seamY = y;
      ctx.strokeStyle = css(shade(base, -0.30), dark ? 0.30 : 0.23);
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(0, seamY + 0.5);
      ctx.lineTo(S, seamY + 0.5);
      ctx.stroke();
      ctx.strokeStyle = css(shade(base, 0.26), 0.09);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, seamY + 3);
      ctx.lineTo(S, seamY + 3);
      ctx.stroke();

      var rh = 58 + ((rowIndex * 37) % 42);
      var xx = -(rowIndex % 2) * 76 + 18;
      while (xx < S) {
        var ww = 82 + ((rowIndex * 53 + Math.floor(xx)) % 96);
        xx += ww;
        if (xx > 4 && xx < S - 4) {
          ctx.strokeStyle = css(shade(base, -0.28), dark ? 0.25 : 0.18);
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(xx, seamY + 4);
          ctx.lineTo(xx + (rnd() - 0.5) * 3, Math.min(S, seamY + rh - 4));
          ctx.stroke();
          ctx.strokeStyle = css(shade(base, 0.24), 0.075);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(xx + 2.2, seamY + 5);
          ctx.lineTo(xx + 2.2, Math.min(S, seamY + rh - 5));
          ctx.stroke();
        }
      }
      y += rh;
      rowIndex++;
    }
    return cv;
  }

  function kindGroup(kind) {
    if (!kind) return 'other';
    if (kind.indexOf('soil') === 0) return 'soil';
    if (kind.indexOf('bark') === 0) return 'bark';
    if (kind.indexOf('stone') === 0) return 'stone';
    return 'wood';
  }

  function colorCanvas(key, hex, kind) {
    if (colorCanvasCache[key]) return colorCanvasCache[key];
    var cv;
    if (kind.indexOf('soil') === 0) cv = drawSoil(hex, kind);
    else if (kind === 'bark') cv = drawBark(hex);
    else if (kind.indexOf('stone') === 0) cv = drawStone(hex, kind === 'stone-dark');
    else cv = drawWood(hex, kind);
    colorCanvasCache[key] = cv;
    return cv;
  }

  function bumpCanvas(key, hex, kind) {
    if (bumpCanvasCache[key]) return bumpCanvasCache[key];
    var cv = kind === 'bark' ? drawBarkHeight(hex) : drawSoilHeight(hex, kind);
    bumpCanvasCache[key] = cv;
    return cv;
  }

  function makeTexture(key, hex, kind, isBump) {
    if (!texCtor) return null;
    var cv = isBump ? bumpCanvas(key, hex, kind) : colorCanvas(key, hex, kind);
    var tex = new texCtor(cv);
    tex.wrapS = 1000;
    tex.wrapT = 1000;
    tex.colorSpace = isBump ? '' : 'srgb';
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  function meshScale(mesh) {
    return {
      x: mesh.scale && mesh.scale.x ? mesh.scale.x : 1,
      y: mesh.scale && mesh.scale.y ? mesh.scale.y : 1,
      z: mesh.scale && mesh.scale.z ? mesh.scale.z : 1
    };
  }

  function applyBoxPhysicalUV(mesh, metersPerTile) {
    var geometry = mesh.geometry;
    if (!geometry || geometry.type !== 'BoxGeometry' || !geometry.attributes || !geometry.attributes.position || !geometry.attributes.uv) return;
    var mark = 'box:' + metersPerTile;
    if (geometry.userData.__dhSkinUV === mark) return;

    var pos = geometry.attributes.position;
    var uv = geometry.attributes.uv;
    var sc = meshScale(mesh);

    function dist(i, j) {
      var dx = pos.getX(i) - pos.getX(j);
      var dy = pos.getY(i) - pos.getY(j);
      var dz = pos.getZ(i) - pos.getZ(j);
      return Math.sqrt(
        (dx * sc.x) * (dx * sc.x) +
        (dy * sc.y) * (dy * sc.y) +
        (dz * sc.z) * (dz * sc.z)
      );
    }

    for (var base = 0; base + 3 < pos.count; base += 4) {
      var lenU = dist(base, base + 1);
      var lenV = dist(base, base + 2);
      var minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (var q = 0; q < 4; q++) {
        var u = uv.getX(base + q), v = uv.getY(base + q);
        if (u < minU) minU = u; if (u > maxU) maxU = u;
        if (v < minV) minV = v; if (v > maxV) maxV = v;
      }
      var spanU = Math.max(1e-5, maxU - minU);
      var spanV = Math.max(1e-5, maxV - minV);
      var swap = lenV > lenU * 1.08;

      for (var p = 0; p < 4; p++) {
        var idx = base + p;
        var nu = (uv.getX(idx) - minU) / spanU;
        var nv = (uv.getY(idx) - minV) / spanV;
        if (swap) {
          uv.setXY(idx, nv * lenV / metersPerTile, nu * lenU / metersPerTile);
        } else {
          uv.setXY(idx, nu * lenU / metersPerTile, nv * lenV / metersPerTile);
        }
      }
    }
    uv.needsUpdate = true;
    geometry.userData.__dhSkinUV = mark;
    stats.boxUvs++;
  }

  function applyCylinderPhysicalUV(mesh) {
    var geometry = mesh.geometry;
    if (!geometry || geometry.type !== 'CylinderGeometry' || !geometry.attributes || !geometry.attributes.uv) return;
    if (geometry.userData.__dhSkinCylUV === VERSION) return;

    var p = geometry.parameters || {};
    var h = p.height || 1;
    var r = (p.radiusTop !== undefined || p.radiusBottom !== undefined)
      ? ((p.radiusTop || 0) + (p.radiusBottom || 0)) * 0.5
      : (p.radius || 0.2);
    var around = Math.max(0.25, Math.PI * 2 * r);
    var uv = geometry.attributes.uv;
    for (var i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * around / BARK_AROUND_M, uv.getY(i) * h / BARK_HEIGHT_M);
    }
    uv.needsUpdate = true;
    geometry.userData.__dhSkinCylUV = VERSION;
    stats.cylinderUvs++;
  }

  function applyGeometryUV(mesh, kind, meters) {
    if (!mesh.geometry) return;
    if (mesh.geometry.type === 'BoxGeometry') applyBoxPhysicalUV(mesh, meters);
    if (mesh.geometry.type === 'CylinderGeometry' && kindGroup(kind) === 'bark') applyCylinderPhysicalUV(mesh);
  }

  function assignColoredSkin(mesh, mat, hex, kind, meters, statKey) {
    var skinKey = kind + ':' + hex + '@' + VERSION;
    if (mat.userData.__dhSkinKey === skinKey) {
      applyGeometryUV(mesh, kind, meters);
      return;
    }
    if (mat.map && !mat.userData.__dhSkinKey) return;

    var tex = makeTexture(skinKey + ':color', hex, kind, false);
    if (!tex) return;

    mat.map = tex;
    mat.color.set('#ffffff');

    var group = kindGroup(kind);
    if (group === 'soil' || group === 'bark') {
      var bump = makeTexture(skinKey + ':bump', hex, kind, true);
      if (bump) {
        mat.bumpMap = bump;
        mat.bumpScale = BUMP_SCALE[kind] || (group === 'bark' ? 0.05 : 0.03);
      }
    }

    mat.needsUpdate = true;
    mat.userData.__dhSkinKey = skinKey;
    mat.userData.__dhSkinHex = hex;
    mat.userData.__dhSkinKind = kind;
    if (stats[statKey] !== undefined) stats[statKey]++;

    applyGeometryUV(mesh, kind, meters);
  }

  function assignGymWall(mat) {
    var wallKey = 'gym-wall-stone@' + VERSION;
    if (mat.userData.__dhSkinKey === wallKey) return;
    if (!mat.map || mat.transparent) return;

    var oldRepeat = mat.map.repeat ? mat.map.repeat.clone() : null;
    var tex = makeTexture(wallKey, '#d3d7d4', 'stone-light', false);
    if (!tex) return;
    if (oldRepeat) tex.repeat.copy(oldRepeat);

    mat.map = tex;
    mat.color.set('#ffffff');
    mat.needsUpdate = true;
    mat.userData.__dhSkinKey = wallKey;
    mat.userData.__dhSkinHex = 'd3d7d4';
    mat.userData.__dhSkinKind = 'stone-light';
    stats.wallMaterials++;
  }

  function materialHex(mat) {
    try {
      if (!mat || !mat.color || typeof mat.color.getHexString !== 'function') return '';
      return mat.color.getHexString().toLowerCase();
    } catch (e) {
      return '';
    }
  }

  function storedDescriptor(mat) {
    var hex = mat.userData && mat.userData.__dhSkinHex;
    var kind = mat.userData && mat.userData.__dhSkinKind;
    if (!hex || !kind) return null;
    if (WOOD_COLORS[hex] === kind || SOIL_COLORS[hex] === kind || STONE_COLORS[hex] === kind || kind === 'bark') {
      return { hex: hex, kind: kind };
    }
    return null;
  }

  function gardenDescriptor(mat, hex) {
    var old = storedDescriptor(mat);
    if (old && (kindGroup(old.kind) === 'wood' || kindGroup(old.kind) === 'soil')) return old;
    if (WOOD_COLORS[hex]) return { hex: hex, kind: WOOD_COLORS[hex] };
    if (SOIL_COLORS[hex]) return { hex: hex, kind: SOIL_COLORS[hex] };
    return null;
  }

  function gymDescriptor(mat, hex) {
    var old = storedDescriptor(mat);
    if (old && kindGroup(old.kind) === 'stone') return old;
    if (STONE_COLORS[hex]) return { hex: hex, kind: STONE_COLORS[hex] };
    return null;
  }

  function findTextureConstructor(scene) {
    if (texCtor) return texCtor;
    scene.traverse(function (o) {
      if (texCtor || !o.isMesh || !o.material) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < mats.length; i++) {
        if (mats[i] && mats[i].map && mats[i].map.constructor) {
          texCtor = mats[i].map.constructor;
          break;
        }
      }
    });
    return texCtor;
  }

  function applyRoot(scene, rootName) {
    var root = scene.getObjectByName ? scene.getObjectByName(rootName) : null;
    if (!root) return;

    root.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < mats.length; i++) {
        var mat = mats[i];
        if (!mat) continue;

        if (rootName === 'dh-gym') {
          if (o.geometry && o.geometry.type === 'PlaneGeometry' &&
              mat.map && !mat.transparent &&
              (!mat.userData.__dhSkinKey || String(mat.userData.__dhSkinKey).indexOf('gym-wall-stone') === 0)) {
            assignGymWall(mat);
          }
          var sd = gymDescriptor(mat, materialHex(mat));
          if (sd) assignColoredSkin(o, mat, sd.hex, sd.kind, STONE_TILE_M, 'stoneMaterials');
          continue;
        }

        var desc = gardenDescriptor(mat, materialHex(mat));
        if (!desc) continue;
        var group = kindGroup(desc.kind);
        if (group === 'soil') {
          assignColoredSkin(o, mat, desc.hex, desc.kind, SOIL_TILE_M, 'soilMaterials');
        } else {
          assignColoredSkin(o, mat, desc.hex, desc.kind, WOOD_TILE_M, 'woodMaterials');
        }
      }
    });
  }

  function isBarkGeometry(o) {
    var g = o.geometry;
    if (!g || g.type !== 'CylinderGeometry') return false;
    var p = g.parameters || {};
    var h = p.height || 0;
    var rBottom = p.radiusBottom !== undefined ? p.radiusBottom : (p.radius || 0);
    var rTop = p.radiusTop !== undefined ? p.radiusTop : rBottom;
    return h >= 0.75 && rBottom >= 0.055 && rBottom <= 0.55 && rTop <= 0.55;
  }

  function isBarkColor(mat) {
    var hex = materialHex(mat);
    if (!hex) return false;
    var c = hexToRgb(hex);
    // 直接按 sRGB 棕色木纹判断，避免 Three 线性颜色空间下 HSL 明度偏低。
    return c.r >= 52 && c.r <= 184 &&
           c.g >= 30 && c.g <= 128 &&
           c.b >= 16 && c.b <= 92 &&
           c.r > c.g * 1.10 && c.g >= c.b * 1.08 &&
           (c.r - c.b) >= 34;
  }

  function applyBark(scene) {
    scene.traverse(function (o) {
      if (!o.isMesh || !o.material || !isBarkGeometry(o)) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < mats.length; i++) {
        var mat = mats[i];
        if (!mat) continue;

        var old = storedDescriptor(mat);
        if (old && old.kind === 'bark') {
          assignColoredSkin(o, mat, old.hex, 'bark', BARK_HEIGHT_M, 'barkMaterials');
          continue;
        }
        if (mat.userData.__dhSkinKey) continue;
        if (mat.map) continue;
        var hex = materialHex(mat);
        if (hex && isBarkColor(mat)) {
          assignColoredSkin(o, mat, hex, 'bark', BARK_HEIGHT_M, 'barkMaterials');
        }
      }
    });
  }

  function apply() {
    var campus = window.__campus;
    var scene = campus && (campus.scene || (campus.getScene && campus.getScene()));
    if (!scene) return false;
    if (!findTextureConstructor(scene)) return false;

    applyRoot(scene, 'dh-garden');
    applyRoot(scene, 'dh-farm-game');
    applyRoot(scene, 'dh-gym');
    applyBark(scene);
    return true;
  }

  window.__dhMaterialSkins = {
    version: VERSION,
    apply: apply,
    stats: stats,
    colors: { wood: WOOD_COLORS, soil: SOIL_COLORS, stone: STONE_COLORS }
  };

  var tries = 0;
  var timer = window.setInterval(function () {
    try { apply(); } catch (e) { console.warn('[dh-material-skins]', e); }
    tries++;
    if (tries > 140) window.clearInterval(timer);
  }, 500);
})();
