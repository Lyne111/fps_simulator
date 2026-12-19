// 首杀诊断：被首杀的人当时的任务与对枪状态
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const code = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(code + `
const V = {}; let logs = {};
const _kill = kill;
kill = function (t, src, h, w) {
  if (src && !G.firstBlood) {
    const k = (t.team === G.atk ? 'atk死 ' : 'def死 ') + ((t.task && t.task.label) || '-').replace(/ [A-Za-z\\u4e00-\\u9fa5]+$/, '') + ' | ' + (t.spot[src.id] ? t.spot[src.id].kind : '未看到') + ' vs ' + (src.spot[t.id] ? src.spot[t.id].kind : '-');
    V[k] = (V[k] || 0) + 1;
    if (t.team !== G.atk && t.spot[src.id] && t.spot[src.id].kind === 'peek') console.log('  def moving death t=' + G.t.toFixed(1), 'distToTask=' + (t.task ? D(t, t.task.pos).toFixed(1) : '-'), 'intent=' + t.intent, 'trade=' + (t.trade ? t.trade.act : '-'), 'chase=' + !!t.chase, 'reposT=' + (G.time - (t.reposT || -99)).toFixed(1));
  }
  return _kill(t, src, h, w);
};
for (let s = 301; s < 307; s++) { simMatch(s); for (const l of G.log) { const m = l.msg.match(/(补看|独守|交叉位|轮流看|深位)/); if (m) logs[m[1]] = (logs[m[1]] || 0) + 1; } }
console.log(Object.entries(V).sort((a, b) => b[1] - a[1]).slice(0, 22).map(e => e[1] + '  ' + e[0]).join('\\n'));
console.log(JSON.stringify(logs));
`, ctx);
