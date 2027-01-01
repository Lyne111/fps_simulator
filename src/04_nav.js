applyMapData(typeof MAP_SEL !== 'undefined' ? MAP_SEL : 'port'); // 地图文件都读进来以后再选图
// ======================= 导航 / 视线 =======================
const walk = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && grid[y * MW + x] === T_FLOOR;
const walkP = (x, y) => walk(Math.floor(x), Math.floor(y));
const penalty = new Float32Array(MW * MH); // 动态代价（燃烧区）
// 烟的代价按队伍分：敌方烟很贵（尊重烟），己方烟略贵；NAV_TEAM=-1 表示允许穿烟
const smokePen = [new Float32Array(MW * MH), new Float32Array(MW * MH)];
let NAV_TEAM = -1;
let NAV_FIRE = true; // false = 当作没有火来找路，用来比较绕路值不值

const N8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
const gS = new Float32Array(MW * MH), parS = new Int32Array(MW * MH), stampS = new Uint32Array(MW * MH), closedS = new Uint32Array(MW * MH);
let navGen = 0;
// 墙边代价：让路径不要贴墙走
const wallCost = new Float32Array(MW * MH);
function buildWallCost() {
  wallCost.fill(0);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (!walk(x, y)) continue;
    let c = 0;
    for (const [dx, dy] of N8) if (!walk(x + dx, y + dy)) c++;
    wallCost[y * MW + x] = c ? 0.35 : 0;
  }
}
buildWallCost();

function nearestWalk(x, y) {
  x = clamp(Math.floor(x), 0, MW - 1); y = clamp(Math.floor(y), 0, MH - 1);
  if (walk(x, y)) return [x, y];
  for (let r = 1; r < 12; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (walk(x + dx, y + dy)) return [x + dx, y + dy];
    }
  return [x, y];
}

// 二叉堆
const heapI = new Int32Array(MW * MH * 8), heapF = new Float32Array(MW * MH * 8);
function astar(sx, sy, gx, gy, expW = 0) {
  navGen++;
  const start = sy * MW + sx, goal = gy * MW + gx;
  let n = 0;
  const push = (i, f) => {
    let k = n++;
    while (k > 0) { const p = (k - 1) >> 1; if (heapF[p] <= f) break; heapF[k] = heapF[p]; heapI[k] = heapI[p]; k = p; }
    heapF[k] = f; heapI[k] = i;
  };
  const pop = () => {
    const top = heapI[0]; n--;
    if (n > 0) {
      const li = heapI[n], lf = heapF[n]; let k = 0;
      while (true) {
        let c = 2 * k + 1; if (c >= n) break;
        if (c + 1 < n && heapF[c + 1] < heapF[c]) c++;
        if (heapF[c] >= lf) break;
        heapF[k] = heapF[c]; heapI[k] = heapI[c]; k = c;
      }
      heapF[k] = lf; heapI[k] = li;
    }
    return top;
  };
  const h = (i) => { const dx = Math.abs((i % MW) - gx), dy = Math.abs(((i / MW) | 0) - gy); return dx + dy + (1.4142 - 2) * Math.min(dx, dy); };
  stampS[start] = navGen; gS[start] = 0; parS[start] = -1;
  push(start, h(start));
  while (n > 0) {
    const cur = pop();
    if (closedS[cur] === navGen) continue;
    closedS[cur] = navGen;
    if (cur === goal) break;
    const cx = cur % MW, cy = (cur / MW) | 0;
    for (const [dx, dy, c] of N8) {
      const nx = cx + dx, ny = cy + dy;
      if (!walk(nx, ny)) continue;
      if (dx && dy && (!walk(cx + dx, cy) || !walk(cx, cy + dy))) continue;
      const ni = ny * MW + nx;
      if (closedS[ni] === navGen) continue;
      const g = gS[cur] + c + (NAV_FIRE ? penalty[ni] : 0) + (NAV_TEAM >= 0 ? smokePen[NAV_TEAM][ni] : 0) + wallCost[ni] + (NAV_EYE && NAV_EYE[ni] ? 1.5 : 0) + (expW ? exposure[ni] * expW : 0);
      if (stampS[ni] !== navGen || g < gS[ni]) {
        stampS[ni] = navGen; gS[ni] = g; parS[ni] = cur;
        push(ni, g + h(ni));
      }
    }
  }
  if (closedS[goal] !== navGen) return null;
  const out = [];
  for (let i = goal; i !== -1; i = parS[i]) out.push(i);
  out.reverse();
  return out;
}

// 检查一条胖线段是否可走（用于路径拉直）
function clearLine(ax, ay, bx, by) {
  const len = Math.hypot(bx - ax, by - ay);
  const steps = Math.ceil(len / 0.2);
  const nx = -(by - ay) / (len || 1) * 0.33, ny = (bx - ax) / (len || 1) * 0.33;
  // 采样点先粗后细地检查（先隔得远的点，再逐步加密）：结果和逐点检查完全一样，但挡住的线能更早发现
  const bad = i => {
    const t = i / steps, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
    if (!walkP(x, y) || !walkP(x + nx, y + ny) || !walkP(x - nx, y - ny)) return true;
    const pi = (y | 0) * MW + (x | 0);
    return (NAV_FIRE && penalty[pi] > 0) || (NAV_TEAM >= 0 && smokePen[NAV_TEAM][pi] > 0);
  };
  if (bad(0) || bad(steps)) return false;
  let st = 1; while (st * 2 < steps) st *= 2;
  for (let i = st; i < steps; i += st) if (bad(i)) return false;
  for (; st > 1; st >>= 1) for (let i = st >> 1; i < steps; i += st) if (bad(i)) return false;
  return true;
}

function findPath(from, to, expW = 0) {
  let [sx, sy] = nearestWalk(from.x, from.y);
  let [gx, gy] = nearestWalk(to.x, to.y);
  const idx = astar(sx, sy, gx, gy, expW);
  if (!idx) return null;
  const pts = idx.map(i => P((i % MW) + 0.5, ((i / MW) | 0) + 0.5));
  if (walkP(to.x, to.y)) pts[pts.length - 1] = P(to.x, to.y);
  // 拉直
  const out = [];
  let cur = P(from.x, from.y), i = 0;
  while (i < pts.length) {
    let j = Math.min(pts.length - 1, i + 24);
    while (j > i && !clearLine(cur.x, cur.y, pts[j].x, pts[j].y)) j--;
    out.push(pts[j]); cur = pts[j]; i = j + 1;
  }
  return out;
}
function pathLen(from, path) {
  if (!path) return 999;
  let l = 0, c = from;
  for (const p of path) { l += D(c, p); c = p; }
  return l;
}
const pathCache = new Map();
function travelDist(a, b) { // 粗略路径距离（带缓存，按格子）
  const k = ((a.x | 0) * 100 + (a.y | 0)) * 10000 + (b.x | 0) * 100 + (b.y | 0);
  let v = pathCache.get(k);
  if (v === undefined) { v = pathLen(a, findPath(a, b)); if (pathCache.size > 20000) pathCache.clear(); pathCache.set(k, v); }
  return v;
}

// ---- 视线 ----
const blocksLOS = t => t === T_WALL || t === T_CRATE;
// v16.1 端点在矮墙那一格 = 人踩在矮墙上：沿视线逐格比高度，箱子低于视线就看得过去，墙永远挡住
const EYE = 0.5, onLow = (x, y) => grid[y * MW + x] === T_LOW, eyeH = (x, y) => EYE + (onLow(x, y) ? THEIGHT[T_LOW] : 0);
function losGrid(x0, y0, x1, y1) {
  let x = Math.floor(x0), y = Math.floor(y0);
  const ex = Math.floor(x1), ey = Math.floor(y1);
  if (onLow(x, y) || onLow(ex, ey)) return losHigh(x0, y0, x1, y1);
  const dx = x1 - x0, dy = y1 - y0;
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity, tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tmx = dx !== 0 ? (dx > 0 ? x + 1 - x0 : x0 - x) * tdx : Infinity;
  let tmy = dy !== 0 ? (dy > 0 ? y + 1 - y0 : y0 - y) * tdy : Infinity;
  const n = Math.abs(ex - x) + Math.abs(ey - y) + 2;
  for (let i = 0; i < n; i++) {
    if (x < 0 || y < 0 || x >= MW || y >= MH) return false;
    if (blocksLOS(grid[y * MW + x])) return false;
    if (x === ex && y === ey) return true;
    if (Math.abs(tmx - tmy) < 1e-9) { // 穿过角点：两侧都挡则不可见
      if (blocksLOS(grid[y * MW + x + sx]) && blocksLOS(grid[(y + sy) * MW + x])) return false;
    }
    if (tmx < tmy) { tmx += tdx; x += sx; } else { tmy += tdy; y += sy; }
  }
  return true;
}
// 沿方向投射到墙的距离（渲染视野锥用）
function losHigh(x0, y0, x1, y1) {
  let x = Math.floor(x0), y = Math.floor(y0), t = 0;
  const ex = Math.floor(x1), ey = Math.floor(y1), dx = x1 - x0, dy = y1 - y0, sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const h0 = eyeH(x, y), dh = eyeH(ex, ey) - h0;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity, tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tmx = dx !== 0 ? (dx > 0 ? x + 1 - x0 : x0 - x) * tdx : Infinity, tmy = dy !== 0 ? (dy > 0 ? y + 1 - y0 : y0 - y) * tdy : Infinity;
  const stop = (cx, cy, a, b) => { const g = grid[cy * MW + cx]; return g === T_WALL || g === T_CRATE && h0 + dh * (dh < 0 ? b : a) < THEIGHT[T_CRATE]; };
  for (let i = Math.abs(ex - x) + Math.abs(ey - y) + 2; i > 0; i--) {
    if (x < 0 || y < 0 || x >= MW || y >= MH) return false;
    const n = Math.min(1, tmx, tmy);
    if (stop(x, y, t, n)) return false;
    if (x === ex && y === ey) return true;
    if (Math.abs(tmx - tmy) < 1e-9 && stop(x + sx, y, n, n) && stop(x, y + sy, n, n)) return false;
    t = n;
    if (tmx < tmy) { tmx += tdx; x += sx; } else { tmy += tdy; y += sy; }
  }
  return true;
}
// 从 s 看踩在矮墙上的 t：身子是不是被他身前的箱子挡着，只露出头
function headOnly(s, t) {
  if (!onLow(t.x | 0, t.y | 0)) return false;
  const d = D(s, t), ux = (s.x - t.x) / d, uy = (s.y - t.y) / d;
  for (let k = 0.3; k <= Math.min(1.6, d - 0.3); k += 0.1) if (grid[((t.y + uy * k) | 0) * MW + ((t.x + ux * k) | 0)] === T_CRATE) return true;
  return false;
}
function rayDist(x0, y0, a, max) {
  const c = Math.cos(a), s = Math.sin(a);
  for (let d = 0.3; d < max; d += 0.3) {
    const x = x0 + c * d, y = y0 + s * d;
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= MW || yi >= MH || blocksLOS(grid[yi * MW + xi])) return d;
    if (G && smokeAt(x, y)) return d;
  }
  return max;
}
function smokeAt(x, y) {
  for (const s of G.smokes) if (s.on && D2(x, y, s.x, s.y) < s.r * 0.9) return true;
  return false;
}
function smokeBlocks(ax, ay, bx, by) {
  if (!G) return false;
  for (const s of G.smokes) {
    if (!s.on) continue;
    if (segDist(s.x, s.y, ax, ay, bx, by) < s.r * 0.9) {
      if (D2(ax, ay, bx, by) < 1.4) continue;
      return true;
    }
  }
  return false;
}
const los = (a, b) => losGrid(a.x, a.y, b.x, b.y) && !smokeBlocks(a.x, a.y, b.x, b.y);
// v18.6 近大远小：眼睛和枪口在中心一点，身体有宽度。墙角两边的人，离墙近的那个先露出身子，自己却还看不到对面
const BODY_R = 0.28, HEAD_R = 0.12; // v18.8 头也有宽度：离墙远的人先看到对方的头边，对方这时还看不到他
// a 看得到 b 的哪些部分：0 看不到，1 只露出身体边，2 头也露出来。smk：烟也算
function bodyPart(a, b, smk) {
  if (losGrid(a.x, a.y, b.x, b.y) && !(smk && smokeBlocks(a.x, a.y, b.x, b.y))) return 2;
  if (onLow(b.x | 0, b.y | 0)) return 0; // 踩在矮墙上的只看中心
  const d = D(a, b); if (d < 0.6) return 0;
  const nx = -(b.y - a.y) / d * BODY_R, ny = (b.x - a.x) / d * BODY_R;
  const sees = (s, k) => {
    const x = b.x + nx * s * k, y = b.y + ny * s * k;
    return !onLow(x | 0, y | 0) && losGrid(a.x, a.y, x, y) && !(smk && smokeBlocks(a.x, a.y, x, y)); // 矮墙格不算，不然会当成踩在矮墙上，看得过箱子
  };
  const k = HEAD_R / BODY_R;
  if (sees(1, k) || sees(-1, k)) return 2;
  return sees(1, 1) || sees(-1, 1) ? 1 : 0;
}
const bodySeen = (a, b) => bodyPart(a, b, true);  // 现在看不看得到（算烟）
const headOut = (a, b) => bodyPart(a, b, false) === 2; // v18.8 看不看得到头（只看地形）：找打得到头的位置时用它
const bodyOut = (a, b) => bodyPart(a, b, false) > 0; // 站在 b 会不会被 a 看到一点身子（只看地形）：找地方躲时用它，不用 losGrid
// 目标是否躲在矮墙（软掩体）后（相对射手）
function coverBetween(s, t) {
  if (onLow(t.x | 0, t.y | 0)) return false; // 踩在上面的人，矮墙挡不住他
  const d = D(s, t); if (d < 1.5) return false;
  const ux = (s.x - t.x) / d, uy = (s.y - t.y) / d;
  for (let k = 0.4; k <= 1.5; k += 0.25) {
    const x = t.x + ux * k, y = t.y + uy * k;
    if (grid[(y | 0) * MW + (x | 0)] === T_LOW) return true;
  }
  return false;
}
// v14 贴着多少真掩体：只算墙和箱子，矮墙挡不住子弹，不算
function coverScore(x, y) {
  let c = 0;
  for (const [dx, dy] of N8) { const t = grid[(y + dy) * MW + x + dx]; if (t === T_WALL) c += 1; else if (t === T_CRATE) c += 1.3; }
  return c;
}
// 周围有多挤（矮墙也占地方）
function crowdScore(x, y) {
  let c = 0;
  for (const [dx, dy] of N8) { const t = grid[(y + dy) * MW + x + dx]; if (t !== T_FLOOR) c += t === T_CRATE || t === T_LOW ? 1.3 : 1; }
  return c;
}

// ======================= v14 前点 / 后点 =======================
// 从 q 最少走几格（最多 maxR）能断开 eyes 这些位置的视线；断不开返回 Infinity。掩体是有方向的：旁边有箱子不等于挡得住对面
function hardStep(q, eyes, maxR = 3) {
  for (let r = 0.4; r <= maxR + 1e-6; r += 0.4) for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2, x = q.x + Math.cos(a) * r, y = q.y + Math.sin(a) * r;
    if (walkP(x, y) && eyes.every(e => !losGrid(x, y, e.x, e.y)) && clearLine(q.x, q.y, x, y)) return r;
  }
  return Infinity;
}
// 从 q 撤到 outs 里的某个点，路上最少有多少格会被 eyes 看到
function escapeExpo(q, outs, eyes) {
  let best = Infinity;
  for (const o of outs) {
    const path = findPath(q, o);
    if (!path) continue;
    let c = q, ex = 0;
    for (const w of path) {
      const d = D(c, w), n = Math.max(1, Math.ceil(d / 0.5));
      for (let i = 1; i <= n; i++) { const x = lerp(c.x, w.x, i / n), y = lerp(c.y, w.y, i / n); if (eyes.some(e => losGrid(x, y, e.x, e.y))) ex += d / n; }
      c = w;
    }
    best = Math.min(best, ex);
  }
  return best;
}
// 后点 back：一步能缩回去，撤退路上基本不暴露，离入口也不近。前点 front：一步能缩回去，但打起来就走不掉。裸位 bare：缩都缩不回去，默认不站
const TIER_STEP = 1.3, TIER_EXPO = 4, TIER_NEAR = 5;
function tierOf(q, eyes, chokes, outs) {
  if (hardStep(q, eyes, TIER_STEP) === Infinity) return 'bare';
  return chokes.every(c => D(q, c) >= TIER_NEAR) && escapeExpo(q, outs, eyes) <= TIER_EXPO ? 'back' : 'front';
}
// 某个点（或中路）的某个入口：对方会从哪些位置看进来、入口在哪、防守往哪撤
function tierCtx(k, ent) {
  if (k === 'mid') return { eyes: entrySamples({ entries: { mid: MID } }, 'mid'), chokes: [MID.choke], outs: [...SITES.A.retake, ...SITES.B.retake] };
  const S = SITES[k], es = ent === 'both' ? ['main', 'link'] : [ent];
  return { eyes: es.flatMap(e => entrySamples(S, e)), chokes: es.map(e => S.entries[e].choke), outs: S.retake };
}
// 包点前半部分（离入口更近的一半可下包格）能看到多少：后点往往看不到，这是它的代价
function frontHalf(k) {
  const S = SITES[k], v = k === 'A' ? 1 : 2, pl = [];
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (walk(x, y) && plantZ[y * MW + x] === v) {
    const q = P(x + 0.5, y + 0.5);
    pl.push({ q, d: Math.min(travelDist(q, S.entries.main.choke), travelDist(q, S.entries.link.choke)) });
  }
  if (MAP.front) return pl.map(o => o.q).filter(q => MAP.front[k].some(r => inRect(q, r))); // v16 按隔墙分
  return pl.sort((a, b) => a.d - b.d).slice(0, pl.length >> 1).map(o => o.q);
}
// 人工改过的点位（nav.tierFix：[x, y, 'front' | 'back' | 'ban', 入口]）优先于自动结果；自动没选到的点会加进去
function applyTierFix(k, ent, list, target) {
  for (const [x, y, tier, e] of ((MAP.nav.tierFix || {})[k] || [])) {
    if (e !== ent) continue;
    const old = list.find(h => D(h, P(x, y)) < 1);
    if (old) list.splice(list.indexOf(old), 1);
    if (tier !== 'ban' && walkP(x, y)) list.unshift({ x, y, sc: 9, aim: target, tier, fixed: true });
  }
  return list;
}

// ---- 预计算：防守架点 ----
// ctx 不为空时按前点/后点各留名额，裸位只在凑不够 4 个时才用
function genHolds(rects, target, minD, maxD, maxN, avoid = [], ctx = null) {
  const cands = [];
  for (const r of rects)
    for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) {
      if (!walk(x, y)) continue;
      const c = P(x + 0.5, y + 0.5);
      const d = D(c, target);
      if (d < minD || d > maxD) continue;
      if (!losGrid(c.x, c.y, target.x, target.y)) continue;
      const cs = coverScore(x, y);
      if (crowdScore(x, y) > 5) continue; // 太挤
      // 不站能被对方纵深看到的位置（avoid 为矩形区域）
      let exp = false;
      for (const r of avoid) {
        for (let yy = r[1]; yy < r[3] && !exp; yy++) for (let xx = r[0]; xx < r[2]; xx++)
          if (walk(xx, yy) && losGrid(c.x, c.y, xx + 0.5, yy + 0.5)) { exp = true; break; }
        if (exp) break;
      }
      if (exp) continue;
      const sc = cs * 0.55 + (1 - Math.abs(d - (minD + maxD) / 2) / maxD) * 2 + (cs >= 1 ? 0.8 : 0);
      cands.push({ x: c.x, y: c.y, sc, aim: target });
    }
  cands.sort((a, b) => b.sc - a.sc);
  const out = [], add = (ok, n) => { for (const c of cands) { if (out.length >= n) break; if (ok(c) && out.every(o => D(o, c) > 2.2)) out.push(c); } };
  if (!ctx) { add(() => true, maxN); return out; }
  for (const c of cands) c.tier = tierOf(c, ctx.eyes, ctx.chokes, ctx.outs);
  add(c => c.tier === 'back', maxN >> 1);
  add(c => c.tier === 'front', out.length + (maxN >> 1));
  add(c => c.tier !== 'bare', maxN);
  add(() => true, 4);
  return out.sort((a, b) => b.sc - a.sc);
}
// v13.4 过点架位：中路没人时，在包点 / 连廊里架住"从中路进连廊必经的那个点"；还能一直看到中路入口的排前面
function genCrossHolds(k, avoid) {
  const S = SITES[k], E = S.entries.link, z = ZONES.find(q => q.k === S.approach.find(a => a.endsWith('link')));
  const inZ = q => z.rag ? zoneAt(q.x, q.y) === z : inRect(q, z.r); // rag：编辑器里刷出来的不规则区域，r 只是外框
  // 从连廊口往中路走，走出连廊的第一步就是过点
  const pass = (findPath(E.choke, E.staging) || []).flatMap((q, i, a) => { if (!i) return [q]; const b = a[i - 1], n = Math.ceil(D(b, q)), o = []; for (let j = 1; j <= n; j++) o.push(P(lerp(b.x, q.x, j / n), lerp(b.y, q.y, j / n))); return o; })
    .find(q => !inZ(q) && !inRect(q, S.rect) && D(q, E.choke) > 3);
  if (!pass) return [];
  const list = genHolds([S.rect, z.r], pass, 4, 17, 14, avoid).filter(h => !z.rag || inRect(h, S.rect) || inZ(h));
  for (const h of list) { h.mid = losGrid(h.x, h.y, MID.choke.x, MID.choke.y); h.ent = 'link'; }
  return list.sort((a, b) => b.sc + (b.mid ? 1.5 : 0) - a.sc - (a.mid ? 1.5 : 0)).slice(0, 6);
}
let HOLDS = null, CTRL_SPOTS = null, PEEKS = null, CLEAR_PTS = null;
// v14.0 过点位：对方从集合点走到包点，只在一小段路上横着露出来（≤ 4 格），整条路上最多看到 8 格
function genPassHolds(k, ent, avoid) {
  const S = SITES[k], r = S.rect, way = [], path = findPath(S.entries[ent].staging, S.center) || [];
  path.forEach((q, i) => { const b = path[i - 1] || q, n = Math.max(1, Math.ceil(D(b, q) * 2)); for (let j = 1; j <= n; j++) way.push(P(lerp(b.x, q.x, j / n), lerp(b.y, q.y, j / n))); });
  const L = [];
  for (let y = Math.max(0, r[1] - 6); y < Math.min(MH, r[3] + 6); y++) for (let x = Math.max(0, r[0] - 6); x < Math.min(MW, r[2] + 6); x++) {
    if (!walk(x, y) || coverScore(x, y) < 1 || crowdScore(x, y) > 5) continue;
    const q = P(x + 0.5, y + 0.5);
    let first = null, run = [], vis = 0;
    for (const w of way) { if (losGrid(q.x, q.y, w.x, w.y)) { vis++; run.push(w); } else if (run.length) { first = first || run; run = []; } }
    first = first || run;
    const len = first.length / 2;
    if (len < 1 || len > 4 || vis > 16) continue;
    const m = first[first.length >> 1], d = D(q, m), lat = Math.abs(adiff(ang(q, first[0]), ang(q, first[first.length - 1]))) * d / len;
    if (d < 5 || d > 17 || lat < 0.6 || seesRects(q, avoid)) continue;
    L.push({ x: q.x, y: q.y, aim: P(m.x, m.y), ent, tier: 'cross', sc: Math.min(coverScore(x, y), 3) * 0.4 + lat * 2 - vis * 0.05 });
  }
  L.sort((a, b) => b.sc - a.sc);
  const out = [];
  for (const h of L) if (out.every(o => D(o, h) > 2.5)) { out.push(h); if (out.length >= 6) break; }
  return out;
}

const OFF_TILES = new Set();
// ---- 防守覆盖：入口标签、同时看两个入口的位置 ----
function seesRects(c, rects) {
  for (const r of rects) for (let yy = r[1]; yy < r[3]; yy++) for (let xx = r[0]; xx < r[2]; xx++)
    if (walk(xx, yy) && losGrid(c.x, c.y, xx + 0.5, yy + 0.5)) return true;
  return false;
}
// deep：两个入口在同一视野里（夹角 ≤ 1.5），站得深、安全，但准星不在任一入口上
// wide：离入口近、要来回转头才能看两个入口（轮看，高风险）
function genBothHolds(k, avoid) {
  const S = SITES[k], m = S.entries.main.choke, l = S.entries.link.choke;
  const deep = [], wide = [], back = [];
  for (let y = S.rect[1]; y < S.rect[3]; y++) for (let x = S.rect[0]; x < S.rect[2]; x++) {
    if (!walk(x, y)) continue;
    const c = P(x + 0.5, y + 0.5);
    const dm = D(c, m), dl = D(c, l);
    if (dm < 4 || dl < 4 || dm > 17 || dl > 17) continue;
    if (!losGrid(c.x, c.y, m.x, m.y) || !losGrid(c.x, c.y, l.x, l.y)) continue;
    const am = ang(c, m), da = Math.abs(adiff(am, ang(c, l)));
    // 后备后点：离两个入口都远、有掩体，但会被纵深看到一点，或者要转头才能看全两个入口
    if (dm >= 7 && dl >= 7 && da <= 2.2 && coverScore(x, y) >= 1) {
      const w = da > 1.5;
      back.push({ x: c.x, y: c.y, aim: w ? m : P(c.x + Math.cos(am + adiff(am, ang(c, l)) / 2) * 6, c.y + Math.sin(am + adiff(am, ang(c, l)) / 2) * 6), ...(w ? { watch: [m, l] } : {}), ent: 'both', sc: Math.min(coverScore(x, y), 3) * 0.5 + Math.min(dm, dl) * 0.25 - da - (seesRects(c, avoid) ? 1 : 0) });
    }
    if (da <= 1.5 && seesRects(c, avoid)) continue;
    if (da > 1.5 && (dm > 12 || dl > 12)) continue;
    const cs = coverScore(x, y);
    if (da <= 1.5) {
      const bis = am + adiff(am, ang(c, l)) / 2;
      deep.push({ x: c.x, y: c.y, aim: P(c.x + Math.cos(bis) * 6, c.y + Math.sin(bis) * 6), ent: 'both', sc: cs * 0.5 + (1.5 - da) * 1.2 + Math.min(dm, dl) * 0.1 });
    } else {
      wide.push({ x: c.x, y: c.y, aim: m, watch: [m, l], ent: 'both', sc: cs * 0.5 - (dm + dl) * 0.08 });
    }
  }
  const top = list => { list.sort((a, b) => b.sc - a.sc); const out = []; for (const c of list) { if (out.every(o => D(o, c) > 2.2)) out.push(c); if (out.length >= 5) break; } return out; };
  const d = top(deep);
  for (const h of top(back)) if (d.length < 3 && d.every(o => D(o, h) > 2.2)) d.push(h); // 后点不够 3 个就用后备的补上
  return { deep: d, wide: top(wide) };
}
// v12 非预瞄位：能看到入口，但从入口往里看时，和进攻方会预瞄的点（预瞄位/clearExtra）都差一个明显的角度；身边几乎没有掩体
// ents：要看的入口（'main'/'link'，或两个都要看的单人位）。pre：进攻方会预瞄的点。返回 { x, y, aim, ent, kind:'off', sep, exp }
function entrySamples(S, ent) {
  const E = S.entries[ent], out = [E.choke];
  for (const k of [3, 6]) { const q = P(E.choke.x + E.dir.x * k, E.choke.y + E.dir.y * k); if (walkP(q.x, q.y)) out.push(q); }
  return out;
}
// 从入口外往点里走，第一个能被 c 看到的位置：对方会在那里出现，非预瞄位的准星就架在那
function appearPt(c, S, ent) {
  const E = S.entries[ent], a = P(E.choke.x + E.dir.x * 8, E.choke.y + E.dir.y * 8), path = [];
  for (let t = 0; t <= 1; t += 0.05) path.push(P(lerp(a.x, E.choke.x, t), lerp(a.y, E.choke.y, t)));
  for (let t = 0.1; t <= 1; t += 0.1) path.push(P(lerp(E.choke.x, S.center.x, t), lerp(E.choke.y, S.center.y, t)));
  for (const q of path) if (walkP(q.x, q.y) && losGrid(c.x, c.y, q.x, q.y)) return q;
  return E.choke;
}
function genOffHolds(k, ents, rects, avoid, pre) {
  const S = SITES[k], cands = [];
  const smp = ents.map(e => entrySamples(S, e));
  for (const r of rects)
    for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) {
      if (!walk(x, y)) continue;
      const c = P(x + 0.5, y + 0.5);
      if (crowdScore(x, y) > 3) continue; // 贴着门边墙可以，但不能是箱子/矮墙后面那种能缩回去的掩体位
      if ([...N8].some(([dx, dy]) => { const t = grid[(y + dy) * MW + x + dx]; return t === T_CRATE || t === T_LOW; })) continue;
      let ok = true, sep = 9, exp = 0;
      for (let i = 0; i < ents.length && ok; i++) {
        const ch = S.entries[ents[i]].choke, d = D(c, ch);
        if (d < 2.5 || d > 14 || !losGrid(c.x, c.y, ch.x, ch.y)) { ok = false; break; }
        for (const s of smp[i]) {
          if (!losGrid(c.x, c.y, s.x, s.y)) continue;
          exp++;
          const a = ang(s, c);
          for (const q of pre) if (D(q, s) < 17 && losGrid(s.x, s.y, q.x, q.y)) sep = Math.min(sep, Math.abs(adiff(a, ang(s, q))));
        }
      }
      if (!ok || sep < 0.42) continue;
      // 从入口深处（路口外 8 格以上）就能看到的不算非预瞄位：对方老远就看见了，有时间反应
      let deep = false;
      for (const e of ents) { const E = S.entries[e]; for (let k2 = 8; k2 <= 20 && !deep; k2 += 2) for (const w of [-2, -1, 0, 1, 2]) { const q = P(E.choke.x + E.dir.x * k2 - E.dir.y * w, E.choke.y + E.dir.y * k2 + E.dir.x * w); if (walkP(q.x, q.y) && losGrid(c.x, c.y, q.x, q.y)) { deep = true; break; } } }
      if (deep) continue;
      // 对方纵深能看到的格子要少（少量可以接受：非预瞄位本来就更暴露）
      let va = 0;
      for (const r2 of avoid) for (let yy = r2[1]; yy < r2[3]; yy++) for (let xx = r2[0]; xx < r2[2]; xx++) if (walk(xx, yy) && losGrid(c.x, c.y, xx + 0.5, yy + 0.5)) va++;
      if (va > 28) continue;
      const dm = D(c, S.entries[ents[0]].choke);
      const aim = ents.length === 1 ? appearPt(c, S, ents[0]) : (() => { const m = S.entries.main.choke, l = S.entries.link.choke, am = ang(c, m); const b = am + adiff(am, ang(c, l)) / 2; return P(c.x + Math.cos(b) * 6, c.y + Math.sin(b) * 6); })();
      if (ents.length > 1 && Math.abs(adiff(ang(c, S.entries.main.choke), ang(c, S.entries.link.choke))) > 1.5) continue;
      cands.push({ x: c.x, y: c.y, aim, ent: ents.length === 1 ? ents[0] : 'both', kind: 'off', sep, exp: exp + va, sc: Math.min(sep, 1.2) * 2 - Math.abs(dm - 8) * 0.12 - va * 0.08 });
    }
  cands.sort((a, b) => b.sc - a.sc);
  const out = [];
  for (const c of cands) { if (out.every(o => D(o, c) > 2.5)) out.push(c); if (out.length >= 4) break; }
  return out;
}
// 入口归属：任务在看哪个入口
function entOf(task, site) {
  if (!task) return null;
  if (task.ent) return task.ent;
  if (task.watch) return 'both';
  if (!task.aim || !SITES[site]) return null;
  const S = SITES[site];
  if (D(task.aim, S.entries.main.choke) < 0.6) return 'main';
  if (D(task.aim, S.entries.link.choke) < 0.6) return 'link';
  return null;
}

// ---- 进攻方保守控图位：能看到咽喉点，但对面纵深能看到的格子尽量少，靠墙/箱子，不站路中间 ----
let NAV_EYE = null; // v16.3 走这些格子要多算一点路
let MID_UP = false; // v16.3 守方只能踩矮墙看中路
function genCtrlSpots(rect, target, region, minD, maxD, maxN = 4) {
  const regionTiles = [];
  for (const r of region) for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) if (walk(x, y)) regionTiles.push(P(x + 0.5, y + 0.5));
  const cands = [];
  for (let y = rect[1]; y < rect[3]; y++) for (let x = rect[0]; x < rect[2]; x++) {
    if (!walk(x, y)) continue;
    const c = P(x + 0.5, y + 0.5), d = D(c, target);
    if (d < minD || d > maxD || !losGrid(c.x, c.y, target.x, target.y)) continue;
    let expo = 0;
    for (const q of regionTiles) if (losGrid(c.x, c.y, q.x, q.y)) expo++;
    const cs = coverScore(x, y);
    if (cs < 1) continue; // 必须贴着点东西
    cands.push({ x: c.x, y: c.y, aim: target, expo, sc: -expo / Math.max(1, regionTiles.length) * 14 + cs * 0.3 - Math.abs(d - (minD + maxD) / 2) * 0.05 });
  }
  cands.sort((a, b) => b.sc - a.sc);
  const out = [];
  for (const c of cands) { if (out.every(o => D(o, c) > 1.8)) out.push(c); if (out.length >= maxN) break; }
  return out;
}
// ======================= v14.1 peek 位 =======================
// 一对点：藏身点（贴真掩体，pts 这片区域基本看不到它）+ 探头点（横移 ≤ 1.2 格，能新看到 pts 里一大片）
const PEEK_STEP = 1.2;
function peekPairs(bases, pts, opt) {
  const L = [];
  for (const b of bases) {
    if (coverScore(b.x | 0, b.y | 0) < 1) continue;
    const near = pts.filter(t => D(b, t) < 32), hid = near.filter(t => !losGrid(b.x, b.y, t.x, t.y)), seen = near.length - hid.length;
    if (seen > opt.maxSeen) continue;
    // 先用约 14 个取样格挑方向，再数一遍准确的（全数一遍载入地图会卡几秒）
    const k = Math.max(1, Math.ceil(hid.length / 14)), smp = hid.filter((t, i) => i % k === 0);
    let best = null;
    for (const r of [0.5, 0.8, PEEK_STEP]) for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2, q = P(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r);
      if (!walkP(q.x, q.y) || !clearLine(b.x, b.y, q.x, q.y)) continue;
      const n0 = smp.filter(t => losGrid(q.x, q.y, t.x, t.y)).length * k;
      if (!n0) continue;
      const n = n0 + (opt.val ? opt.val(q) : 0);
      if (!best || n - r * 4 > best.n - best.r * 4) best = { q, n, r };
    }
    if (!best || best.n < opt.minNew * 0.5) continue;
    // 要看的方向：新露出来那片的中间
    const vis = hid.filter(t => losGrid(best.q.x, best.q.y, t.x, t.y));
    best.n = vis.length;
    if (best.n < opt.minNew) continue;
    const c = P(vis.reduce((s, t) => s + t.x, 0) / vis.length, vis.reduce((s, t) => s + t.y, 0) / vis.length);
    const m = vis.sort((a, d) => D(a, c) - D(d, c))[0];
    L.push({ x: b.x, y: b.y, to: best.q, aim: P(m.x, m.y), n: best.n, r: best.r, seen, sc: best.n + (opt.val ? opt.val(best.q) : 0) - seen - (opt.far ? opt.far(b) : 0), tier: 'peek' });
  }
  L.sort((a, b) => b.sc - a.sc);
  const out = [];
  for (const h of L) if (out.every(o => D(o, h) > opt.gap)) { out.push(h); if (out.length >= opt.maxN) break; }
  return out;
}
const tilesIn = (r, f) => { const o = []; for (let y = Math.max(0, r[1]); y < Math.min(MH, r[3]); y++) for (let x = Math.max(0, r[0]); x < Math.min(MW, r[2]); x++) { const q = P(x + 0.5, y + 0.5); if (walk(x, y) && (!f || f(q))) o.push(q); } return o; };
// 入口外面、进攻方会走过来的那一片
const laneTiles = E => { const d = E.dir || P(0, 1), c = E.choke; return tilesIn([Math.floor(c.x - 11), Math.floor(c.y - 11), Math.ceil(c.x + 11), Math.ceil(c.y + 11)], q => D(q, c) < 11 && (q.x - c.x) * d.x + (q.y - c.y) * d.y > -0.5 && travelDist(q, c) < 14); };
function genPeeks() {
  const out = {}, all = [0, 0, MW, MH];
  // 攻方：每条控图路线，离原来的控图位不远、几乎没有防守架点看得到
  const tg = [...HOLDS.mid]; for (const k of ['A', 'B']) tg.push(...HOLDS[k].main, ...HOLDS[k].link, ...HOLDS[k].both.deep);
  for (const k in CTRL_SPOTS) {
    const hold = CTRL_SPOTS[k].hold, deep = CTRL_SPOTS[k].deep, pts = MAP.nav.ctrl[k].hold[2].flatMap(r => tilesIn(r)), sp = [...hold, ...deep];
    const far = b => Math.min(...hold.map(h => travelDist(h, b)));
    const bases = tilesIn(all, b => sp.some(h => D(h, b) < 7) && coverScore(b.x | 0, b.y | 0) >= 1 && tg.filter(t => losGrid(b.x, b.y, t.x, t.y)).length <= 1 && far(b) <= 8);
    out[k] = peekPairs(bases, pts, { maxSeen: pts.length * 0.12, minNew: 12, gap: 2.5, maxN: 5, far: b => far(b) * 2, val: q => Math.min(5, tg.filter(t => D(q, t) < 32 && losGrid(q.x, q.y, t.x, t.y)).length) * 15 });
  }
  // 守方：包点周围，看两个入口外面；中路同理
  for (const k of ['A', 'B']) {
    const r = SITES[k].rect;
    for (const e of ['main', 'link']) {
      const E = SITES[k].entries[e];
      out[k + '/' + e] = peekPairs(tilesIn([r[0] - 4, r[1] - 4, r[2] + 4, r[3] + 4], b => D(b, E.choke) >= 5), laneTiles(E), { maxSeen: 4, minNew: 8, gap: 1.6, maxN: 12 });
    }
  }
  out['mid/mid'] = peekPairs(tilesIn(all, b => HOLDS.mid.some(h => D(h, b) < 4) && D(b, MID.choke) >= 4), laneTiles(MID), { maxSeen: 4, minNew: 8, gap: 1.6, maxN: 8 });
  // 人工增删：nav.peekFix = { 路线: [[藏身x, 藏身y, 探头x, 探头y] 或 [藏身x, 藏身y, 'ban']] }
  const F = MAP.nav.peekFix || {};
  for (const k in F) for (const [x, y, qx, qy] of F[k]) {
    out[k] = (out[k] || []).filter(h => D(h, P(x, y)) >= 1);
    if (qx !== 'ban') { const to = P(qx, qy), a = ang(P(x, y), to); out[k].unshift({ x, y, to, aim: P(qx + Math.cos(a) * 4, qy + Math.sin(a) * 4), n: 0, r: D(P(x, y), to), seen: 0, sc: 99, tier: 'peek', fixed: true }); }
  }
  for (const k in out) for (const h of out[k]) h.edge = edgeOf(h, h.aim).a; // 藏着的时候准星压在哪条墙边
  return out;
}
// 进攻方集合点：离入口最近、且包点防守位看不到的位置
function fixStaging() {
  const spawn = P(ATK_SPAWN.reduce((a, q) => a + q.x, 0) / ATK_SPAWN.length, ATK_SPAWN.reduce((a, q) => a + q.y, 0) / ATK_SPAWN.length);
  for (const k of ['A', 'B']) {
    if (MAP.nav && MAP.nav.stageFix && MAP.nav.stageFix[k]) continue; // 地图编辑器里手动标过的集合点
    const S = SITES[k], E = S.entries.main;
    const watch = [...HOLDS[k].main, ...HOLDS[k].link, S.center];
    for (let y = S.rect[1]; y < S.rect[3]; y += 1) for (let x = S.rect[0]; x < S.rect[2]; x += 1) if (walk(x, y)) watch.push(P(x + 0.5, y + 0.5));
    const dc = travelDist(E.choke, spawn);
    let best = null, bd = 1e9;
    for (let y = Math.floor(E.choke.y) - 16; y < E.choke.y + 16; y++) for (let x = Math.floor(E.choke.x) - 16; x < E.choke.x + 16; x++) {
      if (!walk(x, y) || crowdScore(x, y) > 4) continue;
      const c = P(x + 0.5, y + 0.5), d = D(c, E.choke);
      if ((c.x - E.choke.x) * E.dir.x + (c.y - E.choke.y) * E.dir.y < -2) continue; // 进攻方一侧
      if (d < 3 || d > 14) continue;
      if (travelDist(c, spawn) > dc) continue;
      if (watch.some(h => losGrid(c.x, c.y, h.x, h.y))) continue;
      const td = travelDist(c, E.choke);
      if (td < bd) { bd = td; best = c; }
    }
    if (best) E.staging = best;
  }
}
// 进攻方需要检查的“常见防守点位”
// 下包后进攻方守包位
function genPostPlant(spike, site) {
  const S = SITES[site];
  const rects = [S.rect, MAP.nav.ppRects[site][0]];
  const cands = [];
  for (const r of rects)
    for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) {
      if (!walk(x, y)) continue;
      const c = P(x + 0.5, y + 0.5), d = D(c, spike);
      if (d < 4.5 || d > 15) continue;
      if (!losGrid(c.x, c.y, spike.x, spike.y)) continue;
      const cs = coverScore(x, y);
      if (crowdScore(x, y) > 5) continue;
      // 远离防守方回防入口
      let exp = 0;
      for (const rp of S.retake) if (losGrid(c.x, c.y, rp.x, rp.y)) exp++;
      cands.push({ x: c.x, y: c.y, sc: cs * 0.6 + (d > 7 ? 1 : 0) - exp * 0.9 + rng() * 0.8 });
    }
  cands.sort((a, b) => b.sc - a.sc);
  const out = [];
  for (const c of cands) { if (out.every(o => D(o, c) > 3)) out.push(c); if (out.length >= 6) break; }
  return out;
}

// 防守方暴露图：能被进攻方纵深（主道/中路）看到的格子，防守方走位时尽量绕开
const exposure = new Uint8Array(MW * MH);
// 每格离两边出生点的步数（BFS），用来判断"防守方一侧"
const sideD = [new Int32Array(MW * MH), new Int32Array(MW * MH)];
function bfsFrom(pts, out) {
  out.fill(1e9);
  const q = [];
  for (const p of pts) { const i = (p.y | 0) * MW + (p.x | 0); if (walk(p.x | 0, p.y | 0)) { out[i] = 0; q.push(i); } }
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % MW, y = (i / MW) | 0;
    for (const [dx, dy] of N8) {
      if (dx && dy) continue;
      const nx = x + dx, ny = y + dy;
      if (!walk(nx, ny)) continue;
      const j = ny * MW + nx;
      if (out[j] > out[i] + 1) { out[j] = out[i] + 1; q.push(j); }
    }
  }
}
// 防守方暴露图：能被进攻方纵深（主道/中路）看到的、属于防守方一侧的格子，防守方走位时尽量绕开
function buildExposure() {
  exposure.fill(0);
  bfsFrom(ATK_SPAWN, sideD[0]); bfsFrom(DEF_SPAWN, sideD[1]);
  const pts = [];
  for (const r of MAP.nav.danger) for (let y = r[1]; y < r[3]; y += 2) for (let x = r[0]; x < r[2]; x += 2) if (walk(x, y)) pts.push([x + 0.5, y + 0.5]);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (!walk(x, y)) continue;
    const i = y * MW + x;
    if (sideD[1][i] >= sideD[0][i]) continue;
    for (const [px, py] of pts) if (Math.abs(px - x) < 40 && losGrid(x + 0.5, y + 0.5, px, py)) { exposure[i] = 1; break; }
  }
}

// ---- 贴掩体：把一个站位挪到附近贴墙/箱子、还能看到要看的方向的格子 ----
const coverCache = new Map(), HOLD_TILES = new Set();
function coverSpot(pos, watch, team) {
  const x0 = Math.floor(pos.x), y0 = Math.floor(pos.y);
  if (!walk(x0, y0)) return pos;
  if (HOLD_TILES.has(y0 * MW + x0)) return pos; // 预先算好的架点本身就是选过角度的，不挪
  const ws = (watch || []).filter(Boolean);
  const key = x0 * 64 + y0 + '|' + ws.map(w => (w.x | 0) * 64 + (w.y | 0)).join(',') + '|' + team;
  let v = coverCache.get(key);
  if (v === undefined) {
    const sees = (x, y) => ws.every((w, i) => i > 0 ? true : losGrid(x + 0.5, y + 0.5, w.x, w.y));
    const csHere = coverScore(x0, y0);
    const isDef = team != null && team !== G.atk;
    let best = null, bs = -1e9;
    for (let y = y0 - 3; y <= y0 + 3; y++) for (let x = x0 - 3; x <= x0 + 3; x++) {
      if (!walk(x, y)) continue;
      const cs = coverScore(x, y);
      if (cs < 1 || crowdScore(x, y) > 5) continue;
      const d = Math.hypot(x - x0, y - y0);
      if (d > 3.2 || !clearLine(x0 + 0.5, y0 + 0.5, x + 0.5, y + 0.5)) continue;
      if (ws.length && !sees(x, y)) continue;
      let sc = Math.min(cs, 3) - d * 0.55 + ws.slice(1).filter(w => losGrid(x + 0.5, y + 0.5, w.x, w.y)).length * 0.6;
      if (isDef && exposure[y * MW + x]) sc -= 1.5;
      if (sc > bs) { bs = sc; best = P(x + 0.5, y + 0.5); }
    }
    v = csHere >= 1 && (!ws.length || sees(x0, y0)) ? null : best;
    coverCache.set(key, v);
  }
  return v ? P(v.x, v.y) : pos;
}

// 换图后重新生成所有由地形推出来的点位
// v16.1 矮墙位：旁边有地面能上，隔着箱子能看到至少 8 格地面，而且对面只看得到头。foot 选最藏得住的那一侧
let PERCHES = [];
function genPerches() {
  const out = [];
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    if (!onLow(x, y)) continue;
    const q = P(x + 0.5, y + 0.5), see = new Uint8Array(MW * MH), T = [];
    for (let i = 0; i < MW * MH; i++) if (grid[i] === T_FLOOR) { const w = P(i % MW + 0.5, ((i / MW) | 0) + 0.5); if (D(w, q) < 40 && losGrid(q.x, q.y, w.x, w.y)) { see[i] = headOnly(w, q) ? 2 : 1; if (see[i] === 2) T.push(w); } }
    const feet = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => walk(x + a, y + b)).map(([a, b]) => { const f = P(x + a + 0.5, y + b + 0.5); return { f, n: T.filter(w => !losGrid(f.x, f.y, w.x, w.y)).length }; }).sort((a, b) => b.n - a.n);
    if (T.length < 8 || !feet.length || feet[0].n < 5) continue;
    out.push({ x: q.x, y: q.y, foot: feet[0].f, see, T, gain: feet[0].n });
  }
  return out;
}
function buildNav() {
  coverCache.clear();
  const N = MAP.nav, H = N.holds, pt = a => P(a[0], a[1]);
  if (typeof pathCache !== 'undefined') pathCache.clear();
  HOLDS = {
    A: { main: genHolds(H.A.main.rects, SITES.A.entries.main.choke, 3, 15, 10, H.A.main.avoid, tierCtx('A', 'main')), link: genHolds(H.A.link.rects, SITES.A.entries.link.choke, 3, 14, 10, H.A.link.avoid, tierCtx('A', 'link')) },
    B: { main: genHolds(H.B.main.rects, SITES.B.entries.main.choke, 3, 15, 10, H.B.main.avoid, tierCtx('B', 'main')), link: genHolds(H.B.link.rects, SITES.B.entries.link.choke, 3, 14, 10, H.B.link.avoid, tierCtx('B', 'link')) },
    mid: genHolds(H.mid.rects, MID.choke, 3, 11, 8, H.mid.avoid, tierCtx('mid')),
  };
  // v16.3 中路的口堵死、地面上没有架位：守方只能踩着矮墙看
  MID_UP = false;
  if (!HOLDS.mid.length) {
    const mt = w => (zoneAt(w.x, w.y) || {}).k === 'mid';
    HOLDS.mid = genPerches().filter(pc => (zoneAt(pc.foot.x, pc.foot.y) || {}).k === 'midtop').map(pc => {
      const T = pc.T.filter(mt); if (T.length < 8) return null;
      const c = P(T.reduce((s, q) => s + q.x, 0) / T.length, T.reduce((s, q) => s + q.y, 0) / T.length), a = T.slice().sort((p, q) => D(p, c) - D(q, c))[0];
      return { x: pc.foot.x, y: pc.foot.y, aim: P(a.x, a.y), sc: pc.T.length, tier: 'back', cs: 2, pk: P(pc.x, pc.y) };
    }).filter(Boolean).sort((a, b) => b.sc - a.sc);
    MID_UP = HOLDS.mid.length > 0;
  }
  for (const k of ['A', 'B']) for (const e of ['main', 'link']) applyTierFix(k, e, HOLDS[k][e], SITES[k].entries[e].choke);
  applyTierFix('mid', 'mid', HOLDS.mid, MID.choke);
  for (const k of ['A', 'B']) { HOLDS[k].main.forEach(h => { h.ent = 'main'; }); HOLDS[k].link.forEach(h => { h.ent = 'link'; }); }
  HOLDS.mid.forEach(h => { h.ent = 'mid'; });
  for (const k of ['A', 'B']) { HOLDS[k].cross = genCrossHolds(k, H[k].main.avoid); HOLDS[k].pass = { main: genPassHolds(k, 'main', H[k].main.avoid), link: genPassHolds(k, 'link', H[k].main.avoid) }; }
  HOLDS.A.both = genBothHolds('A', H.A.both);
  HOLDS.B.both = genBothHolds('B', H.B.both);
  CTRL_SPOTS = {};
  for (const k in N.ctrl) {
    const c = N.ctrl[k];
    CTRL_SPOTS[k] = { hold: genCtrlSpots(c.hold[0], pt(c.hold[1]), c.hold[2], c.hold[3], c.hold[4]), deep: c.deep ? genCtrlSpots(c.deep[0], pt(c.deep[1]), c.deep[2], c.deep[3], c.deep[4]) : [], name: c.name };
  }
  for (const k in CTRL_SPOTS) if (!CTRL_SPOTS[k].hold.length && CONTROL[k]) CTRL_SPOTS[k].hold.push({ x: CONTROL[k].pos.x, y: CONTROL[k].pos.y, aim: CONTROL[k].aim, expo: 0, sc: 0 }); // 算不出贴掩体的位置：用图上标的
  if (MID_UP) { const hid = CTRL_SPOTS.mid.hold.filter(q => !HOLDS.mid.some(h => losGrid(h.pk.x, h.pk.y, q.x, q.y))); if (hid.length) CTRL_SPOTS.mid.hold = hid; } // v16.3 控图别站在矮墙看得到的地方
  PEEKS = genPeeks();
  fixStaging();
  CLEAR_PTS = {};
  for (const k of ['A', 'B']) CLEAR_PTS[k] = [...HOLDS[k].main.slice(0, 5), ...HOLDS[k].link.slice(0, 4), ...N.clearExtra[k].map(pt)].map(p => P(p.x, p.y));
  // v12：预瞄位 / 非预瞄位
  for (const k of ['A', 'B']) {
    for (const h of [...HOLDS[k].main, ...HOLDS[k].link, ...HOLDS[k].both.deep, ...HOLDS[k].both.wide]) h.kind = 'pre';
    const pre = CLEAR_PTS[k], sr = [SITES[k].rect];
    HOLDS[k].off = { main: genOffHolds(k, ['main'], sr, H[k].main.avoid, pre), link: genOffHolds(k, ['link'], sr, H[k].link.avoid, pre), both: genOffHolds(k, ['main', 'link'], sr, H[k].both, pre) };
  }
  HOLDS.mid.forEach(h => { h.kind = 'pre'; });
  // v14 其余架点也标上类别；front：能看到包点前半部分的比例
  for (const k of ['A', 'B']) {
    const F = frontHalf(k), H2 = HOLDS[k];
    for (const h of [...H2.both.deep, ...H2.both.wide, ...H2.off.main, ...H2.off.link, ...H2.off.both]) { const c = tierCtx(k, h.ent); h.tier = tierOf(h, c.eyes, c.chokes, c.outs); }
    for (const h of H2.cross) h.tier = 'cross';
    for (const h of [...H2.main, ...H2.link, ...H2.both.deep]) h.front = F.filter(q => losGrid(h.x, h.y, q.x, q.y)).length / F.length;
  }
  PERCHES = genPerches();
  if (MID_UP) for (const h of HOLDS.mid) h.perch = PERCHES.find(pc => D(pc, h.pk) < 0.1);
  buildExposure();
  HOLD_TILES.clear();
  for (const k of ['A', 'B']) for (const h of [...HOLDS[k].main, ...HOLDS[k].link, ...HOLDS[k].cross, ...HOLDS[k].pass.main, ...HOLDS[k].pass.link, ...HOLDS[k].both.deep, ...HOLDS[k].both.wide]) HOLD_TILES.add((h.y | 0) * MW + (h.x | 0));
  for (const h of HOLDS.mid) HOLD_TILES.add((h.y | 0) * MW + (h.x | 0));
  for (const k in PEEKS) if (CTRL_SPOTS[k]) for (const h of PEEKS[k]) HOLD_TILES.add((h.y | 0) * MW + (h.x | 0));
  OFF_TILES.clear();
  for (const k of ['A', 'B']) for (const h of [...HOLDS[k].off.main, ...HOLDS[k].off.link, ...HOLDS[k].off.both]) { HOLD_TILES.add((h.y | 0) * MW + (h.x | 0)); OFF_TILES.add((h.y | 0) * MW + (h.x | 0)); }
  for (const k in CTRL_SPOTS) for (const h of [...CTRL_SPOTS[k].hold, ...CTRL_SPOTS[k].deep]) HOLD_TILES.add((h.y | 0) * MW + (h.x | 0));
}
buildNav();
