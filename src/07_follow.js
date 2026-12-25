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
