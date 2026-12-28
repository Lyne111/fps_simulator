// ======================= 教练 UI =======================
const $ = id => document.getElementById(id);
const UI = { speed: 2, paused: false, cards: [], tab: 0, seen: [0, 0, 0], histN: -1, sumShown: false, feedKey: '' };
const PHASE_NAMES = { setup: '准备', control: '控图拿信息', gather: '集合', exec: '执行进攻', reset: '停手重整', post: '守包', fake: '佯攻' };
const UTIL_SHORT = { smoke: '烟', flash: '闪', molly: '火', recon: '侦', wire: '线', dash: '冲' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 枪械剪影（viewBox 48x16，朝右）与小图标
const GUN_SVG = (() => {
  const g = d => `<svg viewBox="0 0 48 16" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
  return {
    pistol: g('M14 4h14v4h-8l-1 1v5h-4l1-6h-2z'),
    sentry: g('M12 4h18v1h2v3h-11l-1 1v5h-4l1-6h-5z'),
    magnum: g('M10 4h20v3h-6v2l-2 1h-2l-1 4h-4l1-5-2-1h-4z'),
    viper: g('M4 6h6V4h20v2h4v3H26l-1 6h-3l-1-6h-2l-1 4h-3l1-4H10v2H4z'),
    falcon: g('M1 6l6-1h4V4h24v1h9v2h-9v2h-7l-2 5h-3l1-5h-3l-1 3h-3l1-3h-6l-6 2H1z'),
    longbow: g('M1 7l7-2h4V5h6V3h6v2h23v2H26v2h-5l-2 5h-3l1-5h-5l-5 2H1zM18 3h7v1h-7z'),
  };
})();
const ICON = {
  light: '<svg class="ic" viewBox="0 0 12 14" aria-label="轻甲"><path fill="none" stroke="#9fd3ff" stroke-width="1.4" d="M6 1l4.5 2v4c0 3-2 5-4.5 6-2.5-1-4.5-3-4.5-6V3z"/><path fill="#9fd3ff" d="M6 1v12c-2.5-1-4.5-3-4.5-6V3z"/></svg>',
  heavy: '<svg class="ic" viewBox="0 0 12 14" aria-label="重甲"><path fill="#9fd3ff" d="M6 1l4.5 2v4c0 3-2 5-4.5 6-2.5-1-4.5-3-4.5-6V3z"/></svg>',
  bomb: '<svg class="ic" viewBox="0 0 14 14" aria-label="炸弹"><rect x="1.5" y="4" width="11" height="8" rx="1.5" fill="#ff7a5c"/><rect x="5" y="1.5" width="4" height="3" fill="#ffb38a"/></svg>',
};
function buildUI() {
  for (const t of [0, 1]) { $('lt' + t).textContent = `${TEAMS[t].name} 语音`; $('lt' + t).style.setProperty('--tc', TEAMS[t].light); }
  for (const t of [0, 1, 2]) $('lt' + t).onclick = () => setLogTab(t);
  for (const t of [0, 1]) {
    const T = TEAMS[t];
    $(t ? 'sideR' : 'sideL').innerHTML =
      `<div class="th" style="--tc:${T.color}"><span style="color:${T.color};font-size:17px;font-weight:700">${esc(T.name)}</span><span id="ec${t}"></span></div>` +
      T.players.map((d, i) => `<button class="card" id="c${t * 5 + i}" style="--tc:${T.color}">
        <div class="r1"><span><span class="nm">${esc(d.name)}</span><span class="role">${ROLES[d.role].name}</span></span><span class="money"></span></div>
        <div class="bar"><i></i><u></u></div>
        <div class="r2"><span class="wpn"><span class="gun"></span><span class="gtx"></span><span class="gic"></span></span><span class="kda"></span></div>
        <div class="intent"></div><div class="ut"></div></button>`).join('');
    $(t ? 'tsR' : 'tsL').innerHTML = t
      ? `<div class="num" id="sc1" style="color:${T.color}">0</div><div><div class="tn" title="团队沟通 ${T.comm}（越高，指挥整理信息越勤）">${esc(T.name)}</div><span class="sideTag" id="sd1"></span></div>`
      : `<div><div class="tn" title="团队沟通 ${T.comm}（越高，指挥整理信息越勤）">${esc(T.name)}</div><span class="sideTag" id="sd0"></span></div><div class="num" id="sc0" style="color:${T.color}">0</div>`;
  }
  UI.cards = G.players.map(p => {
    const el = $('c' + p.id);
    el.addEventListener('click', () => { R.follow = R.follow === p.id ? -1 : p.id; if (R.follow >= 0) setDirector(false); onSelect(R.follow); });
    return { el, money: el.querySelector('.money'), hp: el.querySelector('.bar i'), ar: el.querySelector('.bar u'), gun: el.querySelector('.gun'), gtx: el.querySelector('.gtx'), gic: el.querySelector('.gic'), gunKey: '', icKey: '', kda: el.querySelector('.kda'), intent: el.querySelector('.intent'), ut: el.querySelector('.ut'), utKey: '' };
  });
}
function onSelect(id) { UI.cards.forEach((c, i) => c.el.classList.toggle('sel', i === id)); }

function updateUI() {
  const now = G.time;
  // 顶部
  for (const t of [0, 1]) {
    $('sc' + t).textContent = G.score[t];
    const sd = $('sd' + t);
    const atk = t === G.atk;
    sd.textContent = atk ? '进攻' : '防守';
    sd.className = 'sideTag ' + (atk ? 'atk' : 'def');
    $('ec' + t).textContent = G.brains[t].econ ? ECON_NAMES[G.brains[t].econ] : '';
  }
  const half = G.round <= 12 ? '上半场' : G.round <= 24 ? '下半场' : '加时';
  $('rnd').textContent = `${MAP_NAME} · 第 ${G.round} 回合 · ${half}`;
  const clock = $('clock'), ph = $('ph');
  if (G.phase === 'buy') { clock.textContent = fmtT(G.phaseT); clock.className = ''; ph.textContent = '购买阶段'; }
  else if (G.phase === 'live') {
    if (G.spike.state === 'planted') { clock.textContent = fmtT(RULES.spikeTime - (now - G.spike.plantT)); clock.className = 'spike'; ph.textContent = `炸弹已安放 · ${G.spike.site} 点`; }
    else { clock.textContent = fmtT(RULES.roundTime - G.t); clock.className = ''; ph.textContent = G.spike.state === 'dropped' ? '炸弹掉落' : ''; }
  } else if (G.phase === 'end') { ph.textContent = '回合结束'; }
  else if (G.phase === 'over') { ph.textContent = '比赛结束'; clock.textContent = `${G.score[0]} : ${G.score[1]}`; clock.className = ''; }

  // 战术板
  const ab = G.brains[G.atk], db = G.brains[1 - G.atk];
  let ah = '—', dh = '—';
  if (ab.plan) {
    const site = G.planted ? G.spike.site : (ab.phase === 'control' ? '?' : ab.site);
    ah = `${PLAN_NAMES[ab.plan]} · 目标 ${site} 点 · ${PHASE_NAMES[ab.saving ? 'post' : ab.phase] || ''}${ab.saving ? '（保枪）' : ''}`;
    if (ab.saving) ah = `${PLAN_NAMES[ab.plan]} · 放弃进攻，保枪`;
  }
  if (db.form) {
    dh = `阵型 A${db.form[0]} · 中${db.form[1]} · B${db.form[2]}`;
    if (db.retake && db.retake.phase === 'save') dh += ' · 保枪';
    else if (db.retake) dh += ` · 回防 ${db.retake.site}（${db.retake.phase === 'go' ? '进点' : '集合中'}）`;
    else if (db.push && !db.push.done) dh += ` · ${db.push.site} 点集合回防`;
  }
  { const hn = t => G.players.filter(p => p.alive && p.team === t && p.hunting).length, ha = hn(G.atk), hd = hn(1 - G.atk);
    if (ha) ah += ` · 派 ${ha} 人搜保枪人员`; if (hd) dh += ` · 派 ${hd} 人搜保枪人员`; }
  let ch = '';
  if (G.phase === 'live' && G.spike.state !== 'planted') {
    const dt = 1 - G.atk, dps = alive(dt);
    const part = (site, ent) => {
      const ps = dps.filter(p => db.area && db.area[p.id] === site && !(p.task && p.task.fwdUntil));
      const es = ps.map(p => entOf(p.task, site));
      const n = es.filter(e => e === ent).length, both = ps.find(p => entOf(p.task, site) === 'both');
      const nm = SITES[site].entries[ent].name;
      if (n >= 2) return `${nm} ${n}（交叉）`;
      if (n === 1) return `${nm} 1`;
      if (both) return `${nm} ${both.task.watchE ? (both.task.watchE === ent ? '后点独守' : '只听') : both.task.watch ? '轮看' : '深位'}`;
      return ent === 'link' && linkFree(1 - G.atk, site) ? `${nm} 安全` : `${nm} 0`;
    };
    const mid = dps.filter(p => db.area && db.area[p.id] === 'mid').length;
    ch = [part('A', 'main'), part('A', 'link'), `中 ${mid}`, part('B', 'link'), part('B', 'main')].join(' · ');
  }
  let ih = '';
  if (G.phase === 'live' && G.heat) {
    const loc = [0, 1].map(t => `${TEAMS[t].name} 已定位 ${G.located[t]}/${alive(1 - t).length}`).join(' · ');
    const mc = midOwner();
    ih = `${loc} · 图权 ${[0, 1].map(t => `${TEAMS[t].name} ${ctlCount(t)}`).join(' / ')} 处，中路 ${mc >= 0 ? TEAMS[mc].name : '争夺中'}`;
    const rt = G.trail[1 - G.atk]; // v17.1 守方指挥对转点的判断
    if (rt.rot) ih += ` ｜ 守方判断：${ROT_TXT[rt.rot.lv]}${rt.rot.to}（${rt.rot.why}）`;
    if (rt.heads > 1) ih += ` ｜ 守方算出至少 ${rt.heads} 人`;
    const ab = G.brains[G.atk];
    if (ab.plan === 'default' && G.spike.state !== 'planted') {
      if (ab.phase === 'control') ih += ` ｜ 控图 · peek ${G.rinfo.jig}/${G.rinfo.jigInfo} · 决策中…`;
      else if (ab.why) ih += ` ｜ ${ab.why}`;
    }
  }
  $('board').innerHTML = `<div><b style="background:${TEAMS[G.atk].color}">进攻</b><span>${esc(TEAMS[G.atk].name)}：${esc(ah)}</span></div>
    <div><b style="background:${TEAMS[1 - G.atk].color}">防守</b><span>${esc(TEAMS[1 - G.atk].name)}：${esc(dh)}</span></div>` +
    (ch ? `<div><b style="background:#5a4a2e">覆盖</b><span class="info">${esc(ch)}</span></div>` : '') +
    (ih ? `<div><b style="background:#3b5f68">情报</b><span class="info">${esc(ih)}</span></div>` : '');

  // 选手卡
  for (const p of G.players) {
    const c = UI.cards[p.id];
    c.el.classList.toggle('dead', !p.alive);
    c.money.textContent = '¤' + p.money;
    c.hp.style.width = (p.alive ? p.hp : 0) * 0.8 + '%';
    c.hp.style.background = p.hp > 50 ? '#7ee081' : p.hp > 25 ? '#ffd166' : '#ff5a4a';
    c.ar.style.width = (p.alive ? p.armor : 0) * 0.4 + '%';
    const w = WEAPONS[p.weapon];
    if (c.gunKey !== p.weapon) { c.gunKey = p.weapon; c.gun.innerHTML = GUN_SVG[p.weapon] || ''; c.gun.title = w.name; }
    c.gtx.textContent = `${w.name}${p.pickedW ? '·捡' : ''} ${p.dry ? '没子弹' : p.mag + '/' + p.ammo}`;
    const ik = (p.armor >= 50 ? 'H' : p.armor > 0 ? 'L' : '') + (G.spike.state === 'carried' && G.spike.carrier === p.id ? 'B' : '');
    if (ik !== c.icKey) { c.icKey = ik; c.gic.innerHTML = (ik.includes('H') ? ICON.heavy : ik.includes('L') ? ICON.light : '') + (ik.includes('B') ? ICON.bomb : ''); }
    c.kda.textContent = `${p.stats.k} / ${p.stats.d} / ${p.stats.a}`;
    c.el.classList.toggle('igl', !!G.igl && G.igl[p.team] === p.id);
    c.intent.textContent = p.alive ? (G.phase === 'buy' ? '购买中' : R.view >= 0 && p.team !== R.view ? hideIntent(p.intent) : p.intent) : '阵亡';
    const uk = Object.entries(ROLES[p.role].util).map(([k, max]) => k + (p.util[k] || 0)).join();
    if (uk !== c.utKey) {
      c.utKey = uk;
      c.ut.innerHTML = Object.entries(ROLES[p.role].util).map(([k, max]) => `<span class="${p.util[k] ? '' : 'z'}">${UTIL_SHORT[k]}×${p.util[k] || 0}</span>`).join('');
    }
  }

  // 击杀播报
  const fk = G.feed.map(f => f.t).join();
  if (fk !== UI.feedKey) {
    UI.feedKey = fk;
    $('feed').innerHTML = G.feed.map(f => `<div class="kf"><span style="color:${f.kt >= 0 ? TEAMS[f.kt].light : '#ffb38a'}">${esc(f.k)}</span>${f.how ? `<span class="how">${esc(f.how)}</span>` : ''}<span class="w">${esc(f.w)}</span>${f.head ? '<span class="hs">爆头</span>' : ''}<span style="color:${TEAMS[f.vt].light}">${esc(f.v)}</span></div>`).join('');
  }

  // 横幅
  const bn = $('banner');
  if (G.banner && now - G.banner.t < 3.2) {
    bn.style.opacity = 1;
    bn.querySelector('.bt').textContent = G.banner.text;
    bn.querySelector('.bt').style.color = TEAMS[G.banner.team].light;
    bn.querySelector('.bs').textContent = G.banner.sub;
  } else bn.style.opacity = 0;

  // 回合记录
  if (G.history.length !== UI.histN) {
    UI.histN = G.history.length;
    const tag = { elim: '歼', detonate: '爆', defuse: '拆', time: '时' };
    $('hist').innerHTML = G.history.map(h => `<div class="hb${h.r === 13 || h.r === 25 ? ' half' : ''}" style="background:${TEAMS[h.win].color}" title="第${h.r}回合 ${esc(TEAMS[h.win].name)} ${REASON[h.reason]}">${tag[h.reason]}<span class="s">${h.r}</span></div>`).join('');
  }
  renderLog();
  if (G.phase === 'over' && !UI.sumShown) { UI.sumShown = true; showSummary(); }
}

// ---- 文字播报：两队语音频道 + 解说 ----
// 只画当前打开的标签；没打开的有新消息就在标签上亮一个小圆点
// v15.3 只看某一队的视角时，对面的假埋和藏点不说破
const hideIntent = s => s.includes('假埋中') ? '下包中' : /假埋|藏在|听到埋包|埋包声停了/.test(s) ? '架枪' : s;
const logList = tab => tab < 2 ? G.voice[tab] : G.log;
const lastId = L => L.length ? L[L.length - 1].id : 0;
function logLine(tab, l) {
  const p = document.createElement('p'), em = document.createElement('em');
  if (tab === 2) {
    p.className = l.kind;
    if (l.team >= 0 && l.kind === 'call') p.style.color = TEAMS[l.team].light;
    em.textContent = l.kind === 'big' ? `R${l.r}` : `R${l.r} ${fmtT(l.t)}`;
    p.append(em, l.msg);
    return p;
  }
  p.className = 'v ' + l.kind;
  if (l.kind === 'round') { p.textContent = l.text; return p; }
  em.textContent = fmtT(l.t);
  const b = document.createElement('b');
  b.style.color = TEAMS[tab].light; b.textContent = l.by;
  p.append(em, b);
  for (const [on, cls, tx] of [[l.igl, 'igl', '指挥'], [l.dead, 'dead', '阵亡']]) if (on) { const s = document.createElement('span'); s.className = 'vt ' + cls; s.textContent = tx; p.append(s); }
  p.append(l.text);
  return p;
}
function renderLog() {
  const el = $('log'), L = logList(UI.tab), id = lastId(L);
  if (id > UI.seen[UI.tab]) {
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
    let i = L.length; while (i > 0 && L[i - 1].id > UI.seen[UI.tab]) i--;
    const f = document.createDocumentFragment();
    for (; i < L.length; i++) f.append(logLine(UI.tab, L[i]));
    el.append(f);
    UI.seen[UI.tab] = id;
    while (el.childElementCount > (UI.tab === 2 ? 400 : VOICE_KEEP)) el.firstElementChild.remove();
    if (atBottom) el.scrollTop = el.scrollHeight;
  }
  for (const t of [0, 1, 2]) $('lt' + t).classList.toggle('new', t !== UI.tab && lastId(logList(t)) > UI.seen[t]);
}
function setLogTab(t) {
  UI.tab = t; UI.seen[t] = 0;
  for (const k of [0, 1, 2]) { $('lt' + k).classList.toggle('on', k === t); $('lt' + k).setAttribute('aria-selected', k === t); }
  $('log').innerHTML = '';
  renderLog();
  $('log').scrollTop = $('log').scrollHeight;
}

function showSummary() {
  const w = G.winner, l = 1 - w;
  const acs = p => p.stats.rounds ? p.stats.cs / p.stats.rounds : 0;
  const mvp = G.players.filter(p => p.team === w).sort((a, b) => acs(b) - acs(a))[0];
  const rows = [...G.players].sort((a, b) => a.team - b.team || acs(b) - acs(a)).map(p => `<tr>
    <td><span style="color:${TEAMS[p.team].color};font-weight:700">${esc(p.name)}</span> <span class="role">${ROLES[p.role].name}</span>${p === mvp ? '<span class="mvp">MVP</span>' : ''}</td>
    <td>${acs(p).toFixed(0)}</td><td>${p.stats.k}</td><td>${p.stats.d}</td><td>${p.stats.a}</td>
    <td>${(p.stats.dmg / Math.max(1, p.stats.rounds)).toFixed(0)}</td><td>${(100 * p.stats.hs / Math.max(1, p.stats.hits)).toFixed(0)}%</td><td>${p.stats.fk}</td><td>${p.stats.tr}</td><td>${(100 * p.stats.trd / Math.max(1, p.stats.d)).toFixed(0)}%</td><td>${p.stats.hw}-${p.stats.hl}</td><td>${p.stats.pw}-${p.stats.pl}</td><td>${p.stats.loud}</td><td>${p.stats.dive || 0}/${p.stats.bf || 0}</td><td>${p.stats.plants}/${p.stats.defuses}</td></tr>`).join('');
  const atkW = [0, 1].map(t => G.history.filter(h => h.win === t && h.atk === t).length);
  const defW = [0, 1].map(t => G.history.filter(h => h.win === t && h.atk !== t).length);
  $('sumBox').innerHTML = `<h2 style="color:${TEAMS[w].color}">${esc(TEAMS[w].name)} 获胜 ${G.score[w]} : ${G.score[l]}</h2>
    <div style="color:var(--mute)">${MAP_NAME} · 共 ${G.round} 回合 · 种子 ${G.seed} · ${esc(TEAMS[0].name)} 进攻 ${atkW[0]} 胜 / 防守 ${defW[0]} 胜 · ${esc(TEAMS[1].name)} 进攻 ${atkW[1]} 胜 / 防守 ${defW[1]} 胜</div>
    <div style="color:var(--mute);margin-top:4px">${[0, 1].map(t => { const I = G.teamInfo[t]; return `${esc(TEAMS[t].name)}：防守前顶 ${I.fwd} 次（击杀 ${I.fwdKill} / 阵亡 ${I.fwdDeath} / 拿到信息 ${I.fwdInfo}）· 进攻推进拿图 ${I.space} 次 · peek 拿到信息 ${I.jigInfo} 次 · 提前补位 ${I.shift} 次 · 听声定位 ${I.heard} 次<br>　沟通 ${TEAMS[t].comm} · 处理报点平均 ${(G.players.filter(p => p.team === t).reduce((a, p) => a + procDelay(p), 0) / 5).toFixed(2)}s · 残局支援 ${I.supp} 次（支援击杀 ${I.suppK}）`; }).join('<br>')}</div>
    <div class="scroll"><table><thead><tr><th>选手</th><th>ACS</th><th>击杀</th><th>死亡</th><th>助攻</th><th>ADR</th><th>爆头率</th><th>首杀</th><th title="队友阵亡 3 秒内击杀了凶手">补枪</th><th title="自己阵亡后被队友补掉的比例">被补率</th><th title="作为架枪方的击杀-阵亡">架枪</th><th title="作为拉枪方的击杀-阵亡">拉枪</th><th title="该静步时跑动、脚步被敌人听到的次数">跑步暴露</th><th title="主动钻敌方烟 / 听声对着烟开枪">钻烟/打烟</th><th>下包/拆包</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="row" style="margin-top:14px"><button class="btn" id="sumNew">新比赛</button><button class="btn" id="sumSame">同种子重播</button><button class="btn" id="sumClose">关闭</button></div>`;
  $('sum').classList.add('show');
  $('sumNew').onclick = () => startMatch(randSeed());
  $('sumSame').onclick = () => startMatch(G.seed);
  $('sumClose').onclick = () => $('sum').classList.remove('show');
}

const randSeed = () => Math.floor(Math.random() * 900000) + 1000;
function startMatch(seed) {
  newMatch(seed);
  UI.seen = [0, 0, 0]; UI.histN = -1; UI.sumShown = false; UI.feedKey = '';
  $('log').innerHTML = ''; $('feed').innerHTML = '';
  $('sum').classList.remove('show');
  $('seed').value = seed;
  R.follow = -1; onSelect(-1);
  UI.acc = 0;
}
function setSpeed(s) {
  UI.speed = s;
  document.querySelectorAll('.spd').forEach(b => b.classList.toggle('on', +b.dataset.s === s));
}
function skipRound() {
  if (G.phase === 'over') return;
  const r = G.round;
  let n = 0;
  while (G.phase !== 'over' && (G.round === r || G.phase === 'buy') && n < 60000) { step(); n++; if (G.round !== r && G.phase === 'buy') break; }
}

function setMapButtons() {
  document.querySelectorAll('.mp').forEach(b => { const on = b.dataset.m === MAP_ID; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
// 换图：重建地形与画面，用同一个种子重开，方便对比两张图
function switchMap(id) {
  if (id === MAP_ID) return;
  loadMap(id);
  rebuildRenderMap();
  setMapButtons();
  startMatch(G.seed);
}
function boot(saved) {
  rosterLoad();
  if (saved.map && saved.map !== MAP_ID) loadMap(saved.map);
  newMatch(saved.seed || randSeed());
  buildUI();
  initRender($('cv'));
  $('play').onclick = () => { UI.paused = !UI.paused; $('play').textContent = UI.paused ? '继续' : '暂停'; $('play').classList.toggle('on', UI.paused); };
  document.querySelectorAll('.spd').forEach(b => b.addEventListener('click', () => setSpeed(+b.dataset.s)));
  $('skip').onclick = skipRound;
  $('maps').innerHTML = Object.entries(MAPS).map(([k, m]) => `<button class="btn mp" data-m="${k}" title="${esc(m.desc)}">${esc(m.name)}</button>`).join('');
  document.querySelectorAll('.mp').forEach(b => b.addEventListener('click', () => switchMap(b.dataset.m)));
  setMapButtons();
  $('newm').onclick = () => startMatch(randSeed());
  $('rosb').onclick = rosterOpen;
  $('go').onclick = () => { const s = parseInt($('seed').value, 10); startMatch(Number.isFinite(s) ? s : randSeed()); };
  $('cones').onchange = e => { R.cones = e.target.checked; };
  $('labels').onchange = e => { R.labels = e.target.checked; };
  $('spots').onchange = e => { R.spots = e.target.checked; };
  $('fit').onclick = () => resetCam();
  $('rotL').onclick = () => rotateBy(-1);
  $('rotR').onclick = () => rotateBy(1);
  $('dirb').onclick = () => setDirector(!R.dir.on);
  window.onDirector = on => { $('dirb').classList.toggle('on', on); $('dirb').setAttribute('aria-pressed', on); $('dirb').textContent = on ? '导播：开' : '导播：关'; };
  if (saved.director === false) setDirector(false); else onDirector(true);
  $('vw0').textContent = TEAMS[0].name; $('vw1').textContent = TEAMS[1].name;
  const setView = v => { R.view = v; document.querySelectorAll('.vw').forEach(b => { const on = +b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); };
  document.querySelectorAll('.vw').forEach(b => b.addEventListener('click', () => setView(+b.dataset.v)));
  if (saved.view === 0 || saved.view === 1) setView(saved.view);
  addEventListener('keydown', e => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || $('ros').classList.contains('show')) return;
    if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
    if (e.code === 'KeyQ') rotateBy(-1);
    if (e.code === 'KeyE') rotateBy(1);
  });
  if (saved.cones === false) { R.cones = false; $('cones').checked = false; }
  if (saved.labels === false) { R.labels = false; $('labels').checked = false; }
  if (saved.spots) { R.spots = true; $('spots').checked = true; }
  setSpeed(saved.speed || 2);
  startMatch(G.seed);
  window.claude?.hot?.snapshot?.(() => ({ map: MAP_ID, seed: G.seed, speed: UI.speed, cones: R.cones, labels: R.labels, spots: R.spots, view: R.view, director: R.dir.on }));
  let last = performance.now();
  UI.acc = 0;
  const frame = t => {
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    if (!UI.paused && G.phase !== 'over') {
      UI.acc += dt * UI.speed * (R.dir.on && R.follow < 0 ? R.dir.slowK : 1);
      let n = 0;
      while (UI.acc >= DT && n < 600) { step(); UI.acc -= DT; n++; }
      if (n >= 600) UI.acc = 0;
    }
    R.alpha = UI.paused || G.phase === 'over' ? 1 : UI.acc / DT;
    render();
    if (!UI.uiT || t - UI.uiT > 120) { UI.uiT = t; updateUI(); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
window.claude?.hot?.ready ? window.claude.hot.ready(d => boot(d || {})) : boot(window.claude?.hot?.data ?? {});
