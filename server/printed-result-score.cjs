'use strict';
// Parse only the displayed value. Space is expressed in absolute lightyears;
// Piggy/Flash are integer lines. No guessing from missing or illegible text.
function parsePrintedScore(text,kind){
  if(typeof text!=='string'||!['space','piggy','flash'].includes(kind))return null;
  const s=text.trim().replace(/[\u00a0\u202f]/g,' ');
  if(!s||s.length>32)return null;
  const scaled=kind==='space'&&/^(\d+)(?:[.,](\d{1,6}))?([KMBT])$/i.exec(s);
  let value;
  if(scaled){
    const digits={K:3,M:6,B:9,T:12}[scaled[3].toUpperCase()];
    const fraction=scaled[2]||'';
    if(fraction.length>digits)return null;
    value=BigInt(scaled[1])*10n**BigInt(digits)+(fraction?BigInt(fraction)*10n**BigInt(digits-fraction.length):0n);
  }else{
    if(!/^\d+$/.test(s)&&!/^\d{1,3}(?:,\d{3})+$/.test(s)&&!/^\d{1,3}(?:\.\d{3})+$/.test(s)&&!/^\d{1,3}(?: \d{3})+$/.test(s))return null;
    value=BigInt(s.replace(/[,. ]/g,''));
  }
  return value<=BigInt(Number.MAX_SAFE_INTEGER)?Number(value):null;
}
// Rewards are printed either in full ("297,962") or rounded ("2.98M", "1,58M").
// Rounded text never becomes an exact number.
function parsePrintedReward(text){
  const none={exact:null,rounded:null};
  if(typeof text!=='string')return none;
  const exact=parsePrintedScore(text,'piggy');
  if(exact!==null)return {exact,rounded:null};
  return {exact:null,rounded:/[KMB]\s*$/i.test(text)?parsePrintedScore(text,'space'):null};
}
module.exports={parsePrintedScore,parsePrintedReward};
