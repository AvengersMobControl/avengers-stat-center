'use strict';
/**
 * Roster questions to the leader as one Discord DM with buttons (leader 2026-12-28).
 * A tap is stored at once; the hourly job applies it ten minutes later, so a wrong tap can
 * still be changed. AV-2 and Gone go through the leader's own roster editor queue.
 */
const {day,plain}=require('./council-text.cjs');
const S='avengers_council_private',V2=1<<15,PER_MESSAGE=6;
const KIND={space:'Space Race',piggy:'Big Pig'};
const row=(...buttons)=>({type:1,components:buttons});
const button=(q,answer,label,style=2)=>({type:2,style,label:label.slice(0,80),custom_id:'rq:'+q.id+':'+answer});
const say=(name,answer)=>answer==='noshow'?'no-show, stays in AVENGERS':answer==='av2'?'in AV-2 now':answer==='av3'?'in AV-3 (on a break)':answer==='gone'?'gone from both clans':answer==='stay'?'still in AV-2':'is '+plain(answer.slice(5));
function message(questions){
  const missing=questions.filter(q=>q.kind==='missing'),quiet=questions.filter(q=>q.kind==='quiet'),components=[];
  const text=content=>components.push({type:10,content});
  const ask=q=>{
    if(q.answer){text('✅ **'+plain(q.name)+'**: '+say(q.name,q.answer));components.push(row(button(q,'change','Change')));return;}
    text('**'+plain(q.name)+'**'+(q.last_seen==='never'?'':' · last raced '+day(q.last_seen)));
    components.push(q.kind==='quiet'?row(button(q,'stay','Still in AV-2'),button(q,'av3','AV-3'),button(q,'gone','Gone',4)):
      row(button(q,'noshow','No-show'),button(q,'av2','AV-2'),button(q,'av3','AV-3'),button(q,'gone','Gone',4),...(q.about.newcomers||[]).slice(0,1).map((n,i)=>button(q,'same'+i,'Is '+n,1))));
  };
  if(missing.length){
    const {race,count}=missing[0].about,[kind,date]=race.split('|');
    text('🔁 **Roster check**\nOn the AVENGERS list, but not in the '+(KIND[kind]||kind)+' on '+day(date)+' ('+count+' raced) or in any AV-2 screenshot since:');
    missing.forEach(ask);
  }
  if(quiet.length){text((missing.length?'':'🔁 **Roster check**\n')+'AV-2 members with no results for a month or more:');quiet.forEach(ask);}
  text('-# Tap to answer. You can change it. AV-2, AV-3 and Gone reach the site with the next results run or roster sync.');
  return {flags:V2,components,allowed_mentions:{parse:[]}};
}
// Who shows up under an AV-2 clan tag in the screenshots posted since the race.
function seenInAv2(reads,names,aliases){
  const {resolve}=require('./roster-changes.cjs');
  const bare=s=>String(s).toLowerCase().replace(/^av[\s._-]*2?(?=[\s._-])/,'').replace(/[^\p{L}\p{N}]/gu,'');
  const byBare=new Map();for(const n of names){const b=bare(n);byBare.set(b,byBare.has(b)?null:n);}
  const out=new Set(),wanted=new Set(names);
  for(const r of reads)for(const x of r.rows||[]){
    if(!/^av[\s-]?2$/i.test(String(x.clanTag||'').trim()))continue;
    const known=resolve(String(x.name||''),aliases);
    if(wanted.has(known))out.add(known);else{const n=byBare.get(bare(x.name));if(n&&bare(n).length>=3)out.add(n);}
  }
  return out;
}
async function av2Since(sql,date){
  return (await sql('SELECT p.parsed FROM avengers_results_private.source_parses p JOIN avengers_results_private.source_attachments a USING(channel_key,attachment_id) JOIN avengers_results_private.source_messages m USING(channel_key,message_id) WHERE p.status=\'parsed\' AND m.message_timestamp>=($1::date)::timestamp AT TIME ZONE \'America/Chicago\'',[date])).map(r=>r.parsed);
}
/** Ask, during the day, the day after the race: AV-2 screenshots have come in by then. */
async function ask(state,{sql,call,plan,aliases,clock,people=[]}){
  if(!state.leader_ids?.length||clock.hour<9||clock.hour>20)return 0;
  const race=plan.race,asked=state.asked||{},fresh=m=>asked[m.name]!==(m.lastSeen||'never');
  let missing=race&&race.date<clock.date?plan.missing.filter(fresh):[];
  if(missing.length){const seen=seenInAv2(await av2Since(sql,race.date),missing.map(m=>m.name),aliases);missing=missing.filter(m=>!seen.has(m.name));}
  // Two names in the same event are two people, so such a new name is not offered.
  const raced=n=>new Set((people.find(p=>p.name===n)?.history||[]).map(h=>h.eventId));
  const could=m=>{const mine=raced(m.name);return plan.newcomers.filter(n=>![...raced(n)].some(e=>mine.has(e)));};
  const list=[...missing.map(m=>['missing',m,{race:race.id,count:race.count,newcomers:could(m)}]),...plan.quiet.filter(fresh).map(m=>['quiet',m,{}])].slice(0,PER_MESSAGE);
  if(!list.length)return 0;
  const batch=clock.date+'|'+clock.hour,rows=[];
  for(const [kind,m,about] of list)rows.push(...await sql('INSERT INTO '+S+'.questions(kind,name,last_seen,about,batch) VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT DO NOTHING RETURNING *',[kind,m.name,m.lastSeen||'never',JSON.stringify(about),batch]));
  if(!rows.length)return 0;
  const forget=()=>sql('DELETE FROM '+S+'.questions WHERE batch=$1 AND message_id IS NULL AND answer IS NULL',[batch]);
  let channel,sent;
  try{channel=String((await call('/users/@me/channels','POST',{recipient_id:state.leader_ids[0]})).id);}
  catch(e){await forget();throw e;}
  try{sent=await call('/channels/'+channel+'/messages','POST',{...message(rows),nonce:'rq-'+rows[0].id,enforce_nonce:true});}
  // Refused means nothing was sent, so ask again next hour. Anything else may have gone through.
  catch(e){if(e.status>=400&&e.status<500)await forget();throw e;}
  await sql('UPDATE '+S+'.questions SET channel_id=$2,message_id=$3 WHERE batch=$1',[batch,channel,String(sent.id)]);
  return rows.length;
}
const isQuestion=body=>body.type===3&&/^rq:/.test(String(body.data?.custom_id||''));
/** One button tap. Returns the reply Discord expects within three seconds. */
async function handle(body,sql){
  const note=content=>({type:4,data:{flags:64,content}});
  const [,id,pick]=/^rq:(\d{1,18}):(noshow|av2|av3|gone|stay|same[01]|change)$/.exec(body.data.custom_id)||[];
  const user=String(body.user?.id||body.member?.user?.id||'');
  const [state]=await sql('SELECT leader_ids FROM '+S+'.state');
  if(!id||!state?.leader_ids?.includes(user))return note('Only the leader can answer this.');
  const [q]=await sql('SELECT * FROM '+S+'.questions WHERE id=$1',[id]);
  if(!q||(q.message_id&&q.message_id!==String(body.message?.id)))return note('This question is no longer open.');
  let answer=pick==='change'?null:pick;
  if(/^same/.test(pick)){const n=(q.about.newcomers||[])[Number(pick[4])];if(!n)return note('That name is no longer in the list.');answer='same:'+n;}
  await sql('UPDATE '+S+'.questions SET answer=$2,answered_by=$3,answered_at=now(),applied_at=NULL,outcome=NULL WHERE id=$1',[id,answer,user]);
  const all=await sql('SELECT * FROM '+S+'.questions WHERE batch=$1 ORDER BY id',[q.batch]);
  return {type:7,data:message(all)};
}
/** Put settled answers into the roster editor queue. "Same person" is left for the results run. */
async function apply({sql,saveEdit}){
  const due=await sql('SELECT * FROM '+S+'.questions WHERE answer IS NOT NULL AND answer NOT LIKE \'same:%\' AND applied_at IS NULL AND answered_at<now()-interval \'10 minutes\' ORDER BY answered_at LIMIT 10');
  for(const q of due){
    const status={av2:'AV2',av3:'AV3',gone:'Inactive'}[q.answer];
    const outcome=status?await saveEdit({kind:'status',name:q.name,status},q.answered_by,'rq|'+q.id+'|'+new Date(q.answered_at).toISOString()):'nothing to change';
    await sql('UPDATE '+S+'.questions SET applied_at=now(),outcome=$2 WHERE id=$1 AND answered_at<=$3::timestamptz+interval \'1 millisecond\'',[q.id,outcome,q.answered_at]);
  }
  return due.length;
}
module.exports={message,seenInAv2,av2Since,ask,isQuestion,handle,apply};
