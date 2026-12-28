'use strict';
// Small text helpers shared by the Council messages.
const day=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
const plain=s=>String(s).replace(/([\\*_~`|>\[\]])/g,'\\$1').replace(/@/g,'@\u200b');
function bullets(lines,max){
  const out=[];let used=0;
  for(const l of lines){
    if(used+l.length+3>max-24)return out.concat('• … and '+(lines.length-out.length)+' more').join('\n');
    out.push('• '+l);used+=l.length+3;
  }
  return out.join('\n');
}
module.exports={day,plain,bullets};
