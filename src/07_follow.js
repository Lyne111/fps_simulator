// ======================= v15.1 跟进补枪、出烟进点 =======================
// 进攻：有人冲进包点以后，其他人马上跟上去补枪，不在烟边等，不在门口架着。
const FOLLOW_T = 1.5;      // 每次判断后保持多久：进了烟就走到底，不在烟里掉头
const FOLLOW_KEEP = 3;     // 冲进去的人倒了以后，这么久以内仍然要跟
const followOK = p => !!p.follow && G.time >= p.follow.from && G.time < p.follow.until; // 可以穿烟
const following = p => followOK(p) && !(p.task && (p.task.pre || p.task.clr));          // 还要往里冲（去守包位、清点的人按自己的节奏走）

function followTick(br, team, ps) {
  const ex = br.exec, S = SITES[br.site], now = G.time;
  for (const e of ex.dw || []) if (!e.ok && now - e.t < 5 && !byId(e.k).alive) { e.ok = true; G.v15.foTr++; }
  for (const p of ps) if (p.follow && p.follow.ex === ex && !p.follow.in && inRect(p, S.rect)) { p.follow.in = true; G.v15.foIn++; G.v15.foT += now - p.follow.t0; }
  const I = ps.filter(q => !isCarrier(q) && inRect(q, S.rect)), o = ex.in;
  if (I.length) ex.in = { id: o && I.some(q => q.id === o.id) ? o.id : I[0].id, t0: o ? o.t0 : now, t: now, log: o && o.log };
  const c = ex.in;
  if (!c || now - c.t > FOLLOW_KEEP) return;
  const E = byId(c.id), fresh = [];
  const L = ps.filter(p => p !== E && !isCarrier(p) && !inRect(p, S.rect)).map(p => ({ p, d: travelDist(p, E) })).sort((a, b) => a.d - b.d);
  for (const { p } of L) {
    if (isHurt(p) || stalled(p) || p.saving || p.hunting || (p.task && (p.task.drop || p.task.lurk))) continue;
    const e = ex.order.find(o => o.id === p.id);
    if (!e) continue;
    if (!e.sent) e.at = Math.min(e.at, now + fresh.length * 0.3); // 还没放行的马上放
    if (!p.follow || p.follow.ex !== ex) {
      p.follow = { ex, from: now + fresh.length * 0.3, until: 0, t0: now }; p.pathT = -9; G.v15.fo++;
      fresh.push(p);
    }
    p.follow.until = now + FOLLOW_T;
  }
  if (fresh.length && !c.log) {
    c.log = true;
    const sm = fresh.some(p => p.path && smokeOnPath(p, p.path));
    if (E.alive) say(team, fresh[0], sm ? '我穿烟跟上' : '跟你，我补', 'self');
    log(`${E.name} 已经冲进 ${br.site} 点，${fresh.map(p => p.name).join('、')} ${sm ? '不等烟散，穿烟跟上' : '马上跟上'}准备补枪`, 'call', team);
  }
}
// 跟进的人准星对着谁：冲进去的人附近刚报出来的敌人里，离我最近的
function followAim(p) {
  const br = G.brains[p.team], S = SITES[br.site], c = contactsFor(p, 1.5).filter(f => !f.anon && D(f, S.center) < 14 && losGrid(p.x, p.y, f.x, f.y)).sort((a, b) => D(a, p) - D(b, p))[0];
  return c ? ang(p, c) : null;
}
// 冲进点里的队友被打倒：正在往里走的人要不要拉出去补。null = 不归这里管
function followTrade(m, k, victim) {
  const br = G.brains[m.team];
  if (m.team !== G.atk || br.phase !== 'exec' || !br.exec || !br.site || G.spike.state === 'planted') return null;
  if (!inRect(victim, SITES[br.site].rect) || !br.exec.order.some(o => o.id === m.id && o.sent)) return null;
  if (isHurt(m)) return { act: 'hold', why: `残血，不拉，架住 ${k.name} 的出口` };
  const q = tradeAt(m, k);
  if (!q) return { act: 'go', why: `这里看不到 ${k.name}，继续往点里走，去补 ${victim.name}` };
  const n = contactsFor(m, 2).filter(c => c.id !== k.id && !c.anon && losGrid(q.x, q.y, c.x, c.y)).length;
  if (n) return { act: 'hold', why: `拉出去要同时对 ${n + 1} 个人，先架住 ${k.name} 的出口` };
  return { act: 'swing', why: `跟上 ${victim.name}，拉出补枪 → ${k.name}` };
}

// ---- 开打以后遇到火：踩过去，或者等它灭，很快定下来 ----
// （试过血不够的人改走另一个入口：两张图上都要多走 7 秒以上，比等火灭还慢，没有用）
const FIRE_LEFT = 50;      // 踩过去以后，血加甲至少还剩这么多
const FIRE_STOP = 1.5;     // 点里还没有队友时，在火边最多停这么久
const FIRE_CLIP = 1;       // 换下包点时，路上最多擦这么长的火边
const fireGoing = p => G.time < (p.fireGo || 0);
const pushing = p => following(p) || fireGoing(p) || goingIn(p); // 正在往里冲：不停下来备战、不分段、不静步
// 直着走过去要掉多少血（hp）、在火里待多久（t）
function fireCost(p, pos) {
  const t = NAV_TEAM; NAV_FIRE = false; NAV_TEAM = -1;
  const path = findPath(p, pos) || [];
  NAV_FIRE = true; NAV_TEAM = t;
  return fireBurn(p, path);
}
// v18.5 沿这条路跑：几团火叠着就一起烧，自己队的火只烧一半，跑到时已经灭了的不算
function fireBurn(p, path) {
  let hp = 0, t = 0, run = 0, c = p;
  for (const q of path) {
    const k = Math.max(1, Math.ceil(D(c, q) / 0.3)), l = D(c, q) / k / RULES.runSpeed;
    for (let i = 1; i <= k; i++) {
      const x = lerp(c.x, q.x, i / k), y = lerp(c.y, q.y, i / k); run += l;
      let d = 0; for (const m of G.mollies) if (G.time + run < m.t1 && D2(x, y, m.x, m.y) < m.r) d += burnDps(m, p.team);
      if (d) { hp += d * l; t += l; }
    }
    c = q;
  }
  return { hp, t };
}
// ---- v18.5 从火里跑出去：所有的火一起看，走最短的、能活着出去的路，选好就不换（来了新的火才重算）----
// （以前只看脚下这一团，两团火挨着时会在中间来回掉头，直到烧死）
const FIRE_EDGE = 0.6; // 出口离每团火的边至少这么远
function escapeFire(p, m) {
  const o = p.mollyOut;
  if (o && o.esc && G.time - o.l < 0.5 && G.mollies.every(f => o.all.includes(f)) && G.time - o.t < 4 && D(p, o.q) > 0.15) { o.l = G.time; return o.q; }
  const e = fireExit(p), ms = G.mollies.filter(f => D(f, p) < f.r + 1.5);
  const q = e ? e.path[e.path.length - 1] : p.trail.length ? p.trail[0] : P(p.x, p.y);
  if (!(o && o.esc && G.time - o.l < 0.5)) { G.v185.n++; if (ms.length > 1) { G.v185.two++; log(`${p.name} 被 ${ms.length} 团火夹住 → 挑最近的出口跑出去`, 'util', p.team); } }
  if (!e) G.v185.stuck++;
  p.mollyOut = { m, ms, all: G.mollies.slice(), q, t: G.time, l: G.time, esc: true };
  if (e) { p.path = e.path.slice(); p.pathGoal = P(q.x, q.y); p.pathT = G.time; } // 就走算好的这条，不再重新找路
  return q;
}
function fireExit(p) {
  const [sx, sy] = nearestWalk(p.x, p.y), s = sy * MW + sx, dist = new Map([[s, 0]]), par = new Map(), Q = [[s]], C = [];
  for (let b = 0; b < Q.length && b < 26 && C.length < 16; b++) for (const u of Q[b] || []) { // 按路程分桶，每桶 0.5 格
    const d = dist.get(u), x = u % MW, y = (u / MW) | 0;
    if (((d * 2) | 0) !== b) continue;
    if (G.mollies.every(f => D2(x + 0.5, y + 0.5, f.x, f.y) >= f.r + FIRE_EDGE)) { C.push(u); continue; }
    for (const [dx, dy, c] of N8) {
      if (!walk(x + dx, y + dy) || dx && dy && !(walk(x + dx, y) && walk(x, y + dy))) continue;
      const v = u + dy * MW + dx, nd = d + c;
      if (nd < (dist.has(v) ? dist.get(v) : 1e9) - 1e-6) { dist.set(v, nd); par.set(v, u); const j = (nd * 2) | 0; (Q[j] = Q[j] || []).push(v); }
    }
  }
  let best = null;
  for (const u of new Set(C)) {
    const L = []; for (let i = u; i !== undefined && i !== s; i = par.get(i)) L.push(P(i % MW + 0.5, ((i / MW) | 0) + 0.5));
    if (!L.length) L.push(P(sx + 0.5, sy + 0.5));
    L.reverse();
    const path = []; let c = p;
    for (let i = 0; i < L.length;) { let j = L.length - 1; while (j > i && !bodyFits(c, L[j])) j--; path.push(L[j]); c = L[j]; i = j + 1; } // 拉直
    const b = fireBurn(p, path), q = path[path.length - 1], live = b.hp < p.hp + p.armor;
    const len = pathLen(p, path) + (enemySmokeAt(q.x, q.y, p.team) ? 2 : 0), sc = live ? len : 1000 + b.hp; // 怎么走都活不成：挑掉血最少的
    if (!best || sc < best.sc) best = { path, sc };
  }
  return best;
}
function fireLen(p, path) {
  let n = 0, c = p;
  for (const q of path) {
    const k = Math.max(1, Math.ceil(D(c, q) / 0.3)), l = D(c, q) / k;
    for (let i = 1; i <= k; i++) if (inMolly({ x: lerp(c.x, q.x, i / k), y: lerp(c.y, q.y, i / k), team: p.team })) n += l;
    c = q;
  }
  return n;
}
// 没烧着、路上最多擦一下火边的下包点里最近的（人多半就站在火边，一格以内的擦边掉不到 10 血）
function firePlant(br, c, left) {
  return plantList(br.site).filter(q => !inMolly({ x: q.x, y: q.y, team: c.team }) && (br.goal !== 'front' || q.half === 'f')).sort((a, b) => D(a, c) + spotExp(c.team, a) * 0.25 - D(b, c) - spotExp(c.team, b) * 0.25).slice(0, 14).map(q => ({ q, path: findPath(c, q) }))
    .filter(o => o.path && fireLen(c, o.path) < FIRE_CLIP && pathLen(c, o.path) / RULES.runSpeed < left).sort((a, b) => pathLen(c, a.path) - pathLen(c, b.path)).map(o => o.q)[0];
}
// v15.2 过不去的人在哪等：附近不在烟里、不挨着火、敌人看不到的掩体；能看着出口更好
function fireSpot(p, m) {
  const foes = contactsFor(p, 5), used = matesOf(p).filter(q => q.task && q.task.pos).map(q => q.task.pos);
  let best = null;
  for (const i of tilesNear(p, 7)) {
    const w = WALK[i];
    if (smokeCovers(w, p.team) || G.mollies.some(o => D(o, w) < o.r + 0.8) || coverScore(w.x | 0, w.y | 0) < 1) continue;
    if (used.some(u => D(u, w) < 1.3) || foes.some(e => losGrid(e.x, e.y, w.x, w.y))) continue;
    const sc = travelDist(p, w) - Math.min(coverScore(w.x | 0, w.y | 0), 3) * 0.5 - (losGrid(w.x, w.y, m.x, m.y) ? 1.5 : 0);
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  if (!best || travelDist(p, best) > 8) return null;
  const path = findPath(p, best);
  return path && (inMolly(p) || fireLen(p, path) === 0) ? best : null;
}
// 火灭了、或者血够踩过去了：接着做原来的事
function fireBack(br, team, p) {
  const o = p.task.fireBk;
  p.fireW = null; p.pathT = -9; p.mollyOut = null;
  if (o.kind === 'pickup') { if (G.spike.state === 'dropped') setTask(p, { ...o, pos: P(G.spike.x, G.spike.y) }); else p.task.fireBk = null; return; }
  p.task.fireBk = null;
  if (o.kind === 'plant') { if (isCarrier(p) && br.site && !plantTask(br, team, p)) carryWait(br, team, p); return; }
  setTask(p, { ...o, noCover: true });
  if (br.phase === 'exec' && !isCarrier(p)) { p.pushFrom = G.time; p.pushUntil = G.time + 7; } // 路上的烟直接穿过去
}
// 开打以后的人，和掉包后去捡包的人
function fireTick(br, team, ps) {
  const ex = br.exec, S = br.site && SITES[br.site], now = G.time;
  for (const p of ps) {
    const T = p.task, pick = !!T && (T.kind === 'pickup' || (T.fireBk && T.fireBk.kind === 'pickup'));
    const inF = inMolly(p), bk = T && T.fireBk, m0 = bk && T.fireM;
    const at = inF || m0 || (now - (p.waitSmokeT || -9) < 0.3 && (p.intent || '').includes('燃烧'));
    if (!at) { if (p.fireW && now - p.fireW.l > 1) p.fireW = null; continue; }
    if (m0 && !G.mollies.includes(m0)) { fireBack(br, team, p); continue; }
    if (fireGoing(p) || p.saving || stalled(p) || !T || !T.pos || !(pick || (ex && ex.order.some(o => o.id === p.id && o.sent)))) continue;
    const m = m0 || inF || G.mollies.slice().sort((a, b) => D(a, p) - D(b, p))[0];
    if (!m) continue;
    const w = p.fireW = p.fireW && p.fireW.m === m ? p.fireW : { m, t0: now };
    w.l = now;
    const mate = !!S && ps.some(q => q !== p && inRect(q, S.rect)), left = m.t1 - now;
    const watched = pick && dropThreats(team).some(t => t.known); // 对面架着包：不踩火去捡
    if (!pick && !mate && !m.goT) {
      if (left < 2) { if (!w.wait) { w.wait = true; G.v15.fiWait++; } continue; }
      if (now - w.t0 < FIRE_STOP) continue;
    }
    // v15.2 每次重新算：火越烧越短，要掉的血越来越少（踩到一半就灭了的只算到灭）
    const goal = bk ? bk.pos : T.pos, c = fireCost(p, goal);
    if (!isCarrier(p) && !watched && p.hp > 40 && p.hp + p.armor - c.hp >= FIRE_LEFT) { // 背包的人不为抢节奏踩火
      if (bk) fireBack(br, team, p);
      m.goT = now; G.v15.fiGo++;
      p.fireGo = now + c.t + 1; p.mollyOut = null; p.pathT = -9;
      if (!m.log) { m.log = true; log(`${p.name} 前面的火还要烧 ${Math.ceil(left)} 秒，${pick ? '附近没人看着包' : mate ? '队友已经在点里了' : '不能一直等'}，血够，直接踩过去`, 'call', team); sayOnce(team, p, pick ? '我踩火去捡' : '我踩火进', 'self', 'fire', 6); }
      continue;
    }
    if (bk || (isCarrier(p) && inF)) continue; // 已经退出来在等了；背包的人先退出来再想
    // 下包点或者路被烧着：不等它灭，换一个走得过去的点下
    const q = isCarrier(p) && T.kind === 'plant' ? firePlant(br, p, left) : null;
    if (q && plantTask(br, team, p, q)) { p.task.dry = true; p.fireClip = now + 1.5; p.fireW = null; p.mollyOut = null; p.pathT = -9; G.v15.fiMove++; noteMove(p); log(`${p.name} 去下包的路被火封住，还要烧 ${Math.ceil(left)} 秒 → 换个位置下`, 'call', team); sayOnce(team, p, '这里有火，我换个位置下', 'spike', 'fire', 6); continue; }
    if (!w.stay) { w.stay = true; G.v15.fiStay++; } // 血不够、背着包又没别的点：等它灭
    // v15.2 还要烧一阵：不站在火边，退到掩体后等，灭了马上接着走
    if (left > 2.5 && now - w.t0 >= FIRE_STOP && !w.back && !canSeeAnyEnemy(p)) {
      w.back = true;
      const h = fireSpot(p, m);
      if (h) { setTask(p, goTask(h, m, '火没灭，在掩体后等', 'run', { noCover: true, fireBk: T, fireM: m, drop: T.drop, clr: isCarrier(p) ? 'carry' : undefined })); G.v15.fiBack++; }
    }
  }
}

// ---- 坚决突烟：进点路线被守方的烟封住 ----
// 有疾冲或闪光的马上突；没有的话，在烟边最多停一下，凑两个人一起穿出去，不等烟散
const SMOKE_STOP = 1.5;
function smokePushTick(br, team, ps) {
  const ex = br.exec, S = SITES[br.site], now = G.time;
  const execs = ps.filter(p => ex.order.some(o => o.id === p.id && o.sent) && p.task && p.task.kind === 'go');
  for (const p of execs) {
    if (now - (p.waitSmokeT || -9) < 0.3 && p.intent === '等烟散') {
      const sm = G.smokes.filter(q => q.on && q.team !== team).sort((a, b) => D(a, p) - D(b, p))[0];
      if (sm) p.smW = p.smW && p.smW.sm === sm ? { ...p.smW, l: now } : { sm, t0: now, l: now };
    } else if (p.smW && now - p.smW.l > 1) p.smW = null;
  }
  const pushT = (lead, sm, L, first) => {
    ex.push = { sm, t0: now, lead: lead.id };
    const toS = ang(sm, S.center), beyond = P(sm.x + Math.cos(toS) * (sm.r + 2.5), sm.y + Math.sin(toS) * (sm.r + 2.5));
    const fl = ps.find(p => p.util.flash > 0 && D(p, sm) < 22 && !p.utilReq.length);
    if (fl) reqUtil(fl, 'flash', walkP(beyond.x, beyond.y) ? beyond : S.center, now);
    lead.pushFrom = now + (fl ? 0.5 : 0.1); lead.pushUntil = now + 7; lead.pathT = -9;
    let at = lead.pushFrom + (first ? 0.3 : 0);
    for (const p of L) if (p !== lead) { at += first ? rr(0.4, 0.8) : 0.3; p.pushFrom = at; p.pushUntil = at + 7; p.pushGo = false; }
  };
  if (!ex.push) {
    let sm = null;
    for (const p of execs) {
      if (!p.path || !p.path.length) continue;
      // 只有烟封在这个点的入口上（咽喉附近）、而且人已经顶到烟前才突
      const hit = G.smokes.find(q => q.on && q.team !== team && D(q, p) < q.r + 3 && ['main', 'link'].some(e => D(q, S.entries[e].choke) < 7) && p.path.slice(0, 8).some(n => D(n, q) < q.r * 0.95));
      if (hit) { sm = hit; break; }
    }
    const lead = ps.find(p => p.role === 'entry' && p.util.dash > 0) || ps.find(p => p.util.flash > 0) && [...execs].sort((a, b) => D(a, sm || a) - D(b, sm || b))[0];
    if (sm && lead && timeLeft() > 12) {
      G.rinfo.smokePush = (G.rinfo.smokePush || 0) + 1;
      pushT(lead, sm, execs.concat(ps.filter(q => !execs.includes(q))), true);
      log(`${zoneName(sm.x, sm.y)} 被烟封住 → 坚持执行：${lead.name} ${lead.util.dash > 0 ? '冲烟' : '突烟'}，其余人跟进`, 'call', team);
      return;
    }
  }
  // 停够了还没人突：烟边的人自己一起穿
  const W = execs.filter(p => p.smW && now - p.smW.l < 0.3 && !(now < (p.pushUntil || 0)) && !isCarrier(p) && !isHurt(p) && !stalled(p));
  for (const p of W) {
    const L = W.filter(q => q.smW.sm === p.smW.sm && D(q, p) < 8), t = now - Math.min(...L.map(q => q.smW.t0));
    if (t < SMOKE_STOP || (L.length < 2 && ps.length > 1 && t < SMOKE_STOP * 2)) continue;
    L.sort((a, b) => (b.util.dash > 0) - (a.util.dash > 0) || (b.role === 'entry') - (a.role === 'entry') || D(a, a.smW.sm) - D(b, b.smW.sm));
    pushT(L[0], p.smW.sm, L, false); G.v15.smGo++;
    log(`${zoneName(p.smW.sm.x, p.smW.sm.y)} 的烟还没散，不等了，${L.map(q => q.name).join('、')} ${L.length > 1 ? '一起' : ''}穿烟进点`, 'call', team);
    break;
  }
  // v15.2 背包的人去下包、点里没有队友：也不一直停在烟边。只剩他自己停 1.5 秒，还有队友就多等一会儿
  const c = ps.find(p => isCarrier(p));
  if (c && c.task && c.task.kind === 'plant' && now - (c.waitSmokeT || -9) < 0.3 && c.intent === '等烟散' && !(now < (c.pushUntil || 0)) && !stalled(c)) {
    if (!c.smW || now - c.smW.l > 1) c.smW = { t0: now };
    c.smW.l = now;
    if (now - c.smW.t0 >= SMOKE_STOP * (ps.length > 1 ? 2 : 1)) {
      const at = c.util.flash > 0 && !c.utilReq.length && siteFlash(c, br.site, flashFoes(c, S.center));
      if (at && !utilClash(c, { type: 'flash', at })) reqUtil(c, 'flash', at, now);
      c.pushFrom = now + (at && c.utilReq.length ? 0.5 : 0.1); c.pushUntil = now + 7; c.pushGo = false; c.pathT = -9; c.smW = null; G.v15.smCar++;
      log(`${c.name} ${ps.length > 1 ? '等不到烟散' : '只剩自己，等烟散只会等来回防'} → 带包穿烟去下`, 'call', team);
      sayOnce(team, c, '不等了，我穿烟下包', 'self', 'smcar', 6);
    }
  }
  const P0 = ex.push;
  for (const p of ps) if (p.pushFrom && now >= p.pushFrom && !p.pushGo) { p.pushGo = true; p.pathT = -9; }
  if (!P0) return;
  const lead = byId(P0.lead);
  if (lead.alive && !P0.dashed && lead.util.dash > 0 && now >= lead.pushFrom && D(lead, P0.sm) < P0.sm.r + 1.6) { P0.dashed = true; reqUtil(lead, 'dash', null, now); }
}
// 点已经清完、队友在里面：背包的人去下包不等烟
const carryThru = p => isCarrier(p) && p.task && p.task.kind === 'plant' && G.brains[p.team].phase === 'exec' && alive(p.team).some(q => q !== p && inRect(q, SITES[G.brains[p.team].site].rect));

// ---- 守方：点里还有自己人守着，去补点的人不在烟里、烟边停 ----
// 点还在不在自己手里（p 眼里）：有队友在前半站着，或者点里有队友正在交火；点里听到看到的敌人不比"队友加上我"多
// 队友交火、敌人人数都用处理过的报点（siteEvidence），不直接读
function siteHeld(team, p, site) {
  const S = SITES[site], M = matesOf(p).filter(q => inRect(q, S.rect) && !enemySmokeAt(q.x, q.y, team) && !q.saving);
  if (!M.length) return null;
  const I = infoOf(team, p), ev = siteEvidence(I, site), front = M.find(q => halfAt(q.x, q.y) === 'f');
  // 只数已经进到点里的敌人：还在入口外面的不算，点还没丢
  const z = ZONES.findIndex(o => o.k === S.zone), seen = I.ids.filter(c => c.z === z && byId(c.id).alive && G.time - c.t < BOARD_SEEN_AGE).length;
  const n = I.reps.reduce((m, o) => o.z === z && claimFresh(o) ? Math.max(m, o.n) : m, seen);
  if ((!front && !ev.fight) || n > M.length + 1) return null;
  return { m: ev.fight ? M.find(canSeeAnyEnemy) || M[0] : front, fight: ev.fight > 0, M };
}
const goingIn = p => !!p.goIn && G.time >= p.goIn.at && G.time < p.goIn.until;
// 出烟以后站哪：优先和队友拉出交叉；拉不出就站离队友近的架位
function inSpot(p, site, s, M) {
  const S = SITES[site], H = HOLDS[site], used = matesOf(p).filter(q => q.task && q.task.pos).map(q => q.task.pos);
  const L = [...H.main, ...H.link, ...H.both.deep].filter(h => inRect(h, S.rect) && !smokeCovers(h, p.team) && !inMolly({ x: h.x, y: h.y, team: p.team }) && used.every(u => D(u, h) > 1.5)).map(h => ({ h, d: travelDist(p, h) })).filter(o => o.d < 16).sort((a, b) => a.d - b.d);
  for (const m of M) {
    const a0 = ang(s, m), o = L.find(({ h }) => losGrid(h.x, h.y, s.x, s.y) && D(h, m) >= 4 && Math.abs(adiff(a0, ang(s, h))) >= 1.05);
    if (o) return { h: o.h, cross: m };
  }
  const o = L.sort((a, b) => a.d + D(a.h, M[0]) - b.d - D(b.h, M[0]))[0];
  return o ? { h: o.h, cross: null } : null;
}
// v15.2 决定了要挪，2 秒后看他挪了没有（只统计）
function noteMove(p) { G.v15.mvN++; p.mvW = { x: p.x, y: p.y, t: G.time }; }
function moveCheck() {
  for (const p of G.players) {
    const w = p.mvW;
    if (!w || (p.alive && G.time - w.t < 2)) continue;
    p.mvW = null;
    if (p.alive && !p.planting && G.time - w.t < 3 && !canSeeAnyEnemy(p) && D(p, w) < 1) G.v15.mvNo++;
  }
}
function goInTick(br, team, ps) {
  const now = G.time, go = [];
  moveCheck();
  for (const p of ps) {
    const s = enemySmokeAt(p.x, p.y, team), g = p.goIn;
    if (g) {
      const S = SITES[g.site];
      if (G.spike.state === 'planted' || p.saving || now > g.until) { p.goIn = null; continue; }
      if (s) g.ent = true;
      if (g.out) { if (!s) p.goIn = null; continue; } // v15.2 只是从烟里挪出来
      if (!s && inRect(p, S.rect)) { if (!g.was) G.v15.dfIn++; p.goIn = null; continue; }
      // 还没进烟，点里的人就全倒了：取消，等人齐再说。已经在烟里就走到底
      if (!g.ent && !matesOf(p).some(q => inRect(q, S.rect))) {
        p.goIn = null; p.goInX = now; G.v15.dfCut++;
        callTask(p, goTask(retakeSpot(p, g.site), S.center, `点里没人了，先不进 ${g.site}`, 'run'));
        log(`${p.name} 还没进烟，${g.site} 点里的队友已经倒了 → 先不进，等人齐`, 'call', team);
      }
      continue;
    }
    const wait = now - (p.waitSmokeT || -9) < 0.3 && p.intent === '等烟散';
    if (!s && !wait) { p.goInT = null; continue; }
    if (G.spike.state === 'planted' || p.saving || p.hunting || canSeeAnyEnemy(p) || now < (p.blindUntil || 0) || now - (p.goInX || -99) < 4) continue;
    if (p.goInT == null) p.goInT = now;
    if (now - p.goInT < 0.4) continue;
    // 他要去的是哪个点：手上的任务在哪个点里，没有就看他负责哪个点
    const t = p.task && p.task.pos, a = br.area && br.area[p.id];
    const site = ['A', 'B'].find(k => t && inRect(t, SITES[k].rect)) || (a === 'A' || a === 'B' ? a : null);
    const h = site && siteHeld(team, p, site);
    if (!h || isHurt(p) || (stalled(p) && !h.fight)) continue;
    const sm = s || G.smokes.filter(q => q.on && q.team !== team).sort((x, y) => D(x, p) - D(y, p))[0];
    if (sm) go.push({ p, site, h, sm });
  }
  if (!go.length) return;
  br.goInR = G.round;
  const o0 = go[0];
  // 手里有闪光、照得到人：先闪再出
  const f = go.find(o => o.p.util.flash > 0 && !o.p.utilReq.length), at = f && siteFlash(f.p, f.site, flashFoes(f.p, SITES[f.site].center));
  if (at && !utilClash(f.p, { type: 'flash', at })) reqUtil(f.p, 'flash', at, now);
  const fl = !!(at && f.p.utilReq.length);
  for (const { p, site, h, sm } of go) {
    const was = inRect(p, SITES[site].rect); // 原本就在点里，只是被烟罩住
    p.goIn = { site, was, at: now + (was ? 0 : fl ? 0.5 : 0), until: now + 7 }; p.goInT = null; p.smkDec = sm; p.pathT = -9; p.stall = null; G.v15[was ? 'dfOut' : 'dfGo']++; noteMove(p);
    p.laneT = now + 8;
    // 手上的位置就在点里、又不在烟里：照原来的走；不然换一个
    const t = p.task && p.task.pos;
    p.waitGrp = 0;
    if (t && inRect(t, SITES[site].rect) && !smokeCovers(t, team)) continue;
    const q = inSpot(p, site, sm, h.M);
    if (q) setTask(p, goTask(q.h, P(sm.x, sm.y), q.cross ? `出烟进点，和 ${q.cross.name} 交叉架烟口` : `出烟进点，靠近 ${h.m.name}`, 'run', { noCover: true }));
    else setTask(p, goTask(SITES[site].center, P(sm.x, sm.y), '出烟进点', 'run'));
  }
  for (const site of ['A', 'B']) {
    const L = go.filter(o => o.site === site), nm = X => X.map(o => o.p.name).join('、');
    if (!L.length) continue;
    const h = L[0].h, I = L.filter(o => o.p.goIn.was), O = L.filter(o => !o.p.goIn.was);
    if (O.length) log(`${h.m.name} 还在 ${site} 点${h.fight ? '里打着' : '前面守着'} → ${nm(O)} 不等烟散，直接穿烟进点帮忙`, 'call', team);
    if (I.length) log(`${nm(I)} 在 ${site} 点里被烟罩住，${h.m.name} 还在${h.fight ? '打' : '前面守着'} → 挪到烟外架住`, 'call', team);
    sayOnce(team, (O[0] || I[0]).p, O.length ? '我出烟进点' : '我在烟里，挪出来架', 'self', 'goin', 6);
  }
}
