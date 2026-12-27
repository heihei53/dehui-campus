'use strict';

/* ============================================================
   场地常量（屏幕像素）——game.js / players.js 共用
   ============================================================ */

const COURT = {
  hudH: 18,          // 顶部比分板高度
  groundTop: 86,     // 地面远端
  groundBot: 180,    // 地面近端
  minX: 24,          // 球员活动范围
  maxX: 296,
  minY: 96,
  maxY: 172,
  rimY: 104,         // 篮圈高度（屏幕 y，空中点）
  keyY: 132,         // 禁区/篮下地面中心 y（球员站位与扣篮判定用）
  rimL: 34,          // 左篮圈中心 x（CPU 进攻）
  rimR: 286,         // 右篮圈中心 x（玩家进攻）
  threeR: 74,        // 三分线半径
  gameTime: 120      // 一局秒数（打满时间，按总分定胜负）
};

/* ============================================================
   校园体育馆（参考实拍）：
   灰绿平顶灯盘 / 白墙棕框高窗 / 暖气片 / 白立柱 / 棕框玻璃门 /
   青绿反光地胶 + 白黄标线 / 银白篮架
   静态部分一次性烘焙到离屏 canvas；玩法坐标仍以 COURT 为准
   ============================================================ */

const Court = (() => {
  const C = PX.C;
  const W = PX.W;
  const H = PX.H;
  const fill = PX.fill;
  let bg = null;

  function pxLine(ctx, x0, y0, x1, y1, color) {
    ctx.fillStyle = color;
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0;
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0;
      ctx.fillRect(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), 1, 1);
    }
  }

  /* 三分弧：以篮圈为圆心，只画朝向场内的一侧（左筐 dir=+1，右筐 dir=-1） */
  function threeArc(ctx, cx, cy, r, color, dir) {
    const side = dir || 1;
    for (let y = COURT.minY; y < 168; y++) {
      const dy = y - cy;
      const sq = r * r - dy * dy;
      if (sq <= 0) continue;
      ctx.fillRect(Math.round(cx + side * Math.sqrt(sq)), y, 1, 1);
    }
  }

  /* 扫描法整圆描边（中圈用，保证像素连续） */
  function strokeCircle(ctx, cx, cy, r, color) {
    ctx.fillStyle = color;
    for (let y = cy - r; y <= cy + r; y++) {
      const dy = y - cy;
      const sq = r * r - dy * dy;
      if (sq < 0) continue;
      const dx = Math.sqrt(sq);
      ctx.fillRect(Math.round(cx - dx), y, 1, 1);
      ctx.fillRect(Math.round(cx + dx), y, 1, 1);
    }
  }

  function drawHudBar(ctx) {
    fill(ctx, 0, 0, W, COURT.hudH, '#07060f');
    fill(ctx, 0, COURT.hudH - 1, W, 1, '#3a4150');
    fill(ctx, 0, COURT.hudH, W, 1, '#000');
  }

  /* 灰绿色平顶 + 成排平板灯 + 左侧管线 */
  function drawRoof(ctx) {
    fill(ctx, 0, COURT.hudH, W, 14, '#7e908d');
    fill(ctx, 0, COURT.hudH, W, 2, '#6b7b79');
    fill(ctx, 0, 31, W, 1, '#93a4a1');

    // 左侧裸露管道
    for (const x of [3, 6, 9]) {
      fill(ctx, x, COURT.hudH, 1, 14, '#b6c4c2');
      fill(ctx, x + 1, COURT.hudH, 1, 14, '#6e7e7c');
    }

    // 两排透视平板灯（越靠上/远越小越密）
    const rows = [
      { y: 21, w: 9, gap: 24, off: 14 },
      { y: 27, w: 13, gap: 34, off: 12 }
    ];
    for (const r of rows) {
      for (let x = r.off; x < W - 6; x += r.gap) {
        fill(ctx, x - 1, r.y - 1, r.w + 2, 4, 'rgba(35,50,50,0.22)');
        fill(ctx, x, r.y, r.w, 2, '#eef8f5');
        fill(ctx, x + 1, r.y, Math.max(1, r.w - 2), 1, '#ffffff');
      }
    }
  }

  /* 棕框高窗（上下两排） */
  function drawWindow(ctx, x, y, w, h) {
    fill(ctx, x - 1, y - 1, w + 2, h + 2, '#6e412c');   // 棕红木框
    fill(ctx, x, y, w, h, '#dceff6');                  // 亮玻璃
    fill(ctx, x + 1, y + 1, w - 2, 2, '#f7fdff');      // 顶部天光
    fill(ctx, x + 2, y + 3, 3, h - 4, 'rgba(150,190,214,0.5)'); // 楼影/反光
    fill(ctx, x + (w >> 1), y, 1, h, '#7c4a33');       // 中梃
    fill(ctx, x, y + (h >> 1), w, 1, '#7c4a33');
  }

  /* 窗下白色暖气片 */
  function drawRadiator(ctx, x, y, w) {
    fill(ctx, x, y, w, 6, '#e7ecea');
    fill(ctx, x, y, w, 1, '#ffffff');
    fill(ctx, x, y + 5, w, 1, '#aebbb8');
    for (let xx = x + 2; xx < x + w - 1; xx += 3) {
      fill(ctx, xx, y + 1, 1, 4, '#c2ccca');
    }
  }

  /* 右侧深棕框玻璃大门 + 绿色出口灯 */
  function drawDoor(ctx) {
    const x = 234, y = 44, w = 50, h = 42; // 落到 y=86

    // 门上方风管/设备
    fill(ctx, x - 4, 37, w + 8, 4, '#cdd7d4');
    fill(ctx, x - 4, 40, w + 8, 1, '#9fabaa');
    // 安全出口绿灯
    fill(ctx, x + w / 2 - 3, 33, 7, 3, '#123c22');
    fill(ctx, x + w / 2 - 2, 34, 5, 1, '#3ce07f');

    // 门套与门框
    fill(ctx, x - 3, y - 2, w + 6, h + 2, '#3a1e14');
    fill(ctx, x - 2, y - 1, w + 4, h + 1, '#6e3b28');

    // 上半玻璃：两列三行
    const gx = x + 3, gy = y + 3;
    const gw = (w - 9) / 2, gh = 8;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        const px = Math.round(gx + c * (gw + 3));
        const py = gy + r * (gh + 2);
        fill(ctx, px, py, Math.round(gw), gh, '#cfe7ee');
        fill(ctx, px + 1, py + 1, Math.round(gw) - 2, 2, '#f4fcff');
      }
    }
    // 中竖框
    fill(ctx, x + (w >> 1), y, 2, h, '#5a2e20');
    // 下半木门板
    fill(ctx, x + 3, y + 32, w - 6, h - 35, '#5e3020');
    fill(ctx, x + 5, y + 34, w - 10, 2, '#7a4530');
    // 门把手
    fill(ctx, x + (w >> 1) - 3, y + 28, 1, 3, '#e8c873');
    fill(ctx, x + (w >> 1) + 3, y + 28, 1, 3, '#e8c873');
  }

  /* 白墙 + 立柱 + 窗 + 暖气 + 门 + 踢脚线 */
  function drawWall(ctx) {
    fill(ctx, 0, 32, W, 54, '#e9eeec');

    // 白色结构立柱（含右侧门跨）
    const cols = [0, 54, 108, 162, 216, 316];
    for (const x of cols) {
      fill(ctx, x, 32, 4, 54, '#f7f9f8');
      fill(ctx, x + 3, 32, 1, 54, '#d2dbd8');
    }

    // 左侧四跨：上下两排窗 + 窗下暖气
    const centers = [27, 81, 135, 189];
    for (const cx of centers) {
      drawWindow(ctx, cx - 18, 35, 36, 9);
      drawWindow(ctx, cx - 18, 48, 36, 12);
      drawRadiator(ctx, cx - 17, 64, 34);
    }

    // 右侧玻璃大门
    drawDoor(ctx);

    // 踢脚线与墙地交界
    fill(ctx, 0, 82, W, 4, '#9fb0ac');
    fill(ctx, 0, 82, W, 1, '#c3cfcc');
    fill(ctx, 0, 85, W, 1, 'rgba(20,45,43,0.45)');
  }

  /* 青绿反光地胶 + 接缝 + 窗光倒影 + 磨损 + 白/黄标线 */
  function drawGround(ctx, rnd) {
    const gt = COURT.groundTop;
    const gb = COURT.groundBot;

    // 透视明暗：远端受窗光偏亮，近端为深墨绿
    const bands = [
      [gt, 102, '#51877f'],
      [102, 122, '#3d726c'],
      [122, 146, '#2c5c57'],
      [146, gb, '#1f4842']
    ];
    for (const [y0, y1, col] of bands) fill(ctx, 0, y0, W, y1 - y0, col);

    // 窗户在光滑地胶上的冷色倒影（远端）
    for (const cx of [27, 81, 135, 189]) {
      fill(ctx, cx - 13, 88, 26, 3, 'rgba(226,244,255,0.16)');
      fill(ctx, cx - 9, 92, 18, 6, 'rgba(226,244,255,0.10)');
      fill(ctx, cx - 5, 100, 10, 10, 'rgba(226,244,255,0.06)');
    }
    // 右侧门的暖色倒影
    fill(ctx, 244, 88, 26, 4, 'rgba(255,224,190,0.12)');
    fill(ctx, 248, 94, 18, 10, 'rgba(255,224,190,0.06)');

    // 地胶横向接缝（透视间距渐宽）
    let seamY = gt + 4;
    let gap = 4;
    while (seamY < gb) {
      fill(ctx, 0, seamY, W, 1, 'rgba(8,34,32,0.22)');
      seamY += gap;
      gap = Math.min(11, gap + 0.5);
    }
    // 少量纵向接缝
    for (const x of [70, 160, 250]) {
      pxLine(ctx, x, gt, x + (x - 160) * 0.12, gb, 'rgba(8,34,32,0.14)');
    }

    // 磨损擦痕与细噪点
    for (let i = 0; i < 300; i++) {
      const x = Math.floor(rnd() * W);
      const y = gt + Math.floor(rnd() * (gb - gt));
      fill(ctx, x, y, 1, 1, rnd() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(6,28,26,0.12)');
    }
    for (let i = 0; i < 26; i++) {
      const x = Math.floor(rnd() * W);
      const y = 96 + Math.floor(rnd() * 76);
      fill(ctx, x, y, 2 + Math.floor(rnd() * 5), 1, 'rgba(220,235,232,0.08)');
    }

    const line = '#eef6f3';

    // 边线 / 端线（带一点深色底影，增强在绿地上的对比）
    fill(ctx, 12, 89, W - 24, 1, 'rgba(6,30,28,0.35)');
    fill(ctx, 12, 178, W - 24, 1, 'rgba(6,30,28,0.35)');
    fill(ctx, 12, 88, W - 24, 1, line);
    fill(ctx, 12, 177, W - 24, 1, line);
    fill(ctx, 12, 88, 1, 90, line);
    fill(ctx, W - 13, 88, 1, 90, line);

    // 中线（虚线）+ 中圈
    for (let y = 92; y < 176; y += 7) fill(ctx, 160, y, 1, 4, 'rgba(238,246,243,0.7)');
    strokeCircle(ctx, 160, 132, 18, 'rgba(238,246,243,0.85)');

    // 左右对称的两个半场（端线 x、篮筐 x、进攻方向）
    drawKey(ctx, 12, COURT.rimL, 1, line);
    drawKey(ctx, W - 13, COURT.rimR, -1, line);
  }

  /* 一个半场的标线：贴端线的禁区 + 罚球圈 + 底角直线与三分弧。
     玩法三分判定仍以篮圈坐标与 COURT.threeR 为准，这里只做视觉比例。 */
  function drawKey(ctx, endX, rimX, dir, line) {
    const cy = COURT.keyY;
    const keyTop = 99, keyBot = 165;
    const keyLen = 50;
    const keyH = keyBot - keyTop;
    const fx = endX + dir * keyLen; // 罚球线（禁区朝向场内的竖边）

    // 禁区胶面（端线一侧由外框端线充当边界）
    const kx = dir === 1 ? endX + 1 : endX - keyLen + 1;
    fill(ctx, kx, keyTop + 1, keyLen - 1, keyH - 1, 'rgba(8,38,36,0.20)');
    fill(ctx, Math.min(endX, fx), keyTop, keyLen, 1, line);
    fill(ctx, Math.min(endX, fx), keyBot, keyLen, 1, line);
    fill(ctx, fx, keyTop, 1, keyH + 1, line);

    // 罚球圈：朝向场内为实线半圆，禁区内为虚线半圆
    const fr = 16;
    for (let y = cy - fr; y <= cy + fr; y++) {
      const dy = y - cy;
      const dx = Math.sqrt(Math.max(0, fr * fr - dy * dy));
      fill(ctx, Math.round(fx + dir * dx), y, 1, 1, line);
      if ((y & 3) < 2) fill(ctx, Math.round(fx - dir * dx), y, 1, 1, 'rgba(238,246,243,0.75)');
    }

    // 三分线：两条底角直线 + 包住禁区的椭圆弧（场地偏窄，用纵向压扁的透视弧）
    const cornerTop = 95, cornerBot = 169;
    const ry = cy - cornerTop;          // 37
    const rx = 70;
    fill(ctx, Math.min(endX, rimX), cornerTop, Math.abs(rimX - endX), 1, line);
    fill(ctx, Math.min(endX, rimX), cornerBot, Math.abs(rimX - endX), 1, line);
    for (let y = cornerTop; y <= cornerBot; y++) {
      const t = (y - cy) / ry;
      const x = rimX + dir * rx * Math.sqrt(Math.max(0, 1 - t * t));
      fill(ctx, Math.round(x), y, 1, 1, line);
    }
  }

  function drawOneRack(ctx, side) {
    const isLeft = side === 'L';
    const poleX = isLeft ? 5 : W - 9;
    const boardX = isLeft ? 18 : W - 24;
    const rimX = isLeft ? COURT.rimL : COURT.rimR;

    // 银白金属立柱与底座
    fill(ctx, poleX, 60, 4, COURT.groundBot - 60, '#d3dcdd');
    fill(ctx, poleX + 3, 60, 1, COURT.groundBot - 60, '#8fa0a1');
    fill(ctx, poleX - 3, COURT.groundBot - 8, 10, 8, '#7c8b8c');

    // 斜撑
    pxLine(ctx, poleX + 2, 64, boardX + 3, 76, '#9fb0b1');

    // 玻璃篮板（淡蓝透明感 + 白框 + 内框）
    fill(ctx, boardX, 54, 6, 46, '#eef4f4');
    fill(ctx, boardX + 1, 55, 4, 44, '#cfe6ec');
    fill(ctx, boardX + 2, 55, 1, 44, '#f4fdff');
    fill(ctx, isLeft ? boardX + 2 : boardX + 1, 72, 3, 14, C.rim);
    fill(ctx, isLeft ? boardX + 3 : boardX + 2, 73, 1, 12, '#eef4f4');

    // 篮板到篮圈的连接件
    fill(ctx, isLeft ? boardX + 6 : boardX - 4, 102, 4, 3, C.rimD);

    // 篮圈：20px 宽，中心正好在 rimX
    fill(ctx, rimX - 10, COURT.rimY - 1, 20, 2, C.rim);
    fill(ctx, rimX - 10, COURT.rimY + 1, 20, 1, C.rimD);
  }

  function build() {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const rnd = PX.seeded(9127);

    drawRoof(ctx);
    drawWall(ctx);
    drawGround(ctx, rnd);
    drawOneRack(ctx, 'L');
    drawOneRack(ctx, 'R');
    drawHudBar(ctx);
    return cv;
  }

  /* 篮网（动态：进球时抖动） */
  function drawNet(ctx, rimX, shake, dir) {
    const wob = Math.sin(shake * 30) * shake * 2.4;
    const y0 = COURT.rimY + 2;
    const y1 = COURT.rimY + 11 + Math.round(shake * 3);
    const topHalf = 9;
    const botHalf = 4;
    const cx = rimX + dir * 2;

    for (let i = -2; i <= 2; i++) {
      const xt = cx + i * (topHalf / 2);
      const xb = cx + i * (botHalf / 2) + wob;
      pxLine(ctx, xt, y0, xb, y1, C.netD);
      pxLine(ctx, xt, y0, xb + 1, y1, C.net);
    }
    for (const k of [0.45, 0.85]) {
      const yy = Math.round(PX.lerp(y0, y1, k));
      const halfW = Math.round(PX.lerp(topHalf, botHalf, k)) + Math.abs(wob) * 0.5;
      fill(ctx, cx - halfW, yy, halfW * 2, 1, C.net);
    }
  }

  function init() {
    if (!bg) bg = build();
  }

  function draw(ctx, time, netShake) {
    ctx.drawImage(bg, 0, 0);
    drawNet(ctx, COURT.rimL, netShake, 1);
    drawNet(ctx, COURT.rimR, netShake, -1);
  }

  return { init, draw, pxLine };
})();
