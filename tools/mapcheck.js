// 检查地图：node tools/mapcheck.js [地图…]，也可以直接写地图编辑器存的 .json。不写地图就检查两张图和沙盒里的候选（雾林站是 myi / mbing）；port / mist 是游戏里的地图，old / oldmist 是旧版
const fs = require('fs'), path = require('path'), run = require('./run');
const LIST = process.argv.slice(2).filter(a => !a.startsWith('--')), FLAG = process.argv.filter(a => a.startsWith('--'));
if (LIST.length !== 1) { // 多张图：各开一个进程同时跑，按顺序打印
  const { spawn } = require('child_process');
  Promise.all((LIST.length ? LIST : ['port', 'yi', 'bing', 'mist', 'myi', 'mbing']).map(id => new Promise(ok => {
    let o = ''; const c = spawn(process.execPath, [__filename, id, ...FLAG]);
    c.stdout.on('data', d => { o += d; }); c.stderr.on('data', d => { o += d; }); c.on('close', code => ok([o, code]));
  }))).then(L => { for (const [o, code] of L) { process.stdout.write(o); if (code) process.exitCode = 1; } });
  return;
}
const dir = path.join(__dirname, '..', 'src'), sb = path.join(__dirname, 'sandbox');
const code = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8'))
  .concat(['old_port.js', 'old_port160.js', 'old_mist.js', 'old_mist161.js', 'maps.js', 'maps_mist.js', 'core.js'].map(f => fs.readFileSync(path.join(sb, f), 'utf8'))).join('\n')
  + (/\.json$/.test(LIST[0]) ? '\n{' + fs.readFileSync(path.join(__dirname, 'editor', 'doc.js'), 'utf8') + '\nconst d = readDoc(TXT); if (!d.nav) throw new Error("这张图还没有关键点"); MAPS[ARGS[0]] = toGame(d); }' : '');
run(code + `
const pc = v => (v * 100).toFixed(0) + '%';
let bad = 0;
for (const id of ARGS) {
  if (!MAPS[id]) { console.log('没有地图 ' + id); bad++; continue; }
  loadMap(id);
  if (SHOW) { console.log('   ' + Array.from({ length: MW }, (_, x) => x % 10 ? ' ' : x / 10).join('')); for (let y = 0; y < MH; y++) { let s = ''; for (let x = 0; x < MW; x++) { const t = grid[y * MW + x]; s += t === 1 ? '#' : t === 2 ? 'X' : t === 3 ? '-' : plantZ[y * MW + x] ? 'o' : '.'; } console.log(String(y).padStart(2) + ' ' + s); } }
  const r = checkMap(), nm = k => ZONES[ZK[k]].n;
  console.log('\\n== ' + id + ' ' + MAP.name + '  ' + (r.err.length ? r.err.length + ' 个问题' : '通过'));
  r.err.forEach(e => console.log('  ✗ ' + e));
  if (MAP.gaps) bad += r.err.length;
  console.log('  区内互见率 ' + ['Amain', 'Bmain', 'mid', 'Awin', 'Bgar', 'Alobby', 'Blobby', 'Asite', 'Bsite'].map(k => nm(k) + ' ' + pc(selfSight(r.T[k])) + '(' + r.T[k].length + '格)').join('  '));
  for (const k of ['A', 'B']) {
    const tier = L => ['front', 'back', 'bare'].map(t => L.filter(h => h.tier === t).length).join('/');
    console.log('  ' + k + ' 架位 前/后/裸：大道 ' + tier(HOLDS[k].main) + '  小道 ' + tier(HOLDS[k].link) + '  双看 ' + HOLDS[k].both.deep.length + '  过点 ' + HOLDS[k].cross.length);
    if (MAP.gaps) {
      const g = MAP.gaps[k], see = a => pc(frontSeen(k, g.filter(q => a.includes(q.k)).map(q => q.at)).frac);
      console.log('  ' + k + ' 前点下包格还会被守方那边看到：不封 ' + see([]) + '  封① ' + see([1]) + '  ①② ' + see([1, 2]) + '  ①③ ' + see([1, 3]) + '  全封 ' + see([1, 2, 3]));
    }
  }
  if (PERCHES.length) console.log('  矮墙位 ' + PERCHES.map(q => zoneName(q.foot.x, q.foot.y) + '(' + (q.x | 0) + ',' + (q.y | 0) + ') 只露头看到 ' + q.T.length + ' 格').join('  '));
  console.log('  中路架位 ' + HOLDS.mid.length + '  控图位 ' + Object.entries(CTRL_SPOTS).map(([k, v]) => k + ' ' + v.hold.length + '+' + v.deep.length).join('  '));
  const t = arrive(), at = p => { const i = (p.y | 0) * MW + (p.x | 0); return '攻 ' + t.a[i].toFixed(1) + ' 守 ' + t.d[i].toFixed(1); };
  const near = (T, L) => Math.min(...L.map(p => T[(p.y | 0) * MW + (p.x | 0)])).toFixed(1);
  console.log('  到达秒数 A大门口 ' + at(SITES.A.entries.main.choke) + ' | B大门口 ' + at(SITES.B.entries.main.choke) + ' | 中路口 ' + at(MID.choke) + (MAP.contest || []).map(c => ' | 必争 ' + c.n + ' ' + (c.atk ? '攻 ' + near(t.a, c.atk) + ' 守 ' + near(t.d, c.def) + '（到各自落脚位）' : at(c.hear))).join(''));
}
if (bad) process.exitCode = 1;
`, { TXT: /\.json$/.test(LIST[0]) ? fs.readFileSync(LIST[0], 'utf8') : '', ARGS: LIST, SHOW: FLAG.includes('--show') });
