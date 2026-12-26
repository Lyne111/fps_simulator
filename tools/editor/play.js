// 批量试打：整场对局放在后台线程里跑，这个文件和游戏核心、doc.js 一起进线程。页面里只用下面的 Trial
function playWorker() {
  const o = { stuck: [], death: [] }, r1 = v => Math.round(v * 10) / 10;
  // 卡住和阵亡的位置：包一层游戏自己的函数，只记不改
  const pu = playerUpdate; playerUpdate = function (p, ...a) {
    const n = G.stuck, v = pu(p, ...a);
    if (G.stuck > n) { const t = p.task && p.task.pos; o.stuck.push({ x: r1(p.x), y: r1(p.y), who: p.name, atk: p.team === G.atk, round: G.round, sec: Math.round(G.t), to: t ? [r1(t.x), r1(t.y)] : null, what: String((p.task || {}).label || '') }); }
    return v;
  };
  const kl = kill; kill = function (v, ...a) { o.death.push([r1(v.x), r1(v.y), v.team === G.atk ? 1 : 0]); return kl(v, ...a); };
  onmessage = e => {
    const m = e.data;
    if (m.doc) { MAPS.edit = toGame(m.doc); loadMap('edit'); return; }
    o.stuck = []; o.death = []; newMatch(m.seed); let r = 0;
    while (G.phase !== 'over') { step(); if (G.round !== r) { r = G.round; postMessage({ seed: m.seed, round: r }); } }
    const c = { n: 0, win: 0, plant: 0, time: 0 }; for (const x of G.rs) { c.n++; if (x.atkWin) c.win++; if (x.planted) c.plant++; if (x.reason === 'time') c.time++; }
    postMessage({ seed: m.seed, done: true, ...c, stuck: o.stuck.map(s => ({ ...s, seed: m.seed })), death: o.death });
  };
}
// 同一张图、同样的种子每次结果都一样；再打就接着用后面的种子
const Trial = {
  W: [], on: false, key: '', want: 0, todo: [], live: {}, got: [], err: '', t0: 0, spent: 0,
  keyOf: d => JSON.stringify([d.rows, d.zoneRows, d.zones.map(z => z.k), d.plant, d.front, d.gaps, d.contest, d.atkSpawn, d.defSpawn, d.sites, d.mid, d.control, d.save, d.nav]),
  start(d, n, src, tick) {
    const k = this.keyOf(d); if (k !== this.key) { this.got = []; this.key = k; this.spent = 0; }
    const from = this.got.length ? Math.max(...this.got.map(g => g.seed)) + 1 : 1;
    this.todo = Array.from({ length: n }, (_, i) => from + i); this.want = n; this.live = {}; this.err = ''; this.on = true; this.t0 = Date.now(); this.base = this.got.length;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), many = Math.max(1, Math.min(4, n, (navigator.hardwareConcurrency || 4) - 1));
    const bad = m => { this.stop(); this.err = m; tick(); };
    try {
      for (let i = 0; i < many; i++) {
        const w = new Worker(url), next = () => { const s = this.todo.shift(); if (s !== undefined) { this.live[s] = 0; w.postMessage({ seed: s }); } else if (!Object.keys(this.live).length) { this.stop(); } };
        w.onmessage = e => { const m = e.data; if (!this.W.includes(w)) return; if (m.done) { delete this.live[m.seed]; this.got.push(m); this.got.sort((a, b) => a.seed - b.seed); next(); } else this.live[m.seed] = m.round; tick(); };
        w.onerror = e => bad('试打出错，已停下：' + (e.message || '后台线程开不起来'));
        this.W.push(w); w.postMessage({ doc: d }); next();
      }
    } catch (e) { bad('这个浏览器不让在后台跑：' + e.message); }
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  },
  stop() { this.W.forEach(w => w.terminate()); this.W = []; if (this.on) this.spent += Date.now() - this.t0; this.on = false; this.live = {}; this.todo = []; },
  sum() { const o = { m: this.got.length, n: 0, win: 0, plant: 0, time: 0, stuck: [], death: [] }; for (const g of this.got) { for (const k of ['n', 'win', 'plant', 'time']) o[k] += g[k]; o.stuck.push(...g.stuck); o.death.push(...g.death); } return o; },
};
