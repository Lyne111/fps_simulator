// ======================= v13.4 动态防守：阵型变了，每个人看的位置跟着变 =======================
// 听到一路至少 2 串脚步 → 指挥先往那个点加一个人（不是全队回防）；看到 2 人以上、或 3 人以上且那边打起来了才集合回防。
// 每次人数变化（调人 / 阵亡 / 回补）后，按 A-中-B 的人数重新分工：
//   某点 3 人：两人在动静大的入口交叉枪线，一人看另一个入口；2 人：一人看一个入口；1 人：退到能同时看两个入口的后点。
//   中路有人：专心架中路。中路没人：有 2 人以上的点，看连廊的人改架"过点"（中路进连廊必经的地方）。
// 规则只看人数和入口，具体站位来自 HOLDS（按地图自动生成），所以换地图不用改这里。
const ADD_QUIET = 12; // 加人之后那边安静这么久，就把人调回去
const formOf = (br, team) => ['A', 'mid', 'B'].map(a => alive(team).filter(p => br.area[p.id] === a).length);
// 除了"刚换过架点"以外都空闲
const postureFree = p => !canSeeAnyEnemy(p) && !(p.trade && G.time < p.trade.until) && !p.defusing && !p.saving && !p.hunting && !p.blastEsc
  && G.time - p.lastShotT > 2 && !(p.pairUntil > G.time) && !(p.task && (p.task.fwdUntil || p.task.supp || p.task.fwdBuddy || p.task.drop || p.task.ct || p.task.fb));
// v14.1 刚一起出发去夺回的人：到位前（最多 6 秒）不因为重新分工、补空点再改派；有新敌情的调动不受影响
const going = p => !!(p.task && p.task.goT != null && G.time - p.task.goT < 6 && D(p, p.task.pos) > 1.5);
const siteBusy = (br, site) => (br.push && !br.push.done && br.push.site === site) || (br.rush && br.rush.site === site) || !!(cmdOf(br) && br.cmd.site === site);

// ---- 加一人 / 调回来 ----
function reinforceTick(br, team, ps) {
  if (G.spike.state === 'planted' || G.t < 8) return;
  const name = byId(G.igl[team]).name;
  const n = t => t.seen + t.heard;
  const ad = br.adj;
  if (ad) {
    const d = byId(ad.id), o = other(ad.to), here = callThreat(team, ad.to), there = callThreat(team, o);
    if (n(here) >= 1) ad.last = G.time;
    if (!d.alive || br.area[d.id] !== ad.to || siteBusy(br, ad.to)) br.adj = null; // 阵亡、被更重要的决定调走、或者那边真打起来了
    else {
      const swing = n(there) >= 2 && n(there) > n(here), calm = G.time - ad.last > ADD_QUIET;
      if ((swing || calm) && postureFree(d)) {
        // 另一侧出现更多人：直接去那个点；只是安静下来：回原来的位置
        const dest = swing ? o : ad.from, f0 = formOf(br, team);
        if (moveArea(br, d, dest, 1, swing ? o : dest)) {
          br.adj = null; G.v13.back++;
          if (swing) G.rinfo.shiftBack = (G.rinfo.shiftBack || 0) + 1;
          posture(br, team, ps, `指挥 ${name}：${swing ? `${o} 点那边人更多，${ad.to} 点可能是佯攻` : `${ad.to} 点那边安静下来了`} → ${d.name} ${dest === 'mid' ? '回中路' : `去 ${dest} 点`}`, f0, { id: d.id, text: swing ? `${o}那边人更多，${ad.to}可能是假打，${vNames(team, [d])}去${o}` : `${ad.to}那边没动静了，${vNames(team, [d])}${dest === 'mid' ? '回中路' : `回${dest}`}` });
        }
      }
    }
    return;
  }
  for (const site of ['A', 'B']) {
    const os = other(site), t = callThreat(team, site), o = callThreat(team, os);
    if (siteBusy(br, site) || n(t) < 2 || n(t) <= n(o) || attackSure(t)) continue; // 已经确认进攻的走集合回防
    // 刚被假打骗过：除了脚步，还要有道具或第三个人才动
    if ((G.mem[team].fakeBit || 0) >= 1 && n(t) + utilThreat(team, site) < 3) continue;
    if (ps.filter(p => br.area[p.id] === site).length >= 3) continue;
    const at = a => ps.filter(p => br.area[p.id] === a && postureFree(p) && canMove(br, p, site, 1)).sort((a, b) => (a.role === 'sent') - (b.role === 'sent') || travelDist(a, SITES[site].center) - travelDist(b, SITES[site].center));
    const d = ps.filter(p => br.area[p.id] === os).length >= 3 ? at(os)[0] : at('mid')[0];
    if (!d) continue; // 抽不出人：不把别的点抽空
    const from = br.area[d.id], f0 = formOf(br, team);
    if (!moveArea(br, d, site, 1)) continue;
    br.adj = { id: d.id, from, to: site, last: G.time };
    G.v13.add++; G.rinfo.shift++;
    const top = topReport(G.call[team], site), z = top && top.reps.sort((a, b) => b.n - a.n)[0];
    posture(br, team, ps, `指挥 ${name}：${z ? ZONES[z.z].n : site + ' 点'}方向至少 ${n(t)} 人（${[t.seen && `看到 ${t.seen}`, t.heard && `听到 ${t.heard}`].filter(Boolean).join('、')}）→ ${d.name} 从${from === 'mid' ? '中路' : ` ${from} 点`}去 ${site} 点`, f0, { id: d.id, text: `${site}包点多去一个，${vNames(team, [d])}去` });
    return;
  }
}

// ---- 重新分工 ----
function crossHold(p, site, used) {
  const L = HOLDS[site].cross.filter(h => !isBurnedSpot(p.team, h) && used.every(u => D(u, h) > 2));
  return L[0] || null;
}
// 某个点现在该有哪些分工；busyEnt 是动静更大的入口，多出来的人去那里交叉
function slotsOf(team, site, n) {
  if (n <= 0) return [];
  // v14.2 小道在我方手里（中路有人挡着）：不用留人看，都去大道摆交叉；第三个人才顺便看一眼
  if (linkFree(team, site)) return ['main', 'main', 'link', 'main', 'main'].slice(0, n);
  if (n === 1) return ['both'];
  const busyEnt = entryCount(team, site, 'link') > entryCount(team, site, 'main') ? 'link' : 'main';
  const out = ['main', 'link'];
  while (out.length < n) out.push(out.length === 2 ? busyEnt : busyEnt === 'main' ? 'link' : 'main');
  return out;
}
// why 不为空 = 有人刚调动，要写日志；f0 = 调动前的阵型；v = { id, text } 指挥怎么说、被调动的是谁
function posture(br, team, ps, why, f0, v) {
  const f = formOf(br, team), noMid = f[1] === 0, notes = [], talk = [];
  let own = ''; // 被调动的人过去以后看哪里
  const delay = p => p.id === G.igl[team] ? 0 : procDelay(p); // 指挥一喊全队都听到，本人处理完才动
  const vn = p => vNames(team, [p]);
  const crossers = [], why2 = [];
  for (const site of ['A', 'B']) {
    if (siteBusy(br, site)) continue;
    const mem = ps.filter(p => br.area[p.id] === site);
    const slots = slotsOf(team, site, mem.length), full = slots.slice(), left = [];
    const lf = linkFree(team, site), was = (br.lf = br.lf || {})[site], hurry = G.time - linkLostT(team, site) < 3;
    br.lf[site] = lf;
    if (was !== undefined && was !== lf && mem.length) {
      why2.push(`${SITES[site].entries.link.name}${lf ? '安全了' : f[1] ? '不安全' : '没人挡着了'}`); G.v14[lf ? 'lfGo' : 'lfBack']++;
      // 看大道的人换到不漏给小道的位置
      if (!lf && mem.length >= 2) for (const p of mem) if (p.task && p.task.pos && entOf(p.task, site) === 'main' && !noLeak(p.task.pos, site, 'main')) p.leakT = G.time;
    }
    const take = e => { const i = slots.indexOf(e); if (i < 0) return false; slots.splice(i, 1); return true; };
    const wantX = noMid && mem.length >= 2 && HOLDS[site].cross.length > 0;
    // 刚被点名调过来的人，手上还是原来那个点的任务（看 B大 ≠ 看 A大）：一定要给他新任务
    const plan = p => v && v.id === p.id ? null : p.order && p.order.site === site ? p.order.ent : entOf(p.task, site);
    // 先留住已经在看对应位置的人（动不了的人先占位）
    let needX = wantX;
    for (const p of [...mem].sort((a, b) => postureFree(a) - postureFree(b) || !!(b.task && b.task.cross) - !!(a.task && a.task.cross))) {
      if (!(v && v.id === p.id) && formHeld(br, p)) { take(entOf(p.task, site)) || slots.pop(); continue; } // v16.5 阵型里的人先不动
      const e = plan(p), free = postureFree(p) && !going(p);
      const isX = p.order ? p.order.cross : !!(p.task && p.task.cross);
      if (e === 'link' && needX && !isX && free && slots.includes('link')) { left.push(p); continue; }
      if (e && take(e)) { if (e === 'link' && isX) needX = false; continue; }
      if (!free) { take('main') || take('link') || slots.pop(); continue; }
      left.push(p);
    }
    // 剩下的位置给最近的人
    for (const e of slots) {
      const S = SITES[site], tgt = e === 'both' ? S.center : S.entries[e].choke;
      const p = left.sort((a, b) => (plan(b) === e) - (plan(a) === e) || travelDist(a, tgt) - travelDist(b, tgt))[0];
      if (!p) break;
      left.splice(left.indexOf(p), 1);
      // 自己刚按这个分工换过位置就不再动
      if (!why && !hurry && G.time - (p.laneT || -99) < 6) continue;
      const cross = e === 'link' && needX; if (cross) needX = false;
      p.order = { r: G.round, site, ent: e, cross, ctl: !why && !hurry, at: G.time + delay(p), go: !!v && v.id === p.id };
      if (cross) crossers.push(p);
      const E = e === 'both' ? null : S.entries[e].name;
      notes.push(e === 'both' ? `${p.name} 后点独守 ${site}` : cross ? `${p.name} 架 ${E}过点` : `${p.name} ${full.filter(q => q === e).length >= 2 ? '交叉架' : '看'} ${E}`);
      const what = e === 'both' ? `守${site}后点` : cross ? `架${E}过点` : `${full.filter(q => q === e).length >= 2 ? '交叉架' : '看'}${E}`;
      if (v && v.id === p.id) own = what; else talk.push(vn(p) + what);
    }
  }
  // 还在看大道、但位置会漏给小道的人：小道有人看之后换一个不漏的
  for (const p of ps) {
    const s = br.area[p.id];
    if (!p.leakT || G.time - p.leakT > 5) { p.leakT = 0; continue; }
    if (p.order || !SITES[s] || formHeld(br, p) || siteBusy(br, s) || !postureFree(p) || entOf(p.task, s) !== 'main') continue;
    p.leakT = 0; p.order = { r: G.round, site: s, ent: 'main', noleak: true, ctl: true, at: G.time + delay(p), go: false };
    notes.push(`${p.name} 换到不漏给 ${SITES[s].entries.link.name} 的位置`);
  }
  // 中路：来补中路的人（或任务不是架中路的人）去架中路
  for (const p of ps) if (br.area[p.id] === 'mid' && !p.order && postureFree(p) && !(p.task && p.task.mid)) {
    p.order = { r: G.round, site: 'mid', ent: null, at: G.time + delay(p), go: !!v && v.id === p.id }; notes.push(`${p.name} 架中路`); if (!v || v.id !== p.id) talk.push(`${vn(p)}架中路`);
  }
  // 先有人接手再放人走：离开中路的人等过点架位的人到位（最多 3 秒）
  if (f0 && f0[1] > 0 && noMid && br.adj) {
    const d = byId(br.adj.id);
    if (d.order && crossers.some(q => q !== d)) d.order.wait = { ids: crossers.filter(q => q !== d).map(q => q.id), until: G.time + 3 };
  }
  br.form = f;
  const changed = f0 && f0.join() !== f.join();
  if (!why && !notes.length) return;
  G.v13.post += notes.length;
  br.callT = G.time;
  voiceCall(team, [v && v.text + (own && `，${own}`), talk.join('，')].filter(Boolean).join('；'));
  const weak = noMid ? ['A', 'B'].filter(s => !siteBusy(br, s) && f[s === 'A' ? 0 : 2] === 1).map(s => `${SITES[s].entries.link.name}是弱控`) : [];
  if (why || changed) log([why || `指挥 ${byId(G.igl[team]).name}：${why2.length ? why2.join('，') + ' → ' : ''}重新分工`, changed && `阵型 ${f0.join('-')} → ${f.join('-')}`].filter(Boolean).join('，') + (notes.length ? `；${notes.join('，')}` : '') + (weak.length ? `（${weak.join('，')}）` : ''), 'call', team);
}
// 收到指挥的话之后才动
function orderTick(br, team, ps) {
  for (const p of ps) {
    const o = p.order;
    if (!o) continue;
    if (o.r !== G.round || br.area[p.id] !== o.site || G.time - o.at > (o.go ? 15 : 6)) { p.order = null; continue; }
    const busy = o.site !== 'mid' && siteBusy(br, o.site);
    if (busy && !(o.go && !inSiteArea(p, o.site))) { p.order = null; continue; }
    if (G.time < o.at || !postureFree(p) || going(p)) continue;
    // 被点名过去的人还在路上（或还没动身），那边已经打起来了：不再细分看哪里，直接去跟大家集合
    if (busy) {
      const on = br.push && !br.push.done && br.push.site === o.site;
      p.order = null;
      if (on && br.push.ids.includes(p.id)) continue; // 集合回防已经叫过他
      if (on) br.push.ids.push(p.id); else br.push = { site: o.site, ids: [p.id], t0: G.time };
      voiceOK(p, o.go, G.time - o.at > 1.5);
      p.laneT = G.time;
      setTask(p, goTask(retakeSpot(p, o.site), SITES[o.site].center, `回防集合 ${o.site}`, 'run'));
      G.v13.late++;
      continue;
    }
    if (o.wait && G.time < o.wait.until && !o.wait.ids.every(id => { const q = byId(id); return !q.alive || (q.task && q.task.cross && D(q, q.task.pos) < 1.5); })) continue;
    voiceOK(p, o.go, G.time - o.at > 1.5);
    p.order = null; p.laneT = G.time; p.holdSite = o.site === 'mid' ? null : o.site;
    G.rinfo.reassign = (G.rinfo.reassign || 0) + 1;
    const used = ps.filter(q => q !== p && q.task).map(q => q.task.pos);
    if (o.site === 'mid') {
      const h = pickHold(tierList(p, 'mid', HOLDS.mid), used);
      setTask(p, goTask(h, MID.choke, '架枪 中路', 'run', { mid: true }));
    } else if (o.ent === 'both') soloHold(p, o.site, used, false);
    else {
      const E = SITES[o.site].entries[o.ent], x = o.cross ? crossHold(p, o.site, used) : null;
      if (x) { G.v13.cross++; setTask(p, goTask(x, x.aim, `架过点 ${E.name}`, 'run', { ent: 'link', cross: true })); continue; }
      if (o.noleak) {
        const L = HOLDS[o.site].main.filter(h => noLeak(h, o.site, 'main')).concat(noLeakSpots(o.site, 'main')).filter(h => freeSpot(p, h) && travelDist(p, h) < 14).sort((a, b) => travelDist(p, a) - travelDist(p, b));
        if (L[0] && pathHidden(p, L[0], contactsFor(p, 4))) { G.v14.noleak++; setTask(p, goTask(L[0], L[0].aim, `架 ${E.name}（不漏给${SITES[o.site].entries.link.name}）`, 'auto', { ent: 'main' })); }
        continue;
      }
      const m = ps.find(q => q !== p && br.area[q.id] === o.site && entOf(q.task, o.site) === o.ent);
      const { h, kind } = chooseHold(p, o.site, o.ent, used, m ? m.task.pos : null, false);
      if (o.ctl && !pathHidden(p, h, contactsFor(p, 4))) continue; // 路上会露给已知的敌人：先不动
      setTask(p, goTask(h, h.aim, `${m ? '交叉枪线 · ' : ''}${holdLabel(kind, o.site, o.ent)}`, 'run', { ent: o.ent }));
    }
  }
}
// v14.2 小道已经不安全、点里的人却都盯着大道（读到快攻时不重新分工）：大道没有大部队就回去一个人看小道
function linkBack(br, team, ps) {
  if (G.time - (br.lbT || -9) < 0.5) return;
  br.lbT = G.time;
  for (const site of ['A', 'B']) {
    if (linkFree(team, site) || owns(team, site + 'link') || (br.push && !br.push.done && br.push.site === site)) continue;
    const mem = ps.filter(p => br.area[p.id] === site && p.task && p.task.pos && inSiteArea(p, site));
    if (mem.length < 2 || mem.some(p => p.order || formHeld(br, p) || entOf(p.task, site) !== 'main' || p.task.cmd) || entryCount(team, site, 'main') >= 3) continue;
    const used = ps.filter(q => q.task && q.task.pos).map(q => q.task.pos), noMid = !ps.some(p => br.area[p.id] === 'mid');
    const c = mem.filter(p => postureFree(p) && !stalled(p) && G.time - (p.laneT || -99) > 3).map(p => {
      const L = [...(noMid ? HOLDS[site].cross : []), ...HOLDS[site].link.filter(h => h.tier === 'back'), ...noLeakSpots(site, 'link')].filter(h => freeSpot(p, h) && used.every(u => D(u, h) > 2) && travelDist(p, h) < 14);
      const h = L.sort((a, b) => travelDist(p, a) - travelDist(p, b))[0];
      return h && pathHidden(p, h, contactsFor(p, 4)) ? { p, h, d: travelDist(p, h) } : null;
    }).filter(Boolean).sort((a, b) => a.d - b.d)[0];
    if (!c) continue;
    const E = SITES[site].entries.link;
    c.p.laneT = G.time; G.v14.lfBack++;
    setTask(c.p, goTask(c.h, c.h.aim || E.choke, `回看 ${E.name}`, 'run', { ent: 'link', cross: HOLDS[site].cross.includes(c.h) }));
    say(team, c.p, `${E.name}没人看，我去`, 'self');
    log(`${E.name} 已经不安全、又没人看 → ${c.p.name} 回去看 ${E.name}`, 'call', team);
  }
}
function postureTick(br, team, ps) {
  if (G.spike.state === 'planted' || br.retake || br.saving) return;
  // v13.5 指挥刚下完命令，先让大家动起来，1.5 秒后再看要不要再调（不在一秒里连下几道互相矛盾的命令）
  const settled = G.time - (br.callT || -9) >= 1.5;
  if (settled) reinforceTick(br, team, ps);
  rotTick(br, team, ps); // v17.1
  if (settled && G.time - (br.postT || -9) >= 1) {
    br.postT = G.time;
    const f = formOf(br, team), f0 = br.form && br.form.join() !== f.join() ? br.form : null;
    const died = ps.length < (br.lastAlive || ps.length); br.lastAlive = ps.length;
    // 某个点一个人都没有了：从另一个有 2 人以上的点（没动静才抽），或者中路补一个
    const gaveUp = s => br.accT && G.time - (br.accT[other(s)] || -99) < COMMIT_T;
    let filled = null, fv = null;
    const acc = accountFor(team, null); // 对面剩下的人都在另一个点：这个点空着没关系，不用补
    for (const site of ['A', 'B']) {
      const os = other(site), i = site === 'A' ? 0 : 2;
      if (f[i] || siteBusy(br, site) || gaveUp(site) || (acc.all && acc.side === os) || (br.push && !br.push.done)) continue;
      const ok = a => ps.filter(p => br.area[p.id] === a && postureFree(p) && !going(p) && canMove(br, p, site, 0)).sort((a, b) => travelDist(a, SITES[site].center) - travelDist(b, SITES[site].center));
      const t = callThreat(team, os);
      const d = ok('mid')[0] || (f[2 - i] >= 2 && t.v < 2 && !siteBusy(br, os) ? ok(os)[0] : null);
      if (d && moveArea(br, d, site, 0)) { filled = `${died ? '队友阵亡后 ' : ''}${site} 点没人守，${d.name} 过去`; fv = { id: d.id, text: `${site}点没人守，${vNames(team, [d])}过去补一下` }; break; }
    }
    posture(br, team, ps, filled ? `指挥 ${byId(G.igl[team]).name}：${filled}` : '', filled ? f : f0, fv);
  }
  orderTick(br, team, ps);
  linkBack(br, team, ps);
}
