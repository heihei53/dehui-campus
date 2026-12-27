'use strict';

/* ============================================================
   像素字符图：16x22 瘦版球员 + 5x5 球
   字符：. 透明  o 描边  e 瞳孔  w 眼白/鞋  h 头发  k 皮肤
        s 球衣  d 球衣暗部  m 嘴  （q 为旧发束占位，当前透明）
   发型变体 variant：0 热血短碎发 / 1 寸头加头带 / 2 刺猬头（均后处理）
   ============================================================ */

const Sprites = (() => {
  const C = PX.C;

  // 头部统一为 10 列(x3..12)，眼睛行 h k w e k k w e k h
  const IDLE = [
    '....oooooooo....',
    '...ohhhhhhhho...',
    '...hhhhhhhhhh...',
    '.q.hkwekkwekh...',
    '.q.hkkkmmkkkh...',
    '.q..kkkkkkkk....',
    '.q.kssssssssk...',
    '.q.kssssssssk...',
    '.q.kssssssssk...',
    '.q.kssssssssk...',
    '....ssssssss....',
    '....dddddddd....',
    '....ddd..ddd....',
    '....kkk..kkk....',
    '....kkk..kkk....',
    '....kkk..kkk....',
    '....kkk..kkk....',
    '....www..www....',
    '...wwww..wwww...',
    '...wwww..wwww...',
    '................',
    '................'
  ];

  // 常规跑步 A：小步快频 + 提膝，步幅收在身体下方（不再大劈叉）
  const RUN1 = [
    '....oooooooo....',
    '...ohhhhhhhho...',
    '...hhhhhhhhhh...',
    '.q.hkwekkwekh...',
    '.q.hkkkmmkkkh...',
    '.q..kkkkkkkk....',
    '....ssssssss....',
    '...kssssssssk...',
    '...kssssssssk...',
    '...kssssssssk...',
    '....ssssssss....',
    '....dddddddd....',
    '....ddd..ddd....',
    '....kkk..kkk....',
    '....kkk...kk....',
    '....kk....kk....',
    '....kk.....k....',
    '...kkk....kk....',
    '...ww.....ww....',
    '..wwww....ww....',
    '................',
    '................'
  ];

  // 常规跑步 B：换腿镜像，与 A 循环
  const RUN2 = [
    '....oooooooo....',
    '...ohhhhhhhho...',
    '...hhhhhhhhhh...',
    '.q.hkwekkwekh...',
    '.q.hkkkmmkkkh...',
    '.q..kkkkkkkk....',
    '....ssssssss....',
    '...kssssssssk...',
    '...kssssssssk...',
    '...kssssssssk...',
    '....ssssssss....',
    '....dddddddd....',
    '....ddd..ddd....',
    '....kkk..kkk....',
    '....kk...kkk....',
    '....kk....kk....',
    '....k.....kk....',
    '....kk....kkk...',
    '....ww.....ww...',
    '....ww....wwww..',
    '................',
    '................'
  ];

  // 跳投 / 扣篮：投篮臂(默认右侧)沿头侧上伸，屈膝腾空
  const SHOOT = [
    '....oooooooo.k..',
    '...ohhhhhhhhok..',
    '...hhhhhhhhhhk..',
    '.q.hkwekkwekhk..',
    '.q.hkkkmmkkkhk..',
    '.q..kkkkkkkk.k..',
    '.q.kssssssssk...',
    '.q.kssssssss....',
    '.q.kssssssss....',
    '.q.kssssssss....',
    '....ssssssss....',
    '....dddddddd....',
    '....ddd..ddd....',
    '....kkk..kkk....',
    '....kkk..kkk....',
    '...kkk....kkk...',
    '...kk......kk...',
    '...www....www...',
    '..wwww....wwww..',
    '................',
    '................',
    '................'
  ];

  // 庆祝：双手高举（手臂在头外侧，长发被手臂遮挡）
  const CHEER = [
    '.kk.oooooooo.kk.',
    '.kkohhhhhhhhokk.',
    '.kkhhhhhhhhhhkk.',
    '.kkhkwekkwekhkk.',
    '.kkhkkkmmkkkhkk.',
    '.kk.kkkkkkkk.kk.',
    '...kssssssssk...',
    '....ssssssss....',
    '....ssssssss....',
    '....ssssssss....',
    '....ssssssss....',
    '....dddddddd....',
    '....ddd..ddd....',
    '....kkk..kkk....',
    '....kkk..kkk....',
    '....kkk..kkk....',
    '....kkk..kkk....',
    '....www..www....',
    '...wwww..wwww...',
    '...wwww..wwww...',
    '................',
    '................'
  ];

  const BALL = [
    '.ooo.',
    'ooxoo',
    'oxxxo',
    'ooxoo',
    '.ooo.'
  ];

  // JUMP / DUNK 暂复用向上姿势，靠离地高度、持球点与特效区分
  const POSES = [IDLE, RUN1, RUN2, SHOOT, CHEER, SHOOT, SHOOT];
  const POS = { IDLE: 0, RUN1: 1, RUN2: 2, SHOOT: 3, CHEER: 4, JUMP: 5, DUNK: 6 };

  const BASE_MAP_A = {
    o: C.ink, e: '#241712', w: C.shoe, h: C.hair, k: C.skin,
    s: C.teamA, d: C.teamAD, m: '#9c4a38'
  };
  const BASE_MAP_B = {
    o: C.ink, e: '#241712', w: C.shoe, h: C.hair, k: C.skin,
    s: C.teamB, d: C.teamBD, m: '#9c4a38'
  };
  const SPIKY_HAIR = '#3a2418'; // 刺猬头发色（深棕黑，和普通黑发区分）
  const HEADBAND = '#ffcf3f';   // 寸头头带（金黄，红蓝球衣上都醒目）

  /* variant: 0 热血短碎发 1 寸头+头带 2 刺猬头；三种都有头发 */
  function mapFor(base, variant) {
    const m = Object.assign({}, base);
    if (variant === 2) m.h = SPIKY_HAIR;  // 刺猬头用深棕发色
    return m;
  }

  // 烘焙后的发型修整（16x22 原始像素坐标）。
  // 所有姿势的头顶发区都在 x3..12 / y0..2，y3 起是五官，可安全重绘。
  function finishHair(cv, variant) {
    const c = cv.getContext('2d');
    const hair = C.hair;

    // 先清掉字符图里的旧顶部发块（y0-2），用肤色打底，再按发型重画
    c.fillStyle = C.skin;
    c.fillRect(3, 0, 10, 3);

    if (variant === 1) {
      // 寸头 + 金色头带：短黑发顶，y2 横贯一条头带，两侧压到鬓角
      c.fillStyle = hair;
      c.fillRect(4, 0, 8, 1);
      c.fillRect(3, 1, 10, 1);
      c.fillStyle = HEADBAND;
      c.fillRect(3, 2, 10, 1);
      c.fillRect(3, 3, 1, 1);
      c.fillRect(12, 3, 1, 1);
    } else if (variant === 2) {
      // 刺猬头：密实基部 + 顶部一排尖刺
      c.fillStyle = SPIKY_HAIR;
      c.fillRect(3, 1, 10, 2); // y1-2 发身
      for (const x of [3, 5, 7, 9, 11]) c.fillRect(x, 0, 1, 1);
      // 额前小尖，避开眼睛（眼在 x5-6 / x9-10）
      c.fillRect(7, 3, 1, 1);
    } else {
      // 热血短碎发：饱满黑顶 + 额前几撮尖角刘海 + 鬓角
      c.fillStyle = hair;
      c.fillRect(4, 0, 8, 1);
      c.fillRect(3, 1, 10, 2);
      c.fillRect(3, 3, 1, 2);
      c.fillRect(12, 3, 1, 2);
      c.fillRect(4, 3, 1, 1);
      c.fillRect(7, 3, 1, 1);
      c.fillRect(11, 3, 1, 1);
    }
  }

  let poses = null;
  let ballImg = null;

  function init() {
    if (poses) return;
    poses = [0, 1].map((team) => {
      const base = team === 0 ? BASE_MAP_A : BASE_MAP_B;
      return [0, 1, 2].map((variant) =>
        POSES.map((rows) => {
          const cv = PX.bakeSprite(rows, mapFor(base, variant));
          finishHair(cv, variant);
          return cv;
        })
      );
    });
    ballImg = PX.bakeSprite(BALL, { o: '#7a2a08', x: '#ffe0b0' });
  }

  function get(team, pos, variant) {
    return poses[team][variant || 0][pos];
  }

  function ball() {
    return ballImg;
  }

  return { init, get, ball, POS, SIZE: { w: 16, h: 22 } };
})();
