// ======================= v17.0 声音：枪声、脚步的方向、踩矮墙 =======================
// 听来的消息（heard 脚步 / gun 枪声 / climb 上下矮墙）都认不出是谁（anon）：位置能用，身份不能用。
// 这里只管"听到了什么、怎么报"，不影响任何战术决定。
const isSound = src => src === 'heard' || src === 'gun' || src === 'climb';
const SOUND_AT = { heard: 0.09, climb: 0.09, gun: 0.08 };  // 听声定位的误差：0.6 格 + 距离 × 这个数
const soundErr = (src, d) => isSound(src) ? 0.6 + d * SOUND_AT[src] : 0;
// v17.1 听的人此刻听得多清楚：far 能听多远（几成），m 位置误差乘多少，dim 只知道有人
const EAR = [{ far: 1, m: 1, dim: false, i: 0 }, { far: 0.875, m: 1.5, dim: false, i: 1 }, { far: 0.75, m: 2, dim: true, i: 2 }];
const EAR_GUN = 10, EAR_T = 0.6; // 这么近、这么久以内有人开枪，脚步就听不清
function earOf(p) {
  if (G.players.some(q => G.time - q.lastShotT < EAR_T && D(p, q) < EAR_GUN)) return EAR[2]; // 自己开枪也算
  return p.speed > RULES.walkSpeed + 0.3 ? EAR[1] : EAR[0];
}
// ---- v17.2 管好自己的声音：不赶时间，敌人又可能就在听得到的地方，就静步 ----
const HUSH_T = 10;                       // 开局赶去站位的这几秒照跑
const HUSH_LATE = [3, 1.5];              // [攻方, 守方] 最多为了安静晚到这么多秒；路太远就先跑，快到了再静步。守方放到 3 秒会吃亏（约 −1.4±0.7）
const HUSH_DIRT = 0.1;                   // 听得到的范围里，至少这么多格子可能有敌人
const HUSH_PER = 1 / RULES.walkSpeed - 1 / RULES.runSpeed; // 每格多花的时间
// 不赶时间的挪位：守方换架点，攻方控图、集合。其余任务（回防、补枪、跟进、争抢、捡包……）都不算
function hushTask(p, t) {
  if (!t || t.kind !== 'go' || !t.pos || t.fb || t.ct || t.bl || t.drop || t.fk || t.clr || t.pre || t.stop || t.supp || t.cmd || t.num || t.hurt || t.fwdUntil || t.fwdBuddy || t.push || t.goT) return false;
  if (p.team === G.atk) return !!(t.rally || t.jiggle) && G.brains[p.team].plan !== 'rush' && ['control', 'gather'].includes(G.brains[p.team].phase) && !G.brains[p.team].goNow && timeLeft() > 35;
  return !!(t.ent || t.mid);
}
// 只看自己队的图权和自己处理过的报点
function hushWhy(p, t) {
  if (G.phase !== 'live' || G.spike.state === 'planted' || G.t < HUSH_T || !G.ctl || !hushTask(p, t)) return false;
  if (contactsFor(p, 4).some(c => (c.src !== 'heard' || p.team !== G.atk && D(c, t.pos) < 14) && D(c, t.pos) < 22) || p.burn && G.time - p.lastShotT < 5) return false; // 那边已经打起来、看到人了：赶时间；守方听到有人往那边来也算
  if (p.hush && p.hush.on && p.hush.k === t) return true; // 开始静步了就走完，不走走停停
  if (walkDist(p, t.pos) * HUSH_PER > HUSH_LATE[p.team === G.atk ? 0 : 1]) return false;
  const C = G.ctl.T[p.team].dirt, L = tilesNear(p, RULES.stepRadius), slack = 1 - discOf(p) / 100;
  let n = 0; for (const i of L) n += C[i];
  return n > L.length * HUSH_DIRT * (1 + 2 * slack) || contactsFor(p, 5).some(c => D(c, p) < RULES.stepRadius); // 纪律差的人要更可疑才想得起来
}
function hushOK(p, t) {
  const h = p.hush;
  if (h && h.k === t && G.time - h.t < 0.25) return h.on;
  const on = hushWhy(p, t);
  if (on && !(h && h.k === t && h.on) && walkDist(p, t.pos) > 1.5) G.v172.hush[p.team === G.atk ? 0 : 1]++;
  p.hush = { k: t, t: G.time, on };
  return on;
}
const GUN_SAME = 1;        // 同一种枪在这么久以内都在响，才听得出是两把
const DIR_KEEP = 4;        // 听出来的方向多久以后不再相信
const DIR_WIN = 2.2;       // 用最近这么久的脚步判断方向
const DIR_MOVE = 1.2;      // 前后两段脚步的中心至少隔这么远，才算真的在赶路
// 听偏了会落进墙里：挪到最近能站的格子
function soundSnap(x, y) {
  if (walkP(x, y)) return P(x, y);
  let best = null, bd = 99;
  for (const i of tilesNear(P(x, y), 5)) { const d = D(WALK[i], P(x, y)); if (d < bd) { bd = d; best = WALK[i]; } }
  return best ? P(best.x, best.y) : null;
}

// ---- 枪声 ----
// 同一阵枪只偏一次，不会每发子弹都换位置
function gunNoise(p) {
  const type = WEAPONS[p.weapon].type;
  if (!p.gunB || p.gunB.type !== type || G.time - p.gunB.t > (type === 'sniper' ? 2.5 : 1)) p.gunB = { type, u: rr(-1, 1), v: rr(-1, 1), t0: G.time };
  p.gunB.t = G.time;
  noise(p, 45, 'gun', p.spray === 0);
}
// by 听到的枪：每把枪记着在哪个区域、什么枪、这一阵从什么时候响到什么时候
function boardGun(team, e, x, y, by) {
  if (!G.board || by < 0) return;
  const B = G.board[team];
  let M = B.guns.get(by); if (!M) B.guns.set(by, M = new Map());
  const o = M.get(e.id), k = (B.trk.get(by) || new Map()).get(e.id);
  // 刚听到脚步的地方又响枪：是同一处，按脚步的区域算（近的声音听得更准）
  const z = k && G.time - k.t < 1.5 ? k.z : o && o.t0 === e.gunB.t0 ? o.z : zIdx(P(x, y));
  if (z < 0) return;
  M.set(e.id, { z, type: e.gunB.type, t0: e.gunB.t0, t: G.time });
  if (o && o.z !== z && G.time - o.t < TRACK_AGE) { B.gpk.delete(by * 100 + o.z); zonePush(team, o.z, by); }
  if (G.phase === 'live') G.v170.gun++;
  zonePush(team, z, by);
}
// 听得出几把枪：枪种不同，或者同一种枪几乎同时在响。最近数到过的最大值留几秒
function gunCount(team, by, z) {
  const B = G.board[team], L = [];
  for (const [id, g] of B.guns.get(by) || []) if (g.z === z && G.time - g.t < TRACK_AGE && byId(id).alive) L.push(g);
  if (!L.length) return { n: 0, sn: false };
  let n = 0;
  for (const type of new Set(L.map(g => g.type))) { const S = L.filter(g => g.type === type); n += Math.max(...S.map(a => S.filter(b => b.t0 <= a.t + GUN_SAME && b.t + GUN_SAME >= a.t).length)); }
  const key = by * 100 + z, o = B.gpk.get(key);
  if (o && G.time - o.t < TRACK_AGE && o.n > n) n = o.n; else B.gpk.set(key, { n, t: G.time });
  return { n, sn: L.some(g => g.type === 'sniper') };
}

// ---- 脚步往哪去 ----
// 只用听到的位置，所以可能听错。返回 'A' / 'B' / 'mid'；听不出来、或者听出来也没用，返回 null
const DIR_TXT = { A: '往A去了', B: '往B去了', mid: '往中路去了' };
function stepDir(team, e, x, y, by, d) {
  const B = G.board[team], now = G.time;
  let S = B.step.get(e.id);
  if (!S || S.by !== by || now - S.L[S.L.length - 1].t > 0.8) B.step.set(e.id, S = { by, L: [] }); // 换了人听、中间断过：重新开始
  S.L.push({ x, y, t: now, d }); while (now - S.L[0].t > DIR_WIN) S.L.shift();
  const L = S.L, T = lerp(1.6, 1, byId(by).st.sense / 100);
  if (L.length < 4 || now - L[0].t < T) return null;
  const mid = L.length >> 1, avg = A => P(A.reduce((s, q) => s + q.x, 0) / A.length, A.reduce((s, q) => s + q.y, 0) / A.length);
  const a = avg(L.slice(0, mid)), b = avg(L.slice(-mid));
  if (D(a, b) < Math.max(DIR_MOVE, soundErr('heard', d) * 1.1)) return null; // 挪动没有明显超过听声的误差
  const p0 = soundSnap(a.x, a.y), p1 = soundSnap(b.x, b.y), z = zIdx(P(x, y));
  if (!p0 || !p1 || z < 0) return null;
  if ([SITES.A, SITES.B].some(q => q.zone === ZONES[z].k)) return null; // 还在包点里：多半是换位置，要等他出了点才听得出去向
  const to = dirOf(p0, p1);
  return to && to !== dirSide(z) ? to : null; // 就在那一侧里跑：说了也没用
}
// 从 a 走到 b，是在去哪：离它明显近了，而且至少有一个别的地方明显远了
function dirOf(a, b) {
  const m = D(a, b), O = [['A', SITES.A.center], ['B', SITES.B.center], ['mid', MID.choke]].map(([k, q]) => ({ k, g: travelDist(a, q) - travelDist(b, q), d: travelDist(b, q) }));
  const near = O.filter(o => o.g > m * 0.6).sort((p, q) => p.d - q.d);
  return near.length && O.some(o => o.g < -m * 0.3) ? near[0].k : null;
}
const dirSide = z => /^mid/.test(ZONES[z].k) ? 'mid' : siteOfZone(z);
function dirKnown(team, by, z) {
  let best = null;
  for (const [id, o] of G.board[team].dir) if (o.by === by && G.time - o.t < DIR_KEEP && byId(id).alive) { const k = (G.board[team].trk.get(by) || new Map()).get(id); if (k && k.z === z && !k.seen && (!best || o.t > best.t)) best = o; }
  return best && best.to !== dirSide(z) ? best.to : null; // 已经到了那一侧：不用再说
}
// 仅统计：听出来的方向，3 秒后对不对
function dirStat() {
  const V = G.v170;
  V.chk = V.chk.filter(c => {
    if (G.time - c.t < 3 && c.r === G.round) return true;
    const e = byId(c.id);
    if (c.r === G.round && e.alive && G.phase === 'live') { V.dirN++; const q = c.to === 'mid' ? MID.choke : SITES[c.to].center, foot = e.up ? e.up.foot : e; if (travelDist(c, q) - travelDist(foot, q) > 2 || D(foot, q) < 6) V.dirOK++; }
    return false;
  });
}

// ---- 某人对某个区域听到、看到的合起来：脚步和枪声取多的，不相加 ----
function zoneCount(team, by, z) {
  const c = trackCount(team, by, z), g = gunCount(team, by, z);
  return { n: Math.max(c.n, g.n), ids: c.ids, src: c.ids.length ? 'seen' : g.n && g.n >= c.n ? 'gun' : 'heard', sn: g.sn, to: dirKnown(team, by, z), dim: c.dim && !g.n };
}
function zonePush(team, z, by) { const c = zoneCount(team, by, z); boardPush(team, z, c.n, false, c.ids, c.src, by, c); }

// ---- 上下矮墙：和脚步不是一种声音，听得出是哪个枪位 ----
function boardClimb(team, e, x, y, by, dist, ear) {
  if (!G.board || by < 0 || G.phase !== 'live') return;
  if (ear.dim) return boardHeard(team, e, x, y, by, dist, ear); // 旁边在打：分不出是脚步还是上矮墙
  const pc = PERCHES.slice().sort((a, b) => D(a, P(x, y)) - D(b, P(x, y)))[0], p = byId(by);
  if (!pc) return;
  const M = G.upHeard[team], i = PERCHES.indexOf(pc), up = e.climb.up, k = G.upSeen && G.upSeen[team], z = zIdx(pc.foot);
  if (up) {
    M.add(i); G.v170.up++;
    sayOnce(team, p, `有人踩上${pcName(pc)}矮墙`, 'info', 'cl' + i, 4);
    log(`${p.name} 听到有人踩上 ${pcName(pc)} 的矮墙`, 'call', team);
  } else if (M.delete(i) || k && k.r === G.round && k.pc === pc) { // 知道上面有人才报他下来了
    G.v170.down++;
    sayOnce(team, p, `${pcName(pc)}矮墙上的人下来了`, 'info', 'cd' + i, 4);
    log(`${p.name} 听到 ${pcName(pc)} 矮墙上的人下来了`, 'call', team);
  }
  if (z < 0) return;
  const V = G.vs[team].known, o = V.get(z);
  if (!o || !o.n) V.set(z, { ...o, n: 1, exact: false, t: G.time }); // 上面那句已经说了这里有人
  trackMove(team, by, e.id, z, false); zonePush(team, z, by);
}
