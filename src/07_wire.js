// ===================== v16.2 进攻方的绊线 =====================
// 下完包放在没人看着的回防口；离开中路、小道去集合进点时，在身后留一根，守方从那边绕后就会响。只放在自己身边。
const WIRE_R = 9;
// 拉在通道最窄的方向；太宽的地方拦不住人，返回 null
function wireDir(at) {
  let best = null;
  for (const [x, y] of [[1, 0], [0, 1], [0.707, 0.707], [0.707, -0.707]]) {
    let n = 0; for (const s of [1, -1]) for (let k = 0.2; k < 6 && walkP(at.x + x * k * s, at.y + y * k * s); k += 0.2) n += 0.2;
    if (!best || n < best.n) best = { n, d: P(y, -x) };
  }
  return best.n <= 7 ? best.d : null;
}
const wireSeen = (p, q) => alive(p.team).some(m => D(m, q) < 22 && losGrid(m.x, m.y, q.x, q.y) && m.task && m.task.aim && Math.abs(adiff(ang(m.task.pos, m.task.aim), ang(m.task.pos, q))) < 0.45);
// 正从中路或小道离开、那一片没有队友了
function leaveWire(p, br) {
  const z = zoneAt(p.x, p.y); if (!z || !/^mid|link$/.test(z.k) || inRect(p, SITES[br.site].rect)) return false;
  return D(p, p.task.pos) > 6 && matesOf(p).every(m => (zoneAt(m.x, m.y) || {}).k !== z.k); // 同一片里还有队友：留给最后走的人
}
function wireTick(team) {
  if (team !== G.atk) return;
  const br = G.brains[team], planted = G.spike.state === 'planted';
  for (const p of alive(team)) {
    if (!p.util.wire || p.utilReq.length || canSeeAnyEnemy(p) || p.planting || p.saving || p.blastEsc || G.time < p.throwUntil || !p.task) continue;
    let L = [];
    if (planted) { const S = SITES[G.spike.site]; L = [...S.retake, ...(MAP.gaps ? MAP.gaps[G.spike.site].map(g => g.at) : []), S.entries.link.choke, S.entries.main.choke]; }
    else if ((br.phase === 'gather' || br.phase === 'exec') && p.speed > 1 && leaveWire(p, br)) L = [P(p.x, p.y)];
    const q = L.filter(q => walkP(q.x, q.y) && D(p, q) < WIRE_R && (!planted || D(p, q) > 1.5) && losGrid(p.x, p.y, q.x, q.y) && !(planted && wireSeen(p, q)) && wireDir(q) && !contactsFor(p, 3).some(c => D(c, q) < 5)).sort((a, b) => D(a, p) - D(b, p))[0];
    if (!q) continue;
    p.wireDir = wireDir(q); reqUtil(p, 'wire', P(q.x, q.y), G.time);
    const n = zoneName(q.x, q.y); G.v162[planted ? 'wPost' : 'wGo'] = (G.v162[planted ? 'wPost' : 'wGo'] || 0) + 1;
    say(team, p, planted ? `${n}没人看，我放绊线` : `我走了，${n}留了根绊线`, 'self');
    log(`${p.name}：${n} ${planted ? '是回防的路，没人看着' : '这条路以后没人看了，守方能从这里绕到身后'} → 放绊线，有人过来就知道`, 'call', team);
  }
}
