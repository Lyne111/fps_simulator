// 拼出沙盒页面：node tools/sandbox/build.js → tools/sandbox/index.html（不进仓库）
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', '..', 'src'), rd = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const core = fs.readdirSync(src).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
const out = rd('page.html').replace('/*CODE*/', () => [core, rd('old_port.js'), rd('maps.js'), rd('core.js'), rd('ui.js')].join('\n'));
fs.writeFileSync(path.join(__dirname, 'index.html'), out);
console.log('tools/sandbox/index.html', (out.length / 1024).toFixed(0) + ' KB');
