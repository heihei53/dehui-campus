'use strict';

/* ============================================================
   球员：位置 / 朝向 / 跑步动画 / 持球点 / 绘制
   （AI 决策放在 game.js，因为需要全局信息：球权、队友、对手）
   ============================================================ */

const BODY_SCALE = 1.14;   // 球员绘制放大倍数（以脚底为锚）
const MOVE_SCALE = 1.0;    // 跑动速度系数（只影响球员移动，不改比赛钟与球速）

class Player {
  constructor(team, idx, x, y) {
    this.team = team;          // 0 = 玩家队（蓝），1 = CPU（红）
    this.idx = idx;
    this.x = x;
    this.y = y;
    this.home = { x, y };
    this.face = team === 0 ? 1 : -1;
    this.moving = false;
    this.animT = 0;
    this.pose = Sprites.POS.IDLE;
    this.poseLock = 0;         // 投篮姿势锁定时间
    this.celebrate = 0;        // 庆祝时间
    this.stun = 0;             // 被断球后的硬直
    this.stealCd = 0;          // 抢断冷却
    this.jumpT = 0;            // 跳跃已进行时间
    this.jumpDur = 0;          // 跳跃总时长（0 表示在地面）
    this.jumpHeight = 0;       // 跳跃峰值高度
    this.jumpH = 0;            // 当前离地高度（仅渲染/出手点）
    this.lockPos = Sprites.POS.SHOOT; // poseLock 期间锁定的姿势
    this.hasBall = false;
    this.speed = 62;
    this.baseSpeed = 62;
    this.mark = null;          // 防守时盯的人（game.js 赋值）
  }

  get ox() { return this.x; }
  get oy() { return this.y; }

  /* 移动：mx/my ∈ -1..1 */
  move(dt, mx, my) {
    let len = Math.hypot(mx, my);
    this.moving = len > 0.01 && this.stun <= 0;
    if (!this.moving) return;

    mx /= len;
    my /= len;
    if (mx > 0.15) this.face = 1;
    else if (mx < -0.15) this.face = -1;

    const sp = this.speed * (this.hasBall ? 0.9 : 1) * MOVE_SCALE;
    this.x += mx * sp * dt;
    this.y += my * sp * dt;
    this.clampToCourt();
  }

  clampToCourt() {
    this.x = PX.clamp(this.x, COURT.minX, COURT.maxX);
    this.y = PX.clamp(this.y, COURT.minY, COURT.maxY);
  }

  /* 直接朝目标点移动（AI 用） */
  seek(dt, tx, ty, reach) {
    const dx = tx - this.x;
    const dy = ty - this.y;
    const d = Math.hypot(dx, dy);
    if (d < (reach || 2)) {
      this.moving = false;
      return true;
    }
    this.move(dt, dx / d, dy / d);
    return false;
  }

  startJump(dur, height) {
    this.jumpDur = dur || 0.4;
    this.jumpHeight = height || 14;
    // 从接近最高点的相位起手，让出手瞬间球已在高位
    this.jumpT = this.jumpDur * 0.28;
    this.jumpH = this.jumpHeight * 0.76;
  }

  updateJump(dt) {
    if (this.jumpDur <= 0) { this.jumpH = 0; return; }
    this.jumpT += dt;
    const p = PX.clamp(this.jumpT / this.jumpDur, 0, 1);
    this.jumpH = Math.sin(Math.PI * p) * this.jumpHeight;
    if (p >= 1) {
      this.jumpDur = 0;
      this.jumpT = 0;
      this.jumpH = 0;
    }
  }

  lockPose(pos, dur) {
    this.lockPos = pos;
    this.poseLock = dur;
    this.pose = pos;
  }

  update(dt) {
    if (this.stealCd > 0) this.stealCd -= dt;
    if (this.stun > 0) this.stun -= dt;
    if (this.celebrate > 0) this.celebrate -= dt;
    this.updateJump(dt);

    if (this.poseLock > 0) {
      this.poseLock -= dt;
      this.pose = this.lockPos;
      return;
    }
    if (this.celebrate > 0) {
      this.pose = Sprites.POS.CHEER;
      return;
    }
    if (this.jumpH > 2) {
      this.pose = Sprites.POS.JUMP;
      return;
    }
    if (this.moving) {
      this.animT += dt;
      this.pose = Math.floor(this.animT * 9) % 2 === 0 ? Sprites.POS.RUN1 : Sprites.POS.RUN2;
    } else {
      this.animT = 0;
      this.pose = Sprites.POS.IDLE;
    }
  }

  shootPose(kind) {
    const P = Sprites.POS;
    if (kind === 'dunk') this.lockPose(P.DUNK, 0.55);
    else if (kind === 'jump') this.lockPose(P.SHOOT, 0.42);
    else this.lockPose(P.SHOOT, 0.26);
  }
  cheer() { this.celebrate = 1.1; }
  bump() { this.stun = 0.35; this.poseLock = 0; }

  /* 持球点（球画在这里）；偏移随 BODY_SCALE 同步，避免放大后球脱手 */
  hand() {
    const s = BODY_SCALE;
    const lift = this.jumpH || 0;
    const P = Sprites.POS;
    if (this.pose === P.DUNK) {
      return { x: this.x + this.face * 5 * s, y: this.y - 23 * s - lift };
    }
    if (this.pose === P.SHOOT || this.pose === P.JUMP) {
      return { x: this.x + this.face * 5 * s, y: this.y - 21 * s - lift };
    }
    const bob = this.moving ? Math.sin(this.animT * 18) * 1.2 * s : 0;
    return { x: this.x + this.face * 6 * s, y: this.y - 13 * s + bob - lift };
  }

  draw(ctx, highlight) {
    const s = BODY_SCALE;
    const lift = this.jumpH || 0;
    // 影子始终留在地面，起跳时变小变淡
    const shK = PX.clamp(1 - lift * 0.02, 0.55, 1);
    PX.shadow(ctx, this.x, this.y - 1, 7 * s * shK, 0.1 + 0.24 * shK);

    const img = Sprites.get(this.team, this.pose, this.idx % 3);
    const w = 16 * s;
    const h = 22 * s;
    const dx = Math.round(this.x - w / 2);
    const dy = Math.round(this.y - h - lift);

    // 以脚底中心为锚点放大，朝左时水平镜像；起跳整体上移
    ctx.save();
    if (this.stun > 0 && Math.floor(this.stun * 12) % 2 === 0) ctx.globalAlpha = 0.55;
    if (this.face < 0) {
      ctx.translate(Math.round(this.x), 0);
      ctx.scale(-1, 1);
      ctx.drawImage(img, Math.round(-w / 2), dy, Math.round(w), Math.round(h));
    } else {
      ctx.drawImage(img, dx, dy, Math.round(w), Math.round(h));
    }
    ctx.restore();

    if (highlight) {
      // 脚下选中条留在地面
      const cy = this.y + 1;
      PX.fill(ctx, this.x - 5 * s, cy, 11 * s, 1, 'rgba(255,224,102,0.55)');
      PX.fill(ctx, this.x - 3 * s, cy + 1, 7 * s, 1, 'rgba(255,224,102,0.85)');
      PX.fill(ctx, this.x - 1 * s, cy + 2, 3 * s, 1, PX.C.yellow);

      // 头顶三角跟随身体起跳
      if (Math.floor(performance.now() / 320) % 2 === 0) {
        const ty = this.y - 27 * s - lift;
        PX.fill(ctx, this.x - 2 * s, ty, 5 * s, 1, PX.C.yellow);
        PX.fill(ctx, this.x - 1 * s, ty + 1, 3 * s, 1, PX.C.yellow);
        PX.fill(ctx, this.x, ty + 2, 1, 1, PX.C.yellow);
      }
    }
  }
}
