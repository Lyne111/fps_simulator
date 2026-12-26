// ======================= v16.0 争抢必争区、守方退到隔墙后面 =======================
// 两件事都只在地图写了数据时才有：必争区 MAP.contest，隔墙前点 MAP.front + 缺口 MAP.gaps。
//
// 争抢（contestTick）：开局按战术、经济、道具、前几回合争赢还是争输，决定派不派两个人去争一块地方。
//   状态 br.ct.st：go 跑过去 → set 到位对峙 → won 没人了，留下听动静 → done（ct.res = won / lost / skip）。
//   放弃的条件都写在 ctQuit：倒了一个没补回来、来的人比我们多、残血、守的点要人、待太久。
//   争赢的好处只有听到、看到更多，不直接影响任何战术能不能打。
// 退后点（fallTick）：前点来的人补不过来、或者身边的人倒了 → 趁没被看到退到隔墙后面，架住能打回前点的缺口。
//   那个口被烟封住就换一个口；前点安静了回前点，队友集合夺点时一起打回去。
const CT_GO = 15, CT_HOLD = 28;     // 最多跑这么久 / 守方争到以后最多留这么久
const FALL_QUIET = 8;               // 前点安静这么久才回去
const ctSide = team => team === G.atk ? 'atk' : 'def';
const ctOn = br => br.ct && br.ct.st !== 'done' ? br.ct : null;
const ctMine = (br, ct = br.ct) => ct.ids.map(byId).filter(p => p.alive && p.task && p.task.ct === ct.n);
const inZone = (q, r, m = 0) => q.x >= r[0] - m && q.x < r[2] + m && q.y >= r[1] - m && q.y < r[3] + m;
const ctFoes = (team, Z, age) => contactsOf(team, age).filter(c => inZone(c, Z.r, 2));
const okHurt = p => !isHurt(p);

// ---- 去不去争：返回 0–1 的意愿 ----
function ctWant(br, team, Z, two) {
  const m = G.mem[team].ct[Z.k], aggr = two.reduce((s, p) => s + p.st.aggr, 0) / 200;
  const util = two.reduce((s, p) => s + (p.util.flash ? 1 : 0) + (p.util.recon ? 1 : 0), 0);
  let v = (team === G.atk ? 0.35 : 0.2) + (aggr - 0.6) * 0.8 + Math.min(util, 2) * 0.12 + (m.w - m.l) * 0.12;
  if (br.econ === 'eco') v -= 0.45; else if (br.econ === 'pistol') v -= 0.05; else if (br.econ === 'full') v += 0.1;
  if (team !== G.atk) v += (G.mem[team].slow - 0.4) * 0.5; // 对手爱慢慢控图，才值得出去跟他抢
  return util ? clamp(v, 0, 0.8) : 0; // 两个人都没有闪光和侦察就不去
}
function ctPair(br, team, Z) {
  const ps = alive(team), S = Z[ctSide(team)];
  const near = (L, n) => L.sort((a, b) => travelDist(a, S[0]) - travelDist(b, S[0])).slice(0, n);
  if (team === G.atk) {
    if (br.plan === 'default') { // 原来就去那边的人，加上最近的一个
      const L = ps.filter(p => !isCarrier(p) && p.ctrlZone), a = L.find(p => p.ctrlZone === (Z.ctrl || Z.k));
      const b = a && near(L.filter(p => p !== a), 1)[0];
      return b ? [a, b] : null;
    }
    // 分推要走中路或小道、集结要走大道：本来就经过的人先把那里拿下来
    const g = !br.groups ? null : br.plan === 'split' && (Z.k === 'mid' || Z.k === br.site + 'link') ? br.groups.link : ['split', 'exec'].includes(br.plan) && Z.k === br.site + 'main' ? br.groups.main : null;
    const L = g ? near(g.map(byId).filter(p => p.alive && !isCarrier(p)), 2) : [];
    return L.length === 2 ? L : null;
  }
  const at = k => ps.filter(p => br.area[p.id] === k), free = L => L.filter(p => p.role !== 'awp' && p.role !== 'sent');
  if (Z.k === 'mid' && MID_UP) return null; // v16.3 中路过不去，只在矮墙上看
  if (Z.k === 'mid') { // 中路的人加一个包点里的人，包点至少还留一个
    const m = at('mid')[0], L = ['A', 'B'].flatMap(k => at(k).length >= 2 ? free(at(k)) : []);
    const b = m && near(L, 1)[0];
    return b ? [m, b] : null;
  }
  if (br.fm && br.fm.r === G.round) return null; // v16.5 按阵型站的回合不抽人去争
  const L = at(Z.k[0]); // 大道、侧廊：这个点有 3 个人才抽得出两个
  return L.length >= 3 && free(L).length >= 2 ? near(free(L), 2) : null;
}
function ctInit(br, team) {
  br.ct = null; br.ctIn = G.round;
  if (!MAP.contest || alive(team).length < 4) return;
  const L = MAP.contest.map(Z => ({ Z, two: ctPair(br, team, Z) })).filter(o => o.two && o.two.every(okHurt)).map(o => ({ ...o, w: ctWant(br, team, o.Z, o.two) })).filter(o => o.w > 0);
  if (!L.length) return;
  const o = wpick(L.map(v => ({ v, w: v.w })));
  if (rng() >= o.w) return;
  const { Z, two } = o, side = ctSide(team), n = `${G.round}${side}`;
  // 离哪个落脚位近就去哪个
  const S = Z[side], sw = travelDist(two[0], S[0]) + travelDist(two[1], S[1]) > travelDist(two[0], S[1]) + travelDist(two[1], S[0]);
  br.ct = { Z, n, side, ids: two.map(p => p.id), st: 'go', t0: G.time, back: two.map(p => p.task && p.task.kind === 'go' ? { ...p.task } : null), util: false, quiet: 0 };
  two.forEach((p, i) => {
    const s = S[sw ? 1 - i : i];
    p.order = null;
    setTask(p, goTask(s, s.aim, `争${Z.n}`, 'run', { ct: n, noCover: true }));
  });
  if (side === 'def') br.fwd = null; // 两个人一起争，就不再单独派人前顶
  G.v16.ct[side]++; G.rinfo.ct = G.rinfo.ct || {}; G.rinfo.ct[side] = Z.k;
  voiceCall(team, `${vNames(team, two)}去抢${Z.n}`);
  log(`${side === 'atk' ? '进攻方' : '防守方'}要争 ${Z.n}：${two.map(p => p.name).join('、')} 一起去`, 'call', team);
}

// ---- 什么时候不争了 ----
function ctQuit(br, team, ct, M) {
  const foes = ctFoes(team, ct.Z, 3).length;
  if (!M.length) return '人都没了';
  if (M.length < ct.ids.length && foes >= M.length) return ct.ids.every(i => byId(i).alive) ? '搭档被叫走了' : '倒了一个，补不回来';
  if (foes > M.length) return `来了至少 ${foes} 人`;
  if (foes && M.some(isHurt)) return '有人残血';
  if (ct.side === 'def') {
    if (['A', 'B'].some(s => attackSure(callThreat(team, s)) && !ct.Z.k.startsWith(s))) return '包点那边要人';
    if (alive(team).length < alive(1 - team).length) return '人数落后';
    if (ct.st === 'won' && G.time - ct.wonT > CT_HOLD) return '待得够久了';
  }
  if (ct.st === 'go' && G.time - ct.t0 > CT_GO) return '过不去';
  return '';
}
function ctEnd(br, team, ct, why, res) {
  ct.st = 'done'; ct.res = ct.res || res;
  for (const p of ctMine(br, ct)) {
    const o = ct.back[ct.ids.indexOf(p.id)];
    delete p.task.ct;
    if (team === G.atk && br.phase !== 'control') { // 集合、开打有自己的安排：回到原来要去的地方
      if (o && br.phase === 'gather') setTask(p, goTask(o.pos, o.aim, o.label, 'auto', { quiet: true }));
      continue;
    }
    if (o) setTask(p, goTask(o.pos, o.aim, `不争了，退回 ${zoneName(o.pos.x, o.pos.y)}`, 'run', { ent: o.ent, mid: o.mid, lane: o.lane, peek: o.peek, jiggle: o.jiggle, watchE: o.watchE, cross: o.cross }));
  }
  if (!why) return;
  G.v16.ctQ[why.replace(/\d+/g, 'n')] = (G.v16.ctQ[why.replace(/\d+/g, 'n')] || 0) + 1;
  const M = ct.ids.map(byId).filter(p => p.alive);
  if (M.length) { voiceCall(team, `${ct.Z.n}${ct.res === 'won' ? '先放了' : '不争了'}，退`); log(`${ct.Z.n}：${why} → ${M.map(p => p.name).join('、')} ${ct.res === 'won' ? '撤回来' : '不争了，退回来'}`, 'call', team); }
}
function contestTick(team) {
  const br = G.brains[team];
  if (!MAP.contest || G.phase !== 'live' || !br) return;
  if (br.ctIn !== G.round) ctInit(br, team);
  const ct = ctOn(br);
  if (!ct) return;
  const M = ctMine(br, ct), Z = ct.Z;
  // 被更重要的决定接手了：安静地结束
  if (G.spike.state !== 'carried' || br.saving || br.retake || cmdOf(br) || (team === G.atk && !['control', 'gather', 'fake'].includes(br.phase))) return ctEnd(br, team, ct, '', 'skip');
  if (!M.length && ct.ids.some(i => byId(i).alive)) return ctEnd(br, team, ct, '', 'skip');
  const why = ctQuit(br, team, ct, M);
  if (why && !M.some(p => canSeeAnyEnemy(p) || G.time - p.lastShotT < 1)) return ctEnd(br, team, ct, why, 'lost'); // 正在打的先打完
  const foes = ctFoes(team, Z, 3), at = p => D(p, p.task.pos) < 1.5;
  // 道具：知道人在哪才闪；不知道就用侦察看一眼
  if (!ct.util && M.some(p => D(p, p.task.pos) < 8)) {
    const f = foes.length && M.find(p => p.util.flash > 0 && !p.utilReq.length && !canSeeAnyEnemy(p)), q = f && flashSpot(f, foes, f);
    const r = !foes.length && M.find(p => p.util.recon > 0 && !p.utilReq.length);
    if (q) { ct.util = true; reqUtil(f, 'flash', q, G.time); G.v16.ctU++; log(`${f.name} 听到 ${Z.n} 有人，先闪再上`, 'call', team); }
    else if (r) { ct.util = true; reqUtil(r, 'recon', M[0].task.aim, G.time); G.v16.ctU++; log(`${r.name} 侦察 ${Z.n}，看有没有人来争`, 'call', team); }
  }
  if (foes.length) { ct.quiet = G.time; ct.met = true; }
  if (ct.st === 'go' && M.every(at)) { ct.st = 'set'; ct.quiet = Math.max(ct.quiet, G.time); }
  // 到位以后好一阵没动静，但还有看不到的死角：一个人去看一眼，另一个架着（最多两次）
  if (ct.st === 'set' && G.time - ct.quiet > 2 && M.length > 1 && M.every(at) && (ct.look || 0) < 2 && !ctClear(team, Z)) {
    const s = ctCorner(team, Z, M);
    ct.look = (ct.look || 0) + 1;
    if (s) {
      G.v16.ctLook++;
      setTask(s.p, goTask(s.q, s.aim, `看一眼${Z.n}的死角`, 'walk', { ct: ct.n, noCover: true }));
      say(team, s.p, `我看一眼死角，帮我架着`, 'self');
      log(`${s.p.name} 去看 ${Z.n} 的死角，${M.find(p => p !== s.p).name} 架着`, 'call', team);
    }
  }
  // 到位以后这里看清了、3 秒没有敌人的消息：拿下了
  if (ct.st === 'set' && G.time - ct.quiet > 3 && !M.some(canSeeAnyEnemy) && ctClear(team, Z)) {
    ct.st = 'won'; ct.res = 'won'; ct.wonT = G.time; G.v16.ctW[ct.side]++; if (ct.met) G.v16.ctMet++;
    const h = M.filter(p => !isHurt(p)).sort((a, b) => b.st.sense - a.st.sense)[0], s = Z.hear && Z.hear[ct.side];
    if (h && s && M.length > 1) setTask(h, goTask(s, s.aim, `在${Z.n}听动静`, 'walk', { ct: ct.n, quiet: true, quietR: 99 }));
    for (const p of M) if (p !== h) { // 看完死角的人回到落脚位
      const o = Z[ct.side].filter(q => M.every(m => m === p || D(m.task.pos, q) > 2)).sort((a, b) => D(a, p) - D(b, p))[0];
      if (o && D(p.task.pos, o) > 1) setTask(p, goTask(o, o.aim, `守住${Z.n}`, 'walk', { ct: ct.n, noCover: true })); else p.task.label = `守住${Z.n}`;
    }
    voiceCall(team, `${Z.n}是我们的，听着两边`);
    log(`${ct.side === 'atk' ? '进攻方' : '防守方'}拿下 ${Z.n}${ct.met ? '（打赢了来争的人）' : '（没人来争）'} → 留下听动静`, 'call', team);
  }
  // 拿下以后听到的消息
  if (ct.st === 'won' && !ct.info) { const c = contactsOf(team, 1.5).find(c => c.t > ct.wonT && !inZone(c, Z.r, 2) && M.some(p => D(p, c) < 17)); if (c) { ct.info = true; G.v16.ctInfo++; } }
}
// 死角：走最少的路、能看到最多还没看清的格子的位置
function ctCorner(team, Z, M) {
  ctClear(team, Z);
  const d = G.ctl.T[team].dirt, bad = Z.tiles.filter(i => d[i]).map(i => WALK[i]);
  let best = null;
  if (bad.length) for (const i of Z.tiles) {
    const w = WALK[i], n = bad.filter(b => losGrid(w.x, w.y, b.x, b.y)).length;
    if (n < bad.length * 0.5) continue;
    for (const p of M) { if (isHurt(p)) continue; const v = n / bad.length * 6 - D(p, w); if (!best || v > best.v) best = { p, w, v }; }
  }
  if (!best) return null;
  const c = bad.filter(b => losGrid(best.w.x, best.w.y, b.x, b.y)).sort((a, b) => D(a, best.w) - D(b, best.w))[0];
  return { p: best.p, q: P(best.w.x, best.w.y), aim: P(c.x, c.y) };
}
function ctClear(team, Z) {
  if (!G.ctl) return false;
  const d = G.ctl.T[team].dirt, L = Z.tiles || (Z.tiles = WALK.map((w, i) => inZone(w, Z.r) ? i : -1).filter(i => i >= 0));
  return dirtOf(d, L) <= 0.12;
}
// 回合结束：记住争赢还是争输，后面几回合慢慢淡忘
function contestEnd(win) {
  if (G.rinfo.fb) { G.v16.fbR[0]++; if (win !== G.atk) G.v16.fbR[1]++; }
  if (!MAP.contest) return;
  for (const team of [0, 1]) {
    const m = G.mem[team].ct, ct = G.brains[team].ct;
    for (const k in m) { m[k].w *= 0.7; m[k].l *= 0.7; }
    if (!ct || !ct.res || ct.res === 'skip') continue;
    m[ct.Z.k][ct.res === 'won' ? 'w' : 'l']++;
    const r = G.v16.ctR[ct.side + (ct.res === 'won' ? 'W' : 'L')]; r[0]++; if (win === team) r[1]++;
  }
}

// ---------------- 守方退到隔墙后面 ----------------
// 每个缺口后面能架回前点的位置：在后半、有掩体、只透过这个口看过去
let GAP_HOLDS = null;
function gapHolds(site) {
  if (!GAP_HOLDS) GAP_HOLDS = {};
  if (GAP_HOLDS[site]) return GAP_HOLDS[site];
  const S = SITES[site], T = WALK.filter(w => inRect(w, S.rect)), F = T.filter(w => halfAt(w.x, w.y) === 'f'), out = [];
  for (const g of MAP.gaps[site]) {
    const L = [];
    for (const b of T) {
      const d = D(b, g.at);
      if (halfAt(b.x, b.y) !== 'b' || d < 2 || d > 11 || MAP.gaps[site].some(o => inRect(b, o.r)) || coverScore(b.x | 0, b.y | 0) < 1) continue;
      // 视线穿过这个口的前点格子
      const see = F.filter(f => losGrid(b.x, b.y, f.x, f.y) && segDist(g.at.x, g.at.y, b.x, b.y, f.x, f.y) < 1.6);
      if (see.length < 8) continue;
      const c = P(see.reduce((s, q) => s + q.x, 0) / see.length, see.reduce((s, q) => s + q.y, 0) / see.length), aim = see.slice().sort((p, q) => D(p, c) - D(q, c))[0];
      L.push({ x: b.x, y: b.y, aim: P(aim.x, aim.y), g, n: see.length / F.length, v: Math.min(see.length / F.length, 0.35) * 3 + coverScore(b.x | 0, b.y | 0) * 0.15 });
    }
    L.sort((p, q) => q.v - p.v);
    for (const h of L) if (out.filter(o => o.g === g).length < 4 && out.every(o => D(o, h) > 1.5)) out.push(h);
  }
  return (GAP_HOLDS[site] = out);
}
const gapSmoked = (team, h) => G.smokes.some(s => s.team !== team && (s.on || G.time - s.t0 < 1.5) && segDist(s.x, s.y, h.x, h.y, h.aim.x, h.aim.y) < s.r * 0.9);
// smoked：口都被烟封住时也算，站在烟后面守着，烟散了正好架住
function gapSpot(p, site, foes, smoked = false) {
  return gapHolds(site).filter(h => freeSpot(p, h) && gapSmoked(p.team, h) === smoked && !smokeCovers(h, p.team) && travelDist(p, h) < 18 && pathHidden(p, h, foes))
    .sort((a, b) => travelDist(p, a) - a.v * 4 - travelDist(p, b) + b.v * 4)[0] || null;
}
const inFrontOf = (p, site) => inRect(p, SITES[site].rect) && halfAt(p.x, p.y) === 'f';
function fallTick(br, team, ps) {
  if (!MAP.front || !MAP.gaps || G.spike.state === 'planted' || br.retake || br.saving || G.time - (br.fallT || -9) < 0.25) return;
  br.fallT = G.time;
  for (const p of ps) {
    const site = br.area[p.id], t = p.task;
    if (site !== 'A' && site !== 'B') continue;
    const S = SITES[site];
    if (t && t.fb) { backTick(br, team, ps, p, site); continue; }
    if (!t || t.kind !== 'go' || t.cmd || t.num || t.ct || t.goT != null || !postureFree(p) || stalled(p) || p.lurk || G.time < p.blindUntil || G.time - (p.fbT || -99) < 10 || !inFrontOf(p, site)) continue;
    if (br.push && !br.push.done && br.push.site === site && br.push.ids.includes(p.id)) continue;
    const foes = contactsFor(p, 3), near = foes.filter(c => inFrontOf(c, site) || D(c, S.entries.main.choke) < 8 || D(c, S.entries.link.choke) < 5).length;
    const M = matesOf(p).filter(q => inFrontOf(q, site) && !q.saving), died = G.kills.some(k => k.vt === team && G.time - k.t < 4 && inFrontOf(byId(k.v), site));
    const why = near >= M.length + 2 ? `至少来了 ${near} 人，前点守不住` : died && near >= M.length + 1 ? '前点的队友倒了，补不回来' : '';
    if (!why || (p.burn && G.time - p.burn.t < 1.5)) continue; // 刚被看到时转身就是背身送
    p.fbT = G.time;
    const h0 = gapSpot(p, site, foes), h = h0 || gapSpot(p, site, foes, true);
    if (!h) { G.v16.fbNo++; continue; }
    if (!h0) G.v162.fbSm = (G.v162.fbSm || 0) + 1; // v16.2
    G.v16.fb++; G.rinfo.fb = true;
    p.order = null;
    setTask(p, goTask(h, h.aim, `退到隔墙后 · ${h0 ? '架' : '守烟后的'}${h.g.name}`, 'run', { fb: { site, g: h.g.k, t: G.time, quiet: G.time }, ent: 'main', hold: true, noCover: true }));
    sayOnce(team, p, `${site}前点守不住，我退后点`, 'self', 'fall' + site, 6);
    log(`${p.name} 在 ${site} 前点：${why} → 趁没被看到退到隔墙后面，${h0 ? `架${h.g.name}` : `${h.g.name}被烟封着，守在烟后面，等烟散`}`, 'call', team);
  }
}
// 已经退到后面的人：换口、回前点、和队友一起打回去
function backTick(br, team, ps, p, site) {
  const f = p.task.fb, S = SITES[site], foes = contactsFor(p, 4);
  if (f.site !== site) { delete p.task.fb; return; }
  if (foes.some(c => inRect(c, S.rect) || D(c, S.entries.main.choke) < 10 || D(c, S.entries.link.choke) < 6)) f.quiet = G.time;
  if (canSeeAnyEnemy(p) || G.time < p.blindUntil || p.lurk) return;
  const pu = br.push;
  if (pu && pu.site === site && pu.done && pu.q && pu.q.length && G.time - pu.q[0].at < 1.5 && !f.join) { // 回防的人开始进点了
    f.join = true;
    const h = HOLDS[site].main.concat(HOLDS[site].link).filter(h => halfAt(h.x, h.y) === 'f' && freeSpot(p, h)).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
    if (h && !isHurt(p)) { G.v16.fbJoin++; setTask(p, goTask(h, h.aim, `和队友一起夺回 ${site} 前点`, 'run', { goT: G.time })); log(`${p.name} 从隔墙后面出来，和回防的人一起夺回 ${site} 前点`, 'call', team); return; }
  }
  if (G.time - f.quiet > FALL_QUIET) {
    delete p.task.fb; p.laneT = G.time; G.v16.fbRet++;
    const used = ps.filter(q => q !== p && q.task && q.task.pos).map(q => q.task.pos), alone = !matesOf(p).some(q => br.area[q.id] === site);
    if (alone) soloHold(p, site, used, false);
    else { const { h, kind } = chooseHold(p, site, 'main', used, null, false); setTask(p, goTask(h, h.aim, holdLabel(kind, site, 'main'), 'auto', { ent: 'main' })); }
    log(`${p.name}：${site} 前点安静了 → 回去架 ${S.entries.main.name}`, 'call', team);
    return;
  }
  // 架的口被烟封了：换一个口，不在烟后面干等
  if (G.time - (f.sw || -9) > 3 && D(p, p.task.pos) < 1.5 && gapSmoked(team, { ...p.task.pos, aim: p.task.aim })) {
    f.sw = G.time;
    const h = gapSpot(p, site, foes);
    if (!h) return;
    const was = MAP.gaps[site].find(g => g.k === f.g).name; f.g = h.g.k; G.v16.fbSw++;
    setTask(p, goTask(h, h.aim, `换口 · 架${h.g.name}`, 'run', { fb: f, ent: 'main', hold: true, noCover: true }));
    log(`${p.name}：${was}被烟封住 → 换去架${h.g.name}`, 'call', team);
  }
}
