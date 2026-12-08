'use strict';
// Dependency-free, server-authoritative two-player cooking race.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const admin = require('./admin.js');
const recipes = require('./recipes.json');
const R = Object.fromEntries(recipes.map(r => [r.id,r]));
const ingredients = new Set(recipes.flatMap(r => r.steps));
const names = ['단골손님','학생 손님','직장인 손님','여행객 손님','동네 친구','배고픈 손님','새로운 손님','가족 손님'];
const PORT = Number(process.env.PORT || 8787), TARGET=10, DURATION=150000, GRACE=20000;
const rooms = new Map();
const DIFFICULTIES={easy:{window:2},hard:{window:.8}};
const validDifficulty=v=>v==='easy'||v==='hard';
const html = fs.readFileSync(path.join(__dirname,'index.html'));
const adminHtml=fs.readFileSync(path.join(__dirname,'admin.html'));
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const blank=()=>({orderId:null,recipeId:null,steps:[],state:'idle',deadline:0,limit:0});
const err=(message,status=400)=>Object.assign(new Error(message),{status});
const player=(name)=>({token:crypto.randomBytes(24).toString('hex'),name,ready:false,left:false,streams:new Set(),lastSeen:Date.now(),game:null});
const active=p=>p&&!p.left;
const online=p=>active(p)&&p.streams.size>0;
const cleanName=n=>String(n||'').trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,16);
function newCode(){const abc='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code;do{code=Array.from({length:6},()=>abc[crypto.randomInt(abc.length)]).join('')}while(rooms.has(code));return code;}
function shuffled(a){a=[...a];for(let i=a.length-1;i>0;i--){let j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function makeDeck(r){const deck=[];while(deck.length<r.target)deck.push(...shuffled(recipes.map(x=>x.id)));return deck.slice(0,r.target);}
function feed(g,text,kind='',sound='click'){g.event={id:(g.event?.id||0)+1,text,kind,sound};}
function addOrder(g,deck){if(g.nextIndex>=deck.length||g.orders.length>=3)return;const slot=[0,1,2].find(i=>!g.orders.some(o=>o.slot===i));const index=g.nextIndex++;g.orders.push({id:index+1,recipeId:deck[index],slot,face:index%6,name:names[index%names.length],station:null});}
function newGame(deck){const g={money:0,rep:100,sold:0,combo:0,bestCombo:0,missed:0,burned:0,mistakes:0,orders:[],stations:Array.from({length:3},blank),selected:0,nextIndex:0,lastSaleAt:null,event:null};for(let i=0;i<3;i++)addOrder(g,deck);feed(g,`같은 주문 ${deck.length}접시! 주문서를 눌러 조리를 시작하세요.`,'good','start');return g;}
function finish(r,winner,reason,now=Date.now()){if(r.phase==='finished')return;r.phase='finished';r.winner=winner;r.reason=reason;r.finishedAt=now;r.touched=now;for(const p of r.players) p.ready=false;}
function start(r,now){r.deck=makeDeck(r);r.phase='countdown';r.startAt=now+4000;r.endAt=r.startAt+r.duration*1000;r.finishedAt=0;r.winner=null;r.reason='';r.round++;for(const p of r.players){p.game=newGame(r.deck);p.ready=false;}r.touched=now;}
function compare(r,now){const [a,b]=r.players;const ga=a.game,gb=b.game;if(ga.sold!==gb.sold)return ga.sold>gb.sold?0:1;if(ga.sold===0||ga.lastSaleAt===gb.lastSaleAt)return null;return ga.lastSaleAt<gb.lastSaleAt?0:1;}
function advance(r,now){if(r.phase==='countdown'||r.phase==='running'){
  const stale=r.players.map(p=>!active(p)||(!online(p)&&now-p.lastSeen>=GRACE));
  if(stale.some(Boolean)){finish(r,stale.every(Boolean)?null:(stale[0]?1:0),stale.every(Boolean)?'두 선수의 연결이 끊겼어요.':'상대방의 연결이 20초 이상 끊겼어요.',now);return;}
  if(r.phase==='countdown'){if(now<r.startAt)return;r.phase='running';}
  const limit=Math.min(now,r.endAt);
  for(const p of r.players){const g=p.game;for(const s of g.stations){if(s.state==='cooking'&&s.deadline<=limit){s.state='ready';s.limit=r.recipes[s.recipeId].window*DIFFICULTIES[r.difficulty].window;s.deadline+=s.limit*1000;feed(g,`${r.recipes[s.recipeId].name} 완성! 지금 판매하세요!`,'good','ready');}if(s.state==='ready'&&s.deadline<=limit){s.state='burnt';s.deadline=0;g.burned++;g.rep=clamp(g.rep-6,0,100);g.combo=0;feed(g,`${r.recipes[s.recipeId].name} 판매 시간을 놓쳤어요. 다시 만들어 주세요.`,'bad','bad');}}}
  if(now>=r.endAt)finish(r,compare(r,now),`제한 시간 ${r.duration}초가 종료되었습니다.`,r.endAt);
}}
function free(g,i){const s=g.stations[i],o=g.orders.find(o=>o.id===s.orderId);if(o)o.station=null;g.stations[i]=blank();}
function sell(r,p,i,now){const g=p.game,s=g.stations[i];if(s.state!=='ready'){feed(g,'아직 완성되지 않은 음식이에요.','bad','bad');return;}const o=g.orders.find(o=>o.id===s.orderId);if(!o)return;const ratio=clamp((s.deadline-now)/(s.limit*1000),0,1),bonus=ratio>=.55?500:ratio>=.22?200:0;g.combo++;g.bestCombo=Math.max(g.bestCombo,g.combo);const gain=r.recipes[s.recipeId].price+bonus+(g.combo>=3?Math.min(1000,(g.combo-2)*200):0);g.money+=gain;g.sold++;g.lastSaleAt=now;g.rep=clamp(g.rep+2,0,100);g.orders=g.orders.filter(x=>x.id!==o.id);g.stations[i]=blank();addOrder(g,r.deck);feed(g,`${r.recipes[s.recipeId].name} 판매 성공! ${g.sold}/${r.target}접시`,'good','serve');if(g.sold>=r.target)finish(r,r.players.indexOf(p),`${r.target}접시를 먼저 완성하고 판매했습니다!`,now);}
function action(r,p,b,now){advance(r,now);if(r.phase!=='running'||b.round!==r.round)throw err('현재 대결을 진행할 수 없어요.',409);const g=p.game;let i=b.i===undefined?g.selected:b.i;if(!Number.isInteger(i)||i<0||i>2)throw err('잘못된 조리대입니다.');let s=g.stations[i];switch(b.action){
  case 'select':g.selected=i;break;
  case 'assign':{const o=g.orders.find(x=>x.id===b.id);if(!o)break;if(o.station!==null){g.selected=o.station;if(g.stations[o.station].state==='ready')sell(r,p,o.station,now);break;}i=g.stations[g.selected].state==='idle'?g.selected:g.stations.findIndex(x=>x.state==='idle');if(i<0){feed(g,'모든 조리대가 사용 중이에요.','bad','bad');break;}g.selected=i;g.stations[i]={...blank(),orderId:o.id,recipeId:o.recipeId,state:'prep'};o.station=i;feed(g,`${i+1}번 조리대 · ${r.recipes[o.recipeId].name} 조리 시작!`,'good');break;}
  case 'ingredient':{if(typeof b.key!=='string'||!ingredients.has(b.key))throw err('잘못된 재료입니다.');g.selected=i;if(s.state!=='prep'){feed(g,'먼저 손님의 주문을 선택하세요.','bad','bad');break;}const recipe=r.recipes[s.recipeId];if(r.difficulty==='hard'){if(s.steps.length>=ingredients.size){feed(g,'재료가 너무 많아요. 마지막 재료를 빼 주세요.','bad','bad');break;}s.steps.push(b.key);feed(g,'재료 추가 완료. 준비되면 조리를 시작하세요.','good','add');break;}const next=recipe.steps[s.steps.length];if(!next){feed(g,'재료 준비 끝! 조리를 시작하세요.','good');break;}if(b.key!==next){g.mistakes++;g.combo=0;feed(g,'재료 순서를 확인하세요!','bad','bad');break;}s.steps.push(b.key);feed(g,s.steps.length===recipe.steps.length?'재료 준비 완료! 조리를 시작하세요.':'재료 추가 성공!','good','add');break;}
  case 'undo':if(r.difficulty==='hard'&&s.state==='prep'&&s.steps.length){s.steps.pop();feed(g,'마지막 재료를 뺐어요.','good','click');}break;
  case 'station':g.selected=i;if(s.state==='prep'){const recipe=r.recipes[s.recipeId];if(s.steps.length!==recipe.steps.length||!s.steps.every((k,j)=>k===recipe.steps[j])){if(r.difficulty==='hard'&&s.steps.length){s.steps=[];g.mistakes++;g.burned++;g.combo=0;g.rep=clamp(g.rep-5,0,100);feed(g,'조리 실패! 재료 또는 순서가 올바르지 않아요. 다시 도전하세요.','bad','bad');}else feed(g,'재료를 모두 준비하세요.','bad','bad');break;}s.state='cooking';s.limit=recipe.cook;s.deadline=now+s.limit*1000;feed(g,`${recipe.name} 조리 중!`,'good','start');}else if(s.state==='ready')sell(r,p,i,now);else if(s.state==='burnt'){free(g,i);feed(g,'조리대를 비웠어요. 같은 주문을 다시 만드세요.');}break;
  case 'serve':if(b.orderId!==undefined&&s.orderId!==b.orderId)throw err('해당 음식을 주문한 손님에게 판매하세요.');sell(r,p,i,now);break;
  case 'discard':if(s.state!=='idle'){if(s.state!=='burnt'&&s.steps.length){g.rep=clamp(g.rep-2,0,100);g.combo=0;}free(g,i);feed(g,'조리대를 비웠어요.');}break;
  default:throw err('지원하지 않는 동작입니다.');
}r.touched=now;}
function snapshot(r,p,now){const idx=r.players.indexOf(p),g=p.game,displayAt=r.phase==='finished'?Math.min(r.finishedAt,r.endAt||r.finishedAt):now;const remaining=r.startAt?clamp((r.endAt-Math.max(r.startAt,displayAt))/1000,0,r.duration):r.duration;return {code:r.code,difficulty:r.difficulty,phase:r.phase,round:r.round,you:idx,serverNow:now,startAt:r.startAt||0,endAt:r.endAt||0,finishedAt:r.finishedAt||0,target:r.target,duration:r.duration,recipes:Object.values(r.recipes),winner:r.winner,reason:r.reason||'',players:r.players.map(x=>({name:x.name,ready:x.ready,connected:online(x),left:x.left,sold:x.game?.sold||0,money:x.game?.money||0,burned:x.game?.burned||0,mistakes:x.game?.mistakes||0,lastSaleAt:x.game?.lastSaleAt||null})),game:g?{...g,remaining,elapsed:(r.duration)-remaining,running:r.phase==='running',paused:r.phase!=='running',started:true,stations:g.stations.map(s=>({...s,remaining:s.state==='cooking'||s.state==='ready'?clamp((s.deadline-displayAt)/1000,0,s.limit):0})),orders:g.orders.map(o=>({...o,patience:null,maxPatience:null}))}:null};}
function push(r,p,now=Date.now()){if(!active(p)||!p.streams.size)return;const data=`data: ${JSON.stringify(snapshot(r,p,now))}\n\n`;for(const res of p.streams){if(res.destroyed||res.writableEnded){p.streams.delete(res);continue;}if(res.writableLength>256000){res.destroy();p.streams.delete(res);continue;}res.write(data);}}
function broadcast(r,now=Date.now()){for(const p of r.players)push(r,p,now);}
function identify(code,token){const r=rooms.get(String(code||'').toUpperCase()),p=r?.players.find(x=>x.token===token&&active(x));if(!r||!p)throw err('방을 찾을 수 없거나 접속이 만료됐어요.',404);return {r,p};}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function read(req){let chunks=[],size=0;for await(const c of req){size+=c.length;if(size>8192)throw err('요청이 너무 큽니다.',413);chunks.push(c);}try{const b=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');if(!b||typeof b!=='object'||Array.isArray(b))throw Error();return b;}catch{throw err('잘못된 요청입니다.');}}
function leave(r,p,now){p.left=true;p.ready=false;for(const res of p.streams)res.end();p.streams.clear();if(r.phase==='waiting'){r.players=r.players.filter(active);if(!r.players.length){rooms.delete(r.code);return;}r.players.forEach(x=>x.ready=false);}else if(r.phase==='running'||r.phase==='countdown'){const other=r.players.findIndex(x=>x!==p&&active(x));finish(r,other<0?null:other,'한 선수가 대결에서 나갔습니다.',now);}r.touched=now;broadcast(r,now);}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
  let url;try{url=new URL(req.url,'http://localhost');}catch{json(res,400,{error:'잘못된 주소입니다.'});return;}
  try{
    if(await admin.handle(req,res,url.pathname,read,json,rooms))return;
    if(req.method==='GET'&&['/admin','/admin/','/admin.html'].includes(url.pathname)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});res.end(adminHtml);return;}
    if(req.method==='GET'&&url.pathname==='/api/config'){json(res,200,admin.publicSettings());return;}
    if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/index.html')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});res.end(html);return;}
    if(req.method==='GET'&&url.pathname==='/api/share-info'){
      const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      const host=String(req.headers.host||'');const origin=req.headers.origin;
      const localHost=/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
      if(!local||!localHost||(origin&&origin!=='null'&&origin!=='http://'+host&&origin!=='https://'+host)){json(res,403,{error:'Local host only.'});return;}
      const networks=Object.entries(require('node:os').networkInterfaces()).flatMap(([name,items])=>(items||[]).filter(n=>n.family==='IPv4'&&!n.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(n.address)).map(n=>({name,address:n.address})));
      networks.sort((a,b)=>Number(/wi-?fi|wlan|wireless/i.test(b.name))-Number(/wi-?fi|wlan|wireless/i.test(a.name))||Number(/virtual|docker|vmware|veth|vethernet|wsl|vpn|tun/i.test(a.name))-Number(/virtual|docker|vmware|veth|vethernet|wsl|vpn|tun/i.test(b.name)));
      json(res,200,{addresses:[...new Set(networks.map(n=>`http://${n.address}:${server.address().port}`))]});return;
    }
    if(req.method==='GET'&&url.pathname==='/api/health'){json(res,200,{ok:true,game:'grapefruit-battle',version:3,adminConfigured:admin.configured,settingsConnected:admin.ready()});return;}
    if(req.method==='GET'&&url.pathname==='/api/events'){
      const {r,p}=identify(url.searchParams.get('code'),url.searchParams.get('token'));const now=Date.now();advance(r,now);p.lastSeen=now;r.touched=now;
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.write('retry: 1000\n\n');p.streams.add(res);res.on('close',()=>{p.streams.delete(res);p.lastSeen=Date.now();broadcast(r);});broadcast(r,now);return;
    }
    if(req.method!=='POST'||!url.pathname.startsWith('/api/')){json(res,404,{error:'페이지를 찾을 수 없습니다.'});return;}
    const b=await read(req),now=Date.now();
    if(url.pathname==='/api/create'||url.pathname==='/api/join'){
      const name=cleanName(b.name);if(!name)throw err('닉네임을 입력해 주세요.');let r;
      if(url.pathname==='/api/create'){const cfg=admin.publicSettings();if(!cfg.battle_enabled)throw err('현재 BATTLE 모드는 운영을 중단했어요.',403);if(rooms.size>=500)throw err('방이 너무 많아요. 나중에 다시 시도해 주세요.',503);const code=newCode();if(b.difficulty!==undefined&&!validDifficulty(b.difficulty))throw err('잘못된 난이도입니다.');r={code,target:cfg.battle_target,duration:cfg.battle_duration,recipes:Object.fromEntries(cfg.recipes.map(x=>[x.id,x])),difficulty:b.difficulty||'easy',phase:'waiting',players:[],created:now,touched:now,round:0,winner:null,reason:''};rooms.set(code,r);}
      else{r=rooms.get(String(b.code||'').trim().toUpperCase());if(!r)throw err('방 코드가 올바르지 않거나 방이 종료됐어요.',404);if(r.phase!=='waiting'||r.players.length>=2)throw err('이미 대결 중이거나 방이 가득 찼어요.',409);}
      const p=player(name);r.players.push(p);r.touched=now;json(res,200,{code:r.code,token:p.token});broadcast(r,now);return;
    }
    const {r,p}=identify(b.code,b.token);p.lastSeen=now;advance(r,now);
    if(url.pathname==='/api/leave'){leave(r,p,now);json(res,200,{ok:true});return;}
    if(url.pathname==='/api/difficulty'){
      if(r.players[0]!==p)throw err('방장만 난이도를 변경할 수 있어요.',403);
      if(r.phase!=='waiting')throw err('대기실에서만 난이도를 변경할 수 있어요.',409);
      if(!validDifficulty(b.difficulty))throw err('잘못된 난이도입니다.');
      if(r.difficulty!==b.difficulty){r.difficulty=b.difficulty;r.players.forEach(x=>x.ready=false);r.touched=now;broadcast(r,now);}
      json(res,200,{ok:true});return;
    }
    if(url.pathname==='/api/ready'){
      if(!['waiting','finished'].includes(r.phase))throw err('이미 대결이 시작됐어요.',409);
      if(r.phase==='finished'&&(r.players.length!==2||r.players.some(x=>!active(x))))throw err('상대방이 나갔어요. 새 방을 만들어 주세요.',409);
      p.ready=Boolean(b.ready);r.touched=now;if(r.players.length===2&&r.players.every(x=>active(x)&&x.ready&&online(x)))start(r,now);broadcast(r,now);json(res,200,{ok:true});return;
    }
    if(url.pathname==='/api/action'){action(r,p,b,now);broadcast(r,now);json(res,200,{ok:true});return;}
    if(url.pathname==='/api/status'){json(res,200,snapshot(r,p,now));return;}
    throw err('지원하지 않는 요청입니다.',404);
  }catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'서버 오류가 발생했어요.'});else res.end();if(!e.status)console.error(e);}
});
setInterval(()=>{const now=Date.now();for(const [code,r] of rooms){if(r.phase==='waiting'){const before=r.players.length;r.players=r.players.filter(p=>active(p)&&(online(p)||now-p.lastSeen<60000));if(r.players.length!==before)r.players.forEach(p=>p.ready=false);if(!r.players.length){rooms.delete(code);continue;}if(r.players.length===2&&r.players.every(p=>p.ready&&online(p)))start(r,now);}
  if(r.phase==='finished'&&r.players.length===2&&r.players.every(p=>active(p)&&p.ready&&online(p)))start(r,now);
  advance(r,now);if((r.phase==='finished'&&now-r.touched>1800000)||(r.phase==='waiting'&&now-r.touched>1800000)){for(const p of r.players)for(const res of p.streams)res.end();rooms.delete(code);continue;}broadcast(r,now);}},200).unref();
admin.load().finally(()=>server.listen(PORT,'0.0.0.0',()=>{console.log(`Grapefruit BATTLE: http://localhost:${PORT}`);for(const group of Object.values(require('node:os').networkInterfaces()))for(const net of group||[])if(net.family==='IPv4'&&!net.internal)console.log(`LAN: http://${net.address}:${PORT}`);}));
