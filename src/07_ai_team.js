// ======================= 团队 AI（指挥） =======================
const PLAN_NAMES = { rush: '快攻', exec: '道具爆弹', split: '分推夹击', default: '默认控图', fake: '假打转点' };
const other = s => (s === 'A' ? 'B' : 'A');
const roleP = (ps, role) => ps.find(p => p.role === role);
const reqUtil = (p, type, at, time, leadId = null, through = false, why = 'other') => {
  if (p && p.alive && p.util[type] > 0) {
    const req = { type, at, time, leadId, through, why };
    p.utilReq.push(req);
    return req;
  }
};
const timeLeft = () => RULES.roundTime - G.t;
// 集合时彼此错开站位（往身后方向排开）
const SPREAD = [[0, 0], [-1, 1], [1, 1], [0, 2], [-1, 2.5], [1, 2.5]];
function spread(pt, i) {
  const [dx, dy] = SPREAD[i % SPREAD.length];
  for (const k of [1, 0.6, 0.3, 0]) { const q = P(pt.x + dx * k, pt.y + dy * k); if (walkP(q.x, q.y) && walkP(q.x + 0.3, q.y) && walkP(q.x - 0.3, q.y)) return q; }
  return P(pt.x, pt.y);
}

// ---------------- 进攻 ----------------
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
  br.phase = 'setup'; br.saveChecked = false; br.phaseT = 0; br.groups = null; br.exec = null; br.decided = false;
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
    ps.forEach((p, i) => setTask(p, goTask(spread(S.entries.main.staging, i), S.entries.main.choke, `快攻集合 ${S.entries.main.name}`, 'run')));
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
    for (const p of fakers) setTask(p, goTask(F.entries.main.staging, F.entries.main.choke, `佯攻 ${F.entries.main.name}（跑动出声）`, 'run'));
    ps.filter(p => !fakers.includes(p)).forEach((p, i) => setTask(p, goTask(spread(S.entries.main.staging, i), S.entries.main.choke, `静步摸向 ${S.entries.main.name}`, 'walk')));
    br.phase = 'fake'; br.fakeT = null; br.shift0 = G.rinfo.shift;
  } else {
    // 默认：分散控图
    const spots = shuffle(['Amain', 'Bmain', 'mid', rng() < 0.5 ? 'Awin' : 'Bgar']);
    // 携包者排在第五，跟主道队友双控，不单摸侧翼。
    const order = ps.filter(p => p !== carrier).sort((a, b) => (a.role === 'entry' ? -1 : 0) - (b.role === 'entry' ? -1 : 0));
    order.push(carrier);
    const usedSpots = [];
    order.forEach((p, i) => {
      const k = i < 4 ? spots[i] : (rng() < 0.5 ? 'Amain' : 'Bmain');
      // 保守控图：贴着掩体、对面纵深看不到的位置，静步进场
      const c = CTRL_SPOTS[k].hold.find(h => !usedSpots.includes(h)) || CTRL_SPOTS[k].hold[0];
      usedSpots.push(c);
      setTask(p, goTask(c, c.aim, `控图 ${CTRL_SPOTS[k].name}（掩体位）`, 'auto', { jiggle: p !== carrier, quiet: true, lane: k }));
      p.ctrlZone = k;
    });
    const lurk = ps.find(p => p.ctrlZone === 'Awin' || p.ctrlZone === 'Bgar');
    if (lurk && lurk.st.sense > 70 && rng() < 0.6) br.lurker = lurk.id;
    br.phase = 'control';
    br.spaceAt = rr(12, 20); br.space = null;
  }
  const recent = G.adapt.filter(r => r.atk === team && r.push);
  if (recent.length >= 2 || econ === 'anti') {
    const lane = recent.at(-1)?.push || br.site;
    const k = lane === 'mid' ? lane : lane + 'main';
    const h = CTRL_SPOTS[k].hold[0];
    const pair = ps.filter(p => p !== carrier && !br.fakers?.includes(p.id))
      .sort((a, b) => D(a.task.pos, h) - D(b.task.pos, h)).slice(0, 2);
    if (pair.length === 2 && br.plan !== 'rush') {
      br.guard = pair.map((p, i) => {
        const task = p.task;
        setTask(p, goTask(spread(h, i + 2), h.aim, econ === 'anti' ? '反经济双架远线' : '双架防前压', 'auto'));
        return { p, task, guard: p.task };
      });
      G.rinfo.adaptCounters++;
    }
  }
  setupAtkDefault(br, team, ps);
  G.clearPts[team] = [...CLEAR_PTS.A, ...CLEAR_PTS.B];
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
      const c = CTRL_SPOTS[k].hold[0];
      setTask(p, goTask(c, c.aim, `默认：抢 ${CTRL_SPOTS[k].name}`, br.plan === 'fake' ? 'run' : 'auto', { jiggle: true, quiet: br.plan !== 'fake', lane: k, dflt: true }));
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
    br.dl.push({ id: z.id, k: z.k, util, at: C.hold[0].aim, spot: P(C.hold[0].x, C.hold[0].y), done: false, arr: false });
  }
  G.rinfo.atkDef = br.dl.length;
}
const canAssist = (q, p, at) => q.alive && q !== p && q.util.flash && !canSeeAnyEnemy(q) &&
  D(q, p) <= 12 && D(q, at) < 24;
function atkDefaultTick(br, team) {
  if (!br.dl || !br.dl.length || G.spike.state === 'planted') return;
  for (const z of br.dl) {
    const p = byId(z.id);
    if (!p.alive) continue;
    if (!z.done && z.util && G.t > 2 && D(p, z.spot) < 9) {
      z.done = true;
      if (z.util === 'flash' && !contactsFor(p, 4).some(c => D(c, z.at) < 10)) continue;
      const at = z.util === 'recon' ? P(lerp(z.spot.x, z.at.x, 1.6), lerp(z.spot.y, z.at.y, 1.6)) : z.at;
      reqUtil(p, z.util, walkP(at.x, at.y) ? at : z.at, G.time, null, false, 'default');
      G.rinfo.defUtilA = (G.rinfo.defUtilA || 0) + 1;
      log(`进攻方默认：${CTRL_SPOTS[z.k].name} ${p.name} ${z.util === 'flash' ? '闪光' : '侦察'}开路 → 占位`, 'call', team);
    }
    if (!z.arr && D(p, z.spot) < 1.5) { z.arr = true; z.arrT = G.time; }
    if (z.arr && !z.hit && G.time - z.arrT < 6 && canSeeAnyEnemy(p)) { z.hit = true; G.rinfo.atkDefHit = (G.rinfo.atkDefHit || 0) + 1; }
  }
}
// 控图推进：在一条路上用闪光（或侦察）开路，推进到更靠前的掩体位
function takeSpace(br, team, ps) {
  const lanes = ['Amain', 'Bmain', 'mid'].filter(k => CTRL_SPOTS[k].deep.length &&
    ps.some(p => p.ctrlZone === k && p.id !== G.spike.carrier && p.task && !p.jig && D(p, p.task.pos) < 4 && !canSeeAnyEnemy(p)));
  br.space = { t: G.time, st: 'done', n: (br.space?.n || 0) + 1 };
  if (!lanes.length) return;
  const k = lanes.sort((a, b) => heatSum(team, [a]) - heatSum(team, [b]))[0];
  const L = CTRL_SPOTS[k];
  const runner = ps.filter(p => p.ctrlZone === k && p.id !== G.spike.carrier).sort((a, b) => b.st.aggr - a.st.aggr || a.id - b.id)[0];
  if (!runner) return;
  const deep = L.deep[0];
  // 先要道具：闪不行就换侦察，两样都没有才看跟枪
  const flasher = ps.filter(p => p.util.flash && !p.utilReq.length && D(p, deep) < 22).sort((a, b) => D(a, deep) - D(b, deep) || a.id - b.id)[0];
  const veto = flasher ? flashWorth(flasher, { why: 'space', leadId: runner.id, at: deep.aim }) : 'none';
  let req = null, by = null;
  const at = G.time + Math.max(0, (deep.gate ? travelDist(runner, deep.gate) : 0) / 2.4 - 0.4);
  if (flasher && (!veto || veto === 'noSwing')) { by = flasher; req = reqUtil(flasher, 'flash', deep.aim, at, runner.id, false, 'space'); }
  else {
    if (flasher) { const key = 'space:pre:' + veto; G.rinfo.flashDrop[key] = (G.rinfo.flashDrop[key] || 0) + 1; }
    if (deep.cross) by = ps.find(p => p.util.recon && !p.utilReq.length && D(p, deep) < 30);
    if (by) req = reqUtil(by, 'recon', deep.aim, at, null, false, 'space');
  }
  // 跟枪的人补到推进者原来的位置，隔一个身位
  const mate = ps.filter(p => p !== runner && p.id !== G.spike.carrier && !p.jig && travelDist(p, runner) < 14 && !canSeeAnyEnemy(p)).sort((a, b) => travelDist(a, runner) - travelDist(b, runner))[0];
  const quietGo = deep.hid && !contactsOf(team, 6).some(c => D(c, deep) < 11);
  if (!req && (deep.cross || (!mate && !quietGo))) { G.rinfo.spaceSkip = (G.rinfo.spaceSkip || 0) + 1; return; }
  br.space = { ...br.space, st: 'prep', k, deep, runner: runner.id, mate: mate?.id ?? null, by: by?.id, req, type: req?.type, until: G.time + 9, quietGo };
  if (deep.gate && D(runner, deep.gate) > 0.6) setTask(runner, goTask(deep.gate, deep.aim, `贴角前移 ${L.name}`, 'auto', { quiet: true, lane: k, noCover: true }));
  if (mate) { const h = L.hold.find(h => D(h, runner.task.pos) > 1.2) || L.hold[0]; setTask(mate, goTask(h, h.aim, `跟枪 ${L.name}（掩体位）`, 'auto', { quiet: true, lane: k })); }
}
// 道具真的落地、或跟枪的人已经能补到，才放推进者走；等不到就留在硬角后听
function spaceTick(br, team) {
  const s = br.space;
  if (!s || s.st === 'done') return;
  if (s.st === 'go') {
    const p = byId(s.runner);
    if (!p.alive || !p.task || D(p, p.task.pos) < 0.7 || canSeeAnyEnemy(p) || G.time > s.until) s.st = 'done';
    return;
  }
  const p = byId(s.runner), m = s.mate != null ? byId(s.mate) : null;
  const heard = contactsOf(team, 3).filter(c => D(c, s.deep) < 9).length;
  const landed = s.req && G.utilLog.some(u => u.team === team && u.type === s.type && u.t >= s.t && D(u, s.deep.aim) < 4 && G.time - u.t < (s.type === 'flash' ? 0.8 : 3) && G.time - u.t > (s.type === 'recon' ? 0.6 : 0));
  const backed = m && m.alive && D(m, p) < 5 && !canSeeAnyEnemy(m) && !s.deep.cross;
  if (!p.alive || canSeeAnyEnemy(p) || p.jig || heard >= 2 || G.time > s.until ) {
    s.st = 'done'; G.rinfo.spaceSkip = (G.rinfo.spaceSkip || 0) + 1;
    return;
  }
  // 有闪就等闪，只有跟枪时要求附近没有新鲜报点
  const atGate = p.task && D(p, p.task.pos) < 0.7, waiting = s.req && !s.req.drop && G.time < s.req.time + 4;
  if (!atGate || (!landed && (s.deep.cross || waiting || heard || !(backed || s.quietGo)))) return;
  const L = CTRL_SPOTS[s.k];
  setTask(p, goTask(s.deep, s.deep.aim, `推进 ${L.name}（掩体位）`, landed && s.type === 'flash' ? 'run' : 'walk', { jiggle: true, lane: s.k }));
  p.ctrlZone = null; s.st = 'go'; G.rinfo.space++;
  log(`进攻方在 ${L.name} ${landed ? (s.type === 'flash' ? '闪光' : '侦察') : backed ? '双人跟枪' : '无报点静步'}推进，拿图权`, 'call', team);
}
// nLink：走连廊（经中路）的人数
function assignGroups(br, ps, nLink, team = G.atk) {
  const S = SITES[br.site];
  const sorted = [...ps].sort((a, b) =>
    (travelDist(a, S.entries.link.staging) - travelDist(a, S.entries.main.staging)) -
    (travelDist(b, S.entries.link.staging) - travelDist(b, S.entries.main.staging)));
  const link = nLink > 0 ? sorted.slice(0, Math.min(nLink, ps.length - 1)) : [];
  const main = sorted.filter(p => !link.includes(p));
  if (link.length === 1 && link[0].id === G.spike.carrier) main.push(link.pop());
  br.groups = { main: main.map(p => p.id), link: link.map(p => p.id) };
  main.forEach((p, i) => setTask(p, goTask(spread(S.entries.main.staging, i), S.entries.main.choke, `集合 ${S.entries.main.name}`, 'auto')));
  link.forEach((p, i) => setTask(p, goTask(spread(S.entries.link.staging, i), MID.choke, `集合 中路→${S.entries.link.name}`, 'auto')));
  G.clearPts[team] = CLEAR_PTS[br.site].concat(link.length ? HOLDS.mid.slice(0, 4).map(h => P(h.x, h.y)) : []);
}

// 默认转进点：就近分组，不跨图集合；另一侧留一人牵制/摸后；静步集合
function collapse(br, team, ps) {
  const S = SITES[br.site], O = SITES[other(br.site)];
  const mySide = k => k === (br.site === 'A' ? 'Amain' : 'Bmain') || k === (br.site === 'A' ? 'Awin' : 'Bgar');
  const farSide = p => (br.site === 'A' ? p.x > 44 : p.x < 20);
  let lurker = br.lurker != null && br.lurker !== G.spike.carrier && ps.length >= 5 && byId(br.lurker).alive && farSide(byId(br.lurker)) ? byId(br.lurker) : null;
  if (!lurker && ps.length >= 5 && rng() < 0.5) lurker = ps.filter(p => farSide(p) && G.spike.carrier !== p.id).sort((a, b) => b.st.sense - a.st.sense)[0] || null;
  br.lurker = lurker ? lurker.id : null;
  const rest = ps.filter(p => p !== lurker);
  const main = [], link = [];
  // 中路在手才分一路走连廊夹击，否则全部从主道打
  const midOk = Math.max(ctrlOf('mid'), ctrlOf('midtop')) > 0.3;
  for (const p of rest) {
    const dm = travelDist(p, S.entries.main.staging), dl = travelDist(p, S.entries.link.staging);
    if (!midOk || mySide(p.ctrlZone) || dm <= dl + 2) main.push(p); else link.push(p);
  }
  while ((main.length < 2 || link.length > 2) && link.length) main.push(link.shift());
  if (link.length === 1 && link[0].id === G.spike.carrier) main.push(link.pop());
  br.groups = { main: main.map(p => p.id), link: link.map(p => p.id) };
  main.forEach((p, i) => setTask(p, goTask(spread(S.entries.main.staging, i), S.entries.main.choke, `转进 ${S.entries.main.name}`, 'auto', { quiet: true, quietR: 20 })));
  link.forEach((p, i) => setTask(p, goTask(spread(S.entries.link.staging, i), MID.choke, `转进 中路→${S.entries.link.name}`, 'auto', { quiet: true, quietR: 20 })));
  if (lurker) {
    // 牵制：留在另一侧，进点开始时出声，之后去堵回防
    const st = O.entries.main.staging;
    setTask(lurker, goTask(D(lurker, st) < 12 ? P(lurker.x, lurker.y) : st, O.entries.main.choke, `牵制 ${O.entries.main.name}`, 'walk', { lurk: true }));
  }
  G.clearPts[team] = CLEAR_PTS[br.site].concat(link.length ? HOLDS.mid.slice(0, 4).map(h => P(h.x, h.y)) : []);
}

function tempoOf(br, team, ps) {
  if (G.spike.state === 'planted') return 0;
  const slack = timeLeft() - attackNeed(br, team, ps);
  return slack > 20 ? 0 : slack > 10 ? 1 : slack > 3 ? 2 : 3;
}
// 只在放行队列中等待，最后一人、读秒或已等满四秒时直接进点。
function bagHold(br, team, ps, p, e, site) {
  if (G.spike.state !== 'carried' || G.spike.carrier !== p.id || ps.length <= 1) return false;
  if (ps.some(q => q !== p && inRect(q, site.rect))) return false;
  e.holdT ??= G.time;
  return G.time - e.holdT < 4 && timeLeft() > attackNeed(br, team, ps) + 2;
}
function attackTick(br, team) {
  const ps = alive(team).filter(p => !p.saving);
  br.tempo = tempoOf(br, team, ps);
  if (!ps.length) return;
  const S = SITES[br.site];
  const tl = timeLeft();
  const defAlive = alive(1 - team).length;

  if (G.spike.state === 'planted') { if (br.phase !== 'post') { br.phase = 'post'; setupPostPlant(br, team); } postPlantTick(br, team); return; }
  if (br.guard && (G.t >= 14 || !['control', 'gather', 'fake'].includes(br.phase))) {
    for (const { p, task, guard } of br.guard) if (p.alive && p.task === guard) setTask(p, task);
    br.guard = null;
  }
  atkDefaultTick(br, team);

  // 炸弹掉落：最近的人去捡
  if (G.spike.state === 'dropped') {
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

  if (cancelAttack(br, team, ps)) return;
  if (br.phase === 'control') {
    const adv = ps.length - defAlive;
    // 控图推进：选一路，闪光开路拿图权
    if (!br.space && G.t > br.spaceAt) takeSpace(br, team, ps);
    spaceTick(br, team);
    // 决策前 12 秒：情报不足 2 人就用侦察扫离得近、看得少的一侧
    if (!br.scan && G.t > br.decideBy - 12 && G.located[team] < 2) {
      const q = ps.find(p => p.util.recon && !p.utilReq.length && !p.jig && !canSeeAnyEnemy(p));
      if (q) {
        const z = ['A', 'B'].map(k => ({ k, d: D(q, SITES[k].recon) })).filter(o => o.d < 33).sort((a, b) => a.d - b.d)[0];
        if (z) { br.scan = true; reqUtil(q, 'recon', SITES[z.k].recon, G.time, null, false, 'scan'); G.rinfo.scan = 1; }
      }
    }
    // 情报：两个点方向各估计有几个防守；每秒记一次，用来听转点
    const hA = heatSum(team, ['Asite', 'Aback', 'Alink']), hB = heatSum(team, ['Bsite', 'Bback', 'Blink']);
    const loc = G.located[team];
    if (!br.hHist) br.hHist = [];
    if (!br.hHist.length || G.t - br.hHist[br.hHist.length - 1].t >= 1) br.hHist.push({ t: G.t, hA, hB });
    const old = br.hHist.find(h => G.t - h.t <= 6 && G.t - h.t >= 3.5);
    let site = null, why = null;
    const dirA = (hB - hA) * 0.7, sk = G.mem[team].siteLoss;
    // ① 控图阶段拿到人头：打少了人的那个点
    const defKills = G.kills.filter(k => k.vt !== team && G.time - k.t < 60);
    if (adv >= 1 && G.t > 6 && defKills.length) {
      const v = byId(defKills[defKills.length - 1].v);
      site = v.x < 32 ? 'A' : 'B';
      why = `控图拿下 ${v.name}，人数 ${ps.length}v${defAlive} → 立即打 ${site}`;
    }
    // ② 听到转点：一侧明显变空、另一侧变多
    else if (old && G.t > 15 && contactsIn(team, ['midtop', 'dspawn', 'Alink', 'Blink', 'Aback', 'Bback'], 3) >= 1) {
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
      const spent = G.intel[team].utilOut || {};
      const sa = 1 + dirA + (sk.B - sk.A) * 0.2 + utilOpening(spent.A) - utilOpening(spent.B);
      site = rng() < clamp(sa / 2, 0.12, 0.88) ? 'A' : 'B';
      why = `${tl < attackNeed(br, team, ps) + 12 ? '读秒' : '时间到'}（剩 ${Math.ceil(tl)} 秒，已定位 ${loc} 人，A 约 ${hA.toFixed(1)} / B 约 ${hB.toFixed(1)}）→ 打 ${site}`;
    }
    if (site) {
      br.site = site; br.why = why;
      collapse(br, team, ps);
      br.phase = 'gather'; br.gatherT = 0; br.gatherT0 = G.t;
      G.rinfo.locExec = loc; G.rinfo.why = why.split(/[，（]/)[0].replace(/ .*/, '');
      log(`进攻方决策：${why}`, 'call', team);
    }
    return;
  }

  if (br.phase === 'fake') {
    const F = SITES[other(br.site)];
    const fakers = (br.fakers || []).map(byId).filter(p => p.alive);
    const arrived = fakers.filter(p => D(p, F.entries.main.staging) < 4);
    if (fakers.length && br.fakeT === null && ((arrived.length >= Math.max(1, fakers.length) && G.t > br.fakeAt) || G.t > br.fakeAt + 8 || tl < attackNeed(br, team, ps) + 10)) {
      br.fakeT = G.t;
      const c = fakers.find(p => p.util.smoke) || roleP(ps, 'ctrl');
      if (c) { reqUtil(c, 'smoke', F.smokes.back, G.time); reqUtil(c, 'smoke', F.smokes.link, G.time + 0.4); }
      const f = fakers.find(p => p.util.flash);
      if (f) reqUtil(f, 'flash', F.entries.main.flash, G.time + 1, null, false, 'fake');
      log(`进攻方在 ${F.key} 点佯攻：${fakers.map(p => p.name).join('、')} 跑动出声、投放道具`, 'call', team);
    }
    // 佯攻后：等防守转过去（读到补位）或最多 6 秒，主力开打，佯攻的人跟进
    if (!fakers.length || br.fakeT !== null && (G.t - br.fakeT > 6 || (G.rinfo.shift > br.shift0 && G.t - br.fakeT > 2))) {
      if (br.fakeT !== null && G.rinfo.shift > br.shift0) { G.rinfo.fakeBite = (G.rinfo.fakeBite || 0) + 1; log('防守方被假打骗动，主力开打', 'call', team); }
      const real = ps.filter(p => !fakers.includes(p));
      br.groups = { main: real.map(p => p.id), link: [] };
      for (const p of fakers) setTask(p, goTask(S.entries.link.staging, MID.choke, `佯攻结束，转 中路→${S.entries.link.name}`, 'run'));
      br.groups.link = fakers.map(p => p.id);
      br.phase = 'gather'; br.gatherT = 0; br.gatherT0 = G.t; br.firstArrive = G.t;
      log(`进攻方转点 → ${br.site} 点`, 'call', team);
    }
    return;
  }

  if (br.phase === 'gather') {
    br.gatherT += 0.25;
    const groupsReady = ['main', 'link'].every(g => {
      const ids = br.groups[g].filter(id => byId(id).alive);
      if (!ids.length) return true;
      const st = S.entries[g].staging;
      return ids.filter(id => D(byId(id), st) < 3.2).length >= Math.ceil(ids.length * 0.7);
    });
    const anyArrived = ps.some(p => D(p, S.entries.main.staging) < 3.5 || D(p, S.entries.link.staging) < 3.5);
    if (anyArrived && br.firstArrive == null) br.firstArrive = G.t;
    const waitScale = [1, 0.6, 0.3, 0][br.tempo];
    const waitMax = (br.plan === 'rush' ? 3 : 10) * waitScale;
    // 牵制位听到/看到防守往进点方向转：不等了，马上打
    const lk = br.lurker != null ? byId(br.lurker) : null;
    if (lk && lk.alive && !br.lurkCall && br.plan === 'default') {
      const O = SITES[other(br.site)];
      const span = D(O.center, S.center);
      const rot = contactsOf(team, 2).filter(c => c.t > br.gatherT0 && D(c, lk) < 22 && D(c, O.center) > 5 && D(c, S.center) < span - 4);
      if (rot.length && G.t - br.gatherT0 > 1.5) {
        br.lurkCall = true; G.rinfo.lurkCall = (G.rinfo.lurkCall || 0) + 1;
        log(`${lk.name} 听到 ${other(br.site)} 点有人往 ${br.site} 转 → 不等了，马上打`, 'call', team);
        startExecute(br, team); return;
      }
    }
    const timeout = br.plan === 'default' ? G.t - br.gatherT0 > (MAP_ID === 'port' ? 14 : 12) * waitScale : (br.firstArrive != null && G.t - br.firstArrive > waitMax);
    const need = attackNeed(br, team, ps);
    if (tl < need) {
      if (!br.lateCall) { br.lateCall = true; G.rinfo.lateExec = 1; log(`读秒：只剩 ${Math.ceil(tl)} 秒（进点下包至少要 ${Math.ceil(need)} 秒），不等了，进 ${br.site} 点`, 'call', team); }
      startExecute(br, team);
    } else if ((groupsReady || timeout) && G.t >= br.execAt) startExecute(br, team);
    else if ((groupsReady || timeout) && !br.waitLog) { br.waitLog = true; log(`进攻方在 ${br.site} 点外架好，等到约 ${Math.ceil(RULES.roundTime - br.execAt)} 秒再打`, 'call', team); }
    return;
  }

  if (br.phase === 'exec') {
    const ex = br.exec;
    for (const e of ex.order) {
      if (!e.retry && ['noSwing', 'leadDead'].includes(e.req?.drop) && G.time <= e.req.time + 3.5) {
        e.retry = true;
        const group = e.group.map(byId).filter(q => q.alive);
        const lead = byId(e.id).alive ? byId(e.id) : group[0];
        const fl = lead && group.find(q => q.id !== e.thrower && !q.utilReq.length && canAssist(q, lead, e.req.at));
        if (fl) {
          // 补闪沿用原请求的时效，不延长首人的等待。
          reqUtil(fl, 'flash', e.req.at, e.req.time, lead.id, false, 'exec');
          e.flash = fl.id; e.request = G.time;
        }
      }
      if (!e.sent && e.flash != null && !e.synced) {
        const pr = G.projs.find(q => q.owner === e.flash && q.type === 'flash' && q.t0 >= e.request);
        if (pr) {
          e.at = Math.max(e.waitUntil || 0, pr.t1 + 0.30);
          e.synced = true;
        }
      }
    }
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
    // 依次放人进点
    for (const e of ex.order) {
      const p = byId(e.id);
      if (!p.alive || e.sent) continue;
      // 搭档按首人真正拉出的时间跟进，避免投闪延误导致抢跑。
      if (e.after && byId(e.after.id).alive) {
        if (!e.after.sent || G.time < e.after.sentAt + 0.45) continue;
      } else if (G.time < e.at) continue;
      if (bagHold(br, team, ps, p, e, S)) { G.rinfo.bagHold = 1; continue; }
      e.sentAt = G.time;
      e.sent = true;
      // 背包的人最后进，有队友已经进点就直接去最安全的下包点
      if (G.spike.state === 'carried' && G.spike.carrier === p.id && ex.order.some(o => o.sent && o.id !== p.id && byId(o.id).alive)) {
        const recent = contactsOf(team, 4);
        const pool = S.plantSpots.filter(sp => recent.every(c => !losGrid(c.x, c.y, sp.x, sp.y) || smokeBlocks(c.x, c.y, sp.x, sp.y)));
        const sp = (pool.length ? pool : S.plantSpots).slice().sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
        setTask(p, { kind: 'plant', pos: P(sp.x, sp.y), aim: null, mode: 'run', label: '去下包' });
        continue;
      }
      const visible = S.retake.filter(q => losGrid(e.spot.x, e.spot.y, q.x, q.y));
      setTask(p, goTask(e.spot, pick(visible.length ? visible : S.retake), p.role === 'entry' ? '突破进点' : '跟进', 'run', { entry: p.role === 'entry', execute: true }));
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
        const toS = ang(sm, S.center), beyond = P(sm.x + Math.cos(toS) * (sm.r + 2.5), sm.y + Math.sin(toS) * (sm.r + 2.5));
        const atFlash = walkP(beyond.x, beyond.y) ? beyond : S.center;
        const fl = ps.find(p => p.util.flash > 0 && D(p, sm) < 22 && !p.utilReq.length &&
          !p.reloadUntil && canDeploy(p, 'flash') && !flashWorth(p, { why: 'exec', leadId: lead.id, at: atFlash, through: true }));
        // 闪已撤单且无位移时不再按有闪的节拍强冲。
        if (fl || lead.util.dash) {
          ex.push = { sm, t0: G.time, lead: lead.id };
          G.rinfo.smokePush = (G.rinfo.smokePush || 0) + 1;
          if (fl) reqUtil(fl, 'flash', atFlash, G.time, lead.id, true, 'exec');
          lead.pushFrom = G.time + (fl ? 0.5 : 0.1); lead.pushUntil = G.time + 7; lead.pathT = -9;
          let at = lead.pushFrom + 0.3;
          for (const p of execs.concat(ps.filter(q => !execs.includes(q))).filter(q => q !== lead)) { at += rr(0.4, 0.8); p.pushFrom = at; p.pushUntil = at + 7; }
          log(`${zoneName(sm.x, sm.y)} 被烟封住 → 坚持执行：${lead.name} ${lead.util.dash > 0 ? '冲烟' : '突烟'}，其余人跟进`, 'call', team);
        }
      }
    } else {
      const P0 = ex.push;
      for (const p of ps) if (p.pushFrom && G.time >= p.pushFrom && !p.pushGo) { p.pushGo = true; p.pathT = -9; }
      const lead = byId(P0.lead);
      if (lead.alive && !P0.dashed && lead.util.dash > 0 && G.time >= lead.pushFrom && D(lead, P0.sm) < P0.sm.r + 1.6) { P0.dashed = true; reqUtil(lead, 'dash', null, G.time); }
    }
    // 下包判断
    const carrier = G.spike.state === 'carried' ? byId(G.spike.carrier) : null;
    if (carrier && carrier.alive && (!carrier.task || carrier.task.kind !== 'plant')) {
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

// 读秒：从现在到下完包至少要多久（携包者走到包点 + 下包 + 打进去的余量）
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
  const rush = br.plan === 'rush';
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
  if (ini) reqUtil(ini, 'recon', S.recon, now + 0.1);
  // 快攻首闪交给不用同时发侦察的队友，避免两件道具在同一个投掷队列里等候。
  const flasherMain = (rush && mainGroup.find(p => p !== ini && p.util.flash && p.role !== 'entry')) ||
    mainGroup.find(p => p.util.flash && p.role !== 'entry') || mainGroup.find(p => p.util.flash);

  const flasherLink = linkGroup.find(p => p.util.flash);

  const goAt = now + (rush ? 0.9 : 1.4);
  // 进点位置：分散到包点各处
  const spots = shuffle(CLEAR_PTS[br.site].slice(0, 9)).concat(S.plantSpots);
  const order = [];
  // 进点顺序：突破手先，按侵略性排；背包的人最后进（保护炸弹）
  const isC = p => G.spike.state === 'carried' && G.spike.carrier === p.id;
  const sortG = g => [...g].sort((a, b) => (isC(a) - isC(b)) || ((b.role === 'entry') - (a.role === 'entry')) || (b.st.aggr - a.st.aggr));
  // 补枪间距：后一个人在前一人身后约 2.5–4 格（约 0.8–1.2s），能补上又不会被一梭子带走两个
  const pushG = g => { let at = goAt; sortG(g).forEach((p, i) => { if (i) at += rush ? rr(0.42, 0.68) : rr(0.8, 1.2); order.push({ id: p.id, at, spot: spots[order.length % spots.length] }); }); };
  function release(group, lane, fl) {
    if (!group.length) return;
    const start = order.length;
    pushG(group);
    const lead = order[start], mate = order[start + 1], p = byId(lead.id);
    const E = S.entries[lane];
    // 在入口内侧起爆，覆盖守点枪线并缩短首人的跟拉路径。
    const near = P(lerp(E.choke.x, E.flash.x, 0.5), lerp(E.choke.y, E.flash.y, 0.5));
    const flash = walkP(near.x, near.y) ? near : E.flash;
    const wantsFlash = !p.util.flash || p.role === 'entry';
    const assist = q => canAssist(q, p, flash);
    if (wantsFlash && (!fl || !assist(fl))) fl = group.find(assist) || fl;
    if (fl) {
      const ask = wantsFlash && assist(fl);
      if (ask) {
        comm(team, 'askFlash', '给闪，我拉', flash, p.id, fl.id);
        G.rinfo.askFlashes++;
        lead.flash = fl.id; lead.request = now;
        lead.at = goAt + 0.6;
        // 突破手持枪进点，保留自闪供后续突烟。近处看得见首人的搭档按动作跟进。
        const buddy = mate && byId(mate.id);
        if (buddy && !isC(buddy) && D(p, buddy) < 6 && los(p, buddy)) mate.after = lead;
      }
      lead.req = reqUtil(fl, 'flash', flash, ask ? Math.max(now + (rush ? 0.45 : 0.70), goAt - 0.25 - D(fl, flash) / 16) : now + (rush ? 0.45 : 0.9), p.id, false, 'exec');
      lead.group = group.map(q => q.id); lead.thrower = fl.id;
    }
    if (!rush && mate && !isC(byId(mate.id))) {
      const q = byId(mate.id), gap = D(q, E.staging) - D(p, E.staging);
      if (gap > 1 && gap < 7 && D(p, E.staging) < 5 && timeLeft() > 20 && !canSeeAnyEnemy(p)) {
        lead.waitUntil = goAt + Math.min(0.85, gap / RULES.runSpeed);
        lead.at = Math.max(lead.at, lead.waitUntil);
        mate.after = lead;
        comm(team, 'contact', '等你到位，一起拉', E.staging, p.id, q.id);
        G.rinfo.contactSyncs++;
      }
    }
  }
  release(mainGroup, 'main', flasherMain);
  release(linkGroup, 'link', flasherLink);
  br.exec = { order, goAt };
  G.clearPts[team] = CLEAR_PTS[br.site].slice();
  log(`进攻方开始进攻 ${br.site} 点（${mainGroup.length} 人主道${linkGroup.length ? ' + ' + linkGroup.length + ' 人连廊' : ''}）`, 'call', team);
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
      const cs = Math.min(coverScore(x, y), 3) + S.retake.reduce((n, rp) => Math.max(n, halfToward(c, rp)), 0) * 0.5;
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
  const assign = (p, q, label, mode = 'auto', extra = {}) => { used.push(q); setTask(p, goTask(q, extra.aim || G.spike, label, mode, extra)); p.ppRole = label; };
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
      const c = cands.filter(q => q.sees.includes(ri) && free(q)).sort((a, b) => (a.sees.length - b.sees.length) * 1.5 + (b.cs - a.cs) * 0.5 + (Math.abs(a.d - 9) - Math.abs(b.d - 9)) * 0.2);
      const q = c[0];
      if (!q) continue;
      const p = nearest(q, rest); rest = rest.filter(x => x !== p);
      assign(p, q, `守包 看${zoneName(rp.x, rp.y)}`, 'auto', { aim: rp });
    }
    if (mode === 'spread' && !br.ppLogged) log(nA < nD ? `${why}下包后人数劣势（${nA}v${nD}），不知道回防从哪来，一起守包不分散` : `${why}下包后人数${nA > nD ? '优势' : '持平'}（${nA}v${nD}），在包点铺开枪线看住回防入口`, 'call', team);
  }
  // 剩下的人：远一点、掩体好、能看包（拖时间）
  for (const p of rest) {
    const c = cands.filter(free).sort((a, b) => b.cs - a.cs + (b.d - a.d) * 0.15 + (a.sees.length - b.sees.length) * 0.8);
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
  if (br.ppN && (br.ppN[0] !== nA || br.ppN[1] !== nD) && G.time - br.ppT > 2 && nD > 0) {
    const m = ppMode(team, G.spike.site, nA, nD);
    br.ppN = [nA, nD];
    if (m !== br.ppMode && ps.every(p => !canSeeAnyEnemy(p))) setupPostPlant(br, team, '人数变化：');
  }
  const delay = commBase(team);
  const report = Math.max(-99, ...ps.filter(q => G.time - q.defuseHeard >= delay).map(q => q.defuseHeard));
  for (const p of ps) {
    if (p.blastEsc) continue; // 包快炸了，正在撤出爆炸范围（见 07_blast.js）
    // 听到起拆后短暂响应，即使对手松手也不会立刻得知；远处需等队友报点。
    // 起拆声只传递时间，假拆也会触发同一响应。
    p.tapReport = Math.max(p.tapReport, p.defuseHeard, report);
    const age = G.time - p.tapReport;
    // 能看到拆包动作才确认真拆。被烟墙隔开时，只能按起拆声估计进度，假拆同样会骗出道具和拉枪。
    const seen = Object.keys(p.spot).some(id => p.spot[id].vis && byId(+id).alive && byId(+id).defusing);
    const watching = G.time >= p.blindUntil && Math.abs(adiff(p.aim, ang(p, G.spike))) < FOV_HALF && los(p, G.spike);
    const alerted = seen || (age < RULES.defuseTime && (age < 1.5 || !watching));
    const half = age >= RULES.defuseHalf && age < RULES.defuseTime;
    if (alerted && (seen || half || RULES.defuseTime - age < left - 0.5)) {
      if (p.util.molly && legalMolly(p, G.spike) && !p.utilReq.length && !br.ppMolly) { reqUtil(p, 'molly', G.spike, G.time, null, false, 'interrupt'); br.ppMolly = true; log(`${p.name} 听到拆包，燃烧封拆`, 'call', team); }
      else if (!canSeeAnyEnemy(p) && (!p.task || p.task.label !== '打断拆包') && (half || smokeAt(G.spike.x, G.spike.y) || !losGrid(p.x, p.y, G.spike.x, G.spike.y))) {
        setTask(p, goTask(G.spike, G.spike, '打断拆包', 'run', { noCover: true, interrupt: true }));
        if (half && !br.ppMust) { br.ppMust = true; log(`可能已拆过半，${p.name} 必须拉出去打断`, 'call', team); }
      }
      continue;
    }
    // 回防的人已经到附近了还在路上走：就地站住架枪（能看到包就行），别边走边被拉
    if (!alerted && p.task && p.task.kind === 'go' && D(p, p.task.pos) > 1.5 && !p.task.hold && !canSeeAnyEnemy(p) && losGrid(p.x, p.y, G.spike.x, G.spike.y)) {
      const near = contactsFor(p, 2).filter(c => D(c, p) < 12).sort((a, b) => D(a, p) - D(b, p));
      if (near.length) { setTask(p, goTask(p, near[0], '回防来了，就地架住', 'walk', { hold: true, noCover: true })); G.rinfo.ppHold = (G.rinfo.ppHold || 0) + 1; continue; }
    }
    // 拖时间：没人拆包时，交火后撤到看不到敌人、但还能看包的位置
    if (!alerted && left > RULES.defuseTime + 2 && G.time - (p.ppRetT || -99) > 4 && !canSeeAnyEnemy(p) && (G.time - p.lastShotT < 1.2 || G.time - p.lastHitT < 1.2)) {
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
  // 雾林站北回廊串联两点，提高中路机动阵型的权重，仍允许放中重防。
  const wide = MAP_ID === 'mist' ? 0.4 : 0.7;
  const forms = [
    { w: MAP_ID === 'mist' ? 6 : 3, v: [2, 1, 2] },
    { w: 1 + Math.max(0, bias) * 4, v: [3, 1, 1] },
    { w: 1 + Math.max(0, -bias) * 4, v: [1, 1, 3] },
    { w: wide, v: [2, 0, 3] }, { w: wide, v: [3, 0, 2] },
  ];
  let f = wpick(forms).slice();
  const recent = G.adapt.filter(r => r.atk !== team);
  const favSite = ['A', 'B'].find(k => recent.filter(r => r.site === k).length >= 2);
  if (favSite && (recent.some(r => r.fast) || recent.filter(r => r.site === favSite).length >= 3)) {
    f = favSite === 'A' ? [3, 1, 1] : [1, 1, 3];
    br.reserve = favSite;
    G.rinfo.adaptCounters++;
  }
  if (br.econ === 'anti') {
    f = [2, 1, 2];
    G.rinfo.adaptCounters++;
  }
  while (f[0] + f[1] + f[2] > ps.length) { if (f[1] > 0) f[1]--; else if (f[0] >= f[2]) f[0]--; else f[2]--; }
  br.form = f; br.shiftInfo = null; br.rush = null; br.contactMolly = false; br.rot = {}; br.rotLevel = {}; br.push = null; br.antiPlant = false; br.retake = null; br.saving = false; br.defUtil = {};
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
  function place(p, q) {
    p.x = q.x; p.y = q.y; p.lastPos = P(p.x, p.y);
    p.px = p.x; p.py = p.y; p.path = null; p.pathGoal = null;
  }
  const cnt = { A: 0, B: 0, mid: 0 };
  for (const p of ps) { const a = area[p.id]; const sp = DEF_SPAWN_FOR[a][cnt[a]++ % 3]; place(p, sp); p.trail = []; }
  const usedHolds = [];
  for (const p of ps) {
    const a = area[p.id];
    if (a === 'mid') {
      const h = pickHold(HOLDS.mid, usedHolds);
      setTask(p, goTask(h, MID.choke, '架枪 中路', 'run'));
    } else {
      const S = SITES[a];
      const mates = ps.filter(q => area[q.id] === a);
      const k = mates.indexOf(p);
      const slot = mates.length === 1 ? 'solo' : ['main', 'link', 'mainX', 'linkX', 'main'][k];
      const ent = slot.startsWith('link') ? 'link' : 'main';
      if (br.econ === 'anti' && HOLDS[a][ent].length) {
        const choke = S.entries[ent].choke;
        const h = HOLDS[a][ent].slice().sort((x, y) => D(y, choke) - D(x, choke))[0];
        setTask(p, goTask(h, h.aim || choke, '反经济双人架远线', 'run', { ent }));
        usedHolds.push(h);
      } else if (slot === 'solo') soloHold(p, a, usedHolds, false);
      else {
        const first = slot.endsWith('X') ? mates.slice(0, k).map(q => q.task && entOf(q.task, a) === ent ? q.task.pos : null).find(Boolean) : null;
        // 哨卫优先选择能合法封住本人负责入口的架点。
        const holds = HOLDS[a][ent], entry = S.entries[ent];
        const throws = p.util.molly ? holds.filter(h => mollyRoute(h, entry.choke)?.mode === 'direct' || mollyRoute(h, entry.defSmoke)?.mode === 'direct') : [];
        const h = first ? pickCross(holds, first, entry.choke, usedHolds) : pickHold(throws.length ? throws : holds, usedHolds);
        setTask(p, goTask(h, h.aim, `${first ? '交叉位' : '架枪'} ${S.entries[ent].name}`, 'run', { ent }));
        if (first) G.rinfo.cross++;
      }
      p.holdSite = a;
      if (p.role === 'sent' && p.util.wire) { p.wireDir = S.entries.main.dir; reqUtil(p, 'wire', S.entries.main.choke, G.time + 0.1); }
      if (p.role === 'init' && p.util.recon) reqUtil(p, 'recon', P(S.entries.main.staging.x, S.entries.main.staging.y - 2), G.time + rr(8, 16));
    }
  }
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
    if (!br.reserve && budget > 0 && mo && rng() < (1 - mem.slow) * 0.7 && legalMolly(mo.task.pos, SITES[fav].entries.main.choke)) {
      reqUtil(mo, 'molly', SITES[fav].entries.main.choke, G.time + rr(8.5, 10.5), null, false, 'default');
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
    if (walkP(cur.x, cur.y)) place(p, cur);
  }
  // 前顶拿信息：对手越喜欢慢默认越值得顶；上几次顶出去吃亏就收敛
  br.fwd = null; br.shifted = false;
  const pF = clamp(0.2 + 0.5 * mem.slow - 0.12 * mem.fwdLoss, 0.05, 0.7);
  if (!br.reserve && br.econ !== 'anti' && !mem.fwdLast && rng() < pF) { // 上回合前顶阵亡，这回合不顶
    const cand = ps.filter(p => (br.area[p.id] === 'mid' || ps.filter(q => br.area[q.id] === br.area[p.id]).length >= 2) && p.role !== 'sent')
      .sort((a, b) => b.st.aggr + (b.role === 'entry' ? 20 : 0) - a.st.aggr - (a.role === 'entry' ? 20 : 0));
    if (cand.length) br.fwd = { id: cand[0].id, lane: br.area[cand[0].id], at: rr(5, 13), state: 'wait' };
  }
  G.clearPts[team] = HOLDS.mid.slice(0, 3).map(h => P(h.x, h.y));
  br.lastAlive = ps.length;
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
// 独守只架一条线，另一侧靠听音和队友报点。
function soloHold(p, site, used, announce, preferred) {
  const S = SITES[site], calls = contactsOf(p.team, 6);
  const press = e => calls.filter(c => D(c, S.entries[e].choke) < 12).length;
  const ent = preferred || (press('link') > press('main') ? 'link' : 'main'), oth = ent === 'main' ? 'link' : 'main';
  const ch = S.entries[ent].choke, oc = S.entries[oth].choke;
  const rate = h => (coverScore(h.x | 0, h.y | 0) >= 1 ? 2 : 0) + (nearHard(h, ch, 2.2) ? 2 : 0) - (losGrid(h.x, h.y, oc.x, oc.y) ? 2 : 0) + clamp(D(h, ch), 0, 12) * 0.08 - D(h, oc) * 0.03;
  const list = HOLDS[site][ent].filter(h => used.every(u => D(u, h) > 2.2)).map(h => ({ h, s: rate(h) })).sort((x, y) => y.s - x.s);
  const h = (list[0] || {}).h || HOLDS[site][ent][0] || HOLDS[site].both.deep[0] || HOLDS[site].both.wide[0];
  if (!h) return false;
  used.push(h);
  setTask(p, goTask(h, ch, `独守 ${site} · 架${S.entries[ent].name}听${S.entries[oth].name}`, 'run', { ent: 'both', solo: ent }));
  if (announce) log(`${site} 点只剩 ${p.name}，贴硬角架${S.entries[ent].name}，${S.entries[oth].name}靠听`, 'call', p.team);
  return true;
}
// 另一侧连续有报点、这一侧没有：换边架
function soloTick(br, team, ps) {
  for (const p of ps) {
    const e = p.task?.solo; if (!e || canSeeAnyEnemy(p) || G.time - (p.soloT || -9) < 5 || G.time - p.lastShotT < 2) continue;
    const site = br.area[p.id]; if (site !== 'A' && site !== 'B') continue;
    const near = k => contactsFor(p, 4).filter(c => D(c, SITES[site].entries[k].choke) < 10).length;
    const o = e === 'main' ? 'link' : 'main';
    if (near(o) && !near(e)) { p.soloT = G.time; soloHold(p, site, ps.filter(q => q !== p && q.task).map(q => q.task.pos), false, o); }
  }
}
// 防守覆盖：每秒检查每个点的入口是否都有人看，缺了就从重复的人里调，调不出就改单人守法
function coverTick(br, team, ps) {
  if (G.spike.state === 'planted' || G.time - (br.covT || -9) < 1) return;
  br.covT = G.time;
  for (const site of ['A', 'B']) {
    const def = ps.filter(p => br.area[p.id] === site && !(p.task && p.task.fwdUntil));
    const ents = def.map(p => entOf(p.task, site));
    const has = e => ents.some(x => x === e || x === 'both');
    G.rinfo.covN += (has('main') ? 1 : 0) + (has('link') ? 1 : 0); G.rinfo.covT += 2;
    if (!def.length || (has('main') && has('link'))) continue;
    if (br.push && br.push.site === site && !br.push.done) continue;
    if (siteThreat(team, site).v >= 2) continue; // 已经打起来了，不挪人
    if (br.rush && br.rush.site === site) continue;
    const free = def.filter(p => !canSeeAnyEnemy(p) && !(p.trade && G.time < p.trade.until) && !p.defusing && G.time - p.lastShotT > 2);
    const miss = has('main') ? 'link' : 'main';
    const used = ps.filter(q => q.task).map(q => q.task.pos);
    if (def.length >= 2) {
      const dup = ents.find((e, i) => e && ents.indexOf(e) !== i);
      const donor = free.filter(p => entOf(p.task, site) === dup).pop();
      if (!donor) continue;
      const h = pickHold(HOLDS[site][miss].filter(hh => used.every(u => D(u, hh) > 2.5)).concat(HOLDS[site][miss]).slice(0, 6), []);
      setTask(donor, goTask(h, h.aim, `补看 ${SITES[site].entries[miss].name}`, 'run', { ent: miss }));
      log(`${SITES[site].entries[miss].name} 没人看了，${donor.name} 去补看`, 'call', team);
    } else if (free.length && entOf(free[0].task, site) !== 'both') {
      soloHold(free[0], site, used.filter(u => u !== free[0].task.pos), true);
    }
  }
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
      const thrower = (type, maxD, at) => ps.filter(p => p.util[type] && (type !== 'molly' || legalMolly(p, at)) && !used.includes(p) && D(p, at) < maxD && !p.utilReq.some(r => r.type === type)).sort((a, b) => D(a, at) - D(b, at))[0];
      let edge = null;
      const m = thrower('molly', 20, E.choke) || thrower('molly', 20, E.defSmoke) ||
        ps.find(q => q.util.molly && !q.utilReq.some(u => u.type === 'molly') && D(q, E.choke) <= 21.5 && (edge = mollyEdge(q, E.choke)));
      if (m) { used.push(m); reqUtil(m, 'molly', legalMolly(m, E.choke) ? E.choke : legalMolly(m, E.defSmoke) ? E.defSmoke : edge, G.time, null, false, 'readRush'); G.rinfo.delayUtil++; }
      const sm = thrower('smoke', 44, E.defSmoke);
      if (sm && !br.defUtil[site + ek]) { used.push(sm); reqUtil(sm, 'smoke', E.defSmoke, G.time + 0.2); br.defUtil[site + ek] = true; G.rinfo.delayUtil++; }
      const fl = thrower('flash', 24, E.choke);
      if (fl) { reqUtil(fl, 'flash', E.choke, G.time + 0.4, null, false, 'delay'); G.rinfo.delayUtil++; }
      // 其他人：到回防点集合，等人齐再一起进
      // 先调中路的人；听到 4 人以上再从另一个点调一个，另一个点至少留一人
      const os = other(site);
      const go = ps.filter(p => br.area[p.id] === 'mid');
      const others = ps.filter(p => br.area[p.id] === os).sort((a, b) => (a.role === 'sent') - (b.role === 'sent'));
      if (cs.length >= 4 && others.length >= 2) go.push(others[0]);
      for (const p of go) { br.area[p.id] = site; setTask(p, goTask(nearestRetake(p, site), S.center, `快攻 · 回防集合 ${site}`, 'run')); }
      if (go.length) {
        const prev = br.push && br.push.site === site && !br.push.done ? br.push : null;
        br.push = { site, ids: [...new Set([...(prev ? prev.ids : []), ...go.map(p => p.id)])], t0: G.time };
        br.rot[site] = G.time; br.rotLevel[site] = 2;
      }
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
function siteThreat(team, site) {
  const S = SITES[site];
  let seen = 0, heard = 0;
  for (const c of contactsOf(team, 5)) {
    const z = zoneAt(c.x, c.y);
    if (!z || !S.approach.includes(z.k)) continue;
    if (c.src === 'heard') heard++; else seen++;
  }
  return { seen, heard, v: seen + heard * 0.7 };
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
    if (!p.alive || G.spike.state === 'planted') fw.state = 'done';
    else if (!canSeeAnyEnemy(p) && p.task && D(p, p.task.pos) < 2) {
      const F = fw.lane === 'mid' ? MID.forward : SITES[fw.lane].forward;
      const nm = fw.lane === 'mid' ? '中路' : SITES[fw.lane].entries.main.name;
      // 有队友能补枪才顶：另一名防守离前顶点不远；顶的位置往自己架点收一点，只看一眼就撤
      // 不顶到路口外：沿路取第一个能看进通道 4–7 格、一步能退回硬角、有队友能架住的位置
      const E = fw.lane === 'mid' ? MID : SITES[fw.lane].entries.main;
      const pk = [7, 6, 5, 4].map(d => P(E.choke.x + E.dir.x * d, E.choke.y + E.dir.y * d)).find(q => walkP(q.x, q.y) && losGrid(E.choke.x, E.choke.y, q.x, q.y));
      const route = findPath(p.task.pos, F.pos) || [], mates = ps.filter(q => q !== p && q.task && D(q, p) < 16);
      let pos = null, cover = false, c0 = p.task.pos;
      scan: for (const w of route) {
        const n = Math.max(1, Math.ceil(D(c0, w) / 0.5));
        for (let i = 1; i <= n; i++) {
          const q = P(lerp(c0.x, w.x, i / n), lerp(c0.y, w.y, i / n));
          if (!pk || !walkP(q.x, q.y) || !losGrid(q.x, q.y, pk.x, pk.y)) continue;
          const back = nearHard(q, pk, 2.6);
          if (!back) continue;
          if (mates.some(m => losGrid(m.x, m.y, q.x, q.y) || losGrid(m.task.pos.x, m.task.pos.y, q.x, q.y))) { pos = q; pos.back = back; pos.aim = pk; cover = true; break scan; }
        }
        c0 = w;
      }
      if (!cover || contactsOf(team, 4).filter(c => D(c, pos) < 14).length >= 2 || !(p.util.flash || p.util.recon)) { fw.state = 'done'; G.rinfo.fwdSkip = (G.rinfo.fwdSkip || 0) + 1; } // 没道具不干顶
      else {
      const back = { x: p.task.pos.x, y: p.task.pos.y, aim: p.task.aim };
      const ahead = P(lerp(F.pos.x, F.aim.x, 0.3), lerp(F.pos.y, F.aim.y, 0.3));
      const req = p.util.flash ? reqUtil(p, 'flash', ahead, G.time, p.id, false, 'fwd') : reqUtil(p, 'recon', F.aim, G.time, null, false, 'fwd');
      // 先站在硬角后把道具丢出去，落地才迈步
      setTask(p, goTask(P(pos.back.x, pos.back.y), pos.aim, `前顶 ${nm} 等道具`, 'run', { noCover: true, fwdUntil: G.t + 6, back, t0: G.time, fwdReq: req, fwdPos: P(pos.x, pos.y), fwdLab: `前顶 ${nm} 拿信息` }));
      fw.state = 'go'; fw.t0 = G.time; fw.k0 = p.stats.k; G.rinfo.fwd++;
      log(`${p.name} 前顶 ${nm} 拿信息${p.util.flash ? '（自闪）' : p.util.recon ? '（带侦察）' : ''}`, 'call', team);
      }
    }
  }
  if (fw && fw.state === 'go') {
    const p = byId(fw.id);
    if (!p.alive) { fw.state = 'done'; G.rinfo.fwdRes = 'death'; }
    else {
      if (p.stats.k > fw.k0) G.rinfo.fwdRes = 'kill';
      else if (!G.rinfo.fwdRes && p.lastEnemy && p.lastEnemy.t > fw.t0) G.rinfo.fwdRes = 'info';
      if (!p.task || !p.task.fwdUntil) { fw.state = 'done'; if (!G.rinfo.fwdRes) G.rinfo.fwdRes = 'none'; }
    }
  }
  // 前顶结束回撤：时间到 / 拿到信息 / 受伤 / 对面人多
  for (const p of ps) {
    const t = p.task;
    if (!t || !t.fwdUntil) continue;
    if (t.fwdPos) {
      const u = G.utilLog.find(u => u.team === team && u.type === t.fwdReq.type && u.t >= t.t0 && D(u, t.fwdReq.at) < 4);
      if (u && !t.fall && !t.fwdHold && !canSeeAnyEnemy(p) && G.t <= t.fwdUntil) setTask(p, goTask(t.fwdPos, t.aim, t.fwdLab, 'run', { noCover: true, fwdUntil: G.t + 2.2, back: t.back, t0: G.time }));
      else if (t.fwdReq.drop || G.t > t.fwdUntil || t.fall || t.fwdHold) {
        p.utilReq = p.utilReq.filter(req => req !== t.fwdReq);
        G.rinfo.fwdSkip = (G.rinfo.fwdSkip || 0) + 1;
        setTask(p, goTask(t.back, t.back.aim, '取消前顶，回撤架点', 'run'));
      }
      continue;
    }
    const gotInfo = p.lastEnemy && p.lastEnemy.t > (t.t0 || 0) && !canSeeAnyEnemy(p);
    if (G.t > t.fwdUntil || gotInfo || (p.lastEnemy && G.time - p.lastEnemy.t < 1 && p.hp < 70) || contactsOf(team, 3).filter(c => D(c, p) < 14).length >= 2) {
      setTask(p, goTask(t.back, t.back.aim, gotInfo ? '拿到信息，撤回架点' : '回撤架点', 'run'));
      if (gotInfo) log(`${p.name} 前顶拿到信息，撤回`, 'call', team);
    }
  }
  // 根据情报提前调整阵型：一路明显堆人 → 调一个人提前补位
  if (!br.shifted && G.t > 8 && G.t < 55 && G.spike.state === 'carried') {
    for (const site of ['A', 'B']) {
      const lane = site === 'A' ? ['Amain', 'Alobby'] : ['Bmain', 'Blobby'];
      const olane = site === 'A' ? ['Bmain', 'Blobby'] : ['Amain', 'Alobby'];
      // 道具也算威胁：敌方烟/闪落在这一侧算 1 人，燃烧算 0.5
      const hc = contactsIn(team, lane, 8), h = hc + utilThreat(team, site), ho = contactsIn(team, olane, 8) + utilThreat(team, other(site));
      const wary = Math.min(2, G.mem[team].fakeBit || 0); // 刚被假打骗过：要更明显的威胁才调人
      if (hc < 2 || h < 3 + wary * 0.75 || ho > 1) continue;
      const mid = ps.filter(p => br.area[p.id] === 'mid' && !(p.task && p.task.fwdUntil));
      const onOther = ps.filter(p => br.area[p.id] === other(site));
      const donor = mid[0] || (onOther.length >= 2 ? onOther.find(p => p.role !== 'sent' && !(p.task && p.task.fwdUntil)) : null);
      if (!donor) continue;
      const used = ps.filter(p => p !== donor && p.task).map(p => p.task.pos);
      const cand = HOLDS[site].link.concat(HOLDS[site].main).filter(hh => used.every(u => D(u, hh) > 2.5)).sort((a, b) => travelDist(donor, a) - travelDist(donor, b));
      if (!cand.length) continue;
      br.shiftInfo = { id: donor.id, from: br.area[donor.id], to: site, t: G.time, back: false };
      br.area[donor.id] = site; br.shifted = true; G.rinfo.shift++;
      setTask(donor, goTask(cand[0], cand[0].aim, `提前补位 ${site}`, 'run'));
      log(`防守方读到 ${site} 方向威胁 ${h.toFixed(1)}（另一侧 ${ho.toFixed(1)}${wary >= 0.5 ? '，刚被假打骗过，确认后才动' : ''}），${donor.name} 提前补位 ${site} 点`, 'call', team);
      break;
    }
  }

  // 被调走补位的人：听到另一侧真的有人进点（3 人以上 / 进点道具）就立刻回补
  const si = br.shiftInfo;
  if (si && !si.back && G.spike.state === 'carried' && G.time - si.t > 1.5) {
    const d = byId(si.id), o = other(si.to);
    const ol = o === 'A' ? ['Amain', 'Alobby', 'Alink', 'Asite'] : ['Bmain', 'Blobby', 'Blink', 'Bsite'];
    const real = contactsIn(team, ol, 4) + utilThreat(team, o);
    if (d.alive && !canSeeAnyEnemy(d) && real >= 2.5) {
      si.back = true;
      const dest = si.from === 'mid' ? 'mid' : o;
      const used = ps.filter(p => p !== d && p.task).map(p => p.task.pos);
      const h = dest === 'mid' ? HOLDS.mid[0] : HOLDS[o].main.concat(HOLDS[o].link).filter(hh => used.every(u => D(u, hh) > 2.5)).sort((a, b) => travelDist(d, a) - travelDist(d, b))[0];
      if (h) {
        br.area[d.id] = dest;
        setTask(d, goTask(h, dest === 'mid' ? MID.choke : h.aim, `回补 ${dest === 'mid' ? '中路' : o + ' 点'}（刚才是佯攻）`, 'run'));
        G.rinfo.shiftBack = (G.rinfo.shiftBack || 0) + 1;
        log(`${d.name} 听到 ${o} 点真有人进，判断刚才是佯攻，立刻回补`, 'call', team);
      }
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

  readRush(br, team, ps);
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
        // 烟位与咽喉都在同一入口；优先选本地能投到的阻滞点。
        const s = ps.find(p => p.util.molly && (legalMolly(p, E.choke) || legalMolly(p, E.defSmoke)));
        if (s && near >= 3) {
          reqUtil(s, 'molly', legalMolly(s, E.choke) ? E.choke : E.defSmoke, G.time + 0.2, null, false, 'defense');
          br.defUtil[key] = true;
        }
      }
    }
  }

  // 封口火优先留给快攻。两个不同报点必须同时在本人负责的同一入口。
  if (G.t > 30 && !br.rush && !br.contactMolly) for (const p of ps) {
    const site = SITES[br.area[p.id]];
    if (!site || !p.util.molly || p.utilReq.length || canSeeAnyEnemy(p)) continue;
    const calls = contactsFor(p, 2);
    if (calls.length < 2) continue;
    const at = calls.find(c => D(p, c) > 5 && !ps.some(m => D(m, c) < 4) &&
      Object.values(site.entries).some(e => D(c, e.choke) < 9 &&
        calls.some(q => q.id !== c.id && D(q, c) < 6 && D(q, e.choke) < 9)) && mollyRoute(p, c)?.mode === 'direct');
    if (at) {
      reqUtil(p, 'molly', P(at.x, at.y), G.time, null, false, 'contact');
      br.contactMolly = true;
      break;
    }
  }
  // 反下包：知道有人在下包 → 燃烧弹烧下包点
  if (G.spike.state === 'carried') {
    const c = byId(G.spike.carrier);
    const ct = G.intel[team].c.get(c.id);
    if (c.planting && ct && G.time - ct.t < 1.5 && !br.antiPlant) {
      const m = ps.find(p => p.util.molly && legalMolly(p, ct));
      if (m) { br.antiPlant = true; reqUtil(m, 'molly', P(ct.x, ct.y), G.time, null, false, 'plant'); log(`${m.name} 发现对方在下包，燃烧弹封下包点`, 'call', team); }
    }
  }
  // 听到大规模进攻道具：控场者封住入口
  for (const site of ['A', 'B']) {
    const S = SITES[site];
    if (br.defUtil[site + 'exec']) continue;
    const enemyUtil = G.smokes.some(s => s.team !== team && G.time - s.t0 < 2 && inRect(s, S.rect)) || G.fx.some(f => f.k === 'flash' && G.time - f.t < 1 && inRect(f, S.rect));
    if (!enemyUtil) continue;
    br.defUtil[site + 'exec'] = true;
    // 听到爆弹后每点只补一次封口火。优先封有报点的入口，避开友军。
    const entries = Object.values(S.entries);
    const calls = contactsOf(team, 3);
    const pressure = e => calls.filter(q => D(q, e.choke) < 10).length;
    for (const e of entries.sort((a, b) => pressure(b) - pressure(a))) {
      if (ps.some(q => D(q, e.choke) < 4)) continue;
      const mo = ps.find(p => p.util.molly && !p.utilReq.length && mollyRoute(p, e.choke));
      if (mo) {
        reqUtil(mo, 'molly', e.choke, G.time, null, false, 'seal');
        break;
      }
    }
    const c = ps.find(p => p.util.smoke && D(p, S.entries.main.choke) < 32 && !p.utilReq.length);
    if (c && !br.defUtil[site + 'main']) { reqUtil(c, 'smoke', S.entries.main.choke, G.time + 0.3); br.defUtil[site + 'main'] = true; }
  }

  soloTick(br, team, ps);
  gambleTick(br, team, ps);
  laneTick(br, team, ps);

  // 读取进攻方动向并回防
  const th = { A: siteThreat(team, 'A'), B: siteThreat(team, 'B') };
  for (const site of ['A', 'B']) {
    const t = th[site], o = th[other(site)];
    const carrierSeen = spikeConfirmed(team, site);
    // 爆弹加入口报点可提前调中路，仅道具不能触发转点。
    const pressure = t.v + utilThreat(team, site);
    const level = t.v >= 3 || (t.seen >= 2 && pressure >= 2.6) ? 2 : (t.seen >= 2 || carrierSeen || (t.v > 0 && pressure >= 2) ? 1 : 0);
    if (!level || o.v >= t.v) continue;
    if ((br.rotLevel[site] || 0) >= level && G.time - (br.rot[site] || -99) < 10) continue;
    const S = SITES[site];
    const onSite = ps.filter(p => br.area[p.id] === site);
    const lost = contactsOf(team, 3).filter(c => inRect(c, S.rect)).length >= 2 && onSite.filter(p => inRect(p, S.rect)).length === 0;
    let rotators = ps.filter(p => br.area[p.id] !== site);
    if (!rotators.length) continue;
    if (level === 1) rotators = rotators.filter(p => br.area[p.id] === 'mid').slice(0, 1);
    else {
      // 另一个点留一个人看守
      const os = other(site);
      const keep = rotators.filter(p => br.area[p.id] === os).sort((a, b) => (b.role === 'sent') - (a.role === 'sent'))[0];
      if (keep && !carrierSeen && (t.seen < 3 || o.v >= 1)) rotators = rotators.filter(p => p !== keep);
    }
    if (!rotators.length) continue;
    br.rot[site] = G.time; br.rotLevel[site] = level;
    const used = onSite.map(p => p.task ? p.task.pos : p);
    const group = level === 2 || lost;
    for (const p of rotators) {
      br.area[p.id] = site;
      if (group) setTask(p, goTask(nearestRetake(p, site), S.center, `回防集合 ${site}`, 'run'));
      else {
        const cand = HOLDS[site].main.concat(HOLDS[site].link).filter(h => used.every(u => D(u, h) > 2.5))
          .sort((a, b) => travelDist(p, a) - travelDist(p, b));
        const h = cand[0] || pick(HOLDS[site].main);
        used.push(h);
        setTask(p, goTask(h, h.aim, `回防 ${site}`, 'run'));
      }
    }
    if (group) {
      // 合并成一次集体回防：所有正在赶往该点的人一起
      const prev = br.push && br.push.site === site && !br.push.done ? br.push : null;
      const ids = new Set([...(prev ? prev.ids : []), ...rotators.map(p => p.id)]);
      br.push = { site, ids: [...ids], t0: prev ? prev.t0 : G.time };
    }
    log(`防守方判断进攻在 ${site} 点（看到 ${t.seen} / 听到 ${t.heard}），${rotators.length} 人${group ? '集合回防' : '补防'}`, 'call', team);
    G.clearPts[team] = CLEAR_PTS[site].slice(0, 6);
  }

  // 集合完毕后一起进点（未下包时阻止下包）
  const pu = br.push;
  if (pu && !pu.done) {
    const S = SITES[pu.site];
    const grp = pu.ids.map(byId).filter(p => p.alive);
    const arrived = grp.filter(p => p.task && D(p, p.task.pos) < 3);
    const carrier = G.spike.state === 'carried' ? byId(G.spike.carrier) : null;
    const planting = carrier && carrier.planting;
    // 增援已到且点内队友正在交火，及时解围，避免在点外等满编。
    const support = arrived.length && ps.some(p => !pu.ids.includes(p.id) && inRect(p, S.rect) && p.lastEnemy && G.time - p.lastEnemy.t < 2);
    if (!grp.length) pu.done = true;
    else if ((arrived.length >= Math.min(3, grp.length) && arrived.length >= grp.length - 1 && (grp.length >= 2 || alive(team).length === 1)) || support || G.time - pu.t0 > 14 || planting || timeLeft() < 20) {
      pu.done = true;
      const fl = grp.find(p => p.util.flash);
      if (fl) reqUtil(fl, 'flash', P(lerp(fl.x, S.center.x, 0.5), lerp(fl.y, S.center.y, 0.5)), G.time, grp.reduce((a, b) => D(a, S.center) < D(b, S.center) ? a : b).id, false, 'retake');
      const used = [];
      grp.forEach((p, i) => {
        const cand = HOLDS[pu.site].main.concat(HOLDS[pu.site].link).filter(h => used.every(u => D(u, h) > 2.5))
          .sort((a, b) => travelDist(p, a) - travelDist(p, b));
        const h = cand[0] || S.center; used.push(h);
        setTask(p, goTask(h, h.aim || S.center, `夺回 ${pu.site}`, 'run'));
        p.utilReq.push({ type: 'dash', at: null, time: G.time + 0.6 });
      });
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
function nearestRetake(p, site) {
  let best = SITES[site].retake[0], bd = 1e9;
  for (const r of SITES[site].retake) { const d = travelDist(p, r); if (d < bd) { bd = d; best = r; } }
  return best;
}

// ---- 保枪的经济判断（逐人）----
// 死了：下回合拿失败补贴，从短铳重新买；保下来：留着枪甲，进攻方没下包 +0，防守方保枪成功 +1000
// 死了也买得回同样（或更好）的配置 → 不保，打到最后；买不回 → 保
const ARMOR_COST = a => a >= 50 ? 1000 : a >= 25 ? 400 : 0;
function loadoutCost(p) { return WEAPONS[p.weapon].price + ARMOR_COST(p.armor); }
function moneyIfDie(p) { return Math.min(RULES.maxMoney, p.money + RULES.lossBonus[Math.min(2, G.lossStreak[p.team])]); }
function shouldSave(p) {
  if (G.round === RULES.halfRounds || G.round >= RULES.halfRounds * 2) return false; // 下回合钱会重置，保了也没用
  if (roundEndsMatch(1 - p.team)) return false;
  return moneyIfDie(p) < loadoutCost(p);
}
// 局面没救时逐人决定：买不回的人去保枪，买得回的人继续打
function decideSaves(team, ps, spots, why) {
  const sv = ps.filter(shouldSave), go = ps.filter(p => !shouldSave(p));
  sv.forEach(p => { p.saving = true; p.hunting = null; setSaveTask(p, 'init'); });
  G.v11.saveN[team === G.atk ? 0 : 1] += sv.length;
  G.rinfo.saveN = (G.rinfo.saveN || 0) + sv.length; G.rinfo.saveSkip = (G.rinfo.saveSkip || 0) + go.length;
  const fmt = p => `${p.name}（${WEAPONS[p.weapon].name}，死了下回合 ¤${moneyIfDie(p)} ${moneyIfDie(p) >= loadoutCost(p) ? '≥' : '<'} 配置 ¤${loadoutCost(p)}）`;
  if (sv.length) log(`${why}：${sv.map(fmt).join('、')} 买不回来，保枪`, 'eco', team);
  if (roundEndsMatch(1 - team)) log(`${why}：对手赛点，打到最后`, 'eco', team);
  else if (go.length) log(`${why}：${go.map(fmt).join('、')} 下回合买得回来，不保，打到最后`, 'eco', team);
  return { sv, go };
}
// 回防闪爆点落在墙里或烟里时，就近改到能看到包或在包区内的空地，只用包点位置。
function retakePop(fl, at) {
  const pop = P(lerp(fl.x, at.x, 0.75), lerp(fl.y, at.y, 0.75));
  const open = q => walkP(q.x, q.y) && !smokeAt(q.x, q.y);
  if (open(pop)) return pop;
  const zs = ZK[G.spike.site + 'site'];
  const good = q => open(q) && (losGrid(q.x, q.y, G.spike.x, G.spike.y) || zoneOf[(q.y | 0) * MW + (q.x | 0)] === zs);
  const [nx, ny] = nearestWalk(pop.x, pop.y), d = D(pop, fl);
  const cands = [P(nx + 0.5, ny + 0.5)];
  for (const k of [1, 1.5, 2, 2.5, 3]) if (d > k + 1) cands.push(P(lerp(pop.x, fl.x, k / d), lerp(pop.y, fl.y, k / d)));
  return cands.find(good) || cands.find(open) || pop;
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
    if (atkAlive - ps.length >= 2 || late) {
      const r = decideSaves(team, ps, SAVE_SPOTS.def, `回防没希望（${ps.length}v${atkAlive}${late ? '，来不及拆' : ''}）`);
      if (!r.go.length) { br.saving = true; br.retake.phase = 'save'; return; }
      ps = r.go;
    }
    log(`防守方组织回防 ${site} 点（${ps.length}v${atkAlive}）`, 'call', team);
    const sync = ps.length >= 2 && atkAlive && spikeLeft > RULES.defuseTime + 14;
    const routes = new Map();
    if (sync) {
      const remaining = ps.slice();
      for (const r of S.retake.slice(0, 2)) {
        remaining.sort((a, b) => travelDist(a, r) - travelDist(b, r));
        const p = remaining.shift();
        if (travelDist(p, r) < travelDist(p, nearestRetake(p, site)) + (MAP_ID === 'port' ? 5 : 9) &&
            travelDist(p, r) / RULES.runSpeed < spikeLeft - RULES.defuseTime - 10) routes.set(p.id, r);
      }
      for (const p of ps) p.utilReq = p.utilReq.filter(u => !['flash', 'recon', 'molly', 'smoke'].includes(u.type));
      comm(team, 'retake', '留道具，等齐夹击', G.spike);
      G.rinfo.syncRetakes++;
    }
    for (const p of ps) {
      if (sync && !canSeeAnyEnemy(p) && D(p, G.spike) > (MAP_ID === 'port' ? 9 : 12)) {
        setTask(p, goTask(routes.get(p.id) || nearestRetake(p, site), G.spike, '等齐回防', 'run'));
        continue;
      }
      if (inRect(p, S.rect) || D(p, G.spike) < 12) { setTask(p, goTask(p, G.spike, '守住包点', 'walk')); continue; }
      setTask(p, goTask(nearestRetake(p, site), G.spike, `回防集合 ${site}`, 'run'));
    }
    G.clearPts[team] = (br.retakePts = genPostPlant(G.spike, site).map(q => P(q.x, q.y))).concat(CLEAR_PTS[site].slice(0, 3));
  }
  const R = br.retake;
  if (R.phase === 'save') return;
  if (R.phase === 'gather') {
    const travel = Math.max(...ps.map(p => travelDist(p, G.spike) / RULES.runSpeed));
    const arrived = ps.filter(p => !p.task || D(p, p.task.pos) < 2.5).length;
    const critical = spikeLeft - travel - RULES.defuseTime - 4 < 0;
    if (arrived >= ps.length || G.time - G.spike.plantT > (MAP_ID === 'port' ? 9 : 13) || critical || atkAlive === 0 || (arrived >= 3 && arrived >= ps.length - 1)) {
      R.phase = 'go'; R.goT = G.time;
      const rc = ps.find(p => p.util.recon);
      if (rc && atkAlive) reqUtil(rc, 'recon', G.spike, G.time);
      const sorted = [...ps].sort((a, b) => travelDist(a, G.spike) - travelDist(b, G.spike));
      // 拆包手先持枪进点，支援先闪后封烟。只有来得及覆盖拆包窗口才封包。
      const lead = sorted[0], eta = travelDist(lead, G.spike) / RULES.runSpeed;
      const support = sorted.slice(1).concat(lead);
      const sm = atkAlive && support.find(p => p.util.smoke && !p.utilReq.length && (p !== lead || ps.length === 1));
      // 没有其他未封烟的队友带闪时，拆包手自己闪进点。
      const fls = atkAlive ? support.filter(p => p.util.flash && p !== sm &&
        (p !== lead || !support.some(q => q !== lead && q !== sm && q.util.flash))).slice(0, 2) : [];
      let lastPop = G.time;
      fls.forEach((fl, i) => {
        const at = contactsFor(fl, 4).find(q => D(q, G.spike) < 12 && D(q, fl) < 19) || G.spike;
        const pop = retakePop(fl, at);
        const flight = 0.25 + D(fl, pop) / 16;
        const time = G.time + Math.max(0, eta - 2 - flight) + i * UTIL.flash.blind;
        if (time + flight >= G.time + eta + 0.5) return;
        reqUtil(fl, 'flash', pop, time, lead.id, false, 'retake');
        lastPop = time + flight;
      });
      if (sm && !smokeAt(G.spike.x, G.spike.y)) {
        const land = Math.max(lastPop + 0.2, G.time + eta - 1);
        reqUtil(sm, 'smoke', G.spike, Math.max(G.time, land - 0.25 - D(sm, G.spike) / 16));
      }
      const mo = support.find(p => p !== lead && p.util.molly && !p.utilReq.length);
      if (mo) {
        const at = contactsFor(mo, 6).find(c => D(c, G.spike) > UTIL.molly.r + 2 &&
          !ps.some(q => D(q, c) < 4) && legalMolly(mo, c));
        if (at) reqUtil(mo, 'molly', at, G.time, null, false, 'retake');
      }
      // 最近的人拆包，其他人清点包围
      sorted.forEach((p, i) => {
        if (i === 0) setTask(p, { kind: 'defuse', pos: P(G.spike.x, G.spike.y), aim: G.spike, mode: 'run', label: '去拆包' });
        else {
          // 从抵达方向就近架住拆包人侧面，避免穿过正在拆包的队友。
          const a = ang(G.spike, p) + (i % 2 ? 0.6 : -0.6);
          let q = P(G.spike.x + Math.cos(a) * 3, G.spike.y + Math.sin(a) * 3);
          if (!walkP(q.x, q.y)) q = P(lerp(p.x, G.spike.x, 0.8), lerp(p.y, G.spike.y, 0.8));
          if (!walkP(q.x, q.y)) q = P(G.spike.x, G.spike.y);
          setTask(p, goTask(q, null, '清点掩护', 'run', { retakeCover: true }));
        }
      });
      log(`防守方开始回防进点`, 'call', team);
    }
    return;
  }
  // go：如果拆包者阵亡，下一个人接手
  if (!ps.some(p => p.task && p.task.kind === 'defuse')) {
    const p = [...ps].sort((a, b) => D(a, G.spike) - D(b, G.spike))[0];
    if (p) setTask(p, { kind: 'defuse', pos: P(G.spike.x, G.spike.y), aim: G.spike, mode: 'run', label: '去拆包' });
  }
}

function onPlanted() {
  const dbr = G.brains[1 - G.atk];
  dbr.retake = null;
  for (const p of alive(1 - G.atk)) { p.trade = null; }
}

// 支援：残局 / 下包后，队友交火 → 其他人收到报点（有延迟）后赶去能看到这些敌人的位置
let SUPP_SPOTS = null;
function supportTick(team) {
  if (G.phase !== 'live') return;
  const ps = alive(team), es = alive(1 - team);
  if (!ps.length || !es.length) return;
  if (!(ps.length <= 3 && es.length <= 3) && G.spike.state !== 'planted') return;
  if (team !== G.atk && G.spike.state === 'planted' && G.brains[team].retake?.phase === 'gather') return;
  if (!SUPP_SPOTS) SUPP_SPOTS = [].concat(HOLDS.A.main, HOLDS.A.link, HOLDS.B.main, HOLDS.B.link, HOLDS.mid, SITES.A.retake, SITES.B.retake).map(h => P(h.x, h.y));
  const engaged = ps.filter(p => canSeeAnyEnemy(p) || G.time - p.lastShotT < 1);
  if (!engaged.length) return;
  for (const p of ps) {
    if (p.task?.kind === 'defuse' || engaged.includes(p) || p.saving || p.planting || p.defusing || (p.trade && G.time < p.trade.until)) continue;
    if (p.task && p.task.supp && G.time - p.task.supp < 6) continue;
    if (p.team === G.atk && G.spike.state === 'carried' && G.spike.carrier === p.id) continue;
    const cs = contactsFor(p, 2).filter(c => c.src !== 'heard' && engaged.some(m => D(m, c) < 16) && D(p, c) < 28);
    if (!cs.length) continue;
    const c = cs.sort((a, b) => D(p, a) - D(p, b))[0];
    if (D(p, c) < 9) continue; // 已经在附近，交给对枪逻辑
    const spots = SUPP_SPOTS.filter(q => D(q, c) > 5 && D(q, c) < 18 && losGrid(q.x, q.y, c.x, c.y)).sort((a, b) => travelDist(p, a) - travelDist(p, b));
    const sp = spots[0];
    if (!sp || travelDist(p, sp) > 30) continue;
    const mate = engaged.sort((a, b) => D(a, c) - D(b, c))[0];
    setTask(p, goTask(sp, P(c.x, c.y), `支援 ${mate.name}`, 'auto', { supp: G.time, quiet: true, quietR: 5, back: p.task && p.task.back }));
    G.teamInfo[team].supp++;
    log(`${p.name} 收到 ${mate.name} 报点（延迟 ${(G.time - c.t).toFixed(1)}s），赶去 ${zoneName(sp.x, sp.y)} 支援`, 'call', team);
  }
}

// ---------------- 动态防守：全图五条路 ----------------
const LANES = [
  { k: 'Amain', site: 'A', ent: 'main', w: 1.2 }, { k: 'Alink', site: 'A', ent: 'link', w: 1 },
  { k: 'mid', site: 'mid', ent: null, w: 0.7 },
  { k: 'Blink', site: 'B', ent: 'link', w: 1 }, { k: 'Bmain', site: 'B', ent: 'main', w: 1.2 },
];
const laneName = L => L.site === 'mid' ? '中路' : SITES[L.site].entries[L.ent].name;
function lanesOf(br, p) {
  const a = br.area[p.id];
  if (a === 'mid') return ['mid'];
  if (a !== 'A' && a !== 'B') return [];
  const e = entOf(p.task, a);
  if (e === 'both') return [a + 'main', a + 'link'];
  return e ? [a + e] : [];
}
// 换架要短，途中不多开第二条线：路程 ≤6，累计站在无硬掩体、口子能看到的格子不超过 2 格
function shiftOK(p, q, choke) {
  const path = findPath(p, q); if (!path || pathLen(p, path) > 6) return false;
  let c = P(p.x, p.y), open = 0;
  for (const w of path) {
    const d = D(c, w), n = Math.max(1, Math.ceil(d / 0.5));
    for (let i = 1; i <= n; i++) {
      const x = lerp(c.x, w.x, i / n), y = lerp(c.y, w.y, i / n);
      if (coverScore(x | 0, y | 0) < 1 && losGrid(x, y, choke.x, choke.y)) open += d / n;
    }
    c = w;
  }
  return open <= 2;
}
function laneFree(p) {
  return !canSeeAnyEnemy(p) && !(p.trade && G.time < p.trade.until) && !p.defusing && G.time - p.lastShotT > 2 && !(p.task && (p.task.fwdUntil || p.task.supp)) && G.time - (p.laneT || -99) > 6;
}
function laneWeight(team, L) {
  if (L.site === 'mid') return L.w + 0.6 * contactsIn(team, ['mid', 'midtop', 'midbot'], 6);
  return L.w + 0.35 * siteThreat(team, L.site).v;
}
function holdOnLane(br, team, p, L, used, label) {
  let h;
  if (L.site === 'mid') h = pickHold(HOLDS.mid.filter(q => used.every(u => D(u, q) > 2.5)).concat(HOLDS.mid).slice(0, 6), []);
  else {
    const first = alive(team).find(q => q !== p && br.area[q.id] === L.site && entOf(q.task, L.site) === L.ent);
    const list = HOLDS[L.site][L.ent].filter(q => used.every(u => D(u, q) > 2.5));
    h = first ? pickCross(list.length ? list : HOLDS[L.site][L.ent], first.task.pos, SITES[L.site].entries[L.ent].choke, []) : pickHold(list.length ? list : HOLDS[L.site][L.ent], []);
  }
  br.area[p.id] = L.site; p.holdSite = L.site === 'mid' ? null : L.site;
  setTask(p, goTask(h, L.site === 'mid' ? MID.choke : h.aim, label, 'run', L.site === 'mid' ? {} : { ent: L.ent }));
  p.laneT = G.time; G.rinfo.reassign = (G.rinfo.reassign || 0) + 1;
}
function laneTick(br, team, ps) {
  if (G.spike.state === 'planted' || G.time - (br.laneTk || -9) < 1) return;
  br.laneTk = G.time;
  const rushSite = br.rush ? br.rush.site : null;
  const pushSite = br.push && !br.push.done ? br.push.site : null;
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
  const died = ps.length < (br.lastAlive || ps.length);
  const why = died ? '队友阵亡后' : '';
  br.lastAlive = ps.length;
  const used = ps.filter(q => q.task).map(q => q.task.pos);
  // 缺口：按权重从高到低补
  const miss = LANES.filter(L => !cover[L.k] && L.site !== rushSite && L.site !== pushSite).sort((a, b) => laneWeight(team, b) - laneWeight(team, a));
  for (const L of miss) {
    if (cover[L.k]) continue;
    // 同点另一个入口有人且只有他 → 他改成一人看两路
    if (L.site !== 'mid') {
      const oth = L.site + (L.ent === 'main' ? 'link' : 'main');
      const solo = (cover[oth] || []).filter(p => br.area[p.id] === L.site);
      const mates = ps.filter(p => br.area[p.id] === L.site);
      if (mates.length === 1 && solo.length === 1 && laneFree(solo[0]) && entOf(solo[0].task, L.site) !== 'both') {
        const p = solo[0];
        if (soloHold(p, L.site, used.filter(u => u !== p.task.pos), false)) {
          p.laneT = G.time; G.rinfo.reassign = (G.rinfo.reassign || 0) + 1;
          log(`${why}${L.site} 点只剩 ${p.name}，改站能同时看${SITES[L.site].entries.main.name}和${SITES[L.site].entries.link.name}的位置`, 'call', team);
          cover[L.k] = [p];
          continue;
        }
      }
    }
    // 从重复看同一条路的人里调一个最近的
    const donors = ps.filter(p => laneFree(p) && (MAP_ID !== 'port' || D(p, p.task.pos) < 4) && br.area[p.id] !== rushSite && br.area[p.id] !== pushSite && lanesOf(br, p).length === 1 && (cover[lanesOf(br, p)[0]] || []).length >= 2);
    let d = donors.sort((a, b) => travelDist(a, L.site === 'mid' ? MID.choke : SITES[L.site].entries[L.ent].choke) - travelDist(b, L.site === 'mid' ? MID.choke : SITES[L.site].entries[L.ent].choke))[0];
    // 没有重复的人：点位入口比中路重要，让中路的人去补点
    if (!d && L.site !== 'mid') { const m = (cover.mid || []).find(laneFree); if (m && laneWeight(team, L) > laneWeight(team, LANES[2]) + 0.2) d = m; }
    if (!d) continue;
    const from = lanesOf(br, d).map(k => laneName(LANES.find(x => x.k === k))).join('/');
    for (const k of lanesOf(br, d)) cover[k] = (cover[k] || []).filter(q => q !== d);
    holdOnLane(br, team, d, L, used, `补看 ${laneName(L)}`);
    cover[L.k] = [d];
    log(`${why}${laneName(L)} 没人看了，${d.name} 从 ${from} 移过去`, 'call', team);
  }
  // 防止钉死：长时间没有任何情报 → 同一条路换一个架点（静步）；附近有动静 → 按人数前压/后撤半步
  const nE = alive(1 - team).length;
  for (const p of ps) {
    if (!p.task || !laneFree(p) || D(p, p.task.pos) > 1 || p.task.watch || p.task.solo || br.area[p.id] === rushSite) continue;
    if (!p.stiffLim) p.stiffLim = rr(14, 22) - p.st.aggr / 100 * 4;
    const lk = lanesOf(br, p)[0];
    if (!lk) continue;
    const L = LANES.find(x => x.k === lk);
    const list = L.site === 'mid' ? HOLDS.mid : HOLDS[L.site][L.ent];
    const choke = L.site === 'mid' ? MID.choke : SITES[L.site].entries[L.ent].choke;
    const near = contactsFor(p, 4).filter(c => D(c, choke) < 12).length;
    const quiet = !contactsFor(p, p.stiffLim).some(c => D(c, p) < 22);
    let h = null, label = '';
    if (near && G.time - (p.shadeT || -99) > 10) {
      p.shadeT = G.time;
      const fwd = ps.length > nE && p.hp > 50 && ps.some(q => q !== p && D(q, p) < 9 && losGrid(q.x, q.y, p.x, p.y));
      const d0 = D(p.task.pos, choke);
      const c = list.filter(q => used.every(u => D(u, q) > 2) && D(q, p) > 1.5 && D(q, p) < 6 && coverScore(q.x | 0, q.y | 0) >= 1 && shiftOK(p, q, choke) && (fwd ? D(q, choke) < d0 - 1 : D(q, choke) > d0 + 1));
      if (c.length) { h = c[0]; label = fwd ? `${laneName(L)} 有动静，前压半步` : `${laneName(L)} 有动静，后撤半步`; }
    } else if (quiet && p.stillAcc >= p.stiffLim) {
      const c = list.filter(q => used.every(u => D(u, q) > 2) && D(q, p) > 1.8 && D(q, p) < 5 && coverScore(q.x | 0, q.y | 0) >= 1 && shiftOK(p, q, choke));
      if (c.length) { h = c[Math.floor(rng() * Math.min(3, c.length))]; label = `换架点 ${laneName(L)}`; }
      p.stiffLim = rr(14, 22) - p.st.aggr / 100 * 4;
    }
    if (!h) continue;
    const extra = { ...(p.task.ent ? { ent: p.task.ent } : {}), quiet: true, quietR: 99, noCover: true, keepAim: true };
    setTask(p, goTask(h, L.site === 'mid' ? MID.choke : (h.aim || choke), label, 'walk', extra));
    used.push(h); p.laneT = G.time; p.stillAcc = 0;
    G.rinfo.reHold = (G.rinfo.reHold || 0) + 1;
  }
}

function spikeConfirmed(team, site) {
  if (G.spike.state === 'planted') return !site || G.spike.site === site;
  if (G.spike.state === 'dropped') return alive(team).some(p => los(p, G.spike) && (!site || inSiteArea(G.spike, site)));
  return contactsOf(team, 3).some(c => c.id === G.spike.carrier && c.src === 'seen' && (!site || inSiteArea(c, site)));
}

function followUp(team, c) {
  if (G.spike.state === 'planted') return;
  const mate = byId(c.by);
  const p = alive(team).filter(q => q !== mate && q.task?.kind === 'go' && !q.saving &&
    q.id !== G.spike.carrier && !canSeeAnyEnemy(q) && D(q, c) < 13 && D(q, mate) < 10 &&
    !(q.trade && G.time < q.trade.until) && G.time >= q.blindUntil)
    .sort((a, b) => D(a, c) - D(b, c))[0];
  if (!p) return;
  if (!c.until && p.util.molly && !p.utilReq.length && D(p, c) > 5 &&
      !alive(team).some(q => D(q, c) < 4)) reqUtil(p, 'molly', c, G.time, null, false, 'clear');
  else if (D(p, c) < 10 && !contactsFor(p, 2).some(q => q.id !== c.id && D(q, c) < 6))
    p.trade = { x: c.x, y: c.y, id: c.id, vx: mate.x, vy: mate.y, act: 'swing', until: c.until || G.time + 1.2 };
}

// 只在转点后仍有足够携包、清点时间时改变一次决策。
function cancelAttack(br, team, ps) {
  if (br.cancelled || !['default', 'exec', 'split'].includes(br.plan) ||
      !['control', 'gather'].includes(br.phase) || G.spike.state !== 'carried' ||
      G.t < 9 || timeLeft() < 36 || ps.length < 3) return false;
  const S = SITES[br.site], dest = other(br.site), O = SITES[dest];
  const near = q => D(q, S.entries.main.choke) < 9;
  if (!ps.some(p => D(p, S.entries.main.choke) < 15)) return false;
  const cs = contactsOf(team, 5).filter(c => c.conf > 0.52);
  const heavy = cs.filter(c => D(c, S.center) < 16).length;
  const fire = G.mollies.some(m => m.team !== team && near(m));
  const smoke = G.smokes.some(m => m.on && m.team !== team && near(m));
  if (heavy < 3 && !(fire && (smoke || heavy >= 1)) && !(smoke && heavy >= 2)) return false;
  if (cs.filter(c => D(c, O.center) < 16).length >= 2 ||
      travelDist(byId(G.spike.carrier), O.center) / RULES.runSpeed + RULES.plantTime + 18 > timeLeft()) return false;
  br.cancelled = true;
  br.site = dest; br.lurker = null; br.dl = [];
  br.phase = 'gather'; br.gatherT = 0; br.gatherT0 = G.t; br.firstArrive = null;
  br.execAt = G.t + 5;
  for (const p of ps) p.utilReq = p.utilReq.filter(u => !u.at || D(u.at, S.center) > 18);
  assignGroups(br, ps, ps.length >= 4 && ctrlOf('mid') > 0.2 ? 2 : 0);
  G.rinfo.cancelRotates++;
  comm(team, 'cancel', '取消，转 ' + dest, O.center);
  return true;
}

function gambleTick(br, team, ps) {
  if (br.gambled || br.fwd?.state === 'go' || br.rush || br.push || G.t > 32 || ps.length !== 4 || alive(1 - team).length !== 5 ||
      G.spike.state !== 'carried' || spikeConfirmed(team)) return;
  const site = siteThreat(team, 'A').v >= siteThreat(team, 'B').v ? 'A' : 'B';
  const donors = ps.filter(p => br.area[p.id] !== site && laneFree(p))
    .sort((a, b) => (br.area[b.id] === 'mid') - (br.area[a.id] === 'mid') || (a.role === 'sent') - (b.role === 'sent'));
  const pair = ps.filter(p => br.area[p.id] === site && laneFree(p));
  if (pair.length >= 2 && rng() < ps.reduce((s, p) => s + p.st.aggr, 0) / 400) {
    const F = SITES[site].forward;
    pair.slice(0, 2).forEach((p, i) => {
      const back = { ...p.task.pos, aim: p.task.aim };
      const pos = spread(F.pos, i);
      setTask(p, goTask(pos, F.aim, '双人反清', 'run', { fwdUntil: G.t + 6, back, t0: G.time }));
      p.laneT = G.time;
    });
    comm(team, 'gamble', '双人反清 ' + site, F.pos, pair[0].id, pair[1].id);
  } else {
    const p = donors[0];
    if (!p || (br.area[p.id] !== 'mid' && ps.filter(q => br.area[q.id] === other(site)).length < 2)) return;
    holdOnLane(br, team, p, LANES.find(l => l.k === site + 'main'), ps.map(q => q.task.pos), '赌点交叉');
    comm(team, 'gamble', '重防 ' + site, SITES[site].center, null, p.id);
  }
  if (br.fwd?.state === 'wait') br.fwd.state = 'done';
  br.gambled = true;
  G.rinfo.gamblePlays++;
}
