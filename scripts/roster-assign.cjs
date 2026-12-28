#!/usr/bin/env node
'use strict';
// Keep roster assignments in step with who races for which clan (leader rule 2026-12-25).
//   node scripts/roster-assign.cjs                    plan: moves, and who had no result
//   node scripts/roster-assign.cjs --apply            write the moves (data/roster-assignments.json)
//   node scripts/roster-assign.cjs --set "NAME" AVENGERS|AV-2|AV-3|left    the leader's own answer
// Never marks anybody as gone by itself: being absent is a question, not a move.
const fs=require('node:fs'),path=require('node:path');
const FILE='data/roster-assignments.json';
const STATUS={AVENGERS:'Active','AV-2':'AV2','AV-3':'AV3',left:'Inactive'},LABEL={Active:'AVENGERS',AV2:'AV-2',AV3:'AV-3',Inactive:'left / inactive'};
const CLAN_SIZE=50;       // the game allows 50 members in a clan
const FULL_ENOUGH=45;     // below this, too many screenshots are missing to ask about absences
const QUIET_DAYS=30;      // AV-2 screenshots are sparse, so only ask after a month of silence
const LAST_UNDATED=44,EDITS_BEFORE='2026-12-16'; // owner edits 1-44 carry no date; all were made by this day
const day=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
const gap=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
function validateAssignments(file){
  const need=(ok,m)=>{if(!ok)throw Error('roster-assignments: '+m);};
  need(file?.schemaVersion===1&&Array.isArray(file.moves),'bad file');
  let last=0;
  for(const m of file.moves){
    need(typeof m.name==='string'&&m.name.trim()===m.name&&m.name,'bad name');
    need(Object.values(STATUS).includes(m.status),'bad status for '+m.name);
    need(Number.isInteger(m.afterRevision)&&m.afterRevision>=44&&m.afterRevision>=last,'bad revision for '+m.name);last=m.afterRevision;
    need(day(m.date),'bad date for '+m.name);
    need(m.basis==='leader'||(m.basis==='raced'&&typeof m.event==='string'),'bad basis for '+m.name);
    need(m.basis==='leader'||!['Inactive','AV3'].includes(m.status),'only the leader can mark '+m.name+' as gone or in AV-3');
  }
  return file;
}
function interleave(changes,moves){
  const out=[],op=m=>({kind:'status',name:m.name,status:m.status});
  changes.forEach((c,i)=>{out.push(c);for(const m of moves)if(m.afterRevision===i+1)out.push(op(m));});
  // Preview builds may use fewer owner edits than the file the moves were made on.
  for(const m of moves)if(m.afterRevision>changes.length&&changes.length>=44)out.push(op(m));
  return out;
}
function plan(release,{rosterChanges,assignments,watch,today}){
  const {projection:P}=release,aliases=release.globals.AVENGERS_DATA.aliasMap;
  const {resolve}=require('../server/roster-changes.cjs');
  const events=P.events.filter(e=>e.status!=='revoked'),people=new Map(P.people.map(p=>[p.name,p.status]));
  // Kraken line-ups mix the clans on purpose, so Kraken never moves anybody.
  // An AV-2 Flash pool only names its week, so it counts from that week's Monday.
  const dated=e=>e.metadata?.pool==='av2-week'?addDays(e.metadata.poolWeek||e.date,-4):e.date;
  const races=events.filter(e=>['space','piggy'].includes(e.kind)).map(e=>({id:e.id,date:e.date,
      av:new Set(e.rows.filter(r=>r.clan==='AVENGERS'&&r.player).map(r=>r.player)),all:new Set(e.rows.map(r=>r.player))}))
    .filter(e=>e.av.size>=FULL_ENOUGH).sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
  const latest=new Map(),seen=new Map();
  for(const e of events)for(const r of e.rows){
    if(!r.player)continue;
    if(!seen.has(r.player)||e.date>seen.get(r.player).date)seen.set(r.player,{date:e.date,clan:r.clan,event:e.id});
    if(e.kind==='kraken')continue;
    const d=dated(e),old=latest.get(r.player);
    if(!old||d>old.date)latest.set(r.player,{date:d,clans:new Set([r.clan]),event:e.id});
    else if(d===old.date)old.clans.add(r.clan);
  }
  // The leader's last word on each name, from the roster editor or an answer to a question.
  const word=new Map(),note=(name,date)=>{const n=resolve(name,aliases);if(!word.has(n)||date>word.get(n))word.set(n,date);};
  // An undated later edit counts as today's, so it can never be overruled by an older race.
  rosterChanges.changes.forEach((c,i)=>{if(c.kind!=='link')note(c.name,c.on||(i<LAST_UNDATED?EDITS_BEFORE:today));});
  for(const m of assignments.moves)if(m.basis==='leader')note(m.name,m.date);
  const moves=[],unsure=[];
  for(const [name,l] of latest){
    const now=people.get(name);if(!now||gap(l.date,today)>21)continue;
    if(l.clans.size>1){unsure.push(name+' raced for both clans on '+l.date);continue;}
    const clan=[...l.clans][0],status=STATUS[clan];
    if(!status||now===status)continue;
    // Filled in for AVENGERS, then absent from a later race with all 50 places
    // taken by others: no longer in AVENGERS, so that older race moves nobody.
    if(clan==='AVENGERS'&&races.some(r=>r.date>l.date&&r.av.size>=CLAN_SIZE&&!r.av.has(name)))continue;
    if(word.has(name)&&l.date<=word.get(name)){
      if(l.date===word.get(name))unsure.push(name+' raced for '+clan+' on '+l.date+', the same day the leader set '+LABEL[now]);
      continue;
    }
    moves.push({name,from:now,status,afterRevision:rosterChanges.revision,date:l.date,basis:'raced',event:l.event});
  }
  moves.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
  const after=new Map(people);for(const m of moves)after.set(m.name,m.status);
  // Who is on the AVENGERS list but was not in the latest well-covered race?
  const race=races[0]||null,full=!!race&&race.av.size>=CLAN_SIZE;
  const newcomers=(watch?.players||[]).filter(p=>p.status==='watching'&&race&&race.all.has(p.name)).map(p=>p.name);
  const missing=!race||gap(race.date,today)>7?[]:[...after].filter(([n,s])=>s==='Active'&&!race.all.has(n))
    .filter(([n])=>!word.has(n)||word.get(n)<race.date)
    // Raced somewhere after that event: clearly still around.
    .filter(([n])=>!(latest.get(n)?.date>race.date))
    .map(([name])=>{let run=0;for(const e of races){if(e.all.has(name))break;run++;}
      return {name,lastSeen:seen.get(name)?.date||null,lastEvent:seen.get(name)?.event||null,inARow:run};}).sort((a,b)=>b.inARow-a.inARow||a.name.localeCompare(b.name));
  const quiet=[...after].filter(([n,s])=>s==='AV2'&&(!seen.has(n)||gap(seen.get(n).date,today)>=QUIET_DAYS)&&!(word.has(n)&&gap(word.get(n),today)<QUIET_DAYS))
    .map(([name])=>({name,lastSeen:seen.get(name)?.date||null})).sort((a,b)=>String(a.lastSeen).localeCompare(String(b.lastSeen))||a.name.localeCompare(b.name));
  const size=s=>[...after.values()].filter(x=>x===s).length;
  return {moves,unsure,race:race&&{id:race.id,date:race.date,count:race.av.size,full},missing,newcomers,quiet,sizes:{AVENGERS:size('Active'),'AV-2':size('AV2'),'AV-3':size('AV3')}};
}
function report(p){
  const out=['ROSTER MOVES (by the clan they last raced for)',...(p.moves.map(m=>'  '+m.name+': '+LABEL[m.from]+' -> '+LABEL[m.status]+' ('+m.event+')'))];
  if(!p.moves.length)out.push('  none');
  if(p.unsure.length)out.push('','NOT MOVED, UNCLEAR',...p.unsure.map(x=>'  '+x));
  out.push('','After this: '+p.sizes.AVENGERS+' AVENGERS, '+p.sizes['AV-2']+' AV-2, '+p.sizes['AV-3']+' AV-3 (the game allows '+CLAN_SIZE+' each)');
  if(p.missing.length)out.push('','NO RESULT (the bot asks the leader by DM; do not ask again): on the AVENGERS list but not in '+p.race.id+' ('+p.race.count+' raced)',
    p.race.full?'  That race had a full '+CLAN_SIZE+', so they were not in AVENGERS that day: in AV-2 now, or left both clans?'
      :'  No-show, left the clans, or just a missing screenshot?',
    ...p.missing.map(m=>'  '+m.name+' - last seen '+(m.lastSeen?m.lastSeen+' ('+m.lastEvent+')':'never')+(m.inARow>1?', missing '+m.inARow+' races in a row':'')),
    ...(p.newcomers.length?['  New names in that race: '+p.newcomers.join(', ')+'. Is one of them a missing member under a new name?']:[]));
  if(p.quiet.length)out.push('','NO RESULT (the bot asks the leader by DM; do not ask again): AV-2 members with no result of any kind for '+QUIET_DAYS+'+ days',...p.quiet.map(m=>'  '+m.name+' - last seen '+(m.lastSeen||'never')));
  return out.join('\n');
}
module.exports={validateAssignments,interleave,plan,report,STATUS};
if(require.main===module){
  try{
    const {create}=require('./create-site-release.cjs'),{root}=require('./load-site-data.cjs');
    const args=process.argv.slice(2),read=n=>JSON.parse(fs.readFileSync(path.join(root,'data',n),'utf8'));
    const today=args.find(a=>a.startsWith('--today='))?.slice(8)||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago'}).format(new Date());
    if(!day(today))throw Error('Bad --today date.');
    const assignments=validateAssignments(read('roster-assignments.json')),rosterChanges=read('roster-changes.json'),release=create();
    const save=moves=>{const next=validateAssignments({...assignments,moves:assignments.moves.concat(moves)});create({assignments:next});
      fs.writeFileSync(path.join(root,FILE),JSON.stringify(next,null,2)+'\n');};
    if(args[0]==='--set'){
      const status=STATUS[args[2]];if(!args[1]||!status)throw Error('Usage: --set "NAME" AVENGERS|AV-2|AV-3|left');
      const {resolve}=require('../server/roster-changes.cjs'),name=resolve(args[1],release.globals.AVENGERS_DATA.aliasMap);
      const person=release.projection.people.find(p=>p.name.toLowerCase()===name.toLowerCase());
      if(!person)throw Error('No member is called '+args[1]+'.');
      save([{name:person.name,status,afterRevision:rosterChanges.revision,date:today,basis:'leader'}]);
      console.log(person.name+' is now '+LABEL[status]+' (leader).');
    }else if(args.every(a=>a==='--apply'||a.startsWith('--today='))){
      const p=plan(release,{rosterChanges,assignments,watch:read('new-player-watch.json'),today});
      console.log(report(p));
      if(args.includes('--apply')&&p.moves.length){save(p.moves.map(({from,...m})=>m));console.log('\nAPPLIED '+p.moves.length+' move(s) to '+FILE);}
      else if(!args.includes('--apply'))console.log('\nPLAN ONLY. Re-run with --apply to write the moves.');
    }else throw Error('Usage: [--apply] | --set "NAME" AVENGERS|AV-2|AV-3|left');
  }catch(e){console.error(e.message);process.exitCode=1;}
}
