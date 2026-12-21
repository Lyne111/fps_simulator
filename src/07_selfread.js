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
  selfRotateTick(br, team);
}

// v13.2 自己看出另一个点被大举进攻：不等指挥整理，先动身。
// 证据都是自己已经收到的：报点（看到 / 脚步）、那边队友正在交火、那边刚有队友阵亡（击杀提示）。
// 自己这边没动静才走；自己这个点至少留一个人（哨卫优先留下），中路的人先走。
function selfThreat(team, p, site) {
  const S = SITES[site];
  let seen = 0, heard = 0;
  for (const c of boardView(team, p).values()) {
    if (!claimFresh(c) || !S.approach.includes(ZONES[c.z].k)) continue;
    const id = c.src === 'heard' ? 0 : Math.max(c.ids.length, c.exact ? c.n : 0);
    seen += id; heard += Math.max(0, c.n - id);
  }
  let fight = 0, died = 0;
  for (const m of alive(team)) if (m !== p && inSiteArea(m, site) && (canSeeAnyEnemy(m) || G.time - m.lastShotT < 1.5)) fight++;
  for (const k of G.kills) if (k.vt === team && G.time - k.t < 4 && inSiteArea(byId(k.v), site)) died++;
  return { seen, heard, fight, died, v: seen + heard * 0.7 };
}
function selfRotateTick(br, team) {
  const ps = alive(team).filter(p => !p.saving && !p.hunting && !p.blastEsc && !p.defusing && !canSeeAnyEnemy(p) && G.time - p.lastShotT > 1.5 && G.time - (p.selfRead || -99) > 6)
    .sort((a, b) => (br.area[a.id] !== 'mid') - (br.area[b.id] !== 'mid') || (a.role === 'sent') - (b.role === 'sent'));
  for (const p of ps) {
    const own = br.area[p.id];
    for (const site of ['A', 'B']) {
      if (own === site || inSiteArea(p, site) || (p.task && inSiteArea(p.task.pos, site))) continue;
      const t = selfThreat(team, p, site);
      // 大举进攻：3 人以上，或 2 人看到 + 队友在交火 / 刚阵亡
      const big = t.v >= 3 || (t.seen >= 2 && (t.fight || t.died)) || (t.v >= 2 && t.fight + t.died >= 2);
      if (!big) continue;
      if (own === 'A' || own === 'B') {
        if (selfThreat(team, p, own).v >= 1) continue; // 自己这边也有动静，不走
        const stay = alive(team).filter(m => m !== p && br.area[m.id] === own).length;
        if (!stay) continue; // 自己是这个点最后一个人，留下
      }
      p.selfRead = G.time; p.laneT = G.time;
      br.area[p.id] = site;
      setTask(p, goTask(nearestRetake(p, site), SITES[site].center, `回防 ${site}（自己判断）`, 'run'));
      const prev = br.push && br.push.site === site && !br.push.done ? br.push : null;
      br.push = { site, ids: [...new Set([...(prev ? prev.ids : []), p.id])], t0: prev ? prev.t0 : G.time };
      G.v13.selfRot = (G.v13.selfRot || 0) + 1;
      const why = [t.seen && `看到 ${t.seen} 人`, t.heard && `脚步 ${t.heard} 人`, t.fight && `${t.fight} 名队友在交火`, t.died && `${t.died} 名队友阵亡`].filter(Boolean).join('、');
      log(`${p.name} 自己判断 ${site} 点被大举进攻（${why}）→ 不等指挥，先去回防`, 'call', team);
      break;
    }
  }
}
