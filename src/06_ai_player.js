// ======================= 个人 AI =======================
// task: { kind:'go'|'plant'|'defuse'|'pickup', pos, aim, mode:'run'|'walk'|'auto', label, entry }
// 非交火的站位任务：到了要站着等的点，挪到附近的掩体边（看住任务的瞄准方向，以及 watch 里的其他入口）
function spaceDefense(p, t) {
  // 集合时分开站位，保留拆包者的操作空间。待接令的位置同样不能占用。
  if (p.team !== G.atk && t?.kind === 'go') {
    const occupied = matesOf(p).flatMap(reserved);
    if (G.planted) occupied.push(G.spike);
    const free = q => occupied.every(v => D(q, v) > 1.6);
    if (!free(t.pos)) {
      const a = t.pos, candidates = [];
      for (let y = (a.y | 0) - 5; y <= (a.y | 0) + 5; y++)
        for (let x = (a.x | 0) - 5; x <= (a.x | 0) + 5; x++) {
          const q = P(x + 0.5, y + 0.5);
          if (!walk(x, y) || !free(q) || !losGrid(q.x, q.y, a.x, a.y)) continue;
          const hard = coverScore(x, y) > 0;
          if (t.solo && !hard) continue;
          const sees = !t.aim || losGrid(q.x, q.y, t.aim.x, t.aim.y);
          candidates.push({ q, cost: D(q, a) + (sees ? 0 : 3) + (hard ? 0 : 1) });
        }
      t.pos = candidates.sort((a, b) => a.cost - b.cost)[0]?.q || a;
    }
  }
}
function setTask(p, t) {
  if (p.blastEsc && !(t && t.blast)) return; // 正在撤出爆炸范围
  if (p.saving && !t?.blast && !(t && t.save)) return; // 决定保枪的人不再接别的任务
  if (p.hunting && !t?.blast && !(t && t.hunt)) return; // 去搜保枪人员的人同理
  if (t && t.kind === 'go' && t.pos && !t.noCover && !p.saving) {
    const watch = [t.aim, ...(t.watch || [])].filter(Boolean);
    const q = coverSpot(t.pos, watch, p.team);
    if (q !== t.pos) { t.pos = q; t.covered = true; }
  }
  spaceDefense(p, t);
  if (t && t.kind === 'go') {
    if (t.hold === undefined && t.ent) t.hold = true; // 守某个入口的任务都算架枪
    if (t.hold) { t.hk = t.hk || (OFF_TILES.has((t.pos.y | 0) * MW + (t.pos.x | 0)) ? 'off' : 'pre'); G.v12.hold[t.hk]++; }
  }
  if (p.jig) endJig(p, G.time);
  // 延迟命令实际生效后才终止旧任务的补枪、追击和突烟承诺。
  if (t?.regroup || t?.cmd) {
    dropTrade(p); dropChase(p);
    if (t.regroup) p.pushFrom = p.pushUntil = 0;
  }
  if (t?.blast || t?.interrupt || t?.save || t?.hunt || t?.kind === 'defuse') {
    dropChase(p); dropTrade(p);
    p.act = p.reBack = p.split = p.hide = p.coldAngle = p.bolt = p.pick = null;
    p.strafeDir = 0;
  }
  p.task = t;
}
// 生效任务只由 setTask 安装。团队查询最新命令，个人始终执行 p.task。
const RANK = {
  blast: 9, save: 8, hunt: 8, interrupt: 7, defuse: 7, plant: 7, pickup: 7,
  cmd: 6, reset: 6, switch: 6, exec: 5, push: 5, retake: 5, self: 4, rush: 4,
  reinforce: 3, posture: 3, pair: 3, fwd: 2, space: 2, gamble: 2,
  zx: 1, repos: 1, soloFlip: 1, lane: 1
};
const LEASE = [0, 2, Infinity, 3, 6, 6, 10, Infinity, Infinity, Infinity];
const orderOf = p => p.next?.t || p.task;
const reserved = p => [p.task?.pos, p.next?.t.pos].filter(Boolean);
const dropTrade = p => { p.trade = null; };
const dropChase = p => { p.chase = null; };
function repath(p) { p.path = null; p.pathT = -Infinity; }
function cancelPlay(p) {
  const br = G.brains[p.team], src = p.own?.src;
  if (src === 'fwd' && br.fwd) {
    const fw = br.fwd;
    fw.state = 'done';
    if (fw.buddy != null && fw.buddy !== p.id) fwdBuddyBack(fw);
    fw.buddy = null;
  }
  if (src === 'space' && br.space) br.space.st = 'done';
  if (src === 'gamble' && br.gamble) br.gamble.state = 'done';
  for (const q of alive(p.team)) q.utilReq = q.utilReq.filter(u => u.why !== src);
}
function ownsTask(p) {
  const o = p.own, br = G.brains[p.team];
  if (!o || o.r !== G.round || G.time >= o.until) return false;
  switch (o.src) {
    case 'plant': return !G.planted && G.spike.carrier === p.id;
    case 'pickup': return G.spike.state === 'dropped';
    case 'interrupt': return !!tapReport(p.team, p);
    case 'hunt': return !!p.hunting;
    case 'save': return p.saving;
    case 'fwd': return br.fwd && br.fwd.state !== 'done';
    case 'gamble': return br.gamble?.state === 'go' && G.time < br.gamble.until;
    case 'space': return br.space && br.space.st !== 'done' && br.phase === 'control';
    case 'cmd': case 'reset': return !!cmdOf(br);
    case 'switch': return br.phase === 'gather';
    default: return true;
  }
}
function canIssue(p, src, pos) {
  const rank = RANK[src], o = p.own, cur = orderOf(p);
  if (!rank) throw Error('未知任务来源 ' + src);
  if (!p.alive || (p.blastEsc && rank < 9) || (p.saving && rank < 8) ||
      (p.hunting && rank < 8) || ((p.planting || p.defusing) && rank < 8)) return false;
  if (!ownsTask(p)) return true;
  if (rank < o.rank) return false;
  return !(rank === o.rank && src !== o.src && G.time - o.t < 1 && cur?.pos && pos && D(cur.pos, pos) > 2.5);
}
function issue(p, t, src, { delay = 0 } = {}) {
  if (!canIssue(p, src, t.pos) || (!t.blast && ((p.saving && !t.save) || (p.hunting && !t.hunt)))) return false;
  const reposition = src === 'lane' || src === 'zx' || src === 'repos';
  if (reposition && G.time - p.lastReposition < 6) return false;
  if (reposition) p.lastReposition = G.time;
  const rank = RANK[src];
  if (p.own?.rank === 2 && rank > 2) cancelPlay(p);
  if (src === 'interrupt') t.interrupt = true;
  if (src === 'exec' && t.entry !== undefined) t.execute = true;
  if (rank > 3) p.order = null;
  p.own = { src, rank, t: G.time, until: G.time + LEASE[rank], r: G.round };
  if (delay > 0) p.next = { t, at: G.time + delay };
  else { p.next = null; setTask(p, t); }
  return true;
}
function directOrder(p, t, src) {
  return issue(p, t, src, { delay: p.id === G.igl[p.team] ? 0 : procDelay(p) });
}
function acceptOrder(p, now) {
  if (!p.next || now < p.next.at) return;
  if (p.planting || p.defusing || p.blastEsc || p.saving || p.hunting ||
      (p.own?.src === 'plant' && G.spike.carrier !== p.id)) {
    p.next = p.own = null;
    return;
  }
  if (!ownsTask(p)) { p.next = p.own = null; return; }
  if (p.act || p.reBack || p.lowDuel || p.bolt?.until > now || p.dodge || p.split ||
      p.throwUntil > now || p.blindUntil > now || (p.hp < 35 && canSeeAnyEnemy(p))) return;
  const n = p.next.t;
  p.next = null;
  setTask(p, n);
  if (!n.mute) voiceAccept(p, n);
}
// 从 a 直走到 b，身子会不会蹭到墙角
function bodyFits(a, b) {
  const d = D(a, b), nx = -(b.y - a.y) / (d || 1) * 0.25, ny = (b.x - a.x) / (d || 1) * 0.25;
  for (let s = 0.2; s < d; s += 0.2) {
    const x = lerp(a.x, b.x, s / d), y = lerp(a.y, b.y, s / d);
    if (!walkP(x, y) || !walkP(x + nx, y + ny) || !walkP(x - nx, y - ny)) return false;
  }
  return true;
}
function goTask(pos, aim, label, mode = 'auto', extra = {}) { return { kind: 'go', pos: P(pos.x, pos.y), aim: aim ? P(aim.x, aim.y) : null, label, mode, ...extra }; }

function navGoal(pos) {
  if (walkP(pos.x, pos.y)) return pos;
  const [x, y] = nearestWalk(pos.x, pos.y);
  return P(x + 0.5, y + 0.5);
}
function ensurePath(p, pos) {
  pos = navGoal(pos);
  if (!p.pathGoal || D(p.pathGoal, pos) > 0.6 || G.time - p.pathT > 5 || !p.path) {
    const expW = p.team !== G.atk && G.spike.state !== 'planted' ? 2.5 : 0;
    const same = p.path && p.path.length && p.pathGoal && D(p.pathGoal, pos) <= 0.6 ? p.path : null; // 目标没变，只是定时重算
    NAV_TEAM = smokeOK(p) ? -1 : p.team;
    p.path = findPath(p, pos, expW);
    // 绕开烟要绕远路（跨半张图）就不绕：走原路，到烟边等烟散或等队友突烟
    if (NAV_TEAM >= 0 && p.path && G.smokes.some(sm => sm.on && sm.known[p.team] && sm.team !== p.team)) {
      NAV_TEAM = -1;
      const direct = findPath(p, pos, expW);
      // 绕路多花的时间比等烟散还长，也不绕（不然绕到一半烟散了又掉头）
      const sm = direct && direct.map(q => enemySmokeAt(q.x, q.y, p.team)).find(Boolean);
      if (sm) { const more = pathLenP(p.path) - pathLenP(direct); if (more > 10 || more / RULES.runSpeed > sm.t1 - G.time) p.path = direct; }
      NAV_TEAM = p.team;
    }
    // 钻烟：胆大心细的人偶尔直接静步穿过挡路的敌方烟
    if (NAV_TEAM >= 0 && p.path && p.st.aggr >= 70 && p.st.sense >= 65 && G.smokes.some(sm => sm.on && sm.known[p.team] && sm.team !== p.team && D(sm, p) < 14) && rng() < 0.15) {
      NAV_TEAM = -1;
      const direct = findPath(p, pos, expW);
      if (direct && direct.some(q => enemySmokeAt(q.x, q.y, p.team)) && pathLenP(direct) + 3 < pathLenP(p.path)) {
        p.path = direct; p.diveUntil = G.time + 6; p.stats.dive = (p.stats.dive || 0) + 1;
        log(`${p.name} 胆大心细，静步钻烟`, 'call', p.team);
      }
    }
    NAV_TEAM = -1;
    const np = p.path;
    // v13.6 定时重算出一条要掉头的新路线，又近不了多少：继续走原来的（原路正被敌方烟挡着才换）
    if (same && bodyFits(p, same[0]) && !same.some(q => inEnemyMolly({ ...q, team: p.team })) && np && np.length && D(p, same[0]) > 0.3 && D(p, np[0]) > 0.3 && Math.abs(adiff(ang(p, same[0]), ang(p, np[0]))) > 2 &&
      pathLen(p, same) < pathLen(p, np) + 10 && (smokeOK(p) || !same.some(q => enemySmokeAt(q.x, q.y, p.team)))) { p.path = same; G.v13.keepPath++; }
    // 第一个路径点常常是脚下这一格的中心：已经不顺路就跳过，免得每次重算都先退回格子中间
    else if (np && np.length > 1 && D(p, np[0]) < 0.75 && D(p, np[1]) <= D(np[0], np[1]) + 0.1 && bodyFits(p, np[1])) np.shift();
    p.pathGoal = P(pos.x, pos.y);
    p.pathT = G.time;
  }
}
function pathLenP(path) { let l = 0; for (let i = 1; i < path.length; i++) l += D(path[i - 1], path[i]); return l; }
// 前面这一步要不要踩进敌方燃烧区：不急就在边上等它烧完
function mollyUrgent(p) {
  if (G.spike.state === 'planted') return p.team !== G.atk && RULES.spikeTime - (G.time - G.spike.plantT) < RULES.defuseTime + 3;
  return p.team === G.atk && G.brains[p.team].tempo >= 2;
}
// 在燃烧区内直接选可走的出口。常规 clearLine 会排除着火的起点。
function escapeFire(p, fire) {
  // 急攻反复擦到火边，下一格仍在火内时，沿现有路线检查最近的安全出口。
  if (p.escape?.fire === fire && mollyUrgent(p) &&
      (p.escape.route === p.path || (p.stuckT > 1 && p.excursion < 0.75)) &&
      p.pathGoal && p.task?.pos && D(p.pathGoal, p.task.pos) < 0.6 && p.path?.length) {
    let len = 0, prev = p;
    for (const q of p.path) {
      len += D(prev, q); prev = q;
      if (len > RULES.runSpeed * 1.3) break;
      if (!inEnemyMolly({ ...q, team: p.team }) && D(q, p.task.pos) < D(p, p.task.pos)) {
        p.escape.route = p.path;
        return p.task.pos;
      }
    }
  }
  // 急攻时反复擦过同一片火的边缘，若前方相邻拐点已出火，沿原路脱离。
  // 只沿用当前路径的下一段，不直接朝任务终点移动。
  const next = p.path?.[0];
  if (p.escape?.fire === fire && mollyUrgent(p) && p.stuckT > 1 && p.excursion < 0.75 &&
      p.task?.pos && next && next !== p.escape.goal && D(p, next) <= Math.SQRT2 && D(next, fire) > fire.r &&
      !inEnemyMolly({ ...next, team: p.team }) && D(next, p.task.pos) < D(p, p.task.pos)) {
    p.escape.goal = next;
    return next;
  }
  if (p.escape?.fire === fire && D(p, p.escape.goal) > 0.3) return p.escape.goal;
  let best = null, distance = 10;
  for (let i = 0; i < 16; i++) {
    const a = ang(fire, p) + i * Math.PI / 8;
    const q = P(fire.x + (fire.r + 0.65) * Math.cos(a), fire.y + (fire.r + 0.65) * Math.sin(a));
    const len = D(p, q);
    if (len >= distance || inEnemyMolly({ ...q, team: p.team })) continue;
    let clear = true;
    for (let j = 1, n = Math.ceil(len / 0.2); j <= n; j++) {
      const x = lerp(p.x, q.x, j / n), y = lerp(p.y, q.y, j / n);
      if (!walkP(x + 0.28, y) || !walkP(x - 0.28, y) || !walkP(x, y + 0.28) || !walkP(x, y - 0.28)) {
        clear = false; break;
      }
    }
    if (clear) { best = q; distance = len; }
  }
  if (best) p.escape = { fire, goal: best };
  return best;
}
function spliceDetour(p, q, allowBack = false) {
  const [n0, n1] = p.path, prevNav = NAV_TEAM;
  try {
    NAV_TEAM = smokeOK(p) ? -1 : p.team;
    // 两段方向点积为负时，绕回旧拐点会掉头。
    if (n1 && (D(p, n0) < 0.75 || (n0.x - q.x) * (n1.x - n0.x) + (n0.y - q.y) * (n1.y - n0.y) < 0)) {
      if (clearLine(q.x, q.y, n1.x, n1.y)) { p.path[0] = q; return true; }
      // 只有卡住脱困允许绕回旧拐点。
      if (!allowBack) return false;
    }
    if (!clearLine(q.x, q.y, n0.x, n0.y)) return false;
    p.path.unshift(q);
    return true;
  } finally {
    NAV_TEAM = prevNav;
  }
}

function stepMove(p, pos, speed) {
  pos = navGoal(pos);
  if (pos === p.escape?.goal) {
    p.pathGoal = null;
    p.path = [pos];
  } else ensurePath(p, pos);
  if (!p.path?.length && p.task?.retakeCover && D(p, pos) < 2) {
    // 包旁的预设掩护点不可达时留在本侧，给拆包手让出过道。
    p.task.pos = P(p.x, p.y);
    spaceDefense(p, p.task);
    return true;
  }
  if (!p.path || !p.path.length) return false;
  // 收到突烟时刻后，若绕烟路线仍在把人带离包点，先回到入口；到点前仍不穿烟。
  if (p.task?.execute && pos === p.task.pos && G.time < p.pushFrom && !smokeOK(p) &&
      D(p, pos) > D(p.lastPos, pos) + 1.5 && D(p.path[0], pos) > D(p, pos)) {
    const direct = findPath(p, pos);
    if (direct?.length && pathLenP(direct) + 3 < pathLenP(p.path)) p.path = direct;
  }
  // 三人堵在同一个拐角，后排短停让前排先走。补枪和强拆照常通过。
  // 捡枪时外层不执行让路，这里也不让，否则每帧重设让路会原地僵住。
  if (p.stuckT > 2 && p.excursion < 0.3 && p.task?.kind === 'go' && !p.task.interrupt && !p.pick &&
      !(p.trade && G.time < p.trade.until) && matesOf(p).filter(m => D(p, m) < 0.65).length >= 2 && microGate(p, 'yield')) {
    p.yieldUntil = G.time + (tempoFor(p) ? 0.3 : 0.45);
    p.path = null;
    return true;
  }
  // 两人挤在同一拐角时，不必同时踩到格心。只在下一段可直达时略过中间点。
  // 一段时间没有净位移时重新从当前位置寻路，保留原三秒检测。
  if (p.stuckT > 1 && D(p, p.lastPos) < 0.22 && G.time - p.pathT > 0.9 &&
      G.time - (p.waitSmokeT || -9) > 1) {
    p.path = null; ensurePath(p, pos);
    if (!p.path?.length) return false;
  }
  if (p.path.length > 1 && D(p, p.path[0]) < 0.42 &&
      matesOf(p).some(q => D(p, q) < 0.65) &&
      // 两人挤在燃烧区边缘时，允许离开脚下的惩罚格。墙体、前方火区和烟仍照常检查。
      clearLine(p.x, p.y, p.path[1].x, p.path[1].y,
        p.stuckT > 1 && p.excursion < 0.75 && !inEnemyMolly(p) ? (p.y | 0) * MW + (p.x | 0) : -1)) p.path.shift();
  if (G.mollies.length && !inEnemyMolly(p) && !mollyUrgent(p)) {
    // 首个拐点已在身位内时也看下一段，避免在火边争抢格心或一步跨进火区。
    const [n, next] = p.path;
    // 同伴挤在火边时看完整个相邻斜格，按寻路的半格安全边距排队。
    // 否则 clearLine 拒绝跳过拐点，身位碰撞又把两人推离同一格心。
    const crowded = p.stuckT > 1 && p.excursion < 0.75 && matesOf(p).some(m => D(p, m) < 0.65);
    const look = crowded ? Math.SQRT2 : 0.7;
    const burningAhead = (from, to) => {
      const k = Math.min(1, look / Math.max(0.01, D(from, to)));
      const x = lerp(from.x, to.x, k), y = lerp(from.y, to.y, k);
      return crowded ? G.mollies.some(m => m.team !== p.team && D2(x, y, m.x, m.y) < m.r + 0.5) :
        inEnemyMolly({ x, y, team: p.team });
    };
    if (burningAhead(p, n) || (next && D(p, n) < 0.42 && burningAhead(n, next))) {
      p.waitSmokeT = G.time; p.intent = '等燃烧烧完'; return true;
    }
  }
  // 尊重烟：路线要进敌方烟、又没理由穿烟 → 在烟边停下等
  if (!smokeOK(p) && !enemySmokeAt(p.x, p.y, p.team)) {
    const n = p.path[0];
    const ahead = P(p.x + (n.x - p.x) * Math.min(1, 0.8 / Math.max(0.01, D(p, n))), p.y + (n.y - p.y) * Math.min(1, 0.8 / Math.max(0.01, D(p, n))));
    if (enemySmokeAt(ahead.x, ahead.y, p.team)) { p.waitSmokeT = G.time; p.intent = '等烟散'; return true; }
  }
  // 走不出拥挤的拐角时换到侧边，再接回原路线。保留三秒卡住检测。
  // 护拆者被固定的拆包人挡住时，就近守侧角，不穿过队友再回头。
  if (p.stuckT > 0.7 && p.excursion < 0.75 && G.time >= p.spaceNext && p.task?.kind === 'go' && pos === p.task.pos &&
      matesOf(p).some(m => m.defusing && D(p, m) < 0.8)) {
    const a = ang(p, G.spike);
    const q = sideStep(p, a, 1, 1.5) || sideStep(p, a, -1, 1.5);
    p.task.pos = q || P(p.x, p.y);
    spaceDefense(p, p.task);
    p.spaceNext = G.time + 1.5;
    p.path = null;
    return true;
  }
  if (p.stuckT > 1.1 && p.excursion < 0.75 && G.time >= p.spaceNext &&
      !inEnemyMolly(p) && G.time - (p.waitSmokeT || -9) > 1) {
    const n = p.path[0];
    p.spaceNext = G.time + 1.8;
    for (const sign of [1, -1]) {
      const q = sideStep(p, ang(p, n), sign, 0.78);
      if (q && spliceDetour(p, q, true)) break;
    }
  }
  let rem = speed * DT;
  while (rem > 0 && p.path.length) {
    const n = p.path[0], d = D(p, n);
    if (d <= rem) { p.x = n.x; p.y = n.y; rem -= d; p.path.shift(); }
    else { p.x += ((n.x - p.x) / d) * rem; p.y += ((n.y - p.y) / d) * rem; rem = 0; }
  }
  return true;
}
function pushOutWalls(p) {
  const r = 0.28;
  const cx = Math.floor(p.x), cy = Math.floor(p.y);
  for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
    if (walk(x, y)) continue;
    const nx = clamp(p.x, x, x + 1), ny = clamp(p.y, y, y + 1);
    const dx = p.x - nx, dy = p.y - ny, d = Math.hypot(dx, dy);
    if (d < r) {
      if (d > 1e-6) { p.x = nx + (dx / d) * r; p.y = ny + (dy / d) * r; }
      else { const [wx, wy] = nearestWalk(p.x, p.y); p.x = wx + 0.5; p.y = wy + 0.5; }
    }
  }
}

function pickTarget(p) {
  let best = null, bs = -1e9;
  for (const id in p.spot) {
    const sp = p.spot[id];
    if (!sp.vis) continue;
    const e = byId(+id);
    if (!e.alive) continue;
    const s = -D(p, e) + (+id === p.tgtId ? 6 : 0) + (e.tgtId === p.id ? 5 : 0) + (e.defusing ? 12 : 0) - Math.max(0, sp.ready - G.time) * 8;
    if (s > bs) { bs = s; best = e; }
  }
  if (best && p.tgtId >= 0 && p.tgtId !== best.id) {
    // 已看见的第二人也需要重新压准，转角越大耗时越长。
    const turn = Math.abs(adiff(p.aim, ang(p, best)));
    p.switchUntil = G.time + 0.07 + 0.1 * (1 - p.st.reaction / 100) + Math.min(turn, 1.5) * 0.07;
    G.rinfo.transfers = (G.rinfo.transfers || 0) + 1;
  }
  p.tgtId = best ? best.id : -1;
  return best;
}
const RB_MAX = 3, RB_DRY = 1.5, RB_LOW = 1, RB_REARM = 0.6;
function retreatShut(p, q) {
  return enemySmokeAt(q.x, q.y, p.team) || inEnemyMolly({ x: q.x, y: q.y, team: p.team });
}
function pauseRetreat(p, now) {
  p.reBack = null;
  p.reBackNext = now + RB_REARM;
  return null;
}
function endJig(p, now) { p.jig = null; p.jiggle = null; p.nextJig = Math.max(p.nextJig || 0, now + rr(14, 20)); }
function jigFall(p, tgt, now) {
  const J = p.jig, rec = (G.brains[p.team].probe ||= {})[J.key] ||= { t: now };
  rec.seen = true; if (tgt.weapon === 'longbow') rec.op = true;
  if (!J.fall) {
    const q = [J.pre, J.back].filter(q => bodyHidden(q, tgt) && clearLine(p.x, p.y, q.x, q.y)).sort((a, b) => D(p, a) - D(p, b))[0] || retreatPoint(p, tgt);
    if (!q || losGrid(q.x, q.y, tgt.x, tgt.y) || D(p, q) > 2.4) { endJig(p, now); return false; }
    J.fall = P(q.x, q.y); J.fallT = now;
  }
  if (now - J.fallT > 1.1 || losGrid(J.fall.x, J.fall.y, tgt.x, tgt.y)) { endJig(p, now); return false; }
  return true;
}
// 跨越视野边缘时继续退往同一处，最多重选两次。
function lockRetreat(p, tgt, now, kind) {
  if (now < p.reBackNext) return null;
  p.bolt = null;
  const L = p.reBack;
  if (L && now < L.until && !retreatShut(p, L.pos) && !losGrid(L.pos.x, L.pos.y, tgt.x, tgt.y)) {
    L.id = tgt.id;
    return L.pos;
  }
  if (L && L.n >= 2) return pauseRetreat(p, now);
  const q = retreatPoint(p, tgt);
  const left = kind === 'stall' ? RB_MAX : kind === 'reload' ? Math.max(0, p.reloadUntil - now) + 0.6 : kind === 'dry' ? RB_DRY : RB_LOW;
  p.reBack = q ? { pos: q, id: tgt.id, until: now + Math.min(RB_MAX, left), n: L ? L.n + 1 : 0, kind } : null;
  return q;
}
// 硬角：q 附近能断开 to 的可走格，直线可达
function nearHard(q, to, r, threats = []) {
  let best = null, bd = r;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const x = Math.floor(q.x) + dx + 0.5, y = Math.floor(q.y) + dy + 0.5, d = Math.hypot(x - q.x, y - q.y);
    if (d >= bd || !walkP(x, y) || losGrid(x, y, to.x, to.y) || threats.some(c => losGrid(x, y, c.x, c.y)) || !clearLine(q.x, q.y, x, y)) continue;
    bd = d; best = P(x, y);
  }
  return best;
}
function fwdFall(p, tgt, now) {
  const t = p.task;
  if (!t.fall) { const q = nearHard(p, tgt, 3.4); if (!q) { t.fwdHold = true; return false; } t.fall = q; t.fallT = now; }
  if (now - t.fallT > 1.3) { t.fwdHold = true; return false; }
  return true;
}
// 主动换弹 / 捡枪 / 投掷前：还在已知枪线上就先退进硬角；1.1 秒内没退成也照做，不会僵住
function actReady(p, now, kind) {
  const A = p.act;
  if (A && A.kind === kind) {
    if (now < A.until && D(p, A.pos) > 0.3) return false;
    p.act = null; p.actNext = now + 2.5; return true;
  }
  if (A) return false;
  if (now < p.actNext || p.pick || p.reBack || now < p.bolt?.until || tempoFor(p) >= 2) return true;
  const L = contactsFor(p, 4).filter(c => D(p, c) < 28 && losGrid(p.x, p.y, c.x, c.y)).sort((a, b) => b.t - a.t);
  if (!L.length) return true;
  const q = nearHard(p, L[0], 2.4, L.slice(1));
  if (!q) return true;
  p.act = { kind, pos: q, until: now + 1.1, aim: P(L[0].x, L[0].y) };
  G.rinfo.actBack = (G.rinfo.actBack || 0) + 1;
  return false;
}
// 单挑残血：对方正盯着我、没被打残、身边有硬角，就退进去重新架；每 6 秒一次，每回合两次
function lowDuel(p, tgt, now) {
  if (p.reBack?.kind === 'low' && p.lowDuel) return true;
  if (p.pick || now < p.bolt?.until || p.reBack || now < p.reBackNext || p.jig || p.task?.fwdUntil) return false;
  if (now < (p.lowNext || 0) || (p.lowN || 0) >= 2 || tempoFor(p) >= 2 || mollyUrgent(p) || D(p, tgt) < 5) return false;
  if (p.team !== G.atk && G.spike.state === 'planted' && spikeLeft() < RULES.defuseTime + 8) return false;
  if (Math.abs(adiff(tgt.aim, ang(tgt, p))) > 0.5) return false;
  const c = G.intel[p.team].c.get(tgt.id);
  if (c?.hpEst != null && c.hpEst <= p.hp + 10) return false;
  if (!nearHard(p, tgt, 2.2)) return false;
  p.lowNext = now + 6; p.lowN = (p.lowN || 0) + 1; p.lowDuel = true;
  G.rinfo.lowOut = (G.rinfo.lowOut || 0) + 1;
  return true;
}
function reBackOn(p, now) {
  const L = p.reBack;
  if (!L) return false;
  if (L.kind === 'low' && p.lowDuel && p.coldAngle && D(p, L.pos) < 0.3) {
    p.coldAngle.until = now + 2.4; p.reBack = null; return false;
  }
  if (L.kind === 'stall' && stalled(p) && !p.task?.interrupt && D(p, L.pos) < 0.5 &&
      !p.pick && !p.blastEsc && !mollyUrgent(p)) {
    // 已退到硬角：命令结束前守住这条线，避免旧任务把人拉回枪口。
    L.until = Math.max(L.until, now + 0.3);
  }
  if (now >= L.until || (L.kind === 'stall' && !stalled(p)) || (L.kind !== 'low' && L.kind !== 'stall' && !(p.reloadUntil > now) && !p.dry) ||
      p.pick || p.planting || p.defusing || p.saving || p.blastEsc || (L.kind === 'low' && p.task?.interrupt) || mollyUrgent(p) ||
      p.utilReq.some(u => u.at === G.spike && now >= u.time)) {
    p.reBack = null;
    return false;
  }
  if (p.stuckT > 0.8 && D(p, p.lastPos) < 0.2) {
    pauseRetreat(p, now);
    return false;
  }
  const c = contactsFor(p, 1).find(e => D(p, e) < 25 && losGrid(L.pos.x, L.pos.y, e.x, e.y));
  if (c) {
    const q = L.n < 2 && retreatPoint(p, c);
    if (!q || retreatShut(p, q) || losGrid(q.x, q.y, c.x, c.y)) {
      pauseRetreat(p, now);
      return false;
    }
    L.pos = q; L.id = c.id; L.n++;
  }
  return true;
}
function retreatPoint(p, tgt) {
  // 来路已被敌方烟或火封住的点走不过去，跳过。
  const shut = (x, y) => enemySmokeAt(x, y, p.team) || inEnemyMolly({ x, y, team: p.team });
  for (let i = p.trail.length - 1; i >= 0; i--) {
    const q = p.trail[i];
    if (D(q, p) > 0.8 && !shut(q.x, q.y) && !losGrid(q.x, q.y, tgt.x, tgt.y)) return q;
  }
  // 来路全在对方枪线上时，就近找一格看不到对方的空地，不在原地干站。
  let best = null, bd = 4;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = Math.floor(p.x) + dx + 0.5, y = Math.floor(p.y) + dy + 0.5, d = Math.hypot(x - p.x, y - p.y);
    if (d < 0.8 || d >= bd || !walkP(x, y) || shut(x, y) || !clearLine(p.x, p.y, x, y) || losGrid(x, y, tgt.x, tgt.y)) continue;
    bd = d; best = P(x, y);
  }
  if (best) return best;
  const a = ang(tgt, p);
  const q = P(p.x + Math.cos(a) * 3, p.y + Math.sin(a) * 3);
  return walkP(q.x, q.y) ? q : null;
}
function moveSpeed(p, mode) {
  let s = mode === 'walk' ? RULES.walkSpeed : RULES.runSpeed;
  if (G.time < p.dashUntil) s *= UTIL.dash.mult;
  if (G.time < p.slowUntil) s *= 0.45;
  else if (G.time < p.tagUntil) s *= 1 - 1.6 * (p.tagUntil - G.time);
  if (p.weapon === 'longbow') s *= 0.92;
  if (G.time < p.throwUntil) s *= 0.5;
  return s;
}
// 跑还是静步：靠近已知敌人、敌人可能在的区域、或任务要求安静时静步；纪律差的人偶尔忍不住跑起来
function moveMode(p, t) {
  let quiet;
  if (t.mode === 'walk') quiet = true;
  else if (t.mode === 'run') quiet = false;
  else {
    quiet = nearestContactDist(p, 8) < RULES.stepRadius + RULES.runSpeed * DT + 0.5 || (t.quiet && D(p, t.pos) < (t.quietR || 14));
    if (!quiet && G.heat) {
      const z = zoneOf[(p.y | 0) * MW + (p.x | 0)];
      if (z >= 0 && G.heat[p.team][z] >= 0.8) quiet = true;
    }
  }
  if (quiet) {
    if (G.time < p.impatientUntil) return 'run';
    if (rng() < (1 - p.st.disc / 100) * 0.12 * DT) { p.impatientUntil = G.time + rr(0.8, 1.8); return 'run'; }
  }
  return quiet ? 'walk' : 'run';
}
function nearestContactDist(p, maxAge) {
  let m = 99;
  for (const c of contactsFor(p, maxAge)) m = Math.min(m, D(p, c));
  return m;
}
function canSeeAnyEnemy(p) { for (const id in p.spot) if (p.spot[id].vis && byId(+id).alive) return true; return false; }
function visibleEnemyCount(p) { let n = 0; for (const id in p.spot) if (p.spot[id].vis && byId(+id).alive) n++; return n; }

// 没有交火目标时的视线方向：最近情报 > 未检查的常见点位 > 任务朝向 > 移动方向
function aimOf(p) {
  const L = p.aimLease;
  return G.time < L?.until ? (L.pt ? ang(p, L.pt) : L.a) : p.aim;
}
function leaseAim(p, key, rank, pt, a, urgent = false) {
  const now = G.time, L = p.aimLease;
  const id = rank >= 2 ? Number(key.split(':')[1]) : -1;
  // 同一墙后报点在两条墙边之间跳变时，暂时保持已选角度。
  if (now < L?.until && key === L.key && !pt && !L.pt && rank === 3 &&
      Math.abs(adiff(L.a, a)) > 0.45 && rayHit(p.x, p.y, L.a, 0.9) >= 0.9) return L.a;
  if (!urgent && now < L?.until && key !== L.key && rank <= L.rank) {
    const calls = contactsFor(p, 6);
    const valid = calls.some(c => c.id === L.id && D(p, c) < 24);
    const c = calls.find(c => c.id === id);
    const direct = c && D(p, c) < 24 && losGrid(p.x, p.y, c.x, c.y);
    const lost = !L.pt || !losGrid(p.x, p.y, L.pt.x, L.pt.y);
    if (valid && !(direct && (c.t > L.t0 || (key.startsWith('open:') && lost)))) return aimOf(p);
  }
  p.aimLease = rank < 2 ? null : { key, id, rank, pt, a, t0: now, until: now + (rank === 2 ? 0.8 : 0.4) };
  return a;
}
function idleAim(p, moveDir, arrived, preLabel) {
  const calls = contactsFor(p, 4);
  const choice = primaryAim(p, moveDir, arrived, calls), main = choice.a;
  const takeMain = () => {
    const a = leaseAim(p, choice.key, choice.rank, choice.pt, main);
    if (preLabel && choice.key === 'preaim' && !p.aimLease) p.intent = preLabel;
    return a;
  };
  if (!calls.length || main == null || p.jig || G.time - p.lastHitT < 1.3) return takeMain();
  const nearby = matesOf(p).filter(m => D(m, p) < 5 && m.tgtId < 0 && availableToCover(m, G.time));
  const covered = a => nearby.some(m => Math.abs(adiff(aimOf(m), a)) < 0.48);
  // 同时到位时只让一人转头，避免两人跟着彼此的准星来回换边。
  const keeper = nearby.some(m => Math.abs(adiff(aimOf(m), main)) < 0.48 &&
    Math.abs(adiff(m.aim, main)) < 0.65 &&
    (m.stillT > p.stillT + 0.15 || (Math.abs(m.stillT - p.stillT) <= 0.15 && m.id < p.id)));
  if (!keeper) return takeMain();
  // 不因墙后的旧报点放掉已经通视的近角。
  const direct = calls.some(c => D(p, c) < 14 && los(p, c) && Math.abs(adiff(main, ang(p, c))) < 0.48);
  for (const c of calls.sort((a, b) => b.t - a.t)) {
    const a = ang(p, c);
    if (D(p, c) > 24 || Math.abs(adiff(main, a)) <= 0.65 || covered(a)) continue;
    const open = losGrid(p.x, p.y, c.x, c.y);
    if (!open && (direct || G.time - c.t > 2)) continue;
    const side = open ? a : edgeOf(p, c).a;
    // 分工补看也要有枪线。墙后报点找不到可架的边时，继续架主角度。
    if (!covered(side) && Math.abs(adiff(main, side)) > 0.65 && rayHit(p.x, p.y, side, 0.9) >= 0.9) return leaseAim(p, 'side:' + c.id, 2, open ? c : null, side);
  }
  return takeMain();
}
function availableToCover(m, now) {
  return !m.planting && !m.defusing && !m.dodge && now >= m.blindUntil && !m.reBack &&
    !m.throwPrep && !(now < m.bolt?.until) && !(m.bf?.until > now);
}
function coveringClaim(p, threat, claim, now) {
  const m = claim && byId(claim.owner);
  return m?.alive && m !== p && D(p, m) < 5 && now < claim.until && m.tgtId < 0 &&
    availableToCover(m, now) && losGrid(m.x, m.y, threat.x, threat.y) &&
    (Math.abs(adiff(m.aim, ang(m, threat))) < 0.58 ||
      (m.aimLease?.key === 'open:' + threat.id && now - claim.t0 < 0.25));
}
// 两个无人照看的报点能同时纳入视野时，兼顾两侧，避免只盯着最近的烟中脚步。
function coverAngle(p, threat) {
  const axis = ang(p, threat);
  let lo = 0, hi = 0;
  for (const c of contactsFor(p, 2.5)) {
    if (c.id === threat.id || D(p, c) >= 22 || !losGrid(p.x, p.y, c.x, c.y)) continue;
    const da = adiff(axis, ang(p, c));
    if (Math.abs(da) < FOV_HALF || Math.abs(da) > 1.9 * FOV_HALF) continue;
    if (coveringClaim(p, c, G.aimClaim[p.team].get(c.id), G.time)) continue;
    if (Math.max(hi, da) - Math.min(lo, da) < 1.9 * FOV_HALF) {
      hi = Math.max(hi, da); lo = Math.min(lo, da);
    }
  }
  return axis + (hi || lo) * 0.5;
}
// 多条通视枪线优先接管没人看的方向，单人时保持最近威胁优先。
function teamThreat(p) {
  const calls = contactsFor(p, 2.5);
  const nearest = openThreat(p, 22, calls);
  if (!nearest || calls.length < 2) return nearest;
  const nearby = matesOf(p).filter(m => D(p, m) < 5 && m.tgtId < 0 && availableToCover(m, G.time));
  const covered = c => coveringClaim(p, c, G.aimClaim[p.team].get(c.id), G.time) ||
    nearby.some(m => Math.abs(adiff(m.aim, ang(m, c))) < 0.58 && losGrid(m.x, m.y, c.x, c.y));
  if (!covered(nearest)) return nearest;
  return openThreat(p, 22, calls.filter(c => c !== nearest && !covered(c))) || nearest;
}
// 最近一个已通视的新鲜报点（2.5 秒内），只读本队报点。
function openThreat(p, maxD, calls = contactsFor(p, 2.5)) {
  let best = null, bd = maxD;
  for (const c of calls) {
    const d = D(p, c);
    if (d < bd && G.time - c.t < 2.5 && losGrid(p.x, p.y, c.x, c.y)) { bd = d; best = c; }
  }
  return best;
}
function axisContact(p) {
  const calls = contactsFor(p, 6).sort((a, b) => D(p, a) - D(p, b));
  const old = G.time < p.aimLease?.until && calls.find(c => c.id === p.aimLease.id);
  return old && D(p, old) <= D(p, calls[0]) + 2 ? old : calls[0];
}
function threatAxis(p, nearest = axisContact(p)) {
  if (!nearest) return null;
  return losGrid(p.x, p.y, nearest.x, nearest.y) ? ang(p, nearest) : edgeOf(p, nearest).a;
}
function holdAngle(p, pt) {
  const key = `${p.x * 2 | 0},${p.y * 2 | 0},${pt.x * 2 | 0},${pt.y * 2 | 0}`;
  if (p.aimFix?.key === key && rayHit(p.x, p.y, p.aimFix.a, 0.9) >= 0.9) return p.aimFix.a;
  const a = ang(p, pt);
  if (rayHit(p.x, p.y, a, 1.6) >= 1.2) return a;
  let out = null;
  const e = edgeOf(p, pt);
  if (e.dq < 99 && rayHit(p.x, p.y, e.a, 1.6) >= 1.2) out = e.a;
  else for (let k = 1; k <= 12 && out === null; k++) for (const s of [1, -1]) {
    const b = a + s * k * 0.1;
    if (rayHit(p.x, p.y, b, 3) >= 3) { out = b; break; }
  }
  if (out === null) {
    let best = 0;
    for (let k = 0; k <= 12; k++) for (const s of [1, -1]) {
      const b = a + s * k * 0.1, r = rayHit(p.x, p.y, b, 3);
      if (r > best + 1e-9) { best = r; out = b; }
    }
    if (best < 1.2) {
      const n = findPath(p, pt)?.find(q => D(p, q) > 0.6);
      if (n) out = ang(p, n);
    }
  }
  p.aimFix = out !== a && rayHit(p.x, p.y, out, 0.9) >= 0.9 ? { key, a: out } : null;
  return out;
}

function primaryAim(p, moveDir, arrived, calls) {
  const base = (key, a) => ({ key, rank: 1, pt: null, a });
  const point = (key, rank, c, a) => ({ key: key + ':' + c.id, rank, pt: a == null ? c : null, a: a ?? ang(p, c) });
  const active = G.time < p.aimLease?.until ? p.aimLease.key : '';
  if (p.jig && p.jig.aim && (!p.jig.out || D(p, p.jig.to) < 3)) return base('jig', ang(p, p.jig.aim));
  const now = G.time;
  // 对方刚躲回去：准星停在他消失的那条墙边；但近处已有通视的新报点时先转向明处的人。
  if (p.lastEnemy && now - p.lastEnemy.t < 2.2) {
    if (losGrid(p.x, p.y, p.lastEnemy.x, p.lastEnemy.y)) return point('last', 5, p.lastEnemy);
    const open = openThreat(p, 20, calls);
    return open ? point('open', 4, open) : point('last', 5, p.lastEnemy, edgeOf(p, p.lastEnemy).a);
  }
  if (now - p.lastHitT < 1.3) {
    const hit = calls.find(c => c.id === p.lastHitBy);
    if (hit) return point('hit', 5, hit);
  }
  let best = null, bd = 99;
  for (const c of calls) {
    const d = D(p, c);
    if (d < 24 && d < bd && losGrid(p.x, p.y, c.x, c.y)) { bd = d; best = c; }
  }
  if (best) return point('open', 4, best);
  // 移动中：已知敌人位置（队友报点/侦察）在前方 → 提前预瞄
  if (moveDir !== null) {
    // 回撤时倒退架住刚收到的威胁方向。
    const c0 = axisContact(p), axis = c0 && threatAxis(p, c0);
    if (axis != null && nearestContactDist(p, 6) < 20 && Math.abs(adiff(moveDir, axis)) > (active.startsWith('axis:') ? 1.8 : 2.1)) return point('axis', 3, c0, axis);
    let kb = null, kd = 22;
    for (const c of calls) {
      const d = D(p, c);
      if (d < kd && Math.abs(adiff(moveDir, ang(p, c))) < (active.startsWith('pre:') ? 1.6 : 1.3)) { kd = d; kb = c; }
    }
    if (kb) return point('pre', 3, kb, edgeOf(p, kb).a); // 已知位置在墙后：准星放在他会出现的墙边
  }
  if (p.preAimT === now && p.preAimA !== null) return base('preaim', p.preAimA);
  if (!arrived && p.task?.keepAim && p.task.aim && losGrid(p.x, p.y, p.task.aim.x, p.task.aim.y)) return base('hold', ang(p, p.task.aim));
  // 轮看：定时在两个入口间切换准星（看错方向时被拉就不是架枪状态）
  if (arrived && p.task && p.task.watch) return base('watch', holdAngle(p, p.task.watch[Math.floor(G.time / p.task.per) % 2]));
  // 架烟：架点方向上有敌方的烟 → 准星放在烟靠自己这边的边缘（出烟就是脸）
  if (arrived && p.task && p.task.aim) {
    const ta = ang(p, p.task.aim);
    for (const sm of G.smokes) {
      if (!sm.on || !sm.known[p.team] || sm.team === p.team || D(p, sm) > 18 || D(p, sm) < sm.r + 1) continue;
      if (Math.abs(adiff(ang(p, sm), ta)) > 1 || !losGrid(p.x, p.y, sm.x, sm.y)) continue;
      const a = ang(sm, p);
      return base('smoke', ang(p, P(sm.x + Math.cos(a) * sm.r, sm.y + Math.sin(a) * sm.r)));
    }
  }
  // 架枪：保持对准自己的角度
  if (arrived && p.task && p.task.aim) return base('hold', holdAngle(p, p.task.aim));
  const pts = G.clearPts[p.team];
  if (pts && pts.length && moveDir !== null) {
    const ck = G.intel[p.team].checked;
    let bp = null, bsc = -99;
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i];
      const d = D(p, q);
      if (d > 17 || d < 1.5) continue;
      const last = ck.get(i) || -99;
      if (now - last < 8) continue;
      if (!losGrid(p.x, p.y, q.x, q.y)) continue;
      const a = ang(p, q);
      if (moveDir !== null && Math.abs(adiff(moveDir, a)) > 1.7) continue;
      if (Math.abs(adiff(p.aim, a)) < 0.45) { ck.set(i, now); continue; }
      const sc = -d * 0.1 - Math.abs(adiff(p.aim, a)) * 0.6 + p.st.sense / 100;
      if (sc > bsc) { bsc = sc; bp = q; }
    }
    if (bp) return base('clear:' + pts.indexOf(bp), ang(p, bp));
  }
  if (p.task && p.task.aim && (arrived || D(p, p.task.pos) < 5)) return base('task', arrived || moveDir === null ? holdAngle(p, p.task.aim) : ang(p, p.task.aim));
  if (moveDir !== null) return base('move', moveDir);
  if (p.task && p.task.aim) return base('task', holdAngle(p, p.task.aim));
  if (p.path?.[0]) return base('move', holdAngle(p, p.path[0]));
  return base('hold', p.aim);
}

// ---------- 捡枪 ----------
const GUN_TIER = { pistol: 0, sentry: 1, magnum: 2, viper: 3, falcon: 5, longbow: 5 };
// 近距离局面：残局（双方各 ≤ 2 人）、下包后、回防
function closeFight(p) {
  return (alive(p.team).length <= 2 && alive(1 - p.team).length <= 2) || G.spike.state === 'planted';
}
// 一把枪对这个人值多少：价位分档 × 子弹，再按用枪偏好调整；没子弹 = -1
function gunValue(p, w, mag, ammo) {
  if (mag + ammo <= 0) return -1;
  const W = WEAPONS[w];
  let v = GUN_TIER[w];
  if ((mag + ammo) / (W.mag + W.reserve) < 0.25) v -= 1;
  const pref = p.st.pref || 'flex';
  if (w === 'longbow') {
    if (p.role !== 'awp') v = pref === 'sniper' ? 6 : pref === 'rifle' ? 2 : 4;
    else if (pref === 'sniper') v = 6;
    else if (pref === 'rifle' && closeFight(p)) v = 3.5;
    else v = 6;
  }
  return v;
}
function pickupTick(p, now) {
  if (p.pick) {
    const d = G.drops.find(q => q.id === p.pick.id);
    const inFight = p.lastEnemy && now - p.lastEnemy.t < 0.3;
    // 枪落在敌方燃烧里就先放弃，烧完再重新挑，不在火边绕圈。
    const burning = d && inEnemyMolly({ x: d.x, y: d.y, team: p.team });
    if (!d || burning || now > p.pick.until || p.planting || p.defusing || p.saving || (inFight && !p.dry && !p.pick.quick)) { if (d && d.claim === p.id) d.claim = -1; p.pick = null; p.pickHold = 0; return; }
    if (D(p, d) < 0.6 && (!inFight || p.pick.quick)) {
      p.pickHold += DT;
      if (p.pickHold >= (p.pick.quick ? 0.25 : 0.4)) {
        if (p.reloadUntil) finishReload(p);
        const old = { w: p.weapon, mag: p.mag, ammo: p.ammo };
        if (old.mag + old.ammo > 0) G.drops.push({ known: [p.team === 0, p.team === 1], id: G.dropSeq++, w: old.w, mag: old.mag, ammo: old.ammo, x: p.x + 0.2, y: p.y + 0.2, from: p.name, claim: -1 });
        G.drops.splice(G.drops.indexOf(d), 1);
        p.weapon = d.w; p.mag = d.mag; p.ammo = d.ammo; p.dry = false; p.pickedW = true; p.reloadUntil = 0;
        p.pickupEnd = now + 0.8;
        if (p.mag <= 0) startReload(p);
        G.v9.pick[p.pick.why]++;
        log(`${p.name} 捡起 ${d.from} 的${WEAPONS[d.w].name}（原来是${WEAPONS[old.w].name}${old.mag + old.ammo > 0 ? '' : '，没子弹了'}）`, 'eco', p.team);
        p.pick = null; p.pickHold = 0;
      }
    } else p.pickHold = 0;
    return;
  }
  // 对枪中要换弹：脚边有带子弹、不比自己差太多的枪，直接捡起来顶上（比换弹快）
  if (p.reloadUntil - now > 0.7 && G.drops.length && G.phase === 'live' && !p.planting && !p.defusing && !p.saving) {
    const w = WEAPONS[p.weapon], own = gunValue(p, p.weapon, w.mag, p.ammo);
    let best = null, bd = 1.8;
    for (const d of G.drops) {
      if (!d.known[p.team]) continue;
      if (d.mag <= 0 || d.from === p.name || (d.claim >= 0 && d.claim !== p.id && byId(d.claim).alive)) continue;
      const dd = D(p, d), le = p.lastEnemy;
      if (le && now - le.t < 2 && losGrid(d.x, d.y, le.x, le.y) && dd > 0.7) continue;
      if (dd < bd && gunValue(p, d.w, d.mag, d.ammo) >= own - 1.5) { bd = dd; best = d; }
    }
    if (best) {
      best.claim = p.id; p.pick = { id: best.id, why: 'swap', until: now + 2, quick: true };
      log(`${p.name} 对枪中打空弹匣，不换弹，直接捡脚边 ${best.from} 的${WEAPONS[best.w].name}`, 'eco', p.team);
      return;
    }
  }
  if (now < p.dashUntil || now < p.pickT || !G.drops.length || G.phase !== 'live') return;
  p.pickT = now + 0.5;
  if (p.planting || p.defusing || p.saving || p.blastEsc || p.task?.interrupt || RULES.roundTime - G.t < 5 && G.spike.state !== 'planted') return;
  const dry = p.mag + p.ammo <= 0 || p.dry;
  // 经济局拿手枪的人更积极去捡长枪：交火间隙更短、范围更大
  const ecoP = WEAPONS[p.weapon].type === 'pistol';
  if (!dry && p.lastEnemy && now - p.lastEnemy.t < (ecoP ? 0.8 : 1.5)) return;
  if (p.trade && now < p.trade.until) return;
  const own = dry ? -1 : gunValue(p, p.weapon, p.mag, p.ammo);
  const known = contactsFor(p, 5).filter(c => D(c, p) < 30);
  let best = null, bs = -9, why = '';
  for (const d of G.drops) {
      if (!d.known[p.team]) continue;
    if (d.from === p.name || (d.claim >= 0 && d.claim !== p.id && byId(d.claim).alive) || inEnemyMolly({ x: d.x, y: d.y, team: p.team })) continue;
    const v = gunValue(p, d.w, d.mag, d.ammo);
    if (v < 0 || v < own + (dry ? 0 : 0.9)) continue;
    // 不为升级枪械离开突破队列或折返，打空子弹例外。
    if (!dry && p.task?.pos && D(p, p.task.pos) > 3 &&
        (p.task.execute || p.task.kind !== 'go' || D(d, p.task.pos) > D(p, p.task.pos))) continue;
    const td = travelDist(p, d);
    if (td > (dry ? 12 : ecoP && WEAPONS[d.w].type !== 'pistol' ? 9 : 6)) continue;
    if (!dry && known.some(c => losGrid(d.x, d.y, c.x, c.y))) continue;
    const sc = v - td * 0.15;
    if (sc > bs) { bs = sc; best = d; why = dry ? 'dry' : (d.w === 'falcon' && p.weapon === 'longbow') || d.w === 'longbow' && GUN_TIER[p.weapon] >= 5 ? 'pref' : 'better'; }
  }
  if (!best) return;
  best.claim = p.id;
  p.pick = { id: best.id, why, until: now + 8 };
  if (dry) log(`${p.name} 没子弹了，去捡 ${best.from} 的${WEAPONS[best.w].name}`, 'eco', p.team);
  else if (why === 'pref') log(`${p.name}（${prefName(p.st)}）换 ${best.from} 的${WEAPONS[best.w].name}`, 'eco', p.team);
}
// 来弹只判断一次。只对视野内、弹道无遮挡且有反应时间的闪光转身。
function watchFlash(p, now) {
  if (p.dodge && now > p.dodge.until) p.dodge = null;
  if (p.dodge || p.planting || p.defusing || p.blindUntil > now) return;
  for (const pr of G.projs) {
    const left = pr.t1 - now;
    if (pr.type !== 'flash' || pr.team === p.team || left > 0.32 || left < 0.15 ||
        D(p, pr) > UTIL.flash.range || pr.checked?.has(p.id)) continue;
    const k = 1 - left / (pr.t1 - pr.t0);
    const q = P(lerp(pr.x0, pr.x, k), lerp(pr.y0, pr.y, k));
    if (Math.abs(adiff(p.aim, ang(p, q))) > FOV_HALF || !los(p, q) ||
        Math.abs(adiff(p.aim, ang(p, pr))) > 1.1) continue;
    (pr.checked ||= new Set()).add(p.id);
    if (chance(p.st.sense * p.st.reaction / 10000 * (canSeeAnyEnemy(p) ? 0.22 : 0.55))) {
      p.dodge = { pr, angle: ang(p, pr) + 1.75, until: pr.t1 + 0.07 };
      break;
    }
  }
}
// 短步只走已验证的直线，不让寻路把横移变成绕墙。
function microMove(p, q, speed) {
  const d = D(p, q);
  if (d < 0.03 || !clearLine(p.x, p.y, q.x, q.y) || enemySmokeAt(q.x, q.y, p.team)) return false;
  const k = Math.min(1, speed * DT / d);
  p.x = lerp(p.x, q.x, k); p.y = lerp(p.y, q.y, k);
  p.path = null;
  return true;
}

function burstStep(p, tgt) {
  const a = ang(p, tgt), first = -p.lastSide || (p.id % 2 ? 1 : -1);
  for (const r of [0.78, 0.56]) for (const sign of [first, -first]) {
    const q = sideStep(p, a, sign, r);
    if (!q) continue;
    p.strafeDir = p.lastSide = sign;
    p.strafeUntil = G.time + (r > 0.6 ? 0.28 : 0.24);
    p.strafeTo = q;
    G.rinfo.strafeBursts++;
    return;
  }
}

// 初见架狙先缩肩，失去视野后仍能听到这把狙的枪声。
function operatorPlay(p, tgt) {
  const now = G.time;
  if (p.opPlay && (!byId(p.opPlay.id).alive || (tgt && tgt.id !== p.opPlay.id) || now >= p.opPlay.until)) p.opPlay = null;
  if (!p.opPlay && tgt && now >= p.opNext && tgt.weapon === 'longbow' && tgt.speed < 0.5 &&
      D(p, tgt) > 10 && p.spot[tgt.id].kind === 'peek' && now - p.spot[tgt.id].first < 0.08 &&
      !p.task?.entry && !p.jig && now >= p.dashUntil && p.weapon !== 'longbow') {
    const a = ang(p, tgt);
    for (const sign of [1, -1]) {
      const q = sideStep(p, a, sign, 0.72);
      if (!q || losGrid(q.x, q.y, tgt.x, tgt.y)) continue;
      p.baitOpUntil = now + 0.26;
      p.opPlay = { id: tgt.id, a, sign, q, until: now + 0.65 };
      p.opNext = now + 4;
      p.jiggle = { until: p.baitOpUntil };
      G.rinfo.opBaits++;
      break;
    }
  }
  const op = p.opPlay;
  if (!op) return null;
  if (op.shot && !op.swing) {
    p.baitOpUntil = 0; p.jiggle = null;
    op.q = sideStep(p, op.a, -op.sign, 2) || sideStep(p, op.a, -op.sign, 1.3);
    op.swing = true; op.until = now + 0.64;
  }
  if (!op.q || (!op.swing && now >= p.baitOpUntil) || D(p, op.q) < 0.06) return null;
  return op;
}

// 仅在本线出现威胁时藏身。听近脚步、队友交火或闪爆后回架。
function hiddenHold(p, t, d) {
  const now = G.time;
  if (!t.aim || p.team === G.atk || G.spike.state === 'planted' || timeLeft() < 25 ||
      (p.role !== 'sent' && p.st.sense < 84) || p.saving || p.blastEsc || d > 1.7) return null;
  if (p.hide && D(p.hide.home, t.pos) > 0.4) p.hide = null;
  if (!p.hide && (d > 0.35 || p.stillT < 1 || now < p.hideNext)) return null;
  const calls = contactsFor(p, 4);
  if (!p.hide && !calls.length && !G.projs.length) return null;
  const lane = ang(p, t.aim);
  const onLine = q => Math.abs(adiff(lane, ang(p, q))) < 0.85;
  // 队友报点的新鲜度按收到的时间判断，避免通信延迟吞掉回架窗口。
  const age = c => now - c.t - (c.by === p.id ? 0 : procDelay(p));
  const close = calls.some(c => age(c) < 1 && D(p, c) < 9);
  const fight = calls.some(c => age(c) < 0.6 && D(p, c) < 22 && onLine(c) &&
    (c.src === 'shot' || (c.src === 'seen' && c.by !== p.id)));
  const flash = now >= p.blindUntil && G.fx.some(f => f.k === 'flash' && f.vis[p.team] && now - f.t < 0.3 && D(p, f) < UTIL.flash.range);
  const swing = close || fight || flash;
  if (!p.hide) {
    if (swing || !losGrid(p.x, p.y, t.aim.x, t.aim.y)) return null;
    const approach = calls.some(c => onLine(c) && D(p, c) >= 8 && D(p, c) <= 22);
    const incoming = G.projs.some(pr => {
      if (pr.type !== 'flash' || pr.team === p.team || D(p, pr) > 15 || pr.t1 - now > 0.9) return false;
      const k = (now - pr.t0) / (pr.t1 - pr.t0);
      const q = P(lerp(pr.x0, pr.x, k), lerp(pr.y0, pr.y, k));
      return onLine(q) && Math.abs(adiff(p.aim, ang(p, q))) <= FOV_HALF && los(p, q);
    });
    if (!approach && !incoming) return null;
    // 同点只留一人反闪。独守时必须亲眼看到来闪，不能只凭脚步放空枪线。
    const mates = matesOf(p), area = G.brains[p.team].area;
    if (mates.some(m => m.antiFlash && (D(m, p) < 12 || (area?.[p.id] && area[m.id] === area[p.id])))) return null;
    if (!incoming && !mates.some(m => !m.antiFlash && D(m, p) < 12 && D(m, t.aim) < 22 &&
        m.blindUntil <= now && los(m, t.aim))) return null;
    p.hideNext = now + 1;
    search: for (const dist of [0.75, 0.95]) for (const sign of [1, -1]) {
      const q = sideStep(p, lane, sign, dist);
      if (!q || losGrid(q.x, q.y, t.aim.x, t.aim.y)) continue;
      p.hide = { q, home: P(p.x, p.y), until: now + 0.75 };
      p.hideNext = now + 8;
      G.rinfo.antiFlashPlays++;
      break search;
    }
  }
  if (!p.hide) return null;
  if (swing || now >= p.hide.until) p.hide.out = true;
  if (p.hide.out && d < 0.35) { p.hide = null; return null; }
  p.antiFlash = !p.hide.out;
  p.intent = p.antiFlash ? '藏身防闪' : '横拉回架';
  return p.hide.out ? p.hide.home : p.hide.q;
}

function offsetLine(p, a, holding) {
  if (G.time < p.spaceNext) return null;
  p.spaceNext = G.time + 0.5;
  for (const m of matesOf(p)) {
    const d = D(p, m), delta = ang(p, m) - a;
    if (d > 4 || d < 0.2 || Math.cos(delta) < 0 || Math.abs(d * Math.sin(delta)) > 0.38 || !losGrid(p.x, p.y, m.x, m.y)) continue;
    const sign = Math.sin(delta) > 0 ? -1 : 1;
    const q = sideStep(p, a, sign, holding ? 0.32 : 0.62);
    if (!q || (holding && D(q, p.task.pos) > 0.35)) continue;
    p.spaceNext = G.time + 3;
    return q;
  }
  return null;
}

// 两人任务终点重叠时，后到者改守侧位，避免下一帧又走回原点。
function spreadHold(p, t) {
  if (t.kind !== 'go' || t.interrupt || t.retakeCover || t.save || t.hunt || t.blast || p.jig || G.time < p.spaceNext) return;
  for (const m of matesOf(p)) {
    if (D(p, m) > (m.planting ? 1.6 : 1.1) || (!m.planting && (m.speed > 1 || m.id > p.id))) continue;
    if (!m.planting && t.covered && D(p, m) > 0.9) continue;
    if (D(t.pos, m) > (m.planting ? 1.6 : 1.15)) continue;
    const a = t.aim ? ang(p, t.aim) : p.aim;
    for (const sign of [1, -1]) {
      const q = sideStep(p, a, sign, m.planting ? 1.8 : 1.25);
      if (!q || D(q, m) < (m.planting ? 1.4 : 1.1)) continue;
      // 侧移让开队友本人时也要避开他和其他队友已经预订的架枪点。
      if (p.team !== G.atk && (matesOf(p).some(u => reserved(u).some(v => D(v, q) <= 1.6)) ||
          (t.solo && coverScore(q.x | 0, q.y | 0) < 1))) continue;
      t.pos = q;
      p.spaceNext = G.time + 1;
      return;
    }
  }
}
// 等待类动作只执行最高优先级的一项；防守与包后继续用宽松档。
const MICRO_PRIO = { turn: 1, yield: 2, escort: 3 };
const tempoFor = p => p.team === G.atk && !G.planted ? G.brains[p.team].tempo || 0 : 0;
function microGate(p, kind) {
  if (tempoFor(p) >= 2) return false;
  if (p.waitTick === G.time && MICRO_PRIO[p.waitKind] > MICRO_PRIO[kind]) return false;
  if (kind === 'turn' && G.time < p.yieldUntil) return false;
  p.waitTick = G.time; p.waitKind = kind;
  return true;
}
// 重聚只重置本段等待，整回合护送总预算不刷新。
// 0 无需等待，1 队友已到，2 需要护送。预检疾冲时不消耗等待预算。
function escortGate(p, now) {
  if (p.task?.wait || p.team !== G.atk) return 0;
  if (G.spike.carrier !== p.id || p.escortBudget + DT > 5 + 1e-8 || tempoFor(p) >= 2 || timeLeft() <= 26 || p.saving || inEnemyMolly(p)) return 0;
  if (p.trade?.aimOnly && now < p.trade.until) return 2;
  const mates = matesOf(p);
  if (mates.some(m => D(p, m) < 9)) return 1;
  if (!mates.length || (!p.escortUntil && mates.some(m => D(p, m) < 12))) return 0;
  return p.task?.kind === 'plant' || p.task?.execute ? 2 : 0;
}
function recoveringFlash(p, now) {
  return p.blindCover && !p.blindCover.open && now < (p.postBlindUntil || 0);
}
function dashReady(p, now) {
  const t = p.task;
  if (!t || (t.kind !== 'go' && t.kind !== 'plant') || D(p, t.pos) < 2) return false;
  if (p.pick || now < p.turnCheck || now < p.bolt?.until || recoveringFlash(p, now) || p.jig || p.dodge) return false;
  if (now < p.yieldUntil || now - (p.waitSmokeT ?? -9) < 0.2 || inEnemyMolly(p)) return false;
  return escortGate(p, now) !== 2 || !!(p.escortUntil && now >= p.escortUntil);
}
function waitEscort(p, now) {
  const gate = escortGate(p, now);
  if (gate === 1) p.escortUntil = 0;
  if (gate !== 2) return false;
  if (!p.escortUntil) {
    p.escortStart = now;
    p.escortUntil = now + (tempoFor(p) ? 1.5 : 3.5);
    p.rallyFrom = P(p.x, p.y);
    const mate = matesOf(p).sort((a, b) => D(p, a) - D(p, b) || a.id - b.id)[0];
    p.rally = mate && P(mate.x, mate.y);
  }
  if (tempoFor(p)) p.escortUntil = Math.min(p.escortUntil, p.escortStart + 1.5);
  if (now >= p.escortUntil || !microGate(p, 'escort')) return false;
  p.escortBudget += DT;
  return true;
}
const FLASH_MIN = { exec: 0.25, retake: 0.25, space: 0.3, fwd: 0.3, delay: 0, default: 0.6, fake: -1 };
// 返回撤单原因。只按投手已收到的报点和本队区域判断评估爆点。
function flashWorth(p, u) {
  const { at, why } = u;
  if (why === 'fake') return null;
  if (smokeAt(at.x, at.y)) return 'inSmoke';
  const swing = u.leadId == null ? p : byId(u.leadId);
  if (!swing?.alive) return 'leadDead';
  const flight = 0.25 + D(p, at) / 16;
  if (why !== 'delay' && travelDist(swing, at) / RULES.runSpeed >
      flight + UTIL.flash.blind + (u.through ? 2.6 : 2)) return 'noSwing';
  const calls = contactsFor(p, 4).filter(c => D(c, at) < UTIL.flash.range);
  const exposed = calls.filter(c => losGrid(c.x, c.y, at.x, at.y) ||
    D(c, at) < 3 + (G.time - c.t) * RULES.walkSpeed);
  if (why !== 'delay' && calls.length && !exposed.length) return 'threatNoLos';
  const z = zoneOf[(at.y | 0) * MW + (at.x | 0)];
  // 安包后敌人很可能守包，按覆盖的包区和守包通道取热度。
  // 只用已公开的包点位置：看得到包，或落在包所在包区内都算守包范围。
  const nearSpike = why === 'retake' && G.planted && D(at, G.spike) < 12 &&
    (losGrid(at.x, at.y, G.spike.x, G.spike.y) || z === ZK[G.spike.site + 'site']);
  // 控图推进和防守前顶同样按本队区域热度估计，其他用途仍要求真实报点。
  const usePrior = why === 'exec' || why === 'retake' || why === 'space' || why === 'fwd';
  const prior = nearSpike ? 0.3 : usePrior && z >= 0 ? 0.6 * Math.min(1, G.heat[p.team][z]) : 0;
  if (exposed.reduce((sum, c) => sum + (c.conf ?? 1), prior) < FLASH_MIN[why]) return 'empty';
  if (matesOf(p).some(m => D(m, at) < 3 && los(m, at))) return 'mateThere';
  if (G.clearPts[p.team].some((q, i) => D(q, at) < 3 &&
      G.time - (G.intel[p.team].checked.get(i) ?? -99) < 3)) return 'cleared';
  return null;
}

// 先找能直投或抛过矮掩体的边缘点（不寻路），都没有时只对离投手最近的 6 个点试反弹。
function mollyEdge(p, at, direct = false) {
  const bank = [];
  for (const r of [1, 1.75, 2.5]) {
    for (let i = 0; i < 12; i++) {
      const a = ang(at, p) + i * Math.PI / 6;
      const q = P(at.x + r * Math.cos(a), at.y + r * Math.sin(a));
      if (!walkP(q.x, q.y) || !losGrid(at.x, at.y, q.x, q.y)) continue;
      const near = D(p, q) <= 19;
      if (near && (losGrid(p.x, p.y, q.x, q.y) || (!direct && arcClear(p.x, p.y, q.x, q.y)))) return q;
      if (!direct && near) bank.push(q);
    }
  }
  return bank.sort((a, b) => D(p, a) - D(p, b)).slice(0, 6).find(q => legalMolly(p, q)) || null;
}
function splitAllowed(p, free) {
  return free && !mollyUrgent(p) && !p.task?.interrupt && tempoFor(p) < 2 &&
    !(p.task?.kind === 'defuse' && spikeLeft() < 11);
}
function splitTick(p, now, free) {
  const s = p.split;
  if (!s) return;
  if (!byId(s.id)?.alive || !splitAllowed(p, free)) { p.split = null; return; }
  if (!s.done) {
    if (D(p, s.q) >= 0.25 && now <= s.until) {
      s.stallT = D2(p.x, p.y, s.lastX, s.lastY) < 0.04 ? s.stallT + DT : 0;
      s.lastX = p.x; s.lastY = p.y;
      if (s.stallT > 0.35) { p.split = null; p.splitT = now + 0.9; }
      return;
    }
    s.done = true;
    if (lineEnemies(p).filter(f => losGrid(p.x, p.y, f.x, f.y)).length <= 1) G.v10.splitOK++;
    if (!s.out) { p.split = null; return; }
    s.settleUntil = now + (p.peekRe?.n >= 2 ? 1.4 : 0.45 + 0.45 * (1 - p.st.aggr / 100));
  }
  p.coldAngle = null;
  if (now >= s.settleUntil || matesOf(p).some(m => m.spot[s.id]?.vis) ||
      p.utilReq.some(u => u.type === 'flash' && now >= u.time)) {
    // 队友接手后立即恢复任务，但原本的退守窗内不重复收身。
    p.splitT = Math.max(p.splitT, s.settleUntil);
    p.split = null;
  }
}

function playerUpdate(p) {
  if (!p.alive) return;
  const now = G.time;
  if (p.bolt && now >= p.bolt.until) p.bolt = null;
  acceptOrder(p, now);
  if (p.team === G.atk && G.planted) p.tapReport = tapReport(p.team, p)?.t ?? p.tapReport;
  const w = WEAPONS[p.weapon];
  const ox = p.x, oy = p.y;
  if (now - p.trailT > 0.25) { p.trail.push(P(p.x, p.y)); if (p.trail.length > 16) p.trail.shift(); p.trailT = now; }
  if (p.reloadUntil && now >= p.reloadUntil) finishReload(p);
  if (!p.blastEsc) pickupTick(p, now);
  const blind = now < p.blindUntil && !p.blastEsc;
  if (p.flashRec && now >= p.flashRec.until) {
    if (p.alive) { G.fl.surv++; if (p.flashRec.held) G.fl.holdSurv++; }
    p.flashRec = null; p.postBlindUntil = now + 0.8;
  }
  { const inS = !!smokeAt(p.x, p.y);
    if (p.wasInSmoke && !inS) {
      // 有配合的出烟（冲刺中 / 1 秒内队友刚出烟）不算"刚出烟"的劣势
      const lx = G.lastExit || (G.lastExit = [-9, -9]);
      if (!(now < p.dashUntil + 0.2) && now - lx[p.team] > 1) p.smokeExitT = now;
      lx[p.team] = now;
    }
    p.wasInSmoke = inS; }
  if (G.projs.length || p.dodge) watchFlash(p, now);
  const tgt = blind || p.dodge || inEnemyMolly(p) || p.blastEsc ? null : pickTarget(p);
  // 非空弹匣可中断换弹。近敌和露身捡包时同步抑制空闲自动换弹。
  const gunReady = p.mag >= 4 && (tgt || p.task?.kind === 'pickup' ||
    contactsFor(p, 2.5).some(c => D(p, c) < 10 && losGrid(p.x, p.y, c.x, c.y)));
  if (gunReady && p.reloadUntil > now) p.reloadUntil = 0;
  p.antiFlash = p.soundMask = false;
  let micro = null, masked = false;
  if (!tgt && !p.lowDuel && p.lastEnemy && now - p.lastEnemy.t <= DT * 1.1 && now - p.lastShotT < 0.8 &&
      byId(p.lastEnemy.id).alive && !losGrid(p.x, p.y, p.lastEnemy.x, p.lastEnemy.y))
    p.coldAngle = { ...p.lastEnemy, until: now + 1.2 };
  const free = !blind && !p.planting && !p.defusing && !p.saving && !p.blastEsc && !p.pick &&
    !p.dodge && !p.reloadUntil && !p.dry && !inEnemyMolly(p) && !mollyUrgent(p);
  if (p.act && (tgt || blind || p.pick || p.reBack || now < p.bolt?.until || now >= p.act.until)) {
    p.act = null; p.actNext = now + 2.5;
  }
  if (tgt || !free) p.hide = null;
  if (p.holdOffset && (tgt || !free || p.holdOffset.until <= now || p.holdOffset.task !== p.task))
    p.holdOffset = null;
  if (!free || (tgt && visibleEnemyCount(p) > 1)) p.opPlay = null;
  const op = free && (p.opPlay || tgt?.weapon === 'longbow') && visibleEnemyCount(p) <= 1 ? operatorPlay(p, tgt) : null;
  // 横移进掩体会短暂丢失视野，先完成这一步再回到任务路线。
  if (!free || now >= p.strafeUntil || p.tagUntil - now > 0.16 || op ||
      (tgt && (tgt.tagUntil - now > 0.16 || D(p, tgt) <= 11 || visibleEnemyCount(p) > 1))) {
    p.strafeDir = 0; p.strafeUntil = 0;
  }
  const tr = !p.task?.interrupt && p.trade && now < p.trade.until && byId(p.trade.id).alive && !p.saving ? p.trade : null;
  if (tr) {
    const c = knownBy(G.intel[p.team].c.get(tr.id), p);
    if (c && c.t >= tr.t0 && c.t > (tr.updated ?? -99) && now - c.t < 1) {
      const redo = !tr.re && D(tr, c) > 2;
      const q = navGoal(c);
      tr.x = q.x; tr.y = q.y; tr.updated = c.t;
      if (redo && tr.act === 'swing') { tr.sw = wideSwing(p, tr); tr.re = true; }
    }
  }
  splitTick(p, now, free);
  if (!p.reBack) p.lowDuel = false;
  if (!free || tr || p.jig || now >= p.coldAngle?.until) p.coldAngle = null;
  if (blind) p.tgtId = -1;
  let turningToCall = false, preLabel = null, wantAim = null, moveTo = null, mode = 'run', moveDir = null, taskMove = false;

  // 炸弹拾取
  if (G.spike.state === 'dropped' && p.team === G.atk && D(p, G.spike) < 0.9) {
    G.spike.state = 'carried'; G.spike.carrier = p.id;
    log(`${p.name} 捡起了炸弹`, 'spike', p.team);
  }

  if (tgt) {
    p.lastEnemy = { x: tgt.x, y: tgt.y, t: now, id: tgt.id };
    p.trade = null; p.chase = null;
    wantAim = ang(p, tgt);
    // 下包中看到人：对方没发现我且不近，或者快下完、有队友掩护 → 继续下
    if (p.planting) {
      const spotted = Math.abs(adiff(tgt.aim, ang(tgt, p))) < FOV_HALF;
      const cover = alive(p.team).some(q => q !== p && D(q, p) < 8 && q.spot[tgt.id] && q.spot[tgt.id].vis);
      const keep = (!spotted && D(p, tgt) > 7) || (p.plantProg > 2.6 && (cover || D(p, tgt) > 10)) || (p.plantProg > 3.4);
      if (!keep) { p.planting = false; p.plantProg = 0; G.rinfo.plantCancel = (G.rinfo.plantCancel || 0) + 1; }
    }
    if (p.defusing && !defuseCommit(p)) stopDefuse(p);
    const nVis = visibleEnemyCount(p);
    const reloading = p.reloadUntil > 0 || p.dry;
    if (!p.planting && !p.defusing) {
      const pd = (p.dry || (p.pick && p.pick.quick)) && p.pick && G.drops.find(d => d.id === p.pick.id);
      if (pd) {
        moveTo = pd; mode = 'run'; p.intent = p.dry ? `没子弹，去捡${WEAPONS[pd.w].name}` : `打空弹匣，捡${WEAPONS[pd.w].name}顶上`;
      } else if (p.task?.fwdUntil && !p.task.fwdHold && fwdFall(p, tgt, now)) {
        moveTo = p.task.fall; mode = 'run'; p.intent = '看到人，撤回架点';
      } else if (reloading || (p.hp < 35 && !p.task?.interrupt && (nVis >= 2 || lowDuel(p, tgt, now)))) {
        if (!reloading) p.coldAngle = { x: tgt.x, y: tgt.y, until: now + 2.4 };
        moveTo = lockRetreat(p, tgt, now, p.dry ? 'dry' : reloading ? 'reload' : 'low'); mode = 'run';
        p.intent = p.dry ? '没子弹撤退' : reloading ? '换弹撤退' : '残血撤退';
      } else if (!p.task?.interrupt && stalled(p) && now >= p.stall.at + 0.4 &&
                 !(p.hp > 40 && knownBy(G.intel[p.team].c.get(tgt.id), p)?.hpEst <= 35 &&
                   knownBy(G.intel[p.team].c.get(tgt.id), p)?.hpEst != null)) {
        moveTo = lockRetreat(p, tgt, now, 'stall'); mode = 'run'; p.intent = '拖住，退回硬角';
      } else if (p.jig && jigFall(p, tgt, now)) {
        // 小拉看到人：报点然后收回，不硬对枪
        if (!p.jig.seen) { p.jig.seen = true; if (!p.jig.info) { p.jig.info = true; G.rinfo.jigInfo++; } p.jig.peekUntil = 0; log(`${p.name} 小拉看到 ${tgt.name}（${zoneName(tgt.x, tgt.y)}）`, 'call', p.team); }
        p.jig.out = false; moveTo = p.jig.fall; mode = 'run';
        p.intent = '小拉看到人，收回';
      } else if (now < p.dashUntil && p.task && p.task.entry) {
        moveTo = p.task.pos; mode = 'run';
        p.intent = '疾冲进点';
      } else {
        // 一打多：能看到我的枪线 ≥ 2 条 → 挪到只剩当前目标能看到我的位置（或先退出所有枪线）
        if (!p.split && !p.jig && now > p.splitT && splitAllowed(p, free)) {
          p.splitT = now + 0.4;
          const foes = lineEnemies(p);
          // 真被交叉：至少两个敌人正看着我（只是知道位置不算）
          const watching = foes.filter(f => f.id !== undefined && Math.abs(adiff(f.aim, ang(f, p))) < FOV_HALF).length;
          if (foes.length >= 2 && watching >= 2) {
            const s = splitSpot(p, tgt, foes);
            if (s) {
              const n = p.peekRe?.id === tgt.id && now - p.peekRe.t < 5 ? p.peekRe.n + 1 : 1;
              p.peekRe = { id: tgt.id, n, t: now };
              if (n < 3) {
                // 执行偏差：急停差的人走位不精确，可能仍被两条枪线看到
                const dev = 0.6 * (1 - p.st.stop / 100), a = rr(0, Math.PI * 2);
                let q = P(s.q.x + Math.cos(a) * dev * rng(), s.q.y + Math.sin(a) * dev * rng());
                if (!walkP(q.x, q.y) || !clearLine(p.x, p.y, q.x, q.y)) q = s.q;
                p.split = { q, until: now + 0.25 + D(p, q) / RULES.runSpeed * 1.3, done: false, out: s.n === 0,
                  id: tgt.id, settleUntil: 0, stallT: 0, lastX: p.x, lastY: p.y, aimPos: P(tgt.x, tgt.y) };
                G.v10.split++;
              }
            }
          }
        }
        if (p.split && !p.split.done) { moveTo = p.split.q; mode = 'run'; p.intent = p.split.out ? '退出枪线，准备单拉' : `拆枪线 · 单打 ${tgt.name}`; }
        else if (p.peekRe?.id === tgt.id && p.peekRe.n >= 3 && now - p.peekRe.t < 5) p.intent = '硬拉对枪';
        else p.intent = `交火 ${tgt.name}`;
      }
    }
    const sp = p.spot[tgt.id];
    const d = D(p, tgt);
    const confirm = p.lastShotT < sp.first && d > 8 && p.st.aimS >= 82 && p.st.comp >= 78 && nVis === 1;
    const burst = w.type === 'rifle' && d > 11 && nVis === 1 && tgt.tagUntil - now <= 0.16 && p.tagUntil - now <= 0.16
      ? (d > 17 ? 2 : 3) : w.type === 'smg' && d > 12 && nVis === 1 && now >= tgt.tagUntil ? 6 : w.mag;
    if (!op && now >= p.baitOpUntil && !p.strafeDir && !p.planting && !p.defusing && !p.dodge &&
      now >= p.switchUntil && !(p.task?.fall && !p.task.fwdHold) && !reloading && !p.jig?.fall && now >= sp.ready + (confirm ? 0.016 : 0) &&
      now >= p.dashUntil && now >= p.nextShot && now >= p.throwUntil && p.mag > 0 &&
      Math.abs(adiff(p.aim, wantAim)) < (confirm ? 0.055 : 0.16) && !(moveTo && w.type === 'sniper')) {
      if (p.spray + 1 < burst || now - p.lastShotT >= recoilReset(w)) {
        if (!los(p, tgt)) {
          // 同 tick 内目标可能已退回掩体，保留反拉时的开枪时机。
          G.rinfo.fireLos = (G.rinfo.fireLos || 0) + 1;
          G.rinfo['fireLos' + p.team] = (G.rinfo['fireLos' + p.team] || 0) + 1;
          wantAim = edgeOf(p, tgt).a;
        } else {
          fire(p, tgt, confirm);
          if (free && (!moveTo || p.speed <= 0.6) && !p.jig && !(p.split && !p.split.done) && now >= p.dashUntil &&
              w.type === 'rifle' && burst <= 3 && p.spray + 1 === burst && p.mag &&
              tgt.alive && tgt.tagUntil - now <= 0.16 && now >= p.slowUntil) burstStep(p, tgt);
        }
      }
    }
    if (p.strafeDir) { moveTo = null; micro = p.strafeTo; p.intent = '横移重置'; }
    if (moveTo && !p.lowDuel && now - p.lastShotT < 1 && !losGrid(moveTo.x, moveTo.y, tgt.x, tgt.y))
      p.coldAngle = { x: tgt.x, y: tgt.y, until: now + 1.4 };
  } else {
    // ---- 非交火 ----
    const molly = inEnemyMolly(p);
    if (p.defusing && molly && !defuseCommit(p)) stopDefuse(p);
    if (!p.planting && !p.defusing) {
      if (molly) {
        const a = ang(molly, p);
        let q = P(molly.x + Math.cos(a) * (molly.r + 1.2), molly.y + Math.sin(a) * (molly.r + 1.2));
        if (!walkP(q.x, q.y)) q = p.trail.length ? p.trail[0] : q;
        moveTo = escapeFire(p, molly) || q; mode = 'run'; p.intent = '躲避燃烧';
      } else if (p.escape && !p.escape.fire.dead && G.mollies.includes(p.escape.fire) &&
                 D(p, p.escape.goal) > 0.3 && D(p, p.escape.fire) < p.escape.fire.r + 0.4 &&
                 !inEnemyMolly({ ...p.escape.goal, team: p.team })) {
        // 擦着火圈来回走时先走完脱离段，避免寻路把人带回着火的格心。
        moveTo = p.escape.goal; mode = 'run'; p.intent = '脱离燃烧边缘';
      } else if (blind) {
        p.intent = '被闪，往掩体挪';
        const c = p.blindCover;
        if (c && D(c, p) > 0.3) {
          // 被白得越厉害，方向越偏
          const white = clamp((p.blindUntil - now) / Math.max(0.3, p.blindDur || 1), 0, 1);
          if (now > (p.blindJitT || 0)) { p.blindJit = rr(-1, 1) * white * 1.22; p.blindJitT = now + 0.4; }
          const a = ang(p, c) + p.blindJit, st = Math.min(1, D(p, c));
          const q = P(p.x + Math.cos(a) * st, p.y + Math.sin(a) * st);
          moveTo = walkP(q.x, q.y) && clearLine(p.x, p.y, q.x, q.y) ? q : c; mode = 'run';
        }
        // 准星对着闪光来的方向，复明时就是架枪状态
        const F = p.blindFrom;
        if (F) wantAim = ang(p, F); // 致盲时只记来源方向，不随墙边视线来回切角。
      } else if (reBackOn(p, now)) {
        const L = p.reBack, near = matesOf(p).some(m => D(m, L.pos) < 0.6) ? 0.6 : 0.3;
        moveTo = D(p, L.pos) > near ? L.pos : null; mode = 'run';
        const e = openThreat(p, 22) || p.lastEnemy;
        if (e) wantAim = losGrid(p.x, p.y, e.x, e.y) ? ang(p, e) : edgeOf(p, e).a;
        p.intent = p.dry ? '没子弹撤退' : L.kind === 'low' ? '残血撤退' : L.kind === 'stall' ? '拖住，退回硬角' : '换弹撤退';
      } else if (p.split && (!p.split.done || !tr)) {
        const s = p.split;
        wantAim = edgeOf(p, p.lastEnemy || s.aimPos || s.q).a;
        moveTo = null;
        if (!s.done) {
          if (clearLine(p.x, p.y, s.q.x, s.q.y)) micro = s.q;
          else moveTo = s.q;
          mode = 'run'; p.intent = '退出枪线（收尾）';
        } else p.intent = '收身架回拉角';
      } else if (p.strafeDir) {
        micro = p.strafeTo; p.intent = '收身重置'; wantAim = ang(p, p.lastEnemy);
      } else if (p.bf && now < p.bf.until) {
        // 听声打烟：对着烟里脚步的位置扫一小串
        wantAim = ang(p, p.bf.c); p.intent = p.bf.spike ? '穿烟压拆' : '对烟里的脚步开枪';
        if (now >= p.dashUntil && now >= p.throwUntil && now >= (p.nextShot || 0) && p.mag > 0 && !p.reloadUntil &&
            (!p.bf.spike || Math.abs(adiff(p.aim, wantAim)) < 0.25)) fireBlind(p, p.bf.c);
      } else {
        // 用听到的起拆时间估算半拆，不查询烟内是否仍有人拆。
        const age = now - p.tapReport;
        if (p.team === G.atk && G.spike.state === 'planted' && age > 0.25 && age < RULES.defuseTime &&
            (p.tapBurst < p.tapReport || (age >= RULES.defuseHalf && p.tapBurst < p.tapReport + RULES.defuseHalf)) && now >= p.dashUntil && now >= p.throwUntil && !p.reloadUntil && p.mag > 0 &&
            smokeAt(G.spike.x, G.spike.y) && D(p, G.spike) < 19 && losGrid(p.x, p.y, G.spike.x, G.spike.y)) {
          p.tapBurst = now;
          p.bf = { spike: true, c: P(G.spike.x, G.spike.y), until: now + (age >= RULES.defuseHalf ? 0.7 : 0.45) };
        }
        // 听到烟里有跑步声：架着的人可能直接打提前枪
        if (p.tapBurst !== now && p.speed < 0.5 && p.mag > 3 && !p.reloadUntil && p.ammo >= w.mag) {
          const c = contactsFor(p, 0.7).find(c => c.src === 'heard' && c.run && c.t !== p.bfT && D(p, c) < 14 && losGrid(p.x, p.y, c.x, c.y) && knownSmokeBlocks(p.team, p, c));
          if (c) {
            p.bfT = c.t;
            if (rng() < 0.1 + p.st.aggr / 100 * 0.3) { G.v12.bfN = (G.v12.bfN || 0) + 1; p.bf = { c: P(c.x, c.y), id: c.id, until: now + rr(0.5, 0.9) }; p.stats.bf = (p.stats.bf || 0) + 1; log(`${p.name} 听到烟里有脚步，直接对着烟开枪`, 'call', p.team); }
          }
        }
        // 空闲时换弹
        if (!gunReady && p.tapBurst !== now && now >= p.throwUntil && !p.reloadUntil && p.ammo > 0 && p.mag < w.mag * 0.45 && (!p.mag || !p.lastEnemy || now - p.lastEnemy.t > 1.2) && actReady(p, now, 'reload')) p.reloadUntil = now + w.reload;
        // 投掷道具
        for (let i = 0; i < p.utilReq.length; i++) {
          const u = p.utilReq[i];
          // 进点补枪窗口里保持持枪，保留未到期的辅助请求。
          if (tr?.act === 'swing' && u.why === 'exec' && u.type !== 'dash') continue;
          const noFoe = u.type !== 'dash' && !alive(1 - p.team).length;
          if (u === p.task?.fwdReq && D(p, p.task.pos) > 0.6) continue;
          if (!noFoe && (now < u.time || p.tapBurst === now)) continue;
          const turning = p.throwPrep?.u === u && now < p.throwPrep.until;
          const reason = noFoe ? 'noFoe' : !turning && now > u.time + (u.type === 'flash' ? 3.5 : 8) ? 'expired' :
            !p.util[u.type] ? 'spent' : u.type === 'flash' ? flashWorth(p, u) : null;
          if (reason === 'noSwing' && now < u.time + 3 && !u.through) continue;
          if (reason) {
            if (u.type === 'flash') {
              const key = u.why + ':' + reason, drops = G.rinfo.flashDrop;
              drops[key] = (drops[key] || 0) + 1;
              u.drop = reason;
            }
            p.utilReq.splice(i--, 1);
            continue;
          }
          // 同一封锁范围内能直投就不冒险反弹。
          if (u.type === 'molly' && p.team !== G.atk && !losGrid(p.x, p.y, u.at.x, u.at.y)) {
            const edge = mollyEdge(p, u.at, true);
            if (edge) u.at = edge;
          }
          if (u.type === 'molly' && !legalMolly(p, u.at)) {
            // 赶往投点途中只短暂保留同区请求；目标过远或已经过时就撤单。
            if (now < u.time + 2 && D(p, u.at) <= 19 && p.speed > 0.5) continue;
            const edge = p.team !== G.atk && p.speed <= 0.5 && mollyEdge(p, u.at);
            if (!edge) {
              const key = u.why + (D(p, u.at) > 19 ? ':range' : ':blocked'), drops = G.rinfo.mollyDrop;
              drops[key] = (drops[key] || 0) + 1;
              p.utilReq.splice(i--, 1);
              continue;
            }
            u.at = edge;
          }
          if (u.type === 'dash' || (u.type === 'wire' && !u.at) || D(p, u.at) < 34) {
            if (u.type === 'dash' && !dashReady(p, now)) {
              G.rinfo.dashHold = (G.rinfo.dashHold || 0) + 1;
              continue;
            }
            if (!canDeploy(p, u.type)) continue;
            if (u.type !== 'dash' && u.type !== 'wire' && !mollyUrgent(p) && u.at !== G.spike && u.why !== 'interrupt' && !actReady(p, now, 'throw')) break;
            if (p.reloadUntil > now && u.at !== G.spike && !(['flash', 'smoke'].includes(u.type) && mollyUrgent(p))) continue;
            if (u.type !== 'dash' && u.at && D(p, u.at) > 0.8) {
              const ta = ang(p, u.at), off = Math.abs(adiff(p.aim, ta));
              if (off > 0.45) {
                if (p.throwPrep?.u !== u) p.throwPrep = { u, a: ta, until: now + 0.35 };
                else p.throwPrep.a = ta;
                if (now < p.throwPrep.until) break;
              }
            }
            p.throwPrep = null;
            if (p.reloadUntil > now) p.reloadUntil = 0;
            if (!throwUtil(p, u.type, u.at || p, u.why)) continue;
            if (u.type !== 'dash' && u.type !== 'wire') {
              voiceUtil(p, u.type, u.at);
              p.throwHoldUntil = now + 0.12;
              log(`${p.name} 投掷${UTIL[u.type].name} → ${zoneName(u.at.x, u.at.y)}`, 'util', p.team);
            }
            p.utilReq.splice(i--, 1);
            break;
          }
        }
        // 补枪 / 追击

        let holdStill = false;
        if (op || (p.opPlay && !p.opPlay.swing)) {
          wantAim = p.opPlay.a;
          p.intent = '听狙声';
        } else if (free && p.coldAngle && now < p.coldAngle.until && !tr && !p.jig &&
                   (p.coldAngle.latched || !losGrid(p.x, p.y, p.coldAngle.x, p.coldAngle.y))) {
          p.coldAngle.latched = true;
          wantAim = edgeOf(p, p.coldAngle).a;
          p.intent = p.utilReq.length ? '收身等道具' : '收身架回拉角';
          p.chase = null;
        } else if (tr && tr.act === 'swing') {
          if (tr.sw === undefined) {
            // 搭档已打通过的枪线比绕另一侧大拉更快。近处沿阵亡点方向拉到能看见估计点为止。
            const v = P(tr.vx, tr.vy);
            tr.sw = p.task?.execute && D(p,v) < 6 && clearLine(p.x,p.y,v.x,v.y) &&
              !losGrid(p.x,p.y,tr.x,tr.y) && losGrid(v.x,v.y,tr.x,tr.y) ? v : wideSwing(p, tr); if (tr.sw) G.v10.swing++; }
          if (tr.sw && D(p, tr.sw) < 0.3) tr.sw = null;
          moveTo = tr.sw || tr; mode = 'run';
          wantAim = ang(p, tr);
          p.intent = tr.sw ? `大拉补枪 → ${byId(tr.id).name}` : `补枪 → ${byId(tr.id).name}`;
        } else if (tr && tr.act === 'fall' && tr.back) {
          moveTo = tr.back; mode = 'run'; wantAim = ang(p, tr); p.intent = '后撤避开交叉火力';
          if (D(p, tr.back) < 0.5) tr.act = 'hold';
        } else if (waitEscort(p, now)) {
          p.chase = null;
          p.intent = '带包等队友';
          const axis = tr ? ang(p, tr) : threatAxis(p);
          if (axis != null) wantAim = axis;
          if (!tr && !tempoFor(p) && p.rally && p.task?.pos && D(p.rally, p.task.pos) < D(p, p.task.pos) && D(p, p.rallyFrom) < 6 && D(p, p.rally) > 10 && !p.pick) {
            moveTo = p.rally; mode = 'walk'; p.intent = '带包回集合';
          }
        } else if (!p.task?.interrupt && !stalled(p) && !(p.waitGrp > now) && p.chase && now < p.chase.until && !p.saving) {
          moveTo = p.chase; mode = 'walk'; wantAim = ang(p, p.chase); p.intent = '追击';
          if (D(p, p.chase) < 1) p.chase = null;
        } else {
          if (tr && tr.act !== 'swing') {
            // 架住击杀者的出口：能看到就原地站定（成为架枪方），否则边走边瞄
            wantAim = holdAngle(p, tr);
            holdStill = losGrid(p.x, p.y, tr.x, tr.y);
            p.intent = `架住 ${byId(tr.id).name} 的出口`;
          } else p.trade = null;
          if (!p.jig && !stalled(p) && !(p.waitGrp > now) && !p.task?.interrupt && !p.task?.hold && !p.task?.execute && !p.task?.wait && p.task?.kind === 'go' && p.lastEnemy && now - p.lastEnemy.t < 0.5 && !p.chase && !p.blastEsc && p.st.aggr > 62 && p.hp > 60 && (p.team === G.atk || G.spike.state === 'planted') &&
            alive(p.team).length >= alive(1 - p.team).length && rng() < 0.03 + p.st.aggr / 2500) {
            p.chase = { x: p.lastEnemy.x, y: p.lastEnemy.y, until: now + 2.5 };
          }
          const t = p.task;
          // 试探不是强攻。入口被封、身边已有队友时放弃这次小拉，就地架住烟边。
          if (p.jig?.out && !p.jig.atPre && now - (p.waitSmokeT ?? -9) < DT * 2 &&
              matesOf(p).some(m => D(p, m) < 1.2)) {
            p.jig = null; p.jiggle = null;
            if (t?.kind === 'go') { t.pos = P(p.x, p.y); spaceDefense(p, t); }
          }
          if (p.jig) {
            // 前探小拉：静步摸到咽喉边，探出看一眼（或骗一枪），再跑回控图位
            const J = p.jig;
            if (J.out && !J.outT && contactsFor(p, 1.5).some(c => D(c, p) < 9 || D(c, J.to) < 10)) {
              // 已从报点获得信息就不再露头，留在掩体内防对方反拉。
              J.out = false; J.home = true; J.back = P(p.x, p.y);
              J.settleUntil = now + 0.9;
            }
            if (J.fall && !J.home) {
              moveTo = D(p, J.fall) > 0.3 ? J.fall : null; mode = 'run'; p.intent = '小拉看到人，收回';
              if (!moveTo || now - J.fallT > 1.1) { J.home = true; J.settleUntil = now + 0.9; }
            } else if (J.out && !J.atPre) {
              moveTo = J.pre; mode = 'walk'; p.intent = '静步摸到拐角';
              if (D(p, J.pre) < 0.3) { J.atPre = true; J.waitUntil = now + rr(0.3, 0.8); }
            } else if (J.out && now < J.waitUntil) { moveTo = null; p.intent = '准备小拉'; }
            else if (J.out) {
              moveTo = J.to; mode = 'run'; p.intent = '小拉'; p.jiggle = { until: now + 0.5 }; J.outT ??= now;
              if (now - J.outT >= 0.7) { J.out = false; moveTo = J.pre; p.intent = '小拉收回'; }
              else if (D(p, J.to) < 0.3) { J.out = false; J.peekUntil = now + rr(0.05, 0.15); }
            } else if (J.peekUntil && now < J.peekUntil) { moveTo = null; p.intent = '小拉看点'; p.jiggle = { until: now + 0.5 }; }
            else if (!J.home) {
              moveTo = D(p, J.pre) > 0.3 ? J.pre : J.back; mode = 'run'; p.intent = '小拉收回';
              if (D(p, J.pre) < 2.5) p.jiggle = { until: now + 0.3 };
              if (D(p, J.pre) <= 0.3) J.home = true;
            } else {
              J.settleUntil ??= now + 0.24;
              if (now >= J.settleUntil) { moveTo = J.back; mode = 'walk'; p.intent = '回到控图位'; }
              else { wantAim = ang(p, J.aim || J.to); p.intent = '收身架住回拉'; }
            }
            if (!J.info && contactsFor(p, now - J.t0).some(c => D(c, J.to) < 22)) { J.info = true; G.rinfo.jigInfo++; }
            if (J.home && !(now < J.settleUntil) && D(p, J.back) < 0.3) { p.jig = null; p.jiggle = null; }
          } else if (t && !stalled(p) && !(p.waitGrp > now) && t.jiggle && t.lane && PROBES[t.lane] && G.spike.state !== 'planted' && D(p, t.pos) < 0.4) {
            if (!p.nextJig) p.nextJig = now + rr(3, 7);
            else if (now > p.nextJig) {
              p.nextJig = now + rr(10, 16) * (1.5 - p.st.sense / 100);
              const near = contactsFor(p, 4).some(c => D(c, p) < 10);
              const br = G.brains[p.team], recs = br.probe ||= {};
              const ops = contactsFor(p, 14).filter(c => c.weaponKnown === 'longbow');
              const q = PROBES[t.lane].find((q, i) => { const r = recs[t.lane + i]; return travelDist(p, q) < 9 && !(r && (r.op || now - r.t < (r.seen ? 30 : 18))) && !ops.some(c => losGrid(q.x, q.y, c.x, c.y)); });
              // 有人刚探过相邻角、即将进点或刚有该方向的情报，不再重复露头。
              const watching = a => alive(p.team).some(m => m.blindUntil <= now && D(m, a) < 22 &&
                losGrid(m.x, m.y, a.x, a.y) && !knownSmokeBlocks(p.team, m, a) && Math.abs(adiff(m.aim, ang(m, a))) < FOV_HALF);
              // 脱离队友补枪范围时不单独前探。
              const covered = q && matesOf(p).some(m => m.blindUntil <= now && !m.saving &&
                D(m, q) < 18 && tradeAngle(m, q) <= 2.5);
              if (!near && covered && !watching(q.aim) && now - (G.intel[p.team].checked.get(zIdx(q.aim)) ?? -99) > 3 && !knownSmokeBlocks(p.team, q, q.aim) &&
                  !p.utilReq.some(u => u.time < now + 2) &&
                  !matesOf(p).some(m => m.jig && D(m.jig.to, q) < 12) &&
                  !contactsFor(p, 6).some(c => D(c, q) < 14) &&
                  (br.phase === 'control' || (br.phase === 'gather' && br.execAt - G.t > 6))) {
                const key = t.lane + PROBES[t.lane].indexOf(q); recs[key] = { t: now };
                p.jig = { key, to: P(q.x, q.y), pre: q.pre, aim: q.aim, back: P(p.x, p.y), out: true, t0: now }; G.rinfo.jig++;
              }
            }
          }
          if (t && !p.jig) {
            if (free && !tr) spreadHold(p, t);
            const d = D(p, t.pos);
            const still = t.kind === 'go' && !t.interrupt && !t.entry && !t.execute && !t.retakeCover && !t.blast && !t.save && !t.hunt;
            if (d <= 0.35) t.at = P(t.pos.x, t.pos.y);
            const latched = still && t.at && D(t.at, t.pos) < 0.05;
            const tol = latched ? (matesOf(p).some(m => D(p, m) < 0.9) ? 0.9 : 0.6) : 0.35;
            const cover = free && !tr && t.kind === 'go' && hiddenHold(p, t, d);
            if (cover) {
              micro = cover; mode = 'run'; wantAim = ang(p, t.aim);
            } else if (now >= p.dashUntil && t.kind === 'plant' && d < 0.5 && isPlantable(p.x, p.y) && G.spike.carrier === p.id) {
              p.planting = true; p.plantProg = 0; p.intent = '下包中';
              if (alive(p.team).length > 1) sayOnce(p.team, p, '我下包，看着我', 'spike', 'plant', 8);
              noise(p, 25, 'heard');
            } else if (now >= p.dashUntil && t.kind === 'defuse' && D(p, G.spike) < 0.9 && G.spike.state === 'planted') {
              if (now < G.spike.baitUntil) p.intent = '假拆后架枪';
              else if (G.spike.defuser == null) {
                const safeTime = spikeLeft() > RULES.defuseTime + 5;
                if (p.baitEnd && now >= p.baitEnd) {
                  p.baitEnd = 0;
                  const near = contactsFor(p, 2.5).filter(c => D(p, c) < 12).sort((a, b) => D(p, a) - D(p, b))[0];
                  if (safeTime && near) p.baitClear = { angle: ang(p, near), until: now + 0.8 };
                }
                if (safeTime && alive(G.atk).length && now < p.baitClear?.until) {
                  wantAim = p.baitClear.angle; p.intent = '假拆后清角';
                } else startDefuse(p);
              }
            } else if (d > tol && !holdStill) {
              moveTo = t.pos;
              mode = moveMode(p, t);
              p.intent = (mode === 'walk' ? '静步 · ' : '') + (t.label || '移动');
              taskMove = true;
            } else if (!holdStill) {
              p.intent = t.label || '架枪';
              if (free && t.aim && t.kind === 'go' && p.stillT > 0.6) {
                const q = offsetLine(p, ang(p, t.aim), true);
                if (q) p.holdOffset = { q, task: t, until: now + 0.24 };
              }
              if (p.holdOffset) { micro = p.holdOffset.q; mode = 'walk'; }
            }
          }
        }
      }
    }
  }

  if (p.act && !tgt && !blind && !p.planting && !p.defusing && !inEnemyMolly(p)) {
    const { pos, aim, kind } = p.act;
    moveTo = D(p, pos) > 0.25 ? pos : null;
    mode = 'run'; taskMove = false; micro = null;
    wantAim = losGrid(p.x, p.y, aim.x, aim.y) ? ang(p, aim) : edgeOf(p, aim).a;
    p.intent = kind === 'reload' ? '先退硬角再换弹' : '先退硬角再丢道具';
  }
  // 捡枪：不在交火、没被闪、不在燃烧里时，去锁定的那把枪
  if (p.pick && !tgt && !blind && !p.planting && !p.defusing && !inEnemyMolly(p)) {
    const d = G.drops.find(q => q.id === p.pick.id);
    if (d) { moveTo = D(p, d) > 0.3 ? d : null; mode = 'run'; wantAim = wantAim === null && p.task && p.task.aim && !openThreat(p, 18) ? ang(p, p.task.aim) : wantAim; p.intent = `去捡${WEAPONS[d.w].name}`; }
  }
  if (p.planting && inEnemyMolly(p)) { p.planting = false; p.plantProg = 0; }
  if (p.planting) {
    p.intent = '下包中';
    p.plantProg += DT;
    if (p.plantProg >= RULES.plantTime) plantSpike(p);
  } else if (p.defusing) {
    p.intent = '拆包中';
    G.spike.defProg += DT;
    if (G.spike.defProg >= RULES.defuseTime) { defuseSpike(p); return; }
  }
  if (op) { micro = op.q; mode = 'run'; wantAim = op.a; p.intent = op.swing ? '听狙声大拉' : '晃身骗狙'; }
  if (p.reBack) p.bolt = null;
  if (p.bolt && now < p.bolt.until && p.weapon === 'longbow' && !p.saving && !p.blastEsc &&
      !p.planting && !p.defusing && !blind && !inEnemyMolly(p) && !mollyUrgent(p)) {
    taskMove = false; micro = null;
    moveTo = D(p, p.bolt.back) > 0.25 ? p.bolt.back : null;
    if (moveTo && clearLine(p.x, p.y, moveTo.x, moveTo.y)) { micro = moveTo; moveTo = null; }
    mode = 'run'; wantAim = p.bolt.angle; p.intent = '收身拉栓';
  }
  // ---- 准星摆放：按搜点顺序预瞄（平滑 / 分段） ----
  if (taskMove && moveTo && !p.task.interrupt && !p.pick && G.phase === 'live' && wantAim === null) {
    // 换任务先刷新路径，避免切角横步仍沿上一条路线。
    ensurePath(p, moveTo);
    const retake = p.team !== G.atk && G.spike.state === 'planted';
    const pa = preAim(p, retake ? { ...p.task, mode: 'run' } : p.task);
    if (pa) {
      p.preAimA = pa.aim; p.preAimT = now;
      if (pa.stop) moveTo = null;
      else if (!retake && p.task.mode === 'auto' && !p.task.entry && !mollyUrgent(p) && now >= p.impatientUntil &&
               D(p, p.pre.q) <= RULES.stepRadius + RULES.runSpeed * DT) mode = 'walk';
      else if (pa.walk) mode = 'walk';
      preLabel = pa.label;
    }
  }

  if (taskMove && moveTo && free && p.preAimT === now && mode === 'walk' && !p.seg && p.path?.length) {
    const n = p.path[0], q = offsetLine(p, p.preAimA, false);
    if (q && D(p, n) > 1 && clearLine(q.x, q.y, n.x, n.y)) p.path.unshift(q);
  }
  if (taskMove && moveTo && mode === 'walk' && now < p.maskUntil && !p.pick && !p.seg && !p.saving &&
      nearestContactDist(p, 2) > 7) {
    masked = true; mode = 'run'; p.intent = '借声过点';
  }
  // 已收到的通视报点若无人照看，回撤、回防或等烟时先转向来敌。
  const threat = !tgt && !blind && teamThreat(p);
  const alert = threat && Math.abs(adiff(p.aim, ang(p, threat))) > FOV_HALF;
  // 换向时避免沿刚走过的枪线立即折返。先稳住准星，再按最新任务走。
  if (taskMove && moveTo && !tgt && !alert && free && microGate(p, 'turn') && !(p.trade?.until > now) && !p.jig && !(p.bolt?.until > now) &&
      (p.task?.kind === 'go' || p.task?.kind === 'plant') && now >= p.dashUntil && !smokeOK(p) && !p.opPlay &&
      (p.team === G.atk || G.spike.state !== 'planted')) {
    ensurePath(p, moveTo);
    // 回撤和瞄准共用同一段行进方向，略过近在脚下的过渡点。
    const next = p.path?.find(q => D(p, q) > 0.6);
    if (next && now >= p.turnNext && p.trail.length >= 5) {
      const backtrack = p.trail.slice(-10, -2).some(prev =>
        D(p, prev) > 0.85 && Math.abs(adiff(ang(p, prev), ang(p, next))) < 0.38);
      if (backtrack) {
        // 在突然改向时先把准星转到新行进方向，避免背身跑回刚清过的角落。
        const turn = Math.abs(adiff(p.aim, ang(p, next)));
        p.turnCheck = now + (tempoFor(p) || p.task.entry ? 0.1 : Math.min(0.65, turn / 5.5 + 0.12));
        p.turnNext = now + 1.8;
      }
    }
    if (next && now < p.turnCheck) {
      wantAim = ang(p, next); moveTo = null; p.intent = '回身确认枪线';
    }
  }
  // 打空后在视野边缘反复切换任务和撤退时，先退到掩体再接回原路线。
  if (p.dry && !p.pick && moveTo && !inEnemyMolly(p) && !p.blastEsc) {
    if (tgt && p.stuckT > 1 && p.excursion < 0.75 && !p.dryBack) p.dryBack = { pos: moveTo, until: now + 1 };
    if (p.dryBack && now < p.dryBack.until && D(p, p.dryBack.pos) > 0.35) {
      moveTo = p.dryBack.pos; mode = 'run'; p.intent = '没子弹撤退';
    } else p.dryBack = null;
  } else p.dryBack = null;
  // 汇流时后排横移一小步，保留前进分量，不拦补枪和拆包。
  if (taskMove && moveTo && free && !micro && !p.seg && !p.jig && !p.saving && !p.blastEsc && !p.hunting &&
      p.task.kind === 'go' && !p.task.interrupt && D(p, moveTo) > 2 &&
      now >= p.spaceNext && p.path?.length && !(p.trade && now < p.trade.until)) {
    const a = ang(p, p.path[0]);
    const front = matesOf(p).find(m => D(p, m) < 1.12 && Math.cos(ang(p, m) - a) > 0.15);
    if (front) {
      const sign = Math.sin(ang(p, front) - a) > 0 ? -1 : 1;
      const q = sideStep(p, a - sign * 0.45, sign, 1.25);
      if (q && D(q, front) > 1) spliceDetour(p, q);
      p.spaceNext = now + 1.5;
    }
  }
  if (p.blastEsc) { micro = null; moveTo = p.task.pos; mode = 'run'; p.intent = '撤出爆炸范围'; }
  if (p.dodge && !p.blastEsc) { wantAim = p.dodge.angle; p.intent = '甩头背闪'; }
  if (taskMove && now < p.yieldUntil && microGate(p, 'yield') && p.task.kind === 'go' && !p.task.interrupt &&
      !inEnemyMolly(p) && !mollyUrgent(p) && !p.blastEsc && !p.pick) {
    moveTo = null; p.intent = '让队友先过';
  }
  // ---- 移动 ----
  let moved = false;
  // 闪光刚结束：先在掩体边稳住 0.8 秒，再按原任务走
  if (moveTo && !p.blastEsc && !tgt && !blind && recoveringFlash(p, now) && !inEnemyMolly(p)) {
    moveTo = null;
    if (threat) wantAim = ang(p, threat);
    else if (wantAim === null && p.task?.aim) wantAim = holdAngle(p, p.task.aim);
  }
  if (micro && !p.planting && !p.defusing) {
    moveTo = null;
    moved = microMove(p, micro, moveSpeed(p, mode));
  } else if (moveTo && !p.planting && !p.defusing) {
    if (p.path && p.path.length) moveDir = ang(p, p.path.find(q => D(p, q) > 0.65) || p.path[0]);
    moved = stepMove(p, moveTo, moveSpeed(p, mode));
    if (p.path && p.path.length) moveDir = ang(p, p.path.find(q => D(p, q) > 0.65) || p.path[0]);
  }
  if (moved) pushOutWalls(p);
  const dist = Math.hypot(p.x - ox, p.y - oy);
  p.speed = dist / DT;
  if (masked && p.speed > RULES.walkSpeed + 0.3) {
    p.soundMask = true;
    if (!p.maskCounted) { G.rinfo.soundMasks++; p.maskCounted = true; }
  }
  p.silent = mode === 'walk' && p.speed > 0.1;
  p.stillT = p.speed < 0.1 ? p.stillT + DT : 0;
  if (p.stillT > 1 && !tgt && !p.planting && !p.defusing && G.phase === 'live' && ((G.t * 30) | 0) % 15 === 0) {
    G.v7.covN++; if (coverScore(p.x | 0, p.y | 0) >= 1) G.v7.covY++;
  }
  // 脚步声：跑动有声，静步无声
  if (p.speed > RULES.walkSpeed + 0.3) {
    p.stepT += DT;
    if (p.stepT > 0.33) {
      p.stepT = 0; p.ringN = (p.ringN || 0) + 1;
      if (noise(p, p.soundMask ? RULES.stepRadius * 0.8 : RULES.stepRadius, 'heard', p.ringN % 2 === 0) && now < p.impatientUntil) p.stats.loud++;
    }
  }
  // 卡住检测
  if (moveTo && D(p, moveTo) > 1 && p.waitSmokeT !== now) {
    p.stuckT += DT;
    p.excursion = Math.max(p.excursion, D(p, p.lastPos));
    if (p.stuckT > 3) {
      if (p.excursion < 0.6 || D(p, p.lastPos) < 0.3) {
        if (p.excursion < 0.6) G.stuck++;
        else G.turnBack++;
        repath(p);
        // 和队友正面顶住：往侧面让半格（两人往相反方向让）
        const mate = G.players.find(q => q !== p && q.alive && q.team === p.team && D(q, p) < 0.7);
        if (mate) {
          const a = ang(mate, p) + (p.id < mate.id ? 1.2 : -1.2), q = P(p.x + Math.cos(a) * 0.5, p.y + Math.sin(a) * 0.5);
          if (walkP(q.x, q.y)) { p.x = q.x; p.y = q.y; pushOutWalls(p); }
        }
      }
      p.stuckT = 0; p.excursion = 0; p.lastPos = P(p.x, p.y);
    }
  } else { p.stuckT = 0; p.excursion = 0; p.lastPos = P(p.x, p.y); }

  // ---- 转向 ----
  if (threat && !p.dodge && !p.planting && !p.defusing && !(p.bf?.until > now) && !op && !p.reBack) {
    if (!coveringClaim(p, threat, G.aimClaim[p.team].get(threat.id), now)) {
      wantAim = leaseAim(p, 'open:' + threat.id, 4, threat, ang(p, threat), alert);
      turningToCall = p.aimLease?.key === 'open:' + threat.id;
      if (turningToCall && !alert) wantAim = coverAngle(p, threat);
    }
  }
  // 换弹撤退时短暂丢失视野，继续盯着刚交火的方向，避免与任务角逐帧抢占。
  const recent = p.lastEnemy;
  if (!tgt && p.reloadUntil > now && !blind && !p.dodge && recent && now - recent.t < 0.25 &&
      byId(recent.id).alive && losGrid(p.x, p.y, recent.x, recent.y) && !turningToCall)
    wantAim = leaseAim(p, 'last:' + recent.id, 5, recent, ang(p, recent));
  const prep = p.throwPrep, alertRate = 8 + 4 * p.st.sense / 100;
  let rate = tgt ? 11 + 9 * (p.st.aimD / 100) : alert ? alertRate : 5.5;
  if (prep && !tgt && !p.dodge && !blind && !inEnemyMolly(p) && now < prep.until && p.utilReq.includes(prep.u)) {
    turningToCall = false; wantAim = prep.a;
    rate = Math.max(12, alertRate);
  } else {
    p.throwPrep = null;
    if (!tgt && !alert && !p.dodge && !blind && now < p.throwHoldUntil) { turningToCall = false; wantAim = p.aim; }
  }
  // 最终准星归属确定后才认领。续期保留首次接管时间，避免反复获得转身宽限。
  const claims = G.aimClaim[p.team];
  for (const [id, claim] of claims) {
    if (claim.owner === p.id && (!turningToCall || id !== threat.id)) claims.delete(id);
  }
  if (turningToCall) {
    const old = claims.get(threat.id);
    const t0 = old?.owner === p.id && now < old.until ? old.t0 : now;
    claims.set(threat.id, { owner: p.id, t0, until: now + 0.8 });
  }
  const moving = moved && dist > 1e-4;
  const waitStop = G.time - (p.waitSmokeT || -9) < DT * 2;
  if (wantAim === null) {
    wantAim = idleAim(p, moving ? moveDir : null, !moveTo || waitStop, preLabel);
  } else if (turningToCall && !(now < p.bolt?.until) && !p.split) p.intent = '转向报点';
  // 搜点换边后给准星留出辨认时间。实战跟瞄、紧急转身、背闪和投掷可立即打断。
  const delta = adiff(p.aim, wantAim), dir = Math.sign(delta);
  const urgent = tgt || alert || turningToCall || p.dodge || p.throwPrep || now < p.bf?.until;
  if (Math.abs(delta) > 0.06) {
    if (!urgent && now < p.scanUntil && dir !== p.scanDir) return;
    if (dir !== p.scanDir || tgt || alert) {
      p.scanDir = dir; p.scanUntil = now + (p.stillT > 0.15 ? 0.45 : 0.36);
    }
  }
  p.aim += clamp(delta, -rate * DT, rate * DT);
}

function defuseCommit(p) {
  const left = RULES.spikeTime - (G.time - G.spike.plantT);
  const need = RULES.defuseTime - G.spike.defProg;
  return G.spike.defProg >= 5.8 || left < need + 1.5;
}
function startDefuse(p) {
  const bomb = G.spike;
  heardAct(p, 'tap', 32);
  noise(p, 32, 'heard');
  for (const e of alive(G.atk)) if (D(e, p) < 32) e.defuseHeard = G.time;
  // 时间充裕且缺少近身掩护时，点一下骗拉。每个包只试一次，不保留进度。
  if (!bomb.baitUntil && !bomb.defProg && spikeLeft() > RULES.defuseTime + 5 &&
      alive(G.atk).length && !matesOf(p).some(q => D(q, p) < 5) &&
      chance(0.65 * p.st.sense / 100)) {
    bomb.baitUntil = G.time + 1.15;
    G.rinfo.fakeDefuse = 1;
    p.baitEnd = bomb.baitUntil;
    log(`${p.name} 假拆，架住守包方`, 'spike', p.team);
    return;
  }
  p.defusing = true; bomb.defuser = p.id;
  if (alive(p.team).length > 1) sayOnce(p.team, p, '在拆！', 'spike', 'defuse', 8);
  log(`${p.name} 开始拆包`, 'spike', p.team);
}
function stopDefuse(p) {
  p.defusing = false;
  if (G.spike.defuser === p.id) G.spike.defuser = null;
  G.spike.defProg = G.spike.defProg >= RULES.defuseHalf ? RULES.defuseHalf : 0;
}
function plantSpike(p) {
  p.planting = false;
  const site = isPlantable(p.x, p.y) === 1 ? 'A' : 'B';
  Object.assign(G.spike, { state: 'planted', carrier: -1, x: p.x, y: p.y, site, plantT: G.time, defProg: 0, defuser: null });
  p.stats.plants++;
  G.planted = true;
  if (G.brains[p.team].didReset) G.v13.reset.plant++;
  say(p.team, p, '包下了', 'spike');
  log(`${p.name} 在 ${site} 点安放了炸弹`, 'spike', p.team);
  for (const q of G.players) if (q.team === G.atk) q.money = Math.min(RULES.maxMoney, q.money + RULES.plantBonus);
  onPlanted();
}
function defuseSpike(p) {
  p.defusing = false;
  G.spike.state = 'defused';
  p.stats.defuses++;
  say(p.team, p, '拆了！', 'spike');
  log(`${p.name} 拆除了炸弹！`, 'spike', p.team);
  endRound(p.team, 'defuse');
}
