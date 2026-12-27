'use strict';

/* ============================================================
   像素渲染工具：调色板 / 5x7 点阵字体 / 精灵烘焙
   画布只用 320x180 逻辑分辨率，整数倍放大，保证「大像素」观感
   ============================================================ */

const PX = (() => {
  const W = 320;
  const H = 180;

  /* 小霸王风有限调色板 */
  const C = {
    ink: '#0a0817',
    night: '#141230',
    night2: '#1d1940',
    sky: '#0f1330',
    bldg: '#1a1640',
    bldg2: '#241d52',
    win: '#ffd166',
    winOff: '#332b5e',
    fence: '#3b3568',
    fenceD: '#282250',
    wall: '#2e2857',
    ground: '#43435c',
    ground2: '#4c4c68',
    groundD: '#34344a',
    line: '#e9e5f5',
    pole: '#6a6690',
    poleD: '#46426c',
    rim: '#ff6b35',
    rimD: '#bf3f18',
    net: '#d9d6ee',
    netD: '#9a96b8',
    skin: '#f0bf94',
    skinD: '#c9926a',
    hair: '#22182b',
    shoe: '#f4f2ff',
    shoeD: '#b3b0cc',
    teamA: '#3f86ff',
    teamAD: '#1e4699',
    teamAL: '#8dc0ff',
    teamB: '#f2483c',
    teamBD: '#94211a',
    teamBL: '#ff9384',
    white: '#ffffff',
    yellow: '#ffe066',
    shadow: 'rgba(8,6,18,0.34)'
  };

  /* 5x7 点阵字体：画布内只出现数字与少量符号（中文交给 DOM） */
  const FONT = {
    '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
    '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
    '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
    '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
    '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
    '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
    '7': ['11111', '00001', '00010', '00100', '00100', '00100', '00100'],
    '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
    '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
    ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
    '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
    '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
    '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
    '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
    ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  /* 固定种子随机（用于静态背景纹理，保证每次刷新一致） */
  function seeded(seed) {
    let s = seed || 1;
    return () => {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    };
  }

  function fill(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function textWidth(str, scale) {
    const s = scale || 1;
    return str.length * 6 * s - s;
  }

  /* 点阵文字（左对齐，y 为顶部） */
  function text(ctx, str, x, y, color, scale, align) {
    const s = scale || 1;
    let cx = Math.round(x);
    if (align === 'center') cx -= Math.round(textWidth(String(str), s) / 2);
    else if (align === 'right') cx -= textWidth(String(str), s);
    ctx.fillStyle = color;
    for (const ch of String(str)) {
      const g = FONT[ch];
      if (g) {
        for (let r = 0; r < 7; r++) {
          const row = g[r];
          for (let c = 0; c < 5; c++) {
            if (row[c] === '1') ctx.fillRect(cx + c * s, Math.round(y) + r * s, s, s);
          }
        }
      }
      cx += 6 * s;
    }
    return cx;
  }

  /* 像素精灵：字符图 -> 离屏 canvas（每帧 drawImage，避免上万次 fillRect） */
  function bakeSprite(rows, map) {
    const w = rows[0].length;
    const h = rows.length;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const c2 = cv.getContext('2d');
    for (let r = 0; r < h; r++) {
      const row = rows[r];
      for (let col = 0; col < w; col++) {
        const ch = row[col];
        if (ch === '.' || ch === ' ') continue;
        const color = map[ch];
        if (!color) continue;
        c2.fillStyle = color;
        c2.fillRect(col, r, 1, 1);
      }
    }
    return cv;
  }

  /* 画精灵（flip 时水平镜像） */
  function sprite(ctx, img, x, y, flip) {
    const px = Math.round(x);
    const py = Math.round(y);
    if (!flip) {
      ctx.drawImage(img, px, py);
      return;
    }
    ctx.save();
    ctx.translate(px + img.width, py);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }

  /* 地面椭圆阴影（用像素块拼，避免抗锯齿） */
  function shadow(ctx, cx, cy, rx, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 0.3 : alpha;
    ctx.fillStyle = C.ink;
    const w = Math.max(2, Math.round(rx));
    for (let i = 0; i < 3; i++) {
      const k = i / 3;
      const ww = Math.round(w * (1 - k * 0.35)) * 2;
      ctx.fillRect(Math.round(cx - ww / 2), Math.round(cy + i), ww, 1);
    }
    ctx.restore();
  }

  /* 像素圆弧（点阵描边） */
  function arc(ctx, cx, cy, r, from, to, color, dotted) {
    ctx.fillStyle = color;
    const step = 1 / Math.max(8, r * 1.6);
    for (let a = from; a <= to; a += step) {
      if (dotted && Math.round(a * r) % 3 === 0) continue;
      ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
    }
  }

  return {
    W, H, C, FONT,
    clamp, lerp, rand, randInt, pick, dist, seeded,
    fill, text, textWidth, bakeSprite, sprite, shadow, arc
  };
})();
