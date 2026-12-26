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

const MAPS = {
  // v16：包点用隔墙分成前点和后点，攻方先拿前点；点外分段、拐弯，不相邻的区域互相看不到。整体偏守，必争区是中路大厅和 A大中段
  port: {
    name: '赤砂港', desc: '两个包点在北侧两角，都用一道墙隔成前点和后点；中路大厅和 A大中段是双方要争的地方，A窗口、B车库折两次弯连到两侧',
    floors: [
      [25, 2, 39, 8], [14, 3, 25, 7], [39, 3, 50, 7],       // 防守出生、两条后巷
      [1, 6, 20, 21], [44, 6, 62, 21],                      // A 点、B 点
      [25, 8, 29, 12], [26, 12, 38, 21],                    // 出生 → 中路高台
      [22, 17, 26, 20], [22, 13, 25, 20], [20, 13, 25, 16], // A 小：从高台南头进，往北折一次才到点
      [38, 12, 42, 15], [39, 12, 42, 20], [39, 17, 44, 20], // B 小：从高台北头进，往南折一次
      [30, 21, 34, 25], [27, 25, 38, 35], [35, 35, 39, 40], // 中路口、中路大厅、中路南口
      [26, 39, 40, 44], [24, 44, 40, 51],                   // 中路底、进攻出生
      [4, 21, 8, 27], [4, 26, 13, 30], [9, 30, 14, 32], [3, 31, 15, 39],     // A 大：近段、横段、中段（上口在东、下口在西）
      [4, 39, 8, 43], [4, 42, 24, 48], [20, 46, 24, 50],                     // A 大外
      [56, 21, 60, 27], [52, 26, 60, 30], [52, 30, 56, 33], [51, 32, 62, 41], // B 大：方向和 A 大相反
      [57, 41, 61, 44], [40, 44, 61, 50],                                    // B 大外
      [15, 33, 20, 36], [17, 25, 20, 36], [17, 25, 27, 28],                  // A 窗口：折两次
      [38, 32, 43, 35], [40, 32, 43, 39], [40, 36, 51, 39],                  // B 车库：折两次
    ],
    covers: [
      // A 点：横墙分前后，四个口：① 中间窟窿 ② 小道口 ③ 西侧窄口 ④ 东口
      [3, 11, 9, 13, T_WALL], [12, 11, 18, 13, T_WALL],
      [13, 6, 14, 9, T_WALL], [14, 7, 15, 9, T_WALL],       // 后点中间的墙：一个位置看不住整个后点
      [5, 8, 7, 11, T_CRATE],                               // 后点西边：守方架窟窿
      [12, 15, 14, 18, T_CRATE], [1, 16, 3, 18, T_CRATE],   // 前点：攻方落脚处、守方近位
      // B 点：竖墙分前后（东边是前点），三个口：① 中间窟窿 ② 北口 ③ 南侧窄口
      [52, 8, 54, 12, T_WALL], [52, 15, 54, 18, T_WALL], [52, 20, 54, 21, T_WALL],
      [50, 8, 51, 11, T_WALL], [51, 8, 52, 12, T_WALL],
      [57, 13, 59, 15, T_CRATE], [60, 9, 62, 11, T_CRATE],  // 前点：下包掩护、守方近位
      [44, 10, 47, 12, T_CRATE], [47, 18, 49, 20, T_CRATE], // 后点架位
      [42, 17, 44, 18, T_WALL],                             // B小进点口收窄
      // 防守出生和后巷：出生看不进包点，两条后巷不对望
      [29, 6, 39, 8, T_WALL], [25, 6, 27, 8, T_WALL], [25, 8, 26, 12, T_WALL],
      [30, 2, 32, 4, T_WALL], [34, 4, 36, 8, T_WALL], [18, 5, 20, 7, T_WALL], [41, 3, 43, 5, T_WALL],
      [46, 3, 48, 5, T_CRATE], [40, 5, 41, 6, T_CRATE],
      // 中路高台：中间折形的墙，两条小道不对望
      [29, 13, 32, 14, T_WALL], [29, 14, 35, 16, T_WALL], [29, 16, 31, 17, T_WALL],
      [26, 14, 27, 17, T_WALL], [37, 16, 38, 19, T_WALL], [36, 18, 37, 19, T_WALL], [36, 16, 37, 17, T_CRATE],
      // 中路大厅：中间横墙，左右两条走法
      [31, 28, 36, 31, T_WALL], [27, 33, 29, 35, T_CRATE], [36, 26, 38, 27, T_CRATE],
      // A 大
      [11, 26, 13, 28, T_CRATE], [3, 31, 5, 33, T_CRATE], [13, 37, 15, 39, T_CRATE],
      // B 大
      [55, 35, 60, 37, T_WALL], [51, 39, 53, 41, T_CRATE], [60, 32, 62, 34, T_CRATE], [52, 26, 54, 27, T_CRATE],
      // 进攻出生和两边大厅：两边大厅不对望
      [31, 44, 33, 51, T_WALL], [24, 44, 26, 47, T_WALL], [38, 44, 40, 47, T_WALL], [34, 41, 40, 42, T_WALL], [39, 39, 40, 41, T_WALL],
      [13, 45, 15, 48, T_WALL], [18, 42, 20, 44, T_CRATE], [50, 44, 52, 47, T_WALL], [45, 48, 47, 50, T_CRATE],
    ],
    plant: { A: [5, 8, 17, 19], B: [47, 9, 61, 18] },
    // 隔墙前面那一半（前点）。写了就按它分前半/后半，没写的图按路程远近分
    front: { A: [[1, 13, 20, 21]], B: [[54, 6, 62, 21]] },
    // 前点的缺口：r 是缺口的格子，at 是封它的位置。目前只有沙盒和 mapcheck 用，AI 还不读
    gaps: {
      A: [
        { k: 1, name: '中间窟窿', r: [9, 11, 12, 13], at: P(10.5, 12), wall: true, use: '后点架前点的主枪线' },
        { k: 2, name: '小道口', r: [20, 13, 21, 16], at: P(20.5, 14.5), wall: false, use: '守方从中路回来的口' },
        { k: 3, name: '西侧窄口', r: [1, 11, 3, 13], at: P(2, 12), wall: true, use: '后点绕出来夹人的近路' },
        { k: 4, name: '东口', r: [18, 11, 20, 13], at: P(19, 12), wall: true, use: '从后巷直接进前点，贴着小道口' },
      ],
      B: [
        { k: 1, name: '中间窟窿', r: [52, 12, 54, 15], at: P(53, 13.5), wall: true, use: '后点架前点的主枪线' },
        { k: 2, name: '北口', r: [52, 6, 54, 8], at: P(53, 7), wall: true, use: '守方从后巷直接绕进前点' },
        { k: 3, name: '南侧窄口', r: [52, 18, 54, 20], at: P(53, 19), wall: true, use: '贴着 B大门口的近身口' },
      ],
    },
    // 必争区：r 是范围，atk / def 是双方各两个落脚位（带瞄准方向），hear 是拿下以后听动静的位置
    contest: [
      { k: 'mid', n: '中路大厅', r: [27, 25, 38, 35], atk: [{ x: 36.5, y: 31.5, aim: P(36.5, 26.5) }, { x: 30.5, y: 31.5, aim: P(30.5, 25.5) }], def: [{ x: 28.5, y: 25.5, aim: P(29, 32) }, { x: 36.5, y: 27.5, aim: P(37, 34) }],
        hear: { atk: { x: 30.5, y: 28.5, aim: P(32, 24) } } },
      { k: 'Amain', n: 'A大中段', r: [3, 30, 15, 39], atk: [{ x: 12.5, y: 38.5, aim: P(11.5, 31) }, { x: 3.5, y: 37.5, aim: P(10.5, 31) }], def: [{ x: 14.5, y: 31.5, aim: P(7, 38) }, { x: 5.5, y: 31.5, aim: P(6, 38) }],
        hear: { atk: { x: 8.5, y: 31.5, aim: P(10.5, 29) } } },
    ],
    sightOk: ['Aback-Alink'], // 有意留的跨区视线（用户定的）：守方从后巷能支援 A小
    spawnRects: { atk: [26, 44, 38, 51], def: [25, 2, 39, 8] },
    zones: [
      { k: 'Asite', n: 'A点', r: [1, 6, 20, 21] },
      { k: 'Aback', n: 'A后巷', r: [14, 3, 25, 7] },
      { k: 'Alink', n: 'A小', r: [20, 12, 26, 21] },
      { k: 'Amain', n: 'A大', r: [3, 21, 15, 41] },
      { k: 'Alobby', n: 'A大外', r: [4, 41, 24, 50] },
      { k: 'Awin', n: 'A窗口', r: [15, 25, 27, 37] },
      { k: 'Bsite', n: 'B点', r: [44, 6, 62, 21] },
      { k: 'Bback', n: 'B后巷', r: [39, 3, 50, 7] },
      { k: 'Blink', n: 'B小', r: [38, 11, 44, 21] },
      { k: 'Bmain', n: 'B大', r: [51, 21, 62, 42] },
      { k: 'Blobby', n: 'B大外', r: [40, 42, 61, 50] },
      { k: 'Bgar', n: 'B车库', r: [38, 31, 51, 40] },
      { k: 'midtop', n: '中路高台', r: [25, 8, 38, 21] },
      { k: 'mid', n: '中路', r: [27, 21, 39, 39] },
      { k: 'midbot', n: '中路底', r: [26, 39, 40, 44] },
      { k: 'dspawn', n: '防守出生', r: [25, 2, 39, 8] },
      { k: 'aspawn', n: '进攻出生', r: [24, 44, 40, 51] },
    ],
    sites: () => ({
      A: {
        key: 'A', zone: 'Asite', rect: [1, 6, 20, 21], center: P(8.5, 16),
        entries: {
          main: { choke: P(6, 21.5), staging: P(6, 28.5), flash: P(7, 18), name: 'A大', defSmoke: P(6, 25), dir: P(0, 1) },
          link: { choke: P(20.2, 14.5), staging: P(32, 24), flash: P(17.5, 14.5), name: 'A小', defSmoke: P(23.5, 17), dir: P(1, 0) },
        },
        smokes: { back: P(16, 6), link: P(20.5, 14.5) },
        retake: [P(23.5, 15), P(21, 4)],
        recon: P(9.5, 15.5),
        approach: ['Asite', 'Amain', 'Alobby', 'Alink'],
        plantSpots: [P(6.5, 15.5), P(15.5, 15.5), P(10.5, 18.5), P(10.5, 9.5)],
        forward: { pos: P(6, 24), aim: P(6, 28) },
      },
      B: {
        key: 'B', zone: 'Bsite', rect: [44, 6, 62, 21], center: P(56.5, 12.5),
        entries: {
          main: { choke: P(58, 21.5), staging: P(57, 28.5), flash: P(57, 18), name: 'B大', defSmoke: P(58, 25), dir: P(0, 1) },
          link: { choke: P(43.8, 19), staging: P(32, 24), flash: P(46, 18.5), name: 'B小', defSmoke: P(40.5, 17), dir: P(-1, 0) },
        },
        smokes: { back: P(47.5, 7), link: P(43.8, 19) },
        retake: [P(40.5, 14.5), P(44, 4)],
        recon: P(57, 13),
        approach: ['Bsite', 'Bmain', 'Blobby', 'Blink'],
        plantSpots: [P(56, 11.5), P(56, 16.5), P(59.5, 16.5), P(49.5, 14.5)],
        forward: { pos: P(58, 24), aim: P(58, 28) },
      },
    }),
    mid: () => ({ choke: P(32, 21.5), dir: P(0, 1), forward: { pos: P(32, 24), aim: P(32, 27.5) } }),
    atkSpawn: () => [P(28, 47.5), P(29.5, 48.5), P(29.5, 46), P(34.5, 48.5), P(36, 47.5)],
    defSpawn: () => [P(27.5, 4.5), P(28.5, 3.5), P(33, 4.5), P(37, 5), P(37, 3)],
    control: () => ({
      Amain: { pos: P(7.5, 32.5), aim: P(11, 29) },
      mid: { pos: P(29.5, 32), aim: P(30, 26) },
      Bmain: { pos: P(57.5, 33.5), aim: P(54, 30) },
      Awin: { pos: P(18.5, 33.5), aim: P(18.5, 27) },
      Bgar: { pos: P(41.5, 37.5), aim: P(41.5, 33) },
    }),
    save: () => ({ atk: [P(6, 46), P(58, 47), P(27.5, 49.5), P(37, 49.5)], def: [P(26, 3), P(37.5, 3), P(15, 4), P(48.5, 4)] }),
    nav: {
      holds: {
        A: { main: { rects: [[1, 6, 20, 21]], avoid: [[3, 28, 15, 41]] }, link: { rects: [[1, 6, 20, 21]], avoid: [[26, 12, 38, 21]] }, both: [[3, 28, 15, 41], [26, 12, 38, 21]] },
        B: { main: { rects: [[44, 6, 62, 21]], avoid: [[51, 28, 62, 42]] }, link: { rects: [[44, 6, 62, 21]], avoid: [[26, 12, 38, 21]] }, both: [[51, 28, 62, 42], [26, 12, 38, 21]] },
        mid: { rects: [[26, 8, 38, 21]], avoid: [[27, 27, 39, 39]] },
      },
      ctrl: {
        Amain: { hold: [[3, 26, 15, 40], [6, 24.5], [[1, 6, 20, 26]], 3, 13], deep: [[4, 23, 8, 30], [6, 21.5], [[1, 6, 20, 21]], 2, 8], name: 'A大' },
        Bmain: { hold: [[51, 26, 62, 41], [58, 24.5], [[44, 6, 62, 26]], 3, 13], deep: [[56, 23, 60, 30], [58, 21.5], [[44, 6, 62, 21]], 2, 8], name: 'B大' },
        mid: { hold: [[27, 25, 39, 39], [32, 25], [[26, 8, 38, 25]], 3, 13], deep: [[30, 23, 36, 30], [32, 21.5], [[26, 8, 38, 21]], 2, 8], name: '中路' },
        Awin: { hold: [[15, 25, 27, 36], [26, 26.5], [[27, 25, 39, 39]], 3, 14], name: 'A窗口' },
        Bgar: { hold: [[40, 32, 51, 39], [39.5, 33.5], [[27, 25, 39, 39]], 3, 14], name: 'B车库' },
      },
      clearExtra: { A: [[2.5, 19.5], [18.5, 14.5], [2.5, 7.5]], B: [[60.5, 7.5], [55, 19.5], [45, 19.5]] },
      ppRects: { A: [[4, 21, 8, 30], [20, 13, 25, 20]], B: [[56, 21, 60, 30], [39, 12, 44, 20]] },
      danger: [[3, 21, 15, 41], [51, 21, 62, 42], [27, 26, 39, 39]],
      defSpawnFor: { A: [[26, 4], [27.5, 6.5], [28, 3]], B: [[38, 4], [37.5, 5], [37, 3]], mid: [[27.5, 9.5], [28.5, 5], [33, 5]] },
    },
  },

  // 雾林站在 03_map_mist.js：由编辑器的 tools/editor/maps/mist.json 转出来
};

// 当前地图（对局开始前可以切换）。下面这些对象在切图时就地改写，所以别处可以直接引用。
let MAP = null, MAP_ID = '', MAP_NAME = '';
const ZONES = [], ZK = {}, SITES = {}, MID = {}, ATK_SPAWN = [], DEF_SPAWN = [], CONTROL = {}, SAVE_SPOTS = {};
const clearObj = o => { for (const k of Object.keys(o)) delete o[k]; };
// 地图编辑器做的图用 rows / zoneRows 逐格写（各 54 行、每行 64 个字）：地形见 ROW_CH，区域是 ZROW_CH 里的第几个字就是 zones 里的第几个
const ROW_CH = '.#x-', ZROW_CH = '0123456789abcdefghijklmnopqrstuv';
function applyMapData(id) {
  MAP_ID = MAPS[id] ? id : 'port'; MAP = MAPS[MAP_ID]; MAP_NAME = MAP.name;
  grid.fill(T_WALL); plantZ.fill(0); zoneOf.fill(-1); spawnZ.fill(0);
  for (const r of MAP.floors) carve(r[0], r[1], r[2], r[3]);
  for (const r of MAP.covers) carve(r[0], r[1], r[2], r[3], r[4]);
  if (MAP.rows) MAP.rows.forEach((s, y) => { for (let x = 0; x < MW; x++) grid[y * MW + x] = ROW_CH.indexOf(s[x]); });
  markRect(plantZ, ...MAP.plant.A, 1); markRect(plantZ, ...MAP.plant.B, 2);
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
  clearObj(SITES); Object.assign(SITES, MAP.sites());
  clearObj(MID); Object.assign(MID, MAP.mid());
  ATK_SPAWN.length = 0; ATK_SPAWN.push(...MAP.atkSpawn());
  DEF_SPAWN.length = 0; DEF_SPAWN.push(...MAP.defSpawn());
  clearObj(CONTROL); Object.assign(CONTROL, MAP.control());
  clearObj(SAVE_SPOTS); Object.assign(SAVE_SPOTS, MAP.save());
}
applyMapData(typeof MAP_SEL !== 'undefined' ? MAP_SEL : 'port');
function zoneAt(x, y) {
  const xi = x | 0, yi = y | 0;
  if (xi < 0 || yi < 0 || xi >= MW || yi >= MH) return null;
  const z = zoneOf[yi * MW + xi];
  return z < 0 ? null : ZONES[z];
}
const zoneName = (x, y) => { const z = zoneAt(x, y); return z ? z.n : '通道'; };
const inRect = (p, r) => p.x >= r[0] && p.x < r[2] && p.y >= r[1] && p.y < r[3];
const isPlantable = (x, y) => plantZ[(y | 0) * MW + (x | 0)];
