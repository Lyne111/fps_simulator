// ======================= v18.6 平滑还是分段预瞄、预瞄提前抢 =======================
// 近大远小：墙角两边的人，离墙近的那个先露出身子。拉出去之前先算一遍：
//   我先看到他 → 平滑预瞄，准星贴着墙边慢慢切，总有一个角度我看得到他、他看不到我；
//   他先看到我 → 分段预瞄：停在他还看不到我的地方，准星先放到那个枪位上，再一步全速横拉到刚好打得到的位置急停。
// 提前抢：分段横拉到位、停稳的那一下直接开枪，不等看清、不等反应。枪位上真有人就占大便宜，没人就白白暴露自己。
// 抢不抢、抢哪里只看自己知道的消息和常见枪位；敌人真实位置只用来判这一枪打没打中。
// v18.7 有消息就对着消息说的位置抢（pfAim），不再固定抢常见枪位。没消息时：动静已经很大的进点、没时间了，照样抢（免费抽奖）；静音摸过去不抢。
const PF_AGE = 4, PF_MAX = 3; // 多久以内的消息算数；10 秒内最多连着抢几个枪位
// 沿路线一点点往前走，先轮到谁看到谁。1 = 我先看到他，-1 = 他先看到我，0 = 差不多同时
function whoFirst(p, q) {
  let c = p, run = 0;
  for (const n of p.path) {
    const d = D(c, n), k = Math.max(1, Math.ceil(d / 0.1));
    for (let i = 1; i <= k; i++) {
      const s = P(lerp(c.x, n.x, i / k), lerp(c.y, n.y, i / k)), me = bodyOut(s, q), he = bodyOut(q, s);
      if (me || he) return me && he ? 0 : me ? 1 : -1;
    }
    run += d; c = n; if (run > 26) break;
  }
  return 0;
}
// v18.8 我先看到他的墙角：快到他会露出来的地方时放慢成静步，平滑切过去。正往里冲、没时间的人不放慢
const CUT_PRE = 0.9;
function slowCut(p, q, i) {
  if (!p.wf || p.wf.r <= 0 || pushing(p) || p.task && p.task.entry || D(p, q) > 17) return false;
  if (p.team !== G.atk ? G.spike.state === 'planted' : G.spike.state !== 'planted' && timeLeft() < 20) return false; // v18.9 回防、快没时间下包的人不放慢
  const t = p.task && p.task.kind;
  if (t === 'defuse' || t === 'plant' || p.waitGrp > G.time) return false;
  if (G.players.some(m => m !== p && m.alive && m.team === p.team && m.speed > 2 && D(m, p) < 5)) return false; // 和队友一起拉：一起快，不一个个露头
  if (!bodyOut(aheadOf(p, CUT_PRE), q)) return false;
  if (p.slowI !== i) { p.slowI = i; G.v188.slow++; }
  return true;
}
// 沿路线往前 r 格的位置
function aheadOf(p, r) {
  let c = p;
  for (const n of p.path || []) { const d = D(c, n); if (d >= r) return P(lerp(c.x, n.x, r / d), lerp(c.y, n.y, r / d)); r -= d; c = n; }
  return P(c.x, c.y);
}
// 从现在的位置沿路线走，第一个打得到 q（看得到头）的位置：这一段横拉就停在那
function pfAnchor(p, q) {
  for (let r = 0; r <= 4; r += 0.1) { const s = aheadOf(p, r); if (headOut(s, q)) return aheadOf(p, r + 0.12); } // 多走一点点，免得差一丝看不到头
  return null;
}
// v18.7 这一步拉出去看得到的地方，有没有消息说那里有人（最新的那条）。at = 这一步停在哪
function pfNews(p, q, at) {
  const near = 1.6 + p.st.aggr / 100 * 1.4; // 打法凶的人，消息没那么准也敢抢
  let b = null;
  for (const c of contactsFor(p, PF_AGE)) if ((D(c, q) < near || D(c, at) < 20 && Math.abs(adiff(ang(at, q), ang(at, c))) < 0.6 && losGrid(at.x, at.y, c.x, c.y)) && !smokeBlocks(at.x, at.y, c.x, c.y) && (!b || c.t > b.t)) b = c;
  return b;
}
// v18.7 对着哪里抢：刚亲眼看到（侦察、绊线）的就对着那个位置；听来的、旧一点的，对着离消息最近的架位；没有架位就对着消息本身
const PF_EXACT = 2, PF_SNAP = 2.5;
function pfAim(q, c, at) {
  const hit = s => losGrid(at.x, at.y, s.x, s.y) && !smokeBlocks(at.x, at.y, s.x, s.y);
  if (!c) return q;
  if (!c.anon && c.src !== 'shot' && G.time - c.t < PF_EXACT && hit(c)) return P(c.x, c.y);
  let b = null, bd = PF_SNAP;
  for (const h of pfSpots()) { const d = D(h, c); if (d < bd && hit(h)) { bd = d; b = h; } }
  return b ? P(b.x, b.y) : hit(c) ? P(c.x, c.y) : q;
}
const pfSpots = () => ['A', 'B'].flatMap(s => { const H = HOLDS[s]; return [H.main, H.link, H.cross, H.off.main, H.off.link].flatMap(L => L || []); });
// 自己队正看着、或看过以后没人走得过去的地方
const pfClean = (p, q) => { const i = WIDX[(q.y | 0) * MW + (q.x | 0)]; return !!G.ctl && G.ctl.round === G.round && i >= 0 && !G.ctl.T[p.team].dirt[i]; };
// 要不要提前抢；返回理由，空 = 只做分段预瞄，不开枪。run = 正跑着赶路，at = 这一步停在哪
function prefireWhy(p, q, run, at = p) {
  const now = G.time, w = WEAPONS[p.weapon], br = G.brains[p.team];
  if (w.type === 'sniper' || p.mag < 8 && p.mag < w.mag * 0.6 || p.reloadUntil || G.phase !== 'live' || D(p, q) > (isLow(p.weapon) ? LOW_FAR : 20)) return '';
  const c = pfNews(p, q, at), many = (p.pfLog || []).filter(t => now - t < 10).length >= PF_MAX, clean = pfClean(p, q);
  if (c && !many) return isSound(c.src) ? '听到那里有人' : '知道那里有人';
  if (!br || clean || smokeBlocks(at.x, at.y, q.x, q.y)) return ''; // 隔着烟：拉出去也看不到
  const S = br.site && SITES[br.site], here = s => s && D(q, s.center) < 14;
  if (p.team === G.atk && G.spike.state !== 'planted') {
    const ex = br.phase === 'exec' && here(S) && br.exec && br.exec.order.some(o => o.id === p.id && o.sent) ? br.exec : null;
    if (timeLeft() < (ex ? 25 : 20) && here(S)) return '没时间了，赶紧清进去';
    // v18.7 确认进点：已经交火、有人冲进去了，或者自己正跑着，动静藏不住了才抢；静音摸过去只分段预瞄
    if (ex && !many && !isCarrier(p) && (ex.hot || ex.in || run)) return '正在进点';
  }
  if (p.team !== G.atk && G.spike.state === 'planted' && br.retake && br.retake.phase !== 'gather' && spikeLeft() < 25 && here(SITES[G.spike.site])) return '没时间了，赶着回防拆包';
  return '';
}
// 起步那一刻决定抢不抢、对着哪抢
function armPf(p, q, run, at) {
  const at0 = at || p, why = prefireWhy(p, q, run, at0);
  if (!why) return { why };
  const c = /那里有人/.test(why) ? pfNews(p, q, at0) : null, t = pfAim(q, c, at0), a = ang(at0, t);
  p.pf = { q: t, a: a + p.xErr, at, n: 2, t: G.time, why, hit: false, news: !!c, exact: !!c && D(t, c) < 0.1 };
  return { why, a };
}
// 分段：set 停在他看不到我的地方、准星先放好 → swing 全速横拉 → 看得到枪位了（preAim 里接手）
function segStep(p, q, i, run) {
  const now = G.time, s = p.seg;
  if (s.st === 'go') {
    if (bodyOut(q, p)) { s.st = 'swing'; s.t = now; } // 他已经看得到我了：别停，直接拉出去
    else if (bodyOut(q, aheadOf(p, 0.2))) { s.st = 'set'; s.t = now; s.until = now + (run ? 0 : rr(0.12, 0.28)); s.at = pfAnchor(p, q); G.v186.seg++; }
    else return { walk: !run && D(p, q) < 17 && D(p, s.at) < 3 };
  }
  const a = s.at ? ang(s.at, q) : ang(p, q);
  if (s.st === 'set') {
    if (now < s.until || Math.abs(adiff(p.aim, a + p.xErr)) > 0.12 && now - s.t < 0.5) return { stop: true, aim: a };
    s.st = 'swing'; s.t = now;
  }
  if (s.st === 'swing' && !s.arm) { // 起步那一刻决定抢不抢
    s.arm = true;
    const r = armPf(p, q, run, s.at); s.why = r.why; s.a = r.a;
  }
  return { swing: now - s.t < 0.4, aim: s.a === undefined ? a : s.a }; // 一步约 1.2 格；再远就照常有脚步声
}
// 正在横拉、还没到打得到头的位置：看见肩膀也不停，拉到位再打
function pfPull(p) {
  const f = p.pf;
  return f && f.at && !f.shot && G.time - f.t < 0.6 && !headOut(p, f.q) && D(p, f.at) > 0.03 ? f.at : null;
}
// 横拉到位、停稳了：不等反应直接开枪。每帧在选好目标以后调用；返回 true = 这一帧开了枪
function prefireShot(p) {
  const f = p.pf, now = G.time, w = WEAPONS[p.weapon];
  if (!f) return false;
  if (now - f.t > 0.9 || p.reloadUntil || p.mag <= 0 || now < p.blindUntil || p.planting || p.defusing) { p.pf = null; return false; }
  const on = headOut(p, f.q);
  // 枪位以外的地方冒出人来：按正常对枪处理
  const e = G.players.filter(e => e.alive && e.team !== p.team && p.spot[e.id] && p.spot[e.id].vis).sort((a, b) => D(a, p) - D(b, p))[0];
  const off = e ? Math.abs(adiff(f.a, ang(p, e))) : 9;
  if (e && off > (f.shot ? Math.atan2(BODY_R + 0.12, D(p, e)) : 0.35)) { p.pf = null; return false; } // v18.7 抢空了、人在旁边：剩下那枪不再往空处打，转过去按正常反应打
  if (on && f.at && D(p, f.at) < 0.04) p.speed = 0; // 横拉到位的同一刻反向急停，枪跟着就响
  if (p.speed > 0.6 || now < p.nextShot || !on && !(e && (now - f.t > 0.6 || f.at && D(p, f.at) < 0.1))) return false; // 拉到打得到头的位置才开枪
  if (!f.shot) { // 说一次为什么抢
    f.shot = true; (p.pfLog = (p.pfLog || []).filter(t => now - t < 10)).push(now);
    if (f.tr) G.v1810.trPf++; else G.v186.pf[f.why.slice(0, 4)] = (G.v186.pf[f.why.slice(0, 4)] || 0) + 1;
    if (now - (p.pfSay || -99) > 6) { p.pfSay = now; log(`${p.name} ${f.why} → 横拉出去，对着 ${zoneName(f.q.x, f.q.y)} ${f.exact ? '他在的位置' : f.news ? '他最可能站的位置' : '的枪位'}提前抢`, 'call', p.team); }
    if (e && !f.tr) G.v186.pfOn++;
    f.st = f.tr ? G.v1810.pf : G.v187.pf[f.news ? 'news' : 'free']; f.st[0]++; if (e && off <= Math.atan2(BODY_R + 0.12, D(p, e))) f.st[1]++;
  }
  // 准星真的压在他身上才可能打中：偏差不超过他身子的宽度
  if (e && off <= Math.atan2(BODY_R + 0.12, D(p, e))) {
    const h0 = p.stats.hits; fire(p, e); gunShot(p);
    p.spot[e.id].ready = Math.min(p.spot[e.id].ready, now); // 已经在开枪了，接着打不用再反应
    if (p.stats.hits > h0 && !f.hit) { f.hit = true; G.v186.pfHit++; f.st[2]++; }
    if (!e.alive) { G.v186.pfK++; f.st[3]++; }
  } else shootAt(p, f.a, D(p, f.q));
  if (--f.n <= 0) p.pf = null;
  return true;
}
// 朝一个方向空打一枪：枪声、子弹照算
function shootAt(p, a, d) {
  const w = WEAPONS[p.weapon];
  if (G.time - p.lastShotT > 0.38) p.spray = 0; else p.spray++;
  p.lastShotT = G.time; p.shotN = (p.shotN || 0) + 1; p.nextShot = G.time + 1 / w.rate; p.mag--;
  if (p.mag <= 0) startReload(p);
  gunNoise(p);
  const r = Math.min(rayHit(p.x, p.y, a, 30), d + 2);
  G.fx.push({ k: 'tracer', x1: p.x, y1: p.y, x2: p.x + Math.cos(a) * r, y2: p.y + Math.sin(a) * r, t: G.time, hit: false, head: false, team: p.team, sn: false });
}
