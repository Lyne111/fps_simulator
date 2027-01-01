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
  Object.assign(p, {
    x: pos.x, y: pos.y, aim: facing, alive: true, hp: 100, util: { ...ROLES[p.role].util },
    task: null, path: null, pathGoal: null, pathT: -9, spot: {}, tgtId: -1, lastEnemy: null, trade: null, chase: null,
    utilReq: [], planting: false, plantProg: 0, defusing: false, blindUntil: 0, slowUntil: 0, tagT: 0, dashUntil: 0,
    reloadUntil: 0, mag: WEAPONS[p.weapon].mag, ammo: WEAPONS[p.weapon].reserve, dry: false, pick: null, pickT: 0, pickHold: 0, putW: null, putT: -99, nextShot: 0, spray: 0, lastShotT: -9, trail: [], trailT: 0, stepT: 0,
    speed: 0, intent: '待命', revealedUntil: 0, saving: false, throwUntil: 0, damagedBy: {}, lastHitBy: null, lastHitT: -9,
    stuckT: 0, stillT: 0, lastPos: P(pos.x, pos.y), moving: false, roundDmg: 0, roundKills: 0, jig: null, hush: null, jiggle: null, gun: null, pkBurn: null, nextJig: 0, impatientUntil: 0, quiet: false,
    split: null, splitT: 0, pre: null, seg: null, co: null, coPath: null, coPts: null, preAimA: null, preAimT: -9, pf: null, pp: null, ppW: null, pjT: {}, wf: null, warn: null, sh: null, hd: null, ap: null, swingT: -9, pfLog: null, smoothI: null, preSeen: null, xErr: 0, sv: null, hunting: null, blastEsc: false, waitGrp: 0, dealt: 0, duel: null, up: null, climb: null, z: 0, upT: -9, pcT: -9, tuck: null, shotN: 0, cutT: 0, chaseK: null, burn: null, zxN: 0, zxT: -9, pairUntil: 0, hkT: -9, hkK: null,
  });
}

// ---------- 情报 ----------
function mkIntel() { return { c: new Map(), checked: new Map(), ident: new Map() }; }
// v13.5 报点说出口全队同时听到，没有延迟；延迟只来自每个人自己处理信息（语音、小地图、侦察/绊线、击杀提示都一样）：
// 团队配合越高反应越快，约 0.3–1 秒
const PROC_MAX = 1;
function procDelay(p) { return lerp(PROC_MAX, 0.3, clamp(p.st.team / 100, 0, 1)); }
function reportContact(team, e, src, dist = 0, by = -1, ear = EAR[0]) {
  const I = G.intel[team];
  const prev = I.c.get(e.id);
  const snd = isSound(src);
  if (snd && prev && !prev.anon && G.time - prev.t < 1.2) return;
  // 声音定位有误差：越远越不准
  const err = src === 'shot' ? 0.5 + dist * 0.02 : soundErr(src, dist) * ear.m;
  if (prev && prev.t === G.time && err > 0) return;
  if (src === 'heard' && (!prev || G.time - prev.t > 4)) { G.teamInfo[team].heard++; if (team === G.atk) G.rinfo.heardAtk++; else G.rinfo.heardDef++; }
  // 留着最近 1 秒的旧位置：队友还没处理完最新的，就先用他已经处理完的那条
  const h = prev ? prev.h : [];
  if (prev && (!h.length || prev.t - h[h.length - 1].t >= 0.1)) { prev.h = null; h.push(prev); }
  while (h.length > 1 && G.time - h[1].t > PROC_MAX + 0.05) h.shift();
  let nx, ny;
  if (src === 'gun') { // 同一阵枪只偏一次
    const q = soundSnap(e.x + e.gunB.u * err, e.y + e.gunB.v * err) || P(e.x, e.y); nx = q.x; ny = q.y;
  } else { nx = e.x + (err ? rr(-err, err) : 0); ny = e.y + (err ? rr(-err, err) : 0); }
  // v13 听到的脚步认不出是谁（anon）：位置能用，身份不能用
  // v17.1 听不清时分不出几个人：刚才附近已经有动静，就当是同一处，不另记一条
  if (ear.dim && [...I.c.values()].some(c => c.id !== e.id && G.time - c.t < 1 && Math.hypot(c.x - nx, c.y - ny) < 5)) { if (prev && !prev.h) { h.pop(); prev.h = h; } }
  else
    I.c.set(e.id, { id: e.id, x: nx, y: ny, t: G.time, src, by, anon: snd, gun: src === 'gun' ? e.gunB.type : null, run: src === 'heard' && e.speed > RULES.walkSpeed + 0.3, h });
  if (src === 'heard') boardHeard(team, e, nx, ny, by, dist, ear);
  else if (src === 'gun') boardGun(team, e, nx, ny, by);
  else if (src === 'climb') boardClimb(team, e, nx, ny, by, dist, ear);
  else { // v13.3 认出来的人单独记，后来的脚步不会把它盖掉（留几条旧的，新的还没传到队友那里时先用旧的）
    let l = I.ident.get(e.id); if (!l) I.ident.set(e.id, l = []);
    const o = l[l.length - 1];
    if (!o || o.by !== by || o.src !== src || G.time - o.t >= 0.25) { l.push({ x: nx, y: ny, t: G.time, src, by }); if (l.length > 24) l.shift(); }
  }
  if (e.saving && src === 'seen' && G.phase === 'live') noteSaver(team, e, src);
}
// 某个人眼里的这条情报（自己看到听到的立刻知道，队友报的要等自己处理完）
function knownBy(c, p) {
  if (!c) return null;
  const at = G.time - procDelay(p);
  if (c.by === p.id || c.t <= at) return c;
  for (let i = c.h.length - 1; i >= 0; i--) { const q = c.h[i]; if (q.by === p.id || q.t <= at) return q; }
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
function noise(src, radius, kind, ring = true) {
  // v17.1 由听得最清楚的人来报：离得近，而且自己没在跑、旁边没在打
  let by = null, bd = 0, be = 99, ear = EAR[0];
  for (const e of G.players) {
    if (!e.alive || e.team === src.team) continue;
    const d = D(e, src);
    if (d >= radius) continue;
    const E = kind === 'gun' ? EAR[0] : earOf(e), er = soundErr(kind, d) * E.m;
    if (d < radius * E.far && er < be) { be = er; bd = d; by = e; ear = E; }
  }
  if (kind !== 'gun' && G.phase === 'live') G.v171.ear[by ? ear.i : 3]++;
  const heard = !!by;
  if (by) reportContact(by.team, src, kind, bd, by.id, ear);
  if (ring) G.fx.push({ k: 'sound', x: src.x, y: src.y, t: G.time, r: kind === 'gun' ? 9 : radius, team: src.team, kind, heard, id: src.id });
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
  const offShot = !known && c && (c.src === 'shot' || c.src === 'gun') && G.time - c.t < 3 && D(c, t) < 2.2 && t.task && t.task.hk === 'off' && D(t, t.task.pos) < 1.5;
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
const SLIM_RT = 0.06; // v18.8 只露出一条肩膀边，架枪的人要晚一点才注意到（拉出去找人的早就盯着那条墙边，不算）
function see(o, t, l, d) { // l：0 看不到、1 只露肩膀、2 看得到头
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
      const wk = warnOf(o, t); // v18.7 有预警：反应更快
      sp = o.spot[t.id] = { first: G.time, last: G.time, ready: G.time + Math.max(0.1, reactionTime(o, t, d, da, kind) * (1 - WARN.rt[wk])) + (l === 1 && kind !== 'peek' ? SLIM_RT : 0), vis: true, kind, wk, wkT: G.time };
      if (!sp0 && G.phase === 'live') { const V = G.v10; if (kind === 'peek') { V.movN++; if (da < XHAIR_ON) V.movOn++; } else if (o.speed < 0.3) { V.holdN++; if (da < XHAIR_ON) V.holdOn++; } }
    }
    if (sp.part === 1 && l === 2 && !sp.wk) { sp.wk = warnOf(o, t); sp.wkT = G.time; } // v18.7 架着肩膀等到了头
    sp.last = G.time; sp.vis = true; sp.part = l;
    reportContact(o.team, t, 'seen', 0, o.id);
    G.seenW[o.team][t.id] = t.weapon;
  } else if (sp) sp.vis = false;
}
// v18.6 统计：墙角相遇时谁先看到谁、早多久
function firstLook(a, b, la, lb) {
  const k = a.id * 10 + b.id, V = G.v186, L = G.look; let q = L.get(k);
  if (!la && !lb) { if (q) L.delete(k); return; }
  if (!q) L.set(k, q = { n: 0, f: 0, done: false, near: 0 });
  if (!q.hd && (la === 2 || lb === 2)) { // v18.8 只有一边看得到对方的头，持续多久
    if (la === 2 && lb === 2) { q.hd = true; if (q.hn) { G.v188.lead[0]++; G.v188.lead[1] += q.hn * DT; } } else q.hn = (q.hn || 0) + 1;
  }
  if (q.done) return;
  if (la && lb) { q.done = true; V.met++; if (q.f) { V.one++; V.lead += q.n * DT; if (q.near) V[q.near === q.f ? 'near' : 'far']++; } return; }
  if (!q.f) { q.f = la ? 1 : 2; const e = edgeOf(a, b); if (e.c) q.near = e.dp < e.dq ? 1 : 2; }
  q.n++;
}
function visionStep() {
  const A = G.players.filter(p => p.alive && p.team === 0), B = G.players.filter(p => p.alive && p.team === 1);
  for (const a of A) for (const b of B) {
    const d = D(a, b);
    if (d >= 60) { see(a, b, 0, d); see(b, a, 0, d); continue; }
    const la = bodySeen(a, b), lb = bodySeen(b, a); // v18.6 两边分开算
    see(a, b, la, d); see(b, a, lb, d); if (G.phase === 'live') firstLook(a, b, la, lb);
  }
}

// ---------- 对枪 ----------
// 瞄准能力：站定架枪用静态瞄准，移动/甩枪/打移动目标用动态瞄准
function aimSkill(p, t) {
  const sp = p.spot[t.id];
  let ws = 0;
  if (p.speed < 0.3) ws = !sp ? 0.45 : sp.kind === 'hold' ? 1 : sp.kind === 'peek' ? 0.15 : 0.45;
  if (t.speed > 1.5) ws *= 0.5;
  if (p.gun && p.gun.cyc && G.time - p.gun.last < 1.2) ws = Math.min(ws, 0.35); // v18 摆射过了，就不再是架好的枪
  return (p.st.aimS * ws + p.st.aimD * (1 - ws)) / 100;
}
function hitChance(p, t, d, w) {
  const a = aimSkill(p, t);
  let pc = w.acc * (0.3 + 0.7 * a);
  pc *= 1 / (1 + Math.pow(d / (w.eff * (0.75 + 0.5 * a)), 2));
  if (p.spray > 0) pc /= 1 + sprayUp(p.spray, a) * w.recoil * (1.25 - a) * clamp(d / 16, 0.9, 1.25); // v18 远了更难压
  const sp = p.speed / tagMul(p); // v18.3 挨枪变慢的人还是在跑，不能因为慢了反而打得准
  if (sp > 2.4) pc *= w.runPen; else if (sp > 0.6) pc *= 0.55 + 0.45 * w.runPen;
  if (strafing(t)) pc *= 0.5 + 0.35 * p.st.aimD / 100; // v18 横移急停的人难打，动态瞄准好的跟得上
  else if (t.speed > 2.4) pc *= 0.9;
  if (t.jiggle && G.time < t.jiggle.until) pc *= 0.45; // 小拉：一闪而过很难打中
  if (t.dashUntil > G.time) pc *= 0.6;
  if (coverBetween(p, t)) pc *= 0.8; // v14 软掩体：只是稍微难打一点
  if (G.time < p.blindUntil) pc *= 0.08;
  if (p.stillT > 0.8) pc *= 1.12;                                  // 站定架枪，准星更稳
  else if (p.stillT < 0.2 && !p.pf && !cutShot(p, t)) pc *= 0.7 + 0.28 * (p.st.stop / 100);  // 刚急停：急停越好越准
  const stress = (p.hp < 40 ? 1 : 0) + (alive(p.team).length === 1 ? 1 : 0);
  pc *= 1 - stress * 0.07 * (1 - p.st.comp / 100);
  if (p.speed < 0.6) { // v18.1 占了先手，瞄稳了打；v18.7 有预警、早就架好了，也更准（只取大的）
    const s = p.spot[t.id], k = Math.max(calmShot(p, t) ? CALM[0] + CALM[1] * p.st.comp / 100 : 0, s && s.wk && G.time - s.wkT < 1 ? WARN.hit[s.wk] : 0);
    if (k) pc += Math.max(0, 0.96 - pc) * k;
  }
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
// v16.1 打隔着箱子只露头的人：命中里有多少打中头、多少打在箱子上，以及穿过箱子剩几成伤害
const HO_HEAD = 0.3, HO_BOX = 0.35, PIERCE = { pistol: 0.3, smg: 0.3, rifle: 0.5, sniper: 0.6 };
function fire(p, t) {
  const w = WEAPONS[p.weapon];
  if (G.time - p.lastShotT > (w.type === 'sniper' ? 2 : 0.38)) p.spray = 0; else p.spray++;
  p.lastShotT = G.time; p.shotN = (p.shotN || 0) + 1;
  p.nextShot = G.time + 1 / w.rate;
  p.mag--;
  if (p.mag <= 0) startReload(p);
  gunNoise(p);
  const d = D(p, t);
  const hc = hitChance(p, t, d, w), ho = headOnly(p, t), part = bodySeen(p, t); // v16.1 只露头：要么打中头，要么打在箱子上穿过去
  const roll = rng(), hit = roll < (ho ? hc * (HO_HEAD + HO_BOX) : hc);
  let tx = t.x, ty = t.y, head = false;
  if (hit) {
    const a = aimSkill(p, t);
    let hs = 0.1 + 0.32 * a;
    if (p.spray === 0) hs *= 1.25;
    if (p.spray > 3) hs *= 0.6;
    head = ho ? roll < hc * HO_HEAD : rng() < clamp(hs, 0, 0.8) && part !== 1; // v18.6 只露肩膀：打得中身体，打不到头
    if (part === 1) G.v186.shd++;
    let dmg = head ? w.head : ho ? Math.round(w.body * PIERCE[w.type]) : w.body;
    if (ho) { G.v161[head ? 'hs' : 'box']++; t.hoHit = head ? '爆头' : '穿箱子'; } else if (t.up) t.hoHit = '全身';
    if (d > w.eff * 1.2) dmg = Math.round(dmg * w.falloff);
    p.stats.hits++; if (head) p.stats.hs++; tagged(t);
    damage(t, dmg, p, head, w.name);
  } else {
    const off = rr(0.6, 1.8) * (rng() < 0.5 ? -1 : 1), a = ang(p, t) + Math.PI / 2;
    tx += Math.cos(a) * off; ty += Math.sin(a) * off;
  }
  G.fx.push({ k: 'tracer', x1: p.x, y1: p.y, x2: tx, y2: ty, t: G.time, hit, head, team: p.team, sn: w.type === 'sniper' });
  if (t.alive) { // 被打的人会转向
    t.lastHitBy = p.id; t.lastHitT = G.time;
  }
}
// 盲射烟里：只有人真的在声音位置附近才可能打中，命中率很低、不爆头
// 被闪后找最近的掩体：对闪光位置、投掷者和已知敌人都没有视线
function flashCover(p, from, thrower) {
  if (p.up) return p.up.foot; // v16.1 跳下来躲到箱子后面
  const th = [P(from.x, from.y)].concat(contactsFor(p, 3).filter(c => D(c, p) < 30).map(c => P(c.x, c.y)));
  if (thrower) th.push(P(thrower.x, thrower.y));
  let best = null, bd = 99;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = Math.floor(p.x) + dx + 0.5, y = Math.floor(p.y) + dy + 0.5, d = Math.hypot(x - p.x, y - p.y);
    if (d > 3.6 || d >= bd || !walkP(x, y) || !clearLine(p.x, p.y, x, y)) continue;
    if (th.some(t => bodyOut(t, P(x, y)))) continue;
    bd = d; best = P(x, y);
  }
  if (!best) { const a = ang(from, p); const q = P(p.x + Math.cos(a) * 2.5, p.y + Math.sin(a) * 2.5); if (walkP(q.x, q.y)) best = q; }
  return best;
}
function fireBlind(p, c) {
  const w = WEAPONS[p.weapon];
  if (G.time - p.lastShotT > 0.38) p.spray = 0; else p.spray++;
  p.lastShotT = G.time; p.nextShot = G.time + 1 / w.rate; p.mag--;
  if (p.mag <= 0) startReload(p);
  gunNoise(p);
  const e = byId(p.bf.id), bomb = !!p.bf.bomb;
  let hit = false;
  if (e && e.alive && D(e, c) < 1.5) {
    const d = D(p, e);
    hit = rng() < hitChance(p, e, d, w) * (bomb ? SPAM_HIT : 0.2); // 包的位置是确定的，比听脚步猜的准
    const body = headOnly(p, e) ? Math.round(w.body * PIERCE[w.type]) : w.body;
    if (hit) { e.smokeShotT = G.time; p.stats.hits++; tagged(e); damage(e, d > w.eff * 1.2 ? Math.round(body * w.falloff) : body, p, false, w.name); }
    if (hit && bomb) { G.v15.spHit++; if (!e.alive) G.v15.spKill++; else if (e.defusing) defuseHurt(e, P(p.x, p.y)); }
  }
  const off = rr(-1.2, 1.2), a = ang(p, c) + Math.PI / 2;
  G.fx.push({ k: 'tracer', x1: p.x, y1: p.y, x2: c.x + (hit ? 0 : Math.cos(a) * off), y2: c.y + (hit ? 0 : Math.sin(a) * off), t: G.time, hit, head: false, team: p.team, sn: w.type === 'sniper' });
}
function damage(t, dmg, src, head, wname) {
  if (!t.alive) return;
  let rem = dmg;
  const real = Math.min(dmg, t.hp + t.armor);
  if (t.armor > 0) { const ab = Math.min(t.armor, rem); t.armor -= ab; rem -= ab; }
  t.hp -= rem;
  if (src && src.team !== t.team) t.dealt = (t.dealt || 0) + real; // 对面打了他多少（对面自己知道）
  if (src && src.team !== t.team) { // v18.2 烧到自己人不算伤害、不算助攻
    src.stats.dmg += Math.min(real, 150); src.roundDmg += Math.min(real, 150);
    t.damagedBy[src.id] = G.time;
    G.seenW[t.team][src.id] = src.weapon;
  }
  if (head) G.fx.push({ k: 'hs', x: t.x, y: t.y, t: G.time });
  if (t.hp <= 0) kill(t, src, head, wname);
}
function kill(t, src, head, wname) {
  if (t.defusing) G.rinfo.defStop = (G.rinfo.defStop || 0) + 1;
  if (t.planting && t.keepW && t.keepW.r === G.round) G.v15.kpDie++;
  t.alive = false; t.hp = 0; t.planting = false; t.defusing = false;
  fakeKill(t, src);
  if (G.phase === 'live') sealKill(t, src);
  if (G.phase === 'live') { // v12：架枪位的击杀/阵亡、击杀后 2 秒内被补、暴露后原地再拉被打死
    const V = G.v12;
    if (src && src.team !== t.team && src.task && src.task.hold && src.task.hk && D(src, src.task.pos) < 1.5) { V.hk[src.task.hk]++; src.hkT = G.time; src.hkK = src.task.hk; }
    if (t.task && t.task.hold && t.task.hk && D(t, t.task.pos) < 1.5) { V.hd[t.task.hk]++; if (G.time - t.hkT < 2 && t.hkK) V.tr[t.hkK]++; }
    if (src && src.up && src.team !== t.team) G.v161.k++;
    if (t.up) { t.upDie2 = G.time; t.upAt = t.up; } // v16.6
    if (t.up && MID_UP && HOLDS.mid.some(h => h.perch === t.up)) t.upDie = G.time; // v16.3
    if (t.up) { const h = t.hoHit || '火或爆炸'; G.v161.d[h] = (G.v161.d[h] || 0) + 1; }
    if (t.burn && src && t.burn.by === src.id && t.burn.lost && D(t, t.burn.at) < 2) V.repeekD++;
  }
  t.stats.d++;
  if (src && src.team !== t.team) {
    src.stats.k++; src.roundKills++;
    src.money = Math.min(RULES.maxMoney, src.money + RULES.killBonus);
    if (!G.firstBlood) { G.firstBlood = true; src.stats.fk++; G.fkAtk = src.team === G.atk; }
    for (const id in t.damagedBy) {
      const q = byId(+id);
      if (q !== src && q.team !== t.team && G.time - t.damagedBy[id] < 6) q.stats.a++;
    }
    // 补枪统计：击杀了刚杀死自己队友的人
    let isTrade = false;
    for (const e of G.kills) if (e.k === t.id && e.vt === src.team && G.time - e.t < 3 && !e.traded) { e.traded = true; isTrade = true; byId(e.v).stats.trd++; if (e.entry) G.v13.entry.traded++; }
    if (isTrade) { src.stats.tr++; if (G.phase === 'live') sayOnce(src.team, src, '补了！', 'trade', 'traded', 2); }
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
    // 队友得知击杀者位置，然后各自权衡是否补枪
    reportContact(t.team, src, 'shot', 0, t.id);
    boardKill(t, src);
    { const br = G.brains[t.team]; if (br.phase === 'exec' && br.exec && t.team === G.atk && G.spike.state !== 'planted' && inRect(t, SITES[br.site].rect)) { (br.exec.dw = br.exec.dw || []).push({ k: src.id, t: G.time }); G.v15.foDie++; } }
    let logged = false;
    for (const m of alive(t.team)) {
      if (D(m, t) > 18 || m.planting || m.defusing || m.saving || m.blastEsc || lurkStill(m)) continue;
      const dec = tradeDecision(m, src, t);
      if (dec.act === 'go') { m.trade = null; if (!logged) { logged = true; log(`${m.name} ${dec.why}`, 'trade', m.team); } continue; }
      m.trade = { x: src.x, y: src.y, vx: t.x, vy: t.y, id: src.id, t0: G.time, until: G.time + (dec.act === 'swing' ? 2.5 : 3.5), aimOnly: dec.act !== 'swing', act: dec.act };
      if (dec.act === 'fall') { const r = retreatPoint(m, src); m.trade.back = r; }
      if (!logged && (dec.act !== 'swing' || rng() < 0.5)) { logged = true; if (!canSeeAnyEnemy(m) && !stalled(m)) voiceTrade(m, dec.act); log(`${m.name} ${dec.why}`, 'trade', m.team); }
    }
  }
  G.feed.unshift({ k: src ? src.name : wname === '爆炸' ? '炸弹' : '燃烧', kt: src ? src.team : -1, v: t.name, vt: t.team, w: wname || '', head, t: G.time, how: t.killedHow || '' });
  t.killedHow = '';
  if (G.feed.length > 6) G.feed.pop();
  if (t.up || t.climb) { const f = (t.up || t.climb.pc).foot; t.x = f.x; t.y = f.y; t.up = t.climb = null; t.z = 0; } // v16.1 从矮墙上掉下来，枪和包落在地上
  G.fx.push({ k: 'death', x: t.x, y: t.y, t: G.time, team: t.team });
  G.corpses.push({ x: t.x, y: t.y, team: t.team, aim: t.aim, t: G.time });
  // 掉枪：带着剩下的子弹留在原地（换弹到一半的算换完）
  if (t.reloadUntil) finishReload(t);
  if (t.mag + t.ammo > 0) G.drops.push({ id: G.dropSeq++, w: t.weapon, mag: t.mag, ammo: t.ammo, x: t.x, y: t.y, from: t.name, claim: -1 });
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
    G.spike.state = 'dropped'; G.spike.carrier = -1; G.spike.x = t.x; G.spike.y = t.y;
    log(`${t.name} 阵亡，炸弹掉落在 ${zoneName(t.x, t.y)}`, 'spike');
    if (G.phase === 'live') onSpikeDrop(t);
  }
  if (G.spike.defuser === t.id) { defuseHalfHeard(); G.spike.defuser = null; }
}

// 补枪权衡：拉出补枪 / 架住出口 / 后撤
function tradeDecision(m, k, victim) {
  if (m.spot[k.id] && m.spot[k.id].vis) return { act: 'swing', why: `已在对枪 ${k.name}` };
  if (carryCare(m)) return { act: 'hold', why: `背着炸弹，不拉出去，架住 ${k.name} 的出口` };
  if (stalled(m)) return { act: 'hold', why: `听指挥不对枪，架住 ${k.name} 的出口` };
  const fo = followTrade(m, k, victim);
  if (fo) return fo;
  const now = G.time;
  const reasons = [];
  let sc = 0.35 + 0.35 * m.st.team / 100 + 0.15 * m.st.aggr / 100;
  // 击杀者准星还对着阵亡的队友：补枪者拉出时对方要转身
  const committed = Math.abs(adiff(k.aim, ang(k, m))) > 0.6;
  if (committed) sc += 0.2;
  if (k.reloadUntil > now) { sc += 0.3; reasons.push('对方在换弹'); }
  if (looksWeak(k)) { sc += 0.15; reasons.push('对方残血'); }
  if (now < k.blindUntil) { sc += 0.3; reasons.push('对方被闪'); }
  if (m.hp < 40) sc -= 0.3;
  sc += (m.st.aimD - 75) / 100;
  if (WEAPONS[m.weapon].type === 'pistol' && WEAPONS[k.weapon].type !== 'pistol') sc -= 0.15;
  // v12.3 能不能补上看角度：几步之内能不能拉出看到击杀者的角度
  const ta = tradeAngle(m, k);
  if (ta === Infinity) sc -= 0.6; else if (ta > 2.5) sc -= 0.2;
  // 交叉火力：击杀者附近还有其他已知敌人
  const cross = contactsFor(m, 3).filter(c => c.id !== k.id && D(c, k) < 9).length;
  sc -= cross * 0.28;
  const mates = alive(m.team).length, foes = alive(k.team).length;
  const planted = G.spike.state === 'planted';
  let hold = null;
  if (planted && m.team === G.atk) { sc -= 0.35; hold = '已下包，时间在我们这边，架住等对方来拆'; }
  else if (!planted && m.team !== G.atk && mates < foes) { sc -= 0.25; hold = '人数劣势，不拉，架住等对方推进'; }
  else if (mates === 1) { sc -= 0.3; hold = '最后一人，不急着拉，架住等机会'; }
  if (G.spike.state === 'carried' && G.spike.carrier === m.id) { sc -= 0.3; hold = hold || '背着炸弹，不冒险拉'; }
  if (TRADE_FAST && sc < 0.5 && ta <= TR_STEP && !isHurt(m) && !hold && !cross) return { act: 'swing', why: `一步就能看到他，马上补 → ${k.name}` }; // v18.10
  if (sc < 0.5 && cross < 2 && rng() < (1 - m.st.disc / 100) * 0.35) return { act: 'swing', why: `没忍住，冲动拉出补枪 → ${k.name}` };
  if (sc >= 0.5) return { act: 'swing', why: `拉出补枪 → ${k.name}${reasons.length ? '（' + reasons.join('、') + '）' : committed ? '（对方准星还在别处）' : ''}` };
  if (cross >= 2 && D(m, k) < 8 && m.hp < 70) return { act: 'fall', why: `判断拉出去会被交叉火力，后撤` };
  if (cross >= 1 && !hold) return { act: 'hold', why: `看到击杀者 ${k.name} 身边还有人，拉出去容易被交叉，选择架住出口` };
  return { act: 'hold', why: hold || (ta === Infinity ? `角度拉不出来补不上，架住 ${k.name} 的出口` : `选择架住 ${k.name} 的出口`) };
}

// ---------- 道具 ----------
function throwUtil(p, type, target) {
  if (!p.util[type]) return false;
  p.util[type]--;
  { const k = (p.team === G.atk ? '攻' : '守') + (G.spike.state === 'planted' ? '下包后' : '') + UTIL[type].name; G.v162.util[k] = (G.v162.util[k] || 0) + 1; }
  if (type === 'dash') { p.dashUntil = G.time + UTIL.dash.dur; return true; }
  const err = (1 - p.st.util / 100) * 2 + 0.25;
  const a = rng() * Math.PI * 2, e = rng() * err;
  let to = P(target.x + Math.cos(a) * e, target.y + Math.sin(a) * e);
  if (!walkP(to.x, to.y)) { const [nx, ny] = nearestWalk(to.x, to.y); to = P(nx + 0.5, ny + 0.5); }
  if (type === 'wire') { placeWire(p, to); return true; }
  const d = D(p, to);
  G.projs.push({ type, team: p.team, owner: p.id, x0: p.x, y0: p.y, x: to.x, y: to.y, t0: G.time, t1: G.time + 0.25 + d / 16 });
  p.throwUntil = G.time + 0.45;
  return true;
}
function placeWire(p, at) {
  // 沿与通道垂直方向拉线
  const dir = p.wireDir || P(0, 1);
  const px = -dir.y, py = dir.x;
  let a = P(at.x, at.y), b = P(at.x, at.y);
  for (let k = 0; k < 6; k += 0.2) { const x = at.x + px * k, y = at.y + py * k; if (!walkP(x, y)) break; a = P(x, y); }
  for (let k = 0; k < 6; k += 0.2) { const x = at.x - px * k, y = at.y - py * k; if (!walkP(x, y)) break; b = P(x, y); }
  G.wires.push({ team: p.team, owner: p.id, a, b, on: true });
}
function landProj(pr) {
  const o = byId(pr.owner);
  (G.utilLog || (G.utilLog = [])).push({ type: pr.type, x: pr.x, y: pr.y, t: G.time, team: pr.team });
  if (pr.type === 'smoke') { G.smokes.push({ x: pr.x, y: pr.y, r: UTIL.smoke.r, t0: G.time, t1: G.time + UTIL.smoke.dur, on: true, team: pr.team }); updatePenalty(); }
  else if (pr.type === 'molly') { G.mollies.push({ x: pr.x, y: pr.y, r: UTIL.molly.r, t0: G.time, t1: G.time + UTIL.molly.dur, team: pr.team, owner: pr.owner }); updatePenalty(); }
  else if (pr.type === 'flash') {
    G.fx.push({ k: 'flash', x: pr.x, y: pr.y, t: G.time });
    let hits = 0;
    for (const p of G.players) {
      if (!p.alive) continue;
      const d = D(p, pr);
      if (d > UTIL.flash.range || !los(p, pr)) continue;
      const da = Math.abs(adiff(p.aim, ang(p, pr)));
      if (da > 1.1) continue;
      let dur = UTIL.flash.blind * (1 - (da / 1.1) * 0.55) * (1 - d / UTIL.flash.range * 0.3);
      if (p.team === pr.team) dur *= 0.3;
      else dur *= 1 - 0.45 * (p.st.sense / 100) * rng(); // 有经验的选手会及时转身
      if (dur > 0.35) {
        p.blindUntil = Math.max(p.blindUntil, G.time + dur);
        p.spot = {};
        if (p.team !== pr.team) {
          // 被闪：记下威胁方向，找最近的掩体（对闪光位置和已知敌人都没有视线）
          p.blindDur = dur; p.blindStart = G.time; p.blindJit = 0; p.blindJitT = 0;
          const best = flashCover(p, pr, o && o.alive ? o : null);
          p.blindCover = best; p.blindFrom = o && o.alive ? P(o.x, o.y) : P(pr.x, pr.y);
          if (!G.fl) G.fl = { n: 0, cover: 0, surv: 0, hold: 0, holdSurv: 0 };
          G.fl.n++; if (best) G.fl.cover++;
          p.flashRec = { held: p.speed < 0.5, until: p.blindUntil };
          if (p.flashRec.held) G.fl.hold++;
        }
        if (p.team !== pr.team) hits++;
      }
    }
    G.v14.flN++; if (hits) G.v14.flHit++;
    if (hits && o) log(`${o.name} 的闪光致盲了 ${hits} 名敌人`, 'util', o.team);
  } else if (pr.type === 'recon') {
    G.recons.push({ x: pr.x, y: pr.y, team: pr.team, owner: pr.owner, pulses: [G.time + 0.5, G.time + 2.2], t0: G.time });
  }
}
function updatePenalty() {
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
    const r = m.r;
    for (let y = Math.floor(m.y - r); y <= m.y + r; y++) for (let x = Math.floor(m.x - r); x <= m.x + r; x++) {
      if (x < 0 || y < 0 || x >= MW || y >= MH) continue;
      if (D2(x + 0.5, y + 0.5, m.x, m.y) < r) { const i = y * MW + x; smokePen[1 - m.team][i] = 60; smokePen[m.team][i] = Math.max(smokePen[m.team][i], 25); }
    }
  }
  for (const p of G.players) p.pathT = -9; // 重新规划
}
function enemySmokeAt(x, y, team) {
  for (const s of G.smokes) if (s.on && s.team !== team && D2(x, y, s.x, s.y) < s.r * 0.95) return s;
  return null;
}
// v15.2 站在这里身子在不在敌方的烟里：离烟边不到 0.6 格也算，不然到位以后还是被罩着
function smokeCovers(q, team) { return G.smokes.some(s => s.on && s.team !== team && D(s, q) < s.r * 0.95 + 0.6); }
// 什么时候可以穿烟：进攻方时间不够、防守方来不及拆包、保枪
function smokeOK(p) {
  if (p.saving) return true;
  if (G.time < (p.diveUntil || 0)) return true;
  if (p.pushFrom && G.time >= p.pushFrom && G.time < p.pushUntil) return true;
  if (carryThru(p) || followOK(p) || goingIn(p)) return true; // v15.1 有人冲进点了，跟上去
  const tl = timeLeft();
  if (p.team === G.atk && G.spike.state !== 'planted' && tl < 25) return true;
  if (p.team !== G.atk && G.spike.state === 'planted' && RULES.spikeTime - (G.time - G.spike.plantT) < 16) return true;
  return false;
}
// v18.2 站在火里：不分是谁扔的，自己队的火一样烧自己人
function inMolly(p) {
  for (const m of G.mollies) if (D(p, m) < m.r) return m;
  return null;
}
// v18.5 自己队的伤害道具打自己人只有一半伤害（用户定的）。火每秒烧多少血只看这里
const FF_UTIL = 0.5;
const burnDps = (m, team) => UTIL.molly.dps * (m.team === team ? FF_UTIL : 1);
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
    if (G.phase !== 'live') continue; // v18.2 回合打完大家都不动了，不再烧人
    for (const p of G.players) {
      if (!p.alive || D(p, m) >= m.r) continue;
      const hp = burnDps(m, p.team) * DT;
      if (p.mollyOut && p.mollyOut.esc && G.time - p.mollyOut.l < 0.2) { G.v185.dmg += hp; if (p.hp + p.armor <= hp) G.v185.die++; }
      if (p.team === m.team) { const V = G.v182; V.dmg += hp; if (p.ffM !== m) { p.ffM = m; V.n++; } if (p.hp + p.armor <= hp) { V.die++; log(`${p.name} 被${p.id === m.owner ? '自己' : '队友 ' + byId(m.owner).name + ' '}的燃烧弹烧死`, 'kill', p.team); } }
      damage(p, hp, byId(m.owner), false, '燃烧');
    }
  }
  if (ch) { G.mollies = G.mollies.filter(m => !m.dead); updatePenalty(); }
  // 侦察
  for (const r of G.recons) {
    while (r.pulses.length && G.time >= r.pulses[0]) {
      r.pulses.shift();
      G.fx.push({ k: 'pulse', x: r.x, y: r.y, t: G.time, team: r.team });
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
        G.v162[w.team === G.atk ? 'wHit' : 'wHitD'] = (G.v162[w.team === G.atk ? 'wHit' : 'wHitD'] || 0) + 1;
        w.on = false; e.slowUntil = G.time + 1.6; e.revealedUntil = G.time + 2;
        reportContact(w.team, e, 'wire');
        for (const m of alive(e.team)) if (D(m, e) < 6) reportContact(w.team, m, 'wire');
        if (G.phase === 'live') sayOnce(w.team, byId(w.owner), `绊线响了，${placeOf(e.x, e.y)}有人`, 'info', 'wire', 3);
        log(`绊线在 ${zoneName(e.x, e.y)} 触发：${e.name}`, 'util', w.team);
        G.fx.push({ k: 'pulse', x: e.x, y: e.y, t: G.time, team: w.team });
        break;
      }
    }
  }
}

// v14.3 汇报类的话 8 秒内不重复写（命令、击杀、下包拆包照常；只影响显示）
const REPORT = /^侦察箭发现|^指挥 [^→]*(至少|没人|个人)[^→]*$|架住|不冒险拉|报点，赶去|等机会$/;
function log(msg, kind = '', team = -1) {
  if (REPORT.test(msg)) {
    const L = G.logSaid || (G.logSaid = new Map()), k = team + msg, o = L.get(k);
    if (o && o.r === G.round && G.time - o.t < 8) return;
    L.set(k, { r: G.round, t: G.time });
  }
  G.logN = (G.logN || 0) + 1;
  G.log.push({ id: G.logN, r: G.round, t: G.phase === 'live' ? G.t : 0, msg, kind, team });
  if (G.log.length > 400) G.log.shift();
}
