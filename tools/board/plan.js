// 战术板的数据：一份战术 = 开局站位 + 最多三步。页面和 read.js 共用，只靠游戏核心，不碰画面
const ROLE = [['突', '突破手', 'entry'], ['控', '控场者', 'ctrl'], ['侦', '侦察者', 'init'], ['哨', '哨卫', 'sent'], ['狙', '狙击手', 'awp']];
const UK = { smoke: '烟', molly: '火', flash: '闪光', recon: '侦察', wire: '绊线', bomb: '下包' };
const MAXSTEP = 3, SIDE = { a: '攻方', d: '守方' }, stepName = k => k ? `第 ${k} 步` : '开局';
const whoName = id => SIDE[id[0]] + ROLE[id[1] - 1][1];
const newPlan = (map, name) => ({ kind: 'fps-board', v: 1, id: Date.now().toString(36) + Math.floor(performance.now() * 1000 % 1296).toString(36), map, name, tag: {}, steps: [{ t: '', p: {}, v: {}, u: [] }] });
const spawnOf = id => { const S = id[0] === 'a' ? ATK_SPAWN : DEF_SPAWN, q = S[(id[1] - 1) % S.length]; return [q.x, q.y]; };

function posAt(pl, id, k) { for (; k >= 0; k--) if (pl.steps[k].p[id]) return pl.steps[k].p[id]; return null; }
const idsOf = pl => Object.keys(pl.steps[0].p).sort();
// 落点：地面照放，矮墙可以踩，墙和箱子挪到最近的地面
function snap(x, y) {
  x = Math.min(MW - 0.5, Math.max(0.5, x)); y = Math.min(MH - 0.5, Math.max(0.5, y));
  if (walkP(x, y)) return [+x.toFixed(1), +y.toFixed(1)];
  if (onLow(x | 0, y | 0)) return [(x | 0) + 0.5, (y | 0) + 0.5];
  const n = nearestWalk(x, y); return [n[0] + 0.5, n[1] + 0.5];
}
const RT = new Map();
function routeOf(pl, id, k) { // 第 k 步他走的路：{ pts, len }，没动就是 null
  const a = k && posAt(pl, id, k - 1), b = posAt(pl, id, k), via = pl.steps[k].v[id]; if (!a || !b || (a[0] === b[0] && a[1] === b[1] && !via)) return null;
  const key = [pl.map, a, via, b].join('|'); let r = RT.get(key); if (r) return r;
  const o = [a], leg = (p, q) => { const f = findPath(P(...p), P(...q)) || []; for (const c of f) o.push([c.x, c.y]); const e = o[o.length - 1]; if (Math.hypot(e[0] - q[0], e[1] - q[1]) > 0.05) o.push(q); };
  if (via) { leg(a, via); leg(via, b); } else leg(a, b);
  let len = 0; for (let i = 1; i < o.length; i++) len += Math.hypot(o[i][0] - o[i - 1][0], o[i][1] - o[i - 1][1]);
  r = { pts: o, len }; if (RT.size > 4000) RT.clear(); RT.set(key, r); return r;
}
const secOf = r => r ? r.len / RULES.runSpeed : 0;
// 时间线：每一步从 t0 到 t1（秒），按跑步速度算，最远的人决定这一步多长
function timeline(pl) {
  let t = 0; return pl.steps.map((s, k) => { const go = {}; let d = 0; if (k) for (const id of idsOf(pl)) { go[id] = secOf(routeOf(pl, id, k)); d = Math.max(d, go[id]); } if (k) d = Math.max(d, 1); const o = { t0: t, t1: t + d, go }; t += d; return o; });
}
function alongRoute(r, d) { let i = 1; for (; i < r.pts.length; i++) { const [a, b] = [r.pts[i - 1], r.pts[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d <= l) { const f = l ? d / l : 0; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; } d -= l; } return r.pts[r.pts.length - 1]; }
function whereAt(pl, TL, id, t) {
  let k = TL.findIndex(s => t < s.t1); if (k < 0) k = TL.length - 1; if (!k) return posAt(pl, id, 0); const r = routeOf(pl, id, k); if (!r) return posAt(pl, id, k);
  const wait = pl.steps[k].sync ? TL[k].t1 - TL[k].t0 - TL[k].go[id] : 0; return alongRoute(r, Math.max(0, t - TL[k].t0 - wait) * RULES.runSpeed);
}
const bornAt = (u, k, TL) => u.w === 'go' ? TL[k].t0 : TL[k].t1;
const lastFor = k => k === 'smoke' || k === 'molly' ? UTIL[k].dur : k === 'flash' ? 0.8 : k === 'recon' ? 1.5 : 1e9;
// 一队一回合带得了几个
const STOCK = {}; for (const [, , r] of ROLE) for (const k in ROLES[r].util) STOCK[k] = (STOCK[k] || 0) + ROLES[r].util[k];
const usedOf = (pl, side, k) => pl.steps.reduce((n, s) => n + s.u.filter(u => u.s === side && u.k === k).length, 0);

const spotName = q => `${zoneName(q[0], q[1])} (${q[0]}, ${q[1]})${onLow(q[0] | 0, q[1] | 0) ? '，踩在矮墙上' : ''}`;
function nearGap(q) { let b = null; for (const s in MAP.gaps || {}) for (const g of MAP.gaps[s]) { const r = g.r, d = Math.hypot(q[0] - (r[0] + r[2]) / 2, q[1] - (r[1] + r[3]) / 2); if (d < 3.2 && (!b || d < b.d)) b = { d, n: `${s} 点${g.name || g.n || '缺口'}` }; } return b ? `，靠近${b.n}` : ''; }
// 写成人和 Claude 都能读的文字，最后一行是能原样读回来的数据
function describe(pl) {
  const TL = timeline(pl), L = [`【战术板】${pl.name} · ${MAP_NAME}`], nm = id => whoName(id) + (pl.tag[id] ? `（${pl.tag[id]}）` : '');
  pl.steps.forEach((s, k) => {
    L.push(`\n${stepName(k)}${k ? `（约 ${(TL[k].t1 - TL[k].t0).toFixed(1)} 秒，累计 ${TL[k].t1.toFixed(1)} 秒${s.sync ? '，近的人晚出发，同时到位' : ''}）` : ''}${s.t ? '：' + s.t : ''}`);
    const stay = []; for (const id of idsOf(pl)) { const r = k && routeOf(pl, id, k), b = posAt(pl, id, k); if (!k) L.push(`- ${nm(id)}：${spotName(b)}`); else if (!r) stay.push(nm(id)); else { const z = []; for (const q of r.pts) { const n = zoneName(q[0], q[1]); if (n !== '通道' && z[z.length - 1] !== n) z.push(n); } L.push(`- ${nm(id)}：走 ${secOf(r).toFixed(1)} 秒到 ${spotName(b)}${z.length > 2 ? '，路过 ' + z.slice(1, -1).join('、') : ''}${s.v[id] ? '（路线是手动拉的）' : ''}`); } }
    if (stay.length) L.push(`- 不动：${stay.join('、')}`);
    for (const u of s.u) L.push(`- ${SIDE[u.s]}${UK[u.k]}：${spotName([u.x, u.y])}${nearGap([u.x, u.y])}${k ? (u.w === 'go' ? '，动身时' : '，到位时') : ''}${u.n ? '，' + u.n : ''}`);
  });
  for (const sd of 'ad') for (const k in STOCK) { const n = usedOf(pl, sd, k); if (n > STOCK[k]) L.push(`\n注意：${SIDE[sd]}${UK[k]}放了 ${n} 个，一队只带 ${STOCK[k]} 个`); }
  return L.join('\n') + '\n\n数据：' + JSON.stringify(pl);
}
// 读回来：整段文字或纯 JSON 都行。只收认识的字段，不合规的直接报错
function readPlan(text) {
  const i = text.lastIndexOf('数据：{'); let o; try { o = JSON.parse(i < 0 ? text : text.slice(i + 3)); } catch (e) { throw Error('这段内容读不出战术，可能没有复制完整'); }
  if (!o || o.kind !== 'fps-board' || !Array.isArray(o.steps) || !o.steps.length) throw Error('这不是战术板的内容'); if (!Object.hasOwn(MAPS, o.map)) throw Error('这份战术用的地图这里没有');
  const xy = q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite) ? [Math.min(64, Math.max(0, q[0])), Math.min(54, Math.max(0, q[1]))] : null, str = (s, n) => typeof s === 'string' ? s.slice(0, n) : '', isId = id => /^[ad][1-5]$/.test(id);
  const pl = newPlan(o.map, str(o.name, 40) || '没起名的战术'); if (/^[a-z0-9]{4,24}$/.test(o.id)) pl.id = o.id; for (const id in o.tag || {}) if (isId(id)) pl.tag[id] = str(o.tag[id], 12);
  pl.steps = o.steps.slice(0, MAXSTEP + 1).map(s => { const r = { t: str(s.t, 200), p: {}, v: {}, u: [] }; if (s.sync) r.sync = 1; for (const f of ['p', 'v']) for (const id in s[f] || {}) if (isId(id) && xy(s[f][id])) r[f][id] = xy(s[f][id]);
    for (const u of Array.isArray(s.u) ? s.u : []) if (u && Object.hasOwn(UK, u.k) && xy([u.x, u.y])) { const [x, y] = xy([u.x, u.y]); r.u.push({ k: u.k, x, y, s: u.s === 'd' ? 'd' : 'a', w: u.w === 'go' ? 'go' : 'end', n: str(u.n, 40) }); } return r; });
  for (const s of pl.steps.slice(1)) for (const f of ['p', 'v']) for (const id in s[f]) if (!pl.steps[0].p[id]) delete s[f][id];
  return pl;
}
