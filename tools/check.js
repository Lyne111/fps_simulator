// node tools/check.js port|mist [场数] [起始种子] [--truth]
const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const dir = path.join(__dirname, '../src');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort();
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const all = files.map(read).join('\n');
assert.doesNotMatch(all, /Math\.random|\.(?:dl|prev)\b|\b(commBase|recvMul|siteThreat|holdOnLane)\b/);
const code = files.filter(f => /^0[1-8]_/.test(f)).map(read).join('\n');
// 扫描直接调用，排除成员方法、关键字、参数与局部声明。
const plain = code.replace(/\/\*[^]*?\*\/|\/\/[^\n]*|'[^'\n]*'|"[^"\n]*"/g, ' ');
const calls = [...plain.matchAll(/(?<![.\w$])([a-zA-Z_$][\w$]*)\s*\(/g)].map(m => m[1]);
const missing = [...new Set(calls)].filter(k => !(k in globalThis) &&
  !new RegExp('\\bfunction\\s+' + k + '\\s*\\(').test(plain) &&
  !/^(if|while|for|switch|catch|return|typeof|void|else|new|throw|function)$/.test(k) &&
  !new RegExp('(?:(?:const|let|var)\\s+|[, (])'+k+'\\s*(?:=[^=>]|[,)]|=>|\\([^)]*\\)\\s*\\{)').test(plain));
assert.deepEqual(missing, []);
const [,, map = 'port', count = 10, seed = 501] = process.argv;
const run = (body, ...args) => Function('M0','N','S0','SKIP','SPLIT',code+'\n'+body)(map,+count,+seed,...args);
// 用固定观测序列隔离报点逻辑，不让战术分支或种子变化掩盖重复计数。
run(`
loadMap(M0);
newMatch(S0);
const observer = byId(0), z = zIdx(SITES.A.center), pos = SITES.A.center;
const count = () => trackCount(0, observer.id, z);
const sound = (dx, kind, dt, err) => {
  G.time += dt;
  trackMove(0, observer.id, P(pos.x + dx, pos.y), z, false, err, kind);
};
sound(-2.4, 'heard', 0, 2.4);
sound(2.4, 'heard', 1/3, 2.4);
if (count().n !== 1 || count().ids.length) throw Error('同一串脚步分裂或被识别');
sound(1, 'heard', 0.05, 1.5);
if (count().n !== 2) throw Error('同时脚步被吞');
observer.spot[5] = { ...pos, vis: true };
trackMove(0, observer.id, 5, z, true);
for (let i = 0; i < 5; i++) sound(i % 2 ? 1 : -1, 'shot', 0.08, 1);
if (count().n !== 1 || count().ids[0] !== 5) throw Error('目击和枪响重复计数');
G.time += 3;
sound(-1, 'shot', 0, 1);
sound(1, 'shot', 0.08, 1);
if (count().n !== 1 || count().ids.length) throw Error('连发枪声分裂或继承过期目击');
// 在地图上找一对跨区且互通的相邻格。
let edge;
for (let y = 1; !edge && y < MH - 1; y++) for (let x = 1; x < MW - 2; x++) {
  const a = P(x + 0.5, y + 0.5), b = P(x + 1.5, y + 0.5);
  if (walk(x,y) && walk(x+1,y) && zIdx(a) >= 0 && zIdx(b) >= 0 && zIdx(a) !== zIdx(b)) { edge = [a, b]; break; }
}
G.time += 3;
for (const q of edge) boardHeard(0, q.x, q.y, observer.id, 1, 'shot');
if (G.board[0].last.get(zIdx(edge[0]))?.n !== 0 || trackCount(0, observer.id, zIdx(edge[1])).n !== 1)
  throw Error('跨区声源未撤回旧区');
`);
const iso = run(`
loadMap(M0);const t0=Date.now();
const sig=()=>{let n=0;const s=JSON.stringify([G.score,G.log.map(l=>l.msg+l.t),G.players.map(p=>[p.x,p.y,p.money,p.stats])]);for(let i=0;i<s.length;i++)n=(Math.imul(n,31)+s.charCodeAt(i))|0;return n>>>0;};
const run=s=>{simMatch(s);return sig();};
const a=run(501);const ms=Date.now()-t0;const m1={score:G.score,stuck:G.stuck,turn:G.turnBack};if(run(501)!==a) throw Error("重复种子不一致");run(502);const b=run(501);
return {map:M0,a,b,same:a===b,ms,m1};`);
console.log(iso);
assert(iso.same);
const metrics = run(`
loadMap(M0);
const c={rounds:0,atk:0,plant:0,time:0,stuck:0,ret:0,rev:0,tele:0,setTask:0,churn:0,churnDef:0,sameHold:0,burn:0,burnBlind:0,killRep:0,killNoContact:0,killZoneWrong:0,exact:0,exactWrong:0,ppN:0,ppHard:0,ticks:0};
c.holds = ['A','B'].map(k => {
  const H = HOLDS[k], stats = a => [a.length, a.filter(q => coverScore(q.x|0,q.y|0)>0).length];
  return [...stats(H.both.deep), ...stats(H.cross), H.off.main.length, H.off.link.length];
});
c.idAll = c.idShot = c.sureShotOnly = c.sure = 0;
const pushSeen=new WeakSet();
const bs=boardStep;boardStep=function(){for(const T of [0,1])for(const [id,l] of G.intel[T].ident)for(const q of l)if(!pushSeen.has(q)){pushSeen.add(q);c.idAll++;if(q.src==='shot'&&byId(q.by).alive)c.idShot++;}bs();};
const cc=conclude;conclude=function(t){const k=cc(t);if(k&&k.sure){c.sure++;if(k.pts.some(q=>q.src==='shot'))c.sureShotOnly++;}return k;};
const st0=setTask;setTask=function(p,t){const o=p.task;c.setTask++;const T0=p._tt;st0(p,t);if(p.task===t&&G.phase==='live'){if(o&&o.pos&&t&&t.pos&&o!==t&&G.time-(T0??-9)<1&&D(o.pos,t.pos)>2.5){c.churn++;if(p.team!==G.atk)c.churnDef++;}p._tt=G.time;}};
const pu=playerUpdate;playerUpdate=function(p){const x=p.x,y=p.y;pu(p);if(!p.alive||G.phase!=='live')return;const dx=p.x-x,dy=p.y-y,d=Math.hypot(dx,dy);if(d>0.6)c.tele++;
 // 折返：1.2 秒内移动方向反转超过 150 度且两段都走了 0.5 格以上
 if(!p._hx)p._hx=[];p._hx.push([p.x,p.y]);if(p._hx.length>36)p._hx.shift();
 if(p._hx.length===36&&G.time>(p._rv||0)){const a=p._hx[0],b=p._hx[17],e=p._hx[35];const u=[b[0]-a[0],b[1]-a[1]],v=[e[0]-b[0],e[1]-b[1]],lu=Math.hypot(...u),lv=Math.hypot(...v);if(lu>0.5&&lv>0.5&&(u[0]*v[0]+u[1]*v[1])/(lu*lv)<-0.87){c.rev++;p._rv=G.time+1.2;}}};
const hasB=typeof burnTrack==='function';
if(hasB){const bt=burnTrack;burnTrack=function(p){const o=p.burn;bt(p);if(p.burn&&p.burn!==o){c.burn++;const b=p.burn.by;if(!(p.spot[b]&&p.spot[b].vis)&&!(p.lastHitBy===b&&G.time-p.lastHitT<0.3))c.burnBlind++;}};
 const bk=boardKill;boardKill=function(t,src){if(src&&src.team!==t.team){c.killRep++;const k=contactsFor.length&&G.intel[t.team].c.get(src.id);if(!(t.spot[src.id]&&t.spot[src.id].vis))c.killNoContact++;}bk(t,src);};
 const bp=boardPush;boardPush=function(team,z,n,exact,ids,src,by){if(exact&&z>=0&&G.phase==='live'){c.exact++;const r=G.players.filter(e=>e.alive&&e.team!==team&&zIdx(e)===z).length;if(r!==n)c.exactWrong++;}return bp(team,z,n,exact,ids,src,by);};}
const pp=setupPostPlant;setupPostPlant=function(br,team,why){pp(br,team,why);for(const p of alive(team))if(p.task&&p.task.pos&&p.ppRole){c.ppN++;let q=0;for(const [dx,dy] of N8){const t=grid[((p.task.pos.y|0)+dy)*MW+(p.task.pos.x|0)+dx];if(t===T_WALL||t===T_CRATE)q++;}if(q)c.ppHard++;}};
for(let s=S0;s<S0+N;s++){simMatch(s);
  if (!G.over || !Object.values(G.v13.voice).every(Number.isFinite) ||
      G.players.some(p => ![p.x,p.y,p.hp,p.money,p.stats.dmg].every(Number.isFinite)))
    throw Error('异常比赛 '+s);
  c.rounds+=G.rs.length;for(const r of G.rs){c.atk+=r.atkWin;c.plant+=r.planted;c.time+=r.reason==='time';c.ret+=r.info.returns||0;}c.stuck+=G.stuck;c.ret+=G.turnBack||0;}
return c;`);
console.log(map, metrics);
const expected = map === 'port' ? [[3,3,6,4,0,1],[3,3,6,4,0,0]] : [[3,3,3,3,3,3],[5,3,4,4,3,0]];
assert.deepEqual(metrics.holds, expected);
assert.equal(metrics.tele, 0);
assert(metrics.stuck*100 <= metrics.rounds*0.5 && metrics.ret*100 <= metrics.rounds*3);
assert(metrics.ppN && metrics.ppHard >= metrics.ppN*(map==='port'?0.97:1));
if (process.argv.includes('--truth')) {
  assert.equal(metrics.idShot,0);
  const lines=code.split('\n');const SK=new Set();lines.forEach((l,i)=>{if(/^const (D|D2|ang|adiff|P|zIdx|los) =|^function (D|D2|ang|losGrid|zoneAt|inSiteArea|travelDist)\b/.test(l))SK.add(i+3);});

  const hits = run(`loadMap(M0);
const F=['x','y','aim','hp','armor','mag','ammo','reloadUntil','blindUntil','weapon','task','util','money','planting','defusing','plantProg','speed','stillT','tgtId','saving','intent','revealedUntil','path','trail'];
let OBS=-1,mute=false;const hit=new Map();
const visTo=(T,e)=>{for(const q of G.players)if(q._alive0&&q.team===T&&q.spot&&q.spot[e.id]&&q.spot[e.id].vis)return true;return false;};
const nm=newMatch;newMatch=function(s){nm(s);};
const inst=()=>{for(const p of G.players){if(p._i)continue;p._i=1;Object.defineProperty(p,'_alive0',{get(){return this.alive;}});for(const f of F){let v=p[f];Object.defineProperty(p,f,{enumerable:true,configurable:true,get(){if(OBS>=0&&!mute&&p.team!==OBS&&p.alive){mute=true;if(!visTo(OBS,p)){const ls=(new Error().stack||'').split('\\n').slice(2).map(l=>{const m=l.match(/<anonymous>:(\\d+):\\d+\\)?$/);return m?+m[1]:0;}).filter(x=>x&&x<SPLIT);const k=(ls.find(x=>!SKIP.has(x))||0)+' .'+f;hit.set(k,(hit.get(k)||0)+1);}mute=false;}return v;},set(x){v=x;}});}}};
const wrap=(nme,f,teamOf)=>function(...a){inst();const o=OBS;OBS=teamOf(...a);try{return f.apply(this,a);}finally{OBS=o;}};
attackTick=wrap('atk',attackTick,(b,t)=>t);defenseTick=wrap('def',defenseTick,(b,t)=>t);supportTick=wrap('sup',supportTick,t=>t);saveTick=wrap('sv',saveTick,t=>t);inferSavers=wrap('inf',inferSavers,t=>t);huntTick=wrap('hunt',huntTick,t=>t);blastTick=wrap('bl',blastTick,t=>t);
if(typeof commandTick==='function'){commandTick=wrap('cmd',commandTick,t=>t);selfReadTick=wrap('self',selfReadTick,(b,t)=>t);holdTick=wrap('hold',holdTick,t=>t);}
for(let s=501;s<501+N;s++){simMatch(s);}
return [...hit].sort((a,b)=>b[1]-a[1]);`, SK, lines.length+2);
  for (const [key,n] of hits) {
    const line = lines[parseInt(key)-3] || '';
    console.log(key,n,line);
    assert(line.includes('sureOK') || (key.endsWith('.stillT') && line.includes('stillT')));
  }
}
