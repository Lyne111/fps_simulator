// ======================= v12.3 补枪角度 =======================
// 能不能补上枪看的是角度，不是距离：队友被打的那一刻，我要么已经能看到击杀者，要么一两步就能拉出能看到他的角度。

// 从 m 出发，最少走多远能拉出看到 k 的角度（拉不出来返回 Infinity）
function tradeAngle(m, k) { const q = tradeAt(m, k); return q ? q.r : Infinity; }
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
