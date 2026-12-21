// ======================= v13 报点板 / 指挥 / 人数核对 =======================
// 报点是"区域级"的结论：B大至少 1 人（脚步）/ B大就 1 个人（看全了）/ A小没人。
// 每条报点和单人情报一样有传递延迟（语音报点和看小地图共用 commBase × recvMul）。
// 指挥每 2–4 秒整理一次（允许 timing），团队决策读指挥的快照；个人用自己已收到的信息立刻行动。
const BOARD_SEEN_AGE = 6, BOARD_HEARD_AGE = 4;
function mkBoard() { return { ev: [], last: new Map(), steps: new Map() }; }
// 报点：z 区域，n 人数（exact 时是确切人数，否则是"至少"），ids 认出来的人
function boardPush(team, z, n, exact, ids, src, by) {
  if (z < 0 || !G.board) return;
  const B = G.board[team];
  const k = by * 100 + z, prev = B.last.get(k);
  // 同一个人对同一区域：结论没变就 2 秒刷新一次（让信息保持新鲜），变了立刻报
  if (prev && prev.n === n && prev.exact === exact && prev.src === src && G.time - prev.t < 2) return;
  const r = { z, n, exact, ids, src, by, t: G.time, dl: commBase(team) };
  B.last.set(k, r);
  B.ev.push(r);
  if (B.ev.length > 400) B.ev.splice(0, 100);
  if (G.phase === 'live' && G.v13) { const R = G.v13.rep; if (exact && n === 0) R.empty++; else if (exact) R.exact++; else R.least++; }
}
// 某人眼里各区域的最新结论（自己报的立刻知道，队友报的要等延迟）
function boardView(team, p) {
  const B = G.board[team], out = new Map(), rm = p ? recvMul(p) : 1;
  for (let i = B.ev.length - 1; i >= 0; i--) {
    const r = B.ev[i], age = G.time - r.t;
    if (age > 14) break;
    if (!(p && r.by === p.id) && age < Math.min(2, r.dl * rm)) continue;
    const cur = out.get(r.z);
    if (!cur) { out.set(r.z, { ...r }); continue; }
    // 几乎同时的两条（不同角度看同一区域）：取人数多的那条，认出的人合并
    // 更新的报点是"至少 k"时，几秒内更早报过的更大人数仍然有效
    if (r.n > cur.n && (cur.t - r.t < 0.6 || (!cur.exact && cur.t - r.t < 3))) { cur.n = r.n; cur.ids = [...new Set([...cur.ids, ...r.ids])]; if (r.src !== 'heard' && cur.src === 'heard') cur.src = r.src; }
  }
  return out;
}
const claimFresh = c => G.time - c.t < (c.src === 'heard' ? BOARD_HEARD_AGE : BOARD_SEEN_AGE);
const claimText = c => c.exact ? (c.n === 0 ? `${ZONES[c.z].n}没人` : `${ZONES[c.z].n}就 ${c.n} 个人`) : `${ZONES[c.z].n}至少 ${c.n} 人`;
const SRC_TXT = { seen: '看到', heard: '听到脚步', kill: '击杀提示' };

// 某人此刻看全了哪些区域（视野范围内、在朝向 110° 里、没被烟挡的代表点 ≥ 70%）
function coveredZones(p) {
  const v = tileVis(p.x, p.y), cnt = new Uint8Array(ZONES.length), out = [];
  for (let j = 0; j < v.length; j++) {
    if (!v[j]) continue;
    const q = ZP_FLAT[j];
    if (Math.abs(adiff(p.aim, ang(p, q))) > FOV_HALF) continue;
    if (G.smokes.length && smokeBlocks(p.x, p.y, q.x, q.y)) continue;
    cnt[ZP_OF[j]]++;
  }
  for (let i = 0; i < ZONES.length; i++) if (ZONE_PTS[i].length && cnt[i] >= Math.ceil(ZONE_PTS[i].length * 0.7)) out.push(i);
  return out;
}
const zIdx = q => zoneOf[(q.y | 0) * MW + (q.x | 0)];

// 每 0.25 秒：每个人把自己看到的情况报出来
function boardStep() {
  if (!G.board) return;
  for (const p of G.players) {
    if (!p.alive || G.time < p.blindUntil) continue;
    const seen = new Map();
    for (const id in p.spot) {
      const e = byId(+id);
      if (!e.alive || !p.spot[id].vis) continue;
      const z = zIdx(e);
      if (z < 0) continue;
      if (!seen.has(z)) seen.set(z, []);
      seen.get(z).push(e.id);
    }
    const cov = new Set(coveredZones(p));
    for (const z of cov) {
      const ids = seen.get(z) || [];
      boardPush(p.team, z, ids.length, true, ids, 'seen', p.id);
    }
    for (const [z, ids] of seen) if (!cov.has(z)) boardPush(p.team, z, ids.length, false, ids, 'seen', p.id);
  }
  iglStep();
}
// 听到脚步：认不出是谁，只知道那个区域有人；1.5 秒内听出几处不同的脚步就是几个人
function boardHeard(team, src, x, y, by) {
  if (!G.board || by < 0) return;
  const z = zIdx(P(x, y));
  if (z < 0) return;
  const B = G.board[team], k = by * 100 + z;
  let s = B.steps.get(k);
  if (!s || G.time - s.t > 1.5) { s = { t: G.time, ids: new Set() }; B.steps.set(k, s); }
  s.ids.add(src.id); s.t = G.time;
  boardPush(team, z, Math.min(3, s.ids.size), false, [], 'heard', by);
}
// 击杀提示：不用报点也知道是谁打死了队友、队友死在哪（击杀者在阵亡者附近、能看到他的地方）
function boardKill(t, src) {
  if (!G.board || !src || src.team === t.team) return;
  boardPush(t.team, zIdx(src), 1, false, [src.id], 'kill', t.id);
  G.callUrgent[t.team] = G.callUrgent[src.team] = true;
}

// ---------- 人数核对 ----------
// 某人（或指挥）眼里：对面还活着几个（计分板），已经定位了几个，都在哪一侧
function accountFor(team, p) {
  const foes = alive(1 - team), N = foes.length;
  const viewer = p || byId(G.igl[team]);
  const pts = [], idz = new Map();
  for (const c0 of G.intel[team].c.values()) {
    let c = knownBy(c0, viewer);
    // 后来听到的脚步认不出是谁，但之前认出过的（看到 / 击杀提示）仍然算数
    if (c && c.anon && c.prev && !c.prev.anon) c = c.prev;
    if (!c || c.anon || G.time - c.t > 8 || !byId(c.id).alive) continue;
    pts.push({ x: c.x, y: c.y, id: c.id, t: c.t, src: c.src });
    const z = zIdx(c); idz.set(z, (idz.get(z) || 0) + 1);
  }
  // 匿名的人数（脚步、"至少 k"）扣掉该区域已认出的人。
  // 认不出是谁，同一个人走过两个区域会被听到两次 → 同一侧（A / B / 其他）只取最多的那一条，不相加
  const sideOf = q => inSiteArea(q, 'A') ? 'A' : inSiteArea(q, 'B') ? 'B' : null;
  const view = p ? boardView(team, p) : (G.call[team] ? G.call[team].view : new Map());
  const best = new Map();
  for (const c of view.values()) {
    if (!claimFresh(c) || c.n <= 0) continue;
    const extra = c.n - (idz.get(c.z) || 0), s = sideOf(ZONE_C[c.z]);
    if (extra > 0 && (!best.has(s) || extra > best.get(s).extra)) best.set(s, { c, extra });
  }
  for (const { c, extra } of best.values()) for (let k = 0; k < extra; k++) pts.push({ x: ZONE_C[c.z].x, y: ZONE_C[c.z].y, id: -1, t: c.t, src: 'heard' });
  const sides = new Set(pts.map(sideOf));
  return { N, loc: Math.min(pts.length, N), all: N > 0 && pts.length >= N, side: sides.size === 1 ? [...sides][0] : null, pts, oldest: pts.reduce((m, q) => Math.min(m, q.t), G.time) };
}

// ---------- 指挥 ----------
function pickIgl() {
  G.igl = [0, 1].map(team => G.players.filter(p => p.team === team).sort((a, b) => b.st.team - a.st.team)[0].id);
}
// 指挥定期整理一次信息（沟通越好越快），出大事（有人阵亡、一个区域 3 人以上、下包）立刻整理
function iglStep() {
  for (const team of [0, 1]) {
    const C = G.call[team];
    const urgent = G.callUrgent[team];
    if (C && G.time < C.next && !urgent) continue;
    G.callUrgent[team] = false;
    const igl = byId(G.igl[team]);
    const view = boardView(team, igl);
    const prev = C ? C.view : new Map();
    G.call[team] = { t: G.time, next: G.time + lerp(4, 2, TEAMS[team].comm / 100) * rr(0.85, 1.15), view };
    if (G.phase === 'live') G.v13.igl++;
    // 有 3 人以上的区域：下一拍马上再整理
    for (const c of view.values()) if (claimFresh(c) && c.n >= 3 && !(prev.get(c.z) && prev.get(c.z).n >= 3)) G.callUrgent[team] = true;
    // 日志只报变化：新出现的人、人数变了、某处确认没人了
    const msgs = [];
    for (const c of view.values()) {
      if (!claimFresh(c) || G.time - c.t > 2.5) continue;
      const o = prev.get(c.z);
      const was = o && claimFresh(o) ? o : null;
      if (c.exact && c.n === 0) { if (was && was.n > 0) msgs.push(claimText(c)); continue; }
      if (c.n === 0) continue;
      if (was && was.n === c.n && was.exact === c.exact) continue;
      msgs.push(`${claimText(c)}（${byId(c.by).name}${SRC_TXT[c.src] || ''}）`);
    }
    if (msgs.length && G.phase === 'live') log(`指挥 ${igl.name}${igl.alive ? '' : '（阵亡，语音指挥）'}：${msgs.slice(0, 3).join('；')}`, 'call', team);
  }
}
// 团队层面：某个点的威胁（读指挥快照；认出来的算"看到"，脚步只算人数）
function callThreat(team, site) {
  const S = SITES[site], C = G.call[team];
  let seen = 0, heard = 0;
  if (C) for (const c of C.view.values()) {
    if (!claimFresh(c) || !S.approach.includes(ZONES[c.z].k)) continue;
    const id = c.src === 'heard' ? 0 : Math.max(c.ids.length, c.exact ? c.n : 0);
    seen += id; heard += Math.max(0, c.n - id);
  }
  return { seen, heard, v: seen + heard * 0.7 };
}
