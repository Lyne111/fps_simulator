// ======================= v15.0 雷包：谁背、站哪、掉了怎么办 =======================
// 包掉了很难捡回来（捡不回来的回合进攻基本输），所以：
//   背包的人控图时跟在队友身后，不站第一线；集合站最后；开打后等队友在点里站住了才进。
const carrierP = () => G.spike.state === 'carried' ? byId(G.spike.carrier) : null;
const isCarrier = p => G.spike.state === 'carried' && G.spike.carrier === p.id;
// 背包的人要不要保守：残局、只剩最后两个人时照常打
const carryCare = p => isCarrier(p) && alive(p.team).length > 2 && alive(1 - p.team).length > 1;
const bfsMap = pts => { const o = new Float32Array(MW * MH); bfsFrom(pts, o); return o; };
const gridAt = (m, q) => m[(q.y | 0) * MW + (q.x | 0)];

// 第二线：某个队友身后 5–14 格、可能有敌人的地方看不到、离两个点都不太远的位置
function carrySpot(team, mates, foes) {
  const dirt = G.ctl && G.ctl.round === G.round ? G.ctl.T[team].dirt : CTL_INIT.def;
  const home = bfsMap(ATK_SPAWN), dA = bfsMap([SITES.A.entries.main.staging]), dB = bfsMap([SITES.B.entries.main.staging]);
  const front = mates.filter(m => m.task && m.task.pos).map(m => ({ m, at: m.task.pos, d: bfsMap([m.task.pos]) }));
  const c = [];
  for (const w of WALK) {
    if (coverScore(w.x | 0, w.y | 0) < 1 || crowdScore(w.x | 0, w.y | 0) > 5) continue;
    for (const f of front) {
      const d = f.d[w.k];
      if (d < 5 || d > 14 || home[w.k] > gridAt(home, f.at) - 3 || front.some(o => D(o.at, w) < 2)) continue;
      c.push({ x: w.x, y: w.y, m: f.m, sc: Math.max(dA[w.k], dB[w.k]) * 0.5 + d * 0.3 });
      break;
    }
  }
  c.sort((a, b) => a.sc - b.sc);
  let best = null;
  for (const q of c.slice(0, 80)) {
    if (foes.some(f => D(f, q) < 12 || losGrid(f.x, f.y, q.x, q.y))) continue;
    let n = 0;
    for (const i of tilesFrom(q.x, q.y)) n += dirt[i];
    const sc = q.sc + n * 0.25;
    if (!best || sc < best.sc) best = { ...q, sc };
  }
  return best;
}
function carryTask(p, q, label) {
  p.ctrlZone = null;
  setTask(p, goTask(q, q.m.task.pos, label, 'auto', { quiet: true, quietR: 10, carry: q.m.id, noCover: true }));
}
// 集合位往自己出生点方向退几格：背包的人站在队伍后面
function backOf(pt, d) {
  const path = findPath(pt, ATK_SPAWN[0]) || [];
  let c = pt, left = d;
  for (const n of path) {
    const l = D(c, n);
    if (l >= left) { const q = P(lerp(c.x, n.x, left / l), lerp(c.y, n.y, left / l)); return walkP(q.x, q.y) ? q : P(c.x, c.y); }
    left -= l; c = n;
  }
  return P(pt.x, pt.y);
}
// 控图时：身前的队友倒了、或者有人快摸到他这里，就换到别的队友身后
function carryTick(br, team, ps) {
  const c = carrierP();
  if (!c || br.phase !== 'control' || !carryCare(c) || canSeeAnyEnemy(c) || G.time - (br.carryT || -9) < 3) return;
  const foes = contactsFor(c, 4), near = foes.filter(f => travelDist(f, c) < 14 && !ps.some(q => q !== c && travelDist(f, q) < travelDist(f, c) - 2));
  const m = c.task && c.task.carry != null ? byId(c.task.carry) : null;
  if (!near.length && m && m.alive) return;
  const q = carrySpot(team, ps.filter(p => p !== c), foes);
  if (!q || (D(q, c) < 3 && m && m.alive)) return;
  br.carryT = G.time;
  carryTask(c, q, `带包 · 退到 ${q.m.name} 身后`);
  if (!near.length) return;
  G.v15.carryBack++;
  sayOnce(team, c, '包在我这，我往后靠', 'self', 'carry', 12);
  log(`${c.name} 背着包，听到有人往 ${zoneName(c.x, c.y)} 来、前面又没队友 → 退到 ${q.m.name} 身后`, 'call', team);
}

// ---------------- 掉包：攻方 ----------------
// 拿回包是第一目标。默认对面会架着包：没人看得到包就马上捡；有人看着就先站好位、扔道具，再一起上。
const DROP_PREP = 6;   // 最多准备这么久
const dropKnown = team => G.spike.state === 'dropped' && G.time >= G.spike.dropT + procDelay(byId(G.igl[team]));
const seesBomb = (q, b = G.spike) => D(q, b) < 28 && losGrid(q.x, q.y, b.x, b.y);
const isDirty = (team, q) => { const i = WIDX[(q.y | 0) * MW + (q.x | 0)]; return i >= 0 && !!G.ctl && G.ctl.T[team].dirt[i] === 1; };
function onSpikeDrop(t) {
  const s = G.spike;
  s.dropT = G.time; s.dropN = (s.dropN || 0) + 1; s.lostT = -99;
  callSoon(0); callSoon(1);
  G.v15.drop++;
  const br = G.brains[G.atk]; if (br.drop) dropClose(br, false);
}
// 谁可能正看着包：已知的敌人，加上还没确认安全的常见架点；最多两处，角度错开
function dropThreats(team) {
  const b = G.spike, out = [];
  const far = q => out.every(o => D(o, q) > 3 && Math.abs(adiff(ang(b, o), ang(b, q))) > 0.35);
  for (const c of contactsOf(team, 5).sort((x, y) => y.t - x.t)) if (seesBomb(c) && far(c)) out.push({ x: c.x, y: c.y, known: true });
  const L = [...HOLDS.mid]; for (const k of ['A', 'B']) L.push(...HOLDS[k].main, ...HOLDS[k].link, ...HOLDS[k].both.deep, ...CLEAR_PTS[k]);
  for (const h of L.filter(h => D(h, b) > 4 && D(h, b) < 24 && isDirty(team, h) && seesBomb(h)).sort((x, y) => D(x, b) - D(y, b))) {
    if (out.length >= 2) break;
    if (far(h)) out.push({ x: h.x, y: h.y, known: false });
  }
  return out.slice(0, 2);
}
// 包附近、这些位置都看不到的藏身处
function dropHide(p, ths, near, used, maxD = 9) {
  let best = null;
  for (const i of tilesNear(near, maxD)) {
    const w = WALK[i];
    if (used.some(u => D(u, w) < 1.3) || ths.some(t => losGrid(t.x, t.y, w.x, w.y))) continue;
    const sc = travelDist(p, w) + travelDist(w, near) * 1.5 - Math.min(coverScore(w.x | 0, w.y | 0), 2) * 0.5;
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  return best;
}
const tilesNear = (q, r) => { const o = []; for (let y = Math.floor(q.y - r); y <= q.y + r; y++) for (let x = Math.floor(q.x - r); x <= q.x + r; x++) { const i = x >= 0 && y >= 0 && x < MW && y < MH ? WIDX[y * MW + x] : -1; if (i >= 0 && D(WALK[i], q) <= r) o.push(i); } return o; };
// 架枪位：能看到威胁 t、不太近，和队友错开角度
function dropCover(p, t, used) {
  let best = null;
  for (const i of tilesNear(p, 8)) {
    const w = WALK[i], d = D(w, t);
    if (d < 5 || d > 22 || D(w, G.spike) < 1.5 || used.some(u => D(u, w) < 2) || !losGrid(w.x, w.y, t.x, t.y)) continue;
    const sc = travelDist(p, w) - Math.min(coverScore(w.x | 0, w.y | 0), 2) + (used.some(u => Math.abs(adiff(ang(t, u), ang(t, w))) < 0.35) ? 3 : 0);
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  return best;
}
const dropLeft = (p, tl) => tl - runT(p, G.spike) - Math.min(...['A', 'B'].map(s => Math.min(...SITES[s].plantSpots.map(q => runT(G.spike, q))))) - RULES.plantTime;
// 结束这次拿包：参与的人回到原来的任务
function dropClose(br, back) {
  const D0 = br.drop; br.drop = null;
  if (!D0) return;
  for (const [id, t] of D0.back) {
    const p = byId(id);
    if (!p.alive || p.saving || !p.task || !(p.task.drop || p.task.kind === 'pickup')) continue;
    p.waitGrp = 0;
    setTask(p, t && t.kind === 'go' ? { ...t, old: null, startAt: 0 } : goTask(P(p.x, p.y), G.spike, '架住，等下一步', 'walk', { drop: back ? undefined : true }));
  }
}
function dropTake(br, p, t) { if (!br.drop.back.has(p.id)) br.drop.back.set(p.id, p.task && !p.task.drop && p.task.kind !== 'pickup' ? curTask(p) : null); t.drop = true; return t; }
const pickupTask = label => ({ kind: 'pickup', pos: P(G.spike.x, G.spike.y), aim: null, mode: 'run', label });

// v15.7 开打以后，只有进点名单里的人才会接到下包任务。看中路的、断后的人拿到包，也要加进来
function joinExec(br, p) {
  const ex = br.exec, S = SITES[br.site], E = S.entries;
  if (br.midP === p.id) br.midP = null;
  if (br.lurker === p.id) br.lurker = null;
  p.ctrlZone = null;
  if (ex.order.some(e => e.id === p.id)) return false;
  const link = travelDist(p, E.link.choke) < travelDist(p, E.main.choke);
  if (br.groups && !br.groups.main.includes(p.id) && !br.groups.link.includes(p.id)) br.groups[link ? 'link' : 'main'].push(p.id);
  ex.order.push({ id: p.id, at: G.time, sent: true, spot: S.plantSpots.slice().sort((a, b) => D(a, p) - D(b, p))[0] });
  return true;
}

function dropPicked(p) { // 有人捡到包（playerUpdate 里调用）
  const team = p.team, br = G.brains[team], d = br.drop, S = SITES[br.site], T = d ? d.th : [];
  if (d && d.st === 'go' && d.cov.some(c => byId(c.id).alive)) G.v15.teamOK++;
  dropClose(br, true);
  G.v15.got++;
  say(team, p, '包拿到了', 'spike');
  if (br.phase === 'control') { const q = carrySpot(team, alive(team).filter(m => m !== p), contactsOf(team, 4)); if (q) carryTask(p, q, `带包 · 跟在 ${q.m.name} 身后`); }
  else if (br.phase === 'gather') { br.gatherT0 = G.t; const e = br.groups && br.groups.link.includes(p.id) ? 'link' : 'main'; setTask(p, rallyFor(p, S.entries[e].staging, 5, S.entries[e].choke, `带包回集合 ${S.entries[e].name}`, 'run')); }
  else if (br.phase === 'exec' && br.exec && dropLeft(p, timeLeft()) < 0) {
    // 走过去也下不完了：不去白送
    if (!br.dropLate) { br.dropLate = true; G.v15.late++; const r = decideSaves(team, alive(team), SAVE_SPOTS.atk, `${p.name} 捡到包了，但剩 ${Math.ceil(timeLeft())} 秒来不及下了`); if (!r.go.length) br.saving = true; }
  } else if (br.phase === 'exec' && br.exec && joinExec(br, p)) {
    G.v15.pkIn++; p.pkIn = G.round;
    if (!plantTask(br, team, p)) carryWait(br, team, p);
    const go = p.task.kind === 'plant';
    say(team, p, go ? '包在我这，我去下' : '包在我这，点里清了我就下', 'spike');
    log(`${p.name} 本来没跟着进点，现在包在他手里 → ${go ? '直接去下' : '等队友清完就去下'}`, 'call', team);
  } else if (!inRect(p, S.rect)) { const h = dropHide(p, T.length ? T : contactsOf(team, 4), p, []); if (h) setTask(p, goTask(h, T[0] || S.center, '拿到包，先退回掩体', 'run', { noCover: true })); }
}

// v18.1 来不及下包、去找人打的人：先去刚听到、看到人的地方，再去掉包的地方和两个包点（守方多半在那），最后搜能藏人的角落；到了没人就换下一处
function lateSeek(team, br) {
  const K = br.lateGo; if (!K) return;
  const been = (q, t) => K.done.some(d => D(d, q) < 5 && d.t >= t);
  for (const p of alive(team)) {
    if (!K.ids.includes(p.id) || p.saving || canSeeAnyEnemy(p)) continue;
    const t = p.task && p.task.lateGo ? p.task : null, there = t && D(p, t.pos) < 1.5;
    if (there) K.done.push({ x: t.pos.x, y: t.pos.y, t: G.time });
    const c = contactsOf(team, 10).find(c => !been(c, c.t));
    if (t && !there && !(c && G.time - c.t < 1 && D(c, t.pos) > 6)) continue; // 还在路上，也没有别处的新动静
    const q = c || [G.spike, ...Object.values(SITES).map(S => S.center).sort((a, b) => D(a, p) - D(b, p))].find(q => !been(q, 0)) || huntTarget(team, { x: null }, K.done);
    if (!q) continue;
    if (there) G.v180.seek++;
    const w = nearestWalk(q.x, q.y); // 听来的位置可能落在墙里，走不到
    setTask(p, goTask(P(w[0] + 0.5, w[1] + 0.5), q, there ? '这里没人，换个地方找' : '来不及下包，找人打', 'run', { noCover: true, lateGo: true }));
  }
}

// 返回 true = 这一拍先管包，不做别的
function dropAtk(br, team, ps, tl) {
  if (G.spike.state !== 'dropped') { if (br.drop) dropClose(br, true); return false; }
  if (br.phase === 'reset') return false;             // 正在退出来：集合好了再一起去
  if (!dropKnown(team)) return !!br.drop;
  const b = G.spike, now = G.time, zn = zoneName(b.x, b.y), igl = byId(G.igl[team]).name;
  if (br.phase === 'exec' && !(br.drop && br.drop.st === 'go') && resetCheck(br, team, ps, tl, alive(1 - team).length)) { if (br.drop) dropClose(br, false); return true; }
  const near = ps.slice().sort((x, y) => travelDist(x, b) - travelDist(y, b));
  // 来不及捡回来再下包了：买不回枪的人保枪，其余人去找人打
  if (Math.max(...ps.map(p => dropLeft(p, tl))) < 0) {
    if (br.dropLate) { lateSeek(team, br); return true; }
    br.dropLate = true; G.v15.late++; if (br.drop) dropClose(br, false);
    const r = decideSaves(team, ps, SAVE_SPOTS.atk, `包还在 ${zn}，剩 ${Math.ceil(tl)} 秒来不及捡回来下了`);
    if (!r.go.length) { br.saving = true; return true; }
    br.lateGo = { ids: r.go.map(p => p.id), done: [] };
    lateSeek(team, br);
    return true;
  }
  const free = near.filter(p => !canSeeAnyEnemy(p) && G.time >= p.blindUntil);
  let d = br.drop;
  const fresh = () => {
    const D1 = br.drop || { back: new Map(), fail: 0 };
    br.drop = d = { back: D1.back, fail: D1.fail, t0: now, th: dropThreats(team), cov: [] };
  };
  if (d && d.st !== 'late') {
    const g = byId(d.grab);
    if (!g.alive) { d.fail++; d.st = 'again'; }
    else if (d.st === 'go' && now - d.goAt > 7) d.st = 'again';
    else if (d.st === 'grab' && now - d.t0 > 9) d.st = 'again';
    // 正跑过去捡，发现有人架着、自己还没到：改成准备好再上
    else if (d.st === 'grab' && D(g, b) > 3 && contactsOf(team, 1.5).some(c => !c.anon && seesBomb(c))) d.st = 'again';
  }
  if (!d || d.st === 'again') {
    if (!free.length) return true;                    // 都在交火：先打完
    fresh();
    const score = p => travelDist(p, b) + (isHurt(p) ? 8 : 0) + (p.role === 'entry' ? 3 : 0);
    const g = free.sort((x, y) => score(x) - score(y))[0], others = free.filter(p => p !== g && travelDist(p, b) < 32);
    const known = d.th.some(t => t.known), quick = !known && travelDist(g, b) < 5 && now - b.dropT < 3.5;
    d.grab = g.id;
    // 一个人、手里也没道具：等下去没有意义，直接去
    const bare = !others.length && !['flash', 'smoke', 'molly', 'recon'].some(k => g.util[k]);
    if (!d.th.length || quick || bare) {
      d.st = 'grab'; G.v15.grab++;
      setTask(g, dropTake(br, g, pickupTask('捡炸弹')));
      const m = others[0];
      if (m) { const t = d.th[0] || (contactsOf(team, 10)[0]) || MID.choke, q = dropCover(m, t, [b]) || dropHide(m, [], b, [b], 4); if (q) callTask(m, dropTake(br, m, goTask(q, t, `掩护 ${g.name} 捡包`, 'run', { noCover: true, mute: true }))); }
      sayOnce(team, g, '我去捡包', 'spike', 'pick', 5);
      log(`包掉在 ${zn}，${d.th.length ? (quick ? '对面还没架过来' : '没有队友和道具可等') : '附近没有人看着'} → ${g.name} 马上去捡${m ? `，${m.name} 掩护` : ''}`, 'call', team);
      return true;
    }
    // 有人看着：藏到看不见包的地方，等人和道具
    d.st = 'prep'; G.v15.prep++;
    const used = [], T = d.th;
    const h = dropHide(g, T, b, used) || P(g.x, g.y); used.push(h);
    callTask(g, dropTake(br, g, goTask(h, T[0], `准备捡包 · 等队友和道具`, 'auto', { noCover: true, mute: true })));
    others.slice(0, 3).forEach((p, i) => {
      const t = T[i % T.length], q = dropHide(p, T, D(p, b) < 10 ? p : b, used, D(p, b) < 10 ? 6 : 10) || P(p.x, p.y);
      used.push(q); d.cov.push({ id: p.id, t });
      callTask(p, dropTake(br, p, goTask(q, t, `准备抢包 · 架 ${zoneName(t.x, t.y)}`, 'auto', { noCover: true, mute: i > 0 })));
    });
    d.until = now + clamp(dropLeft(g, tl) - 2, 0.5, DROP_PREP);
    const cv = d.cov.map(c => byId(c.id));
    voiceCall(team, `包在${zn}，先别捡，${cv.length ? `${vNames(team, cv)}架好，` : ''}扔了道具${vNames(team, [g])}再捡`);
    log(`指挥 ${igl}：包掉在 ${zn}，${known ? '对面看得到包' : '对面多半会架着包'}（${T.map(t => zoneName(t.x, t.y)).join('、')}）→ ${cv.length ? cv.map(p => p.name).join('、') + ' 先架位，' : ''}道具好了 ${g.name} 再捡`, 'call', team);
    return true;
  }
  const g = byId(d.grab), cov = d.cov.filter(c => byId(c.id).alive);
  if (d.st === 'prep') {
    const all = [g, ...cov.map(c => byId(c.id))];
    for (const p of all) if (D(p, p.task.pos) < 1.5) p.waitGrp = now + 0.6;
    const ready = all.every(p => canSeeAnyEnemy(p) || !p.task.drop || D(p, p.task.pos) < 1.2);
    if (!ready && now < d.until) return true;
    // 道具：先闪最要紧的那一处，烟封另一处；没有闪光就用烟或燃烧，只是猜测有人就先侦察
    const T = d.th = dropThreats(team).length ? dropThreats(team) : d.th, done = new Set(), used = [];
    const give = (type, at, r = 26) => {
      if (!at) return false;
      const p = all.concat(ps).filter(p => p.util[type] && !done.has(p.id) && !p.utilReq.length && D(p, at) < r && !canSeeAnyEnemy(p)).sort((x, y) => (x === g) - (y === g))[0];
      if (!p) return false;
      done.add(p.id); reqUtil(p, type, at, now); used.push({ type, d: D(p, at) }); return true;
    };
    const block = t => { const l = D(b, t), k = Math.max(UTIL.smoke.r + 1.2, l - UTIL.smoke.r - 0.8) / l; const q = P(lerp(b.x, t.x, Math.min(k, 0.95)), lerp(b.y, t.y, Math.min(k, 0.95))); return walkP(q.x, q.y) ? q : P(t.x, t.y); };
    const fl = ps.find(p => p.util.flash && !p.utilReq.length && D(p, T[0]) < 26 && !canSeeAnyEnemy(p));
    const flashed = fl ? give('flash', flashSpot(fl, T, b)) : false;
    if (!T[0].known) give('recon', T[0], 34);
    if (!flashed) { if (!give('smoke', block(T[0]))) give('molly', T[0], 24); }
    else if (T[1]) give('smoke', block(T[1]));
    d.st = 'go'; d.nu = used.length; G.v15.util += used.length;
    d.goAt = now + (used.length ? 0.4 + Math.max(...used.map(u => u.d)) / 16 : 0.1);
    d.log = `${used.length ? used.map(u => UTIL[u.type].name).join('、') + '出手，' : '没有道具，'}`;
    return true;
  }
  if (d.st === 'go') {
    if (!d.cv && now >= d.goAt - 0.15) {
      d.cv = true; const used = [P(b.x, b.y)];
      for (const c of cov) { const p = byId(c.id); if (canSeeAnyEnemy(p)) continue; const q = dropCover(p, c.t, used); if (!q) continue; used.push(q); p.waitGrp = 0; setTask(p, dropTake(br, p, goTask(q, c.t, `抢包 · 架住 ${zoneName(c.t.x, c.t.y)}`, 'run', { noCover: true, cmd: true, grab: true }))); }
    }
    if (!d.gv && now >= d.goAt + (cov.length ? 0.4 : 0)) {
      d.gv = true; g.waitGrp = 0; g.trade = null; g.chase = null;
      setTask(g, dropTake(br, g, pickupTask('趁道具捡包')));
      if (cov.length) G.v15.team++;
      say(team, g, '我捡包，看着我', 'spike');
      log(`${d.log}${cov.length ? cov.map(c => byId(c.id).name).join('、') + ' 一起架住，' : ''}${g.name} 去捡 ${zn} 的包`, 'call', team);
    }
    return true;
  }
  return true;
}

// ---------------- 掉包：守方 ----------------
// 对面一定会来拿包，所以马上二选一，至少坚持 8 秒：
//   架包：附近够两个人、有看得到包的位置 → 从两个角度架住，听到有人来捡再烧
//   放包：过去不划算 → 留一个人听着，其他人趁对面被包拖住，往没人的路推，拿图权
// 包有没有被捡走，只凭看到、听到；一直没人看着，10 秒后就当可能已经被捡走了。
const DROP_KEEP = 8, DROP_BLIND = 10;
const dropDefFree = p => postureFree(p) && !stalled(p) && !p.order && !(p.task && (p.task.cmd || p.task.num)) && G.time >= p.blindUntil;
// 架包的位置：看得到包、不贴着包、已知的敌人看不到、过去的路上不露
function guardSpot(p, b, used, foes, reach) {
  let best = null;
  for (const i of tilesNear(b, 20)) {
    const w = WALK[i], d = D(w, b);
    if (d < 6 || D(w, p) > reach || used.some(u => D(u, w) < 3) || !losGrid(w.x, w.y, b.x, b.y) || isBurnedSpot(p.team, w)) continue;
    const cv = coverScore(w.x | 0, w.y | 0);
    if (cv < 1 || foes.some(f => losGrid(f.x, f.y, w.x, w.y))) continue;
    const sc = travelDist(p, w) - Math.min(cv, 3) * 1.2 + (used.some(u => Math.abs(adiff(ang(b, u), ang(b, w))) < 0.45) ? 5 : 0) + Math.abs(d - 11) * 0.2;
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  return best && travelDist(p, best) <= reach && pathHidden(p, best, foes) ? best : null;
}
// 补枪的人跟着走过去：前顶位置旁边、看得到他的掩体
function followSpot(free, p, pos, foes) {
  let best = null;
  for (const i of tilesNear(pos, 7)) {
    const w = WALK[i];
    if (D(w, pos) < 2.5 || !losGrid(w.x, w.y, pos.x, pos.y) || coverScore(w.x | 0, w.y | 0) < 1) continue;
    for (const q of free) if (q !== p) { const sc = travelDist(q, w); if (sc < 24 && (!best || sc < best.sc)) best = { q, spot: P(w.x, w.y), sc }; }
  }
  return best && pathHidden(best.q, best.spot, foes) ? best : null;
}
function dropDefEnd(br, team, why) {
  const d = br.db; if (!d) return;
  br.db = null; br.dbDone = G.spike.dropN;
  const bad = c => contactsOf(team, 3).filter(q => D(q, c) < 14).length;
  for (const id of d.who) {
    const p = byId(id), t = p.task;
    if (!p.alive || !t || !t.drop) continue;
    // 推出去拿到的图权：没人压过来就留下，守不住就退回原来的架点
    if (t.push && !bad(p) && ps2ok(team, p)) { t.drop = undefined; t.label = '守住拿到的图权'; p.laneT = G.time; continue; }
    const o = d.back.get(id);
    setTask(p, o ? { ...o, old: null, startAt: 0, mode: 'run' } : goTask(P(p.x, p.y), G.spike, '架枪', 'auto'));
  }
  if (why) log(`防守方：${why}`, 'call', team);
}
const ps2ok = (team, p) => alive(team).some(q => q !== p && D(q, p) < 18 && tradeAngle(q, p) <= 2.5);
function dropDefTask(d, p, t) { if (!d.back.has(p.id)) d.back.set(p.id, p.task && p.task.kind === 'go' && !p.task.drop ? curTask(p) : null); d.who.push(p.id); t.drop = true; callTask(p, t); }

function dropDef(br, team, ps) {
  const s = G.spike, now = G.time, d = br.db;
  if (d) {
    const b = d.b, eyes = ps.some(p => now >= p.blindUntil && D(p, b) < 28 && los(p, b) && Math.abs(adiff(p.aim, ang(p, b))) < 1);
    if (eyes) { d.seenT = now; if (s.state !== 'dropped' || s.dropN !== d.n) return dropDefEnd(br, team, '看到包被捡走了，回到原来的防守'); }
    if (contactsOf(team, 1).some(c => D(c, b) < 1.5)) d.nearT = now;
    if (!eyes && d.nearT && now - d.nearT > 2.5) return dropDefEnd(br, team, '有人到过包旁边，按已经捡走算');
    if (!eyes && now - d.seenT > DROP_BLIND && now - d.t0 > DROP_KEEP) return dropDefEnd(br, team, `${Math.round(DROP_BLIND)} 秒没人看着包，按可能已经捡走算`);
    // 打起来了要集合回防：优先听集合的安排
    d.who = d.who.filter(id => { const p = byId(id); return p.alive && p.task && p.task.drop; });
    if (d.k === 'guard') {
      const near = contactsOf(team, 1.5).filter(c => D(c, b) < 4.5);
      if (near.length && !d.burn) {
        const m = ps.find(p => p.util.molly && !p.utilReq.length && D(p, b) < 26 && !canSeeAnyEnemy(p) && !utilClash(p, { type: 'molly', at: b }));
        if (m) { d.burn = true; G.v15.burn++; reqUtil(m, 'molly', P(b.x, b.y), now); say(team, m, '有人来捡包，我烧', 'spike'); log(`${m.name} 听到有人来捡包，燃烧弹烧住包`, 'call', team); }
      }
      const foes = contactsOf(team, 3).filter(c => D(c, b) < 14).length, on = d.who.length;
      if (!on) { br.db = null; br.dbDone = -1; br.dbT = now + 2; return; } // 架包的人都没了或被叫走：过一会儿重新决定
      if (foes >= on + 2 && now - d.t0 > 2) return dropDefEnd(br, team, `来拿包的至少 ${foes} 人，架包的只有 ${on} 人 → 不硬架，退回去`);
    } else for (const id of d.who) {
      const p = byId(id), t = p.task;
      if (!t.push) continue;
      if (contactsOf(team, 3).filter(c => D(c, p) < 14).length >= 2 && !canSeeAnyEnemy(p)) { const o = d.back.get(id); if (o) setTask(p, { ...o, old: null, startAt: 0, mode: 'run', label: '人多，退回来' }); }
    }
    if (now - d.t0 > DROP_KEEP + 7 && d.k === 'give') return dropDefEnd(br, team, '');
    return;
  }
  if (s.state !== 'dropped' || !dropKnown(team) || br.dbDone === s.dropN || (br.dbT || -9) > now || timeLeft() < 12) return;
  if ((br.push && !br.push.done) || br.retake || br.saving) return; // 正在集合回防：先按回防走
  const b = P(s.x, s.y), foes = contactsOf(team, 4), nA = alive(1 - team).length, zn = zoneName(b.x, b.y), name = byId(G.igl[team]).name;
  const free = ps.filter(dropDefFree);
  if (!free.length) return; // 都在交火：打完再说
  const N = { n: s.dropN, b, t0: now, seenT: now, who: [], back: new Map() }, area = a => ps.filter(p => br.area[p.id] === a).length;
  // 架包：每个点至少留一个人
  // 对面剩得少、我方人多：远一点也过去
  const reach = ps.length > nA && nA <= 2 ? 30 : 16, used = [], pick = [], cnt = { A: area('A'), B: area('B'), mid: 9 };
  for (const p of free.filter(p => !isHurt(p) || ps.length <= 2).sort((x, y) => travelDist(x, b) - travelDist(y, b))) {
    if (pick.length >= 2) break;
    const a = br.area[p.id], far = SITES[a] && !inRect(b, SITES[a].rect) && travelDist(p, b) > 14;
    if (far && cnt[a] <= 1 && nA > 1) continue;
    const g = guardSpot(p, b, used, foes, reach); if (!g) continue;
    if (far) cnt[a]--;
    used.push(g); pick.push({ p, g });
  }
  const strong = ps.length >= nA || pick.length >= nA;
  if (pick.length && (pick.length >= 2 || nA <= 2 || ps.length <= 2) && (strong || inRect(b, SITES.A.rect) || inRect(b, SITES.B.rect))) {
    N.k = br.dbK = 'guard'; br.db = N; G.v15.guard++;
    pick.forEach(({ p, g }, i) => dropDefTask(N, p, goTask(g, b, `架包 · ${zn}`, 'auto', { noCover: true, mute: i > 0 })));
    voiceCall(team, `包掉在${zn}，他们肯定要来拿，${vNames(team, pick.map(o => o.p))}架住`);
    log(`指挥 ${name}：包掉在 ${zn}，对面一定会来拿 → ${pick.map(o => o.p.name).join('、')} ${pick.length > 1 ? '从两个角度' : ''}架住包，其余人留意另一边`, 'call', team);
    return;
  }
  // 放包：挑一条没人的路推出去，要有人能补枪；人数不能吃亏
  if (ps.length >= nA && ps.length >= 3) {
    const L = [['mid', MID.forward, '中路'], ['A', SITES.A.forward, SITES.A.entries.main.name], ['B', SITES.B.forward, SITES.B.entries.main.name]]
      .filter(([k, F]) => !(k === 'mid' && MID_UP) && D(F.pos, b) > 9 && !contactsOf(team, 6).some(c => D(c, F.pos) < 14)).map(([k, F, nm]) => {
        const p = free.filter(p => !isHurt(p) && (br.area[p.id] === k || !SITES[br.area[p.id]] || cnt[br.area[p.id]] > 1) && pathHidden(p, F.pos, foes)).sort((x, y) => travelDist(x, F.pos) - travelDist(y, F.pos))[0];
        const bd = p && travelDist(p, F.pos) < 22 && (fwdBuddySpot(free, p, F.pos) || followSpot(free, p, F.pos, foes));
        return bd ? { p, F, nm, bd, sc: travelDist(p, F.pos) - D(F.pos, b) * 0.3 } : null;
      }).filter(Boolean).sort((x, y) => x.sc - y.sc);
    const o = L[0];
    if (o) {
      N.k = br.dbK = 'give'; br.db = N; G.v15.give++;
      const ear = free.filter(p => p !== o.p && p !== o.bd.q).sort((x, y) => travelDist(x, b) - travelDist(y, b))[0];
      dropDefTask(N, o.p, goTask(o.F.pos, o.F.aim, `趁他们拿包 · 推 ${o.nm}`, 'walk', { push: true }));
      dropDefTask(N, o.bd.q, goTask(o.bd.spot, o.F.pos, `跟着推 ${o.nm}，给 ${o.p.name} 补枪`, 'walk', { noCover: true, mute: true, push: true }));
      if (ear && ear.task && ear.task.pos) dropDefTask(N, ear, goTask(ear.task.pos, ear.task.aim, `听着 ${zn} 的包`, 'auto', { noCover: true, mute: true }));
      voiceCall(team, `包在${zn}，不过去抢，${vNames(team, [o.p, o.bd.q])}趁机推${o.nm}`);
      log(`指挥 ${name}：包掉在 ${zn}，过去架包不划算 → 放包，${o.p.name}、${o.bd.q.name} 趁对面忙着拿包推 ${o.nm} 拿图权${ear ? `，${ear.name} 听着包那边` : ''}`, 'call', team);
      return;
    }
  }
  br.dbDone = s.dropN; G.v15.stay++;
  log(`指挥 ${name}：包掉在 ${zn}，架不到包、也没有安全的路可以推 → 守住原来的位置，等对面来拿`, 'call', team);
}
