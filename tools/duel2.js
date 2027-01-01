// 对枪场景表：node tools/duel2.js [每场景次数]；场景分给 8 个进程同时跑，结果和一个进程跑的一样
const fs = require('fs'), path = require('path'), run = require('./run');
const dir = path.join(__dirname, '..', 'src');
const code = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
  + '\n' + fs.readFileSync(path.join(__dirname, 'sandbox', 'old_port160.js'), 'utf8');
const N = +process.argv[2] || 300, KN = 8, K = process.argv[3];
if (K === undefined) {
  const { spawn } = require('child_process');
  Promise.all(Array.from({ length: KN }, (_, k) => new Promise(ok => { let s = ''; const c = spawn(process.execPath, [__filename, N, k]); c.stdout.on('data', d => s += d); c.stderr.pipe(process.stderr); c.on('close', () => ok(s)); })))
    .then(r => { const L = r.flatMap(s => s.split('\n').filter(Boolean)).map(l => { const i = l.indexOf('\t'); return [+l.slice(0, i), l.slice(i + 1)]; }); console.log(L.sort((a, b) => a[0] - b[0]).map(l => l[1]).join('\n')); });
} else run(code + `
loadMap('port160'); // 场景的坐标按 v16.0–v18.11 的赤砂港写的，固定用那张图，基准才能一直比
let RN = 0;
const row = (nm, f) => { const i = RN++; if (i % KN === K) console.log(i + '\t' + nm + (f ? ' ' + f() : '')); };
const BASE = { aimS: 80, aimD: 80, stop: 80, reaction: 80, sense: 80, util: 70, comp: 80, aggr: 50, team: 50 };
function scen(opt) {
  let dw = 0, aw = 0, none = 0;
  // 只用身前没有矮掩体的架点，校准的是纯对枪（不受地图掩体改动影响）
  const SK = opt.site || 'A', SS = SITES[SK], EE = SS.entries.main;
  const ch0 = EE.choke;
  const open = HOLDS[SK].main.filter(h => !coverBetween(ch0, h));
  const holds = opt.off ? HOLDS[SK].off.main : opt.pre ? HOLDS[SK].main.slice(0, 4) : (open.length ? open : HOLDS[SK].main).slice(0, 4);
  if (!holds.length) return '这张图没有这种架位，跳过';
  let k1 = 0;
  for (let i = 0; i < N; i++) {
    newMatch(700 + i); G.phase = 'live'; G.time = 10; // 不从 0 开始：避免"刚被闪完"之类按 0 时刻判断的条件误触发
    for (const p of G.players) p.alive = false;
    const h = holds[i % holds.length];
    const d = G.players[5], a = G.players[0], a2 = G.players[1], d2 = G.players[6];
    d.st = { ...BASE, ...(opt.def || {}) }; a.st = { ...BASE, ...(opt.atk || {}) }; a2.st = { ...BASE };
    const atks = opt.double ? [a, a2] : [a];
    resetPlayer(d, P(h.x, h.y), 0);
    const st0 = opt.site ? P(EE.choke.x + EE.dir.x * 5.5, EE.choke.y + EE.dir.y * 5.5) : P(7.5, 27), tg = opt.site ? SS.center : P(8.5, 12);
    atks.forEach((q, k) => { resetPlayer(q, P(st0.x + k * 1.1, st0.y + k * 0.6), 0); q.weapon = opt.aw || 'falcon'; q.mag = WEAPONS[q.weapon].mag; q.armor = opt.aa ?? 50;
      q.task = goTask(P(tg.x + k, tg.y), null, 'go', opt.mode || 'run'); });
    d.weapon = 'falcon'; d.mag = 25; d.armor = 50;
    const defs = [d];
    if (opt.cross) {
      const ch = ch0, h2 = pickCross(HOLDS.A.main, h, ch, [h]);
      d2.st = { ...BASE }; resetPlayer(d2, P(h2.x, h2.y), 0); d2.weapon = 'falcon'; d2.mag = 25; d2.armor = 50;
      d2.task = goTask(P(h2.x, h2.y), ch, 'hold', 'run'); d2.aim = ang(d2, ch); d2.stillT = 2; defs.push(d2);
    }
    if (opt.smoke) { const c = ch0; G.smokes.push({ x: c.x, y: c.y + 2.5, r: UTIL.smoke.r, team: a.team, on: true, t0: G.time, t1: G.time + 99 }); updatePenalty(); for (const q of atks) q.diveUntil = 999; }
    const ha = opt.off ? h.aim : ch0;
    d.task = goTask(P(h.x, h.y), ha, 'hold', 'run', { hold: true, hk: opt.off ? 'off' : 'pre' }); d.aim = ang(d, ha); d.stillT = 2;
    G.clearPts[a.team] = CLEAR_PTS[SK].slice();
    let t = 0, flashed = false;
    while (atks.some(q => q.alive) && defs.some(q => q.alive) && t < 12) {
      G.time += DT; t += DT;
      if (opt.known) reportContact(a.team, d, 'recon');
      if (opt.flash && !flashed && atks.some(q => D(q, d) < 30 && losGrid(q.x, q.y, d.x, d.y))) { flashed = true; d.blindUntil = G.time + 0.75; if (opt.cover) { d.blindDur = 0.75; d.blindCover = flashCover(d, a, a); d.blindFrom = P(a.x, a.y); d.flashRec = { held: true, until: d.blindUntil }; if (!G.fl) G.fl = { n: 0, cover: 0, surv: 0, hold: 0, holdSurv: 0 }; } }
      if (opt.dash && !a.dashed && G.smokes.length && D(a, G.smokes[0]) < G.smokes[0].r + 1.6) { a.dashed = true; a.dashUntil = G.time + UTIL.dash.dur; }
      visionStep(); joinTick(); for (const q of atks) if (q.alive) playerUpdate(q); for (const q of defs) if (q.alive) playerUpdate(q);
    }
    if (atks.some(q => !q.alive)) k1++;
    if (opt.cross ? defs.every(q => !q.alive) : !d.alive) aw++; else if (atks.every(q => !q.alive)) dw++; else none++;
  }
  const n = dw + aw;
  return '架枪方 ' + (100 * dw / Math.max(1, n)).toFixed(0) + '%  拉枪方 ' + (100 * aw / Math.max(1, n)).toFixed(0) + '%  (无结果 ' + none + ')' + (opt.double ? '  架枪方至少杀 1 人 ' + (100 * k1 / N).toFixed(0) + '%' : '');
}
row('同能力 干拉(跑)      ', () => scen({}));
row('同能力 干拉(静步)    ', () => scen({ mode: 'walk' }));
row('闪光拉              ', () => scen({ flash: true }));
row('闪光拉(被闪找掩体)   ', () => scen({ flash: true, cover: true }));
row('出烟 vs 架烟         ', () => scen({ smoke: true }));
row('冲烟+一人跟进 vs 架烟', () => scen({ smoke: true, dash: true, double: true }));
row('已知位置拉          ', () => scen({ known: true }));
row('双人拉              ', () => scen({ double: true }));
row('双人静步拉          ', () => scen({ double: true, mode: 'walk' }));
row('双人拉 知道位置     ', () => scen({ double: true, known: true }));
row('交叉位 vs 单人拉    ', () => scen({ cross: true }));
row('交叉位 vs 双人拉    ', () => scen({ cross: true, double: true }));
row('架枪 静瞄92 vs 拉枪 动瞄80', () => scen({ def: { aimS: 92 } }));
row('架枪 静瞄68 vs 拉枪 动瞄80', () => scen({ def: { aimS: 68 } }));
row('拉枪 动瞄95急停95   ', () => scen({ atk: { aimD: 95, stop: 95 } }));
row('拉枪 动瞄65急停60   ', () => scen({ atk: { aimD: 65, stop: 60 } }));
row('经济局 短铳无甲 干拉 ', () => scen({ aw: 'pistol', aa: 0 }));
row('经济局 短铳无甲 已知 ', () => scen({ aw: 'pistol', aa: 0, known: true }));
row('经济局 短铳 双人拉   ', () => scen({ aw: 'pistol', aa: 0, double: true }));
// v18.0 两人面对面，都看得见，看多久分出胜负、打多少发
function rangeDuel(d0, d1, wp, wp2 = wp) {
  const T = [], S = []; let still = 0, none = 0, won = 0;
  for (let i = 0; i < N; i++) {
    newMatch(700 + i); G.phase = 'live'; G.time = 10; for (const p of G.players) p.alive = false;
    const a = G.players[0], b = G.players[5]; let x, y;
    do { x = pick(WALK); y = pick(WALK); } while (D(x, y) < d0 || D(x, y) > d1 || !losGrid(x.x, x.y, y.x, y.y));
    for (const [p, q, o] of [[a, x, y], [b, y, x]]) { p.st = { ...BASE }; p.weapon = p === a ? wp : wp2; p.mag = WEAPONS[p.weapon].mag; resetPlayer(p, P(q.x, q.y), ang(q, o)); p.armor = 50; p.stillT = 2; p.task = goTask(q, o, 'hold', 'run', { hold: true, hk: 'pre', noCover: true }); }
    let t = 0, st = 0, mx = 0;
    while (a.alive && b.alive && t < 12) { G.time += DT; t += DT; visionStep(); playerUpdate(a); if (b.alive) playerUpdate(b); if (canSeeAnyEnemy(a) && canSeeAnyEnemy(b) && a.speed < 0.1 && b.speed < 0.1) mx = Math.max(mx, st += DT); else st = 0; }
    if (a.alive && b.alive) none++; else { T.push(t); if (a.alive) won++; }
    S.push(a.shotN + b.shotN); if (mx > 1.5) still++;
  }
  T.sort((p, q) => p - q); S.sort((p, q) => p - q);
  const q = (L, k) => L[Math.floor(L.length * k)] || 0;
  return (wp2 === wp ? '' : '前者赢 ' + (100 * won / N).toFixed(0) + '% 后者赢 ' + (100 * (T.length - won) / N).toFixed(0) + '%  ') + '打死用时 中位 ' + q(T, 0.5).toFixed(2) + ' 90分位 ' + q(T, 0.9).toFixed(2) + ' 秒  两人共 ' + q(S, 0.5) + ' 发（90分位 ' + q(S, 0.9) + '）  都不动超过 1.5 秒 ' + (100 * still / N).toFixed(1) + '%  (无结果 ' + none + ')';
}
for (const [nm, wp] of [['步枪', 'falcon'], ['冲锋', 'viper'], ['手枪', 'pistol']]) for (const [r, a, b] of [['近', 4, 8], ['中', 9, 13], ['远', 17, 24]]) row('v18.0 面对面 ' + nm + r, () => rangeDuel(a, b, wp));
for (const [nm, wp] of [['冲锋对步枪', 'viper'], ['手枪对步枪', 'sentry']]) for (const [r, a, b] of [['近', 4, 8], ['中', 9, 13], ['远', 17, 24]]) row('v18.3 面对面 ' + nm + r, () => rangeDuel(a, b, wp, 'falcon'));
// v18.6 墙角：一个人架着，另一个从墙后横拉出来。who = 拉的人贴墙（near）还是离墙远（far）；ghost = 准星放的那个枪位上没人，人站在旁边
let NOPRE = false; if (typeof prefireWhy === 'function') { const w0 = prefireWhy; prefireWhy = (p, q) => NOPRE ? '' : w0(p, q); }
function corner(who, o = {}) {
  let hw = 0, pw = 0, none = 0, hf = 0, pf = 0; const W = { 1: [0, 0], 0: [0, 0], '-1': [0, 0] }; NOPRE = !o.pre;
  for (let i = 0; i < N; i++) {
    newMatch(700 + i); G.phase = 'live'; G.time = 10; for (const p of G.players) p.alive = false;
    const a = G.players[0], b = G.players[5]; let h, w, s, e, k = 0;
    for (;;) {
      if (++k > 60000) return '找不到位置';
      h = pick(WALK); w = pick(WALK); if (D(h, w) < 8 || D(h, w) > 16 || !losGrid(h.x, h.y, w.x, w.y)) continue;
      const [dx, dy] = pick([[3, 0], [-3, 0], [0, 3], [0, -3]]); s = P(w.x + dx, w.y + dy);
      if (!walkP(s.x, s.y) || !clearLine(s.x, s.y, w.x, w.y) || bodyOutX(h, s) || bodyOutX(s, h)) continue;
      e = edgeOf(s, h); if (!e.c) continue;
      if (who === 'near' ? e.dq > e.dp * 1.7 : e.dp > e.dq * 1.7) break;
    }
    let sp = h; if (o.ghost) { const L = WALK.filter(q => D(q, h) > 1.4 && D(q, h) < 3 && losGrid(q.x, q.y, w.x, w.y) && !losGrid(q.x, q.y, s.x, s.y)); if (!L.length) { none++; continue; } sp = pick(L); }
    for (const [p, q, f] of [[a, s, h], [b, sp, w]]) { p.st = { ...BASE }; p.weapon = 'falcon'; resetPlayer(p, P(q.x, q.y), ang(q, f)); p.armor = 50; }
    let w0 = w; for (let t = 0.05; t < 1; t += 0.05) { const q = P(lerp(s.x, w.x, t), lerp(s.y, w.y, t)); if (losGrid(q.x, q.y, sp.x, sp.y)) { w0 = q; break; } }
    b.aim = ang(b, w0); a.aim = e.a; b.stillT = 2; if (o.warn) b.warn = { x: w0.x, y: w0.y, t: G.time, k: o.warn }; // v18.7
    b.task = goTask(sp, w0, 'hold', 'run', { hold: true, hk: 'pre', noCover: true }); a.task = goTask(w, h, 'go', o.mode || 'run', { noCover: true });
    G.clearPts[a.team] = [P(h.x, h.y)]; if (o.pre) G.time = 8, reportContact(a.team, { id: b.id, x: h.x, y: h.y, team: b.team, alive: true, speed: 0 }, 'recon'), G.time = 10;
    let t = 0, fs = 0, wf;
    while (a.alive && b.alive && t < 8) { G.time += DT; t += DT; visionStep(); if (!fs) { const x = b.spot[a.id] && b.spot[a.id].vis, y = a.spot[b.id] && a.spot[b.id].vis; if (x || y) { fs = 1; if (x && !y) hf++; if (y && !x) pf++; } } playerUpdate(a); if (wf === undefined && a.wf) wf = a.wf.r; if (b.alive) playerUpdate(b); }
    if (a.alive && b.alive) none++; else if (b.alive) hw++; else pw++;
    if (wf !== undefined && a.alive !== b.alive) { W[wf][0]++; if (a.alive) W[wf][1]++; }
  }
  NOPRE = false; const n = hw + pw;
  return '架枪方 ' + (100 * hw / Math.max(1, n)).toFixed(0) + '%  拉枪方 ' + (100 * pw / Math.max(1, n)).toFixed(0) + '%  先看到的：架枪方 ' + (100 * hf / N).toFixed(0) + '% 拉枪方 ' + (100 * pf / N).toFixed(0) + '%  按路线算拉枪方赢：' + [[1, '我先看到'], [0, '差不多'], [-1, '他先看到']].map(([k, n]) => n + ' ' + W[k][0] + ' 次 ' + (100 * W[k][1] / Math.max(1, W[k][0])).toFixed(0) + '%').join('、') + '  (无结果 ' + none + ')';
}
const bodyOutX = typeof bodyOut === 'function' ? bodyOut : (a, b) => losGrid(a.x, a.y, b.x, b.y);
row('v18.6 贴墙的人 静步拉出去     ', () => corner('near', { mode: 'walk' }));
row('v18.6 贴墙的人 跑着拉出去     ', () => corner('near'));
row('v18.6 离墙远的人 静步拉出去   ', () => corner('far', { mode: 'walk' }));
row('v18.6 离墙远的人 跑着拉出去   ', () => corner('far'));
row('v18.6 贴墙 知道位置 提前抢    ', () => corner('near', { pre: true }));
row('v18.6 贴墙 以为在那 其实在旁边', () => corner('near', { pre: true, ghost: true }));
// v18.7 架枪的人有预警；两个人都只看见对方肩膀时会不会干等
for (const [nm, k] of [['没预警    ', 0], ['听到脚步  ', 1], ['看见过肩膀', 2]]) for (const [n2, who] of [['贴墙拉  ', 'near'], ['离墙远拉', 'far']]) row('v18.7 架枪方' + nm + ' ' + n2, () => corner(who, { warn: k }));
function shoulders() {
  const T = []; let none = 0, mx = 0;
  for (let i = 0; i < N; i++) {
    newMatch(700 + i); G.phase = 'live'; G.time = 10; for (const p of G.players) p.alive = false;
    const a = G.players[0], b = G.players[5]; let x, y, k = 0;
    do { if (++k > 200000) return '找不到位置'; const u = pick(WALK), v = pick(WALK); x = P(u.x + rr(-0.4, 0.4), u.y + rr(-0.4, 0.4)); y = P(v.x + rr(-0.4, 0.4), v.y + rr(-0.4, 0.4)); } while (D(x, y) < 5 || D(x, y) > 16 || bodySeen(x, y) !== 1 || bodySeen(y, x) !== 1);
    for (const [p, q, o] of [[a, x, y], [b, y, x]]) { p.st = { ...BASE }; p.weapon = 'falcon'; resetPlayer(p, P(q.x, q.y), ang(q, o)); p.armor = 50; p.stillT = 2; p.task = goTask(P(q.x, q.y), o, 'hold', 'run', { hold: true, hk: 'pre', noCover: true }); }
    let t = 0, w = 0; const n0 = () => (a.shotN || 0) + (b.shotN || 0); let n = n0();
    while (a.alive && b.alive && t < 12) { G.time += DT; t += DT; visionStep(); playerUpdate(a); if (b.alive) playerUpdate(b); if (n0() > n || !canSeeAnyEnemy(a) || !canSeeAnyEnemy(b)) { n = n0(); w = 0; } else mx = Math.max(mx, w += DT); }
    if (a.alive && b.alive) none++; else T.push(t);
  }
  T.sort((p, q) => p - q); const q = k => (T[Math.floor(T.length * k)] || 0).toFixed(2);
  return '打死用时 中位 ' + q(0.5) + ' 90分位 ' + q(0.9) + ' 秒，互相看着都不开枪最长 ' + mx.toFixed(2) + ' 秒  (无结果 ' + none + ')';
}
row('v18.7 两人都只看见对方肩膀   ', () => shoulders());
loadMap('mist');
row('v12（雾林站 B 主道）');
row('v12 预瞄位 vs 单人拉 ', () => scen({ pre: true, site: 'B' }));
row('v12 非预瞄位 vs 单人拉', () => scen({ off: true, site: 'B' }));
row('v12 预瞄位 vs 双人拉 ', () => scen({ pre: true, double: true, site: 'B' }));
row('v12 非预瞄位 vs 双人拉', () => scen({ off: true, double: true, site: 'B' }));
// v16.1 站在矮墙上：正面隔着箱子只露头 / 同一个人站在平地上 / 侧面打全身
row('v16.1（雾林站的矮墙位）');
loadMap('mist');
function perchDuel(side, ground) {
  let dw = 0, aw = 0, none = 0;
  const pcs = PERCHES.filter(q => q.T.length > 20);
  for (let i = 0; i < N; i++) {
    newMatch(700 + i); G.phase = 'live'; G.time = 10; for (const p of G.players) p.alive = false;
    const pc = pcs[i % pcs.length], d = G.players[5], a = G.players[0];
    // 拉枪的人从看不到的格子走进看得到的格子；两边只差他从哪个方向来
    const L = WALK.filter(w => pc.see[(w.y | 0) * MW + (w.x | 0)] === (side ? 1 : 2) && D(w, pc) > 5 && D(w, pc) < 14);
    const pairs = [];
    for (const w of L) for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const s = P(w.x + dx, w.y + dy); if (walkP(s.x, s.y) && clearLine(s.x, s.y, w.x, w.y) && !losGrid(s.x, s.y, pc.x, pc.y)) pairs.push([s, w]); }
    if (!pairs.length) { none++; continue; }
    const [s, w] = pairs[(i * 7) % pairs.length];
    let w0 = w; for (let k = 0.1; k < 1; k += 0.1) { const q = P(lerp(s.x, w.x, k), lerp(s.y, w.y, k)); if (losGrid(q.x, q.y, pc.x, pc.y)) { w0 = q; break; } } // 枪口架在他先露头的地方
    for (const p of [a, d]) { p.st = { ...BASE }; p.weapon = 'falcon'; }
    resetPlayer(a, s, ang(s, w)); resetPlayer(d, P(pc.x, pc.y), ang(pc, w0)); for (const p of [a, d]) p.armor = 50;
    a.task = goTask(w, pc, 'go', 'run', { noCover: true });
    d.task = goTask(pc.foot, w0, 'hold', 'run', { hold: true, hk: 'pre', noCover: true, perch: pc }); d.up = pc; d.z = 1; d.stillT = 2;
    if (ground) { GROUND = true; } // 对照：同样的位置，按打全身算
    let t = 0;
    while (a.alive && d.alive && t < 12) { G.time += DT; t += DT; visionStep(); playerUpdate(a); if (d.alive) playerUpdate(d); }
    GROUND = false;
    if (!d.alive) aw++; else if (!a.alive) dw++; else none++;
  }
  const n = dw + aw; return '架枪方 ' + (100 * dw / Math.max(1, n)).toFixed(0) + '%  拉枪方 ' + (100 * aw / Math.max(1, n)).toFixed(0) + '%  (无结果 ' + none + ')';
}
let GROUND = false; { const h0 = headOnly; headOnly = (s, t) => !GROUND && h0(s, t); }
row('隔着箱子只露头      ', () => perchDuel(false));
row('同样位置当全身打    ', () => perchDuel(false, true));
row('从露全身的一侧拉    ', () => perchDuel(true));
`, { N, K: +K, KN });
