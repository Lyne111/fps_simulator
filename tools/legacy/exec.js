const fs = require('fs'), vm = require('vm');
let code = fs.readdirSync('src').filter(f => /^0[1-8]_/.test(f)).sort().map(f => fs.readFileSync('src/' + f, 'utf8')).join('\n');
code = code.replace("t.alive = false; t.hp = 0;", `if (src && !G.planted && G.brains[G.atk].phase === 'exec') { const sp = t.spot[src.id]; KL.push({ atk: src.team === G.atk, blind: G.time < t.blindUntil + 0.1, saw: !!(sp && sp.vis), ready: !!(sp && sp.ready <= G.time), nsee: G.players.filter(q => q.alive && q.team === src.team && q.spot[t.id] && q.spot[t.id].vis).length, vmov: t.speed > 0.5, kmov: src.speed > 0.5, vi: t.intent.split(' ')[0], ki: src.intent.split(' ')[0], d: D(src, t), smoke: smokeAt(t.x, t.y) || smokeAt(src.x, src.y), hp: src.hp }); } t.alive = false; t.hp = 0;`);
const ctx = { console, KL: [] }; vm.createContext(ctx);
vm.runInContext(code + `for (let s = 1; s <= 8; s++) simMatch(s);`, ctx);
const K = ctx.KL, pct = (n, d) => (100 * n / Math.max(1, d)).toFixed(0) + '%';
const a = K.filter(k => k.atk), d = K.filter(k => !k.atk);
console.log('执行阶段击杀: 进攻', a.length, '防守', d.length);
for (const [n, g] of [['进攻击杀(防守阵亡)', a], ['防守击杀(进攻阵亡)', d]]) {
  console.log(n, '受害者被闪', pct(g.filter(k => k.blind).length, g.length), '受害者没看到', pct(g.filter(k => !k.saw).length, g.length), '受害者看到未反应', pct(g.filter(k => k.saw && !k.ready).length, g.length), '受害者移动', pct(g.filter(k => k.vmov).length, g.length), '多人看到受害者', pct(g.filter(k => k.nsee >= 2).length, g.length), '烟里', pct(g.filter(k => k.smoke).length, g.length), '平均距离', (g.reduce((s, k) => s + k.d, 0) / g.length).toFixed(1));
  const c = {}; for (const k of g) c[k.vi] = (c[k.vi] || 0) + 1; console.log('  受害者状态', JSON.stringify(c));
}
