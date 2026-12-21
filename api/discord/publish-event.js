'use strict';
/**
 * Standing AVENGERS event-summary publisher (leader activated automatic posting 2026-10-26;
 * extended to the weekly recap by leader decision 2026-11-09, see docs/DECISION_LOG.md).
 *
 * Posts ONE event poster + write-up that is already committed in data/discord-posts.json
 * (staged by scripts/stage-discord-post.py) to the configured #Performance Statistics channel.
 * Callers choose only WHICH committed post; content, image and destination come from the
 * deployed repo and env. Guarded by:
 *  - AVENGERS_AUTO_PUBLISH_ENABLED=true (production only) and a clan allowlist (AVENGERS by default);
 *  - a single-use token whose SHA-256 is in AVENGERS_AUTO_PUBLISH_ONCE_SHA256, bound to one post key
 *    or a few (AVENGERS_AUTO_PUBLISH_POST, comma-separated) and an expiry (AVENGERS_AUTO_PUBLISH_EXPIRES_UTC);
 *  - the exact SHA-pinned PNG, approved source event(s), and the Neon send-once ledger;
 *  - authenticated readback of text and PNG bytes. Never retries an uncertain send.
 *
 * The `weekly` kind posts a recap derived from SIX already-approved events (one Space, four
 * Flash PFs as one Flash Set, one Big Pig) rather than a single event; see sourceDigest() and
 * post.weekRefs below. It carries its own authorization tag, separate from the 2026-10-26
 * single-event activation, so the two can be told apart in the audit trail and killed
 * independently.
 */
const crypto=require('node:crypto');
const posts=require('../../data/discord-posts.json');
const approved=require('../../data/approved-event-updates.json');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const AUTH_SINGLE_EVENT='leader-standing-auto-discord-2026-10-26';
const AUTH_WEEKLY='leader-standing-auto-discord-weekly-2026-11-09';
// Kraken is explicitly NOT part of the 2026-10-26 standing single-event activation (AGENTS.md:
// "Kraken is not included") -- it gets its own one-time, date-stamped tag per leader-directed
// send, so it can never silently inherit standing/automatic authorization in the audit trail.
// A future Kraken month needs its own explicit leader direction and its own tag, not reuse of this one.
// Bumped 2026-11-18: the leader's "resend them both" (corrected AVENGERS/AV-2 kraken|nov figures,
// after the Nov 17 sends went out with excluded zero-score rows, missed cross-clan PBs and a missed
// AV-2 row) is its own fresh explicit direction, not a continuation of the Nov 17 one -- same
// never-silently-inherited principle the comment above already states.
// Bumped again 2026-12-20: a new month (December) needs its own fresh tag per
// docs/KRAKEN_DISCORD_POSTING.md step 5, covering the new COMBINED AVENGERS+AV-2 post (leader:
// "Send it along with all three pictures").
const AUTH_KRAKEN_ONETIME='leader-directed-onetime-kraken-2026-12-20';
// Weekly Player Power Ratings poster, sent with the Sunday weekly recap (leader 2026-11-19).
const AUTH_RATINGS='leader-standing-auto-discord-ratings-2026-11-19';
const authFor=kind=>kind==='weekly'?AUTH_WEEKLY:kind==='ratings'?AUTH_RATINGS:kind==='kraken'?AUTH_KRAKEN_ONETIME:AUTH_SINGLE_EVENT;
const CHANNEL='1470175579058999386';
const KINDS=new Set(['space','piggy','flash','weekly','kraken','ratings']);

function answer(res,code,data){
 res.statusCode=code;
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control','no-store, max-age=0');
 res.end(JSON.stringify(data));
}
function tokenOkay(given,env){
 const expected=env.AVENGERS_AUTO_PUBLISH_ONCE_SHA256;
 if(!/^[a-f0-9]{64}$/.test(given||'')||!/^[a-f0-9]{64}$/.test(expected||''))return false;
 return crypto.timingSafeEqual(Buffer.from(sha(given),'hex'),Buffer.from(expected,'hex'));
}
function postKeys(env){
 // Keys this run's token may publish (comma-separated); the Neon ledger keeps each to one send.
 return String(env.AVENGERS_AUTO_PUBLISH_POST||'').split(',').map(k=>k.trim()).filter(Boolean);
}
function allowedClans(env){
 return new Set(String(env.AVENGERS_AUTO_PUBLISH_CLANS||'AVENGERS').split(',').map(s=>s.trim()).filter(Boolean));
}
function filesOf(post){
 // Normal shape is one PNG (post.file/sha256/size), unchanged since the first send. A COMBINED
 // post (leader-requested 2026-12-20: one write-up, multiple posters in one message) instead
 // carries post.files, an ordered array of {file,sha256,size,description?} -- every entry gets the
 // exact same filename/hash/size pin as the single-file shape, just per-attachment. Never both.
 if(post.files!==undefined){
  if(!Array.isArray(post.files)||post.files.length<1)throw Error('Bad files list');
  return post.files.map(f=>{
   if(!f||typeof f!=='object')throw Error('Bad file entry');
   if(!/^[A-Za-z0-9_.-]+\.png$/.test(f.file||''))throw Error('Bad file');
   if(!/^[a-f0-9]{64}$/.test(f.sha256||'')||!(f.size>0))throw Error('Bad image pin');
   return f;
  });
 }
 if(!/^[A-Za-z0-9_.-]+\.png$/.test(post.file||''))throw Error('Bad file');
 if(!/^[a-f0-9]{64}$/.test(post.sha256||'')||!(post.size>0))throw Error('Bad image pin');
 return [{file:post.file,sha256:post.sha256,size:post.size,description:post.description}];
}
function validPost(key,post){
 if(!post||typeof post!=='object')throw Error('Unknown post');
 if(key!==`${post.kind}|${post.eventId}|${post.clan}`)throw Error('Post key mismatch');
 if(!KINDS.has(post.kind))throw Error('Unsupported kind');
 filesOf(post);
 if(typeof post.body!=='string'||!post.body.trim()||post.body.length>2000)throw Error('Bad body');
 if(post.approved!==true)throw Error('Post not approved');
 if(post.kind==='weekly'){
  const w=post.weekRefs;
  if(!w||typeof w!=='object')throw Error('Weekly post missing weekRefs');
  if(!/^space\|\d{4}-\d{2}-\d{2}$/.test(w.space||''))throw Error('Bad weekRefs.space');
  if(!/^piggy\|\d{4}-\d{2}-\d{2}$/.test(w.piggy||''))throw Error('Bad weekRefs.piggy');
  if(!/^\d{4}-\d{2}-\d{2}-[A-Za-z]$/.test(w.flashSetId||''))throw Error('Bad weekRefs.flashSetId');
 }
 if(post.kind==='ratings'){
  // Ratings come from the whole projection, not one event: bind to the committed weekly
  // snapshot (data/ratings-history/ratings-<date>.json) recorded when the post was staged.
  const r=post.ratingsRef;
  if(!/^ratings\|\d{4}-\d{2}-\d{2}$/.test(post.eventId))throw Error('Bad ratings eventId');
  if(!r||r.snapshot!=='data/ratings-history/ratings-'+post.eventId.slice(8)+'.json'||!/^[a-f0-9]{64}$/.test(r.snapshotSha256||''))
   throw Error('Ratings post missing snapshot ref');
 }
 return post;
}
function mentions(body){
 // Leader rule 2026-10-26: write-ups start with @everyone, and only that ping is allowed.
 return {parse:body.startsWith('@everyone')?['everyone']:[]};
}
function rowInClan(row,clan){
 // COMBINED is a virtual clan (leader-requested 2026-12-20, Kraken only so far): it means "either
 // real clan", mirroring scripts/render-kraken-poster.py's in_clan() helper. Every other clan value
 // keeps the original exact-match check.
 return clan==='COMBINED'?(row.clan==='AVENGERS'||row.clan==='AV-2'):row.clan===clan;
}
function matchApprovedUpdates(kind,ref,clan){
 // ref is an eventId for space/piggy, or a Flash Set id for flash (covers all its PFs).
 const ups=approved.updates.filter(u=>u.approved===true&&u.event&&u.event.kind===kind&&(
   kind==='flash'?(u.event.metadata||{}).setId===ref:u.event.id===ref));
 if(!ups.length)throw Error('Approved source event missing: '+kind+'|'+ref);
 const rows=ups.flatMap(u=>u.event.rows||[]).filter(r=>rowInClan(r,clan));
 if(!rows.length)throw Error('No approved rows for clan: '+kind+'|'+ref);
 return ups;
}
function sourceDigest(post){
 if(post.kind==='ratings')return sha(JSON.stringify(['ratings',post.ratingsRef.snapshot,post.ratingsRef.snapshotSha256]));
 if(post.kind==='weekly'){
  const w=post.weekRefs;
  const parts=[
   ...matchApprovedUpdates('space',w.space,post.clan),
   ...matchApprovedUpdates('flash',w.flashSetId,post.clan),
   ...matchApprovedUpdates('piggy',w.piggy,post.clan),
  ];
  return sha(JSON.stringify(parts.map(u=>[u.event.id,u.expectedRevision,u.event.rows.length])));
 }
 // A corrected resend (see docs/KRAKEN_DISCORD_POSTING.md's --suffix note) deliberately uses a
 // distinct post.eventId -- e.g. "kraken|nov-corrected" -- so its Neon publication_slots row and
 // asset filename never collide with the original send's already-reserved ones. The approved-source
 // ledger (data/approved-event-updates.json) is keyed by the real underlying site event id, not by
 // that dedup-only label, so strip a trailing correction suffix for this lookup ONLY; post.eventId
 // itself (Neon key, asset naming, audit trail) is never touched. Added 2026-11-18 alongside the
 // leader-approved kraken|nov-corrected resend rather than mirroring the real event under a second
 // id in the live ledger, which would have duplicated it on the public site.
 const ref=(post.kind==='flash'?post.eventId.replace(/^flash\|/,''):post.eventId).replace(/-(?:[Cc]orrected|v\d+)$/,'');
 const ups=matchApprovedUpdates(post.kind,ref,post.clan);
 return sha(JSON.stringify(ups.map(u=>[u.event.id,u.expectedRevision,u.event.rows.length])));
}
async function discord(token,url,method='GET',body){
 const r=await fetch(url,{method,headers:{Authorization:'Bot '+token,'User-Agent':'AVENGERS-Stat-Center-Event-Publisher/1.0'},body,signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Discord HTTP '+r.status);
 return r.json();
}
async function exactImage(post){
 // Returns one entry per attachment (filesOf() normalizes both the legacy single-file shape and
 // the new COMBINED multi-file shape to the same list form), each independently SHA/size/magic-
 // byte pinned -- same guarantee as before, just per-file instead of assumed singular.
 const out=[];
 for(const f of filesOf(post)){
  const response=await fetch('https://avengers-stat-center.vercel.app/assets/reports/'+f.file,{signal:AbortSignal.timeout(16000)});
  if(!response.ok)throw Error('Approved report asset unavailable '+response.status+' ('+f.file+')');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length!==f.size||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||sha(bytes)!==f.sha256)
   throw Error('Approved PNG mismatch ('+f.file+')');
  out.push({...f,bytes});
 }
 return out;
}
async function preflight(sql,token,channel,env,post){
 const {READ_ONLY_SQL,evaluate}=require('../../scripts/private-dispatch-readiness.cjs');
 const checks=await sql.query(READ_ONLY_SQL,[]);
 if(checks.length!==1||!evaluate(checks[0]).ready)throw Error('Runtime safety controls invalid');
 const c=await discord(token,'https://discord.com/api/v10/channels/'+channel);
 if(String(c.id)!==channel||String(c.guild_id)!==env.DISCORD_GUILD_ID)throw Error('Discord destination mismatch');
 const prior=await sql.query('SELECT id FROM avengers_dispatch_private.publication_slots WHERE kind=$1 AND event_id=$2 AND event_time_clan=$3',[post.kind,post.eventId,post.clan]);
 return {duplicateReserved:prior.length>0};
}
async function reserve(sql,channel,post,projection,files){
 // files[0] is the "cover" attachment -- its sha256 is what the Neon receipt/edition columns
 // (built for a single image_sha256 column) bind to. The edition hash below still commits every
 // attachment's sha (imageSha is now the full ordered list), so a COMBINED post's integrity isn't
 // weakened by only one column being populated -- any attachment swap changes `edition`/`plan`.
 const edition=JSON.stringify({kind:post.kind,eventId:post.eventId,clan:post.clan,channel,projection,imageSha:files.map(f=>f.sha256),template:post.template});
 const plan=sha(edition+'|'+post.body);
 const inserted=await sql.query('INSERT INTO avengers_dispatch_private.publication_slots(kind,event_id,event_time_clan) VALUES ($1,$2,$3) ON CONFLICT (kind,event_id,event_time_clan) DO NOTHING RETURNING id',[post.kind,post.eventId,post.clan]);
 if(inserted.length!==1)return null;
 const slotId=inserted[0].id;
 const intent=await sql.query("INSERT INTO avengers_dispatch_private.send_intents(slot_id,intent_kind,plan_sha256,projection_sha256,image_sha256,template_version,edition,destination_channel_id,approved_by,approved_at) VALUES($1,'first',$2,$3,$4,$5,$6,$7,$8,now()) RETURNING id",
  [slotId,plan,projection,files[0].sha256,post.template,edition,channel,authFor(post.kind)]);
 if(intent.length!==1)throw Error('Intent reservation failed');
 await sql.query("INSERT INTO avengers_dispatch_private.audit_events(slot_id,action,actor,details) VALUES($1,'manual_authorization_recorded',$2,$3::jsonb)",
  [slotId,authFor(post.kind),JSON.stringify({kind:post.kind,clan:post.clan,channel,sha:files.map(f=>f.sha256)})]);
 return {slotId,intentId:intent[0].id,projection,coverSha256:files[0].sha256};
}
async function send(token,channel,post,files){
 const form=new FormData();
 form.append('payload_json',JSON.stringify({content:post.body,allowed_mentions:mentions(post.body),
  attachments:files.map((f,i)=>({id:i,filename:f.file,description:f.description||f.file}))}));
 files.forEach((f,i)=>form.append('files['+i+']',new Blob([f.bytes],{type:'image/png'}),f.file));
 const m=await discord(token,'https://discord.com/api/v10/channels/'+channel+'/messages','POST',form);
 if(String(m.channel_id)!==channel||!/^\d{17,22}$/.test(String(m.id)))throw Error('Discord delivery not verifiable');
 const receipt=await discord(token,'https://discord.com/api/v10/channels/'+channel+'/messages/'+m.id);
 if(receipt.content!==post.body||String(receipt.id)!==String(m.id))throw Error('Discord readback content mismatch');
 let totalBytes=0;
 for(const f of files){
  const att=(receipt.attachments||[]).find(a=>a.filename===f.file&&a.content_type?.startsWith('image/png'));
  if(!att||!String(att.url).startsWith('https://'))throw Error('Discord PNG missing ('+f.file+')');
  const check=await fetch(att.url,{signal:AbortSignal.timeout(16000)});
  if(!check.ok)throw Error('Discord PNG download unavailable ('+f.file+')');
  const seen=Buffer.from(await check.arrayBuffer());
  if(seen.length!==f.size||sha(seen)!==f.sha256)throw Error('Discord PNG SHA mismatch ('+f.file+')');
  totalBytes+=seen.length;
 }
 return {messageId:String(m.id),bytes:totalBytes};
}
async function persist(sql,channel,post,intent,proof){
 await sql.query("INSERT INTO avengers_dispatch_private.message_receipts(slot_id,intent_id,discord_channel_id,discord_message_id,projection_sha256,image_sha256,template_version,proof_method,verified_by,verified_at) VALUES($1,$2,$3,$4,$5,$6,$7,'authenticated_discord_png_sha256','avengers-bot-readback',now())",
  [intent.slotId,intent.intentId,channel,proof.messageId,intent.projection,intent.coverSha256,post.template]);
 await sql.query("UPDATE avengers_dispatch_private.send_intents SET intent_status='receipt_recorded',resolved_at=now() WHERE id=$1",[intent.intentId]);
 await sql.query("UPDATE avengers_dispatch_private.publication_slots SET status='active',row_version=row_version+1,updated_at=now() WHERE id=$1",[intent.slotId]);
 await sql.query("INSERT INTO avengers_dispatch_private.audit_events(slot_id,action,actor,details) VALUES($1,'api_receipt_recorded','avengers-bot-readback',$2::jsonb)",
  [intent.slotId,JSON.stringify({channel,messageId:proof.messageId,imageSha256:intent.coverSha256})]);
}

async function handler(req,res){
 if(req.method!=='GET')return answer(res,405,{ok:false});
 const env=process.env;
 const url=new URL(req.url,'https://avengers-stat-center.vercel.app');
 if(env.VERCEL_ENV!=='production'||env.AVENGERS_AUTO_PUBLISH_ENABLED!=='true')return answer(res,404,{ok:false});
 const action=url.searchParams.get('action'),key=url.searchParams.get('post')||'';
 if(!['preflight','send','diagRecent'].includes(action)||!tokenOkay(url.searchParams.get('token'),env)||!postKeys(env).includes(key))
  return answer(res,404,{ok:false});
 const expiry=Date.parse(env.AVENGERS_AUTO_PUBLISH_EXPIRES_UTC||'');
 if(!Number.isFinite(expiry)||Date.now()>expiry)return answer(res,410,{ok:false,reason:'expired'});
 try{
  const post=validPost(key,(posts.posts||{})[key]);
  if(!allowedClans(env).has(post.clan))throw Error('Clan not enabled for automatic posting');
  const {resolveSummaryDestination}=require('../../server/discord-summary-destination.cjs');
  const channel=resolveSummaryDestination({kind:post.kind,clan:post.clan},env).channelId;
  // TEMPORARY, read-only (2026-11-23): two consecutive action=send attempts for this post both
  // returned 502 and reconcile-send confirmed found:false for both -- diagnose WHERE send()'s
  // own post+readback is diverging from a successful send, without ever posting again. Never
  // sends/edits/deletes; reveals message structure (lengths, booleans), never message bytes.
  // Removed in a same-day follow-up once root-caused.
  if(action==='diagRecent'){
   const bot=env.DISCORD_BOT_TOKEN;
   if(typeof bot!=='string'||bot.length<30)return answer(res,200,{diag:true,botTokenAvailable:false});
   const me=await discord(bot,'https://discord.com/api/v10/users/@me');
   const messages=await discord(bot,'https://discord.com/api/v10/channels/'+channel+'/messages?limit=20');
   const rows=messages.map(m=>{
    const isMe=String(m.author?.id)===String(me.id);
    const content=typeof m.content==='string'?m.content:'';
    const contentMatches=content===post.body;
    let commonPrefix=0;while(commonPrefix<content.length&&commonPrefix<post.body.length&&content[commonPrefix]===post.body[commonPrefix])commonPrefix++;
    const att=(m.attachments||[]).find(a=>a.filename===post.file);
    return {id:String(m.id),timestamp:m.timestamp,isMe,contentLen:content.length,expectedLen:post.body.length,contentMatches,commonPrefixLen:commonPrefix,
     attachmentCount:(m.attachments||[]).length,hasExpectedFilename:!!att,attachmentContentType:att?.content_type||null,attachmentSize:att?.size??null};
   });
   return answer(res,200,{diag:true,botUserId:String(me.id),channel,messageCount:messages.length,rows});
  }
  if(channel!==CHANNEL)throw Error('Unexpected Discord channel');
  const bot=env.DISCORD_BOT_TOKEN;
  if(typeof bot!=='string'||bot.length<30)throw Error('Discord bot token unavailable');
  const {neon}=require('@neondatabase/serverless');
  const sql=neon(env.AVENGERS_DISPATCH_DATABASE_URL,{fullResults:false});
  const checks=await preflight(sql,bot,channel,env,post);
  const projection=sourceDigest(post);
  const files=await exactImage(post);
  if(action==='preflight')return answer(res,200,{ok:true,mode:'read-only',post:key,channelId:channel,
   fileCount:files.length,imageBytes:files.reduce((n,f)=>n+f.bytes.length,0),imageSha256:files.map(f=>sha(f.bytes)),bodyChars:post.body.length,...checks});
  if(checks.duplicateReserved)return answer(res,409,{ok:false,reason:'already-reserved; no duplicate send'});
  const intent=await reserve(sql,channel,post,projection,files);
  if(!intent)return answer(res,409,{ok:false,reason:'already-reserved; no duplicate send'});
  try{
   const proof=await send(bot,channel,post,files);
   await persist(sql,channel,post,intent,proof);
   return answer(res,200,{ok:true,post:key,channelId:channel,messageId:proof.messageId,imageSha256:intent.coverSha256,imageBytes:proof.bytes,fileCount:files.length});
  }catch{
   try{await sql.query("UPDATE avengers_dispatch_private.publication_slots SET status='manual_reconciliation_required',updated_at=now() WHERE id=$1",[intent.slotId]);}catch{}
   return answer(res,502,{ok:false,reason:'possible-send; manual reconciliation required; never retry'});
  }
 }catch(e){return answer(res,503,{ok:false,reason:String(e?.message||'preflight blocked').slice(0,140)});}
}
module.exports=handler;
module.exports._test={tokenOkay,validPost,mentions,allowedClans,sourceDigest,postKeys,authFor,filesOf,rowInClan};
