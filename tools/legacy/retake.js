const fs = require('fs'), vm = require('vm');
let code = fs.readdirSync('src').filter(f => /^0[1-8]_/.test(f)).sort().map(f => fs.readFileSync('src/' + f, 'utf8')).join('\n');
code = code.replace("G.planted = true;", "G.planted = true; G.plantState = alive(G.atk).length + 'v' + alive(1 - G.atk).length;");
code = code.replace("G.rs.push({ atkWin: win === G.atk,", "G.rs.push({ ps: G.plantState, atkWin: win === G.atk,");
code = code.replace("firstBlood: false, fkAtk: null,", "firstBlood: false, plantState: null, fkAtk: null,");
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(code + `
const c = {};
for (let s = 1; s <= 10; s++) { simMatch(s); for (const r of G.rs) if (r.planted) { const o = c[r.ps] || (c[r.ps] = [0, 0]); o[0]++; if (r.atkWin) o[1]++; } }
for (const [k, v] of Object.entries(c).sort()) console.log('下包时 进攻v防守', k, '局数', v[0], '进攻胜', (100 * v[1] / v[0]).toFixed(0) + '%');
`, ctx);
