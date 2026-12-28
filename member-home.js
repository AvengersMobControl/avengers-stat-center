/* "My stats" home card, clan league race and shareable player card.
 * Read-only: everything comes from the approved event projection. The chosen
 * player is remembered only in this browser. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.AVENGERS_MEMBER_HOME=api;
})(typeof window!=='undefined'?window:globalThis,function(root){
  'use strict';
  const DAY=86400000,STORE='avengers-my-player';
  const KINDS={
    piggy:{label:'Big Pig',unit:'lines',color:'#ff6fc4'},
    space:{label:'Space Race',unit:'lightyears',color:'#43d7ff'},
    flash:{label:'Piggy Flashes',unit:'lines, whole set',color:'#ffd35c'},
    kraken:{label:'Kraken',unit:'million damage',color:'#ff9f56'}
  };
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num=(n,d=0)=>(Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:d});
  const big=n=>n>=1e6?num(n/1e6,2)+'M':n>=1e4?num(n/1e3,1)+'K':num(n);
  const score=(kind,v)=>kind==='space'?num(v,1)+'B':num(v,kind==='kraken'?1:0);
  const day=(d,year)=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',...(year?{year:'numeric'}:{})});
  const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
  const ordinal=n=>{const t=n%100,o=n%10;return num(n)+(t>10&&t<14?'th':o===1?'st':o===2?'nd':o===3?'rd':'th');};
  const statusKey=s=>String(s||'').toLowerCase().replace(/[-\s]/g,'');
  const live=events=>(events||[]).filter(e=>e.status!=='revoked');
  // Equal values share a place, like the ratings page.
  const place=(values,v)=>1+values.filter(x=>x>v).length;

  /* ---------- League race ---------- */
  function standings(events,clan,start,end){
    const people=new Map();let sparks=0,used=0,last=null;
    for(const e of live(events)){
      if(e.date<start||e.date>end)continue;
      let seen=false;
      for(const r of e.rows||[]){
        if(clan&&r.clan!==clan)continue;
        seen=true;sparks+=Number(r.sparks)||0;
        if(!r.player)continue;
        const p=people.get(r.player)||{name:r.player,sparks:0,events:0};
        p.sparks+=Number(r.sparks)||0;p.events++;people.set(r.player,p);
      }
      if(seen){used++;if(!last||e.date>last)last=e.date;}
    }
    const rows=[...people.values()].sort((a,b)=>b.sparks-a.sparks||a.name.localeCompare(b.name));
    rows.forEach(r=>{r.rank=1+rows.findIndex(x=>x.sparks===r.sparks);});
    return {rows,sparks:Math.round(sparks),events:used,last};
  }
  function leagueRace(events,clan,asOf,periodFor){
    const period=periodFor(asOf),now=standings(events,clan,period.start,asOf);
    if(!now.sparks){
      const start=addDays(period.start,-35),end=addDays(period.start,-1);
      return {final:true,period,shown:{start,end},...standings(events,clan,start,end)};
    }
    // Movement is measured against the table at the end of the previous league week.
    const week=Math.floor((Date.parse(now.last)-Date.parse(period.start))/(7*DAY));
    const before=week>0?standings(events,clan,period.start,addDays(period.start,week*7-1)):null;
    const old=new Map((before?.sparks?before.rows:[]).map(r=>[r.name,r.rank]));
    now.rows.forEach(r=>{r.move=!old.size?null:old.has(r.name)?old.get(r.name)-r.rank:'new';});
    return {final:false,period,shown:period,week:week+1,...now};
  }

  /* ---------- One player ---------- */
  const setKey=e=>e.metadata?.pool==='av2-week'?'pool|'+(e.metadata.poolWeek||e.date):e.metadata?.setId||e.date;
  // Results per player for one kind. A Flash result is the whole set of four.
  function board(events,kind){
    const groups=new Map();
    for(const e of live(events)){
      if(e.kind!==kind)continue;
      const key=kind==='flash'?setKey(e):e.id;
      const g=groups.get(key)||{key,date:e.date,scores:new Map()};
      if(e.date<g.date)g.date=e.date;
      for(const r of e.rows||[]){
        if(!r.player||!(Number(r.score)>0))continue;
        const id=r.clan+'|'+r.player,x=g.scores.get(id)||{name:r.player,clan:r.clan,score:0,parts:0};
        x.score=kind==='flash'?x.score+Number(r.score):Math.max(x.score,Number(r.score));x.parts++;
        g.scores.set(id,x);
      }
      groups.set(key,g);
    }
    return [...groups.values()].filter(g=>g.scores.size).sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
  }
  const boards=new Map();
  const cached=(P,kind)=>{const k=P.version+'|'+kind;if(!boards.has(k))boards.set(k,board(P.events,kind));return boards.get(k);};
  function kindSummary(P,kind,name){
    const mine=[];
    for(const g of cached(P,kind)){
      const own=[...g.scores.values()].filter(x=>x.name===name).sort((a,b)=>b.score-a.score)[0];
      if(own)mine.push({date:g.date,...own,peers:[...g.scores.values()].filter(x=>x.clan===own.clan).map(x=>x.score)});
    }
    if(!mine.length)return {kind,count:0};
    const last=mine.at(-1),prior=mine.slice(0,-1),best=Math.max(...mine.map(x=>x.score));
    const recent=prior.slice(-3),average=recent.length?recent.reduce((n,x)=>n+x.score,0)/recent.length:null;
    return {kind,count:mine.length,best,bestDate:mine.find(x=>x.score===best).date,
      last:last.score,lastDate:last.date,parts:last.parts,clan:last.clan,
      rank:place(last.peers,last.score),field:last.peers.length,
      newBest:prior.length>0&&last.score>Math.max(...prior.map(x=>x.score)),first:!prior.length,
      toBest:best-last.score,ofBest:last.score/best,
      change:recent.length===3&&(kind!=='flash'||last.parts>=4)?last.score/average-1:null,
      recent:mine.slice(-10).map(x=>x.score)};
  }
  function summary(name,asOf){
    const D=root.AVENGERS_DATA,P=root.AVENGERS_EVENT_PROJECTION,I=root.AVENGERS_MEMBER_PROFILE_INSIGHTS;
    const member=(D?.members||[]).find(m=>m.name===name);if(!member||!P)return null;
    const peers=D.members.filter(m=>statusKey(m.status)===statusKey(member.status));
    const clan=statusKey(member.status)==='av2'?'AV-2':'AVENGERS',rating=Number(member.ratingAdjusted)||0;
    // Sparks stay with the clan a player raced for, so look in both after a transfer.
    const races=I?[clan,clan==='AV-2'?'AVENGERS':'AV-2'].map(c=>{const race=leagueRace(P.events,c,asOf,I.periodFor);return {clan:c,race,row:race.rows.find(r=>r.name===name)||null};}):[];
    const found=races.filter(x=>x.row).sort((a,b)=>a.race.final-b.race.final||b.row.sparks-a.row.sparks)[0]||races[0]||{};
    const race=found.race||null,mine=found.row||null;
    const profile=root.AVENGERS_COMMUNITY?.achievementProfile(name)||null;
    const next=(profile?.categories||[]).filter(c=>c.next&&c.value>0).sort((a,b)=>b.progress-a.progress)[0]||null;
    return {name,member,clan,current:['active','av2'].includes(statusKey(member.status)),rating,
      ratingRank:place(peers.map(p=>Number(p.ratingAdjusted.toFixed(3))||0),Number(rating.toFixed(3))),ratingField:peers.length,
      kinds:Object.keys(KINDS).map(k=>kindSummary(P,k,name)),race,league:mine,leagueClan:found.clan||clan,next,badges:profile?.earned.length||0};
  }

  /* ---------- Remembered player ---------- */
  function remembered(){try{return root.localStorage.getItem(STORE)||'';}catch{return '';}}
  function remember(name){try{name?root.localStorage.setItem(STORE,name):root.localStorage.removeItem(STORE);}catch{/* private mode: lasts until the page closes */}}
  let chosen=null,picking=false,options={};
  const known=name=>{const D=root.AVENGERS_DATA;const n=D?.resolvePlayerName?D.resolvePlayerName(name):name;return (D?.members||[]).some(m=>m.name===n)?n:'';};

  function pickerHtml(current){
    const D=root.AVENGERS_DATA;
    const group=(label,test)=>{const list=D.members.filter(m=>test(statusKey(m.status))).map(m=>m.name).sort((a,b)=>a.localeCompare(b));
      return list.length?'<optgroup label="'+label+'">'+list.map(n=>'<option value="'+esc(n)+'"'+(n===current?' selected':'')+'>'+esc(n)+'</option>').join('')+'</optgroup>':'';};
    return '<section class="card mh-card mh-pick" aria-label="My stats"><div><h2>Which player are you?</h2>'+
      '<p>Pick your name once and this page opens on your own results.</p></div>'+
      '<div class="mh-pick-row"><label class="mh-sr" for="mhPlayer">Your player name</label><select id="mhPlayer"><option value="">Choose your name…</option>'+
      group('AVENGERS',s=>s==='active')+group('AV-2',s=>s==='av2')+group('AV-3',s=>s==='av3')+group('Past members',s=>!['active','av2','av3'].includes(s))+'</select>'+
      (current?'<button type="button" class="ghost-btn" data-mh="cancel">Cancel</button>':'')+'</div></section>';
  }
  function kindHtml(k){
    const meta=KINDS[k.kind];
    if(!k.count)return '<article class="mh-kind" style="--k:'+meta.color+'"><h3>'+meta.label+'</h3><p class="mh-none">No results yet</p></article>';
    const parts=k.kind==='flash'&&k.parts<4?' · '+k.parts+' of 4 Flashes':'';
    const badge=k.newBest?'<span class="mh-new">New personal best</span>':'';
    const trend=k.change===null?'':'<span class="'+(k.change>=0?'positive':'negative')+'">'+(k.change>=0?'+':'')+num(k.change*100)+'%</span> vs previous 3';
    return '<article class="mh-kind" style="--k:'+meta.color+'"><h3>'+meta.label+'</h3>'+
      '<strong class="mh-score">'+score(k.kind,k.last)+'</strong><span class="mh-unit">'+meta.unit+'</span>'+badge+
      '<p>'+day(k.lastDate)+parts+' · '+ordinal(k.rank)+' of '+num(k.field)+' '+esc(k.clan)+'</p>'+
      (trend?'<p>'+trend+'</p>':'')+
      '<div class="mh-bar" role="img" aria-label="Latest result is '+num(k.ofBest*100)+'% of your personal best"><i style="width:'+Math.max(2,Math.min(100,k.ofBest*100)).toFixed(1)+'%"></i></div>'+
      '<p class="mh-best">Best '+score(k.kind,k.best)+(k.toBest>0?' · '+score(k.kind,k.toBest)+' away':' · set '+day(k.bestDate))+'</p></article>';
  }
  function cardHtml(s){
    const league=s.race?(s.league?'<strong>'+ordinal(s.league.rank)+'</strong><span>in '+s.leagueClan+(s.race.final?' last league':'')+' · '+big(s.league.sparks)+' Sparks</span>':
      '<strong>—</strong><span>No results '+(s.race.final?'last':'this')+' league</span>'):'<strong>—</strong><span>Not available</span>';
    const next=s.next?'<strong>'+num(s.next.progress)+'%</strong><span>to '+esc(s.next.next.label)+'</span>':'<strong>'+num(s.badges)+'</strong><span>badges earned</span>';
    return '<section class="card mh-card" aria-label="My stats"><header class="mh-head"><div><span class="mh-eyebrow">My stats</span><h2>'+esc(s.name)+'</h2></div>'+
      '<div class="mh-actions"><button type="button" class="p2-primary-btn" data-mh="profile">Full profile</button>'+
      '<button type="button" class="ghost-btn" data-share-player-card="'+esc(s.name)+'">Share card</button>'+
      '<button type="button" class="ghost-btn" data-mh="change">Not you?</button></div></header>'+
      '<div class="mh-top"><div><small>Player rating</small><strong>'+Number(s.rating).toFixed(3)+'</strong><span>'+ordinal(s.ratingRank)+' of '+num(s.ratingField)+(s.current?' in '+s.clan:' past members')+'</span></div>'+
      '<div><small>Clan league</small>'+league+'</div><div><small>'+(s.next?'Next milestone':'Achievements')+'</small>'+next+'</div></div>'+
      '<div class="mh-kinds">'+s.kinds.map(kindHtml).join('')+'</div></section>';
  }
  function render(el,opts){
    if(!el)return;
    if(opts)options=opts;
    if(chosen===null)chosen=remembered();
    const name=known(chosen),s=name&&!picking?summary(name,options.asOf):null;
    el.innerHTML=s?cardHtml(s):pickerHtml(name);
    el.querySelector('#mhPlayer')?.addEventListener('change',e=>{if(!e.target.value)return;chosen=e.target.value;picking=false;remember(chosen);render(el);});
    el.querySelectorAll('[data-mh]').forEach(b=>b.addEventListener('click',()=>{
      if(b.dataset.mh==='profile')return options.openPlayer?.(name);
      picking=b.dataset.mh==='change';render(el);
      if(picking)el.querySelector('#mhPlayer')?.focus();
    }));
  }

  /* ---------- League race panel on the Overview ---------- */
  function leagueRaceHtml(asOf,status){
    const P=root.AVENGERS_EVENT_PROJECTION,I=root.AVENGERS_MEMBER_PROFILE_INSIGHTS;if(!P||!I)return '';
    const clan=status==='active'?'AVENGERS':status==='av2'?'AV-2':null;
    const r=leagueRace(P.events,clan,asOf,I.periodFor);if(!r.rows.length)return '';
    const me=known(chosen===null?remembered():chosen),top=Math.max(...r.rows.map(x=>x.sparks),1);
    const move=x=>r.final||x.move===null||x.move===undefined?'':x.move==='new'?'<span class="lr-move">new</span>':
      x.move>0?'<span class="lr-move positive" aria-label="up '+x.move+'">▲'+x.move+'</span>':x.move<0?'<span class="lr-move negative" aria-label="down '+-x.move+'">▼'+-x.move+'</span>':'<span class="lr-move" aria-label="no change">–</span>';
    const row=x=>'<li class="lr-row'+(x.name===me?' lr-me':'')+'"><b>'+x.rank+'</b><span class="lr-name"><button class="linkish" data-player="'+esc(x.name)+'">'+esc(x.name)+'</button>'+move(x)+
      '</span><span class="lr-track"><i style="width:'+(x.sparks/top*100).toFixed(1)+'%"></i></span><strong>'+big(x.sparks)+'</strong></li>';
    const lead=r.rows.slice(0,10),rest=r.rows.slice(10),mine=rest.find(x=>x.name===me);
    return '<div class="card lr-card" data-league-race="'+(r.final?'final':'live')+'"><div class="card-header"><div><div class="card-title">'+(r.final?'Last league: final standings':'Sparks race')+'</div>'+
      '<div class="card-sub">'+day(r.shown.start)+' – '+day(r.shown.end,true)+' · '+(clan||'AVENGERS and AV-2')+' · '+big(r.sparks)+' recorded Sparks</div></div>'+
      '<span class="event-chip">'+(r.final?'FINAL':'WEEK '+r.week+' OF 5')+'</span></div><div class="card-body">'+
      (r.final?'<p class="lr-note">The new league started '+day(r.period.start)+'. The race begins with its first Sparks.</p>':'')+
      '<ol class="lr-list">'+lead.map(row).join('')+(mine?'<li class="lr-gap" aria-hidden="true">⋯</li>'+row(mine):'')+'</ol>'+
      (rest.length?'<details class="lr-more"><summary>Show all '+r.rows.length+' players</summary><ol class="lr-list">'+rest.map(row).join('')+'</ol></details>':'')+
      '<p class="lr-note">Sparks from recorded results, counted for the clan each player raced for.'+(r.final||r.week<2?'':' Arrows compare with the end of last week.')+'</p></div></div>';
  }

  /* ---------- Shareable card ---------- */
  function draw(s,asOf){
    const W=1200,H=675,c=document.createElement('canvas');c.width=W;c.height=H;
    const x=c.getContext('2d');if(!x)throw Error('Image export is unavailable in this browser.');
    const font=(w,px)=>{x.font=w+' '+px+'px Inter,system-ui,-apple-system,"Segoe UI",sans-serif';};
    const box=(l,t,w,h,r,fill,stroke)=>{x.beginPath();x.roundRect?x.roundRect(l,t,w,h,r):x.rect(l,t,w,h);x.fillStyle=fill;x.fill();if(stroke){x.strokeStyle=stroke;x.lineWidth=2;x.stroke();}};
    const text=(v,l,t,color,align='left',max)=>{x.fillStyle=color;x.textAlign=align;let v2=String(v);if(max)while(v2.length>1&&x.measureText(v2).width>max)v2=v2.slice(0,-2)+'…';x.fillText(v2,l,t);};
    const bg=x.createLinearGradient(0,0,W,H);bg.addColorStop(0,'#0b1430');bg.addColorStop(.55,'#120f33');bg.addColorStop(1,'#070c1c');x.fillStyle=bg;x.fillRect(0,0,W,H);
    const glow=x.createRadialGradient(1010,60,20,1010,60,520);glow.addColorStop(0,'rgba(139,92,255,.42)');glow.addColorStop(1,'rgba(139,92,255,0)');x.fillStyle=glow;x.fillRect(0,0,W,H);
    font(800,22);text('AVENGERS STAT CENTER',56,66,'#9fb4ff');
    let size=72;do{font(900,size);size-=4;}while(size>34&&x.measureText(s.name).width>730);
    text(s.name,54,146,'#ffffff');
    font(650,25);text((s.current?s.clan:'Past member')+'  ·  '+num(s.badges)+' badges earned'+(s.league?'  ·  '+ordinal(s.league.rank)+' in '+s.leagueClan+(s.race.final?' last league':' this league'):''),56,190,'#b9c6e6','left',760);
    box(856,44,288,152,24,'rgba(255,255,255,.07)','rgba(255,215,106,.55)');
    font(750,20);text('PLAYER RATING',1000,80,'#ffd76a','center');font(900,62);text(Number(s.rating).toFixed(3),1000,143,'#ffffff','center');
    font(650,20);text(ordinal(s.ratingRank)+' of '+num(s.ratingField)+(s.current?' in '+s.clan:' past members'),1000,176,'#c9d4ee','center');
    s.kinds.forEach((k,i)=>{
      const meta=KINDS[k.kind],l=56+i*276,t=232,w=260,h=352;
      box(l,t,w,h,22,'rgba(10,18,42,.82)');x.save();x.clip();x.fillStyle=meta.color;x.fillRect(l,t,w,8);x.restore();box(l,t,w,h,22,'rgba(0,0,0,0)','rgba(140,160,220,.28)');
      font(800,24);text(meta.label,l+22,t+50,meta.color);
      if(!k.count){font(650,22);text('No results yet',l+22,t+104,'#8fa0c4');return;}
      font(700,17);text('PERSONAL BEST',l+22,t+88,'#8fa0c4');
      let px=48;do{font(900,px);px-=3;}while(px>26&&x.measureText(score(k.kind,k.best)).width>w-44);
      text(score(k.kind,k.best),l+22,t+138,'#ffffff');
      font(600,18);text(meta.unit,l+22,t+164,'#8fa0c4');
      // Last ten results, oldest to newest.
      const m=Math.max(...k.recent),n=k.recent.length,gap=6,bw=(w-44-gap*9)/10;
      k.recent.forEach((v,j)=>{const bh=Math.max(4,v/m*76);x.globalAlpha=j===n-1?1:.42;box(l+22+j*(bw+gap),t+262-bh,bw,bh,3,meta.color);x.globalAlpha=1;});
      font(700,17);text((k.newBest?'NEW BEST · ':'LATEST · ')+day(k.lastDate).toUpperCase(),l+22,t+296,k.newBest?'#6ff0a3':'#8fa0c4');
      font(800,24);text(score(k.kind,k.last),l+22,t+328,k.newBest?'#6ff0a3':'#e8eeff','left',w-44);
    });
    font(600,18);text('Results through '+day(root.AVENGERS_DATA.meta?.latestResult||asOf,true)+'. Bars show the last 10 results.',56,632,'#8fa0c4');
    text('avengersmobcontrol.github.io/avengers-stat-center',1144,632,'#8fa0c4','right');
    return c;
  }
  async function share(name){
    const asOf=options.asOf||new Date().toISOString().slice(0,10),s=summary(known(name),asOf);if(!s)return;
    const canvas=draw(s,asOf),blob=await new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('Image export failed.')),'image/png'));
    const file=s.name.replace(/[^\w-]+/g,'_').replace(/^_+|_+$/g,'')+'-player-card.png',url=URL.createObjectURL(blob),back=document.activeElement;
    let png=null;try{png=new File([blob],file,{type:'image/png'});}catch{/* older browsers */}
    const canShare=Boolean(png&&navigator.canShare?.({files:[png]})),canCopy=Boolean(root.ClipboardItem&&navigator.clipboard?.write);
    const d=document.createElement('div');d.className='mh-share';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-label','Player card for '+s.name);
    d.innerHTML='<div class="mh-share-box"><img alt="Player card for '+esc(s.name)+'" src="'+url+'"><div class="mh-share-row">'+
      (canShare?'<button type="button" class="p2-primary-btn" data-act="share">Share</button>':'')+
      '<a class="'+(canShare?'ghost-btn':'p2-primary-btn')+'" download="'+esc(file)+'" href="'+url+'">Save image</a>'+
      (canCopy?'<button type="button" class="ghost-btn" data-act="copy">Copy image</button>':'')+
      '<button type="button" class="ghost-btn" data-act="close">Close</button></div><p role="status"></p></div>';
    const status=d.querySelector('[role=status]');
    const close=()=>{d.remove();URL.revokeObjectURL(url);document.removeEventListener('keydown',key,true);back?.focus?.();};
    const key=e=>{if(e.key==='Escape'){e.stopPropagation();close();}};
    d.addEventListener('click',async e=>{
      const act=e.target===d?'close':e.target.dataset?.act;
      if(act==='close')return close();
      try{
        if(act==='share')await navigator.share({files:[png],title:s.name});
        if(act==='copy'){await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);status.textContent='Copied. Paste it into Discord.';}
      }catch(err){if(err?.name!=='AbortError')status.textContent='That did not work here. Use Save image instead.';}
    });
    document.addEventListener('keydown',key,true);document.body.append(d);d.querySelector('button,a').focus();
  }
  if(typeof document!=='undefined')document.addEventListener('click',e=>{
    const b=e.target.closest?.('[data-share-player-card]');
    if(b)share(b.dataset.sharePlayerCard).catch(err=>{b.textContent=err.message||'Image unavailable';});
  });
  return {standings,leagueRace,board,kindSummary,summary,render,leagueRaceHtml,share,draw};
});
