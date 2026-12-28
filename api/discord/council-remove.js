'use strict';
// Removes posts the leader has reviewed and approved, one exact message at a time.
// It has its own expiring token, never touches the main AVENGERS server, and skips
// a post whose text is no longer what the leader reviewed.
const crypto=require('node:crypto');
const {client}=require('./council-read.js');
const API='https://discord.com/api/v10',ID=/^\d{17,22}$/,HEX=/^[a-f0-9]{64}$/,MAX=50;
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
function allowed(token,env,now=Date.now()){
  const want=String(env.AVENGERS_COUNCIL_REMOVE_SHA256||''),until=Date.parse(env.AVENGERS_COUNCIL_REMOVE_EXPIRES_UTC||'');
  if(env.VERCEL_ENV!=='production'||!HEX.test(token||'')||!HEX.test(want)||!Number.isFinite(until)||now>until)return false;
  return crypto.timingSafeEqual(Buffer.from(sha(token),'hex'),Buffer.from(want,'hex'));
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function remove(posts,{env,get,doFetch=fetch}){
  const guilds=new Map(),results=[];
  for(const p of posts){
    const done=result=>results.push({channel:p.channel,message:p.message,result});
    try{
      if(!guilds.has(p.channel))guilds.set(p.channel,String((await get('/channels/'+p.channel)).guild_id||''));
      const guild=guilds.get(p.channel);
      if(!ID.test(guild)||!ID.test(env.DISCORD_GUILD_ID||'')||guild===env.DISCORD_GUILD_ID){done('not allowed here');continue;}
      let m;try{m=await get('/channels/'+p.channel+'/messages/'+p.message);}catch(e){if(e.status===404){done('already gone');continue;}throw e;}
      if(sha(m.content||'')!==p.text){done('changed since review');continue;}
      let r;
      for(let i=0;i<6;i++){
        r=await doFetch(API+'/channels/'+p.channel+'/messages/'+p.message,{method:'DELETE',headers:{Authorization:'Bot '+env.DISCORD_BOT_TOKEN,
          'X-Audit-Log-Reason':'Removed after leader review'},signal:AbortSignal.timeout(15000)});
        if(r.status!==429)break;
        const b=await r.json().catch(()=>({}));await wait(Math.min(10000,Math.ceil((Number(b.retry_after)||1)*1000)+100));
      }
      done(r.status===204?'removed':'Discord HTTP '+r.status);
    }catch(e){done(String(e.message).slice(0,80));}
  }
  return results;
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  const env=process.env,token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers?.authorization||'')?.[1];
  if(req.method!=='POST'||!allowed(token,env))return res.status(404).json({ok:false});
  // Leave a server the leader did not add the bot to. Needs its exact id and name.
  const leave=req.body?.leave;
  if(leave){
    if(!ID.test(leave.id||'')||!ID.test(env.DISCORD_GUILD_ID||'')||leave.id===env.DISCORD_GUILD_ID)return res.status(400).json({ok:false});
    try{
      const found=(await client(env.DISCORD_BOT_TOKEN)('/users/@me/guilds')).find(g=>g.id===leave.id);
      if(!found||found.name!==leave.name)return res.status(400).json({ok:false});
      const r=await fetch(API+'/users/@me/guilds/'+leave.id,{method:'DELETE',headers:{Authorization:'Bot '+env.DISCORD_BOT_TOKEN},signal:AbortSignal.timeout(15000)});
      return res.status(r.status===204?200:502).json({ok:r.status===204});
    }catch{return res.status(502).json({ok:false});}
  }
  const posts=req.body?.posts;
  if(!Array.isArray(posts)||!posts.length||posts.length>MAX||posts.some(p=>!ID.test(p?.channel||'')||!ID.test(p?.message||'')||!HEX.test(p?.text||'')))
    return res.status(400).json({ok:false});
  return res.status(200).json({ok:true,results:await remove(posts,{env,get:client(env.DISCORD_BOT_TOKEN)})});
};
Object.assign(module.exports,{allowed,remove});
