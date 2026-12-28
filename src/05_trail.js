// ======================= v17.1 把声音连起来想：至少几个人、对面是不是在转点 =======================
// 声迹 = 一个人连续听到的一串脚步（起点、终点、往哪去）。换人听、或者中间断过，就是新的一条。
// 几条声迹是不是同一个人，只按路程和时间推，不看真实身份（tid 仅统计用）。
// 怎么去核实写在 07_rotate.js。这里不能用 rng，也不能用 travelDist（它的缓存会影响寻路结果）。
const TRAIL_AGE = 8, TRAIL_SLACK = 1.1; // 多久以内的声迹拿来数人；时间上留的余量（反应、起步、疾冲）
const WD = new Map();
// 只看地形的路程：从 b 出发一次算好整张图
function walkDist(a, b) {
  const k = MAP_ID + ((b.y | 0) * MW + (b.x | 0));
  let F = WD.get(k);
  if (!F) {
    F = new Float32Array(MW * MH).fill(1e9);
    const s = (b.y | 0) * MW + (b.x | 0), Q = [[]]; F[s] = 0; Q[0].push(s);
    for (let i = 0; i < Q.length; i++) for (const u of Q[i] || []) { // 按距离分桶（每桶 0.5 格）
      const d = F[u], x = u % MW, y = (u / MW) | 0;
      if (((d * 2) | 0) !== i) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy || !walkP(x + dx + 0.5, y + dy + 0.5) || dx && dy && !(walkP(x + dx + 0.5, y + 0.5) && walkP(x + 0.5, y + dy + 0.5))) continue;
        const v = u + dy * MW + dx, nd = d + (dx && dy ? 1.4142 : 1);
        if (nd < F[v] - 1e-6) { F[v] = nd; const j = (nd * 2) | 0; (Q[j] = Q[j] || []).push(v); }
      }
    }
    WD.set(k, F);
  }
  return F[(a.y | 0) * MW + (a.x | 0)];
}

// ---- 声迹 ----
function trailAdd(team, e, x, y, by, d, ear, to) {
  if (G.phase !== 'live' || ear.dim) return;
  const T = G.trail[team], k = by * 100 + e.id, q = soundSnap(x, y);
  if (!q) return;
  let t = T.cur.get(k);
  if (!t || G.time - t.b.t > 0.8) { T.cur.set(k, t = { by, tid: e.id, a: { x: q.x, y: q.y, t: G.time }, err: 0, L: [], to: null }); T.list.push(t); if (T.list.length > 120) T.list.splice(0, 40); }
  t.L.push(q); if (t.L.length > 4) t.L.shift();
  const c = soundSnap(t.L.reduce((s, w) => s + w.x, 0) / t.L.length, t.L.reduce((s, w) => s + w.y, 0) / t.L.length) || q; // 最近几声取平均，不跟着误差跳
  t.b = { x: c.x, y: c.y, t: G.time }; t.err = Math.max(t.err, soundErr('heard', d) * ear.m);
  if (to) { if (!t.to) t.t1 = G.time; t.to = to; }
}
// 从 u 到 v 来不来得及是同一个人
function sameMan(u, v) {
  const gap = v.a.t - u.b.t, er = u.err + v.err;
  if (gap < 0) return u.by !== v.by && D(u.b, v.b) < er + 3 * Math.abs(v.b.t - u.b.t) + 2; // 同时听到：同一个人听出是两串就是两个人；不同的人听到、位置差不多就可能是同一串
  return Math.max(0, walkDist(u.b, v.a) - er) / RULES.runSpeed <= gap + TRAIL_SLACK;
}

// ---- 至少几个人 ----
// 每个人看作一条能走通的线，要几条线才能把这些位置都连上（最少路径覆盖），就至少有几个人
function minHeads(team, I) {
  const N = alive(1 - team).length, p = byId(I.who), nodes = [];
  for (const c of I.ids) if (byId(c.id).alive) nodes.push({ id: c.id, tid: c.id, a: c, b: c, err: 0.5, by: -1 });
  const seen = nodes.length;
  for (const t of G.trail[team].list) {
    if (G.time - t.b.t > TRAIL_AGE || !gotIt({ by: t.by, t: t.b.t }, p)) continue;
    // 对面有人倒了：这串脚步可能就是他的，不算
    if (G.corpses.some(c => c.team !== team && c.t > t.b.t && sameMan(t, { a: { x: c.x, y: c.y, t: c.t }, b: { x: c.x, y: c.y, t: c.t }, err: 0, by: -1 }))) continue;
    nodes.push(t);
  }
  nodes.sort((u, v) => u.b.t - v.b.t);
  const M = new Array(nodes.length).fill(-1);
  const go = (i, vis) => { for (let j = i + 1; j < nodes.length; j++) if (!vis.has(j) && !(nodes[i].id !== undefined && nodes[j].id !== undefined) && sameMan(nodes[i], nodes[j])) { vis.add(j); if (M[j] < 0 || go(M[j], vis)) { M[j] = i; return true; } } return false; };
  let m = 0;
  for (let i = 0; i < nodes.length; i++) if (go(i, new Set())) m++;
  return { n: Math.min(N, Math.max(seen, nodes.length - m)), real: new Set(nodes.map(q => q.tid)).size, raw: Math.max(seen, nodes.length - m) };
}

// ---- 转点判断（v17.2 起双方都用：守方判断进攻方转点，攻方判断守方有没有人离开一个点）----
// lv 1 怀疑 → 2 很可能 → 3 确定；0 = 没有判断
const ROT_KEEP = 18, ROT_DEEP = 4, ROT_LATE = 7, ROT_OPEN = 15;
const ROT_TXT = { 1: '可能在转', 2: '多半在转', 3: '确定转' };
const ROT_TXT_A = { 1: '可能有人转去', 2: '多半有人转去', 3: '确定转去' };
const rotHalf = z => z < 0 ? null : dirSide(z);
function rotEnd(team, why, say, k) {
  const T = G.trail[team], R = T.rot;
  if (team === G.atk) {
    T.rot = null; T.off = G.time;
    if (say) { voiceCall(team, `${R.from}还有人守着`); log(`指挥 ${byId(G.igl[team]).name}：不再认为守方离开了${R.from}（${why}）`, 'call', team); }
    return;
  }
  if (k) rotChk(k, R.to);
  T.rot = null; T.off = G.time; G.v171.rotEnd[why] = (G.v171.rotEnd[why] || 0) + 1;
  if (say) { voiceCall(team, say); log(`指挥 ${byId(G.igl[team]).name}：不再认为他们在转${R.to}（${why}）`, 'call', team); }
}
const mostAt = to => { const L = alive(G.atk); return L.filter(p => sideNow(p.up ? p.up.foot : p) === to).length * 2 >= L.length; };
const sideNow = q => walkDist(q, SITES.A.center) < walkDist(q, SITES.B.center) ? 'A' : 'B';
const rotChk = (lv, to) => { G.v171.rot[lv][0]++; G.v171.chk.push({ lv, to, t: G.time, r: G.round, was: mostAt(to) }); }; // 仅统计
function rotUp(team, R, lv, why, brief) {
  R.lv = lv; R.t = G.time; R.why = why;
  if (team === G.atk) {
    G.v172.rot[lv][0]++; G.v172.chk.push({ lv, from: R.from, t: G.time, r: G.round });
    voiceCall(team, `${ROT_TXT_A[lv]}${R.to}，${brief}`);
    log(`指挥 ${byId(G.igl[team]).name}：${lv === 1 ? '怀疑守方有人' : lv === 2 ? '守方很可能有人' : '确定守方'}从 ${R.from} 转去 ${R.to}（${why}）`, 'call', team);
    return;
  }
  rotChk(lv, R.to);
  voiceCall(team, `${ROT_TXT[lv]}${R.to}，${brief}`);
  log(`指挥 ${byId(G.igl[team]).name}：${lv === 1 ? '怀疑对面在转' : lv === 2 ? '对面很可能在转' : '确定对面转'} ${R.to}（${why}）`, 'call', team);
}
// 从 a 去 to 点的路上、dt 秒以内跑得到的地方，离 p 最近多远
function routeNear(a, to, dt, p) {
  const c = SITES[to].center, all = walkDist(a, c); let bd = 99;
  for (const w of tilesNear(p, 12)) { const q = WALK[w], u = walkDist(q, a); if (u < dt * RULES.runSpeed && u + walkDist(q, c) < all + 2) bd = Math.min(bd, D(q, p)); }
  return bd;
}
function rotRead(team) {
  const T = G.trail[team], igl = byId(G.igl[team]), I = infoOf(team, igl);
  { const h = minHeads(team, I); T.heads = h.n; G.v171.hd.n++; if (h.raw > h.real) G.v171.hd.over++; G.v171.hd.sum += h.n; }
  const atk = team === G.atk;
  let R = T.rot;
  if (atk && !['control', 'gather'].includes(G.brains[team].phase)) { if (R) rotEnd(team, '已经开打'); return; }
  if (G.spike.state === 'planted' || G.spike.state === 'dropped') { if (R) rotEnd(team, '包已经不在路上'); return; }
  const got = T.list.filter(t => t.to && G.time - t.b.t < 6 && gotIt({ by: t.by, t: t.t1 }, igl));
  if (!R) {
    if (G.time - (T.off || -99) < 6) return;
    // 怀疑：听到有人离开一边、往另一边或中路去；在中路听到往某一边去的，要之前在另一边有过动静
    for (const t of got) {
      if (t.used || atk && G.t - (G.time - t.a.t) < ROT_OPEN) continue; // 攻方：开局守方还在赶去站位，不算转点
      const z = zIdx(t.a), s = rotHalf(z), to = s === 'A' || s === 'B' ? other(s) : t.to;
      if (z < 0 || to === 'mid' || (s === t.to)) continue;
      if (s !== 'A' && s !== 'B' && !I.reps.some(r => r.n && siteOfZone(r.z) === other(to) && t.a.t - r.t < 14)) continue;
      t.used = true;
      T.rot = R = { from: other(to), to, t0: G.time, last: t, ev: [t], quiet: 0 };
      rotUp(team, R, 1, `只有 ${byId(t.by).name} 在${ZONES[z].n}听到脚步${DIR_TXT[t.to]}`, `只有${sayZone(z)}听到`);
      return;
    }
    return;
  }
  // 确定：在另一边看到大部队，或者看清原来那边没人了
  if (R.lv < 3) {
    const N = alive(1 - team).length, there = I.ids.filter(c => byId(c.id).alive && G.time - c.t < 5 && siteOfZone(c.z) === R.to);
    if (there.length >= Math.max(2, Math.ceil(N * 0.6))) return rotUp(team, R, 3, `在${R.to}这边看到 ${there.length} 个人，对面还剩 ${N} 人`, `看到${cnN(there.length)}个`);
    if (atk) { // 攻方：亲眼看清这个点没人守
      const z = ZONES.findIndex(q => q.k === SITES[R.from].zone), e = I.reps.find(r => r.z === z && r.exact && r.n === 0 && r.t > R.t0 && G.time - r.t < 6);
      if (e && !siteEvidence(I, R.from, G.time - 4).v) return rotUp(team, R, 3, `${byId(e.by).name} 看到${ZONES[z].n}没人`, `${R.from}没人守`);
    }
    const vs = !atk && rotSeen(team, R);
    if (vs && !siteEvidence(I, R.from, G.time - 4).v) { G.v171.act.pushOK++; return rotUp(team, R, 3, `${byId(vs.by).name} ${vs.w}`, `${R.from}那边没人了`); }
    const E = SITES[R.from].entries, zs = [...new Set([zIdx(E.main.staging), zIdx(E.main.choke)])].filter(z => z >= 0 && siteOfZone(z) === R.from);
    const e = zs.map(z => I.reps.find(r => r.z === z && r.exact && r.n === 0 && r.t > R.t0 && G.time - r.t < 6)), here = siteEvidence(I, R.from, G.time - 4);
    if (!atk && zs.length && e.every(Boolean) && !here.v) return rotUp(team, R, 3, `${byId(e[0].by).name} 看到${zs.map(z => ZONES[z].n).join('、')}没人`, `${R.from}那边没人了`);
  }
  // 推翻：原来那边又有两个人以上的动静
  const back = siteEvidence(I, R.from, Math.max(R.t, R.last.b.t) + 1);
  if (back.v >= 2) return rotEnd(team, `${R.from}那边还有至少 ${back.v} 人`, `不是转点，${R.from}还有人`, 'b');
  // 很可能：更深处的另一名队友也听到了，路程和时间接得上
  if (R.lv === 1) for (const t of T.list) {
    if (G.time - t.b.t > 6 || !gotIt({ by: t.by, t: t.b.t }, igl) || t === R.last || t.by === R.last.by || t.a.t < R.last.b.t - 0.3) continue;
    const c = SITES[R.to].center, gone = walkDist(R.last.b, c) - walkDist(t.a, c), need = walkDist(R.last.b, t.a) / RULES.runSpeed, gap = t.a.t - R.last.b.t;
    if (gone < ROT_DEEP || !sameMan(R.last, t) || gap > need + ROT_LATE || t.to && t.to !== R.to) continue;
    const z = zIdx(t.a);
    R.last = t; R.ev.push(t); R.quiet = 0; t.used = true;
    return rotUp(team, R, 2, `${byId(R.ev[0].by).name} 之后，更深处的 ${byId(t.by).name} 在${z >= 0 ? ZONES[z].n : '路上'}也听到了，时间接得上`, `${z >= 0 ? sayZone(z) : '更里面'}也听到了`);
  }
  // 降低：他们该经过的地方有人听着，却没动静
  if (R.lv === 1) {
    const dt = G.time - R.last.b.t - 1.5;
    if (dt > 0 && !siteEvidence(I, R.to, R.last.b.t + 0.5).v) {
      const m = alive(team).find(p => p.id !== R.last.by && !earOf(p).i && routeNear(R.last.b, R.to, dt, p) < 11);
      // 静步走过去也没有声音，所以不撤回，只是还不能更相信
      if (m && !R.doubt && (R.quiet += 0.25) >= 2.5) { R.doubt = true; if (!atk) rotChk('q', R.to); voiceCall(team, `${vName(m, G.igl[team])}那边没动静，先别当真`); log(`指挥 ${igl.name}：${m.name} 那里该听到了，却一直没动静 → 转${R.to}还不能当真`, 'call', team); }
    }
  }
  if (G.time - R.last.b.t > ROT_KEEP) rotEnd(team, '太久没有新消息');
}
// 仅统计：说出来以后 15 秒内，包或者大部队是不是真到了那一边
function rotStat() {
  G.v172.chk = G.v172.chk.filter(c => { // 攻方：5 秒后，那个点的守方是不是真的比另一边少
    if (c.r !== G.round) return false;
    if (G.time - c.t < 5 && G.phase === 'live') return true;
    const L = alive(1 - G.atk), n = L.filter(p => sideNow(p.up ? p.up.foot : p) === c.from).length, q = G.v172.rot[c.lv];
    if (L.length) { q[1]++; if (n * 2 < L.length) q[2]++; }
    return false;
  });
  const V = G.v171;
  V.chk = V.chk.filter(c => {
    if (c.r !== G.round) return false;
    if (G.time - c.t < 15 && G.spike.state !== 'planted' && G.phase === 'live') return true;
    const ok = G.spike.state === 'planted' ? G.spike.site === c.to : mostAt(c.to), q = V.rot[c.lv];
    q[1]++; if (ok) q[2]++; if (!c.was) { q[3]++; if (ok) q[4]++; } // 后两个：说的时候大部队还没在那边的
    return false;
  });
}
