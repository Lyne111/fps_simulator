// 拼出地图编辑器：node tools/editor/build.js → tools/editor/index.html（单个文件，双击就能用；不进仓库）
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', '..', 'src'), rd = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const core = fs.readdirSync(src).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
// 编辑器自己的代码再包一层，名字不会和游戏的撞上
// 试打的后台线程用同一份游戏核心，按记号从页面脚本里切出来，不用再存一遍
const cut = (k, s) => `/*[${k}*/\n${s}\n/*${k}]*/`;
const code = [cut('core', core), rd('../sandbox/core.js'), '{', cut('doc', rd('doc.js')), rd('derive.js'), cut('play', rd('play.js')), rd('ui.js'), '}'].join('\n');
const out = rd('page.html').replace('/*CODE*/', () => code);
fs.writeFileSync(path.join(__dirname, 'index.html'), out);
console.log('tools/editor/index.html', (out.length / 1024).toFixed(0) + ' KB');
