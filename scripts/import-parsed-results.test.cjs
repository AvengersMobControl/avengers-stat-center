'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {plan,build,poolFriday,noSparksWeek}=require('./import-parsed-results.cjs');
const {makeResolver,validateWatch,watchChanges,ignored}=require('./player-identity.cjs');
const {rename,undo,expire}=require('./new-player-watch.cjs');
const {create}=require('./create-site-release.cjs');
const {parsePrintedReward}=require('../server/printed-result-score.cjs');
const sha=n=>String(n).padStart(64,'0').replace(/^0/,'a');
const base=create();
const people=['AV-FrankAbagnale','AV-Alpha','AV-Bravo','AV-ColdCreeps','AV-TheOli','AV-Twin','AV-TwinTwo'].map(name=>({name,status:'Active'}));
const world=(events=[],aliases={})=>({ledger:{events},projection:{people},globals:{AVENGERS_DATA:{aliasMap:aliases}}});
const r=(rank,name,score,stars,sparks,share,extra={})=>({rank,name,clanTag:'AVENGERS',scoreText:String(score),stars,sparks,sharePct:share,...extra});
const shot=(n,channel,posted,rows,extra={})=>({channel_key:channel,image_sha256:sha(n),posted,content_type:'image/png',byte_length:'1000',att_status:'verified_bytes',
  parsed:{classification:'final-claim',eventKind:'flash',finalEvidence:'claim-button',headerText:'PIGGY FLASH Pro',starPotText:'1M',potStars:1000000,cropped:false,rows,...extra}});
const only=res=>res.events.find(e=>e.target);

test('names: shortened and look-alike spellings are the existing player, everything else is new',()=>{
  const {resolve}=makeResolver({people,aliases:{},events:[{rows:[{player:'AV-ColdCreeps',metadata:{sourceDisplayName:'Creepy'}}]}]});
  assert.equal(resolve('AV-FrankAbagn...').player,'AV-FrankAbagnale');
  assert.equal(resolve('AV-CoIdCreeps').player,'AV-ColdCreeps','capital I for l');
  assert.equal(resolve('Creepy').player,'AV-ColdCreeps','a spelling already accepted');
  assert.equal(resolve('AV2-Alpha').player,'AV-Alpha');
  assert.equal(resolve('AV-Tw...').player,null,'too short to guess');
  assert.equal(resolve('AV-Twin...').how,'shortened-name-ambiguous');
  const oli=resolve('AV-OLI');assert.equal(oli.player,null);assert.deepEqual(oli.candidates,['AV-TheOli']);
  assert.equal(resolve('AV-GoldCreeps').player,null,'one letter off is suggested, never merged');
});
test('unknown racers publish as new once the screenshot is checked; nobody is held for being unknown',()=>{
  const img=[shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',[r(1,'AV-Alpha',900,100000,10000,10),r(2,'AV-Newbie',800,90000,9000,9),r(3,'AV-Bravo',700,80000,8000,8)])];
  const first=plan(img,{baseline:world()});
  assert.equal(only(first).add.length,2);assert.match(first.look[0].why,/AV-Newbie: new name.*AVENGERS is printed/);
  const second=plan(img,{baseline:world(),fixes:{new:['AV-Newbie']}});
  assert.equal(only(second).add.length,3);assert.equal(second.look.length,0);
  assert.deepEqual(second.newPlayers.map(p=>[p.name,p.clan,p.firstSeen]),[['AV-Newbie','AVENGERS','2027-02-02']]);
  const told=plan(img,{baseline:world(),fixes:{same:{'AV-Newbie':'AV-TheOli'}}});
  assert(only(told).add.some(x=>x.player==='AV-TheOli'));assert.equal(told.newPlayers.length,0);
});
test('rewards: rounded Stars come from Sparks, Flash Sparks round a half down, Space Sparks are never guessed',()=>{
  assert.deepEqual(parsePrintedReward('297,962'),{exact:297962,rounded:null});
  assert.deepEqual(parsePrintedReward('2,98M'),{exact:null,rounded:2980000});
  const flash=only(plan([shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',[r(1,'AV-Alpha',900,null,120000,12,{starsRounded:1200000}),r(2,'AV-Bravo',800,93185,null,null)])],{baseline:world()}));
  assert.equal(flash.add[0].stars,1200000);assert.equal(flash.add[1].sparks,9318);
  const space=plan([shot(2,'space','2027-02-05T02:05:00-06:00',[r(1,'AV-Alpha','9B',1,1,null),r(2,'AV-Bravo','8B',93185,null,1)].map((x,i)=>i?x:{...x,stars:940068,sparks:94082,sharePct:10}),{eventKind:'space',headerText:'SPACE RACE'})],{baseline:world()});
  assert.match(space.look[0].why,/AV-Bravo: Sparks not read/);
});
test('every fifth week Flash pays zero Sparks; a missing Sparks column in any other week holds the rows',()=>{
  for(const d of ['2026-10-13','2026-11-18','2026-12-22','2026-12-25','2027-01-26'])assert.equal(noSparksWeek(d),true,d);
  for(const d of ['2026-10-20','2026-12-15','2026-12-29','2027-02-02'])assert.equal(noSparksWeek(d),false,d);
  const img=(d,sparks)=>[shot(1,'piggyFlash1',d+'T09:00:00-06:00',[r(1,'AV-Alpha',900,100000,sparks,10),r(2,'AV-Bravo',800,90000,null,9)])];
  assert.deepEqual(only(plan(img('2027-01-26',null),{baseline:world()})).add.map(x=>x.sparks),[0,0]);
  assert.deepEqual(only(plan(img('2027-01-26',10000),{baseline:world()})).add.map(x=>x.sparks),[10000,9000],'printed Sparks always win over the calendar');
  const normal=plan(img('2027-02-02',null),{baseline:world()});assert.equal(only(normal),undefined);assert.equal(normal.look.length,2);
});
test('leader-confirmed new players resolve on their own and OLI is not TheOli',()=>{
  const live=create(),R=makeResolver({people:live.projection.people,aliases:live.globals.AVENGERS_DATA.aliasMap,events:live.ledger.events});
  for(const n of ['AV-Slurricane','AV-OLI','AV-STRIKE.EAGLE','AV.L10']){
    assert.equal(R.resolve(n).player,n);assert.equal(live.projection.people.filter(p=>p.name===n).length,1);}
  assert.equal(R.resolve('AV-TheOli').player,'AV-TheOli');
});
test('misreads are held: score order, Stars against Sparks, disagreeing screenshots, unproven finals',()=>{
  const rows=[r(1,'AV-Alpha',900,100000,10000,10),r(2,'AV-Bravo',9800,90000,9000,9),r(3,'AV-TheOli',700,80000,8000,8)];
  assert.match(plan([shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',rows)],{baseline:world()}).look[0].why,/out of order/);
  const off=plan([shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',[r(1,'AV-Alpha',900,53128,5513,10)])],{baseline:world()});
  assert.match(off.look[0].why,/disagree/);
  const two=plan([shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',[r(1,'AV-Alpha',900,100000,10000,10)]),shot(2,'piggyFlash1','2027-02-02T09:01:00-06:00',[r(1,'AV-Alpha',960,100000,10000,10)])],{baseline:world()});
  assert.match(two.look[0].why,/score differs/);
  const bare=plan([shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',[r(1,'AV-Alpha',900,100000,10000,10)],{finalEvidence:'none'})],{baseline:world()});
  assert.match(bare.look[0].why,/cannot prove it is final/);
  const early=plan([shot(1,'space','2027-02-05T01:00:00-06:00',[r(1,'AV-Alpha','9B',1,1,1)],{classification:'preliminary',headerText:'SPACE RACE'})],{baseline:world()});
  assert.equal(only(early),undefined);assert.equal(early.look.length,0);
});
test('fixes.finalDespiteBanner is a rare, explicit leader override of the preliminary-banner hold',()=>{
  const prelim=shot(1,'space','2027-02-05T01:00:00-06:00',[r(1,'AV-Alpha','9B',900000,90000,25)],
    {classification:'preliminary',finalEvidence:'preliminary-banner',headerText:'SPACE RACE'});
  const held=plan([prelim],{baseline:world()});
  assert.equal(only(held),undefined);assert.equal(held.look.length,0);
  assert.match(held.notes.map(n=>n.note).join('\n'),/Not final, ignored/);
  const used=plan([prelim],{baseline:world(),fixes:{finalDespiteBanner:[sha(1)]}});
  assert.deepEqual(only(used).add.map(x=>x.player),['AV-Alpha']);
  assert.match(used.notes.map(n=>n.note).join('\n'),/Leader-confirmed final despite the on-screen banner, used/);
});
test('scope: other clans, non-participants, AV-2 rows in numbered Flash and withdrawn accounts stay out',()=>{
  const rows=[r(1,'AV-Alpha',900,100000,10000,10),r(2,'Rival',800,90000,9000,9,{clanTag:'Other'}),r(3,'AV-Bravo',700,80000,8000,8,{clanTag:'AV-2'}),r(4,'AV-FARTING-A...',600,70000,7000,7),r(5,'AV-TheOli',1,null,null,null)];
  const res=plan([shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',rows)],{baseline:world(),ignore:['AV-FARTING-ALBERT']});
  assert.deepEqual(only(res).add.map(x=>x.player),['AV-Alpha']);assert.equal(res.look.length,0);
  assert.equal(ignored('AV-Fart...',['AV-FARTING-ALBERT']),true);assert.equal(ignored('AV-Fred',['AV-FARTING-ALBERT']),false);
});
test('events: late posts join their race, a second race nearby is confirmed first, AV-2 pool uses that week\'s Friday',()=>{
  const old={id:'piggy|2027-01-31',kind:'piggy',date:'2027-01-31',status:'partial',sources:[],rows:[{player:'AV-Alpha',clan:'AVENGERS',score:900,stars:100000,sparks:10000,metadata:{lobby:'main',rank:1}}]};
  const pig={eventKind:'piggy',headerText:'PIGGY RACE'};
  const late=plan([shot(1,'av2','2027-02-03T09:00:00-06:00',[r(1,'AV-Alpha',900,100000,10000,10),r(2,'AV-Bravo',800,90000,9000,9,{clanTag:'AV-2'})],pig)],{baseline:world([old])});
  assert.equal(only(late).target.id,'piggy|2027-01-31');assert.deepEqual(only(late).add.map(x=>x.player),['AV-Bravo']);
  const other=[shot(2,'piggy','2027-02-02T09:00:00-06:00',[r(1,'AV-Alpha',555,100000,10000,10)],pig)];
  assert.match(plan(other,{baseline:world([old])}).look[0].why,/second piggy race/);
  assert.equal(only(plan(other,{baseline:world([old]),fixes:{events:['piggy|2027-02-02']}})).target.id,'piggy|2027-02-02');
  assert.equal(poolFriday('2027-02-02'),'2027-02-05');assert.equal(poolFriday('2027-02-07'),'2027-02-05');
});
test('later pages of a claimed result in the same post count; loose cropped lists do not',()=>{
  const when='2027-02-05T09:49:00-06:00',pig={eventKind:'piggy',headerText:'PIGGY RACE Pro',starPotText:'7.38M'};
  const top=shot(1,'piggy',when,[r(1,'AV-Alpha',9000,745140,74514,10),r(2,'AV-Bravo',8000,670620,67062,9)],pig);
  const page={...pig,classification:'not-results',finalEvidence:'none'},rows=[r(3,'AV-ColdCreeps',4000,275700,27570,3.7),r(4,'AV-TheOli',3000,260800,26080,3.5)];
  assert.equal(only(plan([top,shot(2,'piggy',when,rows,page)],{baseline:world()})).add.length,4);
  for(const other of [shot(2,'piggy','2027-02-05T10:00:00-06:00',rows,page),shot(2,'piggy',when,rows,{...page,starPotText:'5M'}),shot(2,'piggy',when,rows,{...page,classification:'progress',finalEvidence:'time-left'})])
    assert.equal(only(plan([top,other],{baseline:world()})).add.length,2);
});
test('a conflicting result never overwrites the site',()=>{
  const old={id:'flash|2027-02-02|1',kind:'flash',date:'2027-02-02',status:'partial',sources:[],metadata:{flash:1},rows:[{player:'AV-Alpha',clan:'AVENGERS',score:901,stars:1,sparks:1,metadata:{lobby:'main'}}]};
  const res=plan([shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',[r(1,'AV-Alpha',900,100000,10000,10)])],{baseline:world([old])});
  assert.equal(only(res),undefined);assert.match(res.look[0].why,/site already has 901/);
});
test('real release: new player joins the raced clan, and a channel correction folds the history into the old profile',()=>{
  const img=[shot(1,'piggyFlash1','2027-02-02T09:00:00-06:00',[r(1,'AV-KKD',900,100000,10000,10),r(2,'AV-Brandnew-Tester',800,90000,9000,9),r(3,'AV-V8',700,80000,8000,8)])];
  const current=require('../data/approved-event-updates.json').updates,empty={schemaVersion:1,players:[]};
  const result=plan(img,{baseline:base,fixes:{new:['AV-Brandnew-Tester']}});
  const built=build(result,{baseline:base,current,watch:empty});
  assert.equal(built.updates.at(-1).event.metadata.setId,'2027-02-02-A');
  assert.equal(built.updates.at(-1).authorization.kind,'standing-website-only');
  const live=create({updates:built.updates,newPlayers:built.watch});
  assert.equal(live.projection.people.find(p=>p.name==='AV-Brandnew-Tester').status,'Active');
  assert.throws(()=>rename(built.watch,'AV-Brandnew-Tester','AV-KKD',{baseline:live,today:'2027-02-03'}),/two different players/);
  assert.throws(()=>rename(built.watch,'AV-Brandnew-Tester','Nobody At All',{baseline:live,today:'2027-02-03'}),/No existing player/);
  const linked=rename(built.watch,'AV-Brandnew-Tester','AV-Havoc',{baseline:live,today:'2027-02-03'});
  const after=create({updates:built.updates,newPlayers:linked.watch});
  assert(!after.projection.people.some(p=>p.name==='AV-Brandnew-Tester'));
  assert.equal(after.ledger.events.find(e=>e.id==='flash|2027-02-02|1').rows.find(x=>x.player==='AV-Havoc').score,800);
  assert.equal(after.projection.people.find(p=>p.name==='AV-Havoc').status,live.projection.people.find(p=>p.name==='AV-Havoc').status);
  const back=undo(linked.watch,'AV-Brandnew-Tester',{today:'2027-02-04'});assert.equal(back.players[0].status,'confirmed-new');
  assert.equal(expire(built.watch,'2027-02-10').players[0].status,'watching');assert.equal(expire(built.watch,'2027-02-20').players[0].status,'confirmed-new');
});
test('committed watch list is valid',()=>{
  validateWatch(require('../data/new-player-watch.json'));
  assert.throws(()=>watchChanges({schemaVersion:1,players:[{name:'A',clan:'Other',firstSeen:'2027-01-01',status:'watching'}]}));
});
test('a slight variation of an absent member is that member; of a racing member it is a question',()=>{
  const img=(rows,n=1)=>shot(n,'piggyFlash1','2027-02-02T09:00:00-06:00',rows),W=world();
  const one=plan([img([r(1,'AV-Alpha',900,100000,10000,10),r(2,'AV-GoldCreeps',800,90000,9000,9)])],{baseline:W});
  assert.equal(one.look.length,0);assert.equal(only(one).add.length,2);
  assert.deepEqual(one.newPlayers.map(p=>[p.name,p.renamedFrom]),[['AV-GoldCreeps','AV-ColdCreeps']]);
  // The member is in the same event under the usual name, also on another screenshot.
  const both=plan([img([r(1,'AV-ColdCreeps',900,100000,10000,10),r(2,'AV-GoldCreeps',800,90000,9000,9)])],{baseline:W});
  assert.match(both.look[0].why,/AV-GoldCreeps: new name/);assert.equal(both.newPlayers.length,0);
  const split=plan([img([r(1,'AV-ColdCreeps',900,100000,10000,10)]),img([r(2,'AV-GoldCreeps',800,90000,9000,9)],2)],{baseline:W});
  assert.equal(split.newPlayers.length,0);
  // Two new spellings of one member, and a short name: ask.
  const two=plan([img([r(1,'AV-GoldCreeps',900,100000,10000,10),r(2,'AV-ColdCreepy',800,90000,9000,9)])],{baseline:W});
  assert.equal(two.newPlayers.length,1);assert.match(two.look[0].why,/ask the leader: AV-ColdCreeps/);
  assert.match(plan([img([r(1,'AV-Twin2',900,100000,10000,10)])],{baseline:W}).look[0].why,/ask the leader: AV-Twin/);
  // The leader's word that somebody really is new always wins.
  const forced=plan([img([r(1,'AV-GoldCreeps',900,100000,10000,10)])],{baseline:W,fixes:{new:['AV-GoldCreeps']}});
  assert.equal(forced.newPlayers[0].renamedFrom,undefined);
  // Somebody who left is never matched.
  const gone=world();gone.projection={people:people.map(p=>p.name==='AV-ColdCreeps'?{...p,status:'Inactive'}:p)};
  assert.match(plan([img([r(1,'AV-GoldCreeps',900,100000,10000,10)])],{baseline:gone}).look[0].why,/new name/);
});
test('real names: Elgatotriste is Elgatogordo, but a completely new name (FLUID) and known look-alikes are never matched by spelling',()=>{
  const live=create({newPlayers:{schemaVersion:1,players:[]}}),names=live.projection.people.filter(p=>['Active','AV2'].includes(p.status)).map(p=>p.name);
  const without=n=>Object.fromEntries(Object.entries(live.globals.AVENGERS_DATA.aliasMap).filter(([k])=>k!==n));
  const v=(n,pool=names)=>makeResolver({people:pool.map(name=>({name})),aliases:without(n),events:[]}).variation(n,()=>true);
  assert.equal(v('AV.Elgatotriste').player,'AV.Elgatogordo');
  assert.deepEqual(v('AV-FLUID'),{player:null,maybe:[]});
  for(const [n,like] of [['AV-FIREN','AV-FRIREN'],['AV-March','AV-MARCO'],['AV-OLI','AV-TheOli'],['AV-INFINITY','AV-TRINITY'],['AV-jacko-mini','AV-jacko']])
    assert.equal(v(n,[like]).player,null,n);
});
test('a short handle with flair text appended (game-truncated or not) is surfaced as a maybe, never silently missed',()=>{
  // AV-KKD.NewYe... (truncated "New Year" flair) should at least be offered to
  // the leader as a possible AV-KKD, not vanish the way it did before this fix.
  const v=n=>makeResolver({people:[{name:'AV-KKD'}],aliases:{},events:[]}).variation(n,()=>true);
  assert.deepEqual(v('AV-KKD.NewYe...'),{player:null,maybe:['AV-KKD']});
  assert.deepEqual(v('AV-KKD.NewYearsEve'),{player:null,maybe:['AV-KKD']});
  // A 2-letter/digit handle like "V8" stays unmatched by design: too short to
  // flag without drowning the leader in coincidental false positives.
  const vv8=makeResolver({people:[{name:'AV-V8'}],aliases:{},events:[]}).variation('AV-V8.sleep',()=>true);
  assert.deepEqual(vv8,{player:null,maybe:[]});
});

test('a "still ongoing" banner read as the header is not the screen title, so a leader-confirmed Flash screenshot imports as Flash',()=>{
  const pre={classification:'preliminary',finalEvidence:'preliminary-banner',headerText:'Preliminary Results, the Piggy Race is still ongoing.'};
  const s=[shot(1,'piggyFlash3','2027-02-01T19:00:00-06:00',[r(1,'AV-Alpha',900,100000,10000,10)],pre)];
  const ok=plan(s,{baseline:world(),fixes:{finalDespiteBanner:[sha(1)]}});
  assert.equal(ok.look.length,0);assert.equal(only(ok).target.flash,3);assert.equal(only(ok).add.length,1);
});
