// ======================= 个人 AI =======================
// task: { kind:'go'|'plant'|'defuse'|'pickup', pos, aim, mode:'run'|'walk'|'auto', label, entry }
// 非交火的站位任务：到了要站着等的点，挪到附近的掩体边（看住任务的瞄准方向，以及 watch 里的其他入口）
function setTask(p, t) {
  if (p.blastEsc && !(t && t.blast)) return; // 正在撤出爆炸范围
  if (p.saving && !(t && t.save)) return; // 决定保枪的人不再接别的任务
  if (p.hunting && !(t && t.hunt)) return; // 去搜保枪人员的人同理
  if (t && t.kind === 'go' && t.pos && !t.noCover && !p.saving) {
    const watch = [t.aim, ...(t.watch || [])].filter(Boolean);
    const q = coverSpot(t.pos, watch, p.team);
    if (q !== t.pos) { t.pos = q; t.covered = true; }
  }
  if (t && t.kind === 'go') {
    if (t.hold === undefined && t.ent) t.hold = true; // 守某个入口的任务都算架枪
    if (t.hold) { t.hk = t.hk || (OFF_TILES.has((t.pos.y | 0) * MW + (t.pos.x | 0)) ? 'off' : 'pre'); G.v12.hold[t.hk]++; }
  }
  p.task = t; p.jig = null;
}
// v13.5 指挥点名的任务：全队同时听到，本人处理完（startAt）才动身，之前继续做手上的事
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
function ensurePath(p, pos) {
  if (!p.pathGoal || D(p.pathGoal, pos) > 0.6 || G.time - p.pathT > 5 || !p.path) {
    const expW = p.team !== G.atk && G.spike.state !== 'planted' ? 2.5 : 0;
    const same = p.path && p.path.length && p.pathGoal && D(p.pathGoal, pos) <= 0.6 ? p.path : null; // 目标没变，只是定时重算
    NAV_TEAM = smokeOK(p) ? -1 : p.team;
    p.path = findPath(p, pos, expW);
    // 绕开烟要绕远路（跨半张图）就不绕：走原路，到烟边等烟散或等队友突烟
    if (NAV_TEAM >= 0 && p.path && G.smokes.some(sm => sm.on && sm.team !== p.team)) {
      NAV_TEAM = -1;
      const direct = findPath(p, pos, expW);
      // 绕路多花的时间比等烟散还长，也不绕（不然绕到一半烟散了又掉头）
      const sm = direct && direct.map(q => enemySmokeAt(q.x, q.y, p.team)).find(Boolean);
      if (sm) { const more = pathLenP(p.path) - pathLenP(direct); if (more > 10 || more / RULES.runSpeed > sm.t1 - G.time) p.path = direct; }
      NAV_TEAM = p.team;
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
  return p.team === G.atk && RULES.roundTime - G.t < 18;
}
function stepMove(p, pos, speed) {
  if (!walkP(pos.x, pos.y)) { const [wx, wy] = nearestWalk(pos.x, pos.y); pos = P(wx + 0.5, wy + 0.5); }
  ensurePath(p, pos);
  if (!p.path || !p.path.length) return false;
  if (!inEnemyMolly(p) && !mollyUrgent(p)) {
    const n = p.path[0], dn = Math.max(0.01, D(p, n));
    // 沿路线往前看 0.7 格；下一个路径点很近时接着看再下一个，免得走进火里又退出来，来回折腾
    const m = dn < 0.7 && p.path[1], dm = m ? Math.max(0.01, D(n, m)) : 0, k = m ? Math.min(1, (0.7 - dn) / dm) : 0;
    const ahead = m ? P(lerp(n.x, m.x, k), lerp(n.y, m.y, k)) : P(p.x + (n.x - p.x) * Math.min(1, 0.7 / dn), p.y + (n.y - p.y) * Math.min(1, 0.7 / dn));
    // v13.6 刚从这团火里躲出来：烧完之前边上半格也不再踩，免得一进一退
    const mo = p.mollyOut && G.mollies.includes(p.mollyOut.m) ? p.mollyOut.m : null;
    if (inEnemyMolly({ x: ahead.x, y: ahead.y, team: p.team }) || inEnemyMolly({ x: n.x, y: n.y, team: p.team }) && dn < 0.7 || mo && D(ahead, mo) < mo.r + 0.4 && D(ahead, mo) < D(p, mo)) { p.waitSmokeT = G.time; p.intent = '等燃烧烧完'; return true; }
  }
  // 尊重烟：路线要进敌方烟、又没理由穿烟 → 在烟边停下等
  if (!smokeOK(p) && !enemySmokeAt(p.x, p.y, p.team)) {
    const n = p.path[0];
    const ahead = P(p.x + (n.x - p.x) * Math.min(1, 0.8 / Math.max(0.01, D(p, n))), p.y + (n.y - p.y) * Math.min(1, 0.8 / Math.max(0.01, D(p, n))));
    if (enemySmokeAt(ahead.x, ahead.y, p.team)) { p.waitSmokeT = G.time; p.intent = '等烟散'; return true; }
  }
  // 和队友挤在同一个路径点上：离它够近、又能直接走到下一个点，就算走过了（不然两人绕着这个点一直打转）
  while (p.path.length > 1 && D(p, p.path[0]) < 0.6 && G.players.some(q => q !== p && q.alive && q.team === p.team && D(q, p) < 0.7) && clearLine(p.x, p.y, p.path[1].x, p.path[1].y)) p.path.shift();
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
    const s = -D(p, e) + (+id === p.tgtId ? 6 : 0) + (e.tgtId === p.id ? 3 : 0) - Math.max(0, sp.ready - G.time) * 8;
    if (s > bs) { bs = s; best = e; }
  }
  p.tgtId = best ? best.id : -1;
  return best;
}
function retreatPoint(p, tgt) {
  for (let i = p.trail.length - 1; i >= 0; i--) {
    const q = p.trail[i];
    if (D(q, p) > 0.8 && !losGrid(q.x, q.y, tgt.x, tgt.y)) return q;
  }
  const a = ang(tgt, p);
  const q = P(p.x + Math.cos(a) * 3, p.y + Math.sin(a) * 3);
  return walkP(q.x, q.y) ? q : null;
}
function moveSpeed(p, mode) {
  let s = mode === 'walk' ? RULES.walkSpeed : RULES.runSpeed;
  if (G.time < p.dashUntil) s *= UTIL.dash.mult;
  if (G.time < p.slowUntil) s *= 0.45;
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
    quiet = nearestContactDist(p, 8) < 17 || (t.quiet && D(p, t.pos) < (t.quietR || 14));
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
function idleAim(p, moveDir, arrived) {
  if (p.jig && p.jig.aim && (!p.jig.out || D(p, p.jig.to) < 3)) return ang(p, p.jig.aim);
  const now = G.time;
  // 对方刚躲回去：准星停在他消失的那条墙边
  if (p.lastEnemy && now - p.lastEnemy.t < 2.2) return losGrid(p.x, p.y, p.lastEnemy.x, p.lastEnemy.y) ? ang(p, p.lastEnemy) : edgeOf(p, p.lastEnemy).a;
  if (now - p.lastHitT < 1.3 && p.lastHitBy >= 0) return ang(p, byId(p.lastHitBy));
  let best = null, bd = 99;
  for (const c of contactsFor(p, 4)) {
    const d = D(p, c);
    if (d < 24 && d < bd && losGrid(p.x, p.y, c.x, c.y)) { bd = d; best = c; }
  }
  if (best) return ang(p, best);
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
    if (!d || now > p.pick.until || p.planting || p.defusing || p.saving || (inFight && !p.dry && !p.pick.quick)) { if (d && d.claim === p.id) d.claim = -1; p.pick = null; p.pickHold = 0; return; }
    if (D(p, d) < 0.6 && (!inFight || p.pick.quick)) {
      p.pickHold += DT;
      if (p.pickHold >= (p.pick.quick ? 0.25 : 0.4)) {
        if (p.reloadUntil) finishReload(p);
        const old = { w: p.weapon, mag: p.mag, ammo: p.ammo };
        if (old.mag + old.ammo > 0) G.drops.push({ id: G.dropSeq++, w: old.w, mag: old.mag, ammo: old.ammo, x: p.x + 0.2, y: p.y + 0.2, from: p.name, claim: -1 });
        G.drops.splice(G.drops.indexOf(d), 1);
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
  if (p.reloadUntil - now > 0.7 && G.drops.length && G.phase === 'live' && !p.planting && !p.defusing && !p.saving) {
    const w = WEAPONS[p.weapon], own = gunValue(p, p.weapon, w.mag, p.ammo);
    let best = null, bd = 1.8;
    for (const d of G.drops) {
      if (d.mag <= 0 || d.from === p.name || (d.claim >= 0 && d.claim !== p.id && byId(d.claim).alive)) continue;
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
    if (v < 0 || v < own + (dry ? 0 : 0.9)) continue;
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
function navGoal(pos) {
  if (walkP(pos.x, pos.y)) return pos;
  const [x, y] = nearestWalk(pos.x, pos.y);
  return P(x + 0.5, y + 0.5);
}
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
function playerUpdate(p) {
  if (!p.alive) return;
  const now = G.time;
  const w = WEAPONS[p.weapon];
  const ox = p.x, oy = p.y;
  if (now - p.trailT > 0.25) { p.trail.push(P(p.x, p.y)); if (p.trail.length > 16) p.trail.shift(); p.trailT = now; }
  if (p.reloadUntil && now >= p.reloadUntil) finishReload(p);
  pickupTick(p, now);
  if (G.projs.length || p.dodge) watchFlash(p, now);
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
  const tgt = blind || p.dodge ? null : pickTarget(p);
  if (blind) p.tgtId = -1;
  let wantAim = null, moveTo = null, mode = 'run', moveDir = null, taskMove = false;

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
      const spotted = tgt.spot[p.id] && tgt.spot[p.id].vis;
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
      } else if (reloading || (p.hp < 35 && nVis >= 2)) {
        moveTo = stallBack(p, tgt) || retreatPoint(p, tgt); mode = 'run';
        if (p.stall) p.stall.mv = -99; // 退出来以后马上另选看不到的位置，不再走回原来的地方
        p.intent = p.dry ? '没子弹撤退' : reloading ? '换弹撤退' : '残血撤退';
      } else if (stallBack(p, tgt)) {
        moveTo = p.stall.back; mode = 'run'; p.intent = '别对，退出视线';
      } else if (p.jig && D(p, tgt) > 5) {
        // 小拉看到人：报点然后收回，不硬对枪
        if (!p.jig.seen) { p.jig.seen = true; if (!p.jig.info) { p.jig.info = true; G.rinfo.jigInfo++; } p.jig.peekUntil = 0; log(`${p.name} 小拉看到 ${tgt.name}（${zoneName(tgt.x, tgt.y)}）`, 'call', p.team); }
        p.jig.out = false; moveTo = p.jig.pre || p.jig.back; mode = 'run';
        if (p.jig.pre && D(p, p.jig.pre) < 0.3) p.jig.home = true;
        p.intent = '小拉看到人，收回';
      } else if (now < p.dashUntil && p.task && p.task.entry) {
        moveTo = p.task.pos; mode = 'run';
        p.intent = '疾冲进点';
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
              p.split = { q, until: now + 0.25 + D(p, q) / RULES.runSpeed * 1.3, done: false, out: s.n === 0 };
              G.v10.split++;
            }
          }
        }
        if (p.split && !p.split.done) { moveTo = p.split.q; mode = 'run'; p.intent = p.split.out ? '退出枪线，准备单拉' : `拆枪线 · 单打 ${tgt.name}`; }
        else p.intent = `交火 ${tgt.name}`;
      }
    }
    const sp = p.spot[tgt.id];
    if (!reloading && now >= sp.ready && now >= p.nextShot && now >= p.throwUntil && p.mag > 0 &&
      Math.abs(adiff(p.aim, wantAim)) < 0.16 && !(moveTo && w.type === 'sniper')) {
      const d = D(p, tgt);
      const burstPause = (w.type === 'rifle' && d > 16 && p.spray >= 3 && now - p.lastShotT < 0.32) ||
        (w.type === 'smg' && d > 12 && p.spray >= 5 && now - p.lastShotT < 0.3);
      if (!burstPause) fire(p, tgt);
    }
  } else {
    // ---- 非交火 ----
    const molly = inEnemyMolly(p);
    if (p.defusing && molly && !defuseCommit(p)) stopDefuse(p);
    if (!p.planting && !p.defusing) {
      if (molly && !(mollyUrgent(p) && p.hp > 40)) { // 时间来不及了：血够就直接踩过去
        const a = ang(molly, p);
        let q = P(molly.x + Math.cos(a) * (molly.r + 1.2), molly.y + Math.sin(a) * (molly.r + 1.2));
        if (!walkP(q.x, q.y)) q = p.trail.length ? p.trail[0] : q;
        // 选好往哪边躲就躲到底，不左右摇摆
        if (p.mollyOut && p.mollyOut.m === molly && G.time - p.mollyOut.t < 2) q = p.mollyOut.q; else p.mollyOut = { m: molly, q, t: G.time };
        moveTo = q; mode = 'run'; p.intent = '躲避燃烧';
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
        if (p.blindFrom) wantAim = ang(p, p.blindFrom);
      } else if (p.bf && now < p.bf.until) {
        // 听声打烟：对着烟里脚步的位置扫一小串
        wantAim = ang(p, p.bf.c); p.intent = '对烟里的脚步开枪';
        if (now >= (p.nextShot || 0) && p.mag > 0 && !p.reloadUntil) fireBlind(p, p.bf.c);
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
        // 空闲时换弹
        if (!p.reloadUntil && p.ammo > 0 && p.mag < w.mag * 0.45 && (!p.lastEnemy || now - p.lastEnemy.t > 1.2)) p.reloadUntil = now + w.reload;
        // 投掷道具
        for (let i = 0; i < p.utilReq.length; i++) {
          const u = p.utilReq[i];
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
          if (u.type === 'dash' || D(p, u.at) < 34) {
            if (u.type !== 'dash') { p.aim = ang(p, u.at); }
            if (!throwUtil(p, u.type, u.at || p, u.why)) continue;
            {
              if (u.type !== 'dash' && u.type !== 'wire') voiceUtil(p, u.type, u.at);
              if (u.type !== 'dash' && u.type !== 'wire') log(`${p.name} 投掷${UTIL[u.type].name} → ${zoneName(u.at.x, u.at.y)}`, 'util', p.team);
            }
            p.utilReq.splice(i--, 1);
            break;
          }
        }
        // 补枪 / 追击
        const tr = p.trade && now < p.trade.until && byId(p.trade.id).alive && !p.saving ? p.trade : null;
        let holdStill = false;
        if (tr && tr.act === 'swing') {
          if (tr.sw === undefined) { tr.sw = wideSwing(p, tr); if (tr.sw) G.v10.swing++; }
          if (tr.sw && D(p, tr.sw) < 0.3) tr.sw = null;
          moveTo = tr.sw || tr; mode = 'run';
          wantAim = ang(p, tr);
          p.intent = tr.sw ? `大拉补枪 → ${byId(tr.id).name}` : `补枪 → ${byId(tr.id).name}`;
        } else if (tr && tr.act === 'fall' && tr.back) {
          moveTo = tr.back; mode = 'run'; wantAim = ang(p, tr); p.intent = '后撤避开交叉火力';
          if (D(p, tr.back) < 0.5) tr.act = 'hold';
        } else if (p.chase && now < p.chase.until && !p.saving && !(p.waitGrp > now)) {
          moveTo = p.chase; mode = 'walk'; wantAim = ang(p, p.chase); p.intent = '追击';
          if (D(p, p.chase) < 1) p.chase = null;
        } else {
          if (tr && tr.act !== 'swing') {
            // 架住击杀者的出口：能看到就原地站定（成为架枪方），否则边走边瞄
            wantAim = ang(p, tr);
            holdStill = losGrid(p.x, p.y, tr.x, tr.y);
            p.intent = `架住 ${byId(tr.id).name} 的出口`;
          } else p.trade = null;
          if (p.lastEnemy && now - p.lastEnemy.t < 0.5 && !p.chase && !stalled(p) && !p.blastEsc && !(p.waitGrp > now) && p.st.aggr > 62 && p.hp > 60 && (p.team === G.atk || G.spike.state === 'planted') &&
            alive(p.team).length >= alive(1 - p.team).length && rng() < 0.03 + p.st.aggr / 2500) {
            p.chase = { x: p.lastEnemy.x, y: p.lastEnemy.y, until: now + 2.5 };
          }
          const t = curTask(p);
          if (p.jig) {
            // 前探小拉：静步摸到咽喉边，探出看一眼（或骗一枪），再跑回控图位
            const J = p.jig;
            if (J.out && !J.atPre) {
              moveTo = J.pre; mode = 'walk'; p.intent = '静步摸到拐角';
              if (D(p, J.pre) < 0.3) { J.atPre = true; J.waitUntil = now + rr(0.3, 0.8); }
            } else if (J.out && now < J.waitUntil) { moveTo = null; p.intent = '准备小拉'; }
            else if (J.out) {
              moveTo = J.to; mode = 'run'; p.intent = '小拉'; p.jiggle = { until: now + 0.5 };
              if (D(p, J.to) < 0.3) { J.out = false; J.peekUntil = now + rr(0.05, 0.15); }
            } else if (J.peekUntil && now < J.peekUntil) { moveTo = null; p.intent = '小拉看点'; p.jiggle = { until: now + 0.5 }; }
            else if (!J.home) {
              moveTo = D(p, J.pre) > 0.3 ? J.pre : J.back; mode = 'run'; p.intent = '小拉收回';
              if (D(p, J.pre) < 2.5) p.jiggle = { until: now + 0.3 };
              if (D(p, J.pre) <= 0.3) J.home = true;
            } else { moveTo = J.back; mode = 'walk'; p.intent = '回到控图位'; }
            if (!J.info && contactsFor(p, now - J.t0).some(c => D(c, J.to) < 22)) { J.info = true; G.rinfo.jigInfo++; }
            if (J.home && D(p, J.back) < 0.3) { p.jig = null; p.jiggle = null; }
          } else if (t && t.jiggle && t.lane && PROBES[t.lane] && G.spike.state !== 'planted' && D(p, t.pos) < 0.4) {
            if (!p.nextJig) p.nextJig = now + rr(3, 7);
            else if (now > p.nextJig) {
              p.nextJig = now + rr(10, 16) * (1.5 - p.st.sense / 100);
              const near = contactsFor(p, 4).some(c => D(c, p) < 10);
              const q = PROBES[t.lane][rng() < 0.7 ? 0 : PROBES[t.lane].length - 1];
              if (!near && q && travelDist(p, q) < 14) {
                p.jig = { to: P(q.x, q.y), pre: q.pre, aim: q.aim, back: P(p.x, p.y), out: true, t0: now }; G.rinfo.jig++;
              }
            }
          }
          if (t && !p.jig) {
            const d = D(p, t.pos);
            if (t.kind === 'plant' && d < 0.5 && isPlantable(p.x, p.y) && G.spike.carrier === p.id) {
              p.planting = true; p.plantProg = 0; p.intent = '下包中'; if (alive(p.team).length > 1) sayOnce(p.team, p, '我下包，看着我', 'spike', 'plant', 8);
              noise(p, 25, 'heard');
            } else if (t.kind === 'defuse' && D(p, G.spike) < 0.9 && G.spike.state === 'planted') {
              if (!G.spike.defuser || !byId(G.spike.defuser).alive) startDefuse(p);
            } else if (d > 0.35 && !holdStill) {
              moveTo = t.pos;
              mode = moveMode(p, t);
              p.intent = (mode === 'walk' ? '静步 · ' : '') + (t.label || '移动');
              taskMove = true;
            } else if (!holdStill) {
              p.intent = t.label || '架枪';
            }
          }
        }
      }
    }
  }

  // 捡枪：不在交火、没被闪、不在燃烧里时，去锁定的那把枪
  if (p.pick && !tgt && !blind && !p.planting && !p.defusing && !inEnemyMolly(p)) {
    const d = G.drops.find(q => q.id === p.pick.id);
    if (d) { moveTo = D(p, d) > 0.3 ? d : null; mode = 'run'; wantAim = wantAim === null && p.task && p.task.aim ? ang(p, p.task.aim) : wantAim; p.intent = `去捡${WEAPONS[d.w].name}`; }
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
  // ---- 准星摆放：按搜点顺序预瞄（平滑 / 分段） ----
  if (taskMove && G.phase === 'live' && wantAim === null) {
    if (p.path === null || !p.path) ensurePath(p, moveTo);
    const pa = preAim(p, curTask(p));
    if (pa) {
      p.preAimA = pa.aim; p.preAimT = now;
      if (pa.stop) moveTo = null;
      else if (pa.walk) mode = 'walk';
      if (pa.label) p.intent = pa.label;
    }
  }
  // ---- 移动 ----
  let moved = false;
  // 闪光刚结束：先在掩体边稳住 0.8 秒，再按原任务走
  if (moveTo && !tgt && !blind && now < (p.postBlindUntil || 0) && !inEnemyMolly(p) && p.blindCover) { moveTo = null; if (p.task && p.task.aim) wantAim = wantAim === null ? ang(p, p.task.aim) : wantAim; }
  if (moveTo && !p.planting && !p.defusing) {
    if (p.path && p.path.length) moveDir = ang(p, p.path[0]);
    moved = stepMove(p, moveTo, moveSpeed(p, mode));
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
  if (p.speed > RULES.walkSpeed + 0.3) {
    p.stepT += DT;
    if (p.stepT > 0.33) {
      p.stepT = 0; p.ringN = (p.ringN || 0) + 1;
      if (noise(p, RULES.stepRadius, 'heard', p.ringN % 2 === 0) && now < p.impatientUntil) p.stats.loud++;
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

  // ---- 转向 ----
  if (wantAim === null) wantAim = idleAim(p, moved ? moveDir : null, !moveTo);
  if (p.dodge) wantAim = p.dodge.angle;
  const rate = tgt || p.dodge ? 11 + 9 * (p.st.aimD / 100) : 5.5;
  p.aim += clamp(adiff(p.aim, wantAim), -rate * DT, rate * DT);
}

function defuseCommit(p) {
  const left = RULES.spikeTime - (G.time - G.spike.plantT);
  const need = RULES.defuseTime - G.spike.defProg;
  return G.spike.defProg >= 5.8 || left < need + 1.5;
}
function startDefuse(p) {
  p.defusing = true; G.spike.defuser = p.id;
  noise(p, 32, 'heard');
  for (const e of alive(G.atk)) if (D(e, p) < 32) e.defuseHeard = G.time;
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
