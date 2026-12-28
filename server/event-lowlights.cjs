'use strict';
// The Council's follow-up to a results post: who fell short, and who is sliding.
// Built only from the published results (leader 2026-12-28).
const {board}=require('./council-checkin.cjs');
const {bullets,plain,day}=require('./council-text.cjs');
// Clan rules posted November 20, 2026.
const SINCE='2026-11-21';
const weekend=d=>[0,1,6].includes(new Date(d+'T12:00:00Z').getUTCDay());
const RULES={
  piggy:{min:()=>5000,name:()=>'5,000-line minimum',average:7000,once:10000},
  space:{min:d=>weekend(d)?80:50,name:d=>weekend(d)?'80B weekend minimum':'50B weekday minimum',average:60},
  kraken:{min:()=>2000,name:()=>'2,000M minimum'}
};
const TITLE={space:'Space Race',piggy:'Big Pig',flash:'Piggy Flashes',kraken:'Kraken'},ICON={space:'🚀',piggy:'🐷',flash:'⚡',kraken:'🐙'};
const LEAGUE_START='2026-11-16',LEAGUE_DAYS=35;
const leagueStart=d=>{const n=Math.floor((Date.parse(d)-Date.parse(LEAGUE_START))/86400000/LEAGUE_DAYS);
  return new Date(Date.parse(LEAGUE_START+'T00:00:00Z')+n*LEAGUE_DAYS*86400000).toISOString().slice(0,10);};
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length,middle=a=>[...a].sort((x,y)=>x-y)[1];
const count=v=>Math.round(v).toLocaleString('en-US');
const amount=(kind,v)=>kind==='space'?(Math.round(v*10)/10).toLocaleString('en-US')+'B':kind==='kraken'?count(v)+'M':count(v)+' lines';
const pct=v=>(v>0?'+':'−')+Math.abs(Math.round(v*100))+'%';
const nth=n=>n+(['th','st','nd','rd'][n%100>10&&n%100<14?0:n%10]||'th');
function analyse(projection,eventId,{clan='AVENGERS',inAv2=new Set()}={}){
  const kind=eventId.split('|')[0],key=kind==='flash'?eventId.slice(6):eventId;
  const groups=board(projection.events,kind,clan),i=groups.findIndex(g=>g.key===key);
  if(!TITLE[kind]||i<0)return null;
  const g=groups[i],prior=groups.slice(0,i),rule=RULES[kind]&&g.date>=SINCE?RULES[kind]:null;
  const last4=prior.slice(-4),clanChange=last4.length===4?g.average/mean(last4.map(x=>x.average))-1:null;
  const slow=1+Math.min(0,clanChange||0); // a slow event for everyone is not held against anyone
  const active=projection.people.filter(p=>p.status===(clan==='AVENGERS'?'Active':'AV2'));
  const under=[],below=[],sliding=[],pace=[],absent=[];
  const league=groups.slice(0,i+1).filter(x=>x.date>=leagueStart(g.date)&&x.date>=SINCE);
  for(const {name,history} of active){
    const score=g.scores.get(name);
    if(score===undefined){
      const joined=(history||[]).filter(r=>r.clan===clan&&r.date).map(r=>r.date).sort()[0];
      if(joined&&joined<g.date&&!g.elsewhere.has(name)&&!inAv2.has(name))absent.push({name});
      continue;
    }
    const own=prior.filter(x=>x.scores.has(name)).slice(-10).map(x=>x.scores.get(name));
    const usual=own.length>=4?mean(own):null,change=usual?score/usual-1:null,low=rule&&score<rule.min(g.date);
    if(low){
      const recent=groups.slice(0,i+1).filter(x=>x.date>=SINCE&&x.scores.has(name)).slice(-6);
      under.push({name,score,usual,change,misses:recent.filter(x=>x.scores.get(name)<rule.min(x.date)).length,of:recent.length});
    }else if(change!==null&&(1+change)/slow<=.6)below.push({name,score,usual,change});
    // Same yardstick as the weekly check-in: against the clan average, three races against the three before.
    const rel=groups.slice(0,i+1).filter(x=>x.scores.has(name)).map(x=>x.scores.get(name)/x.average);
    if(rel.length>=6){const slide=middle(rel.slice(-3))/middle(rel.slice(-6,-3))-1;if(slide<=-.25)sliding.push({name,change:slide});}
    if(rule?.average){
      const mine=league.filter(x=>x.scores.has(name)).map(x=>x.scores.get(name));
      const short=mine.length>=2&&mean(mine)<rule.average,noBig=rule.once&&mine.length>=3&&Math.max(...mine)<rule.once;
      if(short||noBig)pace.push({name,average:mean(mine),races:mine.length,short,noBig});
    }
  }
  under.sort((a,b)=>a.score-b.score);below.sort((a,b)=>a.change-b.change);sliding.sort((a,b)=>a.change-b.change);
  pace.sort((a,b)=>a.average-b.average);absent.sort((a,b)=>a.name.localeCompare(b.name));
  return {kind,date:g.date,raced:g.scores.size,average:g.average,change:clanChange,rule,under,below,sliding,pace,absent};
}
function lowlights(projection,eventId,options){
  const a=analyse(projection,eventId,options);if(!a)return null;
  const show=v=>amount(a.kind,v),n=x=>plain(x.name),usual=x=>pct(x.change)+' vs a usual '+show(x.usual);
  const parts=[ICON[a.kind]+' **AVENGERS '+TITLE[a.kind]+', '+day(a.date)+': who’s struggling**\n'+
    a.raced+' raced, averaging '+show(a.average)+(a.change===null?'':' ('+pct(a.change)+' vs the last 4)')+'.'];
  const section=(title,lines,max)=>{if(lines.length)parts.push('**'+title+' ('+lines.length+')**\n'+bullets(lines,max));};
  const inline=(title,items,max)=>{if(!items.length)return;let k=0,used=0;while(k<items.length&&used+items[k].length+2<=max-12)used+=items[k++].length+2;
    parts.push('**'+title+' ('+items.length+')**\n'+items.slice(0,k).join(', ')+(k<items.length?' and '+(items.length-k)+' more':''));};
  if(a.rule)section('Under the '+a.rule.name(a.date),a.under.map(x=>n(x)+': '+show(x.score)+(x.change===null?'':', '+usual(x))+(x.misses>1?'. '+nth(x.misses)+' miss in the last '+x.of:'')),480);
  section('Far below their usual',a.below.map(x=>n(x)+': '+show(x.score)+', '+usual(x)),420);
  inline('Sliding: last 3 vs the 3 before',a.sliding.map(x=>n(x)+' '+pct(x.change)),300);
  section('Behind the league requirement',a.pace.map(x=>n(x)+': '+[x.short&&'averaging '+show(x.average)+' over '+x.races+', needs '+show(a.rule.average),x.noBig&&'no '+show(a.rule.once).replace(' lines','-line')+' race yet'].filter(Boolean).join('; ')),320);
  inline('On the list, no result',a.absent.map(n),240);
  if(parts.length===1)parts.push('Nobody stood out for the wrong reasons. 👏');
  else if(a.sliding.length)parts.push('-# Slides are measured against the clan average, so a slow event for everyone doesn’t count.');
  const text=parts.join('\n\n');
  if(text.length>2000)throw Error('Lowlights are too long.');
  return text;
}
module.exports={analyse,lowlights,leagueStart,weekend};
