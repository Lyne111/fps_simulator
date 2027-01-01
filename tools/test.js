// 无头批量测试：node tools/test.js [场数] [起始种子] [地图 port|mist]
const fs = require('fs'), path = require('path'), run = require('./run'), duelrec = require('./duelrec');
const dir = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(dir).filter(f => /^0[1-8]_.*\.js$/.test(f)).sort();
const code = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const N = +process.argv[2] || 5, S0 = +process.argv[3] || 1, MAPID = process.argv[4] || 'port';
const harness = `
const out = { v7: {}, still: [], how: {}, fl: {}, smoke: {}, teamInfo: [{}, {}], names: TEAMS.map(t => t.name), matches: [], rounds: [], players: {}, stuck: 0, util: {}, duel: { n: 0, hw: 0 }, tradeLog: {} };
loadMap(MAPID);
out.sv = (() => { let n = 0; const A = [], B = []; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (walk(x, y)) { const z = plantZ[y * MW + x]; if (z === 1) A.push([x + .5, y + .5]); if (z === 2) B.push([x + .5, y + .5]); } for (const a of A) for (const b of B) if (losGrid(a[0], a[1], b[0], b[1])) n++; return n; })();
const t0 = Date.now();
for (let s = S0; s < S0 + N; s++) {
  simMatch(s);
  out.matches.push({ seed: s, score: G.score.slice(), rounds: G.round, winner: G.winner });
  out.rounds.push(...G.rs);
  G.teamInfo.forEach((ti, i) => { for (const k in ti) out.teamInfo[i][k] = (out.teamInfo[i][k] || 0) + ti[k]; });
  for (const k in (G.khow || {})) out.how[k] = (out.how[k] || 0) + G.khow[k];
  if (G.stillMax) out.still.push(...G.stillMax);
  if (G.fl) for (const k in G.fl) out.fl[k] = (out.fl[k] || 0) + G.fl[k];
  for (const p of G.players) for (const k of ['dive', 'bf', 'bfk', 'exitD']) out.smoke[k] = (out.smoke[k] || 0) + (p.stats[k] || 0);
  for (const k in G.v7) out.v7[k] = (out.v7[k] || 0) + G.v7[k];
  { const v = out.v9 || (out.v9 = { dry: 0, better: 0, pdry: 0, pref: 0, pickK: 0, kills: 0, xs: 0 }); v.dry += G.v9.dry; v.better += G.v9.pick.better; v.pdry += G.v9.pick.dry; v.pref += G.v9.pick.pref; v.swap = (v.swap || 0) + G.v9.pick.swap; v.pdie = (v.pdie || 0) + G.v9.pickDie; v.pickK += G.v9.pickK; v.kills += G.players.reduce((a, p) => a + p.stats.k, 0); v.xs += G.v9.xsite || 0; }
  { const add = (o, x) => { for (const k in x) { if (typeof x[k] === 'object') add(o[k] = o[k] || (Array.isArray(x[k]) ? [] : {}), x[k]); else o[k] = (o[k] || 0) + x[k]; } }; add(out.v11 = out.v11 || {}, G.v11); add(out.vtun = out.vtun || {}, G.vtun); add(out.v12 = out.v12 || {}, G.v12); add(out.v13 = out.v13 || {}, G.v13); add(out.v14 = out.v14 || {}, G.v14); add(out.v15 = out.v15 || {}, G.v15); add(out.v16 = out.v16 || {}, G.v16); add(out.v161 = out.v161 || {}, G.v161); add(out.v162 = out.v162 || {}, G.v162); add(out.v163 = out.v163 || {}, G.v163); add(out.v164 = out.v164 || {}, G.v164); add(out.v166 = out.v166 || {}, G.v166); G.v171.chk = []; add(out.v171 = out.v171 || {}, G.v171); add(out.v180 = out.v180 || {}, G.v180); add(out.v182 = out.v182 || {}, G.v182); add(out.v185 = out.v185 || {}, G.v185); add(out.v186 = out.v186 || {}, G.v186); add(out.v187 = out.v187 || {}, G.v187); add(out.v188 = out.v188 || {}, G.v188); add(out.v189 = out.v189 || {}, G.v189); add(out.v1810 = out.v1810 || {}, G.v1810); add(out.v1811 = out.v1811 || {}, G.v1811); add(out.v172 = out.v172 || {}, { ...G.v172, chk: [] }); G.v170.chk = []; add(out.v170 = out.v170 || {}, G.v170); out.v164.nm = Object.fromEntries((KNOW[MAP_ID].booms || []).concat(KNOW[MAP_ID].forms || []).map(b => [b.k, b.n])); }
  { const v = out.v10 || (out.v10 = {}); for (const k in G.v10) { const x = G.v10[k]; if (Array.isArray(x)) { v[k] = v[k] || x.map(() => 0); x.forEach((y, i) => v[k][i] += y); } else v[k] = (v[k] || 0) + x; } }
  out.stuck += G.stuck; out.turn = (out.turn || 0) + (G.turnBack || 0); out.duel.n += G.duel.n; out.duel.hw += G.duel.hw;
  for (const l of G.log) if (l.kind === 'trade') { const k = l.msg.split(' ').slice(1).join(' ').replace(/[ →].*$/, '').slice(0, 8); out.tradeLog[k] = (out.tradeLog[k] || 0) + 1; }
  for (const p of G.players) {
    const o = out.players[p.name] || (out.players[p.name] = { k: 0, d: 0, a: 0, dmg: 0, r: 0, hs: 0, hits: 0, fk: 0, tr: 0, trd: 0, hw: 0, hl: 0, pw: 0, pl: 0 });
    for (const k of ['tr', 'trd', 'hw', 'hl', 'pw', 'pl', 'loud']) o[k] = (o[k] || 0) + p.stats[k];
    o.k += p.stats.k; o.d += p.stats.d; o.a += p.stats.a; o.dmg += p.stats.dmg; o.r += p.stats.rounds; o.hs += p.stats.hs; o.hits += p.stats.hits; o.fk += p.stats.fk;
  }
}
out.ms = Date.now() - t0; out.dr = [DR.out, DR.sp]; out.ad = AD.out; out.hd = HD;
return out;
`;
const res = run(code + '\n' + duelrec.code + harness, { S0, N, MAPID });
const R = res.rounds;
const pct = (n, d) => (100 * n / Math.max(1, d)).toFixed(1) + '%';
console.log('比赛', res.matches.map(m => `#${m.seed} ${m.score.join(':')}`).join('  '));
console.log(`耗时 ${res.ms}ms，每场 ${(res.ms / N).toFixed(0)}ms`);
console.log(`回合 ${R.length}  进攻胜率 ${pct(R.filter(r => r.atkWin).length, R.length)}  下包率 ${pct(R.filter(r => r.planted).length, R.length)}`);
const by = {};
for (const r of R) by[r.reason] = (by[r.reason] || 0) + 1;
console.log('结束方式', Object.entries(by).map(([k, v]) => `${k} ${pct(v, R.length)}`).join('  '));
console.log(`平均回合时长 ${(R.reduce((s, r) => s + r.dur, 0) / R.length).toFixed(1)}s`);
const bp = {};
for (const r of R) { const o = bp[r.plan] || (bp[r.plan] = [0, 0]); o[0]++; if (r.atkWin) o[1]++; }
console.log('战术', Object.entries(bp).map(([k, v]) => `${k} ${v[0]}局 胜${pct(v[1], v[0])}`).join('  '));
console.log('道具', Object.entries(res.v162.util).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join('  '));
console.log('卡住次数', res.stuck, ' 掉头', res.turn);
console.log(`连续掉头 平时 ${res.v14.tbCalm} 交火或捡枪时 ${res.v14.tbFight}`);
{ const v = res.v7; console.log(`v7 站定贴掩体 ${(v.covY / Math.max(1, v.covN) * 100).toFixed(1)}%（${v.covN}）  防守在敌烟里 ${v.smkN} 次 平均 ${(v.smkT / Math.max(1, v.smkN)).toFixed(2)}s`);
  const R = res.rounds, wr = f => { const rr = R.filter(f); return rr.length + '局 进攻胜' + (rr.filter(r => r.atkWin).length / Math.max(1, rr.length) * 100).toFixed(0) + '%'; };
  console.log(`v7 出烟进点 ${wr(r => r.info.smkOut)}  退出放点 ${wr(r => r.info.smkBack)}  进攻默认 ${wr(r => r.info.atkDef)}（抢点 ${R.reduce((a, r) => a + (r.info.atkDef || 0), 0)} 有接触 ${R.reduce((a, r) => a + (r.info.atkDefHit || 0), 0)}） 防守默认道具 ${R.reduce((a, r) => a + (r.info.defDef || 0), 0)}  默认道具(攻) ${R.reduce((a, r) => a + (r.info.defUtilA || 0), 0)}`); }
for (const [n, o] of Object.entries(res.players))
  console.log(n.padEnd(8), `K/D/A ${o.k}/${o.d}/${o.a}  ADR ${(o.dmg / o.r).toFixed(0)}  HS ${pct(o.hs, o.hits)}  FK ${o.fk}`);
const fk = R.filter(r => r.fkAtk !== null && r.fkAtk !== undefined);
console.log(`首杀进攻方 ${pct(fk.filter(r => r.fkAtk).length, fk.length)}  首杀方赢回合 ${pct(fk.filter(r => r.fkAtk === r.atkWin).length, fk.length)}`);
const ec = {};
for (const r of R) { const o = ec[r.econ] || (ec[r.econ] = [0, 0]); o[0]++; if (r.atkWin) o[1]++; }
console.log('进攻经济', Object.entries(ec).map(([k, v]) => `${k} ${v[0]}局 胜${pct(v[1], v[0])}`).join('  '));
{ const v = res.v9, M = res.matches.length;
  // 经济局：进攻或防守一方是 eco/force，看这一方的胜率
  let en = 0, ew = 0; for (const r of R) { if (r.econ === 'eco' || r.econ === 'force') { en++; if (r.atkWin) ew++; } if (r.defEcon === 'eco' || r.defEcon === 'force') { en++; if (!r.atkWin) ew++; } }
  console.log(`v9 捡枪 更好的枪 ${v.better} · 没子弹 ${v.pdry} · 偏好换枪 ${v.pref} · 打空弹匣直接捡 ${v.swap}（每场 ${((v.better + v.pdry + v.pref + v.swap) / M).toFixed(1)}）  捡枪途中阵亡 ${v.pdie}  用捡来的枪击杀 ${v.pickK}  打空子弹 ${v.dry}（每场 ${(v.dry / M).toFixed(1)}）  经济局胜率 ${pct(ew, en)}（${en}）  A区↔B区击杀 ${pct(v.xs, v.kills)}`);
  console.log(`v9 下包区互相可见格子对 ${res.sv}`);
}
const pl = R.filter(r => r.planted), np = R.filter(r => !r.planted);
console.log(`下包后进攻胜 ${pct(pl.filter(r => r.atkWin).length, pl.length)}（${pl.length}）  未下包进攻胜 ${pct(np.filter(r => r.atkWin).length, np.length)}（${np.length}）`);

const T = Object.values(res.players).reduce((a, o) => { for (const k in o) a[k] = (a[k] || 0) + o[k]; return a; }, {});
console.log(`被补率 ${pct(T.trd, T.d)}  补枪击杀占比 ${pct(T.tr, T.k)}  架枪vs拉枪对枪 架枪方胜 ${pct(res.duel.hw, res.duel.n)}（${res.duel.n}）`);
console.log(`架枪击杀 ${T.hw} 架枪阵亡 ${T.hl}  拉枪击杀 ${T.pw} 拉枪阵亡 ${T.pl}`);
console.log('补枪决策', JSON.stringify(res.tradeLog));
const I = R.map(r => r.info).filter(Boolean);
const fw = I.filter(i => i.fwd > 0);
const fr = {}; for (const i of fw) fr[i.fwdRes || '-'] = (fr[i.fwdRes || '-'] || 0) + 1;
console.log(`防守前顶 ${pct(fw.length, I.length)}回合  结果 ${JSON.stringify(fr)}  前顶回合防守胜 ${pct(R.filter(r => r.info && r.info.fwd && !r.atkWin).length, fw.length)}`);
console.log(`进攻 peek ${I.reduce((s, i) => s + i.jig, 0)} 次 拿到信息 ${I.reduce((s, i) => s + i.jigInfo, 0)}  控图推进 ${I.reduce((s, i) => s + i.space, 0)}  防守提前补位 ${I.reduce((s, i) => s + i.shift, 0)}`);
const le = I.filter(i => i.locExec >= 0);
console.log(`默认控图后决策时平均已定位 ${(le.reduce((s, i) => s + i.locExec, 0) / Math.max(1, le.length)).toFixed(2)} 人（${le.length}）`);
console.log(`听声定位 进攻方 ${(I.reduce((s, i) => s + i.heardAtk, 0) / I.length).toFixed(2)}/回合 防守方 ${(I.reduce((s, i) => s + i.heardDef, 0) / I.length).toFixed(2)}/回合  跑步暴露 ${Object.entries(res.players).map(([n, o]) => n + ' ' + o.loud).join(' ')}`);
const cv = I.filter(i => i.covT > 0);
if (cv.length) console.log(`防守入口覆盖率 ${pct(cv.reduce((s, i) => s + i.covN, 0), cv.reduce((s, i) => s + i.covT, 0))}`);
console.log(`开局交叉位 ${(I.reduce((s, i) => s + (i.cross || 0), 0) / I.length).toFixed(2)}/回合`);
{
  const by = {};
  for (const r of R) { if (!r.info || r.info.execT == null) continue; const b = by[r.plan] = by[r.plan] || { n: 0, t: 0, set: 0, util: 0, g: 0, gn: 0 }; b.n++; b.t += r.info.execT; b.set += r.info.execSet; b.util += r.info.execUtil; if (r.info.gather != null) { b.g += r.info.gather; b.gn++; } }
  console.log('进点时 ' + Object.entries(by).map(([k, b]) => `${k} t${(b.t / b.n).toFixed(1)}s 站定防守${(b.set / b.n).toFixed(1)} 道具${(b.util / b.n).toFixed(1)}${b.gn ? ' 集合' + (b.g / b.gn).toFixed(1) + 's' : ''}`).join(' | '));
  const why = {}; for (const i of I) if (i.why) why[i.why] = (why[i.why] || 0) + 1;
  const jg = I.reduce((s, i) => s + i.jig, 0), ji = I.reduce((s, i) => s + i.jigInfo, 0);
  const fk = R.filter(r => r.plan === 'fake');
  console.log(`peek 信息率 ${pct(ji, jg)}  决策理由 ${JSON.stringify(why)}  牵制报转点 ${I.reduce((s, i) => s + (i.lurkCall || 0), 0)}  假打骗到补位 ${fk.filter(r => r.info && r.info.fakeBite).length}/${fk.length}`);
}
{
  const fast = R.filter(r => ['rush', 'exec', 'split'].includes(r.plan));
  const rd = fast.filter(r => r.info && r.info.rushRead != null);
  const fake = R.filter(r => r.plan === 'default' && r.info && r.info.rushRead != null);
  const mol = R.reduce((s, r) => s + ((r.info && r.info.delayUtil) || 0), 0);
  console.log(`读快攻 快类战术 ${rd.length}/${fast.length}（读到时 ${(rd.reduce((s, r) => s + r.info.rushRead, 0) / Math.max(1, rd.length)).toFixed(1)}s）  误判 default ${fake.length}  拖延道具 ${mol}`);
}
console.log('支援 ' + [0, 1].map(t => { const a = res.teamInfo ? res.teamInfo[t] : null; return a ? `${res.names[t]} 支援${a.supp} 支援击杀${a.suppK}` : ''; }).join(' | '));
console.log(`被闪 ${res.fl.n} 次 找到掩体 ${res.fl.cover} 活过致盲 ${(res.fl.surv / Math.max(1, res.fl.n) * 100).toFixed(0)}%（架枪中被闪 ${res.fl.hold} 次 活过 ${(res.fl.holdSurv / Math.max(1, res.fl.hold) * 100).toFixed(0)}%）  钻烟 ${res.smoke.dive} 打烟 ${res.smoke.bf} 打烟击杀 ${res.smoke.bfk} 出烟阵亡 ${res.smoke.exitD}`);
console.log('击杀类型 ' + JSON.stringify(res.how));
{ const I2 = res.rounds.map(r => r.info); const st = I2.flatMap(i => Object.values(i.still || {})).sort((a, b) => a - b);
console.log(`动态防守 重新分配 ${I2.reduce((a, i) => a + (i.reassign || 0), 0)} 换架点/前压后撤 ${I2.reduce((a, i) => a + (i.reHold || 0), 0)}  单人最长静止 中位 ${st[st.length >> 1]}s  90分位 ${st[Math.floor(st.length * 0.9)]}s`); }
{ const R = res.rounds.filter(r => r.planted && r.info.ppMode); const g = m => R.filter(r => r.info.ppMode === m); const pct = a => a.length ? (a.filter(r => r.atkWin).length / a.length * 100).toFixed(0) + '%' : '-';
console.log(`下包后 进攻胜 ${pct(R)}（铺开 ${g('spread').length}局 ${pct(g('spread'))} · 截杀 ${g('cut').length}局 ${pct(g('cut'))} · 独守 ${g('solo').length}局 ${pct(g('solo'))}） 拖时间换位 ${R.reduce((a, r) => a + (r.info.ppRet || 0), 0)} 拆包被打断 ${res.rounds.reduce((a, r) => a + (r.info.defStop || 0), 0)}`); }
{ const R = res.rounds.filter(r => r.info.smokePush); console.log(`突烟 ${R.length} 回合 进攻胜 ${R.length ? (R.filter(r => r.atkWin).length / R.length * 100).toFixed(0) : '-'}%`); }
{ const R = res.rounds; const a = R.filter(r => r.econ === 'anti'), d = R.filter(r => r.defEcon === 'anti');
const n = a.length + d.length, w = a.filter(r => r.atkWin).length + d.filter(r => !r.atkWin).length;
const F = R.filter(r => r.plan === 'fake');
console.log(`反经济局 ${n} 回合 胜 ${n ? (w / n * 100).toFixed(0) : '-'}%  假打 ${F.length} 回合 骗动 ${F.filter(r => r.info.fakeBite).length}（${F.length ? (F.filter(r => r.info.fakeBite).length / F.length * 100).toFixed(0) : '-'}%） 回补 ${R.reduce((a, r) => a + (r.info.shiftBack || 0), 0)}`); }
{ const R = res.rounds; const s = k => R.reduce((a, r) => a + ((r.info && r.info[k]) || 0), 0);
console.log(`v8 保枪 ${s('saveN')} 人  保成 ${s('saveOK')} 人  买得回不保 ${s('saveSkip')} 人`); }
{ const v = res.v11;
  console.log(`v11 保枪 攻${v.saveN[0]}人 保成${v.saveOK[0]} | 守${v.saveN[1]}人 保成${v.saveOK[1]}  换藏身点 ${v.relocate}  察觉 看到${v.det.seen} 听到${v.det.heard} 推断${v.det.infer}  不搜 ${v.skip}  出动 ${v.huntDec} 次 ${v.huntN} 人  搜到击杀 ${v.huntKill}  搜人阵亡 ${v.huntDeath}  缴枪(保枪者被杀) ${v.conf} ${JSON.stringify(v.confW)}`); }
  { const v = res.v11; console.log(`v11.4 爆炸 撤离 攻${v.blastEsc[0]} 守${v.blastEsc[1]}  撤成 攻${v.blastOK[0]} 守${v.blastOK[1]}  被炸死 攻${v.blastD[0]} 守${v.blastD[1]}  对面位置清楚→全员补防 ${v.allKnownRot || 0}`); }
  { const v = res.v12, pc = (a, b) => b ? (a / b * 100).toFixed(0) + '%' : '-';
    console.log(`v12 架枪任务 预瞄位 ${v.hold.pre} 非预瞄位 ${v.hold.off}（${pc(v.hold.off, v.hold.pre + v.hold.off)}）  架枪位击杀/阵亡 预瞄 ${v.hk.pre}/${v.hd.pre}（${pc(v.hk.pre, v.hk.pre + v.hd.pre)}） 非预瞄 ${v.hk.off}/${v.hd.off}（${pc(v.hk.off, v.hk.off + v.hd.off)}）  击杀后2秒内被补 预瞄 ${pc(v.tr.pre, v.hk.pre)} 非预瞄 ${pc(v.tr.off, v.hk.off)}`);
    console.log(`v12.1 保活等队友 ${v.wait || 0} 次  打烟 ${v.bfN || 0} 次  前顶先给补枪角度 ${v.fwdSetup || 0} 次（到位顶出 ${v.fwdSetupGo || 0}）`);
    console.log(`v12 周旋 暴露后断开视线 ${v.burnLost} 次  换枪位 ${v.zx}（找不到位置 ${v.zxFail}）  原地再拉被打死 ${v.repeekD}  两人守点 交叉 ${v.pair.cross}（守方胜 ${pc(v.pairR.cross[1], v.pairR.cross[0])}） 各守 ${v.pair.split}（${pc(v.pairR.split[1], v.pairR.split[0])}） 推一边 ${v.pair.push}（${pc(v.pairR.push[1], v.pairR.push[0])}） 退后点 ${v.pair.fall}（${pc(v.pairR.fall[1], v.pairR.fall[0])}）`); }
{ const v = res.v14, f = x => (x / res.matches.length).toFixed(1); console.log(`v14 选位/场 前点退后点 ${f(v.fall)} 退不掉留下 ${f(v.stay)} 独守换入口 ${f(v.soloTurn)} 残血架过点 ${f(v.hurtPass)} 残血退后点 ${f(v.hurtBack)}  备战 ${f(v.ready)} 转身架住 ${f(v.turn)} 路上站住等 ${f(v.stop)}  打一下就收 ${f(v.tap)} 脱离 ${f(v.out)} 高估自己 ${f(v.greed)} 道具断后 ${f(v.cut)} 追击 ${f(v.chase)}  劣势：抓落单 ${f(v.hunt)} 拿图权 ${f(v.map)} 抱团/退守 ${f(v.hug)}  攻方peek ${f(v.peekA)} 守方peek ${f(v.peekD)} 看到人 ${f(v.peekSee)} 被看到 ${f(v.pkBurn)} 换peek位 ${f(v.pkMove)}  留人看点 ${f(v.guard)} 等火灭 ${f(v.fireWait)}  先打一波 ${f(v.wave)} 不保了 ${f(v.unsave)} 放弃搜人 ${f(v.unhunt)}`); }
{ const v = res.v14, f = x => (x / res.matches.length).toFixed(1); console.log(`v14.2 图权/场 小道安全→都看大道 ${f(v.lfGo)} 不安全→回看 ${f(v.lfBack)} 换到不漏的位置 ${f(v.noleak)}  被压 放掉 ${f(v.giveUp)} 贪一枪 ${f(v.giveTap)} 留下 ${f(v.giveHold)}  没看清小道照样夹 ${f(v.linkBlind)}  回防分两边 ${f(v.rtSplit)}`); }
{ const v = res.v14; console.log(`v14.3 闪光命中 ${v.flHit}/${v.flN}（${(100 * v.flHit / Math.max(1, v.flN)).toFixed(0)}%） 照着已知敌人改落点 ${v.flAim}  开局不知道有没有人，留着没扔 ${v.flKeep}  看见人取消换弹 ${v.rlStop}`); console.log(`v14.4 集合位错开 ${v.unst}  准星从墙上移开 ${v.offWall}  全灭后直接去拆 ${v.dash}  撞上队友、道具留着 ${v.utilDrop}`); }
{ const v = res.v15, f = x => (x / res.matches.length).toFixed(1), w = k => { const o = v.res[k] || [0, 0]; return `${o[0]} 回合胜 ${(100 * o[1] / Math.max(1, o[0])).toFixed(0)}%`; }; console.log(`v15 雷包/场 掉包 ${f(v.drop)} 捡回 ${f(v.got)} 马上捡 ${f(v.grab)} 先准备 ${f(v.prep)}（一起上 ${v.team} 次、成功 ${v.teamOK}，用道具 ${v.util}） 来不及 ${v.late}  架包 ${w('guard')} 放包 ${w('give')} 都做不了 ${v.stay}  烧包 ${v.burn}`);
  console.log(`v15.1 跟进/场 要跟的 ${f(v.fo)} 跟进去 ${(100 * v.foIn / Math.max(1, v.fo)).toFixed(0)}%（平均 ${(v.foT / Math.max(1, v.foIn)).toFixed(1)} 秒） 点里倒下 ${f(v.foDie)} 被补 ${(100 * v.foTr / Math.max(1, v.foDie)).toFixed(0)}%  停够了自己穿烟 ${v.smGo}  踩火 ${v.fiGo} 等快灭的火 ${v.fiWait} 血不够留下 ${v.fiStay} 换下包点 ${v.fiMove}  守方出烟进点 ${v.dfGo}（进到点里 ${v.dfIn}，取消 ${v.dfCut}，这些回合守方${w('goin')}）`);
  console.log(`v15.2 点里被烟罩住、挪到烟外 ${v.dfOut}  过不了火退到掩体等 ${v.fiBack}  背包的人不等烟散自己穿 ${v.smCar}  决定要挪 ${v.mvN} 次，2 秒后还没动 ${v.mvNo}`);
  { const o = q => Object.entries(q).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join('、') || '无';
    console.log(`v15.3 假埋 ${v.fk}（只剩自己 ${v.fkSolo}） 有人出来 ${v.fkOut}（打掉 ${v.fkKill} 被他打死 ${v.fkDie}） 没人理 ${v.fkNone}（之后真埋成 ${v.fkPl}） 回防先到 ${v.fkRush} 埋到一半断了 ${v.fkCut}  直接真埋：${o(v.fkNo)}`);
    console.log(`v15.3 听到埋包 拉出去 ${v.tapOut}（人多一起拉 ${v.tapNum} 碰到人 ${v.tapMet} 声音停了缩回 ${v.tapBack}） 不露头 ${v.tapStay}  藏点 ${v.hide} 次（藏着的人击杀 ${v.hdK} 阵亡 ${v.hdD}） 结束：${o(v.hdEnd)}`);
    console.log(`v15.5 交包 ${v.pass}（成 ${v.passOK}）  下包点 没控制的地方看不到 ${v.spClean} 还看得到 ${v.spOpen} 不要后点时：后点看不到 ${v.bkHid} 看得到 ${v.bkSee} 路上换位置 ${v.spMove} 改成先拿后点 ${v.goalUp}  开始下时 会来人的方向 ${v.cvD} 架好 ${v.cvY}（${v.cvN} 次）  下包时看见人 继续：${o(v.kpGo)} 停手 ${v.kpCut}（这回合又下成 ${v.kpRe}）`);
    console.log(`v15.6 强攻时哨卫看中路 ${v.midN}（后来跟进 ${v.midF}）  空着的方向补上人 ${v.cvFill}  停手后先架住 ${v.cutH}`);
    console.log(`v15.7 下包看见人硬扛：下完 ${v.kpOK} 被打死 ${v.kpDie}  不在进点名单的人捡到包 ${v.pkIn}（下成 ${v.pkPl}）  对着烟里的包打 ${v.spN} 人次 ${v.spB} 串（打中 ${v.spHit} 打死 ${v.spKill} 逼停 ${v.spStop}）`); }
  console.log(`v15 清点/场 目标整点 ${f(v.gFull)} 只要前半 ${f(v.gFront)}  清完整点才下 ${f(v.okFull)} 清完前半才下 ${f(v.okFront)} 改下前点 ${v.swFront} 例外直接下 ${f(v.skip)}  要下时又有人 ${v.gate + v.halt}  下在前半（攻方）${w('plantf')} 后半 ${w('plantb')}`);
  console.log(`v15 下包后/场 先站好 ${f(v.pre)}（下完半秒已到位 ${(100 * v.atY / Math.max(1, v.atN)).toFixed(0)}%） 去打断拆包 ${f(v.stop)} 人次  被拆 ${v.defLive + v.defDead}（攻方还有人活着 ${v.defLive}）  守点内（攻方）${w('in')} 退到点外 ${w('out')}  守方先清再拆 ${w('rtc')}（看完 ${v.rtOK}，到时限或人不在 ${v.rtLate}） 直接拆 ${w('rtd')}`); }
{ const v = res.v16, n = res.rounds.length, w = r => `${r[0]} 回合胜 ${(100 * r[1] / Math.max(1, r[0])).toFixed(0)}%`, q = Object.entries(v.ctQ).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ${c}`).join('、') || '无';
  console.log(`v16.0 争必争区 攻方去 ${v.ct.atk}（拿下 ${v.ctW.atk}） 守方去 ${v.ct.def}（拿下 ${v.ctW.def}）/${n} 回合  打赢来争的人 ${v.ctMet} 用道具 ${v.ctU} 看死角 ${v.ctLook} 拿下后听到消息 ${v.ctInfo}  攻方拿下 ${w(v.ctR.atkW)} 没拿下 ${w(v.ctR.atkL)}  守方拿下 ${w(v.ctR.defW)} 没拿下 ${w(v.ctR.defL)}  放弃：${q}`);
  console.log(`v16.0 退到隔墙后 ${v.fb} 人次（守方 ${w(v.fbR)}） 退不掉 ${v.fbNo} 换口 ${v.fbSw} 回前点 ${v.fbRet} 一起夺回 ${v.fbJoin}`); }
{ const v = res.v162, n = k => v[k] || 0, pc = (a, b) => (100 * a / Math.max(1, b)).toFixed(0) + '%'; console.log(`v16.2 开打封口 ${n('seal')} 次（会被看到的地方 ${pc(n('f0'), n('seal'))} → 烟 ${pc(n('f1'), n('seal'))} → 加火 ${pc(n('f2'), n('seal'))}），补烟 ${n('re')}；火 烧缺口 ${n('fGap')} 烧近处的人 ${n('fNear')} 留着 ${n('fKeep')}；下包前阵亡 ${n('xd')}，倒在缺口枪线上 ${pc(n('xg'), n('xd'))}  退到隔墙后 ${res.v16.fb}（守烟后 ${n('fbSm')}）没退成 ${res.v16.fbNo}  看见矮墙上有人 ${n('upSee')}：闪 ${n('upFl')} 火 ${n('upMo')}  进攻方绊线 下包后 ${n('wPost')} 离开中路时 ${n('wGo')}，响 ${n('wHit')}`); }
{ const v = res.v164, nm = v.nm || {}, T = Object.values(v.n || {}); if (T.length) console.log(`v16.4 爆弹 ${T.reduce((s, o) => s + o[0], 0)} 次（次数/下包/赢）：${Object.entries(v.n).map(([k, o]) => `${nm[k]} ${o.join('/')}`).join('，')}；凑不齐 ${v.none}，集合时散了 ${v.drop}，倒了人改拿前点 ${v.alt}`); }
{ const v = res.v164, L = Object.entries(v.f || {}); if (L.length) console.log(`v16.5 守方阵型（次数/守住）：${L.map(([k, o]) => `${v.nm[k]} ${o.join('/')}`).join('，')}；打完第一波退 ${v.fBack}，没动静去补 ${v.fIdle}`); }
{ const v = res.v170, n = res.rounds.length, f = x => (x / n).toFixed(2); console.log(`v17.0 声音/回合 报枪声 ${f(v.say.gun)} 句、报狙 ${f(v.say.sn)}、报方向 ${f(v.say.dir)}；听出方向 ${f(v.dir)} 次，3 秒后看对了 ${(100 * v.dirOK / Math.max(1, v.dirN)).toFixed(0)}%；听到踩上矮墙 ${v.up}、下来 ${v.down}`); }
{ const v = res.v171, n = res.rounds.length, pc = (a, b) => b ? (100 * a / b).toFixed(0) + '%' : '-', q = k => { const r = v.rot[k]; return `${r[0]} 次（15 秒内对的 ${pc(r[2], r[1])}/${r[1]}，说时大部队还没到的 ${pc(r[4], r[3])}/${r[3]}）`; }, e = v.ear;
  console.log(`v17.1 听得清不清：听清 ${pc(e[0], e[0] + e[1] + e[2])}、在跑 ${pc(e[1], e[0] + e[1] + e[2])}、旁边在打 ${pc(e[2], e[0] + e[1] + e[2])}；报“好像有人” ${(v.sayDim / n).toFixed(2)} 句/回合  有人在拆却没人知道 ${v.dfNo.toFixed(0)} 秒`);
  console.log(`v17.1 转点判断/${n} 回合 怀疑 ${q(1)} 很可能 ${q(2)} 确定 ${q(3)}；没动静、先不当真 ${q('q')} 推翻 ${q('b')}  至少几人：平均 ${(v.hd.sum / v.hd.n).toFixed(2)}，多算的 ${(100 * v.hd.over / v.hd.n).toFixed(1)}%`); }
{ const a = res.v171.act; console.log(`v17.1 核实转点：前压 ${a.push}（确认没人 ${a.pushOK}）；朝自己来提前架 ${a.near}、走远了放松 ${a.far}（次判断）`);
  const b = res.v171.bl; console.log(`v17.1 转点假脚步：放 ${b.n} 次（跑完 ${b.done}、中途停 ${b.cut}），进攻方看出守方有反应 ${b.bit}`); }
{ const v = res.v172, n = res.rounds.length, q = k => { const r = v.rot[k]; return `${r[0]} 次（5 秒后那边真的更少 ${r[2]}/${r[1]}）`; }; console.log(`v17.2 没交火时每回合被听到的脚步：攻 ${(v.loud[0] / n).toFixed(1)} 守 ${(v.loud[1] / n).toFixed(1)} 声；为了不出声改成静步 攻 ${v.hush[0]} 守 ${v.hush[1]} 次；攻方判断守方离开一个点：怀疑 ${q(1)} 很可能 ${q(2)} 确定 ${q(3)}，因此改打 ${v.go}`); }
{ const v = res.v166 || {}, N = { rush: '快攻', exec: '强攻', split: '夹击', fake: '佯攻', default: '默认' }; if (v.pl && Object.keys(v.pl).length) console.log(`v16.6 按地图理解挑打法（回合/攻胜%）：${Object.entries(v.pl).sort((a, b) => b[1][0] - a[1][0]).map(([k, o]) => `${N[k.split('/')[0]]}${k.split('/')[1]} ${o[0]}/${(100 * o[1] / o[0]).toFixed(0)}`).join('，')}；躲开守方枪线等 ${v.r} 回合，挪位 ${v.duck} 次`); }
{ const v = res.v163; if (v.mid) console.log(`v16.3 守方踩中路矮墙 ${v.mid} 次（共站 ${Math.round(v.midT)} 秒），下来后再上 ${v.back}，没人时补 ${v.fill}；攻方扔烟挡它 ${v.scr}；回防派人占枪位 ${v.rk}，站上去 ${v.rkUp}`); }
{ const v = res.v161, l = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ${c}`).join('、') || '无';
  console.log(`v16.1 踩上矮墙 ${v.up} 次，共站 ${Math.round(v.t)} 秒  用过的回合：${l(v.rd)}  在上面击杀 ${v.k} 阵亡 ${l(v.d)}  被打中头 ${v.hs} 穿箱子 ${v.box}  主动下来：${l(v.down)}`); }
{ const v = res.v13, M = res.matches.length, f = x => (x / M).toFixed(1);
  console.log(`v13 报点/场 至少 ${f(v.rep.least)} 确切 ${f(v.rep.exact)} 没人 ${f(v.rep.empty)}  指挥整理 ${f(v.igl)}  指挥人数核对→全员转点 ${v.acc}  个人自己对上→直接回防 ${v.self}  看的位置没人→去支援 ${v.selfSup}  自己判断大举进攻→先回防 ${v.selfRot}  换防区被承诺拦下 ${v.held} 发现被骗掉头 ${v.turn}`);
  console.log(`v13.4 动态防守/场 加一人 ${f(v.add)} 调回 ${f(v.back)} 确认进攻→集合回防 ${f(v.sure)} 重新分工 ${f(v.post)} 人次 架过点 ${f(v.cross)}`);
  { const V = v.voice, q = x => (x / 2 / V.rounds).toFixed(1); console.log(`v13.5 队内语音 每队每回合 ${q(Object.entries(V).reduce((a, [k, n]) => a + (k === 'rounds' || k === 'drop' ? 0 : n), 0))} 句：报点 ${q(V.rep + V.info)} 收到 ${q(V.ack)} 指挥决策 ${q(V.call)} 确认和命令 ${q(V.order)} 答应 ${q(V.reply)} 自己决定 ${q(V.self)} 补枪 ${q(V.trade)} 道具 ${q(V.util)} 经济 ${q(V.eco)} 包 ${q(V.spike)} 保枪搜人 ${q(V.save + V.hunt)}  没抢到话 ${q(V.drop)}`);
    const c = v.con, m = v.cmd; console.log(`v13.6 指挥/场 看到了都对上 ${f(c.sure)}（准 ${pct(c.sureOK, c.sure)}） 凭脚步推断 ${f(c.guess)}（准 ${pct(c.guessOK, c.guess)}） 差一个 ${f(c.miss)} 改口 ${f(c.fix)}  命令：一起架 ${f(m.hold)}（${f(v.holdN)} 人次） 别对 ${f(m.stall)}（${f(v.stallN)} 人次） 转点 ${f(m.turn)} 换边回防 ${f(m.retake)} 人到了 ${f(m.free)}  违抗 ${f(v.defy)}`);
    console.log(`v13.6 移动/场 保留原路线 ${f(v.keepPath)}  调人途中改去集合 ${f(v.late)}`);
    const r = v.reset, e = v.entry; console.log(`v13.7 进攻 停手重整 ${f(r.n)}/场（转点 ${r.turn} 再打 ${r.again} 保枪 ${r.save}，之后下包 ${pct(r.plant, r.n)}） 包先退 ${f(v.carBack)}/场  开打后第一个倒下 ${e.n}：有队友能看到击杀者 ${pct(e.seen, e.n)} 3 秒内补掉 ${pct(e.traded, e.n)}`); } }
{ const v = res.v10, M = res.matches.length, ex = v.expo, en = ex.reduce((a, b) => a + b, 0);
  console.log(`v10 首次看到敌人准星在位 移动方 ${pct(v.movOn, v.movN)}（${v.movN}） 站定方 ${pct(v.holdOn, v.holdN)}（${v.holdN}）  阵亡时枪线 0:${pct(ex[0], en)} 1:${pct(ex[1], en)} 2:${pct(ex[2], en)} 3+:${pct(ex[3], en)}  一打多 击杀 ${v.multiK} 阵亡 ${v.multiD}`);
  console.log(`v10 预瞄 平滑 ${v.smooth} 分段 ${v.seg}（停顿 ${v.segStop}） 大拉补枪 ${v.swing}  拆枪线 ${v.split}（拆开 ${v.splitOK}）  每场耗时 ${(res.ms / M / 1000).toFixed(1)}s`); }
console.log(duelrec.show(...res.dr));
{ const v = res.v182; console.log(`v18.2 踩到自己队的火 ${v.n} 人次，共掉 ${Math.round(v.dmg)} 血（平均 ${(v.dmg / Math.max(1, v.n)).toFixed(0)}），烧死自己人 ${v.die}`); }
{ const v = res.v1811; console.log(`v18.11 头刚被墙边挡住、接着打不追着找头 ${v.keep} 次  站着叠在一起的队友错开一步 ${v.apart} 次`); }
{ const v = res.vtun; if (v.cut[0] + v.push[1] + v.back[1] + v.post[0] + v.sneak[0] + v.sneak[1]) console.log(`暗道 攻方钻中路 ${v.cut[0]} 次（架好 ${v.cutSet}，击杀 ${v.kill.cut}，倒下 ${v.die.cut}）  一个人钻大道边 攻 ${v.sneak[0]} 守 ${v.sneak[1]}（到头 ${v.snSet}，从背后摸 ${v.out}，击杀 ${v.kill.sneak}，倒下 ${v.die.sneak}）  回防走暗道 ${v.back[1]}  下包后卡暗道 ${v.post[0]}  守方中期前压 ${v.push[1]}`); }
{ const v = res.v1810; console.log(`v18.10 两人一起拉 ${v.pair} 次（等队友 ${v.wait}、等到 ${v.waitOK}），碰到人 ${v.met}：打死人 ${pct(v.win, v.met)}，自己倒 0/1/2 个 ${v.dead.join('/')}，露头相差平均 ${(v.gap[1] / Math.max(1, v.gap[0])).toFixed(2)} 秒；队友撞见人马上拉出来一起打 ${v.join} 次（拉出来看到人 ${v.jn}，平均 ${(v.jg / Math.max(1, v.jn)).toFixed(2)} 秒，打死那人 ${pct(v.jw, v.join)}，自己倒了人 ${pct(v.jd, v.join)}）  补枪提前抢 ${v.trPf} 次（真对着人 ${pct(v.pf[1], v.pf[0])}，打中 ${v.pf[2]}，打死 ${v.pf[3]}），两人一起补 ${v.tr2}`); }
{ const v = res.v189; console.log(`v18.9 来回抖（1 秒内掉头 4 次）${v.jit} 次，平均每回合 ${(v.jit / Math.max(1, R.length)).toFixed(2)}  退到一半看不见人、接着退完共 ${v.bk.toFixed(0)} 秒`); }
{ const v = res.v188; console.log(`v18.8 我先看到他：静步平滑切 ${v.slow} 次，看见肩膀后接着切 ${v.cut} 次，见头就开 ${v.open} 次（打死 ${v.kill}）  只有一边看得到头的相遇 ${v.lead[0]} 次，平均 ${(v.lead[1] / Math.max(1, v.lead[0])).toFixed(2)} 秒`); }
{ const v = res.v187, q = (a, b) => (100 * a / Math.max(1, b)).toFixed(0) + '%', f = (n, a) => `${n} ${a[0]} 次（真对着人 ${q(a[1], a[0])}，打中 ${a[2]}，打死 ${a[3]}）`; console.log(`v18.7 提前抢 ${f('有消息', v.pf.news)}、${f('没消息碰运气', v.pf.free)}  看见肩膀先不打 ${v.sh} 次：等到露头 ${v.head}、横一步找头 ${v.step}、没地方横移才打肩膀 ${v.body}  预警 看见肩膀 ${v.warn[2]}、听到脚步靠近 ${v.warn[1]}`); }
{ const v = res.v186, q = (a, b) => (100 * a / Math.max(1, b)).toFixed(0) + '%'; console.log(`v18.6 近大远小 墙角相遇一方先看到 ${q(v.one, v.met)}（平均早 ${(v.lead / Math.max(1, v.one)).toFixed(2)} 秒，先看到的离墙远 ${q(v.far, v.far + v.near)}）  只露肩膀时被打 ${v.shd} 枪、看不到对方就缩 ${v.blind} 次  分段横拉 ${v.seg}  提前抢 ${Object.entries(v.pf).map(([k, n]) => k + ' ' + n).join('、')}（那里真有人 ${v.pfOn}，打中 ${v.pfHit}，打死 ${v.pfK}）  枪位开过枪 ${v.spot}（用过又开枪 ${v.again}）→ 换枪位 ${v.toBack}、改架过点 ${v.toPass}、藏着等 ${v.hid}`); }
{ const v = res.v185; console.log(`v18.5 从火里往外跑 ${v.n} 人次（被几团火夹住 ${v.two}、找不到出口 ${v.stuck}），平均掉 ${(v.dmg / Math.max(1, v.n)).toFixed(0)} 血，没跑出来 ${v.die}`); }
console.log(duelrec.tag(res.hd)); console.log(duelrec.whiff(res.ad)); console.log(`v18.1 来不及下包去找人打，到了没人、换地方找 ${res.v180.seek} 次`);
{ const v = res.v180; console.log(`v18.0 点射 ${v.tap} 发、压枪 ${v.spray} 发，横移 ${v.strafe} 次（没地方横移 ${v.noStr}）；1v1 值得打、打到底 ${v.hi}，人少时追落单的 ${v.again}，人多早点收 ${v.lo}；下包后人少抢后点 ${v.fin} 次（打掉 ${v.finK}、回防到了 ${v.finSeen}、没打掉 ${v.finLate}，这些回合攻方胜 ${v.finR[1]}/${v.finR[0]}）；守方独守拖延 ${v.anc} 次（守方胜 ${v.ancR[1]}/${v.ancR[0]}）`); }
