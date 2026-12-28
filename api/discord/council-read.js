'use strict';
// Read-only access to servers the bot was added to, for the leader. GET requests
// to Discord only: nothing here can send, edit or delete. Closed unless a token
// whose SHA-256 is in the environment is presented before its expiry.
const crypto=require('node:crypto');
const API='https://discord.com/api/v10';
const ID=/^\d{17,22}$/,TEXTUAL=new Set([0,2,5,10,11,12,13]);
function allowed(token,env,now=Date.now()){
  const want=String(env.AVENGERS_COUNCIL_READ_SHA256||''),until=Date.parse(env.AVENGERS_COUNCIL_READ_EXPIRES_UTC||'');
  if(env.VERCEL_ENV!=='production'||!/^[a-f0-9]{64}$/.test(token||'')||!/^[a-f0-9]{64}$/.test(want)||!Number.isFinite(until)||now>until)return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(token).digest(),Buffer.from(want,'hex'));
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function client(token,doFetch=fetch){
  return async function get(path){
    for(let i=0;i<6;i++){
      const r=await doFetch(API+path,{headers:{Authorization:'Bot '+token,'User-Agent':'AVENGERS-Stat-Center-Reader/1.0'},signal:AbortSignal.timeout(15000)});
      if(r.status===429){const b=await r.json().catch(()=>({}));await wait(Math.min(10000,Math.ceil((Number(b.retry_after)||1)*1000)+100));continue;}
      if(!r.ok){const e=Error('Discord HTTP '+r.status);e.status=r.status;throw e;}
      return r.json();
    }
    throw Error('Discord rate limit');
  };
}
const slim=m=>({id:m.id,at:m.timestamp,edited:m.edited_timestamp||undefined,by:m.author?.global_name||m.author?.username,user:m.author?.username,uid:m.author?.id,bot:m.author?.bot||undefined,
  text:m.content||'',reply:m.message_reference?.message_id,pinned:m.pinned||undefined,
  files:(m.attachments||[]).map(a=>({name:a.filename,type:a.content_type,alt:a.description,url:a.url})),
  embeds:(m.embeds||[]).map(e=>[e.title,e.description,e.url].filter(Boolean).join(' | ')).filter(Boolean),
  stickers:(m.sticker_items||[]).map(s=>s.name),reactions:(m.reactions||[]).map(x=>x.emoji?.name+' x'+x.count),
  poll:m.poll?[m.poll.question?.text,...(m.poll.answers||[]).map(a=>a.poll_media?.text)].join(' | '):undefined,
  forwarded:(m.message_snapshots||[]).map(s=>s.message?.content).filter(Boolean),type:m.type});
async function maybe(p,fallback){try{return await p;}catch(e){return e.status===403||e.status===404?fallback:Promise.reject(e);}}
async function server(get,guild){
  const [info,channels,active,members]=[await get('/guilds/'+guild),await get('/guilds/'+guild+'/channels'),
    await maybe(get('/guilds/'+guild+'/threads/active'),{threads:[]}),await maybe(get('/guilds/'+guild+'/members?limit=1000'),null)];
  const list=channels.map(c=>({id:c.id,name:c.name,type:c.type,parent:c.parent_id,topic:c.topic||undefined,last:c.last_message_id}));
  const threads=active.threads.map(t=>({id:t.id,name:t.name,type:t.type,parent:t.parent_id}));
  for(const c of channels.filter(c=>[0,5,15,16].includes(c.type)))for(const kind of ['public','private']){
    const old=await maybe(get('/channels/'+c.id+'/threads/archived/'+kind+'?limit=100'),{threads:[]});
    for(const t of old.threads)if(!threads.some(x=>x.id===t.id))threads.push({id:t.id,name:t.name,type:t.type,parent:t.parent_id,archived:true,moreArchived:old.has_more||undefined});
  }
  return {id:info.id,name:info.name,description:info.description,channels:list,threads,
    roles:(info.roles||[]).map(r=>({id:r.id,name:r.name,permissions:r.permissions,managed:r.managed})),
    emojis:(info.emojis||[]).map(e=>e.name),stickers:(info.stickers||[]).map(s=>[s.name,s.description].filter(Boolean).join(': ')),
    members:members&&members.map(m=>({id:m.user.id,user:m.user.username,name:m.user.global_name,nick:m.nick,bot:m.user.bot||undefined,roles:m.roles}))};
}
// What the bot itself did in a server: when it joined and its own posts. Reads
// nobody else's messages.
async function usage(get,guild){
  const me=await get('/users/@me'),info=await get('/guilds/'+guild+'?with_counts=true'),member=await get('/guilds/'+guild+'/members/'+me.id);
  let posts;try{
    const found=await get('/guilds/'+guild+'/messages/search?limit=25&author_id='+me.id);
    posts={total:found.total_results,latest:(found.messages||[]).flat().filter(m=>m.author?.id===me.id).map(slim),indexing:found.code||undefined};
  }catch(e){posts={error:e.message};}
  return {name:info.name,members:info.approximate_member_count,ownerId:info.owner_id,locale:info.preferred_locale,joined:member.joined_at,posts};
}
async function history(get,channel,before,pages){
  const out=[];let cursor=before;
  for(let i=0;i<pages;i++){
    const batch=await get('/channels/'+channel+'/messages?limit=100'+(cursor?'&before='+cursor:''));
    out.push(...batch.map(slim));
    if(batch.length<100)return {messages:out,next:null};
    cursor=batch.at(-1).id;
  }
  return {messages:out,next:cursor};
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  const q=req.query||{},env=process.env;
  if(req.method!=='GET'||!allowed(String(q.token||''),env))return res.status(404).json({ok:false});
  try{
    const get=client(env.DISCORD_BOT_TOKEN),guilds=await get('/users/@me/guilds');
    if(q.view==='servers')return res.status(200).json({ok:true,servers:guilds.map(g=>({id:g.id,name:g.name,permissions:g.permissions,main:g.id===env.DISCORD_GUILD_ID}))});
    if(q.view==='server'&&guilds.some(g=>g.id===q.id))return res.status(200).json({ok:true,server:await server(get,q.id)});
    if(q.view==='usage'&&guilds.some(g=>g.id===q.id))return res.status(200).json({ok:true,usage:await usage(get,q.id)});
    if(q.view==='messages'&&ID.test(q.channel||'')&&(!q.before||ID.test(q.before))){
      const c=await get('/channels/'+q.channel);
      if(!guilds.some(g=>g.id===c.guild_id)||!TEXTUAL.has(c.type))return res.status(400).json({ok:false});
      return res.status(200).json({ok:true,channel:{id:c.id,name:c.name,guild:c.guild_id},...await history(get,q.channel,q.before,Math.min(10,Math.max(1,Number(q.pages)||10)))});
    }
    return res.status(400).json({ok:false});
  }catch(e){return res.status(502).json({ok:false,reason:String(e.message).slice(0,120)});}
};
Object.assign(module.exports,{allowed,client,history});
