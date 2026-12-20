// 对枪模型单测：两人在开阔地对视
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort();
const code = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const h = `
function duel(wA, wB, dist, opts = {}) {
  let winA = 0, tt = 0;
  const N = 600;
  for (let i = 0; i < N; i++) {
    newMatch(1000 + i);
    G.phase = 'live';
    for (const p of G.players) { p.alive = false; }
    const a = G.players[0], b = G.players[5];
    // 都是同样的数值
    for (const p of [a, b]) { p.st = { ...p.st, aim: 80, reaction: 80, sense: 80, comp: 80, aggr: 50, team: 50 }; }
    resetPlayer(a, P(32, 13), 0); resetPlayer(b, P(32, 13 + dist), 0);
    a.weapon = wA; b.weapon = wB; a.mag = WEAPONS[wA].mag; b.mag = WEAPONS[wB].mag;
    a.armor = opts.armA ?? 50; b.armor = opts.armB ?? 50;
    a.aim = ang(a, b) + (opts.offA || 0); b.aim = ang(b, a) + (opts.offB || 0);
    a.task = goTask(a, b, 'hold', 'run'); b.task = goTask(b, a, 'hold', 'run');
    let t = 0;
    while (a.alive && b.alive && t < 10) { G.time += DT; t += DT; visionStep(); playerUpdate(a); playerUpdate(b); }
    if (a.alive && !b.alive) winA++;
    tt += t;
  }
  return (100 * winA / N).toFixed(0) + '% A胜, 平均 ' + (tt / N).toFixed(2) + 's';
}
console.log('步枪 vs 步枪 15格', duel('falcon', 'falcon', 15));
console.log('步枪 vs 手枪 15格', duel('falcon', 'pistol', 15));
console.log('步枪 vs 手枪(无甲) 15格', duel('falcon', 'pistol', 15, { armB: 0 }));
console.log('步枪 vs 毒蛇 8格', duel('falcon', 'viper', 8));
console.log('步枪 vs 哨兵 8格', duel('falcon', 'sentry', 8));
console.log('狙击 vs 步枪 25格', duel('longbow', 'falcon', 25));
console.log('步枪 预瞄 vs 步枪 未预瞄(偏60°) 15格', duel('falcon', 'falcon', 15, { offB: 1.0 }));
`;
const ctx = { console }; vm.createContext(ctx); vm.runInContext(code + h, ctx);
