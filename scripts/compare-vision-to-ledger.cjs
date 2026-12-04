#!/usr/bin/env node
'use strict';
// SHADOW CHECK (leader 2026-11-30): compare machine-read screenshot rows
// (private Neon source_parses) with the rows actually published on the site for
// the same original image SHA-256s. Read-only: writes nothing, approves nothing.
//
// Usage: node scripts/compare-vision-to-ledger.cjs parses.json [--since=YYYY-MM-DD]
// parses.json = array of {channel_key,image_sha256,parsed} rows exported from
// avengers_results_private.source_parses WHERE status='parsed'.
const fs=require('node:fs');
const {create}=require('./create-site-release.cjs');
const {canonical}=require('./event-projection-core.cjs');
const {matchExistingAv2Identity}=require('./assemble-result-review.cjs');
const {parsePrintedScore}=require('../server/printed-result-score.cjs');

function compare(parses,{events,aliases,knownPlayers,since='0000-00-00'}){
  const bySha=new Map();
  for(const e of events){
    if(e.date<since)continue;
    for(const s of e.sources||[]){
      const m=/^reviewed-image-sha256:([a-f0-9]{64})$/.exec(s);
      if(m){if(bySha.has(m[1])&&bySha.get(m[1])?.id!==e.id)bySha.set(m[1],null);else if(!bySha.has(m[1]))bySha.set(m[1],e);}
    }
  }
  // Display spellings already accepted on the site (sourceDisplayName -> player),
  // kept only when one spelling maps to exactly one player.
  const seen=new Map();
  for(const e of events)for(const r of e.rows||[]){
    const d=r.metadata?.sourceDisplayName;if(!d||!r.player)continue;
    const k=d.trim().toLowerCase(),set=seen.get(k)||new Set();set.add(r.player);seen.set(k,set);
  }
  const lower=new Map();
  for(const p of knownPlayers){const k=p.toLowerCase();lower.set(k,lower.has(k)?null:p);}
  const resolve=(name)=>{
    const a=canonical(name,aliases);
    if(knownPlayers.includes(a))return a;
    const b=matchExistingAv2Identity(name,aliases,knownPlayers);
    if(knownPlayers.includes(b))return b;
    const d=seen.get(name.trim().toLowerCase());
    if(d&&d.size===1)return [...d][0];
    return lower.get(a.toLowerCase())||null;
  };
  const perEvent=new Map();
  let unmatchedImages=0,nonFinal=0,excludedOtherClanRows=0,unresolvedClanRows=0;
  for(const p of parses){
    const out=typeof p.parsed==='string'?JSON.parse(p.parsed):p.parsed;
    if(!out)continue;
    if(out.classification!=='final-claim'){nonFinal++;continue;}
    const e=bySha.get(p.image_sha256);
    if(!e){unmatchedImages++;continue;}
    const bucket=perEvent.get(e.id)||{event:e,rows:[],hashes:new Set()};
    bucket.hashes.add(p.image_sha256);
    for(const r of out.rows){
      const tag=String(r.clanTag||'').trim().toUpperCase();
      if(!tag){unresolvedClanRows++;continue;}
      if(!['AVENGERS','AV-2'].includes(tag)){excludedOtherClanRows++;continue;}
      if(e.kind==='flash'&&(e.id.endsWith('|av2pool')?tag!=='AV-2':tag!=='AVENGERS')){excludedOtherClanRows++;continue;}
      const printed=parsePrintedScore(r.scoreText,e.kind);
      const score=printed===null?null:e.kind==='space'?printed/1e9:printed;
      if(e.kind==='flash'&&score===1)continue;
      bucket.rows.push({...r,score,clanTag:tag,sha:p.image_sha256});
    }
    perEvent.set(e.id,bucket);
  }
  const report=[];
  for(const {event,rows,hashes} of perEvent.values()){
    const pool=event.id.endsWith('|av2pool');
    const published=event.rows.filter(r=>r.player);
    let exact=0;const mismatches=[],unknownNames=[],extra=[];
    const matchedPublished=new Set(),exactPublished=new Set();
    for(const r of rows){
      const player=resolve(r.name);
      if(!player){unknownNames.push({name:r.name,rank:r.rank,score:r.score,imageSha256:r.sha});continue;}
      const candidates=published.filter(x=>x.player===player&&x.clan===r.clanTag&&
        (!pool||x.metadata?.sourceImageSha256===r.sha));
      if(!candidates.length){extra.push({player,rank:r.rank,score:r.score,stars:r.stars,sparks:r.sparks,imageSha256:r.sha});continue;}
      const hit=candidates.find(x=>x.score===r.score&&(x.stars===null||x.stars===r.stars)&&
        (x.sparks===null||x.sparks===r.sparks));
      if(hit){if(!exactPublished.has(hit)){exact++;exactPublished.add(hit);}matchedPublished.add(hit);continue;}
      const x=candidates[0];
      matchedPublished.add(x);
      mismatches.push({player,site:{score:x.score,stars:x.stars,sparks:x.sparks},
        read:{score:r.score,stars:r.stars,sparks:r.sparks}});
    }
    const covered=published.filter(x=>hashes.has(x.metadata?.sourceImageSha256));
    const missed=covered.filter(x=>!matchedPublished.has(x)).map(x=>x.player);
    report.push({eventId:event.id,publishedRows:published.length,sourceCoveredRows:covered.length,readRows:rows.length,
      exactMatches:exact,mismatches,unknownNames,readButNotPublished:extra,
      publishedButNotRead:[...new Set(missed)]});
  }
  report.sort((a,b)=>a.eventId.localeCompare(b.eventId));
  const totals=report.reduce((t,r)=>({published:t.published+r.publishedRows,
    exact:t.exact+r.exactMatches,mismatched:t.mismatched+r.mismatches.length}),
    {published:0,exact:0,mismatched:0});
  return {mode:'shadow-read-only',nonFinalImages:nonFinal,imagesNotOnSite:unmatchedImages,excludedOtherClanRows,unresolvedClanRows,
    totals:{...totals,exactRate:totals.published?+(totals.exact/totals.published).toFixed(3):null},
    events:report};
}
module.exports={compare};
if(require.main===module){
  try{
    const args=process.argv.slice(2),file=args.find(a=>!a.startsWith('--'));
    if(!file)throw Error('Usage: node scripts/compare-vision-to-ledger.cjs parses.json [--since=YYYY-MM-DD]');
    const since=args.find(a=>a.startsWith('--since='))?.slice(8);
    const b=create();
    const result=compare(JSON.parse(fs.readFileSync(file,'utf8')),{events:b.ledger.events,
      aliases:b.globals.AVENGERS_DATA.aliasMap,knownPlayers:b.projection.people.map(p=>p.name),since});
    console.log(JSON.stringify(result,null,2));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
