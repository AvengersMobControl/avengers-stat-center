'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {run,authorized,central,sendOne,readReplies,channelFor}=require('../api/discord/council-sync.js');
const {rosterUpdate,weeklyCheckin}=require('../server/council-updates.cjs');
const {bullets}=require('../server/council-text.cjs');
const {analyse,lowlights,leagueStart}=require('../server/event-lowlights.cjs');
const questions=require('../server/roster-questions.cjs');
const {queueEdit}=require('../api/roster-editor.js');
const {collect,due}=require('../api/discord/av2-intake.js');
const {create}=require('./create-site-release.cjs');
const COUNCIL='222222222222222222',MAIN='111111111111111111',CH='333333333333333333';
const people=o=>({people:Object.entries(o).map(([name,status])=>({name,status})),events:[]});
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
    const l=log();await sendOne(row,CH,{sql:l.sql,call:async()=>{throw Object.assign(Error('x'),{status});}});
    assert.equal(l.calls.at(-1)[1][1],want);
  }
  const l=log();let body;await sendOne(row,CH,{sql:l.sql,call:async(p,m,b)=>{body=b;return {id:'9'};}});
  assert.deepEqual(body.allowed_mentions,{parse:[]});assert.equal(body.enforce_nonce,true);assert.equal(l.calls.at(-1)[1][1],'sent');
  let sent=0;await sendOne(row,CH,{sql:async()=>[],call:async()=>{sent++;}});assert.equal(sent,0,'another run already claimed it');
});
test('replies are stored once, bots are ignored',async()=>{
  const l=log(),msg=(id,bot,content)=>({id,content,timestamp:'2027-01-01T00:00:00Z',author:{id:'5',username:'jim',bot}});
  const kept=await readReplies({last_message_id:'100'},CH,{sql:l.sql,call:async(p,m)=>m==='PUT'?null:[msg('103',false,'AV-X is gone'),msg('102',true,'post'),msg('101',false,' ')]});
  assert.equal(kept,1);assert.deepEqual(l.calls.at(-1)[1],['103']);
});
test('a roster update says what changed, and nothing when nothing did',()=>{
  const before={'AV-Up':'AV2','AV-Left':'Active','AV-Nick':'Active','AV-Old':'Active'};
  const projection=people({'AV-Up':'Active','AV-Left':'Inactive','AV-Old':'Active','AV-New':'Active','AV-Past':'Inactive'});
  const u=rosterUpdate({before,projection,aliases:{'AV-Nick':'AV-Old'},today:'2027-01-03'});
  for(const s of ['AV-New (AVENGERS)','AV-Up: AV-2 → AVENGERS','AV-Left (was in AVENGERS)','AV-Nick is AV-Old'])assert(u.text.includes(s),s);
  assert(!u.text.includes('AV-Past'));assert.equal(rosterUpdate({before:u.people,projection,aliases:{},today:'2027-01-04'}).text,null);
});
const P=create().projection;
test('messages fit in Discord, whatever the size of the list',()=>{
  const many=Array.from({length:60},(_,i)=>'AV-'+'x'.repeat(20)+i),all=s=>Object.fromEntries(many.flatMap((n,i)=>[[n+'a',s[0]],[n+'b',s[1]]]));
  const u=rosterUpdate({before:all(['Active','AV2']),projection:people({...all(['AV2','Inactive']),...Object.fromEntries(many.map(n=>[n+'c','Active']))}),aliases:{},today:'2027-01-03'});
  assert(u.text.length<=2000,String(u.text.length));assert.match(u.text,/and \d+ more/);assert.equal(bullets(['a','b'],100),'• a\n• b');
  assert(weeklyCheckin(P).length<=2000);
  let n=0;for(const e of P.events)if(['space','piggy','kraken'].includes(e.kind)&&e.date>='2026-08-01'){const t=lowlights(P,e.id);if(t){n++;assert(t.length<=2000,e.id+' '+t.length);assert(!t.includes('@everyone'));}}
  assert(n>20);
});
test('lowlights use the posted minimums, by weekday and weekend',()=>{
  const names=Array.from({length:8},(_,i)=>'AV-P'+i),dates=['2026-11-27','2026-12-04','2026-12-11','2026-12-18','2026-12-20','2026-12-25','2026-12-27'];
  const events=dates.map((date,d)=>({id:'space|'+date,kind:'space',date,rows:names.map((player,i)=>({player,clan:'AVENGERS',score:i===0&&d>=5?60:200}))}));
  const projection={events,people:names.map(name=>({name,status:'Active',history:[{date:'2026-11-27',clan:'AVENGERS'}]}))};
  const friday=analyse(projection,'space|2026-12-25'),sunday=analyse(projection,'space|2026-12-27');
  assert.equal(friday.under.length,0,'60B passes the 50B weekday minimum');assert.deepEqual(friday.below.map(x=>x.name),['AV-P0']);
  assert.deepEqual(sunday.under.map(x=>[x.name,x.misses]),[['AV-P0',1]]);assert.match(lowlights(projection,'space|2026-12-27'),/80B weekend minimum \(1\)/);
  events.at(-1).rows=events.at(-1).rows.slice(2);
  assert.deepEqual(analyse(projection,'space|2026-12-27',{inAv2:new Set(['AV-P1'])}).absent.map(x=>x.name),['AV-P0'],'someone who raced for AV-2 is not absent');
  assert.equal(leagueStart('2026-12-20'),'2026-11-16');assert.equal(leagueStart('2026-12-21'),'2026-12-21');
  assert.equal(lowlights(projection,'space|2020-01-01'),null);
});
test('a slow event for everyone flags nobody',()=>{
  const names=['AV-A','AV-B','AV-C'],events=[0,1,2,3,4].map(d=>({id:'flash'+d,kind:'flash',date:'2026-12-0'+(d+1),metadata:{setId:'s'+d},rows:names.map(player=>({player,clan:'AVENGERS',score:d===4?400:1000}))}));
  const a=analyse({events,people:names.map(name=>({name,status:'Active',history:[]}))},'flash|s4');assert.equal(a.below.length,0);
});
const q=(o={})=>({id:'5',kind:'missing',name:'AV-Gone',last_seen:'2026-12-24',about:{race:'space|2026-12-27',count:48,newcomers:['AV-New']},batch:'b',answer:null,message_id:'9',...o});
test('AV-2 screenshots answer the question before it is asked',()=>{
  const reads=[{rows:[{name:'AV-Supreeth',clanTag:'AV-2'},{name:'AV2-Brisket',clanTag:'AV-2'},{name:'AV-Gone',clanTag:'AVENGERS'},{name:'Other',clanTag:'AV-2'}]}];
  assert.deepEqual([...questions.seenInAv2(reads,['AV-Supreeth','AV-Brisket','AV-Gone','AV.L10'],{})].sort(),['AV-Brisket','AV-Supreeth']);
});
test('only the leader can tap, and a tap redraws the message',async()=>{
  const tap=(id,user)=>({type:3,data:{custom_id:id},user:{id:user},message:{id:'9'}});
  let row=q();const sql=async(s,p)=>/leader_ids/.test(s)?[{leader_ids:['1','2']}]:/^UPDATE/.test(s)?(row={...row,answer:p[1],answered_by:p[2]},[]):[row];
  assert.equal((await questions.handle(tap('rq:5:gone','3'),sql)).type,4);assert.equal(row.answer,null);
  const r=await questions.handle(tap('rq:5:gone','2'),sql);assert.equal(r.type,7);assert.equal(row.answer,'gone');assert.match(JSON.stringify(r.data),/gone from both clans/);
  await questions.handle(tap('rq:5:change','1'),sql);assert.equal(row.answer,null);
  await questions.handle(tap('rq:5:same0','1'),sql);assert.equal(row.answer,'same:AV-New');
  assert.equal((await questions.handle(tap('rq:5:same1','1'),sql)).type,4);assert.equal((await questions.handle(tap('rq:5:drop','1'),sql)).type,4);
  const m=questions.message(Array.from({length:6},(_,i)=>q({id:String(i),kind:i%2?'quiet':'missing',about:q().about})));
  const size=l=>l.reduce((n,c)=>n+1+size(c.components||[]),0);assert(size(m.components)<=40);
});
test('questions wait for the next day, and a refused DM is asked again',async()=>{
  const plan={race:{id:'space|2026-12-27',date:'2026-12-27',count:48},missing:[{name:'AV-Gone',lastSeen:'2026-12-24'}],quiet:[],newcomers:[]};
  const go=async(clock,call,state={leader_ids:['1'],asked:{}})=>{const l=[];const n=await questions.ask(state,{plan,aliases:{},clock,call,sql:async(s,p)=>{l.push(s);return /RETURNING/.test(s)?[q()]:[];}}).catch(e=>e.message);return [n,l];};
  const ok=async p=>({id:'77'});
  assert.equal((await go({date:'2026-12-27',hour:19},ok))[0],0);assert.equal((await go({date:'2026-12-28',hour:7},ok))[0],0);
  assert.equal((await go({date:'2026-12-28',hour:9},ok,{leader_ids:['1'],asked:{'AV-Gone':'2026-12-24'}}))[0],0);
  assert.equal((await go({date:'2026-12-28',hour:9},ok))[0],1);
  const refused=await go({date:'2026-12-28',hour:9},async p=>{if(/messages/.test(p))throw Object.assign(Error('no'),{status:403});return {id:'7'};});assert(refused[1].some(s=>/^DELETE/.test(s)));
  const unknown=await go({date:'2026-12-28',hour:9},async p=>{if(/messages/.test(p))throw Object.assign(Error('no'),{status:0});return {id:'7'};});assert(!unknown[1].some(s=>/^DELETE/.test(s)));
});
test('a new name that raced alongside the missing member is not offered as him',async()=>{
  const h=(...e)=>e.map(eventId=>({eventId})),people=[{name:'AV-Gone',history:h('a','b')},{name:'AV-New',history:h('c')},{name:'AV-Other',history:h('b','c')}];
  const plan={race:{id:'space|2026-12-27',date:'2026-12-27',count:48},missing:[{name:'AV-Gone',lastSeen:'2026-12-24'}],quiet:[],newcomers:['AV-Other','AV-New']};let about;
  await questions.ask({leader_ids:['1']},{plan,people,aliases:{},clock:{date:'2026-12-28',hour:9},call:async()=>({id:'7'}),sql:async(s,p)=>/RETURNING/.test(s)?(about=JSON.parse(p[3]),[q()]):[]});
  assert.deepEqual(about.newcomers,['AV-New']);
});
test('an answer becomes one roster edit, however often it is saved',async()=>{
  const saved=[],sql=async(parts,...v)=>/SELECT revision FROM/.test(parts.join('?'))?saved.filter(x=>x.id===v[0]):/^\s*SELECT/.test(parts[0])?saved.map(x=>({revision:x.revision,operation:x.op})):(saved.push({revision:v[0],id:v[1],op:JSON.parse(v[3])}),[{revision:v[0]}]);
  const load=async()=>({published:45,people:[{name:'AV-Gone',status:'Active'}],aliases:{}}),edit={kind:'status',name:'AV-Gone',status:'Inactive'};
  assert.equal(await queueEdit(edit,'111111111111111111','k',{},{sql,load}),'roster edit 46');assert.equal(await queueEdit(edit,'111111111111111111','k',{},{sql,load}),'roster edit 46');
  assert.equal(await queueEdit(edit,'111111111111111111','k2',{},{sql,load}),'already so');assert.equal(saved.length,1);
  await assert.rejects(queueEdit(edit,'x','k',{},{sql,load}),/Unknown member/);
});
test('AV-2 is checked with the main results and six hours later, summer and winter',()=>{
  const at=(...t)=>t.map(x=>due(new Date(x)));
  assert.deepEqual(at('2027-01-08T13:50Z','2027-01-08T19:50Z','2027-01-10T22:50Z','2027-01-11T04:50Z'),[true,true,true,true]);
  assert.deepEqual(at('2027-01-08T12:50Z','2027-01-08T20:50Z','2027-01-10T21:50Z','2027-01-11T03:50Z'),[false,false,false,false]);
  assert.deepEqual(at('2027-07-09T12:50Z','2027-07-09T18:50Z','2027-07-11T21:50Z','2027-07-12T03:50Z'),[true,true,true,true]);
});
test('the AV-2 check starts with the newest posts and stops when it has caught up',async()=>{
  let n=0;const r=await collect({now:1e12,scan:async o=>{assert.equal(o.channelKey,'av2');assert.equal(o.checkpointKey,'av2-hourly');return {status:'source-captured',newOriginalProofs:1,cycleComplete:++n===3};}});
  assert.deepEqual([r.pages,r.saved,r.complete],[3,3,true]);
});
test('the check-in clock follows Central time',()=>{
  assert.deepEqual(central(new Date('2027-01-04T15:00:00Z')),{date:'2027-01-04',weekday:'Mon',hour:9});
  assert.equal(central(new Date('2027-07-05T14:00:00Z')).hour,9);
});
