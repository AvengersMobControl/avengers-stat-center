/* Kraken breakdown: who grew, by how much, and how each player has progressed.
 * Pure arithmetic over recorded Kraken damage (in millions). Read-only. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.AVENGERS_KRAKEN_BREAKDOWN=api;
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
  const median=a=>{const s=[...a].sort((x,y)=>x-y),i=s.length>>1;return !s.length?0:s.length%2?s[i]:(s[i-1]+s[i])/2;};
  /* months: ordered keys. rows(key): participants of that Kraken in the chosen clan.
   * score(name,key): the player's damage in any Kraken, whichever clan they raced for. */
  function compute({months,rows,score,key}){
    const at=months.indexOf(key);if(at<0)throw Error('Unknown Kraken');
    const prev=months[at-1]||null,before=months.slice(0,at);
    const players=rows(key).filter(r=>r.score>0).map(r=>{
      const history=months.slice(0,at+1).map(k=>score(r.name,k)||0);
      const earlier=history.slice(0,-1).filter(v=>v>0),last=prev?score(r.name,prev)||0:0;
      const best=earlier.length?Math.max(...earlier):0,first=history.find(v=>v>0)||r.score;
      return {name:r.name,score:r.score,history,played:earlier.length+1,
        previous:last,gain:last?r.score-last:null,growth:last?r.score/last-1:null,
        best,isPB:best>0&&r.score>best,pbGain:best>0?r.score-best:null,isFirst:!earlier.length,
        first,multiple:earlier.length?r.score/first:null};
    }).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name));
    players.forEach((p,i)=>{p.rank=i+1;});
    const prevRows=prev?rows(prev).filter(r=>r.score>0):[],prevScores=prevRows.map(r=>r.score);
    const both=players.filter(p=>p.previous>0),scores=players.map(p=>p.score);
    const total=scores.reduce((s,v)=>s+v,0),prevTotal=prevScores.reduce((s,v)=>s+v,0);
    // Round bands sized to this Kraken, shared with the previous one.
    const top=Math.max(...scores,...prevScores,1),step=[100,250,500,1000,2000,2500,5000,10000].find(s=>top/s<=7)||20000;
    const bands=[];
    for(let lo=0;lo<top;lo+=step)bands.push({from:lo,to:lo+step,
      now:scores.filter(v=>v>=lo&&v<lo+step).length,then:prevScores.filter(v=>v>=lo&&v<lo+step).length});
    if(scores.concat(prevScores).includes(bands.length*step))bands.push({from:bands.length*step,to:(bands.length+1)*step,
      now:scores.filter(v=>v===top).length,then:prevScores.filter(v=>v===top).length});
    return {key,prev,players,total,prevTotal,average:mean(scores),prevAverage:mean(prevScores),median:median(scores),
      prevParticipants:prevScores.length,
      returning:both.length,improved:both.filter(p=>p.gain>0).length,
      // The same people in both events, so new or missing players do not skew it.
      sameAverage:mean(both.map(p=>p.score)),samePrevAverage:mean(both.map(p=>p.previous)),
      gains:both.filter(p=>p.gain>0).sort((a,b)=>b.gain-a.gain||a.name.localeCompare(b.name)),
      growth:both.filter(p=>p.gain>0).sort((a,b)=>b.growth-a.growth||a.name.localeCompare(b.name)),
      pbs:players.filter(p=>p.isPB).sort((a,b)=>b.pbGain-a.pbGain||a.name.localeCompare(b.name)),
      firsts:players.filter(p=>p.isFirst),bands,step,before};
  }
  return {compute};
});
