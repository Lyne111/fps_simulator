// ======================= 模拟：实体、感知、对枪、道具 =======================
let G = null;
const FOV_HALF = 0.96; // ~110°
const XHAIR_TOL = 0.33; // 准星在这个角度内算预瞄到（基本功，人人相同）
const XHAIR_ON = 0.2; // 统计用：敌人出现时准星偏差小于这个角度算"准星在位"
const TUNE = { offSurprise: 0.2, holdMul: 0.76, peekAdv: 0.015, defHome: 0.8, knownStop: 0.8, knownRt: 0.88 };
const side = p => (p.team === G.atk ? 'atk' : 'def');
const alive = team => G.players.filter(p => p.alive && p.team === team);
const enemiesOf = p => G.players.filter(q => q.alive && q.team !== p.team);
const matesOf = p => G.players.filter(q => q.alive && q.team === p.team && q !== p);
const byId = id => G.players[id];

function makePlayer(def, team, i) {
  return {
    id: team * 5 + i, team, idx: i, name: def.name, role: def.role, st: def,
    money: RULES.startMoney, weapon: 'pistol', armor: 0, util: {},
    stats: { k: 0, d: 0, a: 0, dmg: 0, fk: 0, plants: 0, defuses: 0, hs: 0, hits: 0, cs: 0, rounds: 0, tr: 0, trd: 0, hw: 0, hl: 0, pw: 0, pl: 0, loud: 0 },
    alive: true, hp: 100, x: 0, y: 0, aim: 0,
  };
}
function resetPlayer(p, pos, facing) {
  for (const key of ['strafeBursts', 'slicePeeks', 'soundMasks', 'antiFlashPlays', 'opBaits']) G.rinfo[key] ??= 0;
  Object.assign(p, {
    own: null, next: null, cm: null, order: null, stall: null, selfRead: -99, fightT: -99,
    laneT: -99, stillAcc: 0, lastLanePos: null, stiffLim: 0, shadeT: -99, reposT: -99,
    holdSite: null, ppRole: null, ppRetT: -99, ctrlZone: null, smkT0: null, smkR: 0, smkDec: null,
    dryBack: null, bfT: -99, waitSmokeT: -9, smokeExitT: -9, wasInSmoke: false,
    postBlindUntil: 0, flashRec: null, blindCover: null, blindFrom: null,
    strafeDir: 0, strafeUntil: 0, strafeTo: null, lastSide: 0, antiFlash: false, hide: null, hideNext: 0,
    soundMask: false, maskUntil: 0, maskCounted: false, baitOpUntil: 0, opPlay: null, opNext: 0,
    coldAngle: null, holdOffset: null, turnCheck: 0, turnNext: 0, spaceNext: 0, yieldUntil: 0, yieldSide: [],
    reBack: null, reBackNext: 0, sliceNext: 0, act: null, actNext: 0, lowNext: 0, lowN: 0, lowDuel: false, soloT: -9, halfT: 0,
    x: pos.x, y: pos.y, aim: facing, alive: true, hp: 100, util: { ...ROLES[p.role].util },
    task: null, path: null, pathGoal: null, pathT: -9, spot: {}, tgtId: -1, lastEnemy: null, trade: null, chase: null,
    utilReq: [], aimFix: null, throwPrep: null, throwHoldUntil: 0, planting: false, plantProg: 0, defusing: false, blindUntil: 0, slowUntil: 0, dashUntil: 0,
    reloadUntil: 0, mag: WEAPONS[p.weapon].mag, ammo: WEAPONS[p.weapon].reserve, dry: false, pick: null, pickT: 0, pickHold: 0, nextShot: 0, spray: 0, lastShotT: -9, trail: [], trailT: 0, stepT: 0,
    speed: 0, intent: '待命', revealedUntil: 0, saving: false, throwUntil: 0, damagedBy: {}, lastHitBy: null, lastHitT: -9, tagUntil: 0, punchUntil: 0, defuseHeard: -99, bf: null, tapReport: -99, tapBurst: -99, escortUntil: 0, escortBudget: 0, escortStart: 0, waitTick: -1, waitKind: null, baitClear: null, rally: null, rallyFrom: null, throwType: null,
    escape: null, scanDir: 0, scanUntil: 0,
    silent: false, switchUntil: 0, bolt: null, dodge: null, baitEnd: 0, tradeEnd: 0, pickupEnd: 0,
    excursion: 0, stuckT: 0, stillT: 0, lastPos: P(pos.x, pos.y), moving: false, roundDmg: 0, roundKills: 0, jig: null, jiggle: null, nextJig: 0, impatientUntil: 0, quiet: false,
    aimLease: null, peekRe: null, split: null, splitT: 0, pre: null, seg: null, co: null, coPath: null, coPts: null, preAimA: null, preAimT: -9, smoothI: null, preSeen: null, xErr: 0, sv: null, hunting: null, blastEsc: false, waitGrp: 0, burn: null, zxN: 0, zxT: -9, pairUntil: 0, hkT: -9, hkK: null,
  });
}

// ---------- 情报 ----------
function mkIntel() { return { c: new Map(), checked: new Map(), ident: new Map(), shots: new Map(), act: [], stack: { A: 0, B: 0 } }; }
// v13.5 报点说出口全队同时听到，没有延迟；延迟只来自每个人自己处理信息（语音、小地图、侦察/绊线、击杀提示都一样）：
// 团队配合越高反应越快，约 0.3–1 秒
const PROC_MAX = 1;
function procDelay(p) { return lerp(PROC_MAX, 0.3, clamp(p.st.team / 100, 0, 1)); }
function reportContact(team, e, src, dist = 0, by = -1) {
  const I = G.intel[team];
  const prev = I.c.get(e.id);
  if (src === 'heard' && prev && prev.src !== 'heard' && G.time - prev.t < 1.2) return;
  // 声音定位有误差：越远越不准
  const err = src === 'heard' ? 0.6 + dist * 0.09 : src === 'shot' ? 0.5 + dist * 0.02 : 0;
  // 同一声枪响只采样一次误差，每个听者都能立刻使用自己的听觉和上板。
  const same = prev?.t === G.time;
  let byMask = by >= 0 ? 1 << by : 0;
  if (same && prev.src === src) {
    if (err > 0) {
      if (byMask && !(prev.byMask & byMask)) {
        prev.byMask |= byMask;
        boardHeard(team, prev.x, prev.y, by, prev.err, prev.src);
      }
      return;
    }
    byMask |= prev.byMask;
  }
  // 同帧的目击不能让只听到枪声的人提前获得精确坐标。
  if (same && err && !prev.anon) {
    const shot = I.shots.get(e.id);
    if (shot?.t === G.time) {
      if (!(shot.byMask & byMask)) boardHeard(team, shot.x, shot.y, by, shot.err, shot.src);
      shot.byMask |= byMask;
      prev.sound = shot;
      return;
    }
    const a = (G.time * 37 + e.id * 13) % (2 * Math.PI);
    const sound = { id:e.id, x:e.x + Math.cos(a)*err, y:e.y + Math.sin(a)*err, t:G.time,
      src, by, byMask, anon:true, err, h:[], hpEst:null, weaponKnown:null };
    ageContact(sound);
    prev.sound = sound;
    I.shots.set(e.id, sound);
    boardHeard(team, sound.x, sound.y, by, sound.err, sound.src);
    return;
  }
  if (src === 'heard' && (!prev || G.time - prev.t > 4)) { G.teamInfo[team].heard++; if (team === G.atk) G.rinfo.heardAtk++; else G.rinfo.heardDef++; }
  // 留着最近 1 秒的旧位置：队友还没处理完最新的，就先用他已经处理完的那条
  const h = prev ? prev.h : [];
  if (prev && (!h.length || prev.t - h[h.length - 1].t >= 0.1)) { prev.h = null; h.push(prev); }
  while (h.length > 1 && G.time - h[1].t > PROC_MAX + 0.05) h.shift();
  const nx = e.x + (err ? rr(-err, err) : 0), ny = e.y + (err ? rr(-err, err) : 0);
  // v13 听到的脚步认不出是谁（anon）：位置能用，身份不能用
  const anon = src === 'heard' || src === 'shot';
  const seen = [...h, prev].findLast(q => q?.src === 'seen' && G.time - q.t < 1.5);
  const inherit = anon ? seen : prev;
  const contact = { id: e.id, x: nx, y: ny, t: G.time, src, by, byMask, sound: same ? (prev.anon ? Object.assign({}, prev, { h: [] }) : prev.sound) : null, anon, err, run: src === 'heard' && e.speed > RULES.walkSpeed + 0.3, h,
    weaponKnown: src === 'seen' ? e.weapon : inherit?.weaponKnown ?? null,
    hpEst: inherit?.hpEst ?? null, bag: src === 'seen' && G.spike.carrier === e.id };
  if (src === 'seen' && (!prev || G.time - prev.t > 2)) G.fx.push({ k: 'call', team, x: nx, y: ny, t: G.time });
  ageContact(contact);
  I.c.set(e.id, contact);
  if (src === 'shot') I.shots.set(e.id, contact);
  if (anon) boardHeard(team, nx, ny, by, err, src);
  else { // v13.3 认出来的人单独记，后来的脚步不会把它盖掉（留几条旧的，新的还没传到队友那里时先用旧的）
    let l = I.ident.get(e.id); if (!l) I.ident.set(e.id, l = []);
    const o = l[l.length - 1];
    if (!o || o.by !== by || o.src !== src || G.time - o.t >= 0.25) { l.push({ x: nx, y: ny, t: G.time, src, by }); if (l.length > 24) l.shift(); }
  }
  if (src === 'seen' && G.phase === 'live' && huntWindow(team) > 0 && huntWindow(team) < 20)
    noteSaver(team, { ...contact, name: e.name, team: e.team, speed: e.speed }, src);
}
// 某个人眼里的这条情报（自己看到听到的立刻知道，队友报的要等自己处理完）
function knownBy(c, p) {
  if (!c) return null;
  const at = G.time - procDelay(p);
  const bit = 1 << p.id;
  if (c.by === p.id || (c.byMask & bit) || c.t <= at) return c;
  if (c.sound?.byMask & bit) return c.sound;
  for (let i = c.h.length - 1; i >= 0; i--) {
    const q = c.h[i];
    if (q.by === p.id || (q.byMask & bit) || q.t <= at) return q;
    if (q.sound?.byMask & bit) return q.sound;
  }
  return null;
}
// 团队决策：以指挥处理完为准
const knownTeam = (c, team) => knownBy(c, byId(G.igl[team]));
function contactsOf(team, maxAge) {
  const out = [];
  for (const c0 of G.intel[team].c.values()) {
    const c = knownTeam(c0, team);
    if (!c || G.time - c.t > maxAge) continue;
    if (!byId(c.id).alive) continue;
    out.push(c);
  }
  return out;
}
function contactsFor(p, maxAge) {
  const out = [];
  for (const c0 of G.intel[p.team].c.values()) {
    const c = knownBy(c0, p);
    if (!c || G.time - c.t > maxAge) continue;
    if (!byId(c.id).alive) continue;
    out.push(c);
  }
  return out;
}

// ---------- 声音 ----------
// 返回是否有敌人听到；ring=false 时不画声波（例如连发的后续子弹）
function maskSound(src, radius, duration, friendlyOnly = false) {
  for (const p of G.players) {
    if (!p.alive || p === src || (friendlyOnly && p.team !== src.team) || D(p, src) > radius) continue;
    if (G.time >= p.maskUntil) p.maskCounted = false;
    p.maskUntil = Math.max(p.maskUntil, G.time + duration);
  }
}
function noise(src, radius, kind, ring = true) {
  if (src.planting) heardAct(src, 'plant', radius);
  if (kind === 'shot') maskSound(src, 10, 1.2, true);
  else if (radius > RULES.stepRadius) maskSound(src, 12, 1.6);
  let heard = false;
  for (const e of G.players) {
    if (!e.alive || e.team === src.team) continue;
    const d = D(e, src);
    if (kind === 'shot' && d < radius && src.weapon === 'longbow' && e.opPlay?.id === src.id)
      e.opPlay.shot = G.time;
    if (d < radius) { heard = true; reportContact(e.team, src, kind, d, e.id); }
  }
  if (ring) {
    const c = heard ? G.intel[1 - src.team].c.get(src.id) : null;
    G.fx.push({ k: 'sound', x: src.x, y: src.y, ex: c?.x, ey: c?.y, t: G.time,
      r: kind === 'shot' ? 9 : radius, team: src.team, kind, heard, id: src.id });
  }
  return heard;
}

// ---------- 视觉 ----------
// 对枪状态：hold 架枪（站定且预瞄到位）/ peek 拉枪（移动中发现，需要急停）/ react 站着但没瞄到（需要甩枪）
function reactionTime(o, t, d, da, kind) {
  const s = o.st;
  let rt = 0.27 - 0.12 * (s.reaction / 100) + rr(-0.02, 0.035);
  const tol = XHAIR_TOL; // 准星摆放容差：基本功，人人相同
  if (da < tol) rt *= kind === 'hold' ? TUNE.holdMul : 0.85;
  else rt += Math.min(da, 2.5) * (0.1 - 0.06 * s.aimD / 100); // 甩枪：动态瞄准
  const c = knownBy(G.intel[o.team].c.get(t.id), o);
  const known = c && (c.src === 'seen' || c.src === 'recon' || c.src === 'wire') && G.time - c.t < 4 && D(c, t) < 2.2; // 精确情报（目视/侦察/绊线），声音不算
  // v12.2 非预瞄位开了枪就暴露：枪声/击杀报出的位置，对一个没处躲、原地不动的人来说就是精确位置
  const offShot = !known && c && c.src === 'shot' && G.time - c.t < 3 && D(c, t) < 2.2 && t.task && t.task.hk === 'off' && D(t, t.task.pos) < 1.5;
  // 急停：60→0.16s 80→0.11s 95→0.07s；已知位置时可以掐准节奏急停（提前枪）
  if (kind === 'peek') rt += (0.3 - 0.24 * (s.stop / 100)) * (known || offShot ? TUNE.knownStop : 1);
  if (known || offShot) rt *= kind === 'peek' ? TUNE.knownRt : 0.9;
  if (t.speed > 2.6 && o.speed < 0.5) rt += TUNE.peekAdv;      // 拉枪者先手
  // v12 非预瞄位：拉枪的人没想到那里有人（准星也不在那），要多愣一下才反应过来；知道位置就没有这个惊讶
  if (kind !== 'hold' && !known && !offShot && da >= tol && t.task && t.task.hk === 'off' && t.speed < 0.3 && D(t, t.task.pos) < 1.5) rt += TUNE.offSurprise;
  if (G.time < o.blindUntil + 0.3) rt += 0.15;
  if (G.time - (o.smokeExitT || -9) < 0.6) rt += 0.06; // 刚出烟：不知道人在哪
  const stress = (o.hp < 45 ? 1 : 0) + (alive(o.team).length === 1 ? 1 : 0);
  rt += stress * 0.04 * (1 - s.comp / 100);
  if (d > 30) rt += 0.04;
  if (o.team !== G.atk && o.speed < 0.3) rt *= TUNE.defHome; // 守方熟悉自己的防守角度
  return Math.max(0.1, rt);
}
function see(o, t, l, d) {
  let vis = false;
  if (l && G.time >= o.blindUntil) {
    const da = Math.abs(adiff(o.aim, ang(o, t)));
    vis = da < FOV_HALF || d < 2.0;
  }
  let sp = o.spot[t.id];
  const sp0 = sp && G.time - sp.last <= 3;
  if (vis) {
    if (!sp || G.time - sp.last > 0.6) {
      const da = Math.abs(adiff(o.aim, ang(o, t)));
      const kind = o.speed > 0.5 || G.time - (o.smokeExitT || -9) < 0.6 ? 'peek' : (o.stillT > 0.4 && da < XHAIR_TOL ? 'hold' : 'react');
      sp = o.spot[t.id] = { first: G.time, last: G.time, ready: G.time + reactionTime(o, t, d, da, kind), vis: true, kind };
      if (!sp0 && G.phase === 'live') { const V = G.v10; if (kind === 'peek') { V.movN++; if (da < XHAIR_ON) V.movOn++; } else if (o.speed < 0.3) { V.holdN++; if (da < XHAIR_ON) V.holdOn++; } }
    }
    sp.last = G.time; sp.vis = true; sp.x = t.x; sp.y = t.y;
    reportContact(o.team, t, 'seen', 0, o.id);
    G.seenW[o.team][t.id] = t.weapon;
  } else if (sp) sp.vis = false;
}
function visionStep() {
  const A = G.players.filter(p => p.alive && p.team === 0), B = G.players.filter(p => p.alive && p.team === 1);
  for (const a of A) for (const b of B) {
    const d = D(a, b);
    const l = d < 60 && los(a, b);
    see(a, b, l, d); see(b, a, l, d);
  }
}

// ---------- 对枪 ----------
// 瞄准能力：站定架枪用静态瞄准，移动/甩枪/打移动目标用动态瞄准
function currentForm(p) {
  return clamp(p.form + p.confidence * (1 - 0.6 * p.st.comp / 100), -4, 4);
}
function aimSkill(p, t) {
  const sp = p.spot[t.id];
  let ws = 0;
  if (p.speed < 0.3) ws = !sp ? 0.45 : sp.kind === 'hold' ? 1 : sp.kind === 'peek' ? 0.15 : 0.45;
  if (t.speed > 1.5) ws *= 0.5;
  return clamp((p.st.aimS * ws + p.st.aimD * (1 - ws) + currentForm(p)) / 100, 0, 1);
}
const LOW_HEAD = 0.8, LOW_BODY = 0.5;
function headShare(p, t, confirmed = false) {
  let hs = 0.1 + 0.32 * aimSkill(p, t);
  if (p.spray === 0) hs *= confirmed ? 1.31 : 1.25;
  if (p.spray > 3) hs *= 0.6;
  return clamp(hs, 0, 0.8);
}
function hitChance(p, t, d, w, confirmed = false, low = coverBetween(p, t)) {
  const a = aimSkill(p, t);
  let pc = w.acc * (0.3 + 0.7 * a);
  pc *= 1 / (1 + Math.pow(d / (w.eff * (0.75 + 0.5 * a)), 2));
  if (p.spray > 0) pc /= 1 + p.spray * w.recoil * (1.25 - a);
  // 无甲中弹的短暂抖动随时间衰减，心态影响恢复期间的精度。
  if (G.time < p.punchUntil) pc *= 1 - (p.punchUntil - G.time) / 0.24 * (0.4 - 0.2 * p.st.comp / 100);
  if (p.speed > 2.4) pc *= w.runPen; else if (p.speed > 0.6) pc *= 0.55 + 0.45 * w.runPen;
  if (t.speed > 2.4) pc *= 0.9;
  if (t.jiggle && G.time < t.jiggle.until) pc *= 0.45; // 小拉：一闪而过很难打中
  if (t.dashUntil > G.time) pc *= 0.6;
  if (low) { const s = headShare(p, t, confirmed); pc *= LOW_HEAD * s + LOW_BODY * (1 - s); }
  if (G.time < p.blindUntil) pc *= 0.08;
  if (p.stillT > 0.8) pc *= 1.12;                                  // 站定架枪，准星更稳
  else if (p.stillT < 0.2) pc *= 0.7 + 0.28 * (p.st.stop / 100);  // 刚急停：急停越好越准
  const stress = (p.hp < 40 ? 1 : 0) + (alive(p.team).length === 1 ? 1 : 0);
  pc *= 1 - stress * 0.07 * (1 - p.st.comp / 100);
  if (confirmed) pc *= 1.05;
  return clamp(pc, 0.02, 0.96);
}
// 换弹：从备弹里补；备弹打光就是"没子弹"
function startReload(p) {
  if (p.reloadUntil) return;
  if (p.ammo > 0) p.reloadUntil = G.time + WEAPONS[p.weapon].reload;
  else if (p.mag <= 0 && !p.dry) { p.dry = true; G.v9.dry++; log(`${p.name} 的${WEAPONS[p.weapon].name}没子弹了`, 'call', p.team); }
}
function finishReload(p) {
  const w = WEAPONS[p.weapon], take = Math.min(w.mag - p.mag, p.ammo);
  p.mag += take; p.ammo -= take; p.reloadUntil = 0;
}
// 连发间隔和后坐力恢复使用同一个阈值，避免停枪后仍累积散布。
function recoilReset(w) {
  return w.type === 'smg' ? 0.30 : w.type === 'rifle' ? 0.32 : 0.38;
}
function pushTracer(p, tx, ty, hit, head, type) {
  if (!hit && !losGrid(p.x, p.y, tx, ty)) {
    const L = D2(p.x, p.y, tx, ty), a = Math.atan2(ty - p.y, tx - p.x);
    // rayHit 按步长采样，二分退到墙面前，也处理擦过墙角的短遮挡。
    let lo = 0, hi = rayHit(p.x, p.y, a, L) / L;
    while ((hi - lo) * L > 0.001) {
      const k = (lo + hi) / 2;
      if (losGrid(p.x, p.y, lerp(p.x, tx, k), lerp(p.y, ty, k))) lo = k;
      else hi = k;
    }
    tx = lerp(p.x, tx, lo); ty = lerp(p.y, ty, lo);
  }
  G.fx.push({ k: 'tracer', id: p.id, x1: p.x, y1: p.y, x2: tx, y2: ty, t: G.time, hit, head, team: p.team, type });
}
function fire(p, t, confirm = false) {
  const w = WEAPONS[p.weapon];
  if (G.time - p.lastShotT >= recoilReset(w)) p.spray = 0; else p.spray++;
  p.lastShotT = G.time;
  p.nextShot = G.time + 1 / w.rate;
  p.mag--;
  if (p.mag <= 0) startReload(p);
  noise(p, 45, 'shot', p.spray === 0);
  const d = D(p, t);
  // 确认收益仅本次射击有效，转火连喷和盲射不继承。
  const confirmed = confirm && p.spray === 0 && p.speed < 0.6;
  const low = coverPoint(p, t);
  const hc = hitChance(p, t, d, w, confirmed, low);
  const roll = rng(), hit = roll < hc;
  if (low) t.halfT = G.time + 0.9;
  let tx = t.x, ty = t.y, head = false;
  if (hit) {
    let hs = headShare(p, t, confirmed);
    if (low) hs = LOW_HEAD * hs / (LOW_HEAD * hs + LOW_BODY * (1 - hs));
    head = rng() < hs;
    let dmg = head ? w.head : w.body;
    if (d > w.eff * 1.2) dmg = Math.round(dmg * w.falloff);
    p.stats.hits++; if (head) p.stats.hs++;
    damage(t, dmg, p, head, w.name);
  } else {
    const off = rr(0.6, 1.8) * (rng() < 0.5 ? -1 : 1), a = ang(p, t) + Math.PI / 2;
    tx += Math.cos(a) * off; ty += Math.sin(a) * off;
    // 仍抽取普通脱靶偏移，保持观战效果与模拟随机序列隔离。
    if (low && roll < hitChance(p, t, d, w, confirmed, false)) {
      tx = low.x; ty = low.y;
      const vis = [0, 1].map(team => team === p.team || teamLos(team, tx, ty));
      G.fx.push({ k: 'lowhit', x: tx, y: ty, t: G.time, vis });
    }
  }
  pushTracer(p, tx, ty, hit, head, w.type);
  if (w.type === 'sniper' && !p.saving && !p.blastEsc) {
    const back = flashCover(p, t, null);
    if (back && clearLine(p.x, p.y, back.x, back.y) && !losGrid(back.x, back.y, t.x, t.y)) {
      p.bolt = { back, until: p.nextShot - 0.12, angle: ang(p, t) };
      G.rinfo.bolt = (G.rinfo.bolt || 0) + 1;
    }
  }
  if (hit && t.alive) { // 未命中只能通过声音感知
    t.lastHitBy = p.id; t.lastHitT = G.time;
  }
}
// 盲射烟里：只有人真的在声音位置附近才可能打中，命中率很低、不爆头
// 被闪后找最近的掩体：对闪光位置、投掷者和已知敌人都没有视线
// 只用本人收到的报点，未知投手时朝可见的来向复瞄。
function flashThreat(p, pr) {
  const own = knownBy(G.intel[p.team].c.get(pr.owner), p);
  const near = own && G.time - own.t < 3 && byId(own.id).alive ? own :
    contactsFor(p, 3).filter(c => D(c, pr) < 12).sort((a, b) => D(a, pr) - D(b, pr) || a.id - b.id)[0];
  if (near) return { from: P(near.x, near.y), aim: P(near.x, near.y) };
  for (const k of [0.6, 0.75, 0.9]) {
    const q = P(lerp(pr.x0, pr.x, k), lerp(pr.y0, pr.y, k));
    if (los(p, q)) return { from: null, aim: q };
  }
  return { from: null, aim: P(pr.x, pr.y) };
}
function flashCover(p, from, thrower) {
  const th = [P(from.x, from.y)].concat(contactsFor(p, 3).filter(c => D(c, p) < 30).map(c => P(c.x, c.y)));
  if (thrower) th.push(P(thrower.x, thrower.y));
  let best = null, bd = 99, part = null, pd = 99;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = Math.floor(p.x) + dx + 0.5, y = Math.floor(p.y) + dy + 0.5, d = Math.hypot(x - p.x, y - p.y);
    if (d > 3.6 || d >= bd || !walkP(x, y) || losGrid(x, y, from.x, from.y) || !clearLine(p.x, p.y, x, y)) continue;
    if (th.some(t => losGrid(x, y, t.x, t.y))) { if (d < pd) { pd = d; part = { x, y, open: true }; } continue; }
    bd = d; best = P(x, y);
  }
  return best || part;
}
function fireBlind(p, c) {
  const w = WEAPONS[p.weapon];
  if (G.time - p.lastShotT >= recoilReset(w)) p.spray = 0; else p.spray++;
  p.lastShotT = G.time; p.nextShot = G.time + 1 / w.rate; p.mag--;
  if (p.mag <= 0) startReload(p);
  noise(p, 45, 'shot', p.spray === 0);
  // 先确定散布落点，再做命中检测；断拆没有目标 ID。
  const sweep = p.bf.spike;
  const at = sweep ? P(c.x + rr(-0.85, 0.85), c.y + rr(-0.85, 0.85)) : c;
  const e = sweep ? alive(1 - p.team).find(q => D(q, at) < 0.48 && losGrid(p.x, p.y, q.x, q.y)) : byId(p.bf.id);
  let hit = false;
  if (e && e.alive && D(e, c) < 1.5) {
    const d = D(p, e);
    hit = rng() < hitChance(p, e, d, w) * (sweep ? 0.5 : 0.2);
    if (hit) { e.smokeShotT = G.time; p.stats.hits++; damage(e, d > w.eff * 1.2 ? Math.round(w.body * w.falloff) : w.body, p, false, w.name); }
  }
  const off = rr(-1.2, 1.2), a = ang(p, c) + Math.PI / 2;
  pushTracer(p, sweep ? at.x : c.x + (hit ? 0 : Math.cos(a) * off),
    sweep ? at.y : c.y + (hit ? 0 : Math.sin(a) * off), hit, false, w.type);
}
function damage(t, dmg, src, head, wname) {
  if (!t.alive) return;
  const gun = src && WEAPONS[src.weapon] && wname === WEAPONS[src.weapon].name;
  if (gun && dmg < t.hp + t.armor) {
    t.tagUntil = G.time + (dmg >= 40 ? 0.26 : 0.18);
    if (!t.armor) t.punchUntil = G.time + 0.24;
    G.rinfo.tags = (G.rinfo.tags || 0) + 1;
  }
  if (gun)
    G.fx.push({ k: 'impact', vis: [0, 1].map(T => teamSpots(T, t)), t: G.time, x: t.x, y: t.y, armor: t.armor > 0, head });
  let rem = dmg;
  const real = Math.min(dmg, t.hp + t.armor);
  if (t.armor > 0) { const ab = Math.min(t.armor, rem); t.armor -= ab; rem -= ab; }
  t.hp -= rem;
  if (src) {
    src.stats.dmg += Math.min(real, 150); src.roundDmg += Math.min(real, 150);
    t.damagedBy[src.id] = G.time;
    if (gun && t.spot[src.id]?.vis) G.seenW[t.team][src.id] = src.weapon;
  }
  if (head) G.fx.push({ k: 'hs', x: t.x, y: t.y, t: G.time });
  if (t.hp <= 0) kill(t, src, head, wname);
}
function tradeEstimate(m, src, t) {
  const sp = m.spot[src.id];
  if (sp?.vis) return P(sp.x, sp.y);
  const rec = knownBy(G.intel[m.team].c.get(src.id), m);
  if (!rec || G.time - rec.t >= 0.5) return P(t.x, t.y);
  // 只沿已收到的声源或目击方向估计，截到第一堵墙前。
  const a = ang(t, rec);
  // 旧目击只给出移动范围，先架住靠近阵亡点的一侧。
  const uncertainty = rec.anon ? 0 : Math.min(1.5, (G.time - rec.t) * RULES.walkSpeed);
  const d = Math.min(Math.max(0.3, D(t, rec) - uncertainty), Math.max(0.3, rayHit(t.x, t.y, a, 24) - 0.35));
  return P(t.x + d * Math.cos(a), t.y + d * Math.sin(a));
}
function kill(t, src, head, wname) {
  if (t.defusing) {
    G.rinfo.defStop = (G.rinfo.defStop || 0) + 1;
    stopDefuse(t);
  }
  t.alive = false; t.hp = 0; t.planting = false; t.defusing = false;
  if (G.phase === 'live') { // v12：架枪位的击杀/阵亡、击杀后 2 秒内被补、暴露后原地再拉被打死
    const V = G.v12;
    if (src && src.team !== t.team && src.task && src.task.hold && src.task.hk && D(src, src.task.pos) < 1.5) { V.hk[src.task.hk]++; src.hkT = G.time; src.hkK = src.task.hk; }
    if (t.task && t.task.hold && t.task.hk && D(t, t.task.pos) < 1.5) { V.hd[t.task.hk]++; if (G.time - t.hkT < 2 && t.hkK) V.tr[t.hkK]++; }
    if (t.burn && src && t.burn.by === src.id && t.burn.lost && D(t, t.burn.at) < 2) V.repeekD++;
  }
  t.stats.d++;
  let isTrade = false;
  if (src && src.team !== t.team) {
    src.stats.k++; src.roundKills++;
    src.confidence = Math.min(3, src.confidence + 0.85);
    src.money = Math.min(RULES.maxMoney, src.money + RULES.killBonus);
    if (!G.firstBlood) { G.firstBlood = true; src.stats.fk++; G.fkAtk = src.team === G.atk; }
    for (const id in t.damagedBy) {
      const q = byId(+id);
      if (q !== src && q.team !== t.team && G.time - t.damagedBy[id] < 6) q.stats.a++;
    }
    // 补枪统计：击杀了刚杀死自己队友的人
    boardKill(t, src);
    for (const e of G.kills) if (e.k === t.id && e.vt === src.team && G.time - e.t < 3 && !e.traded) { e.traded = true; isTrade = true; byId(e.v).stats.trd++; if (e.entry) G.v13.entry.traded++; }
    if (isTrade) { src.stats.tr++; src.tradeEnd = G.time + 0.85; if (G.phase === 'live') sayOnce(src.team, src, '补了！', 'trade', 'traded', 2); }
    G.kills.push({ k: src.id, v: t.id, vt: t.team, t: G.time, traded: false, blind: G.time < t.blindUntil + 0.3 });
    // v13.7 统计：开打后第一个倒下的进攻方，有没有队友当时就能看到击杀者
    const ex = t.team === G.atk && G.phase === 'live' && G.brains[t.team].phase === 'exec' ? G.brains[t.team].exec : null;
    if (ex && !ex.down) { ex.down = G.kills[G.kills.length - 1].entry = true; G.v13.entry.n++; if (alive(t.team).some(m => losGrid(m.x, m.y, src.x, src.y))) G.v13.entry.seen++; }
    // 对枪统计：架枪 vs 拉枪
    const ks = src.spot[t.id], vs = t.spot[src.id];
    const kk = ks ? ks.kind : 'react', vk = vs ? vs.kind : 'none';
    if (kk === 'hold') src.stats.hw++; else if (kk === 'peek') src.stats.pw++;
    if (vk === 'hold') t.stats.hl++; else if (vk === 'peek') t.stats.pl++;
    if (kk === 'hold' && vk === 'peek') { G.duel.n++; G.duel.hw++; }
    else if (kk === 'peek' && vk === 'hold') G.duel.n++;
    const supK = src.task && src.task.supp && G.time - src.task.supp < 8;
    if (supK) G.teamInfo[src.team].suppK++;
    const thruSmoke = G.time - (t.smokeShotT || -9) < 0.05;
    const exitSmoke = G.time - (t.smokeExitT || -9) < 1.2;
    if (thruSmoke) src.stats.bfk = (src.stats.bfk || 0) + 1;
    if (exitSmoke) t.stats.exitD = (t.stats.exitD || 0) + 1;
    t.flashRec = null;
    if (G.phase === 'live') { // v10 统计：阵亡时同时有几条敌方枪线；一打多的击杀/阵亡
      const ne = G.players.filter(e => e.alive && e.team !== t.team && los(e, t)).length;
      G.v10.expo[Math.min(3, ne)]++;
      if (visibleEnemyCount(t) >= 2) G.v10.multiD++;
      if (visibleEnemyCount(src) >= 1) G.v10.multiK++;
    }
    t.killedHow = thruSmoke ? '穿烟' : exitSmoke ? '出烟' : isTrade ? '补枪' : supK ? '支援' : G.time < t.blindUntil ? '闪光' : kk === 'hold' ? '架枪' : kk === 'peek' ? '拉枪' : '';
    G.kills[G.kills.length - 1].how = t.killedHow;
    if (!G.khow) G.khow = {};
    G.khow[t.killedHow || '-'] = (G.khow[t.killedHow || '-'] || 0) + 1;
    if (G.time < t.blindUntil + 0.3) G.khow.blindDeath = (G.khow.blindDeath || 0) + 1;
    // 枪声已由 noise 按听距上报，击杀播报只提供武器和身份。
    let logged = false;
    for (const m of alive(t.team)) {
      if (D(m, t) > 18 || m.planting || m.defusing || m.saving || m.blastEsc) continue;
      const est = navGoal(tradeEstimate(m, src, t));
      const dec = tradeDecision(m, src, t, est);
      m.trade = { x: est.x, y: est.y, t0: G.time, re: false, vx: t.x, vy: t.y, id: src.id, until: G.time + (dec.act === 'swing' ? 2.5 : 3.5), aimOnly: dec.act !== 'swing', act: dec.act };
      if (dec.act === 'fall') { const r = retreatPoint(m, est); m.trade.back = r; }
      if (!logged && (dec.act !== 'swing' || rng() < 0.5)) { logged = true; if (!canSeeAnyEnemy(m) && !stalled(m)) voiceTrade(m, dec.act); log(`${m.name} ${dec.why}`, 'trade', m.team); }
    }
  }
  G.feed.unshift({ k: src ? src.name : wname === '爆炸' ? '炸弹' : '燃烧', kt: src ? src.team : -1, v: t.name, vt: t.team, w: wname || '', head, t: G.time, trade: isTrade, smoke: G.time - (t.smokeShotT ?? -9) < 0.05, blind: !!src && G.time < src.blindUntil, how: t.killedHow || '' });
  t.killedHow = '';
  if (G.feed.length > 6) G.feed.pop();
  const known = [0, 1].map(team => teamSpots(team, t));
  G.fx.push({ k: 'death', x: t.x, y: t.y, t: G.time, team: t.team, vis: known.slice() });
  G.corpses.push({ known, x: t.x, y: t.y, team: t.team, aim: t.aim });
  // 掉枪：带着剩下的子弹留在原地（换弹到一半的算换完）
  if (t.reloadUntil) finishReload(t);
  if (t.mag + t.ammo > 0) G.drops.push({ known: known.slice(), id: G.dropSeq++, w: t.weapon, mag: t.mag, ammo: t.ammo, x: t.x, y: t.y, from: t.name, claim: -1 });
  if (src && src.pickedW && src.team !== t.team) G.v9.pickK++;
  if (t.saving && src && src.team !== t.team && G.phase === 'live') {
    G.v11.conf++; G.v11.confW[t.weapon] = (G.v11.confW[t.weapon] || 0) + 1; if (src.hunting) G.v11.huntKill++;
    log(`${src.name} 缴了 ${t.name} 的${WEAPONS[t.weapon].name}${src.hunting ? '（搜到了）' : ''}`, 'kill', src.team);
  }
  if (t.hunting && src && src.saving) { G.v11.huntDeath++; log(`${t.name} 去搜人反被保枪的 ${src.name} 打死`, 'kill', src.team); }
  t.hunting = null;
  if (t.pick && !t.pick.quick) G.v9.pickDie++;
  if (src && src.team !== t.team) { // A 区 ↔ B 区之间的击杀（两点间对枪）
    const side = q => { const z = zoneName(q.x, q.y); return /A/.test(z) && !/B/.test(z) ? 1 : /B/.test(z) && !/A/.test(z) ? 2 : 0; };
    const a = side(src), b = side(t); if (a && b && a !== b) G.v9.xsite = (G.v9.xsite || 0) + 1;
  }
  if (G.spike.state === 'carried' && G.spike.carrier === t.id) {
    G.spike.known = [G.atk === 0, G.atk === 1];
    G.spike.state = 'dropped'; G.spike.carrier = -1; G.spike.x = t.x; G.spike.y = t.y;
    log(`${t.name} 阵亡，炸弹掉落在 ${zoneName(t.x, t.y)}`, 'spike', G.atk);
  }
  if (G.spike.defuser === t.id) G.spike.defuser = null;
}

// 补枪权衡：拉出补枪 / 架住出口 / 后撤
function tradeDecision(m, k, victim, est) {
  if (m.spot[k.id] && m.spot[k.id].vis) return { act: 'swing', why: `已在对枪 ${k.name}` };
  if (stalled(m)) return { act: 'hold', why: `听指挥不对枪，架住 ${k.name} 的出口` };
  const now = G.time;
  const reasons = [];
  let sc = 0.35 + 0.35 * m.st.team / 100 + 0.15 * m.st.aggr / 100;
  // 击杀者准星还对着阵亡的队友：补枪者拉出时对方要转身
  const committed = Math.abs(adiff(ang(est, victim), ang(est, m))) > 0.6;
  if (committed) sc += 0.2;
  if (G.intel[m.team].low?.[k.id]?.sent) { sc += 0.15; reasons.push('队友报伤'); }
  if (G.utilLog.some(u => u.team === m.team && u.type === 'flash' && now - u.t < 1.2 && D(u, est) < UTIL.flash.range)) {
    sc += 0.3; reasons.push('刚闪过');
  }
  if (m.hp < 40) sc -= 0.3;
  sc += (m.st.aimD - 75) / 100;
  const gun = WEAPONS[knownBy(G.intel[m.team].c.get(k.id), m)?.weaponKnown];
  if (WEAPONS[m.weapon].type === 'pistol' && gun && gun.type !== 'pistol') sc -= 0.15;
  // v12.3 能不能补上看角度：几步之内能不能拉出看到击杀者的角度
  const ta = tradeAngle(m, est);
  if (m.task?.execute && D(m, victim) < 7 && ta <= 3.2 && m.hp >= 40 && m.id !== G.spike.carrier) {
    sc += 0.25; reasons.push('跟进补枪');
  }
  if (ta === Infinity) sc -= 0.6; else if (ta > 2.5) sc -= 0.2;
  // 交叉火力：击杀者附近还有其他已知敌人
  const cross = contactsFor(m, 3).filter(c => c.id !== k.id && D(c, est) < 9).length;
  sc -= cross * 0.28;
  const mates = alive(m.team).length, foes = alive(k.team).length;
  const planted = G.spike.state === 'planted';
  let hold = null;
  if (planted && m.team === G.atk) { sc -= 0.35; hold = '已下包，时间在我们这边，架住等对方来拆'; }
  else if (!planted && m.team !== G.atk && mates < foes) { sc -= 0.25; hold = '人数劣势，不拉，架住等对方推进'; }
  else if (mates === 1) { sc -= 0.3; hold = '最后一人，不急着拉，架住等机会'; }
  if (m.team === G.atk && G.spike.state === 'carried' && G.spike.carrier === m.id) { sc -= 0.3; hold = hold || '背着炸弹，不冒险拉'; }
  if (sc < 0.5 && cross < 2 && rng() < (1 - m.st.disc / 100) * 0.35) return { act: 'swing', why: `没忍住，冲动拉出补枪 → ${k.name}` };
  if (sc >= 0.5) return { act: 'swing', why: `拉出补枪 → ${k.name}${reasons.length ? '（' + reasons.join('、') + '）' : committed ? '（对方刚击杀，准星应还在队友那）' : ''}` };
  if (cross >= 2 && D(m, est) < 8 && m.hp < 70) return { act: 'fall', why: `判断拉出去会被交叉火力，后撤` };
  if (cross >= 1 && !hold) return { act: 'hold', why: `看到击杀者 ${k.name} 身边还有人，拉出去容易被交叉，选择架住出口` };
  return { act: 'hold', why: hold || (ta === Infinity ? `角度拉不出来补不上，架住 ${k.name} 的出口` : `选择架住 ${k.name} 的出口`) };
}

// ---------- 道具 ----------
// 箱子和低墙可以越过，实墙必须绕行。复用视线逐格遍历，避免漏掉墙角。
const solidWall = t => t === T_WALL;
const arcClear = (ax, ay, bx, by) => losGrid(ax, ay, bx, by, solidWall);
function mollyRoute(p, at) {
  const d = D(p, at);
  if (d > 19 || !walkP(at.x, at.y)) return null;
  if (losGrid(p.x, p.y, at.x, at.y)) return { mode: 'direct', len: d };
  if (arcClear(p.x, p.y, at.x, at.y)) return { mode: 'arc', len: d };
  const path = mollyPath(p, at), pLen = pathLen(p, path);
  if (pLen > d * 1.6 + 2 || multiWallThrow(p, at, pLen)) return null;
  for (const w of path.slice(0, 2)) {
    const len = D(p, w) + D(w, at);
    if (len <= 19 && arcClear(p.x, p.y, w.x, w.y) && arcClear(w.x, w.y, at.x, at.y))
      return { mode: 'bank', via: w, len };
  }
  return null;
}
// 只缓存昂贵的绕角寻路，按半格量化：半格总在同一格内，不会跨墙共用。
// 寻路代价随 NAV_TEAM 的烟区变化，一并计入键。弹道和墙数仍按精确坐标逐次核验；缓存随换图、开局和燃烧/烟变化清空。
function mollyPath(p, at) {
  const q = v => Math.floor(v * 2);
  const key = (((q(p.x) * 512 + q(p.y)) * 512 + q(at.x)) * 512 + q(at.y)) * 3 + NAV_TEAM + 1;
  let path = mollyCache.get(key);
  if (path === undefined) { path = findPath(p, at); mollyCache.set(key, path); }
  return path;
}
const legalMolly = (p, at) => !!mollyRoute(p, at);
const canDeploy = (p, type) => G.time >= p.dashUntil && (G.time >= p.throwUntil ||
  (type === 'smoke' && p.role === 'ctrl' && p.throwType === 'smoke'));
// 独立核验最终落点，避免把相邻的实墙格当作多堵墙。
function multiWallThrow(p, to, pLen) {
  const n = Math.ceil(D(p, to) * 5);
  let walls = 0, inside = false;
  for (let i = 1; i < n; i++) {
    const x = lerp(p.x, to.x, i / n), y = lerp(p.y, to.y, i / n);
    const solid = grid[(y | 0) * MW + (x | 0)] === T_WALL;
    if (solid && !inside) walls++;
    inside = solid;
  }
  return walls >= 2 && (pLen ?? pathLen(p, mollyPath(p, to))) > D(p, to) * 1.6;
}
function throwUtil(p, type, target, why = 'other') {
  let route = type === 'molly' && mollyRoute(p, target);
  if (!p.util[type] || p.reloadUntil > G.time || !canDeploy(p, type) ||
      (type === 'molly' && !route)) return false;
  const info = G.rinfo;
  info.util[type] = (info.util[type] || 0) + 1;
  if (p.reloadUntil > G.time) info.reloadThrow++;
  p.util[type]--;
  if (type === 'dash') { p.bf = null; p.strafeDir = 0; p.dashUntil = G.time + UTIL.dash.dur; return true; }
  const err = (1 - p.st.util / 100) * 2 + 0.25 + (route?.mode === 'bank' ? 0.35 : route?.mode === 'arc' ? 0.15 : 0);
  const a = rng() * Math.PI * 2, e = rng() * err;
  let to = P(target.x + Math.cos(a) * e, target.y + Math.sin(a) * e);
  if (!walkP(to.x, to.y)) { const [nx, ny] = nearestWalk(to.x, to.y); to = P(nx + 0.5, ny + 0.5); }
  if (route) {
    const adjusted = mollyRoute(p, to);
    if (adjusted) route = adjusted;
    else to = P(target.x, target.y);
  }
  p.throwType = type;
  p.throwUntil = G.time + 0.45;
  if (type === 'wire') { placeWire(p, to); return true; }
  const d = route ? route.len : D(p, to);
  const extra = route?.mode === 'bank' ? 0.25 : route?.mode === 'arc' ? 0.1 : 0;
  if (route) {
    info.mollyMode[route.mode]++;
    info.mollyBy[why] = (info.mollyBy[why] || 0) + 1;
    if (multiWallThrow(p, to)) info.mollyMultiWall++;
  }
  G.projs.push({ type, why, team: p.team, owner: p.id, x0: p.x, y0: p.y, x: to.x, y: to.y, t0: G.time, t1: G.time + 0.25 + d / 16 + extra, via: route?.via });
  return true;
}
function placeWire(p, at) {
  // 沿与通道垂直方向拉线
  const dir = p.wireDir || P(0, 1);
  const px = -dir.y, py = dir.x;
  let a = P(at.x, at.y), b = P(at.x, at.y);
  for (let k = 0; k < 6; k += 0.2) { const x = at.x + px * k, y = at.y + py * k; if (!walkP(x, y)) break; a = P(x, y); }
  for (let k = 0; k < 6; k += 0.2) { const x = at.x - px * k, y = at.y - py * k; if (!walkP(x, y)) break; b = P(x, y); }
  G.wires.push({ known: [p.team === 0, p.team === 1], team: p.team, owner: p.id, a, b, on: true });
}
function landProj(pr) {
  const o = byId(pr.owner);
  (G.utilLog || (G.utilLog = [])).push({ known: [0, 1].map(t => t === pr.team || !!teamSense(t, pr.x, pr.y, pr.type === 'smoke')), type: pr.type, x: pr.x, y: pr.y, t: G.time, team: pr.team });
  if (pr.type === 'smoke') maskSound(pr, 12, 1.4);
  if (pr.type === 'smoke' || pr.type === 'molly') {
    const smoke = pr.type === 'smoke', u = UTIL[pr.type];
    const known = [0, 1].map(T => T === pr.team || teamSense(T, pr.x, pr.y, smoke) > 0);
    const area = { x: pr.x, y: pr.y, r: u.r, t0: G.time, t1: G.time + u.dur, team: pr.team, known };
    if (smoke) G.smokes.push({ ...area, on: true });
    else G.mollies.push({ ...area, owner: pr.owner });
    updatePenalty();
  } else if (pr.type === 'flash') {
    const vis = [0, 1].map(T => T === pr.team ? 2 : teamSense(T, pr.x, pr.y));
    G.fx.push({ k: 'flash', team: pr.team, x: pr.x, y: pr.y, t: G.time, vis });
    let hits = 0;
    for (const p of G.players) {
      if (!p.alive) continue;
      const d = D(p, pr);
      if (d > UTIL.flash.range || !los(p, pr)) continue;
      const da = Math.abs(adiff(p.aim, ang(p, pr)));
      if (da > 1.1) {
        if (p.dodge?.pr === pr) G.rinfo.dodged = (G.rinfo.dodged || 0) + 1;
        continue;
      }
      let dur = UTIL.flash.blind * (1 - (da / 1.1) * 0.55) * (1 - d / UTIL.flash.range * 0.3);
      if (p.team === pr.team) dur *= 0.3;
      else dur *= 1 - 0.18 * (p.st.sense / 100) * rng();
      if (dur > 0.35) {
        p.blindUntil = Math.max(p.blindUntil, G.time + dur);
        p.spot = {};
        if (p.team !== pr.team) {
          // 被闪：记下威胁方向，找最近的掩体（对闪光位置和已知敌人都没有视线）
          p.blindDur = dur; p.blindStart = G.time; p.blindJit = 0; p.blindJitT = 0;
          const F = flashThreat(p, pr);
          const best = flashCover(p, pr, F.from);
          p.blindCover = best; p.blindFrom = F.aim;
          if (!G.fl) G.fl = { n: 0, cover: 0, surv: 0, hold: 0, holdSurv: 0 };
          G.fl.n++; if (best) G.fl.cover++;
          p.flashRec = { held: p.speed < 0.5, until: p.blindUntil };
          if (p.flashRec.held) G.fl.hold++;
        }
        if (p.team !== pr.team) hits++;
      }
    }
    const row = G.rinfo.flashBy[pr.why] ||= [0, 0, 0];
    row[0]++;
    if (!hits) row[1]++;
    row[2] += hits;
    if (hits && o) log(`${o.name} 的闪光致盲了 ${hits} 名敌人`, 'util', o.team);
  } else if (pr.type === 'recon') {
    G.recons.push({ x: pr.x, y: pr.y, team: pr.team, owner: pr.owner, pulses: [G.time + 0.5, G.time + 2.2], t0: G.time });
  }
}
function updatePenalty() {
  mollyCache.clear();
  penalty.fill(0);
  for (const m of G.mollies) {
    const r = m.r + 0.5;
    for (let y = Math.floor(m.y - r); y <= m.y + r; y++) for (let x = Math.floor(m.x - r); x <= m.x + r; x++) {
      if (x < 0 || y < 0 || x >= MW || y >= MH) continue;
      if (D2(x + 0.5, y + 0.5, m.x, m.y) < r) penalty[y * MW + x] = 25;
    }
  }
  smokePen[0].fill(0); smokePen[1].fill(0);
  for (const m of G.smokes) {
    if (!m.on) continue;
    m.known ??= [0, 1].map(t => t === m.team || teamSense(t, m.x, m.y, true) > 0);
    m.mapped = m.known[1 - m.team];
    const r = m.r;
    for (let y = Math.floor(m.y - r); y <= m.y + r; y++) for (let x = Math.floor(m.x - r); x <= m.x + r; x++) {
      if (x < 0 || y < 0 || x >= MW || y >= MH) continue;
      if (D2(x + 0.5, y + 0.5, m.x, m.y) < r) { const i = y * MW + x; if (m.mapped) smokePen[1 - m.team][i] = 60; smokePen[m.team][i] = Math.max(smokePen[m.team][i], 25); }
    }
  }
  // 只强制重算受新封锁影响的路线，远处道具不应使所有人同时换路。
  for (const p of G.players) {
    if (!p.alive || !p.path?.length) continue;
    let from = p;
    for (const q of p.path) {
      const blocked = m => m.known[p.team] && m.team !== p.team &&
        segDist(m.x, m.y, from.x, from.y, q.x, q.y) < m.r + 0.3;
      if (G.mollies.some(blocked) || (!smokeOK(p) && G.smokes.some(m => m.on && blocked(m)))) {
        repath(p); break;
      }
      from = q;
    }
  }
}
// 规划只用本队已感知的烟。射线、视野判定仍按实际烟体。
function knownSmokeBlocks(team, a, b) {
  return D(a, b) >= 1.4 && G.smokes.some(s => s.on && s.known[team] &&
    segDist(s.x, s.y, a.x, a.y, b.x, b.y) < s.r * 0.9);
}
function enemySmokeAt(x, y, team) {
  for (const s of G.smokes) if (s.on && s.known[team] && s.team !== team && D2(x, y, s.x, s.y) < s.r * 0.95) return s;
  return null;
}
// 什么时候可以穿烟：进攻方时间不够、防守方来不及拆包、保枪
function smokeOK(p) {
  if (p.saving || p.task?.interrupt) return true;
  if (G.time < (p.diveUntil || 0)) return true;
  if (p.pushFrom && G.time >= p.pushFrom && G.time < p.pushUntil) return true;
  if (p.team === G.atk && G.spike.state !== 'planted' && G.brains[p.team].tempo >= 2) return true;
  if (p.team !== G.atk && G.spike.state === 'planted' && RULES.spikeTime - (G.time - G.spike.plantT) < 16) return true;
  return false;
}
function inEnemyMolly(p) {
  for (const m of G.mollies) if (m.team !== p.team && D(p, m) < m.r) return m;
  return null;
}
function utilStep() {
  // 投掷物落地
  for (let i = G.projs.length - 1; i >= 0; i--) {
    if (G.time >= G.projs[i].t1) { landProj(G.projs[i]); G.projs.splice(i, 1); }
  }
  // 烟雾
  let sch = false;
  for (const s of G.smokes) { const on = G.time < s.t1; if (on !== s.on) sch = true; s.on = on; }
  if (sch) updatePenalty();
  G.smokes = G.smokes.filter(s => G.time < s.t1 + 1.2);
  // 燃烧
  let ch = false;
  for (const m of G.mollies) {
    if (G.time >= m.t1) { m.dead = true; ch = true; continue; }
    for (const p of G.players) {
      if (!p.alive || p.team === m.team) continue;
      if (D(p, m) < m.r) damage(p, UTIL.molly.dps * DT, byId(m.owner), false, '燃烧');
    }
  }
  if (ch) { G.mollies = G.mollies.filter(m => !m.dead); updatePenalty(); }
  // 侦察
  for (const r of G.recons) {
    while (r.pulses.length && G.time >= r.pulses[0]) {
      r.pulses.shift();
      const vis = [0, 1].map(T => T === r.team || teamSense(T, r.x, r.y) > 0 || alive(T).some(e => D(e, r) < UTIL.recon.r));
      G.fx.push({ k: 'pulse', x: r.x, y: r.y, t: G.time, team: r.team, vis });
      let n = 0;
      for (const e of G.players) {
        if (!e.alive || e.team === r.team) continue;
        if (D(e, r) < UTIL.recon.r && losGrid(r.x, r.y, e.x, e.y)) { reportContact(r.team, e, 'recon'); e.revealedUntil = G.time + 1.3; n++; }
      }
      if (n) sayOnce(r.team, byId(r.owner), `箭探到${cnN(n)}个，${placeOf(r.x, r.y)}`, 'info', 'recon', 3);
      if (n) log(`侦察箭发现 ${n} 名敌人（${zoneName(r.x, r.y)}）`, 'util', r.team);
    }
  }
  G.recons = G.recons.filter(r => r.pulses.length || G.time - r.t0 < 3.5);
  // 绊线
  for (const w of G.wires) {
    if (!w.on) continue;
    for (const e of G.players) {
      if (!e.alive || e.team === w.team) continue;
      if (segDist(e.x, e.y, w.a.x, w.a.y, w.b.x, w.b.y) < 0.45) {
        w.known[e.team] = true; w.on = false; e.slowUntil = G.time + 1.6; e.revealedUntil = G.time + 2;
        reportContact(w.team, e, 'wire');
        for (const m of alive(e.team)) if (D(m, e) < 6) reportContact(w.team, m, 'wire');
        if (G.phase === 'live') sayOnce(w.team, byId(w.owner), `绊线响了，${placeOf(e.x, e.y)}有人`, 'info', 'wire', 3);
        log(`绊线在 ${zoneName(e.x, e.y)} 触发：${e.name}`, 'util', w.team);
        G.fx.push({ k: 'pulse', x: e.x, y: e.y, t: G.time, team: w.team, vis: [true, true] });
        break;
      }
    }
  }
}

function log(msg, kind = '', team = -1) {
  G.logN = (G.logN || 0) + 1;
  G.log.push({ id: G.logN, r: G.round, t: G.phase === 'live' ? G.t : 0, msg, kind, team });
  if (G.log.length > 400) G.log.shift();
}
