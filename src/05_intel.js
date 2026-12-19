// ======================= 情报热度图与图权 =======================
// heat[team][z]：该队估计 z 区域里有多少敌人（所有敌人的概率之和）
// watched[team][z]：该队此刻是否有人看着这个区域（看着却没看到人 = "这里没人"）
// ctrl[z]：图权，>0 偏进攻方，<0 偏防守方
// located[team]：已定位（12 秒内目视/侦察/绊线/枪声）的敌人数

// 每个区域取几个代表点，用来判断"有没有被看着"
const ZONE_PTS = [], ZONE_C = [];
// 先验：没有任何信息时，敌人大概会在哪（按回合时间）
function zonePrior(z, enemyIsAtk, t) {
  const k = ZONES[z].k;
  if (enemyIsAtk) {
    if (t < 12) return { aspawn: 3, Alobby: 2, Blobby: 2, midbot: 2 }[k] || 0.05;
    return { Amain: 2, Bmain: 2, mid: 1.6, Alobby: 1, Blobby: 1, midbot: 0.6, Awin: 0.8, Bgar: 0.8, aspawn: 0.3 }[k] || 0.1;
  }
  if (t < 6) return { dspawn: 3, Aback: 1, Bback: 1, midtop: 1 }[k] || 0.05;
  return { Asite: 2.4, Bsite: 2.4, midtop: 1.2, Alink: 0.7, Blink: 0.7, Aback: 0.5, Bback: 0.5, mid: 0.5, Amain: 0.25, Bmain: 0.25 }[k] || 0.05;
}
function initIntelMaps() {
  const n = ZONES.length;
  G.heat = [new Float32Array(n), new Float32Array(n)];
  G.watched = [new Uint8Array(n), new Uint8Array(n)];
  G.ctrl = new Float32Array(n);
  ZONES.forEach((z, i) => { G.ctrl[i] = z.k === 'aspawn' || z.k === 'Alobby' || z.k === 'Blobby' || z.k === 'midbot' ? 0.6 : z.k === 'dspawn' || z.k.endsWith('site') || z.k.endsWith('back') ? -0.6 : 0; });
  G.located = [0, 0];
  G.intelT = 0;
}
// 静态视线缓存：某格子能看到哪些区域代表点（地图不变，按需计算）
const ZP_FLAT = [], ZP_OF = [];
const visCache = new Map();
function buildIntelStatic() {
  ZONE_PTS.length = 0; ZONE_C.length = 0; ZP_FLAT.length = 0; ZP_OF.length = 0; visCache.clear();
  ZONES.forEach((z, i) => {
    const tiles = [];
    for (let y = z.r[1]; y < z.r[3]; y++) for (let x = z.r[0]; x < z.r[2]; x++) if (zoneOf[y * MW + x] === i && walk(x, y)) tiles.push(P(x + 0.5, y + 0.5));
    const n = Math.min(6, tiles.length), out = [];
    for (let k = 0; k < n; k++) out.push(tiles[Math.floor((k + 0.5) * tiles.length / n)]);
    ZONE_PTS.push(out);
    ZONE_C.push(P((z.r[0] + z.r[2]) / 2, (z.r[1] + z.r[3]) / 2));
  });
  ZONE_PTS.forEach((pts, i) => pts.forEach(q => { ZP_FLAT.push(q); ZP_OF.push(i); }));
}
buildIntelStatic();
function tileVis(x, y) {
  const k = (y | 0) * MW + (x | 0);
  let v = visCache.get(k);
  if (!v) {
    v = new Uint8Array(ZP_FLAT.length);
    const cx = (x | 0) + 0.5, cy = (y | 0) + 0.5;
    for (let j = 0; j < ZP_FLAT.length; j++) { const q = ZP_FLAT[j]; v[j] = D2(cx, cy, q.x, q.y) < 26 * 26 && losGrid(cx, cy, q.x, q.y) ? 1 : 0; }
    visCache.set(k, v);
  }
  return v;
}
function computeWatched(team, W) {
  W.fill(0);
  const cnt = new Uint8Array(ZONES.length);
  for (const p of G.players) {
    if (!p.alive || p.team !== team || G.time < p.blindUntil) continue;
    const v = tileVis(p.x, p.y);
    cnt.fill(0);
    for (let j = 0; j < v.length; j++) if (v[j] && !W[ZP_OF[j]]) { const q = ZP_FLAT[j]; if (!G.smokes.length || !smokeBlocks(p.x, p.y, q.x, q.y)) cnt[ZP_OF[j]]++; }
    for (let i = 0; i < ZONES.length; i++) if (cnt[i] >= Math.max(1, Math.ceil(ZONE_PTS[i].length * 0.4))) W[i] = 1;
  }
}
const PRECISE = { seen: 1, recon: 1, wire: 1, shot: 1 };
function intelStep() {
  if (!G.heat) initIntelMaps();
  const n = ZONES.length;
  for (const team of [0, 1]) {
    const W = G.watched[team], H = G.heat[team];
    computeWatched(team, W);
    H.fill(0);
    const enemyIsAtk = team !== G.atk;
    const prior = new Float32Array(n);
    let ps = 0;
    for (let i = 0; i < n; i++) { prior[i] = W[i] ? 0 : zonePrior(i, enemyIsAtk, G.t); ps += prior[i]; }
    let loc = 0;
    for (const e of G.players) {
      if (!e.alive || e.team === team) continue;
      const c0 = G.intel[team].c.get(e.id), c = c0 ? knownTeam(c0) : null;
      const age = c ? G.time - c.t : 99;
      if (c && (PRECISE[c.src] ? age < 12 : age < 6)) loc++; // 脚步声也算（位置有误差）
      let w = 0;
      if (c && age < 14) {
        const z = zoneOf[(c.y | 0) * MW + (c.x | 0)];
        w = clamp(1 - age / 14, 0, 1) * (c.src === 'heard' ? 0.75 : 1);
        if (z >= 0) {
          // 这个位置正被看着却没看到人 → 他已经离开了
          if (W[z] && age > 1) w *= 0.25;
          H[z] += w;
        } else w = 0;
      }
      if (ps > 0) for (let i = 0; i < n; i++) H[i] += (1 - w) * prior[i] / ps;
    }
    G.located[team] = loc;
  }
  // 图权：区域里的人 + 视野
  for (let i = 0; i < n; i++) {
    let a = 0, d = 0;
    for (const p of G.players) {
      if (!p.alive) continue;
      if (zoneOf[(p.y | 0) * MW + (p.x | 0)] === i) { if (p.team === G.atk) a += 1; else d += 1; }
    }
    a += G.watched[G.atk][i] * 0.5; d += G.watched[1 - G.atk][i] * 0.5;
    if (a + d > 0) {
      const target = (a - d) / (a + d);
      G.ctrl[i] += (target - G.ctrl[i]) * 0.12;
    }
  }
}
// 某些区域的敌人估计总和
const heatSum = (team, keys) => keys.reduce((s, k) => s + G.heat[team][ZK[k]], 0);
const ctrlOf = k => G.ctrl[ZK[k]];
// 敌人估计最多的区域（用于战术板）
function hotZones(team, n = 3) {
  return [...G.heat[team]].map((v, i) => ({ i, v })).filter(o => o.v >= 0.6).sort((a, b) => b.v - a.v).slice(0, n);
}
// 某些区域里最近 maxAge 秒内有情报的敌人数
function contactsIn(team, keys, maxAge) {
  const zs = keys.map(k => ZK[k]);
  return contactsOf(team, maxAge).filter(c => zs.includes(zoneOf[(c.y | 0) * MW + (c.x | 0)])).length;
}
