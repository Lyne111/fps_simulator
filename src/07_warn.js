// ======================= v18.7 看见肩膀先不打、预警 =======================
// 只看见肩膀就开枪，他挨一两枪就缩回去了，白白暴露自己。所以先当预警：准星压在那里，等他露出头再打。
// 不会两个人干等：他也看得到我、已经在打我、站着不出来超过 SH_WAIT 秒，就横一小步拉到看得到头的位置。
// 没地方横移：他看得到我就打肩膀，他没发现我就接着等，最多 SH_MAX 秒。
// 预警（p.warn）让已经架在那个口上的人反应更快、打得更准：k 2 = 看见过肩膀，1 = 听到有人正朝这个口来。
const SH_WAIT = 0.5, SH_MAX = 1.5, WARN_T = [0, 2, 3];
const WARN = { rt: [0, 0.12, 0.25], hit: [0, 0.15, 0.3] }; // 反应快几成；没打中的那部分能补回几成（和 calmShot 只取大的）
const WARN_A = 0.3; // 从别的地方出来的不算
function setWarn(p, x, y, k) {
  const w = p.warn, now = G.time;
  if (w && w.k > k && now - w.t < WARN_T[w.k]) return;
  if (!w || w.k !== k || now - w.t > 1) G.v187.warn[k]++;
  p.warn = { x, y, t: now, k };
}
// 站着、准星已经架在那边，他又真从那边出来，预警才有用；返回强弱
function warnOf(p, t) {
  const w = p.warn;
  const s = p.sh, out = s && s.id === t.id && s.ok && G.time - s.last < 0.2; // 停住架好以后横出去的那一小步也算
  if (!w || G.time - w.t > WARN_T[w.k] || p.speed > 0.5 && !out) return 0;
  const a = ang(p, t);
  return Math.abs(adiff(ang(p, w), a)) < WARN_A && Math.abs(adiff(p.aim, a)) < WARN_A ? w.k : 0;
}
// 横一小步，刚好看得到他的头：先试近的
function headStep(p, e) {
  const foes = lineEnemies(p), n0 = foes.filter(f => bodyOut(f, p)).length;
  for (const r of [0.3, 0.5, 0.75, 1]) for (const t of [Math.PI / 2, 1.1, 2, 0.6, 2.5]) for (const s of [1, -1]) {
    const b = ang(p, e) + s * t, q = P(p.x + Math.cos(b) * r, p.y + Math.sin(b) * r);
    if (!walkP(q.x, q.y) || !losGrid(q.x, q.y, e.x, e.y) || !bodyFits(p, q) || smokeBlocks(q.x, q.y, e.x, e.y)) continue;
    if (foes.filter(f => bodyOut(f, q)).length > n0 + 1 || G.mollies.some(m => D(q, m) < m.r + 0.2) || G.players.some(m => m.alive && m !== p && D(m, q) < 0.7)) continue;
    return q;
  }
  return null;
}
// 正沿着路线往外切：顺着原路再走一点能不能看到头（静步慢慢切，被他看到就不走了）
function pathStep(p, e) {
  for (let r = 0.2; r <= 3.4; r += 0.2) { const q = aheadOf(p, r); if (!bodyFits(p, q)) return null; if (losGrid(q.x, q.y, e.x, e.y) && !smokeBlocks(q.x, q.y, e.x, e.y) && !G.mollies.some(m => D(q, m) < m.r + 0.2)) return q; }
  return null;
}
// 每帧调用：返回值和 gunPlan 一样（move 往哪横、wait 先别开枪、say 选手卡上写什么）；空 = 照常打
function shoulder(p, e) {
  const now = G.time, part = bodySeen(p, e), g = p.gun;
  let s = p.sh;
  if (part !== 1) {
    if (s && s.id === e.id && part === 2 && !s.head) {
      s.head = true;
      if (now - s.last < 0.2) { G.v187.head++; if (s.step) p.speed = 0; } // 横到看得见头的同一刻反向急停，枪跟着就响
    }
    return null;
  }
  // 提前抢、下包拆包、踩在矮墙上的人照旧；已经在打他了就接着打，不半路停手
  if (p.pf || p.planting || p.defusing || e.up || g && g.id === e.id && now - p.lastShotT < 0.35 && g.n > 0) return null;
  if (!s || s.id !== e.id || now - s.last > 1) {
    s = p.sh = { id: e.id, t0: now, last: now, q: null, step: 0, head: false, body: 0 };
    G.v187.sh++;
    if (p.speed < 0.5 && now - (p.shLog || -99) > 8) { p.shLog = now; log(`${p.name} 看见 ${zoneName(e.x, e.y)} 墙边有肩膀 → 先不开枪，架住等他露头`, 'call', p.team); }
  }
  s.last = now; s.head = false;
  if (p.speed < 0.5) { setWarn(p, e.x, e.y, 2); if (now >= p.spot[e.id].ready) s.ok = true; }
  if (s.body === 1) return null;
  const he = e.spot[p.id], onMe = he && he.vis || p.lastHitBy === e.id && now - p.lastHitT < 0.5;
  const body = () => { s.body = 1; G.v187.body++; return null; };
  if (s.body === 2) return onMe || now - s.t0 > SH_MAX ? body() : { wait: true, say: '看见肩膀，等露头' };
  // 他站着不动、我是拉出来找他的：不用等满，但先停住、准备好了再横出去，不然自己还没反应过来就露给他了
  if (s.pull === undefined) s.pull = e.speed < 0.3 && p.stillT < 0.4;
  if (!s.step && !onMe && (now < p.spot[e.id].ready || !s.pull && now - s.t0 < SH_WAIT)) return { wait: true, say: '看见肩膀，等露头' };
  if (!s.step) {
    s.q = p.up || p.climb ? null : headStep(p, e); s.walk = false;
    if (!s.q && s.pull && !onMe) { s.q = pathStep(p, e); s.walk = !!s.q; }
    if (!s.q) { s.body = 2; return onMe ? body() : { wait: true, say: '看见肩膀，等露头' }; }
    s.step = now; s.end = now + 0.2 + D(p, s.q) / (s.walk ? RULES.walkSpeed : RULES.runSpeed); G.v187.step++;
  }
  if (s.walk && onMe) { s.step = 0; s.body = 2; return body(); }
  if (now > s.end || D(p, s.q) < 0.06) { s.n = (s.n || 0) + 1; s.step = 0; if (s.n >= 2) s.body = 2; return { wait: true, say: '横一步找头' }; }
  if (s.walk) return { move: s.q, walk: true, wait: true, say: '看见肩膀，慢慢切出去找头' };
  p.swingT = now;
  return { move: s.q, wait: true, say: '横一步找头' };
}
