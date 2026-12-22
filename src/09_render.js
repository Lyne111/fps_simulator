// ======================= 2.5D 等距渲染 =======================
const TW = 32, TH = 16, ZH = 19;
// 视角旋转：先把地图坐标绕地图中心转 yaw，再做等距投影
const VIEW = { yaw: 0, c: 1, s: 0, cx: 0, cy: 0 };
function setYaw(a) { VIEW.yaw = a; VIEW.c = Math.cos(a); VIEW.s = Math.sin(a); }
const iso = (x, y, z = 0) => {
  const dx = x - VIEW.cx, dy = y - VIEW.cy;
  const xr = dx * VIEW.c - dy * VIEW.s, yr = dx * VIEW.s + dy * VIEW.c;
  return [(xr - yr) * TW / 2, (xr + yr) * TH / 2 - z * ZH];
};
// 离镜头的远近（越大越靠前），用来排绘制顺序
const depthOf = (x, y) => { const dx = x - VIEW.cx, dy = y - VIEW.cy; return dx * (VIEW.c + VIEW.s) + dy * (VIEW.c - VIEW.s); };
// 屏幕上的地面点 → 地图坐标
function unIso(X, Y) {
  const A = 2 * X / TW, B = 2 * Y / TH, xr = (A + B) / 2, yr = (B - A) / 2;
  return P(VIEW.cx + xr * VIEW.c + yr * VIEW.s, VIEW.cy - xr * VIEW.s + yr * VIEW.c);
}
const R = {
  tagSlot: new Map(), tagRound: -1, tagMap: '', tagTime: -1, tagSeed: -1, textW: new Map(),
  cv: null, ctx: null, dpr: 1, w: 0, h: 0,
  cam: { x: 80, y: 470, z: 0.6 }, fit: null, follow: -1,
  cones: true, labels: true, floor: null, diag: null, drag: null, view: -1, zonePaths: null,
  yawT: 0, diagYaw: null, atFit: true, lastT: 0,
  dir: { on: true, shot: null, since: 0, label: '', slowK: 1, tgt: null, nextT: 0 },
};
const MAT = {
  wallEdge: { top: '#c97a4f', s: '#8f4a2d', e: '#a95d3b' },
  wall: { top: '#9c5537', s: '#7a3f27', e: '#8a4a30' },
  crate: { top: '#e0ad62', s: '#a4712f', e: '#bd8740' },
  low: { top: '#d8d0c3', s: '#9d958a', e: '#b6aea2' },
};
const SMOKE_COL = ['rgba(196,214,240,', 'rgba(242,204,192,'];

function hash2(x, y) { let h = x * 374761393 + y * 668265263; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = c => clamp(Math.round(c * k), 0, 255);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// 地面贴图按俯视平面画好，绘制时用仿射变换投到等距画面上（旋转时不用重画）
function buildFloor() {
  const S = 24;
  const c = document.createElement('canvas');
  c.width = MW * S; c.height = MH * S;
  const g = c.getContext('2d');
  g.setTransform(S, 0, 0, S, 0, 0);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const t = grid[y * MW + x];
    if (t === T_WALL) continue;
    const v = hash2(x, y);
    let base = '#e9d7b4';
    const z = zoneAt(x, y);
    if (z && (z.k === 'Asite' || z.k === 'Bsite')) base = '#efd9ad';
    if (z && (z.k === 'mid' || z.k === 'midtop' || z.k === 'midbot')) base = '#e2d2b3';
    if (spawnZ[y * MW + x]) base = '#dcd6c8';
    g.fillStyle = shade(base, 0.95 + v * 0.08);
    g.fillRect(x, y, 1, 1);
    g.strokeStyle = 'rgba(120,80,40,0.08)'; g.lineWidth = 0.04; g.strokeRect(x, y, 1, 1);
    if (plantZ[y * MW + x]) { g.fillStyle = 'rgba(200,90,40,0.13)'; g.fillRect(x, y, 1, 1); }
    // 墙脚阴影
    const sh = (!walk(x - 1, y) && grid[y * MW + x - 1] !== T_LOW ? 1 : 0) + (!walk(x, y - 1) && grid[(y - 1) * MW + x] !== T_LOW ? 1 : 0);
    if (sh) { g.fillStyle = `rgba(80,40,20,${0.1 * sh})`; g.fillRect(x, y, 1, 1); }
  }
  // 包点外框与地面喷涂字母
  for (const k of ['A', 'B']) {
    const r = MAP.plant[k];
    g.setLineDash([0.4, 0.27]); g.strokeStyle = 'rgba(176,70,30,0.75)'; g.lineWidth = 0.1;
    g.strokeRect(r[0], r[1], r[2] - r[0], r[3] - r[1]); g.setLineDash([]);
    g.save();
    g.translate((r[0] + r[2]) / 2, (r[1] + r[3]) / 2); g.rotate(Math.PI / 4); g.scale(1 / 16, 1 / 16);
    g.font = '900 64px "Barlow Condensed", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(176,70,30,0.32)';
    g.fillText(k, 0, 4);
    g.restore();
  }
  return { c, S };
}

// 墙体几何按离镜头远近分桶（Path2D），绘制时与人物穿插，实现遮挡；转动视角时重建
const FACES = [[0, -1], [0, 1], [-1, 0], [1, 0]]; // 北 南 西 东
function buildDiagonals() {
  const c = VIEW.c, sn = VIEW.s;
  const corners = [[0, 0], [MW, 0], [0, MH], [MW, MH]].map(([x, y]) => depthOf(x, y));
  const dmin = Math.floor(Math.min(...corners)) - 1, N = Math.ceil(Math.max(...corners)) - dmin + 2;
  const diag = [];
  for (let d = 0; d < N; d++) diag.push({});
  const add = (d, key, pts) => {
    const o = diag[d];
    const p = o[key] || (o[key] = new Path2D());
    p.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
    p.closePath();
  };
  // 哪些侧面朝向镜头，以及朝左（暗）还是朝右（亮）
  const vis = FACES.map(([nx, ny]) => {
    const rx = nx * c - ny * sn, ry = nx * sn + ny * c;
    return rx + ry > 0.02 ? (rx - ry < 0 ? 's' : 'e') : null;
  });
  const hAt = (x, y) => (x < 0 || y < 0 || x >= MW || y >= MH ? 1 : THEIGHT[grid[y * MW + x]]);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const t = grid[y * MW + x];
    if (t === T_FLOOR) continue;
    const h = THEIGHT[t];
    let mat = t === T_CRATE ? 'crate' : t === T_LOW ? 'low' : 'wall';
    const d = clamp(Math.floor(depthOf(x + 0.5, y + 0.5)) - dmin, 0, N - 1);
    const top = [iso(x, y, h), iso(x + 1, y, h), iso(x + 1, y + 1, h), iso(x, y + 1, h)];
    if (t === T_WALL) {
      let edge = false;
      for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2; dx++) if (walk(x + dx, y + dy)) { edge = true; break; }
      mat = edge ? 'wallEdge' : 'wall';
      if (!edge) { add(d, mat + ':top', top); continue; } // 外围实心区：只画顶面
    }
    // 四个侧面：朝向镜头、而且邻格更矮才画
    const E = [[[x, y], [x + 1, y]], [[x + 1, y + 1], [x, y + 1]], [[x, y + 1], [x, y]], [[x + 1, y], [x + 1, y + 1]]];
    for (let i = 0; i < 4; i++) {
      if (!vis[i]) continue;
      const hn = hAt(x + FACES[i][0], y + FACES[i][1]);
      if (hn >= h) continue;
      const [[ax, ay], [bx, by]] = E[i];
      add(d, mat + ':' + vis[i], [iso(ax, ay, h), iso(bx, by, h), iso(bx, by, hn), iso(ax, ay, hn)]);
    }
    add(d, mat + ':top', top);
    if (t === T_LOW) for (const u of [0.19, 0.63]) {
      add(d, 'low:mark', [iso(x + u, y, h), iso(x + u + 0.18, y, h),
        iso(x + u + 0.18, y + 1, h), iso(x + u, y + 1, h)]);
    }
  }
  diag.dmin = dmin;
  return diag;
}

// 换图后重建地面、墙体和区域缓存
function rebuildRenderMap() {
  resetTags();
  if (!R.cv) return;
  VIEW.cx = MW / 2; VIEW.cy = MH / 2;
  R.floor = buildFloor(); R.diag = buildDiagonals(); R.diagYaw = VIEW.yaw; R.zonePaths = null;
  R.follow = -1; fitCam(true);
}
function initRender(canvas) {
  R.cv = canvas; R.ctx = canvas.getContext('2d');
  VIEW.cx = MW / 2; VIEW.cy = MH / 2;
  R.floor = buildFloor();
  R.diag = buildDiagonals(); R.diagYaw = VIEW.yaw;
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    R.dpr = window.devicePixelRatio || 1;
    R.w = r.width; R.h = r.height;
    canvas.width = Math.round(r.width * R.dpr); canvas.height = Math.round(r.height * R.dpr);
    fitCam(!R.fit);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  // 镜头：左键拖动平移、右键拖动旋转、滚轮缩放（只影响观看）；手动操作会关掉导播
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    R.drag = { x: e.clientX, y: e.clientY, cx: R.cam.x, cy: R.cam.y, moved: false, rot: e.button === 2, yaw: R.yawT };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!R.drag) return;
    const dx = e.clientX - R.drag.x, dy = e.clientY - R.drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3 && !R.drag.moved) { R.drag.moved = true; if (!R.drag.rot) { R.follow = -1; R.atFit = false; setDirector(false); } }
    if (!R.drag.moved) return;
    if (R.drag.rot) { R.yawT = R.drag.yaw + dx * 0.008; return; }
    R.cam.x = R.drag.cx - dx / R.cam.z; R.cam.y = R.drag.cy - dy / R.cam.z;
  });
  canvas.addEventListener('pointerup', e => {
    if (R.drag && !R.drag.moved && !R.drag.rot) pickAt(e);
    R.drag = null;
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const wx = R.cam.x + (mx - R.w / 2) / R.cam.z, wy = R.cam.y + (my - R.h / 2) / R.cam.z;
    const nz = clamp(R.cam.z * Math.exp(-e.deltaY * 0.0015), R.fit.z * 0.7, 4);
    R.cam.x = wx - (mx - R.w / 2) / nz; R.cam.y = wy - (my - R.h / 2) / nz; R.cam.z = nz;
    R.atFit = false; setDirector(false);
  }, { passive: false });
  canvas.addEventListener('dblclick', () => resetCam());
}
// 复位：转回默认角度、看全图、重新打开导播
function resetCam() { resetTags(); R.follow = -1; R.yawT = 0; setDirector(true); fitCam(true); if (typeof onSelect === 'function') onSelect(-1); }
function rotateBy(k) { R.yawT = Math.round(R.yawT / (Math.PI / 2)) * (Math.PI / 2) + k * Math.PI / 2; }
function setDirector(on) {
  R.dir.on = on; R.dir.nextT = 0; R.dir.shot = null; R.dir.slowK = 1;
  if (on) { R.follow = -1; }
  if (typeof onDirector === 'function') onDirector(on);
}
function fitCam(apply) {
  // 地图四角投影后的范围（随旋转角度变化）；外围是实心墙体，裁掉一些空边
  const pts = [[0, 0], [MW, 0], [0, MH], [MW, MH]].map(([x, y]) => iso(x, y));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys) - ZH, y1 = Math.max(...ys);
  const z = Math.min(R.w / ((x1 - x0) * 0.82), R.h / ((y1 - y0) * 0.8)) * 0.9;
  R.fit = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 2, z };
  if (apply) { R.cam.x = R.fit.x; R.cam.y = R.fit.y; R.cam.z = z; R.atFit = true; }
}
function toScreen(x, y, z = 0) {
  const [ix, iy] = iso(x, y, z);
  return [(ix - R.cam.x) * R.cam.z + R.w / 2, (iy - R.cam.y) * R.cam.z + R.h / 2];
}
function pickAt(e) {
  const r = R.cv.getBoundingClientRect();
  const mx = e.clientX - r.left, my = e.clientY - r.top;
  let best = -1, bd = 30;
  for (const p of G.players) {
    if (!p.alive || (R.view >= 0 && !teamSees(R.view, p))) continue;
    const [sx, sy] = toScreen(p.x, p.y, 0.5);
    const d = Math.hypot(sx - mx, sy - my);
    if (d < bd) { bd = d; best = p.id; }
  }
  R.follow = best === R.follow ? -1 : best;
  if (R.follow >= 0) setDirector(false);
  if (typeof onSelect === 'function') onSelect(R.follow);
}

function teamCol(t) { return TEAMS[t].color; }

// 只读比赛状态。所有动作相位来自比赛时钟，暂停时保持当前姿势。
// 假拆后重新交火时，人物、导播和卡片同步恢复持枪状态。
function showingBait(p, now) {
  return now < p.baitEnd && !(p.tgtId >= 0 || now - p.lastShotT < 0.5);
}
function drawPlayer(g, p, now) {
  const [x, y] = iso(p.x, p.y);
  const { color, dark, light } = TEAMS[p.team];
  const a = p.aim + VIEW.yaw, u = Math.cos(a), v = Math.sin(a);
  const axis = Math.atan2((u + v) * TH, (u - v) * TW);
  const dx = Math.cos(axis), dy = Math.sin(axis);
  const jig = p.jiggle && p.jiggle.until > now;
  const busy = p.planting || p.defusing || showingBait(p, now);
  const stride = Math.sin(now * (p.silent ? 10 : 17) + p.id) * Math.min(1, (R.animV?.[p.id] ?? p.speed) / RULES.runSpeed);
  const punch = clamp((p.punchUntil - now) / 0.24, 0, 1);
  const strafe = now < p.strafeUntil ? p.strafeDir : 0;
  const bait = now < p.baitOpUntil;
  const lean = (bait ? 4.5 : jig ? 3 : 0) - punch * 2;
  const lift = busy ? 4 : p.antiFlash ? 2.8 : p.silent ? 1.5 : -Math.abs(stride);
  g.save(); g.translate(x, y); g.lineCap = 'round';
  const line = (x0, y0, x1, y1, w, col) => {
    g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  };
  const oval = (cx, cy, rx, ry, fill) => {
    g.fillStyle = fill; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill();
  };
  oval(0, 0, 7, 3.2, '#28140a54');
  if (R.follow === p.id || p.silent || p.tagUntil > now) {
    g.strokeStyle = p.tagUntil > now ? '#ff8359' : R.follow === p.id ? '#fff' : light;
    g.lineWidth = R.follow === p.id ? 1.6 : 1;
    g.beginPath(); g.ellipse(0, 0, 9, 4.5, 0, 0, Math.PI * 2); g.stroke();
  }
  if (strafe) {
    const offset = strafe * clamp((p.strafeUntil - now) / 0.28, 0, 1);
    line(dy * offset * 4, -2, dy * offset * 11, -2 - dx * offset * 4, 1.5, light + 'ab');
    oval(dy * offset * 6, -9 - dx * offset * 3, 3.5, 5, color + '4d');
  } else if (bait) {
    oval(-dx * 7, -11 - dy * 5, 4, 4, light + '91');
  } else if (jig) oval(-dx * 4, -10 - dy * 4, 5, 8, color + '66');
  for (const side of [-1, 1]) {
    const foot = side * (2.4 + stride * 2 + (strafe ? 1.7 : 0));
    line(side * 1.6, -7 + lift, foot, side * stride * 2, 3.2, dark);
    line(foot, side * stride * 2, foot + dx * 1.6, side * stride * 2 + dy, 2, '#172329');
  }
  g.translate(dx * lean, lift + dy * lean);
  const scoped = G.phase === 'live' && p.weapon === 'longbow' && p.stillT > 0.45 && !busy && !p.reloadUntil &&
    now >= p.nextShot && now >= p.blindUntil && !p.dodge;
  if (scoped && R.cones) {
    const r = rayDist(p.x, p.y, p.aim, 22);
    const length = Math.hypot((u - v) * TW, (u + v) * TH) * r / 2;
    line(0, -11, dx * length, -11 + dy * length, 0.9, light + 'bf');
  }
  const gun = () => {
    if (now < p.dashUntil) return;
    g.save(); g.translate(0, -11); g.rotate(axis - punch * 0.28 + (p.reloadUntil ? 0.85 : 0));
    const len = { sniper: 16, rifle: 12, smg: 9, pistol: 7 }[WEAPONS[p.weapon].type];
    line(1, 0, len, 0, 2.4, '#122128');
    line(4, -0.6, len - 1, -0.6, 0.65, '#bacbd0');
    if (p.weapon === 'longbow') line(5, -2, 9, -2, 1.8, '#15232c');
    oval(5, 1, 1.7, 1.4, dark);
    g.restore();
  };
  if (!busy && dy < 0) gun();
  oval(0, -10, 5.6, 6.6, dark);
  oval(-1, -11, 4.5, 5.3, color);
  line(-3, -9, 3, -9, 1.2, light);
  if (G.spike.state === 'carried' && G.spike.carrier === p.id) {
    g.fillStyle = '#ffab39'; g.fillRect(-6, -13, 3.6, 6);
  }
  oval(dx, -17, 4.4, 4.6, dark);
  oval(dx - 0.6, -18, 3.8, 3.5, color);
  line(dx * 3 - dy * 2, -17 + dy * 3 + dx * 2, dx * 3 + dy * 2, -17 + dy * 3 - dx * 2, 2, '#162632');
  if (!busy && dy >= 0) gun();
  if (p.blindUntil > now) {
    const k = clamp((p.blindUntil - now) / (p.blindDur || 0.4), 0, 1);
    oval(0, -17, 5 + k * 3, 5 + k * 3, 'rgba(255,255,255,' + (0.2 + k * 0.68) + ')');
  }
  if (p.revealedUntil > now) {
    g.strokeStyle = '#ffe65a'; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(0, -8, 9, 13, 0, 0, Math.PI * 2); g.stroke();
  }
  g.restore();
}

// 情报视角：某队此刻是否看得到这个人
function teamSees(T, e) {
  return teamSpots(T, e);
}
function buildZonePaths() {
  R.zonePaths = ZONES.map(() => new Path2D());
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const z = zoneOf[y * MW + x];
    if (z < 0 || !walk(x, y)) continue;
    const pth = R.zonePaths[z];
    const [ax, ay] = iso(x, y), [bx, by] = iso(x + 1, y), [cx, cy] = iso(x + 1, y + 1), [dx, dy] = iso(x, y + 1);
    pth.moveTo(ax, ay); pth.lineTo(bx, by); pth.lineTo(cx, cy); pth.lineTo(dx, dy); pth.closePath();
  }
}
// ======================= 自动导播 =======================
// 每 0.3 秒挑一个"镜头"：拆包/下包 > 残局交火 > 交火 > 下包后守包 > 进点 > 全员取景；
// 镜头至少停留 2 秒，除非出现更重要的画面。关键交火（残局、拆包时的对枪）放慢到 0.35 倍。
function shotPoints(list) { return list.filter(Boolean).map(p => P(p.x, p.y)); }
function pickShot() {
  const now = G.time, V = R.view;
  const real = G.players.filter(p => p.alive);
  const alv = V < 0 ? real : real.filter(p => teamSees(V, p));
  if (G.phase !== 'live' || alv.length === 0) return { pri: 0, label: '全景', pts: null };
  const nA = real.filter(p => p.team === G.atk).length, nD = real.length - nA;
  const clutch = (nA === 1 || nD === 1) && nA > 0 && nD > 0;
  const near = (c, r) => alv.filter(p => D(p, c) < r);
  const sp = G.spike;
  // 下包 / 拆包
  const act = alv.find(p => p.planting || p.defusing || showingBait(p, now));
  if (act) return { pri: 100, key: true, label: act.planting ? `${act.name} 下包` : `${act.name} 拆包`, pts: shotPoints(near(act, 16)) };
  // 交火：最近 1.2 秒开过枪的人，或者正看着一个活着的敌人的人（对枪马上要开始），按距离聚成一团
  const sees = p => { if (V >= 0 && p.team !== V) return false; for (const id in p.spot) { const sp = p.spot[id]; if (sp && sp.vis && G.time - sp.last < 0.3 && G.players[id].alive) return true; } return false; };
  const shooters = alv.filter(p => now - p.lastShotT < 1.2 || sees(p));
  if (shooters.length) {
    let best = null;
    for (const s of shooters) {
      const grp = alv.filter(p => D(p, s) < 13);
      const sc = grp.filter(p => now - p.lastShotT < 1.2 || sees(p)).length * 10 + grp.length;
      if (!best || sc > best.sc) best = { sc, grp, s };
    }
    const z = zoneAt(Math.floor(best.s.x), Math.floor(best.s.y));
    return { focus: best.s.id, pri: clutch ? 90 : 50 + best.sc, key: clutch || sp.state === 'planted' && nA + nD <= 4, label: (clutch ? '残局交火' : '交火') + (z ? ' · ' + z.n : ''), pts: shotPoints(best.grp) };
  }
  if (sp.state === 'planted') return { pri: 45, label: clutch ? `残局 ${nA}v${nD} · 守包` : '下包后', pts: shotPoints(near(sp, 20)).concat([P(sp.x, sp.y)]) };
  const br = G.brains[G.atk];
  if ((V < 0 || V === G.atk) && br && br.phase === 'exec') {
    const S = SITES[br.site];
    return { pri: 40, label: `进攻 ${br.site} 点`, pts: shotPoints(alv.filter(p => p.team === G.atk || D(p, S.center) < 14)).concat([P(S.center.x, S.center.y)]) };
  }
  return { pri: 10, label: '全员', pts: shotPoints(alv) };
}
function directorTick(rdt) {
  const D0 = R.dir, tt = G.time;
  if (tt >= D0.nextT) {
    D0.nextT = tt + 0.3;
    const s = pickShot();
    const cur = D0.shot;
    if (!cur || s.pri >= cur.pri + 15 || tt - D0.since > 2 || (s.label === cur.label)) {
      if (!cur || s.label !== cur.label) D0.since = tt;
      D0.shot = s;
    }
    // 目标镜头：把这些人框进画面
    const sh = D0.shot;
    if (!sh.pts || !sh.pts.length) D0.tgt = { x: R.fit.x, y: R.fit.y, z: R.fit.z };
    else {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of sh.pts) { const [ix, iy] = iso(p.x, p.y); x0 = Math.min(x0, ix); x1 = Math.max(x1, ix); y0 = Math.min(y0, iy - 34); y1 = Math.max(y1, iy); }
      const pad = 90;
      const z = clamp(Math.min(R.w / (x1 - x0 + pad * 2), R.h / (y1 - y0 + pad * 2)), R.fit.z, R.fit.z * 2.6);
      D0.tgt = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z };
    }
    D0.label = sh.label;
    D0.slowK = sh.key && UI.speed <= 4 ? 0.35 : 1;
  }
  if (!D0.tgt) return;
  const k = Math.min(1, rdt * 2.2);
  R.cam.x += (D0.tgt.x - R.cam.x) * k; R.cam.y += (D0.tgt.y - R.cam.y) * k;
  R.cam.z = Math.exp(Math.log(R.cam.z) + (Math.log(D0.tgt.z) - Math.log(R.cam.z)) * k);
  R.atFit = false;
}
const SRC_GLYPH = { seen: '目视', heard: '脚步', shot: '枪声', recon: '侦察', wire: '绊线' };
// 模拟每秒 30 步，画面每帧都画：按两步之间的进度插值人物位置和朝向，镜头拉近和慢动作时也顺滑
function render() {
  const al = clamp(R.alpha ?? 1, 0, 1), saved = [];
  R.animV = [];
  for (const p of G.players) {
    if (p.px === undefined) continue;
    saved.push([p, p.x, p.y, p.aim]);
    const dist = Math.hypot(p.x - p.px, p.y - p.py);
    R.animV[p.id] = dist > 1.5 ? 0 : Math.min(dist / DT, RULES.runSpeed * 1.2);
    if (dist < 1.5) { p.x = p.px + (p.x - p.px) * al; p.y = p.py + (p.y - p.py) * al; }
    p.aim = p.pa + adiff(p.pa, p.aim) * al;
  }
  const sp = G.spike, spSaved = [sp.x, sp.y];
  if (sp.state === 'carried') { const c = byId(sp.carrier); if (c) { sp.x = c.x; sp.y = c.y; } }
  try { renderFrame(); } finally {
    for (const [p, x, y, a] of saved) { p.x = x; p.y = y; p.aim = a; }
    sp.x = spSaved[0]; sp.y = spSaved[1];
  }
}
// 余辉秒数、线宽、弹道颜色、枪口焰大小
const TRACERS = {
  sniper: [0.42, 1.85, '204,240,255', 5], rifle: [0.15, 1.2, '255,219,143', 3.6],
  smg: [0.09, 0.85, '255,179,94', 2.6], pistol: [0.12, 0.95, '255,245,196', 2]
};
// 先按视角筛选，再限流。用屏幕像素给选手和已有短标留出空间。
const CALL_LABEL = {
  askFlash: '给闪', contact: '齐拉', gamble: '反清', lowHp: '残血',
  opWhiff: '狙空', utilOut: '已交', cancel: '转点', retake: '等齐', stall: '拖住', hold: '架住', turn: '转点', side: '换边'
};
const TAG_FONT = '600 11px "Barlow Condensed", system-ui, sans-serif';
function resetTags() {
  R.tagSlot.clear(); R.textW.clear();
  R.tagRound = G?.round ?? -1; R.tagMap = MAP_ID;
  R.tagTime = G?.time ?? -1; R.tagSeed = G?.seed ?? -1;
}
function layoutTags(g, V, shown) {
  const now = G.time, items = [], boxes = [];
  g.save(); g.font = TAG_FONT;
  const width = label => {
    if (!R.textW.has(label)) R.textW.set(label, Math.ceil(g.measureText(label).width) + 8);
    return Math.max(28, R.textW.get(label));
  };
  for (const p of G.players) {
    if (!shown[p.id]) continue;
    const foe = V >= 0 && p.team !== V;
    const badge = showingBait(p, now) ? (foe ? '拆包' : '假拆') : p.defusing ? '拆包' : p.planting ? '下包' :
      !foe && p.dodge ? '背闪' : !foe && p.tradeEnd > now ? '补枪' : p.pickupEnd > now ? '拾枪' : p.reloadUntil ? '换弹' : '';
    const action = p.planting || p.defusing || showingBait(p, now);
    const focus = R.follow === p.id || (R.follow < 0 && R.dir.on && R.dir.shot?.focus === p.id);
    const tier = action ? 0 : focus || now - p.lastShotT < 1.2 || p.tgtId >= 0 ? 1 : 2;
    items.push({ p, pos: p, foe, tier, suffix: (badge ? ' · ' + badge : '') + (!foe && p.halfT > now ? ' · 半掩' : ''), alpha: 1 });
  }
  if (V >= 0 && G.phase === 'live') for (const c of contactsOf(V, 14)) {
    if (shown[c.id]) continue;
    const age = now - c.t;
    items.push({ p: byId(c.id), pos: c, foe: true, tier: 3, alpha: 0.9 * (1 - age / 14),
      suffix: ' · ' + (SRC_GLYPH[c.src] || '') + ' ' + age.toFixed(0) + 's' });
  }
  items.sort((a, b) => a.tier - b.tier || a.p.id - b.p.id);
  for (const item of items) {
    const { p, pos, foe, tier, suffix } = item;
    const [ax, ay] = toScreen(pos.x, pos.y);
    if (ax < 0 || ax > R.w || ay < 0 || ay > R.h) continue;
    const extra = !foe && (p.planting || p.defusing) ? 18 : 0;
    const h = (foe ? 13 : 21) + extra, stepY = Math.max(22, h + 3);
    const y0 = ay - 25 * R.cam.z - 24 + h / 2 - extra;
    const name = pos.anon ? '?' : p.name;
    let label = name + suffix, w = width(label);
    function slots(overflow = false) {
      const up = -Math.round(stepY * 0.45);
      const offsets = [[0, 0], [0, -stepY], [-w / 2 - 8, up], [w / 2 + 8, up], [0, -2 * stepY], [0, Math.round(stepY * 0.95)]];
      // 六个常规位置都被占满时，沿相邻两列排开拥挤的姓名框。
      if (overflow) for (const dy of [0, -stepY, stepY, -2 * stepY])
        offsets.push([-w - 6, dy], [w + 6, dy]);
      return offsets.map(([dx, dy]) => ({ x: clamp(ax + dx, 4 + w / 2, R.w - 4 - w / 2),
          y: clamp(y0 + dy, 14 + h / 2, R.h - 6 - h / 2) }));
    }
    const free = q => !boxes.some(b => Math.abs(b.x - q.x) < (w + b.w) / 2 + 1 && Math.abs(b.y - q.y) < (h + b.h) / 2 + 1);
    const key = (tier === 3 ? 'g' : 'p') + p.id, prev = R.tagSlot.get(key);
    let slot = prev?.slot ?? 0, freeN = 0, candidates = slots(slot >= 6);
    if (!free(candidates[slot])) slot = candidates.findIndex((q, i) => i < 6 && free(q));
    else if (slot && free(candidates[0])) {
      freeN = prev.freeN + 1;
      if (freeN >= 12) { slot = 0; freeN = 0; }
    }
    if (slot < 0 && tier >= 2) {
      const short = Array.from(name).slice(0, /^[\x00-\x7f]+$/.test(name) ? 3 : 2).join('');
      item.alpha *= 0.55; label = short + (tier === 3 ? '' : suffix);
      w = width(label);
    }
    if (slot < 0) {
      candidates = slots(true); slot = candidates.findIndex(free);
    }
    slot = Math.max(0, slot);
    R.tagSlot.set(key, { slot, freeN });
    boxes.push({ ...item, ...candidates[slot], ax, y0, w, h, label, extra, slot });
  }
  g.restore();
  return boxes;
}
function drawTags(g, tags) {
  const now = G.time;
  g.save(); g.font = TAG_FONT; g.textAlign = 'center';
  // 引线也避开沿途其他人的半透明标签。
  g.save();
  for (const b of tags) {
    g.beginPath(); g.rect(0, 0, R.w, R.h);
    g.rect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
    g.clip('evenodd');
  }
  for (const b of tags) {
    if (Math.hypot(b.x - b.ax, b.y - b.y0) <= 6) continue;
    g.strokeStyle = '#18242e88'; g.lineWidth = 1; g.globalAlpha = b.alpha;
    const ay = b.y0 + b.h / 2 + 3;
    const x = clamp(b.ax, b.x - b.w / 2, b.x + b.w / 2);
    const y = clamp(ay, b.y - b.h / 2, b.y + b.h / 2);
    if (x === b.ax && y === ay) continue;
    g.beginPath(); g.moveTo(x, y); g.lineTo(b.ax, ay); g.stroke();
  }
  g.restore();
  for (let i = tags.length - 1; i >= 0; i--) {
    const { p, x: sx, y, w, h, label, foe, alpha, tier, extra, suffix } = tags[i];
    const top = y - h / 2 + extra + 10;
    g.globalAlpha = alpha;
    g.fillStyle = 'rgba(20,14,10,0.55)';
    g.fillRect(sx - w / 2, top - 10, w, 13);
    g.fillStyle = tier === 3 ? TEAMS[p.team].light : suffix ? '#fff0b2' : '#fff';
    g.fillText(label, sx, top);
    if (foe) continue;
    if (p.blindUntil > now || p.reloadUntil > now) {
      const blind = p.blindUntil > now;
      const k = blind ? (p.blindUntil - now) / (p.blindDur || 0.4) :
        1 - (p.reloadUntil - now) / WEAPONS[p.weapon].reload;
      g.fillStyle = blind ? '#fff' : '#ffd677'; g.fillRect(sx - 14, top + 9, 28 * clamp(k, 0, 1), 2);
    }
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(sx - 14, top + 3, 28, 4);
    g.fillStyle = p.hp > 50 ? '#7ee081' : p.hp > 25 ? '#ffd166' : '#ff5a4a';
    g.fillRect(sx - 14, top + 3, 28 * p.hp / 100, 4);
    if (p.armor > 0) { g.fillStyle = '#9fd3ff'; g.fillRect(sx - 14, top + 7, 28 * p.armor / 50, 2); }
    if (p.planting || p.defusing) {
      const k = p.planting ? p.plantProg / RULES.plantTime : G.spike.defProg / RULES.defuseTime;
      g.strokeStyle = p.planting ? '#ff9d2e' : '#7ee081'; g.lineWidth = 3;
      g.beginPath(); g.arc(sx, top - 19, 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.stroke();
    }
  }
  g.restore();
}

function drawTeamLayer(g, view, shown, occupied) {
  if (G.phase !== 'live') return { ghosts: [], marks: [] };
  const marks = [], links = [], rings = [], ghosts = [];
  const z = R.cam.z;
  if (view >= 0) for (const c of contactsOf(view, 14)) {
    if (shown[c.id]) continue;
    const [x, y] = toScreen(c.x, c.y);
    ghosts.push({ c, e: byId(c.id), age: G.time - c.t });
    // 不改写 AI 的快照，在两次团队思考之间也平滑扩散。
    const info = { ...c };
    ageContact(info);
    if (info.conf > 0 && info.radius > 0.2)
      rings.push({ x, y, rx: info.radius * TW * z / Math.SQRT2, conf: info.conf, low: info.hpEst != null && info.hpEst <= 45 });
  }
  function place(label, x, y, color, alpha) {
    const w = label.length * 6 + 5, h = 9;
    for (const offset of [0, -21, 21]) {
      const cy = y + offset;
      if (x < w || x > R.w - w || cy < h || cy > R.h - h) continue;
      if (occupied.some(o => Math.abs(o.x - x) < o.w + w + 3 && Math.abs(o.y - cy) < o.h + h + 3)) continue;
      occupied.push({ x, y: cy, w, h });
      marks.push({ label, x, y: cy, color, alpha, w });
      return true;
    }
    return false;
  }
  const seen = new Set();
  const calls = G.comms.filter(c => c.said && c.bubble && CALL_LABEL[c.kind] &&
    (view < 0 || c.team === view) && G.time - c.t < 1.6);
  // 指挥命令直接来自已入频道的语音，不从战术状态推测。
  for (const team of view < 0 ? [0, 1] : [view]) {
    const v = G.voice[team].findLast(l => l.r === G.round && l.kind === 'order' && l.igl && !l.dead);
    if (!v || v.by !== byId(G.igl[team]).name || G.t - v.t >= 1.6) continue;
    const kind = /拖住|拖时间|别对|先别进/.test(v.text) ? 'stall' : /换边|从.+进/.test(v.text) ? 'side' :
      /转[AB]|静步转/.test(v.text) ? 'turn' : /架/.test(v.text) ? 'hold' : null;
    if (kind) calls.push({ team, kind, t: G.time - (G.t - v.t), text: v.text, said: true, bubble: true });
  }
  const priority = c => ['stall','hold','turn','side'].includes(c.kind) ? 2 : c.kind === 'utilOut' ? 0 : 1;
  for (const c of calls.sort((a,b) => priority(b) - priority(a) || b.t - a.t)) {
    if (marks.length >= 3) break;
    const age = G.time - c.t;
    const stack = c.kind === 'gamble' && c.from == null;
    const pair = !stack && ['askFlash', 'contact', 'gamble'].includes(c.kind);
    const life = pair ? 1.4 : 1.6;
    if (age >= life) continue;
    const a = byId(c.from ?? G.igl[c.team]), b = byId(c.to);
    const valid = p => p?.alive && p.team === c.team && shown[p.id];
    if (!valid(a) || ((stack || pair) && !valid(b))) continue;
    const key = c.team + ':' + c.kind + ':' + (stack ? c.to : c.from);
    if (seen.has(key)) continue;
    const origin = stack ? b : a;
    const [x, y] = toScreen(origin.x, origin.y);
    const [ex, ey] = pair ? toScreen(b.x, b.y) : [x, y];
    const color = TEAMS[c.team].light, alpha = Math.min(1, (life - age) / 0.42);
    const label = c.kind === 'gamble' && c.text.startsWith('重防') ? '重防' : c.kind === 'utilOut' ? (c.text.includes('烟') ? '烟已交' : '火已交') : CALL_LABEL[c.kind];
    if (!place(label, (x + ex) / 2, pair ? Math.min(y, ey) - 25 * z - 39 : y - 25 * z - 38, color, alpha)) continue;
    seen.add(key);
    if (pair) links.push({ x, y, ex, ey, color, alpha });
  }
  // 低优先级地面层，随后再画墙体、人物和弹道。
  g.save();
  g.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
  g.lineWidth = 1; g.setLineDash([4, 6]);
  for (const r of rings) {
    g.strokeStyle = TEAMS[1 - view].light; g.globalAlpha = 0.42 * r.conf;
    g.beginPath(); g.ellipse(r.x, r.y, r.rx, r.rx * TH / TW, 0, 0, 2 * Math.PI); g.stroke();
  }
  for (const l of links) {
    g.strokeStyle = l.color; g.globalAlpha = 0.68 * l.alpha;
    g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(l.ex, l.ey); g.stroke();
  }
  g.restore();
  return { ghosts, marks };
}

// 屏幕空间短标放在墙体、人物与弹道之后，沿用地面层计算的避让结果。
function drawTeamMarks(g, marks) {
  if (!marks.length) return;
  g.save();
  g.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
  g.setLineDash([]); g.textAlign = 'center'; g.font = '600 10px system-ui';
  for (const m of marks) {
    g.globalAlpha = 0.9 * m.alpha; g.fillStyle = '#0a222b';
    g.beginPath(); g.roundRect(m.x - m.w, m.y - 8, 2 * m.w, 16, 4); g.fill();
    g.fillStyle = m.color; g.fillText(m.label, m.x, m.y + 3);
  }
  g.restore();
}

// 留出底部操作提示和右侧导播状态的位置。
function drawCoverLegend(g) {
  const narrow = R.w < 580;
  const hint = document.getElementById('hint');
  const bottom = Math.max(32, (hint?.offsetHeight || 0) + 16);
  g.save(); g.translate(10, R.h - bottom - (narrow ? 78 : 26));
  g.font = '600 12px system-ui, sans-serif'; g.textAlign = 'left';
  let x = 0, y = 0;
  for (const [mat, text] of [['wallEdge', '墙  挡人挡枪'], ['crate', '箱  挡人挡枪'], ['low', '矮墙  能看能打，只护身']]) {
    const w = Math.ceil(g.measureText(text).width) + 36;
    g.fillStyle = 'rgba(9,32,37,0.9)';
    g.beginPath(); g.roundRect(x, y, w, 24, 4); g.fill();
    g.fillStyle = MAT[mat].top; g.fillRect(x + 7, y + 6, 13, 12);
    if (mat === 'low') {
      g.fillStyle = '#8e8577';
      for (const dx of [9, 15]) g.fillRect(x + dx, y + 6, 3, 12);
    }
    g.fillStyle = '#fff'; g.fillText(text, x + 26, y + 16);
    if (narrow) y += 26; else x += w + 3;
  }
  g.restore();
}
function renderFrame() {
  if (R.tagRound !== G.round || R.tagMap !== MAP_ID || R.tagSeed !== G.seed || G.time < R.tagTime) resetTags();
  R.tagTime = G.time;
  const g = R.ctx, now = G.time;
  const rdt = R.frameDelta ?? DT;
  // 平滑转动：保持屏幕中心看的那个地面点不动
  if (Math.abs(R.yawT - VIEW.yaw) > 1e-4) {
    const w = unIso(R.cam.x, R.cam.y);
    setYaw(Math.abs(R.yawT - VIEW.yaw) < 0.002 ? R.yawT : VIEW.yaw + (R.yawT - VIEW.yaw) * Math.min(1, rdt * 9));
    const [ix, iy] = iso(w.x, w.y); R.cam.x = ix; R.cam.y = iy;
    const keepFit = R.atFit; fitCam(keepFit);
    R.zonePaths = null;
  }
  if (R.diagYaw !== VIEW.yaw) { R.diag = buildDiagonals(); R.diagYaw = VIEW.yaw; }
  const V = R.view;
  const shown = G.players.map(p => p.alive && (V < 0 || teamSees(V, p)));
  if (R.dir.on && R.follow < 0) directorTick(rdt);
  if (R.follow >= 0) {
    const p = G.players[R.follow];
    if (p && p.alive && (V < 0 || shown[p.id])) { const [ix, iy] = iso(p.x, p.y); R.cam.x += (ix - R.cam.x) * 0.12; R.cam.y += (iy - 30 - R.cam.y) * 0.12; }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  const bg = g.createLinearGradient(0, 0, 0, R.cv.height);
  bg.addColorStop(0, '#12454e'); bg.addColorStop(1, '#0b2e35');
  g.fillStyle = bg; g.fillRect(0, 0, R.cv.width, R.cv.height);
  const z = R.cam.z, d = R.dpr;
  g.setTransform(d * z, 0, 0, d * z, d * (R.w / 2 - R.cam.x * z), d * (R.h / 2 - R.cam.y * z));
  // 地面
  const F = R.floor;
  g.imageSmoothingEnabled = true;
  {
    const [ox, oy] = iso(0, 0), [ax, ay] = iso(1, 0), [bx, by] = iso(0, 1);
    g.save(); g.transform((ax - ox) / F.S, (ay - oy) / F.S, (bx - ox) / F.S, (by - oy) / F.S, ox, oy);
    g.drawImage(F.c, 0, 0); g.restore();
  }
  // 情报热度：该队估计敌人在哪
  if (V >= 0 && G.heat && G.phase !== 'buy') {
    if (!R.zonePaths) buildZonePaths();
    const H = G.heat[V], ec = TEAMS[1 - V].color;
    for (let i = 0; i < ZONES.length; i++) {
      const a = Math.min(0.5, H[i] * 0.2);
      if (a < 0.03) continue;
      g.globalAlpha = a; g.fillStyle = ec; g.fill(R.zonePaths[i]);
    }
    g.globalAlpha = 1;
  }
  const tags = layoutTags(g, V, shown);
  const occupied = tags.map(({ x, y, w, h }) => ({ x, y, w: w / 2, h: h / 2 }));
  const claims = new Map();
  if (V >= 0 && R.labels && R.cam.z > 0.45 && G.phase === 'live') {
    for (const [i, cl] of G.call[V]?.view || []) {
      if (!claimFresh(cl) || !ZONES[i]) continue;
      const r = ZONES[i].r;
      const [x, y] = toScreen((r[0] + r[2])/2, (r[1] + r[3])/2);
      const box = { x, y: y + 16, w: 21, h: 8 };
      const overlap = occupied.some(b => Math.abs(b.x - x) < b.w + box.w && Math.abs(b.y - box.y) < b.h + box.h);
      claims.set(i, { cl, overlap });
      occupied.push(box);
    }
  }
  const { ghosts, marks } = drawTeamLayer(g, V, shown, occupied);
  // 尸体、燃烧、绊线、包、视野锥（地面层）
  for (const c of G.corpses) {
    if (V >= 0 && c.team !== V && !c.known?.[V]) continue;
    const [x, y] = iso(c.x, c.y);
    g.fillStyle = '#15252bb0'; g.beginPath(); g.ellipse(x, y, 7, 4, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = TEAMS[c.team].light; g.globalAlpha = 0.9; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x - 4, y - 2); g.lineTo(x + 4, y + 2); g.moveTo(x + 4, y - 2); g.lineTo(x - 4, y + 2); g.stroke();
    g.globalAlpha = 1;
  }
  // 地上掉落的枪：小枪形标记，颜色按枪种，长枪画得长一点
  const GUNC = { rifle: '#f0c674', sniper: '#8fd0ff', smg: '#c9a0ff', pistol: '#c8c8c8' };
  for (const d of G.drops) {
    if (V >= 0 && !d.known?.[V]) continue;
    const W = WEAPONS[d.w], [x, y] = iso(d.x + 0.45, d.y + 0.45), L = W.type === 'sniper' ? 16 : W.type === 'rifle' ? 13 : W.type === 'smg' ? 10 : 4;
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 4.2; g.beginPath(); g.moveTo(x - L / 2, y + 1); g.lineTo(x + L / 2, y - 1); g.stroke();
    g.strokeStyle = GUNC[W.type]; g.lineWidth = 2.4; g.beginPath(); g.moveTo(x - L / 2, y + 1); g.lineTo(x + L / 2, y - 1); g.moveTo(x - L / 2 + 1, y + 1); g.lineTo(x - L / 2 + 1, y + 3.5); g.stroke();
    if (W.type !== 'pistol') {
      g.lineWidth = 1.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1, y + 3);
      if (W.type === 'sniper') { g.moveTo(x - 2, y - 2); g.lineTo(x + 2, y - 2.5); }
      g.stroke();
    }
    g.lineCap = 'butt';
  }
  if (R.cones && G.phase !== 'buy') {
    for (const p of G.players) {
      if (!shown[p.id]) continue;
      const N = 22, rng2 = 20, half = FOV_HALF;
      g.beginPath();
      let [sx, sy] = iso(p.x, p.y); g.moveTo(sx, sy);
      for (let i = 0; i <= N; i++) {
        const a = p.aim - half + (2 * half * i) / N;
        const r = now < p.blindUntil ? 1.2 : rayDist(p.x, p.y, a, rng2);
        const [qx, qy] = iso(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
        g.lineTo(qx, qy);
      }
      g.closePath();
      const gr = g.createRadialGradient(sx, sy, 2, sx, sy, 260);
      gr.addColorStop(0, TEAMS[p.team].color + '40'); gr.addColorStop(1, TEAMS[p.team].color + '00');
      g.fillStyle = gr; g.fill();
    }
  }
  for (const m of G.mollies) {
    if (V >= 0 && !m.known?.[V]) continue;
    const [x, y] = iso(m.x, m.y);
    const k = clamp((m.t1 - now) / 1, 0, 1);
    const rx = m.r * TW / 2 * 1.414, ry = m.r * TH / 2 * 1.414;
    const gr = g.createRadialGradient(x, y, 2, x, y, rx);
    gr.addColorStop(0, `rgba(255,190,60,${0.75 * k})`); gr.addColorStop(0.7, `rgba(240,90,30,${0.55 * k})`); gr.addColorStop(1, 'rgba(200,50,20,0)');
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4 + now * 0.24, r = 0.25 + hash2(i, m.x) * 0.64;
      const heat = (1 + Math.sin(now * 10 + i * 4)) / 2;
      const fx = x + Math.cos(a) * rx * r, fy = y + Math.sin(a) * ry * r;
      g.fillStyle = `rgba(255,${120 + heat * 100 | 0},40,${0.8 * k})`;
      g.beginPath(); g.ellipse(fx, fy - 3, 1.6, 4 + heat * 4, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,191,97,' + k * 0.72 + ')'; g.lineWidth = 1.3;
      g.beginPath(); g.ellipse(x, y, rx + heat, ry + heat, 0, a, a + 0.48); g.stroke();
    }
  }
  for (const w of G.wires) {
    if (!w.on || (V >= 0 && w.team !== V && !w.known?.[V])) continue;
    const [ax, ay] = iso(w.a.x, w.a.y, 0.25), [bx, by] = iso(w.b.x, w.b.y, 0.25);
    g.strokeStyle = TEAMS[w.team].light; g.lineWidth = 1.2; g.setLineDash([3, 2]);
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
    g.fillStyle = TEAMS[w.team].color;
    g.fillRect(ax - 1.5, ay - 3, 3, 4); g.fillRect(bx - 1.5, by - 3, 3, 4);
  }
  const sp = G.spike;
  if (sp.state === 'planted' || (sp.state === 'dropped' && (V < 0 || V === G.atk || sp.known?.[V])) || sp.state === 'defused') {
    const [x, y] = iso(sp.x, sp.y);
    if (sp.state === 'planted') {
      const left = RULES.spikeTime - (now - sp.plantT);
      const blink = Math.sin(now * (left < 10 ? 18 : 7)) > 0;
      // v11.4 爆炸范围：地面上的虚线圈，越接近爆炸越红，最后 10 秒闪烁
      const BR = RULES.blastR, k = clamp(1 - left / RULES.spikeTime, 0, 1);
      const pulse = left < 10 ? 0.5 + 0.5 * Math.sin(now * (left < 5 ? 16 : 8)) : 0;
      g.beginPath(); g.ellipse(x, y, BR * TW / 2 * 1.414, BR * TH / 2 * 1.414, 0, 0, Math.PI * 2);
      g.fillStyle = `rgba(255,60,30,${0.03 + 0.07 * k + 0.07 * pulse})`; g.fill();
      g.setLineDash([7, 6]); g.lineDashOffset = -now * 12;
      g.strokeStyle = `rgba(255,70,40,${0.3 + 0.35 * k + 0.3 * pulse})`; g.lineWidth = 1.6 + pulse; g.stroke();
      g.setLineDash([]); g.lineDashOffset = 0;
      g.strokeStyle = 'rgba(230,50,30,0.5)'; g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(x, y, 3 * TW / 2 * (1 + (now * 1.5 % 1)) * 0.5, 3 * TH / 2 * (1 + (now * 1.5 % 1)) * 0.5, 0, 0, Math.PI * 2); g.stroke();
      g.fillStyle = blink ? '#ff3b1f' : '#8a1a0c';
      g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x + 5, y - 2); g.lineTo(x, y + 3); g.lineTo(x - 5, y - 2); g.closePath(); g.fill();
    } else {
      g.fillStyle = sp.state === 'defused' ? '#5bbf6a' : '#ff9d2e';
      g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 4, y - 1); g.lineTo(x, y + 3); g.lineTo(x - 4, y - 1); g.closePath(); g.fill();
    }
  }
  // 墙体与人物按对角线交替绘制
  const N = R.diag.length, dmin = R.diag.dmin;
  const buckets = Array.from({ length: N }, () => []);
  for (const p of G.players) if (shown[p.id]) buckets[clamp(Math.floor(depthOf(Math.floor(p.x) + 0.5, Math.floor(p.y) + 0.5)) - dmin, 0, N - 1)].push(p);
  for (let dd = 0; dd < N; dd++) {
    const o = R.diag[dd];
    for (const m of ['wall', 'wallEdge', 'low', 'crate']) {
      const M = MAT[m];
      if (o[m + ':s']) { g.fillStyle = M.s; g.fill(o[m + ':s']); }
      if (o[m + ':e']) { g.fillStyle = M.e; g.fill(o[m + ':e']); }
      if (o[m + ':top']) { g.fillStyle = M.top; g.fill(o[m + ':top']); }
      if (m === 'low' && o['low:mark']) {
        g.fillStyle = '#8e8577'; g.fill(o['low:mark']);
        g.strokeStyle = '#fff4d9'; g.lineWidth = 0.9; g.stroke(o['low:top']);
      }
    }
    const b = buckets[dd];
    if (b.length) { b.sort((p, q) => depthOf(p.x, p.y) - depthOf(q.x, q.y)); for (const p of b) drawPlayer(g, p, now); }
  }
  // 被遮挡的人物：半透明轮廓
  g.globalAlpha = 0.28;
  for (const p of G.players) {
    if (!shown[p.id]) continue;
    const [x, y] = iso(p.x, p.y);
    g.strokeStyle = TEAMS[p.team].color; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect(x - 4.5, y - 15, 9, 14, 4); g.stroke();
    g.beginPath(); g.arc(x, y - 18.5, 3.8, 0, Math.PI * 2); g.stroke();
  }
  g.globalAlpha = 1;
  // 虚影：该队记得/猜测的敌人位置
  // 虚影与推断圈共用已经传达给本队的快照。
  if (V >= 0 && G.phase === 'live') {
    for (const { c, e, age } of ghosts) {
      const [x, y] = iso(c.x, c.y);
      g.globalAlpha = 0.85 * (1 - age / 14);
      g.strokeStyle = TEAMS[e.team].light; g.lineWidth = 1.3; g.setLineDash([2.5, 2]);
      g.beginPath(); g.roundRect(x - 4.5, y - 15, 9, 14, 4); g.stroke();
      g.beginPath(); g.arc(x, y - 18.5, 3.8, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.beginPath(); g.ellipse(x, y, 7, 3.5, 0, 0, Math.PI * 2); g.stroke();

    }
    g.globalAlpha = 1;
  }
  // 投掷物
  for (const pr of G.projs) {
    const k = clamp((now - pr.t0) / (pr.t1 - pr.t0), 0, 1);
    // 反弹燃烧弹按真实折线飞：先到撞墙点，再折向落点。
    let px = lerp(pr.x0, pr.x, k), py = lerp(pr.y0, pr.y, k);
    if (pr.via) {
      const d1 = Math.hypot(pr.via.x - pr.x0, pr.via.y - pr.y0), d2 = Math.hypot(pr.x - pr.via.x, pr.y - pr.via.y);
      const s = d1 + d2 > 0 ? d1 / (d1 + d2) : 0;
      if (k <= s && s > 0) { px = lerp(pr.x0, pr.via.x, k / s); py = lerp(pr.y0, pr.via.y, k / s); }
      else if (s < 1) { px = lerp(pr.via.x, pr.x, (k - s) / (1 - s)); py = lerp(pr.via.y, pr.y, (k - s) / (1 - s)); }
    }
    const owner = byId(pr.owner);
    const handVis = V >= 0 && owner?.alive && D2(px, py, owner.x, owner.y) < 1.2 &&
      alive(V).some(p => p.spot[pr.owner]?.vis);
    if (V >= 0 && pr.team !== V && !teamLos(V, px, py) && !handVis) continue;
    const pz = 0.8 + 4 * k * (1 - k) * 1.6;
    const [x, y] = iso(px, py, pz);
    g.fillStyle = pr.type === 'smoke' ? '#e8eef5' : pr.type === 'flash' ? '#fffbe0' : pr.type === 'molly' ? '#ff7a2e' : '#ffd84a';
    g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill();
  }
  // 曳光
  for (const f of G.fx) {
    const age = now - f.t;
    if (f.k === 'lowhit' && age < 0.35) {
      if (V >= 0 && !f.vis[V]) continue;
      const [x, y] = iso(f.x, f.y, 0.32), u = age / 0.35;
      g.save(); g.globalAlpha = 1 - u; g.lineWidth = 1.8; g.strokeStyle = '#f3f1eb';
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3, dx = Math.cos(a), dy = Math.sin(a);
        const sx = x + dx * 13 * u, sy = y + dy * 10 * u - 26 * u * (1 - u);
        g.moveTo(sx, sy); g.lineTo(sx + 5 * dx, sy + 4 * dy);
      }
      g.stroke(); g.restore();
    } else if (f.k === 'tracer') {
      const [life, width, tint, flare] = TRACERS[f.type];
      if (age > life) continue;
      const hidden = V >= 0 && f.team !== V && f.id != null && !shown[f.id];
      if (hidden && !teamLos(V, f.x2, f.y2) && !alive(V).some(p => D2(p.x, p.y, f.x2, f.y2) < 2.5)) continue;
      const k = hidden ? Math.min(1, 1.5 / D2(f.x1, f.y1, f.x2, f.y2)) : 1;
      const [ax, ay] = iso(lerp(f.x2, f.x1, k), lerp(f.y2, f.y1, k), 0.55), [bx, by] = iso(f.x2, f.y2, f.hit ? 0.55 : 0.6);
      g.strokeStyle = 'rgba(' + tint + ',' + (1 - age / life) + ')';
      g.lineWidth = width;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      if (!hidden && age < 0.075) {
        const a = Math.atan2(by - ay, bx - ax);
        g.save(); g.translate(ax, ay); g.rotate(a);
        g.fillStyle = '#ffcc63b0'; g.beginPath(); g.ellipse(4 * flare, 0, flare * 1.6, flare * 0.75, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fffbe6'; g.fillRect(3 * flare, -0.9, flare * 2, 1.8); g.restore();
      }
    } else if (f.k === 'impact' && age < 0.23) {
      if (V >= 0 && !f.vis?.[V]) continue;
      const [x, y] = iso(f.x, f.y, f.head ? 1 : 0.56);
      g.save(); g.globalAlpha = 1 - age / 0.23;
      g.strokeStyle = f.head ? '#ff5239' : f.armor ? '#8de7ff' : '#ffcf99';
      g.lineWidth = f.head ? 2.4 : 1.6;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4, r = age * 26 + 3;
        g.beginPath(); g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        g.lineTo(x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4)); g.stroke();
      }
      g.restore();
    } else if (f.k === 'call' && age < 0.45 && (V < 0 || V === f.team)) {
      const [x, y] = iso(f.x, f.y);
      g.strokeStyle = TEAMS[f.team].light; g.lineWidth = 1;
      g.beginPath(); g.ellipse(x, y, 7 + age * 22, 4 + age * 11, 0, 0, Math.PI * 2); g.stroke();
    } else if (f.k === 'flash' && age < 0.5) {
      if (V >= 0 && !f.vis?.[V]) continue;
      if (V >= 0 && f.vis[V] === 1) {
        const [x, y] = iso(Math.floor(f.x / 3) * 3 + 1.5, Math.floor(f.y / 3) * 3 + 1.5);
        g.save(); g.setLineDash([4, 5]); g.lineWidth = 1;
        g.strokeStyle = 'rgba(255,255,220,' + 0.3 * (1 - age / 0.5) + ')';
        g.beginPath(); g.ellipse(x, y, 3 * TW * 0.707, 3 * TH * 0.707, 0, 0, Math.PI * 2); g.stroke();
        g.restore();
        continue;
      }
      const [x, y] = iso(f.x, f.y, 1.6);
      g.fillStyle = `rgba(255,255,245,${0.9 * (1 - age / 0.5)})`;
      g.beginPath(); g.arc(x, y, 6 + age * 90, 0, Math.PI * 2); g.fill();
    } else if (f.k === 'sound' && age < 0.9) {
      // 声波：半径 = 能被听到的范围；情报视角只显示本队发出的和本队听到的
      const foe = V >= 0 && f.team !== V;
      if (foe && !f.heard) continue;
      const at = foe && !shown[f.id] ? (f.ex != null ? P(f.ex, f.ey) : null) : f;
      if (!at) continue;
      const [x, y] = iso(at.x, at.y);
      const tap = f.kind === 'heard' && f.r === 32;
      const fake = tap && (V < 0 || V === f.team) && byId(f.id).baitEnd > now;
      // 声波保留发声时的半径，避免借声结束后旧波纹变成普通脚步。
      const masked = f.kind === 'heard' && f.r === RULES.stepRadius * 0.8;
      const r = f.r * (0.25 + 0.75 * age / 0.9);
      const col = f.kind === 'shot' ? '255,224,130' : f.kind === 'heard' && f.r > 20 ? '255,150,70' : (f.team === 0 ? '143,186,242' : '244,162,143');
      g.strokeStyle = `rgba(${col},${(f.kind === 'shot' ? 0.5 : 0.32) * (1 - age / 0.9)})`; g.lineWidth = 1.2;
      if (tap) g.strokeStyle = 'rgba(' + (fake ? '211,155,255' : '103,251,193') + ',' + 0.58 * (1 - age / 0.9) + ')';
      if (masked) { g.setLineDash([2, 6]); g.globalAlpha = 0.58; }
      if (fake) g.setLineDash([5, 6]);
      g.beginPath(); g.ellipse(x, y, r * TW / 2 * 1.414, r * TH / 2 * 1.414, 0, 0, Math.PI * 2); g.stroke();
      if (fake || masked) { g.setLineDash([]); g.globalAlpha = 1; }
    } else if (f.k === 'pulse' && age < 1) {
      if (V >= 0 && f.team !== V && !f.vis?.[V]) continue;
      const [x, y] = iso(f.x, f.y);
      const r = age * UTIL.recon.r;
      g.strokeStyle = `rgba(255,224,90,${0.8 * (1 - age)})`; g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(x, y, r * TW / 2 * 1.414, r * TH / 2 * 1.414, 0, 0, Math.PI * 2); g.stroke();
    } else if (f.k === 'death' && age < 0.6) {
      if (V >= 0 && !f.vis?.[V]) continue;
      const [x, y] = iso(f.x, f.y, 0.6);
      g.strokeStyle = `rgba(255,80,60,${1 - age / 0.6})`; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 4 + age * 30, 0, Math.PI * 2); g.stroke();
    } else if (f.k === 'boom' && age < 2.4) {
      // v11.4 爆炸：火球在 0.45 秒内铺满整个爆炸范围，再慢慢褪去；外缘一圈冲击波
      const [x, y] = iso(f.x, f.y, 0);
      const BR = RULES.blastR * TW / 2 * 1.414, e = 1 - Math.pow(1 - clamp(age / 0.45, 0, 1), 3), fade = clamp(1 - (age - 0.45) / 1.95, 0, 1);
      g.save(); g.translate(x, y); g.scale(1, TH / TW);
      const rr = Math.max(4, BR * e);
      const gr = g.createRadialGradient(0, 0, 2, 0, 0, rr);
      gr.addColorStop(0, `rgba(255,245,210,${0.95 * fade})`); gr.addColorStop(0.45, `rgba(255,140,50,${0.75 * fade})`); gr.addColorStop(0.85, `rgba(220,50,20,${0.5 * fade})`); gr.addColorStop(1, 'rgba(160,20,10,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rr, 0, Math.PI * 2); g.fill();
      const sw = BR * (0.6 + age * 0.9);
      g.strokeStyle = `rgba(255,220,160,${0.7 * clamp(1 - age / 1.2, 0, 1)})`; g.lineWidth = 4 * TW / TH;
      g.beginPath(); g.arc(0, 0, sw, 0, Math.PI * 2); g.stroke();
      g.restore();
      // 火柱
      const [hx, hy] = iso(f.x, f.y, 0.5);
      const col = g.createRadialGradient(hx, hy - 20 * e, 2, hx, hy - 20 * e, 40 + 60 * e);
      col.addColorStop(0, `rgba(255,250,230,${fade})`); col.addColorStop(1, 'rgba(255,120,40,0)');
      g.fillStyle = col; g.beginPath(); g.arc(hx, hy - 20 * e, 40 + 60 * e, 0, Math.PI * 2); g.fill();
    }
  }
  if (G.fx.length > 400) G.fx = G.fx.filter(f => now - f.t < 2.5);
  // 烟雾
  for (const s of G.smokes) {
    if (V >= 0 && !s.known?.[V]) continue;
    const grow = clamp((now - s.t0) / 0.6, 0, 1), fade = clamp((s.t1 + 1.2 - now) / 1.2, 0, 1);
    const remaining = s.t1 - now;
    const a = 0.86 * Math.min(grow, fade) * (0.38 + 0.62 * clamp(remaining / 2, 0, 1));
    if (remaining > 0 && remaining < 3) {
      const [cx, cy] = iso(s.x, s.y);
      g.strokeStyle = '#fff2bd'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(cx, cy, s.r * TW * 0.71, s.r * TH * 0.71, 0, -Math.PI / 2, Math.PI * (remaining * 2 / 3 - 0.5)); g.stroke();
    }
    const col = SMOKE_COL[s.team];
    const rr2 = s.r * (0.6 + 0.4 * grow);
    for (const [ox, oy, oz, k] of [[0, 0, 0.5, 1], [0.35, -0.3, 1.1, 0.8], [-0.4, 0.3, 0.9, 0.8], [0, 0, 1.7, 0.6]]) {
      const [x, y] = iso(s.x + ox * rr2, s.y + oy * rr2, oz + Math.sin(now * 1.6 + ox * 6) * 0.12);
      const rad = rr2 * TW / 2 * 1.1 * k;
      const gr = g.createRadialGradient(x - rad * 0.3, y - rad * 0.3, rad * 0.1, x, y, rad);
      gr.addColorStop(0, col + a + ')'); gr.addColorStop(0.8, col + a * 0.85 + ')'); gr.addColorStop(1, col + '0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
  }
  // ---- 屏幕空间标签 ----
  g.setTransform(d, 0, 0, d, 0, 0);
  // 跟随的选手：画出此刻能看到他的敌方枪线
  { const F = R.follow >= 0 ? G.players[R.follow] : null;
    R.expoN = -1; R.halfN = 0;
    if (F && F.alive && (V < 0 || shown[F.id]) && G.phase === 'live') {
      const foes = G.players.filter(e => e.alive && e.team !== F.team && (V < 0 || shown[e.id]) && los(e, F));
      R.expoN = foes.length;
      const [fx, fy] = toScreen(F.x, F.y, 0.6);
      g.setLineDash([4, 3]); g.lineWidth = 1.4;
      for (const e of foes) {
        const [ex, ey] = toScreen(e.x, e.y, 0.6);
        g.strokeStyle = TEAMS[e.team].color; g.globalAlpha = 0.75;
        g.beginPath(); g.moveTo(ex, ey); g.lineTo(fx, fy); g.stroke();
        const low = coverPoint(e, F);
        if (low) {
          R.halfN++;
          g.save(); g.lineDashOffset = 3; g.setLineDash([3, 4]);
          g.strokeStyle = '#fff4d9'; g.stroke();
          const [x, y] = toScreen(low.x, low.y, 0.32);
          g.setLineDash([]); g.lineWidth = 3;
          g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x + 5, y); g.stroke(); g.restore();
        }
      }
      g.setLineDash([]); g.globalAlpha = 1;
    } }
  if (R.expoN >= 0) {
    const F = G.players[R.follow], [sx, sy] = toScreen(F.x, F.y, 1.4);
    g.font = '700 12px system-ui, sans-serif'; g.textAlign = 'center';
    const txt = `暴露枪线 ${R.expoN}（半掩 ${R.halfN}）`, w = g.measureText(txt).width + 10;
    g.fillStyle = R.expoN >= 2 ? 'rgba(170,40,25,0.88)' : 'rgba(20,40,45,0.78)';
    g.beginPath(); g.roundRect(sx - w / 2, sy - 50, w, 17, 4); g.fill();
    g.fillStyle = '#fff'; g.fillText(txt, sx, sy - 37.5);
  }
  if (R.labels && R.cam.z > 0.45) {
    g.font = '600 11px "Barlow Condensed", system-ui, sans-serif';
    g.textAlign = 'center';
    ZONES.forEach((zn, i) => {
      const [sx, sy] = toScreen((zn.r[0] + zn.r[2]) / 2, (zn.r[1] + zn.r[3]) / 2);
      g.fillStyle = 'rgba(90,50,25,0.55)';
      g.fillText(zn.n, sx, sy + 4);
      if (claims.has(i)) {
        const { cl, overlap } = claims.get(i);
        const txt = !cl.n ? '0' : (cl.exact ? '=' : '≥') + cl.n;
        g.globalAlpha = overlap ? 0.35 : Math.max(0.35, 1 - (G.time - cl.t) / 6);
        g.fillStyle = cl.n ? 'rgba(150,25,15,0.9)' : 'rgba(30,90,60,0.85)';
        g.fillText('报 ' + txt, sx, sy + 20);
        g.globalAlpha = 1;
      }
    });
  }
  drawTeamMarks(g, marks);
  drawTags(g, tags);
  drawCoverLegend(g);
  // 导播状态
  if (R.dir.on && R.follow < 0 && G.phase === 'live') {
    const slow = R.dir.slowK < 1;
    const txt = (slow ? '慢动作 · ' : '导播 · ') + (R.dir.label || '');
    g.font = '600 12px "Barlow Condensed", system-ui, sans-serif';
    const tw = g.measureText(txt).width + 14;
    g.fillStyle = slow ? 'rgba(200,60,40,0.85)' : 'rgba(20,14,10,0.55)';
    g.beginPath(); g.roundRect(R.w - tw - 10, R.h - 54, tw, 20, 4); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(txt, R.w - tw - 3, R.h - 40);
  }
}
