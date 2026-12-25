'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {plan,interleave,validateAssignments}=require('./roster-assign.cjs');
const {applyChanges}=require('../server/roster-changes.cjs');
const {create}=require('./create-site-release.cjs');
const fifty=Array.from({length:50},(_,i)=>'AV-Reg'+i),row=(player,clan='AVENGERS')=>({player,clan});
const event=(kind,date,rows,metadata={})=>({id:kind+'|'+date,kind,date,status:'accepted',rows,metadata});
const release=(people,events)=>({projection:{people:Object.entries(people).map(([name,status])=>({name,status})),events},globals:{AVENGERS_DATA:{aliasMap:{}}}});
const regs=Object.fromEntries(fifty.map(n=>[n,'Active']));
const run=(people,events,{changes=[],moves=[],today='2027-02-05'}={})=>plan(release({...regs,...people},events),
  {rosterChanges:{revision:44+changes.length,changes:Array.from({length:44},()=>({kind:'link',name:'x',target:'y'})).concat(changes)},assignments:{schemaVersion:1,moves},watch:{players:[]},today});
const moved=p=>p.moves.map(m=>[m.name,m.status]);

test('a member is moved to the clan they last raced for, and somebody who left comes back',()=>{
  const full=fifty.slice(0,48).map(n=>row(n));
  const p=run({'AV-Up':'AV2','AV-Down':'Active','AV-Back':'Inactive'},[event('piggy','2027-02-04',[...full,row('AV-Up'),row('AV-Back'),row('AV-Down','AV-2')])]);
  assert.deepEqual(moved(p).sort(),[['AV-Back','Active'],['AV-Down','AV2'],['AV-Up','Active']]);
});
test('Kraken never moves anybody, nor does an old fill-in race followed by a full 50 without them',()=>{
  const p=run({'AV-Sub':'AV2','AV-Kraken':'AV2'},[event('piggy','2027-01-31',[...fifty.slice(1).map(n=>row(n)),row('AV-Sub')]),
    event('piggy','2027-02-04',fifty.map(n=>row(n))),event('kraken','2027-02-05',[row('AV-Kraken')])]);
  assert.deepEqual(moved(p),[]);
});
test('the leader has the last word until the member races again',()=>{
  const race=d=>[event('space',d,[row('AV-X','AV-2')])];
  const on=d=>({changes:[{kind:'status',name:'AV-X',status:'Active',...(d?{on:d}:{})}]});
  assert.deepEqual(moved(run({'AV-X':'Active'},race('2027-02-01'),on('2027-02-03'))),[]);
  assert.deepEqual(moved(run({'AV-X':'Active'},race('2027-02-04'),on('2027-02-03'))),[['AV-X','AV2']]);
  assert.deepEqual(moved(run({'AV-X':'Active'},race('2027-02-04'),on())),[],'an edit without a date counts as made today');
  const said={moves:[{name:'AV-X',status:'Inactive',afterRevision:44,date:'2027-02-04',basis:'leader'}]};
  const same=run({'AV-X':'Inactive'},race('2027-02-04'),said);assert.deepEqual(moved(same),[]);assert.match(same.unsure[0],/same day/);
});
test('absent members are asked about, never moved',()=>{
  const p=run({'AV-Gone':'Active','AV-Quiet':'AV2','AV-Said':'Active'},[event('piggy','2027-02-04',fifty.map(n=>row(n))),event('space','2027-01-29',[row('AV-Gone')]),event('space','2026-12-18',[row('AV-Quiet','AV-2')])],
    {moves:[{name:'AV-Said',status:'Active',afterRevision:44,date:'2027-02-05',basis:'leader'}]});
  assert.deepEqual(p.moves,[]);assert.deepEqual(p.missing.map(m=>m.name),['AV-Gone']);assert.equal(p.race.full,true);
  assert.deepEqual(p.quiet.map(m=>m.name),['AV-Quiet']);
  const thin=run({'AV-Gone':'Active'},[event('piggy','2027-02-04',fifty.slice(0,30).map(n=>row(n)))]);
  assert.deepEqual(thin.missing,[],'too few screenshots to tell who was absent');
});
test('a later owner edit beats an earlier move, and only the leader can mark somebody as gone',()=>{
  const m={name:'AV-X',status:'AV2',afterRevision:44,date:'2027-02-04',basis:'raced',event:'space|2027-02-04'};
  const pad=Array.from({length:44},()=>({kind:'status',name:'AV-Y',status:'Active'})),people=[{name:'AV-X',status:'Active'},{name:'AV-Y',status:'Active'}];
  const status=changes=>applyChanges(people,{},interleave(changes,[m])).people.find(p=>p.name==='AV-X').status;
  assert.equal(status(pad),'AV2');
  assert.equal(status([...pad,{kind:'status',name:'AV-X',status:'Inactive'}]),'Inactive');
  assert.throws(()=>validateAssignments({schemaVersion:1,moves:[{...m,status:'Inactive'}]}),/only the leader/);
});
test('the published roster carries every current move',()=>{
  const file=validateAssignments(require('../data/roster-assignments.json')),people=new Map(create().projection.people.map(p=>[p.name,p.status]));
  for(const m of file.moves)assert(people.has(m.name),m.name);
});
