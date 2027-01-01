// 地图文档：纯数据，能直接存成 .json。地形和区域逐格写成 54 行文字，其余是坐标和长方形 [x0, y0, x1, y1]（右、下不含）
const KIND = 'fps-map', EMPTY = [0, 0, 0, 0];
// AI 认的区域。编号不能改，名字随便改
const ROLES = [
  ['Asite', 'A点', 'A 包点本身'], ['Aback', 'A后巷', '守方从出生点进 A 点的路'], ['Alink', 'A小', 'A 点的小道，通中路'], ['Amain', 'A大', 'A 点的大道，攻方主攻方向'], ['Alobby', 'A大外', '攻方出生点到 A 大道之间'], ['Awin', 'A窗口', 'A 大道和中路之间的横向通道'],
  ['Bsite', 'B点', 'B 包点本身'], ['Bback', 'B后巷', '守方从出生点进 B 点的路'], ['Blink', 'B小', 'B 点的小道，通中路'], ['Bmain', 'B大', 'B 点的大道，攻方主攻方向'], ['Blobby', 'B大外', '攻方出生点到 B 大道之间'], ['Bgar', 'B车库', 'B 大道和中路之间的横向通道'],
  ['midtop', '中路高台', '守方那一侧的中路'], ['mid', '中路', '双方对峙的中路'], ['midbot', '中路底', '攻方进中路的口'], ['dspawn', '防守出生', '守方出生点'], ['aspawn', '进攻出生', '攻方出生点'],
  ['Atun', 'A暗道', '可以没有：A 包点后面多出来的回防路', 1], ['Btun', 'B暗道', '可以没有：B 包点后面多出来的回防路', 1], ['midtun', '中路暗道', '可以没有：守方出生点直通中路', 1], ['Amtun', 'A大暗道', '可以没有：绕开 A 大道的小路', 1], ['Bmtun', 'B大暗道', '可以没有：绕开 B 大道的小路', 1],
  ['Ashort', 'A近路', '可以没有：中路直接进 A 点的近路', 1], ['Bshort', 'B近路', '可以没有：中路直接进 B 点的近路', 1],
].map(([k, n, use, opt]) => ({ k, n, use, opt: !!opt, t: (/^[AB]/.test(k) ? k[0] + ' ' : '') + ({ site: '包点', back: '后巷', link: '小道', main: '大道', lobby: '大道外', win: '横向通道', gar: '横向通道', short: '近路', tun: '暗道', mtun: '大道边的暗道' }[k.slice(1)] || { midtop: '中路北段', mid: '中路', midbot: '中路南口', midtun: '中路暗道', dspawn: '守方出生', aspawn: '攻方出生' }[k]) }));
const ROLE = Object.fromEntries(ROLES.map(r => [r.k, r]));
const copy = o => o == null ? o : JSON.parse(JSON.stringify(o));
const newId = () => 'm' + Date.now().toString(36) + (Math.random() * 1296 | 0).toString(36);

// ---------- 从游戏里的地图复制 / 新建 ----------
function fromGame(id, name) {
  applyMapData(id);
  const M = MAPS[id], zr = M.zoneRows ? M.zoneRows.slice() : []; // 刷出来的不规则区域原样带走，不能按外框重算
  if (!M.zoneRows) for (let y = 0; y < MH; y++) { let s = ''; for (let x = 0; x < MW; x++) { const i = M.zones.findIndex(z => x >= z.r[0] && x < z.r[2] && y >= z.r[1] && y < z.r[3]); s += i < 0 ? '.' : ZROW_CH[i]; } zr.push(s); }
  return copy({
    kind: KIND, v: 1, id: newId(), name, desc: M.desc, base: id,
    rows: Array.from({ length: MH }, (_, y) => Array.from({ length: MW }, (_, x) => ROW_CH[grid[y * MW + x]]).join('')),
    zones: M.zones, zoneRows: zr, plant: M.plant, front: M.front || { A: [], B: [] }, spawnRects: M.spawnRects,
    gaps: M.gaps || { A: [], B: [] }, contest: M.contest || [], sightOk: M.sightOk || [], linkAtk: !!M.linkAtk,
    sites: M.sites(), mid: M.mid(), atkSpawn: M.atkSpawn(), defSpawn: M.defSpawn(), control: M.control(), save: M.save(), nav: M.nav, man: {}, auto: false, // 手工标过的图先不动，要自动推算得自己点
  });
}
function blankDoc(name) {
  const g = Array.from({ length: MH }, () => Array(MW).fill('#')), z = Array.from({ length: MH }, () => Array(MW).fill('.'));
  const zones = ROLES.filter(r => !r.opt).map(r => ({ k: r.k, n: r.n, r: EMPTY.slice() }));
  const room = (r, k) => { const i = zones.findIndex(q => q.k === k); zones[i].r = r.slice(); for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) { g[y][x] = '.'; z[y][x] = ROW_Z(i); } };
  const atk = [25, 45, 39, 52], def = [25, 2, 39, 8];
  room(atk, 'aspawn'); room(def, 'dspawn');
  const d = {
    kind: KIND, v: 1, id: newId(), name, desc: '', base: null, rows: g.map(r => r.join('')), zones, zoneRows: z.map(r => r.join('')),
    plant: { A: null, B: null }, front: { A: [], B: [] }, spawnRects: { atk, def }, gaps: { A: [], B: [] }, contest: [], sightOk: [], linkAtk: false,
    sites: null, mid: null, atkSpawn: [], defSpawn: [], control: null, save: null, nav: null, man: {}, auto: true,
  };
  d.atkSpawn = spreadPts(d, atk); d.defSpawn = spreadPts(d, def);
  return d;
}
const ROW_Z = i => ZROW_CH[i];
// 出生区里挑 5 个散开的位置
function spreadPts(d, r) {
  const L = []; for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) if (d.rows[y][x] === '.') L.push(P(x + 0.5, y + 0.5));
  if (!L.length) return [];
  const c = P((r[0] + r[2]) / 2, (r[1] + r[3]) / 2), out = [L.slice().sort((a, b) => D(a, c) - D(b, c))[0]];
  while (out.length < 5 && out.length < L.length) out.push(L.filter(q => !out.includes(q)).sort((a, b) => Math.min(3, ...out.map(o => D(o, b))) - Math.min(3, ...out.map(o => D(o, a))) || D(a, c) - D(b, c))[0]);
  return out;
}

// ---------- 改格子 ----------
const setCell = (rows, x, y, c) => { rows[y] = rows[y].slice(0, x) + c + rows[y].slice(x + 1); };
const zoneIdx = (d, k) => { let i = d.zones.findIndex(z => z.k === k); if (i < 0 && ROLE[k]) { d.zones.push({ k, n: ROLE[k].n, r: EMPTY.slice() }); i = d.zones.length - 1; } return i; };
// 刷过区域以后重算外框；和外框对不上就是不规则的（rag）
function reZone(d, idx) {
  for (const i of idx) {
    const z = d.zones[i], ch = ZROW_CH[i]; if (!z) continue;
    let a = MW, b = MH, c = 0, e = 0, n = 0;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (d.zoneRows[y][x] === ch) { n++; a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x + 1); e = Math.max(e, y + 1); }
    z.r = n ? [a, b, c, e] : EMPTY.slice();
    if (n && n !== (c - a) * (e - b)) z.rag = true; else delete z.rag;
    if (d.sites) for (const k of ['A', 'B']) if (z.k === k + 'site' && n) d.sites[k].rect = z.r.slice();
  }
}
// ---- 下包区、前点：存成长方形，逐格刷出来的拆成一组 ----
const areaRects = (d, a) => { const v = d[a.slice(0, -1)][a.slice(-1)]; return !v ? [] : typeof v[0] === 'number' ? [v] : v; }; // a = plantA / frontB …
function areaMask(d, a) { const m = new Uint8Array(MW * MH); for (const r of areaRects(d, a)) for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) m[y * MW + x] = 1; return m; }
// 一行行找连着的格子，上下两行左右对得齐的并成一块
function maskRects(m) {
  const out = []; let open = [];
  for (let y = 0; y < MH; y++) {
    const now = [];
    for (let x = 0; x < MW; x++) { if (!m[y * MW + x]) continue; const x0 = x; while (x < MW && m[y * MW + x]) x++; const o = open.find(r => r[0] === x0 && r[2] === x); if (o) { o[3] = y + 1; now.push(o); } else { const r = [x0, y, x, y + 1]; out.push(r); now.push(r); } }
    open = now;
  }
  return out;
}
function setArea(d, a, m) { const R = maskRects(m), k = a.slice(-1); if (a.startsWith('front')) d.front[k] = R; else d.plant[k] = !R.length ? null : R.length === 1 ? R[0] : R; }
// 在一块长方形里涂上或擦掉；同一格不能两个点都算
function paintArea(d, a, r, on) {
  const fill = (b, v) => { const m = areaMask(d, b), was = m.slice(); for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) m[y * MW + x] = v; if (m.some((q, i) => q !== was[i])) setArea(d, b, m); };
  fill(a, on ? 1 : 0); if (on) fill(a.slice(0, -1) + other(a.slice(-1)), 0);
}
// 没有区域名的地面归到走过去最近的区域
function fillZones(d) {
  const q = [], own = {}; let n = 0;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (d.rows[y][x] !== '#' && d.zoneRows[y][x] !== '.') { own[y * MW + x] = d.zoneRows[y][x]; q.push(y * MW + x); }
  const hit = new Set();
  for (let h = 0; h < q.length; h++) { const x = q[h] % MW, y = (q[h] / MW) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy, j = Y * MW + X; if (X < 0 || Y < 0 || X >= MW || Y >= MH || own[j] || d.rows[Y][X] === '#') continue; own[j] = own[q[h]]; setCell(d.zoneRows, X, Y, own[j]); hit.add(ZROW_CH.indexOf(own[j])); n++; q.push(j); } }
  reZone(d, hit); return n;
}
// 半边镜像到另一半：地形、区域（A、B 对调）、下包区、前点、缺口。关键点不动
function mirror(d, west) {
  const fx = x => MW - 1 - x, fr = r => [MW - r[2], r[1], MW - r[0], r[3]], sw = k => (k[0] === 'A' ? 'B' : 'A') + ({ win: 'gar', gar: 'win' }[k.slice(1)] || k.slice(1));
  const side = k => { const i = d.zones.findIndex(z => z.k === k + 'site'), r = i < 0 ? EMPTY : d.zones[i].r; return r[2] ? (r[0] + r[2]) / 2 < MW / 2 : null; };
  const src = ['A', 'B'].find(k => side(k) === west), dst = src && other(src);
  const from = d.zones.slice(), map = {};
  from.forEach((z, i) => { map[ZROW_CH[i]] = ZROW_CH[/^[AB]/.test(z.k) ? zoneIdx(d, sw(z.k)) : i]; });
  for (let y = 0; y < MH; y++) for (let x = west ? 0 : MW / 2; x < (west ? MW / 2 : MW); x++) { setCell(d.rows, fx(x), y, d.rows[y][x]); setCell(d.zoneRows, fx(x), y, map[d.zoneRows[y][x]] || '.'); }
  reZone(d, d.zones.map((_, i) => i));
  if (src) {
    if (d.plant[src]) d.plant[dst] = typeof d.plant[src][0] === 'number' ? fr(d.plant[src]) : d.plant[src].map(fr);
    d.front[dst] = d.front[src].map(fr);
    d.gaps[dst] = d.gaps[src].map(o => ({ ...copy(o), r: fr(o.r), at: P(+(MW - o.at.x).toFixed(1), o.at.y) }));
  }
}

// ---------- 关键点：[路径, 说明, 组] ----------
const getAt = (d, path) => path.split('.').reduce((o, k) => o == null ? o : o[k], d);
const xy = p => Array.isArray(p) ? P(p[0], p[1]) : p;
function putAt(d, path, p) { const o = getAt(d, path); if (Array.isArray(o)) { o[0] = p.x; o[1] = p.y; } else { o.x = p.x; o.y = p.y; } d.man[path] = P(p.x, p.y); } // man 记手动改过的坐标，重新推算时照旧放回去
function dropMan(d, pre) { for (const k in d.man) if (k.startsWith(pre)) delete d.man[k]; }
const GRP = { ent: ['入口', '#ff9d2e'], def: ['守方', '#6fb4ff'], atk: ['攻方', '#ff7f5c'], bomb: ['下包和道具', '#ffe07a'], mid: ['中路', '#7fdca8'], ct: ['必争区', '#ff7ad1'] };
function pointList(d) {
  const o = [], add = (path, n, g, aim) => { if (getAt(d, path)) o.push({ path, n, g, aim: aim && getAt(d, aim) ? aim : null }); };
  const zn = k => (d.zones.find(z => z.k === k) || {}).n || k;
  if (d.sites) for (const k of ['A', 'B']) {
    const s = 'sites.' + k, S = d.sites[k];
    for (const e of ['main', 'link']) { const n = S.entries[e].name, q = `${s}.entries.${e}`; add(q + '.choke', n + ' 门口', 'ent'); add(q + '.staging', n + ' 集合点', 'atk'); add(q + '.flash', n + ' 进点闪', 'bomb'); add(q + '.defSmoke', n + ' 守方烟', 'def'); }
    add(s + '.smokes.back', k + ' 进攻烟一', 'bomb'); add(s + '.smokes.link', k + ' 进攻烟二', 'bomb'); add(s + '.recon', k + ' 侦察落点', 'bomb'); add(s + '.center', k + ' 点中心', 'bomb');
    S.retake.forEach((_, i) => add(`${s}.retake.${i}`, `${k} 回防口${i + 1}`, 'def')); S.plantSpots.forEach((_, i) => add(`${s}.plantSpots.${i}`, `${k} 进点要看${i + 1}`, 'bomb'));
    add(s + '.forward.pos', k + ' 守方前顶位', 'def', s + '.forward.aim');
  }
  if (d.mid) { add('mid.choke', '中路口', 'mid'); add('mid.forward.pos', '中路守方前顶位', 'mid', 'mid.forward.aim'); }
  d.atkSpawn.forEach((_, i) => add('atkSpawn.' + i, '攻方出生' + (i + 1), 'atk')); d.defSpawn.forEach((_, i) => add('defSpawn.' + i, '守方出生' + (i + 1), 'def'));
  if (d.control) for (const k in d.control) add(`control.${k}.pos`, zn(k) + ' 控图位', 'atk', `control.${k}.aim`);
  if (d.save) { d.save.atk.forEach((_, i) => add('save.atk.' + i, '攻方保枪' + (i + 1), 'atk')); d.save.def.forEach((_, i) => add('save.def.' + i, '守方保枪' + (i + 1), 'def')); }
  if (d.nav) for (const k in d.nav.defSpawnFor) d.nav.defSpawnFor[k].forEach((_, i) => add(`nav.defSpawnFor.${k}.${i}`, `守方开局去${k === 'mid' ? '中路' : k + ' 点'}${i + 1}`, 'def'));
  d.contest.forEach((c, j) => { for (const s of ['atk', 'def']) (c[s] || []).forEach((_, i) => add(`contest.${j}.${s}.${i}`, `${c.n} ${s === 'atk' ? '攻方' : '守方'}落脚位${i + 1}`, 'ct', `contest.${j}.${s}.${i}.aim`)); for (const s of ['atk', 'def']) if (c.hear && c.hear[s]) add(`contest.${j}.hear.${s}`, `${c.n} 听动静的位置`, 'ct', `contest.${j}.hear.${s}.aim`); });
  for (const k of ['A', 'B']) d.gaps[k].forEach((g, i) => add(`gaps.${k}.${i}.at`, `${k} ${g.name} 烟的落点`, 'bomb'));
  return o;
}

// ---------- 交给游戏的函数用 ----------
// 还没有关键点的图先拿区域中间的格子顶着，只为了能算视野、路程和前点暴露；不会写进文件
function roughSites(d) {
  const mid = k => { const i = d.zones.findIndex(z => z.k === k), L = []; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (i >= 0 && d.zoneRows[y][x] === ZROW_CH[i] && d.rows[y][x] === '.') L.push(P(x + 0.5, y + 0.5)); if (!L.length) return P(32.5, 27.5); const c = P(L.reduce((s, p) => s + p.x, 0) / L.length, L.reduce((s, p) => s + p.y, 0) / L.length); return L.sort((a, b) => D(a, c) - D(b, c))[0]; };
  const S = {};
  for (const k of ['A', 'B']) {
    const c = mid(k + 'site'), z = d.zones.find(q => q.k === k + 'site'), e = r => { const p = mid(k + r); return { choke: p, staging: p, flash: c, defSmoke: p, dir: P(0, 1), name: (d.zones.find(q => q.k === k + r) || {}).n || '' }; };
    S[k] = { key: k, zone: k + 'site', rect: z ? z.r.slice() : EMPTY.slice(), center: c, entries: { main: e('main'), link: e('link') }, smokes: { back: c, link: c }, retake: [mid(k + 'back')], recon: c, approach: ['site', 'main', 'lobby', 'link'].map(q => k + q), plantSpots: [], forward: { pos: c, aim: c } };
  }
  return S;
}
function toGame(d) {
  const o = { name: d.name, desc: d.desc, floors: [], covers: [], rows: d.rows, zoneRows: d.zoneRows, zones: d.zones, plant: { A: d.plant.A || EMPTY, B: d.plant.B || EMPTY }, spawnRects: d.spawnRects, linkAtk: d.linkAtk, sightOk: d.sightOk };
  if (d.base) o.know = d.base; // 从游戏地图复制来的：沿用那张图的“地图理解”（07_know.js），试打才和游戏一致
  if (d.front.A.length && d.front.B.length) o.front = d.front;
  if (d.gaps.A.length && d.gaps.B.length) o.gaps = d.gaps;
  const ct = d.contest.filter(c => c.atk && c.def); if (ct.length) o.contest = ct;
  const S = d.sites || roughSites(d), m = d.mid || (() => { const p = S.A.entries.link.choke; return { choke: p, dir: P(0, 1), forward: { pos: p, aim: p } }; })();
  Object.assign(o, { sites: () => copy(S), mid: () => copy(m), atkSpawn: () => copy(d.atkSpawn), defSpawn: () => copy(d.defSpawn), control: () => copy(d.control || {}), save: () => copy(d.save || { atk: [], def: [] }) });
  // 游戏会自己重算大道集合点，手动改过的要说一声才会照用
  if (d.nav) { const m = k => !!d.man[`sites.${k}.entries.main.staging`]; o.nav = m('A') || m('B') ? { ...d.nav, stageFix: { A: m('A'), B: m('B') } } : d.nav; }
  return o;
}
// 打开文件时先验一遍，坏文件不能把编辑器弄坏
function readDoc(txt) {
  let d; try { d = JSON.parse(txt); } catch (e) { throw new Error('这个文件不是 JSON，打不开'); }
  if (!d || d.kind !== KIND) throw new Error('这不是地图编辑器存的文件');
  if (d.v !== 1) throw new Error('这个文件是更新版本的编辑器存的，先更新编辑器');
  const rowsOk = (R, set) => Array.isArray(R) && R.length === MH && R.every(s => typeof s === 'string' && s.length === MW && [...s].every(c => set.includes(c)));
  if (!Array.isArray(d.zones) || !d.zones.length || !d.zones.every(z => ROLE[z.k] && typeof z.n === 'string' && Array.isArray(z.r) && z.r.length === 4) || new Set(d.zones.map(z => z.k)).size !== d.zones.length) throw new Error('文件里的区域列表不对');
  if (!rowsOk(d.rows, ROW_CH)) throw new Error('文件里的地形不是 64×54 格');
  if (!rowsOk(d.zoneRows, '.' + ZROW_CH.slice(0, d.zones.length))) throw new Error('文件里的区域格子不对');
  if (d.auto === undefined) d.auto = !d.sites; // 第一步的编辑器存的文件没有这一项
  if (d.man) for (const k in d.man) if (d.man[k] === 1) { const p = getAt(d, k); if (p) d.man[k] = copy(xy(p)); else delete d.man[k]; }
  const rect = r => Array.isArray(r) && r.length === 4 && r.every((v, i) => Number.isInteger(v) && v >= 0 && v <= (i % 2 ? MH : MW)), list = L => Array.isArray(L) && L.every(rect);
  for (const k of ['A', 'B']) if ((d.plant && d.plant[k] && !rect(d.plant[k]) && !list(d.plant[k])) || (d.front && d.front[k] && !list(d.front[k]))) throw new Error('文件里的下包区或前点不对');
  const b = blankDoc(''); for (const k in b) if (d[k] === undefined) d[k] = b[k];
  d.name = String(d.name || '没名字的地图'); d.id = /^[\w-]{1,40}$/.test(d.id) ? d.id : newId();
  try { MAPS.edit = toGame(d); applyMapData('edit'); pointList(d); } catch (e) { throw new Error('文件缺了东西，打不开：' + e.message); }
  return d;
}

// ---------- 清单：还缺什么、哪里不对 ----------
// lv 2 = 不改就打不了，1 = 提醒
function checklist(d, cs, why) {
  const out = [], add = (lv, t, at) => out.push({ lv, t, at }), ctr = r => P((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
  const cnt = {}, one = {}; WALK.forEach(w => { const z = zoneOf[w.k]; if (z >= 0) { const k = ZONES[z].k; cnt[k] = (cnt[k] || 0) + 1; one[k] = one[k] || w; } });
  const miss = ROLES.filter(r => !r.opt && !cnt[r.k]);
  if (miss.length) add(2, `还没刷的区域：${miss.map(r => r.t).join('、')}`);
  for (const [k, v] of [['A', 1], ['B', 2]]) {
    if (!d.plant[k]) { add(2, `${k} 点还没有下包区`); continue; }
    const L = WALK.filter(w => plantZ[w.k] === v), f = d.front[k];
    if (L.length < 12) add(2, `${k} 点能下包的地面只有 ${L.length} 格，太小`, ctr(areaRects(d, 'plant' + k)[0]));
    const off = L.filter(w => zoneOf[w.k] < 0 || ZONES[zoneOf[w.k]].k !== k + 'site'); if (off.length) add(1, `${k} 下包区有 ${off.length} 格不在 ${k} 点区域里`, off[0]);
    if (!f.length) add(1, `${k} 点没标前点：守方不会退到隔墙后面架缺口`);
    else { const n = L.filter(w => f.some(r => inRect(w, r))).length; if (!n) add(2, `${k} 前点里没有能下包的格子`, ctr(f[0])); else if (n === L.length) add(1, `${k} 整个下包区都算前点，没有后点`, ctr(f[0])); }
    if (f.length && !d.gaps[k].length) add(1, `${k} 点标了前点，没标缺口：守方不知道从哪架回来`);
    d.gaps[k].forEach(g => { let n = 0; for (let y = g.r[1]; y < g.r[3]; y++) for (let x = g.r[0]; x < g.r[2]; x++) if (walk(x, y)) n++; if (!n) add(1, `${k} 缺口“${g.name}”里没有能走的地面`, ctr(g.r)); });
  }
  if (!!d.front.A.length !== !!d.front.B.length) add(1, '只有一个点标了前点：两个点都标上才会用');
  for (const [k, n, L] of [['atk', '攻方', d.atkSpawn], ['def', '守方', d.defSpawn]]) if (L.length < 5) add(2, `${n}出生区站不下 5 个人`, ctr(d.spawnRects[k]));
  d.contest.forEach(c => { if (!c.atk || !c.def) add(1, `必争区“${c.n}”还没有落脚位：要两头都有路进来，里面至少 8 格地面`, ctr(c.r)); });
  if (!d.sites || !d.nav) add(2, why || '还没有入口、集合点这些关键点');
  for (const q of pointList(d)) { const p = xy(getAt(d, q.path)); if (!walkP(p.x, p.y)) /recon$|flash$|defSmoke$|smokes\.|\.at$/.test(q.path) ? add(1, `${q.n} (${p.x | 0}, ${p.y | 0}) 落在墙或箱子里，会偏到旁边`, p) : add(2, `${q.n} (${p.x | 0}, ${p.y | 0}) 不能站人`, p); }
  if (WALK.length) for (const p of mapProblems(cs)) if (!/ 不能站人$/.test(p.t)) add(/没有区域名|能互相看到/.test(p.t) ? 1 : 2, p.t, p.at);
  return out.sort((a, b) => b.lv - a.lv);
}
