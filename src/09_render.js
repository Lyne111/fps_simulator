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
  cv: null, ctx: null, dpr: 1, w: 0, h: 0,
  cam: { x: 80, y: 470, z: 0.6 }, fit: null, follow: -1,
  cones: true, labels: true, spots: false, mouse: null, floor: null, diag: null, drag: null, view: -1, zonePaths: null,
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
    const R = plantRects(k), one = R.length === 1, r = R[0], inR = (x, y) => R.some(q => x >= q[0] && x < q[2] && y >= q[1] && y < q[3]);
    let m = P((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
    g.setLineDash([0.4, 0.27]); g.strokeStyle = 'rgba(176,70,30,0.75)'; g.lineWidth = 0.1;
    if (one) g.strokeRect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
    else { // 不规则的下包区：沿着边描，字母写在最靠中间的那一格
      const L = []; g.beginPath();
      for (const q of R) for (let y = q[1]; y < q[3]; y++) for (let x = q[0]; x < q[2]; x++) {
        L.push(P(x + 0.5, y + 0.5));
        if (!inR(x, y - 1)) { g.moveTo(x, y); g.lineTo(x + 1, y); } if (!inR(x, y + 1)) { g.moveTo(x, y + 1); g.lineTo(x + 1, y + 1); }
        if (!inR(x - 1, y)) { g.moveTo(x, y); g.lineTo(x, y + 1); } if (!inR(x + 1, y)) { g.moveTo(x + 1, y); g.lineTo(x + 1, y + 1); }
      }
      g.stroke();
      if (L.length) { const c = P(L.reduce((s, q) => s + q.x, 0) / L.length, L.reduce((s, q) => s + q.y, 0) / L.length); m = L.reduce((a, b) => D(a, c) <= D(b, c) ? a : b); }
    }
    g.setLineDash([]);
    g.save();
    g.translate(m.x, m.y); g.rotate(Math.PI / 4); g.scale(1 / 16, 1 / 16);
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
  }
  diag.dmin = dmin;
  return diag;
}

// 换图后重建地面、墙体和区域缓存
function rebuildRenderMap() {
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
  canvas.addEventListener('pointerleave', () => { R.mouse = null; });
  canvas.addEventListener('pointermove', e => {
    const mr = canvas.getBoundingClientRect(); R.mouse = [e.clientX - mr.left, e.clientY - mr.top];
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
function resetCam() { R.follow = -1; R.yawT = 0; setDirector(true); fitCam(true); if (typeof onSelect === 'function') onSelect(-1); }
function rotateBy(k) { R.yawT = Math.round(R.yawT / (Math.PI / 2)) * (Math.PI / 2) + k * Math.PI / 2; }
function setDirector(on) {
  R.dir.on = on; R.dir.shot = null; R.dir.slowK = 1;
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
    if (!p.alive) continue;
    const [sx, sy] = toScreen(p.x, p.y, 0.5);
    const d = Math.hypot(sx - mx, sy - my);
    if (d < bd) { bd = d; best = p.id; }
  }
  R.follow = best === R.follow ? -1 : best;
  if (R.follow >= 0) setDirector(false);
  if (typeof onSelect === 'function') onSelect(R.follow);
}

// v14 站位图：防守架点按前点 / 后点 / 过点 / 裸位画出来，给人核对用。鼠标指着看坐标，放大后全部显示坐标
const TIER_UI = { front: ['前点', '#ff8a2b'], back: ['后点', '#3fa2ff'], cross: ['过点', '#ffffff'], bare: ['裸位', '#8d8d8d'], peek: ['peek', '#c77dff'], perch: ['矮墙', '#3ddc97'] };
function drawSpots(g) {
  const all = new Map(); // 同一格有多种用途时，前点 / 后点优先于过点
  const add = (h, use) => { const k = h.x + ',' + h.y, o = all.get(k); if (o) o.use.push(use); else all.set(k, { h, use: [use] }); };
  for (const k of ['A', 'B']) {
    const H = HOLDS[k], E = SITES[k].entries;
    for (const e of ['main', 'link']) { for (const h of H[e]) add(h, '架' + E[e].name); for (const h of H.off[e]) add(h, '非预瞄架' + E[e].name); }
    for (const h of H.both.deep) add(h, '独守' + k + '点');
    for (const h of H.cross) add(h, '架' + E.link.name + '过点');
    for (const e of ['main', 'link']) for (const h of H.pass[e]) add(h, '残血架' + E[e].name + '过点');
  }
  for (const h of HOLDS.mid) add(h, '架中路');
  for (const q of PERCHES) add({ x: q.x, y: q.y, tier: 'perch' }, `踩上去能越过箱子多看到 ${q.gain} 格`); // v16.1
  // peek 位：藏身点单独画，短线指向探头点
  const pk = {}; for (const k in PEEKS) for (const h of PEEKS[k]) { const id = 'p' + h.x + ',' + h.y, nm = CTRL_SPOTS[k] ? '攻方控图 ' + CTRL_SPOTS[k].name : k === 'mid/mid' ? '守方看中路' : '守方看' + SITES[k[0]].entries[k.slice(2)].name; if (pk[id]) pk[id].use.push(nm); else all.set(id, pk[id] = { h, use: [nm] }); }
  let hov = null, bd = 14;
  const big = R.cam.z > R.fit.z * 1.6;
  g.textAlign = 'center'; g.font = '700 11px system-ui, sans-serif';
  for (const o of all.values()) {
    const [x, y] = toScreen(o.h.x, o.h.y, 0.05), r = big ? 7 : 5;
    o.x = x; o.y = y;
    if (R.mouse) { const d = Math.hypot(x - R.mouse[0], y - R.mouse[1]); if (d < bd) { bd = d; hov = o; } }
    if (o.h.to) { const [tx, ty] = toScreen(o.h.to.x, o.h.to.y, 0.05); g.strokeStyle = TIER_UI.peek[1]; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke(); }
    g.fillStyle = TIER_UI[o.h.tier][1]; g.strokeStyle = 'rgba(20,14,10,0.85)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fill(); g.stroke();
  }
  const tag = (x, y, txt) => { const w = g.measureText(txt).width + 10; g.fillStyle = 'rgba(20,14,10,0.85)'; g.fillRect(x - w / 2, y - 12, w, 16); g.fillStyle = '#fff'; g.fillText(txt, x, y); };
  if (big) for (const o of all.values()) if (o !== hov) tag(o.x, o.y - 12, `${o.h.x}, ${o.h.y}`);
  if (hov) tag(clamp(hov.x, 130, R.w - 130), hov.y - 14, `${TIER_UI[hov.h.tier][0]} (${hov.h.x}, ${hov.h.y}) · ${hov.use.join('、')}${hov.h.front === undefined ? '' : ` · 看得到前半点 ${Math.round(hov.h.front * 100)}%`}`);
  g.textAlign = 'left'; g.font = '600 12px system-ui, sans-serif';
  let lx = 14; const ly = R.h - 42;
  g.fillStyle = 'rgba(20,14,10,0.7)'; g.fillRect(6, ly - 14, Object.keys(TIER_UI).length * 58 + 8, 22);
  for (const k in TIER_UI) { g.fillStyle = TIER_UI[k][1]; g.fillRect(lx, ly - 8, 10, 10); g.fillStyle = '#fff'; g.fillText(TIER_UI[k][0], lx + 15, ly + 2); lx += 58; }
}

function teamCol(t) { return TEAMS[t].color; }

// v16.1 踩在矮墙上的人画高一截，上下时跟着动
const upZ = p => (p.z || 0) * THEIGHT[T_LOW];
// 站在矮墙上的视线能越过箱子：这个方向上最远看得到哪里
function upRay(p, a, max) {
  let far = 0.6;
  for (let d = 0.6; d < max; d += 0.3) { const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d; if (grid[(y | 0) * MW + (x | 0)] === T_WALL || smokeAt(x, y)) break; if (losGrid(p.x, p.y, x, y)) far = d; }
  return far;
}
function drawPlayer(g, p, now) {
  const [x, y] = iso(p.x, p.y, upZ(p));
  const col = TEAMS[p.team].color, dk = TEAMS[p.team].dark;
  // 阴影
  g.fillStyle = 'rgba(40,20,10,0.28)';
  g.beginPath(); g.ellipse(x, y, 6.5, 3.2, 0, 0, Math.PI * 2); g.fill();
  if (R.follow === p.id) {
    g.strokeStyle = '#fff'; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(x, y, 10, 5, 0, 0, Math.PI * 2); g.stroke();
  }
  const a = p.aim + VIEW.yaw;
  let gx = (Math.cos(a) - Math.sin(a)) * TW / 2, gy = (Math.cos(a) + Math.sin(a)) * TH / 2;
  const gl = Math.hypot(gx, gy) || 1; gx /= gl; gy /= gl;
  const back = gy < 0; // 枪朝后方时先画枪再画身体
  const gun = () => {
    g.strokeStyle = '#2a2624'; g.lineWidth = p.weapon === 'longbow' ? 2.6 : 2.2; g.lineCap = 'round';
    const L = p.weapon === 'longbow' ? 13 : p.weapon === 'falcon' ? 10 : p.weapon === 'viper' ? 8 : 6;
    g.beginPath(); g.moveTo(x + gx * 2, y - 10 + gy * 2); g.lineTo(x + gx * (2 + L), y - 10 + gy * (2 + L)); g.stroke();
  };
  if (back) gun();
  // 身体（左亮右暗）
  g.fillStyle = col;
  g.beginPath(); g.roundRect(x - 4.5, y - 15, 9, 14, 4); g.fill();
  g.fillStyle = dk;
  g.beginPath(); g.roundRect(x + 0.5, y - 15, 4, 14, [0, 4, 4, 0]); g.fill();
  // 炸弹背包
  if (G.spike.state === 'carried' && G.spike.carrier === p.id) {
    g.fillStyle = '#ff9d2e'; g.fillRect(x - 6.5, y - 12, 3.5, 6);
  }
  // 头
  g.fillStyle = '#f1d3b5';
  g.beginPath(); g.arc(x, y - 18.5, 3.8, 0, Math.PI * 2); g.fill();
  g.fillStyle = dk;
  g.beginPath(); g.arc(x, y - 19.3, 3.9, Math.PI, Math.PI * 2); g.fill();
  if (!back) gun();
  // 状态
  if (now < p.blindUntil) {
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath(); g.arc(x, y - 18.5, 7, 0, Math.PI * 2); g.fill();
  }
  if (p.revealedUntil > now) {
    g.strokeStyle = 'rgba(255,230,90,0.9)'; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(x, y - 8, 9, 13, 0, 0, Math.PI * 2); g.stroke();
  }
}

// 情报视角：某队此刻是否看得到这个人
function teamSees(T, e) {
  if (e.team === T || e.revealedUntil > G.time) return true;
  for (const q of G.players) if (q.alive && q.team === T && q.spot[e.id] && q.spot[e.id].vis) return true;
  return false;
}
// v14.2 图权：我方确定没人的区域涂队伍色；教练视角两队都画，都有把握的（其中一方被 timing 了）不画
function drawControl(g, V) {
  if (!R.labels || !G.ctl || G.phase !== 'live') return;
  if (R.ctlMap !== CZ[0]) {
    R.ctlMap = CZ[0];
    R.ctlPaths = CZ.map(z => {
      const pth = new Path2D();
      for (const i of z.tiles) { const { x, y } = WALK[i]; [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], j) => { const [px, py] = iso(x + a, y + b); if (j) pth.lineTo(px, py); else pth.moveTo(px, py); }); pth.closePath(); }
      return pth;
    });
  }
  CZ.forEach((z, i) => {
    const s = [0, 1].map(t => G.ctl.T[t].safe[i]);
    const own = V >= 0 ? (s[V] ? V : -1) : s[0] === s[1] ? -1 : s[0] ? 0 : 1;
    if (own < 0) return;
    g.globalAlpha = 0.26; g.fillStyle = TEAMS[own].color; g.fill(R.ctlPaths[i]);
  });
  g.globalAlpha = 1;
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
  const now = G.time, alv = G.players.filter(p => p.alive);
  if (G.phase !== 'live' || alv.length === 0) return { pri: 0, label: '全景', pts: null };
  const nA = alv.filter(p => p.team === G.atk).length, nD = alv.length - nA;
  const clutch = (nA === 1 || nD === 1) && nA > 0 && nD > 0;
  const near = (c, r) => alv.filter(p => D(p, c) < r);
  const sp = G.spike;
  // 下包 / 拆包
  const act = alv.find(p => p.planting || p.defusing);
  if (act) return { pri: 100, key: true, label: act.planting ? `${act.name} 下包` : `${act.name} 拆包`, pts: shotPoints(near(act, 16)) };
  // 交火：最近 1.2 秒开过枪的人，或者正看着一个活着的敌人的人（对枪马上要开始），按距离聚成一团
  const sees = p => { for (const id in p.spot) { const sp = p.spot[id]; if (sp && sp.vis && G.time - sp.last < 0.3 && G.players[id].alive) return true; } return false; };
  const shooters = alv.filter(p => now - p.lastShotT < 1.2 || sees(p));
  if (shooters.length) {
    let best = null;
    for (const s of shooters) {
      const grp = alv.filter(p => D(p, s) < 13);
      const sc = grp.filter(p => now - p.lastShotT < 1.2 || sees(p)).length * 10 + grp.length;
      if (!best || sc > best.sc) best = { sc, grp, s };
    }
    const z = zoneAt(Math.floor(best.s.x), Math.floor(best.s.y));
    return { pri: clutch ? 90 : 50 + best.sc, key: clutch || sp.state === 'planted' && nA + nD <= 4, label: (clutch ? '残局交火' : '交火') + (z ? ' · ' + z.n : ''), pts: shotPoints(best.grp) };
  }
  if (sp.state === 'planted') return { pri: 45, label: clutch ? `残局 ${nA}v${nD} · 守包` : '下包后', pts: shotPoints(near(sp, 20)).concat([P(sp.x, sp.y)]) };
  const br = G.brains[G.atk];
  if (br && br.phase === 'exec') {
    const S = SITES[br.site];
    return { pri: 40, label: `进攻 ${br.site} 点`, pts: shotPoints(alv.filter(p => p.team === G.atk || D(p, S.center) < 14)).concat([P(S.center.x, S.center.y)]) };
  }
  return { pri: 10, label: '全员', pts: shotPoints(alv) };
}
function directorTick(rdt) {
  const D0 = R.dir, tt = performance.now() / 1000;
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
// 听出来的方向：情报标记上加一句
function ghostDir(team, c) { const o = c.src === 'heard' && G.board[team].dir.get(c.id); return o && G.time - o.t < DIR_KEEP ? ' →' + (o.to === 'mid' ? '中路' : o.to) : ''; }
const SRC_GLYPH = { seen: '目视', heard: '脚步', gun: '枪声', climb: '踩矮墙', shot: '击杀提示', recon: '侦察', wire: '绊线' };
// 模拟每秒 30 步，画面每帧都画：按两步之间的进度插值人物位置和朝向，镜头拉近和慢动作时也顺滑
function render() {
  const al = clamp(R.alpha ?? 1, 0, 1), saved = [];
  for (const p of G.players) {
    if (p.px === undefined) continue;
    saved.push([p, p.x, p.y, p.aim]);
    if (Math.hypot(p.x - p.px, p.y - p.py) < 1.5) { p.x = p.px + (p.x - p.px) * al; p.y = p.py + (p.y - p.py) * al; }
    p.aim = p.pa + adiff(p.pa, p.aim) * al;
  }
  const sp = G.spike, spSaved = [sp.x, sp.y];
  if (sp.state === 'carried') { const c = byId(sp.carrier); if (c) { sp.x = c.x; sp.y = c.y; } }
  try { renderFrame(); } finally {
    for (const [p, x, y, a] of saved) { p.x = x; p.y = y; p.aim = a; }
    sp.x = spSaved[0]; sp.y = spSaved[1];
  }
}
function renderFrame() {
  const g = R.ctx, now = G.time;
  const tt = performance.now() / 1000, rdt = clamp(tt - (R.lastT || tt), 0, 0.1); R.lastT = tt;
  // 平滑转动：保持屏幕中心看的那个地面点不动
  if (Math.abs(R.yawT - VIEW.yaw) > 1e-4) {
    const w = unIso(R.cam.x, R.cam.y);
    setYaw(Math.abs(R.yawT - VIEW.yaw) < 0.002 ? R.yawT : VIEW.yaw + (R.yawT - VIEW.yaw) * Math.min(1, rdt * 9));
    const [ix, iy] = iso(w.x, w.y); R.cam.x = ix; R.cam.y = iy;
    const keepFit = R.atFit; fitCam(keepFit);
    R.zonePaths = null;
  }
  if (R.diagYaw !== VIEW.yaw) { R.diag = buildDiagonals(); R.diagYaw = VIEW.yaw; }
  if (R.dir.on && R.follow < 0) directorTick(rdt);
  if (R.follow >= 0) {
    const p = G.players[R.follow];
    if (p && p.alive) { const [ix, iy] = iso(p.x, p.y); R.cam.x += (ix - R.cam.x) * 0.12; R.cam.y += (iy - 30 - R.cam.y) * 0.12; }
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
  const V = R.view;
  drawControl(g, V);
  const shown = G.players.map(p => p.alive && (V < 0 || teamSees(V, p)));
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
  // 尸体、燃烧、绊线、包、视野锥（地面层）
  for (const c of G.corpses) {
    const [x, y] = iso(c.x, c.y);
    g.strokeStyle = TEAMS[c.team].dark; g.globalAlpha = 0.65; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(x - 4, y - 2); g.lineTo(x + 4, y + 2); g.moveTo(x + 4, y - 2); g.lineTo(x - 4, y + 2); g.stroke();
    g.globalAlpha = 1;
  }
  // 地上掉落的枪：小枪形标记，颜色按枪种，长枪画得长一点
  const GUNC = { rifle: '#f0c674', sniper: '#8fd0ff', smg: '#c9a0ff', pistol: '#c8c8c8' };
  for (const d of G.drops) {
    const W = WEAPONS[d.w], [x, y] = iso(d.x, d.y), L = W.type === 'sniper' ? 9 : W.type === 'rifle' ? 7 : W.type === 'smg' ? 5.5 : 4;
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 4.2; g.beginPath(); g.moveTo(x - L / 2, y + 1); g.lineTo(x + L / 2, y - 1); g.stroke();
    g.strokeStyle = GUNC[W.type]; g.lineWidth = 2.4; g.beginPath(); g.moveTo(x - L / 2, y + 1); g.lineTo(x + L / 2, y - 1); g.moveTo(x - L / 2 + 1, y + 1); g.lineTo(x - L / 2 + 1, y + 3.5); g.stroke();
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
        const r = now < p.blindUntil ? 1.2 : p.up ? upRay(p, a, rng2) : rayDist(p.x, p.y, a, rng2);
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
    const [x, y] = iso(m.x, m.y);
    const k = clamp((m.t1 - now) / 1, 0, 1);
    const rx = m.r * TW / 2 * 1.414, ry = m.r * TH / 2 * 1.414;
    const gr = g.createRadialGradient(x, y, 2, x, y, rx);
    gr.addColorStop(0, `rgba(255,190,60,${0.75 * k})`); gr.addColorStop(0.7, `rgba(240,90,30,${0.55 * k})`); gr.addColorStop(1, 'rgba(200,50,20,0)');
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.85;
      const fx = x + Math.cos(a) * rx * r, fy = y + Math.sin(a) * ry * r;
      g.fillStyle = `rgba(255,${120 + Math.random() * 100 | 0},40,${0.8 * k})`;
      g.beginPath(); g.ellipse(fx, fy - 3, 1.6, 4 + Math.random() * 4, 0, 0, Math.PI * 2); g.fill();
    }
  }
  for (const w of G.wires) {
    if (!w.on) continue;
    const [ax, ay] = iso(w.a.x, w.a.y, 0.25), [bx, by] = iso(w.b.x, w.b.y, 0.25);
    g.strokeStyle = TEAMS[w.team].light; g.lineWidth = 1.2; g.setLineDash([3, 2]);
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
    g.fillStyle = TEAMS[w.team].color;
    g.fillRect(ax - 1.5, ay - 3, 3, 4); g.fillRect(bx - 1.5, by - 3, 3, 4);
  }
  const sp = G.spike;
  if (sp.state === 'planted' || sp.state === 'dropped' || sp.state === 'defused') {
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
    }
    const b = buckets[dd];
    if (b.length) { b.sort((p, q) => depthOf(p.x, p.y) - depthOf(q.x, q.y)); for (const p of b) drawPlayer(g, p, now); }
  }
  // 被遮挡的人物：半透明轮廓
  g.globalAlpha = 0.28;
  for (const p of G.players) {
    if (!shown[p.id]) continue;
    const [x, y] = iso(p.x, p.y, upZ(p));
    g.strokeStyle = TEAMS[p.team].color; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect(x - 4.5, y - 15, 9, 14, 4); g.stroke();
    g.beginPath(); g.arc(x, y - 18.5, 3.8, 0, Math.PI * 2); g.stroke();
  }
  g.globalAlpha = 1;
  // 虚影：该队记得/猜测的敌人位置
  const ghosts = [];
  if (V >= 0 && G.phase === 'live') {
    for (const c of G.intel[V].c.values()) {
      const e = G.players[c.id];
      if (!e.alive || shown[e.id]) continue;
      const age = now - c.t;
      if (age > 14) continue;
      const [x, y] = iso(c.x, c.y);
      g.globalAlpha = 0.85 * (1 - age / 14);
      g.strokeStyle = TEAMS[e.team].light; g.lineWidth = 1.3; g.setLineDash([2.5, 2]);
      g.beginPath(); g.roundRect(x - 4.5, y - 15, 9, 14, 4); g.stroke();
      g.beginPath(); g.arc(x, y - 18.5, 3.8, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.beginPath(); g.ellipse(x, y, 7, 3.5, 0, 0, Math.PI * 2); g.stroke();
      ghosts.push({ c, e, age });
    }
    g.globalAlpha = 1;
  }
  // 投掷物
  for (const pr of G.projs) {
    const k = clamp((now - pr.t0) / (pr.t1 - pr.t0), 0, 1);
    const px = lerp(pr.x0, pr.x, k), py = lerp(pr.y0, pr.y, k), pz = 0.8 + 4 * k * (1 - k) * 1.6;
    const [x, y] = iso(px, py, pz);
    g.fillStyle = pr.type === 'smoke' ? '#e8eef5' : pr.type === 'flash' ? '#fffbe0' : pr.type === 'molly' ? '#ff7a2e' : '#ffd84a';
    g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill();
  }
  // 曳光
  for (const f of G.fx) {
    const age = now - f.t;
    if (f.k === 'tracer') {
      const life = f.sn ? 0.45 : 0.14;
      if (age > life) continue;
      const [ax, ay] = iso(f.x1, f.y1, 0.55), [bx, by] = iso(f.x2, f.y2, f.hit ? 0.55 : 0.6);
      g.strokeStyle = f.sn ? `rgba(255,255,255,${1 - age / life})` : `rgba(255,235,150,${1 - age / life})`;
      g.lineWidth = f.sn ? 1.6 : 1;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      if (f.hit) { g.fillStyle = f.head ? '#ff4d3a' : '#fff1d0'; g.beginPath(); g.arc(bx, by, f.head ? 2.6 : 1.6, 0, Math.PI * 2); g.fill(); }
    } else if (f.k === 'flash' && age < 0.5) {
      const [x, y] = iso(f.x, f.y, 1.6);
      g.fillStyle = `rgba(255,255,245,${0.9 * (1 - age / 0.5)})`;
      g.beginPath(); g.arc(x, y, 6 + age * 90, 0, Math.PI * 2); g.fill();
    } else if (f.k === 'sound' && age < 0.9) {
      // 声波：半径 = 能被听到的范围；情报视角只显示本队发出的和本队听到的
      if (V >= 0 && f.team !== V && !f.heard) continue;
      const [x, y] = iso(f.x, f.y);
      const r = f.r * (0.25 + 0.75 * age / 0.9);
      const col = f.kind === 'gun' ? '255,224,130' : f.kind === 'climb' ? '150,235,200' : f.kind === 'heard' && f.r > 20 ? '255,150,70' : (f.team === 0 ? '143,186,242' : '244,162,143');
      g.strokeStyle = `rgba(${col},${(f.kind === 'gun' ? 0.5 : f.kind === 'climb' ? 0.6 : 0.32) * (1 - age / 0.9)})`; g.lineWidth = 1.2;
      g.beginPath(); g.ellipse(x, y, r * TW / 2 * 1.414, r * TH / 2 * 1.414, 0, 0, Math.PI * 2); g.stroke();
    } else if (f.k === 'pulse' && age < 1) {
      const [x, y] = iso(f.x, f.y);
      const r = age * UTIL.recon.r;
      g.strokeStyle = `rgba(255,224,90,${0.8 * (1 - age)})`; g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(x, y, r * TW / 2 * 1.414, r * TH / 2 * 1.414, 0, 0, Math.PI * 2); g.stroke();
    } else if (f.k === 'death' && age < 0.6) {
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
    const grow = clamp((now - s.t0) / 0.6, 0, 1), fade = clamp((s.t1 + 1.2 - now) / 1.2, 0, 1);
    const a = 0.86 * Math.min(grow, fade);
    const col = SMOKE_COL[s.team];
    const rr2 = s.r * (0.6 + 0.4 * grow);
    for (const [ox, oy, oz, k] of [[0, 0, 0.5, 1], [0.35, -0.3, 1.1, 0.8], [-0.4, 0.3, 0.9, 0.8], [0, 0, 1.7, 0.6]]) {
      const [x, y] = iso(s.x + ox * rr2, s.y + oy * rr2, oz);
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
    R.expoN = -1;
    if (F && F.alive && G.phase === 'live') {
      const foes = G.players.filter(e => e.alive && e.team !== F.team && bodySeen(e, F)); // v18.6 露出肩膀也算
      R.expoN = foes.length;
      const [fx, fy] = toScreen(F.x, F.y, 0.6);
      g.setLineDash([4, 3]); g.lineWidth = 1.4;
      for (const e of foes) {
        const [ex, ey] = toScreen(e.x, e.y, 0.6);
        g.strokeStyle = TEAMS[e.team].color; g.globalAlpha = 0.75;
        g.beginPath(); g.moveTo(ex, ey); g.lineTo(fx, fy); g.stroke();
      }
      g.setLineDash([]); g.globalAlpha = 1;
    } }
  if (R.expoN >= 0) {
    const F = G.players[R.follow], [sx, sy] = toScreen(F.x, F.y, 1.4);
    g.font = '700 12px system-ui, sans-serif'; g.textAlign = 'center';
    const txt = `暴露枪线 ${R.expoN}`, w = g.measureText(txt).width + 10;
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
      if (V >= 0 && G.heat && G.phase === 'live') {
        // 该队估计的敌人数
        const h = G.heat[V][i];
        // v13 指挥手里的报点：=1 就 1 个人 / ≥1 至少 1 人 / 0 没人；旧了变淡
        const cl = G.call && G.call[V] ? G.call[V].view.get(i) : null;
        if (cl && claimFresh(cl)) {
          const age = G.time - cl.t, txt = cl.exact ? (cl.n ? '=' + cl.n : '0') : '≥' + cl.n;
          g.globalAlpha = Math.max(0.35, 1 - age / 6);
          g.fillStyle = cl.n ? 'rgba(150,25,15,0.9)' : 'rgba(30,90,60,0.85)';
          g.fillText('报 ' + txt, sx, sy + 20); g.globalAlpha = 1;
        } else if (h >= 0.35) { g.fillStyle = 'rgba(120,30,20,0.8)'; g.fillText('≈' + h.toFixed(1), sx, sy + 20); }
      }
    });
  }
  g.font = '600 11px "Barlow Condensed", system-ui, sans-serif';
  g.textAlign = 'center';
  for (const gh of ghosts) {
    const [sx, sy] = toScreen(gh.c.x, gh.c.y);
    const top = sy - 25 * R.cam.z - 14;
    const txt = `${gh.c.anon ? '?' : gh.e.name} · ${gh.c.gun === 'sniper' ? '狙声' : SRC_GLYPH[gh.c.src] || ''}${ghostDir(V, gh.c)} ${gh.age.toFixed(0)}s`; // 听到的认不出是谁
    g.globalAlpha = 0.9 * (1 - gh.age / 14);
    g.fillStyle = 'rgba(20,14,10,0.5)';
    const tw = g.measureText(txt).width + 8;
    g.fillRect(sx - tw / 2, top - 10, tw, 13);
    g.fillStyle = TEAMS[gh.e.team].light;
    g.fillText(txt, sx, top);
    g.globalAlpha = 1;
  }
  for (const p of G.players) {
    if (!shown[p.id]) continue;
    const [sx, sy] = toScreen(p.x, p.y, upZ(p));
    const top = sy - 25 * R.cam.z - 14;
    g.fillStyle = 'rgba(20,14,10,0.55)';
    const tw = g.measureText(p.name).width + 8;
    g.fillRect(sx - tw / 2, top - 10, tw, 13);
    g.fillStyle = '#fff';
    g.fillText(p.name, sx, top);
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(sx - 14, top + 4, 28, 4);
    g.fillStyle = p.hp > 50 ? '#7ee081' : p.hp > 25 ? '#ffd166' : '#ff5a4a';
    g.fillRect(sx - 14, top + 4, 28 * p.hp / 100, 4);
    if (p.armor > 0) { g.fillStyle = '#9fd3ff'; g.fillRect(sx - 14, top + 8, 28 * p.armor / 50, 2); }
    if (p.planting || p.defusing) {
      const k = p.planting ? p.plantProg / RULES.plantTime : G.spike.defProg / RULES.defuseTime;
      g.strokeStyle = p.planting ? '#ff9d2e' : '#7ee081'; g.lineWidth = 3;
      g.beginPath(); g.arc(sx, top - 20, 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.stroke();
    }
  }
  if (R.spots) drawSpots(g);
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
