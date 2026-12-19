const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort();
let code = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
code = code.replace("t.alive = false; t.hp = 0;", "if (src && !G.firstBlood) { const sp = t.spot[src.id], ks = src.spot[t.id]; FK.push({ atk: src.team === G.atk, vz: zoneName(t.x, t.y), kz: zoneName(src.x, src.y), vi: t.intent.split(' ')[0] + '[' + (t.task ? t.task.label + (D(t, t.task.pos) < 0.5 ? '✓' : '…') : '') + ']', ki: src.intent.split(' ')[0], d: D(src, t).toFixed(0), t: G.t.toFixed(0), vw: t.weapon, kw: src.weapon, vsaw: sp ? (sp.ready - sp.first).toFixed(2) + (sp.vis ? '' : 'X') : '-', ksaw: ks ? (ks.ready - ks.first).toFixed(2) + '@' + (G.time - ks.first).toFixed(2) : '-', nvis: Object.values(t.spot).filter(s => s.vis).length + '/' + G.players.filter(q => q.alive && q.team === src.team && q.spot[t.id] && q.spot[t.id].vis).length }); } t.alive = false; t.hp = 0;");
const ctx = { console, FK: [] };
vm.createContext(ctx);
vm.runInContext(code + `\nfor (let s = 1; s <= 8; s++) simMatch(s);`, ctx);
for (const f of ctx.FK.slice(0, 60)) console.log(f.atk ? 'ATK' : 'def', `t${f.t}`, `${f.kz}(${f.ki},${f.kw}) -> ${f.vz}(${f.vi},${f.vw}) d${f.d} 受害者反应${f.vsaw} 击杀者反应${f.ksaw} 受害者看到/看到受害者 ${f.nvis}`);
