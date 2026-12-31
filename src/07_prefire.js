// ======================= v18.6 平滑还是分段预瞄、预瞄提前抢 =======================
// 近大远小：墙角两边的人，离墙近的那个先露出身子。拉出去之前先算一遍：
//   我先看到他 → 平滑预瞄，准星贴着墙边慢慢切，总有一个角度我看得到他、他看不到我；
//   他先看到我 → 分段预瞄：停在他还看不到我的地方，准星先放到那个枪位上，再一步全速横拉到刚好打得到的位置急停。
// 提前抢：分段横拉到位、停稳的那一下直接开枪，不等看清、不等反应。枪位上真有人就占大便宜，没人就白白暴露自己。
// 抢不抢、抢哪里只看自己知道的消息和常见枪位；敌人真实位置只用来判这一枪打没打中。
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
// 沿路线往前 r 格的位置
function aheadOf(p, r) {
  let c = p;
  for (const n of p.path || []) { const d = D(c, n); if (d >= r) return P(lerp(c.x, n.x, r / d), lerp(c.y, n.y, r / d)); r -= d; c = n; }
  return P(c.x, c.y);
}
// 从现在的位置沿路线走，第一个打得到 q（看得到头）的位置：这一段横拉就停在那
function pfAnchor(p, q) {
  for (let r = 0; r <= 4; r += 0.1) { const s = aheadOf(p, r); if (losGrid(s.x, s.y, q.x, q.y)) return aheadOf(p, r + 0.12); } // 多走一点点，免得差一丝看不到头
  return null;
}
// 要不要提前抢；返回理由，空 = 只做分段预瞄，不开枪
function prefireWhy(p, q) {
  const now = G.time, w = WEAPONS[p.weapon], br = G.brains[p.team];
  if (w.type === 'sniper' || p.mag < 8 && p.mag < w.mag * 0.6 || p.reloadUntil || G.phase !== 'live' || D(p, q) > (isLow(p.weapon) ? LOW_FAR : 20)) return '';
  if ((p.pfLog || []).filter(t => now - t < 10).length >= PF_MAX) return '';
  const near = 1.6 + p.st.aggr / 100 * 1.4; // 打法凶的人，消息没那么准也敢抢
  const c = contactsFor(p, PF_AGE).find(c => D(c, q) < near);
  if (c) return isSound(c.src) ? '听到那里有人' : '知道那里有人';
  if (isCarrier(p) || !br) return '';
  const S = br.site && SITES[br.site], here = s => s && D(q, s.center) < 14;
  if (p.team === G.atk && G.spike.state !== 'planted') {
    if (br.phase === 'exec' && here(S) && br.exec && br.exec.order.some(o => o.id === p.id && o.sent)) return timeLeft() < 25 ? '没时间了，赶紧清进去' : '正在进点';
    if (timeLeft() < 20 && here(S)) return '没时间了，赶紧清进去';
  }
  if (p.team !== G.atk && G.spike.state === 'planted' && br.retake && br.retake.phase !== 'gather' && spikeLeft() < 25 && here(SITES[G.spike.site])) return '没时间了，赶着回防拆包';
  return '';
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
    s.why = prefireWhy(p, q);
    if (s.why) p.pf = { q: P(q.x, q.y), a: a + p.xErr, at: s.at, n: 2, t: now, why: s.why, hit: false };
  }
  return { swing: now - s.t < 0.4, aim: a }; // 一步约 1.2 格；再远就照常有脚步声
}
// 正在横拉、还没到打得到头的位置：看见肩膀也不停，拉到位再打
function pfPull(p) {
  const f = p.pf;
  return f && f.at && !f.shot && G.time - f.t < 0.6 && !losGrid(p.x, p.y, f.q.x, f.q.y) && D(p, f.at) > 0.03 ? f.at : null;
}
// 横拉到位、停稳了：不等反应直接开枪。每帧在选好目标以后调用；返回 true = 这一帧开了枪
function prefireShot(p) {
  const f = p.pf, now = G.time, w = WEAPONS[p.weapon];
  if (!f) return false;
  if (now - f.t > 0.9 || p.reloadUntil || p.mag <= 0 || now < p.blindUntil || p.planting || p.defusing) { p.pf = null; return false; }
  const on = losGrid(p.x, p.y, f.q.x, f.q.y);
  // 枪位以外的地方冒出人来：按正常对枪处理
  const e = G.players.filter(e => e.alive && e.team !== p.team && p.spot[e.id] && p.spot[e.id].vis).sort((a, b) => D(a, p) - D(b, p))[0];
  const off = e ? Math.abs(adiff(f.a, ang(p, e))) : 9;
  if (e && off > 0.35) { p.pf = null; return false; }
  if (on && f.at && D(p, f.at) < 0.04) p.speed = 0; // 横拉到位的同一刻反向急停，枪跟着就响
  if (p.speed > 0.6 || now < p.nextShot || !on && !(e && (now - f.t > 0.6 || f.at && D(p, f.at) < 0.1))) return false; // 拉到打得到头的位置才开枪
  if (!f.shot) { // 说一次为什么抢
    f.shot = true; (p.pfLog = (p.pfLog || []).filter(t => now - t < 10)).push(now);
    G.v186.pf[f.why.slice(0, 4)] = (G.v186.pf[f.why.slice(0, 4)] || 0) + 1;
    if (now - (p.pfSay || -99) > 6) { p.pfSay = now; log(`${p.name} ${f.why} → 横拉出去，对着 ${zoneName(f.q.x, f.q.y)} 的枪位提前抢`, 'call', p.team); }
    if (e) G.v186.pfOn++;
  }
  // 准星真的压在他身上才可能打中：偏差不超过他身子的宽度
  if (e && off <= Math.atan2(BODY_R + 0.12, D(p, e))) {
    const h0 = p.stats.hits; fire(p, e); gunShot(p);
    p.spot[e.id].ready = Math.min(p.spot[e.id].ready, now); // 已经在开枪了，接着打不用再反应
    if (p.stats.hits > h0 && !f.hit) { f.hit = true; G.v186.pfHit++; }
    if (!e.alive) G.v186.pfK++;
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
