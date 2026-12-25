'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createHmac}=require('node:crypto');
const core=require('../server/clips-core.cjs'),{media}=require('../server/clips-media.cjs'),{results}=require('../server/clips-results.cjs'),{create}=require('../api/clips.js');
const ME='123456789012345678',OTHER='133456789012345678',LEADER='223456789012345678',ID='0a1b2c3d-0000-4000-8000-000000000001',ORIGIN='https://avengers-stat-center.vercel.app';
const env={AUTH_SECRET:'s',DISCORD_GUILD_ID:'323456789012345678',DISCORD_BOT_TOKEN:'x',AVENGERS_ROSTER_OWNER_IDS:LEADER,BLOB_STORE_ID:'store_x'};
const row=(player,score,metadata={},extra={})=>({player,clan:'AVENGERS',score,sparks:score*10,metadata,...extra});
const projection={people:[{name:'AV-One',status:'Active'},{name:'AV-Two',status:'AV2'}],events:[
  {id:'piggy|2026-12-20',kind:'piggy',date:'2026-12-20',rows:[row('AV-One',11196,{rank:24})]},
  {id:'space|2026-12-18',kind:'space',date:'2026-12-18',rows:[row('AV-One',136.9,{rank:2})]},
  {id:'flash|2026-12-18|av2pool',kind:'flash',date:'2026-12-18',metadata:{pool:'av2-week'},rows:[row('AV-Two',900,{poolSlot:1}),row('AV-Two',800,{poolSlot:2})]},
  {id:'piggy|2026-12-13',kind:'piggy',date:'2026-12-13',status:'revoked',rows:[row('AV-One',5)]}]};
const index=core.resultIndex(projection,{'Old Name':'AV-One'});
const typed=(o={})=>({title:'A clip',category:'run',...o});

test('details accept only real players, results, dates and tidy lists',()=>{
  const d=core.details(typed({title:'  Big\u202e  win ',player:'Old Name',eventId:'piggy|2026-12-20',kind:'space',recordedOn:'2026-12-01',heroes:['Sirion','sirion',' '],tags:['#Solo','solo']}),index);
  assert.deepEqual([d.title,d.player,d.kind,d.recordedOn,d.heroes,d.tags],['Big win','AV-One','piggy',null,['Sirion'],['solo']],'a linked result decides its own event and date');
  assert.equal(core.details(typed({player:'AV-Two',eventId:'flash|2026-12-18|av2pool',poolSlot:'2'}),index).poolSlot,2);
  for(const bad of [{title:' '},{title:'x'.repeat(101)},{category:'constructor'},{player:'Nobody'},{eventId:'piggy|2026-12-20'},{player:'AV-Two',eventId:'piggy|2026-12-20'},
    {player:'AV-Two',eventId:'flash|2026-12-18|av2pool'},{player:'AV-One',eventId:'piggy|2026-12-13'},{recordedOn:'2026-02-30'},{recordedOn:'2099-01-01'},{kind:'toString'},{heroes:Array.from({length:9},(_,i)=>'h'+i)},{tags:'solo'}])
    assert.throws(()=>core.details(typed(bad),index),e=>e.expose===true,JSON.stringify(bad));
});
test('files are limited by type, size and two minutes',()=>{
  assert.deepEqual(core.file({extension:'MOV',bytes:5,duration:120.456}),{extension:'mov',bytes:5,duration:120.46});
  for(const bad of [{extension:'exe'},{extension:'constructor'},{bytes:0},{bytes:core.MAX_BYTES+1},{duration:130},{duration:NaN},{duration:0}])
    assert.throws(()=>core.file({extension:'mp4',bytes:5,duration:9,...bad}),e=>e.expose===true);
});
const record=o=>({id:ID,status:'ready',title:'T',notes:'',category:'run',player:null,event_id:null,pool_slot:null,kind:null,recorded_on:null,heroes:[],tags:[],extension:'mp4',duration_seconds:'12.00',bytes:9,has_thumb:true,uploader_id:ME,uploader_name:'Me',created_at:'2026-12-25T00:00:00Z',...o});
test('stats come from the live result, including one published after the upload',()=>{
  const late=core.present(record({player:'Old Name',kind:'space',recorded_on:'2026-12-18'}),index,{id:OTHER},false);
  assert.deepEqual([late.player,late.result.score,late.result.rank,late.clan,late.canEdit],['AV-One',136.9,2,'AVENGERS',false]);
  assert.equal(core.present(record({player:'AV-Two',kind:'flash',recorded_on:'2026-12-18'}),index,{id:ME},false).result,null,'two possible results are never guessed between');
  assert.equal(core.present(record({player:'AV-One',event_id:'piggy|2026-12-20'}),null,{id:ME},false).result,null,'still lists when results are down');
  assert(!JSON.stringify(late).includes(ME),'no Discord IDs reach the page');
});
test('filters combine, and scores compare only within one event',()=>{
  const clips=[record({id:'a',player:'AV-One',event_id:'piggy|2026-12-20',heroes:['Sirion'],duration_seconds:12}),record({id:'b',player:'AV-One',event_id:'space|2026-12-18',duration_seconds:45}),record({id:'c',title:'Cannon tips',category:'tips',duration_seconds:90})]
    .map(r=>core.present(r,index,{id:ME},false)),ids=f=>core.filterClips(clips,f).map(c=>c.id).sort().join('');
  assert.equal(ids({}),'abc');assert.equal(ids({kind:'piggy',min:'10000',length:'short',hero:'sirion'}),'a');assert.equal(ids({kind:'piggy',max:'100'}),'');
  assert.equal(ids({min:'10000'}),'abc','a score without an event is ignored');assert.equal(ids({top:'3'}),'b');assert.equal(ids({length:'long'}),'c');
  assert.equal(ids({q:'cannon TIPS'}),'c');assert.equal(ids({from:'2026-12-19'}),'a');assert.equal(ids({clan:'AV-2'}),'');assert.equal(ids({sparks:'2000'}),'a');
  const inBrowser=Function('return '+core.filterClips)();assert.equal(inBrowser(clips,{top:'3'}).length,1,'self-contained in the browser');
});
test('links name one private file and expire',async()=>{
  const issued=[],sdk={issueSignedToken:async o=>{issued.push(o);return o;},presignUrl:async(t,o)=>({presignedUrl:JSON.stringify(o)}),head:async()=>{throw Object.assign(Error('x'),{name:'BlobNotFoundError'});}};
  const m=media(env,sdk),c={id:ID,extension:'mp4'},play=JSON.parse(await m.videoUrl(c));await m.thumbUrl(c);
  assert.equal(issued.length,1,'one read token is reused');assert.deepEqual(issued[0].operations,['get']);
  assert.equal(play.access,'private');assert.equal(play.pathname,'clips/'+ID+'.mp4');assert(play.validUntil-Date.now()<=30*60000);
  const up=JSON.parse((await m.uploads(c)).video);
  assert.deepEqual([up.operation,up.maximumSizeInBytes,up.allowedContentTypes],['put',core.MAX_BYTES,['video/mp4']]);assert.equal(issued[1].pathname,'clips/'+ID+'.mp4','an upload link cannot write elsewhere');
  assert.equal((await m.check(c)).bytes,0);assert.throws(()=>media({},sdk).configured(),/not switched on/);
});
test('results keep the last good copy when the site is mid-publish',async()=>{
  let up=true,now=0;const get=results(async u=>({ok:up,json:async()=>u.endsWith('release-manifest.json')?{version:'v',exports:{projection:'exports/projection.0123456789abcdef.json',identityAliases:'exports/identityAliases.0123456789abcdef.json'}}:{version:'v',data:u.includes('Aliases')?{}:projection}}),()=>now);
  assert((await get()).people.has('AV-One'));up=false;now=61000;assert((await get()).people.has('AV-One'));
  await assert.rejects(results(async()=>({ok:false}))());
});

/* ---------- API ---------- */
const cookie=(sub,extra={})=>{const b=Buffer.from(JSON.stringify({sub,username:'N',exp:Date.now()/1000+60,...extra})).toString('base64url');return 'avengers_session='+b+'.'+createHmac('sha256','s').update(b).digest('base64url');};
function setup({status=200,stored=record({}),found={bytes:9,type:'video/mp4',hasThumb:true}}={}){
  const sql=[],erased=[],fail=()=>{throw Error('database touched');};let open=true;
  const q=async(text,p)=>{if(!open)fail();sql.push(text);if(text.startsWith('INSERT'))return [{id:ID}];if(text.includes('WHERE id=$1')&&text.startsWith('SELECT'))return stored&&p[0]===stored.id?[stored]:[];
    if(text.includes('files_removed_at IS NULL'))return [];if(text.startsWith('SELECT'))return stored?[stored]:[];return [{id:ID}];};
  const handler=create({env,connect:()=>q,published:async()=>index,log:()=>{},httpFetch:async u=>({status,json:async()=>({user:{id:u.split('/').pop()},roles:[]})}),
    files:{configured:()=>true,videoUrl:async()=>'https://v',thumbUrl:async()=>'https://t',uploads:async()=>({video:'https://u'}),check:async()=>found,erase:async r=>{erased.push(...r);}}});
  const send=async(req)=>{const out={headers:{}};const res={setHeader:(k,v)=>{out.headers[k]=v;},status:s=>{out.status=s;return res;},json:b=>{out.body=b;return res;},send:b=>{out.body=b;return res;}};await handler({query:{},headers:{},...req},res);return out;};
  return {sql,erased,send,close:()=>{open=false;},
    get:(view,who=ME,query={},extra)=>send({method:'GET',query:{...(view?{view}:{}),...query},headers:{cookie:who?cookie(who,extra):''}}),
    post:(body,who=ME,origin=ORIGIN)=>send({method:'POST',body,headers:{cookie:cookie(who),origin,'content-type':'application/json'}})};
}
test('nobody outside the server sees a clip, a link or the page',async()=>{
  for(const [name,opts,who,extra]of [['signed out',{},null],['guest pass',{},ME,{guest:true,permanentGuest:true}],['left the server',{status:404},ME]]){
    const s=setup(opts);
    for(const view of [undefined,'data','video','results'])assert.equal((await s.get(view,who,{id:ID},extra)).status,403,name+' '+view);
    assert.equal(s.sql.length,0,name+' never reaches the database');
  }
  const down=setup({status:500});assert.equal((await down.get('data')).status,503,'fails closed when Discord is down');assert.equal(down.sql.length,0);
  const s=setup(),ok=await s.get('data');assert.equal(ok.status,200);assert.match(ok.headers['Cache-Control'],/private, no-store/);assert(!JSON.stringify(ok.body).includes(ME));
  assert.equal((await s.get('video',ME,{id:ID})).body.url,'https://v');assert.equal((await s.get('video',ME,{id:"x' OR 1=1"})).status,404);
  assert.match((await s.get()).headers['Content-Security-Policy'],/default-src 'none'/);
});
test('only the uploader or the leader can change or delete a clip',async()=>{
  for(const [who,status]of [[OTHER,403],[ME,200],[LEADER,200]]){
    const s=setup();assert.equal((await s.post({action:'edit',id:ID,details:typed()},who)).status,status);assert.equal((await s.post({action:'delete',id:ID},who)).status,status);
    assert.equal(s.erased.length,status===200?1:0);
  }
  const s=setup();assert.equal((await s.post({action:'delete',id:ID},ME,'https://evil.example')).status,403,'other sites cannot post');assert.equal(s.sql.length,0);
  assert.equal((await setup({stored:record({status:'deleted'})}).post({action:'delete',id:ID})).status,404);
});
test('a clip appears only after its video really arrived',async()=>{
  const stored=record({status:'uploading'});
  const begun=await setup().post({action:'begin',details:typed(),file:{extension:'mp4',bytes:9,duration:9}});assert.equal(begun.status,201);assert.equal(begun.body.uploads.video,'https://u');
  assert.equal((await setup({stored}).get('video',ME,{id:ID})).status,409);
  assert.equal((await setup({stored,found:{bytes:0,type:''}}).post({action:'finish',id:ID})).status,409);
  assert.equal((await setup({stored,found:{bytes:9,type:'text/html'}}).post({action:'finish',id:ID})).status,422);
  assert.equal((await setup({stored}).post({action:'finish',id:ID},LEADER)).status,403);
  assert.equal((await setup({stored}).post({action:'finish',id:ID})).status,200);
});
test('clip code stays off the public site and the database role cannot delete rows',()=>{
  const root=path.join(__dirname,'..'),sql=fs.readFileSync(path.join(root,'database/migrations/015_private_clips.sql'),'utf8');
  assert.match(sql,/REVOKE ALL ON SCHEMA avengers_clips_private FROM PUBLIC/);assert.doesNotMatch(sql,/GRANT[^;]*DELETE/);
  assert.match(sql,new RegExp('bytes <= '+core.MAX_BYTES));
  assert.doesNotMatch(fs.readFileSync(path.join(root,'middleware.js'),'utf8'),/api\/clips/,'the site sign-in still covers Clips');
});
