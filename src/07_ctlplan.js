// ======================= v14.2 图权用在进攻和回防上 =======================
// 攻方：从集合处到小道口的路在手里，才分两路夹击；不在手里就先由走小道的人带道具去拿，拿不到就都走大道。
const LINK_TRY = 14; // 最多花这么久去拿
const linkOwned = (team, S) => ownsPath(team, S.entries.link.staging, S.entries.link.choke);
function dropLink(br, team, why) {
  const S = SITES[br.site], ids = br.groups.link.filter(id => byId(id).alive);
  const n0 = br.groups.main.length; // 接着大道那组往后排，不和他们挤同一个位置
  br.groups.main.push(...ids); br.groups.link = [];
  br.lt = { ...(br.lt || {}), done: true };
  if (!ids.length) return;
  ids.forEach((id, i) => setTask(byId(id), goTask(spread(S.entries.main.staging, n0 + i), S.entries.main.choke, `转进 ${S.entries.main.name}`, 'auto', { quiet: true, quietR: 14 })));
  G.v14.linkDrop++;
  voiceCall(team, `${S.entries.link.name}没拿到，都走${S.entries.main.name}`);
  log(`${S.entries.link.name} 没拿到（${why}）→ 不夹击，都走 ${S.entries.main.name}`, 'call', team);
}
// 进点前调用：'go' 可以打了；'wait' 还在拿小道
function takeLink(br, team, ps, tl) {
  const S = SITES[br.site], E = S.entries.link, link = br.groups.link.map(byId).filter(p => p.alive), need = attackNeed(br, team, ps);
  if (!link.length) { br.groups.link = []; return 'go'; }
  const L = br.lt && br.lt.site === br.site ? br.lt : null;
  if (linkOwned(team, S)) {
    if (L && !L.ok) { L.ok = true; G.v14.linkGot++; voiceCall(team, `${E.name}拿到了，可以夹`); log(`去 ${E.name} 的路已经确定没人 → 可以两边夹 ${br.site} 点`, 'call', team); }
    return 'go';
  }
  if (!L) {
    if (tl < need + LINK_TRY || ps.length < 3) { dropLink(br, team, ps.length < 3 ? '人手不够' : '没时间去拿了'); return 'go'; }
    if (link.length < 2) { // 一个人去拿太冒险，从大道那组叫一个近的
      const m = br.groups.main.map(byId).filter(p => p.alive && G.spike.carrier !== p.id && travelDist(p, E.staging) < 22).sort((a, b) => travelDist(a, E.staging) - travelDist(b, E.staging))[0];
      if (!m || br.groups.main.length < 3) { dropLink(br, team, '只有一个人能去'); return 'go'; }
      br.groups.main = br.groups.main.filter(id => id !== m.id); br.groups.link.push(m.id); link.push(m);
    }
    // 走到小道口前、点里还看不到的地方
    const path = findPath(E.staging, E.choke) || [E.choke];
    let at = P(E.staging.x, E.staging.y), c = E.staging;
    for (const q of path) { const k = Math.max(1, Math.ceil(D(c, q))); for (let i = 1; i <= k; i++) { const m = P(lerp(c.x, q.x, i / k), lerp(c.y, q.y, i / k)); if (D(m, E.choke) > 4 && walkP(m.x, m.y) && !losGrid(m.x, m.y, S.center.x, S.center.y)) at = m; } c = q; }
    br.lt = { site: br.site, t: G.time, at, n: link.length };
    G.v14.linkTry++;
    const f = link.find(p => p.util.flash), r = link.find(p => p !== f && p.util.recon);
    if (f) reqUtil(f, 'flash', MID.choke, G.time + 0.8);
    if (r) reqUtil(r, 'recon', P((at.x + E.choke.x) / 2, (at.y + E.choke.y) / 2), G.time + 0.3);
    link.sort((a, b) => isHurt(a) - isHurt(b) || b.st.aggr - a.st.aggr).forEach((p, i) => setTask(p, goTask(i ? spread(at, i) : at, E.choke, `${i ? '跟着补枪 · ' : ''}拿 ${E.name} 图权`, 'auto', { quiet: true, quietR: 99 })));
    voiceCall(team, `${vNames(team, link)}先把${E.name}拿下来，再一起打${br.site}`);
    log(`去 ${E.name} 的路上可能有人，现在夹不了 → ${link.map(p => p.name).join('、')} 先去拿，其他人在 ${S.entries.main.name} 等`, 'call', team);
    return 'wait';
  }
  const foes = contactsOf(team, 3).filter(c => D(c, L.at) < 14).length;
  const why = link.length < L.n && foes >= link.length ? '人没了' : G.time - L.t > LINK_TRY ? '拖太久' : tl < need + 3 ? '没时间了' : '';
  if (why) { dropLink(br, team, why); return 'go'; }
  return 'wait';
}
// 选点参考：我方在哪一侧拿到的图权多（正数偏 A）
const ctlLean = team => ['main', 'link'].reduce((s, e) => s + owns(team, 'A' + e) - owns(team, 'B' + e), 0);

// 守方回防：不全从一个方向进。先各自在自己那边站住，再按路程错开出发、同一刻露头
function splitRally(team, grp, site, aim, left) {
  const S = SITES[site], R = MAP.nav.rally && MAP.nav.rally[site] ? MAP.nav.rally[site].map(q => P(q[0], q[1])) : S.retake, foes = contactsOf(team, 6);
  const far = grp.filter(p => p.alive && !p.saving && !inRect(p, S.rect) && D(p, S.center) > 9 && !canSeeAnyEnemy(p));
  if (far.length < 2 || far.length < grp.length) return; // 已经有人在点里：本来就不是一个方向
  const side = p => { const t = p.task && p.task.pos ? p.task.pos : p; return travelDist(t, R[0]) <= travelDist(t, R[1]) ? 0 : 1; };
  const n = [0, 0]; for (const p of far) n[side(p)]++;
  if (n[0] && n[1]) return;
  const a = n[0] ? 0 : 1, b = 1 - a, to = R[b];
  const ok = far.map(p => ({ p, x: runT(p, to) - runT(p, R[a]) }))
    .filter(o => o.x < 7 && runT(o.p, to) + runT(to, aim) + RULES.defuseTime + 4 < left && foes.every(f => D(f, to) > 7 && !losGrid(f.x, f.y, to.x, to.y)) && pathHidden(o.p, to, foes) && ownsPath(team, o.p, to, 0.5))
    .sort((u, v) => u.x - v.x).slice(0, far.length >= 4 ? 2 : 1);
  if (!ok.length) return;
  for (const [i, { p }] of ok.entries()) setTask(p, goTask(i ? spread(to, i) : to, aim, `回防集合 ${site}（另一边）`, 'run'));
  G.v14.rtSplit++; G.v14.rtSplitR = G.round;
  const nm = zoneName(to.x, to.y);
  voiceCall(team, `${vNames(team, ok.map(o => o.p))}走${nm}，两边一起进`);
  log(`回防 ${site} 点分两个方向：${ok.map(o => o.p.name).join('、')} 去 ${nm}，其他人走 ${zoneName(R[a].x, R[a].y)}，到位再一起进`, 'call', team);
}
// 每人该等多久再出发，才能同时到（离得太远的最多等 3 秒）
function goWaits(ps, to) {
  const eta = ps.map(p => runT(p, to(p))), T = Math.min(Math.max(...eta), Math.min(...eta) + 3);
  return new Map(ps.map((p, i) => [p.id, Math.max(0, T - eta[i])]));
}
// 到时间了才把任务交给他
function runLater(o) {
  if (!o.q || !o.q.length) return;
  o.q = o.q.filter(e => {
    const p = byId(e.id);
    if (!p.alive || p.saving) return false;
    if (G.time < e.at) { p.waitGrp = G.time + 0.6; return true; }
    setTask(p, e.task); return false;
  });
}
