(function(){
  'use strict';
  const K=window.AVENGERS_KRAKEN_DATA;
  const D=window.AVENGERS_DATA||{members:[]};
  const S=window.AVENGERS_SPARKS_SNAPSHOT||{currentAvengers:[]};
  if(!K) return;

  let view='overview';
  let eventKey=(K.months||[]).at(-1)?.key||'sept';
  let pbEventKey=eventKey;
  let pbSort='newpb';
  let pbExpanded=false;
  let breakdownKey=eventKey;
  let progressAll=false;
  let rosterFilter=document.getElementById('globalStatusFilter')?.value||'active';

  const fmt=(v,d=0)=>(Number(v)||0).toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d});
  const pct=v=>((Number(v)||0)*100).toFixed(1)+'%';
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
  const rosterMode=()=>rosterFilter;
  const memberMap=new Map((D.members||[]).map(m=>[m.name,m]));
  const currentAvengers=new Set((S.currentAvengers||[]).map(x=>x.name));

  const norm=s=>{
    const x=String(s||'').toLowerCase().replace(/[-\s]/g,'');
    if(x==='active') return 'active';
    if(x==='av2') return 'av2';
    if(x==='av3') return 'av3';
    return 'inactive';
  };
  const currentStatus=(name,fallback='')=>{
    if(currentAvengers.size && currentAvengers.has(name)) return 'Active';
    const stored=memberMap.get(name)?.status||fallback;
    if(currentAvengers.size && norm(stored)==='active') return 'Inactive';
    if(norm(stored)==='av2') return 'AV2';
    return stored||'Inactive';
  };
  const allowed=p=>{
    const m=rosterMode();
    const st=norm(currentStatus(p.name,p.status));
    if(m==='active') return st==='active';
    if(m==='av2') return st==='av2';
    if(m==='inactive') return st==='inactive';
    return true;
  };
  const players=()=>K.players.filter(allowed);
  const avg=a=>a.length?a.reduce((s,x)=>s+(Number(x)||0),0)/a.length:0;
  const monthIndex=key=>(K.months||[]).findIndex(m=>m.key===key);
  const monthMeta=key=>(K.months||[]).find(m=>m.key===key)||{key,label:key};
  const monthLabel=key=>monthMeta(key).label+' 2026';
  const monthKeys=()=>(K.months||[]).map(m=>m.key);

  // Historical cohorts are event-time memberships, never current roster status.
  const septemberAV2=new Set(['av-mendoria','av-neez','av-excalibur']);
  const legacyEventClanFor=(key,name)=>key==='sept'&&septemberAV2.has(String(name||'').trim().toLowerCase())?'AV-2':'AVENGERS';
  const projectionRow=(key,name)=>window.AVENGERS_EVENT_PROJECTION?.events.find(e=>e.id==='kraken|'+key&&e.status!=='revoked')?.rows.find(r=>r.player===name);
  const eventClanFor=(key,name)=>window.AVENGERS_EVENT_PROJECTION?(projectionRow(key,name)?.clan||'Unknown'):legacyEventClanFor(key,name);
  const eventSparksFor=(p,key)=>key==='oct' ? Number(p.octSparks)||0 : window.AVENGERS_EVENT_PROJECTION?
    Number(projectionRow(key,p.name)?.sparks)||0:(Number(p[key])||0)*(eventClanFor(key,p.name)==='AV-2'?500:750);
  const eventClanBadge=clan=>'<span class="status '+(clan==='AV-2'?'av2':'active')+'">'+esc(clan)+'</span>';

  function statusBadge(s,name=''){
    if(String(name).toLowerCase()==='av-lucky') return '<span class="status inactive notranslate" translate="no">inactive-cheater</span>';
    const n=norm(s);
    const label={active:'Active',av2:'AV-2',av3:'AV-3'}[n]||'Inactive';
    return '<span class="status '+n+'">'+label+'</span>';
  }
  function playerButton(name){
    return '<button class="kr-player-link" data-kr-player="'+esc(name)+'">'+esc(name)+'</button>';
  }

  function scoreThrough(p,key){
    const idx=monthIndex(key);
    const keys=monthKeys().slice(0,idx+1);
    const vals=keys.map(k=>Number(p[k])||0).filter(v=>v>0);
    return {
      pb:vals.length?Math.max(...vals):0,
      avg:avg(vals),
      events:vals.length
    };
  }

  function eventPlayers(key, filtered=true){
    const selected=clan=>!filtered||rosterFilter==='all'||
      (rosterFilter==='active'&&clan==='AVENGERS')||
      (rosterFilter==='av2'&&clan==='AV-2');
    if(key==='oct' && Array.isArray(K.octEventRows)){
      const byName=new Map((K.players||[]).map(p=>[p.name,p]));
      return K.octEventRows.filter(r=>r.damage>0&&selected(r.clan))
        .map(r=>{
          const canonical=String(D.aliasMap?.[r.name]||r.name);
          const base=byName.get(canonical)||byName.get(r.name)||{};
          return {...base,name:r.name,oct:r.damage,eventClan:r.clan,octSparks:r.sparks,octRank:r.rank};
        }).sort((a,b)=>b.oct-a.oct);
    }
    return (K.players||[]).filter(p=>Number(p[key])>0&&selected(eventClanFor(key,p.name)))
      .map(p=>({...p,eventClan:eventClanFor(key,p.name)}))
      .sort((a,b)=>(Number(b[key])||0)-(Number(a[key])||0));
  }
  function eventSummary(key,filtered=false){
    const list=eventPlayers(key,filtered);
    const vals=list.map(p=>Number(p[key])||0);
    const idx=monthIndex(key);
    const prior=monthKeys().slice(0,Math.max(0,idx));
    const pbCount=list.filter(p=>{
      const old=prior.map(k=>Number(p[k])||0).filter(v=>v>0);
      return old.length && (Number(p[key])||0)>Math.max(...old);
    }).length;
    return {
      list,
      players:list.length,
      total:vals.reduce((s,v)=>s+v,0),
      sparks:list.reduce((s,p)=>s+eventSparksFor(p,key),0),
      avg:avg(vals),
      leader:list[0]||null,
      pbCount
    };
  }

  function monthlyTrend(){
    return (K.months||[]).map(m=>{
      const list=eventPlayers(m.key,true);
      const vals=list.map(p=>Number(p[m.key])||0);
      return {label:m.label,key:m.key,avg:avg(vals),players:vals.length,total:vals.reduce((s,v)=>s+v,0)};
    }).filter(x=>x.players>0);
  }

  function chart(data){
    if(!data.length)return '<div class="empty">No Kraken history for this roster filter.</div>';
    const w=700,h=230,padL=58,padR=18,padT=28,padB=32;
    const vals=data.map(x=>x.avg);
    const max=Math.max(...vals,1), min=0;
    const pw=w-padL-padR, ph=h-padT-padB;
    const pts=data.map((d,i)=>({
      x:padL+(i/(Math.max(data.length-1,1)))*pw,
      y:padT+(1-(d.avg-min)/(max-min||1))*ph,
      d
    }));
    const path=pts.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+','+p.y.toFixed(1)).join(' ');
    const area=path+` L ${pts.at(-1).x},${h-padB} L ${pts[0].x},${h-padB} Z`;
    const grid=[1,.5,0].map(frac=>({y:padT+(1-frac)*ph,value:max*frac}));
    return `<div class="kr-chart"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <defs><linearGradient id="krArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffb454" stop-opacity=".28"/><stop offset="100%" stop-color="#ff7a59" stop-opacity="0"/></linearGradient></defs>
      ${grid.map(g=>`<line x1="${padL}" y1="${g.y}" x2="${w-padR}" y2="${g.y}" class="kr-grid"/><text x="${padL-7}" y="${g.y+4}" text-anchor="end" class="kr-axis-value">${fmt(g.value,0)}</text>`).join('')}
      <path d="${area}" class="kr-area"/>
      <path d="${path}" class="kr-line"/>
      ${pts.map((p,i)=>`<circle cx="${p.x}" cy="${p.y}" r="4" class="kr-dot"><title>${esc(p.d.label)}: ${fmt(p.d.avg,1)} avg • ${p.d.players} players</title></circle><text x="${p.x}" y="${Math.max(12,p.y-(i%2?10:7))}" class="kr-value-label" text-anchor="middle">${fmt(p.d.avg,1)}</text>`).join('')}
      ${pts.map(p=>`<text x="${p.x}" y="${h-7}" class="kr-label" text-anchor="middle">${esc(p.d.label.slice(0,3))}</text>`).join('')}
    </svg></div>`;
  }

  function historicalPBs(key){
    const idx=monthIndex(key);
    const priorKeys=monthKeys().slice(0,Math.max(0,idx));
    const pbs=[],first=[];
    eventPlayers(key,true).forEach(p=>{
      const score=Number(p[key])||0;
      const prior=priorKeys.map(k=>Number(p[k])||0).filter(v=>v>0);
      if(!prior.length){
        first.push({name:p.name,score,status:currentStatus(p.name,p.status),clan:p.eventClan});
        return;
      }
      const previous=Math.max(...prior);
      if(score>previous){
        pbs.push({
          name:p.name,score,previous,
          improvement:previous>0?(score-previous)/previous:null,
          status:currentStatus(p.name,p.status),clan:p.eventClan
        });
      }
    });
    return {pbs,first};
  }

  function eventPBDetails(key){
    const improvements=historicalPBs(key).pbs.sort((a,b)=>(b.improvement||0)-(a.improvement||0));
    const body=improvements.map((x,i)=>{
      const delta=x.score-x.previous;
      return '<tr><td class="num">'+(i+1)+'</td><td>'+playerButton(x.name)+'</td>'+
        '<td class="num">'+fmt(x.previous,1)+'</td><td class="num">'+fmt(x.score,1)+'</td>'+
        '<td class="num positive">+'+fmt(delta,1)+'</td>'+
        '<td class="num positive"><strong>+'+pct(x.improvement||0)+'</strong></td></tr>';
    }).join('')||'<tr><td colspan="6" class="empty">No returning-player PBs in this Kraken.</td></tr>';
    return '<section class="table-card kr-pb-details" id="krakenEventPBDetails" aria-label="Personal best improvements">'+
      '<div class="table-titlebar"><div><h2>Personal Best Improvements — '+esc(monthLabel(key))+'</h2>'+
      '<div class="small-muted">'+improvements.length+' returning-player PBs • ranked by percentage increase • click a player to open their profile</div></div></div>'+
      '<div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Member</th>'+
      '<th class="num">Old PB</th><th class="num">New PB</th><th class="num">Increase (M)</th>'+
      '<th class="num">Increase (%)</th></tr></thead><tbody>'+body+'</tbody></table></div></section>';
  }
  function eventTable(key,filtered=false){
    const list=eventPlayers(key,filtered);
    const max=Math.max(...list.map(p=>Number(p[key])||0),1);
    const rows=list.map((p,i)=>{
      const score=Number(p[key])||0;
      const through=scoreThrough(p,key);
      const width=Math.max(2,score/max*100);
      return `<tr>
        <td class="num">${i+1}</td>
        <td>${playerButton(p.name)}</td>
        <td>${eventClanBadge(p.eventClan)}</td>
        <td><div class="kr-bar" style="--w:${width}%"><span>${fmt(score,1)}</span></div></td>
        <td class="num">${fmt(through.pb,1)}</td>
        <td class="num">${fmt(through.avg,1)}</td>
        <td class="num">${through.events}</td>
        <td class="num">${key==='sept'&&p.septLoadout?esc(p.septLoadout):'—'}</td>
        <td class="num">${fmt(eventSparksFor(p,key),0)}</td>
      </tr>`;
    }).join('');
    return `<div class="table-card">
      <div class="table-titlebar"><div><h2>Kraken — ${esc(monthLabel(key))}</h2><div class="small-muted">${list.length} ${filtered?'participants in selected event clan':'historical participants'} • event clan is preserved independently of current roster</div></div></div>
      <div class="table-wrap"><table><thead><tr>
        <th class="num">#</th><th>Member</th><th>Event Clan</th><th>Damage</th><th class="num">PB Through Event</th><th class="num">Avg Through Event</th><th class="num">Events</th><th class="num">Loadout</th><th class="num">Sparks</th>
      </tr></thead><tbody>${rows||'<tr><td colspan="8" class="empty">No Kraken data for this selection.</td></tr>'}</tbody></table></div>
    </div>`;
  }

  function last3Table(){
    const ps=players().map(p=>{
      const vals=monthKeys().map(k=>Number(p[k])||0).filter(v=>v>0);
      const l3=vals.slice(-3);
      return {...p,calcLast3:avg(l3),calcAvg:avg(vals),calcPB:vals.length?Math.max(...vals):0,eventCount:vals.length};
    }).filter(p=>p.calcLast3>0).sort((a,b)=>b.calcLast3-a.calcLast3);
    const max=Math.max(...ps.map(p=>p.calcLast3),1);
    const rows=ps.map((p,i)=>{
      const delta=p.calcLast3-p.calcAvg;
      return `<tr>
        <td class="num">${i+1}</td>
        <td>${playerButton(p.name)}</td>
        <td>${statusBadge(currentStatus(p.name,p.status),p.name)}</td>
        <td><div class="kr-bar" style="--w:${Math.max(2,p.calcLast3/max*100)}%"><span>${fmt(p.calcLast3,1)}</span></div></td>
        <td class="num">${fmt(p.calcAvg,1)}</td>
        <td class="num ${delta>=0?'positive':'negative'}">${delta>=0?'+':''}${fmt(delta,1)}</td>
        <td class="num">${fmt(p.calcPB,1)}</td>
        <td class="num">${p.eventCount}</td>
      </tr>`;
    }).join('');
    return `<div class="table-card">
      <div class="table-titlebar"><div><h2>Kraken — Last 3 Average</h2><div class="small-muted">Average of each player's last three recorded Kraken events</div></div></div>
      <div class="table-wrap"><table><thead><tr>
        <th class="num">#</th><th>Member</th><th>Status</th><th>Last 3 Avg</th><th class="num">All Avg</th><th class="num">Vs Avg</th><th class="num">PB</th><th class="num">Events</th>
      </tr></thead><tbody>${rows}</tbody></table></div>
    </div>`;
  }

  function pbView(){
    const hist=historicalPBs(pbEventKey);
    const sorters={
      newpb:(a,b)=>b.score-a.score,
      previouspb:(a,b)=>b.previous-a.previous,
      pctincrease:(a,b)=>(b.improvement||0)-(a.improvement||0)
    };
    const pbs=[...hist.pbs].sort(sorters[pbSort]||sorters.newpb);
    const first=[...hist.first].sort((a,b)=>b.score-a.score);
    const pbRows=pbs.map((x,i)=>`<tr>
      <td class="num">${i+1}</td><td>${playerButton(x.name)}</td><td>${eventClanBadge(x.clan)}</td>
      <td class="num">${fmt(x.previous,1)}</td><td class="num">${fmt(x.score,1)}</td>
      <td class="num positive">+${pct(x.improvement||0)}</td>
    </tr>`).join('')||'<tr><td colspan="6" class="empty">No returning-player PBs in this Kraken.</td></tr>';
    const firstRows=first.map((x,i)=>`<tr>
      <td class="num">${i+1}</td><td>${playerButton(x.name)}</td><td>${eventClanBadge(x.clan)}</td><td class="num">${fmt(x.score,1)}</td>
    </tr>`).join('')||'<tr><td colspan="4" class="empty">No first-time tracked players in this Kraken.</td></tr>';

    return `
      <div class="space-pb-toolbar kr-history-toolbar">
        <div>
          <div class="space-pb-toolbar-title">Kraken PBs & New</div>
          <div class="small-muted">Choose any tracked Kraken to see PBs set in that event.</div>
        </div>
        <div class="pb-toolbar-controls">
          <label class="inline-control">Event
            <select id="krakenPBEventSelect">
              ${[...(K.months||[])].reverse().map(m=>`<option value="${m.key}" ${m.key===pbEventKey?'selected':''}>${esc(m.label)} 2026</option>`).join('')}
            </select>
          </label>
          <label class="inline-control">Sort PBs
            <select id="krakenPBSortSelect">
              <option value="newpb" ${pbSort==='newpb'?'selected':''}>New PB</option>
              <option value="previouspb" ${pbSort==='previouspb'?'selected':''}>Previous PB</option>
              <option value="pctincrease" ${pbSort==='pctincrease'?'selected':''}>% Increase</option>
            </select>
          </label>
        </div>
      </div>
      <div class="callout-grid tabular-grid">
        <div class="table-card"><div class="table-titlebar"><div><h2>Kraken Personal Bests</h2><div class="small-muted">${esc(monthLabel(pbEventKey))} • ${pbs.length} returning-player PB${pbs.length===1?'':'s'}</div></div></div>
          <div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Member</th><th>Event Clan</th><th class="num">Previous PB</th><th class="num">New PB</th><th class="num">% Increase</th></tr></thead><tbody>${pbRows}</tbody></table></div>
        </div>
        <div class="table-card"><div class="table-titlebar"><div><h2>First Tracked Kraken</h2><div class="small-muted">${first.length} player${first.length===1?'':'s'} with no earlier Kraken result</div></div></div>
          <div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Member</th><th>Event Clan</th><th class="num">Damage</th></tr></thead><tbody>${firstRows}</tbody></table></div>
        </div>
      </div>`;
  }

  function breakdownData(key){
    const score=(name,k)=>{
      if(window.AVENGERS_EVENT_PROJECTION)return Number(projectionRow(k,name)?.score)||0;
      return Number((K.players||[]).find(p=>p.name===name)?.[k])||0;
    };
    return window.AVENGERS_KRAKEN_BREAKDOWN.compute({key,months:monthKeys(),score,
      rows:k=>eventPlayers(k,true).map(p=>({name:String(D.aliasMap?.[p.name]||p.name),score:Number(p[k])||0}))});
  }
  const signed=(v,d=0)=>(v>=0?'+':'−')+fmt(Math.abs(v),d);
  const growthText=v=>v===null?'—':v>=10?'×'+fmt(v+1,1):signed(v*100,0)+'%';
  function sparkline(values,label){
    const pts=values.map((v,i)=>({v,i})).filter(p=>p.v>0);
    if(pts.length<2)return '<span class="small-muted">—</span>';
    const top=Math.max(...pts.map(p=>p.v)),n=values.length-1,xy=p=>[2+p.i/n*92,25-p.v/top*21];
    const end=xy(pts.at(-1));
    return '<svg class="kr-spark" viewBox="0 0 98 28" role="img" aria-label="'+esc(label)+'"><polyline points="'+pts.map(p=>xy(p).map(v=>v.toFixed(1)).join(',')).join(' ')+'"/><circle cx="'+end[0].toFixed(1)+'" cy="'+end[1].toFixed(1)+'" r="3"/></svg>';
  }
  function breakdownText(b){
    const lines=['🐙 '+(rosterFilter==='av2'?'AV-2':rosterFilter==='all'?'AVENGERS + AV-2':'AVENGERS')+' KRAKEN — '+monthLabel(b.key),
      b.players.length+' players • '+fmt(b.average,1)+'M average'+(b.prev?' ('+signed((b.average/b.prevAverage-1)*100,1)+'% vs '+monthMeta(b.prev).label+')':''),
      b.pbs.length+' personal bests'+(b.returning?' • '+b.improved+' of '+b.returning+' beat their last Kraken':'')];
    if(b.gains.length)lines.push('','BIGGEST GAINS',...b.gains.slice(0,5).map((p,i)=>(i+1)+'. '+p.name+' '+fmt(p.previous,1)+' → '+fmt(p.score,1)+' ('+signed(p.gain,1)+'M)'));
    if(b.growth.length)lines.push('','FASTEST GROWTH',...b.growth.slice(0,5).map((p,i)=>(i+1)+'. '+p.name+' '+growthText(p.growth)));
    if(b.firsts.length)lines.push('','FIRST KRAKEN',b.firsts.map(p=>p.name+' '+fmt(p.score,1)+'M').join(' • '));
    return lines.join('\n');
  }
  function breakdown(){
    const b=breakdownData(breakdownKey),prevName=b.prev?monthMeta(b.prev).label:'';
    if(!b.players.length)return '<div class="empty">No results for this Kraken and roster.</div>';
    const kpi=(label,value,note,cls='')=>'<div class="kr-kpi"><span>'+label+'</span><strong class="'+cls+'">'+value+'</strong><small>'+note+'</small></div>';
    const change=b.prev&&b.prevAverage?b.average/b.prevAverage-1:null,same=b.returning?b.sameAverage/b.samePrevAverage-1:null;
    const list=(title,sub,items,value,note)=>'<div class="card"><div class="card-header"><div><div class="card-title">'+title+'</div><div class="card-sub">'+sub+'</div></div></div><div class="card-body">'+
      (items.length?'<ol class="kr-gain-list">'+items.slice(0,10).map(p=>'<li><span>'+playerButton(p.name)+'<small>'+note(p)+'</small></span><strong class="positive">'+value(p)+'</strong></li>').join('')+'</ol>':'<div class="empty">Nothing to compare yet.</div>')+'</div></div>';
    const from=p=>fmt(p.previous,1)+' → '+fmt(p.score,1),most=Math.max(...b.bands.flatMap(x=>[x.now,x.then]),1);
    const label=v=>fmt(v/1000,v%1000?2:0).replace(/(\.\d)0$/,'$1')+'B';
    const bands=b.bands.slice().reverse().map(x=>'<div class="kr-band"><span>'+label(x.from)+' – '+label(x.to)+'</span><div>'+
      '<i class="kr-band-now" style="width:'+(x.now/most*100)+'%"></i>'+(b.prev?'<i class="kr-band-then" style="width:'+(x.then/most*100)+'%"></i>':'')+'</div><b>'+x.now+(b.prev?'<small> was '+x.then+'</small>':'')+'</b></div>').join('');
    const shown=progressAll?b.players:b.players.slice(0,15),months=monthKeys().slice(0,monthIndex(b.key)+1);
    const progress=shown.map(p=>'<tr><td class="num">'+p.rank+'</td><td>'+playerButton(p.name)+'</td>'+
      '<td class="num"><strong>'+fmt(p.score,1)+'</strong>'+(p.isPB?' <span class="kr-pb">PB</span>':p.isFirst?' <span class="kr-pb kr-first">First</span>':'')+'</td>'+
      '<td class="num '+(p.gain===null?'':p.gain>=0?'positive':'negative')+'">'+(p.gain===null?'—':signed(p.gain,1))+'</td>'+
      '<td class="num '+(p.growth===null?'':p.growth>=0?'positive':'negative')+'">'+growthText(p.growth)+'</td>'+
      '<td class="num">'+(p.multiple===null?'—':'×'+fmt(p.multiple,1))+'</td><td>'+sparkline(p.history,p.name+' Kraken damage over time')+'</td><td class="num">'+p.played+'</td></tr>').join('');
    return '<div class="space-pb-toolbar kr-history-toolbar"><div><div class="space-pb-toolbar-title">'+esc(monthLabel(b.key))+' breakdown</div>'+
      '<div class="small-muted">Damage in millions. '+(b.prev?'Compared with '+esc(prevName)+'.':'This is the first tracked Kraken.')+'</div></div>'+
      '<div class="pb-toolbar-controls"><label class="inline-control">Event <select id="krakenBreakdownSelect">'+[...(K.months||[])].reverse().map(m=>'<option value="'+esc(m.key)+'"'+(m.key===b.key?' selected':'')+'>'+esc(m.label)+' 2026</option>').join('')+'</select></label>'+
      '<button type="button" class="ghost-btn" id="krakenBreakdownCopy">Copy for Discord</button><span class="small-muted" id="krakenBreakdownStatus" role="status"></span></div></div>'+
      '<div class="kr-kpis">'+
        kpi('Average damage',fmt(b.average,1),change===null?b.players.length+' players':'<b class="'+(change>=0?'positive':'negative')+'">'+signed(change*100,1)+'%</b> vs '+esc(prevName))+
        kpi('Same players',same===null?'—':signed(same*100,1)+'%',b.returning?b.returning+' who raced both':'nobody raced both',same===null?'':same>=0?'positive':'negative')+
        kpi('Beat their last',b.returning?b.improved+' of '+b.returning:'—','returning players')+
        kpi('Personal bests',fmt(b.pbs.length),b.firsts.length+' first Kraken'+(b.firsts.length===1?'':'s'))+
        kpi('Middle score',fmt(b.median,1),'half the clan is above this')+
      '</div><div class="kr-breakdown-grid">'+
        list('Biggest gains','Extra damage over '+(prevName?esc(prevName):'the previous Kraken'),b.gains,p=>signed(p.gain,1),from)+
        list('Fastest growth','Biggest percentage jump',b.growth,p=>growthText(p.growth),from)+
        '<div class="card"><div class="card-header"><div><div class="card-title">How the clan moved up</div><div class="card-sub">Players in each damage band</div></div></div><div class="card-body">'+
          '<div class="kr-band-key"><span><i class="kr-band-now"></i>'+esc(monthMeta(b.key).label)+'</span>'+(b.prev?'<span><i class="kr-band-then"></i>'+esc(prevName)+'</span>':'')+'</div>'+bands+'</div></div>'+
      '</div><div class="table-card"><div class="table-titlebar"><div><h2>Player progress</h2><div class="small-muted">Every tracked Kraken from '+esc(monthMeta(months[0]).label)+' to '+esc(monthMeta(b.key).label)+'. “Since first” compares with the player’s first tracked Kraken.</div></div></div>'+
      '<div class="table-wrap"><table class="kr-progress"><thead><tr><th class="num">#</th><th>Member</th><th class="num">Damage</th><th class="num">Change</th><th class="num">%</th><th class="num">Since first</th><th>Progress</th><th class="num">Krakens</th></tr></thead><tbody>'+progress+'</tbody></table></div>'+
      (b.players.length>15?'<div class="kr-more"><button type="button" class="ghost-btn" id="krakenProgressAll">'+(progressAll?'Show top 15':'Show all '+b.players.length+' players')+'</button></div>':'')+'</div>';
  }

  function overview(){
    const t=monthlyTrend();
    const latestMeta=(K.months||[]).at(-1)||{key:'sept',label:'September'};
    const latest=eventSummary(latestMeta.key,true);
    const prevMeta=(K.months||[]).at(-2);
    const prev=prevMeta?eventSummary(prevMeta.key,true):null;
    const delta=prev&&prev.avg?((latest.avg-prev.avg)/prev.avg):0;
    const ps=players();
    // Kraken source historical aggregate can be inflated. Sum the Kraken
    // category rebuilt from dated event damage, once per canonical account.
    const seenKraken=new Set();
    const sparks=ps.reduce((sum,p)=>{
      let name=p.name;const visited=new Set();
      while(D.aliasMap?.[name]&&!visited.has(name)){
        visited.add(name);name=D.aliasMap[name];
      }
      if(seenKraken.has(name))return sum;
      seenKraken.add(name);
      return sum+(Number(window.AVENGERS_ROSTER_EVENT_BREAKDOWN
        ?.forMember(name)?.krakenSparks)||0);
    },0);
    const latestPlayers=latest.list;
    return `
      <div class="kr-kpis">
        <div class="kr-kpi"><span>${esc(latestMeta.label)} Avg</span><strong>${fmt(latest.avg,1)}</strong><small>${latest.players} players with scores</small></div>
        <div class="kr-kpi"><span>Vs ${prevMeta?esc(prevMeta.label):'Prior'}</span><strong class="${delta>=0?'positive':'negative'}">${delta>=0?'+':''}${pct(delta)}</strong><small>participant average</small></div>
        <div class="kr-kpi"><span>${esc(latestMeta.label)} Leader</span><strong>${latest.leader?fmt(latest.leader[latestMeta.key],1):'—'}</strong><small>${latest.leader?esc(latest.leader.name):''}</small></div>
        <div class="kr-kpi"><span>${esc(latestMeta.label)} PBs</span><strong>${latest.pbCount}</strong><small>returning players</small></div>
        <div class="kr-kpi"><span>Tracked Kraken Sparks</span><strong>${fmt(sparks,0)}</strong><small>all recorded Kraken rewards</small></div>
      </div>

      <div class="kr-grid-two">
        <div class="card kr-trend-card">
          <div class="card-header"><div><div class="card-title">Clan Kraken Trend</div><div class="card-sub">Average damage per participant • event clan filter</div></div><span class="event-chip kr-chip">MILLION DAMAGE</span></div>
          <div class="card-body">${chart(t)}</div>
        </div>
        <div class="card">
          <div class="card-header"><div><div class="card-title">${esc(latestMeta.label)} Top 10</div><div class="card-sub">Event-time roster filter</div></div></div>
          <div class="card-body kr-top-table-wrap"><table class="kr-top-table"><thead><tr><th class="num">#</th><th>Member</th><th>Status</th><th class="num">PB</th><th class="num">${esc(latestMeta.label)}</th></tr></thead><tbody>
            ${latestPlayers.slice(0,10).map((p,i)=>`<tr><td class="num">${i+1}</td><td>${playerButton(p.name)}</td><td>${statusBadge(currentStatus(p.name,p.status),p.name)}</td><td class="num">${fmt(p.pb,1)}</td><td class="num"><strong>${fmt(p[latestMeta.key],1)}</strong></td></tr>`).join('')}
          </tbody></table></div>
        </div>
      </div>
      <div style="margin-top:16px">${eventTable(latestMeta.key,true)}</div>`;
  }

  function bindPlayers(root){
    root.querySelectorAll('[data-kr-player]').forEach(b=>b.onclick=()=>{
      const name=b.dataset.krPlayer;
      // Show the same canonical player modal as roster, ratings and records.
      // Event-time clan attribution is still retained on the Kraken table.
      if(window.AVENGERS_OPEN_PLAYER_PROFILE?.(name))return;
      // Historical participant without a current mapped profile: no phantom
      // account or fabricated roster membership is created by this click.
    });
  }

  function renderKrakenOverview(){
    const score=document.getElementById('overviewKrakenScore');
    const box=document.getElementById('overviewKrakenChart');
    if(!score||!box)return;
    const t=monthlyTrend();
    const now=t.at(-1),prev=t.length>1?t.at(-2):null;
    const d=now&&prev&&prev.avg?((now.avg-prev.avg)/prev.avg):0;
    score.innerHTML=`<strong>${now?fmt(now.avg,1):'—'}</strong><span class="${d>=0?'positive':'negative'}">${d>=0?'↑':'↓'} ${pct(Math.abs(d))}</span>`;
    box.innerHTML=chart(t);
  }

  window.renderKraken=function(){
    const root=document.getElementById('krakenContent');
    if(!root)return;

    let body='';
    if(view==='overview') body=overview();
    else if(view==='breakdown') body=breakdown();
    else if(view==='event'){
      const s=eventSummary(eventKey,true);
      body=`
        <div class="kr-kpis kr-event-kpis">
          <div class="kr-kpi"><span>Participants</span><strong>${s.players}</strong><small>selected roster</small></div>
          <div class="kr-kpi"><span>Average Damage</span><strong>${fmt(s.avg,1)}</strong><small>per participant</small></div>
          <div class="kr-kpi"><span>Total Damage</span><strong>${fmt(s.total,1)}</strong><small>sum of recorded scores</small></div>
          <div class="kr-kpi"><span>Leader</span><strong>${s.leader?fmt(s.leader[eventKey],1):'—'}</strong><small>${s.leader?esc(s.leader.name):''}</small></div>
          <button type="button" id="krakenEventPBButton" class="kr-kpi kr-kpi-action" aria-expanded="${pbExpanded?'true':'false'}" aria-controls="krakenEventPBDetails"><span>PBs ↗</span><strong>${s.pbCount}</strong><small>Click to view improvements</small></button>
          <div class="kr-kpi"><span>Total Sparks</span><strong>${fmt(s.sparks,0)}</strong><small>${eventKey.startsWith('feb')?'estimate from normalized damage':'calculated event rewards'}</small></div>
        </div>
        ${pbExpanded?eventPBDetails(eventKey):''}
        ${eventTable(eventKey,true)}`;
    } else if(view==='last3') body=last3Table();
    else body=pbView();

    root.innerHTML=`
      <div class="kr-toolbar">
        <div class="segmented" id="krakenTabs">
          <button data-kview="overview" class="${view==='overview'?'active':''}">Overview</button>
          <button data-kview="breakdown" class="${view==='breakdown'?'active':''}">Breakdown</button>
          <button data-kview="event" class="${view==='event'?'active':''}">Event</button>
          <button data-kview="last3" class="${view==='last3'?'active':''}">Last 3</button>
          <button data-kview="pbs" class="${view==='pbs'?'active':''}">PBs & New</button>
        </div>
        <div class="kr-history-controls">
          <label class="inline-control">Roster
            <select id="krakenRosterFilter">
              <option value="active" ${rosterFilter==='active'?'selected':''}>AVENGERS</option>
              <option value="av2" ${rosterFilter==='av2'?'selected':''}>AV-2</option>
              <option value="inactive" ${rosterFilter==='inactive'?'selected':''}>Inactive</option>
              <option value="all" ${rosterFilter==='all'?'selected':''}>All tracked</option>
            </select>
          </label>
          ${view==='event'?'<label class="inline-control">Event <select id="krakenEventSelect">'+[...(K.months||[])].reverse().map(m=>'<option value="'+esc(m.key)+'" '+(m.key===eventKey?'selected':'')+'>'+esc(m.label)+' 2026</option>').join('')+'</select></label>':''}
          <div class="small-muted">${view==='event'?'Event results use the selected roster filter. ':'Tracked Kraken history: '}${view==='event'?'':(K.months||[]).map(m=>esc(m.label)).join(' • ')}</div>
        </div>
      </div>
      ${body}`;

    root.querySelectorAll('[data-kview]').forEach(b=>b.onclick=()=>{view=b.dataset.kview;window.renderKraken();});
    root.querySelector('#krakenRosterFilter')?.addEventListener('change',e=>{rosterFilter=e.target.value;pbExpanded=false;window.renderKraken();renderKrakenOverview();});
    root.querySelector('#krakenEventPBButton')?.addEventListener('click',()=>{pbExpanded=!pbExpanded;window.renderKraken();});
    root.querySelector('#krakenEventSelect')?.addEventListener('change',e=>{eventKey=e.target.value;pbExpanded=false;window.renderKraken();});
    root.querySelector('#krakenPBEventSelect')?.addEventListener('change',e=>{pbEventKey=e.target.value;window.renderKraken();});
    root.querySelector('#krakenPBSortSelect')?.addEventListener('change',e=>{pbSort=e.target.value;window.renderKraken();});
    root.querySelector('#krakenBreakdownSelect')?.addEventListener('change',e=>{breakdownKey=e.target.value;window.renderKraken();});
    root.querySelector('#krakenProgressAll')?.addEventListener('click',()=>{progressAll=!progressAll;window.renderKraken();});
    root.querySelector('#krakenBreakdownCopy')?.addEventListener('click',async()=>{
      const status=root.querySelector('#krakenBreakdownStatus');
      try{await navigator.clipboard.writeText(breakdownText(breakdownData(breakdownKey)));status.textContent='Copied. Paste it into Discord.';}
      catch{status.textContent='Copying is blocked in this browser.';}
    });
    bindPlayers(root);
  };

  document.getElementById('globalStatusFilter')?.addEventListener('change',e=>setTimeout(()=>{
    rosterFilter=e.target.value||'active';
    renderKrakenOverview();
    if(document.getElementById('page-kraken')?.classList.contains('active')) window.renderKraken();
  },0));
  document.querySelector('.nav-btn[data-page="overview"]')?.addEventListener('click',()=>setTimeout(renderKrakenOverview,0));
  document.querySelector('.nav-btn[data-page="kraken"]')?.addEventListener('click',()=>setTimeout(window.renderKraken,0));

  renderKrakenOverview();
})();