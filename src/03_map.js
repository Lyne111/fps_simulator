// ======================= 原创地图 =======================
// 地图都是 64×54 的格子。进攻方从南边（y 大）出生，防守方在北边。
// 每张地图提供同一套"语义区域"（A/B 点、主道、连廊、中路、侧翼通道……），AI 按这些语义打，不依赖具体形状。
const MW = 64, MH = 54;
// 墙和箱子是真掩体（挡视线、挡子弹）；T_LOW 矮墙是软掩体：看得穿也打得穿，只让人稍微难打一点，AI 不把它当掩体（v14）
const T_FLOOR = 0, T_WALL = 1, T_CRATE = 2, T_LOW = 3;
const THEIGHT = [0, 1, 0.6, 0.32];
const grid = new Uint8Array(MW * MH).fill(T_WALL);
const plantZ = new Uint8Array(MW * MH); // 1=A 2=B
const zoneOf = new Int16Array(MW * MH).fill(-1);
const spawnZ = new Uint8Array(MW * MH); // 1=进攻 2=防守

function carve(x0, y0, x1, y1, t = T_FLOOR) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) grid[y * MW + x] = t;
}
function markRect(arr, x0, y0, x1, y1, v) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) arr[y * MW + x] = v;
}

// 每张图一个文件（03_map_<编号>.js），由编辑器的 tools/editor/maps/<编号>.json 用 land.js 转出来；这里只定先后次序
const MAPS = { port: null, mist: null };

// 当前地图（对局开始前可以切换）。下面这些对象在切图时就地改写，所以别处可以直接引用。
let MAP = null, MAP_ID = '', MAP_NAME = '';
const ZONES = [], ZK = {}, SITES = {}, MID = {}, ATK_SPAWN = [], DEF_SPAWN = [], CONTROL = {}, SAVE_SPOTS = {};
const clearObj = o => { for (const k of Object.keys(o)) delete o[k]; };
// 地图编辑器做的图用 rows / zoneRows 逐格写（各 54 行、每行 64 个字）：地形见 ROW_CH，区域是 ZROW_CH 里的第几个字就是 zones 里的第几个
const ROW_CH = '.#x-', ZROW_CH = '0123456789abcdefghijklmnopqrstuv';
// 下包区：一个长方形，或者一组长方形（编辑器里逐格刷出来的不规则形状拆成的）
const plantRects = k => typeof MAP.plant[k][0] === 'number' ? [MAP.plant[k]] : MAP.plant[k];
function applyMapData(id) {
  MAP_ID = MAPS[id] ? id : Object.keys(MAPS).find(k => MAPS[k]); MAP = MAPS[MAP_ID]; MAP_NAME = MAP.name;
  grid.fill(T_WALL); plantZ.fill(0); zoneOf.fill(-1); spawnZ.fill(0);
  for (const r of MAP.floors) carve(r[0], r[1], r[2], r[3]);
  for (const r of MAP.covers) carve(r[0], r[1], r[2], r[3], r[4]);
  if (MAP.rows) MAP.rows.forEach((s, y) => { for (let x = 0; x < MW; x++) grid[y * MW + x] = ROW_CH.indexOf(s[x]); });
  plantRects('A').forEach(r => markRect(plantZ, ...r, 1)); plantRects('B').forEach(r => markRect(plantZ, ...r, 2));
  markRect(spawnZ, ...MAP.spawnRects.atk, 1); markRect(spawnZ, ...MAP.spawnRects.def, 2);
  ZONES.length = 0; MAP.zones.forEach(z => ZONES.push({ ...z, r: z.r.slice() }));
  clearObj(ZK); ZONES.forEach((z, i) => { ZK[z.k] = i; });
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (grid[y * MW + x] === T_WALL) continue;
    if (MAP.zoneRows) { zoneOf[y * MW + x] = ZROW_CH.indexOf(MAP.zoneRows[y][x]); continue; }
    for (let i = 0; i < ZONES.length; i++) {
      const r = ZONES[i].r;
      if (x >= r[0] && x < r[2] && y >= r[1] && y < r[3]) { zoneOf[y * MW + x] = i; break; }
    }
  }
  for (let i = 0; i < plantZ.length; i++) if (plantZ[i] && zoneOf[i] >= 0 && /tun$/.test(ZONES[zoneOf[i]].k)) plantZ[i] = 0; // 暗道里不能下包
  clearObj(SITES); Object.assign(SITES, MAP.sites());
  for (const k of ['A', 'B']) { const i = ZK[k + 'site']; if (i !== undefined && ZONES[i].rag) SITES[k].rect.z = i; } // 不规则的包点：rect 只是外框，里面属于别的区域（比如暗道）的格子不算在点里
  clearObj(MID); Object.assign(MID, MAP.mid());
  ATK_SPAWN.length = 0; ATK_SPAWN.push(...MAP.atkSpawn());
  DEF_SPAWN.length = 0; DEF_SPAWN.push(...MAP.defSpawn());
  clearObj(CONTROL); Object.assign(CONTROL, MAP.control());
  clearObj(SAVE_SPOTS); Object.assign(SAVE_SPOTS, MAP.save());
}
function zoneAt(x, y) {
  const xi = x | 0, yi = y | 0;
  if (xi < 0 || yi < 0 || xi >= MW || yi >= MH) return null;
  const z = zoneOf[yi * MW + xi];
  return z < 0 ? null : ZONES[z];
}
const zoneName = (x, y) => { const z = zoneAt(x, y); return z ? z.n : '通道'; };
const inRect = (p, r) => p.x >= r[0] && p.x < r[2] && p.y >= r[1] && p.y < r[3] && (r.z === undefined || [r.z, -1].includes(zoneOf[(p.y | 0) * MW + (p.x | 0)]));
const isPlantable = (x, y) => plantZ[(y | 0) * MW + (x | 0)];
