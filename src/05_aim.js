// ======================= 准星摆放与身位控制（v10） =======================
// 拐角：看不到的点从哪条墙边出现；搜点顺序：沿路线先露出的先清；
// 我先看到他就平滑预瞄，他先看到我就分段（v18.6，见 07_prefire.js）；补枪大拉；一打多拆枪线

// ---- 每个点的可见格子（懒加载缓存，换图清空） ----
let VIS_CACHE = new Map();
function visOf(q) {
  const k = (q.x * 10 | 0) * 10000 + (q.y * 10 | 0);
  let v = VIS_CACHE.get(k);
  if (!v) {
    v = new Uint8Array(MW * MH);
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (!walk(x, y)) continue;
      const dx = x + 0.5 - q.x, dy = y + 0.5 - q.y;
      if (dx * dx + dy * dy < 30 * 30 && losGrid(x + 0.5, y + 0.5, q.x, q.y)) v[y * MW + x] = 1;
    }
    VIS_CACHE.set(k, v);
  }
  return v;
}
const visAt = (q, x, y) => visOf(q)[(y | 0) * MW + (x | 0)] === 1;
function resetAimCache() {
  VIS_CACHE = new Map();
  // 静态点位载入地图时先算好，免得开局第一次用时卡一下
  for (const k of ['A', 'B']) for (const q of [...CLEAR_PTS[k], ...HOLDS[k].main, ...HOLDS[k].link, ...SITES[k].retake]) visOf(q);
  for (const q of HOLDS.mid) visOf(q);
}

// 沿某个方向走多远会撞到挡视线的格子
function rayHit(x, y, a, maxR) {
  const cx = Math.cos(a), cy = Math.sin(a);
  for (let r = 0.15; r < maxR; r += 0.15) {
    const t = grid[((y + cy * r) | 0) * MW + ((x + cx * r) | 0)];
    if (t === undefined || blocksLOS(t)) return r;
  }
  return maxR;
}
// q 看不到时：从 q 的方向往两边扫，找"挡住 → 看得到 q 那个深度"的边界角，即敌人会从哪条墙边出现
// 返回 { a: 准星角度, c: 拐角点, dp: 我到拐角, dq: 点到拐角, vis }
function edgeOf(p, q) {
  const a0 = ang(p, q), r = D(p, q);
  if (losGrid(p.x, p.y, q.x, q.y)) return { a: a0, c: null, dp: 0, dq: 0, vis: true };
  for (let k = 1; k <= 26; k++) {
    for (const s of [1, -1]) {
      const a = a0 + s * k * 0.035;
      if (rayHit(p.x, p.y, a, r * 0.85) >= r * 0.85 - 0.01) {
        const ab = a - s * 0.035, h = rayHit(p.x, p.y, ab, r);
        const c = P(p.x + Math.cos(ab) * h, p.y + Math.sin(ab) * h);
        return { a, c, dp: h, dq: D(q, c), vis: false };
      }
    }
  }
  return { a: a0, c: null, dp: 0, dq: 99, vis: false };
}

// ---- 搜点顺序：沿当前路线每 0.5 格采样，记下每个未清点第一次露出来的位置，先露出的先清 ----
function clearOrder(p) {
  const pts = G.clearPts[p.team];
  if (!pts || !pts.length || !p.path || !p.path.length) return [];
  const samples = [];
  let c = P(p.x, p.y), acc = 0;
  for (const q of p.path) {
    const d = D(c, q), n = Math.max(1, Math.ceil(d / 0.5));
    for (let i = 1; i <= n; i++) { samples.push(P(lerp(c.x, q.x, i / n), lerp(c.y, q.y, i / n))); }
    c = q; acc += d; if (acc > 26) break;
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const q = pts[i], v = visOf(q);
    for (let k = 0; k < samples.length; k++) {
      const s = samples[k];
      if (D(s, q) > 17) continue;
      if (v[(s.y | 0) * MW + (s.x | 0)]) { out.push({ i, k, at: s, d: D(s, q) }); break; }
    }
  }
  out.sort((a, b) => a.k - b.k || a.d - b.d);
  return out;
}

// ---- 每帧移动前调用：决定预瞄方式。返回 { aim, stop, walk } 或 null ----
function preAim(p, t) {
  const now = G.time, pts = G.clearPts[p.team];
  if (!pts || !pts.length || !p.path) { p.pre = null; return null; }
  // 路线或点集变了就重排顺序
  if (p.coPath !== p.path || p.coPts !== pts) { p.co = clearOrder(p); p.coPath = p.path; p.coPts = pts; p.seg = null; }
  const ck = G.intel[p.team].checked, claim = G.claim[p.team];
  let cur = null, n = 0;
  for (const o of p.co) {
    n++;
    if (now - (ck.get(o.i) || -99) < 8) continue;
    const q = pts[o.i];
    if (D(p, q) > 17) continue;
    const cl = claim.get(o.i);
    if (cl && cl.id !== p.id && now - cl.t < 0.6 && byId(cl.id).alive) continue; // 队友在清这个点：分角度，我清下一个
    cur = o; break;
  }
  if (!cur) { p.pre = null; return null; }
  claim.set(cur.i, { id: p.id, t: now });
  const q = pts[cur.i];
  if (!p.pre || p.pre.i !== cur.i || now - p.pre.t > 0.1) {
    const e = edgeOf(p, q);
    // 执行偏差：准星离理想位置差一点，静态瞄准越好越准
    if (!p.pre || p.pre.i !== cur.i) p.xErr = rr(-1, 1) * 0.1 * (1 - p.st.aimS / 100);
    p.pre = { i: cur.i, t: now, e, n, tot: p.co.length, q };
  }
  const e = p.pre.e;
  const run = t && (t.mode === 'run' || t.entry) || pushing(p), sg0 = p.seg && p.seg.i === cur.i ? p.seg : null;
  let sg = sg0;
  // 看到了：准星压上去，压到就算清完
  if (e.vis) {
    const a = ang(p, q);
    if (Math.abs(adiff(p.aim, a)) < 0.25 && !sg) ck.set(cur.i, now);
    if (sg) {
      // 分段：横拉到位后急停，看一会儿（要提前抢的打完就走）
      if (!sg.until2) { sg.until2 = now + (sg.why ? 0.3 : run ? 0.1 : rr(0.3, 0.6)); G.v10.segStop++; }
      if (now < sg.until2 || p.pf) return { aim: (p.pf ? p.pf.a : a + p.xErr), stop: true, walk: true, label: sg.why ? `提前抢 · ${zoneName(q.x, q.y)}` : `分段清点 ${p.pre.n}/${p.pre.tot}` };
      ck.set(cur.i, now); p.seg = null;
    }
    return { aim: a + p.xErr, stop: false, walk: false, label: null };
  }
  // v18.6 谁先看到谁：沿路线算一次，路线或要清的点变了再算
  if (!p.wf || p.wf.path !== p.path || p.wf.i !== cur.i) p.wf = { path: p.path, i: cur.i, r: e.c ? whoFirst(p, q) : 0 };
  { const r = pairAsk(p, q, cur.i); if (r) return r; sg = p.seg && p.seg.i === cur.i ? p.seg : null; } // v18.10 快拉出去了：找队友一起
  // 我先看到他：平滑预瞄，准星贴着墙边。跟着队友往里冲补枪的人，没理由提前抢就不停下来分段
  if (!sg && (!e.c || p.wf.r >= 0 || pushing(p) && !prefireWhy(p, q, run, cur.at || p))) {
    if (!p.preSeen) p.preSeen = new Set();
    if (!p.preSeen.has('s' + cur.i)) { p.preSeen.add('s' + cur.i); G.v10.smooth++; if (p.wf.r < 0) G.v186.rush++; }
    const slow = slowCut(p, q, cur.i);
    return { aim: e.a + p.xErr, stop: false, walk: slow, label: `平滑预瞄 · ${zoneName(q.x, q.y)}` };
  }
  // 他先看到我：分段预瞄
  if (!sg) { p.seg = { i: cur.i, at: cur.at, st: 'go', until: 0 }; if (!p.preSeen) p.preSeen = new Set(); if (!p.preSeen.has('g' + cur.i)) { p.preSeen.add('g' + cur.i); G.v10.seg++; } }
  const r = segStep(p, q, cur.i, run);
  return { aim: (r.aim === undefined ? e.a : r.aim) + p.xErr, stop: !!r.stop, walk: !!r.walk, swing: !!r.swing, label: `分段清点 ${p.pre.n}/${p.pre.tot}` };
}

// ---- 补枪大拉：从拐角往外宽拉，出现在击杀者准星以外的位置 ----
function wideSwing(m, tr) {
  if (!tr.vx) return null;
  const toV = ang(tr, P(tr.vx, tr.vy));
  let best = null, bd = 99;
  for (const r of [1.6, 2.3, 3]) for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2, q = P(m.x + Math.cos(a) * r, m.y + Math.sin(a) * r);
    if (!walkP(q.x, q.y) || !clearLine(m.x, m.y, q.x, q.y)) continue;
    if (!losGrid(q.x, q.y, tr.x, tr.y)) continue;
    if (Math.abs(adiff(toV, ang(tr, q))) < 0.35) continue;
    const d = D(m, q) + D(q, tr) * 0.05;
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

// ---- 一打多拆枪线：找一个只剩当前目标能看到我的位置 ----
function lineEnemies(p) {
  const out = [];
  for (const e of G.players) {
    if (!e.alive || e.team === p.team) continue;
    const sp = p.spot[e.id];
    if (sp && sp.vis) { out.push(e); continue; }
    const c = G.intel[p.team].c.get(e.id);
    if (c && G.time - c.t < 2 && D(c, e) < 2.5 && losGrid(p.x, p.y, c.x, c.y)) out.push(P(c.x, c.y));
  }
  return out;
}
function splitSpot(p, tgt, foes) {
  let best = null, bs = -1e9;
  for (const r of [0.6, 1.0, 1.4]) for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2, q = P(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
    if (!walkP(q.x, q.y) || !clearLine(p.x, p.y, q.x, q.y) || inMolly(q)) continue;
    let n = 0, seeT = false;
    for (const f of foes) if (bodySeen(f, q)) { n++; if (f === tgt) seeT = losGrid(q.x, q.y, f.x, f.y); } // v18.6 露出一点身子也算被看到
    // 最好：只剩目标一个人；其次：谁都看不到（退回去再单拉）
    let sc = n === 1 && seeT ? 10 : n === 0 ? 6 : -n * 3;
    sc -= D(p, q) * 3;
    if (sc > bs) { bs = sc; best = { q, n, seeT }; }
  }
  return best && (best.n === 0 || (best.n === 1 && best.seeT)) ? best : null;
}
