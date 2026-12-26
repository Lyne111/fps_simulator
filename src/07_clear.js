// ======================= v15.0 先清点再下包 =======================
// 开打时定目标：整个点（full），或者只要前半（front）。目标区域确认没人了才下包。
// 判断只用本队知道的：图权格子图里还有多少可疑的地方、最近的报点、队友是不是还在和里面的人打。
// 例外：残局（任一方不超过两个人），或者时间只够下包。
// 可疑的格子不超过这个比例就算清完（实测：前半 40% 时判断对 99%，整个点 25% 时对 96%）
const CLR_OK = { front: 0.4, full: 0.25 }, CLR_STUCK = 8;
const siteTiles = (site, half) => (half === 'f' ? ['f'] : half === 'b' ? ['b'] : ['f', 'b']).flatMap(h => CZ[CZ_OF[SITES[site].zone + ':' + h]].tiles);
const halfAt = (x, y) => { const i = WIDX[(y | 0) * MW + (x | 0)], z = i < 0 ? -1 : TILE_CZ[i]; return z < 0 ? null : CZ[z].half; };
const inGoal = (site, goal, q) => { const i = WIDX[(q.y | 0) * MW + (q.x | 0)], z = i < 0 ? -1 : TILE_CZ[i]; return z >= 0 && CZ[z].site === site && (goal === 'full' || CZ[z].half === 'f'); };
const goalName = (br) => br.goal === 'front' ? `${br.site} 点前半` : `${br.site} 点`;

// 开打时定目标，返回写进日志的原因
function setGoal(br, team, ps) {
  const nD = alive(1 - team).length, tl = timeLeft(), k = contactsOf(team, 8).filter(c => !c.anon && inGoal(br.site, 'full', c));
  const back = k.length >= 2 && k.every(c => halfAt(c.x, c.y) === 'b');
  // v15.5 人多、时间够才去拿后点；不要后点就下后点看不见的包。这个点没有后点看不见的位置时，人数持平也去拿
  const why = ps.length < nD ? `人少（${ps.length}v${nD}）` : back ? '对面都缩在后半' : tl < attackNeed(br, team, ps) + 10 ? `只剩 ${Math.ceil(tl)} 秒` : ps.length === nD && !noBackSpot(br.site) ? `人数持平（${ps.length}v${nD}）` : '';
  br.goal = why ? 'front' : 'full'; br.clr = null;
  G.v15[why ? 'gFront' : 'gFull']++;
  return why;
}
// 不用清完就能下的情况
function clearSkip(br, team, c) {
  const nA = alive(team).length, nD = alive(1 - team).length;
  // 残局不用一格一格清，但知道点里有人就先打；两个人都在点里、又有他们看不到的下包点，可以抢下
  if (nA <= 2 || nD <= 2) {
    const S = SITES[br.site], hot = contactsOf(team, 2.5).some(q => inRect(q, S.rect)) || alive(team).some(p => p.lastEnemy && G.time - p.lastEnemy.t < 1.5 && inRect(p.lastEnemy, S.rect));
    if (!hot || (!canSeeAnyEnemy(c) && inRect(c, S.rect) && alive(team).filter(p => inRect(p, S.rect)).length >= Math.min(2, nA) && plantSpot(br, team, c))) return '残局';
  }
  return timeLeft() < runT(c, SITES[br.site].center) + RULES.plantTime + 8 ? '没时间清了' : '';
}
const clrFrac = (br, team, goal) => dirtOf(G.ctl.T[team].dirt, siteTiles(br.site, goal === 'front' ? 'f' : ''));
function siteClear(br, team, goal) {
  const inside = q => inGoal(br.site, goal, q);
  if (contactsOf(team, 3).some(inside)) return false;
  const ps = alive(team);
  if (ps.some(p => p.lastEnemy && G.time - p.lastEnemy.t < 1 && inside(p.lastEnemy) && byId(p.lastEnemy.id === undefined ? p.id : p.lastEnemy.id).alive)) return false;
  // 对面活着的人都对上了、都不在里面：不用一格一格看
  const acc = accountFor(team, null);
  if (acc.all && acc.oldest > G.time - 4 && !acc.pts.some(inside)) return true;
  return ps.some(p => inRect(p, SITES[br.site].rect)) && clrFrac(br, team, goal) <= CLR_OK[goal];
}
// 下包点按图权挑（07_spot.js）
const plantSpot = (br, team, c, any) => { const o = plantPick(br, team, c, any); return o && o.q; };
// 唯一下达下包任务的地方。spot 不给就自己挑；返回 false = 还不能下
function plantTask(br, team, c, spot) {
  if (fakeOn(br)) return true; // v15.3 正在假埋
  if (!spot && c.task && c.task.fireBk) return true; // v15.2 正在掩体后等火灭，灭了自己会去
  const skip = clearSkip(br, team, c);
  if (!skip && !siteClear(br, team, br.goal)) return false;
  const o = spot ? { q: spot.vis ? spot : plantAt(br.site, spot), side: '', clean: true } : plantPick(br, team, c, !!skip);
  if (!o) return false;
  const q = o.q;
  // v15.5 前半没有后点看不见的位置，人不比对面少、时间也够：先去拿后点（一回合一次）
  if (!skip && !spot && br.goal === 'front' && o.noHid && br.upR !== G.round && alive(team).length >= alive(1 - team).length && timeLeft() > attackNeed(br, team, alive(team)) + 14) {
    br.upR = G.round; br.goal = 'full'; br.clr = null; G.v15.goalUp++;
    voiceCall(team, '这里会被后点看到，先把后点拿下来');
    log(`${br.site} 点前半现在能用的位置都会被后点看到，时间还够 → 先拿后点再下`, 'call', team);
    if (!siteClear(br, team, 'full')) return false;
  }
  const lab = skip ? `去下包（${skip}）` : '去下包', mates = alive(team).filter(p => p !== c);
  br.ppStyle = o.side = o.side || outWhy(team, q, br.site, mates, mates.length + 1, alive(1 - team).length) || 'in';
  if (br.spR !== G.round) { br.spR = G.round; if (br.goal === 'front') G.v15[q.back <= BACK_OK ? 'bkHid' : 'bkSee']++; G.v15[spotExp(team, q, o.side) <= EXP_OK ? 'spClean' : 'spOpen']++; }
  if (!(br.clr && br.clr.said)) {
    (br.clr = br.clr || {}).said = true;
    if (skip) G.v15.skip++; else {
      G.v15[br.goal === 'front' ? 'okFront' : 'okFull']++;
      sayOnce(team, c, `${br.goal === 'front' ? '前面' : '点里'}没人了，我下包`, 'spike', 'clr', 8);
      log(`${goalName(br)} 确认没人 → ${c.name} 去下包${mates.length ? `：${plantWhy(br, team, c, o)}` : ''}`, 'call', team);
    }
  }
  setTask(c, { kind: 'plant', pos: P(q.x, q.y), aim: null, mode: 'run', label: lab });
  return true;
}
// 走到下包点、真要开始下的那一刻再确认一次；又有人了就先退到旁边等
function plantGate(p) {
  const br = G.brains[p.team];
  if (br.phase !== 'exec' || !br.goal) return true;
  if (p.gateT === G.round * 1e4 + Math.floor(G.time * 4)) return p.gateOk; // 每 0.25 秒看一次
  p.gateT = G.round * 1e4 + Math.floor(G.time * 4);
  p.gateOk = !!clearSkip(br, p.team, p) || siteClear(br, p.team, br.goal);
  if (!p.gateOk) { G.v15.gate++; carryWait(br, p.team, p); }
  return p.gateOk;
}
// 背包的人在入口附近、可疑的地方看不到的掩体后面等
function carryWait(br, team, c) {
  const S = SITES[br.site], E = S.entries[br.groups && br.groups.link.includes(c.id) ? 'link' : 'main'], dirt = G.ctl.T[team].dirt, foes = contactsOf(team, 5);
  const at = inRect(c, S.rect) || D(c, E.choke) < 6 ? c : E.choke;
  let best = null;
  for (const i of tilesNear(at, 7)) {
    const w = WALK[i];
    if (foes.some(f => losGrid(f.x, f.y, w.x, w.y)) || crowdScore(w.x | 0, w.y | 0) > 5) continue;
    let n = 0; for (const j of tilesFrom(w.x, w.y)) n += dirt[j];
    const sc = travelDist(c, w) + n * 0.12 - Math.min(coverScore(w.x | 0, w.y | 0), 2);
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  if (best) { c.clrT = G.time; setTask(c, goTask(best, S.center, `带包等队友清完${br.goal === 'front' ? '前半' : '点里'}`, 'run', { noCover: true, clr: 'carry' })); }
}

// 主动清点：两人一组，一个去看还没确认的角落，一个跟着补枪；再有人空着就架住回防的路口
function clearTick(br, team, ps, c, tl) {
  if (G.time - (br.clrT || -9) < 0.5) return;
  br.clrT = G.time;
  const S = SITES[br.site], in2 = p => p.alive && inRect(p, S.rect);
  if (!ps.some(p => p !== c && in2(p)) || (c && clearSkip(br, team, c))) return;
  const k = br.clr && br.clr.t0 ? br.clr : (br.clr = { ...(br.clr || {}), t0: G.time, best: 1, bestT: G.time });
  if (siteClear(br, team, br.goal)) return;
  const dirt = G.ctl.T[team].dirt, fr = clrFrac(br, team, br.goal);
  if (fr < k.best - 0.08) { k.best = fr; k.bestT = G.time; }
  // 整个点清不完，但前半没人、后半有人架着：改下前点
  if (br.goal === 'full' && G.time - k.bestT > CLR_STUCK && siteClear(br, team, 'front')) {
    const bt = CZ[CZ_OF[S.zone + ':b']].tiles, w = ps.find(p => p !== c && D(p, S.center) < 14 && bt.some(i => losGrid(p.x, p.y, WALK[i].x, WALK[i].y)));
    if (w) {
      br.goal = 'front'; G.v15.swFront++;
      voiceCall(team, `后面清不完，${vNames(team, [w])}架住，下前面`);
      log(`指挥 ${byId(G.igl[team]).name}：${br.site} 点后半 ${CLR_STUCK} 秒没清完，前半没人、${w.name} 架住后半 → 改下前点`, 'call', team);
      return;
    }
  }
  const free = ps.filter(p => p !== c && p.task && p.task.kind === 'go' && !p.task.drop && !p.task.fk && !p.task.lurk && !p.task.cmd && !p.task.bmUp && D(p, S.center) < 16 && !canSeeAnyEnemy(p) && G.time - p.lastShotT > 0.8
    && !(p.trade && G.time < p.trade.until) && G.time >= p.blindUntil && !stalled(p));
  const T = new Set(siteTiles(br.site, br.goal === 'front' ? 'f' : '').filter(i => dirt[i])), see = w => { let n = 0; for (const i of tilesFrom(w.x, w.y)) if (T.has(i)) n++; return n; };
  if (!T.size) return;
  // 正在清的人：到位后把准星依次压到还没看过的角落；这里看完了就换下一处
  for (const p of free) {
    const t = p.task;
    if (t.clr !== 'lead' || D(p, t.pos) > 1) continue;
    let q = null, bd = 1e9;
    for (const i of tilesFrom(p.x, p.y)) if (T.has(i)) { const w = WALK[i], d = Math.abs(adiff(p.aim, ang(p, w))) * 4 + D(p, w) * 0.1; if (d < bd) { bd = d; q = w; } }
    if (q) t.aim = P(q.x, q.y); else t.done = true;
  }
  const lead = free.find(p => p.task.clr === 'lead' && !p.task.done && G.time - p.task.t0 < 5);
  if (lead) return;
  const idle = free.filter(p => !p.task.cv); // v15.6 先用没在架枪的人
  const ready = (idle.length ? idle : free).filter(p => p.task.clr || D(p, p.task.pos) < 1.5 || in2(p));
  if (!ready.length) return;
  let best = null;
  for (let y = S.rect[1] - 3; y < S.rect[3] + 3; y += 1) for (let x = S.rect[0] - 3 + (y & 1); x < S.rect[2] + 3; x += 2) {
    const i = x >= 0 && y >= 0 && x < MW && y < MH ? WIDX[y * MW + x] : -1; if (i < 0) continue;
    const w = WALK[i], n = see(w); if (n < 3) continue;
    for (const p of ready) { const d = D(p, w); if (d > 14) continue; const sc = n - d * 1.5 - (isHurt(p) ? 8 : 0); if (!best || sc > best.sc) best = { p, w, n, sc }; }
  }
  if (!best) return;
  const near = q => { let m = null; for (const i of tilesFrom(q.x, q.y)) if (T.has(i) && (!m || D(WALK[i], q) < D(m, q))) m = WALK[i]; return m; };
  const go = (p, w, aim, label, kind) => setTask(p, goTask(w, aim, label, 'run', { noCover: true, clr: kind, t0: G.time }));
  go(best.p, best.w, near(best.w), `清点 · 看${br.goal === 'front' ? '前半' : halfAt(near(best.w).x, near(best.w).y) === 'b' ? '后半' : '前半'}`, 'lead');
  G.v15.clr++;
  const b = ready.filter(p => p !== best.p).sort((x, y) => D(x, best.w) - D(y, best.w))[0];
  if (b) {
    let s = null;
    for (const i of tilesNear(best.w, 5)) { const w = WALK[i]; if (D(w, best.w) < 1.8 || !losGrid(w.x, w.y, best.w.x, best.w.y)) continue; const sc = travelDist(b, w); if (!s || sc < s.sc) s = { x: w.x, y: w.y, sc }; }
    if (s) go(b, s, near(best.w), `清点 · 给 ${best.p.name} 补枪`, 'cover');
    const g = ready.filter(p => p !== best.p && p !== b && p.task.clr !== 'gate')[0], h = g && HOLDS[br.site].main.concat(HOLDS[br.site].link).length ? S.retake.slice().sort((x, y) => D(x, g) - D(y, g))[0] : null;
    if (h) {
      let q = null;
      for (const i of tilesNear(g, 8)) { const w = WALK[i]; if (!inRect(w, S.rect) || D(w, h) < 5 || !losGrid(w.x, w.y, h.x, h.y) || D(w, best.w) < 2 || (s && D(w, s) < 2)) continue; const sc = travelDist(g, w) - Math.min(coverScore(w.x | 0, w.y | 0), 2) * 1.5; if (!q || sc < q.sc) q = { x: w.x, y: w.y, sc }; }
      if (q) go(g, q, h, '架住回防路口', 'gate');
    }
  }
  if (!k.log) { k.log = true; log(`${best.p.name}${b ? `、${b.name}` : ''} 一起清 ${goalName(br)}，确认没人再下包`, 'call', team); }
}
