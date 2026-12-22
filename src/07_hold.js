// ======================= v12 架枪：预瞄位 / 非预瞄位、周旋、两人守点 =======================
// 预瞄位：贴掩体，对方会预瞄；第一枪没打中也能缩回去。
// 非预瞄位：身边没掩体，对方准星一般不在那里，第一枪更容易赢；但马枪了没处躲，也容易被瞬间补枪。
// 周旋：架枪暴露了位置、双方失去视线后，不再原地拉出去（对方已经架住那里），换到对方准星以外的下一个枪位。
// 两人守点：只从一个入口来 → 交叉枪线；夹击 → 推人少的一边 / 两边都打不过就退后点保活 / 各架一个入口且不漏给另一边。
const OFF_ON = true, ZX_ON = true, PAIR_ON = true; // 测试时可以单独关掉对比

// ---- 什么时候站非预瞄位（看局面 + 性格） ----
function entryCount(team, site, ent) {
  const ch = SITES[site].entries[ent].choke, oc = SITES[site].entries[ent === 'main' ? 'link' : 'main'].choke;
  return contactsOf(team, 10).filter(c => D(c, ch) < 14 && D(c, ch) <= D(c, oc)).length;
}
function offChance(p, site, ent, lastLine) {
  if (!OFF_ON) return 0;
  const br = G.brains[p.team];
  if (br.rush && br.rush.site === site) return 0;
  const n = ent === 'both' ? entryCount(p.team, site, 'main') + entryCount(p.team, site, 'link') : entryCount(p.team, site, ent);
  if (n >= 3) return 0;
  if (G.fx.some(f => f.k === 'flash' && f.vis[p.team] && G.time - f.t < 2 && inRect(f, SITES[site].rect))) return 0;
  let pr = p.st.aggr / 100 * 0.45;
  if (lastLine || (n >= 1 && n <= 2)) pr *= 1.6;
  return pr;
}
const holdLabel = (kind, site, ent) => `${kind === 'off' ? '非预瞄位架' : '预瞄位架'} ${ent === 'both' ? site + ' 点两个入口' : SITES[site].entries[ent].name}`;
const isBurnedSpot = (team, h) => (G.burned[team] || []).some(b => G.time - b.t < 25 && D(b, h) < 2);
// 选一个架枪位：first 不为空时和他拉开交叉角度
function chooseHold(p, site, ent, used, first, lastLine, prefer, pool) {
  const E = SITES[site].entries[ent], H = HOLDS[site];
  const occupied = used.concat(matesOf(p).flatMap(reserved));
  const free = h => !isBurnedSpot(p.team, h) && occupied.every(u => D(u, h) > 2.5);
  const off = pool ? [] : H.off[ent].filter(free);
  const useOff = off.length && rng() < offChance(p, site, ent, lastLine);
  const list = (pool || (useOff ? off : H[ent])).filter(free);
  if (!list.length) return null;
  const direct = prefer || (p.util.molly && (h => [E.choke, E.defSmoke].some(q => mollyRoute(h, q)?.mode === 'direct')));
  const score = h => (coverScore(h.x | 0, h.y | 0) > 0 ? 5 : 0) + halfToward(h, E.choke) * 0.2 +
    (direct && direct(h) ? 1 : 0) + (first && D(first, h) >= 4 && Math.abs(adiff(ang(E.choke, first), ang(E.choke, h))) >= 1.05 ? 2 : 0);
  const h = list.map(h => ({ h, s: score(h) })).sort((a,b) => b.s - a.s)[0].h;
  used.push(h);
  return { h, kind: useOff ? 'off' : 'pre' };
}
// ---- 周旋 ----
function holderOf(p) { return p.alive && p.task && p.task.hold && D(p, p.task.pos) < 1.5; }
function burnTrack(p) {
  if (!holderOf(p) && !p.burn) return;
  let seenBy = null;
  for (const [id, sp] of Object.entries(p.spot)) if (sp.vis && byId(+id).alive) {
    seenBy = { id: +id, x: sp.x, y: sp.y }; break;
  }
  if (!seenBy && G.time - p.lastHitT < 0.3 && p.lastHitBy != null)
    seenBy = knownBy(G.intel[p.team].c.get(p.lastHitBy), p);
  if (!seenBy && G.time - p.lastShotT < 0.3)
    seenBy = contactsFor(p, 0.5).find(c => c.by === p.id && c.id === p.tgtId);
  if (seenBy && holderOf(p)) {
    if (!p.burn || p.burn.by !== seenBy.id || D(p.burn.at, p) > 2) p.burn = { at: P(p.x, p.y), by: seenBy.id, ex: P(seenBy.x, seenBy.y), t: G.time, clear: 0, lost: false };
    else { p.burn.ex = P(seenBy.x, seenBy.y); p.burn.clear = 0; }
  }
  if (p.burn && !byId(p.burn.by).alive) p.burn = null;
}
function zxMustStay(p, b) {
  const team = p.team;
  if (G.players.some(m => m.alive && m.team === team && m !== p && m.trade && G.time < m.trade.until && m.trade.id === b.by)) return '队友在补';
  if (team === G.atk) return G.spike.state === 'planted' && tapReport(team, p) ? '有人在拆' : '';
  if (plantReport(team, p)) return '对方在下包';
  return '';
}
function nextHoldSpot(p, b) {
  const team = p.team, br = G.brains[team];
  let site, obj, cands;
  if (team === G.atk) {
    if (G.spike.state !== 'planted') return null;
    site = G.spike.site; obj = G.spike; cands = (br.post || []).filter(q => coverScore(q.x | 0, q.y | 0) >= 1).map(q => ({ x: q.x, y: q.y, kind: 'pre' }));
  } else {
    site = br.area[p.id];
    if (site === 'mid') { obj = MID.choke; cands = HOLDS.mid; }
    else if (site === 'A' || site === 'B') { const H = HOLDS[site]; obj = SITES[site].center; cands = [...H.main, ...H.link, ...H.off.main, ...H.off.link, ...H.both.deep]; }
    else return null;
  }
  const known = contactsOf(team, 3).find(c => c.id === b.by);
  const e = known ? P(known.x, known.y) : b.ex;
  const mates = G.players.filter(m => m.alive && m.team === team && m !== p).flatMap(reserved);
  const ok = cands.filter(c => walkP(c.x, c.y) && D(c, p) > 2.5 && D(c, b.at) > 2.5 && !isBurnedSpot(team, c) && mates.every(u => D(u, c) > 2)
    && losGrid(c.x, c.y, obj.x, obj.y) && (!losGrid(c.x, c.y, e.x, e.y) || Math.abs(adiff(ang(e, c), ang(e, b.at))) >= 0.6));
  const sc = c => Math.min(D(c, e), 20) * 0.12 + Math.min(coverScore(c.x | 0, c.y | 0), 3) * 0.35 - travelDist(p, c) * 0.1 + (c.kind === 'off' ? 0 : 0.2);
  ok.sort((a, b2) => sc(b2) - sc(a));
  const foes = contactsOf(team, 4);
  for (const c of ok.slice(0, 5)) {
    const path = findPath(p, c);
    if (!path) continue;
    let safe = true;
    for (let i = 0; i < path.length && safe; i += 2) for (const f of foes) if (D(f, path[i]) < 30 && losGrid(f.x, f.y, path[i].x, path[i].y)) { safe = false; break; }
    if (safe) return { c, e, site };
  }
  return null;
}
function holdTick(team) {
  for (const p of G.players) if (p.alive && p.team === team) burnTrack(p);
  if (G.time - (G.holdT[team] || -9) < 0.25) return;
  G.holdT[team] = G.time;
  for (const p of G.players) {
    if (!p.alive || p.team !== team || !p.burn || p.saving || p.hunting || p.blastEsc || p.planting || p.defusing) continue;
    const b = p.burn;
    const seen = canSeeAnyEnemy(p);
    if (seen) { b.clear = 0; continue; }
    b.clear += 0.25;
    if (b.clear < 0.4) continue;
    if (!b.lost) { b.lost = true; G.v12.burnLost++; }
    if (!ZX_ON || G.time - p.reposT < 6 || p.task?.noZx || p.coldAngle || p.reBack || p.bolt || p.split || p.act || p.hide || (p.zxN || 0) >= 4 || G.time - (p.zxT || -9) < 3 || !holderOf(p) && !(p.task && p.task.hold)) continue;
    if (zxMustStay(p, b)) continue;
    const r = nextHoldSpot(p, b);
    if (!r) { G.v12.zxFail++; p.zxT = G.time; continue; }
    const { c, e, site } = r;
    const near = D(p, e) < 12;
    if (!issue(p, goTask(c, e, team === G.atk ? '周旋 · 换枪位（守包）' : '周旋 · 换枪位', near ? 'walk' : 'run', { hold: true, ent: c.ent, quiet: near, quietR: 12 }), 'zx')) continue;
    (G.burned[team] = G.burned[team] || []).push({ x: b.at.x, y: b.at.y, t: G.time });
    p.zxN = (p.zxN || 0) + 1; p.zxT = p.reposT = G.time; p.burn = null; G.v12.zx++;
    log(`${p.name} 位置暴露了，不再原地拉，${near ? '静步' : ''}换到 ${zoneName(c.x, c.y)} 的${c.kind === 'off' ? '非预瞄位' : '预瞄位'}继续架`, 'call', team);
  }
}

// ---- 两人守一个点 ----
function noLeak(h, site, ent) {
  const S = SITES[site], o = ent === 'main' ? 'link' : 'main';
  return entrySamples(S, o).every(s => !losGrid(h.x, h.y, s.x, s.y));
}
// v12.3 各守一个入口的候选：不只从现成架点里挑。在点内和入口附近找能看住这个入口、看不到另一个入口、离口 4–10 格、
// 不太深也不太偏（离包点中心 ≤ 11 格）的位置，贴掩体优先
const NOLEAK = {};
function noLeakSpots(site, ent) {
  const key = MAP_ID + site + ent;
  if (NOLEAK[key]) return NOLEAK[key];
  const S = SITES[site], E = S.entries[ent], out = [];
  const r = S.rect;
  for (let y = Math.floor(r[1]) - 6; y <= r[3] + 6; y++) for (let x = Math.floor(r[0]) - 6; x <= r[2] + 6; x++) {
    const q = P(x + 0.5, y + 0.5);
    if (!walkP(q.x, q.y)) continue;
    const dc = D(q, E.choke);
    if (dc < 4 || dc > 10 || D(q, S.center) > 11 || !losGrid(q.x, q.y, E.choke.x, E.choke.y) || !noLeak(q, site, ent)) continue;
    out.push({ x: q.x, y: q.y, aim: P(E.choke.x, E.choke.y), ent, sc: Math.min(coverScore(x, y), 3) * 0.6 - Math.abs(dc - 7) * 0.15 - D(q, S.center) * 0.05 });
  }
  out.sort((a, b) => b.sc - a.sc);
  const pick = [];
  for (const h of out) if (pick.every(u => D(u, h) > 2.5)) { pick.push(h); if (pick.length >= 5) break; }
  return (NOLEAK[key] = pick);
}
function pairTick(br, team, ps) {
  if (!PAIR_ON || G.spike.state === 'planted' || G.time - (br.pairT || -9) < 1) return;
  br.pairT = G.time;
  br.pair = br.pair || {};
  for (const site of ['A', 'B']) {
    const two = ps.filter(p => br.area[p.id] === site);
    if (two.length !== 2) continue;
    if (br.push && br.push.site === site && !br.push.done) continue;
    if ((br.rush && br.rush.site === site) || (cmdOf(br) && br.cmd.site === site)) continue;
    const S = SITES[site];
    // 两人都得已经在这个点附近；对方已经进点了就不是"守入口"的局面，交给现有的回防/补防
    if (two.some(p => D(p, S.center) > 15)) continue;
    if (contactsOf(team, 6).some(c => inRect(c, S.rect))) continue;
    const nm = entryCount(team, site, 'main'), nl = entryCount(team, site, 'link');
    if (!nm && !nl) continue;
    const mode = nm && nl ? (Math.max(nm, nl) >= 3 && Math.min(nm, nl) <= 1 ? 'push' : (nm >= 2 && nl >= 2 && nm + nl >= two.length + 2 ? 'fall' : 'split')) : 'cross';
    // v13.4 中路没人时不把两个人都调到同一个入口：另一个入口会漏，留一个人看着
    if (mode === 'cross' && !ps.some(p => br.area[p.id] === 'mid')) continue;
    const key = mode + (mode === 'cross' ? (nm ? 'main' : 'link') : mode === 'push' ? (nm < nl ? 'main' : 'link') : '');
    const cur = br.pair[site];
    if (cur && cur.key === key) continue; // 同一种局面只喊一次
    // 只从一个入口来、两人已经都在架这个入口：本来就是交叉，不用再调
    if (mode === 'cross' && two.every(p => p.task && entOf(p.task, site) === (nm ? 'main' : 'link'))) { br.pair[site] = { key, t: G.time }; continue; }
    if (cur && G.time - cur.t < 3) continue;
    const free = two.filter(p => canIssue(p, 'pair', null) && !canSeeAnyEnemy(p) && !(p.trade && G.time < p.trade.until) && !p.defusing && G.time - p.lastShotT > 1.5);
    if (!free.length) continue;
    br.pair[site] = { key, t: G.time };
    (G.rinfo.pm = G.rinfo.pm || {})[mode] = 1;
    G.v12.pair[mode]++;
    const used = ps.filter(q => !two.includes(q)).flatMap(reserved);
    const names = two.map(p => p.name).join('、');
    for (const p of two) p.pairUntil = G.time + 8;
    if (mode === 'cross') {
      const ent = nm ? 'main' : 'link';
      const anchor = two.find(p => !free.includes(p) || entOf(p.task, site) === ent) || free[0];
      const mover = two.find(p => p !== anchor);
      if (!free.includes(mover)) continue;
      const first = anchor.task ? anchor.task.pos : anchor;
      const choice = chooseHold(mover, site, ent, used.concat([first]), first, false);
      if (!choice) continue;
      const { h, kind } = choice;
      if (!issue(mover, goTask(h, h.aim, `交叉枪线 ${S.entries[ent].name}`, 'run', { ent, hold: true }), 'pair')) continue;
      log(`对方只从 ${S.entries[ent].name} 来：${names} 交叉枪线守前点（${mover.name} 换到${kind === 'off' ? '非预瞄' : ''}交叉位）`, 'call', team);
    } else if (mode === 'split') {
      // 各架一个入口，站位看不到另一个入口（不漏给另一边）；离哪个入口近就守哪个
      const order = [...two].sort((a, b) => D(a, S.entries.main.choke) - D(b, S.entries.main.choke));
      const ents = ['main', 'link'], assigned = [];
      order.forEach((p, i) => {
        if (!free.includes(p)) return;
        const ent = ents[i];
        if (p.task && entOf(p.task, site) === ent && noLeak(p.task.pos, site, ent)) return;
        const pool = [...HOLDS[site][ent], ...HOLDS[site].off[ent]].filter(h => noLeak(h, site, ent) && D(h, S.center) <= 11 && D(h, S.entries[ent].choke) <= 10)
          .concat(noLeakSpots(site, ent)).filter(h => !isBurnedSpot(team, h) && used.every(u => D(u, h) > 2.5));
        const h = pool.sort((a, b) => travelDist(p, a) - travelDist(p, b))[0] || HOLDS[site].both.deep[0];
        if (!h) return;
        if (issue(p, goTask(h, h.aim, `只架 ${S.entries[ent].name}（不漏给另一边）`, 'run', { ent: h.ent || ent, hold: true }), 'pair')) { used.push(h); assigned.push(p.name + ' 只架' + S.entries[ent].name); }
      });
      if (assigned.length) log(`夹击（${S.entries.main.name} ${nm} 人 / ${S.entries.link.name} ${nl} 人）：${assigned.join('、')}`, 'call', team);
    } else if (mode === 'push') {
      const ent = nm < nl ? 'main' : 'link', E = S.entries[ent], n = Math.min(nm, nl);
      const tgt = contactsOf(team, 10).filter(c => D(c, E.choke) < 14).sort((a, b) => D(a, E.choke) - D(b, E.choke))[0];
      const lead = free.sort((a, b) => travelDist(a, E.choke) - travelDist(b, E.choke))[0];
      if (!issue(lead, goTask(E.choke, tgt || E.staging, `推 ${E.name}`, 'walk', { quiet: true, quietR: 99 }), 'pair')) continue;
      const sup = two.find(p => p !== lead);
      // 两人一起推：拉的人静步走前面，另一个跟上补枪（不再原地架着看他一个人推）
      const follow = free.includes(sup) && issue(sup, goTask(E.choke, tgt || E.staging, `推 ${E.name} · 跟着补枪`, 'run', { quiet: true, quietR: 8 }), 'pair');
      log(`夹击，但 ${E.name} 只有 ${n} 人、另一边 ${Math.max(nm, nl)} 人：${follow ? names : lead.name} 推 ${E.name}，先吃掉人少的一边`, 'call', team);
    } else {
      const back = free.filter(p => issue(p, goTask(nearestRetake(p, site), S.center, '两边都打不过，退后点保活', 'run'), 'pair'));
      if (!back.length) continue;
      for (const p of back) p.pairUntil = G.time + 20;
      log(`夹击，两边都至少 2 人（${nm}+${nl}）：${back.map(p => p.name).join('、')} 不硬守，退到后点保活拖时间等回防`, 'call', team);
    }
  }
}
