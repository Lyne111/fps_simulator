// ======================= 个人 AI =======================
// task: { kind:'go'|'plant'|'defuse'|'pickup', pos, aim, mode:'run'|'walk'|'auto', label, entry }
// 非交火的站位任务：到了要站着等的点，挪到附近的掩体边（看住任务的瞄准方向，以及 watch 里的其他入口）
function setTask(p, t) {
  if (p.blastEsc && !(t && t.blast)) return; // 正在撤出爆炸范围
  if (p.saving && !(t && t.save)) return; // 决定保枪的人不再接别的任务
  if (p.hunting && !(t && t.hunt)) return; // 去搜保枪人员的人同理
  if (p.lurk && !(t && (t.save || t.hunt || t.blast))) return; // v15.3 藏着、听到埋包在处理的人，别的调度改不了他
  if (t && t.pos) t.pos = offLow(t.pos); // v16.1
  if (t && MID_UP) midUp(p, t); // v16.3
  if (t && t.kind === 'go' && t.pos && !t.noCover && !p.saving) {
    const watch = [t.aim, ...(t.watch || [])].filter(Boolean);
    const q = coverSpot(t.pos, watch, p.team);
    // v14.2 挪到掩体边不能挪到队友的位置上
    if (q !== t.pos && !G.players.some(m => m !== p && m.alive && m.team === p.team && m.task && m.task.kind === 'go' && m.task.pos && D(m.task.pos, q) < 0.8)) { t.pos = q; t.covered = true; }
  }
  if (t && t.kind === 'go') {
    if (t.hold === undefined && t.ent) t.hold = true; // 守某个入口的任务都算架枪
    if (t.hold) { t.hk = t.hk || (OFF_TILES.has((t.pos.y | 0) * MW + (t.pos.x | 0)) ? 'off' : 'pre'); G.v12.hold[t.hk]++; }
  }
  p.task = t; p.jig = null;
}
// v13.5 指挥点名的任务：全队同时听到，本人处理完（startAt）才动身，之前继续做手上的事
// v18.9 到位的人被路过的队友拨开一点：等他过去再走回来，不然每一帧都在“走回去、又被拨开”。有队友正好占着那里就不挤回去
const AT_R = 0.35, AT_NUDGE = 0.9;
function atSpot(p, t, d) {
  if (d <= AT_R) { p.at = t; return true; }
  if (p.at !== t || d > AT_NUDGE || t.kind !== 'go') { p.at = null; return false; }
  return G.time - (p.nudgeT || -9) < 0.6 || G.players.some(q => q !== p && q.alive && q.team === p.team && D(q, t.pos) < 0.6);
}
// v18.9 看到人往后退，退到一半看不见他了：先退完，不马上转身走回他看得到的地方（不然会在墙边一进一退）
const BK_T = 0.6;
const backOn = p => p.bk && p.bk.r === G.round && (G.time - p.bk.t < BK_T || p.bk.rl && p.reloadUntil > G.time && G.time - p.bk.t < 3) ? p.bk : null;
const curTask = p => p.task && p.task.startAt > G.time && p.task.old ? p.task.old : p.task;
function callTask(p, t) {
  if (p.id !== G.igl[p.team]) {
    t.startAt = G.time + procDelay(p);
    const o = curTask(p);
    t.old = o && o.kind === 'go' ? o : null; if (t.old) t.old.old = null;
  }
  setTask(p, t);
  if (p.task === t && !t.mute) voiceReply(p, t);
}
function goTask(pos, aim, label, mode = 'auto', extra = {}) { return { kind: 'go', pos: P(pos.x, pos.y), aim: aim ? P(aim.x, aim.y) : null, label, mode, ...extra }; }

// 从 a 直走到 b，身子会不会蹭到墙角
function bodyFits(a, b) {
  const d = D(a, b), nx = -(b.y - a.y) / (d || 1) * 0.25, ny = (b.x - a.x) / (d || 1) * 0.25;
  for (let s = 0.2; s < d; s += 0.2) {
    const x = lerp(a.x, b.x, s / d), y = lerp(a.y, b.y, s / d);
    if (!walkP(x, y) || !walkP(x + nx, y + ny) || !walkP(x - nx, y - ny)) return false;
  }
  return true;
}
// 这条路线会不会穿过敌方的烟：每半格查一次，不只看拐点
function smokeOnPath(p, path) {
  let c = p;
  for (const n of path) {
    const k = Math.max(1, Math.ceil(D(c, n) / 0.5));
    for (let i = 1; i <= k; i++) { const sm = enemySmokeAt(lerp(c.x, n.x, i / k), lerp(c.y, n.y, i / k), p.team); if (sm) return sm; }
    c = n;
  }
  return null;
}
// 这条路线会穿过的燃烧区里，最晚灭的那一团
function fireOnPath(p, path) {
  let c = p, mo = null;
  for (const n of path) {
    const k = Math.max(1, Math.ceil(D(c, n) / 0.5));
    for (let i = 1; i <= k; i++) { const m = inMolly({ x: lerp(c.x, n.x, i / k), y: lerp(c.y, n.y, i / k), team: p.team }); if (m && (!mo || m.t1 > mo.t1)) mo = m; }
    c = n;
  }
  return mo;
}
function ensurePath(p, pos) {
  // v18.3 上一个目的地走到了、新的又离得很近（退回掩体常常只挪半格）：也要重新找路，不然会站着不动
  if (!p.pathGoal || D(p.pathGoal, pos) > 0.6 || G.time - p.pathT > 5 || !p.path || (!p.path.length && D(p, pos) > 0.12 && D(p.pathGoal, pos) > 0.05)) {
    const expW = p.team !== G.atk && G.spike.state !== 'planted' ? 2.5 : 0;
    const same = p.path && p.path.length && p.pathGoal && D(p.pathGoal, pos) <= 0.6 ? p.path : null; // 目标没变，只是定时重算
    NAV_TEAM = smokeOK(p) ? -1 : p.team;
    NAV_FIRE = !fireGoing(p);
    NAV_EYE = midHot(p.team) ? midEyes() : null; // v16.3 攻方绕开中路矮墙看得到的地方
    p.path = findPath(p, pos, expW);
    NAV_FIRE = true; NAV_EYE = null;
    // 路被敌方的烟或火封住：绕路要多跑很远、或者绕过去比等它散掉还久，就走原路，到边上等（stepMove 会停），不绕半张图再折回来
    // v14.1 烟和火一起判断：两样同时封路时，只看其中一样会以为没有原路可走
    const bySmoke = NAV_TEAM >= 0 && G.smokes.some(sm => sm.on && sm.team !== p.team), byFire = G.mollies.length > 0 && !inMolly(p) && !mollyUrgent(p) && !(p.task && p.task.dry); // v15.2 换了下包点的：照绕开火的路走
    if (p.path && (bySmoke || byFire)) {
      if (bySmoke) NAV_TEAM = -1;
      NAV_FIRE = !byFire;
      const direct = findPath(p, pos, expW);
      NAV_FIRE = true;
      const sm = bySmoke && direct && smokeOnPath(p, direct), mo = byFire && direct && fireOnPath(p, direct);
      if (sm || mo) {
        const more = pathLen(p, p.path) - pathLen(p, direct), wait = Math.max(sm ? sm.t1 : 0, mo ? mo.t1 : 0) - G.time;
        if (more > (p.team === G.atk && G.brains[p.team].phase === 'exec' ? 4 : 10) || more / RULES.runSpeed > wait) { p.path = direct; if (mo) G.v14.fireWait++; } // 进点时不绕远
      }
      if (bySmoke) NAV_TEAM = p.team;
    }
    // 钻烟：胆大心细的人偶尔直接静步穿过挡路的敌方烟
    if (NAV_TEAM >= 0 && p.path && p.st.aggr >= 70 && p.st.sense >= 65 && G.smokes.some(sm => sm.on && sm.team !== p.team && D(sm, p) < 14) && rng() < 0.15) {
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
    if (same && np && np.length && D(p, same[0]) > 0.3 && D(p, np[0]) > 0.3 && Math.abs(adiff(ang(p, same[0]), ang(p, np[0]))) > 2 &&
      pathLen(p, same) < pathLen(p, np) + 10 && (smokeOK(p) || !smokeOnPath(p, same))) { p.path = same; G.v13.keepPath++; }
    // 第一个路径点常常是脚下这一格的中心：已经不顺路就跳过，免得每次重算都先退回格子中间
    else if (np && np.length > 1 && D(p, np[0]) < 0.75 && D(p, np[1]) <= D(np[0], np[1]) + 0.1 && bodyFits(p, np[1])) np.shift();
    p.pathGoal = P(pos.x, pos.y);
    p.pathT = G.time;
  }
}
function pathLenP(path) { let l = 0; for (let i = 1; i < path.length; i++) l += D(path[i - 1], path[i]); return l; }
// 前面这一步要不要踩进燃烧区：不急就在边上等它烧完
// v14.2 要不要踩火只在这里定：血够才踩，踩进去了就走到底（以前"踩"和"躲"各判各的，会在火边来回抖）
function mollyUrgent(p) {
  if (fireGoing(p) || G.time < (p.fireClip || 0)) return true; // v15.1 开打后决定踩过去；v15.2 换下包点时擦过火边
  if (!mollyLate(p)) return false;
  if (p.hp > 40) p.mollyThru = G.time;
  return G.time - (p.mollyThru || -9) < 1.5;
}
function mollyLate(p) {
  if (G.spike.state === 'planted') return p.team !== G.atk && RULES.spikeTime - (G.time - G.spike.plantT) < RULES.defuseTime + 3;
  return p.team === G.atk && RULES.roundTime - G.t < 18;
}
// v18.4 能不能不踩当前路径点、直接去下一个点。火和烟的格子只是寻路时绕着走，不算墙；从外面走进去才不行
function canCut(p, n) {
  if (clearLine(p.x, p.y, n.x, n.y)) return true;
  if (!bodyFits(p, n)) return false;
  const fire = !inMolly(p), smoke = !smokeOK(p) && !enemySmokeAt(p.x, p.y, p.team), d = D(p, n); // 已经在里面的，往外走不用管
  for (let s = 0; s <= d + 0.2; s += 0.2) {
    const k = Math.min(1, s / (d || 1)), x = lerp(p.x, n.x, k), y = lerp(p.y, n.y, k);
    if (fire && inMolly({ x, y, team: p.team }) || smoke && enemySmokeAt(x, y, p.team)) return false;
  }
  return true;
}
function stepMove(p, pos, speed) {
  if (!walkP(pos.x, pos.y)) { const [wx, wy] = nearestWalk(pos.x, pos.y); pos = P(wx + 0.5, wy + 0.5); }
  ensurePath(p, pos);
  if (!p.path || !p.path.length) return false;
  if (!inMolly(p) && !mollyUrgent(p)) {
    const n = p.path[0], dn = Math.max(0.01, D(p, n));
    // 沿路线往前看 0.7 格；下一个路径点很近时接着看再下一个，免得走进火里又退出来，来回折腾
    const m = dn < 0.7 && p.path[1], dm = m ? Math.max(0.01, D(n, m)) : 0, k = m ? Math.min(1, (0.7 - dn) / dm) : 0;
    const ahead = m ? P(lerp(n.x, m.x, k), lerp(n.y, m.y, k)) : P(p.x + (n.x - p.x) * Math.min(1, 0.7 / dn), p.y + (n.y - p.y) * Math.min(1, 0.7 / dn));
    // v13.6 刚从这团火里躲出来：烧完之前边上半格也不再踩，免得一进一退
    const mo = p.mollyOut && p.mollyOut.ms.filter(o => G.mollies.includes(o)).sort((a, b) => D(a, p) - a.r - D(b, p) + b.r)[0];
    if (inMolly({ x: ahead.x, y: ahead.y, team: p.team }) || inMolly({ x: n.x, y: n.y, team: p.team }) && dn < 0.7 || mo && D(ahead, mo) < mo.r + 0.4 && D(ahead, mo) < D(p, mo)) { p.waitSmokeT = G.time; p.intent = '等燃烧烧完'; return true; }
  }
  // 尊重烟：路线要进敌方烟、又没理由穿烟 → 在烟边停下等
  if (!smokeOK(p) && !enemySmokeAt(p.x, p.y, p.team) && !(inMolly(p) && !mollyUrgent(p))) { // v18.5 正从火里往外跑的，不停在火里等烟散
    const n = p.path[0];
    const ahead = P(p.x + (n.x - p.x) * Math.min(1, 0.8 / Math.max(0.01, D(p, n))), p.y + (n.y - p.y) * Math.min(1, 0.8 / Math.max(0.01, D(p, n))));
    if (enemySmokeAt(ahead.x, ahead.y, p.team)) { p.waitSmokeT = G.time; p.intent = '等烟散'; return true; }
  }
  // 和队友挤在同一个路径点上：离它够近、又能直接走到下一个点，就算走过了（不然两人绕着这个点一直打转）
  while (p.path.length > 1 && D(p, p.path[0]) < 0.6 && G.players.some(q => q !== p && q.alive && q.team === p.team && D(q, p) < 0.7) && canCut(p, p.path[1])) p.path.shift();
  let rem = speed * DT;
  while (rem > 0 && p.path.length) {
    const n = p.path[0], d = D(p, n);
    if (d <= rem) { p.x = n.x; p.y = n.y; rem -= d; p.path.shift(); }
    else { p.x += ((n.x - p.x) / d) * rem; p.y += ((n.y - p.y) / d) * rem; rem = 0; }
  }
  return true;
}
// v14.4 掉头计数（只统计，不影响行为）：任务点还没到，走出去 1.5 格以上、5 秒内又回到原处；交火、被闪、换弹、捡枪时的另外算
function countTurn(p, fight) {
  const t = p.task, far = !!(t && t.pos && D(p, t.pos) > 1);
  if (G.phase !== 'live' || p.tbR !== G.round) { p.tbR = G.round; p.tbH = []; p.tbC = 0; return; }
  const H = p.tbH, L = H[H.length - 1];
  if (L && G.time - L.t < 0.2) return;
  const n = { t: G.time, x: p.x, y: p.y, b: fight || G.time < p.blindUntil || p.reloading > 0 || !!(p.intent && p.intent.startsWith('去捡')) };
  H.push(n);
  while (G.time - H[0].t > 5) H.shift();
  if (G.time < p.tbC || p.jig || !far) return;
  for (let i = H.length - 1; i >= 0; i--) {
    if (n.t - H[i].t < 1.5 || D(H[i], p) >= 0.4) continue;
    const W = H.slice(i);
    if (W.some(q => D(q, p) >= 1.5)) { p.tbC = G.time + 5; G.v14[W.some(q => q.b) ? 'tbFight' : 'tbCalm']++; return; }
  }
}
// v18.9 来回抖：1 秒内往反方向走了 4 次（只统计，不影响行为）
function countJit(p) {
  const o = p.jit;
  if (!o || o.r !== G.round) { p.jit = { r: G.round, x: p.x, y: p.y, dx: 0, dy: 0, v: 0, T: [] }; return; }
  const dx = p.x - o.x, dy = p.y - o.y, v = Math.hypot(dx, dy);
  if (v > 0.03 && o.v > 0.03 && dx * o.dx + dy * o.dy < -0.5 * v * o.v) { o.T = o.T.filter(t => G.time - t < 1); o.T.push(G.time); if (o.T.length >= 4) { o.T = []; G.v189.jit++; } }
  o.x = p.x; o.y = p.y; o.dx = dx; o.dy = dy; o.v = v > 0.03 ? v : 0;
}
function pushOutWalls(p) {
  if (p.up || p.climb) return; // v16.1 踩在矮墙上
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
    const s = -D(p, e) + (+id === p.tgtId ? 6 : 0) + (e.tgtId === p.id ? 3 : 0) - Math.max(0, sp.ready - G.time) * 8 - (sp.part === 1 ? 4 : 0); // v18.7 露出头的优先
    if (s > bs) { bs = s; best = e; }
  }
  p.tgtId = best ? best.id : -1;
  return best;
}
function retreatPoint(p, tgt) {
  for (let i = p.trail.length - 1; i >= 0; i--) {
    const q = p.trail[i];
    if (D(q, p) > 0.8 && !bodyOut(tgt, q)) return q;
  }
  const a = ang(tgt, p);
  const q = P(p.x + Math.cos(a) * 3, p.y + Math.sin(a) * 3);
  return walkP(q.x, q.y) ? q : null;
}
function moveSpeed(p, mode) {
  let s = mode === 'walk' ? RULES.walkSpeed : RULES.runSpeed;
  if (G.time < p.dashUntil) s *= UTIL.dash.mult;
  s *= Math.min(G.time < p.slowUntil ? 0.45 : 1, tagMul(p)); // v18.3 挨枪变慢
  if (p.weapon === 'longbow') s *= 0.92;
  if (G.time < p.throwUntil) s *= 0.5;
  return s;
}
// 跑还是静步：靠近已知敌人、敌人可能在的区域、或任务要求安静时静步；纪律差的人偶尔忍不住跑起来
function moveMode(p, t) {
  if (pushing(p)) return 'run'; // v15.1 跟进去补枪，不摸着走
  if (t.mode !== 'walk' && hushOK(p, t)) return 'walk'; // v17.2 不赶时间就别出声
  let quiet;
  if (t.mode === 'walk') quiet = true;
  else if (t.mode === 'run') quiet = false;
  else {
    quiet = nearestContactDist(p, 8) < 17 || (t.quiet && D(p, t.pos) < (t.quietR || 14));
    if (!quiet && G.heat) {
      const z = zoneOf[(p.y | 0) * MW + (p.x | 0)];
      if (z >= 0 && G.heat[p.team][z] >= 0.8) quiet = true;
    }
  }
  if (p.ready && !(p.team !== G.atk && G.spike.state === 'planted') && t.mode !== 'run') return 'walk'; // 备战：不跑动
  if (quiet) {
    // v14 纪律差的人不是随机乱跑，是判断错：旧一点的消息当成人已经走了，离目标还远就以为不用安静
    const slack = 1 - discOf(p) / 100;
    if (t.mode !== 'walk' && nearestContactDist(p, 8 - slack * 10) >= 17 && !(t.quiet && D(p, t.pos) < (t.quietR || 14) * (1 - slack * 0.6))) { p.impatientUntil = G.time + 0.1; return 'run'; }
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
function idleAim(p, moveDir, arrived) {
  if (p.jig && p.jig.st !== 'go') return p.jig.st === 'wait' ? p.jig.s.edge : ang(p, p.jig.s.aim);
  const now = G.time;
  // 对方刚躲回去：准星停在他消失的那条墙边
  if (p.lastEnemy && now - p.lastEnemy.t < (p.warn && p.warn.k === 2 && p.speed < 0.5 ? WARN_T[2] : 2.2)) return losGrid(p.x, p.y, p.lastEnemy.x, p.lastEnemy.y) ? ang(p, p.lastEnemy) : edgeOf(p, p.lastEnemy).a;
  if (now - p.lastHitT < 1.3 && p.lastHitBy >= 0) return ang(p, byId(p.lastHitBy));
  let best = null, bd = 99;
  for (const c of contactsFor(p, 4)) {
    const d = D(p, c);
    if (d < 24 && d < bd && losGrid(p.x, p.y, c.x, c.y)) { bd = d; best = c; }
  }
  if (best) return ang(p, best);
  // 备战：站着的人把准星压到他会出来的口上
  if (p.ready && p.ready.turn && moveDir === null) return ang(p, p.ready);
  // 移动中：已知敌人位置（队友报点/侦察）在前方 → 提前预瞄
  if (moveDir !== null) {
    let kb = null, kd = 22;
    for (const c of contactsFor(p, 4)) {
      const d = D(p, c);
      if (d < kd && Math.abs(adiff(moveDir, ang(p, c))) < 1.3) { kd = d; kb = c; }
    }
    if (kb) return edgeOf(p, kb).a; // 已知位置在墙后：准星放在他会出现的墙边
  }
  if (p.preAimT === now && p.preAimA !== null) return p.preAimA;
  // 轮看：定时在两个入口间切换准星（看错方向时被拉就不是架枪状态）
  if (arrived && p.task && p.task.watch) return ang(p, p.task.watch[Math.floor(G.time / p.task.per) % 2]);
  // 架烟：架点方向上有敌方的烟 → 准星放在烟靠自己这边的边缘（出烟就是脸）
  if (arrived && p.task && p.task.aim) {
    const ta = ang(p, p.task.aim);
    for (const sm of G.smokes) {
      if (!sm.on || sm.team === p.team || D(p, sm) > 18 || D(p, sm) < sm.r + 1) continue;
      if (Math.abs(adiff(ang(p, sm), ta)) > 1 || !losGrid(p.x, p.y, sm.x, sm.y)) continue;
      const a = ang(sm, p);
      return ang(p, P(sm.x + Math.cos(a) * sm.r, sm.y + Math.sin(a) * sm.r));
    }
  }
  // 架枪：保持对准自己的角度
  if (arrived && p.task && p.task.peek && D(p, p.task.pos) < 0.6) return p.task.peek.edge; // 藏在掩体后：准星压在对方会出来的墙边
  if (arrived && p.task && p.task.aim) return ang(p, p.task.aim);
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
    if (bp) return ang(p, bp);
  }
  if (p.task && p.task.aim && (arrived || D(p, p.task.pos) < 5)) return ang(p, p.task.aim);
  if (moveDir !== null) return moveDir;
  if (p.task && p.task.aim) return ang(p, p.task.aim);
  return p.aim;
}

// v14.4 站着时准星不对着墙：正前方 1.6 格内是墙、左右 20° 又没有口子，就压到最近的墙边（最多转 75°）
function offWall(p, a) {
  if (p.up) return a; // v16.1 站在矮墙上是越过箱子看，不算对着墙
  const c = p.owC;
  if (c && Math.abs(c.x - p.x) < 0.05 && Math.abs(c.y - p.y) < 0.05 && Math.abs(adiff(c.a, a)) < 0.01) return c.r;
  let r = a;
  if (rayHit(p.x, p.y, a, 1.6) < 1.55) {
    const open = b => rayHit(p.x, p.y, b, 5) >= 4.9;
    const s = p.task && p.task.peek; // 藏着听的人只往探头那一侧找
    const side = s && D(p, s) < 0.6 ? Math.sign(adiff(a, ang(p, s.to))) : 0;
    for (let k = 0.06; k <= 1.3; k += 0.06) {
      const h = (side >= 0 && open(a + k) ? 1 : 0) - (side <= 0 && open(a - k) ? 1 : 0), both = side === 0 && open(a + k) && open(a - k);
      if (h || both) { if (k > 0.36) { r = a + (h || 1) * k; G.v14.offWall++; } break; }
    }
  }
  p.owC = { x: p.x, y: p.y, a, r };
  return r;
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
// 刚放下的那种枪 15 秒内不再捡回来（没子弹、或差两档以上除外），免得两把枪来回换
const justPut = (p, w, now) => p.putW === w && now - p.putT < 15;
function pickupTick(p, now) {
  if (p.pick) {
    const d = G.drops.find(q => q.id === p.pick.id);
    const inFight = p.lastEnemy && now - p.lastEnemy.t < 0.3;
    if (!d || now > p.pick.until || p.planting || p.defusing || p.saving || ((inFight || p.ready) && !p.dry && !p.pick.quick)) { if (d && d.claim === p.id) d.claim = -1; if (p.ready) p.pickT = now + 3; p.pick = null; p.pickHold = 0; return; }
    if (D(p, d) < 0.6 && (!inFight || p.pick.quick)) {
      p.pickHold += DT;
      if (p.pickHold >= (p.pick.quick ? 0.25 : 0.4)) {
        if (p.reloadUntil) finishReload(p);
        const old = { w: p.weapon, mag: p.mag, ammo: p.ammo };
        if (old.mag + old.ammo > 0) G.drops.push({ id: G.dropSeq++, w: old.w, mag: old.mag, ammo: old.ammo, x: p.x + 0.2, y: p.y + 0.2, from: p.name, claim: -1 });
        G.drops.splice(G.drops.indexOf(d), 1);
        p.putW = old.w; p.putT = now;
        p.weapon = d.w; p.mag = d.mag; p.ammo = d.ammo; p.dry = false; p.pickedW = true; p.reloadUntil = 0;
        if (p.mag <= 0) startReload(p);
        G.v9.pick[p.pick.why]++;
        log(`${p.name} 捡起 ${d.from} 的${WEAPONS[d.w].name}（原来是${WEAPONS[old.w].name}${old.mag + old.ammo > 0 ? '' : '，没子弹了'}）`, 'eco', p.team);
        p.pick = null; p.pickHold = 0;
      }
    } else p.pickHold = 0;
    return;
  }
  // 对枪中要换弹：脚边有带子弹、不比自己差太多的枪，直接捡起来顶上（比换弹快）
  if (p.reloadUntil - now > 0.7 && p.mag <= 2 && p.lastEnemy && now - p.lastEnemy.t < 1.5 && G.drops.length && G.phase === 'live' && !p.planting && !p.defusing && !p.saving) {
    const w = WEAPONS[p.weapon], own = gunValue(p, p.weapon, w.mag, p.ammo);
    let best = null, bd = 1.8;
    for (const d of G.drops) {
      if (d.mag <= 0 || d.from === p.name || (d.claim >= 0 && d.claim !== p.id && byId(d.claim).alive)) continue;
      if (justPut(p, d.w, now)) continue;
      const dd = D(p, d);
      if (dd < bd && gunValue(p, d.w, d.mag, d.ammo) >= own - 1.5) { bd = dd; best = d; }
    }
    if (best) {
      best.claim = p.id; p.pick = { id: best.id, why: 'swap', until: now + 2, quick: true };
      log(`${p.name} 对枪中打空弹匣，不换弹，直接捡脚边 ${best.from} 的${WEAPONS[best.w].name}`, 'eco', p.team);
      return;
    }
  }
  if (now < p.pickT || !G.drops.length || G.phase !== 'live') return;
  p.pickT = now + 0.5;
  if (p.planting || p.defusing || p.saving || p.blastEsc || RULES.roundTime - G.t < 5 && G.spike.state !== 'planted') return;
  const dry = p.mag + p.ammo <= 0 || p.dry;
  if (p.ready && !dry) return; // 备战中不捡枪
  // 经济局拿手枪的人更积极去捡长枪：交火间隙更短、范围更大
  const ecoP = WEAPONS[p.weapon].type === 'pistol';
  if (!dry && p.lastEnemy && now - p.lastEnemy.t < (ecoP ? 0.8 : 1.5)) return;
  if (p.trade && now < p.trade.until) return;
  const own = dry ? -1 : gunValue(p, p.weapon, p.mag, p.ammo);
  const known = contactsFor(p, 3).filter(c => D(c, p) < 30);
  let best = null, bs = -9, why = '';
  for (const d of G.drops) {
    if (d.from === p.name || (d.claim >= 0 && d.claim !== p.id && byId(d.claim).alive)) continue;
    const v = gunValue(p, d.w, d.mag, d.ammo);
    if (v < 0 || v < own + (dry ? 0 : justPut(p, d.w, now) ? 2 : 0.9)) continue;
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
function playerUpdate(p) {
  if (!p.alive) return;
  const now = G.time;
  let w = WEAPONS[p.weapon];
  const ox = p.x, oy = p.y;
  if (now - p.trailT > 0.25) { p.trail.push(P(p.x, p.y)); if (p.trail.length > 16) p.trail.shift(); p.trailT = now; }
  if (p.reloadUntil && now >= p.reloadUntil) finishReload(p);
  readyTick(p);
  if (p.jig && p.jig.st !== 'go' && D(p, p.jig.s) > 1.8) p.jig = null; // 被别的事（躲火、补枪）带走了：这次 peek 作废
  pickupTick(p, now); w = WEAPONS[p.weapon]; /* 可能刚换了枪 */
  const blind = now < p.blindUntil;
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
  const tgt = blind ? null : pickTarget(p);
  if (blind) p.tgtId = -1;
  let creep = 0, wantAim = null, moveTo = null, mode = 'run', moveDir = null, taskMove = false;
  const early = prefireShot(p); // v18.6 预瞄提前抢

  // 炸弹拾取
  if (G.spike.state === 'dropped' && p.team === G.atk && D(p, G.spike) < 0.9) {
    G.spike.state = 'carried'; G.spike.carrier = p.id;
    log(`${p.name} 捡起了炸弹`, 'spike', p.team);
    if (G.phase === 'live') dropPicked(p);
  }

  if (tgt) {
    p.lastEnemy = { x: tgt.x, y: tgt.y, t: now, id: tgt.id };
    if (p.trade && p.trade.act === 'swing') p.swT = now; // 是拉出来补枪的：补到底
    p.trade = null; p.chase = null;
    wantAim = ang(p, tgt);
    const sh = shoulder(p, tgt); // v18.7 只看见肩膀：先不打
    const aimPlan = () => sh || gunPlan(p, tgt), seesMe = !sh || tgt.spot[p.id] && tgt.spot[p.id].vis;
    const dm = seesMe && !p.planting && !p.defusing && !(p.jig && peekHides(p, tgt)) && now - (p.swT || -9) > 1.5 ? duelMove(p, tgt) : null;
    // 下包中看到人：对方没发现我且不近，或者快下完、有队友掩护 → 继续下
    if (p.planting) {
      const keep = fakeOn(G.brains[p.team]) ? '' : keepPlant(p, tgt), kk = G.round + ':' + tgt.id;
      if (keep) { if (p.keepK !== kk) { p.keepK = kk; p.keepW = { r: G.round, w: keep }; G.v15.kpGo[keep] = (G.v15.kpGo[keep] || 0) + 1; if (keep !== '他没发现我') log(`${p.name} 下包时看见 ${tgt.name}，${keep} → 继续下`, 'call', p.team); } }
      else { if (!fakeOn(G.brains[p.team])) { G.v15.kpCut++; p.recut = G.round; p.cutK = { r: G.round, id: tgt.id, x: tgt.x, y: tgt.y, at: P(p.x, p.y), until: 1e9 }; log(`${p.name} 下包时看见 ${tgt.name}，没人帮忙、他能打到我 → 停手先打`, 'call', p.team); } p.planting = false; p.plantProg = 0; p.plCutT = now; gunUp(p); G.rinfo.plantCancel = (G.rinfo.plantCancel || 0) + 1; }
    }
    if (p.defusing && !defuseCommit(p)) stopDefuse(p);
    const nVis = visibleEnemyCount(p);
    let gp = null; // v18 这一下是点射、横移还是压枪
    let bkGo = false, back = false; // v18.3 这一下是在往后退
    // v14.3 换到一半看见人：弹匣里还有子弹就切回来先打，枪要重新端稳
    if (p.reloadUntil && !p.dry && p.mag >= (w.type === 'sniper' ? 1 : 5) && p.reloadUntil - now > 0.4) { p.reloadUntil = 0; p.nextShot = Math.max(p.nextShot, now + 0.25); G.v14.rlStop++; }
    const reloading = p.reloadUntil > 0 || p.dry;
    if (!p.planting && !p.defusing) {
      const pd = (p.dry || (p.pick && p.pick.quick)) && p.pick && G.drops.find(d => d.id === p.pick.id);
      if (pd) {
        moveTo = pd; mode = 'run'; p.intent = p.dry ? `没子弹，去捡${WEAPONS[pd.w].name}` : `打空弹匣，捡${WEAPONS[pd.w].name}顶上`;
      } else if (reloading || (p.hp < 35 && nVis >= 2)) {
        const k = p.bk && p.bk.r === G.round && now - p.bk.t < 0.3 && D(p, p.bk.q) > 0.3 ? p.bk.q : null; // v18.9 退到哪定下来就不再每帧换
        moveTo = k || stallBack(p, tgt) || retreatPoint(p, tgt); mode = 'run';
        if (p.stall) p.stall.mv = -99; // 退出来以后马上另选看不到的位置，不再走回原来的地方
        back = !reloading; p.intent = p.dry ? '没子弹撤退' : reloading ? '换弹撤退' : '残血撤退';
      } else if (stallBack(p, tgt)) {
        moveTo = p.stall.back; mode = 'run'; back = true; p.intent = '别对，退出视线';
      } else if (p.jig && peekHides(p, tgt)) {
        moveTo = peekSeen(p, tgt); mode = 'run'; // 报点然后缩回，不硬对枪
      } else if (now < p.dashUntil && p.task && p.task.entry) {
        moveTo = p.task.pos; mode = 'run';
        p.intent = '疾冲进点';
      } else if (sh && sh.move && backOn(p)) {
        // v18.9 刚决定往后退，只看见他肩膀：先退完，不马上又横出去找头
        if (D(p, p.bk.q) > 0.15) moveTo = p.bk.q;
        mode = 'run'; bkGo = true; p.intent = p.bk.say; G.v189.bk += DT;
      } else if (dm) {
        moveTo = dm; mode = 'run'; p.split = null; back = true;
        p.intent = p.duel.call === 'out' ? `脱离 · ${p.duel.why}` : '打一下就收，回掩体';
      } else {
        // 一打多：能看到我的枪线 ≥ 2 条 → 挪到只剩当前目标能看到我的位置（或先退出所有枪线）
        if (p.split && (now > p.split.until || D(p, p.split.q) < 0.3)) {
          if (!p.split.done) { p.split.done = true; const n = lineEnemies(p).filter(f => losGrid(p.x, p.y, f.x, f.y)).length; if (n <= 1) G.v10.splitOK++; }
          if (now > p.split.until) p.split = null;
        }
        if (!p.split && now > (p.splitT || 0)) {
          p.splitT = now + 0.4;
          const foes = lineEnemies(p);
          // 真被交叉：至少两个敌人正看着我（只是知道位置不算）
          const watching = foes.filter(f => f.id !== undefined && f.spot[p.id] && f.spot[p.id].vis).length;
          if (foes.length >= 2 && watching >= 2) {
            const s = splitSpot(p, tgt, foes);
            if (s) {
              // 执行偏差：急停差的人走位不精确，可能仍被两条枪线看到
              const dev = 0.6 * (1 - p.st.stop / 100), a = rr(0, Math.PI * 2);
              let q = P(s.q.x + Math.cos(a) * dev * rng(), s.q.y + Math.sin(a) * dev * rng());
              if (!walkP(q.x, q.y) || !clearLine(p.x, p.y, q.x, q.y)) q = s.q;
              p.split = { q, until: now + 0.25 + D(p, q) / RULES.runSpeed * 1.3, done: false, out: s.n === 0 }; p.pp = null; // 被两个人看着：不一起拉了，先躲开一个
              G.v10.split++;
            }
          }
        }
        if (p.split && !p.split.done) { moveTo = p.split.q; mode = 'run'; p.intent = p.split.out ? '退出枪线，准备单拉' : `拆枪线 · 单打 ${tgt.name}`; }
        else if (pfPull(p)) { moveTo = p.pf.at; mode = 'run'; p.swingT = now; gp = { wait: true }; p.intent = `提前抢 ${tgt.name}`; } // v18.6
        else if (sh && pairPull(p, tgt)) { moveTo = pairPull(p, tgt); mode = 'run'; p.swingT = now; gp = { wait: true }; p.intent = `一起拉，找 ${tgt.name}`; } // v18.10
        else { gp = aimPlan(); if (gp.move) { moveTo = gp.move; mode = gp.walk ? 'walk' : 'run'; creep = gp.creep || 0; } p.intent = `${gp.say} ${tgt.name}`; }
      }
    }
    if (moveTo && !bkGo && (back || reloading && !p.pick || p.split && !p.split.done && moveTo === p.split.q)) p.bk = { q: P(moveTo.x, moveTo.y), t: now, r: G.round, rl: reloading, say: p.intent }; // v18.9
    if (back && moveTo && standFight(p, tgt, moveTo)) { gp = aimPlan(); moveTo = gp.move || null; p.intent = `退不掉，急停还手 ${tgt.name}`; }
    const sp = p.spot[tgt.id];
    // v15.7 正在下包、拆包：两只手都占着，想开枪先停手
    if (!p.planting && !p.defusing && !reloading && now >= sp.ready && now >= p.nextShot && now >= p.throwUntil && p.mag > 0 &&
      Math.abs(adiff(p.aim, wantAim)) < 0.16 && !(moveTo && w.type === 'sniper')) {
      if (!early && !sh && now >= p.nextShot && (!gp || !gp.wait) && (moveTo && D(p, moveTo) > 0.15 || p.speed > 0.6 ? runGun(p, tgt) : true)) { fire(p, tgt); gunShot(p); if (cutShot(p, tgt)) { if (!p.sh.open) { p.sh.open = true; G.v188.open++; } if (!tgt.alive) G.v188.kill++; } } // v18.3 停稳了才打
    }
  } else {
    // ---- 非交火 ----
    const molly = inMolly(p);
    if (p.defusing && molly && !defuseCommit(p)) stopDefuse(p);
    if (!p.planting && !p.defusing) {
      if (molly && !mollyUrgent(p)) { // 时间来不及了：血够就直接踩过去
        moveTo = escapeFire(p, molly); mode = 'run'; p.intent = '躲避燃烧';
      } else if (blind) {
        p.intent = '被闪，往掩体挪';
        const c = p.blindCover;
        if (c && D(c, p) > 0.3) {
          // 被白得越厉害，方向越偏
          const white = clamp((p.blindUntil - now) / Math.max(0.3, p.blindDur || 1), 0, 1);
          if (now > (p.blindJitT || 0)) { p.blindJit = rr(-1, 1) * white * 1.22; p.blindJitT = now + 0.4; }
          // v18.9 认准一个方向走一小段，走到了再重新认；以前每帧换一个落点，会一进一退
          if (!p.blindQ || p.blindQ.jt !== p.blindJitT || D(p, p.blindQ.q) < 0.15) {
            const a = ang(p, c) + p.blindJit, st = Math.min(1, D(p, c)), q = P(p.x + Math.cos(a) * st, p.y + Math.sin(a) * st);
            p.blindQ = { jt: p.blindJitT, q: walkP(q.x, q.y) && clearLine(p.x, p.y, q.x, q.y) ? q : c };
          }
          moveTo = p.blindQ.q; mode = 'run';
        }
        // 准星对着闪光来的方向，复明时就是架枪状态
        if (p.blindFrom) wantAim = ang(p, p.blindFrom);
      } else if (p.dfDodge && now < p.dfDodge.until && G.spike.state === 'planted') {
        // v15.7 拆包时烟里挨打：先躲开那条枪线
        if (D(p, p.dfDodge.q) > 0.3) { moveTo = p.dfDodge.q; mode = 'run'; }
        p.intent = '拆包挨打，先挪开';
      } else if (p.bf && now < p.bf.until && !(p.bf.bomb && dfKnow(p) == null)) {
        // 听声打烟：对着烟里脚步的位置扫一小串
        wantAim = ang(p, p.bf.c); p.intent = p.bf.bomb ? '对着烟里的包打' : '对烟里的脚步开枪';
        if (now >= (p.nextShot || 0) && (!p.bf.bomb || Math.abs(adiff(p.aim, wantAim)) < 0.16) && p.mag > 0 && !p.reloadUntil) fireBlind(p, p.bf.c);
      } else {
        // 听到烟里有跑步声：架着的人可能直接打提前枪
        if (p.speed < 0.5 && p.mag > 3 && !p.reloadUntil && p.ammo >= w.mag) {
          // v12.3 只打快要从烟里出来、离我近的脚步：远处烟里的声音打了也打不中，只会暴露位置
          const c = contactsFor(p, 0.7).find(c => c.src === 'heard' && c.run && c.t !== p.bfT && D(p, c) < 10 && losGrid(p.x, p.y, c.x, c.y) && smokeBlocks(p.x, p.y, c.x, c.y)
            && G.smokes.some(s => s.on && D(s, c) < s.r + 0.5 && D(s, c) > s.r * 0.35 && D(c, p) < D(s, p)));
          if (c) {
            p.bfT = c.t;
            if (rng() < 0.1 + p.st.aggr / 100 * 0.3) { G.v12.bfN = (G.v12.bfN || 0) + 1; p.bf = { c: P(c.x, c.y), id: c.id, until: now + rr(0.5, 0.9) }; p.stats.bf = (p.stats.bf || 0) + 1; log(`${p.name} 听到烟里有脚步，直接对着烟开枪`, 'call', p.team); }
          }
        }
        // 缩回掩体：顺手换弹、用道具断后
        if (p.tuck && now < p.tuck.until) {
          tuckUtil(p);
          if (!p.reloadUntil && p.ammo > 0 && p.mag < w.mag * 0.6 && D(p, p.tuck.q) < 0.4 && now >= p.throwUntil) p.reloadUntil = now + w.reload;
        } else p.tuck = null;
        // 空闲时换弹
        if (!p.reloadUntil && !(p.lurk && p.mag > 0) && p.ammo > 0 && p.mag < w.mag * 0.45 && (!p.lastEnemy || now - p.lastEnemy.t > 1.2) && !(p.ready && p.mag > 0) && !(p.mag >= 5 && contactsFor(p, 3).some(c => D(c, p) < 12))) p.reloadUntil = now + w.reload;
        // 投掷道具
        for (let i = 0; i < p.utilReq.length; i++) {
          const u = p.utilReq[i];
          if (now < u.time) continue;
          if (now > u.time + 8 || !p.util[u.type]) { p.utilReq.splice(i--, 1); continue; }
          const bad = utilClash(p, u);
          if (bad) { if (u.w0 === undefined) u.w0 = now; if (now - u.w0 > bad) { G.v14.utilDrop++; p.utilReq.splice(i--, 1); } else u.time = now + 0.2; continue; }
          if (u.type === 'flash' && u.w0 !== undefined && !flashFoes(p, u.at).length) { G.v14.utilDrop++; p.utilReq.splice(i--, 1); continue; } // 前一颗闪完了、又不知道那边还有谁：留着
          if (u.type === 'flash' && !u.aimed) { u.aimed = true; u.at = aimFlash(p, u.at); }
          if (!readyThrow(p, u)) continue; // 备战：手里拿着枪
          if (u.type === 'dash' || D(p, u.at) < 34) {
            if (u.type !== 'dash') { p.aim = ang(p, u.at); }
            if (throwUtil(p, u.type, u.at || p)) {
              if (u.type !== 'dash' && u.type !== 'wire') voiceUtil(p, u.type, u.at);
              if (u.type !== 'dash' && u.type !== 'wire') log(`${p.name} 投掷${UTIL[u.type].name} → ${zoneName(u.at.x, u.at.y)}`, 'util', p.team);
            }
            p.utilReq.splice(i--, 1);
            break;
          }
        }
        // 补枪 / 追击
        const tr = p.trade && now < p.trade.until && byId(p.trade.id).alive && !p.saving ? p.trade : null;
        if (!tr) shotBlind(p); // v18.6 被看不见的人打中肩膀
        let holdStill = false, pm = null;
        if (tr && tr.act === 'swing') {
          if (!tr.pf) tradeGo(p, tr); // v18.10
          if (tr.at && !p.pf) tr.at = null;
          if (tr.sw === undefined) { tr.sw = wideSwing(p, tr); if (tr.sw) G.v10.swing++; }
          if (tr.sw && D(p, tr.sw) < 0.3) tr.sw = null;
          moveTo = tr.at ? D(p, tr.at) > 0.03 ? tr.at : null : tr.sw || tr; mode = 'run'; if (tr.at) p.swingT = now;
          wantAim = tr.at ? p.pf.a : ang(p, tr);
          p.intent = tr.sw ? `大拉补枪 → ${byId(tr.id).name}` : `补枪 → ${byId(tr.id).name}`;
        } else if (tr && tr.act === 'fall' && tr.back) {
          moveTo = tr.back; mode = 'run'; wantAim = ang(p, tr); p.intent = '后撤避开交叉火力';
          if (D(p, tr.back) < 0.5) tr.act = 'hold';
        } else if (!tr && (pm = pairMove(p))) { // v18.10 和队友一起拉
          moveTo = pm.move; mode = 'run'; wantAim = pm.aim; p.intent = pm.say;
        } else if (p.tuck && !tr && !p.jig) {
          // 躲在掩体后面，准星压在他会追过来的口上，不原地再拉出去
          if (D(p, p.tuck.q) > (now - (p.nudgeT || -9) < 0.6 ? AT_NUDGE : 0.15)) { // v18.9 被队友拨开一点的，等他过去再回
            moveTo = p.tuck.q; mode = 'run'; }
          wantAim = ang(p, p.tuck.e); p.chase = null; p.intent = '收回掩体，不原地再拉';
        } else if (!tr && !p.jig && backOn(p)) {
          if (D(p, p.bk.q) > (now - (p.nudgeT || -9) < 0.6 ? AT_NUDGE : 0.15)) { moveTo = p.bk.q; mode = 'run'; }
          p.chase = null; p.intent = p.bk.say; G.v189.bk += DT;
        } else if (p.chase && now < p.chase.until && !p.saving && !(p.waitGrp > now)) {
          moveTo = p.chase; mode = 'walk'; wantAim = ang(p, p.chase); p.intent = `追击 · ${p.chaseWhy}`;
          if (D(p, p.chase) < 1) p.chase = null;
        } else {
          if (tr && tr.act !== 'swing') {
            // 架住击杀者的出口：能看到就原地站定（成为架枪方），否则边走边瞄
            wantAim = ang(p, tr);
            holdStill = losGrid(p.x, p.y, tr.x, tr.y);
            // v14.4 要捡包、下包、拆包的人最多架一秒，之后边走边瞄
            if (holdStill && p.task && ['plant', 'pickup', 'defuse'].includes(p.task.kind)) { if (tr.hs === undefined) tr.hs = now; holdStill = now - tr.hs < 1; }
            p.intent = `架住 ${byId(tr.id).name} 的出口`;
          } else p.trade = null;
          if (p.lastEnemy && now - p.lastEnemy.t < 0.5 && !p.chase && !lurkStill(p) && !stalled(p) && !p.blastEsc && !(p.waitGrp > now) && (p.team === G.atk || G.spike.state === 'planted')) {
            const why = chaseWhy(p);
            if (why) G.v14.chase++, p.chaseWhy = why;
            if (why) p.chase = { x: p.lastEnemy.x, y: p.lastEnemy.y, until: now + 2.5 };
          }
          const t = curTask(p);
          if (!p.jig && t && !t.perch && (t.peek || p.team !== G.atk)) peekStart(p, t);
          if (p.jig) { const m = peekStep(p); if (m) { moveTo = m.pos; mode = m.mode; } }
          if (curTask(p) && !p.jig) {
            const t = curTask(p);
            const d = D(p, t.pos);
            if (p.cutK && p.cutK.until === 1e9) { p.cutK.until = now + CUT_HOLD; if (cutHold(p)) G.v15.cutH++; } // 看不见他了才开始算
            if (t.kind === 'plant' && cutHold(p)) {
              wantAim = ang(p, p.cutK); p.intent = `停手，架住 ${zoneName(p.cutK.x, p.cutK.y)}`;
            } else if (t.kind === 'plant' && d < 0.5 && isPlantable(p.x, p.y) && G.spike.carrier === p.id && !(now - (p.plCutT || -9) < 0.3) && plantGate(p) && fakeGate(p) && coverGate(G.brains[p.team], p)) {
              p.planting = true; p.plantProg = 0; p.intent = '下包中'; if (alive(p.team).length > 1 && !fakeOn(G.brains[p.team])) sayOnce(p.team, p, '我下包，看着我', 'spike', 'plant', 8);
              p.tapT = -9;
            } else if (t.kind === 'defuse' && D(p, G.spike) < 0.9 && G.spike.state === 'planted') {
              if (!G.spike.defuser || !byId(G.spike.defuser).alive) startDefuse(p);
            } else if (t.num && p.waitGrp > now) {
              p.intent = '等队友跟上，一起抓落单';
            } else if (t.perch && (p.up === t.perch || p.climb)) {
              p.intent = p.up ? `踩着矮墙 · 隔着箱子架 ${zoneName(t.aim.x, t.aim.y)}` : '上矮墙'; // v16.1
            } else if (!atSpot(p, t, d) && !holdStill && readyStop(p)) {
              p.intent = `备战 · 等 ${zoneName(p.ready.x, p.ready.y)} 的人出来`;
            } else if (!atSpot(p, t, d) && !holdStill) {
              moveTo = t.pos;
              mode = moveMode(p, t);
              p.intent = (mode === 'walk' ? '静步 · ' : '') + (t.label || '移动');
              taskMove = true;
            } else if (!holdStill) {
              p.intent = p.ready && p.ready.turn ? `备战 · 盯 ${zoneName(p.ready.x, p.ready.y)}` : t.label || '架枪';
            }
          }
        }
      }
    }
  }

  // 捡枪：不在交火、没被闪、不在燃烧里时，去锁定的那把枪
  if (p.pick && !tgt && !blind && !p.planting && !p.defusing && !(inMolly(p) && !mollyUrgent(p))) { // v18.9 赶时间踩着火走的，捡枪也照样去捡，不在火边来回改主意
    const d = G.drops.find(q => q.id === p.pick.id);
    if (d) { moveTo = D(p, d) > 0.3 ? d : null; mode = 'run'; wantAim = wantAim === null && p.task && p.task.aim ? ang(p, p.task.aim) : wantAim; p.intent = `去捡${WEAPONS[d.w].name}`; }
  }
  if (p.planting && inMolly(p)) { p.planting = false; p.plantProg = 0; gunUp(p); }
  if (p.planting) {
    p.intent = fakeOn(G.brains[p.team]) ? '假埋中' : '下包中';
    p.plantProg += DT;
    tapSound(p); // v15.3 埋包期间一直有声音，真假一样
    { const f = G.brains[p.team].fake; if (f && f.st === 'go' && wantAim === null) wantAim = ang(p, f.ex); } // 假埋时枪口就朝着他会出来的地方
    if (fakeStop(p)) {}
    else if (p.plantProg >= RULES.plantTime) plantSpike(p);
  } else if (p.defusing) {
    p.intent = '拆包中';
    G.spike.defProg += DT;
    if (G.spike.defProg >= RULES.defuseTime) { defuseSpike(p); return; }
  }
  // ---- 准星摆放：按搜点顺序预瞄（平滑 / 分段） ----
  if (taskMove && G.phase === 'live' && wantAim === null && alive(1 - p.team).length) {
    if (p.path === null || !p.path) ensurePath(p, moveTo);
    const pa = preAim(p, curTask(p)), fa = following(p) ? followAim(p) : null;
    if (fa !== null) { p.preAimA = fa; p.preAimT = now; }
    else if (pa) {
      p.preAimA = pa.aim; p.preAimT = now;
      if (pa.stop) moveTo = null;
      else if (pa.swing) { mode = 'run'; p.swingT = now; } // v18.6 分段横拉：一步全速，不算脚步声
      else if (pa.walk) mode = 'walk';
      if (pa.label) p.intent = pa.label;
    }
  }
  // ---- 移动 ----
  let moved = false;
  if (perchStep(p, moveTo, !!tgt || blind)) moveTo = null; // v16.1 上下矮墙
  // 闪光刚结束：先在掩体边稳住 0.8 秒，再按原任务走
  if (moveTo && !tgt && !blind && now < (p.postBlindUntil || 0) && !inMolly(p) && p.blindCover) { moveTo = null; if (p.task && p.task.aim) wantAim = wantAim === null ? ang(p, p.task.aim) : wantAim; }
  if (moveTo && !p.planting && !p.defusing) {
    if (p.path && p.path.length) moveDir = ang(p, p.path[0]);
    moveTo = offLow(moveTo);
    moved = stepMove(p, moveTo, creep ? Math.min(creep, moveSpeed(p, mode)) : moveSpeed(p, mode)); // creep：v18.8 慢慢切
    if (p.path && p.path.length) moveDir = ang(p, p.path[0]);
  }
  if (moved) pushOutWalls(p);
  const dist = Math.hypot(p.x - ox, p.y - oy);
  p.speed = dist / DT;
  p.stillT = p.speed < 0.1 ? p.stillT + DT : 0;
  if (p.stillT > 1 && !tgt && !p.planting && !p.defusing && G.phase === 'live' && ((G.t * 30) | 0) % 15 === 0) {
    G.v7.covN++; if (coverScore(p.x | 0, p.y | 0) >= 1) G.v7.covY++;
  }
  // 脚步声：跑动有声，静步无声
  if (p.speed > RULES.walkSpeed + 0.3 && !p.jig && !strafing(p) && now - (p.swingT || -9) > 0.1) { // 掩体边横移一两步不算脚步声
    p.stepT += DT;
    if (p.stepT > 0.33) {
      p.stepT = 0; p.ringN = (p.ringN || 0) + 1;
      const heard = noise(p, RULES.stepRadius, 'heard', p.ringN % 2 === 0);
      if (heard && now < p.impatientUntil) p.stats.loud++;
      if (heard && G.phase === 'live' && G.spike.state !== 'planted' && G.brains[G.atk].phase !== 'exec' && !G.players.some(q => now - q.lastShotT < 4)) G.v172.loud[p.team === G.atk ? 0 : 1]++; // 没交火时被听到的脚步
    }
  }
  // 卡住检测
  if (moveTo && D(p, moveTo) > 1) {
    // v13.6 三秒里一直没离开过 0.6 格才算卡住；走出去又回到原处的是掉头，另外计数
    p.stuckT += DT; p.stuckR = Math.max(p.stuckR || 0, D(p, p.lastPos));
    if (p.stuckT > 3) {
      if (p.stuckR >= 0.6 && D(p, p.lastPos) < 0.3) G.turnBack++;
      if (p.stuckR < 0.6 && G.time - (p.waitSmokeT || -9) > 1) {
        G.stuck++; p.pathT = -9; p.path = null;
        // 和队友正面顶住：往侧面让半格（两人往相反方向让）
        const mate = G.players.find(q => q !== p && q.alive && q.team === p.team && D(q, p) < 0.7);
        if (mate) {
          const a = ang(mate, p) + (p.id < mate.id ? 1.2 : -1.2), q = P(p.x + Math.cos(a) * 0.5, p.y + Math.sin(a) * 0.5);
          if (walkP(q.x, q.y)) { p.x = q.x; p.y = q.y; pushOutWalls(p); }
        }
      }
      p.stuckT = 0; p.stuckR = 0; p.lastPos = P(p.x, p.y);
    }
  } else { p.stuckT = 0; p.stuckR = 0; p.lastPos = P(p.x, p.y); }
  countTurn(p, !!tgt);

  // ---- 转向 ----
  if (wantAim === null) { wantAim = idleAim(p, moved ? moveDir : null, !moveTo); if (!moved) wantAim = offWall(p, wantAim); }
  const rate = tgt ? 11 + 9 * (p.st.aimD / 100) : 5.5;
  p.aim += clamp(adiff(p.aim, wantAim), -rate * DT, rate * DT);
}

function defuseCommit(p) {
  const left = RULES.spikeTime - (G.time - G.spike.plantT);
  const need = RULES.defuseTime - G.spike.defProg;
  return G.spike.defProg >= 5.8 || left < need + 1.5;
}
function startDefuse(p) {
  p.defusing = true; G.spike.defuser = p.id; G.spike.dfK = (G.spike.dfK || 0) + 1;
  noise(p, DEFUSE_R, 'heard'); defuseEar();
  if (alive(p.team).length > 1) sayOnce(p.team, p, '在拆！', 'spike', 'defuse', 8);
  log(`${p.name} 开始拆包`, 'spike', p.team);
}
// v15.7 手从包上拿开：重新端枪要 0.3 秒，这段时间不能开枪
const GUN_UP = 0.3;
function gunUp(p) { p.nextShot = Math.max(p.nextShot || 0, G.time + GUN_UP); }
function stopDefuse(p) {
  defuseHalfHeard(); p.defusing = false; gunUp(p);
  if (G.spike.defuser === p.id) G.spike.defuser = null;
  G.spike.defProg = G.spike.defProg >= RULES.defuseHalf ? RULES.defuseHalf : 0;
}
function plantSpike(p) {
  p.planting = false; gunUp(p);
  if (p.keepW && p.keepW.r === G.round) G.v15.kpOK++;
  if (p.pkIn === G.round) G.v15.pkPl++;
  const site = isPlantable(p.x, p.y) === 1 ? 'A' : 'B';
  Object.assign(G.spike, { state: 'planted', carrier: -1, x: p.x, y: p.y, site, plantT: G.time, defProg: 0, defuser: null });
  p.stats.plants++;
  G.planted = true;
  { const f = G.brains[p.team].fake; if (f && f.none) G.v15.fkPl++; }
  if (p.recut === G.round) G.v15.kpRe++;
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
