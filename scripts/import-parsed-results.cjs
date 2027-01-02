#!/usr/bin/env node
'use strict';
// Turn the collector's machine-read screenshots (private Neon source_parses)
// into guarded website updates. Replaces the ChatGPT import (leader 2026-12-22).
//
//   node scripts/import-parsed-results.cjs parses.json [--fixes=fixes.json]            plan only
//   node scripts/import-parsed-results.cjs parses.json [--fixes=fixes.json] --apply    write data files
//
// parses.json: rows from docs/CLAUDE_RESULTS_IMPORT.md's export query.
// It never reads Discord, never sends anything and never pushes. Rows that do
// not check out are HELD and listed under "look", with the screenshot to open.
const fs=require('node:fs'),path=require('node:path');
const {create}=require('./create-site-release.cjs');
const {root}=require('./load-site-data.cjs');
const {UNITS}=require('./event-projection-core.cjs');
const {assemble}=require('./assemble-result-review.cjs');
const {bindOriginalProofs}=require('./verify-result-image-proofs.cjs');
const {preview,proposedReviewDigest}=require('./stage-event-update.cjs');
const {makeResolver,validateWatch,ignored,squash,looksClan}=require('./player-identity.cjs');
const {parsePrintedScore,parsePrintedReward}=require('../server/printed-result-score.cjs');
const AUTH={kind:'standing-website-only',id:'leader-standing-website-publication-2026-10-22',date:'2026-10-22'};
const CLANS=['AVENGERS','AV-2'];
const DAY=86400000;
const need=(ok,m)=>{if(!ok)throw Error(m);};
const CENTRAL=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
const centralDay=t=>CENTRAL.format(new Date(t));
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
const weekday=d=>new Date(d+'T00:00:00Z').getUTCDay();
const monday=d=>addDays(d,-((weekday(d)+6)%7));
const daysBetween=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);
// Screenshot week for the AV-2 pool: Friday of that week; weekend posts are late.
const poolFriday=d=>addDays(monday(d),4);
// Every fifth week the four Flashes pay no Sparks (leader 2026-12-23): the first
// week of each 35-day clan league, e.g. Oct 12, Nov 16, Dec 21, Jan 25.
const noSparksWeek=d=>{const n=daysBetween('2026-10-12',monday(d));return n>=0&&n%35===0;};
const potKey=t=>typeof t==='string'?t.replace(',','.').replace(/\s/g,'').toUpperCase():null;

function kindOf(image){
  const c=image.channel_key,p=image.parsed,h0=String(p.headerText||''),h=/preliminary|still ongoing/i.test(h0)?'':h0; // a preliminary banner is not the screen title
  const title=/flash|вспышк|フラッシュ|플래시|闪|閃/i.test(h)?'flash':/space|космич|宇宙|スペース|우주|太空/i.test(h)?'space':
    /piggy|свин|ブタ|돼지|小猪/i.test(h)?'piggy':/kraken|кракен/i.test(h)?'kraken':null;
  if(/^piggyFlash[1-4]$/.test(c))return {kind:'flash',flash:Number(c.slice(-1)),odd:title&&title!=='flash'?title:null};
  if(c==='space'||c==='piggy')return {kind:c,odd:title&&title!==c?title:null};
  return {kind:title||p.eventKind,av2:true};
}
function plan(images,{baseline,fixes={},ignore=[]}){
  const events=baseline.ledger.events.filter(e=>e.status!=='revoked');
  const people=baseline.projection.people,status=new Map(people.map(p=>[p.name,p.status]));
  const resolver=makeResolver({people,aliases:baseline.globals.AVENGERS_DATA.aliasMap,events});
  const same=fixes.same||{},confirmNew=new Set(fixes.new||[]),final=new Set(fixes.final||[]),skip=new Set(fixes.skip||[]);
  const newEventsOk=new Set(fixes.events||[]),rowFix=fixes.rows||{};
  // A screenshot the leader has explicitly looked at and confirmed is the final
  // result for its lobby, despite an on-screen "still ongoing"/countdown banner
  // saying otherwise (for example: nobody ever posted a CLAIM-button screen for
  // that lobby). This is a deliberate, rare override of the normal
  // preliminary-screens-are-ignored rule, never a default or a guess.
  const finalDespiteBanner=new Set(fixes.finalDespiteBanner||[]);
  for(const k of Object.keys(fixes))need(['same','new','final','skip','events','rows','add','finalDespiteBanner'].includes(k),'Unknown fixes key '+k);
  for(const [from,to] of Object.entries(same))need(resolver.known.has(to),'fixes.same: unknown existing player '+to+' for '+from);
  const look=[],notes=[];
  const flag=(why,x)=>look.push({why,...x});
  const at=i=>({channel:i.channel_key,posted:i.posted,image:i.image_sha256});
  const covered=new Set(events.flatMap(e=>e.sources||[]).map(s=>/^reviewed-image-sha256:([a-f0-9]{64})$/.exec(s)?.[1]).filter(Boolean));

  // ---- 1. One reading per screenshot -------------------------------------
  // A long result is posted as several screenshots at once. Only the first or last page shows
  // CLAIM; the others are the same final result when post, event and prize pot are the same.
  const read=i=>typeof i.parsed==='string'?JSON.parse(i.parsed):i.parsed;
  const pageKey=(i,p)=>potKey(p.starPotText)&&[i.channel_key,i.posted,kindOf({...i,parsed:p}).kind,potKey(p.starPotText)].join('|');
  const claimed=new Set(images.filter(i=>i.parsed&&!skip.has(i.image_sha256)).map(i=>[i,read(i)])
    .filter(([,p])=>p.classification==='final-claim'&&p.finalEvidence==='claim-button').map(([i,p])=>pageKey(i,p)).filter(Boolean));
  const seen=new Set(),shots=[];
  for(const image of images){
    const sha=image.image_sha256;
    need(/^[a-f0-9]{64}$/.test(sha||''),'Bad image SHA-256');
    need(Number.isFinite(Date.parse(image.posted)),'Bad posted time for '+sha);
    if(seen.has(sha))continue;seen.add(sha);
    const p=image.parsed=typeof image.parsed==='string'?JSON.parse(image.parsed):image.parsed;
    if(skip.has(sha)||!p)continue;
    const k=kindOf(image);
    const page=p.classification==='not-results'&&p.finalEvidence==='none'&&(p.rows||[]).length>1&&claimed.has(pageKey(image,p));
    if(k.kind==='kraken'||(p.classification==='not-results'&&!page))continue;
    if(page)notes.push({note:'Later page of a claimed result in the same post, used',...at(image)});
    if((!page&&p.classification!=='final-claim'||['preliminary-banner','time-left'].includes(p.finalEvidence))&&!finalDespiteBanner.has(sha)){
      notes.push({note:'Not final, ignored',...at(image)});continue;}
    if(finalDespiteBanner.has(sha)&&(p.classification!=='final-claim'||['preliminary-banner','time-left'].includes(p.finalEvidence)))
      notes.push({note:'Leader-confirmed final despite the on-screen banner, used',...at(image)});
    if(!['space','piggy','flash'].includes(k.kind)){flag('Cannot tell which event this is',at(image));continue;}
    if(k.odd){flag('Screen title says '+k.odd+' but it was posted in '+image.channel_key,at(image));continue;}
    const rows=(p.rows||[]).map((r,i)=>{
      const fix=rowFix[sha+'|'+r.rank]||{},x={...r,...fix};
      const reward=f=>{
        if(fix[f+'Text']!==undefined)return parsePrintedReward(fix[f+'Text']);
        return {exact:r[f]??null,rounded:r[f+'Rounded']??null};
      };
      const printed=parsePrintedScore(x.scoreText,k.kind);
      return {i,rank:x.rank??null,name:String(x.name).trim(),tag:String(x.clanTag||'').trim().toUpperCase(),
        score:printed===null?null:k.kind==='space'?printed/1e9:printed,stars:reward('stars'),sparks:reward('sparks'),
        share:Number.isFinite(x.sharePct)?Math.round(x.sharePct*1e4)/1e6:null,drop:x.drop===true,
        fixed:!!rowFix[sha+'|'+r.rank],edge:p.cropped===true&&(i===0||i===p.rows.length-1),sha,image};
    }).filter(r=>!r.drop);
    for(const [key,add] of Object.entries(fixes.add||{}))if(key===sha)for(const a of add){
      const printed=parsePrintedScore(a.scoreText,k.kind);
      rows.push({rank:a.rank,name:a.name,tag:String(a.clanTag||'').toUpperCase(),score:printed===null?null:k.kind==='space'?printed/1e9:printed,
        stars:parsePrintedReward(a.starsText),sparks:parsePrintedReward(a.sparksText),
        share:Number.isFinite(a.sharePct)?Math.round(a.sharePct*1e4)/1e6:null,fixed:true,edge:false,sha,image});
    }
    if(!rows.length)continue;
    const proven=page||final.has(sha)||finalDespiteBanner.has(sha)||p.finalEvidence==='claim-button'||(p.finalEvidence===undefined&&!!p.headerText);
    shots.push({image,sha,...k,rows,proven,pot:potKey(p.starPotText),potStars:p.potStars||null,
      day:centralDay(image.posted),time:Date.parse(image.posted)});
  }
  // ---- 2. Which event does each screenshot belong to? --------------------
  shots.sort((a,b)=>Number(!!a.av2)-Number(!!b.av2)||a.time-b.time);
  const who=r=>{const s=same[r.name];return s||resolver.resolve(r.name).player;};
  const targets=new Map();
  const target=(id,make)=>{if(!targets.has(id))targets.set(id,{id,shots:[],...make()});return targets.get(id);};
  const old=id=>events.find(e=>e.id===id)||null;
  const pairs=rows=>new Map(rows.filter(r=>r.player&&r.score!==null).map(r=>[r.player,r.score]));
  for(const shot of shots){
    const mine=pairs(shot.rows.map(r=>({player:who(r),score:r.score})));
    if(shot.kind==='flash'&&shot.av2){
      const d=poolFriday(shot.day);
      target('flash|'+d+'|av2pool',()=>({kind:'flash',date:d,pool:true,prior:old('flash|'+d+'|av2pool')})).shots.push(shot);continue;
    }
    if(shot.kind==='flash'){
      const week=monday(shot.day),key='PF'+shot.flash+'|'+week;
      let t=[...targets.values()].find(x=>x.key===key);
      if(!t){
        const prior=events.find(e=>e.kind==='flash'&&e.metadata?.flash===shot.flash&&!e.metadata?.pool&&monday(e.date)===week)||null;
        const date=prior?.date||shot.day,id='flash|'+date+'|'+shot.flash;
        t=target(id,()=>({kind:'flash',date,flash:shot.flash,key,prior}));
      }
      t.shots.push(shot);continue;
    }
    // Space / Big Pig: join the event whose results match; otherwise it is a new race.
    const options=[...events.filter(e=>e.kind===shot.kind).map(e=>({id:e.id,date:e.date,rows:pairs(e.rows)})),
      ...[...targets.values()].filter(t=>t.kind===shot.kind&&!t.prior).map(t=>({id:t.id,date:t.date,rows:pairs(t.shots.flatMap(s=>s.rows.map(r=>({player:who(r),score:r.score}))))}))]
      .filter(o=>{const n=daysBetween(o.date,shot.day);return n>=0&&n<=21;})
      .map(o=>{let hit=0,miss=0;for(const [p,s] of mine)if(o.rows.has(p))o.rows.get(p)===s?hit++:miss++;return {...o,hit,miss,age:daysBetween(o.date,shot.day)};});
    const match=options.filter(o=>o.hit>o.miss).sort((a,b)=>b.hit-a.hit||a.age-b.age)[0]||
      options.filter(o=>o.age<=2&&o.miss===0).sort((a,b)=>a.age-b.age)[0];
    let id=match?.id||shot.kind+'|'+shot.day;
    if(!match){
      const near=options.filter(o=>o.age<=3);
      if((shot.av2||near.length)&&!newEventsOk.has(id)){
        flag(shot.av2?'AV-2 screenshot with no matching '+shot.kind+' event (late post?)':'Looks like a second '+shot.kind+' race close to '+near.map(o=>o.id).join(', '),{event:id,...at(shot.image)});continue;}
    }
    const date=id.split('|')[1];
    target(id,()=>({kind:shot.kind,date,prior:old(id)})).shots.push(shot);
  }
  // Who is already in each event, so a variation is only matched to someone absent.
  // Every name read counts, including rows that are held for another reason.
  const present=new Map(),withName=new Map();
  for(const t of targets.values()){
    const players=new Set((t.prior?.rows||[]).map(r=>r.player).filter(Boolean));
    for(const s of t.shots)for(const r of s.rows){
      const p=who(r);if(p)players.add(p);
      if(!withName.has(r.name))withName.set(r.name,new Set());withName.get(r.name).add(t.id);
    }
    present.set(t.id,players);
  }
  const current=p=>['Active','AV2','AV3'].includes(status.get(p));
  const guesses=new Map(),taken=new Map();
  const variation=name=>{
    if(!guesses.has(name)){
      const v=resolver.variation(name,p=>current(p)&&![...(withName.get(name)||[])].some(id=>present.get(id).has(p)));
      // Two new spellings for one member: at most one is right, so ask.
      if(v.player&&taken.has(v.player))guesses.set(name,{player:null,maybe:[v.player]});
      else{if(v.player)taken.set(v.player,name);guesses.set(name,v);}
    }
    return guesses.get(name);
  };
  // ---- 3. Merge screenshots into lobbies and check every row -------------
  const fresh=new Map(),out=[];
  for(const t of targets.values()){
    const unpaidWeek=t.kind==='flash'&&noSparksWeek(t.date);
    const priorRows=t.prior?.rows.filter(r=>r.player)||[];
    if(t.shots.every(s=>covered.has(s.sha))&&t.prior)continue;
    // Same pot, or the same person with the same score, means the same lobby.
    const parent=t.shots.map((_,i)=>i),find=i=>parent[i]===i?i:(parent[i]=find(parent[i])),marks=new Map();
    t.shots.forEach((s,i)=>{
      const keys=s.rows.filter(r=>r.score!==null&&squash(r.name).length>2&&r.score!==1).map(r=>'r'+(who(r)||squash(r.name))+'|'+r.score);
      if(s.pot)keys.push('p'+s.pot);
      for(const k of keys){if(marks.has(k))parent[find(i)]=find(marks.get(k));else marks.set(k,i);}
    });
    const lobbies=new Map();t.shots.forEach((s,i)=>{const g=find(i);if(!lobbies.has(g))lobbies.set(g,[]);lobbies.get(g).push(s);});
    const printsSparks=t.shots.some(s=>s.rows.some(r=>r.sparks.exact!==null));
    const accepted=[];
    for(const group of lobbies.values()){
      const lobby={shots:group,rows:[],pot:group.find(s=>s.pot&&s.proven)||null};
      // A screenshot without a visible CLAIM button or header counts only when
      // another final screenshot of the lobby shows the same results.
      const ok=group.filter(s=>s.proven);
      const usable=group.filter(s=>{
        if(s.proven)return true;
        const others=pairs(ok.flatMap(o=>o.rows).map(r=>({player:who(r)||squash(r.name),score:r.score})));
        const hits=s.rows.filter(r=>r.score!==null&&others.get(who(r)||squash(r.name))===r.score&&
          ok.some(o=>o.rows.some(q=>q.rank===r.rank&&(q.sparks.exact===null||r.sparks.exact===null||q.sparks.exact===r.sparks.exact)))).length;
        if(hits>=2)return true;
        flag('No CLAIM button or header visible, cannot prove it is final',{event:t.id,...at(s.image)});return false;
      });
      const byRank=new Map(),loose=[];
      for(const s of usable)for(const r of s.rows)if(r.rank===null)loose.push(r);
        else{if(!byRank.has(r.rank))byRank.set(r.rank,[]);byRank.get(r.rank).push(r);}
      for(const r of loose)if(CLANS.includes(r.tag))flag('No rank readable for '+r.name,{event:t.id,...at(r.image)});
      const full=[];
      for(const [rank,reads] of [...byRank].sort((a,b)=>a[0]-b[0])){
        const best=reads.filter(r=>r.fixed).length?reads.filter(r=>r.fixed):reads;
        const vote=(get,label)=>{
          const c=new Map();for(const r of best){const v=get(r);if(v!==null&&v!==undefined&&v!=='')c.set(v,(c.get(v)||0)+1);}
          const s=[...c].sort((a,b)=>b[1]-a[1]);
          if(s.length>1&&s[0][1]===s[1][1])problems.push(label+' differs between screenshots ('+s.map(x=>x[0]).join(' / ')+')');
          return s.length?s[0][0]:null;
        };
        const problems=[];
        const names=[...new Set(best.filter(r=>!r.edge||best.length===1).map(r=>who(r)||r.name))];
        if(names.length>1)problems.push('different names at the same rank ('+names.join(' / ')+')');
        const pick=best.find(r=>who(r)&&!r.edge)||best.find(r=>!r.edge)||best[0];
        const row={rank,name:pick.name,tag:vote(r=>r.tag,'clan')||'',score:vote(r=>r.score,'score'),share:vote(r=>r.share,'share'),
          stars:vote(r=>r.stars.exact,'Stars'),sparks:vote(r=>r.sparks.exact,'Sparks'),
          starsRounded:best.map(r=>r.stars.rounded).find(v=>v!==null)??null,
          edgeOnly:best.every(r=>r.edge),fixed:best.some(r=>r.fixed),problems,
          read:[...best].sort((a,b)=>Number(b.sparks.exact!==null)-Number(a.sparks.exact!==null)||Number(b.stars.exact!==null)-Number(a.stars.exact!==null)||Number(a.edge)-Number(b.edge))[0]};
        full.push(row);
      }
      // Scores fall as rank grows; a break means a misread digit.
      const scored=full.filter(r=>r.score!==null);
      for(let i=1;i<scored.length;i++)if(scored[i].score>scored[i-1].score){
        const next=scored[i+1],a=scored[i-1],b=scored[i],before=scored[i-2];
        const guilty=next&&next.score>a.score||before&&before.score<b.score&&!(next&&next.score>b.score)?a:b;
        guilty.problems.push('score is out of order for its rank');
      }
      for(let i=1;i<full.length;i++)if(full[i].rank!==full[i-1].rank+1)
        notes.push({note:'Ranks '+(full[i-1].rank+1)+'–'+(full[i].rank-1)+' not in the screenshots',event:t.id,lobby:group[0].sha.slice(0,8)});
      const estimates=full.filter(r=>r.stars!==null&&r.share>0).map(r=>r.stars/r.share).sort((a,b)=>a-b);
      const median=estimates.length>=3?estimates[Math.floor(estimates.length/2)]:null;
      for(const r of full){
        let clan=r.tag;const res=same[r.name]?{player:same[r.name],how:'told'}:resolver.resolve(r.name),found=res.player;
        if(!clan){
          const st=found&&status.get(found);
          if(!looksClan(r.name)||!['Active','AV2'].includes(st)){
            if(looksClan(r.name))flag('No clan shown for '+r.name,{event:t.id,rank:r.rank,...at(r.read.image)});continue;}
          clan=st==='Active'?'AVENGERS':'AV-2';
          notes.push({note:r.name+': clan not shown on screen, used current roster ('+clan+')',event:t.id});
        }
        if(!CLANS.includes(clan))continue;
        if(!res.player&&ignored(r.name,ignore)){notes.push({note:r.name+': on the leader\'s ignore list',event:t.id});continue;}
        if(t.kind==='flash'&&(t.pool?clan!=='AV-2':clan!=='AVENGERS'))continue;
        if(t.kind==='flash'&&r.score===1)continue; // did not take part (Big Pig keeps these)
        // Already published (or unreadable here but published): nothing to do.
        if(!t.pool&&res.player&&priorRows.some(o=>o.player===res.player&&(r.score===null||(o.score===r.score&&r.sparks===null))))continue;
        const problems=r.problems,provenance=[];
        if(r.score===null)problems.push('score not readable');
        const unpaid=t.kind!=='space'&&r.stars===null&&r.sparks===null&&r.starsRounded===null&&r.share===null;
        // A model may spell a rounded 1.02M out as 1020000.
        if(r.stars!==null&&r.sparks!==null&&r.stars>=1e6&&r.stars%1e4===0&&r.stars!==r.sparks*10&&Math.abs(r.sparks*10/r.stars-1)<0.01){r.starsRounded=r.stars;r.stars=null;}
        if(!unpaid){
          if(r.sparks===null){
            if(unpaidWeek&&!printsSparks){r.sparks=0;provenance.push('no-Sparks Flash week');}
            // Piggy and Flash always pay Stars/10 once the event is seen paying
            // Sparks at all; the game rounds a half DOWN (788,285 -> 78,828). Space does not follow that exactly.
            else if(t.kind!=='space'&&printsSparks&&r.stars!==null){r.sparks=Math.ceil(r.stars/10-0.5);provenance.push('Sparks = Stars/10');}
            else problems.push('Sparks not read');
          }
          if(r.stars!==null)provenance.unshift('directly displayed');
          else if(r.sparks>0){
            r.stars=r.sparks*10;provenance.unshift('derived from exact Sparks x10; displayed Stars rounded');
            if(r.starsRounded!==null&&Math.abs(r.stars/r.starsRounded-1)>0.012)problems.push('Stars and Sparks disagree');
          }else problems.push('Stars not read');
          if(r.stars!==null&&r.sparks>0&&Math.abs(r.sparks*10/r.stars-1)>(t.kind==='space'?0.015:0.01)) // small Space pots print slightly more Sparks
            problems.push('Stars and Sparks disagree');
          if(median&&r.stars&&r.share>0&&Math.abs(r.stars/r.share/median-1)>0.0006/r.share+0.012)problems.push('Stars do not fit the share %');
        }else if(r.edgeOnly&&!r.fixed)problems.push('row is cut off at the edge');
        else notes.push({note:r.name+': no reward shown (tier not reached)',event:t.id});
        let player=res.player;
        if(!player&&!problems.length){
          const name=same[r.name]||r.name;
          if(res.how==='shortened-name-ambiguous'||res.how==='new-shortened'){
            problems.push(res.how==='new-shortened'?'new name is shortened by the game; need the full name':'shortened name fits several players ('+res.candidates.join(', ')+')');
          }else if(!confirmNew.has(name)&&variation(name).player){
            // A slightly different spelling of a member who is not in this event.
            // Kept as its own watch entry, so --undo can split it again.
            player=name;
            const f=fresh.get(name)||{name,clan,firstSeen:t.date,firstEvent:t.id,similar:[],renamedFrom:variation(name).player};
            if(t.date<f.firstSeen){f.firstSeen=t.date;f.firstEvent=t.id;}
            fresh.set(name,f);
          }else if(!confirmNew.has(name)){
            // Only the SPELLING is checked by eye; being unknown is not a reason to hold.
            problems.push('new name: on the screenshot, check the spelling and that '+clan+' is printed under it, then list it under "new"'+
              (variation(name).maybe.length?' (not in this event and may be the same person, so ask the leader: '+variation(name).maybe.join(' / ')+')':'')+
              (res.candidates?.length?' (or "same" if it is a misread of '+res.candidates.join(' / ')+')':''));
          }else{
            player=name;
            const f=fresh.get(name)||{name,clan,firstSeen:t.date,firstEvent:t.id,similar:[...new Set([...variation(name).maybe,...(res.candidates||[])])]};
            if(t.date<f.firstSeen){f.firstSeen=t.date;f.firstEvent=t.id;}
            fresh.set(name,f);
          }
        }
        if(problems.length){flag(r.name+': '+problems.join('; '),{event:t.id,rank:r.rank,...at(r.read.image)});continue;}
        const row={player,clan,score:r.score,sparks:r.sparks,stars:r.stars,metadata:{rank:r.rank,...(r.share!==null?{share:r.share}:{}),
          sourceDisplayName:r.name,starsProvenance:unpaid?'not-earned-or-not-shown':provenance.join('; '),sourceImageSha256:r.read.sha}};
        lobby.rows.push(row);
      }
      if(lobby.rows.length)accepted.push(lobby);
    }
    // ---- 4. Compare with what the site already has ------------------------
    accepted.sort((a,b)=>b.rows.length-a.rows.length);
    const labels=new Set(priorRows.map(r=>r.metadata?.lobby).filter(Boolean)),slots=new Map();
    for(const r of priorRows)if(t.pool)slots.set(r.player,Math.max(slots.get(r.player)||0,r.metadata?.poolSlot||0));
    const add=[];let main=null;
    for(const lobby of accepted){
      const twin=lobby.rows.map(r=>priorRows.find(o=>o.player===r.player&&o.score===r.score)).find(o=>o?.metadata?.lobby)?.metadata.lobby;
      // A solo lobby posted first must not take the clan lobby's label.
      const isMain=t.kind!=='space'&&!t.pool&&lobby.rows.filter(r=>r.clan==='AVENGERS').length>=5&&![...labels].some(l=>/^main$/i.test(l));
      let label=twin||(isMain?'main':null);
      if(!label){const base=lobby.rows.every(r=>r.clan==='AV-2')?'AV2-':'L';let n=base==='L'&&t.kind!=='space'?2:1;
        const name=()=>base==='L'?'L'+n:'AV2-'+String.fromCharCode(64+n);while(labels.has(name()))n++;label=name();}
      labels.add(label);if(/^main$/i.test(label))main=lobby;
      for(const r of lobby.rows){
        r.metadata.lobby=label;
        const olds=priorRows.filter(o=>o.player===r.player);
        const sameRow=olds.find(o=>o.score===r.score&&o.clan===r.clan);
        if(sameRow){
          const wrong=['stars','sparks'].filter(k=>sameRow[k]!==null&&r[k]!==null&&sameRow[k]!==r[k]);
          if(wrong.length)notes.push({note:r.player+': site has '+wrong.map(k=>k+' '+sameRow[k]+', screenshot reads '+r[k]).join(', ')+' (kept the site value)',event:t.id});
          continue;
        }
        if(olds.length&&!t.pool){flag(r.player+': site already has '+olds[0].score+' for this event, screenshot reads '+r.score,{event:t.id,rank:r.metadata.rank,channel:'',image:r.metadata.sourceImageSha256});continue;}
        if(add.some(a=>a.player===r.player&&(!t.pool||a.score===r.score))){
          const twinRow=add.find(a=>a.player===r.player);
          if(twinRow.score!==r.score)flag(r.player+': two different results in one event ('+twinRow.score+' and '+r.score+')',{event:t.id,rank:r.metadata.rank,image:r.metadata.sourceImageSha256});
          continue;
        }
        if(t.pool){const s=(slots.get(r.player)||0)+1;
          if(s>4){flag(r.player+': more than four AV-2 Flash results this week',{event:t.id,image:r.metadata.sourceImageSha256});continue;}
          slots.set(r.player,s);r.metadata.poolSlot=s;}
        add.push(r);
      }
    }
    const summary={event:t.id,isNew:!t.prior,alreadyOnSite:priorRows.length,adding:add.length,
      lobbies:accepted.map(l=>l.rows[0].metadata.lobby+': '+l.rows.length),
      AVENGERS:add.filter(r=>r.clan==='AVENGERS').length,'AV-2':add.filter(r=>r.clan==='AV-2').length,
      sparks:add.reduce((n,r)=>n+(r.sparks||0),0)};
    if(!add.length){if(!t.prior||t.shots.some(s=>!covered.has(s.sha)))out.push({summary});continue;}
    // The displayed pot is only used when the main lobby's own rewards agree.
    let pot=null;
    if(t.kind==='flash'&&!t.pool&&main?.pot?.potStars){
      const e=main.rows.filter(r=>r.stars&&r.metadata.share).map(r=>r.stars/r.metadata.share).sort((a,b)=>a-b);
      const mid=e[Math.floor(e.length/2)],shown=main.pot.pot;
      if(e.length>=2&&Math.abs(mid/main.pot.potStars-1)<=0.03&&add.some(r=>r.metadata.lobby==='main'&&r.metadata.sourceImageSha256===main.pot.sha))
        pot={potStars:main.pot.potStars,potStarsDisplay:shown,sourceImageSha256:main.pot.sha};
    }
    out.push({summary,target:t,add,pot});
  }
  return {events:out,look,notes,newPlayers:[...fresh.values()],images:new Map(images.map(i=>[i.image_sha256,i]))};
}
// Build each update through the same gates a hand review uses.
function build(result,{baseline,current,watch,today=centralDay(Date.now())}){
  let updates=current;const pots={},digests=[];
  const setIds=new Map();
  for(const e of baseline.ledger.events)if(e.kind==='flash'&&e.metadata?.setId)setIds.set(monday(e.date),e.metadata.setId);
  const flashes=result.events.filter(x=>x.target?.flash).map(x=>x.target);
  // PF1 names the set; PF4 finishes the morning after PF1-PF3.
  for(const t of flashes){const w=monday(t.date);
    if(!setIds.has(w))setIds.set(w,flashes.filter(x=>monday(x.date)===w).map(x=>x.flash===4?addDays(x.date,-1):x.date).sort()[0]+'-A');}
  const knownPlayers=baseline.projection.people.map(p=>p.name).concat(result.newPlayers.map(p=>p.name));
  const aliases=baseline.globals.AVENGERS_DATA.aliasMap;
  for(const {target:t,add,pot} of result.events){
    if(!t)continue;
    const event={id:t.id,kind:t.kind,date:t.date,unit:UNITS[t.kind],
      ...(t.flash?{metadata:{flash:t.flash}}:t.pool?{metadata:{pool:'av2-week',poolWeek:t.date}}:{})};
    const shas=[...new Set(add.map(r=>r.metadata.sourceImageSha256))];
    const review={schemaVersion:1,event,coverageComplete:false,screens:shas.map(sha=>({classification:'final-claim',verifiedFinal:true,
      eventId:t.id,eventDate:t.date,eventKind:t.kind,reviewKey:sha.slice(0,40),rows:add.filter(r=>r.metadata.sourceImageSha256===sha)}))};
    const proofs={schemaVersion:1,receipts:shas.map(sha=>{const i=result.images.get(sha);
      need(i.att_status==='verified_bytes','Original bytes not verified by the collector: '+sha);
      return {reviewKey:sha.slice(0,40),proof:{imageSha256:sha,byteLength:Number(i.byte_length),contentType:i.content_type,
        provenance:'authorized-original-discord-cdn-response',verifiedFinal:false,approved:false}};})};
    const {update}=assemble(bindOriginalProofs(review,proofs),{existingEvent:t.prior,aliases,knownPlayers});
    if(t.flash)update.event.metadata.setId=update.event.metadata.setId||setIds.get(monday(t.date));
    digests.push({event:t.id,digest:proposedReviewDigest(updates,update)});
    const approved={...update,approved:true,authorization:AUTH};
    need(!preview(updates,approved,{requireApproval:true}).unchanged,'Nothing changed for '+t.id);
    updates=updates.concat(approved);
    if(pot)pots[t.id]=pot;
  }
  const names=new Set(watch.players.map(p=>p.name.toLowerCase()));
  const players=watch.players.concat(result.newPlayers.filter(p=>!names.has(p.name.toLowerCase()))
    .map(p=>({name:p.name,clan:p.clan,firstSeen:p.firstSeen,firstEvent:p.firstEvent,
      ...(p.renamedFrom?{status:'renamed',renamedFrom:p.renamedFrom,how:'variation',resolvedOn:today}:{status:'watching'}),...(p.similar.length?{similar:p.similar}:{})})));
  return {updates,pots,watch:validateWatch({...watch,players}),digests};
}
function report(result){
  const lines=[];
  for(const {summary:s} of result.events)if(s.adding||s.isNew)lines.push((s.isNew?'NEW ':'ADD ')+s.event+': +'+s.adding+' rows ('+s.AVENGERS+' AVENGERS, '+s['AV-2']+' AV-2, '+
    s.sparks.toLocaleString('en-US')+' Sparks); site had '+s.alreadyOnSite+'; lobbies '+(s.lobbies.join(', ')||'none'));
  if(!lines.length)lines.push('Nothing new to import.');
  const matched=result.newPlayers.filter(p=>p.renamedFrom),brandNew=result.newPlayers.filter(p=>!p.renamedFrom);
  if(matched.length)lines.push('','MATCHED AS A NAME VARIATION (tell the leader; undo with new-player-watch.cjs --undo "NAME")',
    ...matched.map(p=>'  '+p.name+' = '+p.renamedFrom+' ('+p.clan+', '+p.firstEvent+')'));
  if(brandNew.length)lines.push('','NEW PLAYERS',...brandNew.map(p=>'  '+p.name+' ('+p.clan+', '+p.firstEvent+')'+(p.similar.length?' - similar to '+p.similar.join(', '):'')));
  if(result.look.length){
    lines.push('','LOOK AT THESE SCREENSHOTS (rows held, not imported)');
    const shots=new Map();for(const l of result.look){if(!shots.has(l.image))shots.set(l.image,[]);shots.get(l.image).push(l);}
    for(const [image,items] of shots){
      const meta=result.images.get(image)||{};
      lines.push('  '+[items[0].event,meta.channel_key||items[0].channel,meta.posted||items[0].posted,image].filter(Boolean).join(' | '),
        ...items.map(l=>'    - '+(l.rank?'rank '+l.rank+' ':'')+l.why));
    }
  }
  if(result.notes.length)lines.push('','NOTES',...result.notes.map(n=>'  - '+n.note+' ['+[n.event,n.channel,n.posted,n.image?.slice(0,12)].filter(Boolean).join(' | ')+']'));
  return lines.join('\n');
}
module.exports={plan,build,report,poolFriday,monday,noSparksWeek,kindOf};
if(require.main===module){
  try{
    const args=process.argv.slice(2),file=args.find(a=>!a.startsWith('--')),apply=args.includes('--apply');
    const fixFile=args.find(a=>a.startsWith('--fixes='))?.slice(8);
    need(file&&args.every(a=>!a.startsWith('--')||a==='--apply'||a.startsWith('--fixes=')),
      'Usage: node scripts/import-parsed-results.cjs parses.json [--fixes=fixes.json] [--apply]');
    const data=n=>path.join(root,'data',n),read=n=>JSON.parse(fs.readFileSync(data(n),'utf8'));
    const ledger=read('approved-event-updates.json'),watch=read('new-player-watch.json'),pots=read('reviewed-flash-pot-headers.json');
    const baseline=create();
    const result=plan(JSON.parse(fs.readFileSync(file,'utf8')),{baseline,fixes:fixFile?JSON.parse(fs.readFileSync(fixFile,'utf8')):{},ignore:watch.ignore||[]});
    const built=build(result,{baseline,current:ledger.updates,watch});
    // The finished release must build with the new players in place.
    create({updates:built.updates,newPlayers:built.watch});
    console.log(report(result));
    if(apply&&built.digests.length){
      const write=(n,v)=>{const f=data(n);fs.writeFileSync(f+'.tmp',JSON.stringify(v,null,2)+'\n');fs.renameSync(f+'.tmp',f);};
      write('approved-event-updates.json',{...ledger,updates:built.updates});
      if(Object.keys(built.pots).some(id=>!pots[id]))write('reviewed-flash-pot-headers.json',{...built.pots,...pots});
      if(built.watch.players.length!==watch.players.length)write('new-player-watch.json',built.watch);
      console.log('\nAPPLIED '+built.digests.map(d=>d.event).join(', ')+'\n'+built.digests.map(d=>'AVENGERS-REVIEW '+d.digest).join('\n'));
    }else console.log('\n'+(apply?'Nothing applied.':'PLAN ONLY. Re-run with --apply to write the data files.'));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
