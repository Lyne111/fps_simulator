// ======================= v18.10 两个人一起拉 =======================
// 队友就在身边却一个人先拉出去，等于一个一个送。快要拉出墙角时先找一名队友：
//   第一个人贴着墙拉到刚好看得到那个枪位的地方，第二个人往外多拉一步，晚 0.1–0.2 秒露头，对方只能先瞄一个。
//   队友在两三步以内马上一起拉；稍远一点的，只有知道拐角后面有人才停在掩体后等他，最多等 1 秒。
// 守方只在回防、或两个人守同一个点时才用。第一个人倒了，第二个人走补枪那一套。
// p.pp = { r 回合, role near / far / come, m 搭档, q 那个枪位, at 拉到哪, go 几点出发, t1 什么时候作废 }
let PAIR_PULL = true;
const PP_NEAR = 3, PP_COME = 6, PP_WAIT = 1, PP_GAP = 0.13, PP_KEEP = 1.5, PP_SIDE = 1.2, PP_LOOK = 0.1, PP_IDLE = 0.15;
const ppOn = p => p.pp && p.pp.r === G.round && G.time < p.pp.t1 ? p.pp : null;
const ppGoing = p => { const o = ppOn(p); return o && o.role !== 'come' && G.time >= o.go ? o : null; }; // 已经拉出去了
function ppTeam(p) { // 守方只在近处用
  const a = G.brains[p.team].area;
  return p.team === G.atk || G.spike.state === 'planted' || !!a && a[p.id] !== undefined;
}
// 这名队友现在能不能陪着拉
function ppFree(m, p, q) {
  const t = m.task, now = G.time;
  if (!t || t.kind !== 'go' || ppOn(m) || isHurt(m) || isCarrier(m) || m.reloadUntil || m.dry || now < m.blindUntil || now < (m.postBlindUntil || 0) || now < m.throwUntil) return false;
  if (m.planting || m.defusing || m.saving || m.hunting || m.blastEsc || m.lurk || m.up || m.climb || m.jig || m.tuck || m.pick || stalled(m) || m.trade && now < m.trade.until) return false;
  if (t.perch || t.cv || t.fk || t.pre || t.drop || t.ct || t.stop || t.save || t.hunt || WEAPONS[m.weapon].type === 'sniper' || inMolly(m) || canSeeAnyEnemy(m)) return false;
  const other = o => Math.abs(adiff(ang(m, o), ang(m, q))) > 0.9; // 正看着别的方向的人走开，那边就漏了
  if (m.ready && other(m.ready)) return false;
  if (t.aim && D(m, t.pos) < 1 && (t.hold || p.team !== G.atk) && other(t.aim)) return false;
  return p.team === G.atk || G.spike.state === 'planted' || !!G.brains[p.team].area && G.brains[p.team].area[m.id] === G.brains[p.team].area[p.id];
}
// 第二个人站哪：三格内直接走得到、看得到那个枪位、和第一个人错开
function widePos(m, at, q) {
  const A = ang(q, at); let best = null, bd = 99;
  for (const r of [0.5, 1, 1.5, 2, 2.5, 3]) for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2, s = P(m.x + Math.cos(a) * r, m.y + Math.sin(a) * r);
    if (!walkP(s.x, s.y) || D(s, at) < PP_SIDE || D(s, at) > 4 || D(s, q) < 3) continue;
    const d = r + Math.max(0, D(s, q) - D(at, q)) * 0.1;
    if (d >= bd || Math.abs(adiff(A, ang(q, s))) * D(s, q) < 0.8 || !headOut(s, q) || !bodyFits(m, s) || inMolly(s) || smokeBlocks(s.x, s.y, q.x, q.y)) continue;
    bd = d; best = s;
  }
  return best;
}
function ppStart(p, m, i, q, at, s, news) {
  const now = G.time, v = RULES.runSpeed, tn = D(p, at) / v, tf = D(m, s) / v - PP_GAP;
  const go = now + (news ? 0.08 : 0), gn = go + Math.max(0, tf - tn), gf = go + Math.max(0, tn - tf); // 第二个人晚 PP_GAP 秒到位
  p.pp = { r: G.round, role: 'near', i, m: m.id, q, at, go: gn, t1: gn + PP_KEEP };
  m.pp = { r: G.round, role: 'far', m: p.id, q, at: s, go: gf, t1: gf + PP_KEEP };
  p.seg = { i, at, st: 'set', t: now, until: gn };
  m.jig = null; m.chase = null;
  G.v1810.pair++;
  G.pairs.push({ a: p, b: m, q, t: gn, sa: 0, sb: 0, k: p.roundKills + m.roundKills });
  if (now - (G.ppLog[p.team] || -99) > 6) { G.ppLog[p.team] = now; say(p.team, p, '一起拉', 'self'); log(`${p.name} 和 ${m.name} 一起拉 ${zoneName(q.x, q.y)}：${p.name} 贴墙，${m.name} 往外拉一步`, 'call', p.team); }
}
// preAim 里调用：快要拉出墙角了，要不要找人一起。返回 preAim 的结果 = 先停着等；空 = 照常
function pairAsk(p, q, i) {
  const now = G.time, w = p.ppW;
  if (!PAIR_PULL || G.phase !== 'live' || ppOn(p) && p.pp.role !== 'near' || p.pf) return null;
  if (ppOn(p)) { // 约好了，交给分段那一套按时间拉；拉到位没人就算拉完，下一个拐角再找人
    if (now < p.pp.go || D(p, p.pp.at) > 0.2 && p.pp.i === i) return null;
    p.pp = null;
  }
  if (w && w.i === i && w.r === G.round && w.done && now - w.t < 4) return null;
  if (w && w.i === i && w.nx > now) return w.hold ? { stop: true, aim: w.a, label: w.hold } : null;
  if (p.planting || isCarrier(p) || isHurt(p) || WEAPONS[p.weapon].type === 'sniper' || !ppTeam(p)) return null;
  const A = aheadOf(p, 1);
  if (!bodyOut(A, q) && !bodyOut(q, A)) return null; // 离墙边还远
  const W = p.ppW = w && w.i === i && w.r === G.round && now - w.t < 4 ? w : { i, r: G.round, t: now, done: false, hold: '', w0: 0 };
  W.nx = now + 0.1; W.hold = '';
  const at = pfAnchor(p, q), c0 = at && pfNews(p, q, at);
  if (!at || smokeBlocks(at.x, at.y, q.x, q.y) || pfClean(p, q)) { W.done = true; return null; }
  const L = alive(p.team).filter(m => m !== p && D(m, p) < PP_COME && (m.id === W.m && ppOn(m) && m.pp.m === p.id || ppFree(m, p, q))).sort((a, b) => D(a, p) - D(b, p));
  for (const m of L) {
    if (D(m, p) > PP_NEAR) break;
    // v18.11 不知道那里有没有人：谁都不用停下来等，才顺势一起拉
    const s = widePos(m, at, q), wt = s && !c0 ? (D(m, s) - D(p, at)) / RULES.runSpeed - PP_GAP : 0;
    if (s && wt < PP_IDLE && -wt < PP_IDLE * 2) { if (W.w0) G.v1810.waitOK++; W.done = true; ppStart(p, m, i, q, at, s, c0); return { stop: true, aim: ang(at, q), label: `和 ${m.name} 一起拉` }; }
  }
  // 身边没有：知道那里有人、又不赶时间，才等一等
  const rush = pushing(p) || p.task && p.task.entry || (p.team === G.atk ? G.spike.state !== 'planted' && timeLeft() < 20 : G.spike.state === 'planted' && spikeLeft() < 18) || bodyOut(q, p);
  const c = !rush && c0, m = c && L.find(m => (D(m, p) > PP_NEAR || m.id === W.m) && walkDist(m, p) < PP_COME && widePos(p, at, q)); // 这里拉不开两个人就不等
  if (!m || W.w0 && now - W.w0 > PP_WAIT) { W.done = true; for (const o of alive(p.team)) if (o.pp && o.pp.role === 'come' && o.pp.m === p.id) o.pp = null; return null; }
  if (!W.w0) { W.w0 = now; G.v1810.wait++; log(`${p.name} 知道 ${zoneName(q.x, q.y)} 有人 → 先停在掩体后，等 ${m.name} 到了一起拉`, 'call', p.team); }
  W.m = m.id; W.a = ang(at, q);
  m.pp = { r: G.round, role: 'come', m: p.id, q, at: P(p.x, p.y), go: now, t1: now + 0.3 };
  W.hold = `等 ${m.name} 一起拉`;
  return { stop: true, aim: W.a, label: W.hold };
}
// 没来得及约好、有人突然撞见敌人：一两步就能看到那个人的队友马上拉出来一起打，不等他倒下才去补
let PAIR_JOIN = true;
const PJ_R = 6, PJ_STEP = 2.5;
function joinTick() {
  if (!PAIR_JOIN || G.phase !== 'live') return;
  const now = G.time;
  for (const p of G.players) {
    if (!p.alive || !ppTeam(p)) continue;
    for (const e of alive(1 - p.team)) {
      const s = p.spot[e.id];
      if (!s || !s.vis || now < s.ready || now - (p.pjT[e.id] || -99) < 3) continue;
      p.pjT[e.id] = now;
      if (alive(p.team).some(m => m !== p && m.spot[e.id] && m.spot[e.id].vis)) continue; // 已经有人一起看着
      const L = alive(p.team).filter(m => m !== p && D(m, p) < PJ_R && ppFree(m, p, e)).sort((a, b) => D(a, p) - D(b, p));
      for (const m of L) {
        const at = tradeSpot(m, e, p);
        if (!at || D(m, at) > PJ_STEP) continue;
        const go = now + 0.08 + 0.12 * (1 - m.st.team / 100);
        m.pp = { r: G.round, role: 'join', m: p.id, e: e.id, q: P(e.x, e.y), at, go, t1: go + 1 };
        m.jig = null; m.chase = null; G.v1810.join++;
        G.pairs.push({ a: p, b: m, q: m.pp.q, t: now, sa: now, sb: 0, k: p.roundKills + m.roundKills, j: e });
        break;
      }
    }
  }
}
// 第二个人每帧：返回 { move, aim, say }，空 = 不归这里管
function pairMove(p) {
  const o = ppOn(p), now = G.time;
  if (!o || o.role === 'near') return null;
  const m = byId(o.m);
  if (!m.alive || o.e !== undefined && !byId(o.e).alive) { p.pp = null; return null; }
  if (o.role === 'come') return { move: D(p, m) > 1.3 ? m : null, aim: null, say: `过去和 ${m.name} 一起拉` };
  const a = ang(o.at, o.q);
  if (now < o.go) return { move: null, aim: a, say: `和 ${m.name} 一起拉` };
  if (!o.arm) { o.arm = true; const r = armPf(p, o.q, true, o.at); o.a = r.a; }
  const d = D(p, o.at);
  if (d < 0.06 && !o.in) o.in = now;
  if (o.in && now - o.in > PP_LOOK) { p.pp = null; return null; } // 那里没人：马上接着走，不和第一个人散开
  if (d >= 0.06) p.swingT = now;
  return { move: d < 0.06 ? null : o.at, aim: o.a === undefined ? a : o.a, say: `和 ${m.name} 一起拉` };
}
// 拉到一半看见肩膀：不停，拉到位
function pairPull(p, e) { const o = ppGoing(p); return o && o.at && G.time - o.go < 0.9 && !headOut(p, e) && D(p, o.at) > 0.06 ? o.at : null; }
// 只统计：两个人露头差多久、赢没赢、倒了几个
function pairStat() {
  for (let i = G.pairs.length - 1; i >= 0; i--) {
    const o = G.pairs[i], V = G.v1810;
    for (const [p, k] of [[o.a, 'sa'], [o.b, 'sb']]) if (!o[k] && p.alive && G.players.some(e => e.alive && e.team !== p.team && p.spot[e.id] && p.spot[e.id].vis)) o[k] = G.time;
    const dead = !o.a.alive + !o.b.alive, k = o.a.roundKills + o.b.roundKills - o.k;
    if (G.time - o.t < 3 && dead < 2 && G.phase === 'live') continue;
    G.pairs.splice(i, 1);
    if (o.j) { if (o.sb) { V.jn++; V.jg += o.sb - o.t; } if (!o.j.alive) V.jw++; if (dead) V.jd++; continue; }
    if (!o.sa && !o.sb) { V.none++; continue; }
    V.met++; V.dead[dead]++; if (k > 0) V.win++;
    if (o.sa && o.sb) { V.gap[0]++; V.gap[1] += Math.abs(o.sa - o.sb); }
  }
}
