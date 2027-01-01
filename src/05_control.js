// ======================= v14.2 图权：确定没有敌人的地方 =======================
// 每队一张"敌人可能在哪"的格子图：开局只有对方那半边；随时间沿能走的路往外扩；被队友看着的格子扩不过去。
// 某区域里没有这种格子 = 我方图权（有人看着，或者通往它的路都被挡住了）。
// 只用本队知道的东西（队友的视野、处理完的报点），所以会有 timing：以为安全、其实有人已经溜进去了。
const CTL_HEAR = 14;   // 离我方活人这么近的地方，对方只能静步过来（跑过来会被听见）
const CTL_OK = 0.05;   // 区域里可疑的格子不超过这个比例，就算安全
const WALK = [], WIDX = new Int16Array(MW * MH);   // 能走的格子；格子 → 编号
let NB4 = null, TILE_CZ = null, CTL_INIT = null;
const CZ = [], CZ_OF = {};                          // 图权区域：有名字的区域，包点拆成前半、后半
const seenFrom = new Map();
function buildControlStatic() {
  WALK.length = 0; WIDX.fill(-1); seenFrom.clear(); CZ.length = 0; clearObj(CZ_OF);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (walk(x, y)) { WIDX[y * MW + x] = WALK.length; WALK.push({ x: x + 0.5, y: y + 0.5, k: y * MW + x }); }
  const n = WALK.length;
  NB4 = new Int16Array(n * 4).fill(-1); TILE_CZ = new Int16Array(n).fill(-1);
  WALK.forEach((w, i) => [-1, 1, -MW, MW].forEach((o, j) => { NB4[i * 4 + j] = WIDX[w.k + o]; }));
  const far = pts => { const o = new Float32Array(MW * MH); bfsFrom(pts, o); return o; };
  ZONES.forEach((z, zi) => {
    const site = ['A', 'B'].find(s => SITES[s].zone === z.k);
    const add = (k, nm, half) => { CZ_OF[k] = CZ.length; CZ.push({ k, n: nm, z: zi, site: site || null, half, tiles: [] }); };
    if (site) { add(z.k + ':f', z.n + '前半', 'f'); add(z.k + ':b', z.n + '后半', 'b'); } else add(z.k, z.n, /^[AB]tun$/.test(z.k) ? 'b' : null); // 包点后面的暗道也算后点
  });
  const sp = {};
  for (const s of ['A', 'B']) sp[s] = [far([SITES[s].entries.main.choke]), far(SITES[s].retake)];
  WALK.forEach((w, i) => {
    const z = zoneOf[w.k]; if (z < 0) return;
    const k = ZONES[z].k, site = ['A', 'B'].find(s => SITES[s].zone === k);
    // v16 地图写了前点范围（隔墙）就按它分，没写的按离大道口近还是离回防点近
    const fr = site && MAP.front, f = fr ? fr[site].some(r => inRect(w, r)) : site && sp[site][0][w.k] < sp[site][1][w.k];
    TILE_CZ[i] = CZ_OF[site ? k + (f ? ':f' : ':b') : k];
    CZ[TILE_CZ[i]].tiles.push(i);
  });
  // 开局对方可能在哪：防守方已经跑到靠近包点的位置，所以是"离对方出生点更近的那半边"
  const a = far(ATK_SPAWN), d = far(DEF_SPAWN);
  CTL_INIT = { atk: WALK.map(w => a[w.k] < 8 ? 1 : 0), def: WALK.map(w => d[w.k] < a[w.k] ? 1 : 0) };
}
buildControlStatic();
function tilesFrom(x, y) {
  const k = (y | 0) * MW + (x | 0);
  let v = seenFrom.get(k);
  if (!v) {
    const cx = (x | 0) + 0.5, cy = (y | 0) + 0.5, o = [];
    for (let i = 0; i < WALK.length; i++) if (losGrid(cx, cy, WALK[i].x, WALK[i].y)) o.push(i);
    seenFrom.set(k, v = Int16Array.from(o));
  }
  return v;
}
const ctlGrid = init => ({ dirt: Uint8Array.from(init), prog: new Float32Array(WALK.length), seen: new Uint8Array(WALK.length) });
function initControl() {
  G.ctl = { round: G.round, T: [0, 1].map(team => {
    const init = team === G.atk ? CTL_INIT.def : CTL_INIT.atk;
    return { ...ctlGrid(init), safe: new Uint8Array(CZ.length), frac: new Float32Array(CZ.length), since: new Float32Array(CZ.length).fill(-99), logged: null, logT: -99, midN: 0,
      // 守方另外算一份"看小道的人要是不看了，小道还安不安全"：否则他一走开就不安全，会来回跑
      X: team === G.atk ? null : { A: { ...ctlGrid(init), free: null, safe: 0, since: -99 }, B: { ...ctlGrid(init), free: null, safe: 0, since: -99 } } };
  }) };
}
// 这个人此刻看得到哪些格子（朝向、烟、被闪都算）
function viewTiles(p) {
  const out = [];
  if (G.time < p.blindUntil) return out;
  const v = tilesFrom(p.x, p.y), ca = Math.cos(p.aim), sa = Math.sin(p.aim), cosF = Math.cos(FOV_HALF), smk = G.smokes.length > 0;
  for (let j = 0; j < v.length; j++) {
    const w = WALK[v[j]], dx = w.x - p.x, dy = w.y - p.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d > 2 && dx * ca + dy * sa < cosF * d) continue;
    if (smk && smokeBlocks(p.x, p.y, w.x, w.y)) continue;
    out.push(v[j]);
  }
  return out;
}
function spreadGrid(C, views, me, cs, all) {
  const { dirt, prog, seen } = C, add = [];
  seen.fill(0);
  for (const v of views) for (let j = 0; j < v.length; j++) seen[v[j]] = 1;
  if (all) dirt.fill(0);
  for (let i = 0; i < dirt.length; i++) {
    if (seen[i]) { dirt[i] = 0; prog[i] = 0; continue; }
    if (dirt[i]) continue;
    const b = i * 4;
    if (!((NB4[b] >= 0 && dirt[NB4[b]]) || (NB4[b + 1] >= 0 && dirt[NB4[b + 1]]) || (NB4[b + 2] >= 0 && dirt[NB4[b + 2]]) || (NB4[b + 3] >= 0 && dirt[NB4[b + 3]]))) { prog[i] = 0; continue; }
    const w = WALK[i]; let near = false;
    for (const p of me) { const dx = p.x - w.x, dy = p.y - w.y; if (dx * dx + dy * dy < CTL_HEAR * CTL_HEAR) { near = true; break; } }
    prog[i] += 0.25 * (near ? RULES.walkSpeed : RULES.runSpeed);
    if (prog[i] >= 1) add.push(i);
  }
  for (const i of add) { dirt[i] = 1; prog[i] = 0; }
  for (const c of cs) { const i = WIDX[(c.y | 0) * MW + (c.x | 0)]; if (i >= 0 && (!seen[i] || c.src !== 'gun' && G.time - c.t < 0.3)) dirt[i] = 1; }
}
const dirtOf = (dirt, L) => { let n = 0; for (const i of L) n += dirt[i]; return L.length ? n / L.length : 1; };
function controlStep() {
  if (!G.ctl || G.ctl.round !== G.round) initControl();
  for (const team of [0, 1]) {
    const C = G.ctl.T[team], me = alive(team), en = alive(1 - team), views = me.map(viewTiles), cs = contactsOf(team, 1);
    // 对面活着的人全都看着：别的地方就都是安全的
    const all = en.length > 0 && en.every(e => cs.some(c => c.id === e.id && !c.anon));
    spreadGrid(C, views, me, cs, all);
    for (let z = 0; z < CZ.length; z++) {
      C.frac[z] = dirtOf(C.dirt, CZ[z].tiles);
      const s = C.frac[z] <= CTL_OK ? 1 : 0;
      if (s !== C.safe[z]) { C.safe[z] = s; C.since[z] = G.time; }
    }
    if (G.phase !== 'live') continue;
    const br = G.brains[team];
    if (C.X && br && br.area && G.spike.state !== 'planted') {
      const midN = me.filter(p => br.area[p.id] === 'mid').length, midLost = midN < C.midN && !midN; C.midN = midN;
      for (const site of ['A', 'B']) {
        const X = C.X[site], looks = p => br.area[p.id] === site && ['link', 'both'].includes(entOf(p.task, site));
        spreadGrid(X, views.filter((v, i) => !looks(me[i])), me, cs, all);
        const s = dirtOf(X.dirt, CZ[CZ_OF[site + 'link']].tiles) <= CTL_OK ? 1 : 0;
        if (s !== X.safe) { X.safe = s; X.since = G.time; }
        if (X.free === null) { X.free = midN > 0 && midGuards(site); if (!midN) X.hold = G.time + 20 - G.t; } // v14.4 开局中路没人：对面前 20 秒都可能还在路上
        // 中路的人没了：不等人漫过来，马上当小道不安全
        else if (midLost && X.free && midGuards(site)) { X.free = false; X.since = G.time; X.hold = G.time + 12; X.lost = G.time; }
        // v14.4 中路刚失守时敌人还没走到，图上当然是干净的：12 秒内不算安全（中路又有人看住除外），不然刚去看小道的人马上又被叫回来
        else if (!!s !== X.free && G.time - X.since > (s ? 4 : 1.5) && (!s || midN > 0 || G.time > (X.hold || 0)) && G.t > 8) X.free = !!s;
      }
    }
    controlLog(team, C);
  }
}
// 小道安全、不用专门留人看（只对守方有意义）
const linkFree = (team, site) => !!(G.ctl && G.ctl.round === G.round && G.ctl.T[team].X && G.ctl.T[team].X[site].free);
const linkLostT = (team, site) => G.ctl && G.ctl.T[team].X ? G.ctl.T[team].X[site].lost || -99 : -99;
// 按地形算：中路有人架着、大道也有人看时，对方还走不走得到小道
const MIDG = {};
function midGuards(site) {
  const key = MAP_ID + site;
  if (MIDG[key] !== undefined) return MIDG[key];
  const S = SITES[site], cosF = Math.cos(FOV_HALF); let ok = 0;
  for (const h of HOLDS.mid) {
    const blk = new Uint8Array(WALK.length), a = ang(h, MID.choke), ca = Math.cos(a), sa = Math.sin(a);
    for (const i of h.perch ? WALK.map((w, j) => h.perch.see[w.k] ? j : -1).filter(j => j >= 0) : tilesFrom(h.x, h.y)) { const dx = WALK[i].x - h.x, dy = WALK[i].y - h.y; if (dx * ca + dy * sa >= cosF * Math.hypot(dx, dy)) blk[i] = 1; }
    WALK.forEach((w, i) => { if (D(w, SITES.A.entries.main.choke) < 3 || D(w, SITES.B.entries.main.choke) < 3) blk[i] = 1; });
    const d = new Uint8Array(WALK.length), q = [];
    CTL_INIT.atk.forEach((v, i) => { if (v && !blk[i]) { d[i] = 1; q.push(i); } });
    for (let k = 0; k < q.length; k++) for (let j = q[k] * 4; j < q[k] * 4 + 4; j++) { const n = NB4[j]; if (n >= 0 && !d[n] && !blk[n]) { d[n] = 1; q.push(n); } }
    if (dirtOf(d, CZ[CZ_OF[S.key + 'link']].tiles) <= CTL_OK) ok++;
  }
  return (MIDG[key] = ok >= HOLDS.mid.length * 0.6);
}
// 易主：稳定 1.5 秒才说，只说中路和小道，同一队至少隔 8 秒
const ctlKey = z => /^mid(top)?$|link$|^Bshort$/.test(z.k);
function controlLog(team, C) {
  if (!C.logged) { if (G.t > 10) C.logged = Uint8Array.from(C.safe); return; }
  if (G.time - C.logT < 8 || G.spike.state === 'planted') return;
  const ch = CZ.map((z, i) => i).filter(i => ctlKey(CZ[i]) && C.safe[i] !== C.logged[i] && G.time - C.since[i] > 1.5);
  if (!ch.length) return;
  C.logT = G.time;
  const nm = v => ch.filter(i => C.safe[i] === v).map(i => CZ[i].n).join('、'), lost = nm(0), got = nm(1);
  for (const i of ch) C.logged[i] = C.safe[i];
  G.v14.ctlN++;
  log(`图权：${[lost && `丢了 ${lost}（可能有人）`, got && `拿到 ${got}（确定没人）`].filter(Boolean).join('；')}`, 'call', team);
}
// 某区域现在在不在我方手里；给了 p 就按他自己处理完的消息算（晚一点才意识到变化）
const ctlIdx = k => SITES.A.zone === k || SITES.B.zone === k ? [CZ_OF[k + ':f'], CZ_OF[k + ':b']] : CZ_OF[k] == null ? [] : [CZ_OF[k]];
function owns(team, k, p) {
  if (!G.ctl) return false;
  const C = G.ctl.T[team];
  return ctlIdx(k).every(i => p && G.time - C.since[i] < procDelay(p) ? !C.safe[i] : !!C.safe[i]);
}
// 从 a 走到 b 的路是不是在我方手里（可疑的格子不超过两成）
function ownsPath(team, a, b, tol = 0.2) {
  const path = findPath(a, b);
  if (!path || !G.ctl) return false;
  const dirt = G.ctl.T[team].dirt; let n = 0, bad = 0, c = a;
  for (const q of path) {
    const k = Math.max(1, Math.ceil(D(c, q)));
    for (let i = 1; i <= k; i++) { const j = WIDX[(lerp(c.y, q.y, i / k) | 0) * MW + (lerp(c.x, q.x, i / k) | 0)]; if (j >= 0) { n++; bad += dirt[j]; } }
    c = q;
  }
  return n > 0 && bad / n <= tol;
}
// 每队手里有几个区域
const ctlCount = team => G.ctl ? G.ctl.T[team].safe.reduce((a, b) => a + b, 0) : 0;
// 中路在谁手里：攻方要看清中路本身，守方只要守住中路靠自己的那一头
function midOwner() {
  if (!G.ctl) return -1;
  const a = owns(G.atk, 'mid'), d = owns(1 - G.atk, 'midtop');
  return a === d ? -1 : a ? G.atk : 1 - G.atk;
}
