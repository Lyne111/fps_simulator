// 编辑器界面。视线、路程、架位都用游戏源码算
const $ = i => document.getElementById(i), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const OLD = 'fps-map-editor-1', KEY = 'fps-map-editor-2:', HALF = ['A', 'B'];
const MODES = [['terrain', '画地形'], ['zone', '刷区域'], ['box', '包点和出生区'], ['point', '关键点'], ['look', '看效果'], ['play', '试打']];
const TERR = [['.', '地面'], ['#', '墙'], ['x', '箱子'], ['-', '矮墙']];
const LAYERS = [['zones', '区域颜色'], ['names', '区域名'], ['boxes', '框'], ['points', '关键点'], ['front', '前点暴露'], ['time', '谁先到'], ['cross', '跨区视线'], ['holds', '守方架位']];
const BOX = [['plantA', 'A 下包区'], ['plantB', 'B 下包区'], ['frontA', 'A 前点'], ['frontB', 'B 前点'], ['gapA', 'A 缺口'], ['gapB', 'B 缺口'], ['atk', '攻方出生区'], ['def', '守方出生区'], ['contest', '必争区']];
const BOX_USE = {
  plantA: '能下包的范围，什么形状都行。涂到的地面都能下，墙、箱子和暗道不算。', frontA: '隔墙前面、攻方先打到的那一半，什么形状都行。两个点都标上才会用。',
  gapA: '隔墙上能过人的口。宽度不超过 4 格，一颗烟才封得住。', atk: '拖一块地面，会在里面自动排好 5 个人。', def: '拖一块地面，会在里面自动排好 5 个人。', contest: '双方开局值得去抢的地方。要整块落在一个区域里，名字跟着那个区域。',
};
BOX_USE.plantB = BOX_USE.plantA; BOX_USE.frontB = BOX_USE.frontA; BOX_USE.gapB = BOX_USE.gapA;
const ZCOL = { Asite: '#ff8a3c', Aback: '#ffd166', Alink: '#f25f8b', Amain: '#c8553d', Alobby: '#a47148', Awin: '#ff5fd0', Ashort: '#f7a1c4', Bsite: '#3c9dff', Bback: '#7ce0ff', Blink: '#7a6cff', Bmain: '#2563b8', Blobby: '#4f7396', Bgar: '#b07cff', Bshort: '#a9c1ff', midtop: '#8fd14f', mid: '#2fb67c', midbot: '#1f7f6b', dspawn: '#9aa7ad', aspawn: '#d0c7b0', Atun: '#ffe9a8', Btun: '#c2f1ff', midtun: '#d6f5b0', Amtun: '#e8a08f', Bmtun: '#8fb4ee' };

let DB = { cur: null, docs: {} }, S = { mode: 'terrain', t: '#', shape: 'rect', size: 1, op: '+', zone: 'Amain', box: 'plantA', look: 'eye', many: 8, on: { names: 1, boxes: 1 } };
const META = {}; // 每张图：t 上次改动的时间，file 文件名，sum 写进文件时的内容
const LAST = {}; // 每张图上次存进浏览器的内容
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const sumOf = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h + ':' + t.length; };
function takeDoc(o) { const d = readDoc(JSON.stringify(o.d)); DB.docs[d.id] = d; META[d.id] = { t: o.t || 0, file: o.file || '', sum: o.sum || '' }; LAST[d.id] = JSON.stringify(d); return d; }
// 每张图单独一条存档，两个页面同时开着也不会互相盖掉。第一次打开时把旧版存在一起的搬过来，旧的那份留着不删
try {
  const ui = read(KEY + 'ui'), old = ui ? null : read(OLD), o = ui || old || {};
  S = { ...S, ...o.S, on: { ...S.on, ...(o.S || {}).on } };
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(KEY + 'doc:')) try { takeDoc(read(k)); } catch (e) { /* 坏的一张不影响别的，也不删它 */ } }
  if (old) for (const id in old.docs) if (!DB.docs[id]) try { takeDoc({ d: old.docs[id] }); LAST[id] = ''; } catch (e) { /* 同上 */ }
  DB.cur = DB.docs[o.cur] ? o.cur : Object.keys(DB.docs)[0] || null;
} catch (e) { /* 没有存档 */ }
const uniq = n => { const b = n.replace(/ \d+$/, '').slice(0, 17), has = q => Object.values(DB.docs).some(d => d.name === q); if (!has(n)) return n; let i = 2; while (has(b + ' ' + i)) i++; return b + ' ' + i; };
if (!DB.cur) { const d = fromGame('mist', '雾林站'); DB.docs[d.id] = d; META[d.id] = { t: Date.now(), file: '', sum: '' }; DB.cur = d.id; }
const doc = () => DB.docs[DB.cur];
const HIST = {}, FILES = new Map(), hist = () => HIST[DB.cur] = HIST[DB.cur] || { u: [], r: [] }; // 撤销只在这次打开期间有效
let smk = [], fire = [], why = '', eye = null, pin = false, face = null, lows = null, tm = null, sight = [], holdsErr = '', chk = [], drag = null, pick = null, spot = null, view = { s: 1, x: 0, y: 0 }, saveT = 0, slowT = 0;
let toastT = 0, full = false;
function say(t, bad, act) { // act = [按钮上的字, 点了做什么]
  const o = $('toast'); clearTimeout(toastT); o.className = 'glass' + (bad ? ' bad' : ''); o.innerHTML = `<span>${esc(t)}</span>`; o.hidden = !t;
  if (act) { const b = document.createElement('button'); b.textContent = act[0]; b.onclick = () => { o.hidden = true; act[1](); }; o.append(b); }
  toastT = setTimeout(() => { o.hidden = true; }, act ? 12000 : bad ? 9000 : 4500);
}
const keep = () => { clearTimeout(saveT); saveT = setTimeout(flush, 300); };
function flush() {
  clearTimeout(saveT); saveT = 0;
  try {
    for (const id in DB.docs) { const t = JSON.stringify(DB.docs[id]); if (t === LAST[id]) continue; if (LAST[id]) META[id].t = Date.now(); localStorage.setItem(KEY + 'doc:' + id, `{"d":${t},"t":${META[id].t},"file":${JSON.stringify(META[id].file)},"sum":"${META[id].sum}"}`); LAST[id] = t; }
    localStorage.setItem(KEY + 'ui', JSON.stringify({ cur: DB.cur, S })); full = false;
  } catch (e) { if (!full) say('浏览器存不下了，请马上保存成文件', true); full = true; }
  state();
}
// 顶栏：这张图存好了没有，和文件差不差
const fileState = id => { const m = META[id]; return !m.file ? '还没存成文件' : m.sum === sumOf(JSON.stringify(DB.docs[id])) ? `和 ${m.file} 一致` : `改过，还没写进 ${m.file}`; };
function state() { $('hname').textContent = doc().name; const e = $('hstate'); e.className = full ? 'bad' : ''; e.textContent = full ? '浏览器存满了，没有存上' : `${saveT ? '正在保存' : '已自动保存'}，${fileState(DB.cur)}`; e.title = e.textContent; }
addEventListener('pagehide', () => { if (saveT) flush(); });
// 另一个页面改了图：换成新的；正在看的那张先记进撤销，点撤销就能要回自己的
addEventListener('storage', e => {
  if (!e.key || !e.key.startsWith(KEY + 'doc:')) return;
  const id = e.key.slice(KEY.length + 4), here = id === DB.cur;
  if (e.newValue === null) { if (here) { LAST[id] = ''; return say('另一个页面删掉了这张图。你在这里再改一笔，它就会重新存回来'); } delete DB.docs[id]; delete META[id]; delete LAST[id]; delete HIST[id]; return mapsUI(); }
  let o; try { o = JSON.parse(e.newValue); } catch (x) { return; }
  if (JSON.stringify(o.d) === JSON.stringify(DB.docs[id])) { META[id] = { t: o.t, file: o.file, sum: o.sum }; LAST[id] = JSON.stringify(o.d); return state(); }
  if (here && drag) drop(false);
  const mine = here && JSON.stringify(doc()); try { takeDoc(o); } catch (x) { return; }
  if (here) { const h = hist(); h.u.push(mine); h.r = []; pick = null; say('另一个页面改了这张图，这里已经换成新的。想要回这边的，点撤销'); }
  rebuild(); mapsUI();
});
// 每次改动：先记下改之前的样子
function edit(fn) {
  const h = hist(), was = JSON.stringify(doc()); fn(doc());
  if (JSON.stringify(doc()) === was) return false;
  h.u.push(was); if (h.u.length > 150) h.u.shift(); h.r = []; rebuild(); return true;
}
function step(from, to) { const h = hist(); if (!h[from].length || drag) return; h[to].push(JSON.stringify(doc())); DB.docs[DB.cur] = JSON.parse(h[from].pop()); pick = null; rebuild(); }

// ---------- 重算 ----------
function rebuild() {
  MAPS.edit = toGame(doc()); applyMapData('edit');
  pathCache.clear(); coverCache.clear(); buildWallCost(); buildControlStatic();
  tm = arrive(); lows = null; if (eye && !standAt(eye)) unEye();
  HOLDS = null; holdsErr = ''; panel(); draw(); keep();
  clearTimeout(slowT); slowT = setTimeout(slow, 200); // 慢的等手停下来再算
}
function slow() {
  if (drag) { slowT = setTimeout(slow, 200); return; }
  autoPoints(); sight = crossSight(); slowT = 0; chk = checklist(doc(), sight, why); navNow(); if (S.mode === 'play') panel(); checks(); layers(); draw();
}
// 关键点跟着地形重新推算；复制来的图不动，只给新加的必争区补上落脚位
function autoPoints() {
  const d = doc(), was = JSON.stringify([d.atkSpawn, d.defSpawn, d.sites, d.nav, d.contest, d.control, d.save, d.mid]); why = '';
  if (d.auto) why = applyDerived(d);
  else if (d.sites && d.contest.some(c => !c.atk)) d.contest = d.contest.map(c => c.atk ? c : footholds(c, tm.a, tm.d));
  if (JSON.stringify([d.atkSpawn, d.defSpawn, d.sites, d.nav, d.contest, d.control, d.save, d.mid]) === was && !d.auto) return;
  MAPS.edit = toGame(d); applyMapData('edit'); pathCache.clear(); HOLDS = null; holdsErr = '';
  if (pick && !getAt(d, pick.path)) pick = null;
  if (S.mode === 'point') panel(); keep();
}
function navNow() {
  if (HOLDS || !S.on.holds || holdsErr) return;
  if (!doc().nav || !doc().sites) { holdsErr = '还没有关键点，算不出守方架位。'; return; }
  try { buildNav(); } catch (e) { HOLDS = null; holdsErr = '地形还没画完，算不出守方架位。先处理左边红色的问题。'; }
}

// ---------- 画图 ----------
const cv = $('cv'), g = cv.getContext('2d');
let U = 10, OX = 0, OY = 0; // 一格多少像素，左上角偏移
// 画布铺满窗口，地图放在几块玻璃板中间：[左, 上, 右, 下] 各让出多少
const narrow = matchMedia('(max-width:1000px)'), inset = () => narrow.matches ? [0, 0, 0, 0] : [$('left').offsetWidth + 20, 78, $('right').offsetWidth + 20, 70];
const fitU = q => Math.min((cv.clientWidth - q[0] - q[2]) / MW, (cv.clientHeight - q[1] - q[3]) / MH) * 0.985; // 看全图时一格多少 CSS 像素
const FONT = '"PingFang SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
const cell = (x, y, c) => { g.fillStyle = c; g.fillRect(x, y, 1.03, 1.03); };
function label(t, x, y, size, col, bg) {
  g.font = `700 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (bg) { const w = g.measureText(t).width + size * 0.5; g.fillStyle = bg; g.fillRect(x - w / 2, y - size * 0.65, w, size * 1.3); }
  g.fillStyle = col; g.fillText(t, x, y);
}
const box = (r, col, t, dash) => { if (!r || r[2] <= r[0]) return; g.strokeStyle = col; g.lineWidth = 2.2 / fs0(); g.setLineDash(dash ? [0.7, 0.45] : []); g.strokeRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); g.setLineDash([]); if (t) label(t, (r[0] + r[2]) / 2, r[1] + 0.1, 12 / fs0(), '#fff', col); };
// 几块长方形合起来的外轮廓；字写在最上面那一行
function outline(R, col, t, dash) {
  if (R.length < 2) return box(R[0], col, t, dash);
  const has = (x, y) => R.some(r => x >= r[0] && x < r[2] && y >= r[1] && y < r[3]), top = R.reduce((a, b) => b[1] < a[1] ? b : a);
  g.strokeStyle = col; g.lineWidth = 2.2 / fs0(); g.setLineDash(dash ? [0.7, 0.45] : []); g.beginPath();
  for (const r of R) for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) {
    if (!has(x, y - 1)) { g.moveTo(x, y); g.lineTo(x + 1, y); } if (!has(x, y + 1)) { g.moveTo(x, y + 1); g.lineTo(x + 1, y + 1); }
    if (!has(x - 1, y)) { g.moveTo(x, y); g.lineTo(x, y + 1); } if (!has(x + 1, y)) { g.moveTo(x + 1, y); g.lineTo(x + 1, y + 1); }
  }
  g.stroke(); g.setLineDash([]); label(t, (top[0] + top[2]) / 2, top[1] + 0.1, 12 / fs0(), '#fff', col);
}
const fs0 = () => U / (window.devicePixelRatio || 1); // 一格多少 CSS 像素
let raf = 0; const draw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
function paint() {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1; if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const q = inset(); U = fitU(q) * dpr * view.s;
  OX = ((q[0] + w - q[2]) * dpr - MW * U) / 2 + view.x * dpr; OY = ((q[1] + h - q[3]) * dpr - MH * U) / 2 + view.y * dpr;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  g.setTransform(U, 0, 0, U, OX, OY); g.fillStyle = '#0d2b32'; g.fillRect(0, 0, MW, MH);
  const d = doc(), zon = S.on.zones || S.mode === 'zone', px = 1 / fs0();
  let pm = null; if (drag && drag.brush && S.mode === 'box') { const b = areaMask(d, 'plantB'); pm = areaMask(d, 'plantA').map((v, i) => v | b[i]); } // 正在刷：还没重算，直接看文档
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const c = d.rows[y][x], zi = d.zoneRows[y][x], i = y * MW + x;
    if (c === '#') { let e = false; for (const [dx, dy] of N8) { const r = d.rows[y + dy]; if (r && r[x + dx] && r[x + dx] !== '#') e = true; } if (e) cell(x, y, '#28545c'); if (zon && S.mode === 'zone' && zi !== '.') { g.globalAlpha = 0.22; cell(x, y, ZCOL[d.zones[ZROW_CH.indexOf(zi)].k]); g.globalAlpha = 1; } continue; }
    cell(x, y, (pm ? pm[i] : plantZ[i]) ? '#edcf9b' : spawnZ[i] ? '#cfcabd' : '#e4d3b1');
    if (S.on.time && tm) { const v = tm.a[i] - tm.d[i]; if (tm.a[i] < 1e6 || tm.d[i] < 1e6) cell(x, y, Math.abs(v) <= 1.2 ? 'rgba(176,23,122,.6)' : v < 0 ? `rgba(226,104,20,${clamp(0.2 - v / 14, 0.2, 0.75)})` : `rgba(38,96,190,${clamp(0.2 + v / 14, 0.2, 0.75)})`); }
    if (zon) { if (zi === '.') cell(x, y, '#e8341c'); else { g.globalAlpha = 0.62; cell(x, y, ZCOL[d.zones[ZROW_CH.indexOf(zi)].k]); g.globalAlpha = 1; } }
    if (c === 'x') { cell(x, y, '#8d5b34'); g.fillStyle = '#b27a49'; g.fillRect(x + 0.12, y + 0.12, 0.76, 0.76); }
    else if (c === '-') { g.fillStyle = '#9c8059'; g.fillRect(x, y + 0.3, 1, 0.4); }
  }
  if (S.mode !== 'look' || view.s > 1.6) { g.strokeStyle = S.mode === 'terrain' ? 'rgba(160,190,195,.16)' : 'rgba(60,60,40,.10)'; g.lineWidth = px * 0.8; g.beginPath(); for (let x = 0; x <= MW; x++) { g.moveTo(x, 0); g.lineTo(x, MH); } for (let y = 0; y <= MH; y++) { g.moveTo(0, y); g.lineTo(MW, y); } g.stroke(); }
  if (S.on.front) for (const k of HALF) { const o = frontSeen(k, smk, fire), bad = new Set(o.seen); for (const q of o.pl) { g.fillStyle = bad.has(q) ? '#d2371f' : '#1f7d57'; g.beginPath(); g.arc(q.x, q.y, 0.17, 0, 7); g.fill(); } }
  if (S.mode === 'look') paintLook(); if (S.mode === 'play') paintPlay();
  if (S.on.boxes || S.mode === 'box') {
    for (const k of HALF) { outline(areaRects(d, 'plant' + k), '#b8730c', k + ' 下包区'); outline(d.front[k], '#c23b22', k + ' 前点', true); d.gaps[k].forEach(o => box(o.r, '#0c7d8f', o.name)); }
    box(d.spawnRects.atk, '#7c4a2a', '攻方出生'); box(d.spawnRects.def, '#2b5c9e', '守方出生'); d.contest.forEach(c => box(c.r, '#b0177a', '必争 ' + c.n, true));
  }
  if (S.on.cross) for (const c of sight) if (c.bad || c.pr >= 0.003) { g.strokeStyle = c.bad ? 'rgba(214,40,24,.9)' : 'rgba(30,80,90,.45)'; g.lineWidth = c.bad ? 0.2 : 0.09; g.beginPath(); g.moveTo(c.far[0].x, c.far[0].y); g.lineTo(c.far[1].x, c.far[1].y); g.stroke(); }
  if (S.on.holds && HOLDS) paintHolds();
  if (S.on.names) d.zones.forEach((z, i) => { const L = WALK.filter(w => zoneOf[w.k] === i); if (!L.length) return; const c = P(L.reduce((s, w) => s + w.x, 0) / L.length, L.reduce((s, w) => s + w.y, 0) / L.length), q = L.reduce((a, b) => D(a, c) <= D(b, c) ? a : b); label(z.n, q.x, q.y, 13 * px, '#fff', 'rgba(10,34,39,.78)'); });
  if (S.on.points || S.mode === 'point') paintPoints(px);
  if (drag && drag.r) { const r = drag.r; g.fillStyle = 'rgba(255,157,46,.4)'; g.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); g.strokeStyle = '#ff9d2e'; g.lineWidth = 2 * px; g.strokeRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); label(`${r[2] - r[0]}×${r[3] - r[1]}`, r[2], r[1] - 10 * px, 13 * px, '#fff', '#2a1600'); }
  if (spot) { g.strokeStyle = '#ff2f12'; g.lineWidth = 4 * px; g.beginPath(); g.arc(spot.x, spot.y, 1.6, 0, 7); g.stroke(); }
}
// 阵亡热点：按格子累加；卡住的位置画红叉
function paintPlay() {
  const o = Trial.sum(), H = [{}, {}]; let top = 1;
  for (const [x, y, s] of o.death) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const i = ((y | 0) + dy) * MW + (x | 0) + dx, v = H[s][i] = (H[s][i] || 0) + (dx || dy ? 0.5 : 1); top = Math.max(top, v); }
  for (const s of [0, 1]) if (S.dead !== (s ? 'def' : 'atk')) for (const i in H[s]) if (walk(i % MW, (i / MW) | 0)) cell(i % MW, (i / MW) | 0, `rgba(${s ? '214,72,20' : '30,92,200'},${(0.08 + 0.72 * Math.sqrt(H[s][i] / top)).toFixed(2)})`);
  g.lineWidth = 0.28; g.lineCap = 'round';
  for (const q of o.stuck) { g.strokeStyle = '#c80f3c'; g.beginPath(); g.moveTo(q.x - 0.6, q.y - 0.6); g.lineTo(q.x + 0.6, q.y + 0.6); g.moveTo(q.x + 0.6, q.y - 0.6); g.lineTo(q.x - 0.6, q.y + 0.6); g.stroke(); }
  g.lineCap = 'butt';
}
// 看视野：鼠标移到哪格就看哪格；点一下钉住（pin），按住拖动转向（face，null = 自动朝最开阔的方向）
const standAt = p => walkP(p.x, p.y) || onLow(p.x | 0, p.y | 0), mid05 = p => P((p.x | 0) + 0.5, (p.y | 0) + 0.5);
function unEye() { eye = null; pin = false; face = null; }
const facing = () => face === null ? bestFace(eye, smk) : face;
const view1 = () => eyeView(eye, facing(), smk, lows || (lows = genPerches()));
function paintLook() {
  if (eye) {
    const V = view1(), a = facing(), on = new Set(V.on.map(w => w.k)), off = new Set(V.off.map(w => w.k)), me = (eye.y | 0) * MW + (eye.x | 0);
    for (const w of WALK) if (!on.has(w.k) && w.k !== me) { g.fillStyle = off.has(w.k) ? 'rgba(8,28,33,.3)' : 'rgba(8,28,33,.66)'; g.fillRect(w.k % MW, (w.k / MW) | 0, 1.03, 1.03); }
    for (const w of V.on) cell(w.k % MW, (w.k / MW) | 0, 'rgba(255,214,64,.3)');
    if (onLow(eye.x | 0, eye.y | 0)) for (const w of V.on.concat(V.off)) cell(w.k % MW, (w.k / MW) | 0, headOnly(w, eye) ? 'rgba(40,190,120,.5)' : 'rgba(235,130,40,.45)');
    for (const w of V.low) { g.strokeStyle = w.on ? '#d2371f' : 'rgba(210,55,31,.45)'; g.lineWidth = 0.18; g.strokeRect((w.x | 0) + 0.1, (w.y | 0) + 0.1, 0.8, 0.8); }
    g.strokeStyle = '#0f7fa8'; g.lineWidth = 0.16; g.setLineDash([0.7, 0.45]); g.beginPath(); g.arc(eye.x, eye.y, RULES.stepRadius, 0, 7); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(15,127,168,.35)'; g.beginPath(); g.moveTo(eye.x, eye.y); g.arc(eye.x, eye.y, 2.4, a - FOV_HALF, a + FOV_HALF); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(eye.x, eye.y); g.lineTo(eye.x + Math.cos(a) * 3.2, eye.y + Math.sin(a) * 3.2); g.stroke();
    g.fillStyle = pin ? '#0f7fa8' : '#fff'; g.strokeStyle = pin ? '#fff' : '#0f7fa8'; g.lineWidth = 0.18; g.beginPath(); g.arc(eye.x, eye.y, 0.5, 0, 7); g.fill(); g.stroke();
  }
  for (const m of fire) { for (const w of WALK) if (D(w, m) < UTIL.molly.r) cell(w.x - 0.5, w.y - 0.5, 'rgba(232,74,20,.72)'); g.strokeStyle = '#8f2408'; g.lineWidth = 0.14; g.beginPath(); g.arc(m.x, m.y, UTIL.molly.r, 0, 7); g.stroke(); }
  for (const s of smk) { g.fillStyle = 'rgba(214,226,236,.9)'; g.beginPath(); g.arc(s.x, s.y, UTIL.smoke.r * 0.9, 0, 7); g.fill(); g.strokeStyle = '#7f98a6'; g.lineWidth = 0.1; g.stroke(); }
}
const TIER = { front: '#d2371f', back: '#1f5fb8', cross: '#1f7d57' };
function paintHolds() {
  const L = [...HOLDS.mid]; for (const k of HALF) L.push(...HOLDS[k].main, ...HOLDS[k].link, ...HOLDS[k].cross, ...HOLDS[k].both.deep);
  for (const h of L) { const c = TIER[h.tier] || '#777', a = ang(h, h.aim); g.strokeStyle = c; g.lineWidth = 0.16; g.beginPath(); g.moveTo(h.x, h.y); g.lineTo(h.x + Math.cos(a) * 1.5, h.y + Math.sin(a) * 1.5); g.stroke(); g.fillStyle = c; g.beginPath(); g.arc(h.x, h.y, 0.42, 0, 7); g.fill(); }
}
function paintPoints(px) {
  const d = doc(), r = clamp(6 * px, 0.3, 0.6); let sel = null;
  for (const q of pointList(d)) {
    const p = xy(getAt(d, q.path)), ok = walkP(p.x, p.y), me = !fixed(q.path) && isMan(d, q); if (pick && pick.path === q.path) { sel = q; continue; }
    g.fillStyle = GRP[q.g][1]; g.strokeStyle = !ok ? '#ff2f12' : me ? '#fff' : '#0a2227'; g.lineWidth = (ok && !me ? 1.5 : 3) * px; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill(); g.stroke();
  }
  if (!sel) return;
  const p = xy(getAt(d, sel.path)), a = sel.aim && xy(getAt(d, sel.aim));
  if (a) { g.strokeStyle = '#fff'; g.lineWidth = 3 * px; g.setLineDash([0.5, 0.3]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(a.x, a.y); g.stroke(); g.setLineDash([]); g.fillStyle = '#0a2227'; g.strokeStyle = '#fff'; g.beginPath(); g.arc(a.x, a.y, r, 0, 7); g.fill(); g.stroke(); }
  g.fillStyle = GRP[sel.g][1]; g.strokeStyle = '#fff'; g.lineWidth = 3 * px; g.beginPath(); g.arc(p.x, p.y, r * 1.4, 0, 7); g.fill(); g.stroke();
  label(sel.n, p.x, p.y - 20 * px, 13 * px, '#fff', '#0a2227');
}

// ---------- 左右两栏 ----------
const seg = (list, on, a) => `<div class="seg" data-s="${a}">${list.map(([k, n, x]) => `<button data-${a}="${k}" aria-pressed="${on === k}">${x || ''}${n}</button>`).join('')}</div>`;
const chips = (list, on, a) => `<div class="row">${list.map(([k, n, c]) => `<button data-${a}="${k}" aria-pressed="${on === k}"><span class="dot" style="--d:${c}"></span>${n}</button>`).join('')}</div>`;
const ico = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const MICO = { terrain: 'M4 20h16M6 20V9h5v11M13 20v-7h5v7', zone: 'M4 5h9v7H4zM13 9h7v10H9v-7', box: 'M5 9V5h4M15 5h4v4M19 15v4h-4M9 19H5v-4', point: 'M12 21s6-6 6-11a6 6 0 0 0-12 0c0 5 6 11 6 11zM12 10v.01', look: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 12v.01', play: 'M8 5l11 7-11 7z' };
const MAT = { '.': '#e4d3b1', '#': '#28545c', x: 'linear-gradient(135deg,#b27a49 45%,#8d5b34 46%)', '-': 'linear-gradient(#e4d3b1 30%,#9c8059 31% 69%,#e4d3b1 70%)' };
const BCOL = { plant: '#ffb03d', front: '#ff6a4d', gap: '#3fd0e6', atk: '#c98a5e', def: '#6fa8f5', contest: '#ff5cc4' };
// 选中的那块滑过去
const WAS = {}, calm = matchMedia('(prefers-reduced-motion:reduce)');
function thumbs() {
  for (const e of document.querySelectorAll('.seg')) {
    const b = e.querySelector('[aria-pressed=true]'), k = e.dataset.s, was = WAS[k]; if (!b) { delete WAS[k]; continue; }
    const now = [b.offsetLeft, b.offsetTop, b.offsetWidth, b.offsetHeight], t = document.createElement('i'); t.className = 'thumb'; t.style.cssText = `left:${now[0]}px;top:${now[1]}px;width:${now[2]}px;height:${now[3]}px`; e.prepend(t);
    if (was && !calm.matches && was.join() !== now.join()) t.animate([{ left: was[0] + 'px', top: was[1] + 'px', width: was[2] + 'px' }, { left: now[0] + 'px', top: now[1] + 'px', width: now[2] + 'px' }], { duration: 280, easing: 'cubic-bezier(.3,1.25,.5,1)' });
    WAS[k] = now;
  }
}
const sec = v => v < 1e6 ? v.toFixed(1) + ' 秒' : '到不了';
const shapes = () => `<h2 style="margin-top:14px">怎么画</h2>${seg([['rect', '拖长方形'], ['brush', '刷子']], S.shape, 'shape')}` + (S.shape === 'brush' ? `<p style="margin:10px 0 5px">刷子大小</p><div>${seg([[1, '1 格'], [2, '2 格'], [3, '3 格'], [5, '5 格']], +S.size, 'size')}</div>` : '');
// 下包区和前点：逐格涂或擦，和刷地形一样
const byCell = () => S.mode === 'box' && /^(plant|front)/.test(S.box);
function areaHtml(d) {
  const m = areaMask(d, S.box), n = WALK.filter(w => m[w.k]).length;
  return `${seg([['+', '涂上'], ['-', '擦掉']], S.op, 'op')}${shapes()}<div class="item" style="margin-top:10px"><span>现在有 ${n} 格地面</span><button data-empty="${S.box}" class="quiet del" ${areaRects(d, S.box).length ? '' : 'disabled'}>全部清掉</button></div>`;
}
function toolHtml() {
  const d = doc();
  if (S.mode === 'terrain') return `<h2>画什么</h2>${seg(TERR.map(([k, n]) => [k, n, `<span class="mat" style="background:${MAT[k]}"></span>`]), S.t, 't')}${shapes()}<p class="mute" style="margin-top:8px">墙和箱子挡视线、挡子弹。矮墙看得穿也打得穿；紧挨着箱子的矮墙，选手会踩上去隔着箱子架枪。最外一圈固定是墙。</p><h2 style="margin-top:14px">左右对称</h2><div class="row"><button data-mir="w">左半边复制到右边</button><button data-mir="e">右半边复制到左边</button></div><p class="mute" style="margin-top:8px">地形、区域、下包区、前点和缺口一起翻过去，A 和 B 对调。自动推算的关键点会跟着变，手动改过的不动。</p>`;
  if (S.mode === 'zone') {
    const cnt = {}; WALK.forEach(w => { const z = zoneOf[w.k]; if (z >= 0) cnt[ZONES[z].k] = (cnt[ZONES[z].k] || 0) + 1; }); const none = WALK.filter(w => zoneOf[w.k] < 0).length;
    return `<h2>刷哪个区域</h2><p class="mute">AI 靠区域知道哪里是哪里。选一个再到图上刷，名字可以改，显示在解说和语音里。右边是格子数。</p>${ROLES.map(r => { const z = d.zones.find(q => q.k === r.k); return `<div class="z"><button data-zone="${r.k}" aria-pressed="${S.zone === r.k}" title="${r.use}" style="--c:color-mix(in srgb,${ZCOL[r.k]} 72%,#fff)"><span class="dot" style="--d:${ZCOL[r.k]}"></span>${r.t}</button><input type="text" data-zn="${r.k}" maxlength="8" value="${esc(z ? z.n : r.n)}" aria-label="${r.t}的名字"><small>${cnt[r.k] || (r.opt ? '可以没有' : '没刷')}</small></div>`; }).join('')}<p>${esc(ROLE[S.zone] ? ROLE[S.zone].use : '')}</p><div class="row"><button data-zone="" aria-pressed="${!S.zone}">擦掉区域</button><button id="fillz" ${none ? '' : 'disabled'}>没名字的地面归到最近的区域（${none} 格）</button></div>${shapes()}`;
  }
  if (S.mode === 'box') {
    const k = S.box.slice(-1), area = byCell() ? areaHtml(d) : '';
    const gap = S.box.startsWith('gap') ? d.gaps[k].map((o, i) => `<div class="item"><input type="text" data-gn="${k}.${i}" value="${esc(o.name)}" maxlength="8" aria-label="缺口名字"><button data-del="gaps.${k}.${i}" class="quiet del">删掉</button></div>`) : [];
    const ct = S.box === 'contest' ? d.contest.map((o, i) => `<div class="item"><span>${esc(o.n)}</span><button data-del="contest.${i}" class="quiet del">删掉</button></div>`) : [];
    return `<h2>画什么</h2>${chips(BOX.map(([k, n]) => [k, n, BCOL[k.replace(/[AB]$/, '')]]), S.box, 'box')}<p class="mute" style="margin-top:8px">${BOX_USE[S.box]}</p>${area}${[...gap, ...ct].join('')}`;
  }
  if (S.mode === 'point') {
    const L = pointList(d), q = pick && L.find(o => o.path === pick.path);
    return `<h2>关键点</h2>` + (d.sites ? `<p class="mute">AI 要用的位置。按住拖动；选中后有瞄准方向的，会多出一个黑点，也能拖。白圈是手动改过的，红圈的站不了人，要挪开。</p>` : `<p>${esc(why || '还没有入口、集合点、回防口这些位置。')}</p>`) + autoHtml(d, q) + `<p>${Object.values(GRP).map(([n, c]) => `<span style="white-space:nowrap"><span class="key" style="background:${c}"></span>${n}</span> `).join('')}</p>` + (q ? `<p><b>${esc(q.n)}</b>（${xy(getAt(d, q.path)).x}, ${xy(getAt(d, q.path)).y}）${isMan(d, q) ? '，手动改过' : d.auto ? '，自动推算' : ''}</p>` : '');
  }
  if (S.mode === 'play') return playHtml();
  return `<h2>选手视野和道具</h2>${seg([['eye', '看视野'], ['smoke', '放烟'], ['fire', '放火']], S.look, 'look')}<p class="mute" style="margin-top:8px">${{ eye: '鼠标移到哪一格，就看站在那里的选手能看到什么。点一下钉住，按住往外拖可以转向，按 Esc 松开。<br>黄色：现在看得到，面前约 110 度。<br>浅灰：没有东西挡，转过去才看得到。<br>深色：被墙、箱子或烟挡住。<br>红框：踩在这格矮墙上的人会被看到。<br>虚线圈：能听到跑步声的范围，墙挡不住。', smoke: '点一下放一颗，点已有的烟就收掉。大小和游戏里一样。', fire: `点一下放一颗，点已有的火就收掉。火烧 ${UTIL.molly.dur} 秒，圈里站不了人；火不挡视线。` }[S.look]}</p><div class="row"><button id="clr" ${smk.length || fire.length ? '' : 'disabled'}>收掉所有烟和火</button></div>`;
}
const pct = (a, n) => n ? (a / n * 100).toFixed(0) + '%' : '—', mins = s => s < 90 ? Math.max(1, Math.round(s)) + ' 秒' : (s / 60).toFixed(1) + ' 分钟';
const stuckTxt = q => `${zoneName(q.x, q.y)} (${q.x | 0}, ${q.y | 0})：${q.atk ? '攻方' : '守方'}${q.who}，${q.what || '没有任务'}${q.to ? `，要去 (${q.to[0] | 0}, ${q.to[1] | 0})` : ''}。第 ${q.seed} 场第 ${q.round} 回合 ${q.sec} 秒`;
function playHtml() {
  const o = Trial.sum(), old = Trial.key && Trial.key !== Trial.keyOf(doc()), done = Trial.got.length - (Trial.base || 0), live = Object.entries(Trial.live), se = o.n ? Math.sqrt(o.win / o.n * (1 - o.win / o.n) / o.n) * 100 : 0;
  const part = done + live.reduce((s, [, r]) => s + Math.min(0.95, r / 22), 0), left = Trial.on && part > 0.3 ? (Date.now() - Trial.t0) / 1000 / part * (Trial.want - part) : 0, bad = !doc().nav || chk.some(c => c.lv === 2);
  const run = Trial.on ? `<p>打完 ${done} / ${Trial.want} 场${live.length ? '，正在打：' + live.map(([s, r]) => `第 ${s} 场第 ${r || 1} 回合`).join('、') : ''}${left ? `。大约还要 ${mins(left)}` : ''}</p><progress max="${Trial.want}" value="${part.toFixed(2)}" style="width:100%"></progress><div class="row" style="margin-top:8px"><button id="halt">停下</button></div>`
    : `${seg([[4, '4 场'], [8, '8 场'], [16, '16 场'], [30, '30 场']], +S.many, 'many')}<div class="row" style="margin-top:8px"><button class="main" id="go" ${bad ? 'disabled' : ''}>${o.m && !old ? `再打 ${S.many} 场` : '开始试打'}</button></div>${bad ? '<p style="margin-top:8px">先处理左边红色的问题，才能试打。</p>' : ''}`;
  const res = !o.m ? '' : `<h2 style="margin-top:14px">${o.m} 场，${o.n} 回合</h2>${old ? '<p style="color:var(--bad)">地图改过了，这是改之前的结果。</p>' : ''}
<div class="nums"><div><b>${pct(o.win, o.n)}</b>进攻胜率</div><div><b>${pct(o.plant, o.n)}</b>下包率</div><div><b>${pct(o.time, o.n)}</b>超时</div><div><b>${o.stuck.length}</b>卡住</div></div>
<p>进攻胜率的误差约 ±${se.toFixed(0)} 个百分点${o.n < 1000 ? '。场数少，适合找卡住和走不通的地方，别拿来判断攻守平衡' : ''}。</p>${doc().auto ? '<p>这张图的关键点是自动推算的，进攻胜率可能偏低。</p>' : ''}
<h2>谁倒在哪里</h2>${seg([['', '两边都看'], ['atk', '只看攻方'], ['def', '只看守方']], S.dead || '', 'dead')}<p class="mute" style="margin-top:8px">橙色是攻方阵亡，蓝色是守方阵亡，越深越多。点地图看那附近的人数。</p>
${o.stuck.length ? `<h2>卡住的地方</h2><ul class="list">${o.stuck.slice(0, 30).map((q, i) => `<li><button data-stk="${i}">${esc(stuckTxt(q))}</button></li>`).join('')}</ul>${o.stuck.length > 30 ? `<p>还有 ${o.stuck.length - 30} 处，在图上看红叉。</p>` : ''}` : ''}`;
  return `<h2>批量试打</h2><p class="mute">在后台打整场比赛，不影响画图。同一张图从第 1 场打起，结果每次都一样。</p>${Trial.err ? `<p style="color:var(--bad)">${esc(Trial.err)}</p>` : ''}${run}${res}`;
}
function startTrial() {
  if (slowT) { clearTimeout(slowT); slow(); } if (!doc().nav || chk.some(c => c.lv === 2)) return panel();
  const t = $('app').textContent, part = k => t.slice(t.indexOf('/*[' + k + '*/'), t.indexOf('/*' + k + ']*/'));
  Trial.start(copy(doc()), +S.many, [part('core'), '{', part('doc'), part('play'), 'playWorker(); }'].join('\n'), trialTick); trialTick();
}
let tickT = 0; // 每秒最多重画一次右栏，免得按钮点不中
function trialTick() { if (S.mode === 'play' && !tickT) tickT = setTimeout(() => { tickT = 0; if (S.mode === 'play') { panel(); draw(); } }, Trial.on ? 900 : 0); }
const isMan = (d, q) => !!(d.man[q.path] || (q.aim && d.man[q.aim])), fixed = p => /^(atkSpawn|defSpawn|gaps)\./.test(p); // 出生点和缺口跟着框走，不推算
function autoHtml(d, q) {
  const n = Object.keys(d.man).filter(p => !fixed(p)).length, one = q && !fixed(q.path) && (d.auto ? isMan(d, q) : true);
  return `<p>${d.auto ? `画图时会自动重新推算${n ? '，手动改过的不动' : ''}。` : '这张图用的是原来标好的位置，改地形不会跟着变。'}</p><div class="row" style="margin-bottom:8px">${one ? '<button id="auto1">这个点改回自动</button>' : ''}${!d.auto || n ? `<button id="autoall">${d.auto ? '全部改回自动' : '全部重新推算'}</button>` : ''}</div>`;
}
function backToAuto(q) {
  const d0 = doc(); if (!q) { edit(d => { d.auto = true; dropMan(d, ''); }); return say('关键点会全部重新推算，不满意可以撤销'); }
  if (d0.auto) { edit(d => { delete d.man[q.path]; if (q.aim) delete d.man[q.aim]; }); return say(`${q.n} 改回自动推算`); }
  const t = copy(d0); t.man = {}; MAPS.edit = toGame(d0); applyMapData('edit'); const o = derive(t); MAPS.edit = toGame(d0); applyMapData('edit');
  if (o.err || !getAt(o, q.path)) return say(o.err || '这个点没有自动结果，原来的位置没动', true);
  edit(d => { for (const p of [q.path, q.aim]) if (p && getAt(o, p)) { putAt(d, p, xy(getAt(o, p))); delete d.man[p]; } }); say(`${q.n} 换成了推算的位置`);
}
function panel() {
  const a = document.activeElement, foc = a && a.dataset && Object.entries(a.dataset).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join(''), d = doc();
  document.body.dataset.m = S.mode;
  $('modes').innerHTML = MODES.map(([k, n]) => `<button data-mode="${k}" aria-pressed="${S.mode === k}">${ico(MICO[k])}${n}</button>`).join('');
  $('tool').innerHTML = toolHtml();
  if (a !== $('dname')) $('dname').value = d.name; if (a !== $('ddesc')) $('ddesc').value = d.desc;
  const h = hist(); $('undo').disabled = !h.u.length; $('redo').disabled = !h.r.length;
  layers(); checks(); thumbs(); state(); if (S.mode !== 'play' || !Trial.got.length) sayEye();
  if (foc) { const n = document.querySelector(foc); if (n) n.focus(); }
}
function layers() {
  $('layers').innerHTML = LAYERS.map(([k, n]) => `<button data-l="${k}" aria-pressed="${!!S.on[k]}">${n}</button>`).join('');
  const L = [];
  if (S.on.front) L.push('绿点安全，红点会被守方那边看到：' + HALF.map(k => { const o = frontSeen(k, smk, fire); return `${k} 点 ${o.pl.length ? (o.frac * 100).toFixed(0) + '%' : '还没有前点'}`; }).join('，') + '。放烟、放火会跟着变。');
  if (S.on.time) L.push('橙色攻方先到，蓝色守方先到，紫红色相差不到 1.2 秒。按从出生点直接跑过去算。');
  if (S.on.cross) L.push('红线是不相邻却能互相看穿的区域，细线是只露出一条缝的。');
  if (S.on.holds) L.push(holdsErr || '守方架位由游戏自动算：红色前点，蓝色后点，绿色过点，灰色裸位。');
  if (S.on.zones || S.mode === 'zone') L.push('大红色的地面还没有区域名。');
  $('lnote').innerHTML = L.map(t => `<p>${t}</p>`).join('');
}
function checks() {
  const bad = chk.filter(c => c.lv === 2).length;
  $('chkT').textContent = !chk.length ? '检查：没有问题' : `检查：${bad ? bad + ' 处要改' : '没有必须改的'}${chk.length - bad ? `，${chk.length - bad} 条提醒` : ''}`;
  $('chk').innerHTML = chk.map((c, i) => `<li>${c.at ? `<button data-chk="${i}" class="lv${c.lv}">${esc(c.t)}</button>` : `<p class="${c.lv === 2 ? '' : 'mute'}"${c.lv === 2 ? ' style="color:var(--bad)"' : ''}>${esc(c.t)}</p>`}</li>`).join('');
}
let over = null;
function sayEye() {
  if (S.mode === 'look' && eye) {
    const V = view1(), all = V.on.length + V.off.length, i = (eye.y | 0) * MW + (eye.x | 0), at = `（${eye.x | 0}, ${eye.y | 0}）`;
    const names = L => { const c = {}; for (const w of L) { const n = zoneName(w.x, w.y); c[n] = (c[n] || 0) + 1; } return Object.entries(c).filter(q => q[1] >= 3).sort((a, b) => b[1] - a[1]).map(q => q[0]).join('、') || '只有脚边'; };
    const lo = V.low.filter(w => w.on), lowTxt = lo.length ? `看得到矮墙上的人 ${lo.length} 处${lo.some(w => w.head) ? `，其中 ${lo.filter(w => w.head).length} 处只露头` : ''}。` : '', sees = `面前看得到 ${V.on.length} 格：${names(V.on)}。转一圈共 ${all} 格。${lowTxt}`;
    if (onLow(eye.x | 0, eye.y | 0)) { const T = V.on.concat(V.off), h = T.filter(w => headOnly(w, eye)).length, ok = lows.some(q => D(q, eye) < 0.1); $('say').textContent = `踩上矮墙${at}：${sees}绿色 ${h} 格的人只看得到你的头，橙色 ${all - h} 格能打你全身。${ok ? '' : '选手不会用这里：隔着箱子能看到的地方太少，或者旁边没有地面能上来。'}`; return; }
    const me = zoneName(eye.x, eye.y), near = names(WALK.filter(w => D(w, eye) < RULES.stepRadius && zoneName(w.x, w.y) !== me));
    $('say').textContent = `${me}${at}：${sees}听得到 ${near === '只有脚边' ? '只有这里' : near} 的脚步。攻方 ${sec(tm.a[i])} 到，守方 ${sec(tm.d[i])} 到。`; return;
  }
  if (S.mode === 'play') { $('say').textContent = '试打完以后，点地图看那附近倒下了多少人。'; return; }
  if (S.mode === 'look') { $('say').textContent = S.look === 'eye' ? '鼠标移到任意一格，看站在那里的选手能看到什么。' : '点地图放下，再点一下收掉。'; return; }
  if (!over) { $('say').textContent = '鼠标移到地图上，这里会显示坐标和区域。'; return; }
  const i = over.y * MW + over.x, c = doc().rows[over.y][over.x];
  $('say').textContent = `(${over.x}, ${over.y}) ${TERR.find(t => t[0] === c)[1]}${c === '#' ? '' : `，${zoneName(over.x, over.y)}${c === '.' ? `，攻方 ${sec(tm.a[i])} 到，守方 ${sec(tm.d[i])} 到` : ''}`}`;
}

// ---------- 鼠标 ----------
const world = e => { const r = cv.getBoundingClientRect(), k = cv.width / r.width; return P(((e.clientX - r.left) * k - OX) / U, ((e.clientY - r.top) * k - OY) / U); };
const inn = p => P(clamp(p.x, 0, MW - 0.01), clamp(p.y, 0, MH - 0.01));
const rectOf = (a, b) => [Math.max(1, Math.min(a.x, b.x) | 0), Math.max(1, Math.min(a.y, b.y) | 0), Math.min(MW - 1, (Math.max(a.x, b.x) | 0) + 1), Math.min(MH - 1, (Math.max(a.y, b.y) | 0) + 1)];
let space = false;
function putRect(d, r, hit) { // 画地形、刷区域、涂下包区和前点
  if (byCell()) { paintArea(d, S.box, r, S.op !== '-'); return; }
  const zi = S.mode === 'zone' && S.zone ? zoneIdx(d, S.zone) : -1, ch = S.mode === 'zone' ? (zi < 0 ? '.' : ZROW_CH[zi]) : S.t, R = S.mode === 'zone' ? d.zoneRows : d.rows;
  for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) { if (R[y][x] === ch) continue; if (S.mode === 'zone') { hit.add(ZROW_CH.indexOf(R[y][x])); hit.add(zi); } setCell(R, x, y, ch); }
}
const dab = p => { const n = +S.size, o = (n - 1) / 2; return rectOf(P(p.x - o, p.y - o), P(p.x - o + n - 1, p.y - o + n - 1)); };
function near(p) { // 鼠标附近的关键点；先看选中那个的瞄准点
  const d = doc(), R = Math.max(0.7, 10 / fs0());
  if (pick && pick.aim && getAt(d, pick.aim) && D(xy(getAt(d, pick.aim)), p) < R) return { q: pick, path: pick.aim };
  let b = null, bd = R; for (const q of pointList(d)) { const v = D(xy(getAt(d, q.path)), p) - (pick && pick.path === q.path ? 0.3 : 0); if (v < bd) { bd = v; b = q; } }
  return b && { q: b, path: b.path };
}
cv.addEventListener('pointerdown', e => {
  if (drag) return;
  spot = null; const w = world(e), p = inn(w); cv.focus({ preventScroll: true });
  if (e.button === 1 || (e.button === 0 && space)) { drag = { pan: true, x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; cv.setPointerCapture(e.pointerId); e.preventDefault(); return; }
  if (e.button) return;
  if (S.mode === 'look') {
    if (S.look === 'eye') { if (standAt(p)) { const q = mid05(p); if (!eye || D(q, eye) > 0.1) { eye = q; face = null; } pin = true; } else unEye(); drag = { eye: true }; cv.setPointerCapture(e.pointerId); sayEye(); draw(); }
    else { const L = S.look === 'fire' ? fire : smk, i = L.findIndex(s => D(s, p) < UTIL[S.look === 'fire' ? 'molly' : 'smoke'].r); if (i >= 0) L.splice(i, 1); else L.push(P(+p.x.toFixed(1), +p.y.toFixed(1))); panel(); sayEye(); draw(); }
    return;
  }
  if (S.mode === 'play') {
    const o = Trial.sum(), q = o.stuck.find(q => D(q, p) < 1.2), n = [0, 0]; if (q) { $('say').textContent = '卡住：' + stuckTxt(q); return; }
    for (const [x, y, s] of o.death) if (Math.hypot(x - p.x, y - p.y) < 2) n[s]++;
    if (o.m) $('say').textContent = `${zoneName(p.x, p.y)} (${p.x | 0}, ${p.y | 0}) 两格以内：攻方倒下 ${n[1]} 人，守方倒下 ${n[0]} 人。`; return;
  }
  if (S.mode === 'point') { const h = near(p); pick = h ? h.q : null; panel(); draw(); if (h) { drag = { path: h.path, was: JSON.stringify(doc()) }; cv.setPointerCapture(e.pointerId); } return; }
  cv.setPointerCapture(e.pointerId);
  if ((S.mode === 'box' && !byCell()) || S.shape === 'rect') drag = { a: p, r: rectOf(p, p) };
  else { drag = { brush: true, last: p, hit: new Set(), was: JSON.stringify(doc()) }; putRect(doc(), dab(p), drag.hit); draw(); }
});
cv.addEventListener('pointermove', e => {
  const p = inn(world(e)), c = P(p.x | 0, p.y | 0);
  if (!drag) { if (!over || over.x !== c.x || over.y !== c.y) { over = c; if (S.mode === 'look' && S.look === 'eye' && !pin) { eye = standAt(p) ? mid05(p) : null; sayEye(); draw(); } else if (S.mode !== 'look' && S.mode !== 'play') sayEye(); } return; }
  if (drag.pan) { view.x = drag.vx + e.clientX - drag.x; view.y = drag.vy + e.clientY - drag.y; }
  else if (drag.eye) { if (eye && D(p, eye) > 0.9) { face = ang(eye, p); sayEye(); } }
  else if (drag.path) { putAt(doc(), drag.path, P(c.x + 0.5, c.y + 0.5)); drag.moved = true; }
  else if (drag.brush) { const n = Math.ceil(D(drag.last, p) * 2) || 1; for (let i = 1; i <= n; i++) putRect(doc(), dab(P(lerp(drag.last.x, p.x, i / n), lerp(drag.last.y, p.y, i / n))), drag.hit); drag.last = p; }
  else drag.r = rectOf(drag.a, p);
  draw();
});
function drop(ok) {
  const q = drag; if (!q) return; drag = null;
  if (q.pan || q.eye) return keep();
  if (q.was) { // 刷子和拖点：边动边改的，松手才记一次撤销
    if (!ok) { DB.docs[DB.cur] = JSON.parse(q.was); return rebuild(); }
    if (q.brush && S.mode === 'zone') reZone(doc(), q.hit);
    if ((q.brush || q.moved) && JSON.stringify(doc()) !== q.was) { const h = hist(); h.u.push(q.was); if (h.u.length > 150) h.u.shift(); h.r = []; rebuild(); } else draw();
    return;
  }
  const r = q.r; if (!ok || !r || r[2] <= r[0] || r[3] <= r[1]) return draw();
  if (S.mode === 'box' && !byCell()) edit(d => setBox(d, r)); else edit(d => { const hit = new Set(); putRect(d, r, hit); if (S.mode === 'zone') reZone(d, hit); });
  draw();
}
cv.addEventListener('pointerup', () => drop(true)); cv.addEventListener('pointercancel', () => drop(false));
cv.addEventListener('pointerleave', () => { over = null; if (drag) return; if (S.mode === 'look') { if (!pin && eye) { unEye(); sayEye(); draw(); } } else if (S.mode !== 'play') sayEye(); });
cv.addEventListener('wheel', e => { e.preventDefault(); const w = world(e), q = inset(); view.s = clamp(view.s * Math.exp(-e.deltaY * 0.0015), 1, 6); if (view.s === 1) view.x = view.y = 0; else { const u = fitU(q) * view.s, r = cv.getBoundingClientRect(); view.x = e.clientX - r.left - w.x * u - (q[0] + r.width - q[2] - MW * u) / 2; view.y = e.clientY - r.top - w.y * u - (q[1] + r.height - q[3] - MH * u) / 2; } draw(); }, { passive: false });
function setBox(d, r) {
  const b = S.box, k = b.slice(-1), mid = P(+((r[0] + r[2]) / 2).toFixed(1), +((r[1] + r[3]) / 2).toFixed(1));
  if (b.startsWith('gap')) {
    if (d.gaps[k].length >= 4) return say('一个点最多 4 个缺口，先删掉一个', true);
    const n = [1, 2, 3, 4].find(i => !d.gaps[k].some(o => o.k === i)); d.gaps[k].push({ k: n, name: '缺口' + n, r, at: mid, wall: true, use: '' }); d.gaps[k].sort((a, c) => a.k - c.k);
  } else if (b === 'atk' || b === 'def') { d.spawnRects[b] = r; d[b + 'Spawn'] = spreadPts(d, r); dropMan(d, b + 'Spawn.'); }
  else {
    const c = {}; for (const w of WALK) if (inRect(w, r) && zoneOf[w.k] >= 0) { const z = ZONES[zoneOf[w.k]].k; c[z] = (c[z] || 0) + 1; }
    const z = Object.entries(c).sort((x, y) => y[1] - x[1])[0]; if (!z) return say('这里没有区域名，先刷区域', true);
    if (!/^mid$|main$|link$|win$|gar$/.test(z[0])) return say('必争区只能放在大道、小道、横向通道或中路里', true);
    if (d.contest.some(o => o.k === z[0])) return say('这个区域已经有一块必争区了', true);
    d.contest.push({ k: z[0], n: d.zones.find(q => q.k === z[0]).n, r });
  }
}

// ---------- 按钮、键盘、文件 ----------
const addDoc = (d, file) => { flushNames(); DB.docs[d.id] = d; META[d.id] = { t: Date.now(), file: file || '', sum: file ? sumOf(JSON.stringify(d)) : '' }; DB.cur = d.id; reset(); };
const show = id => { flushNames(); flush(); DB.cur = id; reset(); };
const reset = () => { pick = null; unEye(); spot = null; smk = []; fire = []; view = { s: 1, x: 0, y: 0 }; chk = []; sight = []; rebuild(); };
const flushNames = () => { const a = document.activeElement; if (a && a.blur && /^(INPUT|TEXTAREA)$/.test(a.tagName)) a.blur(); };
const text = () => JSON.stringify({ ...doc(), savedAt: new Date().toISOString().slice(0, 10) }, null, 1);
// 在 claude.ai 页面里打开时，存文件要走它给的下载接口；本地双击打开时没有这个
let webSave = null; const onWeb = !!(window.claude && window.claude.use);
if (onWeb) window.claude.use('downloads').then(v => { webSave = v; }, () => {});
const inFile = (id, name) => { META[id].file = name; META[id].sum = sumOf(JSON.stringify(DB.docs[id])); LAST[id] = LAST[id] && LAST[id] + ' '; const t = META[id].t; flush(); META[id].t = t; mapsUI(); };
async function saveFile() {
  flushNames(); if (slowT && !drag) { clearTimeout(slowT); slow(); } const id = DB.cur, name = (doc().name.replace(/[\\/:*?"<>|]/g, '').trim() || '地图') + '.json', body = text();
  if (onWeb) {
    if (!webSave) return say('这里现在存不了文件，请用“复制内容”', true);
    try { await webSave.save({ filename: name, data: body }); inFile(id, name); say(`已保存 ${name}`); } catch (e) { say('没有存成。可以再试一次，或者用“复制内容”', true); }
    return;
  }
  if (window.showSaveFilePicker) try {
    let f = FILES.get(id); if (!f) { f = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: '地图文件', accept: { 'application/json': ['.json'] } }] }); FILES.set(id, f); }
    const w = await f.createWritable(); await w.write(body); await w.close(); inFile(id, f.name); return say(`已保存到 ${f.name}`);
  } catch (e) { if (e.name === 'AbortError') return; FILES.delete(id); /* 不让直接写就改成下载 */ }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); inFile(id, name); say(`已下载 ${name}`);
}
function ask(title, text, btns) { // 返回点了第几个按钮；按 Esc 是 -1
  return new Promise(ok => {
    const o = $('ask'); $('askT').textContent = title; $('askP').textContent = text; $('askB').innerHTML = btns.map((b, i) => `<button data-ask="${i}" class="${i ? '' : 'main'}">${b}</button>`).join('');
    let v = -1; $('askB').onclick = e => { const b = e.target.closest('button'); if (b) { v = +b.dataset.ask; o.close(); } }; o.onclose = () => ok(v); o.showModal();
  });
}
async function openText(t, name, file) {
  flushNames(); flush(); let d; try { d = readDoc(t); } catch (e) { rebuild(); return say(e.message, true); }
  delete d.savedAt; const old = DB.docs[d.id], id = d.id;
  if (old && JSON.stringify(old) === JSON.stringify(d)) { if (file) FILES.set(id, file); META[id].file = name; META[id].sum = sumOf(JSON.stringify(d)); if (id === DB.cur) rebuild(); else show(id); inFile(id, name); return say(`${d.name} 已经在这里了，内容一样`); }
  if (old) {
    const v = await ask(`“${old.name}”已经在这里了`, `文件里的“${d.name}”是同一张图，但内容不一样。换掉以后还可以撤销。`, ['换掉这张', '另存一张', '先不打开']);
    if (v === 0) { if (DB.cur !== id) show(id); edit(o => { for (const k in o) delete o[k]; Object.assign(o, d); }); if (file) FILES.set(id, file); inFile(id, name); return say(`${d.name} 换成了文件里的内容`, false, ['撤销', () => step('u', 'r')]); }
    if (v !== 1) return rebuild();
    d.id = newId(); d.name = uniq(d.name);
  }
  addDoc(d, name); if (file) FILES.set(d.id, file); say(`已打开 ${d.name}`);
}
async function openFile() {
  if (window.showOpenFilePicker) try { const [f] = await window.showOpenFilePicker({ types: [{ description: '地图文件', accept: { 'application/json': ['.json'] } }] }); return openText(await (await f.getFile()).text(), f.name, f); } catch (e) { if (e.name === 'AbortError') return; }
  $('file').click();
}
$('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) openText(await f.text(), f.name); };
// ---------- 我的地图 ----------
const when = t => { if (!t) return '以前存的'; const m = (Date.now() - t) / 6e4, d = new Date(t); return m < 1 ? '刚刚改过' : m < 60 ? `${m | 0} 分钟前改过` : `${d.toDateString() === new Date().toDateString() ? '今天' : `${d.getMonth() + 1} 月 ${d.getDate()} 日`} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} 改过`; };
function mapsUI() {
  const o = $('maps'); if (o.hidden) return;
  const L = Object.values(DB.docs).sort((a, b) => META[b.id].t - META[a.id].t);
  o.innerHTML = `<section><h2>我的地图</h2>${L.map(d => `<div class="map${d.id === DB.cur ? ' on' : ''}"><button data-go="${d.id}"${d.id === DB.cur ? ' aria-current="true"' : ''}><canvas width="128" height="108"></canvas><span><b>${esc(d.name)}</b><small>${when(META[d.id].t)}</small><small>${esc(fileState(d.id))}</small></span></button><div class="row"><button class="quiet" data-ren="${d.id}">改名</button><button class="quiet" data-dup="${d.id}">复制</button><button class="quiet del" data-rm="${d.id}">删除</button></div></div>`).join('')}</section>
<section><h2>新建一张</h2><div class="row"><button id="new">空白图</button>${Object.keys(MAPS).filter(k => k !== 'edit' && !MAPS[k].cand).map(k => `<button data-from="${k}">从${esc(MAPS[k].name)}改</button>`).join('')}<button id="open">打开文件</button></div><p class="mute" style="margin:10px 0 0">改动会自动留在这个浏览器里。换电脑、发给别人，或者怕丢，就保存成文件。</p></section>`;
  o.querySelectorAll('canvas').forEach((c, i) => { const q = c.getContext('2d'), d = L[i]; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const t = d.rows[y][x]; let edge = false; if (t === '#') for (const [dx, dy] of N8) { const r = d.rows[y + dy]; if (r && r[x + dx] && r[x + dx] !== '#') edge = true; } q.fillStyle = t === '#' ? (edge ? '#3b7680' : '#0d2b32') : t === 'x' ? '#a06c3f' : t === '-' ? '#9c8059' : '#e4d3b1'; q.fillRect(x * 2, y * 2, 2, 2); } });
}
function pop(id, on) { for (const [p, b] of [['maps', 'here'], ['menu', 'more']]) { const v = p === id && on; $(p).hidden = !v; $(b).setAttribute('aria-expanded', v); } if (on) $(id).style.top = narrow.matches ? $(id === 'maps' ? 'here' : 'more').getBoundingClientRect().bottom + scrollY + 8 + 'px' : ''; if (on && id === 'maps') mapsUI(); }
function removeDoc(id) {
  flushNames(); flush(); const d = DB.docs[id], m = META[id], h = HIST[id], f = FILES.get(id);
  for (const o of [DB.docs, META, HIST, LAST]) delete o[id]; FILES.delete(id); try { localStorage.removeItem(KEY + 'doc:' + id); } catch (e) { /* 没有存档 */ }
  if (DB.cur === id) { DB.cur = Object.keys(DB.docs).sort((a, b) => META[b].t - META[a].t)[0]; if (!DB.cur) { const n = blankDoc('新地图'); DB.docs[n.id] = n; META[n.id] = { t: Date.now(), file: '', sum: '' }; DB.cur = n.id; } reset(); }
  mapsUI(); say(`删掉了 ${d.name}`, false, ['撤销删除', () => { flush(); DB.docs[id] = d; META[id] = m; LAST[id] = ''; if (h) HIST[id] = h; if (f) FILES.set(id, f); DB.cur = id; reset(); mapsUI(); }]);
}
$('save').onclick = saveFile;
$('copy').onclick = () => { flushNames(); try { navigator.clipboard.writeText(text()).then(() => say('已复制整张地图，可以直接贴到对话里'), () => say('浏览器不让复制，请用保存成文件', true)); } catch (e) { say('浏览器不让复制，请用保存成文件', true); } };
$('dname').onchange = e => { const v = e.target.value.trim(); if (v) edit(d => { d.name = v; }); else e.target.value = doc().name; };
$('ddesc').onchange = e => edit(d => { d.desc = e.target.value.trim(); });
const jump = p => { spot = p; view = { s: 2, x: 0, y: 0 }; paint(); view.x = -(p.x - MW / 2) * fs0(); view.y = -(p.y - MH / 2) * fs0(); draw(); };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const q = b.dataset;
  if (q.mode) { S.mode = q.mode; pick = null; over = null; if (!pin) unEye(); panel(); draw(); }
  else if (q.t) { S.t = q.t; panel(); } else if (q.shape) { S.shape = q.shape; panel(); } else if (q.size) { S.size = +q.size; panel(); } else if (q.op) { S.op = q.op; panel(); }
  else if (q.zone !== undefined) { S.zone = q.zone; panel(); } else if (q.box) { S.box = q.box; panel(); } else if (q.look) { S.look = q.look; if (!pin) unEye(); panel(); sayEye(); draw(); }
  else if (q.many) { S.many = +q.many; panel(); } else if (q.dead !== undefined) { S.dead = q.dead; panel(); draw(); }
  else if (b.id === 'go') startTrial(); else if (b.id === 'halt') { Trial.stop(); panel(); draw(); }
  else if (q.stk) { const c = Trial.sum().stuck[q.stk]; $('say').textContent = '卡住：' + stuckTxt(c); jump(c); }
  else if (q.l) { S.on[q.l] = S.on[q.l] ? 0 : 1; navNow(); layers(); draw(); }
  else if (q.mir) { edit(d => mirror(d, q.mir === 'w')); say(doc().auto ? '已复制过去，关键点会重新推算' : '已复制过去，关键点没有动'); }
  else if (q.empty) edit(d => setArea(d, q.empty, new Uint8Array(MW * MH)));
  else if (q.del) { const p = q.del.split('.'), i = +p.pop(); edit(d => { getAt(d, p.join('.')).splice(i, 1); dropMan(d, p.join('.') + '.'); }); }
  else if (b.id === 'here') pop('maps', $('maps').hidden); else if (b.id === 'more') pop('menu', $('menu').hidden); else if (b.id === 'open') openFile();
  else if (q.go) { if (q.go !== DB.cur) show(q.go); pop(); } else if (q.rm) removeDoc(q.rm); else if (q.ren) { if (q.ren !== DB.cur) show(q.ren); pop(); $('dname').focus(); $('dname').select(); }
  else if (q.from) { addDoc(fromGame(q.from, uniq(MAPS[q.from].name))); pop(); }
  else if (q.chk) { const c = chk[q.chk]; jump(c.at); }
  else if (b.id === 'fillz') { let n = 0; edit(d => { n = fillZones(d); }); say(`${n} 格归到了最近的区域`); }
  else if (b.id === 'auto1') backToAuto(pick); else if (b.id === 'autoall') backToAuto();
  else if (b.id === 'clr') { smk = []; fire = []; panel(); sayEye(); draw(); }
  else if (b.id === 'new') { addDoc(blankDoc(uniq('新地图'))); S.mode = 'terrain'; S.t = '.'; panel(); pop(); say('先用“地面”挖出路和包点，再去刷区域'); }
  else if (q.dup) { flushNames(); const d = copy(DB.docs[q.dup]); d.id = newId(); d.name = uniq(d.name); addDoc(d); mapsUI(); say(`复制成了 ${d.name}`); }
  else if (b.id === 'undo') step('u', 'r'); else if (b.id === 'redo') step('r', 'u'); else if (b.id === 'fit') { view = { s: 1, x: 0, y: 0 }; draw(); }
  if (!q.chk) keep();
});
document.addEventListener('pointerdown', e => { if (!e.target.closest('#maps,#menu,#here,#more,#toast')) pop(); }, true);
document.addEventListener('change', e => {
  const q = e.target.dataset, v = e.target.value.trim(); if (!q.zn && !q.gn) return;
  if (!v) return panel();
  if (q.zn) edit(d => { const z = d.zones[zoneIdx(d, q.zn)]; z.n = v; if (d.sites) for (const k of HALF) for (const x of ['main', 'link']) if (z.k === k + x) d.sites[k].entries[x].name = v; if (d.nav && d.nav.ctrl && d.nav.ctrl[z.k]) d.nav.ctrl[z.k].name = v; d.contest.forEach(c => { if (c.k === z.k) c.n = v; }); });
  else { const [k, i] = q.gn.split('.'); edit(d => { d.gaps[k][i].name = v; }); }
});
addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName), c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (c && k === 's') { e.preventDefault(); saveFile(); }
  else if (typing) return;
  else if (c && k === 'z') { e.preventDefault(); if (e.shiftKey) step('r', 'u'); else step('u', 'r'); }
  else if (c && k === 'y') { e.preventDefault(); step('r', 'u'); }
  else if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); space = true; cv.style.cursor = 'grab'; }
  else if (e.key === 'Escape') { if (drag) drop(false); else { pop(); if (S.mode === 'look' && eye) { unEye(); sayEye(); draw(); } } }
});
addEventListener('keyup', e => { if (e.code === 'Space') { space = false; cv.style.cursor = ''; } });
addEventListener('blur', () => { space = false; cv.style.cursor = ''; });
// 玻璃边缘的折射：按每块板的大小画一张位移图，越靠边偏得越多。只有 Chromium 会照这个滤镜画背景，别的浏览器只有模糊
const lensOn = !!(navigator.userAgentData && navigator.userAgentData.brands.some(b => b.brand === 'Chromium'));
function lens(el) {
  const w = el.offsetWidth, h = el.offsetHeight, R = 20, B = 22, id = 'lens-' + (el.id || 'top'); if (!lensOn || !w || !h || el.dataset.l === w + 'x' + h) return; el.dataset.l = w + 'x' + h;
  const c = document.createElement('canvas'), q = c.getContext('2d'); c.width = w; c.height = h; const im = q.createImageData(w, h), D4 = im.data;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2, ax = Math.abs(px) - (w / 2 - R), ay = Math.abs(py) - (h / 2 - R), out = Math.hypot(Math.max(ax, 0), Math.max(ay, 0)), dist = R - out - Math.min(Math.max(ax, ay), 0);
    let nx = 0, ny = 0; if (dist < B) { const m = (1 - Math.max(dist, 0) / B) ** 2; if (ax > 0 && ay > 0) { nx = ax / out * m; ny = ay / out * m; } else if (ax > ay) nx = m; else ny = m; }
    D4[i] = 128 - 127 * nx * Math.sign(px); D4[i + 1] = 128 - 127 * ny * Math.sign(py); D4[i + 2] = 128; D4[i + 3] = 255;
  }
  q.putImageData(im, 0, 0); let f = $(id); if (!f) { f = document.createElementNS('http://www.w3.org/2000/svg', 'filter'); f.id = id; $('lenses').append(f); }
  for (const [k, v] of [['x', 0], ['y', 0], ['width', w], ['height', h], ['filterUnits', 'userSpaceOnUse'], ['color-interpolation-filters', 'sRGB']]) f.setAttribute(k, v);
  f.innerHTML = `<feImage href="${c.toDataURL()}" x="0" y="0" width="${w}" height="${h}" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="58" xChannelSelector="R" yChannelSelector="G"/>`;
  el.style.setProperty('--lens', `url(#${id})`); el.style.setProperty('--blur', '9px');
}
const glassRO = new ResizeObserver(L => { for (const o of L) lens(o.target); draw(); });
for (const e of document.querySelectorAll('header,#left,#right,#say')) glassRO.observe(e);
const wrapRO = new ResizeObserver(() => { thumbs2(); draw(); }); wrapRO.observe($('wrap'));
function thumbs2() { for (const t of document.querySelectorAll('.thumb')) t.remove(); for (const k in WAS) delete WAS[k]; thumbs(); }
rebuild();
