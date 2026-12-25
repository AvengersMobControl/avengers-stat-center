'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{createHmac}=require('node:crypto');
const {checkin,page}=require('../server/council-checkin.cjs');
const {allowed,COUNCIL_ROLE}=require('../api/council-checkin.js');
const SECRET='test-secret',USER='123456789012345678',OWNER='223456789012345678';
const env={AUTH_SECRET:SECRET,DISCORD_GUILD_ID:'323456789012345678',DISCORD_BOT_TOKEN:'x',AVENGERS_ROSTER_OWNER_IDS:OWNER};
const cookie=(sub,extra={})=>{const body=Buffer.from(JSON.stringify({sub,exp:Date.now()/1000+60,...extra})).toString('base64url');
  return {headers:{cookie:'avengers_session='+body+'.'+createHmac('sha256',SECRET).update(body).digest('base64url')}};};
const guild=(roles,status=200)=>async()=>({status,json:async()=>({user:{id:USER},roles})});

test('only the owner and live Council members get in',async()=>{
  const never=async()=>{throw Error('no Discord call expected');};
  assert.equal(await allowed({headers:{}},env,never),false,'signed out');
  assert.equal(await allowed(cookie(USER,{guest:true,permanentGuest:true}),env,never),false,'guest pass');
  assert.equal(await allowed(cookie(OWNER),env,never),true,'owner');
  assert.equal(await allowed(cookie(USER),env,guild([COUNCIL_ROLE])),true,'Council');
  assert.equal(await allowed(cookie(USER),env,guild(['999'])),false,'ordinary member');
  assert.equal(await allowed(cookie(USER),env,guild([COUNCIL_ROLE],404)),false,'left the server');
  await assert.rejects(allowed(cookie(USER),env,guild([],500)),/unavailable/,'fails closed when Discord is down');
  const forged=cookie(OWNER);forged.headers.cookie=forged.headers.cookie.slice(0,-3)+'AAA';
  assert.equal(await allowed(forged,env,never),false,'forged session');
});

const people=names=>names.map(([name,status])=>({name,status,history:[]}));
function league(rows){
  const events=[],members=people([['Steady','Active'],['Gone','Active'],['New','Active'],['Moved','Active'],['Fading','Active'],['Fresh','Active'],['Other','AV2']]);
  for(let i=1;i<=6;i++)for(const kind of ['space','piggy']){
    const date='2026-12-0'+i,e={id:kind+'|'+date,kind,date,status:'final',metadata:{},rows:[]};
    const add=(player,score,clan='AVENGERS')=>{e.rows.push({player,clan,score});members.find(m=>m.name===player).history.push({date,clan,kind,score});};
    add('Steady',100*i);if(i<5)add('Gone',100*i);if(i===6)add('New',100*i);
    add('Moved',100*i,i<4?'AVENGERS':'AV-2');add('Fading',i<4?100*i:30*i);events.push(e);
  }
  return {events,people:members};
}
test('check-in separates missing, fading, new and moved players',()=>{
  const v=checkin(league(),'AVENGERS'),names=k=>v[k].map(m=>m.name);
  assert.deepEqual(names('missing'),['Gone']);
  assert.match(v.missing[0].reasons.join(),/last 2 Space Races/);
  assert.deepEqual(names('falling'),['Fading']);
  assert.deepEqual(names('newcomers'),['Fresh']);
  assert(names('fine').includes('New'),'events before someone joined are not held against them');
  assert(names('fine').includes('Moved'),'racing for the other clan is not an absence');
  assert(names('fine').includes('Steady'));
  assert(!JSON.stringify(v).includes('"Other"'));
  assert.throws(()=>checkin(league(),'SAC'));
});
test('the page escapes names and never presents a gap as proof',()=>{
  const p=league();p.people[0].name='<img src=x>';
  const html=page(checkin(p,'AVENGERS'),{through:'2026-12-06'});
  assert(!html.includes('<img'));assert(html.includes('no result was recorded'));
});
