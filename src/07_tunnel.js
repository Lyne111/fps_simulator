// ===================== 暗道（只有地图理解里写了 tuns 的图才有，现在是赤砂港） =====================
// 暗道在哪、归谁、为什么写在 KNOW[..].tuns，这里只管怎么用。kind 三种：
//   cut  守方出生点直通中路：守方靠它抢中路；攻方拿下高台以后钻进去，盯住守方绕家回防的路（cutStart）
//   back 包点后面多出来的回防路：守方回防多一个方向（tunRally）；攻方下完包派人卡住（tunPost）
//   side 大道边上的小路：只在中后期由胆大心细的人一个人钻（sneakStart），开局不派人
// 另外 push 是三路前压的落脚点：守方发现某一路好一阵没动静，才压出去看（pushStart）。开局攻方每一路都先到，不要提前。
// 状态 br.tn：{ n 编号, use, T, id, i 走到第几段, legs, st: go → set → out → done }。任务带 tn，也带 ct（别的调度都会跳过 ct）
const SNEAK_T = [20, 40];  // 攻方 / 守方最早什么时候钻
const SNEAK_STAY = 7;      // 到头以后最多听多久
const CUT_STAY = 2.5;      // 开打以后还在暗道里盯多久
const PUSH_T = 24, PUSH_GAP = 16;
let TUN_ON = { cut: true, back: true, post: true, sneak: true, push: true };
const mapKnow = () => KNOW[MAP.know || MAP_ID] || {};
const tunsOf = (kind, site) => (mapKnow().tuns || []).filter(t => t.kind === kind && (!site || t.site === site));
const tnOn = br => br.tn && br.tn.r === G.round && br.tn.st !== 'done' ? br.tn : null;
const tpt = a => P(a[0], a[1]);
let tunGeoMap = null, tunGeo = {};
// 暗道里的格子，以及每格看得到几个某区域的格子
function tunTiles(T, zk) {
  if (tunGeoMap !== MAP) { tunGeoMap = MAP; tunGeo = {}; }
  const id = T.k + zk; if (tunGeo[id]) return tunGeo[id];
  const Z = WALK.filter(w => (zoneAt(w.x, w.y) || {}).k === zk), home = tpt(T.home);
  return tunGeo[id] = WALK.filter(w => (zoneAt(w.x, w.y) || {}).k === T.k).map(w => {
    const see = Z.filter(z => losGrid(w.x, w.y, z.x, z.y));
    return { x: w.x, y: w.y, n: see.length, dh: walkDist(w, home), far: see.sort((a, b) => D(b, w) - D(a, w))[see.length >> 1] || null };
  });
}
const tnTask = (tn, pos, aim, label, mode, extra = {}) => goTask(pos, aim, label, mode, { ct: 'tn' + tn.n, tn: tn.n, noCover: true, quiet: true, quietR: 99, ...extra });
const tnMine = (br, tn) => { const p = byId(tn.id); return p.alive && p.task && p.task.tn === tn.n ? p : null; };
function tnBegin(br, team, use, T, p, legs) {
  const tn = br.tn = { n: `${G.round}${team}${use}${Math.round(G.t)}`, r: G.round, use, T, id: p.id, i: 0, legs, st: 'go', t0: G.time, k0: p.stats.k, back: p.task && p.task.kind === 'go' ? { ...p.task } : null };
  p.order = null; setTask(p, tnTask(tn, legs[0].pos, legs[0].aim, legs[0].label, legs[0].mode || 'walk'));
  if (!p.task || p.task.tn !== tn.n) { br.tn = null; return null; }
  G.vtun[use][team === G.atk ? 0 : 1]++;
  return tn;
}
function tnEnd(br, team, why, back = true) {
  const tn = br.tn, p = tnMine(br, tn), o = tn.back; tn.st = 'done'; br.tnT = G.time;
  if (!p) { if (!byId(tn.id).alive) G.vtun.die[tn.use]++; return; }
  delete p.task.ct; delete p.task.tn;
  if (back && o && !(team === G.atk && br.phase !== 'control')) setTask(p, goTask(o.pos, o.aim, `从${tn.T.n}回来`, 'run', { ent: o.ent, mid: o.mid, lane: o.lane, peek: o.peek, jiggle: o.jiggle, watchE: o.watchE, cross: o.cross }));
  if (why) { say(team, p, `${why}，我从${tn.T.n}出来`, 'self'); log(`${p.name} 在${tn.T.n}：${why} → 回来`, 'call', team); }
}
const tnFree = p => postureFree(p) && !isHurt(p) && !p.lurk && !stalled(p) && !p.jig && !isCarrier(p) && WEAPONS[p.weapon].type !== 'sniper' && p.task && p.task.kind === 'go' && !p.task.cmd;
const nerve = p => (p.st.aggr + p.st.sense) / 2 + (p.st.disc - 70) * 0.1; // 胆大心细

// ---- 攻方：拿下高台，钻进去盯住守方绕家的路 ----
function cutStart(br, team, ps) {
  const T = tunsOf('cut')[0];
  if (!TUN_ON.cut || !T || br.tnCut === G.round || !['control', 'gather'].includes(br.phase) || ps.length < 3 || G.t < 10) return;
  // 高台两侧的小道口平时都有人盯着，一个人摸上去六成会死：打倒过人、人数占优，又在中路附近打掉过他们的人（或者多两个人）才去
  const midK = G.kills.some(k => k.vt !== team && G.t > 5 && byId(k.v).y > 11 && byId(k.v).y < 36 && byId(k.v).x > 20 && byId(k.v).x < 45), nE = alive(1 - team).length;
  if (ps.length <= nE || !(midK || ps.length >= nE + 2)) return;
  // 高台通着他们家，图权上永远不会算安全：看清了大半、好几秒没有人的消息，就当没人守
  if (G.ctl.T[team].frac[CZ_OF.midtop] > 0.6 || contactsOf(team, 6).some(c => D(c, tpt(T.out)) < 12)) return;
  const L = ps.filter(p => !isCarrier(p) && !canSeeAnyEnemy(p) && !isHurt(p) && !stalled(p) && p.task && p.task.kind === 'go' && !p.task.cmd && !p.task.num && (p.id === br.midP || (br.phase === 'control' || ps.length >= 4) && (p.ctrlZone === 'mid' || (p.task.ct && br.ct && br.ct.Z.k === 'mid'))) && WEAPONS[p.weapon].type !== 'sniper' && walkDist(p, tpt(T.out)) < 26);
  const p = L.sort((a, b) => (b.id === br.midP) - (a.id === br.midP) || walkDist(a, tpt(T.out)) - walkDist(b, tpt(T.out)))[0];
  if (!p) return;
  const top = HOLDS.mid.filter(h => !h.perch).sort((a, b) => walkDist(p, a) - walkDist(p, b))[0], S = tunTiles(T, 'dspawn'), m = Math.max(...S.map(q => q.n)), q = S.filter(q => q.n >= m * 0.6).sort((a, b) => b.dh - a.dh)[0]; // 看得到大半个出生点的位置里，离他们最远的
  if (!q || !q.far || !top) return;
  br.tnCut = G.round;
  if (p.task.ct && ctOn(br)) { br.ct.ids = br.ct.ids.filter(i => i !== p.id); }
  if (!tnBegin(br, team, 'cut', T, p, [{ pos: P(top.x, top.y), aim: tpt(T.out), label: '摸上中路高台' }, { pos: P(q.x, q.y), aim: P(q.far.x, q.far.y), label: `钻进${T.n}，盯住守方出生点` }])) return;
  if (br.phase === 'gather' && br.midP !== p.id) { // 已经定点了：不再把他编进两路
    if (br.groups) for (const k of ['main', 'link']) br.groups[k] = br.groups[k].filter(i => i !== p.id);
    br.midP = p.id; if (br.lurker === p.id) br.lurker = null;
  }
  say(team, p, `高台好像没人，我摸上去，再钻${T.n}看他们家里`, 'self');
  log(`${p.name} 看中路高台没人守 → 摸上去再钻进${T.n}，${T.why}`, 'call', team);
}

// 定点以后还在暗道里盯着的人：人够就让他继续盯，不编进两路
function cutKeep(br, ps) {
  const tn = tnOn(br), p = tn && tn.use === 'cut' && ps.length >= 4 ? tnMine(br, tn) : null;
  if (p) { br.midP = p.id; if (br.lurker === p.id) br.lurker = null; }
  return p;
}

// 定点时正钻着这一边暗道的人：继续钻，在口上等开打，和大部队两个方向进
const tnStay = (br, p) => { const tn = tnOn(br); return !!tn && tn.use === 'sneak' && tn.id === p.id && tn.T.site === br.site && !!tnMine(br, tn); };

// ---- 大道边的暗道：一个人静步摸过去，到头先听 ----
function sneakStart(br, team, ps) {
  const at = team === G.atk ? 0 : 1, nE = alive(1 - team).length;
  if (!TUN_ON.sneak || br.tnSn === G.round || G.t < SNEAK_T[at] || ps.length < 3) return;
  if (at === 0 && !['control', 'gather'].includes(br.phase)) return;
  if (at === 1 && (!(ps.length > nE || ps.length === nE && nE <= 3) || // 人数一样多时少一个人守点很吃亏：人多、或者打到残局才去
     ['A', 'B'].some(s => attackSure(callThreat(team, s)) || siteBusy(br, s)))) return;
  let best = null;
  for (const T of tunsOf('side')) {
    if (at === 0 && br.phase === 'gather' && br.site !== T.site) continue;
    const a = tpt(T.home), b = tpt(T.out), s = at ? a : b, e = at ? b : a; // home 是靠包点的一头
    if (contactsOf(team, 8).some(c => D(c, s) < 9 || D(c, e) < 9)) continue; // 口上有人：不送
    const len = walkDist(s, e) / RULES.walkSpeed;
    for (const p of ps) {
      if (!tnFree(p) || p.id === br.midP || p.id === br.lurker || nerve(p) < 68 || walkDist(p, s) > 20) continue;
      if (at === 1 && (br.area[p.id] !== T.site || ps.filter(q => br.area[q.id] === T.site).length < 2 || (br.fwd && br.fwd.state !== 'done'))) continue;
      const t = runT(p, s) + len;
      if (timeLeft() < t + attackNeed(br, team, ps) + 6) continue;
      if (at === 0 && br.phase === 'gather') { // 不让大家干等：最多比最慢的队友晚 5 秒
        const g = br.groups && br.groups.main; if (!g || !g.includes(p.id) || br.boom) continue;
        const o = Math.max(0, ...g.filter(i => i !== p.id).map(byId).filter(q => q.alive && q.task && q.task.pos).map(q => runT(q, q.task.pos)));
        if (t > o + 5) continue;
      }
      const v = nerve(p) - t; if (!best || v > best.v) best = { p, T, s, e, v };
    }
  }
  if (!best) return;
  const { p, T, s, e } = best, S = SITES[T.site], look = at ? tpt(T.lookOut) : S.entries.main.choke;
  br.tnSn = G.round;
  if (!tnBegin(br, team, 'sneak', T, p, [{ pos: s, aim: e, label: `摸进${T.n}`, mode: 'auto' }, { pos: e, aim: look, label: `从${T.n}绕过去` }])) return;
  say(team, p, `这边没动静，我钻${T.n}看看`, 'self');
  log(`${p.name} ${at ? `看${S.entries.main.name}好一阵没动静` : br.phase === 'gather' ? '趁大家还在集合' : '控图没碰到人'} → 一个人静步钻${T.n}，${T.why}`, 'call', team);
}

// ---- 守方：某一路没动静了，两个人配合压出去看 ----
function pushStart(br, team, ps) {
  const K = mapKnow().push;
  if (!TUN_ON.push || !K || G.t < PUSH_T || timeLeft() < 25 || ps.length < 3 || ps.length < alive(1 - team).length || (br.fwd && br.fwd.state !== 'done') || tnOn(br) || ctOn(br) || cmdOf(br)) return;
  if (G.time - (br.pushT || -99) < PUSH_GAP || (br.pushN || [])[0] === G.round && br.pushN[1] >= 2) return;
  if (['A', 'B'].some(s => attackSure(callThreat(team, s)) || siteBusy(br, s))) return;
  let best = null;
  for (const o of K) {
    const at = tpt(o.at), h = heatSum(team, [o.lane === 'mid' ? 'mid' : o.lane + 'main']);
    if (h > 0.8 || contactsOf(team, 10).some(c => D(c, at) < 16)) continue;
    for (const p of ps) {
      if (br.area[p.id] !== o.lane || !tnFree(p) || D(p, p.task.pos) > 1.5 || (o.lane !== 'mid' && (entOf(p.task, o.lane) === 'link' || ps.filter(q => br.area[q.id] === o.lane).length < 2)) || walkDist(p, at) > 28) continue;
      const v = p.st.aggr * 0.03 - h * 2 + (p.util.flash || p.util.recon ? 0.5 : 0); if (!best || v > best.v) best = { p, o, v, h };
    }
  }
  if (!best) return;
  pushGo(br, team, best.p, best.o);
}
function pushGo(br, team, p, o) {
  br.pushT = G.time; br.pushN = (br.pushN || [])[0] === G.round ? [G.round, br.pushN[1] + 1] : [G.round, 1];
  br.fwd = { id: p.id, lane: o.lane, at: 0, state: 'wait', num: true, far: { pos: tpt(o.at), aim: tpt(o.aim), n: o.n } };
  G.vtun.push[1]++;
  say(team, p, `${o.n}好久没动静，我压出去看一眼`, 'self');
  log(`${p.name} 看${o.n}好一阵没动静 → 趁他们人不在压出去拿信息`, 'call', team);
}

function tunTick(team) {
  const br = G.brains[team];
  if (!br || G.phase !== 'live' || !mapKnow().tuns) return;
  const ps = alive(team).filter(p => !p.saving), tn = tnOn(br), atk = team === G.atk;
  if (!tn) {
    if (G.spike.state !== 'carried' || br.saving || br.retake) return;
    if (G.time - (br.tnQ || -9) < 1) return; br.tnQ = G.time;
    if (atk) cutStart(br, team, ps);
    if (!tnOn(br)) sneakStart(br, team, ps);
    if (!atk) pushStart(br, team, ps);
    return;
  }
  const p = tnMine(br, tn);
  if (!p) return tnEnd(br, team, '');
  if (p.stats.k > tn.k0) { G.vtun.kill[tn.use] += p.stats.k - tn.k0; tn.k0 = p.stats.k; }
  if (canSeeAnyEnemy(p) || G.time - p.lastShotT < 1) { tn.met = true; return; } // 正在打
  if (G.spike.state !== 'carried' || br.saving || br.retake) return tnEnd(br, team, '', false);
  if (isHurt(p)) return tnEnd(br, team, '残血了');
  const leg = tn.legs[tn.i], there = D(p, leg.pos) < 0.8;
  if (G.time - tn.t0 > 45) return tnEnd(br, team, '待得够久了');
  if (tn.i < tn.legs.length - 1) { if (there) { tn.i++; const q = tn.legs[tn.i]; setTask(p, tnTask(tn, q.pos, q.aim, q.label, 'walk')); } if (tn.use !== 'cut' || br.phase !== 'exec') return; }
  if (tn.use === 'cut') {
    if (tn.st === 'go' && there && tn.i) { tn.st = 'set'; G.vtun.cutSet++; log(`${p.name} 在${tn.T.n}里架好了，守方从家里绕会被看到`, 'call', team); }
    if (br.phase === 'exec' && (br.exec && G.time > br.exec.goAt + CUT_STAY)) { // 大部队开打了：看不到人绕就跟上去
      tnEnd(br, team, '', false); if (br.midP === p.id) br.midP = null; p.ctrlZone = null;
      setTask(p, goTask(SITES[br.site].entries.link.choke, SITES[br.site].center, `从${SITES[br.site].entries.link.name}跟进`, 'auto'));
      log(`${p.name} 没看到人从家里绕 → 从${SITES[br.site].entries.link.name}跟进`, 'call', team);
    }
    return;
  }
  // sneak
  if (!atk && ['A', 'B'].some(s => s !== tn.T.site && attackSure(callThreat(team, s)))) return tnEnd(br, team, '那边要人');
  if (atk && ['exec', 'post', 'reset'].includes(br.phase)) { G.vtun.join++; return tnEnd(br, team, '', false); } // 开打了：从暗道口直接跟着进
  if (!there && tn.st === 'go') return;
  if (tn.st === 'go') { tn.st = 'set'; tn.tSet = G.time; G.vtun.snSet++; p.task.label = `在${tn.T.n}口上听`; return; }
  const near = contactsFor(p, 2.5).filter(c => c.t > tn.t0 && D(c, p) < 18).sort((a, b) => D(a, p) - D(b, p))[0];
  if (tn.st === 'set' && near) { // 听到人：趁他们不知道，从背后摸过去
    const [nx, ny] = nearestWalk(near.x, near.y), q = P(nx + 0.5, ny + 0.5);
    if (walkDist(p, q) < 22) { tn.st = 'out'; tn.tOut = G.time; G.vtun.out++; setTask(p, tnTask(tn, P(q.x, q.y), P(near.x, near.y), '从背后摸过去', 'walk')); say(team, p, `听到人了，我从背后摸`, 'self'); log(`${p.name} 在${tn.T.n}口听到 ${zoneName(near.x, near.y)} 有人 → 从背后摸过去`, 'call', team); return; }
  }
  if (tn.st === 'set' && G.time - tn.tSet > SNEAK_STAY && !(atk && br.phase === 'gather')) return tnEnd(br, team, '没听到人');
  if (tn.st === 'out' && (D(p, p.task.pos) < 1.2 || G.time - tn.tOut > 10)) return tnEnd(br, team, '人已经走了');
}

// ---- 守方回防：同一边的人里分一个走暗道，在还没露头的地方等 ----
function tunRally(br, team, ps, site, left) {
  const T = tunsOf('back', site)[0];
  if (!TUN_ON.back || !T || alive(1 - team).length < 1) return;
  const S = SITES[site], foes = contactsOf(team, 6), S0 = tunTiles(T, S.zone), q = S0.filter(q => q.n <= 3).sort((a, b) => b.dh - a.dh)[0], mouth = tpt(T.out);
  if (!q || foes.some(f => D(f, q) < 6)) return;
  const far = ps.filter(p => !canSeeAnyEnemy(p) && !p.up && p.task && p.task.pos && !inRect(p, S.rect) && D(p, mouth) > 6);
  if (far.length < 3) return; // 只有两个人：分开就是一个一个送
  const home = tpt(T.home), in2 = walkDist(q, home) / RULES.runSpeed; // 先绕到靠家的一头再进去。近路要穿过包点的人不去：那等于一个人先冲进点
  const around = p => { let c = p; for (const w of findPath(p, home) || [p]) { for (let i = 1, n = Math.ceil(D(c, w)); i <= n; i++) { const z = zoneAt(lerp(c.x, w.x, i / n), lerp(c.y, w.y, i / n)); if (z && z.k === S.zone) return false; } c = w; } return true; };
  const ok = far.map(p => ({ p, x: runT(p, home) + in2 - runT(p, p.task.pos) })).filter(o => o.x < 6 && runT(o.p, home) + in2 + runT(q, G.spike) + RULES.defuseTime + 4 < left && pathHidden(o.p, home, foes) && around(o.p)).sort((a, b) => a.x - b.x)[0];
  if (!ok) return;
  rallyGo(br, team, ok.p, T, q, site);
}
function rallyGo(br, team, p, T, q, site) {
  setTask(p, goTask(tpt(T.home), P(q.x, q.y), `回防集合 ${site}（走${T.n}）`, 'run', { noCover: true }));
  G.vtun.back[1]++; br.retake.tun = p.id; br.retake.tunQ = { h: tpt(T.home), q: P(q.x, q.y), out: tpt(T.out), txt: `在${T.n}里等大家到位` };
  voiceCall(team, `${vNames(team, [p])}走${T.n}，多一个方向进`);
  log(`回防 ${site}：${p.name} 走${T.n}，${T.why}`, 'call', team);
}
// 进点时暗道里的人晚一步：等队友先碰上人、把枪线引过去再出来，最多等 4 秒
function tunHold(team, R) {
  const p = R.tun != null && !R.tunGo ? byId(R.tun) : null;
  if (!p || !p.alive) return;
  if (R.tunQ && R.phase === 'gather' && D(p, R.tunQ.h) < 1.5 && !canSeeAnyEnemy(p)) { setTask(p, goTask(R.tunQ.q, R.tunQ.out, R.tunQ.txt, 'auto', { noCover: true })); R.tunQ = null; }
  if (R.phase !== 'go') return;
  const go = canSeeAnyEnemy(p) || G.time - R.goT > 4 || alive(team).every(q => q === p) || alive(team).some(q => q !== p && (canSeeAnyEnemy(q) || G.time - q.lastShotT < 0.8));
  if (go) { R.tunGo = true; p.waitGrp = 0; G.vtun.back[0]++; } else p.waitGrp = G.time + 0.5;
}
// ---- 攻方下完包：派一个人卡住暗道。能从里面看到后巷就站进去，看不到就在点里架住出口 ----
function tunPost(site, cands, free) {
  const T = tunsOf('back', site)[0];
  if (!TUN_ON.post || !T) return null;
  const k = site + 'back', L = tunTiles(T, k), m = L.slice().sort((a, b) => b.n - a.n)[0], out = tpt(T.out);
  if (m && m.n >= 10) { const q = L.filter(q => q.n >= m.n * 0.6).sort((a, b) => b.dh - a.dh)[0]; if (q && free(q)) return { q: { x: q.x, y: q.y, sees: [], d: 0, cs: 2 }, aim: P(q.far.x, q.far.y), label: `占住${T.n}，卡后巷`, in: true }; }
  const q = cands.filter(q => free(q) && losGrid(q.x, q.y, out.x, out.y) && D(q, out) > 3.5).sort((a, b) => b.cs - a.cs || D(a, out) - D(b, out))[0];
  return q ? { q, aim: out, label: `架住${T.n}口` } : null;
}
