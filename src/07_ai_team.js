// ======================= 团队 AI（指挥） =======================
const PLAN_NAMES = { rush: '快攻', exec: '道具爆弹', split: '分推夹击', default: '默认控图', fake: '假打转点' };
const other = s => (s === 'A' ? 'B' : 'A');
const roleP = (ps, role) => ps.find(p => p.role === role);
const reqUtil = (p, type, at, time) => { if (p && p.alive && p.util[type] > 0) p.utilReq.push({ type, at, time }); };
const timeLeft = () => RULES.roundTime - G.t;
// 集合时彼此错开站位（往身后方向排开）
const SPREAD = [[0, 0], [-1, 1], [1, 1], [0, 2], [-1, 2.5], [1, 2.5]];
const rallyTask = (pt, i, aim, label, mode, extra) => goTask(spread(pt, i), aim, label, mode, { ...extra, rally: true });
// v15 一组人去集合：背包的人站在最后面
const carrierLast = ps => [...ps].sort((a, b) => isCarrier(a) - isCarrier(b));
const rallyFor = (p, pt, ...a) => rallyTask(isCarrier(p) && carryCare(p) ? backOf(pt, 3) : pt, ...a);
// v14.4 集合位分完以后再错一次：避开所有队友（包括抢图位、佯攻的人）的位置，相隔 1.3 格，窄的地方退回 0.9 格
function unstack(team) {
  const ps = alive(team).filter(p => p.task && p.task.kind === 'go' && p.task.pos);
  if (!ps.some(p => p.task.rally && !p.task.sp)) return;
  for (const p of ps) {
    const t = p.task;
    if (!t.rally || t.sp) continue;
    t.sp = true;
    const T = ps.filter(q => q !== p && (!q.task.rally || q.task.sp)).map(q => q.task.pos), o = t.pos;
    const free = (q, g) => T.every(u => D(u, q) >= g);
    if (free(o, 1.3)) continue;
    const L = [];
    for (let y = Math.floor(o.y) - 4; y <= o.y + 4; y++) for (let x = Math.floor(o.x) - 4; x <= o.x + 4; x++) {
      const q = P(x + 0.5, y + 0.5);
      if (walk(x, y) && D(q, o) < 4 && clearLine(o.x, o.y, q.x, q.y) && !(t.aim && losGrid(q.x, q.y, t.aim.x, t.aim.y) && !losGrid(o.x, o.y, t.aim.x, t.aim.y))) L.push(q); // 原来藏着的，挪完也得藏着
    }
    L.sort((a, b) => D(a, o) - D(b, o));
    const q = L.find(q => free(q, 1.3)) || (free(o, 0.9) ? null : L.find(q => free(q, 0.9)));
    if (q) { t.pos = q; G.v14.unst++; }
  }
}
function spread(pt, i) {
  // v14.2 每个序号的位置都不一样：贴墙时原来的偏移会缩到一起，改在旁边另找一格
  const ok = q => walkP(q.x, q.y) && walkP(q.x + 0.3, q.y) && walkP(q.x - 0.3, q.y), used = [];
  for (let j = 0; j <= i % SPREAD.length; j++) {
    const [dx, dy] = SPREAD[j], L = [1, 0.6, 0.3].map(k => P(pt.x + dx * k, pt.y + dy * k));
    for (const r of [1, 1.6, 2.3, 3]) for (let a = 0; a < 8; a++) L.push(P(pt.x + Math.cos(a * Math.PI / 4) * r, pt.y + Math.sin(a * Math.PI / 4) * r));
    used.push(L.find(q => ok(q) && used.every(u => D(u, q) >= 0.9) && clearLine(pt.x, pt.y, q.x, q.y)) || P(pt.x, pt.y));
  }
  return used[used.length - 1];
}

// ---------------- 进攻 ----------------
// v14.1 控图位：先挑能在掩体边 peek 的藏身点，没有再用原来的控图位（那里不 peek，靠听）
const ctrlSpot = (k, used) => { const ok = h => used.every(u => D(u, h) > 2); return PEEKS[k].find(ok) || CTRL_SPOTS[k].hold.find(ok) || CTRL_SPOTS[k].hold[0]; };
function initAttack(br, team) {
  const ps = alive(team);
  const mem = G.mem[team];
  const econ = br.econ;
  let w = { rush: 1, exec: 1.6, split: 1.6, default: 2.4, fake: 0.6 };
  if (econ === 'eco') w = { rush: 2.5, exec: 0, split: 1, default: 1, fake: 0 };
  if (econ === 'pistol') w = { rush: 1.2, exec: 1.2, split: 1.6, default: 1, fake: 0.3 };
  const aggr = ps.reduce((s, p) => s + p.st.aggr, 0) / ps.length / 100;
  w.rush *= 0.6 + aggr; w.default *= 1.4 - aggr * 0.6;
  // 连续失败的战术降低权重
  if (mem.lastPlan && mem.lastResult === 'loss') w[mem.lastPlan] *= 0.45;
  br.plan = wpick(Object.entries(w).map(([v, x]) => ({ v, w: x })));
  // 选点：避开最近失败的点，偏向对手防守薄弱处
  const sa = 1 + (mem.siteLoss.B - mem.siteLoss.A) * 0.25 + (mem.defStack.B - mem.defStack.A) * 0.2;
  br.site = rng() < clamp(sa / 2, 0.2, 0.8) ? 'A' : 'B';
  br.phase = 'setup'; br.saveChecked = false; br.phaseT = 0; br.groups = null; br.exec = null; br.decided = false; br.didReset = false; br.resetT = 0;
  // 进攻节奏（v11.2）：每个战术有一个计划的开打时间，越保守的队伍越晚；读秒时由 attackClock 兜底
  { const slow = 1.15 - aggr * 0.3;
    br.execAt = br.plan === 'rush' ? 0 : br.plan === 'exec' ? rr(26, 48) * slow : br.plan === 'split' ? rr(30, 52) * slow : 0;
    br.fakeAt = rr(28, 46) * slow;
    br.decideBy = rr(38, 62) * slow;
    br.lateCall = false; br.waitLog = false; }
  // 携包者：哨卫/控场优先
  const carrier = roleP(ps, 'sent') || roleP(ps, 'ctrl') || ps[ps.length - 1];
  G.spike = { state: 'carried', carrier: carrier.id, x: carrier.x, y: carrier.y, site: null, plantT: 0, defProg: 0, defuser: null };
  br.lurker = null;
  const S = SITES[br.site];
  if (br.plan === 'rush') {
    carrierLast(ps).forEach((p, i) => setTask(p, rallyFor(p, S.entries.main.staging, i, S.entries.main.choke, `快攻集合 ${S.entries.main.name}`, 'run')));
    br.groups = { main: ps.map(p => p.id), link: [] };
    br.phase = 'gather'; br.gatherT = 0;
  } else if (br.plan === 'exec' || br.plan === 'split') {
    assignGroups(br, ps, br.plan === 'split' ? 2 : 0);
    br.phase = 'gather'; br.gatherT = 0;
  } else if (br.plan === 'fake') {
    // 假打：两人带道具去另一个点跑动出声，其余人静步摸到真正要打的点
    const F = SITES[other(br.site)];
    const ctrl = roleP(ps, 'ctrl'), fl = ps.find(p => p !== ctrl && p.util.flash && p.role !== 'entry' && G.spike.carrier !== p.id);
    const fakers = [ctrl, fl].filter(Boolean);
    br.fakers = fakers.map(p => p.id);
    for (const [i, p] of fakers.entries()) setTask(p, rallyTask(F.entries.main.staging, i, F.entries.main.choke, `佯攻 ${F.entries.main.name}（跑动出声）`, 'run'));
    carrierLast(ps.filter(p => !fakers.includes(p))).forEach((p, i) => setTask(p, rallyFor(p, S.entries.main.staging, i, S.entries.main.choke, `静步摸向 ${S.entries.main.name}`, 'walk')));
    br.phase = 'fake'; br.fakeT = null; br.shift0 = G.rinfo.shift;
  } else {
    // 默认：分散控图
    const spots = shuffle(['Amain', 'Bmain', 'mid', rng() < 0.5 ? 'Awin' : 'Bgar']);
    const order = [...ps].sort((a, b) => (a.role === 'entry' ? -1 : 0) - (b.role === 'entry' ? -1 : 0));
    order.splice(order.indexOf(carrier), 1); // v15 背包的人不占控图位，最后安排在队友身后
    const usedSpots = [];
    order.forEach((p, i) => {
      const k = i < 4 ? spots[i] : (rng() < 0.5 ? 'Amain' : 'Bmain');
      // 保守控图：贴着掩体、对面纵深看不到的位置，静步进场
      const c = ctrlSpot(k, usedSpots);
      usedSpots.push(c);
      setTask(p, goTask(c, c.aim, `控图 ${CTRL_SPOTS[k].name}（${c.to ? '藏着听' : '掩体位'}）`, 'auto', { jiggle: true, quiet: true, lane: k, peek: c.to ? c : null }));
      p.ctrlZone = k;
    });
    { const q = carrySpot(team, order, []); if (q) carryTask(carrier, q, `带包 · 跟在 ${q.m.name} 身后`); else { order.push(carrier); const c = ctrlSpot('mid', usedSpots); setTask(carrier, goTask(c, c.aim, '控图 中路', 'auto', { quiet: true, lane: 'mid' })); } }
    // 侦察者开局探点
    const ini = roleP(ps, 'init');
    if (ini && rng() < 0.35) {
      const z = ini.ctrlZone === 'Bmain' || ini.ctrlZone === 'Bgar' ? 'B' : ini.ctrlZone === 'mid' ? pick(['A', 'B']) : 'A';
      reqUtil(ini, 'recon', SITES[z].recon, G.time + rr(14, 22)); // 决策窗口前探点，信息还新鲜
    }
    const lurk = ps.find(p => p.ctrlZone === 'Awin' || p.ctrlZone === 'Bgar');
    if (lurk && lurk.st.sense > 70 && rng() < 0.6) br.lurker = lurk.id;
    br.phase = 'control';
    br.spaceAt = rr(12, 20); br.space = null;
  }
  setupAtkDefault(br, team, ps);
  G.clearPts[team] = [...CLEAR_PTS.A, ...CLEAR_PTS.B];
  voiceCall(team, br.plan === 'default' ? '这把打默认，先拿信息' : br.plan === 'fake' ? `先在${other(br.site)}假打，转${br.site}` : br.plan === 'rush' ? `这把快攻${br.site}` : `这把打${br.site}`);
  log(`进攻方战术：${PLAN_NAMES[br.plan]}${br.plan === 'default' ? '' : ' · ' + br.site + ' 点'}`, 'call', team);
}
// ---- 做默认：回合开始按预定战术用道具抢下几个关键区域，然后贴掩体架枪等候 ----
// default：全图四个区域；exec/split：只抢通往目标点的路（不用烟，烟留给进点）；fake：佯攻那一侧大张旗鼓；rush：不做
function setupAtkDefault(br, team, ps) {
  br.dl = [];
  if (br.plan === 'rush') return;
  const lane = s => s + 'main';
  let zones = [];
  if (br.plan === 'default') zones = ps.filter(p => p.ctrlZone).map(p => ({ id: p.id, k: p.ctrlZone, hold: true }));
  else {
    const want = [lane(br.site)];
    if (br.plan === 'split') want.push('mid');
    if (br.plan === 'fake') want[0] = lane(other(br.site));
    for (const k of want) {
      if (!CTRL_SPOTS[k] || !CTRL_SPOTS[k].hold.length) continue;
      const pool = br.plan === 'fake' ? ps.filter(p => (br.fakers || []).includes(p.id)) :
        ps.filter(p => br.groups && (k === 'mid' ? br.groups.link : br.groups.main).includes(p.id));
      const p = (pool.length ? pool : ps).filter(q => G.spike.carrier !== q.id && !zones.some(z => z.id === q.id)).sort((a, b) => b.st.aggr - a.st.aggr)[0];
      if (!p) continue;
      const c = ctrlSpot(k, []);
      setTask(p, goTask(c, c.aim, `默认：抢 ${CTRL_SPOTS[k].name}`, br.plan === 'fake' ? 'run' : 'auto', { jiggle: true, quiet: br.plan !== 'fake', lane: k, dflt: true, peek: c.to ? c : null }));
      zones.push({ id: p.id, k, hold: false });
    }
  }
  // 道具预算：全队最多 2 个，闪光/侦察优先；离控图位近了再丢
  let budget = 2;
  const order = shuffle(zones.slice()).sort((a, b) => (a.k === 'mid' ? -1 : 0) - (b.k === 'mid' ? -1 : 0));
  for (const z of order) {
    const p = byId(z.id), C = CTRL_SPOTS[z.k];
    const util = budget > 0 ? (p.util.flash ? 'flash' : p.util.recon ? 'recon' : null) : null;
    if (util) budget--;
    br.dl.push({ id: z.id, k: z.k, util, at: C.hold[0].aim, spot: P(p.task.pos.x, p.task.pos.y), done: false, arr: false });
  }
  G.rinfo.atkDef = br.dl.length;
}
function atkDefaultTick(br, team) {
  if (!br.dl || !br.dl.length || G.spike.state === 'planted') return;
  for (const z of br.dl) {
    const p = byId(z.id);
    if (!p.alive) continue;
    // v14.3 不知道那边有没有人就不闪：先用侦察，没有侦察就静步占位，闪光留到进点
    if (!z.done && z.util === 'flash' && G.t > 2 && D(p, z.spot) < 9 && !flashFoes(p, z.at, 16).length) {
      if (p.util.recon) z.util = 'recon';
      else { if (D(p, z.spot) < 1.5) { z.done = true; G.v14.flKeep++; } continue; }
    }
    if (!z.done && z.util && G.t > 2 && D(p, z.spot) < 9) {
      z.done = true;
      const at = z.util === 'recon' ? P(lerp(z.spot.x, z.at.x, 1.6), lerp(z.spot.y, z.at.y, 1.6)) : z.at;
      reqUtil(p, z.util, walkP(at.x, at.y) ? at : z.at, G.time);
      G.rinfo.defUtilA = (G.rinfo.defUtilA || 0) + 1;
      log(`进攻方默认：${CTRL_SPOTS[z.k].name} ${p.name} ${z.util === 'flash' ? '闪光' : '侦察'}开路 → 占位`, 'call', team);
    }
    if (!z.arr && D(p, z.spot) < 1.5) { z.arr = true; z.arrT = G.time; }
    if (z.arr && !z.hit && G.time - z.arrT < 6 && canSeeAnyEnemy(p)) { z.hit = true; G.rinfo.atkDefHit = (G.rinfo.atkDefHit || 0) + 1; }
  }
}
// 控图推进：在一条路上用闪光（或侦察）开路，推进到更靠前的掩体位
function takeSpace(br, team, ps, only) {
  br.space = { t: G.time, n: ((br.space || {}).n || 0) + 1 };
  const lanes = (only ? [only] : ['Amain', 'Bmain', 'mid']).filter(k => CTRL_SPOTS[k].deep.length &&
    ps.some(p => p.ctrlZone === k && p.task && D(p, p.task.pos) < 4));
  if (!lanes.length) return;
  // 优先估计敌人少的那一路（拿空间而不是硬顶枪线）
  // v14.2 中路连着两边的小道，拿下来守方丢得最多；已经在手里的路不用再推
  const cost = k => heatSum(team, [k]) + (owns(team, k) ? 1.5 : 0) - (k === 'mid' ? 0.7 : 0);
  const k = lanes.sort((a, b) => cost(a) - cost(b))[0];
  const L = CTRL_SPOTS[k], deep = PEEKS[k].filter(q => D(q, L.deep[0]) < 4 && ps.every(p => !p.task || !p.task.pos || D(p.task.pos, q) > 2)).sort((a, b) => D(a, L.deep[0]) - D(b, L.deep[0]))[0] || L.deep[0];
  const runner = ps.filter(p => p.ctrlZone === k).sort((a, b) => isHurt(a) - isHurt(b) || b.st.aggr - a.st.aggr)[0];
  const flasher = ps.filter(p => p.util.flash && D(p, deep) < 22).sort((a, b) => D(a, deep) - D(b, deep))[0];
  if (flasher) reqUtil(flasher, 'flash', deep.aim, G.time);
  else { const r = ps.find(p => p.util.recon && D(p, deep) < 30); if (r) reqUtil(r, 'recon', deep.aim, G.time); }
  setTask(runner, goTask(deep, deep.aim, `推进 ${L.name}（掩体位）`, 'walk', { jiggle: true, lane: k, peek: deep.to ? deep : null }));
  runner.ctrlZone = null;
  br.space.k = k; G.rinfo.space++;
  log(`进攻方在 ${L.name} ${flasher ? '闪光' : ''}推进，拿图权`, 'call', team);
}
// nLink：走连廊（经中路）的人数
function assignGroups(br, ps, nLink, team = G.atk) {
  const S = SITES[br.site];
  const sorted = [...ps].sort((a, b) =>
    (travelDist(a, S.entries.link.staging) - travelDist(a, S.entries.main.staging)) -
    (travelDist(b, S.entries.link.staging) - travelDist(b, S.entries.main.staging)));
  const link = nLink > 0 ? sorted.slice(0, Math.min(nLink, ps.length - 1)) : [];
  const main = sorted.filter(p => !link.includes(p));
  br.groups = { main: main.map(p => p.id), link: link.map(p => p.id) };
  carrierLast(main).forEach((p, i) => setTask(p, rallyFor(p, S.entries.main.staging, i, S.entries.main.choke, `集合 ${S.entries.main.name}`, 'auto')));
  carrierLast(link).forEach((p, i) => setTask(p, rallyFor(p, S.entries.link.staging, i, MID.choke, `集合 中路→${S.entries.link.name}`, 'auto')));
  G.clearPts[team] = CLEAR_PTS[br.site].concat(link.length ? HOLDS.mid.slice(0, 4).map(h => P(h.x, h.y)) : []);
}

// 默认转进点：就近分组，不跨图集合；另一侧留一人牵制/摸后；静步集合
function collapse(br, team, ps) {
  const S = SITES[br.site], O = SITES[other(br.site)];
  const mySide = k => k === (br.site === 'A' ? 'Amain' : 'Bmain') || k === (br.site === 'A' ? 'Awin' : 'Bgar');
  const farSide = p => (br.site === 'A' ? p.x > 44 : p.x < 20);
  let lurker = br.lurker != null && byId(br.lurker).alive && farSide(byId(br.lurker)) ? byId(br.lurker) : null;
  if (!lurker && ps.length >= 5 && rng() < 0.5) lurker = ps.filter(p => farSide(p) && G.spike.carrier !== p.id).sort((a, b) => b.st.sense - a.st.sense)[0] || null;
  br.lurker = lurker ? lurker.id : null;
  const rest = ps.filter(p => p !== lurker);
  const main = [], link = [];
  // 离连廊近的人走连廊夹击，其余走主道（有没有图权不影响打不打）
  for (const p of rest) {
    const dm = travelDist(p, S.entries.main.staging), dl = travelDist(p, S.entries.link.staging);
    if (mySide(p.ctrlZone) || dm <= dl + 2) main.push(p); else link.push(p);
  }
  while ((main.length < 2 || link.length > 2) && link.length) main.push(link.shift());
  br.groups = { main: main.map(p => p.id), link: link.map(p => p.id) };
  carrierLast(main).forEach((p, i) => setTask(p, rallyFor(p, S.entries.main.staging, i, S.entries.main.choke, `转进 ${S.entries.main.name}`, 'auto', { quiet: true, quietR: 20 })));
  carrierLast(link).forEach((p, i) => setTask(p, rallyFor(p, S.entries.link.staging, i, MID.choke, `转进 中路→${S.entries.link.name}`, 'auto', { quiet: true, quietR: 20 })));
  if (lurker) {
    // 牵制：留在另一侧，进点开始时出声，之后去堵回防
    const st = O.entries.main.staging;
    setTask(lurker, goTask(D(lurker, st) < 12 ? P(lurker.x, lurker.y) : st, O.entries.main.choke, `牵制 ${O.entries.main.name}`, 'walk', { lurk: true }));
  }
  G.clearPts[team] = CLEAR_PTS[br.site].concat(link.length ? HOLDS.mid.slice(0, 4).map(h => P(h.x, h.y)) : []);
}

function attackTick(br, team) {
  const ps = alive(team).filter(p => !p.saving);
  if (!ps.length) return;
  const S = SITES[br.site];
  const tl = timeLeft();
  const defAlive = alive(1 - team).length;

  if (G.spike.state === 'planted') { if (br.phase !== 'post') { br.phase = 'post'; setupPostPlant(br, team); } postPlantTick(br, team); return; }
  atkDefaultTick(br, team);

  // 炸弹掉落：最近的人去捡
  if (G.spike.state === 'dropped' && br.phase !== 'reset') { // 正在退出来重整：包先不捡，集合好了再一起去
    let best = null, bd = 1e9;
    for (const p of ps) { const d = travelDist(p, G.spike); if (d < bd && !canSeeAnyEnemy(p)) { bd = d; best = p; } }
    if (best && (!best.task || best.task.kind !== 'pickup') && !ps.some(p => p.task && p.task.kind === 'pickup'))
      setTask(best, { kind: 'pickup', pos: P(G.spike.x, G.spike.y), aim: null, mode: 'run', label: '捡炸弹', prev: best.task });
  } else {
    for (const p of ps) if (p.task && p.task.kind === 'pickup') setTask(p, p.task.prev || goTask(S.center, null, '前往包点', 'auto'));
  }

  // 保枪判断（枪不值钱就不保，打到最后）
  // 人数差太大（1v3、2v4 这种）或时间快到还人数劣势 → 没机会了
  if (!br.saveChecked && G.spike.state !== 'planted' && ((tl < 14 && ps.length + 1 < defAlive) || (tl < 8 && ps.length < defAlive && br.phase !== 'exec') || (ps.length + 2 <= defAlive && (ps.length === 1 || tl < 35) && ps.every(p => !canSeeAnyEnemy(p))))) {
    br.saveChecked = true;
    const r = decideSaves(team, ps, SAVE_SPOTS.atk, `进攻方没机会了（${ps.length}v${defAlive}，剩 ${Math.ceil(tl)} 秒）`);
    if (!r.go.length) br.saving = true;
  }
  if (br.saving) return;
  carryTick(br, team, ps);

  if (br.phase === 'control') {
    const adv = ps.length - defAlive;
    // 控图推进：选一路，闪光开路拿图权
    // v14.2 这一路没拿下来、时间还够：换一路再试（最多三次）
    if (br.space ? br.space.n < 3 && G.time - br.space.t > 12 && G.t < br.decideBy - 8 && !cmdOf(br) && ps.length >= defAlive && !owns(team, 'mid') : G.t > br.spaceAt) takeSpace(br, team, ps);
    // 情报：两个点方向各估计有几个防守；每秒记一次，用来听转点
    const hA = heatSum(team, ['Asite', 'Aback', 'Alink']), hB = heatSum(team, ['Bsite', 'Bback', 'Blink']);
    const loc = G.located[team];
    if (!br.hHist) br.hHist = [];
    if (!br.hHist.length || G.t - br.hHist[br.hHist.length - 1].t >= 1) br.hHist.push({ t: G.t, hA, hB });
    const old = br.hHist.find(h => G.t - h.t <= 6 && G.t - h.t >= 3.5);
    let site = br.callSite ? br.callSite.site : null, why = br.callSite ? br.callSite.why : null; // v13.6 指挥对上了所有人，直接定点
    const dirA = (hB - hA) * 0.7 + ctlLean(team) * 0.25, sk = G.mem[team].siteLoss;
    // ① 控图阶段拿到人头：打少了人的那个点
    const defKills = G.kills.filter(k => k.vt !== team && G.time - k.t < 60);
    if (!site && adv >= 1 && G.t > 6 && defKills.length) {
      const v = byId(defKills[defKills.length - 1].v);
      site = v.x < 32 ? 'A' : 'B';
      why = `控图拿下 ${v.name}，人数 ${ps.length}v${defAlive} → 立即打 ${site}`;
    }
    // ② 听到转点：一侧明显变空、另一侧变多
    else if (!site && old && G.t > 15 && contactsIn(team, ['midtop', 'dspawn', 'Alink', 'Blink', 'Aback', 'Bback'], 3) >= 1) {
      if (old.hA - hA > 1 && hB - old.hB > 0.7) { site = 'A'; why = `听到 A 点有人转去 B → 打空出来的 A`; }
      else if (old.hB - hB > 1 && hA - old.hA > 0.7) { site = 'B'; why = `听到 B 点有人转去 A → 打空出来的 B`; }
    }
    // ③ 信息够了：定位 ≥2 人、两边人数差明显
    if (!site && G.t > 14 && loc >= 2 && Math.abs(hA - hB) > 1.2) {
      site = hA < hB ? 'A' : 'B';
      why = `已定位 ${loc} 人，A 方向约 ${hA.toFixed(1)} / B 方向约 ${hB.toFixed(1)} → 打人少的 ${site}`;
    }
    // ④ 时间到：最晚 35 秒决定，按估计加权选点
    if (!site && (G.t > br.decideBy || tl < attackNeed(br, team, ps) + 12)) {
      const sa = 1 + dirA + (sk.B - sk.A) * 0.2;
      site = rng() < clamp(sa / 2, 0.12, 0.88) ? 'A' : 'B';
      why = `${tl < attackNeed(br, team, ps) + 12 ? '读秒' : '时间到'}（剩 ${Math.ceil(tl)} 秒，已定位 ${loc} 人，A 约 ${hA.toFixed(1)} / B 约 ${hB.toFixed(1)}）→ 打 ${site}`;
    }
    if (site) {
      br.site = site; br.why = why;
      collapse(br, team, ps);
      br.phase = 'gather'; br.gatherT = 0; br.gatherT0 = G.t;
      G.rinfo.locExec = loc; G.rinfo.why = why.split(/[，（]/)[0].replace(/ .*/, '');
      if (!br.callSite) voiceCall(team, `打${site}，都往${site}靠`);
      log(`进攻方决策：${why}`, 'call', team);
    }
    return;
  }

  if (br.phase === 'fake') {
    const F = SITES[other(br.site)];
    const fakers = (br.fakers || []).map(byId).filter(p => p.alive);
    const arrived = fakers.filter(p => D(p, F.entries.main.staging) < 4);
    if (br.fakeT === null && ((arrived.length >= Math.max(1, fakers.length) && G.t > br.fakeAt) || G.t > br.fakeAt + 8 || tl < attackNeed(br, team, ps) + 10)) {
      br.fakeT = G.t;
      const c = fakers.find(p => p.util.smoke) || roleP(ps, 'ctrl');
      if (c) { reqUtil(c, 'smoke', F.smokes.back, G.time); reqUtil(c, 'smoke', F.smokes.link, G.time + 0.4); }
      const f = fakers.find(p => p.util.flash);
      if (f) reqUtil(f, 'flash', F.entries.main.flash, G.time + 1);
      voiceCall(team, `${vNames(team, fakers)}在${F.key}这边弄点动静`);
      log(`进攻方在 ${F.key} 点佯攻：${fakers.map(p => p.name).join('、')} 跑动出声、投放道具`, 'call', team);
    }
    // 佯攻后：等防守转过去（读到补位）或最多 6 秒，主力开打，佯攻的人跟进
    if (br.fakeT !== null && (G.t - br.fakeT > 6 || (G.rinfo.shift > br.shift0 && G.t - br.fakeT > 2))) {
      if (G.rinfo.shift > br.shift0) { G.rinfo.fakeBite = (G.rinfo.fakeBite || 0) + 1; log('防守方被假打骗动，主力开打', 'call', team); }
      const real = ps.filter(p => !fakers.includes(p));
      br.groups = { main: real.map(p => p.id), link: [] };
      for (const p of fakers) setTask(p, goTask(S.entries.link.staging, MID.choke, `佯攻结束，转 中路→${S.entries.link.name}`, 'run'));
      br.groups.link = fakers.map(p => p.id);
      br.phase = 'gather'; br.gatherT = 0; br.gatherT0 = G.t; br.firstArrive = G.t;
      voiceCall(team, `转${br.site}`);
      log(`进攻方转点 → ${br.site} 点`, 'call', team);
    }
    return;
  }

  if (br.phase === 'gather') {
    br.gatherT += 0.25;
    const grpOf = id => br.groups.main.includes(id) ? 'main' : br.groups.link.includes(id) ? 'link' : null;
    const gm = ps.filter(p => grpOf(p.id) && !(br.lurker === p.id && br.plan === 'default'));
    let groupsReady;
    const rush = br.plan === 'rush' && !br.didReset;
    if (rush) { // 快攻靠的是快：每组 7 成人到了就冲，不等人齐
      groupsReady = ['main', 'link'].every(g => {
        const ids = br.groups[g].filter(id => byId(id).alive);
        if (!ids.length) return true;
        const st = S.entries[g].staging;
        return ids.filter(id => D(byId(id), st) < 3.2).length >= Math.ceil(ids.length * 0.7);
      });
    } else {
      const late = lateMates(gm, p => p.task && p.task.pos ? p.task.pos : S.entries[grpOf(p.id)].staging, 14);
      groupsReady = late.length === 0;
      holdForMates(br, 'atk', gm, late, `进 ${br.site} 点`);
    }
    const anyArrived = ps.some(p => D(p, S.entries.main.staging) < 3.5 || D(p, S.entries.link.staging) < 3.5);
    if (anyArrived && br.firstArrive == null) br.firstArrive = G.t;
    const waitMax = rush ? 3 : br.plan === 'default' ? 6 : 10;
    // 牵制位听到/看到防守往进点方向转：不等了，马上打
    const lk = br.lurker != null ? byId(br.lurker) : null;
    if (lk && lk.alive && !br.lurkCall && br.plan === 'default') {
      const O = SITES[other(br.site)];
      const span = D(O.center, S.center);
      const rot = contactsOf(team, 2).filter(c => c.t > br.gatherT0 && D(c, lk) < 22 && D(c, O.center) > 5 && D(c, S.center) < span - 4);
      if (rot.length && G.t - br.gatherT0 > 1.5) {
        br.lurkCall = true; G.rinfo.lurkCall = (G.rinfo.lurkCall || 0) + 1;
        say(team, lk, `${other(br.site)}有人往${br.site}转，马上打`, 'self');
        log(`${lk.name} 听到 ${other(br.site)} 点有人往 ${br.site} 转 → 不等了，马上打`, 'call', team);
        startExecute(br, team); return;
      }
    }
    const timeout = rush ? (br.firstArrive != null && G.t - br.firstArrive > waitMax) : G.t - br.gatherT0 > 22;
    const need = attackNeed(br, team, ps);
    if (br.goNow) startExecute(br, team);
    else if (tl < need) {
      if (!br.lateCall) { br.lateCall = G.time; G.rinfo.lateExec = 1; log(`读秒：只剩 ${Math.ceil(tl)} 秒（进点下包至少要 ${Math.ceil(need)} 秒），不等了，进 ${br.site} 点`, 'call', team); }
      startExecute(br, team);
    } else if ((groupsReady || timeout) && G.t >= br.execAt) startExecute(br, team);
    else if ((groupsReady || timeout) && !br.waitLog) { br.waitLog = true; voiceCall(team, `${br.site}外面架好，先别打`); log(`进攻方在 ${br.site} 点外架好，等到约 ${Math.ceil(RULES.roundTime - br.execAt)} 秒再打`, 'call', team); }
    return;
  }

  if (br.phase === 'reset') { resetTick(br, team, ps, tl, defAlive); return; }

  if (br.phase === 'exec') {
    const ex = br.exec;
    if (resetCheck(br, team, ps, tl, defAlive)) return;
    // 牵制位：进点时在另一侧出声，几秒后从背后摸过去断回防
    const lk = br.lurker != null ? byId(br.lurker) : null;
    if (lk && lk.alive && br.plan === 'default') {
      const O = SITES[other(br.site)];
      if (!ex.lurkA) {
        // 在拐角后跑动出声，不露头
        ex.lurkA = true; const st = O.entries.main.staging;
        // 出声位：集合点附近、能直线走到的空地（避免随机点落进墙角原地卡住）
        let lp = P(st.x, st.y);
        for (let i = 0; i < 8; i++) { const q = P(st.x + rr(-1.5, 1.5), st.y + rr(0.5, 2)); if (walkP(q.x, q.y) && clearLine(st.x, st.y, q.x, q.y)) { lp = q; break; } }
        setTask(lk, goTask(lp, O.entries.main.choke, `牵制 ${O.entries.main.name}（跑动出声）`, 'run', { lurk: true }));
      } else if (!ex.lurkB && G.time > ex.goAt + 5) {
        ex.lurkB = true;
        const oz = other(br.site) === 'A' ? ['Asite', 'Aback', 'Alink'] : ['Bsite', 'Bback', 'Blink'];
        if (heatSum(team, oz) < 0.6) { setTask(lk, goTask(S.entries.link.choke, S.center, '摸后断回防', 'walk', { lurk: true })); log(`${lk.name} 判断 ${other(br.site)} 点已空，摸过去断回防`, 'call', team); }
        else setTask(lk, goTask(S.entries.main.staging, S.entries.main.choke, '牵制结束，跟进', 'run'));
      }
    }
    // v13.7 一交火就压上：同组有人看到人、开枪或者倒下，还没出发的（除了背包的）马上跟上
    if (!ex.hot && ex.order.some(e => { const q = byId(e.id); return !q.alive || canSeeAnyEnemy(q) || q.lastShotT > ex.goAt - 1.4; })) {
      ex.hot = true;
      for (const e of ex.order) if (!e.sent && !(G.spike.state === 'carried' && G.spike.carrier === e.id)) e.at = Math.min(e.at, G.time);
    }
    // v13.7 包不单独往里送：前面没有活着的队友了，背包的人先退回来等
    const car = G.spike.state === 'carried' ? byId(G.spike.carrier) : null;
    // v14.3 退了就坚持至少 3 秒，除非真有队友走到他前面；不然队友挪一步就又进又退
    const carGo = !car || carrierCanGo(br, team, car, ps, defAlive, tl);
    const carMust = car && (ps.length < 2 || defAlive <= 1 || tl < attackNeed(br, team, ps) + 3 || inRect(car, S.rect));
    const ahead = car && ps.some(q => q !== car && (inRect(q, S.rect) || (D(q, S.center) < D(car, S.center) - 2 && D(q, car) < 9)));
    const lead = !car || ex.carBack === 2 || (ex.carBack === 1 && G.time - ex.carT < 3 ? carMust || (carGo && ahead) : carGo);
    if (lead && ex.carBack === 1) ex.carBack = 2; // 退回来等到人以后再上，就不再反复进出
    // 队友两秒内就能跟上来：原地等一下，不往回跑（不然刚转身，队友又到前面了，又得掉头）
    const soon = car && !lead && !(car.task && car.task.wait1) && ps.some(q => q !== car && ex.order.some(e => e.id === q.id && (e.sent ? q.speed > 1 : e.at < G.time + 0.5)) && travelDist(q, car) < RULES.runSpeed * 2);
    if (car && car.alive && !lead && !car.planting && car.task && (!car.task.wait || (car.task.wait1 && G.time - ex.carT > 2)) && (ex.order.some(e => e.id === car.id && e.sent) || car.task.kind === 'plant' || car.task.wait1) && !inRect(car, S.rect)) {
      const g = br.groups.link.includes(car.id) ? 'link' : 'main';
      for (const e of ex.order) if (e.id === car.id) { e.sent = false; e.at = G.time + 1; }
      setTask(car, soon ? goTask(car, S.entries[g].choke, '带包等队友走到前面', 'walk', { wait: true, wait1: true, noCover: true }) : goTask(S.entries[g].staging, S.entries[g].choke, '前面没人了，带包先退', 'run', { wait: true }));
      ex.carBack = 1; ex.carT = G.time;
      if (!soon) G.v13.carBack++;
      if (!soon) log(`${car.name} 前面没有队友了，带着包先退回来，不单独进点`, 'call', team);
    }
    // 依次放人进点
    for (const e of ex.order) {
      const p = byId(e.id);
      if (p.alive && !e.sent) p.waitGrp = G.time + 0.6; // 没到时间不追人、不往前探
      if (!p.alive || e.sent || G.time < e.at || (p === car && !lead)) continue;
      e.sent = true;
      // 背包的人最后进，有队友已经进点就直接去最安全的下包点
      if (G.spike.state === 'carried' && G.spike.carrier === p.id && ex.order.some(o => o.sent && o.id !== p.id && byId(o.id).alive)) {
        const recent = contactsOf(team, 4);
        const pool = S.plantSpots.filter(sp => recent.every(c => !losGrid(c.x, c.y, sp.x, sp.y) || smokeBlocks(c.x, c.y, sp.x, sp.y)));
        const sp = (pool.length ? pool : S.plantSpots).slice().sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
        setTask(p, { kind: 'plant', pos: P(sp.x, sp.y), aim: null, mode: 'run', label: '去下包' });
        continue;
      }
      setTask(p, goTask(e.spot, pick(S.retake), isHurt(p) && !e.first ? '残血，跟在后面补枪' : p.role === 'entry' ? '突破进点' : e.pair ? '和突破手一起进点' : '跟进', 'run', { entry: p.role === 'entry' }));
      if (p.role === 'entry') reqUtil(p, 'dash', null, G.time);
    }
    // 坚决突烟：进点路线被防守方的烟封住 → 闪光过烟，突破手冲烟，其余人间隔跟进
    if (!ex.push) {
      const execs = ps.filter(p => ex.order.some(o => o.id === p.id && o.sent) && p.task && p.task.kind === 'go');
      let sm = null;
      for (const p of execs) {
        if (!p.path || !p.path.length) continue;
        // 只有烟封在这个点的入口上（咽喉附近）、而且人已经顶到烟前才突
        const hit = G.smokes.find(q => q.on && q.team !== team && D(q, p) < q.r + 3 && ['main', 'link'].some(e => D(q, S.entries[e].choke) < 7) && p.path.slice(0, 8).some(n => D(n, q) < q.r * 0.95));
        if (hit) { sm = hit; break; }
      }
      const lead = ps.find(p => p.role === 'entry' && p.util.dash > 0) || ps.find(p => p.util.flash > 0) && execs.sort((a, b) => D(a, sm || a) - D(b, sm || b))[0];
      if (sm && lead && timeLeft() > 12) {
        ex.push = { sm, t0: G.time, lead: lead.id };
        G.rinfo.smokePush = (G.rinfo.smokePush || 0) + 1;
        const toS = ang(sm, S.center), beyond = P(sm.x + Math.cos(toS) * (sm.r + 2.5), sm.y + Math.sin(toS) * (sm.r + 2.5));
        const fl = ps.find(p => p.util.flash > 0 && D(p, sm) < 22 && !p.utilReq.length);
        if (fl) reqUtil(fl, 'flash', walkP(beyond.x, beyond.y) ? beyond : S.center, G.time);
        lead.pushFrom = G.time + (fl ? 0.5 : 0.1); lead.pushUntil = G.time + 7; lead.pathT = -9;
        let at = lead.pushFrom + 0.3;
        for (const p of execs.concat(ps.filter(q => !execs.includes(q))).filter(q => q !== lead)) { at += rr(0.4, 0.8); p.pushFrom = at; p.pushUntil = at + 7; }
        log(`${zoneName(sm.x, sm.y)} 被烟封住 → 坚持执行：${lead.name} ${lead.util.dash > 0 ? '冲烟' : '突烟'}，其余人跟进`, 'call', team);
      }
    } else {
      const P0 = ex.push;
      for (const p of ps) if (p.pushFrom && G.time >= p.pushFrom && !p.pushGo) { p.pushGo = true; p.pathT = -9; }
      const lead = byId(P0.lead);
      if (lead.alive && !P0.dashed && lead.util.dash > 0 && G.time >= lead.pushFrom && D(lead, P0.sm) < P0.sm.r + 1.6) { P0.dashed = true; reqUtil(lead, 'dash', null, G.time); }
    }
    // 下包判断
    const carrier = G.spike.state === 'carried' ? byId(G.spike.carrier) : null;
    if (carrier && carrier.alive && lead && (!carrier.task || carrier.task.kind !== 'plant')) {
      const onSite = inRect(carrier, S.rect);
      const recentlySeen = ps.some(p => p.lastEnemy && G.time - p.lastEnemy.t < 1.5 && inRect(p.lastEnemy, S.rect));
      const siteContacts = contactsOf(team, 2.5).filter(c => inRect(c, S.rect)).length;
      const entered = ex.order.filter(e => e.sent).length;
      // 安全下包点：最近几秒已知的防守都看不到（墙挡或被烟挡住）
      const recent = contactsOf(team, 4);
      const safeOf = sp => recent.every(c => !losGrid(c.x, c.y, sp.x, sp.y) || smokeBlocks(c.x, c.y, sp.x, sp.y));
      const safeSpots = S.plantSpots.filter(safeOf);
      const onSiteN = ps.filter(p => inRect(p, S.rect)).length;
      const clear = !recentlySeen && siteContacts === 0 && entered >= Math.min(2, ps.length);
      // 点上已有 2 人以上、背包的人没在对枪：找个对面看不到的位置先下
      const safePlant = onSite && onSiteN >= Math.min(2, ps.length) && safeSpots.length && !canSeeAnyEnemy(carrier);
      if ((onSite || G.time > ex.goAt + 2) && (clear || safePlant || tl < 18)) {
        const pool = safeSpots.length ? safeSpots : S.plantSpots;
        let spot = pool[0], bd = 1e9;
        for (const sp of pool) {
          const thr = contactsOf(team, 6).reduce((m, c) => Math.min(m, D(c, sp)), 99);
          const sc = travelDist(carrier, sp) - Math.min(thr, 10) * 0.6;
          if (sc < bd) { bd = sc; spot = sp; }
        }
        if (!clear && safePlant) log(`${carrier.name} 找到对面看不到的位置抢下包`, 'call', team);
        setTask(carrier, { kind: 'plant', pos: P(spot.x, spot.y), aim: null, mode: 'run', label: '去下包' });
      }
    }
    // 进点后卡位：保护下包者
    return;
  }
}

// 背包的人能不能往里走：前面有活着的队友（已经进点，或者就在他前面几格）；没时间了、只剩他自己、或者对面只剩一个就自己上
function carrierCanGo(br, team, c, ps, nD, tl) {
  const S = SITES[br.site], dc = D(c, S.center);
  if (ps.length < 2 || tl < attackNeed(br, team, ps) + 3 || nD <= 1 || inRect(c, S.rect)) return true; // 只剩他自己：等也等不来人
  const near = q => D(q, S.center) < dc + 1 && D(q, c) < 7;
  if (!carryCare(c)) return ps.some(q => q !== c && (inRect(q, S.rect) || near(q)));
  // v15 队友先在点里站住（4 人以上要两个），入口也没有刚露过头的枪线，包才进去
  const E = S.entries[br.groups && br.groups.link.includes(c.id) ? 'link' : 'main'].choke;
  return ps.filter(q => q !== c && inRect(q, S.rect)).length >= (ps.length >= 4 ? 2 : 1)
    && !contactsOf(team, 1.5).some(f => f.src !== 'heard' && losGrid(f.x, f.y, E.x, E.y));
}

// 读秒：从现在到下完包至少要多久（携包者走到包点 + 下包 + 打进去的余量）
// v12.1 等队友：集合进攻、回防、集合夺点都要等人齐。还没到的人里，正在交火的、或者离得太远赶不过来的不等，其余都要等
function lateMates(grp, goalOf, maxEta) {
  const late = [];
  for (const p of grp) {
    const g = goalOf(p);
    if (!g || D(p, g) < 3.2) continue;
    if (G.time - p.lastShotT < 1.5 || canSeeAnyEnemy(p)) continue;
    const eta = travelDist(p, g) / RULES.runSpeed;
    if (eta <= maxEta) late.push({ p, eta });
  }
  return late;
}
// 已经到位的人：原地保活等人（不追人、不往前探），等待日志只喊一次
function holdForMates(br, key, grp, late, what) {
  for (const p of grp) if (!late.some(l => l.p === p)) p.waitGrp = G.time + 0.6;
  if (!late.length) return;
  const w = br.waitLog2 = br.waitLog2 || {};
  if (w[key]) return; // 每次集合只喊一次
  w[key] = true;
  const ready = grp.filter(p => !late.some(l => l.p === p));
  if (!ready.length) return;
  G.v12.wait = (G.v12.wait || 0) + 1;
  log(`${ready.map(p => p.name).join('、')} 已就位，保活等 ${late.map(l => `${l.p.name}（约 ${Math.ceil(l.eta)} 秒）`).join('、')} 再${what}`, 'call', grp[0].team);
}
function attackNeed(br, team, ps) {
  const S = SITES[br.site || 'A'];
  const c = G.spike.state === 'carried' ? byId(G.spike.carrier) : G.spike.state === 'dropped' ? G.spike : null;
  const from = c || ps[0];
  const tr = from ? travelDist(from, S.center) / RULES.runSpeed : 6;
  return tr + RULES.plantTime + 9;
}
function startExecute(br, team) {
  const ps = alive(team);
  const S = SITES[br.site];
  br.phase = 'exec';
  const now = G.time;
  { const ri = G.rinfo; ri.execT = G.t; ri.execSet = alive(1 - team).filter(p => p.stillT > 0.8).length;
    ri.execUtil = ps.reduce((n, p) => n + (p.util.smoke || 0) + (p.util.flash || 0) + (p.util.recon || 0), 0);
    ri.gather = br.gatherT0 != null ? G.t - br.gatherT0 : null; }
  const rush = br.plan === 'rush' && !br.didReset;
  const linkGroup = br.groups.link.map(byId).filter(p => p.alive);
  const mainGroup = br.groups.main.map(byId).filter(p => p.alive);
  // 道具：烟封回防路线，闪光开路
  const smoker = roleP(ps, 'ctrl') || ps.find(p => p.util.smoke);
  if (smoker) {
    reqUtil(smoker, 'smoke', S.smokes.back, now);
    if (!linkGroup.length) reqUtil(smoker, 'smoke', S.smokes.link, now + 0.35);
    else if (smoker.util.smoke > 1) reqUtil(smoker, 'smoke', MID.choke, now + 0.35);
  }
  const ini = roleP(ps, 'init');
  if (ini && !rush) reqUtil(ini, 'recon', S.recon, now + 0.1);
  const flasherMain = mainGroup.find(p => p.util.flash && p.role !== 'entry') || mainGroup.find(p => p.util.flash);
  if (flasherMain) reqUtil(flasherMain, 'flash', S.entries.main.flash, now + 0.9);
  const ent = mainGroup.find(p => p.role === 'entry');
  if (ent && ent !== flasherMain && ent.util.flash) reqUtil(ent, 'flash', S.entries.main.flash, now + 2.2);
  const flasherLink = linkGroup.find(p => p.util.flash);
  if (flasherLink) reqUtil(flasherLink, 'flash', S.entries.link.flash, now + 0.9);
  if (!rush) linkBlind(team, S, linkGroup, now);
  const goAt = now + (rush ? 0.9 : 1.4);
  // 进点位置：分散到包点各处
  const spots = shuffle(CLEAR_PTS[br.site].slice(0, 9)).concat(S.plantSpots);
  // v13.7 头两个人去的位置至少隔开 4 格，不看同一个角度
  { const j = spots.findIndex((q, i) => i > 0 && D(q, spots[0]) >= 4); if (j > 1) [spots[1], spots[j]] = [spots[j], spots[1]]; }
  const order = [];
  // 进点顺序：突破手先，按侵略性排；背包的人最后进（保护炸弹）
  const isC = p => G.spike.state === 'carried' && G.spike.carrier === p.id;
  // v14.0 残血的不打头阵，排到后面补枪
  const sortG = g => [...g].sort((a, b) => (isC(a) - isC(b)) || (isHurt(a) - isHurt(b)) || ((b.role === 'entry') - (a.role === 'entry')) || (b.st.aggr - a.st.aggr));
  // 补枪间距：后一个人在前一人身后约 2.5–4 格（约 0.8–1.2s），能补上又不会被一梭子带走两个
  // v12.4 双人进点：第二个人紧跟突破手（错开约 0.55–0.7s，约 2 格），突破手被打时他就在旁边当场能补；
  // 后面的人再按约 1s 的间距跟进
  // v13.7 按"到入口的时刻"排，不按出发时刻排：远的先走，两组人同一刻露头；头两个人几乎同时，后面的人紧跟，背包的人最后
  const syncG = () => {
    const L = [];
    for (const [g, e] of [[mainGroup, 'main'], [linkGroup, 'link']]) {
      let off = 0;
      sortG(g).forEach((p, i) => {
        if (i === 1) off += rr(0.2, 0.3); else if (i) off += rush ? rr(0.4, 0.6) : rr(0.5, 0.7);
        L.push({ p, i, off, eta: travelDist(p, S.entries[e].choke) / RULES.runSpeed });
      });
    }
    if (!L.length) return;
    const near = Math.min(...L.map(q => q.eta));
    // 离得太远的人不等（最多等 4 秒）
    const T = Math.max(...L.map(q => goAt + Math.min(q.eta, near + 4) - q.off));
    for (const q of L) order.push({ id: q.p.id, at: Math.max(goAt, T + q.off - q.eta), spot: spots[order.length % spots.length], pair: q.i === 1, first: q.i === 0 });
    // 第一颗闪在露头前爆开
    for (const p of ps) for (const u of p.utilReq) if (u.type === 'flash' && u.time >= now) u.time += Math.max(0, T - goAt - 2.5);
  };
  syncG();
  br.exec = { order, goAt, nA: alive(team).length, nD: alive(1 - team).length };
  G.clearPts[team] = CLEAR_PTS[br.site].slice();
  log(`进攻方开始进攻 ${br.site} 点（${mainGroup.length} 人走${S.entries.main.name}${linkGroup.length ? `，${linkGroup.length} 人走${S.entries.link.name}` : ''}）`, 'call', team);
  if (!br.goNow) voiceCall(team, br.lateCall === G.time ? `没时间了，直接进${br.site}` : `走，进${br.site}`);
  G.mem[team].lastSite = br.site;
}

// ---------------- 残局守包 ----------------
// 候选位：能看包、有掩体；记下能看到哪些回防入口
function ppCands(spike, site) {
  const S = SITES[site];
  const rects = [S.rect, ...MAP.nav.ppRects[site]];
  const out = [];
  for (const r of rects)
    for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) {
      if (!walk(x, y)) continue;
      const c = P(x + 0.5, y + 0.5), d = D(c, spike);
      if (d < 4 || d > 17 || !losGrid(c.x, c.y, spike.x, spike.y)) continue;
      const cs = coverScore(x, y);
      if (crowdScore(x, y) > 5) continue;
      const sees = S.retake.map((rp, i) => D(c, rp) < 24 && losGrid(c.x, c.y, rp.x, rp.y) ? i : -1).filter(i => i >= 0);
      out.push({ x: c.x, y: c.y, d, cs, sees, dr: S.retake.map(rp => D(c, rp)) });
    }
  return out;
}
const spikeLeft = () => RULES.spikeTime - (G.time - G.spike.plantT);
// 回防方最可能从哪个入口来：已知防守位置离哪个回防点近
function likelyRetake(team, site) {
  const S = SITES[site], cs = contactsOf(team, 8);
  const sc = S.retake.map(rp => cs.reduce((a, c) => a + (D(c, rp) < 18 ? 1 : 0), 0));
  return sc[0] === sc[1] ? (rng() < 0.5 ? 0 : 1) : sc[0] > sc[1] ? 0 : 1;
}
// 截杀要有把握：最近 8 秒知道回防的人大多从哪一边来（至少 2 个已知、且明显偏向一侧）才去截，盲截不如一起守包
function cutSide(team, site) {
  const S = SITES[site], cs = contactsOf(team, 8);
  const sc = S.retake.map(rp => cs.reduce((a, c) => a + (D(c, rp) < 18 ? 1 : 0), 0));
  const hi = sc[0] >= sc[1] ? 0 : 1;
  return sc[hi] >= 1 && sc[1 - hi] === 0 ? hi : -1;
}
function ppMode(team, site, nA, nD) {
  return nA === 1 ? 'solo' : nA >= nD ? 'spread' : cutSide(team, site) >= 0 ? 'cut' : 'spread';
}
function setupPostPlant(br, team, why = '') {
  const ps = alive(team).filter(p => !p.planting), nA = alive(team).length, nD = alive(1 - team).length;
  const site = G.spike.site, S = SITES[site];
  const mode = ppMode(team, site, nA, nD);
  if (!why) { G.rinfo.ppMode = mode; br.ppLogged = false; br.ppMolly = false; br.ppMust = false; br.ppRetLog = false; }
  br.ppMode = mode; br.ppN = [nA, nD]; br.ppT = G.time;
  const cands = ppCands(G.spike, site);
  const used = [];
  const free = q => used.every(u => D(u, q) > 3);
  const assign = (p, q, label, mode = 'auto', extra = {}) => {
    // v12：守包也分预瞄位/非预瞄位；一个人守包是最后一道防线，更愿意赌非预瞄位
    const off = offPP(q, site);
    used.push(q); setTask(p, goTask(q, extra.aim || G.spike, (off ? '非预瞄位 · ' : '') + label, mode, { hold: true, hk: off ? 'off' : 'pre', noCover: off, ...extra })); p.ppRole = label;
  };
  const wantOff = p => rng() < offChance(p, site, 'both', mode === 'solo');
  const offFirst = (p, list) => wantOff(p) ? [...list.filter(q => offPP(q, site)), ...list.filter(q => !offPP(q, site))] : list;
  let rest = [...ps];
  const nearest = (q, list) => list.sort((a, b) => travelDist(a, q) - travelDist(b, q))[0];
  if (mode === 'cut') {
    // 人数劣势：一人（人多时两人）推到回防必经、又能看包的位置截人
    const ri = cutSide(team, site), rp = S.retake[ri];
    // 截点：能看包、在回防必经路上、贴掩体、离包不太远（队友能补到），不深推
    const c = cands.filter(q => q.sees.includes(ri) && q.dr[ri] < D(G.spike, rp) - 2 && q.d > 6 && q.d < 13 && q.cs >= 1)
      .sort((a, b) => (Math.min(b.cs, 3) - Math.min(a.cs, 3)) * 0.8 + (a.dr[ri] - b.dr[ri]) * 0.12);
    const k = 1;
    for (let i = 0; i < k && rest.length > 1; i++) {
      const q = c.find(free);
      if (!q) break;
      const p = nearest(q, rest.filter(x => x.role !== 'sent'));
      if (!p) break;
      rest = rest.filter(x => x !== p);
      assign(p, q, `截回防 ${zoneName(rp.x, rp.y)}`, 'walk', { aim: rp, quiet: true, quietR: 99 });
      log(`${why}人数劣势（${nA}v${nD}），${p.name} 推到 ${zoneName(q.x, q.y)} 截回防`, 'call', team);
    }
  }
  if (mode === 'spread' || mode === 'cut') {
    // 每个回防入口至少一人看，尽量不同角度
    for (const ri of [0, 1]) {
      if (!rest.length) break;
      const rp = S.retake[ri];
      const c0 = cands.filter(q => q.sees.includes(ri) && free(q)).sort((a, b) => (a.sees.length - b.sees.length) * 1.5 + a.cs * 0.5 - b.cs * 0.5 + (Math.abs(a.d - 9) - Math.abs(b.d - 9)) * 0.2);
      if (!c0[0]) continue;
      const p = nearest(c0[0], rest); rest = rest.filter(x => x !== p);
      const q = offFirst(p, c0)[0];
      assign(p, q, `守包 看${zoneName(rp.x, rp.y)}`, 'auto', { aim: rp });
    }
    if (mode === 'spread' && !br.ppLogged) log(nA < nD ? `${why}下包后人数劣势（${nA}v${nD}），不知道回防从哪来，一起守包不分散` : `${why}下包后人数${nA > nD ? '优势' : '持平'}（${nA}v${nD}），在包点铺开枪线看住回防入口`, 'call', team);
  }
  // 剩下的人：远一点、掩体好、能看包（拖时间）
  for (const p of rest) {
    const c = offFirst(p, cands.filter(free).sort((a, b) => a.cs - b.cs + (b.d - a.d) * 0.15 + (a.sees.length - b.sees.length) * 0.8));
    const q = c[0];
    if (!q) { setTask(p, goTask(G.spike, G.spike, '守包', 'auto')); continue; }
    // 准星架在回防会来的入口上，而不是对着包（回防的人是从入口拉出来的）
    const ri = q.sees.length ? q.sees.slice().sort((a, b) => q.dr[a] - q.dr[b])[0] : null;
    const r2 = ri != null ? q.sees.find(i => i !== ri) : undefined;
    const extra = ri == null ? {} : r2 == null ? { aim: S.retake[ri] } : { aim: S.retake[ri], watch: [S.retake[ri], S.retake[r2]], per: rr(3, 5) };
    assign(p, q, mode === 'solo' ? '独守包 拖时间' : '守包', 'auto', extra);
  }
  if (mode === 'solo') log(`${why}只剩 ${ps[0] ? ps[0].name : ''} 守包（1v${nD}），找远处掩体拖时间`, 'call', team);
  br.ppLogged = true;
  br.post = cands;
  G.clearPts[team] = S.retake.map(r => P(r.x, r.y)).concat(CLEAR_PTS[site].slice(0, 4));
}
function postPlantTick(br, team) {
  const ps = alive(team), nA = ps.length, nD = alive(1 - team).length;
  const left = spikeLeft();
  // 人数变化 → 重新判断打法
  if (!cmdOf(br) && br.ppN && (br.ppN[0] !== nA || br.ppN[1] !== nD) && G.time - br.ppT > 2 && nD > 0) {
    const m = ppMode(team, G.spike.site, nA, nD);
    br.ppN = [nA, nD];
    if (m !== br.ppMode && ps.every(p => !canSeeAnyEnemy(p))) setupPostPlant(br, team, '人数变化：');
  }
  const defuser = G.spike.defuser != null ? byId(G.spike.defuser) : null;
  for (const p of ps) {
    if (p.blastEsc) continue; // 包快炸了，正在撤出爆炸范围（见 07_blast.js）
    // 关键对枪：有人在拆包，而且拆完时间还够 → 必须去打断
    if (defuser && (G.spike.defProg >= RULES.defuseHalf || RULES.defuseTime - G.spike.defProg < left - 0.5)) {
      if (p.util.molly && !p.utilReq.length && !br.ppMolly) { reqUtil(p, 'molly', G.spike, G.time); br.ppMolly = true; log(`${p.name} 听到拆包，燃烧封拆`, 'call', team); }
      else if (!canSeeAnyEnemy(p) && (!p.task || p.task.label !== '打断拆包') && (G.spike.defProg >= RULES.defuseHalf || !losGrid(p.x, p.y, G.spike.x, G.spike.y))) {
        setTask(p, goTask(G.spike, G.spike, '打断拆包', 'run'));
        if (G.spike.defProg >= RULES.defuseHalf && !br.ppMust) { br.ppMust = true; log(`拆包过半，${p.name} 必须拉出去打断`, 'call', team); }
      }
      continue;
    }
    // 回防的人已经到附近了还在路上走：就地站住架枪（能看到包就行），别边走边被拉
    if (!defuser && p.task && p.task.kind === 'go' && D(p, p.task.pos) > 1.5 && !p.task.hold && !canSeeAnyEnemy(p) && losGrid(p.x, p.y, G.spike.x, G.spike.y)) {
      const near = contactsFor(p, 2).filter(c => D(c, p) < 12).sort((a, b) => D(a, p) - D(b, p));
      if (near.length) { setTask(p, goTask(p, near[0], '回防来了，就地架住', 'walk', { hold: true, noCover: true })); p.ppHoldT = G.time; G.rinfo.ppHold = (G.rinfo.ppHold || 0) + 1; continue; }
    }
    // 拖时间：没人拆包时，交火后撤到看不到敌人、但还能看包的位置
    if (!defuser && !cmdOf(br) && left > RULES.defuseTime + 2 && G.time - (p.ppRetT || -99) > 4 && !canSeeAnyEnemy(p) && (G.time - p.lastShotT < 1.2 || G.time - p.lastHitT < 1.2)) {
      const known = contactsFor(p, 3).filter(c => D(c, p) < 25);
      if (!known.length || !br.post) continue;
      const c = br.post.filter(q => D(q, p) > 2 && D(q, p) < 9 && known.every(k => !losGrid(q.x, q.y, k.x, k.y)) && ps.every(o => o === p || !o.task || D(o.task.pos, q) > 2.5)).sort((a, b) => D(a, p) - D(b, p))[0];
      if (!c) continue; // 已经是最后能看包的位置：不退
      p.ppRetT = G.time; G.rinfo.ppRet = (G.rinfo.ppRet || 0) + 1;
      setTask(p, goTask(c, known[0], '拖时间 换位', 'run'));
      if (!br.ppRetLog) { br.ppRetLog = true; log(`时间在我们这边，${p.name} 交火后撤到能看包的位置拖时间`, 'call', team); }
    }
  }
}

// ---------------- 防守 ----------------
function initDefense(br, team) {
  const ps = alive(team);
  const mem = G.mem[team];
  const fa = mem.atkSite.A, fb = mem.atkSite.B;
  const bias = (fa - fb) / Math.max(2, fa + fb); // >0 对手偏好 A
  const forms = [
    { w: 3, v: [2, 1, 2] },
    { w: 1 + Math.max(0, bias) * 4, v: [3, 1, 1] },
    { w: 1 + Math.max(0, -bias) * 4, v: [1, 1, 3] },
    { w: 0.7, v: [2, 0, 3] }, { w: 0.7, v: [3, 0, 2] },
  ];
  let f = wpick(forms).slice();
  while (f[0] + f[1] + f[2] > ps.length) { if (f[1] > 0) f[1]--; else if (f[0] >= f[2]) f[0]--; else f[2]--; }
  br.form = f; br.adj = null; br.postT = null; br.rush = null; br.rot = {}; br.rotLevel = {}; br.push = null; br.antiPlant = false; br.retake = null; br.saving = false; br.defUtil = {};
  // 分配：狙击优先中路，哨卫守人多的点
  const pool = [...ps];
  const take = pr => { const i = pool.findIndex(pr); return i >= 0 ? pool.splice(i, 1)[0] : null; };
  const area = {};
  if (f[1]) { const p = take(q => q.role === 'awp') || take(() => true); area[p.id] = 'mid'; }
  const bigSite = f[0] >= f[2] ? 'A' : 'B';
  const sent = take(q => q.role === 'sent'); if (sent) area[sent.id] = f[bigSite === 'A' ? 0 : 2] > 0 ? bigSite : other(bigSite);
  for (const p of pool) {
    const cntA = Object.values(area).filter(v => v === 'A').length, cntB = Object.values(area).filter(v => v === 'B').length;
    area[p.id] = cntA < f[0] ? 'A' : cntB < f[2] ? 'B' : 'mid';
  }
  br.area = area;
  // 按分工把人放到靠近目标区域的出生位
  const SF = MAP.nav.defSpawnFor, spawnFor = { A: SF.A.map(q => P(q[0], q[1])), B: SF.B.map(q => P(q[0], q[1])), mid: SF.mid.map(q => P(q[0], q[1])) };
  const cnt = { A: 0, B: 0, mid: 0 };
  for (const p of ps) { const a = area[p.id]; const sp = spawnFor[a][cnt[a]++ % 3]; p.x = sp.x; p.y = sp.y; p.trail = []; }
  const usedHolds = [];
  for (const p of ps) {
    const a = area[p.id];
    if (a === 'mid') {
      const h = pickHold(tierList(p, 'mid', HOLDS.mid), usedHolds);
      setTask(p, goTask(h, MID.choke, '架枪 中路', 'run', { mid: true }));
    } else {
      const S = SITES[a];
      const mates = ps.filter(q => area[q.id] === a);
      const k = mates.indexOf(p);
      const lf = f[1] > 0 && midGuards(a); // v14.2 中路有人就挡住了小道：都看大道
      const slot = mates.length === 1 ? (lf ? 'main' : 'solo') : (lf ? ['main', 'mainX', 'link', 'main', 'main'] : ['main', 'link', 'mainX', 'linkX', 'main'])[k];
      const ent = slot.startsWith('link') ? 'link' : 'main';
      if (slot === 'solo') soloHold(p, a, usedHolds, false);
      else {
        const first = slot.endsWith('X') ? mates.slice(0, k).map(q => q.task && entOf(q.task, a) === ent ? q.task.pos : null).find(Boolean) : null;
        const x = ent === 'link' && !f[1] && !first ? crossHold(p, a, usedHolds) : null; // 中路没人：看连廊的人架过点
        if (x) usedHolds.push(x);
        const { h, kind } = x ? { h: x, kind: 'pre' } : chooseHold(p, a, ent, usedHolds, first, false);
        if (x) setTask(p, goTask(h, h.aim, `架过点 ${S.entries.link.name}`, 'run', { ent, cross: true }));
        else setTask(p, goTask(h, h.aim, `${first ? '交叉位 · ' : ''}${holdLabel(kind, a, ent)}`, 'run', { ent }));
        if (first) G.rinfo.cross++;
      }
      p.holdSite = a;
      if (p.role === 'sent' && p.util.wire) { p.wireDir = S.entries.main.dir; reqUtil(p, 'wire', S.entries.main.choke, G.time + 0.1); }
      if (p.role === 'init' && p.util.recon) reqUtil(p, 'recon', P(S.entries.main.staging.x, S.entries.main.staging.y - 2), G.time + rr(8, 16));
    }
  }
  settleFronts(br, ps);
  // 防守默认：最多 2 个道具。中路侦察扫进攻方的控图位；对手爱快攻时，在对手常打的点主道口预埋一颗燃烧拖节奏
  {
    let budget = 2; G.rinfo.defDef = 0;
    const midP = ps.find(p => area[p.id] === 'mid' && p.util.recon) || (ps.some(p => area[p.id] === 'mid') ? ps.find(p => p.util.recon && p.role !== 'sent' && area[p.id] !== 'mid' && rng() < 0.4) : null);
    if (midP && CTRL_SPOTS.mid && CTRL_SPOTS.mid.hold.length) {
      reqUtil(midP, 'recon', P(CTRL_SPOTS.mid.hold[0].x, CTRL_SPOTS.mid.hold[0].y), G.time + rr(9, 13));
      budget--; G.rinfo.defDef++;
      log(`防守默认：${midP.name} 侦察扫中路`, 'call', team);
    }
    const fav = bias > 0.15 ? 'A' : bias < -0.15 ? 'B' : rng() < 0.5 ? 'A' : 'B';
    const mo = ps.find(p => area[p.id] === fav && p.util.molly);
    if (budget > 0 && mo && rng() < (1 - mem.slow) * 0.7) {
      reqUtil(mo, 'molly', SITES[fav].entries.main.choke, G.time + rr(8.5, 10.5));
      budget--; G.rinfo.defDef++;
      log(`防守默认：${mo.name} 在 ${SITES[fav].entries.main.name} 预埋燃烧拖快攻`, 'call', team);
    }
  }
  // 开局节奏：守方离包点更近，保证每人剩余跑动不超过约 5–6.5 秒，第 7–9 秒前在架点站定
  for (const p of ps) {
    if (!p.task) continue;
    const path = findPath(p, p.task.pos);
    if (!path) continue;
    let len = 0, prev = P(p.x, p.y);
    for (const q of path) { len += D(prev, q); prev = q; }
    let left = Math.max(0, len - rr(5, 6.5) * RULES.runSpeed), cur = P(p.x, p.y);
    for (const q of path) {
      const d = D(cur, q);
      if (left <= 0) break;
      if (d <= left) { cur = P(q.x, q.y); left -= d; }
      else { cur = P(cur.x + (q.x - cur.x) * left / d, cur.y + (q.y - cur.y) * left / d); left = 0; }
    }
    if (walkP(cur.x, cur.y)) { p.x = cur.x; p.y = cur.y; p.path = null; p.lastPos = P(p.x, p.y); }
  }
  // 前顶拿信息：对手越喜欢慢默认越值得顶；上几次顶出去吃亏就收敛
  br.fwd = null;
  const pF = clamp(0.2 + 0.5 * mem.slow - 0.12 * mem.fwdLoss, 0.05, 0.7);
  if (!mem.fwdLast && rng() < pF) { // 上回合前顶阵亡，这回合不顶
    const cand = ps.filter(p => (br.area[p.id] === 'mid' || ps.filter(q => br.area[q.id] === br.area[p.id]).length >= 2) && p.role !== 'sent')
      .sort((a, b) => b.st.aggr + (b.role === 'entry' ? 20 : 0) - a.st.aggr - (a.role === 'entry' ? 20 : 0));
    if (cand.length) br.fwd = { id: cand[0].id, lane: br.area[cand[0].id], at: rr(5, 13), state: 'wait' };
  }
  G.clearPts[team] = HOLDS.mid.slice(0, 3).map(h => P(h.x, h.y));
  br.lastAlive = ps.length;
  voiceCall(team, `站位${f.join('-')}`);
  log(`防守方阵型：A ${f[0]} · 中 ${f[1]} · B ${f[2]}`, 'call', team);
}
function pickHold(list, used) {
  const ok = list.filter(h => used.every(u => D(u, h) > 3));
  const top = (ok.length ? ok : list).slice(0, 5);
  const h = wpick(top.map((v, i) => ({ v, w: 5 - i })));
  used.push(h);
  return h;
}

// 交叉枪线：同看一个入口的第二人，与第一人相对入口的夹角 ≥ 60°、相距 ≥ 4 格
function pickCross(list, first, choke, used) {
  const a0 = ang(choke, first);
  const ok = list.filter(h => used.every(u => D(u, h) > 2.5) && D(h, first) >= 4 && Math.abs(adiff(a0, ang(choke, h))) >= 1.05);
  if (!ok.length) return pickHold(list, used);
  const h = ok[0]; used.push(h); return h;
}
// 一个人守一个点：退到后点，同时看两个入口，不赌近位（v13.4）；没有合适的后点才站近位轮流看
// v14.0 能同时看两个入口、又撤得掉的位置才两边都看；没有就站真正的后点架一个入口、听另一个，有动静再换（tierTick）
function soloHold(p, site, used, announce, side) {
  const B = HOLDS[site].both, good = side ? [] : B.deep.filter(q => q.tier === 'back' && !isBurnedSpot(p.team, q) && used.every(u => D(u, q) > 2.2));
  if (!good.length) {
    const nm = entryCount(p.team, site, 'main'), nl = entryCount(p.team, site, 'link');
    const e = side || (nm !== nl ? (nm > nl ? 'main' : 'link') : rng() < 0.6 ? 'main' : 'link'), o = e === 'main' ? 'link' : 'main';
    for (const k of side ? [e] : [e, o]) {
      const L = HOLDS[site][k].filter(q => q.tier === 'back' && !isBurnedSpot(p.team, q) && used.every(u => D(u, q) > 2.2));
      if (!L.length) continue;
      const h = pickHold(L, used), E = SITES[site].entries, a = E[k].name, b = E[k === 'main' ? 'link' : 'main'].name;
      setTask(p, goTask(h, h.aim, `后点独守 ${site} · 架${a}，听${b}`, 'run', { ent: 'both', watchE: k }));
      if (announce) { say(p.team, p, `${site}就剩我了，我退后点`, 'self'); log(`${site} 点只剩 ${p.name}，退到后点架${a}、听${b}`, 'call', p.team); }
      return true;
    }
    if (side) return false;
  }
  const list = good.length ? good : B.deep.length ? B.deep : B.wide;
  const h = list.find(q => !isBurnedSpot(p.team, q) && used.every(u => D(u, q) > 2.2)) || list[0];
  if (!h) return false;
  used.push(h);
  const extra = { ent: 'both' };
  if (h.watch) { extra.watch = h.watch; extra.per = rr(3, 5); }
  setTask(p, goTask(h, h.aim, `后点独守 ${site}${h.watch ? ' · 轮看两个入口' : ''}`, 'run', extra));
  if (announce) {
    const E = SITES[site].entries;
    say(p.team, p, `${site}就剩我了，我退后点`, 'self');
    log(`${site} 点只剩 ${p.name}，退到后点${h.watch ? '轮流' : '同时'}看${E.main.name}和${E.link.name}`, 'call', p.team);
  }
  return true;
}

// 读快攻：开局阶段一条路上短时间内听到/看到 3 人以上 → 判断快攻
// 守点的人原地不动、立刻用燃烧/烟封路口拖时间；其他人到回防点集合，不一个个送进去
function readRush(br, team, ps) {
  if (br.rush || G.spike.state !== 'carried' || G.t > 30) return;
  for (const site of ['A', 'B']) {
    const S = SITES[site];
    for (const ek of ['main', 'link']) {
      const E = S.entries[ek];
      // 只算跑步脚步和目视（静步转进不会被当成快攻）
      const cs = contactsOf(team, 2.5).filter(c => c.src !== 'heard' || c.run).filter(c => c.src !== 'shot' && D(c, E.choke) < 13 && D(c, E.choke) < D(c, S.center) + 6);
      if (cs.length < 3) continue;
      br.rush = { site, ek, t: G.time };
      G.rinfo.rushRead = G.t;
      const onSite = ps.filter(p => br.area[p.id] === site);
      // 守点：不换位、不补看，单人退到深位
      for (const p of onSite) {
        p.reposT = G.time + 30;
        if (p.task && p.task.watch && HOLDS[site].both.deep.length) { const h = HOLDS[site].both.deep[0]; setTask(p, goTask(h, h.aim, `快攻 · 退深位`, 'run', { ent: 'both' })); }
      }
      // 道具拖延：燃烧封咽喉，烟封入口，谁近谁扔
      const used = [];
      const thrower = (type, maxD, at) => ps.filter(p => p.util[type] && !used.includes(p) && D(p, at) < maxD && !p.utilReq.some(r => r.type === type)).sort((a, b) => D(a, at) - D(b, at))[0];
      const m = thrower('molly', 36, E.choke);
      if (m) { used.push(m); reqUtil(m, 'molly', E.choke, G.time); G.rinfo.delayUtil++; }
      const sm = thrower('smoke', 44, E.defSmoke);
      if (sm && !br.defUtil[site + ek]) { used.push(sm); reqUtil(sm, 'smoke', E.defSmoke, G.time + 0.2); br.defUtil[site + ek] = true; G.rinfo.delayUtil++; }
      const fl = !m ? thrower('flash', 24, E.choke) : null;
      if (fl) { reqUtil(fl, 'flash', E.choke, G.time + 0.4); G.rinfo.delayUtil++; }
      // 其他人：到回防点集合，等人齐再一起进
      // 先调中路的人；听到 4 人以上再从另一个点调一个，另一个点至少留一人
      const os = other(site);
      const go = ps.filter(p => br.area[p.id] === 'mid' && canMove(br, p, site, 3));
      const others = ps.filter(p => br.area[p.id] === os && canMove(br, p, site, 3)).sort((a, b) => (a.role === 'sent') - (b.role === 'sent'));
      if (cs.length >= 4 && others.length >= 2) go.push(others[0]);
      for (const p of go) { moveArea(br, p, site, 3); callTask(p, goTask(retakeSpot(p, site), S.center, `快攻 · 回防集合 ${site}`, 'run')); }
      if (go.length) {
        const prev = br.push && br.push.site === site && !br.push.done ? br.push : null;
        br.push = { site, ids: [...new Set([...(prev ? prev.ids : []), ...go.map(p => p.id)])], t0: G.time };
        br.rot[site] = G.time; br.rotLevel[site] = 2;
      }
      voiceCall(team, `${E.name}快攻，${onSite.length ? '点里拖住' : '点里没人'}${go.length ? `，${vNames(team, go)}回${site}` : ''}`);
      log(`防守方听到 ${E.name} 方向 ${cs.length} 人快速逼近 → 判断快攻：${onSite.map(p => p.name).join('、') || '无人'} 原地拖延${m ? `，${m.name} 燃烧封口` : ''}${sm ? `，${sm.name} 烟封入口` : ''}，${go.length} 人回防集合`, 'call', team);
      return;
    }
  }
}

function utilThreat(team, site) {
  const S = SITES[site];
  let v = 0;
  for (const u of G.utilLog || []) {
    if (u.team === team || G.time - u.t > 6) continue;
    const z = zoneAt(u.x, u.y);
    if (!z || !S.approach.includes(z.k)) continue;
    v += u.type === 'molly' ? 0.5 : u.type === 'smoke' || u.type === 'flash' ? 1 : 0;
  }
  return Math.min(v, 1.5);
}

function fwdLaunch(fw, p, pos, F, nm, team) {
  setTask(p, goTask(pos, F.aim, `前顶 ${nm} 拿信息`, 'run', { fwdUntil: G.t + rr(3, 5), back: { x: p.task.pos.x, y: p.task.pos.y, aim: p.task.aim }, t0: G.time }));
  const eta = travelDist(p, F.pos) / RULES.runSpeed;
  const ahead = P(lerp(F.pos.x, F.aim.x, 0.3), lerp(F.pos.y, F.aim.y, 0.3));
  if (p.util.flash) reqUtil(p, 'flash', ahead, G.time + Math.max(0, eta - 0.6));
  else if (p.util.recon) reqUtil(p, 'recon', F.aim, G.time + Math.max(0, eta - 1));
  fw.state = 'go'; fw.t0 = G.time; fw.k0 = p.stats.k; G.rinfo.fwd++;
  log(`${p.name} 前顶 ${nm} 拿信息${p.util.flash ? '（自闪）' : p.util.recon ? '（带侦察）' : ''}`, 'call', team);
}
// v12.4 前顶的补枪位：从某个没在交火的队友出发走 8 格以内能到、能看到前顶位置的地方，挑走得最少的
function fwdBuddySpot(ps, p, pos) {
  let best = null;
  for (const q of ps) {
    if (q === p || D(q, pos) > 24 || canSeeAnyEnemy(q) || !q.task || q.task.kind !== 'go' || q.saving || q.task.save || q.task.hunt) continue;
    const sx = Math.floor(q.x), sy = Math.floor(q.y), seen = new Map([[sx + ',' + sy, 0]]), qu = [[sx, sy]];
    while (qu.length) {
      const [x, y] = qu.shift(), d = seen.get(x + ',' + y);
      const c = P(x + 0.5, y + 0.5);
      if (D(c, pos) <= 18 && losGrid(c.x, c.y, pos.x, pos.y)) {
        const sc = d + coverScore(x, y) * 0.15;
        if (!best || sc < best.sc) best = { q, spot: c, sc };
        continue;
      }
      if (d >= 8) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
        if (seen.has(k) || !walk(nx, ny)) continue;
        seen.set(k, d + 1); qu.push([nx, ny]);
      }
    }
  }
  return best;
}
function fwdBuddyBack(fw) {
  if (fw.buddy == null) return;
  const q = byId(fw.buddy); fw.buddy = null;
  if (q.alive && q.task && q.task.fwdBuddy && q.task.back) setTask(q, goTask(q.task.back, q.task.back.aim, '回到架点', 'auto'));
}

function defenseTick(br, team) {
  const ps = alive(team);
  if (!ps.length) return;
  const atkTeam = 1 - team;
  defSmokeTick(br, team, ps);

  // 前顶拿信息
  const fw = br.fwd;
  if (fw && fw.state === 'wait' && G.t > fw.at) {
    const p = byId(fw.id);
    if (!p.alive || G.spike.state === 'planted' || isHurt(p) || (!fw.num && ps.length > alive(atkTeam).length)) fw.state = 'done'; // 残血不前顶；人多的时候不送
    else if (!canSeeAnyEnemy(p) && p.task && D(p, p.task.pos) < 2) {
      const F = fw.lane === 'mid' ? MID.forward : SITES[fw.lane].forward;
      const nm = fw.lane === 'mid' ? '中路' : SITES[fw.lane].entries.main.name;
      // 有队友能补枪才顶：另一名防守离前顶点不远；顶的位置往自己架点收一点，只看一眼就撤
      const fp = P(lerp(p.task.pos.x, F.pos.x, 0.8), lerp(p.task.pos.y, F.pos.y, 0.8));
      const pos = walkP(fp.x, fp.y) && losGrid(fp.x, fp.y, F.aim.x, F.aim.y) ? fp : F.pos;
      // v12.3 有队友能补才顶：看的是角度（队友看得到前顶位置，或两步内能拉出看到它的角度），不是距离
      const cover = ps.some(q => q !== p && D(q, pos) < 18 && tradeAngle(q, pos) <= 2.5);
      if (!fw.num && !(p.util.flash || p.util.recon)) { fw.state = 'done'; G.rinfo.fwdSkip = (G.rinfo.fwdSkip || 0) + 1; } // 没道具不干顶
      else if (cover) fwdLaunch(fw, p, pos, F, nm, team);
      else {
        // v12.4 没人能补：让离得最近的队友先挪到能看到前顶位置的地方（给出补枪角度），到位了再顶
        const bd = fwdBuddySpot(ps, p, pos);
        if (!bd) { fw.state = 'done'; G.rinfo.fwdSkip = (G.rinfo.fwdSkip || 0) + 1; }
        else {
          const q = bd.q;
          setTask(q, goTask(bd.spot, pos, `给 ${p.name} 前顶补枪角度`, 'auto', { noCover: true, fwdBuddy: true, back: { x: q.task.pos.x, y: q.task.pos.y, aim: q.task.aim } }));
          fw.state = 'setup'; fw.buddy = q.id; fw.spot = bd.spot; fw.setupT = G.time; fw.pos = pos;
          G.v12.fwdSetup = (G.v12.fwdSetup || 0) + 1;
          log(`${q.name} 挪到能看到 ${nm} 前顶位置的角度，给 ${p.name} 补枪`, 'call', team);
        }
      }
    }
  }
  if (fw && fw.state === 'setup') {
    const p = byId(fw.id), q = byId(fw.buddy);
    const F = fw.lane === 'mid' ? MID.forward : SITES[fw.lane].forward;
    const nm = fw.lane === 'mid' ? '中路' : SITES[fw.lane].entries.main.name;
    if (!p.alive || !q.alive || G.spike.state === 'planted' || G.time - fw.setupT > 8 || !q.task || !q.task.fwdBuddy) { fw.state = 'done'; fwdBuddyBack(fw); }
    else if (D(q, fw.spot) < 0.8 && !canSeeAnyEnemy(p)) { G.v12.fwdSetupGo = (G.v12.fwdSetupGo || 0) + 1; fwdLaunch(fw, p, fw.pos, F, nm, team); }
  }
  if (fw && fw.state === 'go') {
    const p = byId(fw.id);
    if (!p.alive) { fw.state = 'done'; G.rinfo.fwdRes = 'death'; fwdBuddyBack(fw); }
    else {
      if (p.stats.k > fw.k0) G.rinfo.fwdRes = 'kill';
      else if (!G.rinfo.fwdRes && p.lastEnemy && p.lastEnemy.t > fw.t0) G.rinfo.fwdRes = 'info';
      if (!p.task || !p.task.fwdUntil) { fw.state = 'done'; if (!G.rinfo.fwdRes) G.rinfo.fwdRes = 'none'; fwdBuddyBack(fw); }
    }
  }
  // 前顶结束回撤：时间到 / 拿到信息 / 受伤 / 对面人多
  for (const p of ps) {
    const t = p.task;
    if (!t || !t.fwdUntil) continue;
    const gotInfo = p.lastEnemy && p.lastEnemy.t > (t.t0 || 0) && (G.time - p.lastEnemy.t > 0.5 || !canSeeAnyEnemy(p));
    if (G.t > t.fwdUntil || gotInfo || (p.lastEnemy && G.time - p.lastEnemy.t < 1 && p.hp < 70) || contactsOf(team, 3).filter(c => D(c, p) < 14).length >= 2) {
      setTask(p, goTask(t.back, t.back.aim, gotInfo ? '拿到信息，撤回架点' : '回撤架点', 'run'));
      if (gotInfo) log(`${p.name} 前顶拿到信息，撤回`, 'call', team);
    }
  }
  if (G.spike.state === 'planted') { retakeTick(br, team, G.spike.site); return; }
  if (br.saving) return;

  // 打一枪换一个地方：交火后脱离视线，且附近还有多名敌人 → 换到看不到这些敌人的架点
  for (const p of ps) {
    const site = br.area[p.id];
    if (site !== 'A' && site !== 'B') continue;
    if (G.time - p.lastShotT > 2 || canSeeAnyEnemy(p) || G.time - (p.reposT || -99) < 5 || p.defusing) continue;
    const near = contactsOf(team, 3).filter(c => D(c, p) < 16);
    if (near.length < 2) continue;
    const cand = HOLDS[site].main.concat(HOLDS[site].link)
      .filter(h => D(h, p) > 2.5 && D(h, p) < 11 && near.every(c => !losGrid(h.x, h.y, c.x, c.y)) && ps.every(q => q === p || !q.task || D(q.task.pos, h) > 2))
      .sort((a, b) => travelDist(p, a) - travelDist(p, b));
    if (!cand.length) continue;
    p.reposT = G.time;
    const h = cand[0];
    // 新位置瞄向敌人可能过来的方向
    setTask(p, goTask(h, near[0], '换位架枪', 'run'));
  }

  // 防守道具：烟/火拖延
  for (const site of ['A', 'B']) {
    const S = SITES[site];
    for (const ek of ['main', 'link']) {
      const E = S.entries[ek];
      const key = site + ek;
      if (br.defUtil[key]) continue;
      const near = contactsOf(team, 3).filter(c => D(c, E.defSmoke) < 7).length;
      if (near >= 2) {
        const c = ps.find(p => p.util.smoke && D(p, E.defSmoke) < 30 && !p.utilReq.length);
        if (c) { reqUtil(c, 'smoke', E.defSmoke, G.time); br.defUtil[key] = true; }
        const s = ps.find(p => p.util.molly && D(p, E.choke) < 24);
        if (s && near >= 3) { reqUtil(s, 'molly', E.choke, G.time + 0.2); br.defUtil[key] = true; }
      }
    }
  }

  // 反下包：知道有人在下包 → 燃烧弹烧下包点
  if (G.spike.state === 'carried') {
    const c = byId(G.spike.carrier);
    const ct = G.intel[team].c.get(c.id);
    if (c.planting && ct && G.time - ct.t < 1.5 && !br.antiPlant) {
      const m = ps.find(p => p.util.molly && D(p, c) < 32);
      if (m) { br.antiPlant = true; reqUtil(m, 'molly', P(ct.x, ct.y), G.time); log(`${m.name} 发现对方在下包，燃烧弹封下包点`, 'call', team); }
    }
  }
  // 听到大规模进攻道具：控场者封住入口
  for (const site of ['A', 'B']) {
    const S = SITES[site];
    if (br.defUtil[site + 'exec']) continue;
    const enemyUtil = G.smokes.some(s => s.team !== team && G.time - s.t0 < 2 && inRect(s, S.rect)) || G.fx.some(f => f.k === 'flash' && G.time - f.t < 1 && inRect(f, S.rect));
    if (!enemyUtil) continue;
    br.defUtil[site + 'exec'] = true;
    const c = ps.find(p => p.util.smoke && D(p, S.entries.main.choke) < 32 && !p.utilReq.length);
    if (c && !br.defUtil[site + 'main']) { reqUtil(c, 'smoke', S.entries.main.choke, G.time + 0.3); br.defUtil[site + 'main'] = true; }
  }

  readRush(br, team, ps);
  postureTick(br, team, ps);
  tierTick(br, team, ps);
  laneTick(br, team, ps);
  pairTick(br, team, ps);

  // 读取进攻方动向并回防
  const th = { A: callThreat(team, 'A'), B: callThreat(team, 'B') };
  for (const site of ['A', 'B']) {
    const t = th[site], o = th[other(site)];
    const carrierSeen = G.spike.state === 'carried' && byId(G.spike.carrier).revealedUntil > G.time && inSiteArea(byId(G.spike.carrier), site);
    // 看到 2 人以上、3 人以上且那边打起来了、或看到带包的人还有同伴，才算确认进攻；只有脚步交给 reinforceTick 加一个人
    const level = attackSure(t) || (carrierSeen && t.v >= 2) ? 2 : 0;
    if (!level || o.v >= t.v) continue;
    if ((br.rotLevel[site] || 0) >= level && G.time - (br.rot[site] || -99) < 10) continue;
    const S = SITES[site];
    let rotators = ps.filter(p => br.area[p.id] !== site);
    if (!rotators.length) continue;
    {
      // 另一个点留一个人看守
      const os = other(site);
      const keep = rotators.filter(p => br.area[p.id] === os).sort((a, b) => (b.role === 'sent') - (a.role === 'sent'))[0];
      if (keep && o.v < 1 && rotators.length > 1) rotators = rotators.filter(p => p !== keep);
    }
    rotators = rotators.filter(p => canMove(br, p, site, 3)); // 刚决定去别处的人不再改
    if (!rotators.length) continue;
    br.rot[site] = G.time; br.rotLevel[site] = level;
    G.v13.sure++;
    for (const p of rotators) {
      moveArea(br, p, site, 3);
      callTask(p, goTask(retakeSpot(p, site), S.center, `回防集合 ${site}`, 'run'));
    }
    {
      // 合并成一次集体回防：所有正在赶往该点的人一起
      const prev = br.push && br.push.site === site && !br.push.done ? br.push : null;
      const ids = new Set([...(prev ? prev.ids : []), ...rotators.map(p => p.id)]);
      br.push = { site, ids: [...ids], t0: prev ? prev.t0 : G.time };
    }
    voiceCall(team, `他们打${site}，${vNames(team, rotators)}回防${site}`);
    log(`防守方判断进攻在 ${site} 点（看到 ${t.seen} / 听到 ${t.heard}），${rotators.length} 人集合回防`, 'call', team);
    G.clearPts[team] = CLEAR_PTS[site].slice(0, 6);
  }

  // v11.5 → v13 人数核对：指挥手里的信息能对上对面所有活着的人（认出来的 + 脚步听出的人数），
  // 而且都在另一个点那边、按时间算走不过来 → 这边不用再守了，所有人去那个点（集合后一起进点）
  if (!br.retake && G.spike.state !== 'planted') {
    const acc = accountFor(team, null);
    if (acc.all && acc.side && G.time - ((br.accT || {})[acc.side] || -99) > 8) {
      const os = acc.side, site = other(os), S = SITES[os];
      const far = acc.pts.every(c => travelDist(c, SITES[site].center) / RULES.runSpeed > G.time - c.t + 5);
      const movers = ps.filter(p => br.area[p.id] !== os && !p.saving && !p.hunting && canMove(br, p, os, 3));
      if (far && movers.length) {
        for (const p of movers) { moveArea(br, p, os, 3); callTask(p, goTask(retakeSpot(p, os), S.center, `补防 ${os}（对面位置都清楚）`, 'run')); }
        const prev = br.push && br.push.site === os && !br.push.done ? br.push : null;
        br.push = { site: os, ids: [...new Set([...(prev ? prev.ids : []), ...movers.map(p => p.id)])], t0: prev ? prev.t0 : G.time };
        br.rot[os] = G.time; br.rotLevel[os] = 2; (br.accT || (br.accT = {}))[os] = G.time;
        G.clearPts[team] = CLEAR_PTS[os].slice(0, 6);
        G.v11.allKnownRot = (G.v11.allKnownRot || 0) + 1; G.v13.acc++;
        voiceCall(team, `${allAt(acc.N, os)}，${vNames(team, movers)}去${os}`);
        log(`指挥 ${byId(G.igl[team]).name}：对面 ${acc.N} 人都对上了（都在 ${os} 点那边，赶不过来），${movers.map(p => p.name).join('、')} 不守 ${site} 了，去 ${os} 点`, 'call', team);
      }
    }
  }

  // 集合完毕后一起进点（未下包时阻止下包）
  const pu = br.push;
  if (pu && pu.done) runLater(pu);
  if (pu && !pu.done) {
    const S = SITES[pu.site];
    const grp = pu.ids.map(byId).filter(p => p.alive);
    if (!pu.split) { pu.split = true; splitRally(team, grp, pu.site, S.center, timeLeft()); }
    const arrived = grp.filter(p => p.task && D(p, p.task.pos) < 3);
    const carrier = G.spike.state === 'carried' ? byId(G.spike.carrier) : null;
    const planting = carrier && carrier.planting;
    if (!grp.length) pu.done = true;
    const late = grp.length ? lateMates(grp, p => p.task && p.task.pos, 10) : [];
    if (grp.length && !planting) holdForMates(br, 'push' + pu.site, grp, late, `一起夺回 ${pu.site} 点`);
    if (!grp.length) {}
    else if ((late.length === 0 && arrived.length >= 1 && (grp.length >= 2 || alive(team).length === 1)) || G.time - pu.t0 > 20 || planting || timeLeft() < 20) {
      pu.done = true;
      // v14.1 先定好谁留下看另一个点，再出发；不等走到一半才发现那边没人、又把人叫回去
      const os = other(pu.site), acc = accountFor(team, null);
      if (!planting && grp.length >= 3 && !ps.some(p => br.area[p.id] === os) && !siteBusy(br, os) && callThreat(team, pu.site).v < 2 && !(acc.all && acc.side === pu.site) && !(br.accT && G.time - (br.accT[pu.site] || -99) < COMMIT_T)) {
        const g = grp.filter(p => postureFree(p) && canMove(br, p, os, 0)).sort((a, b) => travelDist(a, SITES[os].center) - travelDist(b, SITES[os].center))[0];
        if (g && moveArea(br, g, os, 0)) {
          grp.splice(grp.indexOf(g), 1); g.order = null; G.v14.guard++;
          soloHold(g, os, ps.filter(q => q !== g && q.task && q.task.pos).map(q => q.task.pos), false);
          log(`${g.name} 留下看 ${os} 点，其余人去夺回 ${pu.site} 点`, 'call', team);
        }
      }
      const fl = grp.find(p => p.util.flash);
      const flAt = fl && siteFlash(fl, pu.site, flashFoes(fl, S.center));
      if (flAt) reqUtil(fl, 'flash', flAt, G.time);
      const used = [], wait = planting ? new Map() : goWaits(grp, () => S.center);
      pu.q = [];
      grp.forEach((p, i) => {
        const cand = HOLDS[pu.site].main.concat(HOLDS[pu.site].link).filter(h => used.every(u => D(u, h) > 2.5))
          .sort((a, b) => travelDist(p, a) - travelDist(p, b));
        const h = cand[0] || S.center; used.push(h);
        const w = wait.get(p.id) || 0;
        pu.q.push({ id: p.id, at: G.time + w, task: goTask(h, h.aim || S.center, `夺回 ${pu.site}`, 'run', { goT: G.time + w }) });
        p.utilReq.push({ type: 'dash', at: null, time: G.time + 0.6 + w });
      });
      runLater(pu);
      if (!freeStall(br, team)) voiceCall(team, `人齐了，一起进${pu.site}`);
      log(`防守方 ${grp.length} 人集合完毕，一起夺回 ${pu.site} 点`, 'call', team);
    }
  }
}
// 防守方别待在进攻方的烟里：能和队友拉出交叉就出烟进点，拉不出就退出烟、放点等回防
function defSmokeTick(br, team, ps) {
  for (const p of ps) {
    if (G.spike.state === 'planted' || p.smkR !== G.round) { p.smkT0 = null; p.smkR = G.round; if (G.spike.state === 'planted') continue; }
    const s = enemySmokeAt(p.x, p.y, team);
    if (s && p.smkT0 == null) p.smkT0 = G.time;
    if (!s && p.smkT0 != null) { G.v7.smkT += G.time - p.smkT0; G.v7.smkN++; p.smkT0 = null; }
    if (!s || p.saving || canSeeAnyEnemy(p) || G.time - p.smkT0 < 0.4) continue;
    if (p.smkDec === s || G.time < (p.blindUntil || 0)) continue;
    p.smkDec = s;
    const site = br.area && (br.area[p.id] === 'A' || br.area[p.id] === 'B') ? br.area[p.id] : (inSiteArea(p, 'A') ? 'A' : inSiteArea(p, 'B') ? 'B' : null);
    const inSm = q => !!enemySmokeAt(q.x, q.y, team);
    if (!site) {
      const h = HOLDS.mid.filter(q => !inSm(q)).sort((a, b) => D(p, a) - D(p, b))[0];
      if (h) { setTask(p, goTask(h, MID.choke, '出烟，换个位置看中路', 'run')); p.laneT = G.time; }
      continue;
    }
    const S = SITES[site];
    const mates = ps.filter(q => q !== p && inSiteArea(q, site) && !inSm(q));
    const H = HOLDS[site];
    const cands = [...H.main, ...H.link, ...H.both.deep].filter(h => !inSm(h) && losGrid(h.x, h.y, s.x, s.y) && D(h, s) > s.r + 1.2);
    let spot = null;
    for (const m of mates) {
      const a0 = ang(s, m);
      const ok = cands.filter(h => D(h, m) >= 4 && Math.abs(adiff(a0, ang(s, h))) >= 1.05).sort((a, b) => travelDist(p, a) - travelDist(p, b));
      if (ok.length && travelDist(p, ok[0]) < 14) { spot = { h: ok[0], m }; break; }
    }
    if (spot) {
      setTask(p, goTask(spot.h, P(s.x, s.y), `出烟进点，和 ${spot.m.name} 交叉架烟口`, 'run'));
      G.rinfo.smkOut = (G.rinfo.smkOut || 0) + 1;
      log(`${p.name} 被烟罩住，出烟进 ${site} 点和 ${spot.m.name} 拉交叉`, 'call', team);
    } else {
      const r = nearestRetake(p, site);
      setTask(p, goTask(r, S.center, `退出烟，放 ${site} 点等回防`, 'run'));
      G.rinfo.smkBack = (G.rinfo.smkBack || 0) + 1;
      log(`${p.name} 在 ${site} 点烟里${mates.length ? '和队友拉不出交叉' : '只剩自己'}，退出放点等回防`, 'call', team);
    }
    p.laneT = G.time + 8;
  }
}
function inSiteArea(p, site) { const z = zoneAt(p.x, p.y); return z && SITES[site].approach.includes(z.k); }
// 回防集合点。v14.1 固定的集合点不顺路（要多跑 5 格以上再折回来）时，就在去包点的路上、包点还看不到的地方集合
// v14.2 回防集合时错开站，不去队友已经要站的那一格
function retakeSpot(p, site) {
  const r = nearestRetake(p, site), T = matesOf(p).filter(q => q.task && q.task.kind === 'go' && q.task.pos).map(q => q.task.pos);
  for (let i = 0; i < SPREAD.length; i++) { const q = i ? spread(r, i) : r; if (T.every(u => D(u, q) >= 0.8)) return q; }
  return r;
}
function nearestRetake(p, site) {
  const S = SITES[site], H = [...HOLDS[site].main, ...HOLDS[site].link];
  let best = S.retake[0], bd = 1e9;
  for (const r of S.retake) { const d = travelDist(p, r); if (d < bd) { bd = d; best = r; } }
  const near = q => H.reduce((a, h) => { const d = travelDist(q, h); return d < a.d ? { d, h } : a; }, { d: 1e9, h: null });
  const n = near(p);
  if (!n.h || inSiteArea(p, site) || bd + near(best).d <= n.d + 5) return best;
  const eyes = [S.center, ...H], path = findPath(p, n.h) || [];
  let out = P(p.x, p.y), c = p;
  for (const q of path) {
    const k = Math.max(1, Math.ceil(D(c, q)));
    for (let i = 1; i <= k; i++) {
      const m = P(lerp(c.x, q.x, i / k), lerp(c.y, q.y, i / k));
      if (D(m, n.h) < 6 || eyes.some(e => losGrid(m.x, m.y, e.x, e.y))) return out;
      if (walkP(m.x, m.y)) out = P((m.x | 0) + 0.5, (m.y | 0) + 0.5);
    }
    c = q;
  }
  return out;
}

// ---- 保枪的经济判断（逐人）----
// 死了：下回合拿失败补贴，从短铳重新买；保下来：留着枪甲，进攻方没下包 +0，防守方保枪成功 +1000
// 死了也买得回同样（或更好）的配置 → 不保，打到最后；买不回 → 保
const ARMOR_COST = a => a >= 50 ? 1000 : a >= 25 ? 400 : 0;
function loadoutCost(p) { return WEAPONS[p.weapon].price + ARMOR_COST(p.armor); }
function moneyIfDie(p) { return Math.min(RULES.maxMoney, p.money + RULES.lossBonus[Math.min(2, G.lossStreak[p.team])]); }
function shouldSave(p) {
  if (G.round === RULES.halfRounds || G.round >= RULES.halfRounds * 2) return false; // 下回合钱会重置，保了也没用
  return moneyIfDie(p) < loadoutCost(p);
}
// 局面没救时逐人决定：买不回的人去保枪，买得回的人继续打
function decideSaves(team, ps, spots, why) {
  const sv = ps.filter(shouldSave), go = ps.filter(p => !shouldSave(p));
  sv.forEach(p => { p.saving = true; p.hunting = null; p.unsaveAt = 0; setSaveTask(p, 'init'); });
  G.v11.saveN[team === G.atk ? 0 : 1] += sv.length;
  G.rinfo.saveN = (G.rinfo.saveN || 0) + sv.length; G.rinfo.saveSkip = (G.rinfo.saveSkip || 0) + go.length;
  const fmt = p => `${p.name}（${WEAPONS[p.weapon].name}，死了下回合 ¤${moneyIfDie(p)} ${moneyIfDie(p) >= loadoutCost(p) ? '≥' : '<'} 配置 ¤${loadoutCost(p)}）`;
  if (sv.length) voiceCall(team, go.length ? `打不了，${vNames(team, sv)}保枪` : '打不了，保枪', 'save');
  if (go.length && sv.length) say(team, go[0], '我不保，再打一下', 'save');
  if (sv.length) log(`${why}：${sv.map(fmt).join('、')} 买不回来，保枪`, 'eco', team);
  if (go.length) log(`${why}：${go.map(fmt).join('、')} 下回合买得回来，不保，打到最后`, 'eco', team);
  return { sv, go };
}
// 围着包站开，站到格子中间；那个方向是墙就换个方向，不能退到包上去（会一直顶着拆包的人）
function ringSpot(p, a) {
  for (const da of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI]) {
    const x = G.spike.x + Math.cos(a + da) * 3, y = G.spike.y + Math.sin(a + da) * 3;
    if (walkP(x, y)) return P(Math.floor(x) + 0.5, Math.floor(y) + 0.5);
  }
  return P(p.x, p.y);
}
function retakeTick(br, team, site) {
  let ps = alive(team).filter(p => !p.saving);
  if (!ps.length) return;
  const S = SITES[site];
  const spikeLeft = RULES.spikeTime - (G.time - G.spike.plantT);
  const atkAlive = alive(1 - team).length;
  if (!br.retake) {
    br.retake = { phase: 'gather', site, goT: null };
    // 救不了就保枪
    const travel = ps.map(p => travelDist(p, G.spike) / RULES.runSpeed);
    const minTravel = Math.min(...travel);
    const late = minTravel + RULES.defuseTime + 1 > spikeLeft;
    // 手上是手枪这种不值钱的枪就没什么好保的：人数劣势也去回防碰运气（来不及拆才保）
    // v14.1 对方刚被闪到两个以上、我们又有人就在点边：先打这一波，2.5 秒后再看还有没有希望
    const wave = !late && atkAlive - ps.length >= 2 && minTravel < 5 && alive(1 - team).filter(e => e.blindUntil > G.time + 0.3).length >= 2;
    if (wave) { br.retake.recheck = G.time + 2.5; G.v14.wave++; log(`人数 ${ps.length}v${atkAlive}，但对方刚被闪到，先打这一波再决定保不保枪`, 'call', team); }
    if (!wave && (atkAlive - ps.length >= 2 || late)) {
      const r = decideSaves(team, ps, SAVE_SPOTS.def, `回防没希望（${ps.length}v${atkAlive}${late ? '，来不及拆' : ''}）`);
      if (!r.go.length) { br.saving = true; br.retake.phase = 'save'; return; }
      ps = r.go;
    }
    voiceCall(team, `包在${site}，等人齐一起回防`);
    log(`防守方组织回防 ${site} 点（${ps.length}v${atkAlive}）`, 'call', team);
    for (const p of ps) {
      if (inRect(p, S.rect) || D(p, G.spike) < 12) { setTask(p, goTask(p, G.spike, '守住包点', 'walk')); continue; }
      setTask(p, goTask(retakeSpot(p, site), G.spike, `回防集合 ${site}`, 'run'));
    }
    G.clearPts[team] = (br.retakePts = genPostPlant(G.spike, site).map(q => P(q.x, q.y))).concat(CLEAR_PTS[site].slice(0, 3));
  }
  const R = br.retake;
  if (R.phase === 'save') return;
  // v14.4 对面全倒了（击杀提示看得到）：离包最近的人直接跑去拆，不集合也不清点
  if (!atkAlive && !ps.some(p => p.defusing)) {
    const p = [...ps].sort((a, b) => travelDist(a, G.spike) - travelDist(b, G.spike))[0];
    if (travelDist(p, G.spike) / RULES.runSpeed + RULES.defuseTime < spikeLeft) {
      if (R.phase === 'gather') { R.phase = 'go'; R.goT = G.time; }
      R.q = [];
      if (!R.dash) { R.dash = true; p.chase = null; p.tuck = null; p.trade = null; if (!p.task || p.task.kind !== 'defuse') { setTask(p, { kind: 'defuse', pos: P(G.spike.x, G.spike.y), aim: G.spike, mode: 'run', label: '去拆包' }); G.v14.dash++; }
        for (const q of ps) if (q !== p && q.task && q.task.kind === 'defuse') setTask(q, goTask(ringSpot(q, ang(G.spike, q)), null, '清点掩护', 'run')); }
    }
  }
  if (R.recheck && G.time > R.recheck) {
    R.recheck = 0;
    const free = ps.filter(p => !canSeeAnyEnemy(p) && !p.defusing);
    if (atkAlive - ps.length >= 2 && free.length) {
      decideSaves(team, free, SAVE_SPOTS.def, `这一波没打开（${ps.length}v${atkAlive}）`);
      ps = ps.filter(p => !p.saving);
      if (!ps.length) { br.saving = true; R.phase = 'save'; return; }
    }
  }
  if (R.phase === 'gather') {
    if (!R.split && G.time - (G.spike.plantT || 0) > 0.5) { R.split = true; splitRally(team, ps, site, G.spike, spikeLeft); }
    const travel = Math.max(...ps.map(p => travelDist(p, G.spike) / RULES.runSpeed));
    const critical = spikeLeft - travel - RULES.defuseTime - 4 < 0;
    // 等最慢的人：只要时间还够（等他到了再拆也拆得完），就等
    const late = lateMates(ps, p => p.task && p.task.pos, Math.max(0, spikeLeft - RULES.defuseTime - 4));
    if (late.length && !critical && atkAlive) holdForMates(br, 'retake', ps, late, '回防进点');
    if (late.length === 0 || critical || atkAlive === 0) {
      R.phase = 'go'; R.goT = G.time;
      const rc = ps.find(p => p.util.recon);
      if (rc && atkAlive) reqUtil(rc, 'recon', G.spike, G.time);
      const fls = ps.filter(p => p.util.flash).slice(0, 2);
      fls.forEach((fl, i) => { const at = atkAlive && siteFlash(fl, site, flashFoes(fl, G.spike)); if (at) reqUtil(fl, 'flash', at, G.time + 0.6 + i * 1.2); });
      const known = contactsOf(team, 6).sort((a, b) => D(a, G.spike) - D(b, G.spike));
      const sm = ps.find(p => p.util.smoke);
      if (sm && known.length) reqUtil(sm, 'smoke', known[0], G.time + 0.2);
      const mo = ps.find(p => p.util.molly);
      if (mo && known.length) reqUtil(mo, 'molly', known[known.length > 1 ? 1 : 0], G.time + 0.3);
      // 最近的人拆包，其他人清点包围
      const sorted = [...ps].sort((a, b) => travelDist(a, G.spike) - travelDist(b, G.spike));
      const wait = critical || !atkAlive ? new Map() : goWaits(sorted, () => G.spike);
      R.q = sorted.map((p, i) => ({ id: p.id, at: G.time + (wait.get(p.id) || 0), task: i === 0 ? { kind: 'defuse', pos: P(G.spike.x, G.spike.y), aim: G.spike, mode: 'run', label: '去拆包' } : goTask(ringSpot(p, (i / sorted.length) * Math.PI * 2), null, '清点掩护', 'run') }));
      runLater(R);
      voiceCall(team, '走，进点');
      log(`防守方开始回防进点`, 'call', team);
    }
    return;
  }
  runLater(R);
  // go：如果拆包者阵亡，下一个人接手
  if (!(R.q || []).some(e => e.task.kind === 'defuse') && !ps.some(p => p.task && p.task.kind === 'defuse')) {
    const p = [...ps].sort((a, b) => D(a, G.spike) - D(b, G.spike))[0];
    if (p) setTask(p, { kind: 'defuse', pos: P(G.spike.x, G.spike.y), aim: G.spike, mode: 'run', label: '去拆包' });
  }
}

function onPlanted() {
  const dbr = G.brains[1 - G.atk];
  dbr.retake = null;
  for (const p of alive(1 - G.atk)) { p.trade = null; }
  for (const b of G.brains) b.cmd = null; // v13.6 下包以后局面变了，之前的命令作废
  callSoon(0); callSoon(1);
}

// 支援：残局 / 下包后，队友交火 → 其他人收到报点（有延迟）后赶去能看到这些敌人的位置
let SUPP_SPOTS = null;
function supportTick(team) {
  if (G.phase !== 'live') return;
  const ps = alive(team), es = alive(1 - team);
  if (!ps.length || !es.length) return;
  // v13 人多的时候：只有自己看的那片已经确认没人（看全了、一个也没有）的守方才去支援
  const small = (ps.length <= 3 && es.length <= 3) || G.spike.state === 'planted';
  const clearHere = p => {
    if (p.team === G.atk || !p.task || !p.task.aim || !G.board) return false;
    const z = zIdx(p.task.aim), c = z >= 0 ? boardView(p.team, p).get(z) : null;
    return !!c && c.exact && c.n === 0 && G.time - c.t < 1.5;
  };
  if (!small && !ps.some(clearHere)) return;
  if (!SUPP_SPOTS) SUPP_SPOTS = [].concat(HOLDS.A.main, HOLDS.A.link, HOLDS.B.main, HOLDS.B.link, HOLDS.mid, SITES.A.retake, SITES.B.retake).map(h => P(h.x, h.y));
  const engaged = ps.filter(p => canSeeAnyEnemy(p) || G.time - p.lastShotT < 1);
  if (!engaged.length) return;
  for (const p of ps) {
    if (engaged.includes(p) || stalled(p) || (p.task && p.task.cmd && cmdOf(G.brains[team])) || p.saving || p.planting || p.defusing || (p.trade && G.time < p.trade.until)) continue;
    // v14.3 正要去拆包、捡包、下包的人不叫走；刚叫过、刚就地架住的也不叫（有人在拆包除外）
    if (p.task && ['defuse', 'pickup', 'plant'].includes(p.task.kind)) continue;
    const dfN = G.spike.defuser != null && byId(G.spike.defuser).alive && byId(G.spike.defuser).defusing;
    if (G.time - (p.suppT || -99) < 6 || (!dfN && G.time - (p.ppHoldT || -99) < 3)) continue;
    if (p.team === G.atk && G.spike.state === 'carried' && G.spike.carrier === p.id) continue;
    const cleared = !small && clearHere(p);
    if (!small && !cleared) continue;
    const cs = contactsFor(p, 2).filter(c => c.src !== 'heard' && engaged.some(m => D(m, c) < 16) && D(p, c) < 28);
    if (!cs.length) continue;
    const c = cs.sort((a, b) => D(p, a) - D(p, b))[0];
    if (D(p, c) < 9) continue; // 已经在附近，交给对枪逻辑
    const spots = SUPP_SPOTS.filter(q => D(q, c) > 5 && D(q, c) < 18 && losGrid(q.x, q.y, c.x, c.y)).sort((a, b) => travelDist(p, a) - travelDist(p, b));
    const sp = spots[0];
    if (!sp || travelDist(p, sp) > 30) continue;
    const mate = engaged.sort((a, b) => D(a, c) - D(b, c))[0];
    setTask(p, goTask(sp, P(c.x, c.y), `支援 ${mate.name}`, 'auto', { supp: G.time, quiet: true, quietR: 5, back: p.task && p.task.back }));
    p.suppT = G.time; G.teamInfo[team].supp++;
    if (cleared) G.v13.selfSup++;
    log(`${p.name} ${cleared ? `看的${zoneName(p.task.aim.x, p.task.aim.y)}确认没人，` : ''}收到 ${mate.name} 报点，赶去 ${zoneName(sp.x, sp.y)} 支援`, 'call', team);
  }
}

// ---------------- 动态防守：全图五条路 ----------------
const LANES = [
  { k: 'Amain', site: 'A', ent: 'main' }, { k: 'Alink', site: 'A', ent: 'link' },
  { k: 'mid', site: 'mid', ent: null },
  { k: 'Blink', site: 'B', ent: 'link' }, { k: 'Bmain', site: 'B', ent: 'main' },
];
const laneName = L => L.site === 'mid' ? '中路' : SITES[L.site].entries[L.ent].name;
function lanesOf(br, p) {
  const a = br.area[p.id];
  if (a === 'mid') return ['mid'];
  if (a !== 'A' && a !== 'B') return [];
  const e = entOf(p.task, a);
  if (p.task && p.task.watchE) return [a + p.task.watchE];
  if (e === 'both') return [a + 'main', a + 'link'];
  return e ? [a + e] : [];
}
function laneFree(p) {
  return !canSeeAnyEnemy(p) && !(p.trade && G.time < p.trade.until) && !p.defusing && G.time - p.lastShotT > 2 && !(p.pairUntil > G.time) && !(p.task && (p.task.fwdUntil || p.task.supp)) && G.time - (p.laneT || -99) > 6;
}
function laneTick(br, team, ps) {
  if (G.spike.state === 'planted' || G.time - (br.laneTk || -9) < 1) return;
  br.laneTk = G.time;
  const rushSite = br.rush ? br.rush.site : null;
  const cover = {};
  for (const p of ps) for (const k of lanesOf(br, p)) (cover[k] = cover[k] || []).push(p);
  G.rinfo.covN += LANES.filter(L => cover[L.k]).length; G.rinfo.covT += 5;
  // 静止时间统计
  for (const p of ps) {
    if (p.lastLanePos && D(p, p.lastLanePos) < 0.5) p.stillAcc = (p.stillAcc || 0) + 1; else p.stillAcc = 0;
    p.lastLanePos = P(p.x, p.y);
    const sm = G.rinfo.still || (G.rinfo.still = {});
    sm[p.id] = Math.max(sm[p.id] || 0, p.stillAcc);
  }
  const used = ps.filter(q => q.task).map(q => q.task.pos);
  // 防止钉死：长时间没有任何情报 → 同一条路换一个架点（静步）；附近有动静 → 按人数前压/后撤半步
  const nE = alive(1 - team).length;
  for (const p of ps) {
    if (!p.task || !laneFree(p) || D(p, p.task.pos) > 1 || p.task.watch || p.task.watchE || p.task.hurt || br.area[p.id] === rushSite) continue;
    if (!p.stiffLim) p.stiffLim = rr(14, 22) - p.st.aggr / 100 * 4;
    const lk = lanesOf(br, p)[0];
    if (!lk) continue;
    const L = LANES.find(x => x.k === lk);
    const list = L.site === 'mid' ? HOLDS.mid : p.task.cross ? HOLDS[L.site].cross : tierList(p, L.site, HOLDS[L.site][L.ent]);
    const choke = L.site === 'mid' ? MID.choke : SITES[L.site].entries[L.ent].choke;
    const near = contactsFor(p, 4).filter(c => D(c, choke) < 12).length;
    const quiet = !contactsFor(p, p.stiffLim).some(c => D(c, p) < 22);
    let h = null, label = '';
    if (near && G.time - (p.shadeT || -99) > 10) {
      p.shadeT = G.time;
      // v14 人不少、来的不多、又有人能补，才往前；否则往后
      const fwd = ps.length >= nE && near <= 1 && !isHurt(p) && ps.some(q => q !== p && coversSpot(q, p));
      const d0 = D(p.task.pos, choke);
      const c = list.filter(q => used.every(u => D(u, q) > 2) && D(q, p) > 1.5 && D(q, p) < 6 && (fwd ? D(q, choke) < d0 - 1 : D(q, choke) > d0 + 1));
      if (c.length) { h = c[0]; label = fwd ? `${laneName(L)} 有动静，前压半步` : `${laneName(L)} 有动静，后撤半步`; }
    } else if (quiet && p.stillAcc >= p.stiffLim) {
      const c = list.filter(q => used.every(u => D(u, q) > 2) && D(q, p) > 2.5 && D(q, p) < 8);
      if (c.length) { h = c[Math.floor(rng() * Math.min(3, c.length))]; label = `换架点 ${laneName(L)}`; }
      p.stiffLim = rr(14, 22) - p.st.aggr / 100 * 4;
    }
    if (!h) continue;
    const extra = { ...(p.task.ent ? { ent: p.task.ent } : {}), ...(p.task.cross ? { cross: true } : {}), ...(p.task.mid ? { mid: true } : {}), quiet: true, quietR: 99 };
    setTask(p, goTask(h, L.site === 'mid' ? MID.choke : (h.aim || choke), label, 'walk', extra));
    used.push(h); p.laneT = G.time; p.stillAcc = 0;
    G.rinfo.reHold = (G.rinfo.reHold || 0) + 1;
  }
}
