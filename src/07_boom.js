// ===================== v16.4 爆弹：决定打哪个点以后，用哪种方式进 =====================
// 有哪几种写在地图理解里（KNOW[..].booms，只有数据），这里是通用的：挑哪种、谁走哪路、烟火闪和人怎么对上时间。
// 不管前面怎么控图。没写 booms 的地图、道具或人数凑不齐的时候，照旧用原来的开打方式。
// 一种爆弹：n 名字，site 打哪个点，goal 拿前点还是整个点，min 至少几个人，sm / mo / fl 烟火闪的落点，
//   alt 集合时倒了人、清不动整个点时改用哪种，fast 快攻用，mid 要穿过中路，slots 每个人的位置，按重要性排，人少就从后面砍：
//   e 从哪边进（main / link），g 在哪集合，at 从哪一步开始会被看到，to 冲到哪里，c 背包的人，role 最好谁来，up 踩上矮墙
const boomsOf = site => ((KNOW[MAP.know || MAP_ID] || {}).booms || []).filter(b => b.site === site);
const boomOf = br => br.boom && br.boom.r === G.round && br.boom.site === br.site ? boomsOf(br.site).find(b => b.k === br.boom.k) || null : null;
const boomStage = (br, id) => { const b = boomOf(br), i = b ? br.boom.m[id] : undefined; return i === undefined ? null : P(...b.slots[i].g); };
const hidPos = id => { const t = byId(id).task; return t && t.hid === 2 ? t.pos : null; }; // v16.6 躲开枪线后等的地方
const utilSum = (ps, k) => ps.reduce((n, p) => n + (p.util[k] || 0), 0);

// 谁站哪个位置：总路程最短，再照顾角色；背包的人只站标了 c 的位置
function boomSeats(b, ps) {
  const L = b.slots.slice(0, ps.length), car = ps.some(isCarrier), cost = ps.map(p => L.map(s => isCarrier(p) ? (s.c ? 0 : 200) + travelDist(p, P(...s.g)) : (s.c && car ? 200 : 0) + travelDist(p, P(...s.g)) - (s.role === p.role ? 6 : 0) + (isHurt(p) && s.role === 'entry' ? 6 : 0)));
  let best = null; const used = L.map(() => false), cur = [];
  const rec = (i, sum) => { if (best && sum >= best.sum) return; if (i === ps.length) { best = { sum, a: cur.slice() }; return; } for (let j = 0; j < L.length; j++) if (!used[j]) { used[j] = true; cur[i] = j; rec(i + 1, sum + cost[i][j]); used[j] = false; } };
  if (ps.length <= b.slots.length) rec(0, 0);
  return best && { m: Object.fromEntries(ps.map((p, i) => [p.id, best.a[i]])), far: Math.max(...ps.map((p, i) => travelDist(p, P(...L[best.a[i]].g)))) };
}
// 现在每种爆弹有多合适（0 = 用不了），和写进解说的理由
function boomFit(br, team, b, ps, rush) {
  const n = ps.length, nA = alive(team).length, nD = alive(1 - team).length, sm = utilSum(ps, 'smoke'), M = G.mem[team].boom || {}, why = [];
  if (n < b.min || sm < Math.min(2, b.sm.length)) return null;
  const st = boomSeats(b, ps); if (!st) return null;
  let w = 1;
  if (rush) { if (!b.fast) return null; why.push('要快'); }
  else if (b.fast) { const empty = G.t > 12 && callThreat(team, b.site).v === 0; w *= empty ? 1.5 : 0.5; if (empty) why.push(`${b.site}那边没听到人，趁快`); }
  if (b.goal === 'full') { w *= nA > nD ? 2.5 : nA < nD ? 0.15 : 1; if (nA > nD) why.push('人多，整个点都拿下来'); }
  else if (nA < nD) why.push('人少，只拿前点');
  if (b.mid) { const clr = br.midClrR === G.round; if (!clr && sm < b.sm.length + 1) return null; w *= clr ? 3 : 0.8; if (clr) why.push('他们中路的人倒了'); }
  if (b.mo.length && !utilSum(ps, 'molly')) w *= 0.4;
  if (b.fl.length && utilSum(ps, 'flash') < b.fl.length) w *= 0.5;
  if (sm < b.sm.length) w *= 0.6;
  if (!b.mo.length && sm <= 2) { w *= 1.6; why.push('道具不多，省着用'); }
  if (timeLeft() < st.far / RULES.runSpeed + RULES.plantTime + 18) w *= 0.2;
  if (M[b.k]) { w *= M[b.k].lost ? 0.45 : 1; if (M[b.k].r === G.round - 1) w *= 0.6; } // 上次用它没打下来、上一回合刚用过：换一种
  return { b, w: w / (1 + st.far / 25), st, why };
}
// 定下打哪个点：挑一种爆弹，按它的位置集合
function boomSet(br, team, ps, mode, extra) {
  br.boom = null;
  const L = boomsOf(br.site); if (!L.length) return;
  const go = ps.filter(p => p.id !== br.midP && p.id !== br.lurker), rush = br.plan === 'rush' && !br.didReset, F = L.map(b => boomFit(br, team, b, go, rush)).filter(Boolean);
  if (!F.length) { G.v164.none++; return; }
  const f = wpick(F.map(v => ({ v, w: v.w }))), b = f.b;
  br.boom = { k: b.k, r: G.round, site: b.site, m: f.st.m };
  const by = e => go.filter(p => b.slots[f.st.m[p.id]].e === e).map(p => p.id);
  br.groups = { main: by('main'), link: by('link') };
  const E = SITES[b.site].entries;
  go.forEach((p, i) => { const s = b.slots[f.st.m[p.id]]; setTask(p, rallyFor(p, P(...s.g), i, P(...s.at), `集合 ${E[s.e].name}（${b.n}）`, mode, extra)); });
  voiceCall(team, `打${b.site}用${b.n}`);
  log(`指挥 ${byId(G.igl[team]).name}：打 ${b.site} 用“${b.n}”${f.why.length ? `（${f.why.join('；')}）` : ''}：${b.say}`, 'call', team);
}

// 开打：所有人按同一个露头时刻倒推，烟在露头前落地，火和闪紧跟着
function boomExec(br, team, ps) {
  let b = boomOf(br); if (!b) return null;
  const S = SITES[b.site], now = G.time, rush = br.plan === 'rush' && !br.didReset, V = G.v164;
  const go = ps.filter(p => br.boom.m[p.id] !== undefined); // 集合时倒了人：剩下的人照原来的位置打
  if (go.length < Math.min(3, b.min) || !utilSum(ps, 'smoke')) { V.drop++; br.boom = null; return null; }
  if (b.alt && (go.length < b.min || alive(team).length < alive(1 - team).length)) {
    const o = boomsOf(b.site).find(q => q.k === b.alt), st = go.length >= o.min && boomSeats(o, go);
    if (st) { log(`指挥 ${byId(G.igl[team]).name}：只剩 ${alive(team).length}v${alive(1 - team).length}，清不动整个点 → 从“${b.n}”改成“${o.n}”`, 'call', team); b = o; br.boom = { ...br.boom, k: o.k, m: st.m }; V.alt++; }
  }
  const seat = p => b.slots[br.boom.m[p.id]], eta = p => travelDist(p, P(...seat(p).at)) / RULES.runSpeed;
  const left = new Map(ps.map(p => [p.id, { ...p.util }])), fly = (p, at) => 0.25 + D(p, at) / 16, th = [], cnt = {};
  const give = (type, at, r, pref) => {
    const p = ps.filter(q => left.get(q.id)[type] > 0 && D(q, at) < r).sort((x, y) => (cnt[x.id + type] || 0) - (cnt[y.id + type] || 0) || pref(y) - pref(x) || D(x, at) - D(y, at))[0];
    if (!p) return null;
    left.get(p.id)[type]--; cnt[p.id + type] = (cnt[p.id + type] || 0) + 1; const o = { p, type, at, d: fly(p, at) }; th.push(o); return o;
  };
  // 要穿过中路：先挡住中路矮墙，走中路的人等烟落地再动
  let hold = now;
  if (b.mid && midHot(team) && utilSum(ps, 'smoke') > b.sm.length) {
    const at = midEyeC.at, o = give('smoke', P(at.x, at.y), 33, q => q.role === 'ctrl');
    if (o) { th.pop(); br.mcR = G.round; reqUtil(o.p, 'smoke', o.at, now); hold = now + o.d + 0.3; G.v163.scr++; }
  }
  for (const q of b.sm) give('smoke', P(...q), 33, p => p.role === 'ctrl');
  const near = !b.mo.length && contactsFor(byId(G.igl[team]).alive ? byId(G.igl[team]) : ps[0], 5).filter(q => inFrontOf(q, b.site)).sort((x, y) => y.t - x.t)[0];
  for (const q of near ? [[near.x, near.y]] : b.mo) give('molly', P(...q), 34, () => 0);
  if (b.fl.length) for (const q of b.fl) give('flash', P(...q), 30, p => p.role !== 'entry');
  else for (const e of ['main', 'link']) if (go.some(p => seat(p).e === e)) give('flash', S.entries[e].flash, 26, p => (br.groups[e].includes(p.id) ? 2 : 0) + (p.role !== 'entry'));
  const ini = roleP(ps, 'init'); if (ini && !rush) reqUtil(ini, 'recon', S.recon, now + 0.1);
  // 每一路：突破手先露头，其他人紧跟，背包的人最后
  const L = [];
  for (const e of [...new Set(go.map(p => seat(p).lane))]) {
    let off = 0;
    go.filter(p => seat(p).lane === e).sort((x, y) => isCarrier(x) - isCarrier(y) || isHurt(x) - isHurt(y) || (y.role === 'entry') - (x.role === 'entry') || br.boom.m[x.id] - br.boom.m[y.id])
      .forEach((p, i) => { if (i === 1) off += rr(0.2, 0.3); else if (i) off += rr(0.4, 0.6); L.push({ p, i, off, eta: eta(p) + (e === 'mid' ? hold - now : 0) }); });
  }
  const T = Math.max(now + (rush ? 0.9 : 1.4), now + Math.min(12, Math.max(...L.map(q => q.eta - q.off))), ...th.filter(o => o.type === 'smoke').map((o, i) => now + o.d + 0.5 + i * 0.2));
  let iS = 0, iF = 0;
  for (const o of th) {
    const t = o.type === 'smoke' ? T - 0.5 - 0.2 * iS++ : o.type === 'molly' ? T - 0.2 : T - 0.3 + 1.1 * iF++;
    reqUtil(o.p, o.type, o.at, Math.max(now, t - o.d)); const u = o.p.utilReq[o.p.utilReq.length - 1]; if (u && u.type === o.type && o.type !== 'flash') u.seal = true;
  }
  br.seal = { site: b.site, r: G.round, at: th.filter(o => o.type === 'smoke').map(o => ({ x: o.at.x, y: o.at.y, t: T - 0.5 })) };
  const order = L.sort((x, y) => x.off - y.off).map(q => ({ id: q.p.id, at: Math.max(now, T + q.off - q.eta), spot: P(...seat(q.p).to), pair: q.i === 1, first: q.i === 0, up: !!seat(q.p).up }));
  for (const p of ps) if (!go.includes(p) && p.id !== br.midP && p.id !== br.lurker) order.push({ id: p.id, at: T + 0.8, spot: P(...b.slots[0].to) }); // 半路来的人跟着第一路
  // 拿前点还是整个点由爆弹定；人变少了、时间不够就只拿前点
  const why = setGoal(br, team, ps); if (b.goal === 'front' || !(alive(team).length < alive(1 - team).length || /只剩/.test(why))) br.goal = b.goal;
  const say = { smoke: '烟', molly: '火', flash: '闪' }, use = Object.entries(say).map(([k, n]) => { const c = th.filter(o => o.type === k).length; return c ? `${c}${n}` : ''; }).filter(Boolean).join('');
  const o = V.n[b.k] = V.n[b.k] || [0, 0, 0]; o[0]++; br.boomR = G.round; br.boomK = b.k;
  voiceCall(team, br.lateCall === G.time ? `没时间了，直接进${b.site}` : `${b.n}，走！`);
  log(`进攻方开打 ${b.site} 点：${b.n}（${go.length} 人，${use || '没有道具'}），约 ${Math.max(0, T - now).toFixed(0)} 秒后同时露头，${br.goal === 'full' ? '清完整个点再下包' : '拿下前点就下包'}`, 'call', team);
  return { order, goAt: now + (rush ? 0.9 : 1.4), nA: alive(team).length, nD: alive(1 - team).length, boom: b.k };
}
// 冲进去的任务：标了 up 的人去踩矮墙
function boomUp(p, e, site) {
  const pc = PERCHES.slice().sort((a, b) => D(a, e.spot) - D(b, e.spot))[0];
  if (!pc || D(pc, e.spot) > 1.6 || isCarrier(p)) return false;
  const at = SITES[site].retake.find(q => pc.see[(q.y | 0) * MW + (q.x | 0)]) || SITES[site].center;
  setTask(p, goTask(pc.foot, at, `抢${pcName(pc)}矮墙`, 'run', { perch: pc, aim0: P(at.x, at.y), noCover: true, hold: true, entry: p.role === 'entry', bmUp: true }));
  return true;
}
// 回合结束：记下这种爆弹打没打下来，下次挑的时候用
function boomEnd(win) {
  const br = G.brains[G.atk]; if (br.boomR !== G.round) return;
  const o = G.v164.n[br.boomK], M = G.mem[G.atk].boom = G.mem[G.atk].boom || {};
  if (G.planted) o[1]++; if (win === G.atk) o[2]++;
  M[br.boomK] = { r: G.round, lost: win !== G.atk };
}
