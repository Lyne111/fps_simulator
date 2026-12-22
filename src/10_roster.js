// ======================= 选手数据面板（v11.1） =======================
// 查看/修改选手属性，"应用"后从下一场比赛起生效；保存在本浏览器（localStorage 不可用时只在本次打开有效）
const ROSTER_KEY = 'fpsSim.roster.v1';
const ROSTER_COLS = [
  ['aimS', '静瞄', '静态瞄准：站定架枪时的首发精度和预瞄准确度'],
  ['aimD', '动瞄', '动态瞄准：拉枪、甩枪、打移动目标'],
  ['stop', '急停', '急停：从移动到能精准开枪要多久'],
  ['reaction', '反应', '反应：首枪、转火速度和甩头背闪'],
  ['sense', '意识', '意识：站位、预判、读对手'],
  ['util', '道具', '道具：投掷道具的准确度'],
  ['comp', '心态', '心态：缓解信心起伏、受击抖动和残局压力'],
  ['aggr', '侵略', '侵略性：前压、主动拉枪的倾向'],
  ['team', '配合', '配合：越高，个人处理队友报点的延迟越短，越愿意补枪'],
  ['disc', '纪律', '纪律：该静步时不跑、不该拉时不乱拉'],
];
const ROSTER_DEFAULT = JSON.stringify(rosterData());
let rosterStoreOK = true;

function rosterData() {
  return TEAMS.map(T => ({ comm: T.comm, players: T.players.map(d => { const o = { name: d.name }; for (const [k] of ROSTER_COLS) o[k] = d[k]; o.pref = d.pref || 'flex'; return o; }) }));
}
const clamp100 = v => { v = Math.round(+v); return Number.isFinite(v) ? Math.max(1, Math.min(100, v)) : null; };
// 写回 TEAMS（按顺序对应，名字只用来核对；未知字段忽略）
function rosterApply(data) {
  if (!Array.isArray(data)) return false;
  data.slice(0, 2).forEach((t, ti) => {
    if (!t) return;
    const T = TEAMS[ti];
    const c = clamp100(t.comm); if (c !== null) T.comm = c;
    (t.players || []).slice(0, T.players.length).forEach((p, i) => {
      if (!p) return;
      const d = T.players[i];
      for (const [k] of ROSTER_COLS) { const v = clamp100(p[k]); if (v !== null) d[k] = v; }
      if (PREF_NAMES[p.pref]) d.pref = p.pref;
    });
  });
  return true;
}
function rosterSave() {
  try { localStorage.setItem(ROSTER_KEY, JSON.stringify(rosterData())); rosterStoreOK = true; } catch (e) { rosterStoreOK = false; }
}
function rosterLoad() {
  try { const s = localStorage.getItem(ROSTER_KEY); if (s) rosterApply(JSON.parse(s)); } catch (e) { rosterStoreOK = false; }
}
function rosterRender(data) {
  const box = $('rosBox');
  box.innerHTML = `<h2>选手数据</h2>
    <p class="note">修改后点"应用并开始新比赛"才生效（用当前种子 ${G.seed} 重开，方便对比）。${rosterStoreOK ? '改动会保存在本浏览器。' : '这个环境不能保存到浏览器，改动只在本次打开期间有效，可用"导出"自己保存。'}把鼠标停在表头上可以看每项的说明。</p>` +
    data.map((t, ti) => `<div class="rth" style="color:${TEAMS[ti].color}">${esc(TEAMS[ti].name)}
      <label title="团队沟通：越高，指挥整理信息越勤">沟通 <input type="number" min="1" max="100" data-t="${ti}" data-k="comm" value="${t.comm}"></label></div>
      <div class="rtw"><table class="rt"><thead><tr><th>选手</th>${ROSTER_COLS.map(([k, n, tip]) => `<th title="${esc(tip)}">${n}</th>`).join('')}<th title="用枪偏好：会不会捡/换狙、残局用什么枪">用枪偏好</th></tr></thead><tbody>
      ${t.players.map((p, i) => `<tr><td><b>${esc(p.name)}</b> <span class="role">${ROLES[TEAMS[ti].players[i].role].name}</span></td>
        ${ROSTER_COLS.map(([k]) => `<td><input type="number" min="1" max="100" data-t="${ti}" data-i="${i}" data-k="${k}" value="${p[k]}" aria-label="${esc(p.name)} ${k}"></td>`).join('')}
        <td><select data-t="${ti}" data-i="${i}" data-k="pref" aria-label="${esc(p.name)} 用枪偏好">${Object.entries(PREF_NAMES).map(([v, n]) => `<option value="${v}"${p.pref === v ? ' selected' : ''}>${n}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div>`).join('') +
    `<div class="row"><button class="btn on" id="rosApply">应用并开始新比赛</button><button class="btn" id="rosReset">恢复默认</button><button class="btn" id="rosExp">导出 JSON</button><button class="btn" id="rosImp">导入 JSON</button><button class="btn" id="rosClose">关闭</button><span class="note" id="rosMsg"></span></div>
    <textarea id="rosJson" spellcheck="false" aria-label="选手数据 JSON"></textarea>`;
  const msg = m => { $('rosMsg').textContent = m; };
  $('rosApply').onclick = () => { rosterApply(rosterRead()); rosterSave(); rosterClose(); startMatch(G.seed); buildUI(); };
  $('rosReset').onclick = () => { rosterRender(JSON.parse(ROSTER_DEFAULT)); msg('已填回默认值，点"应用"后生效'); };
  $('rosExp').onclick = () => {
    const s = JSON.stringify(rosterRead(), null, 1), ta = $('rosJson');
    ta.style.display = 'block'; ta.value = s; ta.select();
    (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(() => msg('已复制到剪贴板'), () => msg('已放进下面的文本框，请手动复制'));
  };
  $('rosImp').onclick = () => {
    const ta = $('rosJson');
    if (ta.style.display !== 'block' || !ta.value.trim()) { ta.style.display = 'block'; ta.value = ''; ta.focus(); msg('把 JSON 粘贴到下面，再点一次"导入 JSON"'); return; }
    try {
      const d = JSON.parse(ta.value), cur = rosterRead();
      if (!Array.isArray(d)) throw 0;
      // 先合并进当前表格（数值限制在 1–100），确认后再点"应用"
      const tmp = JSON.parse(JSON.stringify(cur));
      d.slice(0, 2).forEach((t, ti) => { if (!t) return; const c = clamp100(t.comm); if (c !== null) tmp[ti].comm = c;
        (t.players || []).slice(0, tmp[ti].players.length).forEach((p, i) => { if (!p) return; for (const [k] of ROSTER_COLS) { const v = clamp100(p[k]); if (v !== null) tmp[ti].players[i][k] = v; } if (PREF_NAMES[p.pref]) tmp[ti].players[i].pref = p.pref; }); });
      rosterRender(tmp); $('rosMsg').textContent = '已导入到表格，点"应用"后生效';
    } catch (e) { msg('JSON 格式不对，没有导入'); }
  };
  $('rosClose').onclick = rosterClose;
}
// 读表格里的当前值
function rosterRead() {
  const d = JSON.parse(JSON.stringify(rosterData()));
  document.querySelectorAll('#rosBox [data-k]').forEach(el => {
    const t = d[+el.dataset.t], k = el.dataset.k;
    if (k === 'comm') { const v = clamp100(el.value); if (v !== null) t.comm = v; return; }
    const p = t.players[+el.dataset.i];
    if (k === 'pref') p.pref = el.value;
    else { const v = clamp100(el.value); if (v !== null) p[k] = v; }
  });
  return d;
}
let rosterWasPaused = false;
function rosterOpen() {
  rosterWasPaused = UI.paused;
  if (!UI.paused) $('play').click();
  rosterRender(rosterData());
  $('ros').classList.add('show');
  $('rosApply').focus();
}
function rosterClose() {
  $('ros').classList.remove('show');
  if (UI.paused && !rosterWasPaused) $('play').click();
}
addEventListener('keydown', e => { if (e.key === 'Escape' && $('ros').classList.contains('show')) rosterClose(); });
