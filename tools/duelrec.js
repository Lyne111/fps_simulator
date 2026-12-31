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
    if (e.n[i] === 4) e.first[i] = e.hit[i] > 0; // 头 4 发一发没中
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
// v18.1 马枪（用户定的）：第一枪那一刻占了大便宜（打背身、打侧身、对方被闪、对方还要 0.25 秒以上才能还手），却没赢下来
const AD = { L: new Map(), last: new Map(), out: [] };
{
  const f0 = fire, v0 = visionStep, k0 = kill, pk = (a, b) => Math.min(a, b) * 100 + Math.max(a, b);
  const end = (k, e, how) => { AD.L.delete(k); e.how = how; AD.out.push(e); };
  fire = function (p, t) {
    const q = pk(p.id, t.id), l = AD.last.get(q);
    if (l === undefined || G.time - l > 1.5 || G.time < l) {
      const da = Math.abs(adiff(t.aim, ang(t, p))) * 180 / Math.PI, s = t.spot[p.id];
      const kind = G.time < t.blindUntil ? '被闪' : da > 120 ? '背身' : da > 55 ? '侧身' : !(s && s.vis) || s.ready - G.time > 0.25 ? '先手' : '';
      if (kind) AD.L.set(q, { seed: G.seed, round: G.round, rt: +G.t.toFixed(1), p: p.id, t: t.id, name: [p.name, t.name], kind, d: D(p, t), w: WEAPONS[p.weapon].type, shd: bodySeen(p, t) === 1 });
    }
    AD.last.set(q, G.time);
    f0(p, t);
  };
  kill = function (t, src, head, w) {
    k0(t, src, head, w);
    for (const [k, e] of [...AD.L]) if (e.t === t.id) end(k, e, src && src.id === e.p ? 'win' : 'third'); else if (e.p === t.id) end(k, e, src && src.id === e.t ? 'lose' : 'third');
  };
  visionStep = function () {
    v0();
    for (const [k, e] of [...AD.L]) if (e.seed !== G.seed || e.round !== G.round) AD.L.delete(k); else if (G.time - AD.last.get(k) > 1.5) end(k, e, 'gone');
  };
}
// v18.3 每次交火：谁先打中（没打死）、谁赢；全速跑着开了多少枪；短枪（手枪、冲锋枪）隔 14 格以上和长枪对射
const HD = { L: new Map(), out: [], run: {}, shots: 0 };
{
  const f0 = fire, v0 = visionStep, k0 = kill, ty = p => WEAPONS[p.weapon].type, low = w => w === 'pistol' || w === 'smg';
  const end = (k, e, how) => { HD.L.delete(k); e.how = how; e.dur = e.last - e.t0; HD.out.push(e); };
  fire = function (p, t) {
    const k = Math.min(p.id, t.id) * 100 + Math.max(p.id, t.id), h = p.stats.hits, d = D(p, t);
    let e = HD.L.get(k);
    if (!e) HD.L.set(k, e = { seed: G.seed, round: G.round, rt: +G.t.toFixed(1), t0: G.time, a: p.id, b: t.id, name: [p.name, t.name], w: [ty(p), ty(t)], d, fh: null, odd: low(ty(p)) !== low(ty(t)) && d >= 14 ? (low(ty(p)) ? 'a' : 'b') : '' });
    e.last = G.time; HD.shots++;
    const c = p.speed > 2.4 ? ty(p) + (d < 8 ? '近' : '远') : '';
    f0(p, t);
    const hit = p.stats.hits - h;
    if (c) { const r = HD.run[c] = HD.run[c] || [0, 0]; r[0]++; r[1] += hit; }
    if (e.fh === null && hit && t.alive) e.fh = p.id === e.a ? 'a' : 'b';
  };
  kill = function (t, src, head, w) { k0(t, src, head, w); for (const [k, e] of [...HD.L]) if (e.a === t.id || e.b === t.id) end(k, e, !src || src.id !== e.a && src.id !== e.b ? 'third' : src.id === e.a ? 'a' : 'b'); };
  visionStep = function () { v0(); for (const [k, e] of [...HD.L]) if (e.seed !== G.seed || e.round !== G.round) HD.L.delete(k); else if (G.time - e.last > 1.5) end(k, e, 'gone'); };
}
`;
// v18.3 先打中的人赢几成、跑着开枪、短枪接远枪
exports.tag = h => {
  const pc = (a, b) => (100 * a / Math.max(1, b)).toFixed(0) + '%', F = h.out.filter(e => e.fh && e.how !== 'third'), R = Object.entries(h.run), sum = f => R.filter(f).reduce((a, [, v]) => [a[0] + v[0], a[1] + v[1]], [0, 0]);
  const rf = sum(([k]) => /rifle|远/.test(k)), nr = sum(([k]) => !/rifle|远/.test(k));
  const odd = o => { const S = h.out.filter(e => e.odd === o), n = f => pc(S.filter(f).length, S.length); return `${S.length} 次（短枪赢 ${n(e => e.how === o)}、输 ${n(e => 'ab'.includes(e.how) && e.how !== o)}、没结果 ${n(e => e.how === 'gone')}）`; };
  return `v18.3 先打中（没打死）的人 ${F.length} 次：最后赢 ${pc(F.filter(e => e.how === e.fh).length, F.length)}、输 ${pc(F.filter(e => e.how !== e.fh && e.how !== 'gone').length, F.length)}、让他跑掉 ${pc(F.filter(e => e.how === 'gone').length, F.length)}；跑着开枪 ${rf[0] + nr[0]}/${h.shots} 发（步枪和远处的短枪 ${rf[0]} 发，中 ${pc(rf[1], rf[0])}；近处短枪 ${nr[0]} 发，中 ${pc(nr[1], nr[0])}）；隔 14 格以上短枪对长枪：短枪先开枪 ${odd('a')}，长枪先开枪 ${odd('b')}`;
};
// 马枪比例：旁人插手的（队友打掉、被别人打死）不算
exports.whiff = out => {
  const A = out.filter(e => e.how !== 'third'), H = A.filter(e => !e.shd), n = (L, h) => L.filter(e => e.how === h).length, pc = (a, b) => (100 * a / Math.max(1, b)).toFixed(0) + '%';
  return `v18.1 马枪：占了大便宜先开枪 ${A.length} 次，没赢 ${pc(A.length - n(A, 'win'), A.length)}（反被打死 ${pc(n(A, 'lose'), A.length)}，让人跑掉 ${pc(n(A, 'gone'), A.length)}）；头也露出来时 ${H.length} 次没赢 ${pc(H.length - n(H, 'win'), H.length)}（其余是只看见肩膀，v18.6）；` + ['背身', '侧身', '被闪', '先手'].map(k => { const L = A.filter(e => e.kind === k); return `${k} ${pc(L.length - n(L, 'win'), L.length)}(${L.length})`; }).join(' ');
};
exports.show = (out, sp) => {
  const q = (L, p) => { const a = L.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : 0; };
  const pc = (a, b) => (100 * a / Math.max(1, b)).toFixed(1) + '%';
  const M = out.filter(e => e.mut), K = M.filter(e => e.how === 'kill'), T = K.map(e => e.dur), F = M.flatMap(e => e.first).filter(x => x !== null);
  const L = [`v18.0 对枪 ${M.length} 次：打死的时长 中位 ${q(T, 0.5).toFixed(2)} 90分位 ${q(T, 0.9).toFixed(2)} 99分位 ${q(T, 0.99).toFixed(2)} 秒；超过 1.5 秒 ${pc(M.filter(e => e.dur > 1.5).length, M.length)}；两人都站着不动连续超过 1 秒 ${M.filter(e => e.still > 1).length} 次、超过 1.5 秒 ${M.filter(e => e.still > 1.5).length} 次；头 4 发全空 ${pc(F.filter(x => !x).length, F.length)}；每次对枪两人共打 中位 ${q(M.map(e => e.n[0] + e.n[1]), 0.5)} 90分位 ${q(M.map(e => e.n[0] + e.n[1]), 0.9)} 发`];
  L.push('v18.0 第几发命中 ' + Object.entries(sp).map(([k, o]) => k + ' ' + ['1', '2', '3', '4-6', '7-10', '10+'].filter(s => o[s]).map(s => `${s}:${(100 * o[s][1] / o[s][0]).toFixed(0)}%(${o[s][0]})`).join(' ')).join(' | '));
  return L.join('\n');
};
