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
function wantTier(p, site) {
  const team = p.team, nA = alive(team).length, nE = alive(1 - team).length;
  const mates = site === 'mid' ? [] : alive(team).filter(q => q !== p && G.brains[team].area[q.id] === site);
  if (isHurt(p)) return ['back', '残血'];
  if (nA < nE) return ['back', '人数劣势'];
  if (site !== 'mid' && !mates.length) return ['back', '独守'];
  if (p.role === 'awp') return ['back', '狙击手'];
  if ((G.burned[team] || []).some(b => G.time - b.t < 25 && allOf(site).some(h => h.tier === 'front' && D(h, b) < 2))) return ['back', '前点刚暴露过'];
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
    if (!why) continue;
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
      const v = c.src !== 'heard' || c.run ? RULES.runSpeed : RULES.walkSpeed;
      t = { x: a.x, y: a.y, eta: Math.max(0, a.d / v - age * 0.5) * lerp(1.4, 1, p.st.sense / 100), open: false };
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
}
// 备战时能不能扔：只扔给要出来的那个人，而且来得及收手
const readyThrow = (p, u) => !p.ready || u.type === 'dash' || (p.ready.eta > 0.6 && u.at && D(u.at, p.ready) < 6);
// 走路时对方马上要露头、我又看得到那个口：先站住架着等他（每 6 秒最多等 1.5 秒，不会一直停在路上）
function readyStop(p) {
  const r = p.ready, now = G.time;
  if (!r || !r.turn || r.eta > 0.7 || (p.task && (p.task.entry || p.task.cmd || p.task.kind !== 'go')) || p.jig || (G.spike.state === 'planted' && p.team !== G.atk)) return false;
  if (now - (p.rsT || -99) > 6) { p.rsT = now; G.v14.stop++; }
  return now - p.rsT < 1.5;
}
