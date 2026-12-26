// ===================== v16.5 守方阵型：开局站哪套 =====================
// 有哪几套写在地图理解里（KNOW[..].forms，只有数据），这里是通用的：挑哪套、谁站哪、什么时候往回退。
// 阵型只管开局怎么站。倒了人、听到动静要加人、集合回防，都交给原来的分工（posture 等）。没写 forms 的地图照旧。
//   slots：每个职业站哪 —— a 守哪个区，at 位置，aim 看哪里，e 算看大道还是小道，up 踩矮墙，
//   back 打完第一波退到哪，idle 一直没动静就改去哪（[区, 位置, 看哪里, 大小道]）
const FORM_IDLE = 24; // 前顶的人等到这时候还没动静，就不等了
const formsOf = () => (KNOW[MAP.know || MAP_ID] || {}).forms || [];
const formHeld = (br, p) => !!(p.task && p.task.fm && br.fm && br.fm.r === G.round && alive(p.team).length >= br.fm.n && br.area[p.id] === p.task.fm);

// 现在每套有多合适，和写进解说的理由。只看自己记得的：对手爱打哪边、慢不慢，自己上次用这套守没守住
function formFit(br, team, F, ps) {
  if (ps.length < F.slots.length) return null;
  const m = G.mem[team], n = m.atkSite.A + m.atkSite.B, bias = (m.atkSite.A - m.atkSite.B) / Math.max(2, n), M = m.form || {}, k = M[F.k], why = [];
  let w = F.w || 1;
  if (F.lean) { const b = F.lean === 'A' ? bias : -bias; w *= clamp(1 + b * 3, 0.3, 3); if (b > 0.25) why.push(`他们爱打 ${F.lean}`); }
  if (F.far) { if (k && k.r === G.round - 1) return null; w *= br.econ === 'eco' ? 0.5 : 1; } // 前顶连着用会被等着打
  if (F.give && M.lostA === G.round - 1) { w *= 2; why.push('上回合 A 前点没守住'); }
  if (k && k.lost) { w *= 0.6; } // 上次用没守住
  return { F, w, why };
}
function formPick(br, team, ps) {
  br.fm = null;
  const L = formsOf().map(F => formFit(br, team, F, ps)).filter(Boolean);
  if (!L.length) return null;
  const o = wpick(L.map(v => ({ v, w: v.w })));
  br.fm = { k: o.F.k, r: G.round, n: ps.length, seat: {} };
  const pool = [...ps];
  for (const [i, s] of o.F.slots.entries()) { const j = Math.max(0, pool.findIndex(p => p.role === s.role)); br.fm.seat[pool.splice(j, 1)[0].id] = i; }
  (G.v164.f[o.F.k] = G.v164.f[o.F.k] || [0, 0])[0]++;
  log(`指挥 ${byId(G.igl[team]).name}：这回合站“${o.F.n}”${o.why.length ? `（${o.why.join('；')}）` : ''}：${o.F.say}`, 'call', team);
  return o.F;
}
const formSlot = (br, p) => { const F = br.fm && br.fm.r === G.round && formsOf().find(f => f.k === br.fm.k); return F ? F.slots[br.fm.seat[p.id]] || null : null; };
function formTask(p, s, label) {
  const at = P(...s.at), aim = P(...s.aim);
  if (s.a === 'mid') return goTask(HOLDS.mid.slice().sort((a, b) => D(a, at) - D(b, at))[0], MID.choke, '架枪 中路', 'run', { mid: true, fm: 'mid' });
  const pc = s.up && PERCHES.slice().sort((a, b) => D(a, at) - D(b, at))[0];
  if (pc && D(pc, at) < 1.6) return goTask(pc.foot, aim, `踩矮墙守${s.a}`, 'run', { perch: pc, aim0: aim, ent: s.e, hold: true, noCover: true, fm: s.a });
  return goTask(at, aim, label || `${s.n || '架'} ${SITES[s.a].entries[s.e].name}`, 'run', { ent: s.e, hold: true, noCover: true, fm: s.a });
}
// 打完第一波往回退；一直没动静就去补别处
function formTick(br, team, ps) {
  if (!br.fm || br.fm.r !== G.round || G.spike.state === 'planted' || br.retake || br.saving || G.time - (br.fmT || -9) < 0.25) return;
  br.fmT = G.time;
  for (const p of ps) {
    const s = formSlot(br, p);
    if (!s || !s.back || br.area[p.id] !== s.a || !p.task || !p.task.fm || p.task.fmB || !postureFree(p) && !(p.lastShotT > G.time - 2 && !canSeeAnyEnemy(p) && !p.trade) || canSeeAnyEnemy(p) || stalled(p) || p.lurk || D(p, p.task.pos) > 1.5) continue;
    const S = SITES[s.a], foes = contactsFor(p, 3), shot = G.time - p.lastShotT < 4 || G.time - (p.lastHitT || -99) < 4, near = foes.filter(c => D(c, p) < 14).length;
    const why = shot ? '打完第一波了' : near >= 3 ? `至少来了 ${near} 人` : alive(team).length < alive(1 - team).length ? '人少了' : '';
    if (why) {
      const q = P(...s.back);
      if (!pathHidden(p, q, foes)) continue; // 转身会露给他们：先不动
      G.v164.fBack++;
      setTask(p, goTask(q, P(...s.backAim), '退到隔墙后守着', 'run', { ent: s.e, hold: true, noCover: true, fm: s.a, fmB: true }));
      sayOnce(team, p, '我退后面了', 'self', 'fmb' + s.a, 6);
      log(`${p.name} 在 ${zoneName(p.x, p.y)}：${why} → 退到隔墙后面，丢了前点也能打回来`, 'call', team);
    } else if (s.idle && G.t > FORM_IDLE && !contactsOf(team, 12).some(c => D(c, S.entries.main.choke) < 16) && moveArea(br, p, s.idle[0], 0)) {
      const [a, at, aim, e] = s.idle; G.v164.fIdle++;
      setTask(p, formTask(p, { a, at, aim, e, n: '补' }));
      p.holdSite = a; br.form = formOf(br, team);
      voiceCall(team, `${S.entries.main.name}没人，${vNames(team, [p])}去补${a}`);
      log(`指挥 ${byId(G.igl[team]).name}：${S.entries.main.name}一直没人，他们多半走中路或 ${a} → ${p.name} 去补 ${a} 点`, 'call', team);
    }
  }
}
function formEnd(win) {
  const team = 1 - G.atk, br = G.brains[team];
  if (!br.fm || br.fm.r !== G.round) return;
  const M = G.mem[team].form = G.mem[team].form || {};
  if (win === team) G.v164.f[br.fm.k][1]++;
  M[br.fm.k] = { r: G.round, lost: win !== team };
  if (win !== team && G.planted && G.spike.site === 'A') M.lostA = G.round;
}
