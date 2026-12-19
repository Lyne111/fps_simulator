// 打包成单个 index.html：node tools/build.js
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'src');
const js = fs.readdirSync(dir).filter(f => /^\d\d_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const head = fs.readFileSync(path.join(dir, 'head.html'), 'utf8');
const out = head + '<script>\n{\n' + js + '\n}\n</script>\n</body>\n</html>\n';
fs.writeFileSync(path.join(__dirname, '..', 'index.html'), out);
console.log('index.html', (out.length / 1024).toFixed(0) + ' KB');
