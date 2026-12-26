// 读用户在战术板上摆的战术：node tools/board/read.js 文件（战术板存的 .json，或复制出来的整段文字）
// 不给文件：检查所有样例的站位、下包点和道具数
const fs = require('fs'), path = require('path'), run = require('../run.js'), src = path.join(__dirname, '..', '..', 'src');
const code = fs.readdirSync(src).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(src, f), 'utf8')).concat('{', fs.readFileSync(path.join(__dirname, 'plan.js'), 'utf8'), fs.readFileSync(path.join(__dirname, 'samples.js'), 'utf8')).join('\n');
run(code + `
if (FILE) { const pl = readPlan(FILE); loadMap(pl.map); console.log(describe(pl)); }
else for (const s of SAMPLES) {
  loadMap('mist'); const pl = s.build(), bad = [], TL = timeline(pl), back = readPlan(describe(pl)); if (JSON.stringify(back) !== JSON.stringify(pl)) bad.push('读回来不一样');
  pl.steps.forEach((st, k) => { const at = idsOf(pl).map(id => [id, posAt(pl, id, k)]); for (const [id, q] of at) { if (!walkP(...q) && !onLow(q[0] | 0, q[1] | 0)) bad.push(k + id + '站不了'); for (const [j, r] of at) if (k && j > id && Math.hypot(q[0] - r[0], q[1] - r[1]) < 0.9) bad.push(k + id + j + '叠在一起'); }
    for (const u of st.u) if (u.k === 'bomb' && !plantList(q0(u)).some(z => (z.x | 0) === (u.x | 0) && (z.y | 0) === (u.y | 0))) bad.push(k + '下不了包'); });
  for (const k in STOCK) if (usedOf(pl, s.side, k) > STOCK[k]) bad.push(UK[k] + '超了');
  console.log(s.id, pl.name, TL.slice(1).map(t => (t.t1 - t.t0).toFixed(1) + '秒').join(' / '), bad.length ? '✗ ' + bad.join('，') : '通过');
}
function q0(u) { return u.x < 32 ? 'A' : 'B'; }
}`, { FILE: process.argv[2] ? fs.readFileSync(process.argv[2], 'utf8') : '', console });
