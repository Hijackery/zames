const SANS='system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
const MONO='"SFMono-Regular",Consolas,"Liberation Mono",monospace';
const $=id=>document.getElementById(id);
const cv=$('map'),g=cv.getContext('2d'),tip=$('tip'),mapPop=$('mapPop');
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const reduceMotion=()=>!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pluralRules=new Intl.PluralRules('ru');
function plural(n,one,few,many){const c=pluralRules.select(Math.abs(n));return c==='one'?one:c==='few'?few:many}
function isWormholeRegion(r){return /^[A-Z]-R\d{5}$/.test(r)||/^[A-Z0-9]{3,4}-[A-Z0-9]{1,2}$/.test(r)}

let sys=new Map(),gatePts=null,adj=new Map(),regions=[];
let st={loaded:false,error:false,active:[],gangs:[],heat:[],heat_by:null,heat_window:30,heat_periods:null,names:{},ended:[],rule:[10,20],gang_rule:[3,40],feed_ok:false};
let view={k:1,x:0,y:0},anim=null,raf=0;
let kind='all',secSet=new Set(),darkExcluded=true;
const adv={pilots:0,kills:0,isk:0,region:'',ally:'',heat:30};
const HEAT_MIN=[15,30,60,180,360];
function periodShort(m){m=+m||30;return m<60?`${m} мин`:`${m/60} ч`}
function heatList(){const key=String(adv.heat||30),raw=st.heat_by?(Array.isArray(st.heat_by[key])?st.heat_by[key]:[]):((adv.heat||30)===30?(st.heat||[]):[]);if(!darkExcluded) return raw;return raw.map(h=>[h[0],Math.max(0,(+h[1]||0)-(+h[3]||0)),h[2],h[3]]).filter(h=>h[1]>0)}
let seenCards=new Set(),themeFadeT=null,expandedKey=null,reportTab='fleet',popFocusReturn=null;
let origin=null,radius=0,dist=null,selected=null,hover=null;
let mapPopId=null,mapPopAt=null;
let meFlew=false,pendingFly=null,fitted=false;
let C={},blobHot=null,blobGang=null;
let sugList=[],sugIdx=0,authKey='';
const POLL_MS=15000,MAP_RETRY_MS=5000,CACHE_KEY='zames-feed-cache-v1',CACHE_MAX_AGE=6*60*60*1000;
let loadTimer=null,loadBusy=false,retryAt=0,lastOkAt=0;
let mapTimer=null,mapBusy=false,mapError=false,mapRetryAt=0;
let urlRestored=false,restoringUrl=false;

const params=new URLSearchParams(location.search);
const loginFlag=params.get('login');
const initialParams={o:params.get('o'),r:params.get('r'),s:params.get('s'),k:params.get('k'),sec:params.get('sec'),mp:params.get('mp'),mk:params.get('mk'),mi:params.get('mi'),rg:params.get('rg'),al:params.get('al'),hr:params.get('hr'),nd:params.get('nd')};
if(params.has('login')) history.replaceState(null,'',location.pathname);

function info(id){
  const k=+id,s=sys.get(k);
  if(s) return s;
  const n=st.names&&st.names[id];
  if(n&&typeof n==='object') return {id:k,name:n.name||String(k),sec:n.sec??null,region:n.region||''};
  if(typeof n==='string') return {id:k,name:n,sec:null,region:''};
  return {id:k,name:String(k),sec:null,region:''};
}
function secText(s){return s==null||Number.isNaN(s)?'—':Number(s).toFixed(1)}
function secClass(s){if(s==null||Number.isNaN(s))return 'null';return s>=.45?'high':s>0?'low':'null'}
function isk(v){v=+v||0;if(v===0)return '0';if(v>=1e12)return (v/1e12).toFixed(2)+' трлн';if(v>=1e9)return (v/1e9).toFixed(1)+' млрд';if(v>=1e6)return Math.round(v/1e6)+' млн';return Math.round(v/1e3)+' тыс.'}
function allies(list){return (list||[]).map(a=>esc(typeof a==='string'?a:(a&&a.name)||'…')).join(', ')}
function rawAllies(list){return (list||[]).map(a=>typeof a==='string'?a:(a&&a.name)||'…').join(', ')}
function allianceLinks(list){
  return (list||[]).map(a=>{
    const name=esc(typeof a==='string'?a:(a&&a.name)||'…');
    const id=+((a&&a.id)||0);
    return Number.isFinite(id)&&id>0?`<a href="https://zkillboard.com/alliance/${id}/" target="_blank" rel="noopener noreferrer" title="Открыть альянс ${name} на zKillboard">${name}</a>`:name;
  }).join(', ');
}
function topShipText(list,max){
  const arr=(list||[]).map(t=>({name:String((t&&t.name)||'?'),n:+((t&&t.n)||0)})).filter(t=>Number.isFinite(t.n)&&t.n>0).sort((a,b)=>b.n-a.n);
  return arr.slice(0,max||2).map(t=>`${t.name} ×${t.n}`).join(', ');
}
function lastBarsSum(bars,count,offset){
  bars=bars||[];
  const end=Math.max(0,bars.length-(offset||0)),start=Math.max(0,end-(count||0));
  let n=0;
  for(let i=start;i<end;i++) n+=+bars[i]||0;
  return n;
}
function durText(m){
  m=Math.max(0,Math.round(+m||0));
  if(m<1) return 'меньше минуты';
  if(m<60) return `${m} ${plural(m,'минута','минуты','минут')}`;
  const h=Math.floor(m/60),mm=m%60;
  return `${h} ч${mm?' '+mm+' мин':''}`;
}
function routeText(trail){
  const ids=(trail||[]).map(x=>+x).filter(id=>Number.isFinite(id)&&id>0);
  if(ids.length<2) return '';
  const names=ids.map(id=>info(id).name||String(id));
  return names.length<=5?names.join(' → '):names.slice(0,5).join(' → ')+' → …';
}
function routeChain(trail){
  const ids=(trail||[]).map(x=>+x).filter(id=>Number.isFinite(id)&&id>0);
  if(ids.length<2) return '';
  return ids.map(id=>{
    const name=esc(info(id).name||String(id));
    return `<a href="${zkUrl(id)}" target="_blank" rel="noopener noreferrer" title="Открыть ${name} на zKillboard">${name}</a>`;
  }).join('<span class="route-arrow" aria-hidden="true">→</span>');
}
function filterActive(){return !!(origin&&radius>0&&dist)}
function inRadius(id){if(!filterActive())return true;const d=dist.get(+id);return d!=null&&d<=radius}
function ok(id){
  const s=info(id);
  if(secSet.size&&!secSet.has(secClass(s.sec))) return false;
  if(adv.region&&(s.region||'')!==adv.region) return false;
  return inRadius(id);
}
function eventOk(o){
  if(darkExcluded&&o.dark) return false;
  if(o.pilots<adv.pilots||o.kills<adv.kills) return false;
  if(adv.isk&&(o.isk||0)<adv.isk) return false;
  if(adv.ally){
    const q=adv.ally.trim().toLowerCase();
    if(q&&!(o.alliances||[]).some(a=>String((a&&a.name)||'').toLowerCase().includes(q))) return false;
  }
  return ok(o.system_id);
}
function activeFilterCount(){
  let n=0;
  if(!darkExcluded) n++;
  if(kind!=='all') n++;
  n+=secSet.size;
  if(origin&&radius>0) n++;
  if(adv.pilots>0) n++;
  if(adv.kills>0) n++;
  if(adv.isk>0) n++;
  if(adv.region) n++;
  if(adv.ally.trim()) n++;
  if((adv.heat||30)!==30) n++;
  return n;
}
function anyFilterActive(){return activeFilterCount()>0}
function pulsePhase(id){if(reduceMotion()) return 0;return (Math.sin(performance.now()/720+(+id%9)*0.85)+1)/2}

function rgba(hex,a){
  let h=String(hex||'').trim().replace('#','');
  if(h.length===3) h=h.split('').map(x=>x+x).join('');
  if(!/^[0-9a-f]{6}$/i.test(h)) return hex;
  const n=parseInt(h,16);
  return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`;
}
function makeBlob(color){
  const c=document.createElement('canvas');c.width=c.height=128;
  const x=c.getContext('2d'),gr=x.createRadialGradient(64,64,0,64,64,64);
  gr.addColorStop(0,rgba(color,.95));gr.addColorStop(.35,rgba(color,.5));gr.addColorStop(1,rgba(color,0));
  x.fillStyle=gr;x.fillRect(0,0,128,128);return c;
}
function readPalette(){
  const cs=getComputedStyle(document.documentElement),v=n=>cs.getPropertyValue(n).trim();
  C={star:v('--map-star'),gate:v('--map-gate'),region:v('--map-region'),hot:v('--hot'),gang:v('--gang'),accent:v('--accent'),fg:v('--fg'),dim:v('--dim'),you:v('--you'),tipBg:v('--tip-bg')};
  blobHot=makeBlob(C.hot);blobGang=makeBlob(C.gang);
}

function fitTarget(){
  const w=cv.clientWidth||1,h=cv.clientHeight||1,k=Math.min(w,h)/1080;
  return {k,x:(w-1000*k)/2,y:(h-1000*k)/2};
}
function fitView(){view=fitTarget()}
function zoomAt(f,cx,cy){
  const k=clamp(view.k*f,.15,40),r=k/view.k;
  view={k,x:cx-(cx-view.x)*r,y:cy-(cy-view.y)*r};
  requestDraw();
}
function animateView(to,dur=420){
  if(!to) return;
  if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches){view=to;anim=null;requestDraw();return}
  anim={t0:performance.now(),dur,from:{...view},to};
  requestDraw();
}
function flyTo(id){
  const s=sys.get(+id);if(!s){pendingFly=+id;return}
  pendingFly=null;
  if(window.matchMedia&&matchMedia('(max-width:760px)').matches){
    const box=$('mapbox');
    if(box&&box.scrollIntoView){
      const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
      box.scrollIntoView({block:'start',behavior:reduce?'auto':'smooth'});
    }
  }
  const w=cv.clientWidth||1,h=cv.clientHeight||1,k=clamp(Math.max(view.k,6),6,12);
  animateView({k,x:w/2-s.x*k,y:h/2-s.y*k});
}
function requestDraw(){if(!raf) raf=requestAnimationFrame(frame)}
function frame(now){
  raf=0;
  if(anim){
    const t=clamp((now-anim.t0)/anim.dur,0,1),e=t<.5?8*t*t*t*t:1-Math.pow(-2*t+2,4)/2;
    view={k:anim.from.k+(anim.to.k-anim.from.k)*e,x:anim.from.x+(anim.to.x-anim.from.x)*e,y:anim.from.y+(anim.to.y-anim.from.y)*e};
    if(t>=1) anim=null;
    draw();
    if(anim) requestDraw();
    return;
  }
  draw();
}

function syncTouchAction(){
  if(window.matchMedia&&matchMedia('(max-width:760px)').matches){
    const fitK=fitTarget().k||1;
    cv.style.touchAction=view.k<=fitK*1.05?'pan-y':'none';
  }else cv.style.touchAction='';
}
function drawRouteArrows(pts){
  if(!pts||pts.length<2) return;
  g.save();g.fillStyle=C.gang;g.strokeStyle=C.tipBg;g.lineWidth=1;
  for(let i=1;i<pts.length;i++){
    const [x1,y1]=pts[i-1],[x2,y2]=pts[i],dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy);
    if(len<13) continue;
    const ux=dx/len,uy=dy/len,n=len>58?2:1;
    for(let j=1;j<=n;j++){
      const t=j/(n+1),mx=x1+dx*t,my=y1+dy*t,size=clamp(4.2+Math.sqrt(view.k)*.6,4.5,6.6);
      g.beginPath();
      g.moveTo(mx+ux*size,my+uy*size);
      g.lineTo(mx-ux*size+uy*size*.72,my-uy*size-ux*size*.72);
      g.lineTo(mx-ux*size-uy*size*.72,my-uy*size+ux*size*.72);
      g.closePath();g.stroke();g.fill();
    }
  }
  g.restore();
}
function draw(){
  const w=cv.clientWidth,h=cv.clientHeight;if(!w||!h) return;
  syncTouchAction();
  const dpr=Math.min(window.devicePixelRatio||1,2),cw=Math.round(w*dpr),ch=Math.round(h*dpr);
  if(cv.width!==cw||cv.height!==ch){cv.width=cw;cv.height=ch}
  g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
  if(!sys.size) return;
  const k=view.k,x0=view.x,y0=view.y,labelBoxes=[];
  if(gatePts&&gatePts.length&&k>.25){
    g.save();g.translate(x0,y0);g.scale(k,k);
    g.strokeStyle=C.gate;g.lineWidth=1/k;g.globalAlpha=Math.min(.5,.22+Math.max(0,k-.4)*.2);
    g.beginPath();
    for(let i=0;i<gatePts.length;i+=4){g.moveTo(gatePts[i],gatePts[i+1]);g.lineTo(gatePts[i+2],gatePts[i+3])}
    g.stroke();g.restore();g.globalAlpha=1;
  }
  const fa=filterActive(),r=Math.min(2.3,Math.max(w<500?1.15:.85,k*.85));
  g.fillStyle=C.star;g.globalAlpha=fa?.24:.95;
  for(const s of sys.values()){
    if(fa&&!inRadius(s.id)) continue;
    const x=s.x*k+x0,y=s.y*k+y0;
    if(x<-3||x>w+3||y<-3||y>h+3) continue;
    g.fillRect(x-r,y-r,r*2,r*2);
  }
  g.globalAlpha=1;
  if(kind!=='gang'&&blobHot){
    for(const hd of heatList()){
      const id=hd[0],n=hd[1],ago=hd[2];
      if(!ok(id)) continue;
      const s=sys.get(id);if(!s) continue;
      const x=s.x*k+x0,y=s.y*k+y0;
      if(x<-140||x>w+140||y<-140||y>h+140) continue;
      const rr=(11+Math.sqrt(n)*8)*clamp(Math.sqrt(k),.85,1.8);
      g.globalAlpha=clamp(.82-ago/42,.16,.82);
      g.drawImage(blobHot,x-rr,y-rr,rr*2,rr*2);
    }
    g.globalAlpha=1;
  }
  if(kind!=='fight'){
    g.lineJoin='round';g.lineCap='round';
    for(const q of st.gangs){
      if(!eventOk(q)) continue;
      const pts=[];
      for(const id of q.trail){const s=sys.get(id);if(s)pts.push([s.x*k+x0,s.y*k+y0])}
      if(!pts.length) continue;
      g.strokeStyle=C.gang;g.fillStyle=C.gang;g.lineWidth=2;g.globalAlpha=.88;
      g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke();
      drawRouteArrows(pts);
      const [lx,ly]=pts[pts.length-1];
      g.beginPath();g.arc(lx,ly,4.5,0,Math.PI*2);g.fill();
    }
    g.globalAlpha=1;
  }
  if(kind!=='gang'){
    for(const f of st.active){
      if(!eventOk(f)) continue;
      const s=sys.get(f.system_id);if(!s) continue;
      const x=s.x*k+x0,y=s.y*k+y0;
      if(x<-50||x>w+50||y<-50||y>h+50) continue;
      const ph=pulsePhase(f.system_id);
      const rr=13+Math.sqrt(f.kills)*2.2+ph*1.6;
      g.strokeStyle=C.hot;g.lineWidth=1.7;g.globalAlpha=.94-ph*.2;
      g.beginPath();g.arc(x,y,rr,0,Math.PI*2);g.stroke();
      g.globalAlpha=.24+ph*.24;g.lineWidth=1;
      g.beginPath();g.arc(x,y,rr+5+ph*3,0,Math.PI*2);g.stroke();
      g.globalAlpha=1;
      const label=`${s.name} · ${f.pilots}`;
      g.font='600 11px '+MONO;
      const tw=g.measureText(label).width,lx=x+rr+6,ly=y-4;
      const box=[lx-4,ly-12,lx+tw+4,ly+4];
      if(!labelBoxes.some(p=>box[0]<p[2]&&box[2]>p[0]&&box[1]<p[3]&&box[3]>p[1])){
        labelBoxes.push(box);
        g.globalAlpha=.8;g.fillStyle=C.tipBg;g.fillRect(lx-4,ly-12,tw+8,16);
        g.globalAlpha=1;g.fillStyle=C.fg;g.fillText(label,lx,ly);
      }else{g.globalAlpha=1}
    }
  }
  const narrow=cv.clientWidth<520;
  if(k<2.9&&!(narrow&&k<.55)){
    const alpha=clamp(1-(k-1)*0.04,.88,1);
    g.font='600 12px '+SANS;g.textAlign='center';g.textBaseline='middle';
    const placed=labelBoxes;
    for(const rg of regions){
      const x=rg.x*k+x0,y=rg.y*k+y0;
      if(x<40||x>w-40||y<18||y>h-18) continue;
      const text=rg.name.toUpperCase(),tw=g.measureText(text).width;
      if(tw>w-20) continue;
      const box=[x-tw/2-6,y-8,x+tw/2+6,y+8];
      if(placed.some(p=>box[0]<p[2]&&box[2]>p[0]&&box[1]<p[3]&&box[3]>p[1])) continue;
      placed.push(box);
      g.fillStyle=C.region;g.globalAlpha=alpha;g.fillText(text,x,y);
    }
    g.globalAlpha=1;g.textAlign='left';g.textBaseline='alphabetic';
  }
  if(k>4.6){
    g.font='500 12px '+SANS;g.fillStyle=C.dim;g.globalAlpha=.94;
    const prio=new Map();
    if(origin) prio.set(+origin,0);
    if(selected) prio.set(+selected,0);
    if(hover!=null) prio.set(+hover,0);
    if(kind!=='gang') for(const f of st.active){if(eventOk(f)&&!prio.has(+f.system_id)) prio.set(+f.system_id,1)}
    if(kind!=='fight') for(const q of st.gangs){if(eventOk(q)&&!prio.has(+q.system_id)) prio.set(+q.system_id,1)}
    const labels=[];
    for(const s of sys.values()){
      if(fa&&!inRadius(s.id)) continue;
      const x=s.x*k+x0,y=s.y*k+y0;
      if(x<0||x>w||y<0||y>h) continue;
      labels.push({s,x,y,p:prio.has(s.id)?prio.get(s.id):2});
    }
    labels.sort((a,b)=>a.p-b.p);
    const placed=labelBoxes;
    for(const {s,x,y} of labels){
      const tw=g.measureText(s.name).width;
      const box=[x+4,y-11,x+8+tw,y+5];
      if(box[2]>w||box[3]>h) continue;
      if(placed.some(p=>box[0]<p[2]&&box[2]>p[0]&&box[1]<p[3]&&box[3]>p[1])) continue;
      placed.push(box);
      g.fillText(s.name,x+6,y+3);
    }
    g.globalAlpha=1;
  }
  if(origin&&sys.has(origin)){
    const s=sys.get(origin),x=s.x*k+x0,y=s.y*k+y0;
    g.strokeStyle=C.accent;g.lineWidth=1.5;g.globalAlpha=.95;
    g.beginPath();g.arc(x,y,11,0,Math.PI*2);g.stroke();
    g.beginPath();g.moveTo(x-17,y);g.lineTo(x-6,y);g.moveTo(x+6,y);g.lineTo(x+17,y);g.moveTo(x,y-17);g.lineTo(x,y-6);g.moveTo(x,y+6);g.lineTo(x,y+17);g.stroke();
    g.globalAlpha=1;
  }
  if(selected&&sys.has(selected)&&selected!==origin){
    const s=sys.get(selected),x=s.x*k+x0,y=s.y*k+y0;
    g.strokeStyle=C.accent;g.lineWidth=1.2;g.globalAlpha=.7;
    g.beginPath();g.arc(x,y,15,0,Math.PI*2);g.stroke();g.globalAlpha=1;
  }
  if(hover&&sys.has(hover)){
    const s=sys.get(hover),x=s.x*k+x0,y=s.y*k+y0;
    g.strokeStyle=C.fg;g.lineWidth=1;g.globalAlpha=.7;
    g.beginPath();g.arc(x,y,7,0,Math.PI*2);g.stroke();g.globalAlpha=1;
  }
  const me=st.me;
  if(me&&me.logged_in&&me.system_id&&sys.has(+me.system_id)){
    const s=sys.get(+me.system_id),x=s.x*k+x0,y=s.y*k+y0;
    g.strokeStyle=C.you;g.fillStyle=C.you;g.lineWidth=2;g.globalAlpha=.95;
    g.beginPath();g.arc(x,y,9,0,Math.PI*2);g.stroke();
    g.beginPath();g.arc(x,y,3.2,0,Math.PI*2);g.fill();
    const label='ВЫ · '+(me.name||'пилот');
    g.font='700 11px '+MONO;
    const tw=g.measureText(label).width,lx=x+13,ly=y-5;
    g.globalAlpha=.85;g.fillStyle=C.tipBg;g.fillRect(lx-4,ly-12,tw+8,16);
    g.globalAlpha=1;g.fillStyle=C.you;g.fillText(label,lx,ly);
    g.globalAlpha=1;
  }
}
function updateUpdated(){
  const el=$('updated'),app=document.querySelector('.app');
  const stale=st.error||(st.loaded&&!st.feed_ok);
  app.classList.toggle('is-stale',stale);
  if(!lastOkAt){el.textContent=st.error?'данные устарели':'обновлено —';return}
  const ago=Math.max(0,Math.floor((Date.now()-lastOkAt)/1000));
  const rel=ago<5?'только что':ago<60?`${ago} с назад`:ago<3600?`${Math.floor(ago/60)} мин назад`:`${Math.floor(ago/3600)} ч назад`;
  el.textContent=(st.cached?'сохранённые данные · ':'')+(stale?'данные устарели · обновлено ':'обновлено ')+rel;
}
function updateTimers(){
  if(st.error){const el=$('feedRetryIn');if(el) el.textContent=String(Math.max(0,Math.ceil((retryAt-Date.now())/1000)))}
  if(mapError){const el=$('mapRetryIn');if(el) el.textContent=String(Math.max(0,Math.ceil((mapRetryAt-Date.now())/1000)))}
  updateUpdated();
}
function renderFeedError(){
  const box=$('feedError');
  if(!st.error){box.hidden=true;box.innerHTML='';return}
  if(box.hidden||!$('feedRetryIn')){
    box.innerHTML='<span>Нет связи с сервером. Повтор через <b id="feedRetryIn">15</b> с.</span><button type="button" class="retry-btn" id="feedRetry">Повторить</button>';
    box.hidden=false;
  }
  const el=$('feedRetryIn');
  if(el) el.textContent=String(Math.max(0,Math.ceil((retryAt-Date.now())/1000)));
}
function updateFeed(){
  const pill=$('feedPill'),txt=$('feedText');
  let detail;
  if(st.error){pill.dataset.state='bad';txt.textContent=st.loaded?'Нет связи · кэш':'Нет связи';detail='Лента молчит: сервер не отвечает — повторю запрос автоматически'}
  else if(!st.loaded){pill.dataset.state='wait';txt.textContent='Подключение';detail='Загружаю данные ленты'}
  else if(st.cached){pill.dataset.state='wait';txt.textContent='Сохранённые данные';detail='Показаны сохранённые данные ленты; обновляю с сервера'}
  else if(st.feed_ok){pill.dataset.state='ok';txt.textContent='Лента активна';detail='Лента zKillboard активна'}
  else{pill.dataset.state='bad';txt.textContent='Лента молчит';detail='Лента молчит: нет данных от zKillboard — повторим через 15 с'}
  pill.title=detail;
  pill.setAttribute('aria-label',`Статус ленты: ${detail}`);
  updateUpdated();
}
function zkUrl(id){return `https://zkillboard.com/system/${+id}/`}
function shipHtml(list){
  if(!list||!list.length) return '<span class="ship-empty">нет данных</span>';
  return list.map(t=>`<span class="ship-row"><img class="ship-ico" src="https://images.evetech.net/types/${+t.id}/icon?size=32" width="22" height="22" loading="lazy" alt="" referrerpolicy="no-referrer"><span class="ship-name" title="${esc(t.name)}">${esc(t.name)}</span><span class="ship-n">×${+t.n}</span></span>`).join('');
}
function battleReport(o){
  const sh=o.ships||{},lost=sh.lost||[],used=sh.used||[],sides=sh.battle_sides||[];
  const sum=list=>list.reduce((a,t)=>a+(+t.n||0),0);
  const lostTotal=Number.isFinite(sh.lost_total)?sh.lost_total:sum(lost);
  const usedTotal=Number.isFinite(sh.used_total)?sh.used_total:sum(used);
  const shipTitle=(label,list,total)=>`${label}${total!=null?' · '+total+' '+plural(total,'корабль','корабля','кораблей'):''}`;
  const corpName=(id,name)=>name||((st.names&&st.names[id])||String(id));
  const profileFor=id=>((st.alliance_profiles||{})[String(id)]||null);
  const sideHead=(side,idx,extra='')=>`<div class="br-bside-head"><span class="br-bside-name">Сторона ${idx+1} · ${esc(side.name||'Без альянса')}${side.estimated?'<span class="br-est" title="Сгруппировано по киллмейлам текущего боя, не по долгосрочной статистике">предположительно</span>':''}</span>${extra}</div>`;
  let sidesHtml='';
  if(sides.length){
    if(reportTab==='fleet'){
      sidesHtml=`<div class="br-battle">${sides.map((side,idx)=>{
        const su=side.ships_used||[],ut=Number.isFinite(side.used_total)?side.used_total:sum(su);
        return `<div class="br-bside">${sideHead(side,idx,`<span class="br-bside-num">в атаке: ${+su.reduce((a,t)=>a+(+t.n||0),0)||ut} ${plural(+su.reduce((a,t)=>a+(+t.n||0),0)||ut,'корабль','корабля','кораблей')}</span>`)}<div class="ship-title">${shipTitle('Флот в киллмейлах',su,ut)}</div><div class="ship-grid">${shipHtml(su)}</div></div>`;
      }).join('')}</div>`;
    }else if(reportTab==='losses'){
      sidesHtml=`<div class="br-battle">${sides.map((side,idx)=>{
        const sl=side.ships_lost||[],lt=Number.isFinite(side.lost_total)?side.lost_total:sum(sl),n=+side.kills_lost||0;
        return `<div class="br-bside">${sideHead(side,idx,`<span class="br-bside-num">потеряно: ${n} ${plural(n,'корабль','корабля','кораблей')} · ${isk(side.isk_lost||0)} ISK</span>`)}<div class="ship-title">${shipTitle('Потери',sl,lt)}</div><div class="ship-grid">${shipHtml(sl)}</div></div>`;
      }).join('')}</div>`;
    }else{
      sidesHtml=`<div class="br-corp-list">${sides.map((side,idx)=>{
        const corps=side.corps||[];
        const items=corps.length?corps.map(c=>`<a href="https://zkillboard.com/corporation/${+c.id}/" target="_blank" rel="noopener noreferrer">${esc(corpName(c.id,c.name))}</a>`).join(''):'<span>корпуса не указаны в киллмейлах</span>';
        const profiles=(side.alliances||[]).map(a=>profileFor(a.id)).filter(Boolean);
        const profHtml=profiles.map(p=>{
          const meta=[];
          if(p.ticker) meta.push(`тикер ${esc(p.ticker)}`);
          if(p.dotlan&&p.dotlan.members!=null) meta.push(`участников ${+p.dotlan.members}`);
          else if(p.corporations&&p.corporations.length) meta.push(`корпораций ${p.corporations.length}`);
          if(p.dotlan&&p.dotlan.founded) meta.push(`основан ${esc(p.dotlan.founded)}`);
          const wars=(p.wars||[]).slice(0,4);
          const warsHtml=wars.length?`<ul>${wars.map(w=>`<li>${esc(w.date||'—')} · ${esc((w.aggressor&&w.aggressor.name)||'?')} → ${esc((w.defender&&w.defender.name)||'?')} <a href="https://evemaps.dotlan.net/war/${+w.id}" target="_blank" rel="noopener noreferrer">war ${+w.id}</a></li>`).join('')}</ul>`:'';
          const links=[p.dotlan_url?`<a href="${esc(p.dotlan_url)}" target="_blank" rel="noopener noreferrer">Dotlan</a>`:'',p.wars_url?`<a href="${esc(p.wars_url)}" target="_blank" rel="noopener noreferrer">войны Dotlan</a>`:''].filter(Boolean).join(' · ');
          return `<div class="br-profile"><b>${esc(p.name||('Альянс '+p.id))}</b>${meta.length?' · '+meta.join(' · '):''}${links?` · ${links}`:''}${warsHtml}</div>`;
        }).join('');
        return `<div class="br-corp-side"><div class="br-corp-name">Сторона ${idx+1} · ${esc(side.name||'Без альянса')}${side.estimated?'<span class="br-est" title="Сгруппировано по киллмейлам текущего боя">предположительно</span>':''}</div><div class="br-corp-items">${items}</div>${profHtml}</div>`;
      }).join('')}</div>`;
    }
  }else{
    sidesHtml=`<div class="ships"><div class="ship-side lost"><div class="ship-title">${shipTitle('Потери',lost,lostTotal)}</div><div class="ship-grid">${shipHtml(lost)}</div></div><div class="ship-side used"><div class="ship-title">${shipTitle('Атака',used,usedTotal)}</div><div class="ship-grid">${shipHtml(used)}</div></div></div>`;
  }
  const tabs=`<div class="br-tabs" role="tablist" aria-label="Раздел отчёта">${[['fleet','Флот'],['losses','Потери'],['corps','Корпорации']].map(([k,l])=>`<button type="button" class="br-tab" role="tab" aria-selected="${reportTab===k}" data-br-tab="${k}">${l}</button>`).join('')}</div>`;
  const srRows=sides.map((side,idx)=>`<tr><td>${idx+1}</td><td>${esc(side.name||'')}</td><td>${side.estimated?'предположительно':'точно'}</td><td>${+side.kills_lost||0}</td><td>${Math.round(+side.isk_lost||0)}</td><td>${esc((side.corps||[]).map(c=>corpName(c.id,c.name)).join(', '))}</td></tr>`).join('');
  const sr=`<table class="sr-only"><caption>Стороны боя</caption><thead><tr><th>Сторона</th><th>Название</th><th>Группировка</th><th>Потери</th><th>ISK</th><th>Корпорации</th></tr></thead><tbody>${srRows}</tbody></table>`;
  return `<div class="br">${tabs}${sidesHtml}${sr}<p class="br-note">Мини-отчёт по сторонам: стороны и корпорации сгруппированы по данным киллмейлов текущего боя; флаг «предположительно» означает эвристическую группировку. Состав — корабли, замеченные в киллмейлах, а не полный ростер флота; потери — все погибшие корабли.</p></div>`;
}
function setReportTab(tab,refocus){
  if(!['fleet','losses','corps'].includes(tab)) return;
  reportTab=tab;
  panel();
  if(mapPopId!=null) renderMapPop();
  if(refocus){
    const el=document.querySelector(`#list .card.is-open .br-tab[data-br-tab="${tab}"]`)||document.querySelector(`#mapPop .br-tab[data-br-tab="${tab}"]`);
    if(el) el.focus({preventScroll:true});
  }
}
function renderMapTable(){
  const box=$('mapTableWrap');if(!box) return;
  const fights=(st.active||[]).filter(f=>eventOk(f)),gangs=(st.gangs||[]).filter(q=>eventOk(q));
  const rows=[];
  for(const f of fights){
    const s=info(f.system_id);
    rows.push(`<tr><td>Бой</td><td>${esc(s.name)}</td><td>${esc(s.region||'')}</td><td>${+f.pilots||0}</td><td>${+f.kills||0}</td><td>${Math.round(+f.isk||0)}</td><td>${f.minutes!=null?durText(f.minutes):''}</td></tr>`);
  }
  for(const q of gangs){
    const s=info(q.system_id);
    rows.push(`<tr><td>Ганг</td><td>${esc(s.name)}</td><td>${esc(s.region||'')}</td><td>${+q.pilots||0}</td><td>${+q.kills||0}</td><td>${Math.round(+q.isk||0)}</td><td>${q.ago<=0?'только что':q.ago+' мин назад'}</td></tr>`);
  }
  box.innerHTML=`<table><caption>Активные бои и ганги на карте</caption><thead><tr><th>Тип</th><th>Система</th><th>Регион</th><th>Пилоты</th><th>Потери</th><th>ISK</th><th>Статус</th></tr></thead><tbody>${rows.join('')||'<tr><td colspan="7">Событий нет</td></tr>'}</tbody></table>`;
}

function cardMore(o,cardKind){
  const sh=o.ships||{lost:[],used:[]};
  const url=zkUrl(+o.system_id||0);
  const lost=sh.lost||[],used=sh.used||[];
  const lostSum=Number.isFinite(sh.lost_total)?sh.lost_total:lost.reduce((a,t)=>a+(+t.n||0),0);
  const usedSum=Number.isFinite(sh.used_total)?sh.used_total:used.reduce((a,t)=>a+(+t.n||0),0);
  const isGang=cardKind==='g';
  const amount=isGang?[['Киллы',o.kills||0],['Пилоты',o.pilots||0],['Ущерб',isk(o.isk)]]:[['Потери',lostSum],['Атака',usedSum],['Ущерб',isk(o.isk)]];
  const rows=[],row=(label,value)=>`<div class="detail-row"><span class="detail-label">${label}</span><span class="detail-value">${value}</span></div>`;
  if(isGang){
    const route=routeChain(o.trail);
    if(route) rows.push(row('Маршрут',`<span class="route-chain">${route}</span>`));
  }else{
    const bars=o.bars||[],recent5=lastBarsSum(bars,5),prev5=lastBarsSum(bars,5,5);
    rows.push(row('Активность',`<b>${recent5}</b> ${plural(recent5,'потеря','потери','потерь')} за 5 мин · <b>${recent5+prev5}</b> за 10 мин · идёт ${durText(o.minutes)}`));
  }
  const alliances=o.alliances||[];
  if(alliances.length) rows.push(row('Альянсы',allianceLinks(alliances)));
  return `<div class="card-more"><div class="card-more-in"><div class="card-stats">${amount.map(([l,v])=>`<div><span>${l}</span><b>${esc(v)}</b></div>`).join('')}</div>${battleReport(o)}${rows.length?`<div class="card-detail">${rows.join('')}</div>`:''}<div class="card-links"><a class="zk-link" href="${url}" target="_blank" rel="noopener noreferrer">Открыть на zKillboard ↗</a><span class="card-hint">клик по названию — zKillboard</span></div></div></div>`;
}
function cardFight(f){
  const sid=+f.system_id||0,s=info(sid),bars=f.bars||[],mx=Math.max(1,...bars);
  const spark=bars.map(v=>`<i data-spark="${Math.max(8,Math.round(v/mx*100))}"></i>`).join('');
  const tr=f.trend>2?['up','разгорается']:f.trend<-2?['down','затухает']:['','идёт ровно'];
  const key='f'+sid,sel=selected===sid,open=expandedKey===key;
  const recent5=lastBarsSum(bars,5),top=topShipText((f.ships||{}).lost,2);
  const facts=[`идёт ${durText(f.minutes)}`,`за 5 мин: <b>${recent5}</b> ${plural(recent5,'потеря','потери','потерь')}`];
  if(top) facts.push(`топ потерь: ${esc(top)}`);
  return `<div class="card${sel?' is-selected':''}${open?' is-open':''}" role="button" tabindex="0" aria-expanded="${open}" aria-pressed="${sel}" data-id="${sid}" data-key="${key}">
    <span class="card-head"><span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><a class="card-name card-zk" href="${zkUrl(sid)}" target="_blank" rel="noopener noreferrer" title="Открыть ${esc(s.name)} на zKillboard">${esc(s.name)}</a><span class="card-region">${esc(s.region||'')}</span><span class="card-caret" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></span></span>
    <span class="card-meta"><span><b>${f.pilots}</b> ${plural(f.pilots,'пилот','пилота','пилотов')}</span><span><b>${f.kills}</b> ${plural(f.kills,'потеря','потери','потерь')}</span><span><b>${isk(f.isk)}</b> ISK</span><span class="trend ${tr[0]}">${tr[1]}</span></span>
    <span class="card-sub"><span class="card-allies">${allies(f.alliances)||'&nbsp;'}</span><span class="spark" aria-hidden="true">${spark}</span></span>
    <span class="card-facts">${facts.map(x=>`<span>${x}</span>`).join('')}</span>
    ${cardMore(f,'f')}
  </div>`;
}
function cardGang(q){
  const sid=+q.system_id||0,s=info(sid);
  const ago=q.ago<=0?'только что':q.ago+' мин назад';
  const trail=q.trail&&q.trail.length>1?`${q.trail.length} ${plural(q.trail.length,'система','системы','систем')}`:'';
  const key='g'+sid,sel=selected===sid,open=expandedKey===key;
  const facts=[],route=routeText(q.trail),top=topShipText((q.ships||{}).lost,2);
  if(route) facts.push(`маршрут: ${esc(route)}`);
  if(top) facts.push(`топ потерь: ${esc(top)}`);
  if(!facts.length) facts.push(`${trail||'в одной системе'} · ${ago}`);
  return `<div class="card gang${sel?' is-selected':''}${open?' is-open':''}" role="button" tabindex="0" aria-expanded="${open}" aria-pressed="${sel}" data-id="${sid}" data-key="${key}">
    <span class="card-head"><span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><a class="card-name card-zk" href="${zkUrl(sid)}" target="_blank" rel="noopener noreferrer" title="Открыть ${esc(s.name)} на zKillboard">${esc(s.name)}</a><span class="card-region">${esc(s.region||'')}</span><span class="card-caret" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></span></span>
    <span class="card-meta"><span><b>${q.pilots}</b> ${plural(q.pilots,'пилот','пилота','пилотов')}</span><span><b>${q.kills}</b> ${plural(q.kills,'килл','килла','киллов')}</span><span><b>${isk(q.isk)}</b> ISK</span><span class="trend">${ago}</span></span>
    <span class="card-sub"><span class="card-allies">${allies(q.alliances)||'&nbsp;'}</span><span class="trail-count">${trail}</span></span>
    <span class="card-facts">${facts.map(x=>`<span>${x}</span>`).join('')}</span>
    ${cardMore(q,'g')}
  </div>`;
}
function panel(){
  syncFilterUi();
  document.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.kind===kind));
  document.querySelectorAll('[data-sec]').forEach(b=>{const v=b.dataset.sec;b.setAttribute('aria-pressed',v==='all'?String(secSet.size===0):String(secSet.has(v)))});
  const fights=kind==='gang'?[]:(st.active||[]).filter(f=>eventOk(f));
  const gangs=kind==='fight'?[]:(st.gangs||[]).filter(q=>eventOk(q));
  const heatOk=kind==='gang'?[]:(heatList()||[]).filter(h=>ok(h[0]));
  const kills=heatOk.reduce((a,b)=>a+b[1],0);
  setStat('statFights',fights.length);
  setStat('statGangs',gangs.length);
  setStat('statKills',kills);
  $('statFightsLabel').textContent=plural(fights.length,'крупный бой','крупных боя','крупных боёв');
  $('statGangsLabel').textContent=plural(gangs.length,'ганг рядом','ганга рядом','гангов рядом');
  const per=periodShort(adv.heat);
  $('statKillsLabel').textContent=`${plural(kills,'потеря','потери','потерь')} / ${per}`;
  const scope=filterActive()?`в радиусе ${radius} ${plural(radius,'прыжка','прыжков','прыжков')} от ${info(origin).name}`:'на всей карте';
  $('statFightsLabel').title=`Крупные бои ${scope}`;
  $('statGangsLabel').title=`Ганги ${scope}`;
  $('statKillsLabel').title=`Потери за ${per} ${scope}`;
  const chunks=[];
  if(kind!=='gang'){
    const reg={};
    for(const [id,n] of heatOk){const r=info(id).region||'вне карты';reg[r]=(reg[r]||0)+n}
    const wh=Object.entries(reg).filter(([r])=>isWormholeRegion(r)).reduce((a,[,n])=>a+n,0);
    const top=Object.entries(reg).filter(([r])=>!isWormholeRegion(r)).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([r,n])=>`${esc(r)} (${n})`);
    if(wh>0) top.push(`Червоточины (${wh})`);
    if(top.length) chunks.push(`Горячие регионы: ${top.join(' · ')}`);
  }
  if(kind!=='fight'&&gangs.length){
    const gr={};let gwh=0;
    for(const q of gangs){
      const r=info(q.system_id).region||'вне карты';
      if(isWormholeRegion(r)) gwh++; else gr[r]=(gr[r]||0)+1;
    }
    const gtop=Object.entries(gr).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([r,n])=>`${esc(r)} (${n})`);
    if(gwh>0) gtop.push(`Червоточины (${gwh})`);
    if(gtop.length) chunks.push(`Ганги: ${gtop.join(' · ')}`);
  }
  $('sum').textContent=chunks.length?chunks.join(' · '):(kind==='gang'?'Пока тихо — гангов нет.':kind==='fight'?'Пока тихо — крупных боёв нет.':'Пока тихо — крупных боёв и гангов нет.');
  renderMapTable();
  let html='',feedCount='загрузка…';
  if(!st.loaded&&st.error) html='<div class="state"><b>Нет связи с сервером</b><span>Повторю запрос автоматически.</span></div>';
  else if(!st.loaded) html='<div class="state">Загружаю данные ленты…</div>';
  else{
    const feedFights=(st.active||[]).filter(o=>!darkExcluded||!o.dark),feedGangs=(st.gangs||[]).filter(o=>!darkExcluded||!o.dark);
    const total=feedFights.length+feedGangs.length;
    feedCount=`${total} ${plural(total,'событие','события','событий')}`;
    if(st.cached) feedCount+=' · сохранено';
    if(feedFights.length||feedGangs.length){
      const sections=feedFights.length&&feedGangs.length;
      html+=(feedFights.length?(sections?'<div class="list-sec">Бои</div>':'')+feedFights.map(cardFight).join(''):'')+
            (feedGangs.length?(sections?'<div class="list-sec">Ганги</div>':'')+feedGangs.map(cardGang).join(''):'');
    }else{
      const gr=st.gang_rule||[3,40];
      html+=`<div class="state"><b>Пока тихо</b><span>Бой — от ${st.rule[0]} потерь и ${st.rule[1]} пилотов за ${st.window||15} минут.<br>Ганг — ${gr[0]}–${gr[1]} пилотов с общими киллами за ${st.gang_window||30} минут.</span></div>`;
    }
  }
  const feedEl=$('feedCount');
  if(feedEl){feedEl.textContent=feedCount;feedEl.title='Лента всегда показывает все активные бои и ганги; фильтры влияют на карту и сводку.'}
  const list=$('list'),ae=document.activeElement;
  const focusId=ae&&ae.classList&&ae.classList.contains('card')&&list.contains(ae)?ae.dataset.id:null;
  const scrollTop=list.scrollTop;
  list.innerHTML=html;
  list.querySelectorAll('.spark i[data-spark]').forEach(el=>{el.style.height=el.dataset.spark+'%';el.removeAttribute('data-spark')});
  const cards=[...list.querySelectorAll('.card')],keys=new Set();
  let freshIdx=0;
  for(const el of cards){
    const key=(el.classList.contains('gang')?'g':'f')+el.dataset.id;
    keys.add(key);
    if(!seenCards.has(key)){el.classList.add('card-in');el.style.animationDelay=Math.min(freshIdx++,10)*24+'ms'}
  }
  seenCards=keys;
  if(focusId){
    const el=list.querySelector(`.card[data-id="${focusId}"]`);
    if(el) el.focus({preventScroll:true});
  }
  list.scrollTop=scrollTop;
  if(mapPopId!=null) renderMapPop();
}
function updateLegend(){
  const me=st.me||{};
  $('lgYou').hidden=!(me.logged_in&&me.system_id&&sys.has(+me.system_id));
}
function renderAuth(){
  const box=$('authBox'),me=st.me||{};
  const key=JSON.stringify([me.sso,me.logged_in,me.name,me.system_id,me.system_name,me.sec,me.ship&&me.ship.name]);
  if(key!==authKey){
    authKey=key;
    if(!me.sso){box.innerHTML=''}
    else if(me.logged_in){
      const hasLoc=!!me.system_id;
      const loc=hasLoc?`<b>${esc(me.system_name||me.system_id)}</b>${me.sec!=null?' '+secText(me.sec):''}`:'<b>локация неизвестна</b>';
      const ship=me.ship&&me.ship.name;
      const parts=[`Пилот: ${me.name||'пилот'}`];
      if(hasLoc) parts.push(`Система: ${me.system_name||me.system_id}${me.sec!=null?' ('+secText(me.sec)+')':''}`);
      else parts.push('Локация неизвестна');
      if(ship) parts.push(`Корабль: ${ship}`);
      const desc=parts.join(' · ');
      const title=hasLoc?desc:'Локация неизвестна';
      box.innerHTML=`<div class="pilot"><button type="button" class="pilot-btn" id="pilotBtn" data-pilot="${me.system_id||''}" title="${esc(title)}" aria-label="${esc(desc)}"${hasLoc?'':' disabled'}><span class="pilot-dot"></span><span class="pilot-name">${esc(me.name||'пилот')}</span><span class="pilot-sys">${loc}</span></button><button type="button" class="logout" id="logoutBtn">Выйти</button></div>`;
    }else{
      box.innerHTML='<a class="auth-btn" href="/auth/login">Войти через EVE</a>';
    }
  }
  updateLegend();
}

function setStat(id,value){
  const el=$(id),s=String(value);
  if(el.textContent!==s){el.textContent=s;if(!reduceMotion()){el.classList.remove('bump');void el.offsetWidth;el.classList.add('bump')}}
}
function renderRegionOptions(){
  const sel=$('fRegion');if(!sel) return;
  const names=new Set();
  for(const rg of regions){if(rg&&rg.name) names.add(rg.name)}
  for(const n of Object.values(st.names||{})){if(n&&n.region) names.add(n.region)}
  if(adv.region) names.add(adv.region);
  const list=[...names].filter(Boolean).sort((a,b)=>a.localeCompare(b,'ru'));
  sel.innerHTML='<option value="">все</option>'+list.map(r=>`<option value="${esc(r)}">${esc(r)}</option>`).join('');
  sel.value=adv.region;
}
const ISK_OPTS=[0,100000000,1000000000,10000000000,100000000000];
const ISK_LABELS=['любой','от 100 млн','от 1 млрд','от 10 млрд','от 100 млрд'];
function rangeFill(el){const min=+el.min||0,max=+el.max||1;el.style.setProperty('--fill',(clamp((+el.value-min)/(max-min),0,1)*100).toFixed(1)+'%')}
function syncAdvLabels(){
  if($('oPilots')) $('oPilots').textContent=adv.pilots>0?`от ${adv.pilots}`:'любое';
  if($('oKills')) $('oKills').textContent=adv.kills>0?`от ${adv.kills}`:'любое';
  if($('oIsk')) $('oIsk').textContent=ISK_LABELS[Math.max(0,ISK_OPTS.indexOf(adv.isk||0))]||ISK_LABELS[0];
  if($('oPeriod')) $('oPeriod').textContent=periodShort(adv.heat);
}
function syncAdvInputs(){
  const fp=$('fPilots'),fk=$('fKills'),fi=$('fIsk'),fpe=$('fPeriod');
  if(fp){fp.value=String(adv.pilots||0);rangeFill(fp)}
  if(fk){fk.value=String(adv.kills||0);rangeFill(fk)}
  if(fi){fi.value=String(Math.max(0,ISK_OPTS.indexOf(adv.isk||0)));rangeFill(fi)}
  if(fpe){fpe.value=String(Math.max(0,HEAT_MIN.indexOf(adv.heat||30)));rangeFill(fpe)}
  if($('fAlly')) $('fAlly').value=adv.ally;
  syncAdvLabels();renderRegionOptions();
}
function syncFilterUi(){
  const n=activeFilterCount(),badge=$('filterCount');
  if(badge){badge.textContent=String(n);badge.hidden=n===0}
  const clear=$('clearFilter');
  if(clear) clear.hidden=n===0;
  const dark=$('fDark');if(dark) dark.checked=darkExcluded;
  const shown=$('fShown');
  if(shown) shown.textContent=n===0?(darkExcluded?'Фильтры не заданы · DarkSide скрыт':'Фильтры не заданы'):(n===1?'Активен 1 фильтр':`Активно фильтров: ${n}`);
}
function updateOriginChip(){
  const chip=$('originChip'),badge=$('filterBadge'),rad=$('radius'),out=$('radiusOut'),note=$('radiusNote');
  if(rad){if(+rad.value!==radius) rad.value=String(radius);rangeFill(rad)}
  if(out) out.textContent=radius>0?String(radius):'∞';
  if(note) note.hidden=!(radius>0&&!origin);
  syncFilterUi();
  if(!origin){
    chip.hidden=true;
    const n=activeFilterCount();
    badge.hidden=n===0;
    if(n) badge.textContent=`Фильтров: ${n}`;
    return;
  }
  const s=info(origin);
  const rtxt=radius>0?`не дальше ${radius} ${plural(radius,'прыжка','прыжков','прыжков')}`:'вся карта';
  chip.hidden=false;
  chip.innerHTML=`<span>Отсчёт:</span><b>${esc(s.name)}</b><span>· ${esc(secText(s.sec))} · ${rtxt}</span><button type="button" class="chip-x" data-clear-origin aria-label="Сбросить точку отсчёта" title="Сбросить"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>`;
  badge.hidden=false;badge.textContent=`${s.name} · ${radius>0?'≤ '+radius+' пр.':'вся карта'}`;
}

const search=$('search'),suggestEl=$('suggest'),radiusEl=$('radius');
function syncSuggestAria(){
  const open=!suggestEl.hidden&&sugList.length>0;
  search.setAttribute('aria-expanded',String(open));
  if(open){
    const act=suggestEl.querySelector('.sug-item.active');
    if(act) search.setAttribute('aria-activedescendant',act.id);
  }else search.removeAttribute('aria-activedescendant');
}
function hideSuggest(blur){
  suggestEl.hidden=true;sugList=[];sugIdx=0;syncSuggestAria();
  if(blur&&document.activeElement===search) search.blur();
}
function renderSuggest(){
  if(!sys.size){hideSuggest();return}
  const q=search.value.trim().toLowerCase();
  if(!q){hideSuggest();return}
  const res=[];
  for(const s of sys.values()){
    const n=s.name.toLowerCase(),idx=n.indexOf(q);
    if(idx>=0) res.push([n===q?0:idx===0?1:2,s]);
  }
  res.sort((a,b)=>a[0]-b[0]||a[1].name.localeCompare(b[1].name));
  sugList=res.slice(0,8).map(x=>x[1]);
  if(sugIdx>=sugList.length) sugIdx=Math.max(0,sugList.length-1);
  if(!sugList.length){sugIdx=0;suggestEl.innerHTML='<div class="sug-empty">Система не найдена</div>';suggestEl.hidden=false;syncSuggestAria();return}
  suggestEl.innerHTML=sugList.map((s,i)=>`<div id="sug-${s.id}" role="option" tabindex="-1" aria-selected="${i===sugIdx}" class="sug-item${i===sugIdx?' active':''}" data-sug="${s.id}"><span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><span>${esc(s.name)}</span><span class="sug-region">${esc(s.region||'')}</span></div>`).join('');
  suggestEl.hidden=false;
  syncSuggestAria();
}
function pickOrigin(id){
  id=+id;const s=sys.get(id);if(!s) return;
  origin=id;selected=id;search.value=s.name;hideSuggest();
  applyRadius();flyTo(id);panel();requestDraw();syncUrl();
}
function applyRadius(){
  const n=clamp(parseInt(radiusEl.value,10)||0,0,60);
  radius=n;dist=null;
  if(origin&&radius>0){
    dist=new Map([[origin,0]]);const q=[origin];
    for(let h=0;h<q.length;h++){
      const u=q[h],du=dist.get(u);
      if(du>=radius) continue;
      for(const v of adj.get(u)||[]){
        if(!dist.has(v)){dist.set(v,du+1);q.push(v)}
      }
    }
  }
  updateOriginChip();panel();requestDraw();syncUrl();
}
function clearFilter(){
  origin=null;radius=0;dist=null;selected=null;search.value='';radiusEl.value='0';hideSuggest();
  darkExcluded=true;
  kind='all';secSet.clear();
  adv.pilots=0;adv.kills=0;adv.isk=0;adv.region='';adv.ally='';adv.heat=30;
  syncAdvInputs();
  updateOriginChip();panel();requestDraw();syncUrl();
}
function syncUrl(){
  if(restoringUrl) return;
  const q=new URLSearchParams();
  if(origin) q.set('o',String(origin));
  if(radius>0) q.set('r',String(radius));
  if(selected) q.set('s',String(selected));
  if(!darkExcluded) q.set('nd','1');
  if(kind!=='all') q.set('k',kind);
  if(secSet.size) q.set('sec',[...secSet].join(','));
  if(adv.pilots) q.set('mp',String(adv.pilots));
  if(adv.kills) q.set('mk',String(adv.kills));
  if(adv.isk) q.set('mi',String(adv.isk));
  if((adv.heat||30)!==30) q.set('hr',String(adv.heat));
  if(adv.region) q.set('rg',adv.region);
  if(adv.ally.trim()) q.set('al',adv.ally.trim());
  const qs=q.toString();
  try{history.replaceState(null,'',location.pathname+(qs?'?'+qs:''))}catch(e){}
}
function applyUrlState(){
  restoringUrl=true;
  if(['all','fight','gang'].includes(initialParams.k)) kind=initialParams.k;
  secSet=new Set();
  if(initialParams.sec&&!String(initialParams.sec).includes('all')){
    for(const s of String(initialParams.sec).split(',')){if(['high','low','null'].includes(s)) secSet.add(s)}
  }
  const mp=parseInt(initialParams.mp,10);adv.pilots=Number.isFinite(mp)&&mp>0?Math.min(mp,60):0;
  const mk=parseInt(initialParams.mk,10);adv.kills=Number.isFinite(mk)&&mk>0?Math.min(mk,50):0;
  const mi=parseFloat(initialParams.mi);adv.isk=[100000000,1000000000,10000000000,100000000000].includes(mi)?mi:0;
  const hr=parseInt(initialParams.hr,10);adv.heat=HEAT_MIN.includes(hr)?hr:30;
  adv.region=initialParams.rg||'';
  adv.ally=String(initialParams.al||'').slice(0,60);
  syncAdvInputs();
  const r=parseInt(initialParams.r,10);
  radius=Number.isFinite(r)&&r>0?Math.min(60,r):0;
  radiusEl.value=String(radius);
  const o=parseInt(initialParams.o,10);
  if(Number.isFinite(o)&&sys.has(o)){origin=o;const s=sys.get(o);search.value=s.name}
  const sid=parseInt(initialParams.s,10);
  if(Number.isFinite(sid)&&sys.has(sid)) selected=sid;
  darkExcluded=initialParams.nd!=='1';
  const hasFilters=!!(!darkExcluded||origin||radius>0||kind!=='all'||secSet.size||adv.pilots||adv.kills||adv.isk||adv.region||adv.ally.trim()||adv.heat!==30);
  restoringUrl=false;
  applyRadius();
  if(hasFilters) setFilterOpen(true,false);
  syncUrl();panel();requestDraw();
}
function renderHelp(){
  const r=st.rule||[10,20],gr=st.gang_rule||[3,40],win=st.window||15,gwin=st.gang_window||30;
  $('helpBox').innerHTML=`<b>Крупный бой</b> — от ${r[0]} потерь и ${r[1]} пилотов за ${win} мин.<br><b>Ганг</b> — ${gr[0]}–${gr[1]} пилотов с общими киллами за ${gwin} мин.<br>Кольцо — активный бой, его размер растёт с числом потерь; пятно — потери за выбранный период; линия со стрелками — путь ганга.<br>Секьюрити: ≥0,45 — высокий, 0–0,45 — низкий, ≤0 — нулевой.<br>«Рядом» — в выбранном радиусе; без точки отсчёта — вся карта.<br>Фильтры убраны в сворачиваемую панель «Фильтры»: тип, безопасность (можно несколько), радиус, порог пилотов/потерь/ISK, период потерь (от 15 минут до 6 часов), регион и альянс. Они действуют на карту и сводку, а лента боёв всегда показывает все события.<br>Клик по кольцу боя, линии ганга или тепловому пятну на карте открывает карточку прямо на карте; в ленте карточка раскрывает подробности, а название системы и ссылки ведут на zKillboard.`;
}
function setHelp(open){
  const box=$('helpBox'),btn=$('helpBtn');
  if(open){setFilterOpen(true);renderHelp()}
  box.hidden=!open;btn.setAttribute('aria-expanded',String(open));
}
const filterPanel=$('filterPanel'),filterToggle=$('filterToggle');
let filterOpen=false;
try{filterOpen=localStorage.getItem('zames-filters-open')==='1'}catch(e){}
function setFilterOpen(open,persist){
  filterOpen=!!open;
  filterPanel.hidden=!filterOpen;
  filterToggle.setAttribute('aria-expanded',String(filterOpen));
  filterToggle.title=filterOpen?'Скрыть фильтры':'Показать фильтры';
  if(persist!==false){try{localStorage.setItem('zames-filters-open',filterOpen?'1':'0')}catch(e){}}
  if(filterOpen){renderRegionOptions();requestDraw()}
}
filterToggle.addEventListener('click',()=>setFilterOpen(!filterOpen));
$('filterDone').addEventListener('click',()=>{setFilterOpen(false);filterToggle.focus()});
search.addEventListener('input',()=>{sugIdx=0;renderSuggest()});
search.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    if(!sugList.length) return;
    e.preventDefault();sugIdx=(sugIdx+(e.key==='ArrowDown'?1:-1)+sugList.length)%sugList.length;
    suggestEl.querySelectorAll('.sug-item').forEach((el,i)=>{el.classList.toggle('active',i===sugIdx);el.setAttribute('aria-selected',i===sugIdx)});
    syncSuggestAria();
  }else if(e.key==='Enter'){
    if(sugList.length){e.preventDefault();pickOrigin(sugList[sugIdx].id)}
  }else if(e.key==='Escape'){
    if(!suggestEl.hidden||sugList.length){e.preventDefault();e.stopPropagation();hideSuggest(true)}
  }
});
suggestEl.addEventListener('click',e=>{const b=e.target.closest('[data-sug]');if(b) pickOrigin(b.dataset.sug)});
radiusEl.addEventListener('input',applyRadius);
$('clearFilter').addEventListener('click',clearFilter);
$('fDark').addEventListener('change',e=>{darkExcluded=!!e.target.checked;panel();requestDraw();syncUrl()});
$('fPilots').addEventListener('input',e=>{adv.pilots=parseInt(e.target.value,10)||0;rangeFill(e.target);syncAdvLabels();panel();requestDraw();syncUrl()});
$('fKills').addEventListener('input',e=>{adv.kills=parseInt(e.target.value,10)||0;rangeFill(e.target);syncAdvLabels();panel();requestDraw();syncUrl()});
$('fIsk').addEventListener('input',e=>{const i=parseInt(e.target.value,10)||0;adv.isk=ISK_OPTS[i]||0;rangeFill(e.target);syncAdvLabels();panel();requestDraw();syncUrl()});
$('fPeriod').addEventListener('input',e=>{const i=parseInt(e.target.value,10)||0;adv.heat=HEAT_MIN[i]||30;rangeFill(e.target);syncAdvLabels();panel();requestDraw();syncUrl()});
$('fRegion').addEventListener('change',e=>{adv.region=e.target.value;panel();requestDraw();syncUrl()});
let allyTimer=null;
$('fAlly').addEventListener('input',e=>{
  clearTimeout(allyTimer);
  const v=e.target.value;
  allyTimer=setTimeout(()=>{adv.ally=v;panel();requestDraw();syncUrl()},140);
});
$('helpBtn').addEventListener('click',e=>{e.stopPropagation();setHelp($('helpBox').hidden)});
$('mapState').addEventListener('click',e=>{
  if(e.target.closest('#mapRetry')){clearTimeout(mapTimer);mapTimer=null;loadMap()}
});
document.addEventListener('click',e=>{
  if(!e.target.closest('.search-wrap')&&e.target!==search) hideSuggest();
  if(!e.target.closest('#helpBox')&&!e.target.closest('#helpBtn')) setHelp(false);
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.defaultPrevented) return;
  if(!suggestEl.hidden){e.preventDefault();hideSuggest(true);return}
  if(mapPopId!=null){e.preventDefault();closeMapPop();return}
  if(!$('helpBox').hidden){e.preventDefault();setHelp(false);$('helpBtn').focus();return}
  if(filterOpen){e.preventDefault();setFilterOpen(false);filterToggle.focus();return}
  if(!tip.hidden||hover!=null){e.preventDefault();hover=null;tip.hidden=true;requestDraw();return}
  if(expandedKey){e.preventDefault();expandedKey=null;panel();requestDraw();syncUrl();return}
  if(selected!=null){e.preventDefault();selected=null;panel();requestDraw();syncUrl();return}
  if(anyFilterActive()){e.preventDefault();clearFilter();return}
});
async function loadMap(){
  if(mapBusy) return;
  mapBusy=true;
  try{
    const r=await fetch('api/map');if(!r.ok) throw new Error('map '+r.status);
    const data=await r.json(),rows=data.systems||[];
    if(!rows.length) throw new Error('empty map');
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(const row of rows){
      const x=row[1],y=-row[2];
      if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;
    }
    const span=Math.max(maxX-minX,maxY-minY)||1;
    const nextSys=new Map(),regAgg=new Map();
    for(const [id,x,y,sc,name,region] of rows){
      const s={id,x:(x-minX)/span*1000,y:(-y-minY)/span*1000,sec:sc,name,region};
      nextSys.set(id,s);
      if(region){
        let rg=regAgg.get(region);
        if(!rg){rg={name:region,x:0,y:0,n:0};regAgg.set(region,rg)}
        rg.x+=s.x;rg.y+=s.y;rg.n++;
      }
    }
    const flat=[],am=new Map();
    for(const [a,b] of data.gates||[]){
      const sa=nextSys.get(a),sb=nextSys.get(b);if(!sa||!sb) continue;
      flat.push(sa.x,sa.y,sb.x,sb.y);
      if(!am.has(a))am.set(a,[]);am.get(a).push(b);
      if(!am.has(b))am.set(b,[]);am.get(b).push(a);
    }
    sys=nextSys;gatePts=new Float32Array(flat);adj=am;
    regions=[...regAgg.values()].sort((a,b)=>b.n-a.n).map(r=>({name:r.name,x:r.x/r.n,y:r.y/r.n}));
    renderRegionOptions();
    $('mapState').hidden=true;$('mapState').innerHTML='';
    search.disabled=false;
    mapError=false;mapRetryAt=0;clearTimeout(mapTimer);mapTimer=null;
    fitted=true;fitView();
    if(!urlRestored){urlRestored=true;applyUrlState()}
    updateLegend();requestDraw();panel();
    if(pendingFly!=null&&sys.has(pendingFly)){const id=pendingFly;pendingFly=null;flyTo(id)}
    if(origin){updateOriginChip();panel()}
  }catch(e){
    mapError=true;mapRetryAt=Date.now()+MAP_RETRY_MS;
    $('mapState').hidden=false;
    $('mapState').innerHTML='<span>Карта не загрузилась — повтор через <b id="mapRetryIn">5</b> с.</span><button type="button" class="retry-btn" id="mapRetry">Повторить</button>';
    clearTimeout(mapTimer);
    mapTimer=setTimeout(loadMap,MAP_RETRY_MS);
  }finally{
    mapBusy=false;updateTimers();
  }
}

const THEMES=['light','dark','deep'];
function applyTheme(t){
  if(!THEMES.includes(t)) t='dark';
  document.documentElement.dataset.theme=t;
  try{localStorage.setItem('zames-theme',t)}catch(e){}
  document.querySelectorAll('[data-theme-btn]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeBtn===t)));
  if(!reduceMotion()){
    const root=document.documentElement;
    root.classList.add('theme-fade');
    clearTimeout(themeFadeT);
    themeFadeT=setTimeout(()=>root.classList.remove('theme-fade'),320);
  }
  const meta=document.querySelector('meta[name=theme-color]');
  if(meta) meta.content=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  readPalette();requestDraw();
}
document.querySelectorAll('[data-theme-btn]').forEach(b=>b.addEventListener('click',()=>applyTheme(b.dataset.themeBtn)));
document.addEventListener('click',async e=>{
  const b=e.target.closest('#logoutBtn');if(!b) return;
  e.preventDefault();
  try{await fetch('/auth/logout',{method:'POST',headers:{'X-CSRF-Token':(st.me&&st.me.csrf)||''}})}catch(err){}
  location.href='/';
});

function heatFor(id){
  id=+id||0;
  return (heatList()||[]).find(h=>+h[0]===id)||null;
}
function mapPopContent(id){
  id=+id||0;
  let ev=mapCardFor(id);
  if(ev&&darkExcluded&&ev.dark) ev=null;
  const heat=heatFor(id),s=info(id);
  if(!ev&&!heat) return '';
  const isGang=!!(ev&&Array.isArray(ev.trail));
  let body='';
  if(ev){
    const sh=ev.ships||{},lost=sh.lost||[],used=sh.used||[];
    if(isGang){
      const route=routeChain(ev.trail);
      const ago=ev.ago<=0?'только что':`${ev.ago} мин назад`;
      body+=`<div class="map-pop-meta"><span><b>${ev.pilots}</b> ${plural(ev.pilots,'пилот','пилота','пилотов')}</span><span><b>${ev.kills}</b> ${plural(ev.kills,'килл','килла','киллов')}</span><span><b>${isk(ev.isk)}</b> ISK</span><span>${ago}</span></div>`;
      if(route) body+=`<div class="card-detail"><div class="detail-row"><span class="detail-label">Маршрут</span><span class="detail-value"><span class="route-chain">${route}</span></span></div></div>`;
    }else{
      const bars=ev.bars||[],recent5=lastBarsSum(bars,5);
      const tr=ev.trend>2?['up','разгорается']:ev.trend<-2?['down','затухает']:['','идёт ровно'];
      body+=`<div class="map-pop-meta"><span><b>${ev.pilots}</b> ${plural(ev.pilots,'пилот','пилота','пилотов')}</span><span><b>${ev.kills}</b> ${plural(ev.kills,'потеря','потери','потерь')}</span><span><b>${isk(ev.isk)}</b> ISK</span><span>идёт <b>${durText(ev.minutes)}</b></span></div>`;
      body+=`<div class="map-pop-meta"><span>за 5 мин: <b>${recent5}</b> ${plural(recent5,'потеря','потери','потерь')}</span><span>${tr[1]}</span></div>`;
      const all=allianceLinks(ev.alliances||[]);
      if(all) body+=`<div class="card-detail"><div class="detail-row"><span class="detail-label">Альянсы</span><span class="detail-value">${all}</span></div></div>`;
    }
    if((lost&&lost.length)||(used&&used.length)) body+=battleReport(ev);
  }else{
    body+=`<p class="map-pop-note">Активного боя или ганга здесь сейчас нет. Потерь за ${periodShort(adv.heat)}: <b>${heat[1]}</b>, последняя — ${heat[2]} мин назад.</p>`;
  }
  if(ev&&heat) body+=`<p class="map-pop-note">Потерь за ${periodShort(adv.heat)}: <b>${heat[1]}</b>.</p>`;
  const actions=`<div class="map-pop-actions">${ev?`<button type="button" class="map-pop-btn primary" data-pop-feed="${id}">Открыть в ленте</button>`:''}<a class="map-pop-btn" href="${zkUrl(id)}" target="_blank" rel="noopener noreferrer">zKillboard ↗</a></div>`;
  return `<div class="map-pop-head"><div class="map-pop-title"><span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><b>${esc(s.name)}</b></div><button type="button" class="map-pop-close" data-pop-close aria-label="Закрыть карточку" title="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div><p class="map-pop-sub">${esc(s.region||'вне карты')} · безопасность ${esc(secText(s.sec))}</p>${body}${actions}`;
}
function renderMapPopPos(){
  if(mapPop.hidden||!mapPopAt) return;
  const box=$('mapbox'),w=box.clientWidth,h=box.clientHeight,pw=mapPop.offsetWidth,ph=mapPop.offsetHeight;
  let left=mapPopAt.x+12,top=mapPopAt.y+12;
  if(left+pw>w-8) left=mapPopAt.x-pw-12;
  if(top+ph>h-8) top=mapPopAt.y-ph-12;
  mapPop.style.left=clamp(left,8,Math.max(8,w-pw-8))+'px';
  mapPop.style.top=clamp(top,8,Math.max(8,h-ph-8))+'px';
}
function openMapPop(id,x,y){
  const html=mapPopContent(id);if(!html){closeMapPop();return}
  if(mapPop.hidden||mapPopId==null) popFocusReturn=document.activeElement;
  mapPopId=+id;
  if(Number.isFinite(x)&&Number.isFinite(y)) mapPopAt={x,y};
  mapPop.innerHTML=html;mapPop.hidden=false;
  renderMapPopPos();
  try{mapPop.focus({preventScroll:true})}catch(e){}
}
function renderMapPop(){
  if(mapPopId==null||mapPop.hidden) return;
  const html=mapPopContent(mapPopId);
  if(!html){closeMapPop();return}
  mapPop.innerHTML=html;renderMapPopPos();
}
function closeMapPop(){
  const had=!mapPop.hidden;
  mapPop.hidden=true;mapPop.innerHTML='';mapPopId=null;mapPopAt=null;
  if(had){
    const ret=popFocusReturn&&popFocusReturn.isConnected?popFocusReturn:cv;
    popFocusReturn=null;
    try{ret.focus({preventScroll:true})}catch(e){}
  }
}
function toggleCard(el){
  const id=+el.dataset.id,key=el.dataset.key,willOpen=!el.classList.contains('is-open');
  document.querySelectorAll('#list .card.is-open').forEach(c=>{
    if(c!==el){c.classList.remove('is-open');c.setAttribute('aria-expanded','false')}
  });
  el.classList.toggle('is-open',willOpen);
  el.setAttribute('aria-expanded',String(willOpen));
  expandedKey=willOpen?key:null;
  selected=id;
  document.querySelectorAll('#list .card').forEach(c=>{
    const on=c===el;
    c.classList.toggle('is-selected',on);
    c.setAttribute('aria-pressed',String(on));
  });
  if(willOpen&&el.scrollIntoView){el.scrollIntoView({block:'nearest'})}
  flyTo(id);requestDraw();syncUrl();
}
function mapCardFor(id){
  id=+id||0;
  const fights=st.active||[],gangs=st.gangs||[];
  if(kind==='gang') return gangs.find(q=>+q.system_id===id)||null;
  if(kind==='fight') return fights.find(f=>+f.system_id===id)||null;
  return fights.find(f=>+f.system_id===id)||gangs.find(q=>+q.system_id===id)||null;
}
function cardForSelection(id){
  id=+id||0;
  const ev=mapCardFor(id);
  if(ev){
    const key=(Array.isArray(ev.trail)?'g':'f')+id;
    const c=document.querySelector(`#list .card[data-key="${key}"]`);
    if(c) return c;
  }
  return document.querySelector(`#list .card[data-id="${id}"]`);
}
function selectCard(id,more){
  id=+id||0;
  selected=id;
  const card=cardForSelection(id);
  document.querySelectorAll('#list .card').forEach(c=>{
    const on=c===card;
    c.classList.toggle('is-selected',on);
    c.setAttribute('aria-pressed',String(on));
  });
  if(card&&more===false){
    card.classList.remove('is-open');card.setAttribute('aria-expanded','false');
    if(expandedKey===card.dataset.key) expandedKey=null;
  }
  if(card&&more!==false){
    document.querySelectorAll('#list .card.is-open').forEach(c=>{
      if(c!==card){c.classList.remove('is-open');c.setAttribute('aria-expanded','false')}
    });
    card.classList.add('is-open');card.setAttribute('aria-expanded','true');expandedKey=card.dataset.key;
    if(card.scrollIntoView) card.scrollIntoView({block:'nearest'});
  }
  syncUrl();
}
document.addEventListener('error',e=>{
  const img=e.target;
  if(!img||img.tagName!=='IMG'||!img.classList.contains('ship-ico')) return;
  const ph=document.createElement('span');ph.className='ship-noimg';ph.textContent='?';
  img.replaceWith(ph);
},true);
mapPop.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b) return;
  if(b.dataset.brTab){e.stopPropagation();setReportTab(b.dataset.brTab,true);return}
  if(b.hasAttribute('data-pop-close')){closeMapPop();return}
  if(b.dataset.popFeed!=null){
    const id=+b.dataset.popFeed;
    closeMapPop();setFilterOpen(false);
    selected=id;selectCard(id,true);panel();requestDraw();
  }
});
document.querySelector('aside').addEventListener('click',e=>{
  if(e.target.closest('a')) return;
  const brTab=e.target.closest('[data-br-tab]');
  if(brTab){e.stopPropagation();setReportTab(brTab.dataset.brTab,true);return}
  const card=e.target.closest('.card');
  if(card){toggleCard(card);return}
  const b=e.target.closest('button');if(!b) return;
  if(b.id==='feedRetry'){clearTimeout(loadTimer);loadTimer=null;load();return}
  if(b.hasAttribute('data-clear-origin')){clearFilter();return}
  if(b.dataset.kind){kind=b.dataset.kind;panel();requestDraw();syncUrl();return}
  if(b.dataset.sec){
    const v=b.dataset.sec;
    if(v==='all') secSet.clear();
    else if(secSet.has(v)) secSet.delete(v);
    else secSet.add(v);
    panel();requestDraw();syncUrl();return;
  }
});
document.querySelector('aside').addEventListener('keydown',e=>{
  if(e.key!=='Enter'&&e.key!==' ') return;
  const card=e.target.closest('.card');
  if(!card||e.target!==card) return;
  e.preventDefault();toggleCard(card);
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-pilot]');
  if(b&&!b.disabled){const id=+b.dataset.pilot;if(id) flyTo(id)}
});

$('zoomIn').addEventListener('click',()=>{anim=null;zoomAt(1.35,cv.clientWidth/2,cv.clientHeight/2)});
$('zoomOut').addEventListener('click',()=>{anim=null;zoomAt(1/1.35,cv.clientWidth/2,cv.clientHeight/2)});
$('zoomFit').addEventListener('click',()=>{anim=null;animateView(fitTarget())});

const pts=new Map();
let dragMoved=false,downAt=null,lastW=0,lastH=0;
function local(e){const r=cv.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
function showTip(x,y){
  if(hover==null||mapPopId!=null){tip.hidden=true;return}
  const s=info(hover),h=heatList().find(hh=>+hh[0]===hover);
  const lines=[`${s.name}  ${secText(s.sec)}`,`${s.region||'—'}`,`Потерь за ${periodShort(adv.heat)}: ${h?h[1]:0}`];
  if(kind!=='gang'){
    const f=(st.active||[]).find(f=>+f.system_id===hover);
    if(f){
      lines.push(`Бой: ${f.pilots} ${plural(f.pilots,'пилот','пилота','пилотов')} · ${f.kills} ${plural(f.kills,'потеря','потери','потерь')} · ${isk(f.isk)} ISK`);
      const recent5=lastBarsSum(f.bars,5);
      lines.push(`Идёт ${durText(f.minutes)} · за 5 мин: ${recent5} ${plural(recent5,'потеря','потери','потерь')}`);
      const top=topShipText((f.ships||{}).lost,2);if(top) lines.push(`Топ потерь: ${top}`);
      const a=rawAllies(f.alliances);if(a) lines.push(`Альянсы: ${a}`);
    }
  }
  if(kind!=='fight'){
    const q=(st.gangs||[]).find(q=>+q.system_id===hover);
    if(q){
      lines.push(`Ганг: ${q.pilots} ${plural(q.pilots,'пилот','пилота','пилотов')} · ${q.kills} ${plural(q.kills,'килл','килла','киллов')} · ${isk(q.isk)} ISK`);
      const route=routeText(q.trail);if(route) lines.push(`Маршрут: ${route}`);
      const top=topShipText((q.ships||{}).lost,2);if(top) lines.push(`Топ потерь: ${top}`);
      const a=rawAllies(q.alliances);if(a) lines.push(`Альянсы: ${a}`);
    }
  }
  const text=lines.join('\n');
  if(tip.textContent!==text) tip.textContent=text;
  tip.hidden=false;
  const w=cv.clientWidth,h2=cv.clientHeight,tw=tip.offsetWidth,th=tip.offsetHeight;
  tip.style.left=clamp(x+14,4,Math.max(4,w-tw-4))+'px';
  tip.style.top=clamp(y+14,4,Math.max(4,h2-th-4))+'px';
}
function nearestAt(x,y,maxPx){
  if(!sys.size) return null;
  const k=view.k,wx=(x-view.x)/k,wy=(y-view.y)/k,thr=maxPx/k;
  let best=null,bd=thr*thr;
  for(const s of sys.values()){
    const dx=s.x-wx,dy=s.y-wy,d=dx*dx+dy*dy;
    if(d<=bd){bd=d;best=s.id}
  }
  return best;
}
function pointSegDist(px,py,x1,y1,x2,y2){
  const dx=x2-x1,dy=y2-y1,l2=dx*dx+dy*dy;
  let t=l2?((px-x1)*dx+(py-y1)*dy)/l2:0;
  t=clamp(t,0,1);
  return Math.hypot(px-(x1+t*dx),py-(y1+t*dy));
}
function eventHitAt(x,y){
  if(!sys.size) return null;
  const k=view.k,x0=view.x,y0=view.y;
  let best=null,bestScore=Infinity;
  const consider=(id,score)=>{if(score<bestScore){bestScore=score;best=+id}};
  if(kind!=='gang'){
    for(const f of st.active||[]){
      if(!eventOk(f)) continue;
      const s=sys.get(+f.system_id);if(!s) continue;
      const sx=s.x*k+x0,sy=s.y*k+y0,d=Math.hypot(x-sx,y-sy),rr=13+Math.sqrt(Math.max(0,+f.kills||0))*2.2+6;
      if(d<=rr) consider(f.system_id,d/rr);
    }
    const heatScale=clamp(Math.sqrt(k),.85,1.8);
    for(const h of heatList()||[]){
      const id=+h[0];if(!ok(id)) continue;
      const s=sys.get(id);if(!s) continue;
      const sx=s.x*k+x0,sy=s.y*k+y0,d=Math.hypot(x-sx,y-sy);
      const rr=(11+Math.sqrt(Math.max(0,+h[1]||0))*8)*heatScale+5;
      if(d<=rr) consider(id,2+d/rr);
    }
  }
  if(kind!=='fight'){
    for(const q of st.gangs||[]){
      if(!eventOk(q)) continue;
      const pts=[];
      for(const id of q.trail||[]){const s=sys.get(+id);if(s)pts.push([s.x*k+x0,s.y*k+y0])}
      let d0=Infinity;
      if(pts.length===1) d0=Math.hypot(x-pts[0][0],y-pts[0][1]);
      for(let i=1;i<pts.length;i++) d0=Math.min(d0,pointSegDist(x,y,pts[i-1][0],pts[i-1][1],pts[i][0],pts[i][1]));
      if(d0<=8) consider(q.system_id,.8+d0/8);
    }
  }
  return best;
}
function hoverAt(x,y){
  const ev=eventHitAt(x,y),best=ev!=null?ev:nearestAt(x,y,9);
  cv.classList.toggle('over-event',ev!=null);
  if(best!==hover){hover=best;requestDraw()}
  showTip(x,y);
}
cv.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0) return;
  const [x,y]=local(e);pts.set(e.pointerId,{x,y});downAt={x,y};dragMoved=false;anim=null;
  hover=null;tip.hidden=true;cv.classList.remove('over-event');cv.classList.add('dragging');
  try{cv.setPointerCapture(e.pointerId)}catch(err){}
  requestDraw();
});
cv.addEventListener('pointermove',e=>{
  const [x,y]=local(e),p=pts.get(e.pointerId);
  if(p){
    if(pts.size===1){
      if(downAt&&Math.hypot(x-downAt.x,y-downAt.y)>4) dragMoved=true;
      view.x+=x-p.x;view.y+=y-p.y;p.x=x;p.y=y;requestDraw();return;
    }
    let other=null;for(const [id,q] of pts){if(id!==e.pointerId)other=q}
    if(other){
      const oldD=Math.hypot(p.x-other.x,p.y-other.y),newD=Math.hypot(x-other.x,y-other.y);
      const omx=(p.x+other.x)/2,omy=(p.y+other.y)/2,nmx=(x+other.x)/2,nmy=(y+other.y)/2;
      view.x+=nmx-omx;view.y+=nmy-omy;
      if(oldD>0) zoomAt(newD/oldD,nmx,nmy);else requestDraw();
    }
    p.x=x;p.y=y;return;
  }
  hoverAt(x,y);
});
function endPtr(e){
  const wasSingle=pts.size===1&&pts.has(e.pointerId);
  if(pts.has(e.pointerId)){
    pts.delete(e.pointerId);
    try{cv.releasePointerCapture(e.pointerId)}catch(err){}
  }
  if(!pts.size){cv.classList.remove('dragging');downAt=null}
  if(wasSingle&&!dragMoved&&e.type==='pointerup'){
    const [x,y]=local(e),maxPx=e.pointerType==='mouse'?12:24;
    const ev=eventHitAt(x,y),best=ev!=null?ev:nearestAt(x,y,maxPx);
    if(best!=null){
      hover=best;selectCard(best,false);panel();requestDraw();openMapPop(best,x,y);tip.hidden=true;
      cv.classList.toggle('over-event',ev!=null);
    }else{hover=null;tip.hidden=true;closeMapPop();cv.classList.remove('over-event');requestDraw()}
  }
}
cv.addEventListener('pointerup',endPtr);
cv.addEventListener('pointercancel',endPtr);
cv.addEventListener('pointerleave',e=>{if(e.pointerType!=='mouse') return;hover=null;tip.hidden=true;cv.classList.remove('over-event');requestDraw()});
cv.addEventListener('keydown',e=>{
  const w=cv.clientWidth,h=cv.clientHeight;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'||e.key==='ArrowUp'||e.key==='ArrowDown'){
    e.preventDefault();anim=null;
    const step=e.shiftKey?160:60;
    if(e.key==='ArrowLeft') view.x+=step;
    else if(e.key==='ArrowRight') view.x-=step;
    else if(e.key==='ArrowUp') view.y+=step;
    else view.y-=step;
    requestDraw();
  }else if(e.key==='+'||e.key==='='||e.key==='Add'){
    e.preventDefault();anim=null;zoomAt(1.35,w/2,h/2);
  }else if(e.key==='-'||e.key==='_'||e.key==='Subtract'){
    e.preventDefault();anim=null;zoomAt(1/1.35,w/2,h/2);
  }else if(e.key==='Home'||e.key==='0'){
    e.preventDefault();anim=null;animateView(fitTarget());
  }else if(e.key==='Enter'||e.key===' '){
    e.preventDefault();
    const ev=eventHitAt(w/2,h/2),id=ev!=null?ev:nearestAt(w/2,h/2,48);
    if(id!=null){
      hover=id;selectCard(id,false);panel();requestDraw();flyTo(id);openMapPop(id,w/2,h/2);tip.hidden=true;
      cv.classList.toggle('over-event',ev!=null);
    }
  }else if(e.key==='Escape'){
    if(hover!=null||!tip.hidden){
      e.preventDefault();e.stopPropagation();
      hover=null;tip.hidden=true;requestDraw();
    }
  }
});
cv.addEventListener('wheel',e=>{
  e.preventDefault();anim=null;
  const [x,y]=local(e),f=clamp(Math.exp(-e.deltaY*0.0012),.5,2);
  zoomAt(f,x,y);
},{passive:false});
cv.addEventListener('dblclick',()=>{anim=null;animateView(fitTarget())});

function onResize(){
  const w=cv.clientWidth,h=cv.clientHeight;if(!w||!h) return;
  if(!fitted){fitted=true;fitView();lastW=w;lastH=h;requestDraw();return}
  if(lastW&&lastH&&(lastW!==w||lastH!==h)){
    const wx=(lastW/2-view.x)/view.k,wy=(lastH/2-view.y)/view.k;
    view.x=w/2-wx*view.k;view.y=h/2-wy*view.k;
  }
  lastW=w;lastH=h;requestDraw();
  renderMapPopPos();
}
if(window.ResizeObserver) new ResizeObserver(onResize).observe($('mapbox'));
window.addEventListener('resize',onResize);

function saveFeedCache(feed){
  try{
    const text=JSON.stringify({at:Date.now(),feed});
    if(text.length>4000000) return;
    localStorage.setItem(CACHE_KEY,text);
  }catch(e){}
}
function restoreFeedCache(){
  if(st.loaded) return;
  try{
    const raw=localStorage.getItem(CACHE_KEY);if(!raw) return;
    const c=JSON.parse(raw),at=+c.at;
    if(!c.feed||!Number.isFinite(at)||Date.now()-at>CACHE_MAX_AGE) return;
    if(!Array.isArray(c.feed.active)||!Array.isArray(c.feed.gangs)) return;
    st={...c.feed,loaded:true,error:false,me:st.me,cached:true};
    lastOkAt=at;
    updateFeed();renderFeedError();panel();updateUpdated();
  }catch(e){}
}
async function load(){
  if(loadBusy) return;
  loadBusy=true;
  restoreFeedCache();
  try{
    const rf=await fetch('api/fights',{cache:'no-store'});
    if(!rf.ok) throw new Error('fights '+rf.status);
    const fights=await rf.json(),prev=st;
    const hadCache=!!(prev.cached&&prev.loaded);
    const freshEmpty=!(Array.isArray(fights.active)&&fights.active.length)&&!(Array.isArray(fights.gangs)&&fights.gangs.length);
    if(hadCache&&!fights.feed_ok&&freshEmpty){
      st={...prev,...fights,active:prev.active,gangs:prev.gangs,heat:prev.heat,heat_by:prev.heat_by,
          names:{...(prev.names||{}),...(fights.names||{})},loaded:true,error:false,me:prev.me,cached:true};
    }else{
      lastOkAt=Date.now();
      st={...fights,loaded:true,error:false,me:prev.me,cached:false};
      saveFeedCache(fights);
    }
    let me=prev.me;
    try{
      const rm=await fetch('api/me',{cache:'no-store'});
      if(rm.ok) me=await rm.json();
    }catch(e){}
    st.me=me;
    if(loginFlag&&me&&me.logged_in&&me.system_id&&!meFlew){
      meFlew=true;
      if(sys.size) flyTo(me.system_id);else pendingFly=+me.system_id;
    }
    renderAuth();updateFeed();renderFeedError();panel();requestDraw();
    if(!$('helpBox').hidden) renderHelp();
  }catch(e){
    st.error=true;updateFeed();
    if(!st.loaded) $('sum').textContent='Сервер не отвечает.';
    panel();
  }finally{
    loadBusy=false;
    clearTimeout(loadTimer);
    retryAt=Date.now()+POLL_MS;
    loadTimer=setTimeout(load,POLL_MS);
    renderFeedError();updateTimers();
  }
}

const logo=$('dsLogo'),fb=$('logoFallback');
function logoFail(){if(logo){logo.hidden=true;logo.style.display='none'}if(fb)fb.hidden=false}
if(logo){logo.addEventListener('error',logoFail);if(logo.complete&&logo.naturalWidth===0) logoFail()}

let initialTheme='dark';
try{initialTheme=localStorage.getItem('zames-theme')||'dark'}catch(e){}
setFilterOpen(filterOpen,false);
applyTheme(initialTheme);
loadMap();
load();
setInterval(updateTimers,1000);
setInterval(()=>{
  if(document.hidden||reduceMotion()||kind==='gang') return;
  if((st.active||[]).some(f=>eventOk(f))) requestDraw();
},120);
updateFeed();
panel();
updateTimers();
