// ======================= v14.2 保命优先于图权 =======================
// 下包前一个人看着一片区域（守方中路、攻方控图位），察觉两人以上过来，选一个：
//   放掉：趁没被看到先走，守方退到还能看住小道的位置，攻方往队友那边靠；
//   贪一枪再走：打一个短连发就撤；
//   硬刚：有人能补、对方被闪、或者已经退不掉。纪律差的人会高估自己。
// 指挥已经下了命令的（一起架、拖时间）听命令。
const GIVE_GAP = 10;
function giveFoes(p) { return contactsFor(p, 3).filter(c => D(c, p) < 20 && travelDist(c, p) < 24); }
function giveSpot(br, p, foes) {
  if (p.team === G.atk) { // 往最近的队友那边退，走到他们看不见、又隔开一段的地方就停
    const m = matesOf(p).filter(q => foes.every(f => D(q, f) > 8)).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
    const path = m && findPath(p, m);
    if (!path) return null;
    const h = path.find(q => D(q, p) > 5 && foes.every(f => D(q, f) > 12 && !losGrid(q.x, q.y, f.x, f.y))) || (D(m, p) > 3 ? P(m.x, m.y) : null);
    return h && pathHidden(p, h, foes) ? { h: P(h.x, h.y) } : null;
  }
  const n = s => alive(p.team).filter(q => br.area[q.id] === s).length;
  let best = null;
  for (const s of ['A', 'B']) {
    const L = [...HOLDS[s].link.filter(h => h.tier === 'back'), ...HOLDS[s].cross].filter(h => freeSpot(p, h) && foes.every(f => D(f, h) > 8 && !losGrid(f.x, f.y, h.x, h.y)));
    for (const h of L.sort((a, b) => travelDist(p, a) - travelDist(p, b)).slice(0, 4)) {
      const c = travelDist(p, h) + n(s) * 6; // 差不多远就去人少的点
      if (travelDist(p, h) < 24 && (!best || c < best.c) && pathHidden(p, h, foes)) best = { h, s, c };
    }
  }
  return best;
}
const giveName = p => p.team === G.atk ? CTRL_SPOTS[p.ctrlZone] ? CTRL_SPOTS[p.ctrlZone].name : '这边' : '中路';
function giveGo(br, p, foes, why) {
  const g = giveSpot(br, p, foes);
  if (!g) return false;
  const nm = giveName(p), pos = P(p.x, p.y);
  p.give = { r: G.round, t: G.time, k: 'gone' }; p.order = null;
  if (p.team === G.atk) { p.ctrlZone = null; setTask(p, goTask(g.h, pos, `放掉 ${nm}，靠近队友`, 'run')); }
  else {
    // 走之前有烟就封一下
    if (p.util.smoke && foes.some(f => D(f, p) < 16)) reqUtil(p, 'smoke', MID.choke, G.time);
    moveArea(br, p, g.s, 3);
    setTask(p, goTask(g.h, g.h.aim || SITES[g.s].entries.link.choke, `放掉中路，退看 ${SITES[g.s].entries.link.name}`, 'run', { ent: 'link', hold: true }));
    p.laneT = G.time;
  }
  G.v14.giveUp++;
  say(p.team, p, `${nm}放了，我先退`, 'self');
  log(`${p.name} ${why} → 放掉${nm}先保命${g.s ? `，退去看 ${SITES[g.s].entries.link.name}` : '，靠近队友'}`, 'call', p.team);
  return true;
}
function giveTick(team) {
  const br = G.brains[team];
  if (G.phase !== 'live' || G.spike.state === 'planted' || !br || br.saving || br.retake || G.t < 5) return;
  if (team === G.atk && br.phase !== 'control') return;
  for (const p of alive(team)) {
    const t = p.task;
    if (!t || t.kind !== 'go' || t.cmd || t.drop || t.num || t.fwdUntil || t.ct || p.saving || p.hunting || stalled(p) || G.time < p.blindUntil) continue;
    const g = p.give && p.give.r === G.round ? p.give : null;
    if (g && g.k === 'tap') {
      // 打完一个短连发、或者等太久他们没出来：走
      const shot = (p.shotN || 0) - g.n0 >= (TAP_SHOTS[WEAPONS[p.weapon].type] || 3);
      if ((shot || G.time > g.until) && !canSeeAnyEnemy(p) && !giveGo(br, p, giveFoes(p), shot ? '贪了一枪' : '没等到人露头')) p.give = { r: G.round, t: G.time, k: 'hold' };
      continue;
    }
    if (g && G.time - g.t < GIVE_GAP) continue;
    if (team === G.atk ? !p.ctrlZone || D(p, t.pos) > 3 : br.area[p.id] !== 'mid') continue;
    const foes = giveFoes(p);
    if (foes.length < 2 || canSeeAnyEnemy(p) || G.time - p.lastShotT < 0.5) continue;
    const nm = giveName(p), hurt = isHurt(p), near = foes.slice().sort((a, b) => D(a, p) - D(b, p))[0];
    const say2 = (k, why) => { p.give = { r: G.round, t: G.time, k, n0: p.shotN || 0, until: G.time + 4 }; G.v14[k === 'tap' ? 'giveTap' : 'giveHold']++; log(`${p.name} 知道 ${foes.length} 人往${nm}来：${why} → ${k === 'tap' ? '打一枪就走' : '留下来打'}`, 'call', team); };
    const mate = !hurt && matesOf(p).filter(q => !q.saving && G.time >= q.blindUntil && D(q, p) < 16 && tradeAngle(q, near) <= 2.5).length;
    if (mate && mate + 1 >= foes.length) { say2('hold', '队友能补'); continue; }
    if (!hurt && foes.every(f => byId(f.id).blindUntil > G.time + 0.5)) { say2('hold', '他们都被闪了'); continue; }
    if (rng() < (1 - discOf(p) / 100) * 0.25) { G.v14.greed++; say2('hold', '觉得自己守得住'); continue; }
    if (!giveSpot(br, p, foes)) { say2('hold', '退不掉了'); continue; }
    // 贪一枪：只来两个、枪好、血多、胆子大
    const nerve = p.st.aggr / 100 + (p.hp >= 80 ? 0.1 : -0.3) + (['rifle', 'sniper'].includes(WEAPONS[p.weapon].type) ? 0.1 : -0.2) + (p.util.flash || p.util.smoke ? 0.1 : 0);
    if (!hurt && foes.length === 2 && nerve > 0.95 && tuckSpot(p, foes)) { say2('tap', '手里有枪有血'); continue; }
    giveGo(br, p, foes, `知道至少 ${foes.length} 人过来，没人能补`);
  }
}
