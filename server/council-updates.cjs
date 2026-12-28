'use strict';
// The messages posted in the Council server. Built only from the published site;
// nothing here talks to Discord or the database.
const {checkin}=require('./council-checkin.cjs');
const CLAN={Active:'AVENGERS',AV2:'AV-2',AV3:'AV-3'},LIMIT=2000;
const CHECKIN_PAGE='https://avengers-stat-center.vercel.app/api/council-checkin';
const {day,plain,bullets}=require('./council-text.cjs');
const percent=v=>(v>0?'+':'−')+Math.abs(Math.round(v*100))+'%';
const roster=projection=>Object.fromEntries(projection.people.map(p=>[p.name,p.status]).sort((a,b)=>a[0].localeCompare(b[0])));
// What changed since the last update. `before` null: the first one, so only the question is asked.
function changes(before,after,aliases={}){
  const out={joined:[],moved:[],left:[],linked:[]};
  if(!before)return out;
  const now=n=>{const seen=new Set();while(Object.hasOwn(aliases,n)&&aliases[n]!==n&&!seen.has(n)){seen.add(n);n=aliases[n];}return n;};
  for(const [name,status] of Object.entries(after)){
    const old=before[name];
    if(old===status)continue;
    if(CLAN[status])(old===undefined?out.joined:out.moved).push({name,from:old,to:status});
    else if(CLAN[old])out.left.push({name,from:old});
  }
  for(const name of Object.keys(before))if(!(name in after)&&now(name)!==name&&now(name) in after)out.linked.push({name,target:now(name)});
  return out;
}
/** Text of a roster update, or null when nobody moved. Who is missing is asked by DM (roster-questions.cjs). */
function rosterUpdate({before,projection,aliases,today}){
  const after=roster(projection),c=changes(before,after,aliases),parts=[];
  const section=(title,lines,max)=>{if(lines.length)parts.push('**'+title+'**\n'+bullets(lines,max));};
  section('New',c.joined.map(m=>plain(m.name)+' ('+CLAN[m.to]+')'),350);
  section('Moved',c.moved.map(m=>plain(m.name)+': '+(CLAN[m.from]||'inactive')+' → '+CLAN[m.to]),500);
  section('No longer in our clans',c.left.map(m=>plain(m.name)+' (was in '+CLAN[m.from]+')'),350);
  section('Same person, new name',c.linked.map(m=>plain(m.name)+' is '+plain(m.target)),350);
  if(!parts.length)return {text:null,people:after};
  const size=s=>Object.values(after).filter(x=>x===s).length;
  const text='🔁 **Roster update, '+day(today)+'**\nAVENGERS '+size('Active')+' · AV-2 '+size('AV2')+' · AV-3 '+size('AV3')+'\n\n'+parts.join('\n\n');
  if(text.length>LIMIT)throw Error('Roster update is too long.');
  return {text,people:after};
}
function weeklyCheckin(projection){
  const through=projection.events.filter(e=>e.status!=='revoked').map(e=>e.date).sort().at(-1);
  const parts=['📋 **Weekly Council check-in** (results through '+day(through)+')'];
  const falling=v=>v.falling.map(m=>plain(m.name)+': '+m.falling.map(f=>f.label+' '+percent(f.change)).join(', '));
  for(const clan of ['AVENGERS','AV-2']){
    const v=checkin(projection,clan),room=clan==='AVENGERS'?480:230;
    const lines=['__**'+clan+'**__'];
    if(v.thin)lines.push('Screenshots are thin here: a typical race has results for '+v.typical+' of '+v.roster+' members, so there is no missing list.');
    else lines.push(v.missing.length?'**Missing recent events**\n'+bullets(v.missing.map(m=>plain(m.name)+': '+m.reasons[0]),room):'Nobody is missing recent events. 👏');
    if(v.falling.length)lines.push('**Trending down**\n'+bullets(falling(v),room));
    else if(!v.thin)lines.push('Nobody is trending down.');
    parts.push(lines.join('\n'));
  }
  parts.push('“Missing” means no result was recorded, so check for an unposted screenshot before assuming they sat out. “Trending down” is measured against the clan average.\nFull list (Council sign-in): <'+CHECKIN_PAGE+'>');
  const text=parts.join('\n\n');
  if(text.length>LIMIT)throw Error('Check-in is too long.');
  return text;
}
module.exports={rosterUpdate,weeklyCheckin,changes,roster};
