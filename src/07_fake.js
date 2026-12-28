// ======================= v15.3 假埋雷包、藏点、听到埋包以后 =======================
// 埋包有声音，25 格内听得到。真埋假埋是同一段代码、同一种声音，守方只能靠"响了多久、停没停"来猜。
// 守方的判断只读自己听到的记录 p.tap，不读 planting / br.fake。

// ---------------- 埋包声 ----------------
const TAP_R = 25, TAP_GAP = 0.5;
// 包只能埋在包点里：听偏了也会对到最近的能埋的地方（不然会落进箱子里，从哪都"看不到"）
function tapNear(x, y) {
  let best = null, bd = 9;
  for (const i of tilesNear(P(x, y), 4)) { const w = WALK[i], d = D(w, P(x, y)); if (d < bd && isPlantable(w.x, w.y)) { bd = d; best = w; } }
  return best || P(x, y);
}
function tapSound(p) {
  const now = G.time;
  if (now - (p.tapT || -9) < TAP_GAP) return;
  p.tapT = now;
  noise(p, TAP_R, 'heard');
  for (const e of alive(1 - p.team)) {
    const d = D(e, p);
    if (d >= TAP_R) continue;
    if (e.tap && now - e.tap.last < TAP_GAP + 0.6) { e.tap.last = now; continue; }
    // 位置有误差：和脚步一样越远越不准，但一次埋包只偏一次
    const E = earOf(e); if (d >= TAP_R * E.far) continue; // 已经在听的不会因为开枪就当成停了
    const er = soundErr('heard', d) * E.m, q = tapNear(p.x + rr(-er, er), p.y + rr(-er, er));
    e.tap = { x: q.x, y: q.y, t0: now, last: now, again: !!e.tap }; // again：这回合已经响过一次又停了
  }
}
const tapOn = p => !!p.tap && G.time - p.tap.last < TAP_GAP + 0.2; // 他这时候还听得到
// 队里有人听到、p 也处理完了；返回那条记录
function tapKnown(team, p) {
  let best = null;
  for (const q of alive(team)) if (tapOn(q) && (q === p || G.time - q.tap.t0 > procDelay(p)) && (!best || q.tap.t0 < best.t0)) best = q.tap;
  return best;
}

// ---------------- 守方：个人的状态 ----------------
// p.lurk：hide 藏着 / stay 听到埋包不露头 / out 静步拉出去。这段时间别的调度都改不了他的任务（setTask 里拦）
const lurkStill = p => !!p.lurk && p.lurk.k !== 'out'; // 不追、不补枪、不 peek
function lurkEnd(p, why) {
  const l = p.lurk; if (!l) return;
  p.lurk = null; p.laneT = G.time;
  if (l.hid) G.v15.hdEnd[why] = (G.v15.hdEnd[why] || 0) + 1;
}
function lurkTask(p, pos, aim, label, mode) { const l = p.lurk; p.lurk = null; setTask(p, goTask(pos, aim, label, mode, { noCover: true, drop: true })); p.lurk = l; } // 带 drop：重新分工时跳过他

// ---- 藏点 ----
// 点里只剩自己、对面两个人以上压进来、撤的路又看得到：藏到后半不容易看到的角落，等他们以为没人了
const HIDE_MAX = 25;
function hideSpot(p, site, foes) {
  const S = SITES[site], E = [S.entries.main.choke, S.entries.link.choke];
  let best = null;
  for (const i of tilesNear(p, 8)) {
    const w = WALK[i];
    if (halfAt(w.x, w.y) !== 'b' || !inRect(w, S.rect) || coverScore(w.x | 0, w.y | 0) < 2 || E.some(e => losGrid(e.x, e.y, w.x, w.y)) || foes.some(f => losGrid(f.x, f.y, w.x, w.y))) continue;
    if (smokeCovers(w, p.team) || G.mollies.some(m => D(m, w) < m.r + 0.8)) continue;
    const sc = tilesFrom(w.x, w.y).length * 0.03 + travelDist(p, w); // 看得到的地方越少越不容易被扫到
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  return best && travelDist(p, best) < 9 && pathHidden(p, best, foes) ? best : null;
}
function hideTick(br, team, ps) {
  const now = G.time;
  for (const p of ps) {
    const site = ['A', 'B'].find(k => inRect(p, SITES[k].rect));
    if (p.lurk || !site || p.saving || p.hunting || p.blastEsc || p.goIn || now < p.blindUntil || canSeeAnyEnemy(p) || now - p.lastShotT < 2.5 || now - (p.hideT || -99) < 6) continue;
    if (p.lastEnemy && now - p.lastEnemy.t < 2.5) continue; // 刚对过眼：他们知道我在这
    const S = SITES[site], foes = contactsFor(p, 3).filter(c => inRect(c, S.rect) || D(c, S.center) < 11);
    if (foes.length < 2 || !foes.some(c => inSiteArea(c, site)) || ps.some(q => q !== p && !q.saving && inRect(q, S.rect))) continue;
    if (ps.some(q => q !== p && foes.some(f => D(q, f) < 18 && tradeAngle(q, f) <= 2.5))) continue; // 有人能补：照常守
    if (S.retake.some(r => travelDist(p, r) < 30 && pathHidden(p, r, foes))) continue; // 撤得掉就照旧撤
    p.hideT = now;
    const h = hideSpot(p, site, foes);
    if (!h) continue;
    p.lurk = { k: 'hide', hid: true, site, t: now, x: h.x, y: h.y };
    p.trade = null; p.chase = null; p.jig = null; p.order = null;
    lurkTask(p, h, S.center, `藏在 ${site} 点后面`, 'walk');
    G.v15.hide++;
    say(team, p, '我藏着，别急着来', 'self');
    log(`${p.name} 知道至少 ${foes.length} 人压进 ${site} 点，没人能补、也撤不掉 → 藏在后面不出声`, 'call', team);
  }
}

// ---- 听到埋包：拉出去打，还是不露头 ----
function tapScore(p, q, site) {
  const T = p.tap, d = discOf(p) / 100, w = WEAPONS[p.weapon].type, why = [], no = [];
  let s = p.st.aggr / 100 - 0.45 * d;
  if (p.hp >= 80) s += 0.1; else { s -= 0.3; no.push('血不多'); }
  s += w === 'pistol' ? -0.1 : 0.1;
  if (q.r <= 1.5) { s += 0.1; why.push('一步就能看到他'); } else if (q.r > 3) { s -= 0.06 * (q.r - 3); if (q.r > 5) no.push('要走好几步才看得到他'); }
  // 知道有人架着；纪律低的人会低估
  const n = contactsFor(p, 4).filter(c => D(c, T) > 2.5 && D(c, q) < 14 && losGrid(c.x, c.y, q.x, q.y)).length;
  if (n) { s -= 0.2 * n * (0.4 + 0.6 * d); no.push(`至少 ${n} 人架着`); }
  const M = matesOf(p).filter(m => !m.saving && !tapHere(m, T, site)), here = matesOf(p).some(m => tapHere(m, T, site)), eta = M.length ? Math.min(...M.map(m => runT(m, SITES[site].center))) : 99;
  if (!M.length) { s += 0.15; if (!here) why.push('没人能来了'); } else if (eta < 6) { s -= 0.2; no.push('队友马上到'); }
  if (G.time - T.t0 > 2.5) { s += 0.3; why.push('响了这么久，多半是真埋'); }
  else if (T.again) { s += 0.15; why.push('刚停过一次，这次更像真的'); }
  return { s, why, no };
}
// 最少走几步能看到埋包的位置（可以绕过箱子，静步走三秒左右以内）
function tapAngle(p, T, max = 8.5) {
  let best = null;
  for (const i of tilesNear(p, max)) {
    const w = WALK[i];
    if ((best && D(w, p) > best.r) || !losGrid(w.x, w.y, T.x, T.y)) continue;
    const r = travelDist(p, w);
    if (r < max && (!best || r < best.r)) best = { x: w.x, y: w.y, r };
  }
  return best;
}
// v15.4 已经在点里（或就在埋包的人附近）的人：不算"等会儿才到的队友"
const tapHere = (q, T, site) => !q.saving && !q.hunting && (inRect(q, SITES[site].rect) || D(q, T) < 9);
// v15.4 点里的人比活着的攻方还多：不用等谁，一起拉出去；人够多才留一个架着（残血的、最远的）。返回 null = 人数不占优
function tapNums(p, T, site) {
  const L = alive(p.team).filter(q => tapHere(q, T, site)), nA = alive(1 - p.team).length;
  if (L.length <= nA) return null;
  const far = q => D(q, T) + (isHurt(q) ? 30 : 0), keep = L.length - 1 > nA ? L.slice().sort((a, b) => far(b) - far(a) || a.id - b.id)[0] : null;
  return { n: L.length, nA, go: p !== keep };
}
// 不露头站哪：脚下没掩体就挪两三步，到看不到埋包位置、又贴着掩体的地方
function stayAt(p, T) {
  if (coverScore(p.x | 0, p.y | 0) >= 1) return P(p.x, p.y);
  let best = null;
  for (const i of tilesNear(p, 3)) {
    const w = WALK[i];
    if (coverScore(w.x | 0, w.y | 0) < 1 || losGrid(w.x, w.y, T.x, T.y)) continue;
    const d = travelDist(p, w);
    if (d < 4 && (!best || d < best.d)) best = { x: w.x, y: w.y, d };
  }
  return best ? P(best.x, best.y) : P(p.x, p.y);
}
const TAP_GO = 0.45, TAP_FAR = 14;
function tapTick(br, team, ps) {
  const now = G.time;
  for (const p of ps) {
    const T = p.tap, l = p.lurk;
    if (l) {
      // 什么时候结束
      if (p.saving || p.hunting || p.blastEsc) { lurkEnd(p, '别的事'); continue; }
      if (canSeeAnyEnemy(p) || now - p.lastShotT < 0.5) { if (!l.met) { l.met = now; if (l.heard) G.v15.tapMet++; } }
      if (l.met && !canSeeAnyEnemy(p) && now - p.lastShotT > 1.5) { lurkEnd(p, '交火'); continue; }
      if (l.k === 'hide' && now - l.t > 2 && (now - l.t > HIDE_MAX || (!contactsFor(p, 6).length && !tapOn(p)))) { lurkEnd(p, '人走了'); continue; }
      const pu = br.push;
      if (l.k !== 'out' && !l.met && ps.some(q => q !== p && !q.saving && !q.lurk && D(q, SITES[l.site].center) < 11 && (canSeeAnyEnemy(q) || (pu && pu.done && pu.site === l.site)))) {
        say(team, p, '我也出来，一起打', 'self'); log(`${p.name} 队友打进来了 → 不藏了，一起出来`, 'call', team); lurkEnd(p, '队友来了'); continue;
      }
      if (l.k === 'out' && !l.num && !l.met && !tapOn(p) && !l.back && G.spike.state !== 'planted') {
        // 走到一半声音停了：可能是骗我的
        if (!losGrid(p.x, p.y, T.x, T.y)) {
          l.k = 'stay'; l.back = true; l.t = now; G.v15.tapBack++;
          lurkTask(p, P(l.x, l.y), P(T.x, T.y), '埋包声停了，不露头', 'walk');
          log(`${p.name} 拉到一半埋包声停了 → 可能是假埋，缩回去`, 'call', team);
          continue;
        }
      }
      if (l.k === 'out' && !l.met && now - l.t > 5) { lurkEnd(p, '没碰到'); continue; }
      if (l.k === 'stay' && !l.hid && !tapOn(p) && now - T.last > 3) { lurkEnd(p, '停了'); continue; }
    }
    if (!tapOn(p) || (l && l.k === 'out') || (l && l.back && T.t0 <= l.t) || p.saving || p.hunting || p.blastEsc || p.goIn || canSeeAnyEnemy(p) || now < p.blindUntil) continue;
    const age = now - T.t0;
    if (age < 0.35 + 0.35 * procDelay(p)) continue;
    const k = age > 2.5 ? 2 : 1;
    if (T.dec >= k) continue;
    T.dec = k;
    const site = l ? l.site : ['A', 'B'].find(s => inSiteArea(T, s) || inRect(T, SITES[s].rect));
    if (!site || !(inRect(p, SITES[site].rect) || D(p, T) < 9)) continue; // 在点外：走回防
    if (losGrid(p.x, p.y, T.x, T.y)) { if (p.task) p.task.aim = P(T.x, T.y); continue; } // 看得到那里：把枪转过去就行
    const N = tapNums(p, T, site), q = tapAngle(p, T, N && N.go ? TAP_FAR : undefined), push = !!(N && N.go && q);
    const r = push ? { s: 9, why: [`点里我们 ${N.n} 个人，对面只剩 ${N.nA} 个`], no: [] } : q ? tapScore(p, q, site) : { s: -1, why: [], no: ['几步内拉不出角度'] };
    if (N && !N.go) r.no = ['人够了，队友去打，我留着架'];
    const base = l || { hid: false, site, x: p.x, y: p.y };
    const told = p.tapSay === G.round, talk = matesOf(p).length > 0; // 同一回合再听到，结论没变就不重复说
    if (r.s > TAP_GO) {
      p.lurk = { ...base, k: 'out', t: now, heard: true, met: 0, back: false, num: push };
      p.trade = null; p.jig = null;
      lurkTask(p, q, P(T.x, T.y), push ? '听到埋包，人多一起拉' : '听到埋包，静步拉出去', push && q.r > 4 ? 'run' : 'walk');
      G.v15.tapOut++; if (push) G.v15.tapNum++;
      if (push) sayOnce(team, p, `他们在${site}埋包，我们人多，一起拉`, 'self', 'tapNum', 6); else if (talk) say(team, p, `他们在${site}埋包，我拉出去打`, 'self');
      log(`${p.name} 听到埋包声${r.why.length ? '，' + r.why.join('，') : ''} → ${push ? '一起拉出去打断' : '静步拉出去找击杀'}`, 'call', team);
    } else if (k === 1) {
      const pu = br.push;
      if (!l && p.task && D(p, p.task.pos) > 1.5 && (going(p) || (pu && !pu.done && pu.site === site && pu.ids.includes(p.id)))) continue; // 正在去夺点：不停下
      p.lurk = { ...base, k: 'stay', t: now, heard: true, met: 0, back: false };
      if (!l) lurkTask(p, stayAt(p, T), P(T.x, T.y), '听到埋包，不露头', 'auto'); else if (p.task) { p.task.label = '听到埋包，不露头'; p.task.aim = P(T.x, T.y); }
      G.v15.tapStay++;
      if (told) continue;
      p.tapSay = G.round;
      if (talk) sayOnce(team, p, `他们在${site}埋包，我不露头，快来`, 'self', 'tapStay' + site, 6);
      log(`${p.name} 听到埋包声${r.no.length ? '，' + r.no.join('，') : ''} → 不露头，架着等队友回防`, 'call', team);
    }
  }
}

// 统计：假埋骗出来的人被打掉 / 打死了我们，藏着的人的击杀和阵亡（kill 里调用）
function fakeKill(t, src) {
  if (G.phase !== 'live' || !src || src.team === t.team) return;
  const f = G.brains[G.atk].fake;
  if (f && f.out && G.time - f.out < 6) G.v15[t.team === G.atk ? 'fkDie' : 'fkKill']++;
  if (src.lurk && src.lurk.hid) G.v15.hdK++;
  if (t.lurk && t.lurk.hid) G.v15.hdD++;
}

// ---------------- 攻方：指挥决定假埋 ----------------
const FAKE_OLD = 15; // 点里最后一次碰到他是多久以前；再久他多半已经走了（实测 15 秒内八成以上还在，之后四成）
const FAKE_TAP = 1.5, FAKE_AIM = 2, FAKE_SET = 2.5;
const fakeOn = br => !!br.fake && br.fake.st !== 'done';
// 藏着的人要看到埋包的人，得从哪里露出来：看得到 spot、又挨着可疑格子的地方。返回最要紧的一处
function fakeExit(team, site, spot, at) {
  const dirt = G.ctl.T[team].dirt, L = siteTiles(site, '').filter(i => dirt[i]).map(i => WALK[i]);
  if (L.length < 3) return null;
  let best = null;
  for (const i of tilesFrom(spot.x, spot.y)) {
    const w = WALK[i];
    if (D(w, spot) > 14 || D(w, spot) < 1.5) continue;
    let n = 0; for (const q of L) if (D(q, w) < 3 && losGrid(q.x, q.y, w.x, w.y)) n++;
    if (n < 3) continue;
    const sc = Math.min(n, 12) - D(w, spot) * 0.3 - D(w, at) * 0.8; // 离他最后出现的地方越近越像
    if (!best || sc > best.sc) best = { x: w.x, y: w.y, sc, n };
  }
  return best;
}
const fakeAt = (team, site) => contactsOf(team, FAKE_OLD).filter(q => inRect(q, SITES[site].rect)).sort((a, b) => b.t - a.t)[0];
// 返回 { ex } = 可以假埋；{ no } = 直接真埋的理由
function fakeWhy(br, team, c, ps) {
  // 实测：在点里碰到过、后来没打死也没在别处见到的，八成多还在；从没碰到过的只有 5% 有人，不值得骗
  if (ps.length === 1 && alive(1 - team).length > 2) return { no: '只剩自己，对面人太多' }; // v15.4 骗出一个也打不过其他人
  const spot = c.task.pos, at = fakeAt(team, br.site);
  if (!at) return { no: '点里没有对不上的人' };
  const ex = fakeExit(team, br.site, spot, at);
  if (!ex) return { no: '点里没有还能藏人的角落' };
  if (timeLeft() < FAKE_SET + FAKE_TAP + FAKE_AIM + RULES.plantTime + 6 + runT(c, spot)) return { no: '时间不够' };
  if (fakeRush(team, br.site, spot)) return { no: '回防的人快到了' };
  return { ex, at };
}
const fakeRush = (team, site, spot) => contactsOf(team, 3).some(c => !inRect(c, SITES[site].rect) && travelDist(c, spot) / RULES.runSpeed < 6);
// 架住露头位置的人：已经看得到的最好，不然两秒内能走到看得到的地方
function fakeWatch(br, ps, c, ex) {
  const out = [], used = [P(c.task.pos.x, c.task.pos.y)];
  const L = ps.filter(p => p !== c && p.task && p.task.kind === 'go' && !p.task.lurk && !p.task.drop && !p.task.cmd && !canSeeAnyEnemy(p) && !stalled(p) && D(p, ex) < 16).sort((a, b) => D(a, ex) - D(b, ex));
  for (const p of L) {
    if (out.length >= 2) break;
    let best = null;
    for (const i of tilesNear(p, 6)) {
      const w = WALK[i], d = D(w, ex);
      if (d < 3 || d > 16 || !losGrid(w.x, w.y, ex.x, ex.y) || used.some(u => D(u, w) < 1.8)) continue;
      const sc = travelDist(p, w) - Math.min(coverScore(w.x | 0, w.y | 0), 2) * 0.8;
      if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
    }
    if (!best || runT(p, best) > 2.2) continue;
    used.push(best); out.push({ p, q: best });
  }
  return out;
}
function fakeEnd(br, team, c, why) {
  const f = br.fake;
  f.st = 'done'; br.pre = null; // 守包位重新排
  if (why) log(why, 'call', team);
  if (c.alive && isCarrier(c) && !c.planting) { c.task.fk = false; if (!plantTask(br, team, c)) carryWait(br, team, c); }
}
function fakeTick(br, team, ps, c) {
  const now = G.time, f = br.fake;
  if (!f) {
    if (!c || !c.alive || c.planting || !c.task || c.task.kind !== 'plant' || D(c, c.task.pos) > 5 || canSeeAnyEnemy(c) || br.fkR === G.round) return;
    if (contactsOf(team, 2).some(q => !q.anon && inGoal(br.site, 'full', q))) return; // 点里还在打：先打
    br.fkR = G.round;
    const r = fakeWhy(br, team, c, ps), W = r.ex ? fakeWatch(br, ps, c, r.ex) : [];
    if (r.ex && !W.length && ps.length > 1) r.no = '没有人能架住他会出来的地方';
    if (r.ex && ps.length === 1 && !fakeSolo(c, r.ex)) r.no = '身边没有能架枪的掩体';
    if (r.no) { G.v15.fkNo[r.no] = (G.v15.fkNo[r.no] || 0) + 1; if (ps.length > 1) log(`指挥 ${byId(G.igl[team]).name}：${r.no} → 直接真埋`, 'call', team); return; }
    br.fake = { st: 'set', t: now, ex: P(r.ex.x, r.ex.y), spot: P(c.task.pos.x, c.task.pos.y), W: W.map(o => o.p.id) };
    G.v15.fk++; if (ps.length === 1) G.v15.fkSolo++;
    for (const o of W) setTask(o.p, goTask(o.q, r.ex, `架住 ${zoneName(r.ex.x, r.ex.y)} 会出来的地方`, 'run', { noCover: true, fk: true, hold: true }));
    if (ps.length > 1) voiceCall(team, `${zoneName(r.at.x, r.at.y)}那个人没打死，先假下，${vNames(team, W.map(o => o.p))}架好`);
    log(`${ps.length > 1 ? `指挥 ${byId(G.igl[team]).name}：` : `${c.name} `}${zoneName(r.at.x, r.at.y)} 有过人，没打死也没见他走 → 可能还藏着，先假埋骗他出来${W.length ? `，${W.map(o => o.p.name).join('、')} 架住` : '，自己架枪'}`, 'call', team);
    return;
  }
  if (f.st === 'done') {
    // 他没出来，人还在那边：真埋的时候架枪的人不动，等他被打掉或在别处见到才放开
    if (!f.free && !fakeAt(team, br.site)) { f.free = true; for (const p of ps) if (p.task && p.task.fk) p.task.fk = false; }
    return;
  }
  if (!c || !c.alive) { fakeEnd(br, team, c || { alive: false }, ''); return; }
  const W = f.W.map(byId).filter(p => p.alive), out = contactsOf(team, 1.5).some(q => !q.anon && inGoal(br.site, 'full', q));
  if (out && !f.out) { f.out = now; G.v15.fkOut++; log(`有人从 ${zoneName(f.ex.x, f.ex.y)} 那边露头了 → 先打掉他再埋`, 'call', team); }
  if (f.st === 'set') {
    if (out) { fakeEnd(br, team, c, ''); return; }
    if (W.every(p => D(p, p.task.pos) < 0.4) || now - f.t > FAKE_SET) { f.st = 'go'; f.t = now; }
  } else if (f.st === 'go') {
    if (c.planting) f.on = true;
    else if (f.on) { // v15.4 埋到一半断了（看见人、被火烧）：马上重新决定
      f.st = 'aim'; f.t = now; f.cut = true; G.v15.fkCut++;
      log(`${c.name} 假埋时${canSeeAnyEnemy(c) ? '看见人了 → 停手先打' : '被打断 → 重新决定'}`, 'call', team);
    } else if (now - f.t > 4) fakeEnd(br, team, c, `${c.name} 一直没埋成 → 不假埋了`);
  } else if (f.st === 'aim') {
    if (f.cut) { if ((out || canSeeAnyEnemy(c)) && now - f.t < 6) return; fakeEnd(br, team, c, `假埋断了，现在没看到人 → ${c.name} 继续真埋`); return; }
    const rush = !out && fakeRush(team, br.site, f.spot);
    if (out && now - f.t < 6) return;
    if (now - f.t < FAKE_AIM && !rush) return;
    if (!f.out) { f.none = true; G.v15.fkNone++; if (rush) G.v15.fkRush++; }
    fakeEnd(br, team, c, f.out ? '' : rush ? `听到有人回防 → ${c.name} 马上真埋` : `假埋没人出来 → ${c.name} 马上真埋`);
    if (!f.out && ps.length > 1) sayOnce(team, c, '没人出来，我真埋了', 'spike', 'fake', 6);
  }
}
// 自己架枪的位置：离包点一两步、有掩体、看得到他会出来的地方
function fakeSolo(c, ex, at = c.task.pos) {
  let best = null;
  for (const i of tilesNear(at, 2.5)) {
    const w = WALK[i];
    if (coverScore(w.x | 0, w.y | 0) < 1 || D(w, ex) < 3 || !losGrid(w.x, w.y, ex.x, ex.y)) continue;
    const sc = D(w, at) - Math.min(coverScore(w.x | 0, w.y | 0), 3) * 0.4;
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  return best;
}
// 走到下包点了能不能开始：队友还没架好就先等
const fakeGate = p => { const f = G.brains[p.team].fake; return !f || f.st !== 'set'; };
// 假埋到点了停手，把枪转向他会出来的地方（playerUpdate 每帧调用）
function fakeStop(p) {
  const br = G.brains[p.team], f = br.fake;
  if (!f || f.st !== 'go' || p.plantProg < FAKE_TAP) return false;
  p.planting = false; p.plantProg = 0; gunUp(p); f.st = 'aim'; f.t = G.time;
  const q = fakeSolo(p, f.ex, p) || P(p.x, p.y);
  setTask(p, goTask(q, f.ex, '假埋，架枪等人出来', 'walk', { noCover: true, fk: true }));
  if (alive(p.team).length > 1) sayOnce(p.team, p, '假的，看好', 'spike', 'fake', 6);
  return true;
}
