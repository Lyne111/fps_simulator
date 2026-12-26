// 沙盒界面。地形、视线、路程都来自游戏源码，这里只画和改。
const $ = i => document.getElementById(i), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// SET 由 build.js 写在最前面：'port' 赤砂港、'mist' 雾林站，各出一页，存档分开
const CFG = {
  port: { map: '赤砂港', key: 'port-sandbox-1', first: 'jia', old: 'old', names: { old: '旧版', jia: '甲', yi: '乙', bing: '丙' }, oldName: '旧版：v15.7 以前的赤砂港', eyes: '后点、小道' },
  mist: { map: '雾林站', key: 'mist-sandbox-1', first: 'mjia', old: 'mist', names: { mist: '现状', mjia: '甲', myi: '乙', mbing: '丙' }, oldName: '现状：游戏里现在的雾林站', eyes: '后点、北回廊' },
}[SET];
const NAMES = CFG.names, KEY = CFG.key;
const TOOLS = [['look', '看视野'], ['smoke', '放烟'], ['fire', '放火'], ['w', '画墙'], ['c', '画箱子'], ['l', '画矮墙'], ['f', '擦成地面']];
const TT = { w: T_WALL, c: T_CRATE, l: T_LOW, f: T_FLOOR }, TN = ['地面', '墙', '箱子', '矮墙'];
const LAYERS = [['names', '区域名'], ['gaps', '缺口'], ['contest', '必争区'], ['front', '前点暴露'], ['time', '谁先到'], ['cross', '跨区视线'], ['holds', '守方架位']];
// st：每张图各自的改动（ops 是 [x0,y0,x1,y1,类型]）、缺口状态、手放的烟
const fresh = () => ({ ops: [], redo: [], gap: {}, smk: [], fire: [] });
let U = { id: CFG.first, tool: 'look', on: { names: 1, gaps: 1, contest: 1, front: 1 }, note: '', st: {}, eye: null };
try { const s = JSON.parse(localStorage.getItem(KEY)); if (SET === 'port' && s && s.id === 'port') s.id = 'old'; if (s && NAMES[s.id]) U = { ...U, ...s }; } catch (e) { /* 没有存档就用默认 */ }
for (const k in NAMES) U.st[k] = { ...fresh(), ...(U.st[k] || {}) };
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(U)); } catch (e) { /* 存不了也能用 */ } };
const S0 = () => U.st[U.id];
let gapsNow = {}, seenNow = {}, tm = null, sight = null, holdsOk = false, drag = null;

function gapList(k) {
  if (MAP.gaps) return MAP.gaps[k];
  const s = SITES[k].smokes; // 旧版：游戏里扔烟的两个位置
  if (SET === 'mist') return [{ k: 1, name: '后点烟', at: s.back, use: '现在的进攻只会往这两处扔烟' }, { k: 2, name: k === 'A' ? '东侧烟' : '小道烟', at: s.link, use: '另一处固定的烟' }];
  return [{ k: 1, name: '后巷口', at: s.back, use: '现在的进攻只会往这里和小道口扔烟' }, { k: 2, name: '小道口', at: s.link, use: '守方从中路回来的口' }];
}
function rebuild() {
  applyMapData(U.id);
  const st = S0(), put = (r, t) => { for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) grid[y * MW + x] = t; };
  for (const k of ['A', 'B']) for (const g of (gapsNow[k] = gapList(k))) if (st.gap[k + g.k] === 'wall') put(g.r, T_WALL);
  for (const o of st.ops) put(o, o[4]);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { // 新挖出来的格子也要有区域名
    const i = y * MW + x; zoneOf[i] = grid[i] === T_WALL ? -1 : ZONES.findIndex(z => x >= z.r[0] && x < z.r[2] && y >= z.r[1] && y < z.r[3]);
  }
  pathCache.clear(); coverCache.clear(); buildWallCost(); buildControlStatic();
  tm = arrive(); sight = null; holdsOk = false;
  refresh();
}
const smokes = () => { const st = S0(), o = st.smk.map(s => P(s[0], s[1])); for (const k of ['A', 'B']) for (const g of gapsNow[k]) if (st.gap[k + g.k] === 'smoke') o.push(g.at); return o; };
const fires = () => S0().fire.map(s => P(s[0], s[1]));
function refresh() {
  const sm = smokes(), fr = fires(); for (const k of ['A', 'B']) seenNow[k] = frontSeen(k, sm, fr);
  if (U.on.cross && !sight) sight = crossSight();
  if (U.on.holds && !holdsOk) { buildNav(); holdsOk = true; }
  panel(); draw(); keep();
}

// ---------------- 画图 ----------------
const cv = $('cv'), g = cv.getContext('2d');
let Z = 10;
const cell = (x, y, c) => { g.fillStyle = c; g.fillRect(x, y, 1.02, 1.02); };
function label(t, x, y, size, col, bg) {
  g.font = `700 ${size}px "Barlow Condensed","PingFang SC","Microsoft YaHei",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (bg) { const w = g.measureText(t).width + size * 0.5; g.fillStyle = bg; g.fillRect(x - w / 2, y - size * 0.62, w, size * 1.24); }
  g.fillStyle = col; g.fillText(t, x, y);
}
function draw() {
  const w = cv.clientWidth, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (!w) return;
  cv.width = w * dpr; cv.height = w * dpr * MH / MW; Z = cv.width / MW;
  g.setTransform(Z, 0, 0, Z, 0, 0); g.fillStyle = '#07191d'; g.fillRect(0, 0, MW, MH);
  const sm = smokes(), F = sideFill(), fs = clamp(12 * dpr / Z, 0.95, 1.5);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const i = y * MW + x, t = grid[i];
    if (t === T_WALL) { let e = false; for (const [dx, dy] of N8) if (walk(x + dx, y + dy)) e = true; cell(x, y, e ? '#28545c' : '#0d2b32'); continue; }
    cell(x, y, spawnZ[i] ? '#cfcabd' : plantZ[i] ? '#edcf9b' : '#e4d3b1');
    if (F && F[i]) cell(x, y, F[i]);
  }
  g.strokeStyle = 'rgba(90,60,30,.09)'; g.lineWidth = 0.04; g.beginPath();
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (grid[y * MW + x] !== T_WALL) g.rect(x, y, 1, 1);
  g.stroke();
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const t = grid[y * MW + x];
    if (t === T_CRATE) { cell(x, y, '#8d5b34'); g.fillStyle = '#b27a49'; g.fillRect(x + 0.12, y + 0.12, 0.76, 0.76); }
    else if (t === T_LOW) { cell(x, y, '#c9a877'); g.fillStyle = '#9c8059'; g.fillRect(x, y + 0.3, 1, 0.4); }
  }
  if (U.on.front) for (const k of ['A', 'B']) { const bad = new Set(seenNow[k].seen); for (const q of seenNow[k].pl) { g.fillStyle = bad.has(q) ? '#d2371f' : '#1f7d57'; g.beginPath(); g.arc(q.x, q.y, 0.17, 0, 7); g.fill(); } }
  if (U.eye) drawEye(sm);
  for (const m of fires()) {
    for (let y = Math.floor(m.y - 3); y <= m.y + 3; y++) for (let x = Math.floor(m.x - 3); x <= m.x + 3; x++) if (x >= 0 && y >= 0 && x < MW && y < MH && grid[y * MW + x] !== T_WALL && D2(x + 0.5, y + 0.5, m.x, m.y) < UTIL.molly.r) { cell(x, y, 'rgba(232,74,20,.72)'); g.fillStyle = '#ffd05a'; g.beginPath(); g.moveTo(x + 0.5, y + 0.16); g.lineTo(x + 0.76, y + 0.8); g.lineTo(x + 0.24, y + 0.8); g.fill(); }
    g.strokeStyle = '#8f2408'; g.lineWidth = 0.14; g.beginPath(); g.arc(m.x, m.y, UTIL.molly.r, 0, 7); g.stroke();
  }
  for (const s of sm) { g.fillStyle = 'rgba(214,226,236,.9)'; g.beginPath(); g.arc(s.x, s.y, UTIL.smoke.r * 0.9, 0, 7); g.fill(); g.strokeStyle = '#7f98a6'; g.lineWidth = 0.1; g.stroke(); }
  if (U.on.contest) for (const c of MAP.contest || []) { g.strokeStyle = '#b0177a'; g.lineWidth = 0.28; g.setLineDash([0.9, 0.5]); g.strokeRect(...c.r.slice(0, 2), c.r[2] - c.r[0], c.r[3] - c.r[1]); g.setLineDash([]); }
  if (U.on.cross) for (const c of sight) { if (!c.bad && c.pr < 0.003) continue; g.strokeStyle = c.bad ? 'rgba(214,40,24,.9)' : 'rgba(30,80,90,.45)'; g.lineWidth = c.bad ? 0.22 : 0.09; g.beginPath(); g.moveTo(c.far[0].x, c.far[0].y); g.lineTo(c.far[1].x, c.far[1].y); g.stroke(); }
  if (U.on.holds) drawHolds();
  if (U.on.names) { const N = {}; for (const z of ZONES) { if (N[z.k]) continue; const t = CZ.filter(c => ZONES[c.z].k === z.k).flatMap(c => c.tiles); if (!t.length) continue; const mx = t.reduce((s, i) => s + WALK[i].x, 0) / t.length, my = t.reduce((s, i) => s + WALK[i].y, 0) / t.length; const gp = ['A', 'B'].flatMap(k => gapsNow[k].map(o => o.at)), all = t.map(i => WALK[i]), free = all.filter(w => gp.every(o => Math.abs(o.x - w.x) > 3 || Math.abs(o.y - w.y) > 1.8)), q = (free.length ? free : all).sort((a, b) => D(a, P(mx, my)) - D(b, P(mx, my)))[0]; N[z.k] = 1; label(z.n, q.x, q.y, fs * 1.05, '#fff', 'rgba(10,34,39,.78)'); } }
  if (U.on.gaps) for (const k of ['A', 'B']) for (const q of gapsNow[k]) { g.fillStyle = '#ff9d2e'; g.beginPath(); g.arc(q.at.x, q.at.y, fs * 0.72, 0, 7); g.fill(); label(q.k, q.at.x, q.at.y, fs * 1.1, '#2a1600'); }
  if (drag) { g.fillStyle = 'rgba(255,157,46,.55)'; const r = rectOf(drag); g.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); }
}
function sideFill() {
  if (!U.on.time) return null;
  const o = [];
  for (const w of WALK) { const v = tm.a[w.k] - tm.d[w.k]; o[w.k] = Math.abs(v) <= 1.2 ? 'rgba(176,23,122,.6)' : v < 0 ? `rgba(226,104,20,${clamp(0.2 - v / 14, 0.2, 0.75)})` : `rgba(38,96,190,${clamp(0.2 + v / 14, 0.2, 0.75)})`; }
  return o;
}
const eyeTiles = sm => [...tilesFrom(U.eye.x, U.eye.y)].map(i => WALK[i]).filter(w => !smkCut(sm, U.eye, w));
function drawEye(sm) {
  const v = new Set(eyeTiles(sm).map(w => w.k));
  g.fillStyle = 'rgba(8,28,33,.56)';
  for (let i = 0; i < grid.length; i++) if (grid[i] !== T_WALL && !v.has(i)) g.fillRect(i % MW, (i / MW) | 0, 1.02, 1.02);
  g.strokeStyle = '#0f7fa8'; g.lineWidth = 0.16; g.setLineDash([0.7, 0.45]); g.beginPath(); g.arc(U.eye.x, U.eye.y, RULES.stepRadius, 0, 7); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#0f7fa8'; g.strokeStyle = '#fff'; g.lineWidth = 0.18; g.beginPath(); g.arc(U.eye.x, U.eye.y, 0.6, 0, 7); g.fill(); g.stroke();
}
const TIER = { front: ['#d2371f', '前点'], back: ['#1f5fb8', '后点'], cross: ['#1f7d57', '过点'], bare: ['#777', '裸位'] };
function drawHolds() {
  const L = [...HOLDS.mid]; for (const k of ['A', 'B']) L.push(...HOLDS[k].main, ...HOLDS[k].link, ...HOLDS[k].cross, ...HOLDS[k].both.deep);
  for (const h of L) { const c = (TIER[h.tier] || TIER.bare)[0], a = ang(h, h.aim); g.strokeStyle = c; g.lineWidth = 0.16; g.beginPath(); g.moveTo(h.x, h.y); g.lineTo(h.x + Math.cos(a) * 1.5, h.y + Math.sin(a) * 1.5); g.stroke(); g.fillStyle = c; g.beginPath(); g.arc(h.x, h.y, 0.42, 0, 7); g.fill(); }
}

// ---------------- 右边 ----------------
const pressed = (id, list, on, attr) => { $(id).innerHTML = list.map(([k, n]) => `<button data-${attr}="${k}" aria-pressed="${!!on(k)}">${n}</button>`).join(''); };
const sec = v => v < 900 ? v.toFixed(1) + ' 秒' : '到不了', tAt = p => { const i = (p.y | 0) * MW + (p.x | 0); return [tm.a[i], tm.d[i]]; };
const pct = v => (v * 100).toFixed(0) + '%';
function panel() {
  const st = S0();
  pressed('maps', Object.entries(NAMES), k => k === U.id, 'm'); pressed('tools', TOOLS, k => k === U.tool, 't'); pressed('layers', LAYERS, k => U.on[k], 'l');
  $('mname').textContent = U.id === CFG.old ? CFG.oldName : MAP.name;
  $('mdesc').textContent = U.id === CFG.old ? '拿来对照。打开“跨区视线”，能看到哪些区域互相看穿。' : MAP.desc;
  $('contest').innerHTML = (MAP.contest || []).map(c => { const [a, d] = tAt(c.hear), v = a - d; return `<p><b>${c.n}</b>：${c.gain}。<span class="mute">从出生点跑过去，攻方 ${sec(a)}，守方 ${sec(d)}，${Math.abs(v) <= 1.2 ? '几乎同时到' : v < 0 ? '攻方先到' : '守方先到'}。</span></p>`; }).join('');
  $('gaps').innerHTML = ['A', 'B'].map(k => `<p class="big">${k} 点前半：<b>${pct(seenNow[k].frac)}</b> 的下包格会被${CFG.eyes}那边看到</p>` + gapsNow[k].map(q => {
    const s = st.gap[k + q.k] || 'open';
    return `<div class="gap"><div>${q.k} ${q.name}<small>${q.use}</small></div><div class="seg">${[['open', '敞开'], ['smoke', '封烟'], ...(q.wall ? [['wall', '砌死']] : [])].map(([v, n]) => `<button data-g="${k + q.k}" data-v="${v}" aria-pressed="${s === v}" aria-label="${k} 点${q.name}${n}">${n}</button>`).join('')}</div></div>`;
  }).join('')).join('');
  $('lnote').textContent = [U.on.front && '前点暴露：红点会被看到，绿点安全；烟挡视线，火里的枪位不算。', U.on.time && '谁先到：橙色攻方先到，蓝色守方先到，紫红色相差不到 1.2 秒。按从出生点跑过去算；实际开局守方还会提前站到靠近架点的位置。', U.on.holds && '守方架位由游戏自动算出：红色前点，蓝色后点，绿色过点，灰色裸位。', U.on.cross && '跨区视线：红线是不相邻却能互相看穿的区域，细线是只露出一条缝的。'].filter(Boolean).join('');
  $('lines').innerHTML = U.on.cross ? (sight.some(c => c.bad) ? '<ul>' + sight.filter(c => c.bad).map(c => `<li>${ZONES[ZK[c.a]].n} 和 ${ZONES[ZK[c.b]].n}，最远 ${c.mx.toFixed(0)} 格</li>`).join('') + '</ul>' : '<p>没有互相看穿的区域。</p>') : '';
  $('tnote').textContent = U.tool === 'look' ? '虚线圈是跑步声能听到的范围，墙挡不住声音。' : U.tool === 'smoke' ? '点一下放一颗，点已有的烟就收掉。大小和游戏里一样。' : U.tool === 'fire' ? `点一下放一颗，点已有的火就收掉。火烧 ${UTIL.molly.dur} 秒，圈里站不了人，所以那里的枪位不再算进前点暴露；火不挡视线。` : '按住拖出一块长方形。改完各图层会马上重算。';
  $('undo').disabled = !st.ops.length; $('redo').disabled = !st.redo.length; $('wipe').disabled = !st.ops.length && !st.smk.length && !st.fire.length && !Object.keys(st.gap).length;
  $('why').innerHTML = (MAP.why || [[NAMES[CFG.old], '这张图没有写用途，正好说明为什么要重做']]).map(([a, b]) => `<li><b>${a}</b>：${b}</li>`).join('');
  $('out').value = report(); cv.classList.toggle('edit', U.tool.length === 1);
}
function report() {
  const G2 = { smoke: '封烟', wall: '砌死' }, L = [`【${CFG.map}沙盒】方案 ${NAMES[U.id]}`];
  if (U.note.trim()) L.push('想法：' + U.note.trim());
  for (const id in NAMES) {
    const s = U.st[id], gp = Object.entries(s.gap).filter(([, v]) => G2[v]);
    if (!s.ops.length && !gp.length && !s.smk.length && !s.fire.length) continue;
    L.push(`--- ${NAMES[id]} 的改动（${id}）`);
    if (gp.length) L.push('缺口：' + gp.map(([k, v]) => k + G2[v]).join('，'));
    for (const [n, q] of [['烟', s.smk], ['火', s.fire]]) if (q.length) L.push(`${n}：` + q.map(o => `(${o[0]}, ${o[1]})`).join(' '));
    for (const o of s.ops) L.push(`[${o.slice(0, 4).join(', ')}] ${TN[o[4]]}`);
  }
  return L.join('\n');
}
function sayEye() {
  if (!U.eye) { $('say').textContent = '点地图上任意一格，看站在那里能看到哪里、能听到多远。'; return; }
  const v = eyeTiles(smokes()), Zs = {}, me = zoneAt(U.eye.x, U.eye.y); for (const w of v) { const z = zoneAt(w.x, w.y); if (z) Zs[z.n] = (Zs[z.n] || 0) + 1; }
  const near = {}; for (const w of WALK) if (D(w, U.eye) < RULES.stepRadius) { const z = zoneAt(w.x, w.y); if (z) near[z.n] = 1; }
  const [a, d] = tAt(U.eye), n = me ? me.n : '通道';
  $('say').textContent = `${n}（${U.eye.x | 0}, ${U.eye.y | 0}）：攻方 ${sec(a)} 到，守方 ${sec(d)} 到。看得到 ${Object.entries(Zs).filter(([, c]) => c >= 3).sort((x, y) => y[1] - x[1]).map(q => q[0]).join('、')}。听得到 ${Object.keys(near).filter(k => k !== n).join('、')} 的脚步。`;
}

// ---------------- 操作 ----------------
const at = e => { const r = cv.getBoundingClientRect(); return P(clamp((e.clientX - r.left) / r.width * MW, 0, MW - 0.01), clamp((e.clientY - r.top) / r.height * MH, 0, MH - 0.01)); };
const rectOf = d => [Math.max(1, Math.min(d.a.x, d.b.x) | 0), Math.max(1, Math.min(d.a.y, d.b.y) | 0), Math.min(MW - 1, (Math.max(d.a.x, d.b.x) | 0) + 1), Math.min(MH - 1, (Math.max(d.a.y, d.b.y) | 0) + 1)]; // 最外一圈留着当边界
const setEye = p => { U.eye = walkP(p.x, p.y) ? P((p.x | 0) + 0.5, (p.y | 0) + 0.5) : null; sayEye(); draw(); keep(); };
cv.addEventListener('pointerdown', e => {
  if (e.button) return;
  const p = at(e);
  if (U.tool === 'look') { setEye(p); drag = null; cv.dataset.look = '1'; }
  else if (U.tool === 'smoke' || U.tool === 'fire') { const f = U.tool === 'fire', L = f ? S0().fire : S0().smk, i = L.findIndex(s => D2(s[0], s[1], p.x, p.y) < (f ? UTIL.molly.r : UTIL.smoke.r)); if (i >= 0) L.splice(i, 1); else L.push([+p.x.toFixed(1), +p.y.toFixed(1)]); refresh(); sayEye(); }
  else { drag = { a: p, b: p }; cv.setPointerCapture(e.pointerId); draw(); }
});
cv.addEventListener('pointermove', e => { if (drag) { drag.b = at(e); draw(); } else if (cv.dataset.look && e.buttons && e.pointerType === 'mouse') setEye(at(e)); });
const drop = ok => { delete cv.dataset.look; if (!drag) return; const r = rectOf(drag); drag = null; if (ok && r[2] > r[0] && r[3] > r[1]) { S0().ops.push([...r, TT[U.tool]]); S0().redo = []; edited(); } else draw(); };
cv.addEventListener('pointerup', () => drop(true)); cv.addEventListener('pointercancel', () => drop(false));
const edited = () => { if (U.eye) { const e = U.eye; rebuild(); if (!walkP(e.x, e.y)) U.eye = null; draw(); } else rebuild(); sayEye(); };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset, st = S0(), foc = ['m', 't', 'l', 'g'].filter(k => d[k]).map(k => `[data-${k}="${d[k]}"]`).join('') + (d.v ? `[data-v="${d.v}"]` : '');
  if (d.m) { U.id = d.m; U.eye = null; rebuild(); sayEye(); }
  else if (d.t) { U.tool = d.t; panel(); keep(); }
  else if (d.l) { U.on[d.l] = U.on[d.l] ? 0 : 1; refresh(); }
  else if (d.g) { if (d.v === 'open') delete st.gap[d.g]; else st.gap[d.g] = d.v; edited(); }
  else if (b.id === 'undo') { st.redo.push(st.ops.pop()); edited(); }
  else if (b.id === 'redo') { st.ops.push(st.redo.pop()); edited(); }
  else if (b.id === 'wipe') { U.st[U.id] = fresh(); edited(); }
  else if (b.id === 'copy') { const ok = () => { $('msg').textContent = '已复制，贴到对话里就行'; }, no = () => { $('out').focus(); $('out').select(); $('msg').textContent = '没能自动复制，下面已选中，按 Ctrl+C'; }; try { navigator.clipboard.writeText($('out').value).then(ok, no); } catch (x) { no(); } }
  if (foc) { const n = document.querySelector('button' + foc); if (n) n.focus(); }
});
$('note').value = U.note; $('note').addEventListener('input', e => { U.note = e.target.value; $('out').value = report(); $('msg').textContent = ''; keep(); });
rebuild(); sayEye();
const sizeRO = new ResizeObserver(() => draw()); sizeRO.observe(cv);
