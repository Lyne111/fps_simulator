// ======================= v14.2 图权用在进攻和回防上 =======================
// 攻方：图权只决定"知道多少"，不决定打不打得成战术。决定夹击就两路一起上；
// 去小道的路还没看清时，走小道的人手里有侦察或闪光就先扔，走法和平时一样。
const linkOwned = (team, S) => ownsPath(team, S.entries.link.staging, S.entries.link.choke);
function linkBlind(team, S, link, now) {
  if (!link.length || linkOwned(team, S)) return false;
  const E = S.entries.link, r = link.find(p => p.util.recon), f = link.find(p => p !== r && p.util.flash) || (r ? null : link.find(p => p.util.flash));
  if (r) reqUtil(r, 'recon', P((E.staging.x + E.choke.x) / 2, (E.staging.y + E.choke.y) / 2), now + 0.1);
  if (f) reqUtil(f, 'flash', MID.choke, now + 0.3);
  G.v14.linkBlind++;
  log(`去 ${E.name} 的路还没看清，可能有人：${link.map(p => p.name).join('、')} ${r || f ? '先扔道具，' : ''}照样两路一起夹`, 'call', team);
  return true;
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
