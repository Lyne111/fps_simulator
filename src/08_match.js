// ======================= 比赛流程 / 经济 =======================
const REASON = { elim: '全歼', detonate: '引爆', defuse: '拆除', time: '超时' };
const ECON_NAMES = { pistol: '手枪局', eco: '经济局', force: '强起', full: '全起', bonus: '奖励局', anti: '反经济局' };
const RIFLES = ['falcon', 'longbow'];

function newMatch(seed) {
  rng = mulberry32(seed);
  // 掩体和预瞄缓存含取整后的动态目标，不得串到下一场。
  pathCache.clear(); coverCache.clear(); beginAimMatch();
  G = {
    seed, time: 0, t: 0, phase: 'buy', phaseT: 0, round: 0, score: [0, 0], atk: 0, over: false, winner: -1,
    players: [], smokes: [], mollies: [], projs: [], recons: [], wires: [], fx: [], corpses: [],
    spike: { state: 'none' }, intel: [mkIntel(), mkIntel()], brains: [{}, {}], clearPts: [[], []],
    log: [], voice: [[], []], feed: [], history: [], rs: [], stuck: 0, turnBack: 0, v7: { covN: 0, covY: 0, smkT: 0, smkN: 0 }, v12: { hold: { pre: 0, off: 0 }, hk: { pre: 0, off: 0 }, hd: { pre: 0, off: 0 }, tr: { pre: 0, off: 0 }, zx: 0, zxFail: 0, repeekD: 0, burnLost: 0, pair: { cross: 0, split: 0, push: 0, fall: 0 }, pairR: { cross: [0, 0], split: [0, 0], push: [0, 0], fall: [0, 0] } }, v11: { blastEsc: [0, 0], blastD: [0, 0], blastOK: [0, 0], saveN: [0, 0], saveOK: [0, 0], relocate: 0, det: { seen: 0, heard: 0, infer: 0 }, huntDec: 0, huntN: 0, huntKill: 0, huntDeath: 0, conf: 0, confW: {}, skip: 0 }, v9: { dry: 0, pick: { better: 0, dry: 0, pref: 0, swap: 0 }, pickK: 0, pickDie: 0 }, v10: { movN: 0, movOn: 0, holdN: 0, holdOn: 0, expo: [0, 0, 0, 0], multiK: 0, multiD: 0, smooth: 0, seg: 0, segStop: 0, swing: 0, split: 0, splitOK: 0 }, drops: [], dropSeq: 0, duel: { n: 0, hw: 0 }, kills: [], v13: { rep: { least: 0, exact: 0, empty: 0 }, igl: 0, acc: 0, self: 0, selfSup: 0, selfRot: 0, held: 0, turn: 0, add: 0, back: 0, sure: 0, post: 0, cross: 0, keepPath: 0, late: 0, carBack: 0, reset: { n: 0, turn: 0, again: 0, save: 0, plant: 0 }, entry: { n: 0, seen: 0, traded: 0 }, defy: 0, holdN: 0, stallN: 0, con: { sure: 0, sureOK: 0, guess: 0, guessOK: 0, miss: 0, fix: 0 }, cmd: { hold: 0, stall: 0, turn: 0, retake: 0, free: 0 }, voice: { rounds: 0, rep: 0, ack: 0, call: 0, reply: 0, self: 0, order: 0, spike: 0, info: 0, trade: 0, save: 0, hunt: 0, util: 0, eco: 0, drop: 0 } }, teamInfo: [0, 1].map(() => ({ fwd: 0, fwdKill: 0, fwdDeath: 0, fwdInfo: 0, space: 0, jigInfo: 0, shift: 0, heard: 0, supp: 0, suppK: 0 })), thinkT: 0, firstBlood: false, planted: false,
    adapt: [], lossStreak: [0, 0],
    mem: [0, 1].map(() => ({ lastPlan: null, lastResult: null, siteLoss: { A: 0, B: 0 }, defStack: { A: 0, B: 0 }, atkSite: { A: 0, B: 0 }, slow: 0.4, fwdLoss: 0, fakeBit: 0 })),
  };
  TEAMS.forEach((t, ti) => t.players.forEach((d, i) => G.players.push(makePlayer(d, ti, i))));
  // 独立随机流，避免手感抽样改变出生点和开局战术。
  const formRoll = mulberry32(seed ^ 0x54321);
  for (const p of G.players) {
    p.form = (formRoll() + formRoll() - 1) * 3;
    p.confidence = 0;
  }
  // hideSpots 通过 rayDist 采样，首次保枪时的烟不能影响后续比赛。
  // loadMap 负责清空这份静态地形缓存，连续开赛无需重复扫描整张地图。
  hideSpots();
  startRound();
}

function attackerOf(r) { return r <= 12 ? 0 : r <= 24 ? 1 : ((r - 25) % 2 === 0 ? 0 : 1); }

function startRound() {
  mollyCache.clear();
  G.round++;
  G.atk = attackerOf(G.round);
  if (G.round === 13) {
    log('—— 半场换边 ——', 'big');
    for (const p of G.players) { p.money = RULES.startMoney; p.weapon = 'pistol'; p.armor = 0; }
    G.lossStreak = [0, 0];
  }
  if (G.round > 24) for (const p of G.players) { p.money = RULES.otMoney; p.weapon = 'pistol'; p.armor = 0; }
  Object.assign(G, { burned: [[], []], holdT: [-9, -9], aimClaim: [new Map(), new Map()], drops: [], smokes: [], mollies: [], projs: [], recons: [], wires: [], fx: [], corpses: [], intel: [mkIntel(), mkIntel()], clearPts: [[], []], claim: [new Map(), new Map()], kills: [], heat: null, hunt: [0, 1].map(() => ({ sus: new Map(), decided: false, inferred: false, nextT: 0, checked: [] })), seenW: [{}, {}], rinfo: { fwd: 0, fwdRes: '', jig: 0, jigInfo: 0, shift: 0, space: 0, locExec: -1, heardAtk: 0, heardDef: 0, covN: 0, covT: 0, cross: 0, why: '', execT: null, execSet: 0, execUtil: 0, gather: null, lurkCall: 0, fakeBite: 0, rushRead: null, delayUtil: 0 }, firstBlood: false, fkAtk: null, planted: false, feed: [] });
  penalty.fill(0); smokePen[0].fill(0); smokePen[1].fill(0);
  G.comms = [];
  Object.assign(G.rinfo, {
    util: {}, flashBy: {}, flashDrop: {}, mollyMode: { direct: 0, arc: 0, bank: 0 },
    mollyBy: {}, mollyDrop: {}, mollyMultiWall: 0, reloadThrow: 0, toSave: 0, toMix: 0, toTempo: 0
  });
  Object.assign(G.rinfo, { commCalls: 0, askFlashes: 0, contactSyncs: 0, cancelRotates: 0, gamblePlays: 0, syncRetakes: 0, adaptCounters: 0 });
  Object.assign(G.rinfo, { strafeBursts: 0, slicePeeks: 0, soundMasks: 0, antiFlashPlays: 0, opBaits: 0 });
  G.lastExit = [-9, -9]; G.utilLog = [];
  G.board = [mkBoard(), mkBoard()]; G.call = [null, null]; G.callUrgent = [[], []]; pickIgl(); voiceRound();
  for (const p of G.players) { p.lastReposition = -99; p.pushFrom = 0; p.pushUntil = 0; p.pushGo = false; p.diveUntil = 0; }
  G.spike = { state: 'none' };
  const aS = shuffle(ATK_SPAWN.slice()), dS = shuffle(DEF_SPAWN.slice());
  for (const p of G.players) {
    const atk = p.team === G.atk;
    resetPlayer(p, atk ? aS[p.idx] : dS[p.idx], atk ? -Math.PI / 2 : Math.PI / 2);
  }
  for (const team of [0, 1]) buy(team);
  G.phase = 'buy'; G.phaseT = RULES.buyTime; G.t = 0;
  G.banner = { text: G.round === 13 ? '换边 · 下半场' : G.round > 24 ? `加时赛 · 第 ${G.round} 回合` : `第 ${G.round} 回合`, sub: `${TEAMS[G.atk].name} 进攻`, team: G.atk, t: G.time };
  log(`第 ${G.round} 回合 · ${TEAMS[G.atk].name} 进攻 vs ${TEAMS[1 - G.atk].name} 防守`, 'big');
  for (const T of [G.atk, 1 - G.atk])
    log(`${TEAMS[T].name} · ${ECON_NAMES[G.brains[T].econ]}`, 'econ', T);
}

function buy(team) {
  const ps = G.players.filter(p => p.team === team);
  const avg = ps.reduce((s, p) => s + p.money, 0) / 5;
  const pistol = G.round === 1 || G.round === 13;
  const ot = G.round > 24;
  const kept = ps.filter(p => RIFLES.includes(p.weapon)).length;
  const opp = 1 - team;
  const critical = G.score[opp] === RULES.winTo - 1 || G.round === 12 || G.round === 24;
  let econ;
  if (pistol) econ = 'pistol';
  else if ((G.round === 2 || G.round === 14) && G.history.length && G.history[G.history.length - 1].win === team && avg >= 1800) econ = 'anti'; // 手枪局赢了：买冲锋枪打对面的经济局
  else if (ot || avg >= 3900) econ = 'full';
  else if (kept >= 3) econ = 'bonus';
  else if (avg >= 2300 && (critical || G.lossStreak[team] >= 3 || rng() < 0.2)) econ = 'force';
  else if (critical && avg >= 1400) econ = 'force';
  else econ = 'eco';
  G.brains[team] = { econ };
  voiceCall(team, ECON_SAY[econ], 'eco');
  const pay = (p, c) => { p.money -= c; };
  for (const p of ps) p.w0 = p.weapon;
  // 优先预留自己的主武器和护甲，再给买不起步枪的队友发枪。保留枪械不折现。
  if (econ === 'full' || econ === 'bonus' || econ === 'force') {
    const rifle = WEAPONS.falcon.price;
    const surplus = p => {
      const own = RIFLES.includes(p.weapon) ? 0 :
        p.role === 'awp' && econ === 'full' && p.money >= WEAPONS.longbow.price + ARMOR.light.price
          ? WEAPONS.longbow.price : rifle;
      const armor = econ === 'force' ? ARMOR.light : ARMOR.heavy;
      return p.money - own - (p.armor < armor.v ? armor.price : 0);
    };
    const need = ps.filter(p => !RIFLES.includes(p.weapon) &&
      p.money < rifle + (econ === 'bonus' ? 0 : ARMOR.light.price));
    for (const p of need.sort((a, b) => a.money - b.money)) {
      const giver = ps.filter(q => q !== p && surplus(q) >= rifle)
        .sort((a, b) => surplus(b) - surplus(a))[0];
      if (!giver) break;
      pay(giver, rifle);
      p.weapon = 'falcon';
      G.rinfo.gifts = (G.rinfo.gifts || 0) + 1;
      say(team, giver, `${p.name}，给你买了把${WEAPONS.falcon.name}`, 'eco');
      log(`${giver.name} 给 ${p.name} 买了一把猎隼`, 'eco', team);
    }
  }
  for (const p of ps) {
    const m = () => p.money;
    if (econ === 'pistol') {
      if (p.role === 'awp') { p.weapon = 'magnum'; pay(p, 800); }
      else if (p.role === 'entry' || rng() < 0.5) { p.armor = 25; pay(p, 400); }
      else { p.weapon = 'sentry'; pay(p, 500); }
      continue;
    }
    if (econ === 'full' || econ === 'bonus') {
      if (!RIFLES.includes(p.weapon)) {
        if (p.role === 'awp' && m() >= 4700 + 400 && econ === 'full') { p.weapon = 'longbow'; pay(p, 4700); }
        else if (m() >= 2900 + (econ === 'full' ? 400 : 0)) { p.weapon = 'falcon'; pay(p, 2900); }
        else if (m() >= 1600 + 400) { p.weapon = 'viper'; pay(p, 1600); }
        else if (m() >= 800 && p.weapon === 'pistol') { p.weapon = 'magnum'; pay(p, 800); }
      }
      if (p.armor < 50 && m() >= 1000) { pay(p, ARMOR.heavy.price); p.armor = 50; }
      else if (p.armor < 25 && m() >= 400) { p.armor = 25; pay(p, 400); }
      continue;
    }
    if (econ === 'force') {
      if (!RIFLES.includes(p.weapon)) {
        if (m() >= 2900 + 400) { p.weapon = 'falcon'; pay(p, 2900); }
        else if (m() >= 1600 + 400) { p.weapon = 'viper'; pay(p, 1600); }
        else if (m() >= 800 + 400) { p.weapon = 'magnum'; pay(p, 800); }
        else if (m() >= 500 && p.weapon === 'pistol') { p.weapon = 'sentry'; pay(p, 500); }
      }
      if (p.armor < 25 && m() >= 400) { p.armor = 25; pay(p, 400); }
      continue;
    }
    if (econ === 'anti') {
      if (m() >= 2000) { p.weapon = 'viper'; pay(p, 1600); }
      else if (m() >= 900 && p.weapon === 'pistol') { p.weapon = 'sentry'; pay(p, 500); }
      if (p.armor < 25 && m() >= 400) { p.armor = 25; pay(p, 400); }
      continue;
    }
    // eco：存钱，钱多的人买把手枪
    if (p.weapon === 'pistol' && m() > 2600) { p.weapon = 'sentry'; pay(p, 500); }
  }
  for (const p of ps) { p.mag = WEAPONS[p.weapon].mag; p.ammo = WEAPONS[p.weapon].reserve; p.dry = false; if (p.weapon !== p.w0) p.pickedW = false; }
}

// 切换地图：重建地形、点位、情报缓存
function loadMap(id) {
  applyMapData(id); buildWallCost(); buildNav(); buildIntelStatic(); resetAimCache();
  SUPP_SPOTS = null; HIDE_SPOTS = null; BLAST = null;
}
function step() {
  for (const p of G.players) { p.px = p.x; p.py = p.y; p.pa = p.aim; }
  G.time += DT;
  if (G.phase === 'buy') {
    G.phaseT -= DT;
    if (G.phaseT <= 0) {
      G.phase = 'live'; G.t = 0;
      initAttack(G.brains[G.atk], G.atk);
      initDefense(G.brains[1 - G.atk], 1 - G.atk);
    }
    return;
  }
  if (G.phase === 'end') {
    G.phaseT -= DT;
    utilStep();
    if (G.phaseT <= 0) { if (G.over) G.phase = 'over'; else startRound(); }
    return;
  }
  if (G.phase !== 'live') return;
  G.t += DT;
  G.thinkT -= DT;
  if (G.thinkT <= 0) {
    G.thinkT = 0.25;
    // 进点后经烟口反复掉头，保持短时间冲烟承诺，避免两种路线来回切换。
    for (const p of G.players) {
      if (p.alive && p.team === G.atk && G.brains[G.atk].phase === 'exec' &&
          p.stuckT > 1.5 && p.excursion > 1.5 && D(p, p.lastPos) < 0.8 &&
          G.smokes.some(s => s.on && s.known[p.team] && s.team !== p.team && D(p, s) < s.r + 3) &&
          !canSeeAnyEnemy(p) && G.time > p.diveUntil) {
        p.diveUntil = G.time + 3;
        repath(p);
      }
    }
    intelStep();
    objIntelStep();
    if (G.smokes.some(s => s.on && !s.mapped && s.known[1 - s.team])) updatePenalty();
    if (G.t < 35) for (const site of ['A', 'B']) {
      const I = G.intel[G.atk];
      const n = contactsOf(G.atk, 4).filter(c => !c.anon && inSiteArea(c, site)).length;
      I.stack[site] = Math.max(I.stack[site], n);
    }
    boardStep();
    const obs = G.intel[1 - G.atk];
    for (const site of ['A', 'B']) {
      if (contactsOf(1 - G.atk, 4).filter(c => !c.anon && inSiteArea(c, site)).length < 2) continue;
      obs.firstSite ??= site; obs.firstT ??= G.t; obs.lastSite = site;
    }
    commandTick(0); commandTick(1);
    attackTick(G.brains[G.atk], G.atk);
    if (G.phase !== 'live') return;
    defenseTick(G.brains[1 - G.atk], 1 - G.atk);
    selfReadTick(G.brains[1 - G.atk], 1 - G.atk);
    supportTick(0); supportTick(1);
    for (const t of [0, 1]) { saveTick(t); inferSavers(t); huntTick(t); blastTick(t); holdTick(t); }
    voiceStep();
  }
  visionStep();
  for (const p of G.players) { playerUpdate(p); if (G.phase !== 'live') return; }
  // 互相挤开
  const ps = G.players.filter(p => p.alive);
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j], d = D(a, b);
    const rad = a.team === b.team ? 0.42 : 0.55;
    if (d < rad && d > 1e-4) {
      const k = (rad - d) / 2, ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
      const fixA = a.planting || a.defusing, fixB = b.planting || b.defusing;
      if (a.team === b.team && !fixA && !fixB) { if (yieldTo(a, b) || yieldTo(b, a)) continue; }
      if (a.team === b.team && !fixA && !fixB) {
        // 两个都在走：推开的方向偏一点，像真人一样侧身错过（都靠右）
        const c = Math.cos(0.6), sn = Math.sin(0.6), rx = ux * c - uy * sn, ry = ux * sn + uy * c;
        a.x -= rx * k; a.y -= ry * k; pushOutWalls(a);
        b.x += rx * k; b.y += ry * k; pushOutWalls(b);
        continue;
      }
      if (!fixA) { a.x -= ux * k; a.y -= uy * k; pushOutWalls(a); }
      if (!fixB) { b.x += ux * k; b.y += uy * k; pushOutWalls(b); }
    }
  }
  observeCalls();
  utilStep();
  if (G.spike.state === 'carried') { const c = byId(G.spike.carrier); G.spike.x = c.x; G.spike.y = c.y; }
  checkEnd();
}

// 同队：站着的人给路过的队友让路（往路线侧面让开），走路的人不受影响
function yieldTo(s, m) {
  if (s.speed > 0.3 || m.speed < 0.3 || !m.path || !m.path.length) return false;
  const n = m.path[0], dn = D(m, n);
  if (dn < 1e-3) return false;
  const hx = (n.x - m.x) / dn, hy = (n.y - m.y) / dn;
  let nx = -hy, ny = hx;
  // 多人同时挤过时，各自保留让路方向，避免第三人覆盖上一对的锁。
  const L = s.yieldSide[m.id], locked = L && G.time < L.until;
  // 路径的法线可能反转，锁住的是场地中的实际方向。
  const dot = locked ? L.sx * nx + L.sy * ny : (s.x - m.x) * nx + (s.y - m.y) * ny;
  if (dot < 0) { nx = -nx; ny = -ny; }
  const off = (s.x - m.x) * nx + (s.y - m.y) * ny, need = 0.46 - off;
  if (locked && off < -0.15) { s.yieldSide[m.id] = null; return false; }
  if (need <= 0) {
    s.yieldSide[m.id] = { sx: nx, sy: ny, until: G.time + 0.6 };
    return true;
  }
  const step = Math.min(need, 0.12);
  let tx = s.x + nx * step, ty = s.y + ny * step;
  if (!walkP(tx + nx * 0.3, ty + ny * 0.3)) {
    if (locked) return false;
    nx = -nx; ny = -ny;
    tx = s.x + nx * step; ty = s.y + ny * step;
    if (!walkP(tx + nx * 0.3, ty + ny * 0.3)) return false;
  }
  s.x = tx; s.y = ty; pushOutWalls(s);
  s.yieldSide[m.id] = { sx: nx, sy: ny, until: G.time + 0.6 };
  s.yieldUntil = Math.max(s.yieldUntil, G.time + 0.3);
  return true;
}
function checkEnd() {
  if (G.phase !== 'live') return;
  const a = alive(G.atk).length, d = alive(1 - G.atk).length;
  if (G.spike.state === 'planted') {
    if (G.time - G.spike.plantT >= RULES.spikeTime) {
      G.spike.state = 'exploded';
      detonate();
      endRound(G.atk, 'detonate');
    } else if (d === 0) endRound(G.atk, 'elim');
  } else {
    if (a === 0) endRound(1 - G.atk, 'elim');
    else if (d === 0) endRound(G.atk, 'elim');
    else if (G.t >= RULES.roundTime) endRound(1 - G.atk, 'time');
  }
}

const MULTI = [0, 150, 280, 390, 480, 560];
function endRound(win, reason) {
  if (G.phase !== 'live') return;
  for (const site of ['A','B']) {
    const n = G.intel[G.atk].stack[site], mem = G.mem[G.atk].defStack;
    if (n) mem[site] = mem[site] * 0.6 + (n - 2) * 0.4;
  }
  if (reason === 'time') {
    const left = alive(G.atk), saving = left.filter(p => p.saving).length;
    G.rinfo[saving === left.length ? 'toSave' : saving ? 'toMix' : 'toTempo']++;
  }
  G.phase = 'end'; G.phaseT = RULES.endTime;
  const lose = 1 - win;
  G.score[win]++;
  G.lossStreak[win] = 0; G.lossStreak[lose]++;
  { const lp = G.players.filter(p => p.team === lose && p.alive);
    if (lp.length && lose === G.atk && !G.planted) log(`进攻方没下包：活着的 ${lp.map(p => p.name).join('、')} 下回合没有失败补贴（+0），但留着枪甲`, 'eco', lose);
    const ss = lp.filter(p => lose !== G.atk && p.saving);
    if (ss.length) log(`保枪成功：${ss.map(p => p.name + '（' + WEAPONS[p.weapon].name + '）').join('、')} 下回合 +${RULES.saveBonus}`, 'eco', lose);
    G.rinfo.saveOK = lp.filter(p => p.saving).length;
    if (G.rinfo.pm) for (const m in G.rinfo.pm) { G.v12.pairR[m][0]++; if (win !== G.atk) G.v12.pairR[m][1]++; }
    for (const p of G.players) if (p.alive && p.saving) G.v11.saveOK[p.team === G.atk ? 0 : 1]++; }
  for (const p of G.players) {
    if (Math.abs(currentForm(p)) >= 2) G.rinfo.formSwing = (G.rinfo.formSwing || 0) + 1;
    p.confidence = clamp(p.confidence * 0.55 - (!p.alive && !p.roundKills ? 1 : 0), -3, 3);
    p.stats.rounds++;
    p.stats.cs += p.roundDmg + MULTI[Math.min(5, p.roundKills)] + (p.stats.plants || 0) * 0;
    if (p.team === win) p.money += RULES.winBonus;
    else if (p.alive && lose === G.atk && !G.planted) p.money += 0; // 进攻方没下包输掉，活着的人没有补贴
    else if (p.alive && lose !== G.atk && p.saving) p.money += RULES.saveBonus; // 防守方保枪成功
    else p.money += RULES.lossBonus[Math.min(2, G.lossStreak[lose] - 1)];
    p.money = Math.min(RULES.maxMoney, p.money);
    if (!p.alive) { p.weapon = 'pistol'; p.armor = 0; p.pickedW = false; }
    p.planting = false; p.defusing = false;
  }
  const br = G.brains[G.atk];
  const site = G.planted ? G.spike.site : br.site;
  const executed = G.planted || br.phase === 'exec';
  G.history.push({ r: G.round, win, atk: G.atk, reason, plan: br.plan, site: executed ? site : null, econ: [G.brains[0].econ, G.brains[1].econ] });
  G.rs.push({ info: { ...G.rinfo }, atkWin: win === G.atk, reason, dur: G.t, planted: G.planted, plan: br.plan, fkAtk: G.fkAtk, econ: br.econ, defEcon: G.brains[1 - G.atk].econ, atkW: G.players.filter(p => p.team === G.atk).map(p => p.weapon).join(','), defW: G.players.filter(p => p.team !== G.atk).map(p => p.weapon).join(',') });
  // 双方复盘记忆
  const am = G.mem[G.atk], dm = G.mem[1 - G.atk];
  for (const k of ['A', 'B']) { am.siteLoss[k] *= 0.8; dm.atkSite[k] *= 0.8; }
  am.lastPlan = br.plan; am.lastResult = win === G.atk ? 'win' : 'loss';
  { const ti = G.teamInfo[1 - G.atk], ta = G.teamInfo[G.atk], ri = G.rinfo;
    ti.fwd += ri.fwd; ti.shift += ri.shift; if (ri.fwdRes === 'kill') ti.fwdKill++; else if (ri.fwdRes === 'death') ti.fwdDeath++; else if (ri.fwdRes === 'info') ti.fwdInfo++;
    ta.space += ri.space; ta.jigInfo += ri.jigInfo; }
  // 防守方记住对手是否喜欢慢默认（决定要不要前顶拿信息），以及前顶是否吃亏
  const obs = G.intel[1 - G.atk], reportedSite = G.planted ? G.spike.site : obs.lastSite;
  dm.slow = dm.slow * 0.7 + ((obs.firstT ?? G.t) >= 35 ? 0.3 : 0);
  dm.fwdLast = G.rinfo.fwdRes === 'death';
  if (G.rinfo.fwdRes === 'death') dm.fwdLoss += 1; else if (G.rinfo.fwdRes) dm.fwdLoss = Math.max(0, dm.fwdLoss - 0.6);
  dm.fwdLoss *= 0.85;
  // 防守方被假打骗动补位而输：之后几回合补位更谨慎（记忆逐回合淡化）
  dm.fakeBit *= 0.7;
  if (obs.firstSite && reportedSite && obs.firstSite !== reportedSite && G.rinfo.shift > 0 && win === G.atk) dm.fakeBit += 1;
  if (reportedSite) dm.atkSite[reportedSite] += 1;
  if (executed) {
    if (win !== G.atk) am.siteLoss[site] += 1; else am.siteLoss[site] = Math.max(0, am.siteLoss[site] - 0.5);
  }
  log(`${TEAMS[win].name} 赢下第 ${G.round} 回合（${REASON[reason]}）  比分 ${G.score[0]} : ${G.score[1]}`, 'big', win);
  G.banner = { text: `${TEAMS[win].name} 赢下回合`, sub: REASON[reason], team: win, t: G.time };
  if (G.score[win] >= RULES.winTo && G.score[win] - G.score[lose] >= 2) {
    G.over = true; G.winner = win;
    log(`比赛结束：${TEAMS[win].name} ${G.score[win]} : ${G.score[lose]} 获胜`, 'big', win);
  }
}

function simMatch(seed, maxSteps = 3e6) {
  newMatch(seed);
  let n = 0;
  while (G.phase !== 'over' && n < maxSteps) { step(); n++; }
  return G;
}
