// ======================= v18.0 枪法：点射、摆射、压枪 =======================
// 远：点一两发打头 → 没打死就摆射（横移一小步、急停、再点）→ 摆了一两轮还没打死，压枪扫射。
// 近：直接压枪扫射，扫了一梭子还没打死，横移一步重新起枪。狙击枪空了就趁拉栓横移。
// 谁都不站在原地一直打。横移的那一下不开枪，但对方也难打中；急停好的人停得快，动态瞄准好的人跟得上。
// far：多远开始先点射；tap：点几发；spray：一梭子最多几发（之后横移重新起枪）
const GUN_WAY = { rifle: { far: 14, tap: 2, spray: 7 }, pistol: { far: 9, tap: 2, spray: 5 }, smg: { far: 10, tap: 4, spray: 10 }, sniper: { far: 0, tap: 1, spray: 1 } };
const GUN_CYC = 2;          // 摆射几轮还没打死就改成压枪
const STRAFE_R = [0.7, 0.95]; // 横移一步多远（格），约 0.2–0.3 秒
const strafing = p => p.speed > 1.5 && !!(p.gun && p.gun.st === 'move' || p.sh && p.sh.step && !p.sh.walk && G.time - p.sh.last < 0.1);
// v18.1 占了先手：他没看见我、被闪了，或者刚看见、至少还要 lead 秒才能还手
const freeShot = (p, t, lead = 0) => {
  const me = p.spot[t.id], s = t.spot[p.id];
  return !!(me && me.vis) && (!(s && s.vis) || G.time + lead < s.ready || G.time < t.blindUntil);
};
const CALM_T = 0.25;       // 第一枪时他至少还要这么久才能还手，才算明显先开枪；只快一点点不算，不然架枪的人占太多便宜
const calmShot = (p, t) => !!(p.gun && p.gun.id === t.id && p.gun.calm) && freeShot(p, t); // 瞄得稳，直到他能还手
const CALM = [0.3, 0.3]; // 瞄稳了打：没打中的那部分能补回几成 = 前一个 + 后一个 × 心态
// v18.3 挨枪减速：被子弹打中后有一小会儿走得慢，再挨枪只重新计时、不叠加；疾冲时不受影响。准星不受影响（用户定的）
const TAG_T = 0.4, TAG_SLOW = 0.5;
const tagged = p => { p.tagT = G.time + TAG_T; G.v183.tag++; };
const tagMul = p => G.time < (p.tagT || 0) && G.time >= p.dashUntil ? TAG_SLOW : 1;
// 接下来 t 秒最多能跑多远
const runReach = (p, t) => { const k = clamp((p.tagT || 0) - G.time, 0, t); return RULES.runSpeed * (k * TAG_SLOW + t - k); };
// 连发第 s 发的枪口上抬：前 3 发越来越飘，之后被压回来，压得多稳看瞄准
function sprayUp(s, a) {
  if (s <= 3) return s;
  return 3 * (1 - clamp((a - 0.4) * 1.9, 0.2, 0.85) * Math.min(1, (s - 3) / 3));
}
// 往哪边横移：垂直于视线，走得通、还看得到他、不多露给别人、不踩火、不撞队友；不离开一开始的位置太远
function strafeSpot(p, e) {
  const g = p.gun, a = ang(p, e), foes = lineEnemies(p), n0 = foes.filter(f => losGrid(p.x, p.y, f.x, f.y)).length;
  const r = rr(STRAFE_R[0], STRAFE_R[1]), flip = rng() < 0.65 ? -g.dir : g.dir;
  for (const s of [flip, -flip]) for (const k of [1, 0.6]) for (const t of [0, 0.4, -0.4, 0.8, -0.8]) {
    const b = a + s * (Math.PI / 2 + t), q = P(p.x + Math.cos(b) * r * k, p.y + Math.sin(b) * r * k);
    if (D(q, g.o) > 1.6 || !walkP(q.x, q.y) || !bodyFits(p, q) || !losGrid(q.x, q.y, e.x, e.y) || smokeBlocks(q.x, q.y, e.x, e.y)) continue;
    if (foes.filter(f => losGrid(q.x, q.y, f.x, f.y)).length > n0 || G.mollies.some(m => D(q, m) < m.r + 0.2)) continue;
    if (G.players.some(m => m.alive && m !== p && D(m, q) < 0.7)) continue;
    g.dir = s;
    return q;
  }
  return null;
}
// 每帧调用：move = 往哪横移，wait = 这一下先别开枪，say = 选手卡上显示什么
function gunPlan(p, e) {
  const now = G.time, W = GUN_WAY[WEAPONS[p.weapon].type], d = D(p, e);
  let g = p.gun;
  if (!g || g.id !== e.id || now - g.last > 1.2) g = p.gun = { id: e.id, n: 0, cyc: 0, st: 'fire', dir: rng() < 0.5 ? 1 : -1, o: P(p.x, p.y), far: d > W.far, last: now };
  g.last = now;
  if (now >= p.spot[e.id].ready && freeShot(p, e, CALM_T)) g.calm = true;
  if (g.st === 'move') {
    if (D(p, g.q) > 0.12 && now < g.until) return { move: g.q, wait: true, say: '横移 · 摆射' };
    g.st = 'set'; g.until = now + lerp(0.12, 0.03, p.st.stop / 100);
  }
  if (g.st === 'set') {
    if (now < g.until) return { wait: true, say: '急停 · 摆射' };
    g.st = 'fire'; g.n = 0; p.spray = -1; // 重新起枪，下一发算第一发
  }
  const tap = g.far && g.cyc < GUN_CYC, snipe = WEAPONS[p.weapon].type === 'sniper';
  const say = tap ? '点射' : snipe ? '交火' : g.n > 3 ? '压枪' : '交火';
  if (g.n < (tap ? W.tap : W.spray)) return { say };
  // 他没在看我、被闪了、还来不及还手（v18.1）：站着打完就行
  if (freeShot(p, e) && now - p.lastHitT > 0.5 || now < e.blindUntil || p.up || p.climb) { if (p.up && g.far && g.n >= 4) { g.st = 'set'; g.until = now + 0.35; } return { say }; }
  const q = strafeSpot(p, e);
  if (!q) { G.v180.noStr++; g.n = 0; g.cyc++; return { say }; } // 两边都没地方：接着压枪
  G.v180.strafe++; g.st = 'move'; g.q = q; g.until = now + 0.4; g.cyc++;
  return { move: q, wait: true, say: '横移 · 摆射' };
}
// v18.3 全速跑着不开枪，停稳了再打；只有贴得很近的冲锋枪、手枪可以边跑边打
const RUN_GUN = { smg: 8, pistol: 5 };
const runGun = (p, e) => { const ok = D(p, e) < (RUN_GUN[WEAPONS[p.weapon].type] || 0); if (ok) G.v183.run++; return ok; };
// 正往掩体退的人：还要跑很久才躲得开、他又正看着我 → 急停还手，不背着身挨打。定了就打一阵，不来回转身
const STAND_T = 0.5;
function standFight(p, e, to) {
  const now = G.time;
  if (now < (p.standT || 0)) return true;
  // 被墙角、队友挡住，退了 0.3 秒还在原地：别背着身站着（看位置，不看速度：每帧走一步又被推回来时速度不是 0）
  const b = p.backP;
  if (!b || now - b.l > 0.1 || D(p, b) > 0.3) p.backP = { x: p.x, y: p.y, t: now, l: now }; else b.l = now;
  if (now - p.backP.t > 0.3) { p.backP = null; p.standT = now + 0.8; G.v183.turn++; return true; }
  if (!(e.spot[p.id] && e.spot[p.id].vis) || now < e.blindUntil || e.reloadUntil > now || now < p.dashUntil) return false;
  const d = D(p, to), far = runReach(p, STAND_T), n = Math.ceil(d / 0.3);
  for (let i = 1; i <= n; i++) { const l = d * i / n; if (l > far) break; if (!bodyOut(e, P(lerp(p.x, to.x, i / n), lerp(p.y, to.y, i / n)))) return false; }
  if (d <= far) return false;
  p.standT = now + 0.8; G.v183.turn++;
  return true;
}
function gunShot(p) {
  const g = p.gun; if (!g) return;
  g.n++; G.v180[g.far && g.cyc < GUN_CYC ? 'tap' : 'spray']++;
}
