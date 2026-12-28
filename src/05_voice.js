// ======================= v13.5 队内语音频道 =======================
// 两支队伍各有一个频道，内容是队员说的话：报点、指挥的"收到"和决策、被点名的人答应。
// 话说出口全队同时听到；谁多久才反应过来由 procDelay（05_sim.js）决定。
// 这里只把已经发生的报点和决策说出来，不影响比赛：不用 rng()，也没有任何 AI 读这里的数据。
const VOICE_KEEP = 1000;   // 每队保留的条数（够一整场）
const VOICE_AGAIN = 12;    // 同一个区域安静这么久以后又有动静，才重新报
const VOICE_GAP = 1.5;     // 同一个人连着报点至少隔这么久，到时候说最新的
const ACK_GAP = 8;         // 指挥的"收到"最多这么久一次
const CN_NUM = ['零', '一', '两', '三', '四', '五'];
const cnN = n => CN_NUM[Math.min(5, n)];
const allAt = (n, site) => n === 1 ? `对面最后一个在${site}` : `对面${cnN(n)}个都在${site}`;
const sayZone = z => ZONES[z].n + (ZONES[z].n.endsWith('出生') ? '点' : '');

// v13.6 频道里同时说话的人多了就抢话：3 指挥的结论和命令、包的事；2 报点、阵亡、自己的决定；1 补枪、保枪、搜人；0 收到、答应、道具、经济
const VOICE_PR = { order: 3, call: 3, spike: 3, rep: 2, self: 2, info: 2, trade: 1, save: 1, hunt: 1, ack: 0, reply: 0, util: 0, eco: 0 };
const VOICE_BUSY = 2;      // 看最近这么久说了几句
function voiceFree(team, pr) {
  const R = G.vs[team].recent = G.vs[team].recent.filter(t => G.time - t < VOICE_BUSY);
  return pr >= 3 || G.phase !== 'live' || R.length < (pr >= 2 ? 4 : 2);
}
// 返回 false = 频道太忙，这句没说出口（只是没说，信息和行动照旧）
function say(team, p, text, kind) {
  const L = G.voice[team];
  if (p) {
    if (!voiceFree(team, VOICE_PR[kind])) { G.v13.voice.drop++; return false; }
    G.vs[team].recent.push(G.time);
  }
  G.voiceN = (G.voiceN || 0) + 1;
  L.push({ id: G.voiceN, r: G.round, t: G.phase === 'live' ? G.t : 0, by: p ? p.name : '', igl: !!p && p.id === G.igl[team], dead: !!p && !p.alive, text, kind });
  if (L.length > VOICE_KEEP) L.shift();
  if (p) G.v13.voice[kind]++;
  return true;
}
// 回合开始：分隔线
function voiceRound() {
  const h = G.history[G.history.length - 1];
  G.vs = [0, 1].map(() => ({ known: new Map(), pend: new Map(), last: new Map(), rep: [], ack: null, lastAck: -99, recent: [], once: new Map(), downT: -99 }));
  G.v13.voice.rounds++;
  for (const team of [0, 1]) say(team, null, `第 ${G.round} 回合 · ${team === G.atk ? '进攻' : '防守'}${h ? ` · 上回合${h.win === team ? '赢' : '输'}（${REASON[h.reason]}） ${G.score[team]} : ${G.score[1 - team]}` : ''}`, 'round');
}

// 同一类话（key）在 gap 秒里只说一次
function sayOnce(team, p, text, kind, key, gap = 8) {
  const O = G.vs[team].once;
  if (G.time - (O.get(key) || -99) < gap) return;
  if (say(team, p, text, kind)) O.set(key, G.time);
}
// 队里正在交火（最近一秒有人开枪）：不重要的"收到"就省了
const teamFighting = team => alive(team).some(p => G.time - p.lastShotT < 1);
const placeOf = (x, y) => { const z = zIdx(P(x, y)); return z < 0 ? '' : sayZone(z); };

// ---- 报点 ----
// 这条报点对队伍来说是不是新消息（频道里最近说过的就不重复）
function voiceNews(team, r) {
  const o = G.vs[team].known.get(r.z), age = o ? G.time - o.t : 99;
  if (r.exact && !r.n) return !!o && o.n > 0 && age < 12;
  if (!r.n) return false;
  if (!o || age > VOICE_AGAIN) return true;
  if (r.sn && !o.sn || r.to && r.to !== o.to) return true; // v17 第一次听到狙、听出来往哪去
  return r.exact ? !o.exact || o.n !== r.n : r.n > o.n;
}
const voiceKnow = (team, r) => G.vs[team].known.set(r.z, { n: r.n, exact: r.exact, sn: r.sn, to: r.to, t: G.time });
function voiceText(r) {
  const z = sayZone(r.z);
  if (r.exact) return r.n ? `${z}就${cnN(r.n)}个人` : `${z}没人了`;
  if (r.dim) return `${z}好像有人`;
  const go = r.to ? '，' + DIR_TXT[r.to] : '', sn = r.sn ? `狙在${z}` : '';
  if (!r.ids.length) return (sn && r.n === 1 ? sn : `${sn && sn + '，'}${z}有至少${cnN(r.n)}人`) + go;
  return `${sn && sn + '，'}${z}看到${cnN(r.ids.length)}个${r.ids.length < r.n ? `，至少${cnN(r.n)}个人` : ''}${go}`;
}
// boardPush 每写一条报点都会到这里
function voiceReport(team, r) {
  if (G.phase !== 'live' || r.src === 'kill') return; // 阵亡的人由 voiceDeath 说
  const V = G.vs[team], o = V.known.get(r.z);
  if (!voiceNews(team, r)) {
    if (o && r.n && (r.exact || r.n >= o.n)) o.t = G.time; // 情况没变：一直有动静就不算"又有动静"
    return;
  }
  if (G.time - (V.last.get(r.by) || -99) < VOICE_GAP || !voiceFree(team, 2)) { // 刚说过话、或者频道太忙：攒着，到点说最新的
    if (!V.pend.has(r.by)) V.pend.set(r.by, new Map());
    V.pend.get(r.by).set(r.z, r);
    return;
  }
  voiceSpeak(team, byId(r.by), [r]);
}
function voiceSpeak(team, p, reps) {
  const V = G.vs[team], N = alive(1 - team).length;
  reps = reps.map(r => r.n > N ? { ...r, n: N } : r); // 攒着没说的这会儿里对面又倒了人：按计分板封顶
  for (const r of reps) voiceKnow(team, r);
  V.last.set(p.id, G.time);
  if (say(team, p, reps.map(voiceText).join('，'), 'rep')) for (const r of reps) { const S = G.v170.say; if (r.src === 'gun') S.gun++; if (r.sn) S.sn++; if (r.to) S.dir++; if (r.dim) G.v171.sayDim++; }
  voiceAck(team, p);
}
// 指挥听到队友报点，处理完了回一声
function voiceAck(team, p) {
  const V = G.vs[team], igl = byId(G.igl[team]), at = G.time + procDelay(igl);
  if (p !== igl && !V.ack && at - V.lastAck >= ACK_GAP) V.ack = { at };
}
function voiceDeath(t, z, n) {
  if (G.phase !== 'live') return;
  const V = G.vs[t.team];
  V.pend.delete(t.id);
  if (z >= 0 && n) V.known.set(z, { ...V.known.get(z), n: Math.max(n, (V.known.get(z) || { n: 0 }).n), exact: false, t: G.time });
  // 连着倒人：后面的只报位置
  const where = z >= 0 && n ? `${sayZone(z)}${cnN(n)}个` : '', quick = G.time - V.downT < 2;
  V.downT = G.time;
  if (!quick || where) say(t.team, t, quick ? where : `我倒了${where && `，${where}`}`, 'rep');
  voiceAck(t.team, t);
}

// ---- 指挥决策 / 队员答应 ----
const vName = (p, igl) => p.id === igl ? '我' : p.name;
const vNames = (team, ps) => ps.map(p => vName(p, G.igl[team])).join('、');
function voiceCall(team, text, kind = 'call') {
  const V = G.vs[team];
  // 正好处理完队友的报点：和"收到"合成一句
  if (V.ack && G.time >= V.ack.at) { V.ack = null; V.lastAck = G.time; if (kind === 'call') text = '收到，' + text; }
  say(team, byId(G.igl[team]), text, kind);
}
// 指挥点名的人处理完、真正动身时答应一声；中途被别的事打断就不答应
function voiceReply(p, task) {
  if (p.id !== G.igl[p.team]) G.vs[p.team].rep.push({ p, task, at: task.startAt || G.time });
}
// late = 当时正忙（交火、等人接手），过了一会儿才动
function voiceOK(p, go, late) { if (p.id !== G.igl[p.team]) say(p.team, p, late ? '我现在过去' : go ? '收到，我去' : '收到', 'reply'); }

// 团队思考的最后一步：说出攒着的报点、"收到"、答应
function voiceStep() {
  for (const team of [0, 1]) {
    const V = G.vs[team];
    for (const [by, m] of V.pend) {
      const p = byId(by);
      if (!p.alive) { V.pend.delete(by); continue; }
      if (G.time - (V.last.get(by) || -99) < VOICE_GAP || !voiceFree(team, 2)) continue;
      V.pend.delete(by);
      const reps = [...m.values()].filter(r => G.time - r.t < 1.5 && voiceNews(team, r)).slice(-2);
      if (reps.length) voiceSpeak(team, p, reps);
    }
    if (V.ack && G.time >= V.ack.at) { V.ack = null; V.lastAck = G.time; if (!teamFighting(team)) say(team, byId(G.igl[team]), '收到', 'ack'); }
    V.rep = V.rep.filter(q => {
      if (!q.p.alive || q.p.task !== q.task) return false;
      if (G.time < q.at) return true;
      voiceOK(q.p, true);
      return false;
    });
  }
}

// ---- v13.6 补枪、道具、经济、包 ----
function voiceTrade(m, act) {
  if (act !== 'swing' && G.time - (G.vs[m.team].once.get('trade') || -99) < 4) return;
  sayOnce(m.team, m, act === 'swing' ? '我来补！' : act === 'fall' ? '补不了，我退' : '补不到，我架住', 'trade', 'trade', 2);
}
const UTIL_SAY = { flash: z => `闪${z}！`, smoke: z => `烟封${z}`, molly: z => `火烧${z}`, recon: z => `箭探${z}` };
function voiceUtil(p, type, at) {
  if (!UTIL_SAY[type]) return;
  if (!placeOf(at.x, at.y)) return;
  const onSpike = type === 'molly' && G.spike.state === 'planted' && D(at, G.spike) < 2;
  if (G.time - (G.vs[p.team].once.get('util') || -99) < 2) return; // 一轮道具只喊头一个
  G.vs[p.team].once.set('util', G.time);
  sayOnce(p.team, p, UTIL_SAY[type](onSpike ? '包' : placeOf(at.x, at.y)), 'util', type + p.id, 3);
}
const ECON_SAY = { pistol: '手枪局，稳一点', anti: '他们没枪，买冲锋枪打', full: '这把全起', bonus: '枪都留着，补个甲就行', force: '强起，拼这一把', eco: '存一把，下回合再打' };
