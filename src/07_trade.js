// ======================= v12.3 补枪角度 =======================
// 能不能补上枪看的是角度，不是距离：队友被打的那一刻，我要么已经能看到击杀者，要么一两步就能拉出能看到他的角度。

// 从 m 出发，最少走多远能拉出看到 k 的角度（拉不出来返回 Infinity）
function tradeAngle(m, k) { const q = tradeAt(m, k); return q ? q.r : Infinity; }
// v18.10 补枪更快：刚看着队友倒下，知道凶手此刻在哪，准星提前压过去，拉到位直接开枪，不再重新反应。
// 只对凶手倒人时站的位置开；他已经挪走了，就打空，照常反应。
let TRADE_FAST = true;
const TR_STEP = 1.5, TR_FRESH = 0.8;
// 最近的、打得到他头的位置；mate = 一起补的队友要去的地方，和他错开
function tradeSpot(m, k, mate) {
  const k0 = P(k.x, k.y), ok = q => walkP(q.x, q.y) && headOut(q, k0) && bodyFits(m, q) && !inMolly(q) && !(mate && D(q, mate) < PP_SIDE);
  for (const r of [0.3, 0.5, 0.8, 1.1, 1.5, 2, 2.5]) for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, q = P(m.x + Math.cos(a) * r, m.y + Math.sin(a) * r); if (ok(q)) return q; }
  return null;
}
function tradeGo(p, tr) {
  tr.pf = true;
  const w = WEAPONS[p.weapon], k = P(tr.x, tr.y);
  if (!TRADE_FAST || G.time - tr.t0 > TR_FRESH || w.type === 'sniper' || p.mag < 3 || p.reloadUntil || D(p, k) > (isLow(p.weapon) ? LOW_FAR : 22) || headOut(p, k) || smokeBlocks(p.x, p.y, k.x, k.y)) return;
  const two = alive(p.team).find(m => m !== p && m.trade && m.trade.id === tr.id && m.trade.at && G.time - m.trade.t0 < TR_FRESH);
  const at = tradeSpot(p, k, two && two.trade.at);
  if (!at) return;
  if (two) G.v1810.tr2++;
  tr.at = at; tr.sw = null;
  p.pf = { q: k, a: ang(at, k) + rr(-1, 1) * 0.1 * (1 - p.st.aimD / 100), at, n: 2, t: G.time, why: '队友刚倒', hit: false, news: true, exact: true, tr: true };
}
// 几步之内能看到击杀者的位置
function tradeAt(m, k) {
  if (losGrid(m.x, m.y, k.x, k.y)) return { x: m.x, y: m.y, r: 0 };
  for (const r of [0.8, 1.5, 2.3, 3.2, 4.2]) {
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2, q = P(m.x + Math.cos(a) * r, m.y + Math.sin(a) * r);
      if (walkP(q.x, q.y) && clearLine(m.x, m.y, q.x, q.y) && losGrid(q.x, q.y, k.x, k.y)) return { x: q.x, y: q.y, r };
    }
  }
  return null;
}
