// ======================= v15.0 雷包：谁背、站哪、掉了怎么办 =======================
// 包掉了很难捡回来（捡不回来的回合进攻基本输），所以：
//   背包的人控图时跟在队友身后，不站第一线；集合站最后；开打后等队友在点里站住了才进。
const carrierP = () => G.spike.state === 'carried' ? byId(G.spike.carrier) : null;
const isCarrier = p => G.spike.state === 'carried' && G.spike.carrier === p.id;
// 背包的人要不要保守：残局、只剩最后两个人时照常打
const carryCare = p => isCarrier(p) && alive(p.team).length > 2 && alive(1 - p.team).length > 1;
const bfsMap = pts => { const o = new Float32Array(MW * MH); bfsFrom(pts, o); return o; };
const gridAt = (m, q) => m[(q.y | 0) * MW + (q.x | 0)];

// 第二线：某个队友身后 5–14 格、可能有敌人的地方看不到、离两个点都不太远的位置
function carrySpot(team, mates, foes) {
  const dirt = G.ctl && G.ctl.round === G.round ? G.ctl.T[team].dirt : CTL_INIT.def;
  const home = bfsMap(ATK_SPAWN), dA = bfsMap([SITES.A.entries.main.staging]), dB = bfsMap([SITES.B.entries.main.staging]);
  const front = mates.filter(m => m.task && m.task.pos).map(m => ({ m, at: m.task.pos, d: bfsMap([m.task.pos]) }));
  const c = [];
  for (const w of WALK) {
    if (coverScore(w.x | 0, w.y | 0) < 1 || crowdScore(w.x | 0, w.y | 0) > 5) continue;
    for (const f of front) {
      const d = f.d[w.k];
      if (d < 5 || d > 14 || home[w.k] > gridAt(home, f.at) - 3 || front.some(o => D(o.at, w) < 2)) continue;
      c.push({ x: w.x, y: w.y, m: f.m, sc: Math.max(dA[w.k], dB[w.k]) * 0.5 + d * 0.3 });
      break;
    }
  }
  c.sort((a, b) => a.sc - b.sc);
  let best = null;
  for (const q of c.slice(0, 80)) {
    if (foes.some(f => D(f, q) < 12 || losGrid(f.x, f.y, q.x, q.y))) continue;
    let n = 0;
    for (const i of tilesFrom(q.x, q.y)) n += dirt[i];
    const sc = q.sc + n * 0.25;
    if (!best || sc < best.sc) best = { ...q, sc };
  }
  return best;
}
function carryTask(p, q, label) {
  p.ctrlZone = null;
  setTask(p, goTask(q, q.m.task.pos, label, 'auto', { quiet: true, quietR: 10, carry: q.m.id, noCover: true }));
}
// 集合位往自己出生点方向退几格：背包的人站在队伍后面
function backOf(pt, d) {
  const path = findPath(pt, ATK_SPAWN[0]) || [];
  let c = pt, left = d;
  for (const n of path) {
    const l = D(c, n);
    if (l >= left) { const q = P(lerp(c.x, n.x, left / l), lerp(c.y, n.y, left / l)); return walkP(q.x, q.y) ? q : P(c.x, c.y); }
    left -= l; c = n;
  }
  return P(pt.x, pt.y);
}
// 控图时：身前的队友倒了、或者有人快摸到他这里，就换到别的队友身后
function carryTick(br, team, ps) {
  const c = carrierP();
  if (!c || br.phase !== 'control' || !carryCare(c) || canSeeAnyEnemy(c) || G.time - (br.carryT || -9) < 3) return;
  const foes = contactsFor(c, 4), near = foes.filter(f => travelDist(f, c) < 14 && !ps.some(q => q !== c && travelDist(f, q) < travelDist(f, c) - 2));
  const m = c.task && c.task.carry != null ? byId(c.task.carry) : null;
  if (!near.length && m && m.alive) return;
  const q = carrySpot(team, ps.filter(p => p !== c), foes);
  if (!q || (D(q, c) < 3 && m && m.alive)) return;
  br.carryT = G.time;
  carryTask(c, q, `带包 · 退到 ${q.m.name} 身后`);
  if (!near.length) return;
  G.v15.carryBack++;
  sayOnce(team, c, '包在我这，我往后靠', 'self', 'carry', 12);
  log(`${c.name} 背着包，听到有人往 ${zoneName(c.x, c.y)} 来、前面又没队友 → 退到 ${q.m.name} 身后`, 'call', team);
}
