// ======================= v15.0 下包位置和下包后的打法 =======================
// 拆包的人能蹲的位置：包周围一步以内
const DEF_RING = new Map();
function defRing(q) {
  const k = `${MAP_ID}${q.x.toFixed(1)},${q.y.toFixed(1)}`;
  let o = DEF_RING.get(k);
  if (!o) {
    o = [];
    for (let i = 0; i < 12; i++) { const u = P(q.x + Math.cos(i * Math.PI / 6) * 0.9, q.y + Math.sin(i * Math.PI / 6) * 0.9); if (walkP(u.x, u.y) && losGrid(u.x, u.y, q.x, q.y)) o.push(u); }
    DEF_RING.set(k, o);
  }
  return o;
}
const ringSeen = (a, L) => L.reduce((n, u) => n + losGrid(a.x, a.y, u.x, u.y), 0);

// ---- 打断拆包 ----
// 听到有人在拆，但自己这里看不到包的另一侧：去最近的、能看到那一侧的位置，不直接跑到包上
function stopSpot(p, used) {
  const sp = G.spike, L = defRing(sp), hid = L.filter(u => !losGrid(p.x, p.y, u.x, u.y));
  if (!hid.length) return null;
  const C = tilesNear(sp, 12).map(i => WALK[i]).filter(w => D(w, sp) > 2.5 && D(w, p) < 14 && ringSeen(w, hid) >= hid.length * 0.7).sort((a, b) => D(a, p) - D(b, p)).slice(0, 14);
  let best = null;
  for (const w of C) {
    const sc = travelDist(p, w) + (used.some(u => D(u, w) < 2 || Math.abs(adiff(ang(sp, u), ang(sp, w))) < 0.6) ? 5 : 0) - Math.min(coverScore(w.x | 0, w.y | 0), 2) * 0.5;
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  return best;
}
// 统计：下完包半秒时有几个人已经站在守包位上
function postStat(br, ps) {
  if (br.ppStatR === G.round || G.time - G.spike.plantT < 0.5) return;
  br.ppStatR = G.round;
  G.v15.atN += ps.length; G.v15.atY += ps.filter(p => p.task && p.task.hold && D(p, p.task.pos) < 1.2).length;
}
// v17.1 攻方怎么知道有人在拆：自己听到（32 格内）或看到；队友报的要等自己处理完。没人听到就不知道
const DEFUSE_R = 32;
function defuseEar() {
  const sp = G.spike, d = sp.defuser != null ? byId(sp.defuser) : null;
  if (!d || !d.defusing) return;
  for (const e of alive(G.atk)) if (!(e.dfH && e.dfH.r === G.round && e.dfH.k === sp.dfK) && (D(e, d) < DEFUSE_R * earOf(e).far || (e.spot[d.id] && e.spot[d.id].vis))) e.dfH = { r: G.round, k: sp.dfK, t: G.time };
}
// p 知道有人在拆的话，返回队里最早从什么时候听到的；不知道返回 null
function dfKnow(p) {
  const sp = G.spike;
  if (sp.defuser == null) return null;
  let t0 = null;
  for (const q of alive(G.atk)) { const h = q.dfH; if (h && h.r === G.round && h.k === sp.dfK && (q === p || G.time - h.t >= procDelay(p)) && (t0 === null || h.t < t0)) t0 = h.t; }
  return t0;
}
// 拆到几成是按听到的时间估的：半路才听到会估少
const dfEst = t0 => Math.min(RULES.defuseTime, (G.spike.dfHalf ? RULES.defuseHalf : 0) + G.time - t0);
// 停手的那一刻：听着的人知道他有没有拆过半
function defuseHalfHeard() {
  const L = alive(G.atk).filter(q => q.dfH && q.dfH.r === G.round && q.dfH.k === G.spike.dfK).map(q => q.dfH.t);
  if (G.spike.defuser != null && L.length && dfEst(Math.min(...L)) >= RULES.defuseHalf) G.spike.dfHalf = true;
}
// v15.7 听到烟里在拆、中间没有墙：对着包的位置打。只瞄包，不知道拆包的人蹲在哪一侧
const SPAM_D = 16, SPAM_HIT = 0.35;
function spamLine(p) {
  const sp = G.spike, d = D(p, sp), w = WEAPONS[p.weapon];
  return d < SPAM_D && d > 1.5 && !p.dry && p.mag + p.ammo >= w.mag * 0.3 && G.time >= p.blindUntil && losGrid(p.x, p.y, sp.x, sp.y) && smokeBlocks(p.x, p.y, sp.x, sp.y)
    && !alive(p.team).some(q => q !== p && segDist(q.x, q.y, p.x, p.y, sp.x, sp.y) < 0.8);
}
// 返回这一拍负责打烟的人（最多两个）；一个人时拆过半就不打了，直接过去
function spamTick(br, ps, list, prog) {
  const sp = G.spike, left = RULES.defuseTime - prog, k = sp.defuser + ':' + G.round;
  if (ps.length === 1 && prog >= RULES.defuseHalf && runT(ps[0], sp) < left - 0.3) return [];
  const L = list.filter(spamLine).sort((a, b) => (b.task && b.task.stop === 'spam') - (a.task && a.task.stop === 'spam') || D(a, sp) - D(b, sp)).slice(0, 2);
  for (const p of L) {
    if (!(p.task && p.task.stop === 'spam')) setTask(p, goTask(P(p.x, p.y), sp, '对着烟里的包打', 'walk', { stop: 'spam', hold: true, noCover: true }));
    if (G.time < (p.bfNext || 0) || p.reloadUntil || p.mag <= 0) continue;
    p.bf = { c: P(sp.x, sp.y), id: sp.defuser, until: G.time + 0.8, bomb: true };
    p.bfNext = G.time + 1.2; G.v15.spB++;
    if (p.spamK === k) continue;
    p.spamK = k; G.v15.spN++;
    sayOnce(p.team, p, '烟里在拆，我对着包打', 'spike', 'spam', 8);
    log(`${p.name} 听到烟里在拆包，中间没有墙 → 对着包的位置打`, 'call', p.team);
  }
  return L;
}
// 拆包的人在烟里挨了打（src = 枪声的方向）：血不多、时间够重来就先挪开；不然硬拆
function defuseHurt(p, src) {
  const g = G.spike.defProg, half = RULES.defuseHalf, left = spikeLeft(), again = RULES.defuseTime - (g >= half ? half : 0) + 4.5;
  const why = defuseCommit(p) ? '马上就拆好了' : left <= again ? '停了就没时间重来' : g > half - 1 && g < half && p.hp > 35 ? '再一下就过半了' : p.hp >= 70 ? '血还够' : '';
  if (why) { if (p.dfHurtK !== G.round) { p.dfHurtK = G.round; log(`${p.name} 拆包时烟里挨打，${why} → 接着拆`, 'call', p.team); } return; }
  const q = dropHide(p, [src], p, [], 5);
  stopDefuse(p); G.v15.spStop++;
  p.dfDodge = { q: q || P(p.x, p.y), until: G.time + 1.8 };
  sayOnce(p.team, p, '他们在打烟，我先挪一下', 'spike', 'dfhurt', 8);
  log(`${p.name} 拆包时烟里挨打，只剩 ${Math.round(p.hp)} 血、时间还够 → 先挪开，等枪声停了再拆`, 'call', p.team);
}
// 刚碰一下包就停手的（骗人）不追出去；拆到一半以前最多两个人动，其他人继续看着路口
function stopDefuseTick(br, ps, prog) {
  const sp = G.spike, half = prog >= RULES.defuseHalf;
  const on = ps.filter(p => p.task && p.task.stop), used = on.map(p => p.task.pos);
  const list = ps.filter(p => !p.blastEsc && !canSeeAnyEnemy(p) && dfKnow(p) != null && G.time - dfKnow(p) > 0.6).sort((a, b) => D(a, sp) - D(b, sp));
  const sm = spamTick(br, ps, list, prog);
  let n = on.length;
  for (const p of list) {
    if (sm.includes(p)) continue;
    if (p.task && p.task.stop && p.task.stop !== 'spam') {
      // 到了位置还是没看到人：直接过去
      if (p.task.stop === 'spot' && D(p, p.task.pos) < 0.6) { if (!p.stopT) p.stopT = G.time; if (G.time - p.stopT > 0.5) setTask(p, goTask(sp, sp, '打断拆包', 'run', { stop: 'bomb', noCover: true })); }
      continue;
    }
    if (!half && n >= 2) continue;
    const see = losGrid(p.x, p.y, sp.x, sp.y), q = stopSpot(p, used);
    if (!q && see && !half) { if (p.task) p.task.aim = P(sp.x, sp.y); continue; } // 包周围都看得到：把枪转过去就行
    const left = RULES.defuseTime - prog, ok = q && runT(p, q) < left - 0.5;
    p.stopT = 0; n++;
    setTask(p, goTask(ok ? q : sp, sp, '打断拆包', 'run', { stop: ok ? 'spot' : 'bomb', noCover: true }));
    if (ok) used.push(q);
    G.v15.stop++;
    if (br.ppStopK !== sp.defuser + ':' + G.round) {
      br.ppStopK = sp.defuser + ':' + G.round;
      const w = half ? '拆包过半，必须拉出去打断' : see ? '看得到包，看不到拆包的人' : '听到拆包，这里看不到包';
      sayOnce(p.team, p, '在拆包，我去打断', 'spike', 'stopdef', 8);
      log(`${p.name} ${w} → ${ok ? `换个角度（${zoneName(q.x, q.y)}）打断` : '直接过去打断'}`, 'call', p.team);
    }
  }
}
// 对方停手了：去打断的人就地架住能看到包的位置，不继续往包上跑
function stopDone(p) {
  const t = p.task; p.stopT = 0;
  if (losGrid(p.x, p.y, G.spike.x, G.spike.y)) setTask(p, goTask(p, G.spike, '守包', 'walk', { hold: true, noCover: true }));
  else delete t.stop;
}

// ---- 下在哪、怎么守 ----
// 点外能架到包的位置：从攻方进来的方向看得到包，走回去比回防的人近
const OUT_POST = new Map();
function outPost(spot, site) {
  const k = `${MAP_ID}${site}${spot.x.toFixed(1)},${spot.y.toFixed(1)}`;
  let o = OUT_POST.get(k);
  if (o) return o;
  const S = SITES[site]; o = [];
  for (const j of tilesFrom(spot.x, spot.y)) {
    const w = WALK[j], d = D(w, spot);
    if (d < 5 || d > 24 || inRect(w, S.rect) || crowdScore(w.x | 0, w.y | 0) > 5) continue;
    const dc = Math.min(travelDist(w, S.entries.main.choke), travelDist(w, S.entries.link.choke));
    if (dc > 14 || S.retake.some(q => travelDist(w, q) <= dc)) continue;
    o.push({ x: w.x, y: w.y, d, cs: coverScore(w.x | 0, w.y | 0), sees: S.retake.map((rp, i) => D(w, rp) < 24 && losGrid(w.x, w.y, rp.x, rp.y) ? i : -1).filter(i => i >= 0), dr: S.retake.map(q => D(w, q)) });
  }
  OUT_POST.set(k, o);
  return o;
}
// 点附近的守包位：要看得到包周围至少一半的位置，不然拆包的人蹲在箱子后面就看不到
function inPost(spot, site) {
  const R = defRing(spot), C = ppCands(spot, site), L = C.filter(q => ringSeen(q, R) >= R.length / 2);
  return L.length >= 12 ? L : C;
}
// 守包位：点里，或者某一侧的点外
const sideOf = (w, site) => travelDist(w, SITES[site].entries.main.choke) <= travelDist(w, SITES[site].entries.link.choke) ? 'main' : 'link';
const postCands = (spot, site, style) => style === 'in' ? inPost(spot, site) : outPost(spot, site).filter(q => sideOf(q, site) === style);
// 队友走到守包位平均要几秒
function postEta(ps, C) {
  if (!C.length || !ps.length) return 9;
  return ps.reduce((a, p) => a + Math.min(...C.slice().sort((x, y) => D(x, p) - D(y, p)).slice(0, 4).map(q => runT(p, q))), 0) / ps.length;
}
// 退到点外架包，返回守哪一侧（main / link），空 = 守点内。条件：人数持平、包没被箱子挡住、那一侧的路在自己手里、出去不比留在点里慢多少、退路没被敌人看着
function outWhy(team, q, site, mates, nA, nD) {
  if (nA !== nD || !mates.length || !q || plantHide(q, site) > 0.18) return '';
  const foes = contactsOf(team, 5), S = SITES[site], inE = postEta(mates, inPost(q, site));
  let best = '', bt = 1e9;
  for (const e of ['main', 'link']) {
    if (!ownsPath(team, S.entries[e].choke, S.entries[e].staging, 0.3) || foes.some(f => losGrid(f.x, f.y, S.entries[e].choke.x, S.entries[e].choke.y))) continue;
    const O = postCands(q, site, e), t = O.length < 10 ? 99 : postEta(mates, O);
    if (t <= inE + 1.5 && t < bt) { bt = t; best = e; }
  }
  return best;
}
// 为什么下在这里，写进解说
function plantWhy(br, team, c, o) {
  const S = SITES[br.site], hid = [];
  if (br.goal === 'front' && o.q.back <= BACK_OK) hid.push('后点');
  for (const e of ['main', 'link']) if (e !== o.side && !owns(team, br.site + e) && !o.q.vis.some(i => TILE_CZ[i] >= 0 && CZ[TILE_CZ[i]].k === br.site + e)) hid.push(S.entries[e].name);
  if (!o.q.sees) hid.push('回防口');
  const ex = o.clean ? [] : expZones(team, o.q, o.side), sd = o.side !== 'in' && o.q.vis.some(i => TILE_CZ[i] >= 0 && CZ[TILE_CZ[i]].k === br.site + o.side);
  return `${br.goal === 'front' ? '后点没拿，' : ''}下在${placeName(o.q)}${sd ? `，${S.entries[o.side].name}看得到` : ''}${hid.length ? `，${hid.join('、')}看不到` : ''}${ex.length ? `（${ex.slice(0, 2).join('、')}还看得到，没有更好的位置）` : ''}，${o.side === 'in' ? '下完守在点里' : `下完退到${S.entries[o.side].name}架包`}`;
}

// ---- 守包方案：谁站哪 ----
// spot 是包的位置（还没下的时候就是准备下的位置）；ps 是要安排的人；keep 是已经站好、不用再动的人
function planPost(team, spot, site, ps, nA, nD, keep = [], style = 'in') {
  const S = SITES[site], mode = ppMode(team, site, nA, nD), cands = postCands(spot, site, style), items = [];
  const used = keep.map(k => k.q), seen = new Set(keep.flatMap(k => k.ris || []));
  const free = q => used.every(u => D(u, q) > 3);
  const add = (p, q, label, md = 'auto', extra = {}) => {
    // v12：守包也分预瞄位/非预瞄位；一个人守包是最后一道防线，更愿意赌非预瞄位
    const off = offPP(q, site);
    used.push(q);
    items.push({ p, q, label, md, extra: { hold: true, hk: off ? 'off' : 'pre', noCover: off, ris: q.sees, ...extra }, text: (off ? '非预瞄位 · ' : '') + label, aim: extra.aim || spot });
  };
  const wantOff = p => rng() < offChance(p, site, 'both', mode === 'solo');
  // 同样好的位置里挑走得快的：站得太晚，回防的人已经到了
  const near = (p, list, sc) => list.slice(0, 14).map(q => ({ q, s: sc(q) + runT(p, q) * 0.6 })).sort((a, b) => a.s - b.s).map(o => o.q);
  const choose = (p, list, sc) => {
    const L = wantOff(p) ? list.filter(q => offPP(q, site)) : [];
    return near(p, L.length ? L : list, sc)[0];
  };
  let rest = [...ps];
  if (mode === 'cut') {
    // 人数劣势：一人推到回防必经、又能看包的位置截人。贴掩体、离包不太远（队友能补到），不深推
    const ri = cutSide(team, site), rp = S.retake[ri];
    const q = rest.length > 1 && !seen.has('cut') && cands.filter(q => q.sees.includes(ri) && q.dr[ri] < D(spot, rp) - 2 && q.d > 6 && q.d < 13 && q.cs >= 1)
      .sort((a, b) => (Math.min(b.cs, 3) - Math.min(a.cs, 3)) * 0.8 + (a.dr[ri] - b.dr[ri]) * 0.12).find(free);
    const p = q && rest.filter(x => x.role !== 'sent').sort((a, b) => travelDist(a, q) - travelDist(b, q))[0];
    if (p) { rest = rest.filter(x => x !== p); add(p, q, `截回防 ${zoneName(rp.x, rp.y)}`, 'walk', { aim: rp, quiet: true, quietR: 99, ris: [...q.sees, 'cut'] }); items[items.length - 1].cut = true; }
  }
  if (mode === 'spread' || mode === 'cut') {
    // 每个回防入口至少一人看，尽量不同角度
    for (const ri of [0, 1]) {
      if (!rest.length) break;
      if (seen.has(ri)) continue;
      const rp = S.retake[ri], sc = q => q.sees.length * 1.5 - q.cs * 0.5 + Math.abs(q.d - 9) * 0.2;
      const c0 = cands.filter(q => q.sees.includes(ri) && free(q)).sort((a, b) => sc(a) - sc(b));
      if (!c0[0]) continue;
      const p = rest.slice().sort((a, b) => travelDist(a, c0[0]) - travelDist(b, c0[0]))[0]; rest = rest.filter(x => x !== p);
      add(p, choose(p, c0, sc), `守包 看${zoneName(rp.x, rp.y)}`, 'auto', { aim: rp });
    }
  }
  // 有暗道的点：还有人就去卡住暗道
  if (rest.length && mode === 'spread' && style === 'in' && !seen.has('tun')) {
    const t = tunPost(site, cands, free), p = t && rest.slice().sort((a, b) => travelDist(a, t.q) - travelDist(b, t.q))[0];
    if (p && runT(p, t.q) < 7) { rest = rest.filter(x => x !== p); add(p, t.q, t.label, t.in ? 'walk' : 'auto', { aim: t.aim, ris: [...t.q.sees, 'tun'], noCover: true, ...(t.in ? { quiet: true, quietR: 99 } : {}) }); G.vtun.post[0]++; }
  }
  // 剩下的人：远一点、掩体好、能看包（拖时间）
  for (const p of rest) {
    const sc = q => -q.cs - q.d * 0.15 - q.sees.length * 0.8;
    const q = choose(p, cands.filter(free).sort((a, b) => sc(a) - sc(b)), sc);
    if (!q) { items.push({ p, q: spot, text: '守包', label: '守包', md: 'auto', extra: {}, aim: spot }); continue; }
    // 准星架在回防会来的入口上，而不是对着包（回防的人是从入口拉出来的）
    const ri = q.sees.length ? q.sees.slice().sort((a, b) => q.dr[a] - q.dr[b])[0] : null;
    const r2 = ri != null ? q.sees.find(i => i !== ri) : undefined;
    add(p, q, mode === 'solo' ? '独守包 拖时间' : '守包', 'auto', ri == null ? {} : r2 == null ? { aim: S.retake[ri] } : { aim: S.retake[ri], watch: [S.retake[ri], S.retake[r2]], per: rr(3, 5) });
  }
  return { spot: P(spot.x, spot.y), site, mode, cands, items };
}
const takePost = (o, extra) => { setTask(o.p, goTask(o.q, o.aim, o.text, o.md, { ...o.extra, ...extra })); o.p.ppRole = o.label; };

// 包下好了（或者人数变了）：安排守包。下包前已经站好的人不动
function setupPostPlant(br, team, why = '') {
  const ps = alive(team).filter(p => !p.planting), nA = alive(team).length, nD = alive(1 - team).length, site = G.spike.site;
  const pre = !why && br.pre && D(br.pre.spot, G.spike) < 1.5 ? ps.filter(p => p.task && p.task.pre) : [];
  // 人数变了：原来退到点外的，不再持平就回点里守
  if (!pre.length) br.ppStyle = outWhy(team, plantAt(site, G.spike), site, ps, nA, nD) || 'in';
  const pl = planPost(team, G.spike, site, ps.filter(p => !pre.includes(p)), nA, nD, pre.map(p => ({ q: p.task.pos, ris: p.task.ris })), br.ppStyle);
  if (!why) G.v15[br.ppStyle !== 'in' ? 'styOut' : 'styIn']++;
  if (!why) { G.rinfo.ppMode = pl.mode; br.ppLogged = false; br.ppMolly = false; br.ppRetLog = false; }
  br.ppMode = pl.mode; br.ppN = [nA, nD]; br.ppT = G.time; br.pre = null;
  for (const p of pre) p.task.pre = false;
  for (const o of pl.items) {
    takePost(o);
    if (o.cut) log(`${why}人数劣势（${nA}v${nD}），${o.p.name} 推到 ${zoneName(o.q.x, o.q.y)} 截回防`, 'call', team);
  }
  if (pl.mode === 'spread' && !br.ppLogged) log(nA < nD ? `${why}下包后人数劣势（${nA}v${nD}），不知道回防从哪来，一起守包不分散` : `${why}下包后人数${nA > nD ? '优势' : '持平'}（${nA}v${nD}），${br.ppStyle !== 'in' ? `退到${SITES[site].entries[br.ppStyle].name}架住包` : '在包点铺开枪线看住回防入口'}`, 'call', team);
  if (pl.mode === 'solo') log(`${why}只剩 ${ps[0] ? ps[0].name : ''} 守包（1v${nD}），找远处掩体拖时间`, 'call', team);
  br.ppLogged = true;
  br.post = pl.cands;
  G.clearPts[team] = SITES[site].retake.map(r => P(r.x, r.y)).concat(CLEAR_PTS[site].slice(0, 4));
}

// ---- 下包前先站好 ----
// 背包的人去下包的时候，其他人就去守包位，不等下完才走。始终留一个人看着下包的人，直到有别人站好、或者开始下了
function preTick(br, team, ps, c) {
  const on = c && c.alive && c.task && c.task.kind === 'plant';
  if (!on) {
    if (br.pre) { br.pre = null; br.cov = null; for (const p of ps) if (p.task && p.task.pre) { p.task.pre = p.task.cv = false; p.task.clr = 'back'; } } // 又要清点了：叫回来
    return;
  }
  if (ps.length < 2) return;
  const spot = c.planting ? P(c.x, c.y) : c.task.pos;
  if (!c.planting && contactsOf(team, 2).some(f => !f.anon && inGoal(br.site, 'full', f))) return; // 点里还在打
  if (!br.pre || D(br.pre.spot, spot) > 1.5) {
    // v15.5 先派人架住会来人的方向（不要后点时后点排第一），剩下的人去守包位
    const cv = planCover(br, team, c, ps, spot), W = cv.items.map(o => o.p);
    const L = ps.filter(p => p !== c && !W.includes(p));
    br.pre = planPost(team, spot, br.site, L, ps.length, alive(1 - team).length, cv.items.map(o => ({ q: o.q, ris: [] })), br.ppStyle);
    br.pre.log = false; br.pre.W = W;
    br.cov = { W: cv.items.map(o => ({ id: o.p.id, ex: o.ex })), n: cv.dirs.length, dirs: cv.dirs, rt: G.time };
    for (const o of cv.items) coverTask(o);
    br.pre.cvT = cv.items.map(o => `${o.p.name} 架${comeName(o.ex)}`).join('，');
  }
  coverFill(br, team, c, ps, spot);
  const set = p => p.task && p.task.pre && D(p, p.task.pos) < 1.2;
  let stay = null;
  if (!br.pre.W.length && !c.planting && !ps.some(p => p !== c && set(p) && losGrid(p.x, p.y, spot.x, spot.y))) {
    stay = ps.filter(p => p !== c && losGrid(p.x, p.y, c.x, c.y)).sort((a, b) => D(a, c) - D(b, c))[0] || null;
  }
  const go = [];
  for (const o of br.pre.items) {
    const p = o.p;
    if (!p.alive || p === stay || o.sent || canSeeAnyEnemy(p) || G.time - p.lastShotT < 0.8 || (p.trade && G.time < p.trade.until) || p.chase || stalled(p) || !p.task || p.task.cv || p.task.cmd || p.task.drop || p.task.lurk || p.task.stop || p.task.fk) continue;
    o.sent = true; takePost(o, { pre: true }); go.push(p);
  }
  G.v15.preN += go.length;
  if (br.pre.log || G.time - (br.preLogT || -99) < 8 || (!go.length && !br.pre.W.length)) return;
  br.pre.log = true; br.preLogT = G.time; G.v15.pre++;
  const bk = br.pre.W.length && br.pre.cvT.includes('架后点');
  voiceCall(team, `${vNames(team, [c])}下包，${bk ? `${vNames(team, [br.pre.W[0]])}架后点` : br.ppStyle !== 'in' ? '其他人退出去架' : '其他人先站好'}`);
  log(`${c.name} 去下包，${[br.pre.cvT, go.length ? `${go.map(p => p.name).join('、')} 先去守包位` : '', stay ? `${stay.name} 看着他` : ''].filter(Boolean).join('，')}`, 'call', team);
}

// ---- 守方：按包的位置回防 ----
// 不知道攻方的安排，只凭包下在哪推断他们可能架在哪（点内的守包位、点外能看到包的地方），最近的报点排在前面。
// 时间够就先清这些位置再拆；清完、确认人都不在、或者到了时限就拆
function clearThreats(br, team, site) {
  const L = (br.retakePts || []).slice(0, 5).map(q => ({ x: q.x, y: q.y, out: false }));
  for (const q of outPost(G.spike, site).slice().sort((a, b) => b.cs - a.cs || a.d - b.d)) if (L.filter(u => u.out).length < 1 && L.every(u => D(u, q) > 4)) L.push({ x: q.x, y: q.y, out: true });
  return L;
}
function threatLeft(team, L) {
  const dirt = G.ctl.T[team].dirt, foes = contactsOf(team, 4);
  return L.filter(q => { const i = WIDX[(q.y | 0) * MW + (q.x | 0)]; return i >= 0 && dirt[i]; })
    .map(q => ({ q, s: L.indexOf(q) * 0.6 + (q.out ? 2 : 0) - (foes.some(f => D(f, q) < 5) ? 6 : 0) })).sort((a, b) => a.s - b.s).map(o => o.q);
}
// 去哪能看到 q：近一点、有掩体、不同时露给别的可疑位置
function lookSpot(p, q, L, used) {
  let best = null;
  const C = Array.from(tilesFrom(q.x, q.y), i => WALK[i]).filter(w => D(w, q) > 4 && D(w, q) < 16 && used.every(u => D(u, w) > 1.5)).sort((a, b) => D(a, p) - D(b, p)).slice(0, 24);
  for (const w of C) {
    const sc = travelDist(p, w) - Math.min(coverScore(w.x | 0, w.y | 0), 2) + L.reduce((n, u) => n + (u !== q && losGrid(u.x, u.y, w.x, w.y) ? 1.5 : 0), 0);
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  return best;
}
// 还要最少留多久才够走过去拆完
const defuseNeed = ps => Math.min(...ps.map(p => runT(p, G.spike))) + RULES.defuseTime + 3;
function startRetakeClear(br, team, ps, R, site) {
  const spare = spikeLeft() - defuseNeed(ps);
  if (spare < 4 || !alive(1 - team).length) { G.v15.rtRush++; return false; }
  R.clr = { T: clearThreats(br, team, site), until: G.time + Math.min(9, spare), tk: -9 };
  G.v15.rtClr++;
  return true;
}
// 返回 true = 还在清，先别拆
function retakeClearTick(br, team, ps, R) {
  const k = R.clr;
  if (!k || k.done) return false;
  const L = threatLeft(team, k.T), acc = accountFor(team, null);
  const why = !L.length ? '可能架包的位置都看过了' : G.time > k.until || spikeLeft() < defuseNeed(ps) + 0.5 ? '不能再等了' : acc.all && acc.oldest > G.time - 3 && acc.pts.every(q => !losGrid(q.x, q.y, G.spike.x, G.spike.y)) ? '人都在看不到包的地方' : '';
  if (why) {
    k.done = true;
    const p = [...ps].sort((a, b) => D(a, G.spike) - D(b, G.spike))[0];
    G.v15[L.length ? 'rtLate' : 'rtOK']++;
    voiceCall(team, `${vNames(team, [p])}拆，其他人架着`);
    log(`${why} → ${p.name} 去拆包${ps.length > 1 ? '，其他人架住' : ''}`, 'call', team);
    return false;
  }
  if (G.time - k.tk < 0.5) return true;
  k.tk = G.time;
  const free = ps.filter(p => !canSeeAnyEnemy(p) && !p.defusing && !(p.trade && G.time < p.trade.until) && !p.chase && !p.tuck);
  const busy = p => p.task && p.task.rc && G.time - p.task.t0 < 4 && L.includes(p.task.rc) && (D(p, p.task.pos) > 0.8 || G.time - p.task.t0 < 1);
  const used = ps.filter(p => !free.includes(p) || busy(p)).map(p => p.task && p.task.pos ? p.task.pos : P(p.x, p.y));
  const on = q => ps.filter(p => p.task && p.task.rc === q && busy(p)).length;
  for (const p of free.filter(p => !busy(p)).sort((a, b) => D(a, L[0]) - D(b, L[0]))) {
    // 两人一组清最可能的一处，其他人去看别的方向；人不够就一处一处来
    const q = on(L[0]) < 2 ? L[0] : L.slice(1).find(u => !on(u)) || L[0];
    const w = losGrid(p.x, p.y, q.x, q.y) && D(p, q) > 3 ? P(p.x, p.y) : lookSpot(p, q, L, used);
    if (!w) continue;
    used.push(w);
    setTask(p, goTask(w, q, `回防清点 · ${on(q) ? '补枪' : q.out ? '看点外' : '看架包位'}`, 'auto', { noCover: true, rc: q, t0: G.time }));
  }
  if (!k.log) { k.log = true; voiceCall(team, '先清人，再拆'); log(`包下在 ${zoneName(G.spike.x, G.spike.y)}，对面可能架在 ${[...new Set(L.slice(0, 4).map(q => q.out ? `点外${zoneName(q.x, q.y)}` : zoneName(q.x, q.y)))].join('、')}，先清再拆`, 'call', team); }
  return true;
}
