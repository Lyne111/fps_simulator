// ======================= v14.1 peek：只在掩体边挪一小步 =======================
// peek 位是一对点：藏身点（贴掩体，平时基本不露）和探头点（横移 ≤ 1.2 格就能看到一大片）。
// 停稳 → 横移出去 → 看一眼 → 横移回来，全程约 1 秒，不走上大路。看到人就报点缩回，不硬打。
// 攻方控图时平时藏着听脚步，隔几秒露一下；守方平时照常架枪，那一路好一阵没消息才去旁边的藏身点看一眼。
const PEEK_BURN = 12; // 被看到以后，同一处这么久不再 peek：对方会架着
const peekBurned = (p, s) => (p.pkBurn || []).some(b => G.time < b.until && D(b, s) < 2.5);
function burnPeek(p, s) {
  // 纪律差的人可能没等够就又露一次（判断失误）
  const t = rng() < (1 - discOf(p) / 100) * 0.4 ? 5 : PEEK_BURN;
  p.pkBurn = (p.pkBurn || []).filter(b => G.time < b.until); p.pkBurn.push({ x: s.x, y: s.y, until: G.time + t });
  G.v14.pkBurn++;
}
// 已经知道有人看得到探头点：别往枪口上露；附近有动静也不露
const peekSafe = (p, s) => !contactsFor(p, 4).some(c => D(c, p) < 8 || (D(c, s.to) < 30 && losGrid(c.x, c.y, s.to.x, s.to.y)));
function peekFree(p, t) {
  return G.phase === 'live' && G.spike.state !== 'planted' && t && t.kind === 'go' && !t.cmd && !t.drop && !t.num && !t.entry && !t.fwdUntil && !t.fwdBuddy && !t.supp && !p.order && !p.ready && !p.reloadUntil
    && !(isHurt(p) && alive(p.team).length > 1) && WEAPONS[p.weapon].type !== 'sniper' && !p.utilReq.some(u => u.time < G.time + 2) && postureFree(p) && !stalled(p);
}
function startPeek(p, s, name, def) {
  p.jig = { s, name, def, st: 'go', n: rng() < 0.5 ? 2 : 1, t0: G.time, t: G.time, seen: false, info: false };
  if (def) G.v14.peekD++; else { G.v14.peekA++; G.rinfo.jig++; }
}
function peekStart(p, t) {
  const now = G.time, atk = p.team === G.atk, slow = lerp(1.3, 0.8, p.st.sense / 100);
  if (!p.nextJig) { p.nextJig = now + (atk ? rr(1.5, 4) : rr(8, 18)); return; }
  if (now < p.nextJig || D(p, t.pos) > 0.5 || p.speed > 0.1 || !peekFree(p, t)) return;
  p.nextJig = now + 1;
  if (atk) {
    const s = t.peek;
    if (!s) return;
    if (peekBurned(p, s)) { // 这里被看到过：路上安全就换一个 peek 位，没有就先藏着
      const foes = contactsFor(p, 5);
      const o = PEEKS[t.lane].find(q => D(q, s) > 2.5 && !peekBurned(p, q) && travelDist(p, q) < 9 && alive(p.team).every(m => m === p || !m.task || !m.task.pos || D(m.task.pos, q) > 2) && pathHidden(p, q, foes));
      if (o) { G.v14.pkMove++; setTask(p, goTask(o, o.aim, `换个 peek 位 ${CTRL_SPOTS[t.lane].name}`, 'walk', { jiggle: true, lane: t.lane, peek: o, quiet: true })); }
      return;
    }
    if (!peekSafe(p, s)) return;
    p.nextJig = now + rr(5, 9) * slow;
    startPeek(p, s, CTRL_SPOTS[t.lane].name, false);
    return;
  }
  const br = G.brains[p.team], a = br.area && br.area[p.id];
  if (!a || !(t.hold || t.mid) || t.hurt || t.cross || (a !== 'mid' && siteBusy(br, a)) || (br.push && !br.push.done)) return;
  const h = taskHold(p, a);
  if (h && h.tier === 'front') return; // 前点不为 peek 离开位置
  if (alive(p.team).some(q => q !== p && q.jig && br.area[q.id] === a)) return; // 一个点同时最多一个人去看
  const e = a === 'mid' ? null : entOf(t, a), foes = contactsFor(p, 6);
  const ents = a === 'mid' ? ['mid'] : t.watchE ? [t.watchE === 'main' ? 'link' : 'main', t.watchE] : e === 'link' ? ['link', 'main'] : ['main', 'link'];
  for (const k of ents) {
    const ck = k === 'mid' ? MID.choke : SITES[a].entries[k].choke;
    if (foes.some(c => D(c, ck) < 14)) continue; // 这一路有消息，不用看
    const s = PEEKS[a + '/' + k].filter(s => D(p, s) <= 3.2 && travelDist(p, s) <= 4.2 && !peekBurned(p, s)).sort((x, y) => D(p, x) - D(p, y)).find(s => peekSafe(p, s) && pathHidden(p, s, foes));
    if (!s) continue;
    p.nextJig = now + rr(14, 22) * slow;
    startPeek(p, s, k === 'mid' ? '中路' : SITES[a].entries[k].name, true);
    return;
  }
}
// 每帧推进动作；返回要走去哪、走还是跑
function peekStep(p) {
  const J = p.jig, s = J.s, now = G.time, to = st => { J.st = st; J.t = now; };
  if (!J.info && contactsFor(p, now - J.t0).some(c => D(c, s.to) < 22)) { J.info = true; if (!J.def) G.rinfo.jigInfo++; }
  if ((J.st === 'go' || J.st === 'wait') && (p.ready || !peekSafe(p, s) || now - J.t > 4)) { p.jig = null; return null; } // 有人要来了：不露，直接备战
  if (J.st === 'go') { if (D(p, s) < 0.15) { to('wait'); J.w = rr(0.3, 0.7); } else { p.intent = `去掩体边看一眼 ${J.name}`; return { pos: s, mode: 'walk' }; } }
  if (J.st === 'wait' && now - J.t > J.w) to('out');
  if (J.st === 'out') { if (D(p, s.to) < 0.15 || now - J.t > 0.7) { to('look'); J.w = rr(0.05, 0.15); } else { p.jiggle = { until: now + 0.1 }; p.intent = `掩体边 peek · ${J.name}`; return { pos: s.to, mode: 'run' }; } }
  if (J.st === 'look' && now - J.t > J.w) to('in');
  if (J.st === 'in') {
    if (D(p, s) > 0.15 && now - J.t < 1.5) { p.jiggle = { until: now + 0.1 }; p.intent = `掩体边 peek · ${J.name}`; return { pos: s, mode: 'run' }; }
    if (--J.n > 0 && !J.seen && !J.info && !J.burn) { to('wait'); J.w = rr(0.3, 1.1); } else { p.jig = null; p.jiggle = null; return null; }
  }
  if (J.st === 'look') p.jiggle = { until: now + 0.1 };
  p.intent = `掩体边 peek · ${J.name}`;
  return null;
}
// 看到人时能不能缩回藏身点；还在过去的路上就撞见人，藏身点躲得住才往那边躲，否则按正常对枪处理
function peekHides(p, e) {
  if (D(p, e) > 5 && (p.jig.st !== 'go' || p.jig.dive || !losGrid(p.jig.s.x, p.jig.s.y, e.x, e.y))) return true;
  p.jig = null; return false;
}
// peek 时看到人：报点，缩回
function peekSeen(p, e) {
  const J = p.jig, sp = e.spot[p.id];
  if (J.st === 'go') { // 路上撞见的：先躲进去，不算 peek
    J.dive = true; J.n = 1; p.intent = '撞见人，先躲到掩体后';
    if (D(p, J.s) <= 0.15) { p.jig = null; return null; }
    return J.s;
  }
  if (!J.seen) {
    J.seen = true; G.v14.peekSee++;
    if (!J.info) { J.info = true; if (!J.def) G.rinfo.jigInfo++; }
    log(`${p.name} 在掩体边 peek，看到 ${e.name}（${zoneName(e.x, e.y)}），缩回来`, 'call', p.team);
  }
  if (!J.burn && ((sp && sp.vis) || G.time - p.lastHitT < 0.3)) { J.burn = true; burnPeek(p, J.s); }
  if (J.st !== 'in') { J.st = 'in'; J.t = G.time; }
  p.jiggle = { until: G.time + 0.1 };
  p.intent = 'peek 看到人，缩回';
  if (D(p, J.s) <= 0.15) { p.jig = null; return null; }
  return J.s;
}
