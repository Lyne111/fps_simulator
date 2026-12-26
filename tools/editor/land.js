// 把地图编辑器存的 .json 转成游戏地图：node tools/editor/land.js 地图.json 编号 [--force]
// 写出 src/03_map_<编号>.js；构建后游戏的地图按钮会自动多出这张图。编号用小写字母和数字，例如 harbor
const fs = require('fs'), path = require('path'), vm = require('vm');
const [file, id] = process.argv.slice(2).filter(a => !a.startsWith('--')), force = process.argv.includes('--force');
const die = t => { console.error(t); process.exit(1); };
if (!file || !id) die('用法：node tools/editor/land.js 地图.json 编号 [--force]');
if (!/^[a-z][a-z0-9]{1,15}$/.test(id) || ['port', 'mist', 'edit'].includes(id)) die('编号只能用 2–16 个小写字母和数字，字母开头，不能是 port、mist、edit');
const src = path.join(__dirname, '..', '..', 'src'), out = path.join(src, `03_map_${id}.js`);
if (fs.existsSync(out) && !force) die(`已经有 ${path.basename(out)}，要换掉就加 --force`);
const code = fs.readdirSync(src).filter(f => /^0[1-8]_.*\.js$/.test(f) && f !== path.basename(out)).sort().map(f => path.join(src, f)).concat(path.join(__dirname, '../sandbox/core.js')).map(f => fs.readFileSync(f, 'utf8')).join('\n');
const box = { console, TXT: fs.readFileSync(file, 'utf8'), ID: id, res: null };
try {
  vm.runInNewContext(code + '\n{' + fs.readFileSync(path.join(__dirname, 'doc.js'), 'utf8') + `
if (MAPS[ID]) throw new Error('编号 ' + ID + ' 已经被别的地图用了');
const d = readDoc(TXT); if (!d.nav || !d.sites) throw new Error('这张图还没有关键点，先在编辑器里把左边红色的问题处理完');
const m = MAPS.edit = toGame(d); loadMap('edit');
const L = checklist(d, crossSight()), J = JSON.stringify, line = (k, v) => '  ' + k + ': ' + v + ',\\n';
let s = '// 由地图编辑器导出，用 tools/editor/land.js 生成。要改就改 .json 再转一次，不要手改这里\\nMAPS.' + ID + ' = {\\n';
for (const k in m) {
  const v = m[k];
  if (typeof v === 'function') s += line(k, '() => (' + J(v()) + ')');
  else if (k === 'rows' || k === 'zoneRows') s += line(k, '[\\n' + v.map(r => '    ' + J(r) + ',\\n').join('') + '  ]');
  else s += line(k, J(v));
}
res = { s: s + '};\\n', name: d.name, bad: L.filter(c => c.lv === 2).map(c => c.t), warn: L.filter(c => c.lv === 1).map(c => c.t) };
}`, box);
} catch (e) { die('转不了：' + e.message); }
const r = box.res;
r.warn.forEach(t => console.log('  提醒：' + t));
if (r.bad.length) die('有必须改的问题，没有写出文件：\n' + r.bad.map(t => '  ✗ ' + t).join('\n'));
fs.writeFileSync(out, r.s);
console.log(`${r.name} → src/${path.basename(out)}。接下来：node tools/build.js，再跑 node tools/mapcheck.js ${id} 和 node tools/test.js 30 501 ${id}`);
