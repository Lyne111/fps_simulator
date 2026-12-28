// ======================= v11.4 雷包爆炸范围 =======================
// 包炸的那一刻，RULES.blastR 以内的人全部被炸死（墙挡不住）。
// 包下了以后算一张"从每一格走出爆炸范围要几步"的距离场，双方按剩余时间判断什么时候必须撤：
//   进攻方：没人在拆、或者拆包的人拆不完 → 留够走出去的时间就撤；
//   防守方：自己或队友还拆得完就不撤；拆不完（正在拆的也一样）→ 放弃拆包，撤出范围保命保枪。
// 纪律高的人留的余量大，纪律低的人更贪，最后一刻才走。
let BLAST = null; // { x, y, d: Int32Array（到范围外最近安全格的步数） }
function blastField() {
  const sp = G.spike;
  if (BLAST && BLAST.x === sp.x && BLAST.y === sp.y) return BLAST;
  const d = new Int32Array(MW * MH), safe = [], R = RULES.blastR + 1;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++)
    if (walk(x, y) && Math.hypot(x + 0.5 - sp.x, y + 0.5 - sp.y) > R) safe.push(P(x + 0.5, y + 0.5));
  bfsFrom(safe, d);
  BLAST = { x: sp.x, y: sp.y, d };
  return BLAST;
}
function blastSteps(x, y) { const v = blastField().d[(y | 0) * MW + (x | 0)]; return v >= 1e9 ? 20 : v; }
const blastExitTime = p => blastSteps(p.x, p.y) / RULES.runSpeed;
// 沿距离场往下走，找到最近的范围外格子
function blastExitPoint(p) {
  const f = blastField().d;
  let x = p.x | 0, y = p.y | 0;
  for (let k = 0; k < 80 && f[y * MW + x] > 0; k++) {
    let bx = x, by = y, bv = f[y * MW + x];
    for (const [dx, dy] of N8) {
      if (dx && dy) continue;
      const nx = x + dx, ny = y + dy;
      if (walk(nx, ny) && f[ny * MW + nx] < bv) { bv = f[ny * MW + nx]; bx = nx; by = ny; }
    }
    if (bx === x && by === y) break;
    x = bx; y = by;
  }
  // 再往外多走一点，别站在边上
  const a = ang(G.spike, P(x + 0.5, y + 0.5));
  for (const ext of [1.5, 1, 0.5, 0]) {
    const q = P(x + 0.5 + Math.cos(a) * ext, y + 0.5 + Math.sin(a) * ext);
    if (walkP(q.x, q.y)) return q;
  }
  return P(x + 0.5, y + 0.5);
}
// 还要多少秒才能拆完（拆过一半有进度保留）
const defuseLeftFor = p => RULES.defuseTime - (p.defusing ? G.spike.defProg : (G.spike.defProg >= RULES.defuseHalf ? RULES.defuseHalf : 0));
function startBlastEscape(p, why) {
  if (p.defusing) { p.defusing = false; gunUp(p); if (G.spike.defuser === p.id) G.spike.defuser = null; }
  p.trade = null; p.chase = null; p.pick = null;
  p.blastEsc = true; G.v11.blastEsc[p.team === G.atk ? 0 : 1]++;
  const q = blastExitPoint(p);
  setTask(p, { ...goTask(q, G.spike, '撤出爆炸范围', 'run'), noCover: true, blast: true, save: p.saving, hunt: !!p.hunting });
  log(`${p.name} ${why}`, 'call', p.team);
}
function blastTick(team) {
  if (G.spike.state !== 'planted') return;
  const left = spikeLeft();
  if (left > 15) return;
  const defuser = G.spike.defuser != null ? byId(G.spike.defuser) : null;
  const defCanFinish = defuser && defuseLeftFor(defuser) <= left - 0.15;
  for (const p of alive(team)) {
    if (p.blastEsc || D(p, G.spike) > RULES.blastR + 0.8) continue;
    const ex = blastExitTime(p), margin = 0.5 + p.st.disc / 100 * 1.0;
    if (team === G.atk) {
      const k = dfKnow(p);
      if (k !== null && RULES.defuseTime - dfEst(k) <= left - 0.15) continue; // 有人拆得完：留下来打断（原有逻辑）
      if (left > ex + margin) continue;
      startBlastEscape(p, `包还剩 ${left.toFixed(1)} 秒，撤出爆炸范围`);
    } else {
      if (defCanFinish) continue; // 队友（或自己）拆得完
      if (!p.defusing && travelDist(p, G.spike) / RULES.runSpeed + defuseLeftFor(p) < left - 0.3) continue; // 自己赶过去还拆得完
      if (left > ex + margin) continue;
      startBlastEscape(p, p.defusing ? `算了一下拆不完（还要 ${defuseLeftFor(p).toFixed(1)} 秒），放弃拆包撤出爆炸范围` : `来不及拆了，撤出爆炸范围`);
    }
  }
}
// 爆炸：范围内全部阵亡（算进死亡数，击杀栏显示"炸弹"）
function detonate() {
  const sp = G.spike, dead = [];
  G.fx.push({ k: 'boom', x: sp.x, y: sp.y, t: G.time });
  for (const p of G.players) if (p.alive && D(p, sp) < RULES.blastR) {
    kill(p, null, false, '爆炸'); dead.push(p.name);
    G.v11.blastD[p.team === G.atk ? 0 : 1]++;
  }
  for (const p of G.players) if (p.alive && p.blastEsc) G.v11.blastOK[p.team === G.atk ? 0 : 1]++;
  log(dead.length ? `炸弹爆炸！${dead.join('、')} 没撤出爆炸范围，被炸死` : '炸弹爆炸！', 'spike', G.atk);
}
