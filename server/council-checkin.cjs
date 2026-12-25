'use strict';
/**
 * Council check-in: which current members have missed recent events or are
 * trending down. Built only from the published event projection. A missing
 * result means nothing was recorded; it is never proof that someone sat out.
 */
const CLANS={AVENGERS:'active','AV-2':'av2'};
const KINDS=[
  {id:'space',label:'Space Race',take:4,race:true},
  {id:'piggy',label:'Big Pig',take:4,race:true},
  {id:'flash',label:'Piggy Flashes',take:4,race:false},
  {id:'kraken',label:'Kraken',take:2,race:false}
];
const DROP=-.25; // typical (median) of the last three at least 25% below the three before, against the clan average
const EVENTS_DOWN=2; // one event type alone is noise; two is a pattern
const status=s=>String(s||'').toLowerCase().replace(/[-\s]/g,'');
const setKey=e=>e.metadata?.pool==='av2-week'?'pool|'+(e.metadata.poolWeek||e.date):e.metadata?.setId||e.date;
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const middle=a=>[...a].sort((x,y)=>x-y)[1]; // of three
function board(events,kind,clan){
  const groups=new Map();
  for(const e of events){
    if(e.kind!==kind||e.status==='revoked')continue;
    const key=kind==='flash'?setKey(e):e.id,g=groups.get(key)||{key,date:e.date,scores:new Map(),elsewhere:new Set()};
    if(e.date<g.date)g.date=e.date;
    for(const r of e.rows||[]){
      if(!r.player||!(Number(r.score)>0))continue;
      if(r.clan!==clan){g.elsewhere.add(r.player);continue;}
      const old=g.scores.get(r.player)||0;
      g.scores.set(r.player,kind==='flash'?old+Number(r.score):Math.max(old,Number(r.score)));
    }
    groups.set(key,g);
  }
  for(const g of groups.values())g.average=g.scores.size?mean([...g.scores.values()]):0;
  return [...groups.values()].filter(g=>g.scores.size).sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
}
function checkin(projection,clan){
  if(!CLANS[clan])throw Error('Unknown clan.');
  const events=projection.events||[],boards=KINDS.map(k=>({...k,groups:board(events,k.id,clan)}));
  const roster=(projection.people||[]).filter(p=>status(p.status)===CLANS[clan]).length;
  const columns=boards.map(b=>({id:b.id,label:b.label,race:b.race,events:b.groups.slice(-b.take).map(g=>({key:g.key,date:g.date,count:g.scores.size}))}));
  const members=(projection.people||[]).filter(p=>status(p.status)===CLANS[clan]).map(p=>{
    // Someone who just joined is not measured against events before their first one here.
    const here=(p.history||[]).filter(r=>r.clan===clan&&r.date).map(r=>r.date).sort();
    const since=here[0]||null,lastSeen=(p.history||[]).filter(r=>r.date).map(r=>r.date).sort().at(-1)||null;
    const kinds=boards.map(b=>{
      const recent=b.groups.slice(-b.take).map(g=>({date:g.date,score:g.scores.get(p.name)??null,
        other:!g.scores.has(p.name)&&g.elsewhere.has(p.name),counts:Boolean(since&&g.date>=since)&&(g.scores.has(p.name)||!g.elsewhere.has(p.name))}));
      // Against the clan average, so a slow week for everyone is not held against anyone.
      const scores=b.groups.filter(g=>g.scores.get(p.name)>0).map(g=>g.scores.get(p.name)/g.average);
      const change=scores.length>=6&&recent.some(r=>r.score!==null)?middle(scores.slice(-3))/middle(scores.slice(-6,-3))-1:null;
      const eligible=recent.filter(r=>r.counts);
      let run=0;for(const r of [...eligible].reverse()){if(r.score!==null)break;run++;}
      return {id:b.id,label:b.label,race:b.race,recent,eligible:eligible.length,missed:eligible.filter(r=>r.score===null).length,run,change};
    });
    const race=kinds.filter(k=>k.race),missed=race.reduce((n,k)=>n+k.missed,0),eligible=race.reduce((n,k)=>n+k.eligible,0);
    const reasons=[];
    for(const k of race)if(k.run>=2)reasons.push('No result in the last '+k.run+' '+k.label+(k.id==='space'?'s':' events'));
    if(missed>=3&&!reasons.length)reasons.push('Missing from '+missed+' of the last '+eligible+' Space Races and Big Pigs');
    const kraken=kinds.find(k=>k.id==='kraken');
    if(kraken.run>=1)reasons.push('No result in the latest Kraken');
    const falling=kinds.filter(k=>k.id!=='kraken'&&k.change!==null&&k.change<=DROP).sort((a,b)=>a.change-b.change);
    const missing=missed>=3||race.some(k=>k.run>=2);
    return {name:p.name,since,lastSeen,kinds,missed,eligible,reasons,falling:falling.map(k=>({label:k.label,change:k.change})),
      group:!since?'new':missing?'missing':falling.length>=EVENTS_DOWN?'falling':'fine'};
  });
  const worst=m=>Math.min(0,...m.falling.map(f=>f.change));
  members.sort((a,b)=>b.missed/(b.eligible||1)-a.missed/(a.eligible||1)||b.missed-a.missed||worst(a)-worst(b)||a.name.localeCompare(b.name));
  // With most of the roster absent from most events, gaps mean missing screenshots.
  const raceEvents=columns.filter(c=>c.race).flatMap(c=>c.events),seen=raceEvents.length?mean(raceEvents.map(e=>e.count)):0;
  return {clan,columns,roster,typical:Math.round(seen),thin:seen<roster*.6,newcomers:members.filter(m=>m.group==='new').sort((a,b)=>a.name.localeCompare(b.name)),missing:members.filter(m=>m.group==='missing'),
    falling:members.filter(m=>m.group==='falling').sort((a,b)=>b.falling.length-a.falling.length||worst(a)-worst(b)||a.name.localeCompare(b.name)),
    fine:members.filter(m=>m.group==='fine').sort((a,b)=>a.name.localeCompare(b.name))};
}

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day=d=>d?new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'}):'—';
const score=(kind,v)=>kind==='space'?v.toLocaleString('en-US',{maximumFractionDigits:1})+'B':Math.round(v).toLocaleString('en-US');
const percent=v=>(v>0?'+':'')+Math.round(v*100)+'%';
function memberHtml(m){
  const cell=(k,r)=>'<span class="'+(r.score!==null?'yes':r.counts?'no':'na')+'" title="'+esc(k.label+', '+day(r.date)+': '+(r.score!==null?score(k.id,r.score):r.other?'raced for the other clan':r.counts?'no result recorded':'before they joined'))+'">'+
    '<b>'+day(r.date)+'</b>'+(r.score!==null?score(k.id,r.score):r.other?'other clan':r.counts?'none':'–')+'</span>';
  return '<article><h3>'+esc(m.name)+'<small>last seen '+day(m.lastSeen)+'</small></h3>'+
    (m.reasons.length?'<p class="why">'+m.reasons.map(esc).join('. ')+'.</p>':'')+
    (m.falling.length?'<p class="down">'+m.falling.map(f=>esc(f.label)+' '+percent(f.change)).join(', ')+' against the clan average</p>':'')+
    '<dl>'+m.kinds.map(k=>'<div><dt>'+esc(k.label)+(k.change===null?'':' <em class="'+(k.change<0?'minus':'plus')+'">'+percent(k.change)+'</em>')+'</dt><dd>'+(k.recent.map(r=>cell(k,r)).join('')||'—')+'</dd></div>').join('')+'</dl></article>';
}
function page(view,{through}={}){
  const other=view.clan==='AVENGERS'?'AV-2':'AVENGERS';
  const section=(title,note,list)=>'<section><h2>'+title+' <span>'+list.length+'</span></h2><p>'+note+'</p>'+(list.map(memberHtml).join('')||'<p class="none">Nobody right now.</p>')+'</section>';
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Council check-in</title>'+
    '<style>body{background:#07101d;color:#ecf4ff;font:16px/1.5 system-ui;margin:0}main{max-width:980px;margin:auto;padding:22px 16px 60px}a{color:#9cddff}h1{margin:14px 0 4px;font-size:1.6rem}h2{font-size:1.2rem;margin:34px 0 2px}h2 span{color:#9fb2ce;font-weight:500}p{color:#bbcae0;margin:4px 0}'+
    'nav{display:flex;gap:16px;flex-wrap:wrap}.tabs{margin:16px 0}.tabs a,.tabs b{padding:8px 14px;border-radius:8px;border:1px solid #3a5577;text-decoration:none}.tabs b{background:#1c3557}'+
    '.note{border-left:3px solid #ffd76a;padding:6px 12px;background:#141f35}article{border:1px solid #2a4263;border-radius:10px;background:#101e33;padding:13px 15px;margin-top:11px}h3{margin:0;font-size:1.05rem;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;overflow-wrap:anywhere}h3 small{font-weight:400;color:#9fb2ce;font-size:.85rem}'+
    '.why{color:#ffd88a}.down{color:#ffb0b6}dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px;margin:10px 0 0}dt{font-size:.85rem;color:#b9c9e2}dd{margin:3px 0 0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}'+
    'dd span{font-size:.8rem;border-radius:6px;padding:4px 6px;background:#16304a;min-width:0;font-variant-numeric:tabular-nums}dd span b{display:block;font-weight:500;color:#9fb2ce;font-size:.72rem}dd .no{background:#4a2630;color:#ffc4ca}dd .na{background:#141d2d;color:#8293ad}em{font-style:normal;font-weight:700}.minus{color:#ff9aa4}.plus{color:#7fe6a4}'+
    'details summary{cursor:pointer;margin-top:34px;font-size:1.2rem;font-weight:700}@media(max-width:640px){dl{grid-template-columns:minmax(0,1fr)}}</style>'+
    '<main><nav><a href="/">Back to Stat Center</a></nav><h1>Council check-in</h1><p>Only the leader and Council can open this page. Results through '+day(through)+'.</p>'+
    '<div class="tabs"><b>'+view.clan+'</b> <a href="/api/council-checkin?clan='+encodeURIComponent(other)+'">'+other+'</a></div>'+
    '<p class="note">“None” means no result was recorded. Their screenshot may simply not have been posted, so ask before assuming they sat out.</p>'+
    (view.thin?'<p class="note"><strong>'+view.clan+' screenshots are thin.</strong> A typical recent race has results for '+view.typical+' of '+view.roster+' members, so most names below are missing screenshots, not missing players.</p>':'')+
    section('Missing recent events','No result in the last two Space Races or Big Pigs, or missing from three of the last eight.',view.missing)+
    section('Trending down','Down at least 25% in two or more event types: the last three results against the three before. Measured against the clan average, so slow weeks do not count against anyone.',view.falling)+
    (view.newcomers.length?section('No '+view.clan+' results yet','Just added, or moved over and not raced here yet.',view.newcomers):'')+
    '<details><summary>Everyone else ('+view.fine.length+')</summary>'+view.fine.map(memberHtml).join('')+'</details></main></html>';
}
module.exports={checkin,page,board};
