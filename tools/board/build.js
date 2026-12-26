// 拼出战术板：node tools/board/build.js → tools/board/index.html（单个文件，双击就能用）
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', '..', 'src'), rd = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const core = fs.readdirSync(src).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
const out = rd('page.html').replace('/*CODE*/', () => [core, '{', rd('plan.js'), rd('samples.js'), rd('ui.js'), '}'].join('\n'));
fs.writeFileSync(path.join(__dirname, 'index.html'), out);
console.log('tools/board/index.html', (out.length / 1024).toFixed(0) + ' KB');
