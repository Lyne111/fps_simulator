// ======================= v12 架枪：预瞄位 / 非预瞄位、周旋、两人守点 =======================
// 预瞄位：贴掩体，对方会预瞄；第一枪没打中也能缩回去。
// 非预瞄位：身边没掩体，对方准星一般不在那里，第一枪更容易赢；但马枪了没处躲，也容易被瞬间补枪。
// 周旋：架枪暴露了位置、双方失去视线后，不再原地拉出去（对方已经架住那里），换到对方准星以外的下一个枪位。
// 两人守点：只从一个入口来 → 交叉枪线；夹击 → 推人少的一边 / 两边都打不过就退后点保活 / 各架一个入口且不漏给另一边。
let OFF_ON = true, ZX_ON = true, PAIR_ON = true; // 测试时可以单独关掉对比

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
  if (G.fx.some(f => f.k === 'flash' && G.time - f.t < 2 && inRect(f, SITES[site].rect))) return 0;
  let pr = p.st.aggr / 100 * 0.45;
  if (lastLine || (n >= 1 && n <= 2)) pr *= 1.6;
  return pr;
}
const holdLabel = (kind, site, ent) => `${{ off: '非预瞄位架', front: '前点架', back: '后点架' }[kind] || '预瞄位架'} ${ent === 'both' ? site + ' 点两个入口' : SITES[site].entries[ent].name}`;
const isBurnedSpot = (team, h) => (G.burned[team] || []).some(b => (b.all || G.time - b.t < 25) && D(b, h) < (b.all ? 1.5 : 2)); // v18.6 开过枪的枪位（all）这回合全队都不再用
// 选一个架枪位：first 不为空时和他拉开交叉角度
function chooseHold(p, site, ent, used, first, lastLine) {
  const offL = ((HOLDS[site].off || {})[ent] || []).filter(h => !isBurnedSpot(p.team, h));
  // 残血、人数劣势不赌非预瞄位（没地方缩）
  const useOff = offL.length > 0 && rng() < offChance(p, site, ent, lastLine) && !isHurt(p) && alive(p.team).length >= alive(1 - p.team).length;
  const list = useOff ? offL : tierList(p, site, HOLDS[site][ent]);
  const h = first ? pickCross(list, first, SITES[site].entries[ent].choke, used) : pickHold(list, used);
  return { h, kind: useOff ? 'off' : h.tier === 'front' || h.tier === 'back' ? h.tier : 'pre' };
}
// 进攻方守包的非预瞄位：从回防入口看过去，和防守方会预瞄的点都差一个明显角度，身边没掩体
function offPP(q, site) {
  if (q.off !== undefined) return q.off;
  if (q.cs > 1.5) return (q.off = false);
  const S = SITES[site]; let sep = 9, seen = 0;
  for (const rp of S.retake) {
    if (!losGrid(q.x, q.y, rp.x, rp.y)) continue;
    seen++;
    const a = ang(rp, q);
    for (const c of CLEAR_PTS[site]) if (D(c, rp) < 22 && losGrid(rp.x, rp.y, c.x, c.y)) sep = Math.min(sep, Math.abs(adiff(a, ang(rp, c))));
  }
  return (q.off = seen > 0 && sep >= 0.42);
}

// ---- 周旋 ----
function holderOf(p) { return p.alive && p.task && p.task.hold && D(p, p.task.pos) < 1.5; }
// v18.6 枪位只用一次：在架枪位开过枪，不管打没打中、有没有被看到，对方下次就会预瞄这里。攻方控图的 peek 位另有规则，不算
function shotSpot(p) {
  if (G.time - p.lastShotT > 0.3 || !holderOf(p) || p.jig || p.team === G.atk && G.spike.state !== 'planted') return;
  const L = G.burned[p.team] = G.burned[p.team] || [], at = p.up || p;
  if (L.some(b => b.all && b.who === p.id && D(b, at) < 1)) { if (p.burn) p.burn.shot = true; return; }
  if (L.some(b => b.all && D(b, at) < 1.5)) G.v186.again++; // 已经用过的枪位又开了枪
  L.push({ x: at.x, y: at.y, t: G.time, all: true, who: p.id }); G.v186.spot++;
  const e = p.lastEnemy ? byId(p.lastEnemy.id) : null, x = p.lastEnemy || P(p.x + Math.cos(p.aim) * 12, p.y + Math.sin(p.aim) * 12);
  p.burn = { at: P(p.x, p.y), by: e ? e.id : -1, ex: P(x.x, x.y), t: G.time, clear: 0, lost: false, shot: true };
}
function burnTrack(p) {
  shotSpot(p);
  if (!holderOf(p) && !p.burn) return;
  let seenBy = null;
  for (const e of G.players) if (e.alive && e.team !== p.team && e.spot[p.id] && e.spot[p.id].vis) { seenBy = e; break; }
  if (!seenBy && p.lastHitBy != null && G.time - p.lastHitT < 0.3) { const e = byId(p.lastHitBy); if (e.alive && e.team !== p.team) seenBy = e; }
  if (seenBy && holderOf(p)) {
    if (!p.burn || p.burn.by !== seenBy.id || D(p.burn.at, p) > 2) p.burn = { at: P(p.x, p.y), by: seenBy.id, ex: P(seenBy.x, seenBy.y), t: G.time, clear: 0, lost: false, shot: !!(p.burn && p.burn.shot && D(p.burn.at, p) < 1.5) };
    else { p.burn.ex = P(seenBy.x, seenBy.y); p.burn.clear = 0; }
  }
  if (p.burn && !p.burn.shot && !byId(p.burn.by).alive) p.burn = null; // 开过枪的：人打死了也要走
}
function zxMustStay(p, b) {
  const team = p.team;
  if (G.players.some(m => m.alive && m.team === team && m !== p && m.trade && G.time < m.trade.until && m.trade.id === b.by)) return '队友在补';
  if (team === G.atk) return G.spike.state === 'planted' && dfKnow(p) !== null ? '有人在拆' : '';
  if (G.spike.state !== 'planted' && tapKnown(team, p)) return '听到对方在下包';
  return '';
}
// v18.6 放掉开过枪的枪位以后去哪：对方人多、自己残血、没人能补 → 后面的枪位；有人能补、对方还要往里进 → 不直架了，改架过点
function leaveWhy(p, b) {
  const team = p.team, foes = contactsFor(p, 5).filter(c => D(c, b.at) < 22), near = alive(team).filter(m => D(m, p) < 16).length;
  if (isHurt(p)) return ['back', '残血'];
  if (foes.length > near) return ['back', '对方人多'];
  if (near < 2) return ['back', '没人能补'];
  return ['pass', '有人能补'];
}
function nextHoldSpot(p, b, way) {
  const team = p.team, br = G.brains[team];
  let site, obj, cands;
  if (team === G.atk) {
    if (G.spike.state !== 'planted') return null;
    site = G.spike.site; obj = G.spike; cands = (br.post || []).map(q => ({ x: q.x, y: q.y, kind: offPP(q, site) ? 'off' : 'pre' }));
  } else {
    site = br.area[p.id];
    if (site === 'mid') { obj = MID.choke; cands = HOLDS.mid; }
    else if (site === 'A' || site === 'B') { const H = HOLDS[site]; obj = SITES[site].center; cands = [...H.main, ...H.link, ...H.off.main, ...H.off.link, ...H.both.deep]; }
    else return null;
  }
  const known = contactsOf(team, 3).find(c => c.id === b.by && c.src !== 'gun');
  const e = known ? P(known.x, known.y) : b.ex;
  const mates = G.players.filter(m => m.alive && m.team === team && m !== p && m.task).map(m => m.task.pos);
  const ok = cands.filter(c => walkP(c.x, c.y) && D(c, p) > 2.5 && D(c, b.at) > 2.5 && !isBurnedSpot(team, c) && mates.every(u => D(u, c) > 2)
    && losGrid(c.x, c.y, obj.x, obj.y) && (!losGrid(c.x, c.y, e.x, e.y) || Math.abs(adiff(ang(e, c), ang(e, b.at))) >= 0.6));
  const low = lowFar(p, b.by, LOW_FAR); // v18.3 拿短枪、对面是长枪：换到离他要来的地方近一点的
  const sc = c => (low ? -Math.abs(D(c, e) - 8) : Math.min(D(c, e), 20)) * 0.12 + Math.min(coverScore(c.x | 0, c.y | 0), 3) * 0.35 - travelDist(p, c) * 0.1 + (c.kind === 'off' ? 0 : 0.2);
  if (way && way[0] === 'pass' && (site === 'A' || site === 'B') && team !== G.atk) {
    const ent = p.task && entOf(p.task, site), L = [...(HOLDS[site].pass[ent] || []), ...HOLDS[site].cross].filter(h => freeSpot(p, h) && D(h, b.at) > 2 && travelDist(p, h) < 14 && pathHidden(p, h, contactsOf(team, 4)));
    if (L.length) { L.sort((a, b2) => travelDist(p, a) - travelDist(p, b2)); return { c: L[0], e, site, pass: true }; }
  }
  const s0 = sc;
  // 退到更后面：离他比原来远；优先离墙角比他远的位置，他拉出来时我先看到他
  const sb = c => { const E = edgeOf(c, e); return s0(c) + (way && way[0] === 'back' && D(c, e) > D(b.at, e) + 1 ? 0.8 : 0) + (way && E.c && E.dp > E.dq ? 0.4 : 0); };
  if (way) for (const c of ok) c.lv = sb(c);
  ok.sort((a, b2) => way ? b2.lv - a.lv : sc(b2) - sc(a));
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
    const seen = canSeeAnyEnemy(p) || G.players.some(e => e.alive && e.team !== team && e.spot[p.id] && e.spot[p.id].vis);
    if (seen) { b.clear = 0; continue; }
    b.clear += 0.25;
    if (b.clear < (b.shot ? 0.25 : 0.4)) continue;
    if (!b.lost) { b.lost = true; G.v12.burnLost++; }
    const sh = b.shot; // v18.6 开过枪：这一波打完马上走，不限次数
    if (sh ? G.time - (b.try || -9) < 1 : (p.zxN || 0) >= 4 || G.time - (p.zxT || -9) < 3) continue;
    if (!ZX_ON || !holderOf(p) && !(p.task && p.task.hold)) continue;
    if (zxMustStay(p, b)) continue;
    if (sh && (D(p, b.at) > 2.5 || D(p.task.pos, b.at) > 1.5)) { p.burn = null; continue; } // 已经被叫去别处
    const way = sh ? leaveWhy(p, b) : null, r = nextHoldSpot(p, b, way);
    if (!r) {
      G.v12.zxFail++; p.zxT = G.time;
      if (sh) { // 哪都去不了：先藏在掩体后等队友，不再拉同一个位置
        b.try = G.time;
        const q = !p.tuck && !p.up && D(p, b.ex) < 30 ? tuckSpot(p, [b.ex]) : null;
        if (q) { p.tuck = { q, e: P(b.ex.x, b.ex.y), id: b.by, call: 'out', until: G.time + 2.5, cut: false }; if (!b.hid) { b.hid = true; G.v186.hid++; log(`${p.name} 在这个枪位开过枪了，暂时没有别的位置可换 → 藏在掩体后等队友`, 'call', team); } }
      }
      continue;
    }
    const { c, e, site } = r;
    if (!sh) (G.burned[team] = G.burned[team] || []).push({ x: b.at.x, y: b.at.y, t: G.time }); else G.v186[r.pass ? 'toPass' : 'toBack']++;
    p.zxN = (p.zxN || 0) + 1; p.zxT = G.time; p.burn = null; G.v12.zx++; if (lowFar(p, b.by, LOW_FAR)) G.v183.lowMv++;
    const near = D(p, e) < 12;
    if (p.task.perch) p.task.perch = null;
    setTask(p, goTask(c, e, team === G.atk ? '周旋 · 换枪位（守包）' : '周旋 · 换枪位', near ? 'walk' : 'run', { hold: true, ent: c.ent, quiet: near, quietR: 12 }));
    if (sh) log(`${p.name} 在${zoneName(b.at.x, b.at.y)}的枪位开过枪，放掉它（${way[1]}）→ ${r.pass ? `不直架了，改架过点 ${zoneName(c.x, c.y)}` : `换到 ${zoneName(c.x, c.y)} 的枪位`}`, 'call', team);
    else log(`${p.name} 位置暴露了，不再原地拉，${near ? '静步' : ''}换到 ${zoneName(c.x, c.y)} 的${c.kind === 'off' ? '非预瞄位' : '预瞄位'}继续架`, 'call', team);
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
    if (two.length !== 2 || two.some(p => p.task && p.task.num || formHeld(br, p))) continue; // 正在去抓落单的人不调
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
    // v14.2 直接看小道安不安全
    if (mode === 'cross' && (nm ? !linkFree(team, site) : !ps.some(p => br.area[p.id] === 'mid'))) continue;
    const key = mode + (mode === 'cross' ? (nm ? 'main' : 'link') : mode === 'push' ? (nm < nl ? 'main' : 'link') : '');
    const cur = br.pair[site];
    if (cur && cur.key === key) continue; // 同一种局面只喊一次
    // 只从一个入口来、两人已经都在架这个入口：本来就是交叉，不用再调
    if (mode === 'cross' && two.every(p => p.task && entOf(p.task, site) === (nm ? 'main' : 'link'))) { br.pair[site] = { key, t: G.time }; continue; }
    if (cur && G.time - cur.t < 3) continue;
    const free = two.filter(p => !canSeeAnyEnemy(p) && !(p.trade && G.time < p.trade.until) && !p.defusing && G.time - p.lastShotT > 1.5);
    if (!free.length) continue;
    br.pair[site] = { key, t: G.time };
    (G.rinfo.pm = G.rinfo.pm || {})[mode] = 1;
    G.v12.pair[mode]++;
    const used = ps.filter(q => q.task && !two.includes(q)).map(q => q.task.pos);
    const names = two.map(p => p.name).join('、');
    for (const p of two) p.pairUntil = G.time + 8;
    if (mode === 'cross') {
      const ent = nm ? 'main' : 'link';
      const anchor = two.find(p => !free.includes(p) || entOf(p.task, site) === ent) || free[0];
      const mover = two.find(p => p !== anchor);
      if (!free.includes(mover)) continue;
      const first = anchor.task ? anchor.task.pos : anchor;
      const { h, kind } = chooseHold(mover, site, ent, used.concat([first]), first, false);
      setTask(mover, goTask(h, h.aim, `交叉枪线 ${S.entries[ent].name}`, 'run', { ent, hold: true }));
      log(`对方只从 ${S.entries[ent].name} 来：${names} 交叉枪线守入口（${mover.name} 换到${kind === 'off' ? '非预瞄' : ''}交叉位）`, 'call', team);
    } else if (mode === 'split') {
      // 各架一个入口，站位看不到另一个入口（不漏给另一边）；离哪个入口近就守哪个
      const order = [...two].sort((a, b) => D(a, S.entries.main.choke) - D(b, S.entries.main.choke));
      const ents = ['main', 'link'];
      order.forEach((p, i) => {
        if (!free.includes(p)) return;
        const ent = ents[i];
        if (p.task && entOf(p.task, site) === ent && noLeak(p.task.pos, site, ent)) return;
        const pool = [...HOLDS[site][ent], ...HOLDS[site].off[ent]].filter(h => noLeak(h, site, ent) && D(h, S.center) <= 11 && D(h, S.entries[ent].choke) <= 10)
          .concat(noLeakSpots(site, ent)).filter(h => !isBurnedSpot(team, h) && used.every(u => D(u, h) > 2.5));
        const h = pool.sort((a, b) => travelDist(p, a) - travelDist(p, b))[0] || HOLDS[site].both.deep[0];
        if (!h) return;
        used.push(h);
        setTask(p, goTask(h, h.aim, `只架 ${S.entries[ent].name}（不漏给另一边）`, 'run', { ent: h.ent || ent, hold: true }));
      });
      log(`夹击（${S.entries.main.name} ${nm} 人 / ${S.entries.link.name} ${nl} 人）：${order[0].name} 只架${S.entries.main.name}、${order[1].name} 只架${S.entries.link.name}，各不漏给另一边`, 'call', team);
    } else if (mode === 'push') {
      const ent = nm < nl ? 'main' : 'link', E = S.entries[ent], n = Math.min(nm, nl);
      const tgt = contactsOf(team, 10).filter(c => D(c, E.choke) < 14).sort((a, b) => D(a, E.choke) - D(b, E.choke))[0];
      const lead = free.sort((a, b) => travelDist(a, E.choke) - travelDist(b, E.choke))[0];
      setTask(lead, goTask(E.choke, tgt || E.staging, `推 ${E.name}`, 'walk', { quiet: true, quietR: 99 }));
      const sup = two.find(p => p !== lead);
      // 两人一起推：拉的人静步走前面，另一个跟上补枪（不再原地架着看他一个人推）
      if (free.includes(sup)) setTask(sup, goTask(E.choke, tgt || E.staging, `推 ${E.name} · 跟着补枪`, 'run', { quiet: true, quietR: 8 }));
      log(`夹击，但 ${E.name} 只有 ${n} 人、另一边 ${Math.max(nm, nl)} 人：${names} 一起推 ${E.name}，先吃掉人少的一边`, 'call', team);
    } else {
      for (const p of free) setTask(p, goTask(retakeSpot(p, site), S.center, '两边都打不过，退后点保活', 'run'));
      for (const p of two) p.pairUntil = G.time + 20;
      log(`夹击，两边都至少 2 人（${nm}+${nl}）：${names} 不硬守，退到后点保活拖时间等回防`, 'call', team);
    }
  }
}
