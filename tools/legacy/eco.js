const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const code = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(code + `
const rows = {};
for (let s = 1; s <= 6; s++) { simMatch(s); for (const r of G.rs) { const k = r.econ + ' vs ' + r.defEcon; const o = rows[k] || (rows[k] = [0, 0]); o[0]++; if (r.atkWin) o[1]++; } }
for (const [k, v] of Object.entries(rows)) console.log(k.padEnd(18), v[0], '进攻胜', (100 * v[1] / v[0]).toFixed(0) + '%');
`, ctx);
