'use strict';
// Machine-read each verified original result screenshot into private rows
// (leader 2026-11-30). ADVISORY ONLY: output lands in the private
// source_parses table; it is never an accepted result, never approves
// anything, and never writes the public ledger. The bytes read are re-hashed
// and must equal the stored original proof, or nothing is saved.
const crypto=require('node:crypto');
const config=require('../discord-ingest-config.json');
const {retrieveOriginal}=require('../scripts/fetch-original-discord-image.cjs');
const {visionImages}=require('./result-vision-tiles.cjs');
const {parsePrintedScore,parsePrintedReward}=require('./printed-result-score.cjs');
const SQL='avengers_results_private';
const GATEWAY='https://ai-gateway.vercel.sh/v1/chat/completions';
const DEFAULT_MODEL='anthropic/claude-sonnet-5.5';
const MAX_ATTEMPTS=3;
const KINDS=['space','piggy','flash','kraken','unknown'];
const CLASSES=['final-claim','preliminary','progress','not-results'];
const EVIDENCE=['claim-button','preliminary-banner','time-left','none'];

const PROMPT=[
 'You read result screenshots from the mobile game Mob Control for the AVENGERS clan.',
 'Return ONLY one JSON object, no prose, with exactly these keys:',
 '{"classification":"final-claim"|"preliminary"|"progress"|"not-results",',
 ' "eventKind":"space"|"piggy"|"flash"|"kraken"|"unknown",',
 ' "finalEvidence":"claim-button"|"preliminary-banner"|"time-left"|"none",',
 ' "headerText":string|null, "starPotText":string|null, "cropped":boolean, "notes":string,',
 ' "rows":[{"rank":integer|null,"name":string,"clanTag":string|null,"scoreText":string,',
 '   "starsText":string|null,"sparksText":string|null,"sharePct":number|null}]}',
 'Rules:',
 '- final-claim = a finished event results/claim screen, usually with a big green CLAIM button (any language, e.g. ЗАБРАТЬ). Anything showing time left, live/current standings or "in progress" is progress; "Preliminary Results ... still ongoing" is preliminary, however complete the table looks.',
 '- finalEvidence: what proves it. claim-button when that button is visible, preliminary-banner or time-left when those are visible, else none.',
 '- eventKind: the title decides. "PIGGY FLASH" (any language) is flash; "PIGGY RACE" is piggy; "SPACE RACE" is space.',
 '- One row per visible player row, top to bottom. Copy the player name EXACTLY as shown, including prefixes, dots, dashes, slashes and odd characters. Never correct or complete a name.',
 '- The GAME shortens long names with dots, e.g. "AV-FrankAbagn..." or "AV-SMiLiNgBaN...". Those rows count: copy the shortened name including the dots. Only skip a row when the screen edge cuts the name off, and then say so in notes.',
 '- Read I, l, 1 and | carefully; copy what is drawn.',
 '- clanTag: the clan name printed under the player name (AVENGERS, AV-2, or any other). null when there is none.',
 '- scoreText is the score exactly as printed. Space: the lightyears under the galaxy/planet icon, e.g. "152.3B", "780M". Piggy/Flash: the small line count directly BELOW the rank, e.g. "2,602" or "911"; never the rank, player tier or trophy number.',
 '- The Reward column stacks up to three values. STAR icon = starsText. Gold COIN pile = coins: ignore it completely, never report it. Light-blue four-pointed SPARK icon at the bottom = sparksText.',
 '- Copy starsText and sparksText exactly as printed, INCLUDING rounded ones such as "2.98M". Sparks are nearly always a full number such as "297,962": when the blue spark icon is on the row, always report it, even when the Stars beside it are rounded. Use null only when that icon is absent or cut off.',
 '- sharePct: the share percent as a number (12.5 for 12.5%); null if absent.',
 '- cropped = true if any row is cut off at the top or bottom edge. Do not output values from a row you can only partly read; use null for the unreadable ones.',
 '- starPotText is the top prize beside the STAR icon in the event header (e.g. 2.50M or 338,37K); not the coin pot, a player reward or account balance. Preserve the displayed rounding and decimal separator; null if not visible.',
 '- Multiple images are overlapping vertical tiles from ONE original screenshot, in top-to-bottom order. Use the first header and final claim footer across all tiles. Return each visible rank exactly once; never double-count overlap. If a tile contains a partially cropped row, read it in the adjacent tile when possible. Do not invent missing ranks or text.',
 '- Do not compute, total, or infer values that are not printed.'
].join('\n');

function num(v){return v===null||v===undefined?null:(typeof v==='number'&&Number.isFinite(v)&&v>=0?v:NaN);}
function validate(out){
 if(!out||typeof out!=='object')throw Error('vision-output-not-object');
 if(!CLASSES.includes(out.classification))throw Error('vision-output-bad-classification');
 if(!KINDS.includes(out.eventKind))throw Error('vision-output-bad-kind');
 if(!Array.isArray(out.rows)||out.rows.length>120)throw Error('vision-output-bad-rows');
 const seenRanks=new Map();let scoreMismatches=0,duplicates=0;
 const rows=out.rows.map(r=>{
  if(!r||typeof r.name!=='string'||!r.name.trim()||r.name.length>64)throw Error('vision-output-bad-name');
  const row={rank:Number.isInteger(r.rank)&&r.rank>=1&&r.rank<=1000?r.rank:null,
   name:r.name.trim(),clanTag:typeof r.clanTag==='string'?r.clanTag.slice(0,64):null,
   scoreText:String(r.scoreText??'').slice(0,32),score:num(r.score),stars:num(r.stars),
   sparks:num(r.sparks),sharePct:num(r.sharePct)};
  // Printed text decides whether a reward is exact or rounded; the model
  // only transcribes. A rounded value (2.98M) is kept apart and never exact.
  for(const k of ['stars','sparks']){
   const text=r[k+'Text'];
   if(typeof text!=='string')continue;
   const reward=parsePrintedReward(text);
   row[k+'Text']=text.trim().slice(0,32);
   row[k]=reward.exact;
   if(reward.rounded!==null)row[k+'Rounded']=reward.rounded;
  }
  for(const k of ['score','stars','sparks','sharePct'])if(Number.isNaN(row[k]))throw Error('vision-output-bad-number');
  if(['space','piggy','flash'].includes(out.eventKind)){
   const printed=parsePrintedScore(row.scoreText,out.eventKind);
   if(row.score===null&&!Object.hasOwn(r,'score'))row.score=printed;
   if(printed!==row.score){row.modelScore=row.score;row.scoreModelMismatch=true;scoreMismatches++;}
   row.score=printed;
  }
  if(row.rank!==null){
   const prior=seenRanks.get(row.rank);
   if(prior){if(JSON.stringify(prior)!==JSON.stringify(row))throw Error('vision-overlap-conflict');duplicates++;return null;}
   seenRanks.set(row.rank,row);
  }
  return row;
 }).filter(Boolean);
 const starPotText=typeof out.starPotText==='string'?out.starPotText.trim().slice(0,32):null;
 const potStars=parsePrintedScore(starPotText,'space');
 const notes=[String(out.notes||''),scoreMismatches?scoreMismatches+' printed-score/model discrepancies; review original.':'',duplicates?duplicates+' identical overlap rows deduplicated.':''].filter(Boolean).join(' ');
 return {classification:out.classification,eventKind:out.eventKind,
  ...(EVIDENCE.includes(out.finalEvidence)?{finalEvidence:out.finalEvidence}:{}),
  headerText:typeof out.headerText==='string'?out.headerText.slice(0,200):null,
  starPotText,potStars:potStars>0?potStars:null,potStarsBasis:potStars>0?'displayed-rounded-header':null,
  cropped:out.cropped===true,notes:notes.slice(0,500),rows};
}
function extractJson(text){
 const s=String(text||''),a=s.indexOf('{'),b=s.lastIndexOf('}');
 if(a<0||b<=a)throw Error('vision-output-no-json');
 return JSON.parse(s.slice(a,b+1));
}
async function readImage({bytes,contentType,key,model,fetchImpl=fetch,timeoutMs=40000}){
 const images=visionImages(bytes,contentType);
 const content=[{type:'text',text:images.length>1?'One stitched original, supplied as '+images.length+' overlapping tiles. Read each rank once. JSON only.':'Read this screenshot. JSON only.'}];
 for(const [i,img] of images.entries()){
  if(images.length>1)content.push({type:'text',text:'Tile '+(i+1)+' of '+images.length+' (top-to-bottom).'});
  content.push({type:'image_url',image_url:{url:'data:'+img.contentType+';base64,'+img.bytes.toString('base64')}});
 }
 const r=await fetchImpl(GATEWAY,{method:'POST',signal:AbortSignal.timeout(timeoutMs),
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({model,max_tokens:images.length>1?12000:6000,temperature:0,messages:[
   {role:'system',content:PROMPT},{role:'user',content}]})});
 if(!r.ok)throw Error('vision-gateway-http-'+r.status);
 const j=await r.json();
 return validate(extractJson(j?.choices?.[0]?.message?.content));
}
function code(err){
 const m=String(err?.message||'');
 const known=/^(vision-[a-z0-9-]+|discord-message-http-\d+|sha-mismatch|attachment-missing)$/.exec(m);
 if(known)return known[1];
 if(/timeout|aborted/i.test(m))return 'timeout';
 if(/JSON/i.test(m))return 'vision-output-invalid-json';
 return 'parse-failed';
}
// Parse up to `max` verified-but-unparsed originals within `budgetMs`.
// Kraken is manual-only and never parsed here.
async function parsePending({query,token,env=process.env,oidc,fetchImpl=fetch,
 download=retrieveOriginal,max=2,budgetMs=30000,now=Date.now}){
 const key=env.AI_GATEWAY_API_KEY||oidc||env.VERCEL_OIDC_TOKEN;
 if(!key)return {status:'vision-not-configured',parsed:0};
 const model=env.AVENGERS_VISION_MODEL||DEFAULT_MODEL;
 const start=now();
 const pending=await query('SELECT a.channel_key,a.message_id,a.attachment_id,a.image_sha256,a.content_type FROM '+SQL+'.source_attachments a LEFT JOIN '+SQL+'.source_parses p ON p.channel_key=a.channel_key AND p.attachment_id=a.attachment_id WHERE a.status=\'verified_bytes\' AND a.channel_key<>\'kraken\' AND a.verified_at>now()-interval \'14 days\' AND (p.attachment_id IS NULL OR (p.status=\'failed\' AND p.attempts<$1)) ORDER BY a.verified_at ASC LIMIT $2',[MAX_ATTEMPTS,max]);
 const done=[];
 for(const a of pending){
  if(now()-start>budgetMs)break;
  let result=null,error=null;
  try{
   const channel=config.channels[a.channel_key];
   if(!channel)throw Error('attachment-missing');
   const r=await fetchImpl('https://discord.com/api/v10/channels/'+channel.id+'/messages/'+a.message_id,
    {headers:{Authorization:'Bot '+token},signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw Error('discord-message-http-'+r.status);
   const msg=await r.json();
   const att=(msg.attachments||[]).find(x=>String(x.id)===a.attachment_id);
   if(!att)throw Error('attachment-missing');
   const proof=await download({url:att.url,channelId:channel.id,attachmentId:a.attachment_id,
    expectedContentType:a.content_type,fetchImpl,returnBytes:true});
   const sha=crypto.createHash('sha256').update(proof.bytes).digest('hex');
   if(sha!==a.image_sha256||proof.imageSha256!==a.image_sha256)throw Error('sha-mismatch');
   result=await readImage({bytes:proof.bytes,contentType:a.content_type,key,model,fetchImpl});
  }catch(e){error=code(e);}
  await query('INSERT INTO '+SQL+'.source_parses(channel_key,attachment_id,image_sha256,model,status,parsed,error_code) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT(channel_key,attachment_id) DO UPDATE SET model=EXCLUDED.model,status=EXCLUDED.status,parsed=EXCLUDED.parsed,error_code=EXCLUDED.error_code,attempts='+SQL+'.source_parses.attempts+1,parsed_at=now() WHERE '+SQL+'.source_parses.status<>\'parsed\'',
   [a.channel_key,a.attachment_id,a.image_sha256,model,result?'parsed':'failed',result?JSON.stringify(result):null,error]);
  done.push({channel:a.channel_key,status:result?'parsed':'failed',...(error?{errorCode:error}:{}),rows:result?.rows.length??0});
 }
 return {status:'ok',model,attempted:done.length,parsed:done.filter(d=>d.status==='parsed').length,results:done};
}
module.exports={parsePending,readImage,validate,extractJson,PROMPT};
