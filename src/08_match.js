// ======================= 比赛流程 / 经济 =======================
const REASON = { elim: '全歼', detonate: '引爆', defuse: '拆除', time: '超时' };
const ECON_NAMES = { pistol: '手枪局', eco: '经济局', force: '强起', full: '全起', bonus: '奖励局', anti: '反经济局' };
const RIFLES = ['falcon', 'longbow'];

// v18.4 开新比赛先清掉上一场算过的东西：这些结果和当时地上的火、攻守方、第一次来问的位置有关，
// 留着的话，同一个种子接在别的比赛后面打会不一样。只和地形有关的缓存（视线等）不用清
function clearMemo() {
  pathCache.clear(); coverCache.clear(); DEF_RING.clear(); OUT_POST.clear(); clearObj(PLANTS);
  HIDE_SPOTS = null; BLAST = null;
  for (const pc of PERCHES) pc.mt = undefined;
}
function newMatch(seed) {
  rng = mulberry32(seed);
  clearMemo();
  G = {
    seed, time: 0, t: 0, phase: 'buy', phaseT: 0, round: 0, score: [0, 0], atk: 0, over: false, winner: -1,
    players: [], smokes: [], mollies: [], projs: [], recons: [], wires: [], fx: [], corpses: [],
    spike: { state: 'none' }, intel: [mkIntel(), mkIntel()], brains: [{}, {}], clearPts: [[], []],
    log: [], voice: [[], []], feed: [], history: [], rs: [], v189: { jit: 0, bk: 0 }, v1811: { keep: 0, apart: 0 }, vtun: { cut: [0, 0], sneak: [0, 0], push: [0, 0], back: [0, 0], post: [0, 0], cutSet: 0, snSet: 0, out: 0, join: 0, die: { cut: 0, sneak: 0 }, kill: { cut: 0, sneak: 0 } }, pairs: [], ppLog: [-99, -99], v1810: { join: 0, jn: 0, jg: 0, jw: 0, jd: 0, pair: 0, wait: 0, waitOK: 0, none: 0, met: 0, win: 0, dead: [0, 0, 0], gap: [0, 0], trPf: 0, tr2: 0, pf: [0, 0, 0, 0] }, v188: { cut: 0, open: 0, kill: 0, slow: 0, lead: [0, 0] }, v187: { pf: { news: [0, 0, 0, 0], free: [0, 0, 0, 0] }, sh: 0, step: 0, body: 0, head: 0, warn: [0, 0, 0] }, v186: { met: 0, one: 0, lead: 0, near: 0, far: 0, shd: 0, blind: 0, seg: 0, rush: 0, spot: 0, again: 0, toBack: 0, toPass: 0, hid: 0, pf: {}, pfOn: 0, pfHit: 0, pfK: 0 }, look: new Map(), v185: { n: 0, two: 0, dmg: 0, die: 0, stuck: 0 }, v183: { tag: 0, run: 0, turn: 0, low: 0, lowMv: 0 }, v182: { n: 0, dmg: 0, die: 0 }, v180: { seek: 0, tap: 0, strafe: 0, spray: 0, noStr: 0, hi: 0, lo: 0, again: 0, fin: 0, finK: 0, finLate: 0, finSeen: 0, finR: [0, 0], anc: 0, ancR: [0, 0] }, v172: { hush: [0, 0], loud: [0, 0], rot: { 1: [0, 0, 0], 2: [0, 0, 0], 3: [0, 0, 0] }, chk: [], go: 0 }, v171: { dfNo: 0, utNo: 0, ear: [0, 0, 0, 0], sayDim: 0, rot: { 1: [0, 0, 0, 0, 0], 2: [0, 0, 0, 0, 0], 3: [0, 0, 0, 0, 0], q: [0, 0, 0, 0, 0], b: [0, 0, 0, 0, 0] }, rotEnd: {}, hd: { n: 0, over: 0, sum: 0 }, bl: { n: 0, done: 0, cut: 0, bit: 0 }, act: { push: 0, pushOK: 0, near: 0, far: 0 }, chk: [] }, v170: { gun: 0, dir: 0, dirN: 0, dirOK: 0, up: 0, down: 0, say: { gun: 0, sn: 0, dir: 0 }, chk: [] }, v166: { duck: 0, r: 0, no: 0, pl: {} }, v164: { n: {}, none: 0, drop: 0, alt: 0, f: {}, fBack: 0, fIdle: 0 }, v163: { mid: 0, scr: 0, midT: 0, back: 0, fill: 0, rk: 0, rkUp: 0 }, v162: { util: {} }, v161: { up: 0, rd: {}, down: {}, k: 0, d: {}, hs: 0, box: 0, t: 0 }, stuck: 0, turnBack: 0, v7: { covN: 0, covY: 0, smkT: 0, smkN: 0 }, v12: { hold: { pre: 0, off: 0 }, hk: { pre: 0, off: 0 }, hd: { pre: 0, off: 0 }, tr: { pre: 0, off: 0 }, zx: 0, zxFail: 0, repeekD: 0, burnLost: 0, pair: { cross: 0, split: 0, push: 0, fall: 0 }, pairR: { cross: [0, 0], split: [0, 0], push: [0, 0], fall: [0, 0] } }, v11: { blastEsc: [0, 0], blastD: [0, 0], blastOK: [0, 0], saveN: [0, 0], saveOK: [0, 0], relocate: 0, det: { seen: 0, heard: 0, infer: 0 }, huntDec: 0, huntN: 0, huntKill: 0, huntDeath: 0, conf: 0, confW: {}, skip: 0 }, v9: { dry: 0, pick: { better: 0, dry: 0, pref: 0, swap: 0 }, pickK: 0, pickDie: 0 }, v10: { movN: 0, movOn: 0, holdN: 0, holdOn: 0, expo: [0, 0, 0, 0], multiK: 0, multiD: 0, smooth: 0, seg: 0, segStop: 0, swing: 0, split: 0, splitOK: 0 }, drops: [], dropSeq: 0, duel: { n: 0, hw: 0 }, kills: [], v16: { ct: { atk: 0, def: 0 }, ctW: { atk: 0, def: 0 }, ctMet: 0, ctU: 0, ctLook: 0, ctInfo: 0, ctQ: {}, ctR: { atkW: [0, 0], atkL: [0, 0], defW: [0, 0], defL: [0, 0] }, fb: 0, fbNo: 0, fbR: [0, 0], fbSw: 0, fbRet: 0, fbJoin: 0 }, v15: { fk: 0, fkSolo: 0, fkOut: 0, fkNone: 0, fkKill: 0, fkDie: 0, fkPl: 0, fkRush: 0, hdK: 0, hdD: 0, fkNo: {}, pass: 0, passOK: 0, spClean: 0, spOpen: 0, spMove: 0, goalUp: 0, bkHid: 0, bkSee: 0, cvN: 0, cvY: 0, cvD: 0, spN: 0, spB: 0, spHit: 0, spStop: 0, spKill: 0, pkIn: 0, pkPl: 0, kpGo: {}, kpOK: 0, kpDie: 0, kpCut: 0, kpRe: 0, cvFill: 0, cutH: 0, midN: 0, midF: 0, hide: 0, hdEnd: {}, tapOut: 0, tapNum: 0, fkCut: 0, tapStay: 0, tapMet: 0, tapBack: 0, fo: 0, foIn: 0, foT: 0, foDie: 0, foTr: 0, fiGo: 0, dfOut: 0, fiBack: 0, smCar: 0, mvN: 0, mvNo: 0, fiMove: 0, fiWait: 0, fiStay: 0, smGo: 0, dfGo: 0, dfIn: 0, dfCut: 0, stop: 0, atN: 0, atY: 0, defLive: 0, defDead: 0, rtClr: 0, rtRush: 0, rtOK: 0, rtLate: 0, styIn: 0, styOut: 0, pre: 0, preN: 0, carryBack: 0, drop: 0, got: 0, grab: 0, prep: 0, team: 0, teamOK: 0, util: 0, late: 0, guard: 0, give: 0, stay: 0, burn: 0, gFull: 0, gFront: 0, okFull: 0, okFront: 0, swFront: 0, skip: 0, gate: 0, halt: 0, clr: 0, res: {} }, v14: { fall: 0, stay: 0, soloTurn: 0, hurtPass: 0, hurtBack: 0, ready: 0, turn: 0, stop: 0, tap: 0, out: 0, greed: 0, cut: 0, chase: 0, hunt: 0, map: 0, hug: 0, peekA: 0, peekD: 0, peekSee: 0, pkBurn: 0, pkMove: 0, guard: 0, fireWait: 0, ctlN: 0, linkBlind: 0, flN: 0, flHit: 0, flAim: 0, flKeep: 0, rlStop: 0, unst: 0, dash: 0, offWall: 0, utilDrop: 0, tbFight: 0, tbCalm: 0, rtSplit: 0, giveUp: 0, giveTap: 0, giveHold: 0, lfGo: 0, lfBack: 0, noleak: 0, wave: 0, unsave: 0, unhunt: 0 }, v13: { rep: { least: 0, exact: 0, empty: 0 }, igl: 0, acc: 0, self: 0, selfSup: 0, selfRot: 0, held: 0, turn: 0, add: 0, back: 0, sure: 0, post: 0, cross: 0, keepPath: 0, late: 0, carBack: 0, reset: { n: 0, turn: 0, again: 0, save: 0, plant: 0 }, entry: { n: 0, seen: 0, traded: 0 }, defy: 0, holdN: 0, stallN: 0, con: { sure: 0, sureOK: 0, guess: 0, guessOK: 0, miss: 0, fix: 0 }, cmd: { hold: 0, stall: 0, turn: 0, retake: 0, free: 0 }, voice: { rounds: 0, rep: 0, ack: 0, call: 0, reply: 0, self: 0, order: 0, spike: 0, info: 0, trade: 0, save: 0, hunt: 0, util: 0, eco: 0, drop: 0 } }, teamInfo: [0, 1].map(() => ({ fwd: 0, fwdKill: 0, fwdDeath: 0, fwdInfo: 0, space: 0, jigInfo: 0, shift: 0, heard: 0, supp: 0, suppK: 0 })), thinkT: 0, firstBlood: false, planted: false,
    lossStreak: [0, 0],
    mem: [0, 1].map(() => ({ lastPlan: null, lastResult: null, siteLoss: { A: 0, B: 0 }, defStack: { A: 0, B: 0 }, atkSite: { A: 0, B: 0 }, slow: 0.4, fwdLoss: 0, fakeBit: 0, ct: Object.fromEntries((MAP.contest || []).map(Z => [Z.k, { w: 0, l: 0 }])) })),
  };
  TEAMS.forEach((t, ti) => t.players.forEach((d, i) => G.players.push(makePlayer(d, ti, i))));
  startRound();
}

function attackerOf(r) { return r <= 12 ? 0 : r <= 24 ? 1 : ((r - 25) % 2 === 0 ? 0 : 1); }

function startRound() {
  G.round++;
  G.atk = attackerOf(G.round);
  if (G.round === 13) {
    log('—— 半场换边 ——', 'big');
    for (const p of G.players) { p.money = RULES.startMoney; p.weapon = 'pistol'; p.armor = 0; }
    G.lossStreak = [0, 0];
  }
  if (G.round > 24) for (const p of G.players) { p.money = RULES.otMoney; p.weapon = 'pistol'; p.armor = 0; }
  Object.assign(G, { drops: [], smokes: [], mollies: [], projs: [], recons: [], wires: [], fx: [], corpses: [], intel: [mkIntel(), mkIntel()], clearPts: [[], []], claim: [new Map(), new Map()], kills: [], heat: null, hunt: [0, 1].map(() => ({ sus: new Map(), decided: false, inferred: false, nextT: 0, checked: [] })), seenW: [{}, {}], burned: [[], []], holdT: [-9, -9], rinfo: { fwd: 0, fwdRes: '', jig: 0, jigInfo: 0, shift: 0, space: 0, locExec: -1, heardAtk: 0, heardDef: 0, covN: 0, covT: 0, cross: 0, why: '', execT: null, execSet: 0, execUtil: 0, gather: null, lurkCall: 0, fakeBite: 0, rushRead: null, delayUtil: 0 }, firstBlood: false, fkAtk: null, planted: false, feed: [] });
  penalty.fill(0); smokePen[0].fill(0); smokePen[1].fill(0);
  G.lastExit = [-9, -9]; G.utilLog = [];
  G.board = [mkBoard(), mkBoard()]; G.upHeard = [new Set(), new Set()]; G.trail = [0, 1].map(() => ({ list: [], cur: new Map(), rot: null, heads: 0 })); G.call = [null, null]; G.callUrgent = [[], []]; pickIgl(); voiceRound();
  for (const p of G.players) { p.pushFrom = 0; p.pushUntil = 0; p.pushGo = false; p.diveUntil = 0; p.follow = null; p.fireGo = 0; p.fireW = null; p.fireClip = 0; p.smW = null; p.goIn = null; p.mvW = null; p.smkDecT = 0; p.goInT = null; p.tap = null; p.tapT = -9; p.lurk = null; p.hideT = -99; p.tapSay = -1; p.goInX = -99; }
  G.spike = { state: 'none' };
  const aS = shuffle(ATK_SPAWN.slice()), dS = shuffle(DEF_SPAWN.slice());
  for (const p of G.players) {
    const atk = p.team === G.atk;
    resetPlayer(p, atk ? aS[p.idx] : dS[p.idx], atk ? -Math.PI / 2 : Math.PI / 2);
  }
  for (const team of [0, 1]) buy(team);
  G.phase = 'buy'; G.phaseT = RULES.buyTime; G.t = 0;
  G.banner = { text: G.round === 13 ? '换边 · 下半场' : G.round > 24 ? `加时赛 · 第 ${G.round} 回合` : `第 ${G.round} 回合`, sub: `${TEAMS[G.atk].name} 进攻`, team: G.atk, t: G.time };
  log(`第 ${G.round} 回合 · ${TEAMS[G.atk].name} 进攻（${ECON_NAMES[G.brains[G.atk].econ]}） vs ${TEAMS[1 - G.atk].name} 防守（${ECON_NAMES[G.brains[1 - G.atk].econ]}）`, 'big');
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
      if (p.armor < 50 && m() >= 1000) { pay(p, 1000 - (p.armor >= 25 ? 0 : 0)); p.armor = 50; }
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
  // 有钱的队友帮买枪
  if (econ === 'full') {
    for (const p of ps) {
      if (RIFLES.includes(p.weapon)) continue;
      const rich = ps.filter(q => q.money >= 2900).sort((a, b) => b.money - a.money)[0];
      if (rich) { rich.money -= 2900; if (p.weapon === 'viper') p.money += 1600; p.weapon = 'falcon'; say(team, rich, `${p.name}，给你买了把${WEAPONS.falcon.name}`, 'eco'); log(`${rich.name} 给 ${p.name} 买了一把猎隼`, 'eco', team); }
    }
  }
  for (const p of ps) { p.mag = WEAPONS[p.weapon].mag; p.ammo = WEAPONS[p.weapon].reserve; p.dry = false; if (p.weapon !== p.w0) p.pickedW = false; }
}

// 切换地图：重建地形、点位、情报缓存
function loadMap(id) {
  penalty.fill(0); smokePen[0].fill(0); smokePen[1].fill(0); // v18.8 上一张图留下的火和烟，不然会影响这张图的预先计算
  applyMapData(id); buildWallCost(); buildNav(); buildIntelStatic(); buildControlStatic(); resetAimCache();
  SUPP_SPOTS = null; HIDE_SPOTS = null; GAP_HOLDS = null; BLAST = null;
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
      G.mem[G.atk].defStack.A = G.mem[G.atk].defStack.A * 0.6 + (G.brains[1 - G.atk].form[0] - 2) * 0.4;
      G.mem[G.atk].defStack.B = G.mem[G.atk].defStack.B * 0.6 + (G.brains[1 - G.atk].form[2] - 2) * 0.4;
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
    intelStep();
    boardStep();
    commandTick(0); commandTick(1);
    attackTick(G.brains[G.atk], G.atk); unstack(G.atk); duckTick(G.brains[G.atk], G.atk);
    if (G.phase !== 'live') return;
    defenseTick(G.brains[1 - G.atk], 1 - G.atk);
    selfReadTick(G.brains[1 - G.atk], 1 - G.atk);
    supportTick(0); supportTick(1);
    for (const t of [0, 1]) { saveTick(t); inferSavers(t); huntTick(t); blastTick(t); holdTick(t); numbersTick(t); giveTick(t); contestTick(t); tunTick(t); upTick(t); wireTick(t); perchTick(t); }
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
      const fixA = a.planting || a.defusing || a.up || a.climb, fixB = b.planting || b.defusing || b.up || b.climb;
      if (a.team === b.team && !fixA && !fixB) { if (yieldTo(a, b) || yieldTo(b, a)) continue; }
      if (a.team === b.team && !fixA && !fixB) {
        // 两个都在走：推开的方向偏一点，像真人一样侧身错过（都靠右）
        const c = Math.cos(0.6), sn = Math.sin(0.6), rx = ux * c - uy * sn, ry = ux * sn + uy * c;
        a.nudgeT = b.nudgeT = G.time;
        a.x -= rx * k; a.y -= ry * k; pushOutWalls(a);
        b.x += rx * k; b.y += ry * k; pushOutWalls(b);
        continue;
      }
      // v14.2 队友在下包 / 拆包不能动：走过来的人贴着他绕过去，不然正对着走会一直被顶回来
      const w = a.team !== b.team ? 0 : fixA ? passSide(b, a) : passSide(a, b), wx = w ? ux * Math.cos(w) - uy * Math.sin(w) : ux, wy = w ? ux * Math.sin(w) + uy * Math.cos(w) : uy;
      if (!fixA) { a.x -= wx * k; a.y -= wy * k; pushOutWalls(a); }
      if (!fixB) { b.x += wx * k; b.y += wy * k; pushOutWalls(b); }
    }
  }
  easeApart(ps);
  for (const p of ps) countJit(p);
  pairStat(); joinTick();
  utilStep();
  if (G.spike.state === 'carried') { const c = byId(G.spike.carrier); G.spike.x = c.x; G.spike.y = c.y; }
  checkEnd();
}

// v18.4 m 从不能动的队友 s 旁边绕过去走哪一侧：默认靠右，右边是墙就走左边；选好以后贴着他的这段时间不换边，免得来回摆
function passSide(m, s) {
  const o = m.side;
  if (o && o.s === s && G.time - o.t < 0.5) { o.t = G.time; return o.w; }
  const a = Math.atan2(m.y - s.y, m.x - s.x), open = w => [1, 1.8].every(k => walkP(s.x + Math.cos(a + w * k) * 0.55, s.y + Math.sin(a + w * k) * 0.55));
  const w = !open(1) && open(-1) ? -1 : 1;
  m.side = { s, w, t: G.time };
  return w;
}
// 同队：站着的人给路过的队友让路（往路线侧面让开），走路的人不受影响
function yieldTo(s, m) {
  if (s.up || s.climb || s.speed > 0.3 || m.speed < 0.3 || !m.path || !m.path.length) return false;
  const n = m.path[0], dn = D(m, n);
  if (dn < 1e-3) return false;
  const hx = (n.x - m.x) / dn, hy = (n.y - m.y) / dn;
  let nx = -hy, ny = hx;
  // v18.9 给同一个人让路，选好一侧就不换边；站着的人以前每帧重选，会左右来回弹
  const o = s.yl && s.yl.m === m && G.time - s.yl.t < 0.5 ? s.yl : null;
  if (o ? o.nx * nx + o.ny * ny < 0 : (s.x - m.x) * nx + (s.y - m.y) * ny < 0) { nx = -nx; ny = -ny; }
  const off = (s.x - m.x) * nx + (s.y - m.y) * ny, need = 0.46 - off;
  s.nudgeT = G.time;
  if (need <= 0) { s.yl = { m, t: G.time, nx, ny }; return true; }
  const step = Math.min(need, 0.12);
  let tx = s.x + nx * step, ty = s.y + ny * step;
  if (!walkP(tx + nx * 0.3, ty + ny * 0.3)) { tx = s.x - nx * step; ty = s.y - ny * step; if (o && o.flip || !walkP(tx - nx * 0.3, ty - ny * 0.3)) return false; s.yl = { m, t: G.time, nx: -nx, ny: -ny, flip: true }; } // 一侧是墙才换，只换一次
  else s.yl = { m, t: G.time, nx, ny, flip: o && o.flip };
  s.x = tx; s.y = ty; pushOutWalls(s);
  return true;
}
// v18.11 两个站着的队友贴在一起（一起等烟散、看同一条路）：后来的那个慢慢错开一步
const AP_R = 0.85;
function easeApart(ps) {
  const now = G.time, busy = p => p.speed > 0.3 || p.up || p.climb || p.planting || p.defusing || now < p.blindUntil || p.lurk || p.tuck || p.jig || ppOn(p) || canSeeAnyEnemy(p) || inMolly(p);
  const rank = p => (p.task && p.task.hold ? 100 : 0) + p.stillT; // 架着枪的、先站好的不动
  for (const p of ps) {
    const o = p.ap;
    if (o && o.q) {
      const d = D(p, o.q);
      if (busy(p) || d < 0.04 || now > o.end) { p.ap = null; continue; }
      const k = Math.min(1, RULES.walkSpeed * DT / d);
      p.x += (o.q.x - p.x) * k; p.y += (o.q.y - p.y) * k; p.nudgeT = now; pushOutWalls(p);
      continue;
    }
    if (busy(p)) { p.ap = null; continue; }
    const m = ps.find(m => m !== p && m.team === p.team && D(m, p) < AP_R && m.speed < 0.1 && !(m.ap && m.ap.q));
    if (!m) { p.ap = null; continue; }
    if (!o || o.m !== m.id) { p.ap = { m: m.id, next: now + 0.5 }; continue; } // 站定半秒再说，可能只是路过
    if (now < o.next) continue;
    o.next = now + 0.5;
    if (!busy(m) && (rank(p) > rank(m) || rank(p) === rank(m) && p.id < m.id)) continue;
    const q = apartSpot(p, ps);
    if (!q) continue;
    p.ap = { m: m.id, q, end: now + 1.2 }; G.v1811.apart++;
    if (p.task && p.task.kind === 'go' && D(p, p.task.pos) < 0.9) p.task.pos = P(q.x, q.y); // 站位跟着挪，不然又走回来
  }
}
// 往旁边错开到离所有队友 0.9 格以上；原来看得到的方向还得看得到，藏着的还得藏着
function apartSpot(p, ps) {
  const A = p.task && p.task.aim, see = A && losGrid(p.x, p.y, A.x, A.y);
  for (const r of [0.4, 0.6, 0.8, 1, 1.3]) {
    let best = null, bd = 0.9;
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2, q = P(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
      if (!walkP(q.x, q.y) || !bodyFits(p, q) || !clearLine(p.x, p.y, q.x, q.y) || A && losGrid(q.x, q.y, A.x, A.y) !== see) continue;
      if (enemySmokeAt(q.x, q.y, p.team) || G.mollies.some(m => D(q, m) < m.r + 0.3)) continue;
      const d = Math.min(...ps.map(m => m === p || m.team !== p.team ? 9 : D(m, q)));
      if (d > bd) { bd = d; best = q; }
    }
    if (best) return best;
  }
  return null;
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
  // v15 按回合记：下包在前半还是后半、守方架包还是放包，各自赢了多少（留给以后研究下包位置）
  boomEnd(win); // v16.4
  formEnd(win); // v16.5
  { const b = G.brains[G.atk], k = b.plan + '/' + b.site; if (plansOf()) { const o = G.v166.pl[k] = G.v166.pl[k] || [0, 0]; o[0]++; if (win === G.atk) o[1]++; } } // v16.6
  { const V = G.v15.res, put = (k, w) => { const o = V[k] = V[k] || [0, 0]; o[0]++; if (w) o[1]++; }, dk = G.brains[1 - G.atk].dbK;
    if (G.brains[1 - G.atk].goInR === G.round) put('goin', win !== G.atk);
    if (G.planted) put('plant' + (halfAt(G.spike.x, G.spike.y) || '?'), win === G.atk);
    if (G.planted) {
      put(br.ppStyle !== 'in' ? 'out' : 'in', win === G.atk);
      const R = G.brains[1 - G.atk].retake; if (R && R.phase === 'go' && (R.clr || !R.dash)) put(R.clr ? 'rtc' : 'rtd', win !== G.atk);
      if (reason === 'defuse') G.v15[alive(G.atk).length ? 'defLive' : 'defDead']++;
    }
    if (dk) put(dk, win !== G.atk); }
  // 双方复盘记忆
  const am = G.mem[G.atk], dm = G.mem[1 - G.atk];
  for (const k of ['A', 'B']) { am.siteLoss[k] *= 0.8; dm.atkSite[k] *= 0.8; }
  am.lastPlan = br.plan; am.lastResult = win === G.atk ? 'win' : 'loss';
  { const ti = G.teamInfo[1 - G.atk], ta = G.teamInfo[G.atk], ri = G.rinfo;
    ti.fwd += ri.fwd; ti.shift += ri.shift; if (ri.fwdRes === 'kill') ti.fwdKill++; else if (ri.fwdRes === 'death') ti.fwdDeath++; else if (ri.fwdRes === 'info') ti.fwdInfo++;
    ta.space += ri.space; ta.jigInfo += ri.jigInfo; }
  // 防守方记住对手是否喜欢慢默认（决定要不要前顶拿信息），以及前顶是否吃亏
  dm.slow = dm.slow * 0.7 + (br.plan === 'default' ? 0.3 : 0);
  dm.fwdLast = G.rinfo.fwdRes === 'death';
  if (G.rinfo.fwdRes === 'death') dm.fwdLoss += 1; else if (G.rinfo.fwdRes) dm.fwdLoss = Math.max(0, dm.fwdLoss - 0.6);
  dm.fwdLoss *= 0.85;
  contestEnd(win); finishEnd(win);
  // 防守方被假打骗动补位而输：之后几回合补位更谨慎（记忆逐回合淡化）
  dm.fakeBit *= 0.7;
  if (br.plan === 'fake' && G.rinfo.shift > 0 && win === G.atk) dm.fakeBit += 1;
  if (executed) {
    dm.atkSite[site] += 1;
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
