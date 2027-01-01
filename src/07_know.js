// ===================== v16.3 指挥对地图的理解 =====================
// 指挥分两层：
//   通用：别的文件里的打法，加上本文件“怎么用关键位置”的几个函数，任何地图都一样；
//   地图理解：下面的 KNOW，一张图一份，只写“这张图哪里关键、归哪一方、为什么”，不写打法代码。
// 地图数据里的 know 指定用哪一份，不写就按地图编号找。没有写理解的图，对局和以前逐场一样。
// keys 的每一项：n 名字，r 矮墙所在的格子，site 影响哪个点，why 写进解说的理由，side：
//   mid   守方在中路的眼睛：总要有人站，没人了要补
//   home  守方的：站在后点压住前点，丢了前点也靠它打回防
//   front 攻方的：下完包以后靠它卡住回防
//   side  守方看小道时的优势枪位：没有特别安排，只是更愿意踩
// booms 是这张图打两个点的几种爆弹
const KNOW = {
  // 赤砂港：用户的设计，五条暗道是这张图的特色。整张图偏攻方，守方靠抢中路、暗道回防和中期前压补回来
  // tuns（怎么用见 07_tunnel.js）：k 区域，home 靠守方或包点的一头，out 另一头，lookOut 从 out 钻出来先看哪里
  port: { keys: [], tuns: [
    { k: 'midtun', n: '中路暗道', kind: 'cut', home: [28.5, 6.5], out: [28.5, 11.5], why: '守方从家里绕去另一个点要过这里' },
    { k: 'Atun', n: 'A暗道', kind: 'back', site: 'A', home: [16.5, 5.5], out: [11.5, 12.5], why: '能从斜后方打进前点' },
    { k: 'Btun', n: 'B暗道', kind: 'back', site: 'B', home: [50.5, 3.5], out: [59.5, 11.5], why: '出来正对前点和大道口' },
    { k: 'Amtun', n: 'A大暗道', kind: 'side', site: 'A', home: [1.5, 24.5], out: [9.5, 50.5], lookOut: [9.5, 44.5], why: '外面看不到里面，能摸到他们背后' },
    { k: 'Bmtun', n: 'B大暗道', kind: 'side', site: 'B', home: [50.5, 26.5], out: [46.5, 34.5], lookOut: [46.5, 38.5], why: '外面看不到里面，能摸到他们背后' },
  ],
  // 三路前压的落脚点
  push: [
    { lane: 'A', n: 'A大', at: [9.5, 30.5], aim: [8, 38] }, { lane: 'mid', n: '中路', at: [30.5, 25.5], aim: [30.5, 32] }, { lane: 'B', n: 'B大', at: [54.5, 28.5], aim: [56, 35] },
  ] },
  // 雾林站：用户的设计，矮墙枪位是这张图的特色
  mist: { keys: [
    { n: 'A点后点矮墙', r: [12, 10, 14, 11], site: 'A', side: 'home', why: '这里压得住整个前点' },
    { n: '中路矮墙', r: [32, 17, 37, 18], side: 'mid', why: '他们从中路转哪边都看得到' },
    { n: 'B侧廊矮墙', r: [39, 29, 41, 30], site: 'B', side: 'side', why: '守侧廊的好枪位' },
    { n: 'B点窗口北侧', r: [54, 21, 57, 22], site: 'B', side: 'home', why: '正面枪线压着前点' },
    { n: 'B点窗口南侧', r: [54, 23, 57, 24], site: 'B', side: 'front', why: '这里卡得住守方回防' },
  ],
  // 决定打哪个点以后怎么进（怎么用见 07_boom.js）。和战术板 tools/board/samples.js 里的样板一一对应
  // plans：这张图上每种打法打哪个点划算（和让指挥自己挑比，百分点，230 个同开局局面，误差约 ±3；改了地形或打法要重新量）
  plans: { exec: { A: 3, B: 11 }, split: { A: 2, B: 9 }, rush: { A: -7, B: 10 }, fake: { A: 3, B: 5 }, default: { A: -4, B: -4 } },
  booms: [
    { k: 'a1', n: '双路拿前点', site: 'A', goal: 'front', min: 3, say: '长廊和楼梯两路进，烟封北口和东口，火烧矮墙脚下', sm: [[16.5, 13.5], [19.5, 17.5]], mo: [[13.5, 9.5]], fl: [], slots: [
      { lane: 'long', e: 'main', g: [9.5, 26.5], at: [9.5, 20.5], to: [15.5, 16], role: 'entry' }, { lane: 'stair', e: 'link', g: [23.5, 27.5], at: [18.5, 22], to: [18.5, 20.5] }, { lane: 'stair', e: 'link', g: [22.5, 28.5], at: [18.5, 22], to: [20.5, 14.5], c: 1 },
      { lane: 'long', e: 'main', g: [8, 25.5], at: [9.5, 20.5], to: [12.5, 15.5] }, { lane: 'long', e: 'main', g: [10.5, 27.5], at: [9.5, 20.5], to: [9, 18.5] }] },
    { k: 'a7', n: 'A长抢矮墙', site: 'A', goal: 'front', min: 4, say: '长廊三人一起冲，抢下后点矮墙自己用，烟拦后巷和东口的回防', sm: [[21.2, 7.1], [23.9, 17.6]], mo: [], fl: [[18.9, 11.2], [15.1, 20.9]], slots: [
      { lane: 'long', e: 'main', g: [10, 25], at: [9.5, 20.5], to: [13.5, 10.5], role: 'entry', up: 1 }, { lane: 'long', e: 'main', g: [8, 25.5], at: [9.5, 20.5], to: [16.6, 13.5] }, { lane: 'long', e: 'main', g: [10.5, 27.5], at: [9.5, 20.5], to: [18, 17], c: 1 },
      { lane: 'stair', e: 'link', g: [23.5, 27.5], at: [18.5, 22], to: [18.5, 21], role: 'awp' }, { lane: 'stair', e: 'link', g: [22.5, 28.5], at: [22, 26.1], to: [22, 26.1], role: 'sent' }] },
    { k: 'a2', n: '清空整个 A 点', site: 'A', goal: 'full', min: 4, alt: 'a1', say: '烟断掉后巷和北回廊，火烧矮墙，两路把后点清完再下包', sm: [[22.5, 6.5], [26.5, 14]], mo: [[13.5, 9.5]], fl: [[21.5, 8.5]], slots: [
      { lane: 'long', e: 'main', g: [9.5, 26.5], at: [9.5, 20.5], to: [15, 10], role: 'entry' }, { lane: 'stair', e: 'link', g: [23.5, 27.5], at: [18.5, 22], to: [23, 14.5] }, { lane: 'long', e: 'main', g: [10.5, 27.5], at: [9.5, 20.5], to: [16.5, 10.5], c: 1 },
      { lane: 'stair', e: 'link', g: [22.5, 28.5], at: [18.5, 22], to: [22.5, 11.5] }, { lane: 'long', e: 'main', g: [8, 25.5], at: [9.5, 20.5], to: [17.5, 12] }] },
    { k: 'a3', n: '三路夹 B', site: 'B', goal: 'full', min: 4, alt: 'a4', mid: 1, say: '烟断开后点和 B后巷，火清窗口矮墙，隧道、侧廊、B近路一起清底线', sm: [[45.5, 15.5], [51.5, 15.5]], mo: [[55.5, 20.5]], fl: [], slots: [
      { lane: 'mid', e: 'link', g: [30.5, 38.5], at: [42.5, 20], to: [49.5, 18.5], role: 'entry' }, { lane: 'tun', e: 'main', g: [54.5, 36.5], at: [54.5, 33], to: [59.5, 19.5] }, { lane: 'tun', e: 'main', g: [52.5, 36], at: [53.5, 33], to: [50.5, 29.5], c: 1 },
      { lane: 'mid', e: 'link', g: [29.5, 37.5], at: [42.5, 20], to: [47, 18.5] }, { lane: 'side', e: 'link', g: [41.5, 34.5], at: [43.5, 28.5], to: [46, 21] }] },
    { k: 'a4', n: '拿前点反占窗口', site: 'B', goal: 'front', min: 3, say: '不碰中路，烟封西口和窗口，下完包踩窗口卡回防', sm: [[45.5, 22.5], [55.5, 20.5]], mo: [], fl: [], slots: [
      { lane: 'tun', e: 'main', g: [54.5, 36.5], at: [53.5, 33], to: [52, 28.5], role: 'entry' }, { lane: 'side', e: 'link', g: [41.5, 34.5], at: [43.5, 28.5], to: [46.5, 28] }, { lane: 'side', e: 'link', g: [40, 34], at: [43.5, 28.5], to: [50.5, 24.5], c: 1 },
      { lane: 'tun', e: 'main', g: [52.5, 36], at: [53.5, 33], to: [55, 29.5] }, { lane: 'tun', e: 'main', g: [56, 37], at: [53.5, 33], to: [53.5, 31.5] }] },
    { k: 'a9', n: '两翼清底线', site: 'B', goal: 'full', min: 4, alt: 'a4', say: '不过中路，烟断开后点和 B后巷，侧廊穿西口、隧道绕东口，两头夹底线', sm: [[45.5, 15.5], [51.5, 15.5], [40.5, 20]], mo: [[55.5, 20.5]], fl: [], slots: [
      { lane: 'side', e: 'link', g: [41.5, 34.5], at: [43.5, 28.5], to: [48, 18.5], role: 'entry' }, { lane: 'tun', e: 'main', g: [54.5, 36.5], at: [54.5, 33], to: [59.5, 19.5] }, { lane: 'tun', e: 'main', g: [56, 37], at: [53.5, 33], to: [50.5, 29.5], c: 1 },
      { lane: 'side', e: 'link', g: [40, 34], at: [43.5, 28.5], to: [46, 21] }, { lane: 'tun', e: 'main', g: [52.5, 36], at: [53.5, 33], to: [60.5, 21.5] }] },
    { k: 'a10', n: '隧道快攻', site: 'B', goal: 'front', min: 4, fast: 1, say: '都走隧道，烟封西口和窗口，闪了就冲，火留到下包后', sm: [[45.5, 22.5], [55.5, 20.5]], mo: [], fl: [[55.5, 31.5]], slots: [
      { lane: 'tun', e: 'main', g: [53.5, 35.5], at: [53.5, 33], to: [49, 26], role: 'entry' }, { lane: 'tun', e: 'main', g: [54.5, 36], at: [53.5, 33], to: [55, 27.5] }, { lane: 'tun', e: 'main', g: [55, 37.5], at: [53.5, 33], to: [50.5, 24.5], c: 1 },
      { lane: 'tun', e: 'main', g: [52.5, 36.7], at: [53.5, 33], to: [52.5, 28.5] }, { lane: 'tun', e: 'main', g: [56, 37], at: [53.5, 33], to: [57, 29.3] }] },
  ],
  // 守方开局站哪套（怎么用见 07_form.js）。和战术板 samples.js 里的守方阵型对应
  forms: [
    { k: 'd1', n: '标准 2-1-2', w: 1.5, v: [2, 1, 2], say: 'A 点一人踩矮墙、一人站前点，打完第一波退到隔墙后', slots: [
      { role: 'sent', a: 'A', at: [12.5, 10.5], up: 1, aim: [11.5, 26.5], e: 'main' }, { role: 'entry', a: 'A', at: [17.5, 20.5], aim: [18.5, 22.5], e: 'link', n: '前点架', back: [18.5, 11.5], backAim: [16.5, 13] }, { role: 'awp', a: 'mid', at: [35.5, 17.5], aim: [34.5, 25] }, { role: 'ctrl', a: 'B', at: [54.5, 21.5], up: 1, aim: [54, 32.5], e: 'main' },
      { role: 'init', a: 'B', at: [48.5, 24.5], aim: [43.5, 27.5], e: 'link', n: '后点架' }] },
    { k: 'd2', n: '让前点打回防', give: 1, v: [2, 1, 2], say: 'A 点两人都在隔墙后，前点让给他们，再打回来', slots: [
      { role: 'sent', a: 'A', at: [12.5, 10.5], up: 1, aim: [11.5, 26.5], e: 'main' }, { role: 'entry', a: 'A', at: [18.5, 11.5], aim: [16.5, 13], e: 'link', n: '隔墙后等' }, { role: 'awp', a: 'mid', at: [35.5, 17.5], aim: [34.5, 25] }, { role: 'ctrl', a: 'B', at: [54.5, 21.5], up: 1, aim: [54, 32.5], e: 'main' },
      { role: 'init', a: 'B', at: [46.5, 19.5], aim: [42, 20], e: 'link', n: '看西头和' }] },
    { k: 'd3', n: '重兵守 B', lean: 'B', v: [1, 1, 3], say: 'B 点三人分看隧道、侧廊和 B近路，A 点只留矮墙一人', slots: [
      { role: 'sent', a: 'A', at: [12.5, 10.5], up: 1, aim: [11.5, 26.5], e: 'main' }, { role: 'entry', a: 'B', at: [48.5, 24.5], aim: [43.5, 27.5], e: 'link', n: '后点架' }, { role: 'awp', a: 'mid', at: [35.5, 17.5], aim: [34.5, 25] }, { role: 'ctrl', a: 'B', at: [54.5, 21.5], up: 1, aim: [54, 32.5], e: 'main' },
      { role: 'init', a: 'B', at: [46.5, 19.5], aim: [42, 20], e: 'link', n: '看西头和' }] },
    { k: 'd4', n: '长廊前顶', lean: 'A', far: 1, v: [3, 1, 1], say: '两人抢先到长廊口打第一波就退，没人来就去补 B', slots: [
      { role: 'sent', a: 'A', at: [12.5, 10.5], up: 1, aim: [18.5, 22.5], e: 'link' }, { role: 'entry', a: 'A', at: [11.5, 17.5], aim: [11.5, 26.5], e: 'main', n: '前顶', back: [18.5, 11.5], backAim: [16.5, 13] }, { role: 'awp', a: 'mid', at: [35.5, 17.5], aim: [34.5, 25] }, { role: 'ctrl', a: 'B', at: [54.5, 21.5], up: 1, aim: [54, 32.5], e: 'main' },
      { role: 'init', a: 'A', at: [14.5, 18.5], aim: [11.5, 17.5], e: 'main', n: '前顶', back: [23.5, 17.5], backAim: [22, 17.5], idle: ['B', [46.5, 19.5], [42, 20], 'link'] }] },
  ] },
};
const knowKeys = () => (KNOW[MAP.know || MAP_ID] || { keys: [] }).keys;
// 这格矮墙是不是关键位置
function keyPost(pc) {
  if (pc.key !== undefined) return pc.key;
  return (pc.key = knowKeys().find(q => inRect(pc, q.r)) || null);
}
const knowMid = () => MID_UP && HOLDS.mid.some(h => (keyPost(h.perch) || {}).side === 'mid');
const keyHome = (site, pc) => { const k = keyPost(pc); return k && k.site === site && k.side === 'home' ? k : null; };
const keySees = (site, q) => PERCHES.some(pc => keyHome(site, pc) && pc.see[(q.y | 0) * MW + (q.x | 0)]);
// 这个枪位对他这一方现在有多重要：[加多少分, 理由]
function keyFor(p, pc) {
  const k = keyPost(pc);
  if (!k) return null;
  if (p.team === G.atk) return k.side === 'front' && G.spike.state === 'planted' && G.spike.site === k.site ? [1.5, k.why] : null;
  return k.side === 'home' ? [1.5, k.why] : k.side === 'side' ? [0.8, k.why] : null;
}

// ---- 中路只能踩矮墙看 ----
// setTask 里调用：守方去中路架枪的任务，一律改成踩上矮墙。上回合在那里被看见过就换旁边一格
function midUp(p, t) {
  if (t.kind !== 'go' || !t.pos || t.perch || p.team === G.atk) return;
  const h0 = HOLDS.mid.find(h => D(h, t.pos) < 0.6);
  if (!h0) return;
  const free = h => !matesOf(p).some(m => m.up === h.perch || m.task && m.task.perch === h.perch), hot = h => pcMem(p.team, h.perch).r === G.round - 1 || isBurnedSpot(p.team, h.perch);
  const h = [h0, ...HOLDS.mid].find(q => free(q) && !hot(q)) || [h0, ...HOLDS.mid].find(free) || h0;
  Object.assign(t, { perch: h.perch, pos: P(h.x, h.y), aim0: h.aim, aim: h.aim, noCover: true, mid: true, peek: null }); p.jig = null;
  if (p.midUpK === G.round) return;
  p.midUpK = G.round; G.v163.mid++;
  log(`${p.name} 去踩${pcName(h.perch)}的矮墙看中路：那边走不过来，只露个头就能看到他们往哪走`, 'call', p.team);
}
function midUpTick(br, team, ps) {
  if (!MID_UP || G.spike.state === 'planted' || br.retake || br.saving || G.time - (br.muT || -9) < 0.5) return;
  br.muT = G.time;
  const foes = contactsOf(team, 5), safe = h => !foes.some(e => perchFull(h.perch, e)) && !G.mollies.some(m => D(m, h) < m.r + 1);
  for (const p of ps) {
    const t = p.task;
    if (p.up && HOLDS.mid.some(h => h.perch === p.up)) G.v163.midT += 0.5;
    if (br.area[p.id] !== 'mid' || !t || !t.mid || t.perch || p.up || p.climb || p.lurk || !postureFree(p) || canSeeAnyEnemy(p) || G.time - (p.pcT || -99) < 4) continue;
    const h = HOLDS.mid.filter(q => safe(q) && !isBurnedSpot(team, q.perch)).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
    if (!h) continue;
    G.v163.back++;
    setTask(p, goTask(h, h.aim, '架枪 中路', 'run', { mid: true }));
    log(`${p.name}：缓过来了 → 换一格矮墙，接着看中路`, 'call', team);
  }
  if (!knowMid()) return;
  // 中路没人看：从人多又没动静的点补一个，不然攻方从中路转哪边都不知道
  if (ps.length < 3 || ps.some(p => br.area[p.id] === 'mid') || br.adj || (br.push && !br.push.done) || G.t < 6 || G.time - (br.muF || -99) < 12) return;
  const L = ['A', 'B'].filter(k => ps.filter(p => br.area[p.id] === k).length >= 2 && !siteBusy(br, k) && callThreat(team, k).v < 2)
    .flatMap(k => ps.filter(p => br.area[p.id] === k && p.role !== 'sent' && postureFree(p) && !going(p) && !isHurt(p) && canMove(br, p, 'mid', 0)));
  const go = L.map(p => ({ p, h: HOLDS.mid.filter(safe).sort((a, b) => travelDist(p, a) - travelDist(p, b))[0] })).filter(o => o.h && travelDist(o.p, o.h) < 22).sort((a, b) => travelDist(a.p, a.h) - travelDist(b.p, b.h))[0];
  if (!go || !moveArea(br, go.p, 'mid', 0)) return;
  br.muF = G.time; G.v163.fill++;
  voiceCall(team, `中路没人看，${vNames(team, [go.p])}去踩矮墙`);
  log(`指挥 ${byId(G.igl[team]).name}：中路没人看了，他们从那里转哪边都不知道 → ${go.p.name} 去补中路矮墙`, 'call', team);
}

// ---- 攻方：过庭院要躲着中路矮墙，或者先用烟挡住它 ----
// 攻方也懂这张图：不用看见，就知道那里多半站着人。亲眼看到那里的人倒了、自己的烟正挡着，才算安全
let midEyeC = null;
function midEyes() { // 每一格被几处中路矮墙看到
  if (midEyeC && midEyeC.of === HOLDS.mid) return midEyeC.v;
  const v = new Uint8Array(MW * MH); for (const h of HOLDS.mid) for (let i = 0; i < v.length; i++) if (h.perch.see[i]) v[i]++;
  // 一颗烟扔哪里挡掉的视线最多
  const L = WALK.filter(w => v[w.k] && (zoneAt(w.x, w.y) || {}).k === 'mid'), pr = HOLDS.mid.flatMap(h => L.filter(w => h.perch.see[w.k]).map(w => [h.perch, w]));
  let best = null; for (const c of WALK) { if (!v[c.k] && !HOLDS.mid.some(h => D(h, c) < 6)) continue; let n = 0; for (const [a, b] of pr) if (segDist(c.x, c.y, a.x, a.y, b.x, b.y) < UTIL.smoke.r * 0.8) n++; if (!best || n > best.n) best = { n, at: P(c.x, c.y) }; }
  midEyeC = { of: HOLDS.mid, v, at: best && best.at, cut: best ? best.n / Math.max(1, pr.length) : 0 }; return v;
}
const midScreen = team => { midEyes(); return G.smokes.find(s => s.on && s.team === team && D(s, midEyeC.at) < 1.5); };
function midHot(team) {
  if (!MID_UP || team !== G.atk || !knowMid() || G.spike.state === 'planted') return false;
  const br = G.brains[team];
  if (br.midClrR === G.round && G.time < br.midClrT + 15) return false;
  return !midScreen(team);
}
function midCross(br, team, ps) {
  if (!MID_UP || !knowMid() || G.spike.state === 'planted' || G.time - (br.mcT || -9) < 0.25) return;
  br.mcT = G.time;
  const k = G.kills.find(k => k.vt !== team && byId(k.v).upDie === k.t && G.time - k.t < 0.6);
  if (k) { br.midClrR = G.round; br.midClrT = k.t; }
  if (!midHot(team) || br.mcR === G.round) return;
  const V = midEyes(), left = ps.reduce((s, p) => s + (p.util.smoke || 0), 0);
  if (left < 3) return; // 进点还要两颗
  // 谁马上要走进去：路线前 7 格里有两格以上看得到，现在还没露
  const near = ps.filter(p => { if (!p.path || !p.path.length || V[(p.y | 0) * MW + (p.x | 0)]) return false; let c = p, l = 0, n = 0; for (const q of p.path) { const m = Math.ceil(D(c, q)); for (let i = 1; i <= m && l < 7; i++, l++) if (V[(lerp(c.y, q.y, i / m) | 0) * MW + (lerp(c.x, q.x, i / m) | 0)]) n++; c = q; } return n >= 2; });
  if (!near.length) return;
  const at = midEyeC.at, s = ps.filter(p => p.util.smoke > 0 && D(p, at) < 33 && !canSeeAnyEnemy(p)).sort((a, b) => (b.role === 'ctrl') - (a.role === 'ctrl') || D(a, at) - D(b, at))[0];
  if (!s) return;
  br.mcR = G.round; G.v163.scr++;
  const land = G.time + 0.25 + D(s, at) / 16 + 0.3;
  reqUtil(s, 'smoke', P(at.x, at.y), G.time);
  for (const p of near) if (p.task && p.task.kind === 'go' && !p.task.old) { p.task.old = goTask(P(p.x, p.y), at, '等烟挡住矮墙', 'walk', { noCover: true }); p.task.startAt = land; p.path = null; }
  voiceCall(team, `${vNames(team, [s])}烟封中路矮墙，再过${zoneName(at.x, at.y) === '中央庭院' ? '庭院' : '中路'}`);
  log(`指挥 ${byId(G.igl[team]).name}：过${ZK.mid ? ZONES[ZK.mid].n : '中路'}会被${pcName(HOLDS.mid[0].perch)}的矮墙看到 → ${s.name} 先扔烟挡住，再过去`, 'call', team);
}

// ---- v16.6 攻方：开打前别站在守方矮墙的枪线里等 ----
// 攻方也懂这张图：守方的枪位上多半有人。集合、控图、带包等着的位置要是被它看到，就挪到附近看不到的地方。
// 亲眼看到那里的人倒了（15 秒内）、或自己的烟挡着中路，就不用躲。手枪局不躲：三批对照里都更差（约 −7±3）
let DUCK_ON = true, homeEyeC = null;
function homeEyes() { // 每个守方枪位看得到哪些格子
  if (homeEyeC && homeEyeC.of === PERCHES) return homeEyeC.L;
  const L = [];
  for (const k of knowKeys()) if (k.side === 'home' || k.side === 'mid') { const see = new Uint8Array(MW * MH); for (const pc of PERCHES) if (keyPost(pc) === k) for (let i = 0; i < see.length; i++) if (pc.see[i]) see[i] = 1; L.push({ k, see }); }
  homeEyeC = { of: PERCHES, L }; return L;
}
const DUCK_FAR = 9;
const hotPosts = (br, team) => homeEyes().filter(o => !(G.time - ((br.postClr || {})[o.k.n] || -99) < 15) && !(o.k.side === 'mid' && !midHot(team)));
function duckTick(br, team) {
  if (!DUCK_ON || br.econ === 'pistol' || !knowKeys().length || G.spike.state !== 'carried' || !['control', 'gather', 'fake'].includes(br.phase)) return;
  const C = br.postClr = br.postClr || {}, hit = G.kills.find(k => k.vt !== team && byId(k.v).upDie2 === k.t && G.time - k.t < 0.6);
  if (hit) { const k = keyPost(byId(hit.v).upAt); if (k) C[k.n] = G.time; }
  const E = hotPosts(br, team);
  const hot = q => E.find(o => o.see[(q.y | 0) * MW + (q.x | 0)]);
  if (!E.length) return;
  for (const p of alive(team)) {
    const t = p.task;
    if (!t || t.kind !== 'go' || t.hid || t.ct || t.cmd || t.drop || t.perch || t.old || !t.pos || !(t.rally || t.lane || t.dflt || t.carry != null) || p.chase || canSeeAnyEnemy(p)) continue;
    const o = hot(t.pos); if (!o) { t.hid = 1; continue; }
    const M = matesOf(p).filter(q => q.task && q.task.pos).map(q => q.task.pos);
    let best = null;
    for (const i of tilesNear(t.pos, DUCK_FAR)) {
      const w = WALK[i]; if (hot(w) || M.some(u => D(u, w) < 1.3)) continue;
      const d = travelDist(t.pos, w); if (d > DUCK_FAR) continue;
      const sc = d + travelDist(p, w) * 0.15 - Math.min(coverScore(w.x | 0, w.y | 0), 2) * 0.4;
      if (!best || sc < best.sc) best = { sc, q: P(w.x, w.y) };
    }
    t.hid = 1; if (!best) { G.v166.no++; continue; }
    t.pos = best.q; t.hid = 2; t.peek = null; p.jig = null; p.path = null; G.v166.duck++;
    if (br.duckR !== G.round) { br.duckR = G.round; G.v166.r++; log(`指挥 ${byId(G.igl[team]).name}：${o.k.n}多半有人，看得到 ${zoneName(t.pos.x, t.pos.y)} → 都等在它看不到的地方，开打时再出来`, 'call', team); voiceCall(team, `别在外面露着，${o.k.site || '中路'}矮墙上有人`); }
  }
}

// ---- 回防：先占住看得到包的矮墙，其他人再进 ----
// 返回还要按原来流程走的人
const RK_FAR = 14; // 只派已经在后点附近的人：从远处赶过去，多半半路就倒了
function retakeUp(br, team, ps, R) {
  const on = ps.filter(p => p.task && p.task.rk), nE = alive(1 - team).length;
  for (const p of on) if (!p.task.perch && !p.climb) delete p.task.rk; // 被逼下来了：回到大部队
  let k = ps.find(p => p.task && p.task.rk);
  if (k && (ps.length < 2 || !nE)) { delete k.task.rk; k = null; }
  if (!k && !R.up && ps.length >= 2 && nE && !p0Defusing(ps)) {
    const ring = defRing(G.spike), foes = contactsOf(team, 4), left = spikeLeft();
    const C = PERCHES.filter(pc => keyHome(G.spike.site, pc) && pc.see[(G.spike.y | 0) * MW + (G.spike.x | 0)] && ringSeen(pc, ring) >= ring.length * 0.5 && !foes.some(e => perchFull(pc, e) || D(e, pc) < 4) && !G.mollies.some(m => D(m, pc) < m.r + 1));
    let best = null;
    for (const pc of C) for (const p of ps) {
      if (canSeeAnyEnemy(p) || p.defusing || G.time < p.blindUntil) continue;
      const d = travelDist(p, pc.foot); if (d > RK_FAR || d / RULES.runSpeed + RULES.defuseTime + 2 > left || (best && d >= best.d) || !pathHidden(p, pc.foot, foes)) continue;
      best = { p, pc, d };
    }
    if (best) {
      R.up = true; G.v163.rk++;
      setTask(best.p, goTask(best.pc.foot, G.spike, '踩矮墙架住包', 'run', { perch: best.pc, aim0: P(G.spike.x, G.spike.y), noCover: true, hold: true, rk: true }));
      voiceCall(team, `${vNames(team, [best.p])}先占住${keyPost(best.pc).n}，其他人等他架好`);
      log(`指挥 ${byId(G.igl[team]).name}：${best.p.name} 去占${keyPost(best.pc).n}，从那里看得到包、只露个头 → 他架住，其他人进点拆`, 'call', team);
      k = best.p;
    }
  }
  if (k && k.up && R.upR !== G.round) { R.upR = G.round; G.v163.rkUp++; G.rinfo.rkUp = true; }
  // 其他人等他站上去再进，最多等 8 秒；时间紧就不等
  if (k && !R.upT) R.upT = G.time;
  R.upW = !!k && !k.up && G.time - R.upT < 8 && !canSeeAnyEnemy(k);
  return k ? ps.filter(p => p !== k) : ps;
}
const p0Defusing = ps => ps.some(p => p.defusing);

// ---- v16.6 攻方按这张图的理解挑打法 ----
let PLAN_ON = true;
const plansOf = () => PLAN_ON && KNOW[MAP.know] && KNOW[MAP.know].plans || null;
const planPull = plan => { const L = plansOf(); return L && L[plan] ? Math.exp((L[plan].A + L[plan].B) / 2 / 12) : 1; };
const planSide = plan => { const L = plansOf(); return L && L[plan] ? L[plan].A - L[plan].B : 0; }; // 打 A 比打 B 划算多少
