// ======================= 配置数据（可自由修改） =======================
// 武器：rate 每秒射速，eff 有效距离（格），acc 首发精度，recoil 连发散布，runPen 跑动射击精度系数
// 用枪偏好：sniper 坚持狙 · rifle 残局/近距离爱步枪、不捡狙 · flex 看情况
const PREF_NAMES = { sniper: '坚持狙', rifle: '残局爱步枪', flex: '看情况' };
const prefName = d => d.pref === 'rifle' && d.role !== 'awp' ? '只用步枪' : PREF_NAMES[d.pref || 'flex'];
const WEAPONS = {
  pistol: { name: '短铳', price: 0, type: 'pistol', rate: 6.5, mag: 12, reserve: 24, reload: 1.6, body: 26, head: 78, eff: 15, acc: 0.8, recoil: 0.35, runPen: 0.45, falloff: 0.85 },
  sentry: { name: '哨兵', price: 500, type: 'pistol', rate: 6.5, mag: 15, reserve: 30, reload: 1.6, body: 30, head: 105, eff: 17, acc: 0.85, recoil: 0.3, runPen: 0.45, falloff: 0.85 },
  magnum: { name: '左轮', price: 800, type: 'pistol', rate: 3.6, mag: 6, reserve: 12, reload: 2.2, body: 55, head: 159, eff: 22, acc: 0.86, recoil: 0.7, runPen: 0.3, falloff: 0.9 },
  viper: { name: '毒蛇', price: 1600, type: 'smg', rate: 14, mag: 30, reserve: 30, reload: 2.2, body: 27, head: 67, eff: 14, acc: 0.8, recoil: 0.17, runPen: 0.55, falloff: 0.85 },
  falcon: { name: '猎隼', price: 2900, type: 'rifle', rate: 9.5, mag: 25, reserve: 25, reload: 2.4, body: 40, head: 156, eff: 30, acc: 0.9, recoil: 0.27, runPen: 0.2, falloff: 1 },
  longbow: { name: '长弓', price: 4700, type: 'sniper', rate: 0.8, mag: 5, reserve: 5, reload: 3.2, body: 150, head: 255, eff: 80, acc: 0.92, recoil: 1.5, runPen: 0.06, falloff: 1 },
};
const ARMOR = { light: { v: 25, price: 400 }, heavy: { v: 50, price: 1000 } };

const UTIL = {
  smoke: { name: '烟雾', r: 2.6, dur: 12 },
  flash: { name: '闪光', range: 17, blind: 1.3 },
  molly: { name: '燃烧', r: 2.4, dur: 7, dps: 30 },
  recon: { name: '侦察', r: 11 },
  wire: { name: '绊线' },
  dash: { name: '疾冲', dur: 0.7, mult: 1.9 },
};

// 原创角色定位与技能
const ROLES = {
  entry: { name: '突破手', util: { flash: 2, dash: 1 } },
  ctrl: { name: '控场者', util: { smoke: 3 } },
  init: { name: '侦察者', util: { recon: 1, flash: 1 } },
  sent: { name: '哨卫', util: { molly: 1, wire: 1 } },
  awp: { name: '狙击手', util: { flash: 1, smoke: 1 } },
};

// 选手属性 0-100：aimS 静态瞄准（架枪首发） / aimD 动态瞄准（拉枪、甩枪、打移动目标） / stop 急停 / reaction 反应 / sense 意识 / util 道具 / comp 心态 / aggr 侵略性 / team 团队 / disc 纪律（该静步时不乱跑、不冲动乱拉）
const TEAMS = [
  {
    name: '星潮', tag: 'STR', comm: 82, color: '#2f7de1', light: '#8fbaf2', dark: '#1d4f91',
    players: [
      { name: '夜航', role: 'entry', aimS: 80, aimD: 90, stop: 90, reaction: 88, sense: 70, util: 62, comp: 72, aggr: 86, team: 66, pref: 'flex', disc: 60 },
      { name: '雾隐', role: 'ctrl', aimS: 74, aimD: 70, stop: 74, reaction: 74, sense: 88, util: 90, comp: 80, aggr: 40, team: 88, pref: 'flex', disc: 86 },
      { name: '鹰眼', role: 'init', aimS: 78, aimD: 80, stop: 80, reaction: 80, sense: 82, util: 84, comp: 75, aggr: 55, team: 82, pref: 'flex', disc: 76 },
      { name: '磐石', role: 'sent', aimS: 84, aimD: 68, stop: 72, reaction: 76, sense: 85, util: 78, comp: 88, aggr: 30, team: 80, pref: 'flex', disc: 90 },
      { name: '孤星', role: 'awp', aimS: 93, aimD: 80, stop: 82, reaction: 86, sense: 78, util: 60, comp: 84, aggr: 50, team: 70, pref: 'sniper', disc: 78 },
    ],
  },
  {
    name: '铁鸦', tag: 'IRK', comm: 68, color: '#e5553a', light: '#f4a28f', dark: '#9a3220',
    players: [
      { name: 'Blaze', role: 'entry', aimS: 82, aimD: 92, stop: 88, reaction: 90, sense: 66, util: 58, comp: 66, aggr: 92, team: 62, pref: 'rifle', disc: 52 },
      { name: 'Hush', role: 'ctrl', aimS: 76, aimD: 72, stop: 74, reaction: 72, sense: 84, util: 88, comp: 78, aggr: 42, team: 86, pref: 'flex', disc: 82 },
      { name: 'Scout', role: 'init', aimS: 80, aimD: 82, stop: 80, reaction: 82, sense: 80, util: 82, comp: 72, aggr: 60, team: 80, pref: 'flex', disc: 72 },
      { name: 'Warden', role: 'sent', aimS: 85, aimD: 70, stop: 74, reaction: 78, sense: 86, util: 80, comp: 86, aggr: 34, team: 82, pref: 'flex', disc: 88 },
      { name: 'Ghost', role: 'awp', aimS: 90, aimD: 84, stop: 84, reaction: 88, sense: 76, util: 62, comp: 80, aggr: 55, team: 72, pref: 'rifle', disc: 70 },
    ],
  },
];

const RULES = {
  buyTime: 6, roundTime: 100, spikeTime: 45, endTime: 4,
  plantTime: 4, defuseTime: 7, defuseHalf: 3.5, blastR: 9,
  winTo: 13, halfRounds: 12,
  startMoney: 800, otMoney: 5000, maxMoney: 9000,
  winBonus: 3000, lossBonus: [1900, 2400, 2900], killBonus: 200, plantBonus: 300, saveBonus: 1000,
  runSpeed: 3.3, walkSpeed: 1.75, stepRadius: 16,
};
