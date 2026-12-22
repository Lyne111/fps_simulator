// ======================= v13.6 指挥：推理、确认、下命令 =======================
// 指挥拿自己处理完的信息（报点、认出来的人、脚步人数）和计分板上的存活人数对：
//   都对上了 → 马上说出结论（"三个都在A小！"），接着按局面下命令（一起架 / 别对拖时间 / 转点 / 从另一边回防）；
//   只差一个 → 提醒小心没人看着的入口；后来发现说错了 → 改口，命令作废。
// 命令记在 br.cmd（每队同时只有一道）。只用指挥知道的信息做判断，真实位置只用来统计说得准不准。
const CMD_LAST = 10;      // 一道命令最多管这么久
const HOLD_ETA = 6;       // "过来架"：这么多秒内到不了的人不叫
const conSide = z => z < 0 ? null : /^A/.test(ZONES[z].k) ? 'A' : /^B/.test(ZONES[z].k) ? 'B' : null;
const runT = (a, b) => travelDist(a, b) / RULES.runSpeed;
const cmdOf = (br, k) => br.cmd && G.time < br.cmd.until && (!k || br.cmd.k === k) ? br.cmd : null;
// 听指挥是常态，纪律低的人偶尔不听（纪律 90 约 1%，50 约 8%）
const defyP = p => clamp(0.01 + (90 - p.st.disc) * 0.00175, 0.003, 0.15);

// ---- 推理：对面剩下的人都在哪 ----
function conclude(team) {
  const acc = accountFor(team, byId(G.igl[team])), N = acc.N;
  if (!N) return null;
  // 认出来的优先，再按新旧
  const all = acc.pts.map(q => ({ ...q, z: zIdx(q) })).filter(q => q.z >= 0 && G.time - q.t < (q.id >= 0 ? 5 : 2.5)).sort((a, b) => (b.id >= 0) - (a.id >= 0) || b.t - a.t);
  const pts = all.slice(0, N);
  if (pts.length < N) return { cls: 'miss', N, pts };
  const extra = all.slice(N).some(q => conSide(q.z) !== conSide(pts[0].z)); // 报点加起来比活着的人还多，又不在一处：说不准
  const sure = !extra && pts.every(q => q.id >= 0 && G.time - q.t < 3);
  const zs = [...new Set(pts.map(q => q.z))], ss = [...new Set(pts.map(q => conSide(q.z)))];
  const c = P(pts.reduce((a, q) => a + q.x, 0) / N, pts.reduce((a, q) => a + q.y, 0) / N);
  const near = pts.slice().sort((a, b) => D(a, c) - D(b, c))[0]; // 平均位置可能落在墙里，取离它最近的那个人
  const cls = zs.length === 1 ? 'one' : ss.length === 1 && ss[0] ? 'side' : 'split';
  return { cls, N, pts, sure, extra, z: zs[0], s: ss.length === 1 ? ss[0] : null, c: P(near.x, near.y), t: G.time };
}
const perZone = pts => { const m = new Map(); for (const q of pts) m.set(q.z, (m.get(q.z) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
function conText(k) {
  const n = cnN(k.N) + '个', parts = perZone(k.pts).map(([z, m]) => `${sayZone(z)}${cnN(m)}个`);
  if (k.cls === 'one') return k.N === 1 ? (k.sure ? `最后一个在${sayZone(k.z)}！` : `最后一个应该在${sayZone(k.z)}`) : k.sure ? `${n}都在${sayZone(k.z)}！` : `应该都在${sayZone(k.z)}，${n}`;
  if (k.cls === 'side') return `${k.sure ? '' : '应该'}${n}都在${k.s}这边，${parts.join('，')}`;
  return `${parts.join('，')}，都对上了`;
}
// 没人看着的入口（守方看包点入口，进攻方下包后看回防入口）
function openEntry(team, pts) {
  const ps = alive(team), site = G.spike.state === 'planted' ? G.spike.site : conSide(pts[0].z) || 'A', S = SITES[site];
  const list = team === G.atk ? S.retake.map(r => ({ p: r, n: sayZone(zIdx(r)) })) : ['main', 'link'].map(e => ({ p: S.entries[e].choke, n: S.entries[e].name }));
  const o = list.find(e => pts.every(q => D(q, e.p) > 9) && !ps.some(p => D(p, e.p) < 24 && losGrid(p.x, p.y, e.p.x, e.p.y)));
  return o && !/^null/.test(o.n) ? o.n : '';
}

function commandTick(team) {
  const br = G.brains[team], ps = alive(team).filter(p => !p.saving), igl = byId(G.igl[team]);
  if (G.phase !== 'live' || !br || br.saving || !ps.length) return;
  endCmd(br, team, ps);
  stallTick(br, team, ps);
  if (ps.length === 1 && ps[0] === igl) return; // 只剩指挥自己：没人可以指挥
  const k = conclude(team);
  if (!k) return;
  const L = br.con, S13 = G.v13.con;
  // 改口：刚说过"都在 X"，却在他们不可能走到的地方看到了人
  if (L && !L.bad && L.cls !== 'split' && G.time - L.t < 12) {
    const bad = infoOf(team, igl).ids.find(q => byId(q.id).alive && q.z >= 0 && q.t > L.t && conSide(q.z) !== conSide(L.z) && L.pts.every(o => runT(o, q) > q.t - o.t + 1.5));
    if (bad) {
      L.bad = true; S13.fix++;
      const had = cmdOf(br); if (had) closeCommand(br);
      voiceCall(team, `不对，${k.N === 1 ? `他在${sayZone(bad.z)}` : `${sayZone(bad.z)}还有一个`}${had ? '，刚才的先别管' : ''}`, 'order');
      log(`指挥 ${igl.name} 发现说错了：${ZONES[bad.z].n} 还有人${had ? '，刚才的命令作废' : ''}`, 'call', team);
      return;
    }
  }
  if (k.cls === 'miss') {
    br.conT0 = null;
    if (k.N >= 3 && k.pts.length === k.N - 1 && k.pts.every(q => q.id >= 0 && G.time - q.t < 2.5) && new Set(k.pts.map(q => conSide(q.z))).size === 1 && conSide(k.pts[0].z)
      && (br.missN || 0) < 2 && G.time - (br.missT || -99) > 8) {
      const e = openEntry(team, k.pts);
      if (!e) return; // 每个入口都有人看着：没什么好提醒的
      br.missN = (br.missN || 0) + 1; br.missT = G.time; S13.miss++;
      voiceCall(team, `还差一个没看到，小心${e}`, 'order');
      log(`指挥 ${igl.name}：对面 ${k.N} 人里看到了 ${k.pts.length} 个，还差一个，${e}没人看着`, 'call', team);
    }
    return;
  }
  const key = k.cls + (k.cls === 'one' ? k.z : k.cls === 'side' ? k.s : '') + (k.sure ? '!' : '');
  // 只凭脚步的结论等 0.7 秒，确认不是一闪而过
  if (!br.conT0 || br.conT0.key !== key || br.conT0.N !== k.N) br.conT0 = { key, N: k.N, t: G.time };
  if (!k.sure && (G.time - br.conT0.t < 0.7 || k.cls === 'split' || k.extra)) return; // 说不准又分散的，说了也没用
  const fresh = !L || L.bad || L.N !== k.N || G.time - L.t > 15 || (L.key !== key && G.time - L.t > 3 && !(L.key === key + '!') && (k.cls !== 'split' || L.cls !== 'split'));
  const cmd = !cmdOf(br) && G.time - (br.cmdT || -99) > 4 && G.time - (br.callT || -99) > (fresh ? 0.6 : 1.5) ? decideCmd(br, team, ps, k) : null;
  if (!fresh && !cmd) return;
  if (fresh) {
    br.con = { ...k, key };
    const ok = alive(1 - team).every(e => k.pts.some(q => D(q, e) < 9)); // 仅统计 sureOK/guessOK
    S13[k.sure ? 'sure' : 'guess']++; if (ok) S13[k.sure ? 'sureOK' : 'guessOK']++;
    for (const [z, n] of perZone(k.pts)) { G.vs[team].known.set(z, { n, exact: false, t: G.time }); for (const m of G.vs[team].pend.values()) m.delete(z); } // 结论里已经说了，队友攒着的同样报点不用再说
  }
  if (cmd) { (br.cmdLock ??= {})[cmd.k] = { until: G.time + 8, n: k.N }; br.cmdT = br.callT = G.time; G.v13.cmd[cmd.k]++; }
  voiceCall(team, (fresh ? conText(k) : '') + (cmd ? (fresh && !/！$/.test(conText(k)) ? '，' : '') + cmd.say : ''), 'order');
  log(`指挥 ${igl.name}${igl.alive ? '' : '（阵亡，语音指挥）'}：对面 ${k.N} 人${k.sure ? '都看到了' : '按报点和脚步都对上了'}（${perZone(k.pts).map(([z, n]) => `${ZONES[z].n} ${n}`).join('、')}）${cmd ? ' → ' + cmd.why : ''}`, 'call', team);
}

// ---- 按局面选命令 ----
function closeCommand(br) {
  const c = br.cmd;
  if (c) (br.cmdLock ??= {})[c.k] = { until: G.time + 8, n: c.N };
  br.cmd = null;
}
function locked(br, kind, n) {
  const l = br.cmdLock?.[kind];
  return l && G.time < l.until && n <= l.n;
}
function newCmd(br, k, site, con) { return (br.cmd = { k, id: (G.cmdSeq = (G.cmdSeq || 0) + 1), t: G.time, until: G.time + CMD_LAST, site, z: con.z, c: con.c, N: con.N }); }
function decideCmd(br, team, ps, k) {
  if (k.extra || k.cls === 'split') return null;
  const planted = G.spike.state === 'planted', zn = k.cls === 'one' ? sayZone(k.z) : `${k.s}这边`;
  if (team === G.atk) return planted ? cmdPost(br, team, ps, k, zn) : cmdAttack(br, team, ps, k, zn);
  return planted ? cmdRetake(br, team, ps, k, zn) : cmdDefend(br, team, ps, k, zn);
}
// 进攻方下包后：够打就一起架，人少或者拖得死就别对
function cmdPost(br, team, ps, k, zn) {
  if (br.phase !== 'post' || tapReport(team) || !br.post) return null;
  const left = spikeLeft(), need = Math.min(...k.pts.map(q => runT(q, G.spike))) + RULES.defuseTime;
  if (left < 3) return null;
  if (ps.length < k.N || left < need + 8) {
    const late = left < need + 8;
    if (locked(br, 'stall', k.N)) return null;
    startStall(br, team, ps, G.spike.site, k);
    return { k: 'stall', say: late && ps.length >= k.N ? '他们没时间了，别对，拖住！' : '别对！拖时间！', why: `${late ? `包只剩 ${Math.ceil(left)} 秒，拖住他们就拆不完` : `人少（${ps.length}v${k.N}），时间在我们这边`}，都别对枪` };
  }
  if (ps.length < 2) return null;
  const keep = ps.slice().sort((a, b) => D(a, G.spike) - D(b, G.spike) || (b.role === 'sent') - (a.role === 'sent'))[0];
  if (locked(br, 'hold', k.N)) return null;
  const r = holdOn(ps.filter(p => p !== keep), k.c, G.spike, br.post, zn, null, [keep]);
  if (!r.n) return null;
  newCmd(br, 'hold', G.spike.site, k);
  return { k: 'hold', say: r.moved.length ? `${ps.length > 2 ? '都过来' : '一起'}架${zn}` : `架住${zn}，别动`, why: `${r.moved.length ? r.moved.map(p => p.name).join('、') + ' 过去' : '原地'}一起架 ${zn}，${keep.name} 看包` };
}
// 进攻方没下包：都在另一边就打空的点；都在点里同一处就架住让人下包
function cmdAttack(br, team, ps, k, zn) {
  const s = k.s, tl = timeLeft();
  if (br.phase === 'control' && !locked(br, 'turn', k.N) && s && G.t > 6 && !br.callSite) {
    const o = other(s);
    br.callSite = { site: o, why: `对面 ${k.N} 人都在 ${s} 这边 → 打空的 ${o}` };
    return { k: 'turn', say: `打${o}！`, why: `打空的 ${o}` };
  }
  if (br.phase === 'gather' && !locked(br, 'turn', k.N) && s) {
    const o = other(br.site), S = SITES[br.site];
    const close = ps.filter(p => Math.min(D(p, S.entries.main.staging), D(p, S.entries.link.staging)) < 12).length;
    if (s === o && close >= Math.ceil(ps.length / 2)) { br.goNow = true; return { k: 'turn', say: `直接进${br.site}！`, why: `${br.site} 是空的，不等了直接进` }; }
    const from = G.spike.state === 'carried' ? byId(G.spike.carrier) : G.spike;
    // 他们全在我们要打的点：来得及就转空的那边（一回合只转一次）
    if (s === br.site && k.sure && !br.turned && k.N >= 2 && !ps.some(canSeeAnyEnemy) && runT(from, SITES[o].center) < 14 && tl > runT(from, SITES[o].center) + RULES.plantTime + 16) {
      if (!switchSite(br, team, ps, o, '转空点', 'cmd')) return null;
      br.gatherT = 0; br.gatherT0 = G.t; br.firstArrive = null; br.waitLog = false; br.execAt = Math.min(br.execAt || 0, G.t);
      return { k: 'turn', say: `转${o}！`, why: `转去空的 ${o}` };
    }
    return null;
  }
  if (br.phase !== 'exec' || k.cls !== 'one' || G.spike.state !== 'carried') return null;
  const c = byId(G.spike.carrier), S = SITES[br.site];
  if (!c.alive || c.planting || canSeeAnyEnemy(c) || D(c, S.center) > 14 || D(k.c, S.center) > 24 || ps.length < 2) return null;
  const spot = S.plantSpots.filter(q => k.pts.every(e => !losGrid(e.x, e.y, q.x, q.y))).sort((a, b) => travelDist(c, a) - travelDist(c, b))[0];
  if (!spot || runT(c, spot) > 6 || !canIssue(c, 'plant', spot)) return null;
  if (locked(br, 'hold', k.N)) return null;
  const r = holdOn(ps.filter(p => p !== c), k.c, spot, ppCands(spot, br.site), zn, null, []);
  if (!r.n) return null;
  for (const e of br.exec.order) e.sent = true;
  if (!c.task || c.task.kind !== 'plant') directOrder(c, { kind: 'plant', pos: P(spot.x, spot.y), aim: null, mode: 'run', label: '去下包', mute: true }, 'plant');
  newCmd(br, 'hold', br.site, k);
  return { k: 'hold', say: `架住${zn}，${vNames(team, [c])}下包`, why: `其他人架住 ${zn}，${c.name} 趁机下包` };
}
// ---- v13.7 开打不顺：停手，退出来重整（一回合只停一次） ----
// 净亏两个人、点里没站住、时间还够重打一次 → 先别进，退出来
function resetCheck(br, team, ps, tl, nD) {
  // 队友正从近角补枪时先让他完成这次出手。
  if (ps.some(p => p.trade?.act === 'swing' && G.time < p.trade.until && tradeAngle(p, p.trade) <= 2.5)) return false;
  const ex = br.exec, nA = alive(team).length;
  if (br.tempo >= 2 || locked(br, 'stall', nD) || br.didReset || G.spike.state === 'planted' || nA < 2 || (ex.nA - nA) - (ex.nD - nD) < 2) return false;
  const S = SITES[br.site];
  if (ps.some(p => p.planting) || ps.filter(p => inRect(p, S.rect)).length >= 2 || tl < attackNeed(br, team, ps) + 12) return false;
  br.didReset = true; br.goNow = false; br.phase = 'reset'; br.resetT = G.time;
  br.resetEv = callThreat(team, br.site); // 退出来以后这些信息会过期，但刚才有几个人在守是知道的
  const c = newCmd(br, 'stall', br.site, { z: -1, c: S.center, N: nD });
  let issued = false;
  ps.forEach((p, i) => {
    p.stall = { id: c.id, at: G.time + (p.id === G.igl[team] ? 0 : procDelay(p)), defy: defies(p, '我能打！') };
    if (p.stall.defy) return;
    const g = travelDist(p, S.entries.link.staging) < travelDist(p, S.entries.main.staging) ? 'link' : 'main';
    if (!directOrder(p, goTask(spread(S.entries[g].staging, i), S.entries[g].choke, '退出来重整', 'run', { regroup: true, mute: true }), 'reset')) { p.stall = null; return; }
    issued = true;
  });
  if (!issued) { closeCommand(br); br.phase = 'exec'; return false; }
  G.v13.reset.n++;
  voiceCall(team, '先别进，退出来！', 'order');
  log(`指挥 ${byId(G.igl[team]).name}：开打后 ${ex.nA - nA} 换 ${ex.nD - nD}，只剩 ${nA}v${nD}，还有 ${Math.ceil(tl)} 秒 → 先别进，退出来重整`, 'call', team);
  return true;
}
// 退出来以后指挥按信息决定：保枪 / 转点 / 等一下再打
function resetTick(br, team, ps, tl, nD) {
  const back = ps.filter(p => orderOf(p)?.regroup), dt = G.time - br.resetT;
  if (dt < 2 || (dt < 9 && back.some(p => D(p, orderOf(p).pos) > 3.5))) return;
  if (dt < 9 && ps.some(canSeeAnyEnemy)) return; // 还在被追：先打完
  closeCommand(br); for (const p of ps) p.stall = null;
  const R = G.v13.reset, s = br.site, o = other(s), S = SITES[s], name = byId(G.igl[team]).name;
  if (ps.length <= 2 && nD >= ps.length + 3 && !br.saveChecked) {
    br.saveChecked = true;
    const r = decideSaves(team, ps, SAVE_SPOTS.atk, `退出来以后只剩 ${ps.length}v${nD}`);
    if (r.sv.length) { R.save++; if (!r.go.length) { br.saving = true; return; } ps = r.go; }
  }
  const h0 = callThreat(team, s), e0v = br.resetEv, here = h0.v >= Math.min(nD, e0v.v) ? h0 : { ...e0v, v: Math.min(nD, e0v.v) }, there = callThreat(team, o), from = G.spike.state === 'carried' ? byId(G.spike.carrier) : G.spike;
  const go = travelDist(from, SITES[o].entries.main.staging) / RULES.runSpeed;
  const many = here.v - there.v >= 2; // 知道的守方大多在这边
  br.gatherT = 0; br.gatherT0 = G.t; br.firstArrive = null; br.waitLog = false; br.waitLog2 = null; br.lurkCall = false; br.exec = null; br.phase = 'gather'; br.callT = G.time;
  if (!br.turned && G.spike.state === 'carried' && many && tl > go * 1.3 + RULES.plantTime + 18) {
    if (!switchSite(br, team, ps, o, '重整转点', 'reset')) return;
    R.turn++;
    // 路上要走多久就等多久再开打（最慢的人到位）
    br.execAt = G.t + Math.min(Math.max(...ps.map(p => travelDist(p, p.task.pos))) / RULES.runSpeed * 1.2 + 1, tl - RULES.plantTime - 15);
    for (const p of ps) if (p.task) { p.task.quiet = true; p.task.quietR = 14; }
    voiceCall(team, `他们都在${s}，静步转${o}`, 'order');
    log(`指挥 ${name}：${s} 点至少 ${here.v} 人（看到 ${here.seen}、脚步 ${here.heard}），另一边只听到 ${there.v} 人 → 转 ${o} 点`, 'call', team);
    return;
  }
  // 再打一次：两个入口各有多少人（最近 8 秒），明显更空、又来得及过去的那个
  R.again++; br.lurker = null;
  const cs = contactsOf(team, 8), n = e => cs.filter(c => D(c, S.entries[e].choke) < 9).length;
  const e0 = ps.filter(p => D(p, S.entries.main.staging) <= D(p, S.entries.link.staging)).length * 2 >= ps.length ? 'main' : 'link', e1 = e0 === 'main' ? 'link' : 'main';
  const need = attackNeed(br, team, ps), sw = G.spike.state === 'carried' && n(e0) >= n(e1) + 1 && tl > travelDist(from, S.entries[e1].staging) / RULES.runSpeed + need + 6;
  const e = sw ? e1 : e0;
  br.groups = { main: e === 'main' ? ps.map(p => p.id) : [], link: e === 'link' ? ps.map(p => p.id) : [] };
  ps.forEach((p, i) => issue(p, goTask(spread(S.entries[e].staging, i), S.entries[e].choke, `重新集合 ${S.entries[e].name}`, 'auto'), 'switch'));
  br.execAt = G.t + clamp(tl - need - 5, 0, rr(5, 10));
  if (ps.length > 1) voiceCall(team, `等一下，${sw ? '换' : '还'}从${S.entries[e].name}再打一次`, 'order');
  log(`指挥 ${name}：退出来以后${sw ? `，${S.entries[e0].name}有人守，换 ${S.entries[e].name}` : ''}再打一次 ${s} 点，约 ${Math.max(0, Math.round(br.execAt - G.t))} 秒后开打`, 'call', team);
}
// 守方没下包：人够就一起架；点里吃亏就拖住等人到
function cmdDefend(br, team, ps, k, zn) {
  const s = siteOfZone(k.z);
  if (!s || k.s !== s || br.retake) return null;
  const S = SITES[s], os = other(s);
  const here = ps.filter(p => br.area[p.id] === s && D(p, S.center) < 18);
  const pushing = br.push && br.push.site === s && !br.push.done;
  // 时间快到、他们还没进点：拖过去就赢
  const tl = timeLeft(), need = runT(k.c, S.center) + RULES.plantTime;
  if (tl < need + 6 && here.length) { if (locked(br, 'stall', k.N)) return null; startStall(br, team, ps, s, k); return { k: 'stall', say: '他们没时间了，别对，拖住！', why: `只剩 ${Math.ceil(tl)} 秒，拖住他们就下不了包` }; }
  // 都看到了、又来不及转走，另一个点就不用留人；只凭脚步就留一个
  const far = k.sure && k.pts.every(q => runT(q, SITES[os].center) > G.time - q.t + 5);
  let mv = ps.filter(p => br.area[p.id] !== s && !canSeeAnyEnemy(p) && !p.hunting && canMove(br, p, s, 3)).sort((a, b) => travelDist(a, S.center) - travelDist(b, S.center));
  if (!far) { const keep = mv.filter(p => br.area[p.id] === os).sort((a, b) => (b.role === 'sent') - (a.role === 'sent'))[0]; mv = mv.filter(p => p !== keep); }
  if (here.length && here.length < k.N && (mv.length || pushing)) {
    if (mv.length) {
      mv = mv.filter(p => directOrder(p, goTask(nearestRetake(p, s), S.center, `回防集合 ${s}`, 'run'), 'cmd') && moveArea(br, p, s, 3));
      if (!mv.length && !pushing) return null;
      const prev = pushing ? br.push : null;
      br.push = { site: s, ids: [...new Set([...(prev ? prev.ids : []), ...mv.map(p => p.id)])], t0: prev ? prev.t0 : G.time };
      br.rot[s] = G.time; br.rotLevel[s] = 2; (br.accT || (br.accT = {}))[s] = G.time;
    }
    if (locked(br, 'stall', k.N)) return null;
    startStall(br, team, here, s, k);
    return { k: 'stall', say: `别对，拖住！${mv.length ? `${vNames(team, mv)}过来，` : ''}人到了一起打`, why: `${s} 点只有 ${here.length} 人，别对枪，等${mv.length ? ` ${mv.map(p => p.name).join('、')} ` : '人'}到了一起打` };
  }
  if (pushing || k.cls !== 'one' || here.length + mv.length < k.N || here.length + mv.length < 2 || D(k.c, S.center) > 24) return null;
  const H = HOLDS[s], list = [...H.main, ...H.link, ...H.off.main, ...H.off.link, ...H.both.deep, ...H.cross];
  if (locked(br, 'hold', k.N)) return null;
  const r = holdOn([...here, ...mv], k.c, S.center, list, zn, p => canMove(br, p, s, 3), []);
  for (const p of r.moved) moveArea(br, p, s, 3);
  if (!r.n) return null;
  newCmd(br, 'hold', s, k);
  return { k: 'hold', say: r.moved.length ? `都过来架${zn}` : `架住${zn}，别动`, why: `${r.moved.length ? r.moved.map(p => p.name).join('、') + ' 过去' : '原地'}一起架 ${zn}` };
}
// 守方回防：从离他们远的那边进
function cmdRetake(br, team, ps, k, zn) {
  const R = br.retake;
  if (!R || R.phase !== 'gather') return null;
  const left = spikeLeft();
  if (locked(br, 'retake', k.N) || R.side || R.routes?.size >= 2) return null;
  const S = SITES[R.site], rp = S.retake.slice().sort((a, b) => travelDist(b, k.c) - travelDist(a, k.c));
  if (travelDist(rp[0], k.c) < travelDist(rp[1], k.c) + 5) return null;
  // 绕过去还来得及拆才绕
  const mv = ps.filter(p => !canSeeAnyEnemy(p) && D(nearestRetake(p, R.site), rp[0]) > 1 && D(p, G.spike) > 10);
  if (!mv.length || mv.some(p => runT(p, rp[0]) > 10) || Math.max(...ps.map(p => runT(p, rp[0]))) + runT(rp[0], G.spike) + RULES.defuseTime + 3 > left) return null;
  const accepted = mv.filter((p, i) => !defies(p, '我从这边走') && directOrder(p, goTask(rp[0], G.spike, `回防集合 ${R.site}（换边）`, 'run', { mute: i > 0 }), 'cmd'));
  if (!accepted.length) return null;
  R.side = true; newCmd(br, 'retake', R.site, k);
  const n = ZONES[zIdx(rp[0])];
  return { k: 'retake', say: `从${n ? sayZone(zIdx(rp[0])) : '另一边'}进`, why: `${accepted.map(p => p.name).join('、')} 换到离他们远的一边回防` };
}

// ---- 执行："一起架 X" ----
// 他们从 c 往 anchor（包 / 点中心）来，会先露头的地方
function exitPoint(c, anchor) {
  const path = D(c, anchor) > 6 ? findPath(c, anchor) : null;
  let q = P(c.x, c.y), left = 4;
  for (const n of path || []) { const d = D(q, n); if (d >= left) return P(lerp(q.x, n.x, left / d), lerp(q.y, n.y, left / d)); left -= d; q = n; }
  return P(c.x, c.y);
}
function holdOn(who, c, anchor, list, zn, allow, keep) {
  const X = exitPoint(c, anchor), used = keep.map(p => P(p.x, p.y)), moved = [];
  const sees = q => { const d = D(q, X); return d > 4 && d < 20 && losGrid(q.x, q.y, X.x, X.y); };
  const ok = list.filter(sees);
  let n = 0;
  const todo = [];
  for (const p of who) {
    if (canSeeAnyEnemy(p)) { n++; used.push(P(p.x, p.y)); } // 正在打的人已经在架了
    else if (p.speed < 0.5 && p.task && p.task.hold && sees(p)) { n++; used.push(P(p.x, p.y)); p.task.aim = X; }
    else todo.push(p);
  }
  for (const p of todo.sort((a, b) => travelDist(a, X) - travelDist(b, X))) {
    // 和队友错开角度，近一点、掩体好一点优先；路上别从他们脸上过
    const sc = q => travelDist(p, q) + coverScore(q.x | 0, q.y | 0) * -0.6 + (used.some(u => D(u, q) < 2.5) ? 40 : 0) + (used.some(u => Math.abs(adiff(ang(X, u), ang(X, q))) < 0.5) ? 5 : 0);
    const q = ok.filter(q => runT(p, q) <= HOLD_ETA).map(q => ({ q, s: sc(q) })).sort((a, b) => a.s - b.s)[0];
    if (!q || q.s >= 40 || !canIssue(p, 'cmd', q.q) || defies(p, '我先看着这边') || (allow && !allow(p))) continue;
    if (!directOrder(p, goTask(q.q, X, `架 ${zn}`, 'auto', { hold: true, noZx: true, noCover: true, cmd: true, quiet: true, quietR: 8, mute: moved.length > 0 }), 'cmd')) continue;
    used.push(q.q); moved.push(p); n++;
    p.laneT = G.time;
  }
  G.v13.holdN += moved.length;
  return { n, moved };
}
// 每道命令每人只判定一次
function defies(p, text) {
  if (p.id === G.igl[p.team] || rng() >= defyP(p)) return false;
  G.v13.defy++; say(p.team, p, text, 'self'); log(`${p.name} 没听指挥（纪律 ${p.st.disc}）`, 'call', p.team);
  return true;
}

// ---- 执行："别对，拖时间" ----
function startStall(br, team, who, site, k) {
  const c = newCmd(br, 'stall', site, k);
  for (const p of who) {
    p.stall = { id: c.id, at: G.time + (p.id === G.igl[team] ? 0 : procDelay(p)), defy: defies(p, '我能打！') };
    if (!p.stall.defy) {
      G.v13.stallN++;
      if (p.own?.src === 'space') {
        cancelPlay(p);
        issue(p, goTask(p, k.c, '拖住，守硬角', 'walk', { hold: true, noZx: true }), 'cmd');
      }
      if (p.task?.fwdUntil) p.task.fwdUntil = G.t;
    }
  }
}
const stalled = p => { const s = p.stall, c = s && cmdOf(G.brains[p.team], 'stall'); return !!c && c.id === s.id && !s.defy && G.time >= s.at; };
// 没在对枪的人：不过去送、不补枪；站在他们看得到的地方就挪到看不到、又还能看住包或点的位置
function stallTick(br, team, ps) {
  const c = cmdOf(br, 'stall');
  if (!c) return;
  for (const p of ps) {
    if (!stalled(p) || canSeeAnyEnemy(p) || p.planting || p.defusing || p.blastEsc || p.hunting) continue;
    if (p.trade?.act === 'swing') { p.trade.act = 'hold'; p.trade.aimOnly = true; }
    dropChase(p); if (p.jig) endJig(p, G.time);
    if (G.time - (p.stall.mv || -99) < 3) continue;
    const known = contactsFor(p, 3).filter(q => D(q, p) < 25), to = p.task && p.task.kind === 'go' ? p.task.pos : p;
    const seen = q => known.some(e => losGrid(q.x, q.y, e.x, e.y));
    if (!known.length || (!seen(p) && !seen(to))) continue;
    const H = HOLDS[c.site], list = team === G.atk ? br.post || [] : [...H.both.deep, ...H.off.both, ...H.main, ...H.link, ...SITES[c.site].retake];
    const q = list.filter(q => D(q, p) < 12 && !seen(q) && ps.every(o => o === p || reserved(o).every(pos => D(pos, q) > 2))).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
    p.stall.mv = G.time;
    if (q) issue(p, goTask(q, known[0], '别对 · 拖时间', D(p, known[0]) < 10 ? 'walk' : 'run', { hold: true, noZx: true, noCover: true, cmd: true }), 'cmd');
  }
}
// 命令解除：拆包 / 下包了、人够了、到时间
function endCmd(br, team, ps) {
  const c = br.cmd;
  if (!c) return;
  const N = alive(1 - team).length;
  if (G.time >= c.until || !N) { closeCommand(br); return; }
  if (c.k !== 'stall') return;
  if (team === G.atk) { if (tapReport(team) || (ps.length > N && ps.length > 1 && spikeLeft() > 20)) closeCommand(br); }
  else if (G.spike.state === 'planted') closeCommand(br);
  else {
    const here = ps.filter(p => D(p, SITES[c.site].center) < 14).length;
    if (here >= N && here >= 2 && G.time - c.t > 1.5 && timeLeft() > 12) freeStall(br, team);
  }
}
function freeStall(br, team) {
  if (!cmdOf(br, 'stall')) return false;
  const N = alive(1 - team).length;
  if (alive(team).length < N) { closeCommand(br); return false; } // 人还是不够，只是不能再等了
  const fewer = N < br.cmd.N;
  closeCommand(br); G.v13.cmd.free++;
  voiceCall(team, fewer ? '人比他们多了，一起上！' : '人到了，一起打！', 'order');
  log(`指挥 ${byId(G.igl[team]).name}：${fewer ? '对面倒了人' : '人到了'}，不拖了，一起打`, 'call', team);
  return true;
}
