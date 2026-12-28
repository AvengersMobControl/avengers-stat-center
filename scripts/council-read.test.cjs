'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {allowed,client,history}=require('../api/discord/council-read.js');
const token='a'.repeat(64),env={VERCEL_ENV:'production',AVENGERS_COUNCIL_READ_SHA256:crypto.createHash('sha256').update(token).digest('hex'),AVENGERS_COUNCIL_READ_EXPIRES_UTC:'2030-01-01T00:00:00Z'};
test('closed without the exact unexpired token in production',()=>{
  const now=Date.parse('2029-01-01');
  assert.equal(allowed(token,env,now),true);assert.equal(allowed('b'.repeat(64),env,now),false);assert.equal(allowed('',env,now),false);
  assert.equal(allowed(token,{...env,VERCEL_ENV:'preview'},now),false);assert.equal(allowed(token,env,Date.parse('2030-01-02')),false);
  assert.equal(allowed(token,{VERCEL_ENV:'production'},now),false);
});
test('only ever reads, and pages through the whole history',async()=>{
  assert.doesNotMatch(fs.readFileSync(require.resolve('../api/discord/council-read.js'),'utf8'),/method:/);
  const all=Array.from({length:250},(_,i)=>({id:String(1000-i),timestamp:'t',author:{username:'x'},content:'m'+i}));
  const get=client('t',async url=>{const b=new URL(url).searchParams.get('before'),from=b?all.findIndex(m=>m.id===b)+1:0;return {ok:true,status:200,json:async()=>all.slice(from,from+100)};});
  const r=await history(get,'1',null,10);assert.equal(r.messages.length,250);assert.equal(r.next,null);
  const part=await history(get,'1',null,2);assert.equal(part.messages.length,200);assert.equal(part.next,'801');
});
test('removes only reviewed, unchanged posts, and never in the main server',async()=>{
  const {allowed:mayRemove,remove}=require('../api/discord/council-remove.js'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
  assert.equal(mayRemove(token,env,Date.parse('2029-01-01')),false,'the reading token cannot remove anything');
  const main='111111111111111111',council='222222222222222222',ids={ok:'333333333333333331',edited:'333333333333333332',gone:'333333333333333333'};
  const get=async path=>{
    if(path==='/channels/555555555555555555')return {guild_id:council};
    if(path==='/channels/666666666666666666')return {guild_id:main};
    if(path.endsWith(ids.gone))throw Object.assign(Error('x'),{status:404});
    return {content:path.endsWith(ids.edited)?'new text':'text'};
  };
  const deleted=[],doFetch=async(url,o)=>{assert.equal(o.method,'DELETE');deleted.push(url.split('/').at(-1));return {status:204};};
  const p=(channel,message)=>({channel,message,text:sha('text')});
  const r=await remove([p('555555555555555555',ids.ok),p('555555555555555555',ids.edited),p('555555555555555555',ids.gone),p('666666666666666666',ids.ok)],{env:{DISCORD_GUILD_ID:main,DISCORD_BOT_TOKEN:'t'},get,doFetch});
  assert.deepEqual(r.map(x=>x.result),['removed','changed since review','already gone','not allowed here']);assert.deepEqual(deleted,[ids.ok]);
});
