// ======================= v14.3 闪光要有目标 =======================
// 落点要能照到人：优先照已知敌人；不知道人在哪，就照这个点的常见站位。
// 从对方正在看的方向（我们过来的方向）闪过去，尽量不照到正往那边看的队友。
// ts：要照的位置；from：我们从哪边过来；一个都照不到就返回 null
function flashSpot(p, ts, from) {
  if (!ts.length) return null;
  const mates = alive(p.team), seen = new Set();
  let best = null, bs = 0;
  for (const c of ts) for (let y = Math.floor(c.y) - 7; y <= c.y + 7; y++) for (let x = Math.floor(c.x) - 7; x <= c.x + 7; x++) {
    const k = y * MW + x;
    if (seen.has(k)) continue;
    seen.add(k);
    if (!walk(x, y)) continue;
    const q = P(x + 0.5, y + 0.5);
    if (D(p, q) > 30) continue;
    let s = 0;
    for (const t of ts) {
      const d = D(q, t);
      if (d < 1.5 || d > UTIL.flash.range * 0.8 || !los(q, t)) continue;
      const da = Math.abs(adiff(ang(t, q), ang(t, from))); // 他多半看着我们来的方向
      if (da < 1) s += 1 - da * 0.4 - d * 0.02;
    }
    if (s <= 0) continue;
    for (const m of mates) if (D(q, m) <= UTIL.flash.range && los(q, m) && Math.abs(adiff(m.aim, ang(m, q))) < 1.1) s -= 0.35;
    s -= D(p, q) * 0.004;
    if (s > bs) { bs = s; best = q; }
  }
  return best;
}
const flashFoes = (p, at, r = 14) => contactsFor(p, 4).filter(c => D(c, at) < r);
// 出手那一刻再定落点：附近有已知敌人就照他们，没有就按原计划扔
function aimFlash(p, at) {
  const cs = flashFoes(p, at);
  const q = cs.length ? flashSpot(p, cs, p) : null;
  if (q) G.v14.flAim++;
  return q || at;
}
// 进包点用的闪光：已知敌人优先，其次照离自己这边近的常见站位
function siteFlash(p, site, foes) {
  const near = foes.length ? foes : CLEAR_PTS[site].slice().sort((a, b) => travelDist(p, a) - travelDist(p, b)).slice(0, 4);
  return flashSpot(p, near, p) || (foes.length ? siteFlash(p, site, []) : null);
}
// v14.4 这颗现在扔会不会撞上队友：返回最多等几秒（0 = 可以扔），等不到就留着
function utilClash(p, u) {
  if (u.type === 'flash') { // 同一处刚有一颗闪光：等它的效果过了再扔，不叠在一起
    const hit = q => q.type === 'flash' && q.team === p.team && D(q, u.at) < 8;
    return G.projs.some(hit) || (G.utilLog || []).some(q => hit(q) && G.time - q.t < 1) ? 3 : 0;
  }
  if (u.type === 'molly') { // 不烧队友，v18.2 也不烧自己
    const r = UTIL.molly.r;
    return [p, ...matesOf(p)].some(m => D(m, u.at) < r + 0.6 || (m.task && m.task.pos && D(m.task.pos, u.at) < r && D(m, u.at) < 7)) ? 2 : 0;
  }
  return 0;
}
