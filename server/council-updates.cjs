'use strict';
// The messages posted in the Council server. Built only from the published site;
// nothing here talks to Discord or the database.
const {checkin}=require('./council-checkin.cjs');
const CLAN={Active:'AVENGERS',AV2:'AV-2'},LIMIT=2000;
const CHECKIN_PAGE='https://avengers-stat-center.vercel.app/api/council-checkin';
const day=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
const KIND={space:'Space Race',piggy:'Big Pig'};
const plain=s=>String(s).replace(/([\\*_~`|>\[\]])/g,'\\$1').replace(/@/g,'@\u200b');
const percent=v=>(v>0?'+':'−')+Math.abs(Math.round(v*100))+'%';
function bullets(lines,max){
  const out=[];let used=0;
  for(const l of lines){
    if(used+l.length+3>max-24)return out.concat('• … and '+(lines.length-out.length)+' more').join('\n');
    out.push('• '+l);used+=l.length+3;
  }
  return out.join('\n');
}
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
/** Text of a roster update, or null when there is nothing to say. `asked` remembers who was
 *  asked about and when they had last raced, so nobody is asked about twice for one absence. */
function rosterUpdate({before,projection,aliases,plan,asked={},today}){
  const after=roster(projection),c=changes(before,after,aliases);
  const missing=plan.missing.filter(m=>asked[m.name]!==(m.lastSeen||'never'));
  const quiet=plan.quiet.filter(m=>asked[m.name]!==(m.lastSeen||'never'));
  const remember={...asked};for(const m of [...missing,...quiet])remember[m.name]=m.lastSeen||'never';
  const parts=[],section=(title,lines,max)=>{if(lines.length)parts.push('**'+title+'**\n'+bullets(lines,max));};
  section('New',c.joined.map(m=>plain(m.name)+' ('+CLAN[m.to]+')'),220);
  section('Moved',c.moved.map(m=>plain(m.name)+': '+(CLAN[m.from]||'inactive')+' → '+CLAN[m.to]),280);
  section('No longer in our clans',c.left.map(m=>plain(m.name)+' (was in '+CLAN[m.from]+')'),220);
  section('Same person, new name',c.linked.map(m=>plain(m.name)+' is '+plain(m.target)),220);
  if(missing.length||quiet.length){
    if(missing.length){
      const [kind,date]=plan.race.id.split('|');
      const names=missing.map(m=>m.name),fresh=plan.newcomers.filter(n=>!names.includes(n));
      parts.push('**Who’s missing?** On the AVENGERS list, but not in the '+(KIND[kind]||kind)+' on '+day(date||plan.race.date)+' ('+plan.race.count+' raced):\n'+
        bullets(missing.map(m=>plain(m.name)+(m.lastSeen?', last raced '+day(m.lastSeen):'')),330)+
        (fresh.length?'\nNew in that race: '+fresh.slice(0,6).map(plain).join(', ')+'. Could that be one of them under a new name?':''));
    }
    if(quiet.length)parts.push('**AV-2 members with no results for a month or more**\n'+bullets(quiet.map(m=>plain(m.name)+(m.lastSeen?', last raced '+day(m.lastSeen):'')),260));
    parts.push('Know the answer? Reply here with the name and **no-show**, **AV-2** or **gone**.');
  }
  if(!parts.length)return {text:null,people:after,asked};
  const size=s=>Object.values(after).filter(x=>x===s).length;
  const text='🔁 **Roster update, '+day(today)+'**\nAVENGERS '+size('Active')+' · AV-2 '+size('AV2')+'\n\n'+parts.join('\n\n');
  if(text.length>LIMIT)throw Error('Roster update is too long.');
  return {text,people:after,asked:remember};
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
// A results post is copied word for word, minus the ping.
const resultCopy=body=>body.replace(/^@everyone\s*/,'').trim();
module.exports={rosterUpdate,weeklyCheckin,resultCopy,changes,roster,bullets};
