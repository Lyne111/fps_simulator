// 战术板的界面。改动都走 edit()，它负责撤销、存档和重画
const $ = id => document.getElementById(id), KEY = 'fps-board-1:', esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const DOCS = {}, UC = { smoke: '#a9bccd', molly: '#ef6a3c', flash: '#fff3a8', recon: '#9be27c', wire: '#d79bff', bomb: '#ffffff' }, SC = { a: '#ffa53a', d: '#74b6ff' };
let pl, sample = null, k = 0, sel = null, tool = null, side = 'a', playT = null, playing = false, undo = [], redo = [], drag = null, TL = [], base = '', loaded = '', db = null, dl = null;
const store = (id, v) => { try { v === null ? localStorage.removeItem(KEY + 'plan:' + id) : localStorage.setItem(KEY + 'plan:' + id, JSON.stringify(v)); return true; } catch (e) { return false; } };
const say = (t, bad) => { const o = $('toast'); o.textContent = t; o.className = bad ? 'bad' : ''; o.hidden = false; clearTimeout(say.t); say.t = setTimeout(() => { o.hidden = true; }, 4200); };

// ---- 地图底图 ----
function drawBase() {
  if (loaded !== pl.map) { loadMap(pl.map); RT.clear(); loaded = pl.map; } let g = '', x0 = MW, y0 = MH, x1 = 0, y1 = 0; const cen = {};
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const t = grid[y * MW + x]; if (t === T_WALL) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
    g += `<rect x="${x}" y="${y}" width="1.03" height="1.03" fill="${t === T_CRATE ? '#a8713a' : t === T_LOW ? '#648791' : (x + y) % 2 ? '#cdc5ab' : '#d1c9b0'}"/>`; if (t !== T_CRATE && t !== T_LOW) { const n = zoneName(x, y); if (n !== '通道') (cen[n] = cen[n] || []).push([x + 0.5, y + 0.5]); } }
  for (const n in cen) { const c = cen[n], m = [0, 1].map(i => c.reduce((a, q) => a + q[i], 0) / c.length); let b = c[0], bd = 1e9; for (const q of c) { const d = Math.hypot(q[0] - m[0], q[1] - m[1]); if (d < bd) { bd = d; b = q; } } g += `<text x="${b[0]}" y="${b[1] + 0.35}" text-anchor="middle" font-size="1.05" fill="#46412f" stroke="#d1c9b0" stroke-width=".3" paint-order="stroke">${n}</text>`; }
  base = `<g>${g}</g>`; $('map').setAttribute('viewBox', `${x0 - 0.6} ${y0 - 0.6} ${x1 - x0 + 1.2} ${y1 - y0 + 1.2}`); $('map').innerHTML = base + '<g id="dyn"></g>'; $('mapn').textContent = MAP_NAME;
}
// ---- 会变的部分 ----
function dude(id, q, ghost) {
  const c = SC[id[0]], on = sel === id && !ghost, up = onLow(q[0] | 0, q[1] | 0); if (ghost) return `<circle cx="${q[0]}" cy="${q[1]}" r=".55" fill="none" stroke="${c}" stroke-width=".16" opacity=".75"/>`;
  const shape = id[0] === 'a' ? `<circle cx="${q[0]}" cy="${q[1]}" r="1.1"` : `<rect x="${q[0] - 1.05}" y="${q[1] - 1.05}" width="2.1" height="2.1" rx=".3"`;
  return `<g data-id="${id}">${shape} fill="${c}" stroke="${on ? '#fff' : '#0b1a1c'}" stroke-width="${on ? 0.3 : 0.16}"/>${up ? `<path d="M${q[0] - 0.6} ${q[1] - 1.5}l.6 -.6l.6 .6" fill="none" stroke="#57e3c1" stroke-width=".28"/>` : ''}<text x="${q[0]}" y="${q[1] + 0.5}" text-anchor="middle" font-size="1.4" font-weight="700" fill="#0b1a1c">${ROLE[id[1] - 1][0]}</text>${pl.tag[id] ? `<text x="${q[0]}" y="${q[1] + 2.15}" text-anchor="middle" font-size=".95" fill="#fff" stroke="#0b1a1c" stroke-width=".28" paint-order="stroke">${esc(pl.tag[id])}</text>` : ''}</g>`;
}
function item(u, i, n, t) { // t = 现在的时刻；编辑时本步的都画出来，播放时只画还在的
  const b = bornAt(u, i, TL), age = t - b, live = age >= -1e-6 && age < lastFor(u.k), edit = playT === null; if (edit ? i > k || (!live && i < k) : !live) return '';
  const on = sel === `${i}:${n}`, c = UC[u.k], R = u.k === 'smoke' || u.k === 'molly' ? UTIL[u.k].r : 0, tag = u.k === 'smoke' || u.k === 'molly' ? (live ? (edit ? '' : Math.ceil(lastFor(u.k) - age)) : '已散') : '';
  let g = `<g data-u="${i}:${n}">`;
  if (R) g += `<circle cx="${u.x}" cy="${u.y}" r="${R}" fill="${c}" fill-opacity="${live ? 0.62 : 0.12}" stroke="${on ? '#fff' : u.k === 'smoke' ? '#465b6b' : '#8f2c10'}" stroke-width="${on ? 0.3 : 0.14}" ${live ? '' : 'stroke-dasharray=".6 .4"'}/><text x="${u.x}" y="${u.y + 0.4}" text-anchor="middle" font-size="1.1" font-weight="700" fill="#0b1a1c">${UK[u.k]}${tag}</text>`;
  else if (u.k === 'bomb') g += `<rect x="${u.x - 0.65}" y="${u.y - 0.65}" width="1.3" height="1.3" transform="rotate(45 ${u.x} ${u.y})" fill="#fff" stroke="${on ? '#57e3c1' : '#c22f22'}" stroke-width=".32"/><text x="${u.x}" y="${u.y - 1.2}" text-anchor="middle" font-size="1" fill="#fff" stroke="#0b1a1c" stroke-width=".28" paint-order="stroke">下包</text>`;
  else { if (!edit && u.k !== 'wire') g += `<circle cx="${u.x}" cy="${u.y}" r="${(u.k === 'recon' ? UTIL.recon.r : 3) * Math.min(1, age / 0.6)}" fill="${c}" fill-opacity=".35"/>`; g += `<circle cx="${u.x}" cy="${u.y}" r=".75" fill="${c}" stroke="${on ? '#fff' : '#0b1a1c'}" stroke-width="${on ? 0.3 : 0.16}"/><text x="${u.x}" y="${u.y + 0.38}" text-anchor="middle" font-size="1" font-weight="700" fill="#0b1a1c">${UK[u.k][0]}</text>`; }
  return g + '</g>';
}
function draw() {
  const t = playT === null ? TL[k].t1 : playT; let g = '', top = '';
  const big = []; pl.steps.forEach((s, i) => s.u.forEach((u, n) => { const h = item(u, i, n, t); (u.k === 'smoke' || u.k === 'molly') ? big.push(h) : top += h; })); g += big.join('');
  if (playT === null && k) for (const id of idsOf(pl)) { const r = routeOf(pl, id, k); if (!r) continue; const s = r.pts.map(q => q.join()).join(' '), m = alongRoute(r, r.len / 2), v = pl.steps[k].v[id] || m; g += `<polyline points="${s}" fill="none" stroke="#0b1a1c" stroke-width=".5" stroke-linejoin="round" opacity=".7"/><polyline points="${s}" fill="none" stroke="${SC[id[0]]}" stroke-width=".26" stroke-linejoin="round"/>${dude(id, r.pts[0], true)}<circle data-r="${id}" cx="${v[0]}" cy="${v[1]}" r=".42" fill="${pl.steps[k].v[id] ? '#57e3c1' : '#fff'}" stroke="#0b1a1c" stroke-width=".14"/>`; }
  for (const id of idsOf(pl)) top += dude(id, playT === null ? posAt(pl, id, k) : whereAt(pl, TL, id, t));
  $('dyn').innerHTML = g + top; const f = TL.findIndex(s => t < s.t1), n = playT === null ? k : f < 0 ? TL.length - 1 : f; $('clock').textContent = `${stepName(n)}${playT === null && k ? '结束' : ''} · ${t.toFixed(1)} 秒`; if (document.activeElement !== $('note')) $('note').value = pl.steps[n].t;
  $('seek').value = 1000 * t / end();
}
const end = () => TL[TL.length - 1].t1 + 1.6;
function ui() {
  TL = timeline(pl); k = Math.min(k, pl.steps.length - 1); if (document.activeElement !== $('name')) $('name').value = pl.name; if (document.activeElement !== $('note')) $('note').value = pl.steps[k].t; $('note').placeholder = `${stepName(k)}：写一句要做什么、为什么（可以不写）`;
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; $('play').textContent = playing ? '暂停' : '播放'; $('play').disabled = pl.steps.length < 2;
  $('steps').innerHTML = pl.steps.map((s, i) => `<button data-k="${i}" aria-pressed="${i === k && playT === null}">${stepName(i)}<small>${i ? (TL[i].t1 - TL[i].t0).toFixed(1) + ' 秒' : '站位'}</small></button>`).join('') + (pl.steps.length <= MAXSTEP ? '<button data-add>加一步</button>' : '') + (pl.steps.length > 1 ? '<button data-cut class="quiet">删掉最后一步</button>' : '');
  for (const s of 'ad') $('t' + s).setAttribute('aria-pressed', idsOf(pl).some(i => i[0] === s));
  $('side').innerHTML = ['a', 'd'].map(s => `<button data-s="${s}" aria-pressed="${side === s}" style="--c:${SC[s]}">${SIDE[s]}的</button>`).join('');
  $('tools').innerHTML = Object.keys(UK).filter(u => u !== 'bomb' || side === 'a').map(u => { const n = usedOf(pl, side, u); return `<button data-t="${u}" aria-pressed="${tool === u}"><i style="--d:${UC[u]}"></i>${UK[u]}${STOCK[u] ? `<small${n > STOCK[u] ? ' style="color:var(--bad);font-weight:700"' : ''}>${n}/${STOCK[u]}</small>` : ''}</button>`; }).join('');
  inspect(); lists(); draw();
}
function inspect() {
  const o = $('insp'); if (o.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; const u = sel && sel.includes(':') && theItem(), s = pl.steps[k];
  if (u) o.innerHTML = `<h2>选中：${SIDE[u.s]}${UK[u.k]}</h2><div class="row" style="margin-bottom:8px">${[['go', '动身时扔'], ['end', '到位时扔']].map(([w, n]) => `<button data-w="${w}" aria-pressed="${(u.w || 'end') === w}">${u.k === 'bomb' ? n.replace('扔', '下') : n}</button>`).join('')}</div><label>备注<input type="text" id="un" maxlength="40" value="${esc(u.n)}"></label><button data-del>删掉它</button>`;
  else if (sel && posAt(pl, sel, k)) { const r = k && routeOf(pl, sel, k); o.innerHTML = `<h2>选中：${whoName(sel)}</h2><p>${esc(spotName(posAt(pl, sel, k)))}${r ? `<br>这一步要走 ${secOf(r).toFixed(1)} 秒` : ''}</p><label>名字旁的小字<input type="text" id="tg" maxlength="12" value="${esc(pl.tag[sel] || '')}" placeholder="例如：背包"></label><div class="row">${s.v[sel] ? '<button data-unvia>路线恢复自动</button>' : ''}${k && s.p[sel] ? '<button data-stay>这一步不动</button>' : ''}<button data-del>移出战术</button></div>`; }
  else o.innerHTML = `<h2>怎么用</h2><p>拖动选手，就是他这一步要到的位置，路线会自己找。拖路线上的白点，可以让他绕另一条路。</p><p>圆的是攻方，方的是守方。拖到矮墙上，就是踩上去。</p>`;
  if (k) o.innerHTML += `<div style="margin-top:12px"><button data-sync aria-pressed="${!!s.sync}">这一步同时到位</button></div>`;
}
function lists() {
  $('mine').innerHTML = Object.values(DOCS).sort((a, b) => (b.at || 0) - (a.at || 0)).map(d => `<div class="li"><button data-o="${d.id}" aria-pressed="${!sample && d.id === pl.id}">${esc(d.name)}<small>${esc(MAPS[d.map].name)}</small></button><button class="quiet" data-x="${d.id}" aria-label="删除 ${esc(d.name)}">删</button></div>`).join('') || '<p>还没有。新建一份，或者从样例改。</p>';
  $('sams').innerHTML = SAMPLES.map((s, i) => `${i && SAMPLES[i - 1].g === s.g ? '' : `<h3>${s.g}</h3>`}<div class="sm"><button data-m="${s.id}" aria-pressed="${sample === s.id}" style="--c:${SC[s.side]}">${s.name}</button></div>`).join('');
}
const theItem = () => { const [i, n] = sel.split(':'); return pl.steps[i] && pl.steps[i].u[n]; };
// ---- 改动、撤销、存档 ----
function keep() { pl.at = Date.now(); DOCS[pl.id] = pl; if (!store(pl.id, pl)) say('浏览器不让自动保存，记得存成文件', true); }
function mark() { undo.push(JSON.stringify(pl)); if (undo.length > 80) undo.shift(); redo = []; if (sample) { sample = null; pl.id = newPlan('', '').id; if (SAMPLES.some(s => s.name === pl.name)) pl.name += '（我改的）'; } }
function edit(f) { stop(); mark(); f(pl); keep(); ui(); }
function step(from, to) { if (!from.length) return; stop(); to.push(JSON.stringify(pl)); const id = pl.id; pl = JSON.parse(from.pop()); pl.id = id; sel = null; keep(); ui(); }
function show(d, sm) { stop(); pl = d; sample = sm || null; sel = null; tool = null; undo = []; redo = []; k = Math.min(1, pl.steps.length - 1); side = sm && sm[0] === 'd' ? 'd' : 'a'; drawBase(); ui(); try { localStorage.setItem(KEY + 'cur', sm ? 'sample:' + sm : pl.id); } catch (e) { /* 存不了就算了 */ } }
const fresh = map => { const d = newPlan(map, `${MAPS[map].name}新战术`); if (loaded !== map) { loadMap(map); loaded = map; RT.clear(); } for (let i = 1; i <= 5; i++) d.steps[0].p['a' + i] = spawnOf('a' + i); d.steps.push({ t: '', p: {}, v: {}, u: [], sync: 1 }); pl = d; keep(); show(d); };
// ---- 播放 ----
let last = 0; function stop() { playing = false; playT = null; }
function frame(now) { if (!playing) return; playT += Math.min(0.1, (now - last) / 1000) * 2.5; last = now; if (playT >= end()) { stop(); k = pl.steps.length - 1; ui(); return; } draw(); requestAnimationFrame(frame); }
function toggle() { if (pl.steps.length < 2) return; if (playing) playing = false; else { if (playT === null) playT = 0; playing = true; last = performance.now(); requestAnimationFrame(frame); } sel = null; tool = null; ui(); }
// ---- 鼠标 ----
const at = e => { const q = new DOMPoint(e.clientX, e.clientY).matrixTransform($('map').getScreenCTM().inverse()); return [q.x, q.y]; };
$('map').onpointerdown = e => {
  if (e.button) return; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); if (playT !== null) { const t = playT; stop(); const i = TL.findIndex(s => t < s.t1); k = i < 0 ? TL.length - 1 : i; return ui(); }
  const o = e.target.closest('[data-id],[data-u],[data-r]'), q = at(e);
  if (tool) { const u = { k: tool, x: 0, y: 0, s: side, w: 'end', n: '' }, s = snap(...q); [u.x, u.y] = tool === 'bomb' ? s : [+q[0].toFixed(1), +q[1].toFixed(1)]; return edit(() => { pl.steps[k].u.push(u); sel = `${k}:${pl.steps[k].u.length - 1}`; if (!e.shiftKey) tool = null; }); }
  if (!o) { sel = null; return ui(); } const d = o.dataset; sel = d.id || d.u || d.r; if (d.u) k = +d.u.split(':')[0] <= k ? k : +d.u.split(':')[0]; drag = { ...d, from: [e.clientX, e.clientY], on: false }; $('map').setPointerCapture(e.pointerId); ui();
};
$('map').onpointermove = e => {
  if (!drag) return; if (!drag.on) { if (Math.hypot(e.clientX - drag.from[0], e.clientY - drag.from[1]) < 4) return; mark(); drag.on = true; } const q = at(e);
  if (drag.id) { pl.steps[k].p[drag.id] = snap(...q); } else if (drag.r) pl.steps[k].v[drag.r] = snap(...q); else { const u = theItem(), s = u.k === 'bomb' ? snap(...q) : q.map(v => +v.toFixed(1)); [u.x, u.y] = s; }
  TL = timeline(pl); draw();
};
$('map').onpointerup = $('map').onpointercancel = () => { const on = drag && drag.on; drag = null; if (on) { keep(); ui(); } };
// ---- 按钮 ----
const on = (id, f) => { $(id).onclick = e => { const b = e.target.closest('button'); if (b) f(b.dataset, b); }; };
on('news', d => fresh(d.n)); on('sams', d => { const s = SAMPLES.find(x => x.id === d.m); loadMap('mist'); loaded = 'mist'; RT.clear(); show(s.build(), s.id); });
let gone = null; on('mine', d => { if (d.o) return show(DOCS[d.o]); if (d.back) { DOCS[gone.id] = gone; store(gone.id, gone); return lists(); } const x = DOCS[d.x]; gone = x; delete DOCS[d.x]; store(d.x, null); if (x.id === pl.id) { const s = SAMPLES[0]; loadMap('mist'); loaded = 'mist'; RT.clear(); show(s.build(), s.id); } else lists(); $('mine').insertAdjacentHTML('afterbegin', `<div class="sm"><button data-back="1">撤销删除“${esc(x.name)}”</button></div>`); });
for (const s of 'ad') $('t' + s).onclick = () => edit(() => { const has = idsOf(pl).filter(i => i[0] === s); if (has.length) for (const id of has) drop(id); else for (let i = 1; i <= 5; i++) pl.steps[0].p[s + i] = spawnOf(s + i); sel = null; });
const drop = id => { for (const s of pl.steps) { delete s.p[id]; delete s.v[id]; } delete pl.tag[id]; };
const del = () => sel && edit(() => { if (sel.includes(':')) { const [i, n] = sel.split(':'); pl.steps[i].u.splice(n, 1); } else drop(sel); sel = null; });
on('side', d => { side = d.s; if (side === 'd' && tool === 'bomb') tool = null; ui(); }); on('tools', d => { stop(); tool = tool === d.t ? null : d.t; sel = null; ui(); });
on('steps', (d, b) => { if (d.k) { stop(); k = +d.k; sel = null; return ui(); } if ('add' in d) return edit(() => { pl.steps.push({ t: '', p: {}, v: {}, u: [], sync: 1 }); k = pl.steps.length - 1; }); edit(() => { pl.steps.pop(); sel = null; }); });
$('insp').onclick = e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if ('del' in d) return del(); edit(() => { const s = pl.steps[k]; if (d.w) theItem().w = d.w; if ('unvia' in d) delete s.v[sel]; if ('stay' in d) { delete s.p[sel]; delete s.v[sel]; } if ('sync' in d) s.sync ? delete s.sync : s.sync = 1; }); };
$('insp').onchange = e => { const v = e.target.value.trim(), s = sel; edit(() => { if (e.target.id === 'un') theItem().n = v; else if (v) pl.tag[s] = v; else delete pl.tag[s]; }); };
$('name').onchange = e => edit(() => { pl.name = e.target.value.trim() || '没起名的战术'; }); $('note').onchange = e => { const i = k; edit(() => { pl.steps[i].t = e.target.value.trim(); }); };
$('undo').onclick = () => step(undo, redo); $('redo').onclick = () => step(redo, undo); $('play').onclick = toggle;
$('seek').oninput = e => { playing = false; playT = e.target.value / 1000 * end(); $('play').textContent = '播放'; draw(); };
addEventListener('keydown', e => { const f = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range', c = e.ctrlKey || e.metaKey, z = e.key.toLowerCase(); if ($('dlg').open || f) return;
  if (c && z === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); } else if (c && z === 'y') { e.preventDefault(); step(redo, undo); } else if (z === 'delete' || z === 'backspace') del(); else if (z === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); toggle(); } else if (z === 'escape') { tool = null; sel = null; ui(); } });
// ---- 交给 Claude、存文件、打开 ----
const flush = () => { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) a.blur(); };
$('copy').onclick = () => { flush(); const t = describe(pl); navigator.clipboard.writeText(t).then(() => say('已复制，直接贴到和 Claude 的对话里就行'), () => say('浏览器不让复制，请用“存成文件”', true)); };
$('file').onclick = async () => { flush(); const name = (pl.name.replace(/[\\/:*?"<>|]/g, '').trim() || '战术') + '.json', body = JSON.stringify(pl, null, 1);
  if (window.claude && window.claude.use) { if (!dl) return say('这里现在存不了文件，请用“复制给 Claude”', true); try { await dl.save({ filename: name, data: body }); say(`已保存 ${name}`); } catch (e) { say('没有存成，可以再试一次', true); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); say(`已下载 ${name}`); };
$('send').onclick = async () => { flush(); const b = $('send'); b.disabled = true; try { await db.doc('plans/' + pl.id).set({ name: pl.name, map: pl.map, text: describe(pl), at: Date.now() }); say(`“${pl.name}”已经交过去了，在对话里跟 Claude 说一声就行`); } catch (e) { say('没有交成，请用“复制给 Claude”', true); } b.disabled = false; };
const take = t => { let d; try { d = readPlan(t); } catch (e) { return say(e.message, true); } if (DOCS[d.id] && JSON.stringify(DOCS[d.id].steps) !== JSON.stringify(d.steps)) { d.id = newPlan('', '').id; d.name = (d.name + '（打开的）').slice(0, 40); } pl = d; keep(); $('dlg').close(); show(d); say(`已打开“${d.name}”`); };
$('open').onclick = () => { $('paste').value = ''; $('fin').value = ''; $('dlg').showModal(); }; $('dno').onclick = () => $('dlg').close(); $('dok').onclick = () => take($('paste').value); $('fin').onchange = async e => { const f = e.target.files[0]; if (f) take(await f.text()); };
if (window.claude && window.claude.use) { window.claude.use('db').then(v => { db = v; if (v) { $('send').hidden = false; } }, () => {}); window.claude.use('downloads').then(v => { dl = v; }, () => {}); }
// ---- 开始 ----
$('news').innerHTML = Object.keys(MAPS).map(m => `<button data-n="${m}">${esc(MAPS[m].name)}</button>`).join('');
let cur = ''; try { cur = localStorage.getItem(KEY + 'cur') || ''; for (let i = 0; i < localStorage.length; i++) { const n = localStorage.key(i); if (n.startsWith(KEY + 'plan:')) try { const o = JSON.parse(localStorage.getItem(n)), d = readPlan(JSON.stringify(o)); d.at = o.at; DOCS[d.id] = d; } catch (e) { /* 坏的一份不影响别的，也不删 */ } } } catch (e) { /* 没有存档 */ }
if (DOCS[cur]) show(DOCS[cur]); else { const s = SAMPLES.find(x => 'sample:' + x.id === cur) || SAMPLES[0]; loadMap('mist'); loaded = 'mist'; show(s.build(), s.id); }
