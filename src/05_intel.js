// ======================= 情报热度图与图权 =======================
// heat[team][z]：该队估计 z 区域里有多少敌人（所有敌人的概率之和）
// watched[team][z]：该队此刻是否有人看着这个区域（看着却没看到人 = "这里没人"）
// ctrl[z]：图权，>0 偏进攻方，<0 偏防守方
// located[team]：已定位（12 秒内目视/侦察/绊线/枪声）的敌人数

// 每个区域取几个代表点，用来判断"有没有被看着"
const ZONE_PTS = [], ZONE_C = [];
// 先验：没有任何信息时，敌人大概会在哪（按回合时间）
function zonePrior(z, enemyIsAtk, t) {
  const k = ZONES[z].k;
  if (enemyIsAtk) {
    if (t < 12) return { aspawn: 3, Alobby: 2, Blobby: 2, midbot: 2 }[k] || 0.05;
    return { Amain: 2, Bmain: 2, mid: 1.6, Alobby: 1, Blobby: 1, midbot: 0.6, Awin: 0.8, Bgar: 0.8, aspawn: 0.3 }[k] || 0.1;
  }
  if (t < 6) return { dspawn: 3, Aback: 1, Bback: 1, midtop: 1 }[k] || 0.05;
  return { Asite: 2.4, Bsite: 2.4, midtop: 1.2, Alink: 0.7, Blink: 0.7, Aback: 0.5, Bback: 0.5, mid: 0.5, Amain: 0.25, Bmain: 0.25 }[k] || 0.05;
}
function initIntelMaps() {
  const n = ZONES.length;
  G.heat = [new Float32Array(n), new Float32Array(n)];
  G.watched = [new Uint8Array(n), new Uint8Array(n)];
  G.ctrl = [new Float32Array(n), new Float32Array(n)];
  ZONES.forEach((z, i) => { G.ctrl[0][i] = G.ctrl[1][i] = z.k === 'aspawn' || z.k === 'Alobby' || z.k === 'Blobby' || z.k === 'midbot' ? 0.6 : z.k === 'dspawn' || z.k.endsWith('site') || z.k.endsWith('back') ? -0.6 : 0; });
  G.located = [0, 0];
  G.intelT = 0;
}
// 静态视线缓存：某格子能看到哪些区域代表点（地图不变，按需计算）
const ZP_FLAT = [], ZP_OF = [];
const visCache = new Map();
function buildIntelStatic() {
  ZONE_PTS.length = 0; ZONE_C.length = 0; ZP_FLAT.length = 0; ZP_OF.length = 0; visCache.clear();
  ZONES.forEach((z, i) => {
    const tiles = [];
    for (let y = z.r[1]; y < z.r[3]; y++) for (let x = z.r[0]; x < z.r[2]; x++) if (zoneOf[y * MW + x] === i && walk(x, y)) tiles.push(P(x + 0.5, y + 0.5));
    const n = Math.min(6, tiles.length), out = [];
    for (let k = 0; k < n; k++) out.push(tiles[Math.floor((k + 0.5) * tiles.length / n)]);
    ZONE_PTS.push(out);
    ZONE_C.push(P((z.r[0] + z.r[2]) / 2, (z.r[1] + z.r[3]) / 2));
  });
  ZONE_PTS.forEach((pts, i) => pts.forEach(q => { ZP_FLAT.push(q); ZP_OF.push(i); }));
}
buildIntelStatic();
function tileVis(x, y) {
  const k = (y | 0) * MW + (x | 0);
  let v = visCache.get(k);
  if (!v) {
    v = new Uint8Array(ZP_FLAT.length);
    const cx = (x | 0) + 0.5, cy = (y | 0) + 0.5;
    for (let j = 0; j < ZP_FLAT.length; j++) { const q = ZP_FLAT[j]; v[j] = D2(cx, cy, q.x, q.y) < 26 * 26 && losGrid(cx, cy, q.x, q.y) ? 1 : 0; }
    visCache.set(k, v);
  }
  return v;
}
function computeWatched(team, W) {
  W.fill(0);
  const cnt = new Uint8Array(ZONES.length);
  for (const p of G.players) {
    if (!p.alive || p.team !== team || G.time < p.blindUntil) continue;
    const v = tileVis(p.x, p.y);
    cnt.fill(0);
    for (let j = 0; j < v.length; j++) if (v[j] && !W[ZP_OF[j]]) { const q = ZP_FLAT[j]; if (!G.smokes.length || !smokeBlocks(p.x, p.y, q.x, q.y)) cnt[ZP_OF[j]]++; }
    for (let i = 0; i < ZONES.length; i++) if (cnt[i] >= Math.max(1, Math.ceil(ZONE_PTS[i].length * 0.4))) W[i] = 1;
  }
}
const PRECISE = { seen: 1, recon: 1, wire: 1, shot: 1 };
// 物件情报随模拟更新，快进与切换视角不影响发现记录。
function teamLos(T, x, y, eyes = alive(T)) {
  return eyes.some(q => q.blindUntil <= G.time && D2(q.x, q.y, x, y) < 30 &&
    losGrid(q.x, q.y, x, y) && !smokeBlocks(q.x, q.y, x, y));
}
const HEAR_UTIL = 15;
// 烟落地时忽略烟幕本身，仍保留距离、墙体与致盲限制。
function smokeVisible(eyes, x, y) {
  return eyes.some(q => q.blindUntil <= G.time && D2(q.x, q.y, x, y) < 30 && losGrid(q.x, q.y, x, y));
}
function teamSense(T, x, y, selfSmoke = false) {
  const team = alive(T);
  if (selfSmoke ? smokeVisible(team, x, y) : teamLos(T, x, y, team)) return 2;
  return team.some(q => D2(q.x, q.y, x, y) < HEAR_UTIL) ? 1 : 0;
}
function teamSpots(T, e) {
  return e.team === T || e.revealedUntil > G.time ||
    G.players.some(q => q.alive && q.team === T && q.spot[e.id]?.vis);
}
function objIntelStep() {
  for (const T of [0, 1]) {
    const eyes = alive(T).filter(q => q.blindUntil <= G.time);
    const sees = p => teamLos(T, p.x, p.y, eyes);
    for (const list of [G.smokes, G.mollies]) for (const obj of list) {
      if (obj.known[T]) continue;
      const visible = list === G.smokes ? (x, y) => smokeVisible(eyes, x, y) : (x, y) => teamLos(T, x, y, eyes);
      const { x, y } = obj, d = obj.r * 0.8;
      if (visible(x, y) || visible(x + d, y) || visible(x - d, y) || visible(x, y + d) || visible(x, y - d))
        obj.known[T] = true;
    }
    for (const list of [G.corpses, G.drops]) for (const obj of list)
      if (!(obj.known ??= [false, false])[T] && sees(obj)) obj.known[T] = true;
    for (const w of G.wires) if (w.on && !w.known[T] &&
        (sees(w.a) || sees(w.b) || teamLos(T, (w.a.x + w.b.x) / 2, (w.a.y + w.b.y) / 2, eyes))) w.known[T] = true;
    const sp = G.spike;
    if (sp.state === 'dropped' && sees(sp)) {
      sp.known[T] = true;
      G.intel[T].drop = { x: sp.x, y: sp.y, t: G.time };
    }
  }
}
function intelStep() {
  if (!G.heat) initIntelMaps();
  const n = ZONES.length;
  for (const team of [0, 1]) {
    const W = G.watched[team], H = G.heat[team];
    shareCalls(team);
    computeWatched(team, W);
    H.fill(0);
    const enemyIsAtk = team !== G.atk;
    const prior = new Float32Array(n);
    let ps = 0;
    for (let i = 0; i < n; i++) { prior[i] = W[i] ? 0 : zonePrior(i, enemyIsAtk, G.t); ps += prior[i]; }
    let loc = 0;
    for (const e of G.players) {
      if (!e.alive || e.team === team) continue;
      const c0 = G.intel[team].c.get(e.id), c = c0 ? knownTeam(c0, team) : null;
      const age = c ? G.time - c.t : 99;
      if (c && !c.anon && PRECISE[c.src] && age < 12) loc++; // v13 脚步声认不出是谁，不算已定位
      let w = 0;
      if (c && age < 14) {
        const z = zoneOf[(c.y | 0) * MW + (c.x | 0)];
        w = c.conf;
        if (z >= 0) {
          // 这个位置正被看着却没看到人 → 他已经离开了
          if (W[z] && age > 1) w *= 0.25;
          H[z] += w;
        } else w = 0;
      }
      if (ps > 0) for (let i = 0; i < n; i++) H[i] += (1 - w) * prior[i] / ps;
    }
    G.located[team] = loc;
  }
  // 正值表示进攻控制。双方分别用本队视野及已处理的报点估计。
  for (const team of [0,1]) {
    const own = Float32Array.from(G.watched[team], v => v * 0.5);
    const enemy = new Float32Array(n);
    for (const p of alive(team)) own[zIdx(p)]++;
    for (const c of contactsOf(team, 5)) enemy[zIdx(c)] += c.conf;
    for (let i = 0; i < n; i++) {
      if (!own[i] && !enemy[i]) continue;
      const target = (team === G.atk ? 1 : -1) * (own[i]-enemy[i]) / (own[i]+enemy[i]);
      G.ctrl[team][i] += (target - G.ctrl[team][i]) * 0.12;
    }
  }
}
// 某些区域的敌人估计总和
const heatSum = (team, keys) => keys.reduce((s, k) => s + G.heat[team][ZK[k]], 0);
const ctrlOf = (k, team = G.atk) => G.ctrl[team][ZK[k]];
// 敌人估计最多的区域（用于战术板）
function hotZones(team, n = 3) {
  return [...G.heat[team]].map((v, i) => ({ i, v })).filter(o => o.v >= 0.6).sort((a, b) => b.v - a.v).slice(0, n);
}
// 某些区域里最近 maxAge 秒内有情报的敌人数
function contactsIn(team, keys, maxAge) {
  const zs = keys.map(k => ZK[k]);
  return contactsOf(team, maxAge).filter(c => zs.includes(zoneOf[(c.y | 0) * MW + (c.x | 0)])).length;
}

// t 为比赛时钟，from/to 为玩家 id，null 表示指挥/全队。只保存坐标快照。
function comm(team, kind, text, at, from = null, to = null) {
  const speaker = byId(from ?? G.igl[team]);
  const msg = { t: G.time, team, from, to, kind, text, x: at.x, y: at.y, said: false };
  G.comms.push(msg);
  const category = ['askFlash','contact','gamble','cancel','retake'].includes(kind) ? 'call' : 'info';
  msg.said = say(team, speaker, text, category);
  msg.bubble = msg.said && speaker.alive;
  if (G.comms.length > 64) G.comms.shift();
  G.rinfo.commCalls++;
}
function ageContact(c) {
  const age = G.time - c.t;
  c.radius = (c.src === 'heard' ? 2 : c.src === 'shot' ? 1 : 0) + age * RULES.walkSpeed;
  c.conf = Math.max(0, 1 - age / 14) * (c.src === 'heard' ? 0.65 : 1);
}
// reportContact 每帧可能覆盖条目，在观察发生时取快照，不能用当前血量回填旧情报。
function observeCalls() {
  for (const team of [0, 1]) {
    const I = G.intel[team];
    for (const c of I.c.values()) {
      if (c.t !== G.time) continue;
      const e = byId(c.id);
      ageContact(c);
      if (c.src === 'seen' && e.alive && e.damagedBy[c.by] === G.time) {
        c.hpEst = Math.ceil(e.hp / 5) * 5;
        if (e.hp <= 45) (I.low ||= {})[e.id] ||= { ...c, h: [] };
      }
      if (c.src !== 'seen' || c.weaponKnown !== 'longbow' || c.by < 0) continue;
      if (!(I.ops ||= {})[e.id]) {
        I.ops[e.id] = true;
        comm(team, 'op', '发现大狙', c, c.by);
      }
      if (e.lastShotT !== G.time) continue;
      for (let i = G.fx.length - 1; i >= 0 && G.fx[i].t === G.time; i--) {
        const f = G.fx[i];
        if (f.k !== 'tracer' || f.type !== 'sniper' || f.team === team || D2(f.x1, f.y1, e.x, e.y) > 1) continue;
        if (!f.hit) {
          I.whiff = { ...c, h: [], until: G.time + 1 / WEAPONS.longbow.rate };
          comm(team, 'opWhiff', '大狙空枪，拉！', c, c.by);
        }
        break;
      }
    }
  }
}
function shareCalls(team) {
  const I = G.intel[team];
  for (const c of I.c.values()) {
    ageContact(c);
    for (const old of c.h) ageContact(old);
    const low = I.low?.[c.id];
    if (low && G.time >= low.t + procDelay(byId(G.igl[team]))) {
      for (const q of [c, ...c.h]) if (!q.anon && q.t >= low.t) q.hpEst = low.hpEst;
      if (!low.sent) {
        low.sent = true;
        if (byId(c.id).alive) {
          comm(team, 'lowHp', '残血 ≤' + low.hpEst, low, low.by);
          followUp(team, low);
        }
      }
    }
  }
  if (I.whiff && G.time >= I.whiff.t + procDelay(byId(G.igl[team]))) {
    if (G.time < I.whiff.until && byId(I.whiff.id).alive) followUp(team, I.whiff);
    I.whiff = null;
  }
  // 只记听见或看见的落点；烟可多次补封，按类型独立刷新消散时间。
  for (let i = I.utilIndex || 0; i < G.utilLog.length; i++) {
    const u = G.utilLog[i];
    if (u.team === team || !['molly', 'smoke'].includes(u.type)) continue;
    const witness = alive(team).find(p => D(p, u) < 18 ||
      (G.time >= p.blindUntil && D(p, u) < 30 && Math.abs(adiff(p.aim, ang(p, u))) < FOV_HALF &&
       losGrid(p.x, p.y, u.x, u.y) && !G.smokes.some(s => s.on && s.t0 < u.t && segDist(s.x, s.y, p.x, p.y, u.x, u.y) < s.r * 0.9)));
    const site = ['A', 'B'].find(k => D(SITES[k].center, u) < 15);
    if (!site || !witness) continue;
    const spent = (I.utilOut ||= {})[site] ||= {};
    spent[u.type] = u.t + UTIL[u.type].dur;
    const smoke = u.type === 'smoke';
    if (smoke) spent.smokes = (spent.smokes || 0) + 1;
    comm(team, 'utilOut', site + (smoke ? ' 点烟已交' : ' 点火已交'), u, witness.id);
  }
  I.utilIndex = G.utilLog.length;
}

// 正在封锁时避开该点，消散后短暂提高进点意愿。烟已交不等于全队无烟。
function utilOpening(spent) {
  if (!spent) return 0;
  const fireBias = !spent.molly ? 0 : G.time < spent.molly ? -0.25 : 0.25;
  if (!spent.smoke) return fireBias;
  const smoke = G.time - spent.smoke;
  const smokeBias = smoke < 0 ? -0.2 : smoke < 18 ? Math.min(0.24, 0.12 * spent.smokes) * (1 - smoke / 18) : 0;
  return fireBias + smokeBias;
}

// 每个目击者独立记录，队友须等处理延迟，事件不随取消动作而消失。
function heardAct(src, kind, radius) {
  const team = 1 - src.team, events = G.intel[team].act;
  for (const p of alive(team)) {
    const seen = p.spot[src.id]?.vis;
    if (!seen && D(p, src) >= radius) continue;
    const pos = kind === 'tap' ? G.spike : seen ? p.spot[src.id] : P(Math.floor(src.x)+0.5, Math.floor(src.y)+0.5);
    events.push({ kind, x: pos.x, y: pos.y, t: G.time, by: p.id });
  }
}
function actReport(team, kind, age, p = byId(G.igl[team])) {
  return G.intel[team].act.findLast(a => a.kind === kind && G.time - a.t <= age && gotIt(a, p));
}
const tapReport = (team, p) => actReport(team, 'tap', 7, p);
const plantReport = (team, p) => actReport(team, 'plant', RULES.plantTime, p);
function spikeConfirmed(team, site) {
  if (G.spike.state === 'planted') return !site || G.spike.site === site;
  if (G.intel[team].drop && G.time - G.intel[team].drop.t < 3)
    return !site || inSiteArea(G.intel[team].drop, site);
  return contactsOf(team, 3).some(c => c.bag && (!site || inSiteArea(c, site)));
}
