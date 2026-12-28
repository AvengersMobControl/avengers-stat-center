'use strict';
/**
 * Council server updates and roster questions (leader 2026-12-27 and 2026-12-28), run by a
 * Vercel cron four times a day (9:07 AM, 1:07, 5:07 and 11:07 PM Central, an hour later in
 * summer), because every run wakes the database:
 *  - three hours after a results post, who fell short in that event and who is sliding;
 *  - a roster update when members join, move or leave;
 *  - the weekly check-in, Mondays from 9 AM Central;
 *  - who is missing: one DM to the leader with buttons, and his answers put into the
 *    roster editor queue;
 *  - replies in the Council channel are stored for the next results run to read.
 * It never pings, edits or deletes, and never retries a send that may have gone through.
 * Off unless `enabled` is set in Neon.
 */
const crypto=require('node:crypto');
const {rosterUpdate,weeklyCheckin}=require('../../server/council-updates.cjs');
const {lowlights}=require('../../server/event-lowlights.cjs');
const questions=require('../../server/roster-questions.cjs');
const S='avengers_council_private',API='https://discord.com/api/v10';
const PAGES='https://avengersmobcontrol.github.io/avengers-stat-center/';
const SETTLE_MINUTES=45; // several imports in a row become one roster update
const TOPIC='Who fell short in each event, roster updates and the weekly check-in. Replies here are read by the Stat Center.';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function authorized(header,secret){
  if(typeof secret!=='string'||secret.length<16)return false;
  return crypto.timingSafeEqual(Buffer.from(sha(String(header||'')),'hex'),Buffer.from(sha('Bearer '+secret),'hex'));
}
function central(now){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
  return {date:p.year+'-'+p.month+'-'+p.day,weekday:p.weekday,hour:Number(p.hour)};
}
function discord(token,doFetch=fetch){
  return async(path,method='GET',body)=>{
    let r;
    try{r=await doFetch(API+path,{method,headers:{Authorization:'Bot '+token,'User-Agent':'AVENGERS-Stat-Center/1.0',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});}
    catch{throw Object.assign(Error('Discord did not answer'),{status:0});}
    if(!r.ok)throw Object.assign(Error('Discord HTTP '+r.status),{status:r.status});
    return r.status===204?null:r.json();
  };
}
async function channelFor(state,{sql,call,env}){
  if(state.guild_id===env.DISCORD_GUILD_ID)throw Error('Council updates never go to the main server.');
  if(state.channel_id){
    const c=await call('/channels/'+state.channel_id);
    if(String(c.guild_id)!==state.guild_id)throw Error('The Council channel is in another server.');
    return state.channel_id;
  }
  const existing=(await call('/guilds/'+state.guild_id+'/channels')).find(c=>c.type===0&&c.name===state.channel_name);
  const id=String((existing||await call('/guilds/'+state.guild_id+'/channels','POST',{name:state.channel_name,type:0,topic:TOPIC})).id);
  await sql('UPDATE '+S+'.state SET channel_id=$1,last_message_id=COALESCE(last_message_id,$1)',[id]);
  return id;
}
async function sendOne(row,channel,{sql,call}){
  const mark=(status,extra={})=>sql('UPDATE '+S+'.outbox SET status=$2,message_id=$3,error=$4,sent_at=CASE WHEN $2=\'sent\' THEN now() END WHERE id=$1',[row.id,status,extra.message||null,extra.error||null]);
  const claimed=await sql('UPDATE '+S+'.outbox SET status=\'sending\' WHERE id=$1 AND status=\'queued\' RETURNING id',[row.id]);
  if(claimed.length!==1)return;
  let sent;
  try{sent=await call('/channels/'+channel+'/messages','POST',{content:row.body,allowed_mentions:{parse:[]},nonce:'council-'+row.id,enforce_nonce:true});}
  catch(e){
    if(e.status===429)return mark('queued',{error:e.message});           // definitely not posted
    return mark(e.status>=400&&e.status<500?'failed':'uncertain',{error:e.message});
  }
  await mark('sent',{message:String(sent.id)});
}
async function readReplies(state,channel,{sql,call}){
  const after=state.last_message_id||channel,batch=await call('/channels/'+channel+'/messages?limit=100&after='+after);
  if(!batch.length)return 0;
  let kept=0;
  for(const m of [...batch].reverse()){
    if(m.author?.bot||!String(m.content||'').trim())continue;
    const added=await sql('INSERT INTO '+S+'.inbox(message_id,author_id,author_name,reply_to,body,sent_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING message_id',
      [m.id,m.author.id,m.member?.nick||m.author.global_name||m.author.username,m.message_reference?.message_id||null,m.content.slice(0,4000),m.timestamp]);
    if(added.length){kept++;await call('/channels/'+channel+'/messages/'+m.id+'/reactions/'+encodeURIComponent('👀')+'/@me','PUT').catch(()=>{});}
  }
  const newest=batch.map(m=>m.id).reduce((a,b)=>BigInt(a)>BigInt(b)?a:b);
  await sql('UPDATE '+S+'.state SET last_message_id=$1',[newest]);
  return kept;
}
async function readSite(doFetch=fetch){
  let published=null;
  const get=async f=>{const r=await doFetch(PAGES+f,{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Published results are unavailable.');if(f==='release-manifest.json')published=Date.parse(r.headers.get('last-modified'))||null;return r.json();};
  const manifest=await get('release-manifest.json');
  return {version:manifest.version,published,async load(){
    const [projection,aliases]=[await get(manifest.exports.projection),await get(manifest.exports.identityAliases)];
    if(projection.version!==manifest.version||aliases.version!==manifest.version)throw Error('The site is updating.');
    return {projection:projection.data,aliases:aliases.data};
  }};
}
const RACES='SELECT s.event_id,min(r.verified_at) AS at FROM avengers_dispatch_private.message_receipts r JOIN avengers_dispatch_private.publication_slots s ON s.id=r.slot_id WHERE r.verified_at>=$1 AND r.verified_at<now()-interval \'3 hours\' AND r.verified_at>now()-interval \'3 days\' AND s.kind IN (\'space\',\'piggy\',\'flash\',\'kraken\') AND s.event_time_clan<>\'AV-2\' AND NOT EXISTS (SELECT 1 FROM '+S+'.outbox o WHERE o.dedupe_key=\'lowlights|\'||s.event_id) GROUP BY 1 ORDER BY at';
async function queueReports(state,{sql,call,site,now,data,step}){
  const clock=central(now);
  if(state.seen_version!==site.version){
    await sql('UPDATE '+S+'.state SET seen_version=$1,seen_at=now()',[site.version]);state.seen_version=site.version;state.seen_at=now;
  }
  // The site says when it was published, so an update need not wait for a second run.
  const since=Math.min(new Date(state.seen_at),site.published||Infinity),settled=now-since>=SETTLE_MINUTES*60000;
  const checkinKey='checkin|'+clock.date,checked=site.version+'|'+clock.date;
  const checkinDue=clock.weekday==='Mon'&&clock.hour>=9&&!(await sql('SELECT 1 FROM '+S+'.outbox WHERE dedupe_key=$1',[checkinKey])).length;
  const rosterDue=settled&&state.posted_version!==site.version;
  const questionsDue=clock.hour>=9&&clock.hour<=20&&state.questions_checked!==checked;
  const races=await sql(RACES,[state.copy_results_from]);
  if(!checkinDue&&!rosterDue&&!questionsDue&&!races.length)return;
  const {projection,aliases}=await site.load();
  const add=(kind,key,body)=>sql('INSERT INTO '+S+'.outbox(kind,dedupe_key,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[kind,key,body]);
  for(const {event_id} of races)await step('lowlights',async()=>{
    const event=projection.events.find(e=>e.id===event_id||(event_id.startsWith('flash|')&&e.metadata?.setId===event_id.slice(6)));
    if(!event)return;
    const active=projection.people.filter(p=>p.status==='Active').map(p=>p.name);
    const inAv2=questions.seenInAv2(await questions.av2Since(sql,event.date),active,aliases);
    const text=lowlights(projection,event_id,{inAv2});if(text)await add('lowlights','lowlights|'+event_id,text);
  });
  if(rosterDue)await step('roster',async()=>{
    const u=rosterUpdate({before:state.people,projection,aliases,today:clock.date});
    // One statement, so an update is never queued without remembering what it said.
    await sql('WITH q AS (INSERT INTO '+S+'.outbox(kind,dedupe_key,body) SELECT \'roster\',$1::text,$2::text WHERE $2::text IS NOT NULL ON CONFLICT DO NOTHING) UPDATE '+S+'.state SET posted_version=$3,people=$4::jsonb',
      ['roster|'+site.version,u.text,site.version,JSON.stringify(u.people)]);
  });
  if(checkinDue)await step('checkin',()=>add('checkin',checkinKey,weeklyCheckin(projection)));
  if(questionsDue)await step('questions',async()=>{
    const {plan}=require('../../scripts/roster-assign.cjs');
    const p=plan({projection,globals:{AVENGERS_DATA:{aliasMap:aliases}}},{...data(),today:clock.date});
    await questions.ask(state,{sql,call,plan:p,aliases,clock,people:projection.people});
    await sql('UPDATE '+S+'.state SET questions_checked=$1',[checked]);
  });
}
const repoData=()=>({rosterChanges:require('../../data/roster-changes.json'),assignments:require('../../data/roster-assignments.json'),watch:require('../../data/new-player-watch.json')});
async function run(d){
  const {sql,env,now=new Date()}=d;
  const [state]=await sql('UPDATE '+S+'.state SET lease_until=now()+interval \'3 minutes\',last_run_at=now() WHERE enabled AND lease_until<=now() RETURNING *');
  if(!state)return {status:'off or busy'};
  const problems=[],step=async(name,f)=>{try{return await f();}catch(e){problems.push(name+': '+String(e.message).slice(0,100));}};
  let channel,replies=0;
  try{
    channel=await step('channel',()=>channelFor(state,d));
    if(channel){
      await step('answers',()=>questions.apply(d));
      await step('reports',async()=>queueReports(state,{...d,now,step,site:await d.site(),data:d.data||repoData}));
      const queue=await step('queue',()=>sql('SELECT * FROM '+S+'.outbox WHERE status=\'queued\' ORDER BY id LIMIT 5'))||[];
      for(const row of queue)await step('send '+row.id,()=>sendOne(row,channel,d));
      replies=await step('replies',()=>readReplies(state,channel,d))||0;
    }
  }finally{await sql('UPDATE '+S+'.state SET lease_until=now(),last_error=$1',[problems.join(' | ')||null]);}
  return {status:problems.length?'problems':'ok',replies,problems:problems.length};
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  const env=process.env;
  if(req.method!=='GET'||env.VERCEL_ENV!=='production'||!authorized(req.headers?.authorization,env.CRON_SECRET))return res.status(404).json({ok:false});
  try{
    const {neon}=require('@neondatabase/serverless'),db=neon(env.AVENGERS_DISPATCH_DATABASE_URL);
    return res.status(200).json(await run({sql:(q,p=[])=>db.query(q,p),call:discord(env.DISCORD_BOT_TOKEN),env,site:readSite,
      saveEdit:(change,member,key)=>require('../roster-editor.js').queueEdit(change,member,key,env)}));
  }catch(e){console.error('[council-sync]',String(e?.message).slice(0,120));return res.status(503).json({ok:false});}
};
module.exports.maxDuration=120;
Object.assign(module.exports,{run,authorized,central,sendOne,readReplies,channelFor,queueReports});
