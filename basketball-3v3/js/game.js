'use strict';

/* ============================================================
   校园篮球赛 3v3 · 主逻辑
   0 号队 = 玩家（蓝，攻右篮） 1 号队 = CPU（红，攻左篮）
   ============================================================ */

(function () {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const W = PX.W;
  const H = PX.H;
  const C = PX.C;

  const MOVE_KEYS = new Set([
    'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'w', 'a', 's', 'd', 'j', 'k', 'l'
  ]);

  const G = {
    state: 'menu',            // menu | play | over
    time: 0,
    clock: COURT.gameTime,
    score: [0, 0],
    players: [],
    ctrl: null,               // 玩家操控的球员
    ball: {
      state: 'held',          // held | shot | pass | loose
      owner: null,
      x: 160, y: 130, z: 0,
      vx: 0, vy: 0, vz: 0,
      from: { x: 0, y: 0 },
      to: { x: 0, y: 0 },
      t: 0,
      dur: 0.5,
      arc: 20,
      hit: true,
      points: 2,
      shooter: null,
      target: null,
      live: 0                // 拾球冷却
    },
    netShake: 0,
    flash: 0,
    shake: 0,
    freeze: 0,                // 得分后的短暂停顿
    inbound: null,            // 进球后的底线发球环节
    floaters: [],
    particles: [],
    muted: false
  };

  const el = (id) => document.getElementById(id);

  /* 篮球馆独立背景乐：与校园 WebAudio 完全分开，循环播放 */
  const BGM = (() => {
    const VOL = 0.32;
    let a = null;
    function ensure() {
      if (a || typeof Audio === 'undefined') return a;
      try {
        a = new Audio('basketball-bgm.mp3');
        a.loop = true;
        a.preload = 'auto';
        a.volume = VOL;
      } catch (e) { a = null; }
      return a;
    }
    return {
      unlock() {
        const m = ensure();
        if (!m) return;
        try {
          if (m.paused) { const p = m.play(); if (p && p.catch) p.catch(() => {}); }
        } catch (e) {}
      },
      setMuted(v) { if (a) a.muted = !!v; }
    };
  })();

  /* ============================================================
     画布整数倍缩放
     ============================================================ */

  function fit() {
    const panel = el('panel');
    const availW = window.innerWidth - 48;
    const availH = window.innerHeight - (panel ? panel.offsetHeight : 60) - 70;
    let s = Math.min(availW / W, availH / H);
    s = Math.max(1, Math.floor(s));
    canvas.style.width = W * s + 'px';
    canvas.style.height = H * s + 'px';
  }

  /* ============================================================
     键盘输入
     ============================================================ */

  const keys = Object.create(null);

  function onKeyDown(e) {
    const k = e.key.toLowerCase();
    if (MOVE_KEYS.has(k)) e.preventDefault();
    keys[k] = true;
    if (e.repeat) return;

    if (k === 'r') { if (G.state !== 'play') startGame(); return; }
    if (k === 'm') {
      G.muted = !G.muted;
      SFX.setMuted(G.muted);
      BGM.setMuted(G.muted);
      addFloater(160, 40, G.muted ? '-' : '+', G.muted ? '#ff8a8a' : '#8fe3a0', 1);
      return;
    }
    if (G.state !== 'play' || G.freeze > 0) return;
    if (G.inbound) return; // 发球仪式期间锁定操作

    if (k === 'j') actionPrimary();
    else if (k === ' ' || k === 'l') actionJump();
    else if (k === 'k') actionSecondary();
  }

  function onKeyUp(e) {
    keys[e.key.toLowerCase()] = false;
  }

  /* 键位状态读取 */
  const hold = (...ks) => ks.some((k) => keys[k]);

  /* ============================================================
     球员站位
     ============================================================ */

  const FORMATION = [
    { x: 62, y: 132 },
    { x: 116, y: 106 },
    { x: 116, y: 158 }
  ];

  function makePlayers() {
    const list = [];
    for (let team = 0; team < 2; team++) {
      for (let i = 0; i < 3; i++) {
        const f = FORMATION[i];
        const x = team === 0 ? f.x : W - f.x;
        const p = new Player(team, i, x, f.y);
        p.baseSpeed = team === 0 ? (i === 0 ? 72 : 68) : 60 + i * 3;
        p.speed = p.baseSpeed;
        list.push(p);
      }
    }
    return list;
  }

  function resetPositions() {
    for (const p of G.players) {
      p.x = p.home.x;
      p.y = p.home.y;
      p.face = p.team === 0 ? 1 : -1;
      p.hasBall = false;
      p.stun = 0;
      p.poseLock = 0;
      p.celebrate = 0;
      p.moving = false;
    }
    G.ctrl = G.players[0];
  }

  function rimFor(team) {
    return team === 0
      ? { x: COURT.rimR, y: COURT.rimY }
      : { x: COURT.rimL, y: COURT.rimY };
  }

  function teamPlayers(team) {
    return G.players.filter((p) => p.team === team);
  }


  /* ============================================================
     球权
     ============================================================ */

  function giveBall(p) {
    const b = G.ball;
    b.state = 'held';
    b.owner = p;
    b.z = 0;
    b.vx = b.vy = b.vz = 0;
    b.live = 0;
    b.dribbleCd = 0.24; // 接球/捡球首声由调用处播放，跑动运球从一个短间隔后接续
    for (const q of G.players) q.hasBall = q === p;
    if (p.team === 0) G.ctrl = p;
  }

  function releaseBall() {
    const b = G.ball;
    if (b.owner) b.owner.hasBall = false;
    b.owner = null;
  }

  function setLoose(x, y, vx, vy) {
    const b = G.ball;
    releaseBall();
    b.state = 'loose';
    b.x = x;
    b.y = y;
    b.z = 5;
    b.vx = vx || 0;
    b.vy = vy || 0;
    b.vz = 45;
    b.live = 0.22;
  }

  function nearestOpponentDist(p) {
    let d = 9999;
    for (const q of G.players) {
      if (q.team === p.team) continue;
      d = Math.min(d, PX.dist(q.x, q.y, p.x, p.y));
    }
    return d;
  }

  /* ============================================================
     投篮 / 传球 / 抢断
     ============================================================ */

  function shoot(p, opts) {
    opts = opts || {};
    const b = G.ball;
    const rim = rimFor(p.team);
    const d = PX.dist(p.x, p.y, rim.x, rim.y);
    const three = d > COURT.threeR;
    const cover = nearestOpponentDist(p);

    p.shootPose(opts.dunk ? 'dunk' : opts.jump ? 'jump' : 'shot');
    p.hasBall = false;

    // 贴脸防守 -> 有几率被盖（起跳投篮/扣篮更难被盖）
    const blockChance = opts.dunk ? 0.15 : opts.jump ? 0.34 : 0.5;
    if (cover < 15 && Math.random() < blockChance) {
      SFX.block();
      addParticles(p.x, p.y - 16, 8, '#ff6b6b');
      addFloater(p.x, p.y - 30, '!', '#ff6b6b', 1);
      setLoose(p.x + p.face * 8, p.y - 4, -p.face * 55, PX.rand(-25, 25));
      return;
    }

    let acc;
    if (p.team === 0) {
      // 玩家蓝队：距离衰减更慢、防守干扰更小、保底与上限更高
      acc = 1.02 - d / 250;
      let penalty = 0;
      if (cover < 20) penalty = 0.16;
      else if (cover < 36) penalty = 0.07;
      // 起跳投篮/扣篮能避开部分贴脸干扰
      if (opts.jump || opts.dunk) penalty *= 0.45;
      acc -= penalty;
      if (opts.jump) acc += 0.05;
      if (opts.dunk) acc = 0.97; // 篮下扣篮基本稳进
      acc = PX.clamp(acc, 0.32, 0.98);
    } else {
      acc = 0.95 - d / 210;
      if (cover < 20) acc -= 0.3;
      else if (cover < 36) acc -= 0.14;
      acc = PX.clamp(acc, 0.14, 0.94);
    }
    const hit = Math.random() < acc;

    b.owner = null;
    b.state = 'shot';
    b.shooter = p;
    b.from = p.hand();
    b.points = three ? 3 : 2;
    b.hit = hit;
    b.dunk = !!opts.dunk;
    b.jumpShot = !!opts.jump;
    b.t = 0;
    b.dur = opts.dunk ? 0.2 : PX.clamp(0.34 + d / 300, 0.34, 0.82);
    b.arc = opts.dunk ? 7 : opts.jump ? 18 + d * 0.12 : 16 + d * 0.13;
    b.live = 0;
    if (hit) {
      b.to = { x: rim.x, y: rim.y - 1 };
    } else {
      const side = Math.random() < 0.5 ? -1 : 1;
      b.to = { x: rim.x + side * PX.rand(10, 17), y: rim.y + PX.rand(-7, 3) };
    }
    b.vx = 0;
    b.vy = 0;
    SFX.shoot(opts.dunk ? 'dunk' : opts.jump ? 'jump' : 'shot');
  }

  function passBall(p) {
    const mates = G.players.filter((q) => q.team === p.team && q !== p);
    const dir = p.team === 0 ? 1 : -1;
    let best = mates[0];
    let bestScore = -1e9;
    for (const q of mates) {
      const d = PX.dist(p.x, p.y, q.x, q.y);
      const adv = (q.x - p.x) * dir;
      const s = adv * 1.3 - d * 0.45 - (q.stun > 0 ? 80 : 0);
      if (s > bestScore) { bestScore = s; best = q; }
    }

    const b = G.ball;
    p.hasBall = false;
    p.shootPose();
    b.owner = null;
    b.state = 'pass';
    b.from = p.hand();
    b.to = { x: best.x, y: best.y - 11 };
    b.target = best;
    b.t = 0;
    b.dur = PX.clamp(PX.dist(b.from.x, b.from.y, b.to.x, b.to.y) / 340, 0.13, 0.42);
    b.arc = 5;
    b.live = 0;
    SFX.pass();
  }

  const STEAL_RANGE = 18; // 玩家抢断有效距离（与脚下范围圈一致）

  function trySteal(p) {
    if (p.stealCd > 0 || p.stun > 0) return false;
    p.stealCd = 0.55;
    const b = G.ball;
    if (b.state !== 'held' || !b.owner || b.owner.team === p.team) return false;

    const owner = b.owner;
    if (PX.dist(p.x, p.y, owner.x, owner.y) > STEAL_RANGE) return false;

    if (Math.random() < 0.5) {
      owner.bump();
      setLoose(
        owner.x + (p.x - owner.x) * 0.35,
        owner.y + (p.y - owner.y) * 0.35,
        (p.x - owner.x) * 2.4,
        (p.y - owner.y) * 2.4
      );
      SFX.steal();
      addParticles(owner.x, owner.y - 12, 6, '#ffe066');
      addFloater(owner.x, owner.y - 28, '!', '#ffe066', 1);
      if (p.team === 0) G.ctrl = p;
      return true;
    }
    p.bump();
    SFX.reach();
    return false;
  }

  function tryPickup() {
    const b = G.ball;
    if (b.state !== 'loose' || b.live > 0 || b.z > 7) return;
    let best = null;
    let bd = 1e9;
    for (const p of G.players) {
      if (p.stun > 0) continue;
      const d = PX.dist(p.x, p.y, b.x, b.y);
      if (d < 13 && d < bd) { bd = d; best = p; }
    }
    if (best) {
      giveBall(best);
      SFX.dribble();
      addParticles(b.x, b.y - 8, 5, best.team === 0 ? C.teamAL : C.teamBL);
    }
  }

  /* ============================================================
     特效
     ============================================================ */

  function addFloater(x, y, text, color, scale) {
    G.floaters.push({ x, y, text, color, s: scale || 1, life: 0.95, max: 0.95 });
  }

  function addParticles(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = PX.rand(0, Math.PI * 2);
      const sp = PX.rand(18, 72);
      G.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 26,
        life: PX.rand(0.28, 0.68),
        max: 0.68,
        color,
        g: 150
      });
    }
  }

  function updateEffects(dt) {
    G.netShake = Math.max(0, G.netShake - dt * 2.2);
    G.flash = Math.max(0, G.flash - dt * 2.6);
    G.shake = Math.max(0, G.shake - dt * 14);

    for (let i = G.floaters.length - 1; i >= 0; i--) {
      const f = G.floaters[i];
      f.life -= dt;
      f.y -= dt * 22;
      if (f.life <= 0) G.floaters.splice(i, 1);
    }
    for (let i = G.particles.length - 1; i >= 0; i--) {
      const p = G.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.g * dt;
      if (p.life <= 0) G.particles.splice(i, 1);
    }
  }

  /* ============================================================
     计分 / 回合切换
     ============================================================ */

  function scoreBasket(team, points, shooter) {
    G.score[team] += points;
    G.netShake = 1;
    G.flash = 0.55;
    G.shake = 3;
    SFX.swish(points, { dunk: !!(G.ball && G.ball.dunk) });
    SFX.score(points);
    SFX.cheer(points);

    const rim = rimFor(team);
    addFloater(rim.x, rim.y - 24, '+' + points, team === 0 ? '#ffe066' : '#ff9384', 1);
    addParticles(rim.x, rim.y + 2, 18, team === 0 ? C.teamAL : C.teamBL);

    // 扣篮：更强震动 + 金色爆发
    if (G.ball && G.ball.dunk) {
      G.shake = 5;
      addParticles(rim.x, rim.y + 2, 26, '#ffd23e');
      addFloater(rim.x, rim.y - 36, '!', '#ffd23e', 1.3);
    }

    for (const p of G.players) if (p.team === team) p.cheer();

    // 不再按达标分提前结束：进球后进入失分方底线发球，直到比赛时间走完
    G.freeze = 0.95;
    G.onResume = () => beginInbound(1 - team);
  }

  function nearestTeamPlayer(team, x, y) {
    let best = null;
    let bd = 1e9;
    for (const p of teamPlayers(team)) {
      const d = PX.dist(p.x, p.y, x, y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /* ============================================================
     进球后底线发球：失分方在自家篮板（被进球的篮）下发球入场
     ============================================================ */

  let inboundEl = null;
  let inboundTitleEl = null;

  // team 为失分方：0 蓝队攻右篮，其自家防守篮板是左篮；1 红队反之
  function inboundRimX(team) {
    return team === 0 ? COURT.rimL : COURT.rimR;
  }

  function showInboundBanner(team) {
    if (!inboundEl) {
      inboundEl = document.getElementById('inbound-banner');
      inboundTitleEl = document.getElementById('inbound-title');
    }
    if (!inboundEl) return;
    if (inboundTitleEl) {
      inboundTitleEl.textContent = team === 0 ? '蓝队底线发球' : '红队底线发球';
    }
    inboundEl.classList.remove('hidden');
  }

  function hideInboundBanner() {
    if (inboundEl) inboundEl.classList.add('hidden');
  }

  function beginInbound(team) {
    resetPositions();

    const dir = team === 0 ? 1 : -1;
    const rimX = inboundRimX(team);
    const taker = teamPlayers(team)[1] || teamPlayers(team)[0];

    // 篮筐靠端线一侧、禁区中路，面向前场
    taker.x = rimX - dir * 6;
    taker.y = COURT.keyY;
    taker.face = dir;
    taker.moving = false;
    taker.stun = 0;
    taker.poseLock = 0;
    taker.celebrate = 0;

    giveBall(taker);
    G.ctrl = team === 0 ? taker : G.players[0];

    G.inbound = { team, taker, t: 0, hold: 0.85, passed: false };
    showInboundBanner(team);
    SFX.whistle();
    snapCamera(taker);
  }

  function endInbound() {
    if (!G.inbound) return;
    G.inbound = null;
    hideInboundBanner();
  }

  function updateInbound(dt) {
    const ib = G.inbound;
    if (!ib) return;
    ib.t += dt;

    for (const p of G.players) p.update(dt);
    updateBall(dt);

    const b = G.ball;

    if (!ib.passed) {
      if (ib.t < ib.hold) return;
      ib.passed = true;
      const tk = ib.taker;
      const hasMate = teamPlayers(ib.team).some((q) => q !== tk);
      if (b.state === 'held' && b.owner === tk && hasMate) {
        passBall(tk); // 传给拉开的队友，完成发球入场
      } else {
        endInbound();
      }
      return;
    }

    // 球到队友手里，或意外落地，即结束发球环节
    const received = b.state === 'held' && !!b.owner && b.owner !== ib.taker;
    const loose = b.state === 'loose';
    if (received || loose || ib.t > ib.hold + 1.5) endInbound();
  }

  /* ============================================================
     开局 / 结束
     ============================================================ */

  function startGame() {
    SFX.unlock();
    BGM.unlock();
    BGM.setMuted(G.muted);
    G.state = 'play';
    G.clock = COURT.gameTime;
    G.time = 0;
    G.score = [0, 0];
    G.freeze = 0;
    G.onResume = null;
    G.inbound = null;
    hideInboundBanner();
    G.netShake = 0;
    G.flash = 0;
    G.shake = 0;
    G.floaters = [];
    G.particles = [];
    G.ball = {
      state: 'held', owner: null, x: 160, y: 130, z: 0,
      vx: 0, vy: 0, vz: 0,
      from: { x: 0, y: 0 }, to: { x: 0, y: 0 },
      t: 0, dur: 0.5, arc: 20, hit: true, points: 2,
      shooter: null, target: null, live: 0, idle: 0
    };

    G.players = makePlayers();
    resetPositions();
    giveBall(teamPlayers(0)[1]);
    G.ctrl = teamPlayers(0)[1];

    el('start-screen').classList.add('hidden');
    el('over-screen').classList.add('hidden');
    snapCamera();
  }

  function endGame(winner) {
    G.state = 'over';
    G.freeze = 0;
    G.onResume = null;
    G.inbound = null;
    hideInboundBanner();

    const a = G.score[0];
    const b = G.score[1];
    el('over-a').textContent = a;
    el('over-b').textContent = b;
    el('over-badge').textContent = winner === 0 ? 'YOU WIN' : winner === 1 ? 'YOU LOSE' : 'DRAW';
    el('over-title').textContent = winner === 0 ? '你赢了！' : winner === 1 ? '对手赢了' : '打平了';
    if (winner === 0) {
      el('over-sub').textContent = '';
      el('over-sub').style.display = 'none';
    } else {
      el('over-sub').style.display = '';
      el('over-sub').textContent =
        winner === 1 ? '试着多用抢断和传球' : '势均力敌的一场球';
    }

    el('over-screen').classList.remove('hidden');
    SFX.buzzer();
    if (winner === 0) SFX.win();
    else if (winner === 1) SFX.lose();
  }

  /* ============================================================
     玩家动作
     ============================================================ */

  function actionPrimary() {
    const p = G.ctrl;
    if (!p || p.stun > 0) return;
    const b = G.ball;

    if (b.state === 'held' && b.owner === p) { shoot(p); return; }
    if (b.state === 'loose') {
      if (PX.dist(p.x, p.y, b.x, b.y) < 20) {
        giveBall(p);
        SFX.dribble(0.9);
        return;
      }
    }
    trySteal(p);
  }

  function actionSecondary() {
    const p = G.ctrl;
    if (!p) return;
    const b = G.ball;

    if (b.state === 'held' && b.owner && b.owner.team === 0) {
      if (b.owner !== p) { G.ctrl = b.owner; return; }
      passBall(p);
      return;
    }

    // 无球：切到离球最近的队友
    let best = null;
    let bd = 1e9;
    for (const q of teamPlayers(0)) {
      if (q === p) continue;
      const d = PX.dist(q.x, q.y, b.x, b.y);
      if (d < bd) { bd = d; best = q; }
    }
    if (best) {
      G.ctrl = best;
      addParticles(best.x, best.y - 10, 4, C.teamAL);
    }
  }

  const DUNK_RANGE = 36; // 距篮下地面投影点多近起跳可触发扣篮

  // 跳跃键：持球时起跳投篮（篮下变扣篮），无球时小跳
  function actionJump() {
    const p = G.ctrl;
    if (!p || p.stun > 0) return;
    if (p.jumpDur > 0) return; // 滞空期间不重复起跳
    const b = G.ball;

    if (b.state === 'held' && b.owner === p) {
      const rim = rimFor(p.team);
      const gy = COURT.keyY || 132;
      // 篮筐是空中点，扣篮按篮下地面站位判定，并要求处在篮筐水平附近
      const dGround = PX.dist(p.x, p.y, rim.x, gy);
      const dunk = p.team === 0 &&
        Math.abs(p.x - rim.x) <= 40 && dGround <= DUNK_RANGE;
      p.startJump(0.42, dunk ? 13 : 14);
      shoot(p, { jump: true, dunk });
      return;
    }
    p.startJump(0.3, 9);
  }

  /* ============================================================
     AI：进攻 / 跑位 / 盯人 / 抢断
     ============================================================ */

  const SPOTS = [[64, -4], [98, 34], [36, 62]];

  function offenseSpot(p, rim) {
    const dir = p.team === 0 ? 1 : -1;
    const s = SPOTS[p.idx % 3];
    return {
      x: PX.clamp(rim.x - dir * s[0], COURT.minX + 8, COURT.maxX - 8),
      y: PX.clamp(rim.y + s[1], COURT.minY + 4, COURT.maxY - 4)
    };
  }

  function aiUpdate(dt, p) {
    const b = G.ball;
    if (p.stun > 0) return;

    // 球在地上：每队最近的两人去抢
    if (b.state === 'loose') {
      const mates = teamPlayers(p.team).slice().sort(
        (a, c) => PX.dist(a.x, a.y, b.x, b.y) - PX.dist(c.x, c.y, b.x, b.y)
      );
      // 每队只让最近的一人冲地板球，其余拉开回位，避免多人叠在球上
      if (mates.indexOf(p) === 0) p.seek(dt, b.x, b.y - 2, 2);
      else p.seek(dt, p.home.x, p.home.y, 8);
      return;
    }

    // 球在空中：回位
    if (b.state === 'shot' || b.state === 'pass') {
      p.seek(dt, p.home.x, p.home.y, 10);
      return;
    }

    const owner = b.owner;
    const rim = rimFor(p.team);
    const dir = p.team === 0 ? 1 : -1;

    if (owner === p) {
      // ---- 持球：往篮下推进，看情况出手或分球 ----
      p.aiTimer = (p.aiTimer || 0) - dt;
      const d = PX.dist(p.x, p.y, rim.x, rim.y);
      const cover = nearestOpponentDist(p);
      const ty = PX.clamp(rim.y + (p.y - rim.y) * 0.25, COURT.minY + 6, COURT.maxY - 10);

      p.seek(dt, rim.x - dir * 26, ty, 4);

      if (p.aiTimer <= 0) {
        p.aiTimer = PX.rand(0.22, 0.45);
        if (cover < 15) {
          if (Math.random() < 0.6) passBall(p);
          else if (d < 58) shoot(p);
        } else if (d < 50) {
          if (Math.random() < 0.6) shoot(p);
        } else if (d < 76 && Math.random() < 0.3) {
          shoot(p);
        }
      }
      return;
    }

    if (owner && owner.team === p.team) {
      // ---- 队友持球：拉开跑位 ----
      const spot = offenseSpot(p, rim);
      p.seek(dt, spot.x, spot.y, 6);
      return;
    }

    if (owner) {
      // ---- 防守：最近的贴身，其余盯人 ----
      const mates = teamPlayers(p.team).slice().sort(
        (a, c) => PX.dist(a.x, a.y, owner.x, owner.y) - PX.dist(c.x, c.y, owner.x, owner.y)
      );
      if (mates[0] === p) {
        const guardRim = rimFor(1 - p.team);
        const ang = Math.atan2(guardRim.y - owner.y, guardRim.x - owner.x);
        p.seek(dt, owner.x + Math.cos(ang) * 14, owner.y + Math.sin(ang) * 14, 1.5);
        if (PX.dist(p.x, p.y, owner.x, owner.y) < 17 && p.stealCd <= 0 && Math.random() < 0.85) {
          trySteal(p);
        }
      } else {
        const opps = teamPlayers(1 - p.team).filter((q) => q !== owner);
        const t = opps.length ? opps[p.idx % opps.length] : owner;
        p.seek(dt, t.x - dir * 14, t.y + 6, 4);
      }
    }
  }

  /* ============================================================
     每帧更新
     ============================================================ */

  function updateBall(dt) {
    const b = G.ball;

    if (b.state === 'held') {
      if (!b.owner) return;
      const owner = b.owner;
      const h = owner.hand();
      b.x = h.x;
      b.y = h.y;
      b.z = 0;

      // 跑动中按运球步点持续触地；站立、起跳出手和发球等待时不循环播放。
      b.dribbleCd = (b.dribbleCd || 0) - dt;
      const dribbling = owner.moving && owner.jumpH < 2 && owner.poseLock <= 0;
      if (dribbling && b.dribbleCd <= 0) {
        SFX.dribble(0.72);
        b.dribbleCd = 0.31 + Math.random() * 0.045;
      } else if (!dribbling && b.dribbleCd < 0.12) {
        b.dribbleCd = 0.12;
      }
      return;
    }

    if (b.state === 'shot' || b.state === 'pass') {
      b.t += dt / b.dur;
      const t = Math.min(1, b.t);
      b.x = PX.lerp(b.from.x, b.to.x, t);
      b.y = PX.lerp(b.from.y, b.to.y, t) - Math.sin(t * Math.PI) * b.arc;

      if (b.t < 1) return;

      if (b.state === 'shot') {
        if (b.hit) {
          const team = b.shooter ? b.shooter.team : 0;
          b.state = 'loose';
          b.x = b.to.x;
          b.y = b.to.y + 10;
          b.z = 0;
          b.vx = 0;
          b.vy = 0;
          b.vz = 0;
          b.live = 99;
          scoreBasket(team, b.points, b.shooter);
        } else {
          SFX.clank();
          G.shake = 2;
          addParticles(b.to.x, b.to.y, 6, '#ffd166');
          setLoose(b.to.x, b.to.y, b.to.x > 160 ? 34 : -34, PX.rand(6, 34));
        }
      } else {
        const target = b.target;
        if (target && target.stun <= 0 && PX.dist(target.x, target.y, b.to.x, b.to.y + 11) < 30) {
          giveBall(target);
        } else {
          setLoose(b.to.x, b.to.y + 6, 0, 12);
        }
      }
      return;
    }

    if (b.state === 'loose') {
      if (b.live > 0) b.live -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.vz -= 280 * dt;

      if (b.z <= 0) {
        b.z = 0;
        if (b.vz < -40) {
          const impact = PX.clamp((-b.vz - 30) / 180, 0.45, 1);
          b.vz = -b.vz * 0.42;
          SFX.dribble(impact);
        } else {
          b.vz = 0;
        }
        b.vx *= 0.84;
        b.vy *= 0.84;
      }

      b.x = PX.clamp(b.x, 16, W - 16);
      b.y = PX.clamp(b.y, COURT.groundTop + 6, COURT.groundBot - 8);
      if (Math.abs(b.vx) < 3) b.vx = 0;
      if (Math.abs(b.vy) < 3) b.vy = 0;

      b.idle = (b.idle || 0) + dt;
      if (b.idle > 4) {
        b.idle = 0;
        const mine = nearestTeamPlayer(0, b.x, b.y);
        const foe = nearestTeamPlayer(1, b.x, b.y);
        const dm = PX.dist(mine.x, mine.y, b.x, b.y);
        const df = PX.dist(foe.x, foe.y, b.x, b.y);
        giveBall(dm <= df ? mine : foe);
      }
    }
  }

  // 比赛节奏系数：1 为原速，越小整体越慢（球员/篮球/AI/冷却/比赛钟等比放慢）
  const GAME_PACE = 0.8;

  function update(rawDt) {
    const dt = rawDt * GAME_PACE;
    G.time += dt;
    updateEffects(dt);

    if (G.freeze > 0) {
      G.freeze -= dt;
      for (const p of G.players) p.update(dt);
      if (G.freeze <= 0 && G.onResume) {
        const fn = G.onResume;
        G.onResume = null;
        fn();
      }
      return;
    }

    // 发球环节：停表、屏蔽正常操作与 AI，只驱动球员动画和球
    if (G.state === 'play' && G.inbound) {
      updateInbound(dt);
      return;
    }

    if (G.state === 'play') {
      G.clock -= dt;
      if (G.clock <= 0) {
        G.clock = 0;
        const w = G.score[0] === G.score[1] ? -1 : G.score[0] > G.score[1] ? 0 : 1;
        endGame(w);
        return;
      }
    }

    // 玩家移动
    if (G.ctrl) {
      let mx = 0;
      let my = 0;
      if (hold('arrowleft', 'a')) mx -= 1;
      if (hold('arrowright', 'd')) mx += 1;
      if (hold('arrowup', 'w')) my -= 1;
      if (hold('arrowdown', 's')) my += 1;
      G.ctrl.move(dt, mx, my);
    }

    for (const p of G.players) {
      if (p === G.ctrl) continue;
      aiUpdate(dt, p);
    }

    // 球员之间保持间距：目标中心距约 13px（精灵宽约 18px），
    // 早一点、强一点推开，避免抢球时叠成一团；玩家略占卡位优势。
    const MIN_D = 13;
    for (let i = 0; i < G.players.length; i++) {
      for (let j = i + 1; j < G.players.length; j++) {
        const a = G.players[i];
        const q = G.players[j];
        const dx = q.x - a.x;
        const dy = q.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d <= 0.01 || d >= MIN_D) continue;
        const push = (MIN_D - d) * 0.45;
        const nx = dx / d;
        const ny = dy / d;
        const wa = a === G.ctrl ? 0.6 : 1;
        const wq = q === G.ctrl ? 0.6 : 1;
        a.x -= nx * push * wa;
        a.y -= ny * push * wa;
        q.x += nx * push * wq;
        q.y += ny * push * wq;
        a.clampToCourt();
        q.clampToCourt();
      }
    }

    for (const p of G.players) p.update(dt);

    updateBall(dt);
    tryPickup();
  }

  /* ============================================================
     跟随相机（世界坐标 -> 320x180 视口）
     ============================================================ */

  const CAM_ZOOM = 1.5;                 // 镜头放大倍数
  const cam = { x: 160, y: 128 };

  function camHalf() {
    return { hx: W / CAM_ZOOM / 2, hy: H / CAM_ZOOM / 2 };
  }

  function clampCam() {
    const { hx, hy } = camHalf();
    cam.x = PX.clamp(cam.x, hx, W - hx);
    cam.y = PX.clamp(cam.y, hy, H - hy);
  }

  /* 开局 / 发球后立刻对齐，避免镜头长距离滑动 */
  function snapCamera(target) {
    const t = target || G.ctrl || G.players[0];
    if (t) { cam.x = t.x; cam.y = t.y; }
    clampCam();
  }

  function updateCamera() {
    let tx = 160, ty = 128;
    if (G.state === 'play') {
      if (G.inbound && G.inbound.taker) { tx = G.inbound.taker.x; ty = G.inbound.taker.y; }
      else if (G.ctrl) { tx = G.ctrl.x; ty = G.ctrl.y; }
    }
    const k = G.state === 'play' ? 0.12 : 0.06;
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    clampCam();
  }

  function worldToScreen(x, y) {
    return {
      x: (x - cam.x) * CAM_ZOOM + W / 2,
      y: (y - cam.y) * CAM_ZOOM + H / 2
    };
  }

  /* 篮球在视野外时，在对应屏幕边缘贴一个篮球小标 */
  function drawBallIndicator() {
    if (G.state !== 'play' || G.freeze > 0) return;
    const b = G.ball;
    if (!b) return;

    const sp = worldToScreen(b.x, b.y - (b.z || 0));
    const hud = COURT.hudH;
    const pad = 4; // 球仍有一部分在画面内时不重复提示
    if (sp.x >= -pad && sp.x <= W + pad && sp.y >= hud - pad && sp.y <= H + pad) return;

    // 标签贴在安全边距内（避开顶部比分条）
    const m = 9;
    const minX = m, maxX = W - m, minY = hud + m, maxY = H - m;
    const cx = W / 2, cy = (hud + H) / 2;
    const dx = sp.x - cx, dy = sp.y - cy;
    let t = Infinity;
    if (dx > 0) t = Math.min(t, (maxX - cx) / dx);
    else if (dx < 0) t = Math.min(t, (minX - cx) / dx);
    if (dy > 0) t = Math.min(t, (maxY - cy) / dy);
    else if (dy < 0) t = Math.min(t, (minY - cy) / dy);
    if (!isFinite(t) || t <= 0) return;

    const ix = Math.round(cx + dx * t);
    const iy = Math.round(cy + dy * t);

    PX.fill(ctx, ix - 5, iy - 5, 10, 10, 'rgba(8,10,20,0.80)');
    PX.fill(ctx, ix - 5, iy - 5, 10, 1, '#ffd866');
    PX.fill(ctx, ix - 5, iy + 4, 10, 1, '#ffd866');
    PX.fill(ctx, ix - 5, iy - 5, 1, 10, '#ffd866');
    PX.fill(ctx, ix + 4, iy - 5, 1, 10, '#ffd866');
    ctx.drawImage(Sprites.ball(), ix - 2, iy - 2);
  }

  /* ============================================================
     渲染
     ============================================================ */

  function drawBall() {
    const b = G.ball;
    if (b.state === 'held' && !b.owner) return;

    let x = b.x;
    let y = b.y;
    if (b.state === 'held' && b.owner) {
      const h = b.owner.hand();
      x = h.x;
      y = h.y;
    }
    const lift = b.z || 0;
    PX.shadow(ctx, x, y + 2, 3, 0.2);
    PX.sprite(ctx, Sprites.ball(), x - 2, y - lift - 2);
  }

  /* 抢断范围状态：仅在玩家防守、对方持球时存在。
     距离较远为淡蓝，接近为暖黄，进入抢断距离且冷却好时高亮脉冲。 */
  function stealInfo() {
    if (G.state !== 'play') return null;
    const p = G.ctrl;
    const b = G.ball;
    if (!p || !b || b.state !== 'held' || !b.owner || b.owner.team === 0) return null;

    const d = PX.dist(p.x, p.y, b.owner.x, b.owner.y);
    const ready = p.stealCd <= 0 && p.stun <= 0;
    const inRange = d <= STEAL_RANGE;

    let color;
    if (!ready) color = 'rgba(160,170,182,0.42)';
    else if (inRange) color = Math.floor(G.time * 8) % 2 === 0 ? '#ffd23e' : '#ff9a2e';
    else if (d <= STEAL_RANGE + 9) color = 'rgba(255,206,110,0.60)';
    else color = 'rgba(168,204,255,0.34)';

    return { p, d, ready, inRange, color };
  }

  /* 地面范围光环（画在球员下层，避免点叠在身上） */
  function drawStealRing() {
    const s = stealInfo();
    if (!s) return;
    const p = s.p;
    const rx = STEAL_RANGE;
    const ry = Math.round(STEAL_RANGE * 0.46);
    const cy = p.y + 1;

    ctx.fillStyle = s.ready && s.inRange ? 'rgba(255,190,60,0.10)' : 'rgba(150,190,255,0.05)';
    ctx.beginPath();
    ctx.ellipse(p.x, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    const N = 48;
    ctx.fillStyle = s.color;
    for (let i = 0; i < N; i++) {
      const dash = s.ready ? i % 2 === 0 : i % 3 === 0;
      if (!dash) continue;
      const a = (i / N) * Math.PI * 2;
      ctx.fillRect(Math.round(p.x + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry), 1, 1);
    }
  }

  /* 可抢断时的头顶按键提示（画在球员上层） */
  function drawStealPrompt() {
    const s = stealInfo();
    if (!s || !s.ready || !s.inRange) return;
    const p = s.p;
    const ty = Math.round(p.y - 44);
    PX.fill(ctx, Math.round(p.x - 6), ty - 1, 12, 8, 'rgba(24,14,4,0.92)');
    PX.fill(ctx, Math.round(p.x - 6), ty - 1, 12, 1, '#ffd23e');
    // 手绘 3x5 像素 “J”（点阵字体不含字母）
    const jx = Math.round(p.x) - 1;
    const glyph = ['111', '001', '001', '101', '111'];
    ctx.fillStyle = '#ffd23e';
    for (let r = 0; r < glyph.length; r++) {
      for (let c = 0; c < 3; c++) {
        if (glyph[r][c] === '1') ctx.fillRect(jx + c, ty + r, 1, 1);
      }
    }
  }

  function drawHUD() {
    // 固定屏幕层比分底板（不随相机移动）
    PX.fill(ctx, 0, 0, W, COURT.hudH, '#07060f');
    PX.fill(ctx, 0, COURT.hudH - 1, W, 1, '#3a4150');
    PX.fill(ctx, 0, COURT.hudH, W, 1, '#000');

    PX.fill(ctx, 10, 3, 9, 11, C.teamA);
    PX.fill(ctx, 10, 3, 9, 2, C.teamAL);
    PX.text(ctx, String(G.score[0]), 24, 2, '#ffffff', 2);

    const secs = Math.max(0, Math.ceil(G.clock));
    const urgent = secs <= 10 && G.state === 'play';
    if (!urgent || Math.floor(G.time * 5) % 2 === 0) {
      PX.text(ctx, String(secs), 160, 2, urgent ? '#ff6b6b' : C.yellow, 2, 'center');
    }

    PX.text(ctx, String(G.score[1]), 288, 2, '#ffffff', 2, 'right');
    PX.fill(ctx, 297, 3, 9, 11, C.teamB);
    PX.fill(ctx, 297, 3, 9, 2, C.teamBL);
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);

    updateCamera();

    // ---- 世界层：屏幕震动 + 跟随相机 ----
    ctx.save();
    if (G.shake > 0.3) {
      ctx.translate(0, Math.round((Math.random() * 2 - 1) * G.shake));
    }
    ctx.translate(W / 2, H / 2);
    ctx.scale(CAM_ZOOM, CAM_ZOOM);
    ctx.translate(-cam.x, -cam.y);

    Court.draw(ctx, G.time, G.netShake);
    drawStealRing();

    const list = G.players.slice().sort((a, b) => a.y - b.y);
    for (const p of list) p.draw(ctx, p === G.ctrl && G.state === 'play');

    drawBall();
    drawStealPrompt();

    for (const p of G.particles) {
      ctx.globalAlpha = PX.clamp(p.life / p.max, 0, 1);
      PX.fill(ctx, p.x, p.y, 1, 1, p.color);
    }
    ctx.globalAlpha = 1;

    for (const f of G.floaters) {
      ctx.globalAlpha = PX.clamp(f.life / f.max + 0.25, 0, 1);
      PX.text(ctx, f.text, f.x, f.y, f.color, f.s, 'center');
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // ---- 屏幕层：球方位标 / 闪白 / HUD ----
    drawBallIndicator();

    if (G.flash > 0) {
      ctx.globalAlpha = G.flash * 0.3;
      PX.fill(ctx, 0, 0, W, H, '#fff8d8');
      ctx.globalAlpha = 1;
    }

    drawHUD();
  }

  /* ============================================================
     主循环
     ============================================================ */

  const STEP = 1 / 60;
  let lastTs = 0;
  let acc = 0;

  function frame(ts) {
    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.12) dt = 0.12;

    if (G.state === 'play') {
      acc += dt;
      let guard = 0;
      while (acc >= STEP && guard++ < 6) {
        update(STEP);
        acc -= STEP;
        if (G.state !== 'play') { acc = 0; break; }
      }
    } else {
      G.time += dt;
      updateEffects(dt);
    }

    render();
    requestAnimationFrame(frame);
  }

  /* ============================================================
     启动
     ============================================================ */

  function boot() {
    Sprites.init();
    Court.init();

    G.players = makePlayers();
    resetPositions();
    G.ctrl = null;
    G.ball.state = 'loose';
    G.ball.x = 160;
    G.ball.y = 148;
    G.ball.z = 0;
    G.ball.live = 99;

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
    window.addEventListener('resize', fit);
    window.addEventListener('pointerdown', () => { SFX.unlock(); BGM.unlock(); });

    el('start-btn').addEventListener('click', startGame);
    el('restart-btn').addEventListener('click', startGame);

    // 本地自动化自检句柄（不影响操作）
    window.__BBALL__ = { G, cam, COURT, STEAL_RANGE, DUNK_RANGE, actionJump, shoot, rimFor, beginInbound };

    fit();
    requestAnimationFrame(frame);
  }

  boot();
})();



