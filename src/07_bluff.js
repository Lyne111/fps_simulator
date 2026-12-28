// ======================= v17.1 攻方：放转点假脚步 =======================
// 主力已经静步到了要打的点外面，再派人从那里往另一边跑几秒，让守方听到"他们走了"，然后静步回来，主力等他回来再打。
// 和"假打转点"（br.plan === 'fake'）不同：那是几个人带道具去另一个点做动静，这里人没走、点也没换。
// 同一局面放与不放（三批种子，赤砂港共约 1160 个局面）胜率没有差别；单人跑在雾林站偏负，所以两个人一起跑。
// 守方读不到这是假的：声音和真脚步走同一段代码，只能靠前压核实、或者又听到原来那边有人来识破。
let BLUFF_ON = true, BLUFF_N = 2; // 几个人跑；对照实验时可以改
const BL_RUN = 4.5;               // 跑多久（秒）
const bluffOn = br => !!(br.bl && br.bl.r === G.round && br.bl.st === 'run');
const blMem = team => G.mem[team].bl || (G.mem[team].bl = { r: -9, bit: 0, caught: 0 });

// 从 p 往另一边跑的路线终点；没有合适的路返回空
// 最近的路可能要穿过包点（雾林站），那就先往中路、出生区那边跑：守方听到的都是"离开了这里"
function bluffPath(p, S, O, foes) {
  const E = homeEyes(), max = BL_RUN * RULES.runSpeed, H = allOf(S.key);
  for (const goal of [O.entries.main.staging, MID.choke, ...CTRL_SPOTS.mid.hold.slice(0, 1), ATK_SPAWN[0]]) {
    let c = P(p.x, p.y), l = 0, end = null, hear = 0, hot = 0;
    walk: for (const n of findPath(p, goal) || []) {
      const d = D(c, n), m = Math.max(1, Math.ceil(d));
      for (let i = 1; i <= m; i++) {
        const q = P(lerp(c.x, n.x, i / m), lerp(c.y, n.y, i / m));
        if (E.some(o => o.see[(q.y | 0) * MW + (q.x | 0)])) hot += d / m;
        if ((l += d / m) > max || hot > 2 || inRect(q, S.rect) || foes.some(f => D(f, q) < 10)) break walk; // 不在守方枪位的视线里多跑，不穿过包点，也不往人身上跑
        if (H.some(h => D(h, q) < RULES.stepRadius - 2)) hear += d / m;
        if (walkP(q.x, q.y)) end = P(q.x, q.y);
      }
      c = n;
    }
    // 守方常站的位置至少有一秒半听得到，而且听起来确实是在离开
    if (end && hear > RULES.runSpeed * 1.5 && [O.key, 'mid'].includes(dirOf(p, end))) return end;
  }
  return null;
}
// 值不值得放：能放返回理由，不能放返回空。新的条件加在这里
function bluffWhy(br, team, ps, tl) {
  const M = blMem(team), nD = alive(1 - team).length;
  if (br.plan === 'rush' || br.plan === 'fake' || br.didReset || br.goNow || cmdOf(br) || br.econ === 'eco' && ps.length < 5) return '';
  if (ps.length < 4 || ps.length < nD || !nD) return ''; // 主力至少还要有两三个人在
  if (tl < attackNeed(br, team, ps) + BL_RUN * 3 + 4) return ''; // 跑出去、静步回来都要时间
  if (G.round - M.r < 2 + (M.caught > M.bit ? 2 : 0)) return ''; // 刚用过；被识破过就隔更久
  if (ps.some(p => G.time - p.lastShotT < 4 || canSeeAnyEnemy(p))) return '';
  return M.bit > M.caught ? '上次他们有反应' : G.t + 8 < br.execAt ? '离开打还早' : '时间还够';
}
function bluffTick(br, team, ps, tl) {
  if (!BLUFF_ON) return;
  const B = br.bl && br.bl.r === G.round ? br.bl : null, S = SITES[br.site], O = SITES[other(br.site)], V = G.v171.bl;
  if (B && B.st === 'run') return bluffRun(br, team, B, ps, tl);
  if (B) return bluffSee(team, B, S);
  const st = S.entries.main.staging, foes = contactsOf(team, 5);
  if (!bluffWhy(br, team, ps, tl) || foes.some(c => D(c, st) < 9)) return;
  const here = ps.filter(p => [...br.groups.main, ...br.groups.link].includes(p.id) && p.task && p.task.kind === 'go' && p.task.pos && D(p, p.task.pos) < 3.2);
  if (here.length < 2 + BLUFF_N) return; // 主力先到了再说
  const main = here.filter(p => br.groups.main.includes(p.id));
  const L = main.filter(p => !isCarrier(p) && p.id !== br.lurker && !p.task.ct && !isHurt(p) && !p.up && !p.climb)
    .sort((a, b) => (a.role === 'entry') - (b.role === 'entry') || D(b, S.entries.main.choke) - D(a, S.entries.main.choke)).slice(0, BLUFF_N);
  if (L.length < BLUFF_N) return;
  const go = L.map(p => ({ p, q: bluffPath(p, S, O, foes) }));
  if (go.some(g => !g.q)) return;
  const why = bluffWhy(br, team, ps, tl), M = blMem(team);
  br.bl = { r: G.round, st: 'run', t0: G.time, ids: L.map(p => p.id), old: L.map(p => ({ ...p.task, old: null, startAt: 0 })), seen: false };
  M.r = G.round; V.n++;
  for (const [i, g] of go.entries()) setTask(g.p, goTask(i ? spread(g.q, i) : g.q, O.entries.main.choke, `假装转${O.key}（跑动出声）`, 'run', { bl: true, noCover: true }));
  voiceCall(team, `${vNames(team, L)}往${O.key}跑两步出点声，再静步回来`);
  log(`指挥 ${byId(G.igl[team]).name}：${why} → ${L.map(p => p.name).join('、')} 放转点假脚步，往 ${O.key} 跑几秒再静步回来，其他人在 ${S.key} 外面不动`, 'call', team);
}
// 跑的时候：跑够了就静步回来；看见人、有人开枪、时间不够，马上停
function bluffRun(br, team, B, ps, tl) {
  const L = B.ids.map(byId), V = G.v171.bl;
  const seen = L.some(p => !p.alive || canSeeAnyEnemy(p)), hot = ps.some(p => G.time - p.lastShotT < 1), late = tl < attackNeed(br, team, ps) + 6;
  const done = L.every(p => !p.alive || !p.task || !p.task.bl || D(p, p.task.pos) < 1) || G.time - B.t0 > BL_RUN + 1.5;
  if (!seen && !hot && !late && !done && !br.goNow) return;
  B.st = 'back'; B.t1 = G.time;
  if (seen) { blMem(team).caught++; B.seen = true; }
  if (seen || hot || late) V.cut++; else V.done++;
  for (const [i, p] of L.entries()) if (p.alive && p.task && p.task.bl) setTask(p, { ...B.old[i], mode: hot || late || br.goNow ? 'run' : 'walk' });
}
// 有没有骗到：只凭自己看到、听到的（有人从点里出来，或者听到有人往另一边去）
function bluffSee(team, B, S) {
  if (B.bit || B.seen || G.time - B.t0 > 20) return;
  const c = contactsOf(team, 2).find(c => c.t > B.t0 + 1 && !c.gun && D(c, S.entries.main.staging) < D(S.entries.main.choke, S.entries.main.staging) + 1);
  const d = [...G.board[team].dir.values()].find(o => o.t > B.t0 + 1 && o.to === other(S.key));
  if (!c && !d) return;
  B.bit = true; blMem(team).bit++; G.v171.bl.bit++;
  log(`假脚步起作用了：${c ? `有人从 ${S.key} 出来看` : `听到有人往 ${other(S.key)} 去`}`, 'call', team);
}
