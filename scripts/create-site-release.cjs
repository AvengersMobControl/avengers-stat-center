'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {load,root}=require('./load-site-data.cjs');
const {migrate,copy,number}=require('./migrate-event-ledger.cjs');
const {apply,project,canonical,normalize}=require('./event-projection-core.cjs');
const {applyChanges}=require('../server/roster-changes.cjs');
const {watchChanges}=require('./player-identity.cjs');
const {interleave,validateAssignments}=require('./roster-assign.cjs');
const sum=(rs,key)=>rs.reduce((s,r)=>s+(number(r[key])||0),0);
const average=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:0;
function numberedFlashSetIds(events){
  const weeks=new Map();
  for(const event of events){
    if(event.kind!=='flash'||event.metadata?.pool==='av2-week'||event.date==null||
       ![1,2,3,4].includes(Number(event.metadata?.flash)))continue;
    const monday=new Date(event.date+'T00:00:00Z');
    if(!Number.isFinite(monday.getTime()))continue;
    monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
    const week=monday.toISOString().slice(0,10);
    if(!weeks.has(week))weeks.set(week,[]);
    weeks.get(week).push(event);
  }
  const ids=new Map();
  for(const events of weeks.values()){
    const explicit=new Set(events.map(event=>event.metadata.setId).filter(Boolean));
    const flashNumbers=new Set(events.map(event=>Number(event.metadata.flash)));
    if(explicit.size>1||flashNumbers.size!==events.length)continue;
    const start=events.map(event=>event.date).sort()[0];
    const setId=[...explicit][0]||start+'-A';
    for(const event of events)if(!event.metadata.setId)ids.set(event.id,setId);
  }
  return ids;
}

function rehomeVerifiedAv2FlashRows(ledger){
  const numbered=new Map(ledger.events.filter(event=>event.kind==='flash'&&event.metadata?.flash)
    .map(event=>[event.id,event]));
  for(const event of ledger.events){
    if(event.status==='revoked'||event.kind!=='flash'||event.metadata?.pool!=='av2-week')continue;
    event.rows=event.rows.map(row=>{
      const old=numbered.get(row.metadata?.legacyFlashEventId);
      if(!old||row.clan!=='AV-2'||!row.metadata?.sourceImageSha256)return row;
      const prior=old.rows.find(candidate=>candidate.clan==='AV-2'&&candidate.player===row.player&&
        candidate.score===row.score&&candidate.metadata?.rank===row.metadata.rank);
      if(!prior)return row;
      old.rows=old.rows.filter(candidate=>candidate!==prior);
      return {...row,metadata:{...prior.metadata,...row.metadata,legacyFlashEventDate:old.date}};
    });
  }
}

// Rounded main-lobby Star pot headers transcribed from already reviewed original finals.
// A header is eligible only while the event retains its exact original image proof.
const reviewedFlashPotHeaders=require('../data/reviewed-flash-pot-headers.json');
const isMainFlashLobby=row=>String(row.metadata?.lobby||'').trim().toLowerCase()==='main';
function fillFlashPotEstimates(ledger){
  for(const event of ledger.events){
    const metadata=event.metadata;
    if(event.kind!=='flash'||event.status==='revoked'||metadata?.pool||metadata?.potStars!=null||
      ![1,2,3,4].includes(metadata?.flash))continue;
    const header=reviewedFlashPotHeaders[event.id];
    if(header&&event.sources.includes('reviewed-image-sha256:'+header.sourceImageSha256)&&
       event.rows.some(row=>row.clan==='AVENGERS'&&isMainFlashLobby(row)&&
         row.metadata?.sourceImageSha256===header.sourceImageSha256)){
      event.metadata={...metadata,clan:'AVENGERS',potStars:header.potStars,
        potStarsDisplay:header.potStarsDisplay,potStarsBasis:'Rounded Star pot displayed in original main-lobby final screenshot.',
        potStarsSourceImageSha256:header.sourceImageSha256,estimatedPotStars:false};
      continue;
    }
    const candidates=event.rows.filter(row=>row.clan==='AVENGERS'&&isMainFlashLobby(row)&&
      Number.isFinite(row.stars)&&row.stars>0&&Number.isFinite(row.metadata.share)&&
      row.metadata.share>0&&row.metadata.share<=1)
      .map(row=>({share:row.metadata.share,rank:row.metadata.rank,estimate:row.stars/row.metadata.share}));
    if(candidates.length<2)continue;
    // Displayed shares are rounded. Corroborate the main lobby before taking the highest-share row.
    candidates.sort((a,b)=>a.estimate-b.estimate);
    const middle=Math.floor(candidates.length/2);
    const median=candidates.length%2?candidates[middle].estimate:
      (candidates[middle-1].estimate+candidates[middle].estimate)/2;
    const main=candidates.filter(row=>Math.abs(row.estimate/median-1)<=0.03);
    if(main.length<2||main.length<=candidates.length/2)continue;
    main.sort((a,b)=>b.share-a.share||(a.rank??Infinity)-(b.rank??Infinity));
    const potStars=Math.round(main[0].estimate);
    event.metadata={...metadata,clan:'AVENGERS',potStars,potStarsDisplay:'≈'+potStars.toLocaleString('en-US'),
      potStarsBasis:'Star reward divided by displayed share from the highest-share corroborated main-lobby row.',
      estimatedPotStars:true};
  }
}

function refreshHistoricalPayouts(ledger){
  const live=ledger.events.filter(e=>e.status!=='revoked'),proof=new Map();
  for(const e of live.filter(e=>e.kind!=='kraken'))for(const r of e.rows){
    if(!r.player||!r.clan||!(r.score>0||r.sparks>0||r.stars>0))continue;
    const list=proof.get(r.player)||[];list.push({date:e.date,clan:r.clan,eventId:e.id});proof.set(r.player,list);
  }
  for(const e of live.filter(e=>e.kind==='kraken'))for(const r of e.rows){
    if(r.metadata?.payoutPolicy!=='historical-clan-rate')continue;
    const start=new Date(Date.parse(e.date)-34*86400000).toISOString().slice(0,10);
    const nearby=(proof.get(r.player)||[]).filter(p=>p.date>=start&&p.date<=e.date).sort((a,b)=>b.date.localeCompare(a.date));
    const latest=nearby[0],known=latest&&!nearby.some(p=>p.date===latest.date&&p.clan!==latest.clan);
    r.clan=known?latest.clan:null;r.sparks=known?r.score*(latest.clan==='AVENGERS'?750:500):null;
    if(known){r.estimatedSparks=true;delete r.clanAttribution;r.metadata.clanEvidenceEvent=latest.eventId;}
    else{delete r.estimatedSparks;r.clanAttribution='unknown';delete r.metadata.clanEvidenceEvent;}
  }
}
function create({updates=JSON.parse(fs.readFileSync(path.join(root,'data/approved-event-updates.json'),'utf8')).updates,
  rosterChanges=JSON.parse(fs.readFileSync(path.join(root,'data/roster-changes.json'),'utf8')),
  newPlayers=JSON.parse(fs.readFileSync(path.join(root,'data/new-player-watch.json'),'utf8')),
  assignments=JSON.parse(fs.readFileSync(path.join(root,'data/roster-assignments.json'),'utf8'))}={}){
  const legacy=load(),migration=migrate(legacy);
  // Leader-confirmed identity: TheBoss; Kira and LoveKira are historical aliases.
  const aliases={...migration.aliases};
  // The leader's 2026-11-12 surviving canonical labels are authoritative.
  // Frenchie2 remains a separate game account, even when the Discord owner
  // is shared. The exceptional October Kraken source is handled in migration.
  delete aliases['AV-FrenchieUSA'];
  delete aliases['AV-Frenchie2'];
  Object.assign(aliases,{
    'AV-#ZOLISTAR':'AV-7-STAR',
    'AV-Adiagrion':'AV-Adigarian',
    'AV-BXI':'AV-BX1',
    'AV-FenXistentiel':'AV-FeniXistential',
    'AV-Frenchie(-4)':'AV-FrenchieUSA',
    'AV-J-Zo':'AV-J',
    'AV-JustSomeGuy':'AV-HarryBallsagna'
  });
  // The canonical identity is AV-OlRose regardless of AV2/AV-2 or bare-name
  // variants, including any future display spelling visible in accepted rows.
  const olRoseNames=[
    'OlRose','olRose','OLROSE','AV2-OlRose','AV-2-OlRose','AV-2.OlRose',
    ...((legacy.AVENGERS_DATA?.members||[]).map(r=>r.name)),
    ...updates.flatMap(u=>(u.event?.rows||[]).map(r=>r.player||r.sourceIdentity||'')),
  ];
  for(const n of olRoseNames)
    if(typeof n==='string'&&/olrose/i.test(n)&&n!=='AV-OlRose') aliases[n]='AV-OlRose';
  delete aliases['AV-Zolika.x.TheBoss']; // remove reverse mapping to avoid cycles
  aliases['AV-Zolika.x.Kira']='AV-Zolika.x.TheBoss';
  aliases['AV-ZolikaLoveKira']='AV-Zolika.x.TheBoss';
  assert(Number.isInteger(rosterChanges.revision)&&rosterChanges.revision===rosterChanges.changes.length,'Invalid roster revision');
  const historicalAliases={...aliases};
  const candidates=[...migration.ledger.events,...updates.map(u=>u.event)].flatMap(e=>
    e.rows.filter(row=>row.player).map(row=>({name:row.player,status:'Inactive'})));
  candidates.push(...(legacy.AVENGERS_DATA.members||[]),...(legacy.AVENGERS_MEMBER_TIMEZONES.rows||[])
    .map(row=>({name:row.profileName||row.name,status:row.status})));
  // November 27 leader-confirmed in-game 50/50 screenshot correction.
  // Apply AFTER the first 24 roster editor revisions, and BEFORE any future
  // owner-submitted revisions. Do not change the private editor queue/revision.
  // Current assignments and aliases only; historical event-time data stays.
  const leaderNov27Corrections=[
    {kind:'status',name:'AV-Chuck',status:'AV2'},
    {kind:'status',name:'AV-SiFra',status:'Active'},
    {kind:'status',name:'AV-WolfLegend',status:'Active'},
    // FARTING-ALBERT was withdrawn here; the leader brought him back 2026-12-28 (data/new-player-watch.json).
    {kind:'add',name:'AV.Elgatogordo',status:'Active'},
    {kind:'link',name:'IrmaFerkengerd',target:'AV.Elgatogordo'},
    {kind:'link',name:'AV-RobCorps',target:'AV-Robcorp'}
  ];
  const rosterEditorCutover=24;
  const hasCutover=rosterChanges.changes.length>=rosterEditorCutover &&
    rosterChanges.changes[rosterEditorCutover-1]?.kind==='status' &&
    rosterChanges.changes[rosterEditorCutover-1]?.name==='IrmaFerkengerd';
  // Leader rule 2026-12-25: a member belongs to the clan they last raced for. Each
  // move sits after the owner edits that existed when it was made, so a later
  // owner edit still wins.
  const ownerChanges=interleave(rosterChanges.changes,validateAssignments(assignments).moves);
  const effectiveChanges=hasCutover?[
    ...rosterChanges.changes.slice(0,rosterEditorCutover),
    ...leaderNov27Corrections,
    ...ownerChanges.slice(rosterEditorCutover)
  ]:ownerChanges;
  // Leader rule 2026-12-22: unrecognized participants are new players, and are
  // linked to an existing profile if the channel says they only changed name.
  const newPlayerChanges=watchChanges(newPlayers);
  // A link or a move needs its member to exist, also in builds with few events.
  // First in the list, so any fuller record of the same member replaces it.
  candidates.unshift(...[...newPlayers.players.filter(p=>p.status==='renamed').map(p=>p.renamedFrom),
    ...assignments.moves.map(m=>m.name)].map(name=>({name,status:'Inactive'})));
  const managed=applyChanges(candidates,aliases,[...newPlayerChanges,...effectiveChanges]);
  Object.assign(aliases,managed.aliases);
  const resolve=n=>canonical(n,aliases);
  let ledger=migration.ledger;
  for(const update of updates){
    if(update.approved!==true)throw Error('Unreviewed event update cannot be published');
    ledger=apply(ledger,update.event,{approved:true,expectedRevision:update.expectedRevision,aliases:historicalAliases}).ledger;
  }
  // Leader-directed complete public removal (2026-11-06). Canonical accepted
  // original evidence stays in Git history, but must never surface in the
  // published ledger, exports, profile projection or website assets.
  const publicExcludedNames=new Set(['Keyler','AV-Keyler','Blade','AV-2(TAMIM)']);
  const publicExcluded=n=>n!=null&&String(n).trim()!==''&&(publicExcludedNames.has(String(n))||publicExcludedNames.has(resolve(n)));
  for(const e of ledger.events)e.rows=e.rows.filter(r=>!publicExcluded(r.player||r.sourceIdentity));
  // The public versioned ledger also contains revision-change snapshots;
  // do not leak removed member identities through before/after audit rows.
  for(const c of ledger.changes||[]){
    if(c.before?.rows)c.before.rows=c.before.rows.filter(r=>!publicExcluded(r.player||r.sourceIdentity));
    if(c.after?.rows)c.after.rows=c.after.rows.filter(r=>!publicExcluded(r.player||r.sourceIdentity));
  }
  for(const key of Object.keys(aliases))if(publicExcluded(key)||publicExcluded(aliases[key]))delete aliases[key];
  refreshHistoricalPayouts(ledger);
  fillFlashPotEstimates(ledger);
  if([...newPlayerChanges,...rosterChanges.changes].some(change=>change.kind==='link')){
    const rekey=event=>({...normalize({...event,rows:event.rows.map(row=>row.player&&resolve(row.player)!==row.player
      ? {...row,metadata:{...row.metadata,sourceDisplayName:row.metadata?.sourceDisplayName||row.player}}:row)},aliases),revision:event.revision});
    ledger.events=ledger.events.map(rekey);
    for(const change of ledger.changes||[]){
      if(change.before?.rows)change.before=rekey(change.before);
      if(change.after?.rows)change.after=rekey(change.after);
    }
  }
  const D=copy(legacy.AVENGERS_DATA),K=copy(legacy.AVENGERS_KRAKEN_DATA),S=copy(legacy.AVENGERS_SPARKS_SNAPSHOT),R=copy(legacy.AVENGERS_MEMBER_TIMEZONES);
  // Update today's roster label, but retain historical source-name evidence.
  const boss='AV-Zolika.x.TheBoss';
  for(const row of R.rows||[]){
    if(resolve(row.name)!==boss)continue;
    row.sourceName=row.sourceName||row.name;
    row.name=boss;row.profileName=boss;row.canonicalName=boss;
  }
  if(R.byName){
    const source=R.byName['AV-ZolikaLoveKira']||R.byName['AV-Zolika.x.Kira'];
    if(source)R.byName[boss]={...source,name:boss,canonicalName:boss,profileName:boss};
  }
  // Purge them from all public membership and snapshot sources before projection.
  R.rows=(R.rows||[]).filter(r=>!publicExcluded(r.name)&&!publicExcluded(r.profileName));
  // Display exactly one surviving row per canonical player. Retain sourceName
  // for private audit/provenance, but never offer retired aliases as players.
  const canonicalRoster=new Map();
  const statusRank={Active:4,AV2:3,AV3:2,Unassigned:1,Inactive:0};
  for(const row of R.rows){
    const name=resolve(row.profileName||row.name),prior=canonicalRoster.get(name);
    const retiredLabels=new Set(['AV-#ZOLISTAR','AV-Adiagrion','AV-BXI','AV-FenXistentiel','AV-Frenchie(-4)','AV-J-Zo','AV-JustSomeGuy']);
    const linked=Object.hasOwn(managed.aliases,row.name)&&managed.aliases[row.name]!==historicalAliases[row.name];
    const displayName=retiredLabels.has(row.name)||linked?name:row.name;
    const next={...row,name:displayName,profileName:name,canonicalName:name,sourceName:row.sourceName||row.name,
      status:managed.overrides.get(name)??row.status};
    if(!prior){canonicalRoster.set(name,next);continue;}
    const p=statusRank[prior.status]??-1,n=statusRank[next.status]??-1;
    if((p>=2&&n>=2)&&prior.status!==next.status)
      throw Error('Conflicting active current clans for canonical member '+name);
    if(n>p){for(const k of ['utc','tzg','state','location','city','timeZoneId','timeZoneLabel'])
      if(next[k]==null||next[k]==='')next[k]=prior[k];canonicalRoster.set(name,next);}
    else for(const k of ['utc','tzg','state','location','city','timeZoneId','timeZoneLabel'])
      if((prior[k]==null||prior[k]==='')&&next[k]!=null&&next[k]!=='')prior[k]=next[k];
  }
  for(const [name,status] of managed.overrides){
    if(publicExcluded(name))continue;
    const row=canonicalRoster.get(name)??{name,profileName:name,canonicalName:name,sourceName:name};
    row.status=status;
    canonicalRoster.set(name,row);
    R.byName[name]=row;
  }
  R.rows=[...canonicalRoster.values()];
  for(const name of Object.keys(R.byName||{})){
    const canonicalName=resolve(R.byName[name]?.profileName||name);
    if(managed.overrides.has(canonicalName)){
      if(Object.hasOwn(managed.aliases,name)&&managed.aliases[name]!==historicalAliases[name])delete R.byName[name];
      else R.byName[name]={...R.byName[name],status:managed.overrides.get(canonicalName)};
    }
  }
  for(const name of Object.keys(R.byName||{}))
    if(publicExcluded(name)||publicExcluded(R.byName[name]?.canonicalName))delete R.byName[name];
  for(const name of Object.keys(D.aliasMap||{}))if(publicExcluded(name)||publicExcluded(D.aliasMap[name]))delete D.aliasMap[name];
  D.members=D.members.filter(m=>!publicExcluded(m.name));
  for(const prop of ['currentAv2','currentAvengers','currentAvengersStars','preSpaceOct16','historicalSparkFloors'])
    if(Array.isArray(S[prop]))S[prop]=S[prop].filter(r=>!publicExcluded(r.name)&&!publicExcluded(r.profileName));
  const memberMap=new Map();for(const m of D.members){const name=resolve(m.name);if(!memberMap.has(name))memberMap.set(name,{...m,name});}
  // Current roster authority is applied only to current status, not past events.
  for(const r of R.rows||[]){const name=resolve(r.profileName||r.name);if(memberMap.has(name))memberMap.get(name).status=r.status;}
  for(const [name,status] of managed.overrides){if(!publicExcluded(name))memberMap.set(name,{...memberMap.get(name),name,status});}
  // Game "All time" clan Sparks reset when a player moves between clans.
  // Screenshots are per-clan contribution balances, NOT account lifetime totals.
  // Keep old-clan evidence on the canonical player when the member transfers.
  const snapshots={};
  const sources=[
    ...(S.currentAvengers||[]).map(r=>({...r,clan:'AVENGERS',beforeDate:'2026-09-30',snapshotLabel:'2026-09-29'})),
    ...(S.currentAv2||[]).map(r=>({...r,clan:'AV-2',beforeDate:'2026-10-16',snapshotLabel:'2026-10-15'})),
    ...(S.preSpaceOct16||[]).map(r=>({...r,clan:'AVENGERS'})),
    ...(S.historicalSparkFloors||[]).map(r=>({...r,clan:r.clan||'AVENGERS'}))
  ];
  for(const r of sources){
    if(r.allTimeSparks==null)continue;
    const name=resolve(r.profileName||r.name);
    (snapshots[name]??=[]).push({
      amount:Number(r.allTimeSparks),clan:r.clan,beforeDate:r.beforeDate,
      label:r.snapshotLabel||'',sourceName:r.name,
      ...(r.stintId?{stintId:r.stintId}:{}),
      ...(r.stintStart?{stintStart:r.stintStart}:{})
    });
  }
  const fixed=JSON.parse(fs.readFileSync(path.join(root,'data/sparks-prior-to-logging-2026-10-16.json'),'utf8'));
  const priorToLogging={...fixed.amounts};
  for(const n of Object.keys(priorToLogging))if(publicExcluded(n))delete priorToLogging[n];
  // Re-key existing frozen Sparks if present. Never change the amount.
  if(Object.hasOwn(priorToLogging,'AV-Zolika.x.Kira')){
    assert(!Object.hasOwn(priorToLogging,boss)||priorToLogging[boss]===priorToLogging['AV-Zolika.x.Kira'],'Conflicting frozen Sparks aliases for Zolika');
    priorToLogging[boss]=priorToLogging['AV-Zolika.x.Kira'];
    delete priorToLogging['AV-Zolika.x.Kira'];
  }
  // Screenshots remain provenance only. Historical Sparks are frozen on
  // approval and are never recalculated after new events or clan transfers.
  for(const name of Object.keys(priorToLogging)){
    const target=resolve(name);
    if(target===canonical(name,historicalAliases)||!managed.overrides.has(target))continue;
    priorToLogging[target]=(priorToLogging[target]||0)+priorToLogging[name];
    delete priorToLogging[name];
  }
  rehomeVerifiedAv2FlashRows(ledger);
  const p=project(ledger,{aliases,members:[...memberMap.values()].map(m=>({name:m.name,status:m.status})),snapshots,priorToLogging,arenaStart:D.meta.arenaStart});
  const metrics=require('../event-reward-metrics.js');
  for(const person of p.people)person.effort=Object.fromEntries(['piggy','space','flash'].map(kind=>[kind,metrics.summarize(person.history.filter(r=>r.kind===kind))]));
  const activeEvents=p.events.filter(e=>e.status!=='revoked');
  for(const kind of ['piggy','space']){
    const X=D[kind],field=kind==='piggy'?'lines':'yearsB',events=activeEvents.filter(e=>e.kind===kind);
    X.events={};X.history={};X.latestPBs=[];X.latestNewMembers=[];
    X.historicalIncompleteDates=Object.fromEntries(events.filter(e=>e.status==='partial').map(e=>[e.date,e.metadata?.coverageNote||legacy.AVENGERS_DATA[kind].historicalIncompleteDates?.[e.date]||'Partial final-result coverage; only observed results are included.']));
    for(const e of events){
      if(e.revision>1){delete X.historicalRewardTotals?.[e.date];delete X.historicalPotTotals?.[e.date];}
      X.events[e.date]=e.rows.map(r=>({...r.metadata,name:r.player,username:r.player,status:memberMap.get(r.player)?.status||'Inactive',
        [field]:r.score,...(kind==='space'?{years:r.score===null?null:r.score*1e9}:{}),sparks:r.sparks,stars:r.stars,clan:r.clan||'Unknown',eventClan:r.clan||'Unknown',partial:e.status==='partial'}));
      for(const r of X.events[e.date]){const h=X.history[r.name]||[];h.push({...r,date:e.date,code:e.date.replaceAll('-','').slice(2)});X.history[r.name]=h;}
    }
    const latest=events.at(-1)?.date||null;D.meta[kind==='piggy'?'latestPiggy':'latestSpace']=latest;
    X.overall=[];
    for(const person of p.people){
      const s=person.kinds[kind],rows=(X.history[person.name]||[]).filter(r=>r[field]!==null&&r[field]>0);
      if(!rows.length)continue;
      const arena=rows.filter(r=>r.date>=D.meta.arenaStart),year=rows.filter(r=>r.date>='2026-01-01'&&r.date<'2027-01-01');
      const before=rows.filter(r=>r.date<latest),previous=before.length?Math.max(...before.map(r=>r[field])):0;
      const base={name:person.name,status:person.status,pb:s.pb,prevPB:previous,oldPB:previous,improvement:previous>0?(s.pb-previous)/previous:0,
        totalStars:sum(rows,'stars'),totalSparks:sum(rows,'sparks'),eventsPlayed:rows.length,avgLast3:s.last3};
      if(kind==='piggy')Object.assign(base,{totalLines:sum(rows,'lines'),avg2026:s.year2026Average||0,avgArena:s.arenaAverage||0,
        avgStars2026:average(year.map(r=>r.stars||0)),avgSparks2026:average(year.map(r=>r.sparks||0)),
        avgStarsArena:average(arena.map(r=>r.stars||0)),avgSparksArena:average(arena.map(r=>r.sparks||0))});
      else Object.assign(base,{totalYears:sum(rows,'yearsB'),avgYears:s.average||0,avgStars:average(rows.map(r=>r.stars||0)),avgSparks:average(rows.map(r=>r.sparks||0)),pbYears:s.pb});
      X.overall.push(base);
      const transition=s.pbs.find(r=>r.date===latest),current=rows.find(r=>r.date===latest);
      if(current&&transition?.firstClanRecorded)X.latestNewMembers.push({name:person.name,score:current[field],clan:current.clan,status:person.status});
      else if(current&&transition?.newPB)X.latestPBs.push({name:person.name,score:current[field],previous:transition.previousPB,improvement:transition.improvement,clan:current.clan,status:person.status});
    }
    X.overall.sort((a,b)=>b.pb-a.pb).forEach((r,i)=>r.pbRank=i+1);
    X.overall.slice().sort((a,b)=>(kind==='piggy'?b.avgArena-a.avgArena:b.avgYears-a.avgYears)).forEach((r,i)=>r.avgRank=i+1);
    X.latestPBs.sort((a,b)=>b.improvement-a.improvement);
    X.clanTrend=events.filter(e=>e.date>=D.meta.arenaStart).map(e=>{const rs=X.events[e.date].filter(r=>r.clan==='AVENGERS'&&r[field]>0);return {date:e.date,total:sum(rs,field),avg:average(rs.map(r=>r[field])),stars:sum(rs,'stars'),sparks:sum(rs,'sparks'),players:rs.length};}).filter(r=>r.players);
  }
  K.months=activeEvents.filter(e=>e.kind==='kraken').map(e=>({key:e.metadata?.monthKey||e.id.split('|')[1],label:e.metadata?.monthLabel||e.date,date:e.date}));
  K.players=p.people.filter(person=>person.kinds.kraken.eventsRecorded>0).map(person=>{
    const hist=person.history.filter(r=>r.kind==='kraken'),s=person.kinds.kraken;
    const months=Object.fromEntries(K.months.map(m=>[m.key,hist.find(h=>h.eventId==='kraken|'+m.key)?.score||0]));
    const best=hist.find(r=>r.score===s.pb);
    return {...months,name:person.name,status:person.status,pb:s.pb||0,pbMonth:K.months.find(m=>'kraken|'+m.key===best?.eventId)?.label||'',avg:s.average||0,last3:s.last3||0,
      totalSparks:person.categories.kraken.sparks,pbCheck:months.oct===s.pb,rankingScore:(s.pb||0)+(s.last3||0)};
  });
  K.octEventRows=(activeEvents.find(e=>e.id==='kraken|oct')?.rows||[]).map(r=>({name:r.player||'Unassigned account',unassigned:!r.player,clan:r.clan||'Unknown',damage:r.score,sparks:r.sparks,eventDate:'2026-10-11'}));
  K.octEventTotals=Object.fromEntries(['AVENGERS','AV-2'].map(c=>{const rs=K.octEventRows.filter(r=>r.clan===c);return[c,{date:'2026-10-11',players:rs.length,damage:sum(rs,'damage'),sparks:sum(rs,'sparks')}]}));
  D.members=p.people.map(person=>({...memberMap.get(person.name),name:person.name,status:person.status,
    piggyPB:person.kinds.piggy.pb||0,spacePB:person.kinds.space.pb||0,krakenPB:person.kinds.kraken.pb||0,
    piggyAvg:person.kinds.piggy.arenaAverage||0,spaceAvg:person.kinds.space.arenaAverage||0,krakenAvg:person.kinds.kraken.average||0,krakenAvgL3:person.kinds.kraken.last3||0,
    krakenPBMonth:K.players.find(r=>r.name===person.name)?.pbMonth||'',rankingScore:(person.kinds.kraken.pb||0)+(person.kinds.kraken.last3||0),
    ratingPB:person.ratingPB,ratingAvg:person.ratingAvg,ratingTotal:person.ratingTotal,
    ratingBonus:person.ratingBonus,ratingAdjusted:person.ratingAdjusted,ratingCrowns:person.ratingCrowns,
    ratingMetrics:person.ratingMetrics,ratingPoints:person.ratingPoints,eventsPlayed:person.earned.events,totalSparks:person.earned.sparks}));
  // 2026-11-02: Only council-confirmed she/her identities; never infer pronouns
  // from names, avatars, clans, locations, or historical results.
  const pronounSource=JSON.parse(fs.readFileSync(path.join(root,'data/member-pronouns-2026-11-02.json'),'utf8'));
  const sheHer=new Set(pronounSource.sheHer.map(resolve));
  if(!rosterChanges.changes.some(change=>change.kind==='link'))
    assert.equal(sheHer.size,pronounSource.sheHer.length,'Verified pronoun source must have unique canonical members');
  const assigned=new Set();
  for(const m of D.members){
    if(sheHer.has(m.name)){m.pronouns='she/her';assigned.add(m.name);}
  }
  assert.deepEqual([...assigned].sort(),[...sheHer].sort(),'All verified pronoun members must resolve to an existing canonical profile');
  D.meta.eventProjectionVersion=p.version;D.meta.latestResult=activeEvents.at(-1)?.date||null;D.meta.source='Approved Event Ledger';D.aliasMap=aliases;
  const flashSetIds=numberedFlashSetIds(activeEvents);
  const F={...copy(legacy.AVENGERS_PIGGY_FLASH_DATA),events:activeEvents.filter(e=>e.kind==='flash').map(e=>({...e.metadata,...(flashSetIds.has(e.id)?{setId:flashSetIds.get(e.id)}:{}),id:e.id.slice(6),date:e.date,complete:e.status==='final',entries:e.rows.map(r=>({...r.metadata,name:r.player,lines:r.score,sparks:r.sparks,stars:r.stars,clan:r.clan||'Unknown'}))}))};
  const breakdowns=Object.fromEntries(p.people.map(person=>{
    const c=person.categories,kraken=person.history.filter(r=>r.kind==='kraken'),oct=kraken.filter(r=>r.eventId==='kraken|oct'),june=kraken.filter(r=>r.eventId==='kraken|june'&&r.estimatedSparks),historic=kraken.filter(r=>r.estimatedSparks);
    return [person.name,{piggySparks:c.piggy.sparks,spaceSparks:c.space.sparks,flashSparks:c.flash.sparks,krakenSparks:c.kraken.sparks,eventLoggedSparks:person.earned.sparks,
      screenshotGap:person.screenshotGap,loggedAtSnapshot:person.loggedAtSnapshot,
      snapshotBreakdown:person.snapshotBreakdown,
      krakenHistoricalSparks:sum(historic,'sparks'),krakenOctoberSparks:sum(oct,'sparks'),krakenJuneReconstructedSparks:sum(june,'sparks'),
      piggyStars:c.piggy.stars,spaceStars:c.space.stars,flashStars:c.flash.stars,krakenStars:null,loggedStars:person.earned.stars,knownStars:person.earned.stars,
      piggyEvents:c.piggy.events,spaceEvents:c.space.events,flashEvents:c.flash.events,krakenEvents:c.kraken.events,totalEvents:person.earned.events,
      unknownSparks:person.earned.unknownSparks,unknownStars:person.earned.unknownStars,eventBackedBaseFloor:c.piggy.sparks+c.space.sparks,directRewardFloor:c.piggy.sparks+c.space.sparks,baseSupplementSparks:0}];
  }));
  const leagues=p.leagues.slice().reverse().map(period=>{
    const events=activeEvents.filter(e=>e.date>=period.start&&e.date<=period.end),people=new Map(),ids=new Set();
    for(const e of events)for(const r of e.rows){
      const clan=r.clan||'Unknown',key=clan+'|'+(r.player||r.sourceIdentity);ids.add(e.id+'|'+clan);
      const rec=people.get(key)||{name:r.player||'Unassigned account',clan,flashSparks:0,piggySparks:0,spaceSparks:0,krakenSparks:0,flashStars:0,piggyStars:0,spaceStars:0,sparkKnown:0,starKnown:0,missing:0,estimatedKraken:0,events:0};
      rec[e.kind+'Sparks']+=r.sparks||0;if(e.kind!=='kraken')rec[e.kind+'Stars']+=r.stars||0;
      if(r.sparks!==null)rec.sparkKnown++;if(e.kind!=='kraken'&&r.stars!==null)rec.starKnown++;
      if(r.sparks===null||(e.kind!=='kraken'&&r.stars===null))rec.missing++;
      if(e.kind==='kraken'&&r.estimatedSparks)rec.estimatedKraken+=r.sparks||0;
      rec.events++;people.set(key,rec);
    }
    const rows=[...people.values()].map(r=>({...r,effort:Object.fromEntries(['piggy','space','flash'].map(kind=>[kind,metrics.summarize(events.filter(e=>e.kind===kind).flatMap(e=>e.rows).filter(x=>x.player===r.name&&x.clan===r.clan))])),sparks:r.flashSparks+r.piggySparks+r.spaceSparks+r.krakenSparks,stars:r.flashStars+r.piggyStars+r.spaceStars}));
    return {...period,kraken:events.find(e=>e.kind==='kraken')?.metadata?.monthKey,rows,eventCount:ids.size,memberEventCount:rows.reduce((s,r)=>s+r.events,0),gaps:rows.reduce((s,r)=>s+r.missing,0),estimates:rows.filter(r=>r.estimatedKraken>0).length,
      partialEventIds:events.filter(e=>e.status==='partial').map(e=>e.id).sort(),
      unknownClanRows:events.reduce((sum,e)=>sum+e.rows.filter(r=>r.clan===null).length,0)};
  });
  for(const person of p.people){const b=breakdowns[person.name];b.effort=person.effort;assert(Math.abs(b.eventLoggedSparks-b.piggySparks-b.spaceSparks-b.flashSparks-b.krakenSparks)<0.001);}
  return {projection:p,ledger,review:migration.review,breakdowns,leagues,globals:{AVENGERS_DATA:D,AVENGERS_KRAKEN_DATA:K,AVENGERS_PIGGY_FLASH_DATA:F,
    AVENGERS_SPARKS_SNAPSHOT:S,AVENGERS_MEMBER_TIMEZONES:R,AVENGERS_DISCORD_UTC_ROSTER:copy(legacy.AVENGERS_DISCORD_UTC_ROSTER),AVENGERS_KRAKEN_ROSTER_SNAPSHOT:copy(legacy.AVENGERS_KRAKEN_ROSTER_SNAPSHOT)}};
}
module.exports={create};
if(require.main===module){const r=create();console.log(JSON.stringify({version:r.projection.version,events:r.ledger.events.length,people:r.projection.people.length,review:r.review,coverage:r.projection.coverage},null,2));}
