// ======================= v13 个人快速决策：不用等指挥 =======================
// 击杀提示、队友交火、看到/听到的报点，这些自己收到了就能推出结论，马上行动。
// 典型场景：3v3，B 点两名队友和进攻方三人交火，A 点的最后一人从击杀提示和交火报点知道对面三个人都在 B → 直接回防。
const SRC_NAME = { seen: '看到', recon: '侦察', wire: '绊线', shot: '击杀提示', heard: '脚步' };
function selfReadTick(br, team) {
  if (G.phase !== 'live' || G.spike.state === 'planted' || br.retake) return;
  for (const p of alive(team)) {
    if (p.saving || p.hunting || p.blastEsc || p.defusing || canSeeAnyEnemy(p) || G.time - p.lastShotT < 1.5) continue;
    if (G.time - (p.selfRead || -99) < 6) continue;
    const acc = accountFor(team, p);
    if (!acc.all || !acc.side || G.time - acc.oldest > 6) continue;
    const os = acc.side, S = SITES[os];
    if (br.area[p.id] === os || inSiteArea(p, os) || (p.task && inSiteArea(p.task.pos, os))) continue;
    // 对面按时间算还能回到这边就不动（和指挥的判断一样）
    const here = inSiteArea(p, other(os)) ? SITES[other(os)].center : P(p.x, p.y);
    if (!acc.pts.every(c => travelDist(c, here) / RULES.runSpeed > G.time - c.t + 4)) continue;
    p.selfRead = G.time; p.laneT = G.time;
    br.area[p.id] = os;
    setTask(p, goTask(nearestRetake(p, os), S.center, `回防 ${os}（自己判断）`, 'run'));
    const prev = br.push && br.push.site === os && !br.push.done ? br.push : null;
    br.push = { site: os, ids: [...new Set([...(prev ? prev.ids : []), p.id])], t0: prev ? prev.t0 : G.time };
    br.rot[os] = G.time; br.rotLevel[os] = 2;
    G.v13.self++;
    const by = {};
    for (const c of acc.pts.slice(0, acc.N)) { const k = SRC_NAME[c.src] || '报点'; by[k] = (by[k] || 0) + 1; }
    const why = Object.entries(by).map(([k, n]) => `${k} ${n}`).join('、');
    log(`${p.name} 自己对上了对面 ${acc.N} 人（${why}），都在 ${os} 点 → 不等指挥，直接回防`, 'call', team);
  }
}
