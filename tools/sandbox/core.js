// 沙盒和 mapcheck 共用的量法。全部用游戏里的真实函数。
// 有意留的枪线：在小道里能架中路口（只看得到中路门口那几格，中路里面看不到）
const SIGHT_OK = { frac: 0.12, pair: 0.01, link: 0.15 };
function zoneTiles() {
  const T = {};
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (walk(x, y)) { const z = zoneAt(x, y); if (z) (T[z.k] = T[z.k] || []).push(P(x + 0.5, y + 0.5)); }
  return T;
}
function crossSight(T = zoneTiles()) {
  const ks = Object.keys(T), out = [];
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
    const a = T[ks[i]], b = T[ks[j]];
    if (a.some(p => b.some(q => D(p, q) < 1.1))) continue;
    const sa = new Set(), sb = new Set(); let n = 0, mx = 0, far = null;
    a.forEach((p, u) => b.forEach((q, v) => { if (losGrid(p.x, p.y, q.x, q.y)) { n++; sa.add(u); sb.add(v); const d = D(p, q); if (d > mx) { mx = d; far = [p, q]; } } }));
    if (!n) continue;
    const fa = sa.size / a.length, fb = sb.size / b.length, pr = n / a.length / b.length;
    out.push({ a: ks[i], b: ks[j], fa, fb, pr, mx, far, bad: !/tun$/.test(ks[i]) && !/tun$/.test(ks[j]) && pr > SIGHT_OK.pair && Math.max(fa, fb) > SIGHT_OK.frac && !(/link$/.test(ks[i]) && ks[j] === 'mid' && fb <= SIGHT_OK.link) && !(MAP.sightOk || []).includes(ks[i] + '-' + ks[j]) });
  }
  return out.sort((x, y) => y.pr - x.pr);
}
const selfSight = t => { let n = 0; for (const p of t) for (const q of t) if (losGrid(p.x, p.y, q.x, q.y)) n++; return n / t.length / t.length; };
const inFront = (k, q) => (MAP.front ? MAP.front[k].some(r => inRect(q, r)) : halfAt(q.x, q.y) === 'f');
// 烟挡不挡：和游戏里的 smokeBlocks 同一个半径
const smkCut = (S, p, q) => S.some(s => segDist(s.x, s.y, p.x, p.y, q.x, q.y) < UTIL.smoke.r * 0.9);
// 站在 e、面朝 face 的人看得到哪些格子，规则和游戏的 see 一样：有视线、烟没挡住、在面前约 110 度里（2 格内不管朝哪都看得到）
// on = 现在看得到，off = 转过身才看得到；low = 踩在矮墙上的人也算站位
// 游戏里人有宽度（v18.6 bodySeen）：站在格子边上的人，肩膀可能先露出来；这里按格子中心画，只差半格以内
const seesPt = (S, e, w) => D(e, w) < 60 && losGrid(e.x, e.y, w.x, w.y) && (D(e, w) < 1.4 || !smkCut(S, e, w));
const inFov = (e, face, w) => D(e, w) < 2 || Math.abs(adiff(face, ang(e, w))) < FOV_HALF;
function eyeView(e, face, S, low = []) {
  const o = { on: [], off: [], low: [] };
  for (const i of tilesFrom(e.x, e.y)) { const w = WALK[i]; if (seesPt(S, e, w)) (inFov(e, face, w) ? o.on : o.off).push(w); }
  for (const w of low) if (D(e, w) > 0.1 && seesPt(S, e, w)) o.low.push({ x: w.x, y: w.y, on: inFov(e, face, w), head: headOnly(e, w) });
  return o;
}
// 没指定朝向时：朝看得到最多格子的方向
function bestFace(e, S) {
  const L = [...tilesFrom(e.x, e.y)].map(i => WALK[i]).filter(w => seesPt(S, e, w)); let b = 0, bn = -1;
  for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12, n = L.filter(w => inFov(e, a, w)).length; if (n > bn) { bn = n; b = a; } }
  return b;
}
// 前点能下包的格子里，有多少还会被前点以外、守方那一侧看到
// fires：火里站不了人，那些格子不算枪位
function frontSeen(k, smokes, fires = []) {
  const S = SITES[k], v = k === 'A' ? 1 : 2, pl = [], eyes = [], home = [S.zone, k + 'back', k + 'short', 'midtop', 'dspawn', ...(MAP.linkAtk ? [] : [k + 'link'])]; // 小道在攻方那一侧的图（雾林站）不算小道
  for (const w of WALK) {
    if (inRect(w, S.rect) && inFront(k, w)) { if (plantZ[w.k] === v) pl.push(w); continue; }
    const z = zoneAt(w.x, w.y); if (z && home.includes(z.k) && fires.every(m => D(m, w) >= UTIL.molly.r)) eyes.push(w);
  }
  const seen = pl.filter(p => eyes.some(e => losGrid(e.x, e.y, p.x, p.y) && !smkCut(smokes, e, p)));
  return { pl, seen, eyes, frac: pl.length ? seen.length / pl.length : 0 };
}
// 从 pts 跑到每一格的秒数；block 里的格子当成墙。Dijkstra（八方向，不穿墙角）
function timeMap(pts, block) {
  const o = new Float64Array(MW * MH); // 要用双精度：单精度存回去会比算出来的大，永远松弛不完
  o.fill(1e9); const h = [];
  const push = (i, f) => { h.push([f, i]); let k = h.length - 1; while (k) { const p = (k - 1) >> 1; if (h[p][0] <= h[k][0]) break; [h[p], h[k]] = [h[k], h[p]]; k = p; } };
  const pop = () => { const t = h[0], e = h.pop(); if (h.length) { h[0] = e; let k = 0; for (;;) { let c = k * 2 + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++; if (h[k][0] <= h[c][0]) break; [h[c], h[k]] = [h[k], h[c]]; k = c; } } return t; };
  for (const p of pts) { const i = (p.y | 0) * MW + (p.x | 0); o[i] = 0; push(i, 0); }
  while (h.length) { const [f, i] = pop(); if (f > o[i]) continue; const x = i % MW, y = (i / MW) | 0; for (const [dx, dy, c] of N8) { if (!walk(x + dx, y + dy) || (dx && dy && (!walk(x + dx, y) || !walk(x, y + dy)))) continue; const j = i + dy * MW + dx; if (block && block.has(j)) continue; if (f + c < o[j]) { o[j] = f + c; push(j, f + c); } } }
  for (let i = 0; i < o.length; i++) o[i] /= RULES.runSpeed;
  return o;
}
const arrive = () => ({ a: timeMap(ATK_SPAWN), d: timeMap(DEF_SPAWN) }); // 双方跑到每一格的秒数
// 地形和参考点的问题，每条带一个位置（编辑器里点一下能跳过去）
function mapProblems(cs) {
  const out = [], add = (t, at) => out.push({ t, at }), cell = i => P(i % MW + 0.5, ((i / MW) | 0) + 0.5);
  const seen = new Uint8Array(MW * MH), q = [];
  if (ATK_SPAWN.length && walkP(ATK_SPAWN[0].x, ATK_SPAWN[0].y)) { q.push((ATK_SPAWN[0].y | 0) * MW + (ATK_SPAWN[0].x | 0)); seen[q[0]] = 1; }
  for (let h = 0; h < q.length; h++) for (const o of [1, -1, MW, -MW]) { const j = q[h] + o; if (grid[j] === T_FLOOR && !seen[j]) { seen[j] = 1; q.push(j); } }
  const cut = [], noZone = [];
  for (let i = 0; i < seen.length; i++) if (grid[i] === T_FLOOR) { if (!seen[i]) cut.push(i); if (zoneOf[i] < 0) noZone.push(i); }
  if (cut.length) add(`${cut.length} 格地面走不到`, cell(cut[0]));
  if (noZone.length) add(`${noZone.length} 格地面没有区域名`, cell(noZone[0]));
  const pts = [['中路口', MID.choke], ['中路前顶', MID.forward.pos], ...ATK_SPAWN.map((p, i) => ['攻方出生' + i, p]), ...DEF_SPAWN.map((p, i) => ['守方出生' + i, p])];
  for (const k in CONTROL) pts.push(['控图 ' + k, CONTROL[k].pos]);
  for (const s of ['atk', 'def']) SAVE_SPOTS[s].forEach((p, i) => pts.push(['保枪 ' + s + i, p]));
  if (MAP.nav) for (const k in MAP.nav.defSpawnFor) MAP.nav.defSpawnFor[k].forEach((p, i) => pts.push([`守方开局 ${k}${i}`, P(p[0], p[1])]));
  for (const k of ['A', 'B']) {
    const S = SITES[k];
    pts.push([k + ' 中心', S.center], [k + ' 前顶', S.forward.pos], [k + ' 后口烟', S.smokes.back], [k + ' 小道烟', S.smokes.link], ...S.retake.map((p, i) => [`${k} 回防${i}`, p]), ...S.plantSpots.map((p, i) => [`${k} 下包点${i}`, p]));
    for (const e of ['main', 'link']) for (const f of ['choke', 'staging', 'flash', 'defSmoke']) pts.push([`${k} ${e} ${f}`, S.entries[e][f]]);
  }
  for (const [n, p] of pts) if (!walkP(p.x, p.y)) add(`${n} (${p.x}, ${p.y}) 不能站人`, p);
  for (const c of cs) if (c.bad) add(`${ZONES[ZK[c.a]].n} ↔ ${ZONES[ZK[c.b]].n} 能互相看到：${(c.fa * 100).toFixed(0)}% / ${(c.fb * 100).toFixed(0)}% 的格子，最远 ${c.mx.toFixed(0)}`, c.far[0]);
  return out;
}
function checkMap() {
  const T = zoneTiles(), cs = crossSight(T);
  return { err: mapProblems(cs).map(o => o.t), T, cs };
}
