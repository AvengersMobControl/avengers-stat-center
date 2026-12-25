'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const insights=require('../member-profile-insights.js'),{noSparksWeek}=require('./import-parsed-results.cjs');
const {standings,leagueRace,board,kindSummary}=require('../member-home.js');
const breakdown=require('../kraken-breakdown.js');
const {create}=require('./create-site-release.cjs');

const ev=(id,kind,date,rows,metadata={},status='final')=>({id,kind,date,status,metadata,
  rows:rows.map(([player,score,sparks,clan='AVENGERS'])=>({player,score,sparks,clan}))});

test('no-Sparks label follows the same five-week rule as the importer',()=>{
  for(let d=Date.parse('2026-10-12');d<Date.parse('2027-06-01');d+=86400000){
    const date=new Date(d).toISOString().slice(0,10);
    assert.equal(insights.noSparksFlashWeek(date),noSparksWeek(date),date);
  }
  assert.equal(insights.noSparksFlashWeek('2026-09-08'),false,'nothing is claimed before the first confirmed league');
  const f=v=>String(v);
  assert.equal(insights.flashSparksText('2026-12-22',0,f),'No Sparks');
  assert.equal(insights.flashSparksText('2026-12-22',412,f),'412','printed Sparks always win');
  assert.equal(insights.flashSparksText('2026-12-15',0,f),'0','an ordinary zero stays a zero');
});

test('league race shows the last final table until the new league earns Sparks',()=>{
  const old=ev('piggy|2026-12-20','piggy','2026-12-20',[['A',5,300],['B',4,200],['C',9,900,'AV-2']]);
  const flash=ev('flash|2026-12-22|1','flash','2026-12-22',[['A',5,0],['D',4,0]]);
  const quiet=leagueRace([old,flash],'AVENGERS','2026-12-25',insights.periodFor);
  assert.equal(quiet.final,true);
  assert.deepEqual(quiet.shown,{start:'2026-11-16',end:'2026-12-20'});
  assert.deepEqual(quiet.rows.map(r=>[r.rank,r.name,r.sparks]),[[1,'A',300],[2,'B',200]],'other clan is left out');

  const week1=ev('space|2026-12-25','space','2026-12-25',[['A',5,100],['B',4,80]]);
  const first=leagueRace([old,flash,week1],'AVENGERS','2026-12-26',insights.periodFor);
  assert.equal(first.final,false);assert.equal(first.week,1);
  assert(first.rows.every(r=>r.move===null),'no movement in the first week');

  const week2=ev('piggy|2027-01-03','piggy','2027-01-03',[['B',4,50],['E',1,90]]);
  const gone=ev('piggy|2027-01-02','piggy','2027-01-02',[['A',4,999]],{},'revoked');
  const second=leagueRace([old,flash,week1,week2,gone],'AVENGERS','2027-01-04',insights.periodFor);
  assert.deepEqual(second.rows.map(r=>[r.rank,r.name,r.sparks,r.move]),
    [[1,'B',130,1],[2,'A',100,-1],[3,'E',90,'new'],[4,'D',0,-1]]);
  assert.equal(second.sparks,320);
});

test('tied players share a league place',()=>{
  const s=standings([ev('a','space','2026-12-25',[['A',1,5],['B',1,5],['C',1,1]])],'AVENGERS','2026-12-21','2026-12-31');
  assert.deepEqual(s.rows.map(r=>r.rank),[1,1,3]);
});

test('My stats: Flash results are whole sets, and a first result is never a personal best',()=>{
  const set=(d,n,rows)=>ev('flash|'+d+'|'+n,'flash',d,rows,{setId:d+'-A',flash:n});
  const events=[1,2,3,4].flatMap(n=>[set('2026-12-01',n,[['A',10,1]]),set('2026-12-08',n,[['A',12,1],['B',50,1]])]);
  assert.equal(board(events,'flash').length,2);
  const a=kindSummary({version:'t1',events},'flash','A');
  assert.deepEqual([a.last,a.parts,a.best,a.newBest,a.rank,a.field],[48,4,48,true,2,2]);
  assert.equal(kindSummary({version:'t1',events},'flash','B').newBest,false);
  assert.deepEqual(kindSummary({version:'t1',events},'space','A'),{kind:'space',count:0});
});

test('Kraken breakdown compares only players who raced both and keeps every player in a band',()=>{
  const data={a:{A:100,B:200,C:50},b:{A:300,B:150,D:400}};
  const b=breakdown.compute({key:'b',months:['a','b'],rows:k=>Object.entries(data[k]).map(([name,score])=>({name,score})),score:(n,k)=>data[k][n]});
  assert.deepEqual([b.returning,b.improved,b.sameAverage,b.samePrevAverage],[2,1,225,150]);
  assert.deepEqual(b.gains.map(p=>[p.name,p.gain,p.growth]),[['A',200,2]]);
  assert.deepEqual(b.pbs.map(p=>p.name),['A']);assert.deepEqual(b.firsts.map(p=>p.name),['D']);
  assert.equal(b.bands.reduce((n,x)=>n+x.now,0),3);assert.equal(b.bands.reduce((n,x)=>n+x.then,0),3);
});

test('real release: December Kraken breakdown and league table agree with the ledger',()=>{
  const P=create({}).projection,kraken=P.events.filter(e=>e.kind==='kraken'&&e.status!=='revoked').sort((a,b)=>a.date.localeCompare(b.date));
  const months=kraken.map(e=>e.metadata.monthKey),at=k=>kraken.find(e=>e.metadata.monthKey===k);
  const b=breakdown.compute({key:'dec',months,rows:k=>at(k).rows.filter(r=>r.clan==='AVENGERS').map(r=>({name:r.player,score:r.score})),
    score:(n,k)=>at(k).rows.find(r=>r.player===n)?.score});
  assert.equal(b.players.length,at('dec').rows.filter(r=>r.clan==='AVENGERS').length);
  assert.equal(b.bands.reduce((n,x)=>n+x.now,0),b.players.length);
  const s=standings(P.events,'AVENGERS','2026-11-16','2026-12-20');
  const direct=P.events.filter(e=>e.status!=='revoked'&&e.date>='2026-11-16'&&e.date<='2026-12-20').flatMap(e=>e.rows)
    .filter(r=>r.clan==='AVENGERS').reduce((n,r)=>n+(r.sparks||0),0);
  assert.equal(s.sparks,Math.round(direct));
});
