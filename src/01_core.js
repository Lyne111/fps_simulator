// ======================= 核心工具 =======================
const DT = 1 / 30;
let rng = mulberry32(0);
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rr = (a, b) => a + (b - a) * rng();
const ri = (a, b) => Math.floor(a + (b - a + 1) * rng());
const pick = a => a[Math.floor(rng() * a.length)];
const chance = p => rng() < p;
function wpick(opts) {
  let s = 0;
  for (const o of opts) s += Math.max(0, o.w);
  if (s <= 0) return opts[0].v;
  let r = rng() * s;
  for (const o of opts) { r -= Math.max(0, o.w); if (r <= 0) return o.v; }
  return opts[opts.length - 1].v;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const D2 = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const ang = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
function adiff(a, b) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
const P = (x, y) => ({ x, y });
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
const fmtT = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
