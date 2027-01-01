// ======================= v14.0 站前点还是后点、残血换打法 =======================
// 前点：能缩回去，但打起来就走不掉。要有队友能补、人数不吃亏才站，一个点最多一个人站。
// 后点：撤得掉。独守、人数劣势、残血、狙击手、刚在前点暴露过，都站后点。
// 残血（没甲 45 血以下，有甲 38 以下）不直架：改架过点（对方横着经过，只露一小段），没有就退后点给队友补枪。
const TIER_GAP = 6; // 同一个人两次换前后点至少隔这么久
const isHurt = p => p.hp <= (p.armor >= 25 ? 38 : 45);
const allOf = site => site === 'mid' ? HOLDS.mid : [...HOLDS[site].main, ...HOLDS[site].link];
const taskHold = (p, site) => p.task && p.task.kind === 'go' && p.task.pos ? allOf(site).find(h => D(h, p.task.pos) < 0.8) || null : null;
const mateHolds = (p, site) => alive(p.team).filter(q => q !== p && G.brains[p.team].area[q.id] === site && q.task && q.task.kind === 'go' && q.task.pos);
const coversSpot = (q, h) => D(q, h) < 18 && tradeAngle(q, h) <= 2.5;

// 现在该站前点还是后点；返回 [类别, 原因]
// v18.3 短枪（手枪、冲锋枪）隔着 LOW_FAR 格以上打不过长枪。敌人拿什么枪只凭看到过的
const LOW_FAR = 14;
const isLow = w => ['pistol', 'smg'].includes(WEAPONS[w].type);
const lowFar = (p, id, d) => { const w = G.seenW[p.team][id]; return d >= LOW_FAR && isLow(p.weapon) && !!w && !isLow(w); };
function wantTier(p, site) {
  const team = p.team, nA = alive(team).length, nE = alive(1 - team).length;
  const mates = site === 'mid' ? [] : alive(team).filter(q => q !== p && G.brains[team].area[q.id] === site);
  if (isHurt(p)) return ['back', '残血'];
  if (nA < nE) return ['back', '人数劣势'];
  if (site !== 'mid' && !mates.length) return ['back', '独守'];
  if (p.role === 'awp') return ['back', '狙击手'];
  if ((G.burned[team] || []).some(b => (b.all || G.time - b.t < 25) && allOf(site).some(h => h.tier === 'front' && D(h, b) < 2))) return ['back', '前点刚暴露过'];
  if (mates.some(q => { const h = taskHold(q, site); return h && h.tier === 'front'; })) return ['back', '前点有人'];
  let v = p.st.aggr / 100 + (p.role === 'entry' ? 0.1 : 0);
  if (['pistol', 'sentry', 'viper'].includes(p.weapon)) v += 0.15; // 近的才打得过
  if (G.brains[1 - team] && G.brains[1 - team].econ === 'eco') v += 0.15;
  return v + rr(-0.15, 0.15) > 0.72 ? ['front', '有人能补'] : ['back', '稳一点'];
}
// 从架点里挑出这个人现在该站的；站后点时优先能给前点补枪的位置
function tierList(p, site, list) {
  const ok = list.filter(h => !isBurnedSpot(p.team, h)), L = ok.length ? ok : list;
  const of = t => L.filter(h => h.tier === t), want = wantTier(p, site)[0];
  let out = of(want);
  if (isLow(p.weapon) && G.round % RULES.halfRounds !== 1 && site !== 'mid') { // v18.3 拿短枪的站离入口近的（手枪局大家都是短枪，不用）
    const c = out.filter(h => h.ent && D(h, SITES[site].entries[h.ent].choke) < LOW_FAR - 2);
    if (c.length) out = c;
  }
  if (want === 'front' && site !== 'mid') { // 前点必须补得到：队友都定了位置就看他们，没定就看有没有后点能补
    const ms = alive(p.team).filter(q => q !== p && G.brains[p.team].area[q.id] === site), th = mateHolds(p, site).filter(q => taskHold(q, site));
    const eyes = th.length === ms.length ? th.map(q => q.task.pos) : allOf(site).filter(h => h.tier === 'back');
    out = out.filter(h => eyes.some(e => D(e, h) > 2.5 && coversSpot(e, h)));
  }
  if (!out.length) out = of(want === 'front' ? 'back' : 'front');
  if (!out.length) return L;
  if (want === 'back' && site !== 'mid') {
    const f = mateHolds(p, site).map(q => taskHold(q, site)).find(h => h && h.tier === 'front');
    if (f) { const c = out.filter(h => D(h, f) > 2.5 && coversSpot(h, f)); if (c.length) return c; }
  }
  return out;
}
// 走过去的路上会不会被已知的敌人看到
function pathHidden(p, to, foes) {
  const path = findPath(p, to);
  if (!path) return false;
  for (let i = 0; i < path.length; i++) for (const f of foes) if (D(f, path[i]) < 30 && losGrid(f.x, f.y, path[i].x, path[i].y)) return false;
  return true;
}
const freeSpot = (p, h) => !isBurnedSpot(p.team, h) && alive(p.team).every(q => q === p || !q.task || !q.task.pos || D(q.task.pos, h) > 2);
// 残血去哪：最近的过点位；没有就去能给队友补枪的后点
function hurtSpot(p, site, ent) {
  const foes = contactsFor(p, 4), near = L => L.filter(h => freeSpot(p, h) && travelDist(p, h) < 16 && pathHidden(p, h, foes)).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
  if (site !== 'mid') { const x = near(HOLDS[site].pass[ent]); if (x) return { h: x, pass: true }; }
  const mates = mateHolds(p, site), back = allOf(site).filter(h => h.tier === 'back');
  const h = near(back.filter(h => mates.some(q => coversSpot(h, q.task.pos)))) || near(back);
  return h && mates.length ? { h, pass: false } : null;
}
// 开局分完架点：站前点的人要有人补得到。先给队友换一个补得到的后点，换不出来就自己站后点
function settleFronts(br, ps) {
  for (const p of ps) {
    const site = br.area[p.id];
    if (site === 'mid') continue;
    const cur = taskHold(p, site), ms = mateHolds(p, site), ent = entOf(p.task, site);
    if (!cur || cur.tier !== 'front' || ms.some(q => coversSpot(q.task.pos, cur))) continue;
    const free = (q, h) => ps.every(o => o === q || !o.task || D(o.task.pos, h) > 2.5);
    let done = false;
    for (const q of ms) {
      const e = entOf(q.task, site), h = !q.task.cross && HOLDS[site][e] && HOLDS[site][e].find(h => h.tier === 'back' && free(q, h) && coversSpot(h, cur));
      if (!h) continue;
      setTask(q, goTask(h, h.aim, `后点架 ${SITES[site].entries[e].name} · 给 ${p.name} 补枪`, 'run', { ent: e }));
      done = true; break;
    }
    if (done) continue;
    const h = HOLDS[site][ent].find(h => h.tier === 'back' && free(p, h));
    if (h) setTask(p, goTask(h, h.aim, holdLabel('back', site, ent), 'run', { ent }));
  }
}
function tierTick(br, team, ps) {
  if (G.spike.state === 'planted' || br.retake || br.saving || G.t < 6 || G.time - (br.tierT || -9) < 0.5) return;
  br.tierT = G.time;
  if (alive(team).length < 2) return; // 只剩自己：怎么站都得打
  for (const p of ps) {
    const site = br.area[p.id], t = p.task;
    if (!site || !t || t.kind !== 'go' || !(t.hold || t.mid) || t.cmd || p.order || !postureFree(p) || stalled(p)) continue;
    const e0 = site === 'mid' ? null : entOf(t, site), ent = t.watchE || (e0 === 'both' || !e0 ? 'main' : e0);
    // 残血：换打法，每次掉到残血只换一次
    if (isHurt(p) && !t.hurt && p.hurtR !== G.round) {
      const r = hurtSpot(p, site, ent);
      if (r) {
        p.hurtR = G.round; p.tierT = G.time; G.v14[r.pass ? 'hurtPass' : 'hurtBack']++;
        const nm = site === 'mid' ? '中路' : SITES[site].entries[ent].name;
        setTask(p, goTask(r.h, r.h.aim, r.pass ? `残血 · 架过点 ${nm}` : `残血 · 退后点补枪`, 'run', { hold: true, hurt: true, ...(site === 'mid' ? { mid: true } : { ent: e0 || ent, watchE: t.watchE }) }));
        log(`${p.name} 只剩 ${Math.ceil(p.hp)} 血，不直架了，${r.pass ? `改架${nm}过点` : '退到后点给队友补枪'}`, 'call', team);
        continue;
      }
    }
    if (G.time - (p.tierT || -99) < TIER_GAP || D(p, t.pos) > 1.5) continue;
    if (site === 'mid') continue;
    // 独守：另一个入口动静更大，换过去架
    if (t.watchE) {
      const o = t.watchE === 'main' ? 'link' : 'main';
      if (entryCount(team, site, o) > entryCount(team, site, t.watchE) && soloHold(p, site, ps.filter(q => q !== p && q.task && q.task.pos).map(q => q.task.pos), false, o)) {
        p.tierT = G.time; G.v14.soloTurn++;
        log(`${p.name} 独守 ${site} 点，听到 ${SITES[site].entries[o].name} 动静更大，换过去架`, 'call', team);
      }
      continue;
    }
    // 站在前点：没人能补、人少了、大部队来了 → 趁没被看到退到后点
    const cur = taskHold(p, site);
    if (!cur || cur.tier !== 'front') continue;
    const mates = mateHolds(p, site), many = entryCount(team, site, ent) >= 3;
    const why = many ? '大部队来了' : alive(team).length < alive(1 - team).length ? '人数劣势' : !mates.length ? '点里只剩自己'
      : mates.every(q => D(q, q.task.pos) < 1.5) && !mates.some(q => coversSpot(q, p)) ? '没人能补' : '';
    if (!why || (formHeld(br, p) && /补|自己/.test(why))) continue;
    const foes = contactsFor(p, 4);
    if (p.burn && G.time - p.burn.t < 3) continue; // 已经被看到了，这时候退是背身送
    const h = HOLDS[site][ent].filter(h => h.tier === 'back' && freeSpot(p, h) && travelDist(p, h) < 14 && pathHidden(p, h, foes)).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
    p.tierT = G.time;
    if (!h) { if (many && p.stayR !== G.round) { p.stayR = G.round; G.v14.stay++; log(`${p.name} 在前点已经退不掉，留下来换人`, 'call', team); } continue; }
    G.v14.fall++;
    setTask(p, goTask(h, h.aim, `退后点 ${SITES[site].entries[ent].name}`, 'run', { ent, hold: true }));
    log(`${p.name} 在前点：${why} → 趁没被看到退到后点`, 'call', team);
  }
}

// ======================= v14.0 备战：敌人随时可能露头，就拿好枪 =======================
// 近不近不看直线距离，看他多久能走到我看得见的地方（按他会走的路算）。1.5 秒内可能露头就备战：
// 不换弹（空弹匣除外）、不扔和他无关的道具、不捡枪、不跑动，准星压在他会出来的那个口上。
// 只用本人已经处理完的情报；意识差的人把时间估得偏长，反应就晚。
const READY_ETA = 1.5, READY_AGE = 2.5, READY_KEEP = 0.6;
// 从 c 走到 p，最先被 p 看到的位置和要走多远
function appearAt(c, p) {
  const path = findPath(c, p);
  if (!path) return null;
  let q = c, d = 0;
  for (const n of path) {
    const l = D(q, n), k = Math.max(1, Math.ceil(l / 0.5));
    for (let i = 1; i <= k; i++) { const x = lerp(q.x, n.x, i / k), y = lerp(q.y, n.y, i / k); if (losGrid(p.x, p.y, x, y)) return { x, y, d: d + l * i / k }; }
    d += l; q = n;
  }
  return null;
}
// v17.1 脚步朝我来还是走远了
// 只看听到的位置：1 = 朝我来，-1 = 走远了，0 = 说不准
function stepToward(p, c) {
  if (c.src !== 'heard') return 0;
  const t = G.trail[p.team].cur.get(c.by * 100 + c.id);
  if (!t || G.time - t.b.t > 1.5 || t.b.t - t.a.t < 1) return 0;
  const g = walkDist(t.a, p) - walkDist(t.b, p), m = Math.max(2, t.err * 1.5);
  return g > m ? 1 : g < -m ? -1 : 0;
}
function threatOf(p) {
  const L = contactsFor(p, READY_AGE).filter(c => D(c, p) < 20).sort((a, b) => D(a, p) - D(b, p)).slice(0, 3);
  let best = null;
  for (const c of L) {
    const age = G.time - c.t;
    let t;
    if (losGrid(p.x, p.y, c.x, c.y)) {
      if (age > 1 && !smokeBlocks(p.x, p.y, c.x, c.y)) continue; // 那里我看得到，已经没人了
      t = { x: c.x, y: c.y, eta: 0, open: true };
    } else {
      const a = appearAt(c, p);
      if (!a) continue;
      const w = stepToward(p, c); // v17.1
      if (w < 0) { G.v171.act.far++; continue; } // 走远了：不用一直绷着
      const v = c.src !== 'heard' && c.src !== 'climb' || c.run ? RULES.runSpeed : RULES.walkSpeed;
      t = { x: a.x, y: a.y, eta: Math.max(0, a.d / v - age * 0.5) * lerp(1.4, 1, p.st.sense / 100), open: false };
      if (w > 0) t.near = true; // v18.7
      if (w > 0 && t.eta <= READY_ETA * 1.6) { if (t.eta > READY_ETA) G.v171.act.near++; t.eta = Math.min(t.eta, READY_ETA); } // 正朝我来：早一点架好
    }
    if (t.eta <= READY_ETA && (!best || t.eta < best.eta)) best = t;
  }
  return best;
}
// 有没有队友已经在看那个口（两个人不一起转头）
function mateWatching(p, t) {
  return alive(p.team).some(q => {
    if (q === p || D(q, p) > 14 || q.speed > 1 || G.time < q.blindUntil || !losGrid(q.x, q.y, t.x, t.y)) return false;
    const own = q.task && q.task.aim && Math.abs(adiff(ang(q, q.task.aim), ang(q, t))) < 0.5;
    return own || (q.id < p.id && Math.abs(adiff(q.aim, ang(q, t))) < 0.35);
  });
}
function readyTick(p) {
  const now = G.time;
  if (now < (p.rdT || 0)) return;
  p.rdT = now + 0.2;
  const br = G.brains[p.team];
  // 正在按时间点一起进点、下包拆包、保枪搜人：不因为备战停下来
  if (G.phase !== 'live' || !br || p.planting || p.defusing || p.saving || p.hunting || p.blastEsc || (p.team === G.atk && br.phase === 'exec' && G.spike.state !== 'planted') || canSeeAnyEnemy(p)) { p.ready = null; return; }
  const t = threatOf(p), r = p.ready;
  if (!t) { if (r && now > r.until) p.ready = null; return; }
  if (!r) G.v14.ready++;
  // 刚转过去就保持一会儿，不来回摆头
  if (r && r.turn && now < r.until && D(r, t) > 2) { r.eta = t.eta; return; }
  const a = ang(p, t), base = p.task && p.task.aim ? ang(p, p.task.aim) : p.aim;
  const turn = !t.open && !mateWatching(p, t);
  if (turn && !(r && r.turn) && p.speed < 0.3 && Math.abs(adiff(base, a)) > 1 && now - (p.turnLogT || -99) > 8) {
    p.turnLogT = now; G.v14.turn++;
    log(`${p.name} 知道 ${zoneName(t.x, t.y)} 有人要出来，转身架住`, 'call', p.team);
  }
  p.ready = { x: t.x, y: t.y, eta: t.eta, turn, until: now + READY_KEEP };
  if (t.near && p.speed < 0.5) setWarn(p, t.x, t.y, 1); // v18.7 听到有人正朝这个口来
}
// 备战时能不能扔：只扔给要出来的那个人，而且来得及收手
const readyThrow = (p, u) => !p.ready || u.type === 'dash' || (p.ready.eta > 0.6 && u.at && D(u.at, p.ready) < 6);
// 走路时对方马上要露头、我又看得到那个口：先站住架着等他（每 6 秒最多等 1.5 秒，不会一直停在路上）
function readyStop(p) {
  const r = p.ready, now = G.time;
  if (!r || !r.turn || r.eta > 0.7 || pushing(p) || (p.task && (p.task.entry || p.task.stop || p.task.cmd || p.task.kind !== 'go')) || p.jig || (G.spike.state === 'planted' && p.team !== G.atk)) return false;
  if (now - (p.rsT || -99) > 6) { p.rsT = now; G.v14.stop++; }
  return now - p.rsT < 1.5;
}

// ======================= v14.0 对枪取舍：打 / 打一下就收 / 脱离 =======================
// 看到人先判断一次，局面变了（换了目标、多了枪线、自己残了、队友能不能补变了、对了很久没打死）才重判。
// 打：有队友能补、对方吃亏（没看我 / 被闪 / 换弹 / 残血）、必须打（下包拆包、进点、没时间、缩不回去）。
// 打一下就收：没人能补，身边有真掩体。打一个短连发就断开视线，不和他站着对射。
// 脱离：被两人以上看着、手枪远距离对长枪、自己残血被盯住。0.4 秒内缩得回去才退，不背身送。
const TAP_SHOTS = { rifle: 4, smg: 5, pistol: 3, sniper: 1 };
const OUT_T = 0.4, LONG_DUEL = 1.1;
const discOf = p => p.st.disc === undefined ? 80 : p.st.disc;
const looksWeak = e => (e.dealt || 0) >= 60; // 残不残只看本队打了他多少，不读真实血量
const watchersOf = p => G.players.filter(e => e.alive && e.team !== p.team && p.spot[e.id] && p.spot[e.id].vis && e.spot[p.id] && e.spot[p.id].vis);
// 最近的、这些眼睛都看不到的位置
function tuckSpot(p, eyes) {
  if (p.up) return eyes.some(e => bodyOut(e, p.up.foot)) ? null : p.up.foot; // v16.1 往下一蹲就在箱子后面
  for (const r of [0.6, 0.9, 1.3, 1.7, 2.1]) {
    if (r > runReach(p, OUT_T) + 0.1) break; // v18.3 刚挨枪的人跑不快
    let best = null, bs = -9;
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2, q = P(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
      if (!walkP(q.x, q.y) || !clearLine(p.x, p.y, q.x, q.y) || eyes.some(e => bodyOut(e, q))) continue;
      if (inMolly(q)) continue;
      const s = Math.min(...eyes.map(e => D(q, e))); // 同样近的，选离他们远的一边
      if (s > bs) { bs = s; best = q; }
    }
    if (best) return best;
  }
  return null;
}
// 有没有队友补得上：正在看着他，或者两步内能拉出看到他的角度
const canTrade = (p, e) => alive(p.team).some(q => q !== p && !q.saving && G.time >= q.blindUntil && D(q, e) < 22 && ((q.spot[e.id] && q.spot[e.id].vis) || (D(q, p) < 16 && tradeAngle(q, e) <= 2.5)));
function mustFight(p, e) {
  const br = G.brains[p.team], planted = G.spike.state === 'planted';
  if (planted && p.task && p.task.fin && G.phase === 'live') return '趁回防没到'; // v18
  if (G.phase !== 'live' || p.planting || p.defusing) return '下包拆包';
  if (p.task && (p.task.entry || p.task.kind === 'plant')) return '进点';
  if (p.task && p.task.grab) return '掩护捡包';
  if (p.team === G.atk) { if (br.phase === 'exec' && !planted) return '进点'; }
  else if (planted && (!br.retake || (br.retake.phase !== 'gather' && !(br.retake.clr && !br.retake.clr.done)) || spikeLeft() < 15)) return '抢时间拆包';
  if (!planted && timeLeft() < 15 && p.team === G.atk) return '没时间了';
  { const o = ppGoing(p); if (o && byId(o.m).alive) return '和队友一起拉'; } // v18.10
  return zxMustStay(p, { by: e.id });
}
// v18.0 有多想打这一枪：分数高 = 打到底，低 = 提前收。只看人数、他身边有没有人、性格，都是自己知道的
// 人少的一方找到落单的就想打（赢了能扳回人数）；人多的一方不躲，但没打死就早点收，等队友一起
let WANT_ON = [true, true]; // 对照实验时可以关掉：[想打到底, 提前收]
const WANT_HI = 0.45, WANT_LO = -0.25;
function duelWant(p, e) {
  const cs = contactsFor(p, 6), diff = alive(p.team).length - alive(1 - p.team).length;
  const lone = isLone(cs, { id: e.id, x: e.x, y: e.y }, p.team), help = cs.some(c => c.id !== e.id && G.time - c.t < 3 && D(c, e) < 12);
  let v = (p.st.aggr - 55) / 100 * 0.6 + (75 - discOf(p)) / 100 * 0.3, why = v > 0.15 ? '打法凶，想正面打掉他' : '';
  if (anchoring(p)) return { v: v - 0.7, why: '拖到队友回防' };
  if (lone) v += 0.15;
  if (help) v -= 0.2;
  if (diff < 0 && lone) { v += 0.55; why = `人数 ${alive(p.team).length}v${alive(1 - p.team).length} 落后，他身边没人`; }
  else if (diff > 0) { v -= 0.2 * Math.min(diff, 2) + (discOf(p) - 60) / 100 * 0.4; if (v < WANT_LO) why = '人比他们多，不用赌'; }
  return { v, why };
}
function duelCall(p, e) {
  const now = G.time, sp = p.spot[e.id];
  let d = p.duel;
  if (!d || now - d.last > 1.2) d = p.duel = { id: e.id, t0: now, last: now, chk: -9, key: '', call: 'fight', why: '', n0: p.shotN || 0 };
  if (d.id !== e.id) { d.id = e.id; d.key = ''; d.n0 = p.shotN || 0; }
  d.last = now;
  if (now < sp.ready || now - d.chk < 0.15) return d; // 还没反应过来
  d.chk = now;
  if (e.up) seeUp(p, e);
  const ws = watchersOf(p), onMe = ws.includes(e), hurt = isHurt(p), must = mustFight(p, e);
  const edge = !onMe ? '他没看我' : now < e.blindUntil ? '他被闪了' : e.reloadUntil > now ? '他在换弹' : looksWeak(e) && !hurt ? '他残了' : '';
  // 已经决定收的，只有对方突然吃亏或必须打才改主意
  if (d.call !== 'fight' && !must && !(edge && ws.length < 2)) return d;
  const W = duelWant(p, e), hi = WANT_ON[0] && W.v >= WANT_HI, lo = WANT_ON[1] && W.v <= WANT_LO;
  const trade = canTrade(p, e), long = now - d.t0 > (lo ? LONG_DUEL * 0.55 : LONG_DUEL);
  const key = [Math.min(ws.length, 2), hurt, !!must, edge, trade, long, hi, lo].join();
  if (key === d.key) return d;
  d.key = key;
  const set = (call, why) => { d.call = call; d.why = why; return d; };
  if (must) return set('fight', must);
  const far = D(p, e);
  const cov = far > 4 ? tuckSpot(p, [e, ...lineEnemies(p)]) : null;
  if (!cov) return set('fight', '缩不回去');
  const small = !edge && lowFar(p, e.id, far); // v18.3
  const out = ws.length >= 2 && !trade ? '被两个人看着' : small ? `手里是${WEAPONS[p.weapon].name}，他在 ${Math.round(far)} 格外拿${WEAPONS[e.weapon].name}` : hurt && onMe && !looksWeak(e) ? '残血被盯住' : '';
  let call = 'fight', why = edge || (trade ? '队友能补' : '');
  if (out) { call = 'out'; why = out; }
  else if (!edge && headOnly(p, e)) { call = 'tap'; why = '他踩在矮墙上只露头'; } // v18.3 停下来打一下再收：光退不还手是白送
  else if (!edge && (!trade || long)) {
    if (hi) { // v18 这个 1v1 值得打
      why = W.why || '他落单，打得过'; G.v180.hi++;
      if (now - (p.duelLogT || -99) > 8) { p.duelLogT = now; log(`${p.name} 对上 ${e.name}：${why} → 这个 1v1 打到底`, 'call', p.team); }
    } else { call = 'tap'; why = lo && W.why ? W.why : trade ? '对了一阵没打死' : '没人能补'; if (lo) G.v180.lo++; }
  }
  // v14.2 说好打一枪就走的
  if (call === 'fight' && p.give && p.give.r === G.round && p.give.k === 'tap') { call = 'tap'; why = '贪一枪就走'; }
  // 纪律差的人会高估自己：明明该收还是接着打（判断失误，不是随机乱动）
  if (call !== 'fight' && rng() < (1 - discOf(p) / 100) * 0.4) { G.v14.greed++; return set('fight', '觉得自己打得过'); }
  set(call, why); d.cov = cov; d.low = small && call === 'out'; if (d.low) G.v183.low++;
  if (call === 'fight') return d;
  G.v14[call]++;
  if (now - (p.duelLogT || -99) > 8) { p.duelLogT = now; log(`${p.name} 对上 ${e.name}：${why} → ${d.low ? '不接，退回掩体等他靠近' : call === 'out' ? '先退回掩体，不硬打' : '打一下就收，不站着对射'}`, 'call', p.team); }
  return d;
}
// 现在该不该往掩体里退；返回位置
function duelMove(p, e) {
  const d = duelCall(p, e);
  if (d.call === 'fight') return null;
  if (d.call === 'tap' && (p.shotN || 0) - d.n0 < (TAP_SHOTS[WEAPONS[p.weapon].type] || 3) && G.time - d.t0 < LONG_DUEL + 0.6) return null;
  const eyes = [e, ...lineEnemies(p)];
  if (!d.cov || eyes.some(f => bodyOut(f, d.cov))) d.cov = tuckSpot(p, eyes);
  if (!d.cov) { d.call = 'fight'; d.why = '缩不回去'; return null; }
  // 缩回去以后停一会儿：架枪的人等周旋逻辑换枪位，不原地再拉
  p.tuck = { q: d.cov, e: P(e.x, e.y), id: e.id, call: d.call, until: G.time + (d.low ? 3 : p.task && p.task.hold ? 2 : 1.3), cut: false };
  return d.cov;
}
// v18.6 肩膀露在外面被人打，自己却看不到他：站着的人马上往掩体里缩，不留在原地挨打（往里走的人本来就在动，不管）
function shotBlind(p) {
  const e = byId(p.lastHitBy);
  if (!e || !e.alive || G.time - p.lastHitT > 0.35 || p.speed > 1 || p.tuck || pushing(p) || p.up || p.climb || G.time - (p.sbT || -9) < 1.5 || bodySeen(p, e)) return;
  p.sbT = G.time;
  let q = tuckSpot(p, [e]);
  if (!q) for (let i = 0; i < 32 && !q; i++) { // 没处躲：横一步拉出去，至少看得到他
    const r = i < 16 ? 0.4 : 0.8, a = i / 16 * Math.PI * 2, c = P(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
    if (walkP(c.x, c.y) && clearLine(p.x, p.y, c.x, c.y) && losGrid(c.x, c.y, e.x, e.y)) q = c;
  }
  if (!q) return;
  G.v186.blind++;
  p.tuck = { q, e: P(e.x, e.y), id: e.id, call: 'out', until: G.time + (p.task && p.task.hold ? 2 : 1.3), cut: false };
  if (G.time - (p.duelLogT || -99) > 8) { p.duelLogT = G.time; log(`${p.name} 肩膀露在外面被 ${e.name} 打中，自己看不到他 → ${bodyOut(e, q) ? '横一步拉出去还手' : '先缩回掩体'}`, 'call', p.team); }
}
// 缩回掩体以后：对方可能追过来，用自己的道具断后（一次）
function tuckUtil(p) {
  const k = p.tuck;
  if (k.cut || G.time < (p.cutT || 0) || D(p, k.q) > 0.6) return;
  k.cut = true;
  if (k.call !== 'out' || D(p, k.e) > 16 || !(byId(k.id) || {}).alive) return;
  const atk = p.team === G.atk && G.spike.state !== 'planted';
  const mid = f => { const q = P(lerp(p.x, k.e.x, f), lerp(p.y, k.e.y, f)); return walkP(q.x, q.y) ? q : P(k.e.x, k.e.y); };
  const u = p.util.flash > (atk ? 1 : 0) ? ['flash', mid(0.75)] : p.util.molly && !atk && !utilClash(p, { type: 'molly', at: mid(0.6) }) ? ['molly', mid(0.6)] : p.util.smoke && !atk ? ['smoke', mid(0.6)] : null;
  if (!u) return;
  p.cutT = G.time + 10; G.v14.cut++;
  if (throwUtil(p, u[0], u[1])) log(`${p.name} 退回来后用${UTIL[u[0]].name}断后，不让对方追`, 'util', p.team);
}
// 真的落单：他 12 格内没有别人的消息，而且其余活着的敌人至少一半知道在别处（没消息不等于没人）
function isLone(cs, c, team, part = 0.5) {
  const rest = alive(1 - team).length - 1, o = cs.filter(q => q.id !== c.id && byId(q.id) && byId(q.id).alive);
  return rest <= 0 || (!o.some(q => D(q, c) < 12) && new Set(o.map(q => q.id)).size >= rest * part);
}
// 追不追：对方残了或落单，而且有人能补。每次丢失视线只判断一次；纪律差的人会看错
function chaseWhy(p) {
  const L = p.lastEnemy, e = byId(L.id);
  if (p.chaseK === L.t || !e.alive) return '';
  p.chaseK = L.t;
  if (carryCare(p)) return ''; // v15 背包的人不追
  if (isHurt(p)) return '';
  if (lowFar(p, L.id, D(p, L))) return ''; // v18.3 短枪不追远处的长枪
  if (alive(p.team).length < alive(1 - p.team).length) { // v18 人少：他落单就换个角度再找他打，不等他回去
    if (!WANT_ON[0] || duelWant(p, e).v < WANT_HI || !isLone(contactsFor(p, 6), { id: e.id, x: L.x, y: L.y }, p.team)) return '';
    G.v180.again++; return '人少，抓他这个落单的';
  }
  if (p.st.aggr < 45) return '';
  const lone = isLone(contactsFor(p, 8), { id: e.id, x: L.x, y: L.y }, p.team);
  const mate = alive(p.team).some(q => q !== p && !q.saving && D(q, L) < 20 && tradeAngle(q, L) <= 4.2);
  const why = looksWeak(e) ? '残血' : lone ? '落单' : '';
  if (why && mate) return why;
  return rng() < (1 - discOf(p) / 100) * 0.2 ? '以为他残了' : '';
}
