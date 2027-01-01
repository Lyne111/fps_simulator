// ===================== v16.2 两烟一火拿前点 =====================
// 地图写了 gaps / front 才有：算烟封哪几个缺口、火烧哪里，让大道口和前点能下包的格子尽量不被后点看到。
// 算法和沙盒的 frontSeen 一样，只看地形，不用随机数；同一张图、同样的道具只算一次。
const SEAL_LOW = 0.1; // 两颗烟封完，前点还会被看到的不到一成：火留到下包后
let sealMap = null, sealMemo = {};
// 大道口和前点的下包格 × 后点那边能看到它的格子。byLink：自己人从小道进，那一片不算守方的枪位，也不往小道口扔烟
function sealBase(k, byLink) {
  if (sealMap !== MAP) { sealMap = MAP; sealMemo = {}; }
  const id = k + byLink; if (sealMemo[id]) return sealMemo[id];
  const S = SITES[k], L = S.entries.link, v = k === 'A' ? 1 : 2, home = new Set([S.zone, k + 'back', k + 'short', k + 'tun', 'midtop', 'dspawn', ...(MAP.linkAtk ? [] : [k + 'link'])]);
  if (byLink) for (const q of [L.choke, L.staging]) { const z = zoneAt(q.x, q.y); if (z && z.k !== S.zone) home.delete(z.k); }
  const pl = [], eyes = [], pairs = [], cand = [];
  for (const w of WALK) {
    if (D(w, S.entries.main.choke) < 3.5 || (byLink && D(w, L.choke) < 2.5) || (inFrontOf(w, k) && plantZ[w.k] === v)) pl.push(w); // 进门那一段也算：有的缺口正对着大道口
    else if (!inFrontOf(w, k)) { const z = zoneAt(w.x, w.y); if (z && home.has(z.k)) eyes.push(w); }
    if (MAP.gaps[k].some(g => D(g.at, w) < 3.5) && !(byLink && D(L.choke, w) < 3)) cand.push(P(w.x, w.y));
  }
  for (const pc of PERCHES) { if (keyHome(k, pc)) eyes.push({ x: pc.x, y: pc.y, k: (pc.y | 0) * MW + (pc.x | 0) }); } // v16.3 踩在矮墙上的人也看得到前点
  pl.forEach((p, i) => eyes.forEach((e, j) => { if (losGrid(e.x, e.y, p.x, p.y)) pairs.push([i, j, p, e]); }));
  // 每条枪线占一位：烟挡掉哪些、火赶走哪些。半径按小一点算，扔歪一点也够
  const W = (pairs.length + 31) >> 5, bits = f => { const m = new Uint32Array(W); pairs.forEach((q, i) => { if (f(q)) m[i >> 5] |= 1 << (i & 31); }); return m; };
  for (const c of cand) c.cut = bits(q => segDist(c.x, c.y, q[2].x, q[2].y, q[3].x, q[3].y) < UTIL.smoke.r * 0.8);
  const fires = eyes.filter(e => (Math.floor(e.x) + Math.floor(e.y)) % 2 === 0).map(e => { const o = P(e.x, e.y); o.cut = bits(q => D(e, q[3]) < UTIL.molly.r * 0.9); return o; }).filter(o => o.cut.some(x => x));
  return sealMemo[id] = { pl, pairs, cand, fires, W, memo: {} };
}
const bitN = x => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
// 还剩几成格子会被看到
function sealFrac(B, L) {
  const seen = new Uint8Array(B.pl.length); let c = 0;
  B.pairs.forEach((q, i) => { if (!seen[q[0]] && !L.some(o => o.cut[i >> 5] >>> (i & 31) & 1)) { seen[q[0]] = 1; c++; } });
  return B.pl.length ? c / B.pl.length : 0;
}
// 已经有 base 挡着，再挑 nS 颗烟。先按剩下的枪线条数筛，再从最好的里面比还剩几成
function sealPick(B, nS, base) {
  const { W } = B, all = new Uint32Array(W).fill(~0), top = [];
  if (B.pairs.length & 31) all[W - 1] = (1 << (B.pairs.length & 31)) - 1;
  for (const o of base) for (let w = 0; w < W; w++) all[w] &= ~o.cut[w];
  const put = (n, s) => { if (top.length < 12 || n < top[top.length - 1].n) { top.push({ n, s }); top.sort((a, b) => a.n - b.n); if (top.length > 12) top.pop(); } };
  const one = B.cand.map(c => { let n = 0; for (let w = 0; w < W; w++) n += bitN(all[w] & ~c.cut[w]); return { c, n }; }).sort((a, b) => a.n - b.n);
  if (nS === 1) for (const o of one.slice(0, 12)) put(o.n, [o.c]);
  else if (nS > 1) one.slice(0, 30).forEach((o, i) => { for (let j = i + 1; j < one.length; j++) { const d = one[j].c.cut, e = o.c.cut; let n = 0; for (let w = 0; w < W; w++) n += bitN(all[w] & ~e[w] & ~d[w]); put(n, [o.c, one[j].c]); } });
  else put(0, []);
  let best = null; for (const t of top) { t.frac = sealFrac(B, [...base, ...t.s]); if (!best || t.frac < best.frac - 1e-9) best = t; }
  return best;
}
// 用 nS 颗烟，要不要再配一颗火。返回 { smokes, fire, f0 不封时, f1 只有这几颗烟, f2 烟加火 }。烟和火一起挑：有火管着一个口，烟就能去封别的
function sealPlan(k, nS, fire, byLink) {
  const B = sealBase(k, byLink), id = nS + '|' + fire; if (B.memo[id]) return B.memo[id];
  const f0 = sealFrac(B, []), a = sealPick(B, nS, []);
  if (!fire || a.frac < SEAL_LOW) return B.memo[id] = { smokes: a.s, fire: null, f0, f1: a.frac, f2: a.frac };
  let b = null, at = null; for (const e of B.fires) { const r = sealPick(B, nS, [e]); if (!b || r.frac < b.frac - 1e-9 || (r.frac < b.frac + 1e-9 && r.n < b.n)) { b = r; at = e; } }
  if (!b || b.frac > a.frac - 0.05) return B.memo[id] = { smokes: a.s, fire: null, f0, f1: a.frac, f2: a.frac };
  return B.memo[id] = { smokes: b.s, fire: P(at.x, at.y), f0, f1: sealFrac(B, b.s), f2: b.frac };
}
const gapNames = (k, pts, r) => MAP.gaps[k].filter(g => pts.some(q => D(q, g.at) < r)).map(g => g.name);
// 分派：烟由离得近、手里有的人分着扔。返回 false = 这张图没有缺口数据，照旧扔
function sealThrow(br, team, ps, site, byLink, nMax, fire) {
  if (!MAP.gaps || !MAP.front) return false;
  const left = new Map(ps.map(p => [p.id, p.util.smoke || 0])), nS = Math.min(nMax, [...left.values()].reduce((a, b) => a + b, 0));
  const fp = fire && ps.find(p => p.util.molly > 0 && !p.utilReq.some(u => u.type === 'molly')), igl = byId(G.igl[team]), V = G.v162, now = G.time;
  // 火：知道前点近处有人就先烧他；没有消息就烧还能看进来的枪位；两颗烟已经封得够好就留着
  const near = fp && contactsFor(igl.alive ? igl : ps[0], 6).filter(q => inFrontOf(q, site)).sort((a, b) => b.t - a.t)[0], X = sealPlan(site, nS, !!fp && !near, byLink);
  let land = now; const cnt = new Map(), th = [];
  for (const at of X.smokes) {
    const p = ps.filter(q => left.get(q.id) > 0 && D(q, at) < 33).sort((a, b) => (cnt.get(a.id) || 0) - (cnt.get(b.id) || 0) || (b.role === 'ctrl') - (a.role === 'ctrl') || D(a, at) - D(b, at))[0];
    if (!p) continue;
    const t = now + (cnt.get(p.id) || 0) * 0.45; cnt.set(p.id, (cnt.get(p.id) || 0) + 1); left.set(p.id, left.get(p.id) - 1);
    reqUtil(p, 'smoke', P(at.x, at.y), t); const u = p.utilReq[p.utilReq.length - 1]; u.seal = true; th.push({ u, d: 0.25 + D(p, at) / 16, at }); land = Math.max(land, t + 0.25 + D(p, at) / 16);
  }
  const names = gapNames(site, X.smokes, 3.2), open = MAP.gaps[site].filter(g => !names.includes(g.name) && !(byLink && D(g.at, SITES[site].entries.link.choke) < 3)).map(g => g.name);
  let mo = null, why = '';
  if (fp) {
    if (near) { mo = P(near.x, near.y); why = '前点近处有人，火先烧他'; V.fNear = (V.fNear || 0) + 1; }
    else if (X.f1 < SEAL_LOW) V.fKeep = (V.fKeep || 0) + 1;
    else if (X.fire) { mo = X.fire; why = `火烧${zoneName(mo.x, mo.y)}还能看进来的枪位`; V.fGap = (V.fGap || 0) + 1; }
  }
  V.seal = (V.seal || 0) + 1; V.f0 = (V.f0 || 0) + X.f0; V.f1 = (V.f1 || 0) + X.f1; V.f2 = (V.f2 || 0) + (mo && mo === X.fire ? X.f2 : X.f1);
  return { land, th, fp, mo, why, names, open, X };
}
// 开打时的烟和火。火要等人快露头时才落地：只烧 7 秒，扔早了人还没进去就灭了
function sealExec(br, team, ps, byLink, rush) {
  const r = sealThrow(br, team, ps, br.site, byLink, rush ? 1 : 2, true); if (!r) return null;
  if (r.names.length || r.mo) {
    const a = [r.names.length ? `烟封${r.names.join('、')}` : '', r.mo ? r.why : ''].filter(Boolean);
    voiceCall(team, a.map(s => s.replace('还能看进来的枪位', '')).join('，'));
    log(`进攻方拿 ${br.site} 前点：${a.join('；')}（大道口和前点会被看到的地方 ${Math.round(r.X.f0 * 100)}% → ${Math.round((r.mo && r.mo === r.X.fire ? r.X.f2 : r.X.f1) * 100)}%）${!r.mo && r.fp ? '，烟已经封得够严，火留到下包后' : r.open.length && !r.mo ? `，${r.open.join('、')}没封，要架住` : ''}`, 'call', team);
  }
  return r;
}
// 知道第一个人什么时候露头（T）以后，定烟和火的出手时间：烟在露头前半秒落地，火紧跟着。扔早了，人还在清点烟就散了
function sealTime(br, r, T) {
  if (!r) return;
  r.th.forEach((h, i) => { h.u.time = Math.max(h.u.time, T - 0.5 - i * 0.2 - h.d); });
  if (r.mo) { const d = 0.25 + D(r.fp, r.mo) / 16; reqUtil(r.fp, 'molly', r.mo, Math.max(G.time + 0.2, T - 0.2 - d)); if (r.fp.utilReq.length) r.fp.utilReq[r.fp.utilReq.length - 1].seal = true; }
  br.seal = { site: br.site, r: G.round, at: r.th.map(h => ({ x: h.at.x, y: h.at.y, t: h.u.time + h.d })) };
}
// 开打以后：一交火，还没扔的烟火马上扔；烟快散了、包还没下，手里还有烟就补同一个口
function sealTick(br, team, ps) {
  const X = br.seal, now = G.time; if (!X || X.r !== G.round || X.site !== br.site) return;
  if (br.exec.hot && !X.hot) { X.hot = true; for (const p of ps) for (const u of p.utilReq) if (u.seal && u.time > now) u.time = now + (u.type === 'molly' ? 0.4 : 0); }
  if (now < (X.next || 0) || !ps.some(p => inFrontOf(p, br.site))) return;
  for (const s of X.at) {
    const on = G.smokes.find(q => q.on && q.team === team && D(q, s) < 2), p = ps.filter(q => q.util.smoke > 0 && D(q, s) < 33 && !q.planting && !canSeeAnyEnemy(q)).sort((a, b) => D(a, s) - D(b, s))[0];
    if (!p) return;
    if (now < s.t + 1 || (on && on.t1 - now > 0.6 + D(p, s) / 16) || ps.some(q => q.utilReq.some(u => u.type === 'smoke'))) continue;
    reqUtil(p, 'smoke', P(s.x, s.y), now); s.t = now + 0.25 + D(p, s) / 16; X.next = now + 1; G.v162.re = (G.v162.re || 0) + 1;
    const n = gapNames(br.site, [s], 3.2).join('、') || zoneName(s.x, s.y);
    say(team, p, `${n}的烟快没了，我补一颗`, 'self'); log(`${p.name} 看${n}的烟要散了、包还没下 → 再补一颗`, 'call', team); return;
  }
}
// 统计：开打后、下包前，攻方有多少人是在前点被后点隔着缺口打死的
function sealKill(t, src) {
  const br = G.brains && G.brains[t.team]; if (!MAP.gaps || !br || t.team !== G.atk || br.phase !== 'exec' || G.spike.state === 'planted' || !src || src.team === t.team) return;
  const V = G.v162; V.xd = (V.xd || 0) + 1;
  if (inFrontOf(src, br.site)) return;
  const g = MAP.gaps[br.site].find(q => segDist(q.at.x, q.at.y, src.x, src.y, t.x, t.y) < 1.6); if (g) V.xg = (V.xg || 0) + 1;
}
