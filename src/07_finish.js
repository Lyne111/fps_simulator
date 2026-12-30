// ======================= v18.0 下包后人少：趁回防没到，一起抢后点 =======================
// 攻方：包下在前点、后点只剩一个守方，对面人又比我们多 → 不等他们到齐，全员一起上，先把这一个打掉。
// 五六秒还没打掉，或者回防的人到了 → 指挥喊放弃，改成拖时间。只看自己队处理完的情报。
// 守方：点里只剩自己、队友正在赶来 → 就算对面落单也不硬打，打一下就收、换位置，拖到人来（duelWant 里减分）。
let FIN_ON = true; // 对照实验时可以关掉
const FIN_T = 5.5;    // 一起上以后最多打这么久
const FIN_FAR = 6;    // 这么多秒内到得了他那里的人算数，至少两个
const FIN_WIN = 12;   // 下包后这么久以内才来得及（再晚回防已经到了）
function finishWho(br, team, ps) {
  const S = SITES[G.spike.site], L = contactsOf(team, 5).filter(c => byId(c.id).alive), near = L.filter(c => inRect(c, S.rect) || D(c, G.spike) < 9);
  if (near.length !== 1) return null;
  const c = near[0];
  // 别的人：最近 6 秒的消息里，没有谁几秒内就能赶到
  if (contactsOf(team, 6).some(o => o.id !== c.id && byId(o.id).alive && runT(o, c) - (G.time - o.t) < 3.5)) return null;
  const s = siteEvidence(infoOf(team, byId(G.igl[team])), G.spike.site, G.time - 5);
  if (s.v > 1) return null;
  const go = ps.filter(p => !p.planting && !p.blastEsc && runT(p, c) < FIN_FAR + 2);
  return go.length >= 2 && go.filter(p => runT(p, c) < FIN_FAR).length >= 2 ? { c, go } : null;
}
// 返回 true = 正在抢后点，这一拍不下别的命令
function finishTick(br, team, ps) {
  if (team !== G.atk || G.spike.state !== 'planted' || br.phase !== 'post' || !br.post) return false;
  const igl = byId(G.igl[team]).name, nE = alive(1 - team).length, f = br.fin && br.fin.r === G.round ? br.fin : null;
  if (!f) {
    if (!FIN_ON || ps.length < 2 || ps.length >= nE || G.time - G.spike.plantT > FIN_WIN || dfKnow(byId(G.igl[team])) !== null) return false;
    const w = finishWho(br, team, ps);
    if (!w) return false;
    const { c, go } = w, eta = go.map(p => runT(p, c)).sort((a, b) => a - b);
    br.fin = { r: G.round, on: true, t: G.time, id: c.id, at: P(c.x, c.y), ids: go.map(p => p.id), z: zIdx(c), fl: false };
    br.cmd = null; for (const p of go) p.stall = null;
    newCmd(br, 'finish', G.spike.site, { z: zIdx(c), c: P(c.x, c.y), N: nE });
    G.v180.fin++;
    for (const [i, p] of go.entries()) {
      p.trade = null; p.chase = null; p.tuck = null; p.jig = null; p.lurk = null;
      callTask(p, goTask(c, c, `趁回防没到，一起抓${zoneName(c.x, c.y)}`, 'run', { fin: true, noCover: true, cmd: true, mute: i > 0 }));
      const w8 = eta[1] - runT(p, c); // 近的人等一等，差不多同时露头
      if (w8 > 0.3 && !canSeeAnyEnemy(p)) p.waitGrp = Math.max(p.waitGrp || 0, G.time + Math.min(w8, 1.5));
    }
    voiceCall(team, `后点就一个，回防还没到，一起上！`, 'order');
    log(`指挥 ${igl}：下包后 ${ps.length}v${nE}，${zoneName(c.x, c.y)} 只有一个人，回防还没到 → 全员一起上，先把他打掉`, 'call', team);
    return true;
  }
  if (!f.on) return false;
  const who = f.ids.map(byId).filter(p => p.alive), e = byId(f.id);
  const c = contactsOf(team, 3).find(c => c.id === f.id);
  if (c && D(c, f.at) > 1.5) { f.at = P(c.x, c.y); for (const p of who) if (p.task && p.task.fin) { p.task.pos = offLow(P(c.x, c.y)); p.task.aim = P(c.x, c.y); } }
  if (!f.fl && who.some(p => D(p, f.at) < 10 && !canSeeAnyEnemy(p))) { // 先闪再拉
    f.fl = true;
    const q = who.filter(p => p.util.flash).sort((a, b) => D(a, f.at) - D(b, f.at))[0];
    if (q) reqUtil(q, 'flash', P(f.at.x, f.at.y), G.time);
  }
  const end = why => {
    f.on = false; br.cmd = null;
    for (const p of who) { if (p.task) p.task.fin = p.task.cmd = false; p.waitGrp = 0; }
    setupPostPlant(br, team, why);
    return true;
  };
  if (!e.alive) {
    G.v180.finK++;
    voiceCall(team, '后点清了，架住回防！', 'order');
    log(`指挥 ${igl}：后点的人打掉了，还剩 ${ps.length}v${nE} → 整个包点都是我们的，架住回防口`, 'call', team);
    return end('拿下后点：');
  }
  if (dfKnow(byId(G.igl[team])) !== null) return end('有人在拆：');
  // 刚喊了上就别马上反悔：第一秒不看回防；声音只算贴近的
  const come = G.time - f.t > 1 && contactsOf(team, 1.5).some(o => o.id !== f.id && byId(o.id).alive && D(o, f.at) < (o.anon ? 7 : 11)), late = G.time - f.t > FIN_T;
  if (!come && !late && who.length >= 2) return true;
  G.v180[come ? 'finSeen' : 'finLate']++;
  const why = come ? '回防的人到了' : late ? '打了五六秒还没打掉，回防该到了' : '倒了人';
  end('放弃抢后点：');
  if (ps.length) startStall(br, team, ps, G.spike.site, { z: f.z, c: f.at, N: nE });
  voiceCall(team, '不打了，别对，拖时间！', 'order');
  log(`指挥 ${igl}：${why} → 放弃抢后点，改成拖时间`, 'call', team);
  return true;
}

// ---- 守方：独守后点，拖到回防 ----
function anchoring(p) {
  const br = G.brains[p.team];
  if (p.team === G.atk || G.spike.state !== 'planted' || p.saving || !br.retake || br.retake.phase !== 'gather') return false;
  const S = SITES[G.spike.site];
  if (!inRect(p, S.rect) && D(p, G.spike) > 9) return false;
  const M = alive(p.team).filter(q => q !== p && !q.saving);
  if (!M.length || M.some(q => inRect(q, S.rect) || D(q, G.spike) < 9)) return false;
  return spikeLeft() - RULES.defuseTime - Math.min(...M.map(q => runT(q, G.spike))) > 5; // 等得起
}
function anchorTick(br, team, ps, site) {
  const p = ps.find(anchoring);
  if (!p || br.ancR === G.round) return;
  br.ancR = G.round; G.rinfo.anc = true; G.v180.anc++;
  if (p.task && p.task.kind === 'go') Object.assign(p.task, { hold: true, hk: p.task.hk || 'pre', label: '独守后点 · 拖到回防' });
  br.area[p.id] = site; // 换枪位时在这个点里找
  say(team, p, `${site}点就我一个，我拖着，快来`, 'self');
  log(`${p.name} 独守 ${site} 点，队友还在路上、拆包时间够 → 不硬打，打一下就换位置，拖到回防`, 'call', team);
}
function finishEnd(win) {
  if (G.brains[G.atk].fin) { G.v180.finR[0]++; if (win === G.atk) G.v180.finR[1]++; }
  if (G.rinfo.anc) { G.v180.ancR[0]++; if (win !== G.atk) G.v180.ancR[1]++; }
}
