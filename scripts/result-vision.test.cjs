'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {parsePending,validate,extractJson}=require('../server/result-vision.cjs');
const BYTES=Buffer.from('fake-image-bytes'),SHA=crypto.createHash('sha256').update(BYTES).digest('hex');
const GOOD={classification:'final-claim',eventKind:'piggy',headerText:'Big Pig',cropped:false,notes:'',
 rows:[{rank:1,name:'AV-WolfLegend',clanTag:'AVENGERS',scoreText:'2,602',score:2602,stars:90217,sparks:9022,sharePct:1.2}]};
function db(pending){
 const writes=[];
 return {writes,query:async(q,p)=>{if(/^SELECT/.test(q))return pending;writes.push(p);return [];}};
}
function http(content,{messageOk=true}={}){
 return async(url)=>{
  if(url.includes('/messages/'))return {ok:messageOk,status:messageOk?200:404,json:async()=>({attachments:[{id:'111',url:'https://cdn.discordapp.com/x'}]})};
  return {ok:true,status:200,json:async()=>({choices:[{message:{content}}]})};
 };
}
const row={channel_key:'piggy',message_id:'222',attachment_id:'111',image_sha256:SHA,content_type:'image/png'};
const download=async()=>({imageSha256:SHA,bytes:BYTES});
const env={AI_GATEWAY_API_KEY:'k'};
test('parses a verified original and stores advisory rows',async()=>{
 const d=db([row]);
 const r=await parsePending({query:d.query,token:'t',env,fetchImpl:http('Here: '+JSON.stringify(GOOD)),download});
 assert.equal(r.parsed,1);
 assert.equal(d.writes[0][4],'parsed');
 assert.equal(JSON.parse(d.writes[0][5]).rows[0].name,'AV-WolfLegend');
});
test('refuses to parse bytes that do not match the stored original proof',async()=>{
 const d=db([{...row,image_sha256:'b'.repeat(64)}]);
 const r=await parsePending({query:d.query,token:'t',env,fetchImpl:http(JSON.stringify(GOOD)),download});
 assert.equal(r.parsed,0);assert.equal(d.writes[0][4],'failed');assert.equal(d.writes[0][6],'sha-mismatch');
});
test('invalid model output is recorded as a failure, never as rows',async()=>{
 const d=db([row]);
 await parsePending({query:d.query,token:'t',env,fetchImpl:http('{"classification":"maybe","rows":[]}'),download});
 assert.equal(d.writes[0][4],'failed');assert.equal(d.writes[0][5],null);
});
test('does nothing without a gateway credential',async()=>{
 const d=db([row]);
 const r=await parsePending({query:d.query,token:'t',env:{},fetchImpl:http(''),download});
 assert.equal(r.status,'vision-not-configured');assert.equal(d.writes.length,0);
});
test('validate rejects negative numbers and blank names',()=>{
 assert.throws(()=>validate({...GOOD,rows:[{...GOOD.rows[0],stars:-1}]}));
 assert.throws(()=>validate({...GOOD,rows:[{...GOOD.rows[0],name:' '}]}));
 assert.deepEqual(extractJson('x {"a":1} y'),{a:1});
});

test('normalize printed units and separators without guessing',()=>{
 const {parsePrintedScore:p}=require('../server/printed-result-score.cjs');
 assert.equal(p('98,5B','space'),98500000000);
 assert.equal(p('824,3M','space'),824300000);
 assert.equal(p('2.50M','space'),2500000);
 assert.equal(p('338,37K','space'),338370);
 assert.equal(p('2,602','flash'),2602);
 assert.equal(p('2.602','piggy'),2602);
 assert.equal(p('0','space'),0);assert.equal(p('1','flash'),1);
 assert.equal(p('3.2','flash'),null);assert.equal(p('2B','piggy'),null);
 assert.equal(p('','space'),null);
});
test('preserves displayed pot and flags differing model score',()=>{
 const out=validate({...GOOD,eventKind:'space',starPotText:'2.50M',rows:[{...GOOD.rows[0],scoreText:'98,5B',score:98.5}]});
 assert.equal(out.rows[0].score,98500000000);
 assert.equal(out.rows[0].modelScore,98.5);
 assert.equal(out.rows[0].scoreModelMismatch,true);
 assert.equal(out.starPotText,'2.50M');assert.equal(out.potStars,2500000);
 assert.equal(out.potStarsBasis,'displayed-rounded-header');
});
test('identical overlaps deduplicate; conflicting rank reads stay unaccepted',()=>{
 assert.equal(validate({...GOOD,rows:[GOOD.rows[0],GOOD.rows[0]]}).rows.length,1);
 assert.throws(()=>validate({...GOOD,rows:[GOOD.rows[0],{...GOOD.rows[0],name:'Different'}]}),/vision-overlap-conflict/);
});
test('stitched PNG is read in overlapping full-width tiles with one gateway request',async()=>{
 const {PNG}=require('pngjs');
 const {visionImages}=require('../server/result-vision-tiles.cjs');
 const {readImage}=require('../server/result-vision.cjs');
 const original=new PNG({width:300,height:3000});
 for(let y=0;y<original.height;y++)for(let x=0;x<original.width;x++){
   const i=(y*original.width+x)*4;original.data[i]=y%256;original.data[i+3]=255;
 }
 const bytes=PNG.sync.write(original),parts=visionImages(bytes,'image/png');
 assert(parts.length>1&&parts.length<=12);
 assert.equal(parts[0].y,0);
 assert.equal(parts.at(-1).y+parts.at(-1).height,original.height);
 for(let i=0;i<parts.length;i++){
   const p=parts[i],img=PNG.sync.read(p.bytes);
   assert.equal(img.width,original.width);assert.equal(img.height,p.height);
   assert.equal(img.data[0],p.y%256);
   if(i>0)assert(parts[i-1].y+parts[i-1].height>p.y);
 }
 let calls=0;
 await readImage({bytes,contentType:'image/png',key:'test',model:'test',fetchImpl:async(url,opts)=>{
   calls++;const request=JSON.parse(opts.body);
   assert.equal(request.messages[1].content.filter(c=>c.type==='image_url').length,parts.length);
   assert.equal(request.max_tokens,12000);
   return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(GOOD)}}]})};
 }});
 assert.equal(calls,1);
 const normal=PNG.sync.write(new PNG({width:300,height:600}));
 assert.equal(visionImages(normal,'image/png').length,1);
 assert.deepEqual(visionImages(normal,'image/png')[0].bytes,normal);
});
test('shadow comparison uses billion units, unique matched rows, source coverage and event-time clan',()=>{
 const {compare}=require('./compare-vision-to-ledger.cjs');
 const sha='a'.repeat(64),other='b'.repeat(64),r={player:'AV-Test',clan:'AVENGERS',score:98.5,stars:100,sparks:10,metadata:{sourceImageSha256:sha}};
 const events=[{id:'space|2026-12-04',kind:'space',date:'2026-12-04',sources:['reviewed-image-sha256:'+sha,'reviewed-image-sha256:'+other],rows:[r,{...r,player:'AV-Unseen',metadata:{sourceImageSha256:other}}]}];
 const parsed={classification:'final-claim',rows:[{name:'AV-Test',clanTag:'AVENGERS',scoreText:'98,5B',score:98500000000,stars:100,sparks:10},{name:'Other',clanTag:'Other Clan',scoreText:'1B',score:1000000000,stars:5,sparks:1}]};
 const report=compare([{image_sha256:sha,parsed},{image_sha256:sha,parsed}],{events,aliases:{},knownPlayers:['AV-Test','AV-Unseen']});
 assert.equal(report.events[0].exactMatches,1);
 assert.equal(report.events[0].sourceCoveredRows,1);
 assert.deepEqual(report.events[0].publishedButNotRead,[]);
 assert.equal(report.excludedOtherClanRows,2);
 assert.equal(report.totals.exact,1);
});

test('printed reward text decides exact or rounded; Sparks survive rounded Stars',()=>{
 const {score,stars,sparks,...bare}=GOOD.rows[0];
 const out=validate({...GOOD,eventKind:'space',finalEvidence:'claim-button',rows:[{...bare,scoreText:'419.3B',starsText:'2.98M',sparksText:'297,962'}]});
 assert.equal(out.finalEvidence,'claim-button');
 const row=out.rows[0];
 assert.equal(row.score,419300000000);assert.equal(row.scoreModelMismatch,undefined);
 assert.equal(row.stars,null);assert.equal(row.starsRounded,2980000);assert.equal(row.sparks,297962);
});
