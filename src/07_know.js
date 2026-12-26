// ===================== v16.3 指挥对地图的理解 =====================
// 指挥分两层：
//   通用：别的文件里的打法，加上本文件“怎么用关键位置”的几个函数，任何地图都一样；
//   地图理解：下面的 KNOW，一张图一份，只写“这张图哪里关键、归哪一方、为什么”，不写打法代码。
// 地图数据里的 know 指定用哪一份，不写就按地图编号找。没有写理解的图，对局和以前逐场一样。
// keys 的每一项：n 名字，r 矮墙所在的格子，site 影响哪个点，why 写进解说的理由，side：
//   mid   守方在中路的眼睛：总要有人站，没人了要补
//   home  守方的：站在后点压住前点，丢了前点也靠它打回防
//   front 攻方的：下完包以后靠它卡住回防
//   side  守方看小道时的优势枪位：没有特别安排，只是更愿意踩
const KNOW = {
  port: { keys: [] }, // 赤砂港：等用户说了哪里关键再写
  mist: { keys: [] }, // 现在游戏里的雾林站
  // 雾林站（改动中）：用户的设计，矮墙枪位是这张图的特色。地形写进游戏时把这一份挪到 mist
  mist_wip: { keys: [
    { n: 'A点后点矮墙', r: [12, 10, 14, 11], site: 'A', side: 'home', why: '这里压得住整个前点' },
    { n: '中路矮墙', r: [32, 17, 37, 18], side: 'mid', why: '他们从中路转哪边都看得到' },
    { n: 'B侧廊矮墙', r: [39, 29, 41, 30], site: 'B', side: 'side', why: '守侧廊的好枪位' },
    { n: 'B点窗口北侧', r: [54, 21, 57, 22], site: 'B', side: 'home', why: '正面枪线压着前点' },
    { n: 'B点窗口南侧', r: [54, 23, 57, 24], site: 'B', side: 'front', why: '这里卡得住守方回防' },
  ] },
};
const knowKeys = () => (KNOW[MAP.know || MAP_ID] || { keys: [] }).keys;
// 这格矮墙是不是关键位置
function keyPost(pc) {
  if (pc.key !== undefined) return pc.key;
  return (pc.key = knowKeys().find(q => inRect(pc, q.r)) || null);
}
const knowMid = () => MID_UP && HOLDS.mid.some(h => (keyPost(h.perch) || {}).side === 'mid');
const keyHome = (site, pc) => { const k = keyPost(pc); return k && k.site === site && k.side === 'home' ? k : null; };
const keySees = (site, q) => PERCHES.some(pc => keyHome(site, pc) && pc.see[(q.y | 0) * MW + (q.x | 0)]);
// 这个枪位对他这一方现在有多重要：[加多少分, 理由]
function keyFor(p, pc) {
  const k = keyPost(pc);
  if (!k) return null;
  if (p.team === G.atk) return k.side === 'front' && G.spike.state === 'planted' && G.spike.site === k.site ? [1.5, k.why] : null;
  return k.side === 'home' ? [1.5, k.why] : k.side === 'side' ? [0.8, k.why] : null;
}

// ---- 中路只能踩矮墙看 ----
// setTask 里调用：守方去中路架枪的任务，一律改成踩上矮墙。上回合在那里被看见过就换旁边一格
function midUp(p, t) {
  if (t.kind !== 'go' || !t.pos || t.perch || p.team === G.atk) return;
  const h0 = HOLDS.mid.find(h => D(h, t.pos) < 0.6);
  if (!h0) return;
  const free = h => !matesOf(p).some(m => m.up === h.perch || m.task && m.task.perch === h.perch), hot = h => pcMem(p.team, h.perch).r === G.round - 1 || isBurnedSpot(p.team, h.perch);
  const h = [h0, ...HOLDS.mid].find(q => free(q) && !hot(q)) || [h0, ...HOLDS.mid].find(free) || h0;
  Object.assign(t, { perch: h.perch, pos: P(h.x, h.y), aim0: h.aim, aim: h.aim, noCover: true, mid: true, peek: null }); p.jig = null;
  if (p.midUpK === G.round) return;
  p.midUpK = G.round; G.v163.mid++;
  log(`${p.name} 去踩${pcName(h.perch)}的矮墙看中路：那边走不过来，只露个头就能看到他们往哪走`, 'call', p.team);
}
function midUpTick(br, team, ps) {
  if (!MID_UP || G.spike.state === 'planted' || br.retake || br.saving || G.time - (br.muT || -9) < 0.5) return;
  br.muT = G.time;
  const foes = contactsOf(team, 5), safe = h => !foes.some(e => perchFull(h.perch, e)) && !G.mollies.some(m => D(m, h) < m.r + 1);
  for (const p of ps) {
    const t = p.task;
    if (p.up && HOLDS.mid.some(h => h.perch === p.up)) G.v163.midT += 0.5;
    if (br.area[p.id] !== 'mid' || !t || !t.mid || t.perch || p.up || p.climb || p.lurk || !postureFree(p) || canSeeAnyEnemy(p) || G.time - (p.pcT || -99) < 4) continue;
    const h = HOLDS.mid.filter(q => safe(q) && !isBurnedSpot(team, q.perch)).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
    if (!h) continue;
    G.v163.back++;
    setTask(p, goTask(h, h.aim, '架枪 中路', 'run', { mid: true }));
    log(`${p.name}：缓过来了 → 换一格矮墙，接着看中路`, 'call', team);
  }
  if (!knowMid()) return;
  // 中路没人看：从人多又没动静的点补一个，不然攻方从中路转哪边都不知道
  if (ps.length < 3 || ps.some(p => br.area[p.id] === 'mid') || br.adj || (br.push && !br.push.done) || G.t < 6 || G.time - (br.muF || -99) < 12) return;
  const L = ['A', 'B'].filter(k => ps.filter(p => br.area[p.id] === k).length >= 2 && !siteBusy(br, k) && callThreat(team, k).v < 2)
    .flatMap(k => ps.filter(p => br.area[p.id] === k && p.role !== 'sent' && postureFree(p) && !going(p) && !isHurt(p) && canMove(br, p, 'mid', 0)));
  const go = L.map(p => ({ p, h: HOLDS.mid.filter(safe).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0] })).filter(o => o.h && travelDist(o.p, o.h) < 22).sort((a, b) => travelDist(a.p, a.h) - travelDist(b.p, b.h))[0];
  if (!go || !moveArea(br, go.p, 'mid', 0)) return;
  br.muF = G.time; G.v163.fill++;
  voiceCall(team, `中路没人看，${vNames(team, [go.p])}去踩矮墙`);
  log(`指挥 ${byId(G.igl[team]).name}：中路没人看了，他们从那里转哪边都不知道 → ${go.p.name} 去补中路矮墙`, 'call', team);
}

// ---- 攻方：过庭院要躲着中路矮墙，或者先用烟挡住它 ----
// 攻方也懂这张图：不用看见，就知道那里多半站着人。亲眼看到那里的人倒了、自己的烟正挡着，才算安全
let midEyeC = null;
function midEyes() { // 每一格被几处中路矮墙看到
  if (midEyeC && midEyeC.of === HOLDS.mid) return midEyeC.v;
  const v = new Uint8Array(MW * MH); for (const h of HOLDS.mid) for (let i = 0; i < v.length; i++) if (h.perch.see[i]) v[i]++;
  // 一颗烟扔哪里挡掉的视线最多
  const L = WALK.filter(w => v[w.k] && (zoneAt(w.x, w.y) || {}).k === 'mid'), pr = HOLDS.mid.flatMap(h => L.filter(w => h.perch.see[w.k]).map(w => [h.perch, w]));
  let best = null; for (const c of WALK) { if (!v[c.k] && !HOLDS.mid.some(h => D(h, c) < 6)) continue; let n = 0; for (const [a, b] of pr) if (segDist(c.x, c.y, a.x, a.y, b.x, b.y) < UTIL.smoke.r * 0.8) n++; if (!best || n > best.n) best = { n, at: P(c.x, c.y) }; }
  midEyeC = { of: HOLDS.mid, v, at: best && best.at, cut: best ? best.n / Math.max(1, pr.length) : 0 }; return v;
}
const midScreen = team => { midEyes(); return G.smokes.find(s => s.on && s.team === team && D(s, midEyeC.at) < 1.5); };
function midHot(team) {
  if (!MID_UP || team !== G.atk || !knowMid() || G.spike.state === 'planted') return false;
  const br = G.brains[team];
  if (br.midClrR === G.round && G.time < br.midClrT + 15) return false;
  return !midScreen(team);
}
function midCross(br, team, ps) {
  if (!MID_UP || !knowMid() || G.spike.state === 'planted' || G.time - (br.mcT || -9) < 0.25) return;
  br.mcT = G.time;
  const k = G.kills.find(k => k.vt !== team && byId(k.v).upDie === k.t && G.time - k.t < 0.6);
  if (k) { br.midClrR = G.round; br.midClrT = k.t; }
  if (!midHot(team) || br.mcR === G.round) return;
  const V = midEyes(), left = ps.reduce((s, p) => s + (p.util.smoke || 0), 0);
  if (left < 3) return; // 进点还要两颗
  // 谁马上要走进去：路线前 7 格里有两格以上看得到，现在还没露
  const near = ps.filter(p => { if (!p.path || !p.path.length || V[(p.y | 0) * MW + (p.x | 0)]) return false; let c = p, l = 0, n = 0; for (const q of p.path) { const m = Math.ceil(D(c, q)); for (let i = 1; i <= m && l < 7; i++, l++) if (V[(lerp(c.y, q.y, i / m) | 0) * MW + (lerp(c.x, q.x, i / m) | 0)]) n++; c = q; } return n >= 2; });
  if (!near.length) return;
  const at = midEyeC.at, s = ps.filter(p => p.util.smoke > 0 && D(p, at) < 33 && !canSeeAnyEnemy(p)).sort((a, b) => (b.role === 'ctrl') - (a.role === 'ctrl') || D(a, at) - D(b, at))[0];
  if (!s) return;
  br.mcR = G.round; G.v163.scr++;
  const land = G.time + 0.25 + D(s, at) / 16 + 0.3;
  reqUtil(s, 'smoke', P(at.x, at.y), G.time);
  for (const p of near) if (p.task && p.task.kind === 'go' && !p.task.old) { p.task.old = goTask(P(p.x, p.y), at, '等烟挡住矮墙', 'walk', { noCover: true }); p.task.startAt = land; p.path = null; }
  voiceCall(team, `${vNames(team, [s])}烟封中路矮墙，再过${zoneName(at.x, at.y) === '中央庭院' ? '庭院' : '中路'}`);
  log(`指挥 ${byId(G.igl[team]).name}：过${ZK.mid ? ZONES[ZK.mid].n : '中路'}会被${pcName(HOLDS.mid[0].perch)}的矮墙看到 → ${s.name} 先扔烟挡住，再过去`, 'call', team);
}

// ---- 回防：先占住看得到包的矮墙，其他人再进 ----
// 返回还要按原来流程走的人
const RK_FAR = 14; // 只派已经在后点附近的人：从远处赶过去，多半半路就倒了
function retakeUp(br, team, ps, R) {
  const on = ps.filter(p => p.task && p.task.rk), nE = alive(1 - team).length;
  for (const p of on) if (!p.task.perch && !p.climb) delete p.task.rk; // 被逼下来了：回到大部队
  let k = ps.find(p => p.task && p.task.rk);
  if (k && (ps.length < 2 || !nE)) { delete k.task.rk; k = null; }
  if (!k && !R.up && ps.length >= 2 && nE && !p0Defusing(ps)) {
    const ring = defRing(G.spike), foes = contactsOf(team, 4), left = spikeLeft();
    const C = PERCHES.filter(pc => keyHome(G.spike.site, pc) && pc.see[(G.spike.y | 0) * MW + (G.spike.x | 0)] && ringSeen(pc, ring) >= ring.length * 0.5 && !foes.some(e => perchFull(pc, e) || D(e, pc) < 4) && !G.mollies.some(m => D(m, pc) < m.r + 1));
    let best = null;
    for (const pc of C) for (const p of ps) {
      if (canSeeAnyEnemy(p) || p.defusing || G.time < p.blindUntil) continue;
      const d = travelDist(p, pc.foot); if (d > RK_FAR || d / RULES.runSpeed + RULES.defuseTime + 2 > left || (best && d >= best.d) || !pathHidden(p, pc.foot, foes)) continue;
      best = { p, pc, d };
    }
    if (best) {
      R.up = true; G.v163.rk++;
      setTask(best.p, goTask(best.pc.foot, G.spike, '踩矮墙架住包', 'run', { perch: best.pc, aim0: P(G.spike.x, G.spike.y), noCover: true, hold: true, rk: true }));
      voiceCall(team, `${vNames(team, [best.p])}先占住${keyPost(best.pc).n}，其他人等他架好`);
      log(`指挥 ${byId(G.igl[team]).name}：${best.p.name} 去占${keyPost(best.pc).n}，从那里看得到包、只露个头 → 他架住，其他人进点拆`, 'call', team);
      k = best.p;
    }
  }
  if (k && k.up && R.upR !== G.round) { R.upR = G.round; G.v163.rkUp++; G.rinfo.rkUp = true; }
  // 其他人等他站上去再进，最多等 8 秒；时间紧就不等
  if (k && !R.upT) R.upT = G.time;
  R.upW = !!k && !k.up && G.time - R.upT < 8 && !canSeeAnyEnemy(k);
  return k ? ps.filter(p => p !== k) : ps;
}
const p0Defusing = ps => ps.some(p => p.defusing);
