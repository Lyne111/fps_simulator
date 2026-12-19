const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const code = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(code + `
function peek(defPos, aimAt, atkFrom, atkTo, mode, N = 400) {
  let dw = 0, aw = 0, none = 0, firstSeeDef = 0;
  for (let i = 0; i < N; i++) {
    newMatch(500 + i); G.phase = 'live';
    for (const p of G.players) p.alive = false;
    const d = G.players[5], a = G.players[0];
    for (const p of [a, d]) p.st = { ...p.st, aim: 80, reaction: 80, sense: 80, comp: 80, aggr: 50, team: 50 };
    resetPlayer(d, defPos, 0); resetPlayer(a, atkFrom, 0);
    a.weapon = d.weapon = 'falcon'; a.mag = d.mag = 25; a.armor = d.armor = 50;
    d.task = goTask(defPos, aimAt, 'hold', 'run'); d.aim = ang(d, aimAt); d.stillT = 2;
    a.task = goTask(atkTo, null, 'go', mode);
    G.clearPts[a.team] = CLEAR_PTS.A.slice();
    let t = 0, fs = null;
    while (a.alive && d.alive && t < 12) { G.time += DT; t += DT; visionStep(); playerUpdate(a); playerUpdate(d);
      if (fs === null) { if (d.spot[a.id]) fs = 'd'; else if (a.spot[d.id]) fs = 'a'; } }
    if (!a.alive) dw++; else if (!d.alive) aw++; else none++;
    if (fs === 'd') firstSeeDef++;
  }
  return '防守胜 ' + (100 * dw / N).toFixed(0) + '% 进攻胜 ' + (100 * aw / N).toFixed(0) + '% 无 ' + none + ' 防守先看到 ' + (100 * firstSeeDef / N).toFixed(0) + '%';
}
for (const h of HOLDS.A.main.slice(0, 5)) console.log('A架点', h.x, h.y, 'run', peek(P(h.x, h.y), SITES.A.entries.main.choke, P(7.5, 27), P(8.5, 12), 'run'), '| walk', peek(P(h.x, h.y), SITES.A.entries.main.choke, P(7.5, 27), P(8.5, 12), 'walk'));
`, ctx);
