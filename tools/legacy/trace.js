// 单回合追踪：node tools/trace.js 种子 回合数
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort();
const code = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const seed = +process.argv[2] || 1, rounds = +process.argv[3] || 3;
const harness = `
newMatch(${seed});
const lines = [];
let lastLog = 0, snapT = 0;
while (G.round <= ${rounds} && G.phase !== 'over') {
  step();
  while (lastLog < G.log.length) { const l = G.log[lastLog++]; lines.push('  [' + l.t.toFixed(1) + '] ' + l.msg); }
  if (G.phase === 'live' && G.t - snapT >= 5) {
    snapT = G.t;
    lines.push('  -- t=' + G.t.toFixed(0) + ' ' + G.players.filter(p => p.alive).map(p => p.name + '@' + zoneName(p.x, p.y) + '(' + p.intent + ')').join(', '));
  }
  if (G.phase === 'buy') snapT = 0;
}
lines.join('\\n');
`;
const ctx = { console };
vm.createContext(ctx);
// 记录击杀
const hook = code.replace("G.feed.unshift(", "log(`击杀：${src ? src.name : '燃烧'} → ${t.name} (${zoneName(t.x,t.y)}, 距离 ${src ? D(src,t).toFixed(1) : '-'}${head ? ', 爆头' : ''})`, 'kill'); G.feed.unshift(");
console.log(vm.runInContext(hook + '\n' + harness, ctx));
