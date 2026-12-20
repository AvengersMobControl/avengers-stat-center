'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const core=require('../server/kraken-entry-core.cjs');
const auth=require('../server/kraken-entry-auth.cjs');
const identity=require('../server/kraken-entry-identity.cjs');
const gateway=require('../api/discord/kraken-interactions.js');
const example=()=>Array.from({length:56},()=>({map:'M1',ticketsUsed:1,loadout:'GC'})); // synthetic only.
test('presets must use exactly 56 tickets with allowed map, ticket and loadout fields',()=>{
 const p=core.stepsFor(example());
 assert.equal(p.length,56);assert.deepEqual(p[0],{ticketsLeft:56,map:'M1',ticketsUsed:1,loadout:'GC'});
 assert.equal(p.at(-1).ticketsLeft,1);
 assert.throws(()=>core.stepsFor(example().slice(1)),/does not consume/);
 assert.throws(()=>core.stepsFor([{map:'M1',ticketsUsed:2,loadout:'GC'}]),/Invalid/);
});
test('last unknown map is never invented and requires observed user selection',()=>{
 const allowed=['M2','M7']; // generic test alternatives, not any real map order
 const already=[{battle_no:1,tickets_left:56,tickets_used:10},
  {battle_no:2,tickets_left:46,tickets_used:10},
  {battle_no:3,tickets_left:36,tickets_used:10},
  {battle_no:4,tickets_left:26,tickets_used:10},
  {battle_no:5,tickets_left:16,tickets_used:10},
  {battle_no:6,tickets_left:6,tickets_used:5}];
 const next=core.nextBattle({route_snapshot:null},already,{},allowed);
 assert.equal(next.remaining,1);assert.equal(next.map,null);
 assert.deepEqual(next.allowedMaps,allowed);
 assert.throws(()=>core.validateBattle({ticketsUsed:1,loadout:'SR',damage:'1'},next),
  /Select the actual final map/);
 assert.throws(()=>core.validateBattle({ticketsUsed:1,loadout:'SR',damage:'1',map:'M10'},next),
  /Select the actual final map/);
 const scored=core.validateBattle({ticketsUsed:1,loadout:'SR',damage:'1.25',map:'M7'},next);
 assert.equal(scored.map,'M7');assert.equal(scored.ticketsLeft,1);assert.equal(scored.damage,1.25);
 assert.throws(()=>core.nextBattle({route_snapshot:null},already,{},[]),
  /Map sequence not yet configured/);
});
test('regular confirmed maps are immutable regardless of client supplied map',()=>{
 const next=core.nextBattle({route_snapshot:null},[],{'56':'M1'},['M2']);
 const scored=core.validateBattle({ticketsUsed:1,loadout:'GC',damage:7,map:'M8'},next);
 assert.equal(scored.map,'M1');
});
test('custom route derives next battle and map from tickets actually spent',()=>{
 const p=core.nextBattle({route_snapshot:null},[],{'56':'M10','55':'M2'});
 assert.equal(p.remaining,56);assert.equal(p.map,'M10');
 const b=core.validateBattle({ticketsUsed:1,loadout:'SR',damage:'0',notes:'initial'},p);
 assert.equal(b.ticketsUsed,1);assert.equal(b.damage,0);
 const next=core.nextBattle({route_snapshot:null},[{battle_no:1,tickets_left:56,tickets_used:1}],{'55':'M2'});
 assert.deepEqual([next.nextNumber,next.remaining,next.map],[2,55,'M2']);
 assert.throws(()=>core.nextBattle({route_snapshot:null},[],{}),/not yet configured/);
});
test('preset suggestions allow SR/GC and ticket overrides; revised tickets use custom map sequence',()=>{
 const p=core.nextBattle({route_snapshot:example(),customized:false},[],{});
 assert.equal(p.autoTickets,1);assert.equal(p.autoLoadout,'GC');
 const loadoutOnly=core.validateBattle({ticketsUsed:1,loadout:'SR',damage:'20.125'},p);
 assert.equal(loadoutOnly.ticketsUsed,1);assert.equal(loadoutOnly.loadout,'SR');
 const changed=core.validateBattle({ticketsUsed:10,loadout:'SR',damage:'20.125',notes:'changed plan'},p);
 assert.equal(changed.ticketsUsed,10);assert.equal(changed.loadout,'SR');
 assert.equal(changed.damage,20.125);
 const custom=core.nextBattle({route_snapshot:example(),customized:true},
   [{battle_no:1,tickets_left:56,tickets_used:10}],{'46':'M5'});
 assert.equal(custom.map,'M5');assert.equal(custom.remaining,46);
 assert.equal(custom.autoTickets,null);assert.equal(custom.autoLoadout,null);
});
test('reject invalid damage, notes, tickets, and incomplete sequences',()=>{
 const next={nextNumber:1,remaining:56,map:'M10'};
 for(const damage of ['',null,-1,'Infinity','1.0009'])
  assert.throws(()=>core.validateBattle({ticketsUsed:1,loadout:'GC',damage},next),/damage/);
 assert.throws(()=>core.validateBattle({ticketsUsed:2,loadout:'GC',damage:4},next),/tickets/);
 assert.throws(()=>core.validateBattle({ticketsUsed:1,loadout:'GC',damage:4,notes:'x'.repeat(501)},next),/Notes/);
 assert.throws(()=>core.validateBattle({ticketsUsed:1,loadout:'wrong',damage:4},next),/SR or GC/);
 assert.throws(()=>core.progress([{battle_no:1,tickets_left:55,tickets_used:1}]),/inconsistent/);
});
test('CSV output neutralizes spreadsheet formulas',()=>{
 const csv=core.safeCsv([['Name','Notes'],['=HYPERLINK(1)','+cmd']]);
 assert.match(csv,/"'=HYPERLINK\(1\)"/);assert.match(csv,/"'\+cmd"/);
});
function session(p,key){
 const body=Buffer.from(JSON.stringify(p)).toString('base64url');
 return body+'.'+crypto.createHmac('sha256',key).update(body).digest('base64url');
}
const secret='test-hmac-secret',member={sub:'123456789012345678',username:'Tester',exp:Math.floor(Date.now()/1000)+3600};
const req=p=>({headers:{cookie:'avengers_session='+session(p,secret)}});
test('guests, permanent guests, expired, forged, and anonymous sessions denied',()=>{
 for(const p of [{...member,guest:true},{...member,permanentGuest:true},{...member,exp:1}])
  assert.equal(auth.sessionFromRequest(req(p),{AUTH_SECRET:secret}),null);
 assert.equal(auth.sessionFromRequest(req(member),{AUTH_SECRET:'other'}),null);
 assert.equal(auth.sessionFromRequest({headers:{}},{AUTH_SECRET:secret}),null);
 assert.equal(auth.sessionFromRequest(req(member),{AUTH_SECRET:secret}).id,member.sub);
});
test('members must still belong to the target Discord guild',async()=>{
 const env={AUTH_SECRET:secret,DISCORD_GUILD_ID:'1403361698177618081',DISCORD_BOT_TOKEN:'dummy'};
 assert.equal(await auth.authenticate(req(member),env,async()=>({status:404})),null);
 const valid=await auth.authenticate(req(member),env,async()=>({status:200,json:async()=>({user:{id:member.sub},roles:['123456789012345679']})}));
 assert.equal(valid.id,member.sub);assert.equal(valid.roles.length,1);
});
test('only explicitly listed leader Discord ID can review or export, not arbitrary guild administrators',async()=>{
 const leader={id:member.sub,roles:[]};
 const admin={id:'123456789012345679',roles:['987654321098765432']};
 const env={AVENGERS_KRAKEN_REVIEWER_IDS:member.sub};
 assert.equal(await auth.isReviewer(leader,env),true);
 assert.equal(await auth.isReviewer(admin,env),false);
 assert.equal(await auth.isReviewer(leader,{}),false);
 assert.equal(await auth.isReviewer(admin,{AVENGERS_KRAKEN_REVIEWER_IDS:admin.id}),true);
 assert.equal(await auth.isReviewer(null,env),false);
});
test('only matching origin and JSON POST content type accepted',()=>{
 const env={AVENGERS_KRAKEN_ORIGIN:'https://avengers-stat-center.vercel.app'};
 assert.equal(auth.guardPost({headers:{origin:env.AVENGERS_KRAKEN_ORIGIN,'content-type':'application/json'}},env),true);
 assert.equal(auth.guardPost({headers:{origin:'https://attacker.example','content-type':'application/json'}},env),false);
});
test('two canonical game accounts can share one verified Discord user',()=>{
 const opts=['AV-Frenchie(-4)','AV-Frenchie2'];
 assert.equal(identity.selectProfile(opts,'AV-Frenchie2',true),'AV-Frenchie2');
 assert.equal(identity.selectProfile(opts,'',false),null);
 assert.throws(()=>identity.selectProfile(opts,'',true),/Choose/);
 assert.throws(()=>identity.selectProfile(opts,'AV-Other',true),/not linked/);
 assert.equal(identity.selectProfile([],undefined,true),null);
});
test('Discord interaction signatures use the original raw request bytes',async()=>{
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const pk=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
 const ts=Math.floor(Date.now()/1000).toString(),body=Buffer.from('{"type":1}');
 const sig=crypto.sign(null,Buffer.concat([Buffer.from(ts),body]),privateKey).toString('hex');
 const h={'x-signature-timestamp':ts,'x-signature-ed25519':sig};
 assert.equal(gateway.verify(body,h,pk),true);
 assert.equal(gateway.verify(Buffer.from('{"type":2}'),h,pk),false);
 assert.equal(gateway.verify(body,h,pk,Date.now()+360000),false);
 const raw=await gateway.readRaw({async *[Symbol.asyncIterator](){yield body.subarray(0,3);yield body.subarray(3);}});
 assert.deepEqual(raw,body);
});
test('Discord app key is retrieved from the authenticated bot application and identity checked',async()=>{
 const key='a'.repeat(64),id='1554265799806550096';
 const env={DISCORD_CLIENT_ID:id,DISCORD_BOT_TOKEN:'dummy'};
 const ok=await gateway.applicationPublicKey(env,async()=>({ok:true,json:async()=>({id,verify_key:key})}));
 assert.equal(ok,key);
 const explicit=await gateway.applicationPublicKey({...env,DISCORD_PUBLIC_KEY:'b'.repeat(64)},async()=>{throw Error('should not fetch');});
 assert.equal(explicit,'b'.repeat(64));
});
test('review CSV contains pending data while approved-only export does not',async()=>{
 const store=require('../server/kraken-entry-store.cjs');
 const run=(id,status)=>({
  id,event_key:'2026-11-12',discord_user_id:'123456789012345678',
  discord_username:'discord-user',canonical_name:'AV-TestPlayer',
  route_id:'test-quickrun',customized:false,status,submitted_at:'2026-11-12T23:00:00Z'});
 const records=[run('pending-id','pending'),run('approved-id','approved')];
 const q=async(sql,params)=>{
  if(sql.includes('FROM avengers_kraken_private.runs WHERE'))return records;
  if(sql.includes('FROM avengers_kraken_private.battles WHERE')){
   return [{battle_no:1,tickets_left:56,map_code:'M10',tickets_used:10,
    loadout:'SR',damage_m:'22.5',notes:'test only'}];
  }
  throw Error('Unexpected DB query in review export');
 };
 const review=await store.exportReview(q,'2026-11-12');
 const approved=await store.exportApproved(q,'2026-11-12');
 assert.match(review,/Status/);
 assert.match(review,/"pending"/);
 assert.match(review,/"approved"/);
 assert.match(review,/"22.5"/);
 assert.doesNotMatch(approved,/pending-id/);
 assert.match(approved,/approved-id/);
});
test('member UI compiles and exposes visible edit, reopen, and leader-only review exports',()=>{
 const text=fs.readFileSync(path.join(__dirname,'..','api','kraken','form.js'),'utf8');
 const match=text.match(/const PAGE=([\s\S]*?);\nmodule\.exports/);
 assert.ok(match,'private form markup is embedded in guarded Vercel API');
 const html=JSON.parse(match[1]);
 const script=html.match(/<script>([\s\S]*?)<\/script>/);
 assert.ok(script,'private page includes browser code');
 assert.doesNotThrow(()=>new Function(script[1]));
 for(const id of ['id="editPanel"','id="reopen"','id="reviewShortcut"',
  'mode=review-csv','mode=csv','id="saveEdit"','id="ticketOverrideHint"'])
  assert.ok(html.includes(id),'Missing private UI: '+id);
});
test('public site builder does not copy the private API/server or route data',()=>{
 const build=fs.readFileSync(path.join(__dirname,'build-site.cjs'),'utf8');
 assert.match(build,/entry\.isDirectory\(\)&&entry\.name!=='assets'/);
 assert.equal(fs.existsSync(path.join(__dirname,'..','data','kraken-private-routes.json')),false);
});

test('new loadout validates and presets carry it without mislabeling',()=>{
 const route=example().map(s=>({...s,loadout:'ALT'}));
 const next=core.nextBattle({route_snapshot:route,customized:false},[],{},[],['GC','SR','ALT']);
 assert.equal(next.autoLoadout,'ALT');
 assert.equal(core.validateBattle({damage:'4.5'},next,['GC','SR','ALT']).loadout,'ALT');
 assert.throws(()=>core.validateBattle({damage:'4.5'},next,['GC','SR']),/configured loadout/);
});
test('catalog queries and archive review use explicit event keys',async()=>{
 const store=require('../server/kraken-entry-store.cjs');
 const active='2099-01-02',old='2099-01-01';
 const q=async(sql,params)=>{
  if(sql.includes('.event_routes')){assert.deepEqual(params,[active]);return [{route_id:'synthetic',title:'Synthetic',revision:1}];}
  if(sql.includes('.event_map_sequence')){assert.deepEqual(params,[active]);return [{tickets_left:56,map_code:'M1'}];}
  if(sql.includes('.events')){assert.deepEqual(params,[active]);return [{event_key:active,test_mode:false},{event_key:old,test_mode:true}];}
  if(sql.includes('.runs WHERE')){assert.deepEqual(params,[old,true,'draft']);return [];}
  throw Error('Unexpected query');
 };
 assert.equal((await store.routes(q,active))[1].id,'synthetic');
 assert.equal((await store.sequence(q,active))['56'],'M1');
 const archive=await store.reviewEvent(q,active,old);
 assert.equal(archive.archived,true);assert.equal(archive.testMode,true);
 assert.equal((await store.reviewEvent(q,active)).archived,false);
 await assert.rejects(()=>store.reviewEvent(q,active,'2099-01-03'),/not found/);
 assert.deepEqual(await store.reviewList(q,old,true),[]);
});


test('self-reported accounts are distinct from canonical identities and scoped to owned run choices',()=>{
 const key=identity.reportedProfileKey('  Test Secondary  ');
 assert.equal(key,'UNVERIFIED: Test Secondary');
 assert.equal(identity.reportedName(key),'Test Secondary');
 assert.equal(identity.reportedName('AV-Test'),null);
 assert.throws(()=>identity.reportedProfileKey('x'),/in-game name/);
 assert.throws(()=>identity.reportedProfileKey('UNVERIFIED: forged'),/in-game name/);
 const choices=identity.entryProfiles(['AV-Test'],[key,null]);
 assert.deepEqual(choices,['AV-Test',key,identity.LEGACY_PROFILE]);
 assert.equal(identity.selectEntryProfile(choices,key,true),key);
 assert.equal(identity.storageProfile(identity.LEGACY_PROFILE),null);
 assert.throws(()=>identity.selectEntryProfile(choices,'UNVERIFIED: Other user',true),/own game accounts/);
 assert.throws(()=>identity.selectEntryProfile([],null,true),/in-game name/);
 assert.throws(()=>identity.selectEntryProfile(choices,'',true),/Choose/);
});
test('live guild membership accepts ordinary members without roles and distinguishes service errors',async()=>{
 const env={AUTH_SECRET:secret,DISCORD_GUILD_ID:'1403361698177618081',DISCORD_BOT_TOKEN:'dummy'};
 const result=await auth.authenticate(req(member),env,async()=>({status:200,json:async()=>({user:{id:member.sub},roles:[]})}));
 assert.equal(result.id,member.sub);
 await assert.rejects(()=>auth.authenticate(req(member),env,async()=>({status:429})),/temporarily unavailable/);
});
test('unverified names appear separately from canonical players in review exports',async()=>{
 const store=require('../server/kraken-entry-store.cjs');
 const q=async(sql)=>sql.includes('.runs WHERE')?[{id:'test-id',status:'pending',canonical_name:identity.reportedProfileKey('Unlinked Test'),discord_user_id:member.sub,event_key:'2099-01-01'}]:[{battle_no:1,tickets_left:56,map_code:'M1',tickets_used:1,loadout:'GC',damage_m:'1'}];
 const review=await store.reviewList(q,'2099-01-01');
 assert.equal(review[0].canonical_name,null);assert.equal(review[0].reported_name,'Unlinked Test');
 const csv=await store.exportReview(q,'2099-01-01');
 assert.match(csv,/Reported game name \(unverified\)/);assert.match(csv,/"UNLINKED"/);assert.match(csv,/"Unlinked Test"/);
});


test('naming an existing unnamed run preserves its ID, event, status and battles',async()=>{
 const store=require('../server/kraken-entry-store.cjs');
 const event='2099-01-01', user={id:member.sub,username:'Tester'}, key=identity.reportedProfileKey('Named Test');
 let name=null;const audit=[];
 const record={id:'same-run',event_key:event,discord_user_id:user.id,status:'pending',route_id:null,customized:false};
 const battles=[{battle_no:1,tickets_left:56,map_code:'M1',tickets_used:1,loadout:'GC',damage_m:'1'}];
 const q=async(sql,args)=>{
  if(sql.startsWith('SELECT * FROM')&&sql.includes('.runs')){assert.equal(args[0],event);assert.equal(args[1],user.id);return args[3]===name?[{...record,canonical_name:name}]:[];}
  if(sql.startsWith('UPDATE')&&sql.includes('canonical_name=$4')){assert.deepEqual(args,[record.id,user.id,event,key]);name=key;return [{id:record.id}];}
  if(sql.startsWith('INSERT INTO')&&sql.includes('.audit')){audit.push(args);return [];}
  if(sql.includes('.battles WHERE'))return battles;
  throw Error('Unexpected query '+sql);
 };
 const result=await store.nameAccount(q,user,event,key,true);
 assert.equal(result.run.id,record.id);assert.equal(result.run.status,'pending');assert.deepEqual(result.battles,battles);
 assert.equal(audit[0][2],'start');assert.equal(JSON.parse(audit[0][3]).kind,'name_unlinked_run');
});
