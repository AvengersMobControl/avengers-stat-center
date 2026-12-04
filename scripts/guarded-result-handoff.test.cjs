'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validateAppend,validatePots,validateUpdate,reviewDigests,eligible}=require('./guarded-result-handoff.cjs');
const h='a'.repeat(64),src='reviewed-image-sha256:'+h,day='2026-12-04';
const row={player:'AV-Test',clan:'AVENGERS',score:100,sparks:10,stars:100,metadata:{rank:1,lobby:'main',sourceImageSha256:h}};
const event={id:'flash|2026-12-04|1',kind:'flash',date:day,unit:'lines',status:'partial',metadata:{flash:1},sources:[src],rows:[row],revision:1};
const auth={kind:'standing-website-only',id:'leader-standing-website-publication-2026-10-22',date:'2026-10-22'};
const update={approved:true,authorization:auth,expectedRevision:0,event};
const projection={people:[{name:row.player}],coverage:{unassignedRows:[]}};
const run={before:{ledger:{events:[]},projection},after:{ledger:{events:[event]},projection},unchanged:false};
test('append only: accepts new updates, rejects rewriting history and metadata',()=>{
 const b={schemaVersion:1,updates:[{a:1}]};
 assert.deepEqual(validateAppend(b,{...b,updates:[...b.updates,update]}),[update]);
 assert.throws(()=>validateAppend(b,{...b,updates:[{a:2},update]}));
 assert.throws(()=>validateAppend(b,{...b,schemaVersion:2,updates:[...b.updates,update]}));
 assert.throws(()=>validateAppend(b,b));
});
test('review digests require explicit ordered 64-hex markers',()=>{
 assert.deepEqual(reviewDigests('text\nAVENGERS-REVIEW '+h+'\nAVENGERS-REVIEW bad'),[h]);
});
test('only same-repo owner opt-in exact head is eligible',()=>{
 const full='AvengersMobControl/avengers-stat-center',sha='b'.repeat(40);
 const p={state:'open',draft:false,user:{login:'nebbiajohn'},base:{ref:'main',repo:{full_name:full}},head:{ref:'results/auto-2026-12-04-friday',repo:{full_name:full},sha}};
 assert(eligible(p,full,sha));
 assert(!eligible({...p,user:{login:'other'}},full,sha));
 assert(!eligible({...p,head:{...p.head,ref:'results/manual'}},full,sha));
 assert(!eligible(p,full,'c'.repeat(40)));
 assert(!eligible({...p,head:{...p.head,repo:{full_name:'other/fork'}}},full,sha));
});
test('only newly source-bound, known, authorized recent results pass',()=>{
 assert.equal(validateUpdate(update,run,day),1);
 assert.throws(()=>validateUpdate({...update,approved:false},run,day));
 assert.throws(()=>validateUpdate({...update,event:{...event,kind:'kraken'}},run,day));
 assert.throws(()=>validateUpdate(update,run,'2026-12-31'));
 for(const changed of [{...row,player:'unknown'},{...row,score:1},{...row,metadata:{rank:1}},{...row,clan:'AV-2'}]){
  assert.throws(()=>validateUpdate(update,{...run,after:{...run.after,ledger:{events:[{...event,rows:[changed]}]}}},day));
 }
});
test('existing results may be extended but never corrected or removed',()=>{
 const other={...row,player:'AV-Other',metadata:{...row.metadata,rank:2}};
 const old={...event,rows:[row]},p={...projection,people:[...projection.people,{name:other.player}]};
 const u={...update,expectedRevision:1,event:{...event,rows:[row,other]}};
 const r={before:{ledger:{events:[old]},projection:p},after:{ledger:{events:[u.event]},projection:p},unchanged:false};
 assert.equal(validateUpdate(u,r,day),1);
 assert.throws(()=>validateUpdate(u,{...r,after:{...r.after,ledger:{events:[{...u.event,rows:[{...row,score:101},other]}]}}},day));
 assert.throws(()=>validateUpdate(u,{...r,after:{...r.after,ledger:{events:[{...u.event,rows:[other]}]}}},day));
});
test('pot headers must be append-only and tied to main-lobby proof',()=>{
 const pot={potStars:2500000,potStarsDisplay:'2.50M',sourceImageSha256:h};
 assert.doesNotThrow(()=>validatePots({},{[event.id]:pot},[update]));
 assert.throws(()=>validatePots({[event.id]:pot},{[event.id]:{...pot,potStars:5}},[update]));
 assert.throws(()=>validatePots({},{[event.id]:{...pot,sourceImageSha256:'b'.repeat(64)}},[update]));
});
