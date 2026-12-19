// 统计实战中 架枪 vs 拉枪 的条件分布
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const code = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(code + `
const C = {};
const _see = see;
see = function (o, t, l, d) {
  const before = o.spot[t.id];
  _see(o, t, l, d);
  const sp = o.spot[t.id];
  if (sp && sp !== before && sp.kind === 'hold') {
    const c = G.intel[t.team].c.get(o.id);
    sp.c_known = !!(c && c.src !== 'heard' && G.time - c.t < 4 && D(c, o) < 2.2);
    sp.c_multi = Object.keys(o.spot).filter(id => o.spot[id].vis && byId(+id).alive && G.time - o.spot[id].first < 1.5).length >= 2;
    sp.c_flash = G.time - o.blindUntil < 1.0 && o.blindUntil > 0;
  }
};
const _kill = kill;
kill = function (t, src, head, wname) {
  if (src && src.team !== t.team) {
    const ks = src.spot[t.id], vs = t.spot[src.id];
    const kk = ks ? ks.kind : 'none', vk = vs ? vs.kind : 'none';
    let H = null, Pk = null;
    if (kk === 'hold' && vk === 'peek') { H = src; Pk = t; } else if (kk === 'peek' && vk === 'hold') { H = t; Pk = src; }
    const key = H ? 'HvP' : kk + '>' + vk;
    let cond = '';
    if (H) {
      const sp = H.spot[Pk.id];
      cond = (H.team === G.atk ? 'H=atk' : 'H=def') + (sp.c_flash ? ' flash' : '') + (sp.c_known ? ' known' : '') + (sp.c_multi ? ' multi' : '');
      const o = C[cond] || (C[cond] = [0, 0]); o[0]++; if (H === src) o[1]++;
    } else { const o = C[key] || (C[key] = [0, 0]); o[0]++; }
  }
  return _kill(t, src, head, wname);
};
for (let s = 101; s < 107; s++) simMatch(s);
for (const [k, v] of Object.entries(C).sort((a, b) => b[1][0] - a[1][0])) console.log(k.padEnd(30), v[0], v[1] ? (100 * v[1] / v[0]).toFixed(0) + '% 架枪胜' : '');
`, ctx);
