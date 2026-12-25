// ======================= v15.1 下包位置和下包后的打法 =======================
// 拆包的人能蹲的位置：包周围一步以内
const DEF_RING = new Map();
function defRing(q) {
  const k = `${MAP_ID}${q.x.toFixed(1)},${q.y.toFixed(1)}`;
  let o = DEF_RING.get(k);
  if (!o) {
    o = [];
    for (let i = 0; i < 12; i++) { const u = P(q.x + Math.cos(i * Math.PI / 6) * 0.9, q.y + Math.sin(i * Math.PI / 6) * 0.9); if (walkP(u.x, u.y) && losGrid(u.x, u.y, q.x, q.y)) o.push(u); }
    DEF_RING.set(k, o);
  }
  return o;
}
const ringSeen = (a, L) => L.reduce((n, u) => n + losGrid(a.x, a.y, u.x, u.y), 0);

// ---- 打断拆包 ----
// 听到有人在拆，但自己这里看不到包的另一侧：去最近的、能看到那一侧的位置，不直接跑到包上
function stopSpot(p, used) {
  const sp = G.spike, L = defRing(sp), hid = L.filter(u => !losGrid(p.x, p.y, u.x, u.y));
  if (!hid.length) return null;
  const C = tilesNear(sp, 12).map(i => WALK[i]).filter(w => D(w, sp) > 2.5 && D(w, p) < 14 && ringSeen(w, hid) >= hid.length * 0.7).sort((a, b) => D(a, p) - D(b, p)).slice(0, 14);
  let best = null;
  for (const w of C) {
    const sc = travelDist(p, w) + (used.some(u => D(u, w) < 2 || Math.abs(adiff(ang(sp, u), ang(sp, w))) < 0.6) ? 5 : 0) - Math.min(coverScore(w.x | 0, w.y | 0), 2) * 0.5;
    if (!best || sc < best.sc) best = { x: w.x, y: w.y, sc };
  }
  return best;
}
// 刚碰一下包就停手的（骗人）不追出去；拆到一半以前最多两个人动，其他人继续看着路口
function stopDefuseTick(br, ps) {
  const sp = G.spike, half = sp.defProg >= RULES.defuseHalf;
  const on = ps.filter(p => p.task && p.task.stop), used = on.map(p => p.task.pos);
  const list = ps.filter(p => !p.blastEsc && !canSeeAnyEnemy(p) && G.time - (p.defuseHeard || -99) > 0.6).sort((a, b) => D(a, sp) - D(b, sp));
  let n = on.length;
  for (const p of list) {
    if (p.task && p.task.stop) {
      // 到了位置还是没看到人：直接过去
      if (p.task.stop === 'spot' && D(p, p.task.pos) < 0.6) { if (!p.stopT) p.stopT = G.time; if (G.time - p.stopT > 0.5) setTask(p, goTask(sp, sp, '打断拆包', 'run', { stop: 'bomb', noCover: true })); }
      continue;
    }
    if (!half && n >= 2) continue;
    const see = losGrid(p.x, p.y, sp.x, sp.y), q = stopSpot(p, used);
    if (!q && see && !half) { if (p.task) p.task.aim = P(sp.x, sp.y); continue; } // 包周围都看得到：把枪转过去就行
    const left = RULES.defuseTime - sp.defProg, ok = q && runT(p, q) < left - 0.5;
    p.stopT = 0; n++;
    setTask(p, goTask(ok ? q : sp, sp, '打断拆包', 'run', { stop: ok ? 'spot' : 'bomb', noCover: true }));
    if (ok) used.push(q);
    G.v15.stop++;
    if (br.ppStopK !== sp.defuser + ':' + G.round) {
      br.ppStopK = sp.defuser + ':' + G.round;
      const w = half ? '拆包过半，必须拉出去打断' : see ? '看得到包，看不到拆包的人' : '听到拆包，这里看不到包';
      sayOnce(p.team, p, '在拆包，我去打断', 'spike', 'stopdef', 8);
      log(`${p.name} ${w} → ${ok ? `换个角度（${zoneName(q.x, q.y)}）打断` : '直接过去打断'}`, 'call', p.team);
    }
  }
}
// 对方停手了：去打断的人就地架住能看到包的位置，不继续往包上跑
function stopDone(p) {
  const t = p.task; p.stopT = 0;
  if (losGrid(p.x, p.y, G.spike.x, G.spike.y)) setTask(p, goTask(p, G.spike, '守包', 'walk', { hold: true, noCover: true }));
  else delete t.stop;
}
