const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort();
let code = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
code = code.replace("t.alive = false; t.hp = 0;", "if (src) { const sp = t.spot[src.id]; KL.push({ atk: src.team === G.atk, blind: G.time < t.blindUntil + 0.2, saw: !!(sp && sp.vis), ready: !!(sp && sp.ready <= G.time), vsp: t.speed, ksp: src.speed, d: D(src, t), fb: !G.firstBlood, vint: t.intent, kblind: G.time < src.blindUntil, hold: !!(t.task && D(t, t.task.pos) < 0.5) }); } t.alive = false; t.hp = 0;");
const N = +process.argv[2] || 4;
const ctx = { console, KL: [] };
vm.createContext(ctx);
vm.runInContext(code + `\nfor (let s = 1; s <= ${N}; s++) simMatch(s);`, ctx);
const K = ctx.KL;
const pct = (n, d) => (100 * n / Math.max(1, d)).toFixed(0) + '%';
for (const [name, f] of [['all', k => true], ['firstblood', k => k.fb]]) {
  const ks = K.filter(f);
  const a = ks.filter(k => k.atk), d = ks.filter(k => !k.atk);
  console.log(`== ${name}: ${ks.length} kills, atk ${pct(a.length, ks.length)}`);
  for (const [lab, g] of [['atk kills', a], ['def kills', d]]) {
    console.log(` ${lab}: victim blind ${pct(g.filter(k => k.blind).length, g.length)}, victim didn't see ${pct(g.filter(k => !k.saw).length, g.length)}, victim saw-not-ready ${pct(g.filter(k => k.saw && !k.ready).length, g.length)}, victim holding ${pct(g.filter(k => k.hold).length, g.length)}, victim moving ${pct(g.filter(k => k.vsp > 0.5).length, g.length)}, avg dist ${(g.reduce((s, k) => s + k.d, 0) / g.length).toFixed(1)}`);
  }
}
const vi = {};
for (const k of K.filter(k => k.atk)) vi[k.vint.split(' ')[0]] = (vi[k.vint.split(' ')[0]] || 0) + 1;
console.log('def victims intent', JSON.stringify(vi));
const ai = {};
for (const k of K.filter(k => !k.atk)) ai[k.vint.split(' ')[0]] = (ai[k.vint.split(' ')[0]] || 0) + 1;
console.log('atk victims intent', JSON.stringify(ai));
