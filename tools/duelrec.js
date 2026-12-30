// v18.0 对枪记录：每次交火打了多久、多少发、两个人动没动。只看不改，包在模拟代码外面，不影响结果
// 用法：code + require('./duelrec') （.code）之后再跑比赛；结果在 DR.out，每次交火一条
exports.code = `
const DR = { E: new Map(), out: [], sp: {} };
{
  const key = (a, b) => Math.min(a.id, b.id) * 10 + Math.max(a.id, b.id), f0 = fire, v0 = visionStep, k0 = kill;
  const close = (k, e, how) => { DR.E.delete(k); e.dur = e.last - e.t0; e.how = how; delete e.pos; DR.out.push(e); };
  fire = function (p, t) {
    const k = key(p, t), h = p.stats.hits, W = WEAPONS[p.weapon].type, d = D(p, t);
    let e = DR.E.get(k);
    if (!e) DR.E.set(k, e = { seed: G.seed, round: G.round, rt: +G.t.toFixed(1), t0: G.time, last: G.time, d, w: [W, WEAPONS[t.weapon].type], id: [p.id, t.id], name: [p.name, t.name], n: [0, 0], hit: [0, 0], first: [null, null], pos: [P(p.x, p.y), P(t.x, t.y)], still: 0, mut: false, call: [] });
    const i = e.id[0] === p.id ? 0 : 1;
    f0(p, t);
    const hit = p.stats.hits - h, q = W + (d > 14 ? '远' : '近'), o = DR.sp[q] = DR.sp[q] || {}, s = p.spray >= 10 ? '10+' : p.spray >= 6 ? '7-10' : p.spray >= 3 ? '4-6' : p.spray + 1, r = o[s] = o[s] || [0, 0];
    r[0]++; r[1] += hit; e.n[i]++; e.hit[i] += hit; e.last = G.time;
    if (e.n[i] === 4) e.first[i] = e.hit[i] > 0; // 头 4 发一发没中 = 马枪
  };
  kill = function (t, src, head, w) { k0(t, src, head, w); for (const [k, e] of [...DR.E]) if (e.id.includes(t.id)) { e.last = G.time; close(k, e, src && e.id.includes(src.id) ? 'kill' : 'third'); } };
  visionStep = function () {
    v0();
    for (const [k, e] of [...DR.E]) {
      if (e.seed !== G.seed || e.round !== G.round) { close(k, e, 'end'); continue; }
      const a = byId(e.id[0]), b = byId(e.id[1]), sa = a.spot[b.id], sb = b.spot[a.id];
      if (sa && sa.vis && sb && sb.vis) { e.mut = true; if (a.speed < 0.1 && b.speed < 0.1) { e.st = (e.st || 0) + DT; e.still = Math.max(e.still, e.st); } else e.st = 0; e.call = [a, b].map(p => p.duel ? p.duel.call + ':' + p.duel.why : ''); }
      if (G.time - e.last > 1.5) close(k, e, 'break');
    }
  };
}
`;
exports.show = (out, sp) => {
  const q = (L, p) => { const a = L.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : 0; };
  const pc = (a, b) => (100 * a / Math.max(1, b)).toFixed(1) + '%';
  const M = out.filter(e => e.mut), K = M.filter(e => e.how === 'kill'), T = K.map(e => e.dur), F = M.flatMap(e => e.first).filter(x => x !== null);
  const L = [`v18.0 对枪 ${M.length} 次：打死的时长 中位 ${q(T, 0.5).toFixed(2)} 90分位 ${q(T, 0.9).toFixed(2)} 99分位 ${q(T, 0.99).toFixed(2)} 秒；超过 1.5 秒 ${pc(M.filter(e => e.dur > 1.5).length, M.length)}；两人都站着不动连续超过 1 秒 ${M.filter(e => e.still > 1).length} 次、超过 1.5 秒 ${M.filter(e => e.still > 1.5).length} 次；头 4 发全空 ${pc(F.filter(x => !x).length, F.length)}；每次对枪两人共打 中位 ${q(M.map(e => e.n[0] + e.n[1]), 0.5)} 90分位 ${q(M.map(e => e.n[0] + e.n[1]), 0.9)} 发`];
  L.push('v18.0 第几发命中 ' + Object.entries(sp).map(([k, o]) => k + ' ' + ['1', '2', '3', '4-6', '7-10', '10+'].filter(s => o[s]).map(s => `${s}:${(100 * o[s][1] / o[s][0]).toFixed(0)}%(${o[s][0]})`).join(' ')).join(' | '));
  return L.join('\n');
};
