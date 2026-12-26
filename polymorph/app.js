/* =====================================================================
   app.js — интерфейс: список композиций, управление, места,
   редактор нот. Звук — в engine.js, данные — в library.json и файлах версий.

   Правки не трогают исходную версию: хранится только разница
     c — сдвинутые ноты {имя:[секунда, высота, длина]},
     x — удалённые, a — добавленные [имя, образец, секунда, высота, длина].
   Набор «Мои правки» лежит в этом браузере, а ссылкой его можно отдать другому.
   ===================================================================== */
import {Engine,FIELDS} from './engine.js?28be580d';
const $=i=>document.getElementById(i), esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'), PUB='https://greenmoongame.github.io/polymorph/', HOST=location.hostname.endsWith('github.io');       // на сайте к лентам приписываем отпечаток, чтобы браузер не подсунул старую из кэша
const LS={get(k){ try{ return JSON.parse(localStorage.getItem(k)); }catch{ return null; } }, set(k,v){ try{ v?localStorage.setItem(k,JSON.stringify(v)):localStorage.removeItem(k); }catch{} }};
const blank=()=>({c:{},x:[],a:[]}), count=e=>e?Object.keys(e.c).length+e.x.length+e.a.length:0;
let wish=false, lib=[],comp,ver,song,E,ctx,ready=false, place='', built={}, asked='', set='orig', sets={orig:blank(),mine:blank(),link:null}, notes={}, sel=new Set(), undo=[], redo=[], mix={}, open=new Set(), rows=[], H=0, view={t:0,bars:8}, drag=null, dirty=true, newId=0;

// ---------- загрузка ----------
const mmss=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'), say=t=>$('say').textContent=t, key=()=>`gm-studio:${comp.id}/${ver.id}`;
let got=0; const need=async n=>{ if(E.packs[n]) return; await E.load(n,'packs/'+n,b=>{ got+=b; },HOST?'?'+comp.tag[n]:''); };
// Композиция = запись в library.json. Всё, что у композиций разное (места, части, размер такта, длина), берётся оттуда; кода под конкретную музыку здесь нет.
async function openComp(c,link){
  const turn=comp=c; ready=false; E.stop(); rows=[]; sel.clear(); place=c.order[0]; built={}; mix={}; open=new Set(); view.t=0; if(view.bars>c.bars) view.bars=8; buttons();
  await setVersion(c.versions.find(v=>v.id==link?.v)||c.versions[0],link?'link':'orig',link?.e); if(comp!=turn) return;
  drawPlaces(); drawZoom(); if(!link) history.replaceState(null,'','#c='+c.id);                                                                      // адрес страницы — прямая ссылка на композицию
  const first=[...c.always,place], total=first.reduce((s,n)=>s+(E.packs[n]?0:c.bytes[n]),0); got=0; const t=setInterval(()=>total&&say('Загрузка '+Math.min(99,Math.round(got/total*100))+' %'),120);
  try{ await Promise.all(first.map(need)); }finally{ clearInterval(t); } if(comp!=turn) return;
  ready=true; go(place,true); if(wish) E.play(); wish=false; buttons();
  if(!matchMedia('(pointer:coarse)').matches) for(const n of [...c.order,...Object.keys(c.extra)]){ if(comp!=turn) return; await need(n); }           // на телефоне остальное грузим, только когда понадобится
}
async function boot(){ try{
  lib=await (await fetch('library.json',{cache:'no-cache'})).json(); let link=null, h=location.hash;
  if(h.startsWith('#e=')) try{ link=unpack(h.slice(3)); }catch{ link=null; }
  ctx=new (self.AudioContext||self.webkitAudioContext)({sampleRate:44100}); E=new Engine(ctx); E.out.gain.value=.85; E.want=n=>shown().includes(n)?1:0; E.laneVol=laneVol;
  setInterval(()=>E.tick(),50); document.addEventListener('visibilitychange',()=>{ E.ahead=document.hidden?2.5:.25; E.tick(); });                       // в фоне браузер будит нас раз в секунду — ставим ноты с запасом
  await openComp(link?lib.find(c=>c.id==(link.c||'polymorph'))||lib[0]:lib.find(c=>'#c='+c.id==h)||lib[0],link);                                         // в старых ссылках композиции нет: тогда была одна
 }catch(e){ say('Не загрузилось: '+e.message); console.error(e); } }

// ---------- версии ----------
async function setVersion(v,which,linkEdits){
  const c=comp, s=await (await fetch(v.file,{cache:'no-cache'})).json(); if(comp!=c) return; ver=v; song=s; song.orig={}; meter(); drawParts();
  for(const n in s.places) song.orig[n]=s.places[n].notes.map((a,i)=>{ const e={id:n+'.'+i,st:n,x:false}; FIELDS.forEach((f,j)=>e[f]=a[j]??0); e.t0=e.t; e.m0=e.m; e.d0=e.d; return e; });
  sets.mine=clean(LS.get(key()))||blank(); sets.link=linkEdits?clean(linkEdits):null; choose(which||(set=='mine'&&count(sets.mine)?'mine':'orig'));
}
function choose(which){ set=which; undo=[]; redo=[]; sel.clear(); apply(); E.setSong(song); drawLib(); layout(); buttons(); E.tick(); }
// чужим данным (ссылка, хранилище) не верим: берём только числа в разумных пределах
function clean(e){ if(!e||typeof e!='object') return null; const o=blank(), num=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b, trio=a=>Array.isArray(a)&&num(a[0],0,song.loop)&&num(a[1],0,127)&&num(a[2],.001,song.loop);
  const ids=new Set(Object.values(song.orig).flat().map(n=>n.id)); for(const k in e.c||{}) if(ids.has(k)&&trio(e.c[k])) o.c[k]=e.c[k].slice(0,3); for(const k of e.x||[]) if(ids.has(k)) o.x.push(k); for(const a of (e.a||[]).slice(0,3000)) if(Array.isArray(a)&&ids.has(a[1])&&trio(a.slice(2))) o.a.push(['a'+(++newId),a[1],a[2],a[3],a[4]]); return o; }
function apply(){ const e=sets[set]; notes={}; const by={};
  for(const n in song.orig) notes[n]=song.orig[n].map(o=>by[o.id]=Object.assign({...o},{t:o.t0,m:o.m0,d:o.d0,x:false,ed:false}));
  for(const k in e.c) [by[k].t,by[k].m,by[k].d]=e.c[k], by[k].ed=true; for(const k of e.x) by[k].x=true;
  for(const [id,src,t,m,d] of e.a){ const s=by[src], q={...s,id,src,t,m,d,x:false,ed:true}; notes[s.st].push(q); by[id]=q; }
  for(const n in notes) song.places[n].notes=notes[n]; }
const stored=v=>{ const e=LS.get(`gm-studio:${comp.id}/${v.id}`); return e&&e.c&&Array.isArray(e.x)&&Array.isArray(e.a)?count(e):0; };
const near=(a,b)=>Math.abs(a-b)<5e-4, r3=v=>Math.round(v*1000)/1000;
function collect(){ const e=blank(); for(const n in notes) for(const o of notes[n]){ if(o.src){ if(!o.x) e.a.push([o.id,o.src,r3(o.t),r3(o.m),r3(o.d)]); } else if(o.x) e.x.push(o.id); else if(o.ed=!(near(o.t,o.t0)&&near(o.m,o.m0)&&near(o.d,o.d0))) e.c[o.id]=[r3(o.t),r3(o.m),r3(o.d)]; } return e; }
function commit(before,list){ undo.push(before); if(undo.length>200) undo.shift(); redo=[]; sets[set]=collect(); save(); for(const o of list) E.touch(o.st,o); drawLib(); layout(); buttons(); }
function save(){ if(set=='mine') LS.set(key(),count(sets.mine)?sets.mine:null); }
function step(from,to){ if(!from.length) return; to.push(JSON.stringify(sets[set])); const old=notes; sets[set]=JSON.parse(from.pop()); apply(); swap(old); save(); sel.clear(); drawLib(); layout(); buttons(); }
function swap(old){ for(const n in E.stems){ const st=E.stems[n]; st.P=song.places[n]; const by=new Map(notes[n].map(o=>[o.id,o])); for(const v of [...st.voices]){ const o=by.get(v.e.id); if(o&&!o.x&&near(o.t,v.e.t)&&near(o.m,v.e.m)) v.e=o; else E.kill(v); } for(const o of notes[n]){ const p=old[n].find(q=>q.id==o.id); if(!p||p.x!=o.x||!near(p.t,o.t)||!near(p.m,o.m)) E.touch(n,o); } } }
// первая правка сама заводит набор «Мои правки»; если он уже есть — включаем его, чтобы ничего не затереть
function mine(){ if(set!='orig') return true; if(count(sets.mine)){ choose('mine'); say('У тебя уже есть правки, включила их. Теперь можно двигать дальше.'); return false; } set='mine'; sets.mine=blank(); undo=[]; redo=[]; drawLib(); return true; }
const pack=o=>btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''), unpack=s=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));

// Слева — только список композиций. Всё, что нужно редко (ссылка на правки, сброс, прошлые версии), лежит в меню «Ещё» у нот.
// Первая версия в library.json считается нынешней, остальные — архив.
function drawLib(){
  $('lib').innerHTML=lib.map(c=>`<button class="comp" data-c="${esc(c.id)}" aria-current="${c==comp}">${esc(c.title)}</button>`).join('');
  const now=comp.versions[0], n=count(sets.mine), has=set!='orig'&&count(sets[set]);
  $('edits').innerHTML=(sets.link?`<button class="btn" data-s="link" aria-pressed="${set=='link'}">Правки по ссылке: ${count(sets.link)}</button>`:'')+`<button class="btn" data-s="mine" aria-pressed="${set=='mine'}" title="Включить или выключить мои правки" ${n?'':'disabled'}>Мои правки${n?': '+n:''}</button>`;
  $('more').classList.toggle('old',ver!=now); $('more').firstElementChild.textContent=ver==now?'Ещё':'Архив: '+ver.title;
  $('menu').innerHTML=(ver==now?'':`<button data-v="${esc(now.id)}"><b>Вернуться к нынешней музыке</b></button>`)
    +`<button id="share" ${has?'':'disabled'}>Скопировать ссылку на правки</button><button id="reset" ${has?'':'disabled'}>Сбросить правки</button>`
    +(comp.versions.length>1?'<h3>Прошлые версии</h3>':'')+comp.versions.slice(1).map(v=>{ const k=v==ver?n:stored(v); return `<button data-v="${esc(v.id)}" aria-pressed="${v==ver}"><b>${esc(v.title)}</b><span>${esc(v.note)}${k?`. Твоих правок: ${k}`:''}</span></button>`; }).join('');
}
const openVer=async v=>{ if(v==ver) return; say('Открываю'); await setVersion(v,'orig'); say(v==comp.versions[0]?comp.places[place]?.[2]||'':'Из архива: '+v.title); };
$('lib').onclick=e=>{ const b=e.target.closest('.comp'), c=b&&lib.find(c=>c.id==b.dataset.c); if(!c||!E) return; if(c==comp) return ready&&openVer(c.versions[0]);            // щелчок по открытой композиции возвращает её нынешнюю музыку
  if(E.playing) wish=true; else if(ready) wish=false; openComp(c).catch(e=>say('Не загрузилось: '+e.message)); };                                       // играла музыка — новая заиграет, как только загрузится первое место
$('edits').onclick=e=>{ const b=e.target.closest('button'); if(b) choose(set==b.dataset.s?'orig':b.dataset.s); };
$('menu').onclick=async e=>{ const b=e.target.closest('button'); if(!b||!ver) return;
  if(b.id=='share'){ const u=PUB+'#e='+pack({c:comp.id,v:ver.id,e:sets[set]}); try{ await navigator.clipboard.writeText(u); $('more').open=false; say('Ссылка скопирована. По ней откроется музыка с этими правками.'); }catch{ prompt2(u); } return; }
  if(b.id=='reset'){ if(!b.dataset.sure){ b.dataset.sure=1; b.textContent='Точно сбросить? Вернуть их будет нельзя'; setTimeout(()=>{ if(b.isConnected){ delete b.dataset.sure; b.textContent='Сбросить правки'; } },3500); return; } if(set=='mine'){ sets.mine=blank(); LS.set(key(),null); } else sets.link=null; $('more').open=false; choose('orig'); return; }
  $('more').open=false; await openVer(comp.versions.find(v=>v.id==b.dataset.v)); };
document.addEventListener('pointerdown',e=>{ if(!e.target.closest('#more')) $('more').open=false; });                                                 // щелчок мимо закрывает меню
$('more').onkeydown=e=>{ if(e.key=='Escape'){ $('more').open=false; $('more').firstElementChild.focus(); } };
function prompt2(u){ const i=document.createElement('input'); i.value=u; i.readOnly=true; i.className='btn'; i.style.width='100%'; $('menu').append(i); i.select(); say('Скопируй ссылку из поля в меню.'); }

// ---------- места и постройки ----------
const shown=()=>[...(comp.order.includes(place)?[place]:[]),...Object.keys(comp.extra).filter(n=>built[n]&&comp.extra[n]==place),...comp.always];
function drawPlaces(){ const one=comp.order.length<2; $('places').hidden=one; $('fade').closest('label').hidden=one; document.querySelectorAll('.b').forEach(b=>b.classList.toggle('dead',!comp.order.includes(b.dataset.p))); $('places').innerHTML=[...comp.order.map(n=>[n,comp.places[n][0],comp.places[n][1]]),['none','Только основа','#8d9992']].map(([n,t,c])=>`<button data-p="${n}" style="--c:${c}">${esc(t)}</button>`).join('')+Object.keys(comp.extra).map(n=>`<button class="x" data-x="${n}" aria-pressed="false" style="--c:${comp.places[n][1]}" title="Постройка: вступает в месте «${esc(comp.places[comp.extra[n]][0])}»">+ ${esc(comp.places[n][0])}</button>`).join(''); $('scene').hidden=!comp.scene; }
async function go(p,first){ asked=p; const P=comp.places[p]||['Только основа','#8d9992',comp.places.base[2]]; if(comp.order.includes(p)&&!E.packs[p]){ say('Загружаю: '+P[0]); await need(p); if(asked!=p) return; }
  place=p; sel.clear(); document.documentElement.style.setProperty('--glow',P[1]); document.querySelectorAll('#places [data-p]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.p==p));
  document.querySelectorAll('.b').forEach(b=>{ const on=b.dataset.p==(comp.light||p); b.classList.toggle('on',on); if(on){ const [x,y]=b.dataset.at.split(','); $('halo').style.cx=x; $('halo').style.cy=y; } }); for(const n of shown()) if(!open.has('#'+n)&&n!='base'){ open.add('#'+n); for(const i of lanesOf(n).slice(0,comp.lead?.[n]||1)) open.add(n+'/'+i); }           // ведущие инструменты места раскрыты сразу
  layout(); E.refreshLanes(); E.tick(); if(ready) say(P[2]); }
$('places').onclick=async e=>{ const b=e.target.closest('button'); if(!b||!ready) return; if(b.dataset.p) return go(b.dataset.p); const n=b.dataset.x; built[n]=!built[n]; b.setAttribute('aria-pressed',built[n]); if(built[n]){ say('Загружаю: '+comp.places[n][0]); await need(n); } go(built[n]?comp.extra[n]:place); };
document.querySelectorAll('.b').forEach(b=>b.onclick=()=>ready&&comp.order.includes(b.dataset.p)&&go(b.dataset.p));

// ---------- управление ----------
function buttons(){ const p=E?.playing, mid=!p&&E?.pos0>0; $('bPlay').disabled=$('bPause').disabled=$('bStop').disabled=!ready; $('bPlay').setAttribute('aria-pressed',!!p); $('bPause').setAttribute('aria-pressed',!!mid); $('undo').disabled=!undo.length; $('redo').disabled=!redo.length; $('dup').disabled=$('del').disabled=!sel.size; dirty=true; }
$('bPlay').onclick=()=>{ if(!E.playing) E.play(); buttons(); }; $('bPause').onclick=()=>{ E.playing?E.pause():E.pos0>0&&E.play(); buttons(); }; $('bStop').onclick=()=>{ E.stop(); view.t=0; buttons(); };
$('vol').oninput=()=>E&&(E.out.gain.value=+$('vol').value); $('fade').oninput=()=>{ const v=+$('fade').value; if(E) E.fade=v; $('fo').textContent=v.toFixed(1).replace('.',',')+' с'; };
function seek(t){ if(!ready) return; E.seek(Math.max(0,Math.min(song.loop-.001,t))); follow(true); buttons(); }
// такты: обычно одинаковые, но счёт может меняться по ходу вещи — тогда у версии есть meter: [[шагов всего, шагов в такте], ...]
let bars=[]; function meter(){ bars=[]; let i=0; for(const [n,d] of song.meter||[[Math.round(song.loop/song.beat),song.div]]) for(const e=i+n;i<e;i+=d) bars.push({i,d}); bars.at=new Map(bars.map((b,k)=>[b.i,k])); }
const barOf=t=>{ let k=bars.length-1; while(k&&bars[k].i*song.beat>t+1e-6) k--; return k; };
// части: [название, пояснение, длина в тактах]; без длины — все поровну
const parts=()=>{ let b=0; return comp.parts.map(([a,t,n=comp.bars/comp.parts.length])=>({a,t,n,b:(b+=n)-n})); };
function drawParts(){ const P=parts(); $('line').querySelectorAll(':scope>div:not([id])').forEach(d=>d.remove()); $('line').insertAdjacentHTML('afterbegin',P.map(p=>`<div${p.n/comp.bars<.12?' class="short"':''} title="${esc(p.a+': '+p.t)}"><b>${esc(p.a)}<time>${mmss(p.b*song.bar)}</time></b><span>${esc(p.t)}</span>${ver.claps.includes(p.b+p.n)?'<i></i>':''}</div>`).join('')); $('line').style.gridTemplateColumns=P.map(p=>p.n+'fr').join(' '); }
$('line').onpointerdown=e=>{ const L=$('line'), f=v=>{ const r=L.getBoundingClientRect(); seek((v.clientX-r.left)/r.width*song.loop); }; if(!ready) return; L.setPointerCapture(e.pointerId); f(e); L.onpointermove=f; L.onpointerup=L.onpointercancel=()=>L.onpointermove=null; };

// ---------- дорожки ----------
const lanesOf=n=>song.places[n].lanes.map((_,i)=>i).filter(i=>notes[n].some(o=>o.l==i));
function laneVol(n,i){ const q=mix[n+'/'+i]||{}, solo=shown().some(s=>song.places[s].lanes.some((_,j)=>mix[s+'/'+j]?.s)); return q.m||(solo&&!q.s)?0:q.v??1; }
const isHit=(n,o)=>/^(hit|loop)/.test(E.packs[n]?.smp[o.s]?.k||'');
function layout(){ if(!song) return; rows=[]; let y=26; for(const n of shown()){ rows.push({n,y,h:28}); y+=28; for(const i of lanesOf(n)){ const k=n+'/'+i, on=open.has(k), L=notes[n].filter(o=>o.l==i&&!o.x), hit=L.length?isHit(n,L[0]):false, r={n,i,k,on,hit,y,h:on?(hit?96:236):34,name:song.places[n].lanes[i]};
    if(hit){ r.kinds=[...new Set(notes[n].filter(o=>o.l==i).map(o=>o.s))].sort((a,b)=>a-b); } else { let lo=127,hi=0; for(const o of notes[n]) if(o.l==i){ lo=Math.min(lo,o.m,o.m0); hi=Math.max(hi,o.m,o.m0); } const add=Math.max(on?3:1,(on?16-(hi-lo):0)/2); r.lo=Math.floor(lo-add); r.hi=Math.ceil(hi+add); }
    rows.push(r); y+=r.h; } } H=y;
  $('rows').style.height=H+'px'; $('rows').innerHTML=rows.map(r=>r.k?`<div class="r${r.on?' open':''}" style="top:${r.y}px;height:${r.h}px" data-k="${r.k}"><button class="nm" title="${esc(r.name)}" aria-expanded="${r.on}">${esc(r.name)}</button><button class="q" data-q="m" title="Заглушить" aria-label="Заглушить: ${esc(r.name)}" aria-pressed="${!!mix[r.k]?.m}">M</button><button class="q s" data-q="s" title="Слушать только это" aria-label="Соло: ${esc(r.name)}" aria-pressed="${!!mix[r.k]?.s}">S</button><input type="range" min="0" max="2" step="0.02" value="${mix[r.k]?.v??1}" aria-label="Громкость: ${esc(r.name)}"></div>`:`<div class="g" style="top:${r.y}px;height:${r.h}px;--c:${comp.places[r.n][1]}">${esc(comp.places[r.n][0])}</div>`).join(''); fit(); }
$('rows').onclick=e=>{ const r=e.target.closest('.r'), b=e.target.closest('button'); if(!r||!b) return; const k=r.dataset.k; if(b.dataset.q){ const q=mix[k]??={}; q[b.dataset.q]=!q[b.dataset.q]; E.refreshLanes(); } else open.has(k)?open.delete(k):open.add(k); const s=b.className; layout(); $('rows').querySelector(`[data-k="${k}"] .${b.dataset.q?`q[data-q=${b.dataset.q}]`:'nm'}`)?.focus(); };
$('rows').oninput=e=>{ const k=e.target.closest('.r').dataset.k; (mix[k]??={}).v=+e.target.value; E.refreshLanes(); };

// ---------- холст с нотами ----------
const cv=$('cv'), g=cv.getContext('2d'); let W=0;
function fit(){ const w=cv.clientWidth, d=Math.min(2,devicePixelRatio||1); if(!w) return; W=w; cv.style.height=H+'px'; if(cv.width!=Math.round(w*d)||cv.height!=Math.round(H*d)){ cv.width=Math.round(w*d); cv.height=Math.round(H*d); } g.setTransform(d,0,0,d,0,0); dirty=true; }
new ResizeObserver(()=>{ if(cv.clientWidth!=W) fit(); }).observe(cv);
const span=()=>view.bars*song.bar, X=t=>(t-view.t)/span()*W, TT=x=>view.t+x/W*span();
const box=(r,o)=>{ if(r.hit){ const n=r.kinds.length, h=(r.h-8)/n, k=r.kinds.indexOf(o.s); return [r.y+4+h*k,Math.max(3,Math.min(h-1,20))]; } const h=(r.h-6)/(r.hi-r.lo+1); return [r.y+3+(r.hi-o.m)*h,Math.max(3,h-1)]; };
const wide=o=>Math.max(5,Math.min(o.d,isHit(o.st,o)?.3:99)/span()*W);
function draw(){ if(!song||!W) return; const p=E?E.pos():0; g.clearRect(0,0,W,H); const BAR=song.bar, eps=song.beat, edge=new Set(parts().map(p=>Math.round(p.b*BAR/eps)));
  for(const r of rows){ if(!r.k){ g.fillStyle='#141b18'; g.fillRect(0,r.y,W,r.h); continue; } if(r.on&&!r.hit){ const h=(r.h-6)/(r.hi-r.lo+1); for(let m=r.lo;m<=r.hi;m++) if([1,3,6,8,10].includes(((m%12)+12)%12)){ g.fillStyle='#121816'; g.fillRect(0,r.y+3+(r.hi-m)*h,W,h); } } g.fillStyle='#1d2623'; g.fillRect(0,r.y+r.h-1,W,1); }
  for(let i=Math.floor(view.t/eps);i*eps<=view.t+span();i++){ const x=X(i*eps), k=bars.at.get(i), bar=k!=null; if(!bar&&view.bars>16) continue; g.fillStyle=bar?(edge.has(i)?'#53635c':'#303c37'):'#1a211f'; g.fillRect(x,bar?0:26,1,H); if(bar&&(view.bars<20||k%4==0)){ g.fillStyle='#a8b0a8'; g.font='13px "Alegreya Sans",sans-serif'; g.fillText(k+1,x+5,17); } }
  for(const b of ver.claps) for(const q of[0,2]){ const x=X((b-1)*BAR+q*eps); if(x>-5&&x<W){ g.fillStyle='#e9e4d6'; g.fillRect(x,21,3,5); } }
  for(const r of rows) if(r.k){ const c=comp.places[r.n][1], off=!laneVol(r.n,r.i); for(const o of notes[r.n]) if(o.l==r.i&&!o.x) for(const s of[0,-song.loop]){ const x=X(o.t+s), w=wide(o); if(x>W||x+w<0||(s&&o.t+o.d<song.loop)) continue; const [y,h]=box(r,o), live=E.playing&&p>=o.t+s&&p<o.t+s+Math.max(.12,o.d);
      g.globalAlpha=off?.18:live?1:.42+.4*Math.max(0,Math.min(1,(o.G+20)/24)); g.fillStyle=live?'#fff':o.ed?'#ff9d6b':c; const hd=!r.hit&&o.att<.006?Math.max(5,Math.min(w,.3/span()*W)):w; if(hd<w){ const al=g.globalAlpha; g.globalAlpha=al*.28; g.fillRect(x+hd,y+h*.3,w-1-hd,Math.max(1,h*.4)); g.globalAlpha=al; } g.fillRect(x,y,hd-1,h);              // у щипка и удара яркое — само начало, хвост затухания бледный if(sel.has(o)){ g.globalAlpha=1; g.strokeStyle='#fff'; g.lineWidth=2; g.strokeRect(x-1,y-1,w+1,h+2); } g.globalAlpha=1;
      if(r.on&&!r.hit&&w>30&&h>10){ g.fillStyle='#0b100e'; g.font='12px "Alegreya Sans",sans-serif'; g.fillText('до ре♭ ре ми♭ ми фа соль♭ соль ля♭ ля си♭ си'.split(' ')[((Math.round(o.m)%12)+12)%12],x+4,y+h-2); } } }
  if(drag?.mode=='box'){ g.fillStyle='#ffffff1c'; g.strokeStyle='#ffffff88'; g.lineWidth=1; const {x0,y0,x1,y1}=drag; g.fillRect(x0,y0,x1-x0,y1-y0); g.strokeRect(x0,y0,x1-x0,y1-y0); }
  const x=X(p); if(x>=0&&x<=W){ g.fillStyle='#e9e4d6'; g.fillRect(x-1,0,2,H); } }
let was=0; function follow(force){ const p=E.pos(), s=span(), inside=p>=view.t&&p<view.t+s, wasIn=was>=view.t&&was<=view.t+s+.05; if(!inside&&(force||wasIn)&&!drag){ view.t=Math.min(song.loop-s,Math.floor(p/s)*s); dirty=true; } was=p; }
function frame(){ if(song&&E){ const p=E.pos(); if(E.playing) follow(); if(E.playing||dirty||drag){ dirty=false; draw(); const n=Math.floor(p); $('clock').innerHTML=`${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}<small>такт ${barOf(p)+1} из ${bars.length}</small>`; $('head').style.left=p/song.loop*100+'%'; $('win').style.left=view.t/song.loop*100+'%'; $('win').style.width=span()/song.loop*100+'%'; } } requestAnimationFrame(frame); }

// ---------- мышь и палец ----------
const at=e=>{ const r=cv.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top]; }, rowAt=y=>rows.find(r=>r.k&&y>=r.y&&y<r.y+r.h);
function find(x,y,pad=3){ const r=rowAt(y); if(!r) return null; let best=null,bd=1e9; for(const o of notes[r.n]) if(o.l==r.i&&!o.x) for(const s of[0,-song.loop]){ const a=X(o.t+s), w=wide(o), [b,h]=box(r,o), tall=r.on?pad:12; if(x>=a-pad&&x<=a+w+pad&&y>=b-tall&&y<=b+h+tall){ const d=Math.abs(y-b-h/2)+(x<a||x>a+w?20:0); if(d<bd){ bd=d; best={o,r,edge:!r.hit&&w>14&&x>a+w-7,s}; } } } return best; }
const unit=()=>+$('snap').value*song.beat, snap=v=>unit()?Math.round(v/unit())*unit():v, wrap=t=>((t%song.loop)+song.loop)%song.loop;
cv.onpointerdown=e=>{ if(!ready||e.button) return; const [x,y]=at(e); cv.setPointerCapture(e.pointerId); if(y<26){ drag={mode:'seek'}; seek(TT(x)); return; } const touch=e.pointerType=='touch', f=find(x,y,touch?9:3);
  if(!f){ if(!e.shiftKey) sel.clear(); drag=touch?{mode:'pan',x0:x,t:view.t}:{mode:'box',x0:x,y0:y,x1:x,y1:y,keep:new Set(sel)}; buttons(); return; }
  if(!mine()) return; let {o}=f; if(e.shiftKey){ sel.has(o)?sel.delete(o):sel.add(o); } else if(!sel.has(o)){ sel.clear(); sel.add(o); }
  const before=JSON.stringify(sets[set]); if(e.altKey){ const c=[...sel].map(clone); sel=new Set(c); o=c[0]; }                                              // Alt — тянем копию
  drag={mode:f.edge&&!e.altKey?'len':'move',x0:x,y0:y,r:f.r,before,o,moved:!!e.altKey,from:new Map([...sel].map(n=>[n,[n.t,n.m,n.d]])),semi:0}; E.audition(o.st,o); buttons(); };
cv.onpointermove=e=>{ const [x,y]=at(e); if(!drag){ const f=find(x,y); cv.style.cursor=y<26?'pointer':f?(f.edge?'ew-resize':'grab'):'default'; return; }
  if(drag.mode=='seek') return seek(TT(x)); if(drag.mode=='pan'){ view.t=Math.max(0,Math.min(song.loop-span(),drag.t-(x-drag.x0)/W*span())); dirty=true; return; }
  if(drag.mode=='box'){ drag.x1=x; drag.y1=y; sel=new Set(drag.keep); const [a,b]=[Math.min(x,drag.x0),Math.max(x,drag.x0)], [c,d]=[Math.min(y,drag.y0),Math.max(y,drag.y0)]; for(const r of rows) if(r.k&&r.y<d&&r.y+r.h>c) for(const o of notes[r.n]) if(o.l==r.i&&!o.x){ const q=X(o.t), [t,h]=box(r,o); if(q<b&&q+wide(o)>a&&t<d&&t+h>c) sel.add(o); } return; }
  const dt=(x-drag.x0)/W*span(); if(!drag.moved&&Math.abs(x-drag.x0)<4&&Math.abs(y-drag.y0)<4) return; drag.moved=true; cv.style.cursor='grabbing';
  if(drag.mode=='len'){ const q=snap(dt); for(const [n,[,,d]] of drag.from) n.d=Math.max(.08,d+q); return; }
  const q=snap(dt), r=drag.r, semi=r.on&&!r.hit?Math.round((drag.y0-y)/((r.h-6)/(r.hi-r.lo+1))):0; for(const [n,[t,m]] of drag.from){ n.t=wrap(t+q); if(!isHit(n.st,n)) n.m=Math.max(12,Math.min(115,m+semi)); } if(semi!=drag.semi){ drag.semi=semi; E.audition(drag.o.st,drag.o); } };
cv.onpointerup=cv.onpointercancel=()=>{ const d=drag; drag=null; if(!d) return; if((d.mode=='move'||d.mode=='len')){ if(d.moved) commit(d.before,[...d.from.keys()]); else if(set=='mine'&&!count(sets.mine)){ set='orig'; drawLib(); } } buttons(); };        // просто щёлкнули — набор правок не заводится
const clone=o=>{ const q={...o,id:'a'+(++newId),src:o.src||o.id,ed:true}; notes[o.st].push(q); return q; };
cv.ondblclick=e=>{ const [x,y]=at(e); if(!ready||y<26||find(x,y)) return; const r=rowAt(y); if(!r) return; if(!mine()) return; const t=wrap(unit()?Math.floor(TT(x)/unit())*unit():TT(x)), L=notes[r.n].filter(o=>o.l==r.i&&!o.x); if(!L.length) return; const s=L.reduce((a,b)=>Math.abs(b.t-t)<Math.abs(a.t-t)?b:a), before=JSON.stringify(sets[set]), q=clone(s); q.t=t; if(!r.hit&&r.on) q.m=Math.round(r.hi-(y-r.y-3)/((r.h-6)/(r.hi-r.lo+1))+.5); if(r.hit) q.s=s.s; sel=new Set([q]); commit(before,[q]); E.audition(q.st,q); };
cv.addEventListener('wheel',e=>{ const d=e.shiftKey?e.deltaY||e.deltaX:Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:0; if(!d||!song) return; e.preventDefault(); view.t=Math.max(0,Math.min(song.loop-span(),view.t+d/W*span())); dirty=true; },{passive:false});
function remove(){ if(!sel.size) return; const b=JSON.stringify(sets[set]), L=[...sel]; if(!mine()) return; for(const o of L) o.x=true; sel.clear(); commit(b,L); }
function duplicate(){ if(!sel.size||!mine()) return; const b=JSON.stringify(sets[set]), L=[...sel].map(clone); for(const o of L) o.t=wrap(o.t+bars[barOf(o.t)].d*song.beat); sel=new Set(L); commit(b,L); }
function nudge(dt,dm){ if(!sel.size||!mine()) return; const b=JSON.stringify(sets[set]), L=[...sel]; for(const o of L){ o.t=wrap(o.t+dt); if(!isHit(o.st,o)) o.m=Math.max(12,Math.min(115,o.m+dm)); } commit(b,L); if(dm) E.audition(L[0].st,L[0]); }
$('undo').onclick=()=>step(undo,redo); $('redo').onclick=()=>step(redo,undo); $('dup').onclick=duplicate; $('del').onclick=remove;
function drawZoom(){ $('zoom').innerHTML=[4,8,16,comp.bars].map((n,i)=>`<button class="btn" data-z="${n}" aria-pressed="${n==view.bars}">${i==3?'все':n}</button>`).join(''); }
$('zoom').onclick=e=>{ const b=e.target.closest('button'); if(!b||!song) return; const c=view.t+span()/2; view.bars=+b.dataset.z; view.t=Math.max(0,Math.min(song.loop-span(),Math.round((c-span()/2)/song.bar)*song.bar)); $('zoom').querySelectorAll('button').forEach(q=>q.setAttribute('aria-pressed',q==b)); dirty=true; };
addEventListener('keydown',e=>{ if(!ready||e.target.matches('input,select')) return; const c=e.ctrlKey||e.metaKey, k=e.code; if(k=='Space'){ if(e.target.matches('button')) e.target.blur(); e.preventDefault(); E.playing?E.pause():E.play(); buttons(); } else if(c&&k=='KeyZ'){ e.preventDefault(); e.shiftKey?step(redo,undo):step(undo,redo); } else if(c&&k=='KeyY'){ e.preventDefault(); step(redo,undo); } else if(c&&k=='KeyD'){ e.preventDefault(); duplicate(); } else if(k=='Delete'||k=='Backspace'){ if(sel.size){ e.preventDefault(); remove(); } } else if(k=='Escape'){ sel.clear(); buttons(); } else if(k.startsWith('Arrow')&&sel.size&&document.activeElement==cv){ e.preventDefault(); const u=unit()||.02; nudge(k=='ArrowLeft'?-u:k=='ArrowRight'?u:0,k=='ArrowUp'?1:k=='ArrowDown'?-1:0); } else if(!c&&/^Digit[1-6]$/.test(k)) go((comp.order.length>1?[...comp.order,'none']:comp.order)[+k[5]-1]||place); });
if(new URLSearchParams(location.search).has('test')) self.__t={get E(){return E},get notes(){return notes},get sets(){return sets},get rows(){return rows},get view(){return view},get set(){return set},get comp(){return comp},get ver(){return ver},get sel(){return sel},X,box};                 // ручка для проверок
frame(); boot();
