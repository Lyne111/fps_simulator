// ======================= v16.1 踩上矮墙：隔着箱子架枪 =======================
// 站在矮墙上比箱子高：越过身前的箱子看出去，对面只看得到头。有方向，从侧面、背后看过去还是全身。
// 位置由地形自动生成（PERCHES，04_nav.js 的 genPerches）。任务的目标点一直是脚下的地面 foot，t.perch 是要踩的那格矮墙，
// 上去、下来都只在 perchStep 里做；谁该上去看 perchTick，什么时候下来看 perchDown。
const UP_T = 0.5, DOWN_T = 0.3;
let PERCH_ON = true; // 对照实验时可以关掉
// 要走去的地方落在矮墙上（自己、队友或敌人正站在上面）：换成脚下的地面，不然永远走不到
function offLow(q) {
  if (!onLow(q.x | 0, q.y | 0)) return q;
  const pc = PERCHES.find(c => (c.x | 0) === (q.x | 0) && (c.y | 0) === (q.y | 0));
  return pc ? P(pc.foot.x, pc.foot.y) : q;
}
const pcName = pc => zoneName(pc.foot.x, pc.foot.y);
// 站在 pc 上看 q 那一带：几成看得到，而且对面只看得到头
function perchCovers(pc, q) {
  if (pc.cv === undefined) pc.cv = new Map();
  const k = (q.y | 0) * MW + (q.x | 0);
  let v = pc.cv.get(k);
  if (v === undefined) {
    let n = 0, s = 0;
    for (let y = (q.y | 0) - 1; y <= (q.y | 0) + 1; y++) for (let x = (q.x | 0) - 1; x <= (q.x | 0) + 1; x++) if (walk(x, y)) { n++; if (pc.see[y * MW + x] === 2) s++; }
    pc.cv.set(k, v = n ? s / n : 0);
  }
  return v;
}
// 上矮墙、下矮墙。返回 true = 这一帧不走路
function perchStep(p, moveTo, busy) {
  const now = G.time;
  if (p.climb) {
    const c = p.climb, k = Math.min(1, (now - c.t0) / c.dur), a = c.up ? c.pc.foot : c.pc, b = c.up ? c.pc : c.pc.foot;
    p.x = lerp(c.x, b.x, k); p.y = lerp(c.y, b.y, k); p.z = c.up ? k : 1 - k;
    if (k >= 1) { p.climb = null; p.z = c.up ? 1 : 0; p.up = c.up ? c.pc : null; p.upT = now; p.path = null; }
    return true;
  }
  const t = curTask(p), pc = t && t.perch;
  if (p.up) {
    if (!moveTo && (busy || pc === p.up)) return true;
    startClimb(p, p.up, false); return true;
  }
  if (!pc || busy || moveTo || p.planting || p.defusing || p.reloadUntil || p.tuck && now < p.tuck.until || p.ready && p.ready.eta < 1.2 || p.lastEnemy && now - p.lastEnemy.t < 5 && byId(p.lastEnemy.id).alive || D(p, pc.foot) > 0.36 || G.phase !== 'live') return false;
  if (G.players.some(q => q.alive && q !== p && (q.up === pc || q.climb && q.climb.pc === pc))) return false;
  startClimb(p, pc, true); return true;
}
function startClimb(p, pc, up) {
  const dur = up ? UP_T : DOWN_T;
  p.climb = { pc, up, t0: G.time, dur, x: p.x, y: p.y }; if (!up) p.up = null;
  p.nextShot = Math.max(p.nextShot, G.time + dur); // 手脚并用，开不了枪
  p.path = null; noise(p, RULES.stepRadius, 'heard');
  if (up) G.v161.up++;
}
const PC_FAR = 9, PC_WAIT = 8; // 多远以内值得过去踩；下来以后隔多久才再考虑
// 从 src 来的人会先在哪里被站在 pc 上的人看到（只露头的那一侧，至少 4 格外）；不会经过就返回 null
function perchMeet(pc, src) {
  pc.mt = pc.mt || new Map();
  const k = (src.y | 0) * MW + (src.x | 0);
  if (pc.mt.has(k)) return pc.mt.get(k);
  let out = null, c = src;
  if (D(src, pc) > 4 && perchCovers(pc, src) >= 0.5) out = P(src.x, src.y);
  else for (const n of findPath(src, pc.foot) || []) {
    const m = Math.max(1, Math.ceil(D(c, n) / 0.5));
    for (let i = 1; i <= m && !out; i++) {
      const x = lerp(c.x, n.x, i / m), y = lerp(c.y, n.y, i / m), s = pc.see[(y | 0) * MW + (x | 0)];
      if (s === 1) { pc.mt.set(k, null); return null; } // 先从露全身的那一侧出来：白踩
      if (s === 2 && D(P(x, y), pc) > 4 && perchCovers(pc, P(x, y)) >= 0.5) out = P((x | 0) + 0.5, (y | 0) + 0.5);
    }
    if (out) break; c = n;
  }
  pc.mt.set(k, out); return out;
}
// 他现在该防哪些方向过来的人
function perchSrc(p, t) {
  const L = t.aim ? [t.aim] : [];
  if (p.team === G.atk && G.spike.state === 'planted') L.push(...SITES[G.spike.site].retake);
  // 攻方在包点里：守方要从隔墙的缺口打回来
  if (p.team === G.atk) for (const k of ['A', 'B']) if (MAP.gaps && inRect(p, SITES[k].rect)) L.push(...MAP.gaps[k].map(g => ({ ...g.at, nm: g.name })));
  // 控图的人：这一片原来看的方向已经安全或有队友看着，就换去看旁边的小道
  if (t.lane && t.aim && (owns(p.team, t.lane) || matesOf(p).some(m => m.task && m.task.pos && D(m, m.task.pos) < 1.5 && losGrid(m.x, m.y, t.aim.x, t.aim.y)))) for (const k of ['A', 'B']) L.push(SITES[k].entries.link.choke);
  return L;
}
const perchFull = (pc, e) => losGrid(e.x, e.y, pc.x, pc.y) && !headOnly(e, pc);
// 这里能不能踩：有人能从露全身的一侧打过来、刚暴露过、着火了、已经有队友要用，都不行
// 这一队上一回合在这里被看见过：对面会专门防，这回合不再踩
const pcMem = (team, pc) => { const m = G.pcMem = G.pcMem || {}; return m[team + ':' + PERCHES.indexOf(pc)] || (m[team + ':' + PERCHES.indexOf(pc)] = { r: -9 }); };
function perchOK(p, pc) {
  if (pcMem(p.team, pc).r === G.round - 1) return false;
  return !isBurnedSpot(p.team, pc) && !G.mollies.some(m => D(m, pc) < m.r + 1) && !contactsFor(p, 5).some(e => perchFull(pc, e) || D(e, pc) < 5)
    && matesOf(p).every(m => !(m.task && (m.task.perch && D(m.task.perch, pc) < 3 || m.task.pos && D(m.task.pos, pc.foot) < 0.8)) && !(m.up && D(m.up, pc) < 3)); // 一堆箱子后面只站一个人
}
const perchKind = (p, t) => t.kind === 'go' && t.aim && !t.entry && !t.ct && !t.drop && !t.pre && !t.pass && !t.stop && !t.fk && !t.fireBk && !t.num && !t.cross && !t.save && !t.hunt && !t.blast && !(t.startAt > G.time)
  && (t.hold || t.lane || t.cv || t.fb || t.rally || t.clr === 'cover' || p.team !== G.atk && HOLD_TILES.has((t.pos.y | 0) * MW + (t.pos.x | 0))) && t.clr !== 'lead';
function perchPick(p) {
  const t = p.task;
  if (!t || t.perch || !perchKind(p, t) || G.time - p.pcT < PC_WAIT || G.spike.carrier === p.id || p.ready && p.ready.eta < 3 || p.saving || p.hunting || p.lurk || p.pick || p.tuck && G.time < p.tuck.until || p.blindUntil > G.time || stalled(p) || canSeeAnyEnemy(p) || (p.trade && G.time < p.trade.until)) return null;
  const near = PERCHES.filter(pc => D(p, pc) < PC_FAR + 1 && D(t.pos, pc) < PC_FAR);
  if (!near.length) return null;
  const planted = G.spike.state === 'planted';
  let best = null, bs = 0;
  for (const pc of near) {
    const d = travelDist(p, pc.foot);
    if (d > PC_FAR || !perchOK(p, pc)) continue;
    // 下包后得有人看得到包：他要是唯一看着的，就不能走
    if (planted && p.team === G.atk && !seesBomb(pc) && !matesOf(p).some(m => m.task && m.task.hold && seesBomb(m))) continue;
    for (const s of perchSrc(p, t)) {
      const at = perchMeet(pc, s); if (!at) continue;
      const v = 10 - d + (s === t.aim ? 2 : 0) + pc.T.length * 0.02;
      if (v > bs) { bs = v; best = { pc, at, src: s }; }
    }
  }
  return best;
}
// 该下来的理由；空 = 继续
function perchDown(p) {
  const pc = p.task.perch;
  if (G.spike.carrier === p.id) return '拿了包';
  if (inEnemyMolly(p) || G.mollies.some(m => m.team !== p.team && D(m, pc) < m.r + 0.3)) return '脚下着火';
  const h = p.lastHitBy != null && G.time - p.lastHitT < 1 ? byId(p.lastHitBy) : null;
  if (h && h.alive && perchFull(pc, h)) return '侧面挨枪';
  if (contactsFor(p, 3).some(e => perchFull(pc, e) && D(e, pc) < 25)) return '有人到了能打全身的一侧';
  if (contactsFor(p, 2).some(e => D(e, pc) < 3)) return '人贴到箱子跟前了';
  if (p.burn && p.burn.lost && !p.up) return '位置暴露了';
  return '';
}
function perchLeave(p, why) {
  const t = p.task, pc = t.perch;
  t.perch = null; t.aim = t.aim0 || t.aim; p.pcT = G.time; G.v161.down[why] = (G.v161.down[why] || 0) + 1;
  if (why === '位置暴露了' || why === '侧面挨枪') (G.burned[p.team] = G.burned[p.team] || []).push({ x: pc.x, y: pc.y, t: G.time });
  if (p.up || p.climb) log(`${p.name} 从 ${pcName(pc)} 的矮墙上下来：${why}`, 'call', p.team);
}
function perchTick(team) {
  if (!PERCHES.length || !PERCH_ON) return;
  for (const p of alive(team)) {
    const t = p.task;
    if (p.up && G.players.some(e => e.alive && e.team !== team && e.spot[p.id] && e.spot[p.id].vis)) pcMem(team, p.up).r = G.round;
    if (t && t.perch) { if (p.up) G.v161.t += 0.25; if (!(p.up && canSeeAnyEnemy(p)) || inEnemyMolly(p)) { const why = perchDown(p); if (why) perchLeave(p, why); } continue; }
    const r = perchPick(p);
    if (!r) continue;
    const { pc, at, src } = r, k = (team === G.atk ? '攻 ' : '守 ') + pcName(pc);
    Object.assign(t, { perch: pc, pos: P(pc.foot.x, pc.foot.y), aim0: t.aim, aim: at, noCover: true, peek: null, covered: true }); p.jig = null; p.path = null;
    G.v161.use[k] = (G.v161.use[k] || 0) + 1;
    const from = src.nm || zoneName(src.x, src.y), z = src.nm || zoneName(at.x, at.y), what = from === z ? `架 ${z}` : `架 ${z}，等 ${from} 过来的人`;
    if (p.pcLog === G.round + pcName(pc)) continue;
    p.pcLog = G.round + pcName(pc);
    log(`${p.name} 去踩 ${pcName(pc)} 的矮墙，隔着箱子${what}：只露头，不容易被打中，也不容易被补枪`, 'call', team);
    sayOnce(team, p, `我踩上矮墙看${z}`, 'self', 'perch' + p.id, 12);
  }
}
