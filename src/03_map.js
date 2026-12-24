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
  port: {
    name: '赤砂港', desc: '两个包点在北侧两角，中路纵贯地图，A大、B大沿外侧，窗口/车库横向连接',
    floors: [
      [25, 2, 39, 8],
      [14, 3, 25, 7],
      [1, 6, 20, 21],
      [39, 3, 50, 7],
      [44, 6, 62, 21],
      [25, 8, 29, 12],
      [26, 12, 38, 21],
      [20, 14, 26, 18],
      [38, 14, 44, 18],
      [29, 21, 35, 35],
      [35, 31, 40, 35],
      [36, 35, 40, 40],
      [26, 38, 38, 44],
      [24, 44, 40, 51],
      [5, 21, 9, 26],
      [4, 26, 11, 42],
      [4, 42, 24, 48],
      [55, 21, 59, 26],
      [53, 26, 60, 42],
      [40, 42, 60, 48],
      [11, 32, 29, 35],
      [40, 32, 53, 35],
    ],
    covers: [
      [9, 10, 13, 14, T_WALL], // v11.3 A 点中央大块（变电房），把包点分成左右两半
      [16, 8, 18, 10, T_CRATE],
      [4, 17, 6, 19, T_CRATE],
      [13, 17, 16, 18, T_CRATE],
      // v11.3 B 点横墙（两格厚），中间和两端留缺口，把包点分成前区/后区
      [47, 12, 51, 14, T_WALL], [54, 12, 59, 14, T_WALL],
      [46, 8, 48, 10, T_CRATE],
      [58, 17, 60, 19, T_CRATE],
      [48, 17, 51, 18, T_CRATE],
      [27, 15, 29, 17, T_CRATE],
      [35, 15, 37, 17, T_CRATE],
      // v9：中路高台中间一堵墙（挡住两条连廊所在的那几行），A 点和 B 点不再隔着高台直线对枪；北侧留通道给防守转点
      [31, 14, 33, 19, T_WALL],
      // v9：防守出生南沿加墙，切断 A 点—出生—B 点沿北墙的一条直线
      [29, 6, 39, 8, T_WALL],
      [31, 4, 33, 6, T_CRATE], // 出生中间的箱子：挡住 A 点斜看 B 后巷
      // v9 A 点：后排大箱子组、连廊入口内侧柱子、下包区东南侧矮墙 → 入口柱子 / 中心箱子 / 后排箱子三层角度
      [7, 7, 9, 9, T_CRATE],
      [17, 12, 18, 13, T_WALL],
      [15, 15, 17, 16, T_CRATE],
      // v9 B 点（和 A 不对称）：L 形矮墙、后排箱子、靠连廊的单箱
      [53, 16, 56, 17, T_CRATE], [55, 17, 56, 19, T_CRATE],
      [51, 7, 53, 9, T_CRATE],
      [29, 29, 31, 31, T_CRATE],
      [30, 40, 34, 41, T_LOW],
      [9, 35, 11, 37, T_CRATE],
      [53, 35, 55, 37, T_CRATE],
      [14, 44, 16, 46, T_CRATE],
      [48, 44, 50, 46, T_CRATE],
    ],
    plant: { A: [5, 8, 17, 17], B: [48, 8, 59, 18] },
    spawnRects: { atk: [24, 44, 40, 51], def: [25, 2, 39, 8] },
    zones: [
  { k: 'Asite', n: 'A点', r: [1, 6, 20, 21] },
  { k: 'Aback', n: 'A后巷', r: [14, 3, 25, 7] },
  { k: 'Alink', n: 'A小', r: [20, 14, 26, 18] },
  { k: 'Amain', n: 'A大', r: [4, 21, 11, 42] },
  { k: 'Alobby', n: 'A大外', r: [4, 42, 24, 48] },
  { k: 'Awin', n: 'A窗口', r: [11, 32, 29, 35] },
  { k: 'Bsite', n: 'B点', r: [44, 6, 62, 21] },
  { k: 'Bback', n: 'B后巷', r: [39, 3, 50, 7] },
  { k: 'Blink', n: 'B小', r: [38, 14, 44, 18] },
  { k: 'Bmain', n: 'B大', r: [53, 21, 60, 42] },
  { k: 'Blobby', n: 'B大外', r: [40, 42, 60, 48] },
  { k: 'Bgar', n: 'B车库', r: [40, 32, 53, 35] },
  { k: 'midtop', n: '中路高台', r: [26, 8, 38, 21] },
  { k: 'mid', n: '中路', r: [29, 21, 40, 40] },
  { k: 'midbot', n: '中路底', r: [26, 38, 38, 44] },
  { k: 'dspawn', n: '防守出生', r: [25, 2, 39, 8] },
  { k: 'aspawn', n: '进攻出生', r: [24, 44, 40, 51] },
    ],
    sites: () => ({
  A: {
    key: 'A', zone: 'Asite', rect: [1, 6, 20, 21], center: P(11, 15.5),
    entries: {
      main: { choke: P(7, 21.5), staging: P(7.5, 30.5), flash: P(7.5, 18), name: 'A大', defSmoke: P(7, 25), dir: P(0, 1) },
      link: { choke: P(20.2, 16), staging: P(31.5, 24.5), flash: P(17.5, 15.5), name: 'A小', defSmoke: P(23.5, 16), dir: P(1, 0) },
    },
    smokes: { back: P(19.5, 5), link: P(21.5, 16) },
    retake: [P(24.5, 15.5), P(22.5, 4.5)],
    recon: P(11, 15.5),
    approach: ['Asite', 'Amain', 'Alobby', 'Alink'],
    plantSpots: [P(8, 15), P(14.5, 10), P(7, 10.5), P(14, 15.5)],
    forward: { pos: P(7, 23), aim: P(7.5, 36) },
  },
  B: {
    key: 'B', zone: 'Bsite', rect: [44, 6, 62, 21], center: P(53, 12.5),
    entries: {
      main: { choke: P(57, 21.5), staging: P(56.5, 30.5), flash: P(56.5, 18), name: 'B大', defSmoke: P(57, 25), dir: P(0, 1) },
      link: { choke: P(43.8, 16), staging: P(32.5, 24.5), flash: P(46.5, 15.5), name: 'B小', defSmoke: P(40.5, 16), dir: P(-1, 0) },
    },
    smokes: { back: P(44.5, 5), link: P(42.5, 16) },
    retake: [P(39.5, 15.5), P(41.5, 4.5)],
    recon: P(53, 13.5),
    approach: ['Bsite', 'Bmain', 'Blobby', 'Blink'],
    plantSpots: [P(51, 15.5), P(56, 10), P(50.5, 10.5), P(56.5, 15.5)],
    forward: { pos: P(57, 23), aim: P(56.5, 36) },
  },
}),
    mid: () => ({ choke: P(32, 21.5), dir: P(0, 1), forward: { pos: P(32, 25.5), aim: P(32, 40) } }),
    atkSpawn: () => [P(28, 47.5), P(30, 48.5), P(32, 47.5), P(34, 48.5), P(36, 47.5)],
    defSpawn: () => [P(27.5, 4.5), P(29.5, 5.5), P(32, 2.8), P(34.5, 5.5), P(36.5, 4.5)],
    control: () => ({
  Amain: { pos: P(7.5, 33.5), aim: P(7, 22) },
  mid: { pos: P(32.5, 32), aim: P(32, 21) },
  Bmain: { pos: P(56.5, 33.5), aim: P(57, 22) },
  Awin: { pos: P(19.5, 33.5), aim: P(29, 33.5) },
  Bgar: { pos: P(49.5, 33.5), aim: P(40, 33.5) },
}),
    save: () => ({ atk: [P(6, 46), P(58, 46), P(27, 49.5), P(38, 49.5)], def: [P(26, 3), P(37, 3), P(15, 4), P(48, 4)] }),
    nav: {
      holds: {
        A: { main: { rects: [[1, 6, 20, 21]], avoid: [[4, 26, 11, 42]] }, link: { rects: [[1, 6, 20, 21]], avoid: [[26, 12, 38, 21]] }, both: [[4, 26, 11, 42], [26, 12, 38, 21]] },
        B: { main: { rects: [[44, 6, 62, 21]], avoid: [[53, 26, 60, 42]] }, link: { rects: [[44, 6, 62, 21]], avoid: [[26, 12, 38, 21]] }, both: [[53, 26, 60, 42], [26, 12, 38, 21]] },
        mid: { rects: [[26, 8, 38, 21]], avoid: [[29, 25, 40, 40]] },
      },
      ctrl: {
        Amain: { hold: [[4, 26, 11, 42], [7, 23.5], [[1, 6, 20, 26]], 4, 13], deep: [[4, 24, 11, 30], [7, 21.5], [[1, 6, 20, 21]], 2, 8], name: 'A大' },
        Bmain: { hold: [[53, 26, 60, 42], [57, 23.5], [[44, 6, 62, 26]], 4, 13], deep: [[53, 24, 60, 30], [57, 21.5], [[44, 6, 62, 21]], 2, 8], name: 'B大' },
        mid: { hold: [[29, 27, 40, 40], [31.5, 25], [[26, 8, 38, 26]], 4, 13], deep: [[29, 24, 40, 30], [31.5, 21.5], [[26, 8, 38, 21]], 2, 8], name: '中路' },
        Awin: { hold: [[11, 31, 28, 35], [29.5, 33], [[29, 26, 40, 40]], 4, 14], name: 'A窗口' },
        Bgar: { hold: [[40, 31, 53, 35], [39.5, 33.5], [[29, 21, 40, 40]], 4, 14], name: 'B车库' },
      },
      clearExtra: { A: [[4.5, 19.5], [18.5, 19.5], [18.5, 7]], B: [[59.5, 7.5], [45, 19.5], [45, 7]] },
      ppRects: { A: [[4, 21, 11, 30], [12, 8, 26, 20]], B: [[53, 21, 60, 30], [38, 8, 52, 20]] },
      danger: [[4, 27, 11, 42], [53, 27, 60, 42], [29, 26, 40, 40]],
      defSpawnFor: { A: [[26, 4], [26.5, 6.5], [28, 3]], B: [[38, 4], [37.5, 6.5], [36, 3]], mid: [[27.5, 9.5], [31, 5], [33, 5]] },
    },
  },

  mist: {
    name: '雾林站', desc: '包点不对称：A 点在西北，从西侧长廊或斜坡楼梯进（斜坡有矮墙窗口和一道窄门通庭院）；B 点在东侧，只有窄隧道和绕行侧廊；中间是开阔庭院，防守方有北侧回廊连通两点',
    floors: [
      [28, 2, 43, 8],   // 防守出生
      [16, 3, 28, 8],   // A 后巷
      [12, 8, 27, 22],  // A 点
      [27, 11, 29, 15], // A 点 → 北回廊
      [29, 8, 41, 17],  // 北回廊（中路高台）
      [32, 17, 35, 21], // 中路窄道（拐弯，挡住两边出生点的直线视野）
      [35, 19, 39, 24],
      [26, 24, 39, 36], // 中央庭院
      [41, 11, 48, 14], // 北回廊 → B 后巷
      [41, 15, 45, 18], // 北回廊 → B 点西北角（防守近路）
      [43, 4, 48, 8],   // 出生 → B 后巷
      [48, 6, 53, 17],  // B 后巷
      [44, 17, 62, 32], // B 点
      [40, 24, 42, 37], // B 侧廊（从车库北上绕进 B 点）
      [42, 24, 44, 27], // B 侧廊 → B 点
      [52, 32, 55, 36], // B 隧道（窄，中间错开一次，大厅看不到点内）
      [55, 35, 58, 41],
      [51, 40, 58, 46], // B 隧道口
      [38, 44, 58, 50], // B 大厅
      [20, 44, 38, 51], // 进攻出生
      [27, 36, 35, 44], // 庭院南口
      [36, 36, 40, 41], // 庭院 → 车库
      [40, 37, 51, 41], // B 车库
      [4, 20, 9, 44],   // A 长廊
      [4, 12, 10, 20],  // A 长廊尽头
      [10, 15, 12, 17], // A 长廊 → A 点（窄口）
      [4, 42, 20, 48],  // A 大厅
      [20, 22, 24, 32], // A 楼梯（从 A 斜坡上来）
      [9, 36, 15, 39],  // A 斜坡（之字形）
      [13, 34, 19, 37],
      [17, 32, 26, 35],
    ],
    covers: [
      [21, 16, 23, 18, T_CRATE], [13, 19, 15, 21, T_CRATE], [19, 9, 22, 10, T_CRATE], [24, 19, 26, 20, T_CRATE],
      [48, 20, 50, 22, T_CRATE], [52, 28, 54, 30, T_CRATE], [58, 18, 60, 20, T_CRATE], [46, 27, 48, 28, T_CRATE],
      [29, 27, 31, 29, T_CRATE], [35, 30, 37, 32, T_CRATE], [31, 33, 34, 34, T_LOW],
      [33, 11, 35, 13, T_CRATE], [38, 14, 40, 15, T_LOW],
      // v9：北回廊里两段错开的墙，A 点出口到 B 后巷/B 近路成 S 形，切断两点之间的直线
      [31, 12, 33, 17, T_WALL], [36, 8, 38, 14, T_WALL],
      [35, 5, 37, 8, T_CRATE], // 出生南侧的箱子：挡住 A 点斜看 B 后巷
      // v9 A 点：中间一根柱子、下包区南侧矮墙、东出口旁的箱子
      // v11.3 A 点横墙（两格厚），西端、中间、东端留缺口：前区（长廊/楼梯进来）和后区（后巷/北回廊）分开
      [14, 12, 19, 14, T_WALL], [22, 12, 25, 14, T_WALL], [17, 15, 19, 16, T_CRATE], [25, 15, 27, 16, T_CRATE],
      // v9 B 点：西侧柱子、中间横箱、南侧矮墙
      [45, 21, 46, 22, T_WALL], [51, 22, 55, 26, T_WALL], // v11.3 B 点中央大块
      [49, 26, 51, 27, T_CRATE],
      [4, 30, 6, 32, T_CRATE], [25, 32, 26, 34, T_LOW], [21, 28, 23, 30, T_CRATE], [50, 43, 52, 45, T_CRATE], [14, 44, 16, 46, T_CRATE], [44, 46, 46, 48, T_CRATE],
    ],
    plant: { A: [15, 10, 25, 19], B: [47, 19, 58, 29] },
    spawnRects: { atk: [20, 44, 38, 51], def: [28, 2, 43, 8] },
    zones: [
      { k: 'Asite', n: 'A点', r: [12, 8, 27, 22] },
      { k: 'dspawn', n: '防守出生', r: [28, 2, 43, 8] },
      { k: 'Aback', n: 'A后巷', r: [16, 3, 28, 8] },
      { k: 'Alink', n: 'A楼梯', r: [20, 22, 24, 32] },
      { k: 'Amain', n: 'A长廊', r: [3, 12, 12, 42] },
      { k: 'Alobby', n: 'A大厅', r: [3, 42, 20, 49] },
      { k: 'Awin', n: 'A斜坡', r: [9, 31, 26, 40] },
      { k: 'Bsite', n: 'B点', r: [44, 17, 62, 32] },
      { k: 'Bback', n: 'B后巷', r: [41, 4, 54, 17] },
      { k: 'Bshort', n: 'B近路', r: [41, 15, 44, 18] },
      { k: 'Blink', n: 'B侧廊', r: [40, 23, 44, 37] },
      { k: 'Bmain', n: 'B隧道', r: [51, 32, 58, 44] },
      { k: 'Blobby', n: 'B大厅', r: [38, 44, 59, 51] },
      { k: 'Bgar', n: 'B车库', r: [36, 36, 51, 42] },
      { k: 'midtop', n: '北回廊', r: [27, 8, 41, 18] },
      { k: 'mid', n: '中央庭院', r: [26, 18, 40, 36] },
      { k: 'midbot', n: '庭院南口', r: [26, 36, 36, 44] },
      { k: 'aspawn', n: '进攻出生', r: [20, 44, 38, 51] },
    ],
    sites: () => ({
      A: {
        key: 'A', zone: 'Asite', rect: [12, 8, 27, 22], center: P(19.5, 15),
        entries: {
          main: { choke: P(11, 16), staging: P(6.5, 26), flash: P(15, 16), name: 'A长廊', defSmoke: P(8, 16), dir: P(-1, 0) },
          link: { choke: P(22, 22.5), staging: P(22.5, 34), flash: P(22, 19), name: 'A楼梯', defSmoke: P(22, 25.5), dir: P(0, 1) },
        },
        smokes: { back: P(23, 9), link: P(27.5, 13) },
        retake: [P(30, 13.5), P(22, 5.5)],
        recon: P(19.5, 14.5),
        approach: ['Asite', 'Amain', 'Alobby', 'Alink'],
        plantSpots: [P(16.5, 16.5), P(23, 10.5), P(18, 17.5), P(24, 17)],
        forward: { pos: P(6.5, 22), aim: P(6.5, 36) },
      },
      B: {
        key: 'B', zone: 'Bsite', rect: [44, 17, 62, 32], center: P(53, 27.5),
        entries: {
          main: { choke: P(53.5, 32.5), staging: P(55, 44), flash: P(53.5, 28), name: 'B隧道', defSmoke: P(53.5, 35.5), dir: P(0, 1) },
          link: { choke: P(43.2, 25.5), staging: P(41, 39), flash: P(48, 25.5), name: 'B侧廊', defSmoke: P(41, 29), dir: P(-1, 0) },
        },
        smokes: { back: P(50.5, 18.5), link: P(47, 24.5) },
        retake: [P(50.5, 12), P(45, 12.5)],
        recon: P(53, 27.5),
        approach: ['Bsite', 'Bmain', 'Blobby', 'Blink'],
        plantSpots: [P(50, 23), P(54, 21), P(51, 27.5), P(55.5, 27)],
        forward: { pos: P(53.5, 34.5), aim: P(56.5, 40) },
      },
    }),
    mid: () => ({ choke: P(33.5, 17.5), dir: P(0, 1), forward: { pos: P(37, 22), aim: P(33, 33) } }),
    atkSpawn: () => [P(24, 47.5), P(26, 48.5), P(28, 47.5), P(30, 48.5), P(32, 47.5)],
    defSpawn: () => [P(31, 4.5), P(33, 5.5), P(35, 4.5), P(37, 5.5), P(39, 4.5)],
    control: () => ({
      Amain: { pos: P(6.5, 32), aim: P(6.5, 20) },
      mid: { pos: P(33, 30), aim: P(33.5, 18) },
      Bmain: { pos: P(54, 44.5), aim: P(56.5, 37) },
      Awin: { pos: P(14, 37.5), aim: P(25, 33.5) },
      Bgar: { pos: P(46, 39), aim: P(38, 38.5) },
    }),
    save: () => ({ atk: [P(5, 46), P(56, 48), P(22, 49.5), P(36, 49.5)], def: [P(29, 3), P(42, 3), P(17, 5), P(51, 7)] }),
    nav: {
      rally: { B: [[50.5, 12], [42.5, 16.5]] }, // 回防分两个方向：B 后巷 / B 近路（两个默认集合点都在后巷）
      holds: {
        A: { main: { rects: [[12, 8, 27, 22]], avoid: [[4, 12, 9, 20]] }, link: { rects: [[12, 8, 27, 22]], avoid: [[17, 32, 26, 35], [20, 27, 24, 32]] }, both: [[4, 24, 9, 42], [17, 32, 26, 35]] },
        B: { main: { rects: [[44, 17, 62, 32]], avoid: [[52, 34, 55, 36], [55, 35, 58, 41]] }, link: { rects: [[44, 17, 62, 32]], avoid: [[26, 24, 39, 36]] }, both: [[50, 38, 56, 46], [26, 24, 39, 36]] },
        mid: { rects: [[27, 8, 41, 17]], avoid: [[26, 24, 39, 36]] },
      },
      ctrl: {
        Amain: { hold: [[4, 22, 9, 42], [6.5, 19.5], [[4, 12, 27, 22]], 4, 13], deep: [[4, 12, 10, 20], [11, 16], [[12, 8, 27, 22]], 2, 8], name: 'A长廊' },
        Bmain: { hold: [[51, 40, 58, 46], [56.5, 37], [[44, 17, 61, 36]], 3, 10], deep: [[52, 33, 58, 41], [53.5, 32.5], [[44, 17, 62, 32]], 2, 6], name: 'B隧道' },
        mid: { hold: [[26, 24, 39, 36], [37, 24.5], [[27, 8, 41, 24]], 4, 13], deep: [[31, 17, 39, 26], [34.5, 19.5], [[27, 8, 41, 17]], 2, 8], name: '中央庭院' },
        Awin: { hold: [[9, 32, 26, 40], [26, 33.5], [[26, 24, 39, 36]], 4, 14], name: 'A斜坡' },
        Bgar: { hold: [[40, 37, 51, 41], [38.5, 38.5], [[26, 24, 39, 36]], 4, 14], name: 'B车库' },
      },
      clearExtra: { A: [[12.5, 8.5], [26.5, 21.5], [26.5, 8.5]], B: [[60.5, 17.5], [44.5, 31.5], [60.5, 31.5]] },
      ppRects: { A: [[4, 12, 12, 20], [20, 22, 24, 30]], B: [[50, 32, 56, 38], [40, 24, 44, 32]] },
      danger: [[4, 22, 9, 42], [50, 38, 56, 46], [26, 24, 39, 36]],
      defSpawnFor: { A: [[29, 4], [30, 6.5], [28.5, 3]], B: [[41, 4], [40, 6.5], [42, 3]], mid: [[33, 7], [35, 5], [37, 5]] },
    },
  },
};

// 当前地图（对局开始前可以切换）。下面这些对象在切图时就地改写，所以别处可以直接引用。
let MAP = null, MAP_ID = '', MAP_NAME = '';
const ZONES = [], ZK = {}, SITES = {}, MID = {}, ATK_SPAWN = [], DEF_SPAWN = [], CONTROL = {}, SAVE_SPOTS = {};
const clearObj = o => { for (const k of Object.keys(o)) delete o[k]; };
function applyMapData(id) {
  MAP_ID = MAPS[id] ? id : 'port'; MAP = MAPS[MAP_ID]; MAP_NAME = MAP.name;
  grid.fill(T_WALL); plantZ.fill(0); zoneOf.fill(-1); spawnZ.fill(0);
  for (const r of MAP.floors) carve(r[0], r[1], r[2], r[3]);
  for (const r of MAP.covers) carve(r[0], r[1], r[2], r[3], r[4]);
  markRect(plantZ, ...MAP.plant.A, 1); markRect(plantZ, ...MAP.plant.B, 2);
  markRect(spawnZ, ...MAP.spawnRects.atk, 1); markRect(spawnZ, ...MAP.spawnRects.def, 2);
  ZONES.length = 0; MAP.zones.forEach(z => ZONES.push({ ...z, r: z.r.slice() }));
  clearObj(ZK); ZONES.forEach((z, i) => { ZK[z.k] = i; });
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (grid[y * MW + x] === T_WALL) continue;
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
