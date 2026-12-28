// ======================= 保枪与缴枪（v11） =======================
// 保枪：跑到离对方尽量远、入口少、有掩体的角落；离得够远后静步，到位后架住来路；发现有人靠近就换地方
// 缴枪：对方先要"察觉到"有人在保枪（看到/听到他往远处走，或者到时间还没人来的推断），
//       再看搜人值不值：搜人的人死了下回合也能起满配，或者对方保的是长弓这种高价值的枪

let HIDE_SPOTS = null, HIDE_E = null, HIDE_M = null;
// 藏身点：周围掩体多、能看远的方向少的格子（载入地图后第一次用到时生成）
function hideSpots() {
  if (HIDE_SPOTS) return HIDE_SPOTS;
  const c = [];
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    if (!walk(x, y)) continue;
    let open = 0;
    for (let k = 0; k < 16; k++) if (rayDist(x + 0.5, y + 0.5, k * Math.PI / 8, 6) >= 6) open++;
    if (open > 8) continue;
    c.push({ x: x + 0.5, y: y + 0.5, i: y * MW + x, open, cover: coverScore(x, y), sc: open - coverScore(x, y) * 0.8 });
  }
  c.sort((a, b) => a.sc - b.sc);
  HIDE_SPOTS = [];
  for (const h of c) {
    if (HIDE_SPOTS.some(q => D(q, h) < 4.5)) continue;
    HIDE_SPOTS.push(h);
    if (HIDE_SPOTS.length >= 90) break;
  }
  HIDE_E = new Int32Array(MW * MH); HIDE_M = new Int32Array(MW * MH);
  return HIDE_SPOTS;
}
// 对方"可能在的地方"：已知敌人位置 + 对方的目标（已下的包 / 两个包点）
function saveThreats(team, known) {
  const pts = known.map(c => P(c.x, c.y));
  if (team !== G.atk) { if (G.spike.state === 'planted') pts.push(P(G.spike.x, G.spike.y)); }
  else for (const k of ['A', 'B']) pts.push(P(SITES[k].center.x, SITES[k].center.y));
  return pts;
}
// 给保枪的人挑藏身点：离威胁的路径距离越远越好，自己要比对方先到，入口少、有掩体，同队保枪的人分开藏
// p 为 null 时是对方在"猜"他会藏在哪（不知道他在哪，不算自己先到）
function pickHide(p, threats, team, avoid = [], exclude = null) {
  const H = hideSpots();
  bfsFrom(threats, HIDE_E);
  if (p) bfsFrom([p], HIDE_M);
  let best = null, bs = -1e9;
  for (const h of H) {
    const e = HIDE_E[h.i];
    if (e >= 1e9) continue;
    let s = Math.min(e, 60) + (8 - h.open) * 0.8 + h.cover * 0.6;
    if (p) {
      const m = HIDE_M[h.i];
      if (m >= 1e9 || m > e * 0.9 + 2) continue;
      s -= m * 0.25;
    }
    if (exclude && D(h, exclude) < 6) continue;
    for (const a of avoid) if (D(h, a) < 7) s -= 15;
    if (s > bs) { bs = s; best = h; }
  }
  return best;
}
// 到位后架哪里：从藏身点往威胁方向走的路线上，第一个拐出视线前的点
function hideAim(spot, threats) {
  let tg = null, td = 1e9;
  for (const t of threats) { const d = D(spot, t); if (d < td) { td = d; tg = t; } }
  if (!tg) return null;
  const path = findPath(spot, tg);
  if (!path || !path.length) return tg;
  let last = path[0];
  for (const q of path) { if (D(q, spot) > 12 || !losGrid(spot.x, spot.y, q.x, q.y)) break; last = q; }
  return last;
}
function setSaveTask(p, reason) {
  const known = contactsFor(p, 5);
  const threats = saveThreats(p.team, known);
  const mates = alive(p.team).filter(q => q !== p && q.sv && q.sv.spot).map(q => q.sv.spot);
  const spot = pickHide(p, threats, p.team, mates, reason === 'move' && p.sv ? p.sv.spot : null) || (p.sv && p.sv.spot) || P(p.x, p.y);
  const aim = hideAim(spot, threats);
  const foe = p.team === G.atk ? '防守方' : '进攻方';
  const near = known.length && Math.min(...known.map(c => D(c, p))) < 9;
  p.sv = { spot: P(spot.x, spot.y), t: G.time, quiet: reason === 'move' && !near, lastD: 99, moveT: reason === 'move' ? G.time : (p.sv ? p.sv.moveT : -9) };
  setTask(p, goTask(spot, aim, p.sv.quiet ? '保枪 · 静步躲好' : `保枪 · 远离${foe}`, p.sv.quiet ? 'walk' : 'run', { save: true, noCover: true }));
}
// v14.1 保枪可以反悔：击杀提示知道人数追平或反超了，赶回去还来得及拆，就回头帮队友（处理完消息才动）
function unsaveTick(team) {
  const br = G.brains[team];
  if (team === G.atk || G.spike.state !== 'planted' || !br || !br.retake) return;
  const nA = alive(1 - team).length, ps = alive(team);
  for (const p of ps) {
    if (!p.saving) continue;
    const ok = nA > 0 && (ps.length > nA || ps.length === nA && !isHurt(p)) && travelDist(p, G.spike) / RULES.runSpeed + RULES.defuseTime + 4 < spikeLeft();
    if (!ok) { p.unsaveAt = 0; continue; }
    if (!p.unsaveAt) { p.unsaveAt = G.time + procDelay(p) + 0.5; continue; }
    if (G.time < p.unsaveAt) continue;
    p.unsaveAt = 0; p.saving = false; p.sv = null; br.saving = false;
    if (br.retake.phase === 'save') br.retake.phase = 'go';
    G.v14.unsave++;
    // 队友已经进点了就直接去包边掩护，还在集合就去集合点
    setTask(p, goTask(br.retake.phase === 'go' ? ringSpot(p, ang(G.spike, p)) : retakeSpot(p, G.spike.site), br.retake.phase === 'go' ? null : G.spike, '不保了，回去回防', 'run'));
    say(team, p, '能打，我不保了，回来', 'save');
    log(`${p.name} 发现人数变成 ${ps.length}v${nA}，时间也够 → 不保枪了，回去回防`, 'call', team);
  }
}
// 每 0.25 秒：保枪的人离对方够远就改静步；有人朝自己来就换地方
function saveTick(team) {
  unsaveTick(team);
  for (const p of alive(team)) {
    if (!p.saving) continue;
    if (!p.sv) { setSaveTask(p, 'init'); continue; }
    if (G.time - p.sv.t < 0.5) continue;
    p.sv.t = G.time;
    const known = contactsFor(p, 2);
    const dn = known.length ? Math.min(...known.map(c => D(c, p))) : 99;
    if (!p.sv.quiet) {
      const th = saveThreats(team, contactsFor(p, 5));
      const far = th.every(t => travelDist(p, t) > 25);
      if (far || D(p, p.sv.spot) < 6) { p.sv.quiet = true; if (p.task && p.task.save) { p.task.mode = 'walk'; p.task.label = '保枪 · 静步躲好'; } }
    }
    if (dn < 13 && dn < p.sv.lastD - 0.4 && !canSeeAnyEnemy(p) && G.time - p.sv.moveT > 3) {
      say(team, p, '有人过来了，我换个地方', 'save');
      log(`${p.name} 发现有人往自己这边来，换个地方藏`, 'eco', team);
      G.v11.relocate++;
      setSaveTask(p, 'move');
    }
    p.sv.lastD = dn;
  }
}

// ---- 察觉：看到/听到保枪的人在往远处走（或已经躲在远处不动） ----
function saverObjective(e) {
  if (e.team !== G.atk) return G.spike.state === 'planted' ? G.spike : null;
  return D(e, SITES.A.center) < D(e, SITES.B.center) ? SITES.A.center : SITES.B.center;
}
function noteSaver(team, e, src) {
  const S = G.hunt[team];
  const cur = S.sus.get(e.id);
  if (cur) { cur.x = e.x; cur.y = e.y; cur.t = G.time; return; }
  const obj = saverObjective(e);
  if (!obj) return;
  const prev = e.trail.length ? e.trail[e.trail.length - 1] : null;
  const away = prev && D(e, obj) > D(prev, obj) + 0.05;
  const hiding = e.speed < 0.3 && D(e, obj) > 16;
  if (!away && !hiding) return;
  S.sus.set(e.id, { id: e.id, x: e.x, y: e.y, t: G.time });
  G.v11.det[src === 'heard' ? 'heard' : 'seen']++;
  const how = src === 'heard' ? '听到往远处去的脚步' : hiding ? '看到他躲在远处不动' : '看到他往远处走';
  sayOnce(team, byId(G.igl[team]), `${e.name}可能在保枪，在${placeOf(e.x, e.y)}`, 'hunt', 'sus', 4);
  log(`${TEAMS[team].name} 察觉到 ${e.name} 在保枪（${how}）`, 'call', team);
}
// ---- 推断：到这个时候还没人来，剩下的人多半在保枪 ----
function inferSavers(team) {
  const S = G.hunt[team];
  if (S.inferred) return;
  const foes = alive(1 - team);
  if (!foes.length) return;
  let cond = false, why = '';
  const recent = contactsOf(team, 8);
  if (team === G.atk && G.spike.state === 'planted') {
    cond = spikeLeft() < RULES.defuseTime + 6 && !recent.some(c => D(c, G.spike) < 15) && dfKnow(byId(G.igl[team])) === null;
    why = `包只剩 ${Math.ceil(spikeLeft())} 秒还没人来拆`;
  } else if (team !== G.atk && G.spike.state !== 'planted') {
    cond = timeLeft() < 12 && !recent.some(c => D(c, SITES.A.center) < 15 || D(c, SITES.B.center) < 15);
    why = `只剩 ${Math.ceil(timeLeft())} 秒进攻方还没来下包`;
  }
  if (!cond) return;
  S.inferred = true;
  let n = 0;
  for (const e of foes) if (!S.sus.has(e.id)) { S.sus.set(e.id, { id: e.id, x: null, y: null, t: -99 }); n++; }
  if (n) { G.v11.det.infer += n; sayOnce(team, byId(G.igl[team]), `${n === 1 ? '剩下那个' : '他们'}多半在保枪`, 'hunt', 'sus', 4); log(`${TEAMS[team].name} 推断对方 ${n} 人在保枪（${why}）`, 'call', team); }
}

// ---- 缴枪：决定去不去搜、派谁去、去哪搜 ----
const huntWindow = team => team === G.atk ? (G.spike.state === 'planted' ? spikeLeft() : 0) : (G.spike.state === 'planted' ? 0 : timeLeft());
function endHunt(p, why) {
  if (!p.hunting) return;
  p.hunting = null;
  if (why) say(p.team, p, `${why === '找遍了没找到' ? '没找到' : why}，不搜了`, 'hunt');
  if (why) log(`${p.name} ${why}，不搜了`, 'call', p.team);
  const back = G.spike.state === 'planted' ? G.spike : nearestSiteCenter(p);
  setTask(p, goTask(back, null, '回防位置', 'auto'));
}
function nearestSiteCenter(p) { return D(p, SITES.A.center) < D(p, SITES.B.center) ? SITES.A.center : SITES.B.center; }
// 这个保枪的人大概在哪：知道就去知道的位置，不知道就猜一个他会选的藏身点
function huntTarget(team, s, checked) {
  if (s.x != null && G.time - s.t < 10) return P(s.x, s.y);
  const ours = alive(team).map(p => P(p.x, p.y));
  const th = ours.concat(saveThreats(1 - team, []));
  const g = pickHide(null, th, 1 - team, checked, null);
  return g ? P(g.x, g.y) : null;
}
function huntTick(team) {
  const S = G.hunt[team];
  if (G.phase !== 'live') return;
  for (const [id] of S.sus) if (!byId(id).alive) S.sus.delete(id);
  const win = huntWindow(team);
  // v14.1 包还来得及被拆、又没有别人看包：放弃搜人，回去守包（派人时人多，后来队友阵亡了也要重新算）
  if (team === G.atk && win > RULES.defuseTime + 1) {
    const hs = alive(team).filter(p => p.hunting);
    const nA = alive(team).length, few = nA <= 2 && ![...S.sus.values()].some(s => G.seenW[team][s.id] && WEAPONS[G.seenW[team][s.id]].price >= 4000);
    if (hs.length && (few || hs.length === nA) && G.brains[team].post && hs.every(p => !canSeeAnyEnemy(p))) {
      const back = few ? hs : [hs.sort((a, b) => D(a, G.spike) - D(b, G.spike))[0]];
      for (const p of back) p.hunting = null;
      G.v14.unhunt++;
      say(team, back[0], '包要有人看，我不搜了', 'hunt');
      log(`${back.map(p => p.name).join('、')} 不搜了，回去守包（${hs.length === nA ? '包没人看' : '人手不够'}，对方还来得及拆）`, 'call', team);
      setupPostPlant(G.brains[team], team, '放弃搜人：');
    }
  }
  // 维持正在搜的人
  for (const p of alive(team)) {
    if (!p.hunting) continue;
    const h = p.hunting, s = S.sus.get(h.sid) || S.sus.values().next().value;
    if (!s) { endHunt(p, ''); continue; }
    h.sid = s.id;
    if (win <= 0) { endHunt(p, ''); continue; }
    if (travelDist(p, h.target) / RULES.runSpeed + 1 > win) { endHunt(p, '来不及了'); continue; }
    const fresh = s.x != null && G.time - s.t < 4;
    if (fresh && D(h.target, s) > 3) { h.target = P(s.x, s.y); setTask(p, goTask(h.target, null, '缴枪 · 去 ' + byId(s.id).name + ' 那里', 'auto', { hunt: true, quiet: true, quietR: 16 })); }
    else if (D(p, h.target) < 2.5 && !canSeeAnyEnemy(p)) {
      S.checked.push(P(h.target.x, h.target.y));
      const t = huntTarget(team, { x: null }, S.checked);
      if (!t) { endHunt(p, '找遍了没找到'); continue; }
      h.target = t;
      setTask(p, goTask(t, null, '搜保枪人员', 'auto', { hunt: true, quiet: true, quietR: 16 }));
    }
  }
  if (!S.sus.size || S.decided || win <= 0) return;
  if (G.time < S.nextT) return;
  S.nextT = G.time + 1;
  const sus = [...S.sus.values()];
  const hv = sus.some(s => G.seenW[team][s.id] && WEAPONS[G.seenW[team][s.id]].price >= 4000);
  const me = alive(team);
  let cands = me.filter(p => !p.saving && !p.planting && !p.defusing && !p.hunting && !canSeeAnyEnemy(p));
  // 留人：进攻方留一个看包；防守方在对方还来得及下包时留一个守点
  let keep = 0;
  if (team === G.atk) keep = 1;
  else if (timeLeft() > RULES.plantTime + 6) keep = 1;
  if (keep) {
    const anchor = team === G.atk ? G.spike : null;
    cands.sort((a, b) => anchor ? D(a, anchor) - D(b, anchor) : 0);
    cands = cands.slice(keep);
  }
  let maxN = 2;
  if (team === G.atk && me.length <= 2) maxN = hv ? 1 : 0;
  const rich = p => moneyIfDie(p) >= 4300;
  const elig = cands.filter(p => hv || rich(p));
  const plan = [];
  const ref = sus[0].x != null ? sus[0] : null;
  for (const p of ref ? elig.sort((a, b) => D(a, ref) - D(b, ref)) : elig) {
    if (plan.length >= Math.min(maxN, sus.length + 1)) break;
    const s = sus[plan.length % sus.length];
    const tg = huntTarget(team, s, S.checked.concat(plan.map(q => q.tg)));
    if (!tg) continue;
    if (travelDist(p, tg) / RULES.runSpeed + 4 >= win) continue;
    plan.push({ p, s, tg });
  }
  const names = sus.map(s => byId(s.id).name + (G.seenW[team][s.id] ? `（${WEAPONS[G.seenW[team][s.id]].name}）` : '')).join('、');
  if (!plan.length) {
    S.decided = true; G.v11.skip++;
    const why = maxN === 0 || !cands.length ? '人手不够，要留人' : !elig.length ? '搜人的人死了下回合起不了满配，对方保的也不是高价值的枪' : '时间不够';
    log(`${TEAMS[team].name} 察觉到 ${names} 在保枪，但搜人的代价太大（${why}），不搜`, 'call', team);
    return;
  }
  S.decided = true; G.v11.huntDec++; G.v11.huntN += plan.length;
  for (const { p, s, tg } of plan) {
    p.hunting = { sid: s.id, target: tg };
    setTask(p, goTask(tg, null, s.x != null && G.time - s.t < 10 ? '缴枪 · 去 ' + byId(s.id).name + ' 那里' : '搜保枪人员', 'auto', { hunt: true, quiet: true, quietR: 16 }));
  }
  voiceCall(team, `${vNames(team, plan.map(q => q.p))}去搜一下`, 'hunt');
  log(`${TEAMS[team].name} 派 ${plan.map(q => q.p.name).join('、')} 去搜保枪的 ${names}${hv ? '（对方保的是高价值武器）' : '（死了下回合也能起满配）'}`, 'call', team);
}
