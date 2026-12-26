/* =====================================================================
   engine.js — звук. Собирает музыку из нот и сэмплов прямо в браузере.

   Как устроено:
   * у каждого места свой набор нот, сэмплов и обработки (фильтры, зал);
   * одни общие часы: любая нота знает свою секунду в петле, поэтому
     места не могут разъехаться, даже если включать их на ходу;
   * играют только слышные места. При переходе новое место подхватывает
     ноты с середины, старое плавно гаснет и выключается;
   * правка ноты слышна сразу: ещё не прозвучавшее снимаем и ставим заново.
   Партитура приходит файлом (см. export_studio.py), кода под неё нет.
   ===================================================================== */
const db=x=>10**(x/20);
export const FIELDS=['l','s','t','m','d','G','pan','att','rel','sw','gf','gl','det','vd','vf','cr'];      // порядок чисел ноты в файле версии

export class Engine{
  constructor(ctx){
    this.ctx=ctx; this.packs={}; this.stems={}; this.song=null; this.playing=false; this.pos0=0; this.t0=0; this.ahead=.25; this.fade=1.8; this.want=()=>0;
    const lim=ctx.createDynamicsCompressor(); lim.threshold.value=-4; lim.knee.value=3; lim.ratio.value=16; lim.attack.value=.003; lim.release.value=.18;       // страховка от перегруза
    this.out=ctx.createGain(); this.out.connect(lim); lim.connect(ctx.destination);
  }
  // --- лента сэмплов места: щелчок в начале — метка, от неё отсчитаны все сэмплы (так не мешает задержка mp3) ---
  async load(name,url,progress,tag=''){
    if(this.packs[name]) return this.packs[name];
    const [table,bytes]=await Promise.all([fetch(url+'.json'+tag).then(r=>{ if(!r.ok) throw Error(name+': '+r.status); return r.json(); }),(async()=>{ const r=await fetch(url+'.mp3'+tag); if(!r.ok) throw Error(name+': '+r.status); const rd=r.body.getReader(), a=[]; for(;;){ const {done,value}=await rd.read(); if(done) break; a.push(value); progress?.(value.length); } return new Blob(a).arrayBuffer(); })()]);
    const buf=await this.ctx.decodeAudioData(bytes), x=buf.getChannelData(0); let k=0; while(k<44100&&Math.abs(x[k])<.3) k++;
    const p={buf,smp:table.map(([k_,m,o,d,g])=>({k:k_,m,o:o+k/buf.sampleRate,d,g:g*1.07}))}; return this.packs[name]=p;
  }
  // --- партитура: собираем обработку каждого места ---
  setSong(song){ const keep=this.playing?this.pos():this.pos0; for(const n in this.stems) this.drop(n); this.song=song; if(this.playing) this.t0=this.ctx.currentTime+.04-keep; }
  build(name){
    const c=this.ctx, S=this.song, P=S.places[name], pack=this.packs[name], st={name,P,pack,voices:new Set(),upto:0,on:false,lane:[]};
    st.fade=c.createGain(); st.fade.gain.value=0; st.fade.connect(this.out); st.arc=c.createGain(); st.arc.gain.value=db(S.gain[name]); st.arc.connect(st.fade);
    const conv={}, hall=k=>{ if(conv[k]) return conv[k]; const s=pack.smp.find(s=>s.k=='ir:'+k), sr=pack.buf.sampleRate, n=Math.floor(s.d*sr), b=c.createBuffer(2,n,sr); for(const ch of[0,1]){ const d=pack.buf.getChannelData(Math.min(ch,pack.buf.numberOfChannels-1)).subarray(Math.round(s.o*sr),Math.round(s.o*sr)+n), t=b.getChannelData(ch); for(let i=0;i<d.length;i++) t[i]=d[i]*s.g; }
      const v=c.createConvolver(); v.normalize=false; v.buffer=b; v.connect(st.arc); return conv[k]=v; };
    const bus={}, gain=(v,to)=>{ const g=c.createGain(); g.gain.value=v; g.connect(to); return g; };
    for(const f of S.fx[name]){
      const end=c.createGain(); let head=end; const chain=[], bq=(type,fr,q,g)=>{ const b=c.createBiquadFilter(); b.type=type; b.frequency.value=fr; if(q) b.Q.value=q; if(g) b.gain.value=g; chain.push(b); };
      if(f.hp) bq('highpass',f.hp,-3.01); if(f.sh) bq('highshelf',f.sh[0]*(f.sh[1]>0?.74:1),0,f.sh[1]); if(f.pk) bq('peaking',f.pk[0],f.pk[1]*.58,f.pk[2]); if(f.lp) bq('lowpass',f.lp,-3.01);
      if(f.sat){ const [pre,d,post]=f.sat, w=c.createWaveShaper(), a=c.createGain(), z=c.createGain(), cv=new Float32Array(2049); for(let i=0;i<2049;i++) cv[i]=Math.tanh((i/1024-1)*5); w.curve=cv; w.oversample='2x'; a.gain.value=pre*d/5; z.gain.value=post/d; chain.push(a,w,z); }
      for(let i=chain.length-1;i>=0;i--){ chain[i].connect(head); head=chain[i]; }
      const dry=gain(f.dry,st.arc); end.connect(dry);
      for(const k in f.wet){ const w=gain(f.wet[k],hall(k)); if(f.whp){ const b=c.createBiquadFilter(); b.type='highpass'; b.frequency.value=f.whp; b.connect(w); end.connect(b); } else end.connect(w); }
      if(f.tap) for(const [sec,g,swap] of f.tap){ const dl=c.createDelay(4); dl.delayTime.value=sec; end.connect(dl); let o=gain(g,c.createGain()); dl.connect(o); if(swap){ const sp=c.createChannelSplitter(2), mg=c.createChannelMerger(2); o.disconnect(); o.connect(sp); sp.connect(mg,0,1); sp.connect(mg,1,0); o=mg; } else { const t=c.createGain(); o.disconnect(); o.connect(t); o=t; } for(const [v,to] of[[f.tdry,st.arc],[f.twet,hall('h')]]) o.connect(gain(v,to)); }
      for(const b of f.b){ const [id,g]=Array.isArray(b)?b:[b,1]; bus[id]=gain(g,head); }
    }
    P.lanes.forEach((_,i)=>{ const g=c.createGain(); g.gain.value=this.laneVol(name,i); g.connect(bus[P.bus[i]]); st.lane[i]=g; });
    return this.stems[name]=st;
  }
  laneVol(){ return 1; }                                                    // интерфейс подставляет сюда громкость, «тихо» и «соло»
  refreshLanes(){ for(const n in this.stems) this.stems[n].lane.forEach((g,i)=>g.gain.setTargetAtTime(this.laneVol(n,i),this.ctx.currentTime,.02)); }
  drop(name){ const st=this.stems[name]; if(!st) return; const n=this.ctx.currentTime; st.fade.gain.cancelScheduledValues(n); st.fade.gain.setTargetAtTime(0,n,.03); for(const v of st.voices) this.kill(v,.15); setTimeout(()=>{ st.fade.disconnect(); st.arc.disconnect(); },400); delete this.stems[name]; }

  // --- управление ---
  pos(){ const L=this.song?.loop||64; return this.playing?(((this.ctx.currentTime-this.t0)%L)+L)%L:this.pos0; }
  play(){ if(this.playing) return; this.ctx.resume(); this.t0=this.ctx.currentTime+.06-this.pos0; this.playing=true; for(const n in this.stems) this.stems[n].on=false; this.tick(true); }
  hush(){ for(const n in this.stems){ for(const v of this.stems[n].voices) this.kill(v,.06); this.stems[n].on=false; } }
  pause(){ if(!this.playing) return; this.pos0=this.pos(); this.playing=false; this.hush(); }
  stop(){ this.playing=false; this.pos0=0; for(const n in this.stems) this.drop(n); }                                     // выбрасываем и хвосты зала
  seek(p){ if(!this.playing){ this.pos0=p; return; } this.hush(); this.t0=this.ctx.currentTime+.05-p; this.tick(true); }

  // --- сердце: раз в 50 мс ставим в очередь то, что прозвучит в ближайшие ahead секунд ---
  tick(fast){
    if(!this.song||!this.playing) return; const n=this.ctx.currentTime, L=this.song.loop, to=n+this.ahead;
    for(const name in this.song.places){
      const w=this.want(name); let st=this.stems[name]; if(!w&&!st) continue; if(!this.packs[name]) continue; if(!st) st=this.build(name);
      if(st.target!==w){ const p=st.fade.gain, v=p.value; st.target=w; p.cancelScheduledValues(n); p.setValueAtTime(v,n); p.setTargetAtTime(w,n,fast?.01:this.fade/(w>v?4.5:3)); st.off=w?0:n+this.fade*2.6; }          // входит чуть быстрее, чем уходит: посередине нет провала
      if(!w&&n>st.off){ this.drop(name); continue; }
      const a=this.song.arc, k=a.t?(a.k[name]??1):0; if(k){ const p=(((n+.05-this.t0)%L)+L)%L; let i=0; while(i<a.t.length-2&&a.t[i+1]<p) i++; const y=a.v[i]+(a.v[i+1]-a.v[i])*(p-a.t[i])/(a.t[i+1]-a.t[i]); st.arc.gain.setTargetAtTime(db(this.song.gain[name]+y*k),n,fast?.001:.06); }
      let from=st.upto; if(!st.on){ st.on=true; from=Math.max(n+.015,this.t0); for(const e of st.P.notes) if(!e.x){ const o=this.occ(e,from)-L, el=from-o; if(el<e.d+e.rel-.08&&el>0) this.voice(st,e,from,el); } }
      for(const e of st.P.notes) if(!e.x){ const o=this.occ(e,from); if(o<to) this.voice(st,e,o,0); }
      st.upto=Math.max(from,to);
    }
  }
  occ(e,from){ const L=this.song.loop, o=this.t0+e.t; return o+Math.ceil((from-o)/L)*L; }                                   // ближайшее звучание ноты не раньше from

  // панорама — баланс каналов, а не штатный StereoPanner: тот складывает левый с правым, и записи с широким стерео (бокалы) гаснут
  panTo(st,l,pan){ const k=l+':'+Math.round(pan*20), m=st.pan??={}; if(m[k]) return m[k]; const c=this.ctx, x=(pan+1)*Math.PI/4, sp=c.createChannelSplitter(2), mg=c.createChannelMerger(2), inp=c.createGain(); inp.channelCount=2; inp.channelCountMode='explicit'; inp.connect(sp); [Math.cos(x),Math.sin(x)].forEach((v,i)=>{ const g=c.createGain(); g.gain.value=v*Math.SQRT2; sp.connect(g,i); g.connect(mg,0,i); }); mg.connect(st.lane[l]); return m[k]=inp; }
  // --- один голос: сэмпл -> огибающая -> панорама -> дорожка ---
  pick(st,e){ let s=st.pack.smp[e.s]; if(Math.abs(e.m-e.m0)>2&&!/^(hit|loop)/.test(s.k)) for(const q of st.pack.smp) if(q.k==s.k&&Math.abs(q.m-e.m)<Math.abs(s.m-e.m)-.01) s=q; return s; }   // унесли ноту далеко — берём более близкий сэмпл
  voice(st,e,when,el,dur){
    const c=this.ctx, s=this.pick(st,e), d=dur??e.d, r1=2**((e.m+(e.det||0)/100-s.m)/12), r0=2**((e.m+(e.gf||0)+(e.det||0)/100-s.m)/12), gl=e.gl||0;
    const ate=el<gl?r0*el+(r1-r0)*el*el/2/gl:(gl?(r0+r1)/2*gl:0)+r1*(el-gl); if(ate>=s.d-.02) return;                       // сэмпл к этому моменту уже отзвучал
    const b=c.createBufferSource(); b.buffer=st.pack.buf; const pr=b.playbackRate; if(gl&&el<gl){ pr.setValueAtTime(r0+(r1-r0)*el/gl,when); pr.linearRampToValueAtTime(r1,when+gl-el); } else pr.setValueAtTime(r1,when);
    const G=db(e.G)*s.g, g=c.createGain(), q=g.gain, sw=e.sw||0, cr=e.cr||0, env=x=>{ let a=(x<e.att?.5-.5*Math.cos(Math.PI*x/e.att):1)*(cr?10**(cr/20*Math.min(1,x/d)):1); if(x>=d){ const y=Math.min(1,(x-d)/e.rel); a*=(1-y)**2*(1-sw); } else if(sw) a*=1-sw+sw*Math.sin(Math.PI*x/d); return a*G; };
    const pts=[e.att/2,e.att,d,d+e.rel/3,d+e.rel*2/3,d+e.rel]; if(sw||cr) for(let i=1;i<10;i++) pts.push(d*i/10); q.setValueAtTime(env(el),when); if(el) { q.setValueAtTime(0,when); q.linearRampToValueAtTime(env(el+.03),when+.03); } for(const p of pts.sort((a,b_)=>a-b_)) if(p>el+(el?.031:0)) q.linearRampToValueAtTime(env(p),when+p-el);
    let osc; if(e.vd){ osc=c.createOscillator(); const og=c.createGain(); osc.frequency.value=e.vf; og.gain.setValueAtTime(0,when); og.gain.linearRampToValueAtTime(e.vd*r1,when+.27); osc.connect(og); og.connect(pr); osc.start(when); }
    b.connect(g); g.connect(this.panTo(st,e.l,e.pan||0));
    const end=when+d+e.rel-el+.02; b.start(when,s.o+ate,s.d-ate); b.stop(end); const v={b,g,e,st,when,end,osc}; st.voices.add(v); b.onended=()=>{ st.voices.delete(v); g.disconnect(); osc?.stop(); }; return v;
  }
  kill(v,f=.04){ const n=this.ctx.currentTime; try{ if(v.when>n){ v.b.stop(); v.st.voices.delete(v); } else { v.g.gain.cancelScheduledValues(n); v.g.gain.setTargetAtTime(0,n,f/3); v.b.stop(n+f*2); } }catch{} }
  // нота изменилась: снимаем её голоса и, если её новое место вот-вот прозвучит, ставим заново
  touch(name,e){ const st=this.stems[name]; if(!st||!this.playing) return; for(const v of st.voices) if(v.e===e) this.kill(v); if(e.x) return; const n=this.ctx.currentTime+.01, o=this.occ(e,n); if(o<st.upto) this.voice(st,e,o,0); }
  // дать послушать одну ноту (схватили мышью или подвинули)
  audition(name,e){ if(!this.packs[name]) return; this.ctx.resume(); const st=this.stems[name]||this.build(name), n=this.ctx.currentTime+.01; if(!st.target&&!this.playing){ st.fade.gain.cancelScheduledValues(n); st.fade.gain.setValueAtTime(1,n); st.target=undefined; } if(this.last) this.kill(this.last,.05); this.last=this.voice(st,e,n,0,Math.min(e.d,.9)); }
}
