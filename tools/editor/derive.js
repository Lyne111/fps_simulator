// 自动推算 AI 要用的位置：只看地形、区域、下包区、前点、缺口、出生区和必争区的框，其余都算出来。
// 调用前要先 applyMapData 这张图（还没有关键点时用 roughSites 顶着），返回 { err } 或 { sites, mid, control, save, nav, linkAtk, contest }
const r1 = v => Math.round(v * 10) / 10, rp = p => P(r1(p.x), r1(p.y)), idxOf = p => (p.y | 0) * MW + (p.x | 0);
const tilesOf = k => WALK.filter(w => zoneOf[w.k] >= 0 && ZONES[zoneOf[w.k]].k === k);
const centroid = L => P(L.reduce((s, p) => s + p.x, 0) / L.length, L.reduce((s, p) => s + p.y, 0) / L.length);
const minBy = (L, f) => { let b = null, bv = Infinity; for (const q of L) { const v = f(q); if (v < bv) { bv = v; b = q; } } return b; };
const stepsFrom = p => N8.filter(([dx, dy]) => { const x = p.x | 0, y = p.y | 0; return walk(x + dx, y + dy) && (!dx || !dy || (walk(x + dx, y) && walk(x, y + dy))); }).map(([dx, dy]) => P((p.x | 0) + dx + 0.5, (p.y | 0) + dy + 0.5));
// 从 p 顺着 m（到源头的时间）一路走回源头
function downhill(m, p) {
  const o = [p]; let c = p;
  for (let n = 0; n < 400; n++) { const q = minBy(stepsFrom(c), s => m[idxOf(s)]); if (!q || m[idxOf(q)] >= m[idxOf(c)]) break; o.push(q); c = q; }
  return o;
}
function along(path, dist) { let l = 0; for (let i = 1; i < path.length; i++) { l += D(path[i - 1], path[i]); if (l >= dist) return path[i]; } return path[path.length - 1]; }
// 一批格子拆成互不重叠的长方形；外框
function rectsOf(L) {
  const left = new Set(L.map(idxOf)), out = [];
  for (const i of [...left].sort((a, b) => a - b)) {
    if (!left.has(i)) continue;
    let w = 1, h = 1; while (left.has(i + w) && (i + w) % MW) w++;
    for (;;) { let ok = true; for (let x = 0; x < w; x++) if (!left.has(i + h * MW + x)) { ok = false; break; } if (!ok) break; h++; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) left.delete(i + y * MW + x);
    out.push([i % MW, (i / MW) | 0, i % MW + w, ((i / MW) | 0) + h]);
  }
  return out;
}
const bbox = L => [Math.min(...L.map(p => p.x | 0)), Math.min(...L.map(p => p.y | 0)), Math.max(...L.map(p => p.x | 0)) + 1, Math.max(...L.map(p => p.y | 0)) + 1];
// 两片格子相接的地方，分成一段一段；中点落在 to 那一侧，dir 从 from 指向 to
function doors(from, to) {
  const F = new Set(from.map(idxOf)), cells = [];
  for (const q of to) { let x = 0, y = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (F.has(idxOf(q) + dy * MW + dx)) { x -= dx; y -= dy; } if (x || y) cells.push({ q, x, y }); }
  const out = [];
  while (cells.length) {
    const grp = [cells.pop()];
    for (let i = 0; i < grp.length; i++) for (let j = cells.length - 1; j >= 0; j--) if (D(grp[i].q, cells[j].q) < 1.5) grp.push(...cells.splice(j, 1));
    const c = centroid(grp.map(o => o.q)), x = grp.reduce((s, o) => s + o.x, 0), y = grp.reduce((s, o) => s + o.y, 0);
    out.push({ L: grp.map(o => o.q), at: walkP(c.x, c.y) && grp.some(o => D(o.q, c) < 0.8) ? c : minBy(grp.map(o => o.q), q => D(q, c)), dir: Math.abs(x) > Math.abs(y) ? P(Math.sign(x), 0) : P(0, Math.sign(y) || 1) });
  }
  return out;
}
// 互相隔开地挑 n 个，分数低的先挑
function pickApart(L, score, n, gap, used = []) {
  const out = []; for (const q of L.map(q => ({ q, s: score(q) })).sort((a, b) => a.s - b.s)) { if (out.length >= n) break; if ([...used, ...out].every(o => D(o, q.q) >= gap)) out.push(q.q); }
  return out;
}
const seenN = (q, L) => { let n = 0; for (const t of L) if (losGrid(q.x, q.y, t.x, t.y)) n++; return n; };
const seesAny = (q, L) => L.some(t => losGrid(q.x, q.y, t.x, t.y));

function derive(d) {
  const miss = ROLES.filter(r => !r.opt && !tilesOf(r.k).length).map(r => r.t);
  if (miss.length) return { err: `刷好这些区域以后才能推算关键点：${miss.join('、')}` };
  for (const k of ['A', 'B']) if (!d.plant[k] || !WALK.some(w => plantZ[w.k] === (k === 'A' ? 1 : 2))) return { err: `框好 ${k} 点的下包区以后才能推算关键点` };
  if (ATK_SPAWN.length < 5 || DEF_SPAWN.length < 5) return { err: '两边出生区都站得下 5 个人以后才能推算关键点' };
  const T = Object.fromEntries(ROLES.map(r => [r.k, tilesOf(r.k)])), { a, d: df } = arrive();
  const cut = WALK.find(w => zoneOf[w.k] >= 0 && a[w.k] > 1e6); if (cut) return { err: `${ZONES[zoneOf[cut.k]].n} 有地面走不到，接通以后才能推算关键点` };
  const own = path => d.man[path] && typeof d.man[path] === 'object' ? copy(d.man[path]) : null, zn = k => ZONES[ZK[k]].n;
  // ---- 入口 ----
  const door = (from, to, m) => {
    const L = doors(from, to); if (L.length) return minBy(L, o => Math.min(...o.L.map(q => m[idxOf(q)])));
    const f = timeMap(from), q = minBy(to, t => f[idxOf(t)]), p = downhill(f, q)[1] || q; // 没有直接相接：取最近的一格
    return { L: [q], at: q, dir: Math.abs(q.x - p.x) > Math.abs(q.y - p.y) ? P(Math.sign(q.x - p.x), 0) : P(0, Math.sign(q.y - p.y) || 1) };
  };
  const mo = door(T.midtop, T.mid, a), mch = own('mid.choke') || rp(mo.at), noTop = timeMap(ATK_SPAWN, new Set(T.midtop.map(idxOf))), outMid = downhill(noTop[idxOf(mch)] < 1e6 ? noTop : a, mch);
  const mid = { choke: mch, dir: mo.dir, forward: { pos: rp(along(outMid, 2.5)), aim: rp(along(outMid, 6.5)) } };
  const sites = {}, W = {};
  for (const k of ['A', 'B']) {
    const site = T[k + 'site'], inS = new Set(site.map(idxOf)), v = k === 'A' ? 1 : 2, pl = WALK.filter(w => plantZ[w.k] === v), fr = MAP.front ? pl.filter(w => MAP.front[k].some(r => inRect(w, r))) : pl, core = fr.length ? fr : pl;
    const aOut = timeMap(ATK_SPAWN, inS), dOut = timeMap(DEF_SPAWN, inS), c0 = centroid(core);
    const center = own(`sites.${k}.center`) || rp(minBy(core, q => D(q, c0) + (crowdScore(q.x | 0, q.y | 0) > 3 ? 2 : 0)));
    const ent = {}, w = W[k] = { site, pl, core };
    for (const e of ['main', 'link']) {
      const o = door(site, T[k + e], aOut[idxOf(T[k + e][0])] < 1e6 ? aOut : a), choke = own(`sites.${k}.entries.${e}.choke`) || rp(o.at), out = downhill(aOut[idxOf(choke)] < 1e6 ? aOut : a, choke), inn = P(choke.x - o.dir.x * 3.5, choke.y - o.dir.y * 3.5);
      const see = site.filter(q => D(q, choke) > 1.5 && losGrid(q.x, q.y, choke.x, choke.y));
      w[e] = { out, from: timeMap([choke]) };
      ent[e] = { choke, staging: null, flash: rp(minBy(see.length ? see : site, q => D(q, inn))), name: zn(k + e), defSmoke: rp(along(out, 3.5)), dir: o.dir };
    }
    // 集合点：退到包点里看不到的地方
    const hid = (out, near) => { let l = 0; for (let i = 1; i < out.length; i++) { l += D(out[i - 1], out[i]); if (l >= near && !seesAny(out[i], site)) return out[i]; } return along(out, 12); };
    ent.main.staging = rp(hid(w.main.out, 5));
    const top = w.link.out.findIndex(q => (zoneAt(q.x, q.y) || {}).k === 'midtop'), low = w.link.out.findIndex(q => ['mid', 'midbot'].includes((zoneAt(q.x, q.y) || {}).k));
    w.linkAtk = top < 0 || (low >= 0 && low < top); // 攻方不用穿过守方那段中路就能进小道
    ent.link.staging = rp(w.linkAtk ? hid(w.link.out, 7) : along(outMid, 3));
    // ---- 守方回来的口 ----
    const homes = ['back', 'short', ...(w.linkAtk ? [] : ['link'])].map(q => k + q).concat('midtop', 'dspawn');
    const ways = homes.filter(q => T[q].length).flatMap(q => { const L = doors(site, T[q]); return L.length ? [minBy(L, o => dOut[idxOf(o.at)])] : []; }).filter(o => dOut[idxOf(o.at)] < 1e6).sort((p, q) => dOut[idxOf(p.at)] - dOut[idxOf(q.at)]).slice(0, 3);
    const retake = ways.map(o => rp(along(downhill(dOut, o.at), 3.5)));
    if (!retake.length) return { err: `守方没有路能进 ${k} 点：${k} 后巷要和包点相接` };
    // ---- 进攻烟：有缺口就挑封住以后暴露最少的两个，没有就封守方回来的口 ----
    const G2 = MAP.gaps ? MAP.gaps[k].map(g => copy(g.at)) : [];
    let two = [ways[0].at, ways[1] ? ways[1].at : ent.link.choke];
    if (G2.length > 1) { let bv = Infinity; for (let i = 0; i < G2.length; i++) for (let j = i + 1; j < G2.length; j++) { const f = frontSeen(k, [G2[i], G2[j]]).frac; if (f < bv) { bv = f; two = [G2[i], G2[j]]; } } }
    else if (G2.length) two = [G2[0], two[0]];
    two.sort((p, q) => D(q, ent.link.choke) - D(p, ent.link.choke));
    const rest = pl.filter(q => !core.includes(q)), worth = q => -Math.min(coverScore(q.x | 0, q.y | 0), 2) * 0.5 + (crowdScore(q.x | 0, q.y | 0) > 5 ? 3 : 0);
    const plantSpots = pickApart(core, q => worth(q) + D(q, center) * 0.05, rest.length ? 3 : 4, 4); if (rest.length) plantSpots.push(minBy(rest, q => worth(q) + D(q, centroid(rest)) * 0.1));
    sites[k] = {
      key: k, zone: k + 'site', rect: bbox(site), center, entries: ent, smokes: { back: rp(two[0]), link: rp(two[1]) }, retake,
      recon: rp(minBy(site.filter(q => D(q, center) < 5).concat([center]), q => -seenN(q, site))), approach: ['site', 'main', 'lobby', 'link'].map(q => k + q),
      plantSpots: plantSpots.map(q => rp(q)), forward: { pos: rp(along(w.main.out, 2.5)), aim: rp(along(w.main.out, 6.5)) },
    };
  }
  const linkAtk = W.A.linkAtk && W.B.linkAtk;
  clearObj(SITES); Object.assign(SITES, copy(sites)); clearObj(MID); Object.assign(MID, copy(mid)); // 下面要用游戏的函数量架位

  // 大道集合点用游戏自己的算法，图上标的就是实际用的
  HOLDS = { A: { main: [], link: [] }, B: { main: [], link: [] } }; const nv = MAP.nav; MAP.nav = null; fixStaging(); MAP.nav = nv; for (const k of ['A', 'B']) sites[k].entries.main.staging = copy(SITES[k].entries.main.staging);
  HOLDS = null;

  // ---- 控图位：贴着掩体，看得到前面 4–9 格的路，对面能看到这里的地方要少 ----
  const control = {}, ctlOf = (k, target, foe, lo) => {
    const m = timeMap([target]), run = RULES.runSpeed;
    let L = T[k].filter(q => { const l = m[idxOf(q)] * run; return l > lo && l < 18 && coverScore(q.x | 0, q.y | 0) >= 1 && crowdScore(q.x | 0, q.y | 0) <= 5; }); if (!L.length) L = T[k];
    const view = q => { const p = downhill(m, q); let l = 0, best = [p[Math.min(1, p.length - 1)], 0]; for (let i = 1; i < p.length; i++) { l += D(p[i - 1], p[i]); if (losGrid(q.x, q.y, p[i].x, p[i].y)) best = [p[i], l]; } return best; };
    const q = minBy(L, q => { const [, l] = view(q); return Math.abs(clamp(l, 4, 9) - l) * 0.5 + seenN(q, foe) / Math.max(1, foe.length) * 14 - Math.min(coverScore(q.x | 0, q.y | 0), 3) * 0.3 + Math.max(0, a[idxOf(q)] - df[idxOf(q)]) * 0.8; });
    control[k] = { pos: rp(q), aim: rp(view(q)[0]) };
  };
  const near = (L, m, lo, hi) => L.filter(q => { const l = m[idxOf(q)] * RULES.runSpeed; return l >= lo && l <= hi; });
  const sideDoor = k => door(T[k], T.mid, a).at, fromMid = timeMap([mch]);
  for (const k of ['A', 'B']) ctlOf(k + 'main', sites[k].entries.main.choke, W[k].site, 9);
  ctlOf('mid', mch, T.midtop, 10);
  for (const k of ['Awin', 'Bgar']) ctlOf(k, sideDoor(k), T.mid.filter(q => D(q, sideDoor(k)) > 3), 4);

  // ---- 保枪点：离两个包点远、四下里看得到的地方少的角落 ----
  const siteT = timeMap([sites.A.center, sites.B.center]);
  const nook = (k, n, used) => pickApart(T[k], q => tilesFrom(q.x, q.y).length - coverScore(q.x | 0, q.y | 0) * 8 - siteT[idxOf(q)] * 12, n, 6, used);
  const save = { atk: [], def: [] }; for (const [s, k, n] of [['atk', 'Alobby', 1], ['atk', 'Blobby', 1], ['atk', 'aspawn', 2], ['def', 'dspawn', 2], ['def', 'Aback', 1], ['def', 'Bback', 1]]) save[s].push(...nook(k, n, save[s]).map(rp));

  // ---- 架枪范围：避开攻方老远就能看到的格子；太严选不出 5 个架位就放宽 ----
  const holds = {}, avoidFor = (rects, target, max, L, from, lo) => { for (const far of [lo, lo + 3, lo + 7]) { const av = rectsOf(near(L, from, far, 99)); if (genHolds(rects, target, 3, max, 10, av).length >= 5) return av; } return rectsOf(near(L, from, lo + 10, 99)); };
  for (const k of ['A', 'B']) {
    const S = sites[k], rects = rectsOf(W[k].site), lane = [...T[k + 'link'], ...T[k === 'A' ? 'Awin' : 'Bgar']];
    const main = { rects, avoid: avoidFor(rects, S.entries.main.choke, 15, T[k + 'main'], W[k].main.from, 7) }, link = { rects, avoid: avoidFor(rects, S.entries.link.choke, 14, W[k].linkAtk ? lane : T.midtop, W[k].link.from, W[k].linkAtk ? 5 : 0) };
    holds[k] = { main, link, both: [...main.avoid, ...link.avoid] };
  }
  { const rects = rectsOf(T.midtop); holds.mid = { rects, avoid: avoidFor(rects, mch, 11, T.mid, fromMid, 5) }; }

  // ---- 控图和前压的站位范围：目标点往外挪，直到至少有 3 个能站的地方 ----
  const ctrl = {}, span = (L, target, out, region, lo, hi, from0) => {
    let best = null; if (!L.length) return null;
    for (const s of from0) { const t = s ? along(out, s) : target, box = bbox(L), n = genCtrlSpots(box, t, region, lo, hi).length; if (!best || n > best.n) best = { n, c: [box, [t.x, t.y], region, lo, hi] }; if (n >= 3) break; }
    return best.c;
  };
  for (const [k, c, out, from, foe] of [['Amain', sites.A.entries.main.choke, W.A.main.out, W.A.main.from, W.A.site], ['Bmain', sites.B.entries.main.choke, W.B.main.out, W.B.main.from, W.B.site], ['mid', mch, outMid, fromMid, T.midtop]]) {
    const area = rectsOf([...foe, ...near(T[k], from, 0, 4)]);
    ctrl[k] = { hold: span(near(T[k], from, 4, 99).concat(T[k].slice(0, 1)), c, out, area, 3, 13, [3, 4.5, 6, 8, 10]), deep: span(near(T[k], from, 1.5, 9).concat(T[k].slice(0, 1)), c, out, rectsOf(foe), 2, 8, [0, 2, 3.5]), name: zn(k) };
  }
  for (const k of ['Awin', 'Bgar']) { const t = sideDoor(k), m = timeMap([t]), back = downhill(a, t); ctrl[k] = { hold: span(T[k], t, back, rectsOf(T.mid), 3, 14, [0, 1.5, 3, 5]), name: zn(k) }; }

  // ---- 其余范围 ----
  const clearExtra = {}, ppRects = {};
  for (const k of ['A', 'B']) {
    const S = sites[k], c = S.entries.main.choke, L = W[k].site.filter(q => coverScore(q.x | 0, q.y | 0) >= 2 && crowdScore(q.x | 0, q.y | 0) <= 6), dark = L.filter(q => !losGrid(q.x, q.y, c.x, c.y));
    clearExtra[k] = pickApart(dark.length >= 3 ? dark : L, q => -Math.min(coverScore(q.x | 0, q.y | 0), 5) - D(q, S.center) * 0.05, 3, 6).map(q => [q.x, q.y]);
    ppRects[k] = ['main', 'link'].map(e => { const N = near(T[k + e], W[k][e].from, 0, 9); return bbox(N.length ? N : T[k + e]); });
  }
  const pool = WALK.filter(w => inRect(w, d.spawnRects.def) && crowdScore(w.x | 0, w.y | 0) <= 3), used = [], defSpawnFor = { A: [], B: [], mid: [] }, to = { A: timeMap([sites.A.center]), B: timeMap([sites.B.center]), mid: fromMid };
  for (let i = 0; i < 3; i++) for (const k of ['A', 'B', 'mid']) { const q = pickApart(pool, p => to[k][idxOf(p)], 1, 1.4, used)[0] || DEF_SPAWN[(i + used.length) % 5]; used.push(q); defSpawnFor[k].push([q.x, q.y]); }
  const out = { sites, mid, control, save, linkAtk, nav: { holds, ctrl, clearExtra, ppRects, danger: [...rectsOf(T.Amain), ...rectsOf(T.Bmain), ...rectsOf(T.mid)], defSpawnFor }, contest: d.contest.map(c => footholds(c, a, df)) };
  for (const path in d.man) { const p = own(path), o = p && getAt(out, path); if (o) Array.isArray(o) ? (o[0] = p.x, o[1] = p.y) : Object.assign(o, p); } // 手动改过的不动
  return out;
}

// ---- 必争区：双方各两个落脚位。攻方的先选；守方的要躲开攻方先架好的枪线 ----
function footholds(c, a, df) {
  const base = { k: c.k, n: c.n, r: c.r, ...(/link$/.test(c.k) ? { ctrl: c.k === 'Alink' ? 'Awin' : 'Bgar' } : {}) }, In = WALK.filter(w => inRect(w, c.r)), Out = WALK.filter(w => !inRect(w, c.r) && stepsFrom(w).some(q => inRect(q, c.r)));
  if (In.length < 8) return base;
  const ways = doors(Out, In).map(o => ({ at: o.at, v: a[idxOf(o.at)] - df[idxOf(o.at)] })).sort((p, q) => p.v - q.v); if (ways.length < 2) return base;
  // 攻方先到的口算攻方的，守方先到的算守方的；全是一方先到时，最靠对方的那个口算对方的
  let atkIn = ways.filter(w => w.v <= 0).map(w => w.at), defIn = ways.filter(w => w.v > 0).map(w => w.at);
  if (!defIn.length) defIn = [atkIn.pop()]; if (!atkIn.length) atkIn = [defIn.shift()];
  const cov = In.filter(w => coverScore(w.x | 0, w.y | 0) >= 1 && crowdScore(w.x | 0, w.y | 0) <= 5), all = cov.length >= 6 ? cov : In;
  const pair = (foeIn, m, other, guns) => {
    const L = all.map(q => ({ q, see: foeIn.map(e => losGrid(q.x, q.y, e.x, e.y)), zone: new Set(In.filter(t => losGrid(q.x, q.y, t.x, t.y))), t: m[idxOf(q)], late: Math.max(0, m[idxOf(q)] - other[idxOf(q)]), lead: clamp(other[idxOf(q)] - m[idxOf(q)], 0, 4), hot: guns.filter(e => losGrid(q.x, q.y, e.x, e.y)).length, cs: Math.min(coverScore(q.x | 0, q.y | 0), 3) }));
    let best = null, bv = -Infinity;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const p = L[i], q = L[j], g = D(p.q, q.q); if (g < 2 || g > 10) continue;
      let u = p.zone.size; for (const t of q.zone) if (!p.zone.has(t)) u++;
      const v = foeIn.filter((_, n) => p.see[n] || q.see[n]).length / foeIn.length * 2 + u / In.length - Math.max(p.t, q.t) * 0.25 - Math.max(p.late, q.late) + Math.min(p.lead, q.lead) * 0.2 - (p.hot + q.hot) * 0.7 + (p.cs + q.cs) * 0.06 + (losGrid(p.q.x, p.q.y, q.q.x, q.q.y) ? 0.3 : 0);
      if (v > bv) { bv = v; best = [p.q, q.q]; }
    }
    return best;
  };
  const aimAt = (q, L) => { const s = L.filter(e => losGrid(q.x, q.y, e.x, e.y) && D(e, q) > 3); if (s.length) return rp(minBy(s, e => D(q, e))); const t = In.filter(w => losGrid(q.x, q.y, w.x, w.y) && D(w, q) > 3); return rp(minBy(t.length ? t : L, w => D(w, L[0]))); };
  const foot = (L, foe) => L.map(q => ({ ...rp(q), aim: aimAt(q, foe) }));
  const A2 = pair(defIn, a, df, []), D2 = A2 && pair(atkIn, df, a, A2); if (!D2) return base;
  // 拿下以后攻方留一个人听动静：离守方来的口近，又不被它直接看到
  const quiet = all.filter(q => !defIn.some(e => losGrid(q.x, q.y, e.x, e.y))), hear = minBy(quiet.length ? quiet : all, q => Math.min(...defIn.map(e => D(q, e))) - coverScore(q.x | 0, q.y | 0) * 0.3);
  return { ...base, atk: foot(A2, defIn), def: foot(D2, atkIn), hear: { atk: { ...rp(hear), aim: aimAt(hear, defIn) } } };
}
// 把推算结果写进文档；算不出来时关键点先清掉，手动改过的坐标留在 man 里，能算了再放回来
function applyDerived(d) {
  // 出生点被墙盖住了就重新排，手动挪过的不动
  for (const s of ['atk', 'def']) if (d[s + 'Spawn'].length < 5 || d[s + 'Spawn'].some((p, i) => !walkP(p.x, p.y) && !d.man[`${s}Spawn.${i}`])) {
    d[s + 'Spawn'] = spreadPts(d, d.spawnRects[s]).map((p, i) => d.man[`${s}Spawn.${i}`] || p);
    const L = s === 'atk' ? ATK_SPAWN : DEF_SPAWN; L.length = 0; L.push(...copy(d[s + 'Spawn']));
  }
  const o = derive(d);
  if (o.err) { d.sites = d.mid = d.control = d.save = d.nav = null; d.contest = d.contest.map(c => ({ k: c.k, n: c.n, r: c.r })); }
  else { const { contest, ...rest } = o; Object.assign(d, rest); d.contest = contest; }
  return o.err || '';
}
