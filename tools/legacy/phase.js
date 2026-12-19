const fs = require('fs'), vm = require('vm');
let code = fs.readdirSync('src').filter(f => /^0[1-8]_/.test(f)).sort().map(f => fs.readFileSync('src/' + f, 'utf8')).join('\n');
code = code.replace("t.alive = false; t.hp = 0;", `if (src) { const ph = G.planted ? 'post' : G.brains[G.atk].phase; const k = ph + (src.team === G.atk ? ':atk' : ':def'); KC[k] = (KC[k] || 0) + 1; const z = zoneName(t.x, t.y) + (src.team === G.atk ? '+atk' : '+def'); if (ph !== 'exec' && ph !== 'post') ZC[z] = (ZC[z] || 0) + 1; } t.alive = false; t.hp = 0;`);
const ctx = { console, KC: {}, ZC: {} }; vm.createContext(ctx);
vm.runInContext(code + `for (let s = 1; s <= 8; s++) simMatch(s);`, ctx);
console.log(JSON.stringify(ctx.KC, null, 0));
console.log(Object.entries(ctx.ZC).sort((a, b) => b[1] - a[1]).slice(0, 20).map(e => e[0] + ' ' + e[1]).join('\n'));
