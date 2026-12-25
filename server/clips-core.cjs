'use strict';
/** Clip rules shared by the API, the page and the tests. No I/O here. */
const MAX_SECONDS=121; // two minutes, plus the odd frame phones add
const MAX_BYTES=200*1024*1024;
const DAILY_UPLOADS=40;
const CATEGORIES={run:'Full run',highlight:'Highlight',heroes:'Heroes and teams',tips:'How-to'};
const KINDS={space:'Space Race',piggy:'Big Pig',flash:'Piggy Flash',kraken:'Kraken'};
const TYPES={mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm'};
// Starters only; members can type any other name.
const HEROES=['Sirion','Raccoon','Gigachicken','Nexus','Kaboom','Lootboxer','Mobzilla','Explodon','Great Normie','Big Blob','Archer'];
function fault(message,status=400){throw Object.assign(Error(message),{status,expose:true});}
const clean=v=>String(v??'').normalize('NFC').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim();
function list(value,max,length,label,map=v=>v){
  if(value===undefined||value===null)return [];
  if(!Array.isArray(value))fault('Invalid '+label+'.');
  const out=new Map();
  for(const raw of value){
    const v=map(clean(raw).replace(/\s+/g,' '));
    if(!v)continue;
    if(v.length>length)fault('Keep each of the '+label+' under '+(length+1)+' characters.');
    if(!out.has(v.toLowerCase()))out.set(v.toLowerCase(),v);
  }
  if(out.size>max)fault('Use at most '+max+' '+label+'.');
  return [...out.values()];
}
function isoDate(value,now=new Date()){
  if(value===undefined||value===null||value==='')return null;
  const s=String(value),d=new Date(s+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||Number.isNaN(+d)||d.toISOString().slice(0,10)!==s)fault('Enter a valid date.');
  if(s<'2024-01-01'||+d>+now+86400000)fault('That date is out of range.');
  return s;
}
/** Details a member typed. `index` is the published results index. */
function details(input,index,now){
  const title=clean(input?.title).replace(/\s+/g,' '),notes=clean(input?.notes);
  if(!title||title.length>100)fault('Give the clip a title of 1 to 100 characters.');
  if(notes.length>1000)fault('Keep notes under 1,000 characters.');
  if(!Object.hasOwn(CATEGORIES,input?.category||''))fault('Choose what the clip shows.');
  let player=clean(input.player)||null,eventId=null,poolSlot=null,kind=input.kind||null,recordedOn=isoDate(input.recordedOn,now);
  if(kind&&!Object.hasOwn(KINDS,kind))fault('Choose a valid event.');
  if(player){
    player=index.resolve(player);
    if(!index.people.has(player))fault('Pick a player from the list.');
  }
  if(input.eventId){
    if(!player)fault('Pick the player before linking a result.');
    const slot=input.poolSlot===undefined||input.poolSlot===null||input.poolSlot===''?null:Number(input.poolSlot);
    const row=index.find(player,String(input.eventId),slot);
    if(!row)fault('That result is not on the site for this player.');
    eventId=row.eventId;poolSlot=row.poolSlot;kind=row.kind;recordedOn=null;
  }
  return {title,notes,category:input.category,player,eventId,poolSlot,kind,recordedOn,
    heroes:list(input.heroes,8,30,'heroes'),tags:list(input.tags,10,24,'tags',v=>v.replace(/^#+/,'').toLowerCase())};
}
function file(input){
  const extension=String(input?.extension||'').toLowerCase(),bytes=Number(input?.bytes),duration=Number(input?.duration);
  if(!Object.hasOwn(TYPES,extension))fault('Use an MP4, MOV or WebM video.');
  if(!Number.isSafeInteger(bytes)||bytes<=0)fault('That video file is empty.');
  if(bytes>MAX_BYTES)fault('Videos can be up to 200 MB.');
  if(!(duration>0)||duration>MAX_SECONDS)fault('Clips can be up to 2 minutes long.');
  return {extension,bytes,duration:Math.round(duration*100)/100};
}
/** Lookup over the published projection. Rows are unique per event, player and AV-2 pool slot. */
function resultIndex(projection,aliases={}){
  const people=new Map((projection.people||[]).map(p=>[p.name,p.status])),byPlayer=new Map();
  const lower=new Map([...people.keys()].map(n=>[n.toLowerCase(),n]));
  const resolve=raw=>{
    let n=String(raw||'').trim();const seen=new Set();
    while(!people.has(n)&&aliases[n]&&!seen.has(n)){seen.add(n);n=aliases[n];}
    return people.has(n)?n:lower.get(n.toLowerCase())||n;
  };
  for(const e of projection.events||[]){
    if(e.status==='revoked'||!Object.hasOwn(KINDS,e.kind))continue;
    const m=e.metadata||{};
    for(const r of e.rows||[]){
      if(!r.player||!(Number(r.score)>0))continue;
      const rm=r.metadata||{},slot=rm.poolSlot??null;
      const row={eventId:e.id,poolSlot:slot,kind:e.kind,date:e.date,clan:r.clan||null,score:Number(r.score),
        rank:Number(rm.rank)>0?Number(rm.rank):null,sparks:Number.isFinite(r.sparks)?r.sparks:null,
        label:e.kind==='flash'?(m.pool==='av2-week'?'Piggy Flash (AV-2 week)':'Piggy Flash'+(m.flash?' '+String(m.flash).replace(/^PF/i,''):'')):KINDS[e.kind]};
      if(!byPlayer.has(r.player))byPlayer.set(r.player,[]);
      byPlayer.get(r.player).push(row);
    }
  }
  for(const rows of byPlayer.values())rows.sort((a,b)=>b.date.localeCompare(a.date)||a.eventId.localeCompare(b.eventId)||(a.poolSlot||0)-(b.poolSlot||0));
  const rowsFor=name=>byPlayer.get(resolve(name))||[];
  return {people,resolve,rowsFor,
    find:(name,eventId,slot=null)=>rowsFor(name).find(r=>r.eventId===eventId&&(r.poolSlot??null)===slot)||null,
    /** Clips are often uploaded before results publish: link later, only when one result fits. */
    guess:(name,kind,date)=>{const hits=rowsFor(name).filter(r=>r.kind===kind&&r.date===date);return hits.length===1?hits[0]:null;}};
}
/** Database row -> what the page receives. Discord IDs never leave the server. */
function present(row,index,member,leader){
  const player=row.player&&index?index.resolve(row.player):row.player;
  const result=index&&player?(row.event_id?index.find(player,row.event_id,row.pool_slot??null):
    row.kind&&row.recorded_on?index.guess(player,row.kind,row.recorded_on):null):null;
  return {id:row.id,title:row.title,notes:row.notes,category:row.category,player:player||null,
    kind:result?.kind||row.kind||null,date:result?.date||row.recorded_on||null,recordedOn:row.recorded_on||null,
    eventId:row.event_id||null,poolSlot:row.pool_slot??null,heroes:row.heroes||[],tags:row.tags||[],
    seconds:Number(row.duration_seconds),addedBy:row.uploader_name,added:new Date(row.created_at).toISOString(),
    clan:result?.clan||({Active:'AVENGERS',AV2:'AV-2'}[index?.people.get(player)]||null),
    result:result?{label:result.label,date:result.date,score:result.score,rank:result.rank,sparks:result.sparks}:null,
    canEdit:Boolean(leader||row.uploader_id===member.id)};
}
/** Runs in the browser and in tests, so it must stay self-contained. */
function filterClips(clips,f){
  const has=(a,v)=>a.some(x=>x.toLowerCase()===v.toLowerCase());
  const number=v=>v===undefined||v===null||v===''||!Number.isFinite(Number(v))?null:Number(v);
  const words=String(f.q||'').toLowerCase().split(/\s+/).filter(Boolean);
  // Scores only compare within one event type: lines, lightyears and damage are different units.
  const min=f.kind?number(f.min):null,max=f.kind?number(f.max):null,sparks=number(f.sparks),top=number(f.top);
  const out=clips.filter(c=>{
    if(f.category&&c.category!==f.category)return false;
    if(f.kind&&c.kind!==f.kind)return false;
    if(f.player&&c.player!==f.player)return false;
    if(f.clan&&c.clan!==f.clan)return false;
    if(f.hero&&!has(c.heroes,f.hero))return false;
    if(f.tag&&!has(c.tags,f.tag))return false;
    if(f.by&&c.addedBy!==f.by)return false;
    if(f.length==='short'&&!(c.seconds<30))return false;
    if(f.length==='medium'&&!(c.seconds>=30&&c.seconds<60))return false;
    if(f.length==='long'&&!(c.seconds>=60))return false;
    if((f.from||f.to)&&!c.date)return false;
    if(f.from&&c.date<f.from||f.to&&c.date>f.to)return false;
    if(min!==null&&!(c.result&&c.result.score>=min))return false;
    if(max!==null&&!(c.result&&c.result.score<=max))return false;
    if(sparks!==null&&!(c.result&&c.result.sparks!==null&&c.result.sparks>=sparks))return false;
    if(top!==null&&!(c.result&&c.result.rank!==null&&c.result.rank<=top))return false;
    if(words.length){
      const text=[c.title,c.notes,c.player,c.addedBy,c.result&&c.result.label,...c.heroes,...c.tags].join(' ').toLowerCase();
      if(!words.every(w=>text.includes(w)))return false;
    }
    return true;
  });
  const newest=(a,b)=>b.added.localeCompare(a.added);
  const by={
    score:(a,b)=>(b.result?b.result.score:-1)-(a.result?a.result.score:-1),
    rank:(a,b)=>(a.result&&a.result.rank||1e9)-(b.result&&b.result.rank||1e9),
    played:(a,b)=>String(b.date||'').localeCompare(String(a.date||'')),
    short:(a,b)=>a.seconds-b.seconds
  }[f.sort==='score'&&!f.kind?'':f.sort];
  return out.sort((a,b)=>(by?by(a,b):0)||newest(a,b));
}
module.exports={MAX_SECONDS,MAX_BYTES,DAILY_UPLOADS,CATEGORIES,KINDS,TYPES,HEROES,fault,details,file,resultIndex,present,filterClips};
