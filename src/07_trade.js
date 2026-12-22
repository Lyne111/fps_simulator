// ======================= v12.3 补枪角度 =======================
// 能不能补上枪看的是角度，不是距离：队友被打的那一刻，我要么已经能看到击杀者，要么一两步就能拉出能看到他的角度。

// 从 m 出发，最少走多远能拉出看到 k 的角度（拉不出来返回 Infinity）
function tradeAngle(m, k) {
  if (losGrid(m.x, m.y, k.x, k.y)) return 0;
  for (const r of [0.8, 1.5, 2.3, 3.2, 4.2]) {
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2, q = P(m.x + Math.cos(a) * r, m.y + Math.sin(a) * r);
      if (walkP(q.x, q.y) && clearLine(m.x, m.y, q.x, q.y) && losGrid(q.x, q.y, k.x, k.y)) return r;
    }
  }
  return Infinity;
}

// 首名突破者倒下时，按接收延迟逐次修正补枪角。报点尚未到达就先接近队友倒地的位置。
function entrySupport(br, ps) {
  const down = G.kills.findLast(k => k.entry && !k.traded && G.time - k.t < 2.5);
  if (!down || cmdOf(br, 'stall')) return;
  const ready = [];
  for (const p of ps) {
    const t = p.trade;
    if (!t || t.id !== down.k || t.t0 !== down.t || p.saving || p.planting || stalled(p) ||
        p.hp <= 35 || p.reBack || p.lowDuel || p.blindUntil > G.time || p.mag < 2 || canSeeAnyEnemy(p)) continue;
    const angle = tradeAngle(p, t);
    if (!Number.isFinite(angle) || G.time - down.t + angle / RULES.runSpeed > 2.5) continue;
    ready.push({ p, angle });
  }
  ready.sort((a,b) => a.angle - b.angle || D(a.p,a.p.trade) - D(b.p,b.p.trade));
  for (const { p, angle } of ready.slice(0, 2)) {
    if (p.id === G.spike.carrier && (angle || ps.length > 2)) continue;
    const t = p.trade;
    if (contactsFor(p, 2).filter(q => D(t,q) < 9).length > 2) continue;
    t.act = 'swing'; t.aimOnly = false;
    p.waitGrp = 0;
    p.utilReq = p.utilReq.filter(u => u.why !== 'exec' || u.time > G.time + 1);
  }
}
