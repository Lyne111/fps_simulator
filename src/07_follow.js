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
  const br = G.brains[p.team], S = SITES[br.site], c = contactsFor(p, 1.5).filter(f => f.src !== 'heard' && D(f, S.center) < 14 && losGrid(p.x, p.y, f.x, f.y)).sort((a, b) => D(a, p) - D(b, p))[0];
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
  const n = contactsFor(m, 2).filter(c => c.id !== k.id && c.src !== 'heard' && losGrid(q.x, q.y, c.x, c.y)).length;
  if (n) return { act: 'hold', why: `拉出去要同时对 ${n + 1} 个人，先架住 ${k.name} 的出口` };
  return { act: 'swing', why: `跟上 ${victim.name}，拉出补枪 → ${k.name}` };
}

// ---- 开打以后遇到火：踩过去，或者等它灭，很快定下来 ----
// （试过血不够的人改走另一个入口：两张图上都要多走 7 秒以上，比等火灭还慢，没有用）
const FIRE_LEFT = 50;      // 踩过去以后，血加甲至少还剩这么多
const FIRE_STOP = 1.5;     // 点里还没有队友时，在火边最多停这么久
const fireGoing = p => G.time < (p.fireGo || 0);
const pushing = p => following(p) || fireGoing(p); // 正在往里冲：不停下来备战、不分段、不静步
// 直着走过去要掉多少血
function fireCost(p, pos) {
  const t = NAV_TEAM; NAV_FIRE = false; NAV_TEAM = -1;
  const path = findPath(p, pos) || [];
  NAV_FIRE = true; NAV_TEAM = t;
  return fireLen(p, path) / RULES.runSpeed * UTIL.molly.dps;
}
function fireLen(p, path) {
  let n = 0, c = p;
  for (const q of path) {
    const k = Math.max(1, Math.ceil(D(c, q) / 0.3)), l = D(c, q) / k;
    for (let i = 1; i <= k; i++) if (inEnemyMolly({ x: lerp(c.x, q.x, i / k), y: lerp(c.y, q.y, i / k), team: p.team })) n += l;
    c = q;
  }
  return n;
}
// 没烧着、又走得过去（最多擦一下火边）的下包点里最近的
function firePlant(br, c, left) {
  return plantList(br.site).filter(q => !inEnemyMolly({ x: q.x, y: q.y, team: c.team }) && (br.goal !== 'front' || q.half === 'f')).map(q => ({ q, path: findPath(c, q) }))
    .filter(o => o.path && fireLen(c, o.path) < 1.2 && pathLen(c, o.path) / RULES.runSpeed < left).sort((a, b) => pathLen(c, a.path) - pathLen(c, b.path)).map(o => o.q)[0];
}
function fireTick(br, team, ps) {
  const ex = br.exec, S = SITES[br.site], now = G.time, go = [];
  for (const p of ps) {
    const inF = inEnemyMolly(p), at = inF || (now - (p.waitSmokeT || -9) < 0.3 && (p.intent || '').includes('燃烧'));
    if (!at) { if (p.fireW && now - p.fireW.l > 1) p.fireW = null; continue; }
    if (fireGoing(p) || p.saving || stalled(p) || !p.task || !p.task.pos || !ex.order.some(o => o.id === p.id && o.sent)) continue;
    const m = inF || G.mollies.filter(q => q.team !== team).sort((a, b) => D(a, p) - D(b, p))[0];
    if (!m) continue;
    const w = p.fireW = p.fireW && p.fireW.m === m ? p.fireW : { m, t0: now, dec: null };
    w.l = now;
    if (w.dec) continue;
    const mate = ps.some(q => q !== p && inRect(q, S.rect)), left = m.t1 - now;
    if (!mate && !m.goT && left < 2) { w.dec = 'wait'; G.v15.fiWait++; continue; }
    if (!mate && !m.goT && now - w.t0 < FIRE_STOP) continue;
    const c = Math.min(fireCost(p, p.task.pos), left * UTIL.molly.dps); // 踩到一半就灭了的只算到灭
    if (!isCarrier(p) && p.hp > 40 && p.hp + p.armor - c >= FIRE_LEFT) { // 背包的人不为抢节奏踩火
      w.dec = 'go'; m.goT = now; G.v15.fiGo++; go.push(p);
      p.fireGo = now + c / UTIL.molly.dps + 1; p.mollyOut = null; p.pathT = -9;
      if (!m.log) { m.log = true; log(`${p.name} 前面的火还要烧 ${Math.ceil(left)} 秒，${mate ? '队友已经在点里了' : '不能一直等'}，血够，直接踩过去`, 'call', team); sayOnce(team, p, '我踩火进', 'self', 'fire', 6); }
      continue;
    }
    if (isCarrier(p) && inF) continue; // 先退出来再想
    // 下包点被烧着：不等它灭，换一个没烧着的点下
    const q = isCarrier(p) && p.task.kind === 'plant' && inEnemyMolly({ ...p.task.pos, team }) ? firePlant(br, p, left) : null;
    if (q && plantTask(br, team, p, q)) { p.fireW = null; p.mollyOut = null; p.pathT = -9; G.v15.fiMove++; log(`${p.name} 的下包点被火封住，还要烧 ${Math.ceil(left)} 秒 → 换个位置下`, 'call', team); sayOnce(team, p, '这里有火，我换个位置下', 'spike', 'fire', 6); continue; }
    w.dec = 'stay'; G.v15.fiStay++; // 血不够、背着包又没别的点：等它灭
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
  const P0 = ex.push;
  if (!P0) return;
  for (const p of ps) if (p.pushFrom && now >= p.pushFrom && !p.pushGo) { p.pushGo = true; p.pathT = -9; }
  const lead = byId(P0.lead);
  if (lead.alive && !P0.dashed && lead.util.dash > 0 && now >= lead.pushFrom && D(lead, P0.sm) < P0.sm.r + 1.6) { P0.dashed = true; reqUtil(lead, 'dash', null, now); }
}
// 点已经清完、队友在里面：背包的人去下包不等烟
const carryThru = p => isCarrier(p) && p.task && p.task.kind === 'plant' && G.brains[p.team].phase === 'exec' && alive(p.team).some(q => q !== p && inRect(q, SITES[G.brains[p.team].site].rect));
