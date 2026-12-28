'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {run,authorized,central,sendOne,readReplies,channelFor}=require('../api/discord/council-sync.js');
const {rosterUpdate,weeklyCheckin,resultCopy,bullets}=require('../server/council-updates.cjs');
const {create}=require('./create-site-release.cjs');
const COUNCIL='222222222222222222',MAIN='111111111111111111',CH='333333333333333333';
const people=o=>({people:Object.entries(o).map(([name,status])=>({name,status})),events:[]});
const quietPlan={missing:[],quiet:[],newcomers:[],race:null};
const log=()=>{const calls=[];return {calls,sql:async(q,p)=>{calls.push([q,p]);return /RETURNING/.test(q)?[{id:1}]:[];}};};

test('only the scheduler can start it, and it stays off until enabled',async()=>{
  assert.equal(authorized('Bearer '+'s'.repeat(20),'s'.repeat(20)),true);
  assert.equal(authorized('Bearer x','s'.repeat(20)),false);assert.equal(authorized('Bearer undefined',undefined),false);
  const r=await run({sql:async()=>[],env:{},call:async()=>{throw Error('no Discord call expected');}});assert.equal(r.status,'off or busy');
});
test('never posts in the main server',async()=>{
  const env={DISCORD_GUILD_ID:MAIN},none=async()=>{throw Error('called');};
  await assert.rejects(channelFor({guild_id:MAIN,channel_name:'x'},{sql:none,call:none,env}),/main server/);
  await assert.rejects(channelFor({guild_id:COUNCIL,channel_id:CH},{sql:none,call:async()=>({guild_id:MAIN}),env}),/another server/);
});
test('a send never pings, and is not repeated when the outcome is unknown',async()=>{
  const row={id:7,kind:'roster',body:'hello',created_at:new Date()};
  for(const [status,want] of [[0,'uncertain'],[500,'uncertain'],[403,'failed'],[429,'queued']]){
    const l=log();await sendOne(row,CH,{sql:l.sql,posts:{},call:async()=>{throw Object.assign(Error('x'),{status});}});
    assert.equal(l.calls.at(-1)[1][1],want);
  }
  const l=log();let body;await sendOne(row,CH,{sql:l.sql,posts:{},call:async(p,m,b)=>{body=b;return {id:'9'};}});
  assert.deepEqual(body.allowed_mentions,{parse:[]});assert.equal(body.enforce_nonce,true);assert.equal(l.calls.at(-1)[1][1],'sent');
  let sent=0;await sendOne(row,CH,{sql:async()=>[],posts:{},call:async()=>{sent++;}});assert.equal(sent,0,'another run already claimed it');
});
test('a results copy keeps the poster and the words, without the ping',async()=>{
  assert.equal(resultCopy('@everyone\n🚀 **Space**\nDone'),'🚀 **Space**\nDone');
  const l=log();let form;const row={id:8,kind:'result',post_key:'k',created_at:new Date()};
  await sendOne(row,CH,{sql:l.sql,posts:{k:{body:'@everyone\nHi'}},loadFiles:async()=>[{file:'a.png',bytes:Buffer.from('x')}],call:async(p,m,b)=>{form=b;return {id:'9'};}});
  const payload=JSON.parse(form.get('payload_json'));assert.equal(payload.content,'Hi');assert.deepEqual(payload.allowed_mentions,{parse:[]});assert.equal(form.get('files[0]').name,'a.png');
  const again=log();await sendOne(row,CH,{sql:again.sql,posts:{},call:async()=>assert.fail()});assert.equal(again.calls.at(-1)[1][1],'queued');
});
test('replies are stored once, bots are ignored',async()=>{
  const l=log(),msg=(id,bot,content)=>({id,content,timestamp:'2027-01-01T00:00:00Z',author:{id:'5',username:'jim',bot}});
  const kept=await readReplies({last_message_id:'100'},CH,{sql:l.sql,call:async(p,m)=>m==='PUT'?null:[msg('103',false,'AV-X is gone'),msg('102',true,'post'),msg('101',false,' ')]});
  assert.equal(kept,1);assert.deepEqual(l.calls.at(-1)[1],['103']);
});
test('a roster update says what changed and asks about each absence once',()=>{
  const plan={...quietPlan,race:{id:'space|2027-01-03',date:'2027-01-03',count:49},missing:[{name:'AV-Gone',lastSeen:'2026-12-20'}],newcomers:['AV-New']};
  const before={'AV-Up':'AV2','AV-Left':'Active','AV-Nick':'Active','AV-Old':'Active','AV-Gone':'Active'};
  const projection=people({'AV-Up':'Active','AV-Left':'Inactive','AV-Old':'Active','AV-New':'Active','AV-Gone':'Active','AV-Past':'Inactive'});
  const u=rosterUpdate({before,projection,aliases:{'AV-Nick':'AV-Old'},plan,today:'2027-01-03'});
  for(const s of ['AV-New (AVENGERS)','AV-Up: AV-2 → AVENGERS','AV-Left (was in AVENGERS)','AV-Nick is AV-Old','AV-Gone, last raced Dec 20','no-show'])assert(u.text.includes(s),s);
  assert(!u.text.includes('AV-Past'));
  const next=rosterUpdate({before:u.people,projection,aliases:{},plan,asked:u.asked,today:'2027-01-04'});assert.equal(next.text,null);
  const later={...plan,missing:[{name:'AV-Gone',lastSeen:'2027-01-08'}]};
  assert.match(rosterUpdate({before:u.people,projection,aliases:{},plan:later,asked:u.asked,today:'2027-01-11'}).text,/AV-Gone/);
});
test('messages fit in Discord, whatever the size of the list',()=>{
  const many=Array.from({length:60},(_,i)=>'AV-'+'x'.repeat(20)+i),plan={...quietPlan,race:{id:'piggy|2027-01-03',date:'2027-01-03',count:45},
    missing:many.map(name=>({name,lastSeen:'2026-12-20'})),quiet:many.map(name=>({name:name+'q',lastSeen:null})),newcomers:many.map(n=>n+'n')};
  const all=s=>Object.fromEntries(many.flatMap((n,i)=>[[n+'a',s[0]],[n+'b',s[1]]]));
  const u=rosterUpdate({before:all(['Active','AV2']),projection:people({...all(['AV2','Inactive']),...Object.fromEntries(many.map(n=>[n+'c','Active']))}),aliases:{},plan,today:'2027-01-03'});
  assert(u.text.length<=2000,String(u.text.length));assert.match(u.text,/and \d+ more/);
  assert.equal(bullets(['a','b'],100),'• a\n• b');
  const text=weeklyCheckin(create().projection);assert(text.length<=2000);assert(!text.includes('@everyone'));
});
test('the check-in clock follows Central time',()=>{
  assert.deepEqual(central(new Date('2027-01-04T15:00:00Z')),{date:'2027-01-04',weekday:'Mon',hour:9});
  assert.equal(central(new Date('2027-07-05T14:00:00Z')).hour,9);
});
