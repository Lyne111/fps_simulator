// ======================= v15.5 按图权下包：谁来下、下在哪、谁架哪里、停不停手 =======================
// 只用本队知道的：图权格子图（可疑的格子）、处理过的报点、自己人的位置和血量。

// ---- 候选：包点里所有能下的格子 ----
const PLANTS = {};
function plantList(site) {
  const key = MAP_ID + site;
  if (PLANTS[key]) return PLANTS[key];
  const S = SITES[site], v = site === 'A' ? 1 : 2, back = new Set(CZ[CZ_OF[S.zone + ':b']].tiles);
  return (PLANTS[key] = WALK.filter(w => plantZ[w.k] === v).map(w => {
    const vis = tilesFrom(w.x, w.y); let b = 0;
    for (const i of vis) if (back.has(i)) b++;
    return { x: w.x, y: w.y, half: halfAt(w.x, w.y), vis, back: b, sees: S.retake.filter(u => losGrid(u.x, u.y, w.x, w.y)).length };
  }));
}
// 守包位里平均有多少看不到蹲着拆包的人（算得慢，用到才算）
function plantHide(q, site) {
  if (q.hide === undefined) { const C = ppCands(q, site), R = defRing(q); q.hide = C.length && R.length ? 1 - C.reduce((n, w) => n + ringSeen(w, R), 0) / (C.length * R.length) : 0; }
  return q.hide;
}
const plantAt = (site, p) => plantList(site).slice().sort((a, b) => D(a, p) - D(b, p))[0];
const BACK_OK = 2; // 后半最多有这么多格看得到，就算后点看不见
const noBackSpot = site => !plantList(site).some(q => q.half === 'f' && q.back <= BACK_OK);

// ---- 看得到这个格子、又没确认安全的地方 ----
// 目标区域本身已经清过，剩下的零星格子不算
const expTile = (br, dirt, q, i, side) => dirt[i] && !(side && side !== 'in' && TILE_CZ[i] >= 0 && CZ[TILE_CZ[i]].k === br.site + side) && D(WALK[i], q) < 26 && !(TILE_CZ[i] >= 0 && CZ[TILE_CZ[i]].site === br.site && (br.goal === 'full' || CZ[TILE_CZ[i]].half === 'f'));
function spotExp(team, q, side) { // side：下完要守的那一侧，本来就要看得到，不算
  const dirt = G.ctl.T[team].dirt, br = G.brains[team]; let n = 0;
  for (const i of q.vis) if (expTile(br, dirt, q, i, side)) n++;
  return n;
}
function expZones(team, q, side) {
  const dirt = G.ctl.T[team].dirt, br = G.brains[team], m = {};
  for (const i of q.vis) if (TILE_CZ[i] >= 0 && expTile(br, dirt, q, i, side)) { const n = CZ[TILE_CZ[i]].n; m[n] = (m[n] || 0) + 1; }
  return Object.keys(m).filter(k => m[k] >= 3).sort((a, b) => m[b] - m[a]);
}
const EXP_OK = 4;

// ---- 下在哪，和守哪里一起定 ----
// 返回 { q, side, clean }：side 是下完守哪里（in / main / link）
function plantPick(br, team, c, any) {
  const site = br.site, recent = contactsOf(team, 4), near6 = contactsOf(team, 6), front = br.goal === 'front';
  const mates = alive(team).filter(p => p !== c), nA = mates.length + 1, nD = alive(1 - team).length;
  const safe = q => recent.every(e => !losGrid(e.x, e.y, q.x, q.y) || smokeBlocks(e.x, e.y, q.x, q.y));
  const burn = q => { const m = inMolly({ x: q.x, y: q.y, team }); return m ? (m.t1 - G.time) * RULES.runSpeed : 0; };
  const minB = front ? Math.min(...plantList(site).filter(q => q.half === 'f').map(q => q.back)) : 0;
  const L = plantList(site).filter(q => (!front || q.half === 'f') && (any || safe(q))).map(q => {
    const exp = spotExp(team, q), back = front ? Math.max(0, q.back - BACK_OK) : 0;
    const up = front && keySees(site, q); // v16.3 后点矮墙看得到
    const thr = near6.reduce((m, e) => Math.min(m, D(e, q)), 99);
    return { q, exp, clean: exp <= EXP_OK && !back && safe(q), go: travelDist(c, q) - Math.min(thr, 10) * 0.6 + burn(q) + (safe(q) ? 0 : 8), bad: exp * 0.25 + (back ? 6 + (q.back - minB) * 0.2 : 0) + (up ? 2.5 : 0) };
  });
  if (!L.length) return null;
  const sc = o => o.go + (any ? o.bad * 0.5 : o.bad) + (!any && o.clean ? -6 : 0);
  L.sort((a, b) => sc(a) - sc(b));
  const top = L.filter(o => sc(o) < sc(L[0]) + 6).slice(0, 12);
  // 下完退到点外：那条路在自己手里，外面看得见包
  for (const o of top) {
    const s = !any && mates.length && nA === nD ? outWhy(team, o.q, site, mates, nA, nD) : '';
    o.side = s || 'in';
    if (s) { const e = spotExp(team, o.q, s); o.bad -= (o.exp - e) * 0.25; o.clean = o.clean || (e <= EXP_OK && !(front && o.q.back > BACK_OK) && safe(o.q)); }
    o.s = sc(o) + (s ? -1.5 : 0) + (o.q.sees && plantHide(o.q, site) > 0.23 ? 4 : 0);
  }
  top.sort((a, b) => a.s - b.s);
  top[0].noHid = front && !L.some(o => o.q.back <= BACK_OK); // 现在能用的格子后点都看得到
  return top[0];
}

// ---- 会从哪里来人 ----
// 看得到下包位置、又挨着可疑格子的地方：敌人要看到下包的人，得从这里露出来。不要后点时后点那边排第一
function comeFrom(team, br, spot) {
  const dirt = G.ctl.T[team].dirt, out = [], bk = br.goal === 'front';
  const L = [];
  for (const i of tilesFrom(spot.x, spot.y)) {
    const w = WALK[i], d = D(w, spot);
    if (d < 2 || d > 18) continue;
    let n = 0, b = 0;
    for (const j of tilesNear(w, 3)) if (dirt[j] && losGrid(WALK[j].x, WALK[j].y, w.x, w.y)) { n++; const z = TILE_CZ[j]; if (z >= 0 && CZ[z].site === br.site && CZ[z].half === 'b') b++; }
    if (n >= 3) L.push({ x: w.x, y: w.y, back: b >= 3, sc: Math.min(n, 12) + (bk && b >= 3 ? 12 : 0) - d * 0.4 });
  }
  L.sort((a, b) => b.sc - a.sc);
  for (const q of L) { if (out.length >= 3) break; if (out.every(o => D(o, q) > 5 && Math.abs(adiff(ang(spot, o), ang(spot, q))) > 0.5)) out.push(q); }
  return out;
}
const placeName = q => { const z = TILE_CZ[WIDX[(q.y | 0) * MW + (q.x | 0)]]; return z >= 0 ? CZ[z].n : zoneName(q.x, q.y); }; // 包点里说清前半还是后半
const comeName = q => q.back ? '后点' : placeName(q);
const covFree = p => p.alive && p.task && p.task.kind === 'go' && !p.task.lurk && !p.task.drop && !p.task.cmd && !p.task.fk && !p.task.stop && !canSeeAnyEnemy(p) && !p.chase && !stalled(p) && G.time - p.lastShotT > 0.8 && !(p.trade && G.time < p.trade.until);
// 每个方向派一个人架住：两秒多能走到、看得到那里的掩体
function planCover(br, team, c, ps, spot, L = comeFrom(team, br, spot), used = [P(spot.x, spot.y)]) {
  const out = [];
  let free = ps.filter(p => p !== c && covFree(p) && D(p, spot) < 18);
  for (const ex of L) {
    let best = null;
    for (const p of free) for (const i of tilesNear(p, 9)) {
      const w = WALK[i], d = D(w, ex);
      if (d < 3 || d > 18 || !losGrid(w.x, w.y, ex.x, ex.y) || used.some(u => D(u, w) < 1.8) || crowdScore(w.x | 0, w.y | 0) > 5) continue;
      const sc = travelDist(p, w) - Math.min(coverScore(w.x | 0, w.y | 0), 2) * 1.2 + (isHurt(p) ? 3 : 0);
      if (!best || sc < best.sc) best = { p, q: P(w.x, w.y), sc };
    }
    if (!best || runT(best.p, best.q) > 3.2) continue;
    used.push(best.q); free = free.filter(p => p !== best.p);
    out.push({ p: best.p, q: best.q, ex });
  }
  return { dirs: L, items: out };
}
// v15.6 有方向空着（没派到人、倒下了、被叫走了）：有空的人就补上，守包位往后放
function coverFill(br, team, c, ps, spot) {
  const v = br.cov;
  if (!v || c.planting || G.time - v.rt < 0.5) return;
  v.rt = G.time;
  v.W = v.W.filter(o => { const q = byId(o.id); return q.alive && q.task && q.task.cv; });
  const miss = v.dirs.filter(d => !v.W.some(o => o.ex === d));
  if (!miss.length) return;
  const cv = planCover(br, team, c, ps.filter(p => p.task && !p.task.cv && !['lead', 'cover'].includes(p.task.clr)), spot, miss, [P(spot.x, spot.y), ...v.W.map(o => byId(o.id).task.pos)]);
  for (const o of cv.items) { v.W.push({ id: o.p.id, ex: o.ex }); G.v15.cvFill++; coverTask(o); }
}
const coverTask = o => setTask(o.p, goTask(o.q, o.ex, `架${o.ex.back ? '' : '住 '}${comeName(o.ex)}`, 'run', { noCover: true, hold: true, pre: true, cv: true, ris: [] }));
// 会来人的方向架好了没有；最多等两秒，后点（或者最要紧的方向）还没人到位再多等一秒
function coverGate(br, p) {
  const v = br.cov;
  if (!v || !v.W.length || clearSkip(br, p.team, p)) return true;
  if (!v.t0) v.t0 = G.time;
  const at = o => { const q = byId(o.id); return q.alive && q.task && q.task.cv && D(q, q.task.pos) < 0.8; }, w = G.time - v.t0;
  if (w < 2 ? !v.W.every(at) : w < 3 && !v.W.some(at)) return false;
  if (!v.done) { v.done = true; G.v15.cvN++; G.v15.cvY += v.W.filter(o => { const q = byId(o.id); return q.alive && q.task && q.task.cv && D(q, q.task.pos) < 1; }).length; G.v15.cvD += v.n; }
  return true;
}

// ---- 走过去的路上，位置变得不安全就换 ----
function spotTick(br, team, c) {
  if (!c || !c.alive || c.planting || !c.task || c.task.kind !== 'plant' || fakeOn(br) || G.time - (br.spT || -9) < 0.5) return;
  br.spT = G.time;
  const at = c.task.pos, cs = contactsOf(team, 2).filter(e => !e.anon && losGrid(e.x, e.y, at.x, at.y) && !smokeBlocks(e.x, e.y, at.x, at.y));
  // 有队友正对着他：不用换
  const open = cs.filter(e => e.id == null || !alive(team).some(q => q !== c && sees(q, byId(e.id))));
  if (!open.length) return;
  const o = plantPick(br, team, c, false);
  if (!o || D(o.q, at) < 1 || runT(c, o.q) > 3.5) return;
  G.v15.spMove++;
  log(`${c.name} 原来要下的位置会被 ${zoneName(open[0].x, open[0].y)} 的人看到 → 换到 ${placeName(o.q)} 他看不到的地方下`, 'call', team);
  plantTask(br, team, c, o.q);
}
const sees = (q, e) => !!e && !!e.alive && !!q.alive && !!e.spot[q.id] && !!e.spot[q.id].vis;

// ---- 看见人了：停手还是继续下 ----
// 返回继续下的理由；空 = 停手
function keepPlant(p, t) {
  const left = RULES.plantTime - p.plantProg, d = D(p, t), him = !!(t.spot[p.id] && t.spot[p.id].vis);
  if (!him && d > 7) return '他没发现我';
  if (timeLeft() < RULES.plantTime + 2) return '再停就没时间了';
  if (alive(p.team).some(q => q !== p && D(q, t) < 24 && sees(q, t) && G.time >= q.blindUntil && !q.reloadUntil)) return '队友正和他打';
  // 他要多久才能打死我：反应、枪、距离，加上我的血
  const w = WEAPONS[t.weapon], kill = (him ? 0.3 : 0.7) + (p.hp + p.armor * 0.5) / (w.type === 'sniper' ? 150 : 100) * (0.5 + d * 0.05);
  // v15.7 下包时不能还手：还差 1 秒以上就别硬扛（实测多半被打死，不如停手打）
  return left < Math.min(kill, 1) ? '马上就下好了' : '';
}

// ---- 交包：附近有人血更低，让他下，血多的人架枪 ----
const PASS_HP = 25;
// 路上有敌方的烟或火要等，来不及
const passPath = (q, c) => {
  const path = findPath(q, c);
  if (!path || fireLen(q, path) > 0) return false;
  return !G.smokes.some(s => s.on && s.team !== q.team && path.some((w, i) => { const a = i ? path[i - 1] : q; return segDist(s.x, s.y, a.x, a.y, w.x, w.y) < s.r + 0.3; }));
};
function passTick(br, team, ps, c) {
  const now = G.time, k = br.pass;
  if (!k || k.r !== G.round) {
    if (!c || !c.alive || c.planting || !c.task || c.task.kind !== 'plant' || br.fake || canSeeAnyEnemy(c) || ps.length < 2) return false;
    if (timeLeft() < runT(c, c.task.pos) + RULES.plantTime + 12 || contactsOf(team, 3).some(f => D(f, c) < 14 || inRect(f, SITES[br.site].rect))) return false;
    const b = ps.filter(q => q !== c && q.role !== 'awp' && q.hp < 70 && q.hp <= c.hp - PASS_HP && covFree(q) && !q.task.cv && travelDist(q, c) <= 8 && passPath(q, c)).sort((x, y) => x.hp - y.hp)[0];
    if (!b) return false;
    br.pass = { r: G.round, a: c.id, b: b.id, t: now, st: 'go' };
    G.v15.pass++;
    setTask(c, goTask(c, SITES[br.site].center, `把包交给 ${b.name}`, 'walk', { noCover: true, drop: true, pass: true }));
    setTask(b, goTask(c, SITES[br.site].center, '去接包，我来下', 'run', { noCover: true, drop: true, pass: true }));
    say(team, c, `${b.name}你血少，你来下，我架枪`, 'spike');
    log(`${b.name} 只剩 ${Math.ceil(b.hp)} 血，${c.name} 有 ${Math.ceil(c.hp)} → 把包交给 ${b.name} 去下，血多的架枪`, 'call', team);
    return true;
  }
  if (k.st !== 'go') return false;
  const a = byId(k.a), b = byId(k.b), end = () => { k.st = 'done'; for (const p of [a, b]) if (p.alive && p.task && p.task.pass) { p.task.drop = false; p.task.pass = false; } };
  if (!a.alive || !b.alive || !isCarrier(a) || canSeeAnyEnemy(a) || canSeeAnyEnemy(b) || now - k.t > 4) {
    end();
    if (a.alive && isCarrier(a) && !plantTask(br, team, a)) carryWait(br, team, a);
    return true;
  }
  if (D(a, b) > 1.6) { k.near = 0; return true; }
  if (!k.near) { k.near = now; return true; }
  if (now - k.near < 0.5) return true;
  end(); G.spike.carrier = b.id; G.v15.passOK++;
  if (br.exec) { joinExec(br, b); for (const e of br.exec.order) if (e.id === a.id || e.id === b.id) e.sent = true; }
  br.pre = null; br.cov = null;
  if (!plantTask(br, team, b)) carryWait(br, team, b);
  return true;
}

// ---- v15.6 停手以后：对方缩回去了不马上接着下，先架住他会出来的地方 ----
const CUT_HOLD = 1.8;
function cutHold(p) {
  const k = p.cutK, now = G.time;
  if (!k) return false;
  const e = byId(k.id);
  if (k.r !== G.round || !e.alive || now > k.until || timeLeft() < RULES.plantTime + 2.5 || D(p, k.at) > 1.2 || alive(p.team).some(q => q !== p && (sees(q, e) || (D(q, k) < 16 && q.speed < 0.5 && Math.abs(adiff(q.aim, ang(q, k))) < 0.3 && losGrid(q.x, q.y, k.x, k.y))))) { p.cutK = null; return false; }
  return true;
}

// ---- v15.6 强攻时看中路的哨卫：有人冲进点，或者开打两秒半后，从小路跟进 ----
function midFollow(br, team) {
  if (br.midP == null) return;
  const p = byId(br.midP), ex = br.exec, S = SITES[br.site];
  if (!p.alive) { br.midP = null; return; }
  if (tnOn(G.brains[team]) && p.task && p.task.tn) return; // 在中路暗道里：由 tunTick 放他走
  if (canSeeAnyEnemy(p) || !ex.in && G.time < ex.goAt + 2.5) return;
  br.midP = null; p.ctrlZone = null; G.v15.midF++;
  setTask(p, goTask(S.entries.link.choke, S.center, `从${S.entries.link.name}跟进`, 'auto'));
  say(team, p, `中路没动静，我从${S.entries.link.name}跟`, 'self');
  log(`${p.name} 看完中路，${ex.in ? '有人冲进点了' : '大部队开打了'} → 从${S.entries.link.name}跟进`, 'call', team);
}
