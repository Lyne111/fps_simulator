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
  const ch0 = SITES.A.entries.main.choke;
  const open = HOLDS.A.main.filter(h => !coverBetween(ch0, h));
  const holds = (open.length ? open : HOLDS.A.main).slice(0, 4);
  for (let i = 0; i < N; i++) {
    newMatch(700 + i); G.phase = 'live';
    for (const p of G.players) p.alive = false;
    const h = holds[i % holds.length];
    const d = G.players[5], a = G.players[0], a2 = G.players[1], d2 = G.players[6];
    d.st = { ...BASE, ...(opt.def || {}) }; a.st = { ...BASE, ...(opt.atk || {}) }; a2.st = { ...BASE };
    const atks = opt.double ? [a, a2] : [a];
    resetPlayer(d, P(h.x, h.y), 0);
    atks.forEach((q, k) => { resetPlayer(q, P(7.5 + k * 1.1, 27 + k * 0.6), 0); q.weapon = opt.aw || 'falcon'; q.mag = WEAPONS[q.weapon].mag; q.armor = opt.aa ?? 50;
      q.task = goTask(P(8.5 + k, 12), null, 'go', opt.mode || 'run'); });
    d.weapon = 'falcon'; d.mag = 25; d.armor = 50;
    const defs = [d];
    if (opt.cross) {
      const ch = SITES.A.entries.main.choke, h2 = pickCross(HOLDS.A.main, h, ch, [h]);
      d2.st = { ...BASE }; resetPlayer(d2, P(h2.x, h2.y), 0); d2.weapon = 'falcon'; d2.mag = 25; d2.armor = 50;
      d2.task = goTask(P(h2.x, h2.y), ch, 'hold', 'run'); d2.aim = ang(d2, ch); d2.stillT = 2; defs.push(d2);
    }
    if (opt.smoke) { const c = SITES.A.entries.main.choke; G.smokes.push({ x: c.x, y: c.y + 2.5, r: UTIL.smoke.r, team: a.team, on: true, t0: G.time, t1: G.time + 99 }); updatePenalty(); for (const q of atks) q.diveUntil = 999; }
    d.task = goTask(P(h.x, h.y), SITES.A.entries.main.choke, 'hold', 'run'); d.aim = ang(d, SITES.A.entries.main.choke); d.stillT = 2;
    G.clearPts[a.team] = CLEAR_PTS.A.slice();
    let t = 0, flashed = false;
    while (atks.some(q => q.alive) && defs.some(q => q.alive) && t < 12) {
      G.time += DT; t += DT;
      if (opt.known) reportContact(a.team, d, 'recon');
      if (opt.flash && !flashed && atks.some(q => D(q, d) < 30 && losGrid(q.x, q.y, d.x, d.y))) { flashed = true; d.blindUntil = G.time + 0.75; if (opt.cover) { d.blindDur = 0.75; d.blindCover = flashCover(d, a, a); d.blindFrom = P(a.x, a.y); d.flashRec = { held: true, until: d.blindUntil }; if (!G.fl) G.fl = { n: 0, cover: 0, surv: 0, hold: 0, holdSurv: 0 }; } }
      if (opt.dash && !a.dashed && G.smokes.length && D(a, G.smokes[0]) < G.smokes[0].r + 1.6) { a.dashed = true; a.dashUntil = G.time + UTIL.dash.dur; }
      visionStep(); for (const q of atks) if (q.alive) playerUpdate(q); for (const q of defs) if (q.alive) playerUpdate(q);
    }
    if (opt.cross ? defs.every(q => !q.alive) : !d.alive) aw++; else if (atks.every(q => !q.alive)) dw++; else none++;
  }
  const n = dw + aw;
  return '架枪方 ' + (100 * dw / Math.max(1, n)).toFixed(0) + '%  拉枪方 ' + (100 * aw / Math.max(1, n)).toFixed(0) + '%  (无结果 ' + none + ')';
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
`, ctx);
