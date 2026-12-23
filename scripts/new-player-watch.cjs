#!/usr/bin/env node
'use strict';
// Follow up on players published as new (leader rule 2026-12-22).
//   node scripts/new-player-watch.cjs --list [--today=YYYY-MM-DD]
//   node scripts/new-player-watch.cjs --rename "NEW NAME" "EXISTING PLAYER"
//   node scripts/new-player-watch.cjs --undo "NEW NAME"
//   node scripts/new-player-watch.cjs --expire [--today=YYYY-MM-DD]
// Writes only data/new-player-watch.json. Never reads or sends Discord messages.
const fs=require('node:fs'),path=require('node:path');
const {create}=require('./create-site-release.cjs');
const {root}=require('./load-site-data.cjs');
const {validateWatch,makeResolver,WATCH_DAYS}=require('./player-identity.cjs');
const age=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/86400000);
const find=(watch,name)=>watch.players.find(p=>p.name.toLowerCase()===String(name).trim().toLowerCase());
function rename(watch,newName,existing,{baseline,today}){
  const entry=find(watch,newName);
  if(!entry)throw Error(newName+' is not on the new-player list.');
  if(entry.status==='renamed')throw Error(entry.name+' is already linked to '+entry.renamedFrom+'.');
  const resolver=makeResolver({people:baseline.projection.people,aliases:baseline.globals.AVENGERS_DATA.aliasMap,events:baseline.ledger.events});
  const target=resolver.resolve(existing).player;
  if(!target)throw Error('No existing player matches '+existing+' exactly.');
  if(target===entry.name)throw Error('That is the same profile.');
  // Two results in one event are two people, whatever anyone says.
  const clash=baseline.ledger.events.find(e=>e.status!=='revoked'&&e.metadata?.pool!=='av2-week'&&
    e.rows.some(r=>r.player===entry.name)&&e.rows.some(r=>r.player===target));
  if(clash)throw Error(entry.name+' and '+target+' both have a result in '+clash.id+', so they are two different players.');
  return {target,watch:validateWatch({...watch,players:watch.players.map(p=>p===entry?{...p,status:'renamed',renamedFrom:target,resolvedOn:today}:p)})};
}
function undo(watch,newName,{today}){
  const entry=find(watch,newName);
  if(!entry)throw Error(newName+' is not on the new-player list.');
  const {renamedFrom,...rest}=entry;
  return validateWatch({...watch,players:watch.players.map(p=>p===entry?{...rest,status:'confirmed-new',resolvedOn:today}:p)});
}
function expire(watch,today){
  return validateWatch({...watch,players:watch.players.map(p=>p.status==='watching'&&age(p.firstSeen,today)>WATCH_DAYS?
    {...p,status:'confirmed-new',resolvedOn:today}:p)});
}
module.exports={rename,undo,expire,age};
if(require.main===module){
  try{
    const args=process.argv.slice(2),file=path.join(root,'data/new-player-watch.json');
    const today=args.find(a=>a.startsWith('--today='))?.slice(8)||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago'}).format(new Date());
    const watch=validateWatch(JSON.parse(fs.readFileSync(file,'utf8')));
    const save=(next)=>{create({newPlayers:next});fs.writeFileSync(file,JSON.stringify(next,null,2)+'\n');};
    if(args[0]==='--list'){
      const open=watch.players.filter(p=>p.status==='watching');
      console.log(open.length?open.map(p=>p.name+' | '+p.clan+' | first seen '+p.firstSeen+' ('+p.firstEvent+') | '+Math.max(0,WATCH_DAYS-age(p.firstSeen,today))+' days left'+(p.similar?' | similar to '+p.similar.join(', '):'')).join('\n'):'Nobody on the watch list.');
    }else if(args[0]==='--rename'&&args[1]&&args[2]){
      const r=rename(watch,args[1],args[2],{baseline:create(),today});save(r.watch);
      console.log(args[1]+' is now part of '+r.target+'.');
    }else if(args[0]==='--undo'&&args[1]){save(undo(watch,args[1],{today}));console.log(args[1]+' is a separate player again.');}
    else if(args[0]==='--expire'){const next=expire(watch,today);save(next);
      console.log(next.players.filter((p,i)=>p.status!==watch.players[i].status).map(p=>p.name+' confirmed as a new player.').join('\n')||'Nothing to confirm.');}
    else throw Error('Usage: --list | --rename "NEW NAME" "EXISTING PLAYER" | --undo "NEW NAME" | --expire');
  }catch(e){console.error(e.message);process.exitCode=1;}
}
