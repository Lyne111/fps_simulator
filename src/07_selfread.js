// ======================= v13 个人快速决策：不用等指挥 =======================
// 击杀提示、队友交火、看到/听到的报点，这些自己收到了就能推出结论，马上行动。
// 典型场景：3v3，B 点两名队友和进攻方三人交火，A 点的最后一人从击杀提示和交火报点知道对面三个人都在 B → 直接回防。
const SRC_NAME = { seen: '看到', recon: '侦察', wire: '绊线', shot: '击杀提示', heard: '脚步' };
// ---- v13.3 换防区的承诺 ----
// 决定去哪个点就执行下去：10 秒内，同级或更低的规则不能再改他的防区，更高级的可以。
// 级别：3 快攻 / 指挥确认的集合回防 / 对面都对上了；2 个人自己判断；1 加一人、调回来；0 补没人守的点
// 例外（真被假打骗了）：要回的那一侧，在他动身之后又出现 2 人以上的新证据，而且比现在这边多 → 允许掉头。evSite 是证据所在的点
// 补没人守的点不算什么大事：回防过来的人（2 级以上）20 秒内不会被它拉走，免得刚到又跑回去
const COMMIT_T = 10, COMMIT_LANE = 20;
function canMove(br, p, to, prio, evSite = to) {
  const c = p.cm;
  if (br.area[p.id] === to || !c || c.r !== G.round || G.time - c.t >= (prio === 0 && c.prio >= 2 ? COMMIT_LANE : COMMIT_T) || prio > c.prio) return true;
  if (prio > 0 && (evSite === 'A' || evSite === 'B')) {
    const I = infoOf(p.team, p), a = siteEvidence(I, evSite, c.t), b = siteEvidence(I, other(evSite));
    if (a.seen + a.heard >= 2 && a.seen + a.heard > b.seen + b.heard) return true;
  }
  if (!c.held) { c.held = true; G.v13.held++; } // 同一次承诺只计一次
  return false;
}
function moveArea(br, p, to, prio, evSite = to) {
  if ((prio <= 1 && !canIssue(p, 'posture', null)) || !canMove(br, p, to, prio, evSite)) return false;
  if (br.area[p.id] === to) return true;
  if (prio <= 1 && p.own?.src !== 'gamble') {
    const goal = to === 'mid' ? MID.choke : nearestRetake(p, to);
    if (!directOrder(p, goTask(goal, to === 'mid' ? MID.choke : SITES[to].center, '补防 ' + to, 'run', { mute: true }), 'posture')) return false;
  }
  if (br.area[p.id] == null) { br.area[p.id] = to; return true; }
  const c = p.cm;
  if (c && c.r === G.round && G.time - c.t < COMMIT_T && prio <= c.prio) G.v13.turn++;
  p.cm = { r: G.round, t: G.time, prio };
  br.area[p.id] = to;
  return true;
}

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
    if (!canMove(br, p, os, 2) || !issue(p, goTask(nearestRetake(p, os), S.center, `回防 ${os}（自己判断）`, 'run'), 'self')) continue;
    moveArea(br, p, os, 2);
    p.selfRead = G.time; p.laneT = G.time;
    const prev = br.push && br.push.site === os && !br.push.done ? br.push : null;
    br.push = { site: os, ids: [...new Set([...(prev ? prev.ids : []), p.id])], t0: prev ? prev.t0 : G.time };
    br.rot[os] = G.time; br.rotLevel[os] = 2;
    G.v13.self++;
    const by = {};
    for (const c of acc.pts.slice(0, acc.N)) { const k = SRC_NAME[c.src] || '报点'; by[k] = (by[k] || 0) + 1; }
    const why = Object.entries(by).map(([k, n]) => `${k} ${n}`).join('、');
    say(team, p, `${allAt(acc.N, os)}，我回防`, 'self');
    log(`${p.name} 自己对上了对面 ${acc.N} 人（${why}），都在 ${os} 点 → 不等指挥，直接回防`, 'call', team);
  }
  selfRotateTick(br, team);
}

// v13.2 自己看出另一个点被大举进攻：不等指挥整理，先动身。
// 证据都是自己已经收到的（都有延迟）：报点（看到 / 脚步）、那边队友正在交火、那边刚有队友阵亡（击杀提示）。
// 自己这边没动静才走；自己这个点至少留一个人（哨卫优先留下），中路的人先走。
const selfThreat = (team, p, site) => siteEvidence(infoOf(team, p), site);
// v13.4 确认进攻：看到 2 人以上，或 3 人以上且那边有队友在交火 / 刚阵亡（指挥和个人共用）
const attackSure = t => t.seen >= 2 || (t.seen + t.heard >= 3 && t.fight + t.died > 0);
function selfRotateTick(br, team) {
  const ps = alive(team).filter(p => !p.saving && !p.hunting && !p.blastEsc && !p.defusing && !canSeeAnyEnemy(p) && G.time - p.lastShotT > 1.5 && G.time - (p.selfRead || -99) > 6)
    .sort((a, b) => (br.area[a.id] !== 'mid') - (br.area[b.id] !== 'mid') || (a.role === 'sent') - (b.role === 'sent'));
  for (const p of ps) {
    const own = br.area[p.id];
    for (const site of ['A', 'B']) {
      if (own === site || inSiteArea(p, site) || (p.task && inSiteArea(p.task.pos, site))) continue;
      const t = selfThreat(team, p, site);
      if (!attackSure(t)) continue; // 只听到脚步：等指挥安排，不自己离开
      if (own === 'A' || own === 'B') {
        if (selfThreat(team, p, own).v >= 1) continue; // 自己这边也有动静，不走
        const stay = alive(team).filter(m => m !== p && br.area[m.id] === own).length;
        if (!stay) continue; // 自己是这个点最后一个人，留下
      }
      if (!canMove(br, p, site, 2) || !issue(p, goTask(nearestRetake(p, site), SITES[site].center, `回防 ${site}（自己判断）`, 'run'), 'self')) continue;
      moveArea(br, p, site, 2);
      p.selfRead = G.time; p.laneT = G.time;
      const prev = br.push && br.push.site === site && !br.push.done ? br.push : null;
      br.push = { site, ids: [...new Set([...(prev ? prev.ids : []), p.id])], t0: prev ? prev.t0 : G.time };
      G.v13.selfRot++;
      const why = [t.seen && `看到 ${t.seen} 人`, t.heard && `脚步 ${t.heard} 人`, t.fight && `${t.fight} 名队友在交火`, t.died && `${t.died} 名队友阵亡`].filter(Boolean).join('、');
      say(team, p, `${site}点${t.seen ? `看到${cnN(t.seen)}个` : `至少${cnN(t.v)}个人`}${t.died ? '，还倒了人' : t.fight ? '，打起来了' : ''}，我先回防`, 'self');
      log(`${p.name} 自己判断 ${site} 点被大举进攻（${why}）→ 不等指挥，先去回防`, 'call', team);
      break;
    }
  }
}
