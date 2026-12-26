// 对枪场景表：node tools/duel2.js [每场景次数]
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const code = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const N = +process.argv[2] || 300;
const ctx = { console, N }; vm.createContext(ctx);
vm.runInContext(code + `
loadMap('port');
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
      visionStep(); for (const q of atks) if (q.alive) playerUpdate(q); for (const q of defs) if (q.alive) playerUpdate(q);
    }
    if (atks.some(q => !q.alive)) k1++;
    if (opt.cross ? defs.every(q => !q.alive) : !d.alive) aw++; else if (atks.every(q => !q.alive)) dw++; else none++;
  }
  const n = dw + aw;
  return '架枪方 ' + (100 * dw / Math.max(1, n)).toFixed(0) + '%  拉枪方 ' + (100 * aw / Math.max(1, n)).toFixed(0) + '%  (无结果 ' + none + ')' + (opt.double ? '  架枪方至少杀 1 人 ' + (100 * k1 / N).toFixed(0) + '%' : '');
}
console.log('同能力 干拉(跑)      ', scen({}));
console.log('同能力 干拉(静步)    ', scen({ mode: 'walk' }));
console.log('闪光拉              ', scen({ flash: true }));
console.log('闪光拉(被闪找掩体)   ', scen({ flash: true, cover: true }));
console.log('出烟 vs 架烟         ', scen({ smoke: true }));
console.log('冲烟+一人跟进 vs 架烟', scen({ smoke: true, dash: true, double: true }));
console.log('已知位置拉          ', scen({ known: true }));
console.log('双人拉              ', scen({ double: true }));
console.log('交叉位 vs 单人拉    ', scen({ cross: true }));
console.log('交叉位 vs 双人拉    ', scen({ cross: true, double: true }));
console.log('架枪 静瞄92 vs 拉枪 动瞄80', scen({ def: { aimS: 92 } }));
console.log('架枪 静瞄68 vs 拉枪 动瞄80', scen({ def: { aimS: 68 } }));
console.log('拉枪 动瞄95急停95   ', scen({ atk: { aimD: 95, stop: 95 } }));
console.log('拉枪 动瞄65急停60   ', scen({ atk: { aimD: 65, stop: 60 } }));
console.log('经济局 短铳无甲 干拉 ', scen({ aw: 'pistol', aa: 0 }));
console.log('经济局 短铳无甲 已知 ', scen({ aw: 'pistol', aa: 0, known: true }));
console.log('经济局 短铳 双人拉   ', scen({ aw: 'pistol', aa: 0, double: true }));
loadMap('mist');
console.log('v12（雾林站 B 主道）');
console.log('v12 预瞄位 vs 单人拉 ', scen({ pre: true, site: 'B' }));
console.log('v12 非预瞄位 vs 单人拉', scen({ off: true, site: 'B' }));
console.log('v12 预瞄位 vs 双人拉 ', scen({ pre: true, double: true, site: 'B' }));
console.log('v12 非预瞄位 vs 双人拉', scen({ off: true, double: true, site: 'B' }));
// v16.1 站在矮墙上：正面隔着箱子只露头 / 同一个人站在平地上 / 侧面打全身
console.log('v16.1（雾林站的矮墙位）');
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
console.log('隔着箱子只露头      ', perchDuel(false));
console.log('同样位置当全身打    ', perchDuel(false, true));
console.log('从露全身的一侧拉    ', perchDuel(true));
`, ctx);
