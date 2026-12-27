// ======================= v14.0 人数劣势怎么扳回来（下包前，双方都用） =======================
// 少人的一方不等着被一个个吃掉，按顺序想办法，同时只做一件，做了就坚持 10 秒：
//   1 拉回人数：有落单的敌人 → 两个人一起去抓，一个拉、一个补；
//   2 扳回图权：没有落单的 → 去估计没人的那一路拿位置和信息，必须有人能补；
//   3 都不行：守方退后点等信息（tierTick），攻方抱团，不分散。
// 只用本队已经处理完的情报。
const NUM_KEEP = 10;
const numFree = p => postureFree(p) && !stalled(p) && !p.order && !p.jig && p.task && p.task.kind === 'go' && !p.task.cmd && !p.task.num;
// 落单的人：4 秒内的消息，而且大致知道其他人在别处
function loneFoes(team) {
  const all = contactsOf(team, 10);
  return contactsOf(team, 4).filter(c => byId(c.id) && byId(c.id).alive && isLone(all, c, team, 1 / 3));
}
function numEnd(br, team, why) {
  const n = br.num;
  if (!n) return;
  for (const { id, back } of n.who || []) {
    const p = byId(id);
    if (!p.alive || !p.task || p.task.num !== n.t) continue; // 已经被别的决定调走
    p.pairUntil = 0;
    setTask(p, goTask(back.pos, back.aim, '回到原位', 'auto', { ent: back.ent, hold: back.hold, mid: back.mid, lane: back.lane, jiggle: back.jiggle, peek: back.peek, watchE: back.watchE }));
  }
  if (why && n.k === 'hunt') log(`指挥 ${byId(G.igl[team]).name}：${why}，不抓了，回原位`, 'call', team);
  br.num = null;
}
function numHunt(br, team, ps) {
  const foes = contactsOf(team, 5), hid = p => foes.every(f => !losGrid(p.x, p.y, f.x, f.y)); // 正在枪线上的人先别动
  let best = null;
  for (const c of loneFoes(team)) {
    const free = ps.filter(p => numFree(p) && hid(p) && G.spike.carrier !== p.id).map(p => ({ p, d: travelDist(p, c) })).filter(o => o.d < 20).sort((a, b) => isHurt(a.p) - isHurt(b.p) || a.d - b.d);
    if (free.length < 2 || isHurt(free[0].p) || isHurt(free[1].p) || Math.abs(free[1].d - free[0].d) > 6) continue; // 两个人差不多同时到得了才去
    const s = free[0].d + free[1].d;
    if (!best || s < best.s) best = { c, a: free[0].p, b: free[1].p, s };
  }
  if (!best) return false;
  const { c, a, b } = best, zn = zoneName(c.x, c.y), t = G.time;
  br.num = { k: 'hunt', t, until: t + NUM_KEEP, id: c.id, at: P(c.x, c.y), who: [a, b].map(p => ({ id: p.id, back: { ...p.task } })) };
  const x = { num: t, noCover: true, quiet: true, quietR: 10 };
  setTask(a, goTask(c, c, `抓落单 · 先拉 ${zn}`, 'auto', x));
  setTask(b, goTask(c, c, `抓落单 · 跟着补枪 ${zn}`, 'auto', x));
  a.pairUntil = b.pairUntil = t + NUM_KEEP;
  G.v14.hunt++;
  voiceCall(team, `${zn}就一个，${vNames(team, [a, b])}一起去抓`);
  log(`指挥 ${byId(G.igl[team]).name}：人数 ${ps.length}v${alive(1 - team).length} 落后，${zn} 有人落单 → ${a.name} 拉、${b.name} 补，先把人数打回来`, 'call', team);
  return true;
}
function numMap(br, team, ps) {
  const nm = `指挥 ${byId(G.igl[team]).name}：人数 ${ps.length}v${alive(1 - team).length} 落后，没有落单的`;
  if (team === G.atk) {
    if (br.phase !== 'control') return false;
    let best = null;
    for (const k of ['Amain', 'Bmain', 'mid']) {
      const deep = CTRL_SPOTS[k].deep[0], h = heatSum(team, [k]);
      const p = deep && ps.filter(p => p.ctrlZone === k && numFree(p) && !isHurt(p) && D(p, p.task.pos) < 4)[0];
      if (!p || h > 0.6 || (best && best.h <= h)) continue;
      const bd = fwdBuddySpot(ps.filter(numFree).concat(p), p, deep);
      if (bd) best = { k, h, bd, deep };
    }
    if (!best) return false;
    takeSpace(br, team, ps, best.k);
    setTask(best.bd.q, goTask(best.bd.spot, best.deep, `跟着补枪 ${CTRL_SPOTS[best.k].name}`, 'walk', { noCover: true }));
    br.num = { k: 'map', t: G.time, until: G.time + NUM_KEEP };
    G.v14.map++;
    log(`${nm} → 去估计没人的 ${CTRL_SPOTS[best.k].name} 拿图权，${best.bd.q.name} 跟着补`, 'call', team);
    return true;
  }
  if (br.fwd && br.fwd.state !== 'done' && br.fwd.state !== 'wait') return false;
  let best = null;
  for (const p of ps) {
    const a = br.area[p.id];
    if (!a || (a === 'mid' && MID_UP) || siteBusy(br, a) || !numFree(p) || isHurt(p) || D(p, p.task.pos) > 2) continue;
    const F = a === 'mid' ? MID.forward : SITES[a].forward, h = heatSum(team, [a === 'mid' ? 'mid' : a + 'main']);
    if (h > 0.6 || contactsOf(team, 8).some(c => D(c, F.pos) < 14)) continue;
    if (!ps.some(q => q !== p && D(q, F.pos) < 18 && tradeAngle(q, F.pos) <= 2.5) && !fwdBuddySpot(ps, p, F.pos)) continue;
    if (!best || h < best.h) best = { p, a, h };
  }
  if (!best) return false;
  br.fwd = { id: best.p.id, lane: best.a, at: 0, state: 'wait', num: true };
  br.num = { k: 'map', t: G.time, until: G.time + NUM_KEEP };
  G.v14.map++;
  const z = best.a === 'mid' ? '中路' : SITES[best.a].entries.main.name;
  voiceCall(team, `${z}好像没人，${vNames(team, [best.p])}往前拿点信息`);
  log(`${nm} → ${z} 估计没人，${best.p.name} 往前拿位置和信息`, 'call', team);
  return true;
}
function numbersTick(team) {
  const br = G.brains[team], ps = alive(team), nE = alive(1 - team).length;
  if (!br || G.phase !== 'live') return;
  if (G.time - (br.numT || -9) < 0.5) return;
  br.numT = G.time;
  const n = br.num, off = G.spike.state === 'planted' || (team === G.atk && G.spike.state === 'dropped') || br.db || br.saving || br.retake;
  if (n) {
    if (off) return numEnd(br, team, '');
    if (n.k === 'hunt') {
      const c = contactsOf(team, 5).find(c => c.id === n.id && (c.src !== 'gun' || D(c, n.at) < 8)), e = byId(n.id);
      const who = n.who.map(o => byId(o.id));
      if (!e.alive) return numEnd(br, team, '');
      if (who.some(p => !p.alive || !p.task || p.task.num !== n.t)) return numEnd(br, team, '少了一个人');
      const at = c || n.at;
      if (contactsOf(team, 3).some(o => o.id !== n.id && D(o, at) < 10)) return numEnd(br, team, '他身边还有人');
      if (!c && who.some(p => D(p, n.at) < 3 || G.time > n.until - 3)) return numEnd(br, team, '人已经走了');
      if (c && D(c, n.at) > 2) { n.at = P(c.x, c.y); for (const p of who) { p.task.pos = P(c.x, c.y); p.task.aim = P(c.x, c.y); } }
      // 一起到：先拉的人等补枪的人跟上来
      const [a, b] = who, da = travelDist(a, n.at), db = travelDist(b, n.at);
      if (!canSeeAnyEnemy(a) && da < 13 && db - da > 2.5) a.waitGrp = Math.max(a.waitGrp || 0, G.time + 0.6);
      // 两个人都到跟前了：先闪再拉
      else if (!n.fl && da < 9 && db < 12 && !canSeeAnyEnemy(a) && !canSeeAnyEnemy(b)) {
        n.fl = true;
        const f = who.find(p => p.util.flash);
        if (f) reqUtil(f, 'flash', P(n.at.x, n.at.y), G.time);
      }
    }
    if (G.time > n.until) return numEnd(br, team, n.k === 'hunt' ? '拖太久' : '');
    return;
  }
  if (off || G.t < 5 || timeLeft() < 20 || !ps.length || ps.length >= nE || cmdOf(br)) return;
  if (team === G.atk ? !['control', 'gather'].includes(br.phase) : (br.push && !br.push.done) || br.rush) return;
  if (G.time - (br.numDone || -99) < 1) return;
  br.numDone = G.time;
  if (ps.length >= 2 && (br.phase !== 'gather' || team !== G.atk) && (numHunt(br, team, ps) || numMap(br, team, ps))) return;
  if (br.numHug === G.round) return;
  if (team === G.atk) {
    if (br.phase !== 'control' || ps.length < 2) return;
    br.numHug = G.round; br.lurker = null; br.decideBy = Math.min(br.decideBy || 99, G.t + 5); G.v14.hug++;
    voiceCall(team, '人少，别散开，抱团打一个点');
    log(`指挥 ${byId(G.igl[team]).name}：人数 ${ps.length}v${nE} 落后，抓不到落单也没有空的路 → 抱团，尽快一起打一个点`, 'call', team);
  } else {
    br.numHug = G.round; G.v14.hug++;
    voiceCall(team, '人少，都退后一点，等消息');
    log(`指挥 ${byId(G.igl[team]).name}：人数 ${ps.length}v${nE} 落后，抓不到落单也没有空的路 → 都站后点等消息，不主动找人`, 'call', team);
  }
}
