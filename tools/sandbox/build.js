// 拼出沙盒页面：node tools/sandbox/build.js → tools/sandbox/index.html、mist.html（不进仓库）
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', '..', 'src'), rd = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const core = fs.readdirSync(src).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
// 两页：赤砂港 index.html、雾林站 mist.html
for (const [set, map, file, hint] of [['port', '赤砂港', 'index.html', '例如：选甲，A 点封两个口，中路大厅再窄一点'], ['mist', '雾林站', 'mist.html', '例如：选甲，B侧廊再宽一点，庭院的站房挪到东边']]) {
  const code = [`const SET = '${set}';`, core, ...['old_port.js', 'old_port160.js', 'old_mist.js', 'old_mist161.js', 'maps.js', 'maps_mist.js', 'core.js', 'ui.js'].map(rd)].join('\n');
  const out = rd('page.html').replaceAll('/*MAP*/', map).replace('/*HINT*/', hint).replace('/*CODE*/', () => code);
  fs.writeFileSync(path.join(__dirname, file), out);
  console.log('tools/sandbox/' + file, (out.length / 1024).toFixed(0) + ' KB');
}
