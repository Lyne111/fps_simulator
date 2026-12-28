// ======================= v17.1 怀疑对面转点以后，先去核实 =======================
// 有人能补枪时前压：看到原来那边外面没人，才算确定；没核实到就不能当成确定。
// 只核实，不因此调人。照着判断调人试过（怀疑时匀一个、很可能时调一个、确定时只留一个），三批种子守方胜率都更低（合计约 −3），
// 只在确定以后才调也一样，已撤掉。
// 侦察也试过：要核实的时候几乎都已经用掉了。在掩体边看一眼也试过：44 次一个人都没看到。
function rotTick(br, team, ps) {
  const R = G.trail[team].rot;
  if (!R || R.lv > 2 || siteBusy(br, R.from) || siteBusy(br, R.to)) return; // 已经确定，或者已经打起来了
  // 前压：人数不劣势、不是残血、有人能补枪（补枪的条件在 defenseTick 里，没人能补就先派人去补枪位）
  if (!R.pushT && G.time - R.t0 > 2.5 && ps.length >= alive(1 - team).length && !(br.fwd && br.fwd.state !== 'done')) {
    const p = ps.filter(q => br.area[q.id] === R.from && postureFree(q) && !isHurt(q) && !q.lurk && !stalled(q) && !q.jig && WEAPONS[q.weapon].type !== 'sniper' && q.task && q.task.pos && D(q, q.task.pos) < 1.5 && entOf(q.task, R.from) === 'main' && walkDist(q, SITES[R.from].forward.pos) < 14)
      .sort((a, b) => (b.role === 'entry') - (a.role === 'entry') || b.hp - a.hp)[0];
    if (p) { R.pushT = G.time; G.v171.act.push++; br.fwd = { id: p.id, lane: R.from, at: 0, state: 'wait', rot: R }; sayOnce(team, p, `我压出去看看${SITES[R.from].entries.main.name}还有没有人`, 'self', 'rotpush', 8); }
  }
}
// 核实的结果：原来那边确实没人，返回理由；还不知道返回空（rotRead 用）
function rotSeen(team, R) {
  const br = G.brains[team], igl = byId(G.igl[team]), E = SITES[R.from].entries, F = br.fwd;
  // 前压的人站到位，把他们集合的地方看过八成以上，一个人都没看到。没看全不算（假脚步的时候人就藏在没看到的地方）
  if (F && F.rot === R && F.state === 'go') {
    const p = byId(F.id), t = p.task;
    if (p.alive && t && t.fwdUntil && D(p, t.pos) < 1 && G.time >= p.blindUntil && !canSeeAnyEnemy(p)) {
      if (!R.pk) R.pk = { by: p.id, n: 0, t: 0, s: new Set() };
      const st = E.main.staging, V = new Set(viewTiles(p)), T = tilesNear(st, 5).filter(i => walkDist(WALK[i], st) < 6);
      for (const i of T) if (V.has(i)) R.pk.s.add(i);
      R.pk.n += 0.25; if (R.pk.n >= 1 && !R.pk.t && R.pk.s.size >= T.length * 0.8) R.pk.t = G.time;
    }
  }
  if (R.pk && R.pk.t && gotIt(R.pk, igl)) return { by: R.pk.by, w: `前压出去，${E.main.name}外面没人` };
  return null;
}
