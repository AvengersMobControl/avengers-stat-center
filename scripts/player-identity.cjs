'use strict';
// Who is this name? (leader rule 2026-12-22)
// 1. A known spelling, or a shortened / look-alike-letter version of exactly one
//    known spelling, is that existing player.
// 1b. A slight variation of one current member who is NOT in that event is that
//    member (leader rule 2026-12-25). See variation() below.
// 2. Anything else is a NEW player: it publishes as new and goes on the watch
//    list (data/new-player-watch.json). It is never held back for being unknown.
// 3. Later runs read replies in #Performance Statistics. When somebody says the
//    "new" player is a renamed member, the watch entry becomes a rename and the
//    whole history moves to the existing profile.
const {canonical}=require('./event-projection-core.cjs');
const {matchExistingAv2Identity}=require('./assemble-result-review.cjs');
const WATCH_DAYS=14;
const ELLIPSIS=/(?:\.{2,}|…)\s*$/;
// Leading clan tag in any style: AV-, AV., AV2-, AV-2-, AV/S9/, AVS9.
const TAG=/^AV(?=[^a-z]|S9)(?:[\s._\-/>#<|]*(?:S9|2(?=[\s._\-/])|2(?=[A-Z])))?[\s._\-/>#<|]*/i;
const squash=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const loose=s=>squash(s).replace(/[l1!|]/g,'i').replace(/0/g,'o').replace(/rn/g,'m').replace(/vv/g,'w');
const core=s=>{const out=String(s).trim().replace(TAG,'');return squash(out)?out:String(s).trim();};
const looksClan=s=>/^AV(?:[\s._\-/>#<|]|2[\s._\-]|S9)/i.test(String(s||'').trim());
// Drop the season tag and a trailing country code: (S9)AV-Pablin, AV-jacko-TWN.
const plain=s=>core(String(s).trim().replace(/^\(S\d+\)\s*/i,'').replace(ELLIPSIS,'')).replace(/[\s._-]+[A-Z]{2,3}$/,'');
const letters=s=>loose(s);
const SECOND=/^(?:\d+|20|mini|jr|alt|ii|two)$/;
// 'sure'  - safe to treat as the same person once the member is known to be absent
// 'maybe' - worth asking about: short names, or a "2"/"mini" that may be a second account
function closeness(a,b){
  if(a===b)return a.length>=3?'sure':'maybe';
  const [s,l]=a.length<=b.length?[a,b]:[b,a];
  if(s.length<3)return null;
  if(l.startsWith(s)){
    if(SECOND.test(l.slice(s.length)))return 'maybe';
    // An exact prefix match (not a fuzzy/edit-distance guess) is a strong signal
    // even for a short 3-letter handle like "KKD" — flag it so the leader can
    // confirm, instead of it going fully unseen. Never 'sure' below 5, though:
    // a short acronym is still too easy to collide with by coincidence.
    return s.length>=5?'sure':s.length>=3?'maybe':null;
  }
  if(l.endsWith(s))return s.length>=5?'sure':'maybe';
  const d=distance(a,b);
  if(s.length>=6&&d/l.length<=.25)return 'sure';
  let same=0;while(same<s.length&&a[same]===b[same])same++;
  if(same>=6&&same/s.length>=.5)return 'sure'; // AV.Elgatotriste / AV.Elgatogordo
  return s.length>=4&&d===1||s.length>=5&&d/l.length<=.34?'maybe':null;
}
function distance(a,b){
  const d=Array.from({length:a.length+1},(_,i)=>[i]);
  for(let j=1;j<=b.length;j++)d[0][j]=j;
  for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
  return d[a.length][b.length];
}
function makeResolver({people,aliases,events}){
  const known=new Set(people.map(p=>p.name)),spellings=new Map();
  const add=(spelling,player)=>{
    if(!spelling||!known.has(player))return;
    const k=String(spelling).trim();if(!spellings.has(k))spellings.set(k,new Set());
    spellings.get(k).add(player);
  };
  for(const p of known)add(p,p);
  for(const raw of Object.keys(aliases)){let to;try{to=canonical(raw,aliases);}catch{continue;}add(raw,to);}
  for(const e of events)for(const r of e.rows||[])if(r.player)add(r.metadata?.sourceDisplayName,r.player);
  const index=fn=>{const m=new Map();
    for(const [s,players] of spellings){const k=fn(s);if(!k)continue;
      if(!m.has(k))m.set(k,new Set());for(const p of players)m.get(k).add(p);}return m;};
  const only=set=>set&&set.size===1?[...set][0]:null;
  const byLower=index(s=>s.toLowerCase()),byCore=index(s=>squash(core(s))),byLoose=index(s=>loose(core(s)));
  function resolve(name){
    const raw=String(name).trim(),cut=ELLIPSIS.test(raw);
    const direct=canonical(raw,aliases);
    if(known.has(direct))return {player:direct,how:'exact'};
    const av2=matchExistingAv2Identity(raw,aliases,[...known]);
    if(known.has(av2))return {player:av2,how:'exact'};
    const hit=only(spellings.get(raw))||only(byLower.get(raw.toLowerCase()));
    if(hit)return {player:hit,how:'known-spelling'};
    const base=core(raw.replace(ELLIPSIS,'')),sq=squash(base),lo=loose(base);
    if(!cut){
      const c=only(byCore.get(sq));if(c)return {player:c,how:'same-letters'};
      // Very short names differ by a single letter too often to equate look-alikes.
      const l=lo.length>=5?only(byLoose.get(lo)):null;if(l)return {player:l,how:'look-alike-letters'};
    }else if(lo.length>=4){
      const players=new Set();
      for(const [k,set] of byLoose)if(k.startsWith(lo))for(const p of set)players.add(p);
      if(players.size===1)return {player:[...players][0],how:'shortened-name'};
      if(players.size>1)return {player:null,how:'shortened-name-ambiguous',candidates:[...players].sort()};
    }
    return {player:null,how:cut?'new-shortened':'new',candidates:similar(raw)};
  }
  function similar(name){
    const lo=loose(core(String(name).replace(ELLIPSIS,''))),scores=new Map();
    if(!lo)return [];
    for(const [k,players] of byLoose){
      const [a,b]=k.length<lo.length?[k,lo]:[lo,k];
      const within=a.length>=5?b.includes(a):a.length>=3&&(b.startsWith(a)||b.endsWith(a));
      const d=distance(k,lo),near=a.length>=4&&d<=Math.max(1,Math.floor(b.length*0.25));
      if(!within&&!near)continue;
      for(const p of players)scores.set(p,Math.min(scores.get(p)??99,within?1:d));
    }
    return [...scores].sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0])).slice(0,3).map(x=>x[0]);
  }
  // The leader's rule: a slightly different spelling belongs to an existing member
  // when that member is not already in the event. `free(player)` says whether
  // somebody could be this racer: a current member who is absent from the event.
  function variation(name,free){
    const raw=plain(name),mine=letters(raw);if(!mine)return {player:null,maybe:[]};
    const sure=new Map(),maybe=new Map();
    for(const [spelling,players] of spellings){
      if(ELLIPSIS.test(spelling))continue;
      const other=letters(plain(spelling)),how=other&&closeness(mine,other);if(!how)continue;
      for(const p of players){
        if(!free(p))continue;
        if(how==='sure')sure.set(p,spelling);else maybe.set(p,spelling);
      }
    }
    const all=new Set([...sure.keys(),...maybe.keys()]);
    // Two possible owners is a question for the leader, never a coin toss.
    if(sure.size===1&&all.size===1)return {player:[...sure.keys()][0],maybe:[]};
    return {player:null,maybe:[...all].sort()};
  }
  return {resolve,similar,variation,known,looksClan};
}
const day=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
function validateWatch(watch){
  const need=(ok,m)=>{if(!ok)throw Error('new-player-watch: '+m);};
  need(watch?.schemaVersion===1&&Array.isArray(watch.players),'bad file');
  need(watch.ignore===undefined||(Array.isArray(watch.ignore)&&watch.ignore.every(n=>typeof n==='string'&&n.trim())),'bad ignore list');
  const names=new Set();
  for(const p of watch.players){
    need(typeof p.name==='string'&&p.name.trim()===p.name&&p.name.length>=1&&p.name.length<=80&&!/[\p{Cc}\p{Cf}]/u.test(p.name),'bad name');
    need(!names.has(p.name.toLowerCase()),'duplicate '+p.name);names.add(p.name.toLowerCase());
    need(['AVENGERS','AV-2'].includes(p.clan),'bad clan for '+p.name);
    need(day(p.firstSeen),'bad date for '+p.name);
    need(['watching','renamed','confirmed-new'].includes(p.status),'bad status for '+p.name);
    need(p.status!=='renamed'||(typeof p.renamedFrom==='string'&&p.renamedFrom.trim()&&p.renamedFrom.toLowerCase()!==p.name.toLowerCase()),'renamed entry needs renamedFrom: '+p.name);
  }
  return watch;
}
// Accounts the leader withdrew: no profile, no results. The game may shorten them.
function ignored(name,list=[]){
  const cut=ELLIPSIS.test(name),n=loose(core(String(name).replace(ELLIPSIS,'')));
  return n.length>0&&list.some(x=>{const k=loose(core(x));return k===n||(cut&&n.length>=4&&k.startsWith(n));});
}
// Turn the watch list into the same operations the owner roster editor uses.
// They run BEFORE the owner's own edits, so a leader decision always wins.
// A new player shows in the clan they raced for until the leader changes it.
function watchChanges(watch){
  return validateWatch(watch).players.map(p=>p.status==='renamed'
    ?{kind:'link',name:p.name,target:p.renamedFrom}
    :{kind:'add',name:p.name,status:p.clan==='AVENGERS'?'Active':'AV2'});
}
module.exports={makeResolver,closeness,validateWatch,ignored,watchChanges,squash,loose,core,looksClan,distance,WATCH_DAYS};
