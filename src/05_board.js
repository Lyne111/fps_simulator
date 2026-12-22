// ======================= v13 报点板 / 指挥 / 人数核对 =======================
// 报点是"区域级"的结论：B大至少 1 人（脚步）/ B大就 1 个人（看全了）/ A小没人。
// v13.5 报点说出口全队同时听到；每个人（包括指挥）要过 procDelay 才处理完，之后才用得上。
// 指挥每 2–4 秒整理一次（允许 timing），团队决策读指挥的快照；个人用自己已收到的信息立刻行动。
//
// v13.3 人数怎么算（只在这里算一次，指挥和个人共用 siteEvidence）：
//   每个报点的人自己先去重（同一个敌人只算在他最新出现的区域）；
//   不同的人报的不相加（分不清是不是同一批），取最大的；
//   再和"已经认出来的不同敌人数"取大，最后按计分板上的存活人数封顶。
const BOARD_SEEN_AGE = 6, BOARD_HEARD_AGE = 4;
function mkBoard() { return { ev: [], last: new Map(), trk: new Map(), fx: [] }; }
// 某条信息（报点 / 交火 / 阵亡）p 处理完了没有：自己的立刻知道，别人的要过他自己的处理时间
const gotIt = (r, p) => r.by === p.id || G.time >= r.t + procDelay(p);
// 报点：z 区域，n 人数（exact 时是确切人数，否则是"至少"），ids 认出来的人。n=0 且不 exact = "刚才报的人离开这里了"，只用来撤回
function boardPush(team, z, n, exact, ids, src, by) {
  if (z < 0 || !G.board) return;
  const B = G.board[team];
  const k = by * 100 + z, prev = B.last.get(k);
  if (!n && !exact && (!prev || !prev.n)) return; // 没报过就不用撤回
  // 同一个人对同一区域：结论没变就 2 秒刷新一次（让信息保持新鲜），变了立刻报
  if (prev && prev.n === n && prev.exact === exact && prev.src === src && prev.ids.join() === ids.join() && G.time - prev.t < 2) return;
  const r = { z, n, exact, ids, src, by, t: G.time };
  B.last.set(k, r);
  B.ev.push(r);
  if (B.ev.length > 600) B.ev.splice(0, 200);
  voiceReport(team, r);
  if (G.phase === 'live' && G.v13 && (n || exact)) { const R = G.v13.rep; if (exact && n === 0) R.empty++; else if (exact) R.exact++; else R.least++; }
}
// 目击才有身份。每名听者独立关联声源，不能用发声者的真实编号或位置。
const trackFresh = v => G.time - v.t <= (v.seen ? 1.5 : 2.2);
function trackMove(team, by, id, z, seen, err = 0, kind = 'seen') {
  const B = G.board[team];
  let T = B.trk.get(by); if (!T) B.trk.set(by, T = new Map());
  for (const [k, v] of T) if (!trackFresh(v) || (v.seen && !byId(k).alive)) T.delete(k);
  const pos = seen ? byId(by).spot[id] : id;
  const old = new Set();
  const linked = v => v.z === z || losGrid(pos.x, pos.y, v.x, v.y);
  const reach = v => (G.time - v.t) * RULES.runSpeed;
  if (seen) {
    if (T.has(id)) old.add(T.get(id).z);
    // 同一目标可能在分区边缘留下多条匿名记录。一次撤回所有被目击解释的旧区。
    for (const [k, v] of T) {
      if (v.seen || D(v, pos) > (v.err || 1.2) + reach(v) + 2.5 || !linked(v)) continue;
      old.add(v.z);
      T.delete(k);
    }
    T.set(id, { x: pos.x, y: pos.y, z, t: G.time, seen, err, kind });
  } else {
    // 先用新鲜目击解释声音。同区不延长目击寿命，仍在视野内时也不让误差把人挪过区界。
    let key = null, best = Infinity;
    for (const [k, v] of T) {
      if (!v.seen) continue;
      if (v.z === z) return z;
      const d = D(v, pos);
      if (d < best && d <= err + reach(v) + 2.5 && linked(v)) { key = k; best = d; }
    }
    if (key != null) {
      const v = T.get(key);
      if (byId(by).spot[key]?.vis) return v.z;
      // 跨区只有声音支持，撤回旧目击，不把身份带到新的声源上。
      old.add(v.z);
      T.delete(key);
    }
    key = null; best = Infinity;
    for (const [k, v] of T) {
      if (v.seen) continue;
      const dt = G.time - v.t;
      // 跑步每步约 0.33 秒，同时响起的两串脚步分开记。连发枪声不受此限。
      if (kind === 'heard' && v.kind === 'heard' && dt < 0.16) continue;
      const radius = Math.min(9.5, (v.err || 1.2) + err + reach(v) + 1.5);
      const d = D(v, pos);
      if (d < best && d <= radius && linked(v)) { key = k; best = d; }
    }
    const v = T.get(key);
    if (v) old.add(v.z);
    T.set(key ?? Symbol(), {
      x: v ? lerp(v.x, pos.x, 0.5) : pos.x, y: v ? lerp(v.y, pos.y, 0.5) : pos.y,
      z, t: G.time, seen, err: v ? (v.err + err) / 2 : err, kind
    });
  }
  for (const oz of old) if (oz >= 0 && oz !== z) {
    const c = trackCount(team, by, oz);
    boardPush(team, oz, c.n, false, c.ids, c.src, by);
  }
  return z;
}
function trackCount(team, by, z) {
  const ids = []; let n = 0;
  for (const [id, k] of G.board[team].trk.get(by) || []) if (k.z === z && trackFresh(k) && (!k.seen || byId(id).alive)) { n++; if (k.seen) ids.push(id); }
  return { n, ids, src: ids.length ? 'seen' : 'heard' };
}
// p 已经收到的报点：每个报点的人对每个区域只留最新一条
function boardReports(team, p) {
  const ev = G.board[team].ev, out = [], done = new Set();
  for (let i = ev.length - 1; i >= 0; i--) {
    const r = ev[i];
    if (G.time - r.t > 14) break;
    if (!gotIt(r, p)) continue;
    const k = r.by * 100 + r.z;
    if (done.has(k)) continue;
    done.add(k); out.push(r); // 从新到旧
  }
  return out;
}
const claimFresh = c => G.time - c.t < (c.src === 'heard' ? BOARD_HEARD_AGE : BOARD_SEEN_AGE);
const claimText = c => c.exact ? (c.n === 0 ? `${ZONES[c.z].n}没人` : `${ZONES[c.z].n}就 ${c.n} 个人`) : `${ZONES[c.z].n}至少 ${c.n} 人`;
const SRC_TXT = { seen: '看到', heard: '听到脚步', kill: '击杀提示' };
// 各区域一句话的结论（地图标注、指挥日志用）
function viewOf(reps) {
  const out = new Map();
  for (const r of reps) {
    if (!r.n && !r.exact) continue;
    const cur = out.get(r.z);
    if (!cur) { out.set(r.z, { ...r }); continue; }
    // 几乎同时的两条（不同角度看同一区域）、或者新的一条只是"至少 k"：取人数多的
    if (r.n > cur.n && (cur.t - r.t < 0.6 || (!cur.exact && cur.t - r.t < 3))) { cur.n = r.n; cur.ids = [...new Set([...cur.ids, ...r.ids])]; if (r.src !== 'heard' && cur.src === 'heard') cur.src = r.src; }
  }
  return out;
}
const boardView = (team, p) => viewOf(boardReports(team, p));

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
    if (!p.alive) continue;
    // 在交火：队友从小地图 / 语音就知道，但和报点一样要过一会儿才意识到
    const F = G.board[p.team].fx;
    if ((canSeeAnyEnemy(p) || G.time - p.lastShotT < 0.5) && G.time - (p.fightT || -9) >= 0.5) {
      p.fightT = G.time;
      F.push({ k: 'fight', by: p.id, x: p.x, y: p.y, t: G.time });
      if (F.length > 200) F.splice(0, 100);
    }
    if (G.time < p.blindUntil) continue;
    const seen = new Map();
    for (const id in p.spot) {
      const e = byId(+id);
      if (!e.alive || !p.spot[id].vis) continue;
      const z = zIdx(p.spot[id]);
      if (z < 0) continue;
      trackMove(p.team, p.id, e.id, z, true);
      if (!seen.has(z)) seen.set(z, []);
      seen.get(z).push(e.id);
    }
    const cov = new Set(coveredZones(p));
    for (const z of cov) {
      const ids = seen.get(z) || [];
      // 看全了：之前以为在这里、现在没看到的人已经不在了
      const T = G.board[p.team].trk.get(p.id);
      if (T) for (const [id, k] of T) if (k.z === z && !ids.includes(id)) T.delete(id);
      boardPush(p.team, z, ids.length, true, ids, 'seen', p.id);
    }
    for (const z of seen.keys()) if (!cov.has(z)) { const c = trackCount(p.team, p.id, z); boardPush(p.team, z, c.n, false, c.ids, 'seen', p.id); }
  }
  iglStep();
}
// 听到脚步：认不出是谁，只知道那个区域有人；听得出是几串不同的脚步
function boardHeard(team, x, y, by, err = 1.5, kind = 'heard') {
  if (!G.board || by < 0) return;
  let z = zIdx(P(x, y));
  if (!(z >= 0)) return;
  z = trackMove(team, by, P(x, y), z, false, err, kind);
  const c = trackCount(team, by, z);
  boardPush(team, z, c.n, false, c.ids, c.src, by);
  return { z, n: c.n };
}
// 击杀提示：不用报点也知道是谁打死了队友、队友死在哪（击杀者在能看到阵亡者的地方）
function boardKill(t, src) {
  if (!G.board || !src || src.team === t.team) return;
  const spot = t.spot[src.id], shot = G.intel[t.team].shots.get(src.id);
  const pos = spot?.vis ? spot : shot && G.time - shot.t <= 0.5 ? shot : null;
  let z = pos ? zIdx(pos) ?? -1 : -1;
  let n = 0;
  if (z >= 0 && spot?.vis) {
    trackMove(t.team, t.id, src.id, z, true);
    const c = trackCount(t.team, t.id, z);
    n = c.n;
    boardPush(t.team, z, n, false, c.ids, 'kill', t.id);
  } else if (z >= 0) {
    ({ z, n } = boardHeard(t.team, shot.x, shot.y, t.id, shot.err, 'shot'));
  }
  voiceDeath(t, z, n);
  G.board[t.team].fx.push({ k: 'died', by: t.id, x: t.x, y: t.y, t: G.time });
  callSoon(t.team); callSoon(src.team);
}

// ---------- 某人手里的全部信息 ----------
// 认出来的敌人（看到 / 击杀提示 / 侦察 / 绊线）最后在哪；后来有人看全了那个区域却没看到他 → 不知去向
function identified(team, p, reps) {
  const out = [];
  for (const [id, list] of G.intel[team].ident) {
    let c = null;
    for (let i = list.length - 1; i >= 0 && !c; i--) if (gotIt(list[i], p)) c = list[i];
    if (!c || G.time - c.t > 8) continue;
    const z = zIdx(c);
    if (reps.some(r => r.z === z && r.exact && r.t > c.t + 0.3 && !r.ids.includes(id))) continue;
    out.push({ ...c, id, z });
  }
  return out;
}
function infoOf(team, p) {
  const B = G.board[team], n = B.ev.length + B.fx.length;
  const m = B.memo && B.memo.t === G.time && B.memo.n === n ? B.memo : (B.memo = { t: G.time, n, by: new Map() });
  let I = m.by.get(p.id);
  if (!I) {
    const reps = boardReports(team, p);
    m.by.set(p.id, I = { team, who: p.id, reps, ids: identified(team, p, reps), fx: B.fx.filter(f => f.by !== p.id && G.time - f.t < 6 && gotIt(f, p)) });
  }
  return I;
}
const siteOfZone = z => z < 0 ? null : SITES.A.approach.includes(ZONES[z].k) ? 'A' : SITES.B.approach.includes(ZONES[z].k) ? 'B' : null;
// 单个报点人在这一侧报出的最大人数（since：只算这个时间之后的）
function topReport(I, site, since = -99) {
  const by = new Map();
  for (const r of I.reps) {
    if (!r.n || r.t <= since || !claimFresh(r) || siteOfZone(r.z) !== site) continue;
    const o = by.get(r.by) || { n: 0, reps: [] };
    o.n += r.n; o.reps.push(r); by.set(r.by, o);
  }
  let best = null;
  for (const o of by.values()) if (!best || o.n > best.n) best = o;
  return best;
}
// 脚步不再打折：每人先去重、不同的人不相加，报出来的已经是偏保守的"至少几人"
// 某个点那一侧有几个敌人：seen 认出来的，heard 只知道人数的；fight / died 是那边交火、刚阵亡的队友
function siteEvidence(I, site, since = -99) {
  const N = alive(1 - I.team).length;
  const ids = I.ids.filter(c => byId(c.id).alive && G.time - c.t < BOARD_SEEN_AGE);
  const seen = ids.filter(c => c.t > since && siteOfZone(c.z) === site).length;
  const away = ids.filter(c => siteOfZone(c.z) !== site).length;
  const top = topReport(I, site, since);
  const total = Math.min(Math.max(seen, top ? top.n : 0), N - away);
  const heard = Math.max(0, total - seen);
  const fight = new Set(I.fx.filter(f => f.k === 'fight' && f.t > since && G.time - f.t < 3 && byId(f.by).alive && inSiteArea(f, site)).map(f => f.by)).size;
  const died = I.fx.filter(f => f.k === 'died' && f.t > since && G.time - f.t < 5 && inSiteArea(f, site)).length;
  return { seen, heard, fight, died, v: seen + heard };
}

// ---------- 人数核对 ----------
// 某人（p 为空 = 指挥的快照）眼里：对面还活着几个（计分板），已经定位了几个，都在哪一侧
function accountFor(team, p) {
  const N = alive(1 - team).length, I = p ? infoOf(team, p) : G.call[team];
  const pts = I ? I.ids.filter(c => byId(c.id).alive && G.time - c.t < 8).map(c => ({ x: c.x, y: c.y, id: c.id, t: c.t, src: c.src, s: siteOfZone(c.z) })) : [];
  if (I) for (const s of ['A', 'B', null]) {
    // 只知道人数的（脚步、"至少 k"）：扣掉这一侧已经认出来的人
    const top = topReport(I, s);
    let extra = top ? top.n - pts.filter(q => q.s === s).length : 0;
    for (const r of top ? top.reps : []) for (let k = 0; k < r.n && extra > 0; k++, extra--) pts.push({ x: ZONE_C[r.z].x, y: ZONE_C[r.z].y, id: -1, t: r.t, src: 'heard', s });
  }
  const sides = new Set(pts.map(q => q.s));
  return { N, loc: Math.min(pts.length, N), all: N > 0 && pts.length >= N, side: sides.size === 1 ? [...sides][0] : null, pts, oldest: pts.reduce((m, q) => Math.min(m, q.t), G.time) };
}

// ---------- 指挥 ----------
function pickIgl() {
  G.igl = [0, 1].map(team => G.players.filter(p => p.team === team).sort((a, b) => b.st.team - a.st.team)[0].id);
}
// 出大事了：指挥一处理完这条信息，马上整理一次
function callSoon(team) {
  G.callUrgent[team].push(G.time + procDelay(byId(G.igl[team])));
}
// 指挥定期整理一次信息（沟通越好越快），出大事（有人阵亡、一个区域 3 人以上、下包）提前整理
function iglStep() {
  for (const team of [0, 1]) {
    const C = G.call[team], U = G.callUrgent[team];
    if (C && G.time < C.next && !U.some(t => t <= G.time)) continue;
    G.callUrgent[team] = U.filter(t => t > G.time);
    const igl = byId(G.igl[team]);
    const info = infoOf(team, igl), view = viewOf(info.reps);
    const prev = C ? C.view : new Map();
    G.call[team] = { ...info, t: G.time, next: G.time + lerp(4, 2, TEAMS[team].comm / 100) * rr(0.85, 1.15), view };
    if (G.phase === 'live') G.v13.igl++;
    // 有 3 人以上的区域：下一拍马上再整理
    for (const c of view.values()) if (claimFresh(c) && c.n >= 3 && !(prev.get(c.z) && prev.get(c.z).n >= 3)) G.callUrgent[team].push(G.time);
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
// 团队层面：某个点的威胁（读指挥快照）
function callThreat(team, site) {
  return G.call[team] ? siteEvidence(G.call[team], site) : { seen: 0, heard: 0, fight: 0, died: 0, v: 0 };
}
