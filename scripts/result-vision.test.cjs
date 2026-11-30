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
