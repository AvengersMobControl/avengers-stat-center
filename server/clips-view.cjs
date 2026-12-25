'use strict';
const {CATEGORIES,KINDS,HEROES,MAX_SECONDS,MAX_BYTES,filterClips}=require('./clips-core.cjs');
const STORE='https://*.private.blob.vercel-storage.com';
const CSS=`
:root{color-scheme:dark}*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:#07101d;color:#ecf4ff;font:16px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1180px;margin:auto;padding:16px 16px 70px}a{color:#9cddff}h1{margin:0;font-size:1.6rem}h2{margin:0;font-size:1.2rem;overflow-wrap:anywhere}p{margin:6px 0;color:#bbcae0}
.head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:12px 0 14px}
button,.button{font:inherit;font-weight:650;color:#ecf4ff;background:#1b2e49;border:1px solid #35507a;border-radius:9px;padding:10px 14px;min-height:44px;cursor:pointer}
button:disabled{opacity:.5;cursor:default}.main{background:#9cddff;border-color:#9cddff;color:#082033}.danger{border-color:#8f4452;color:#ffc4ca}
:focus-visible{outline:3px solid #ffd76a;outline-offset:2px}
label{display:block;font-size:.88rem;color:#c3d2e8}
input,select,textarea{display:block;width:100%;margin-top:4px;font:inherit;font-size:16px;color:#ecf4ff;background:#0a1626;border:1px solid #46618a;border-radius:8px;padding:10px;min-height:44px}
input[type=date]{-webkit-appearance:none;appearance:none}textarea{min-height:76px;resize:vertical}
.chips{display:flex;gap:8px;overflow-x:auto;padding:12px 0;scrollbar-width:none}.chips button{white-space:nowrap;border-radius:22px}.chips [aria-pressed=true]{background:#ecf4ff;border-color:#ecf4ff;color:#0a1626}
.wrap{flex-wrap:wrap;overflow:visible;padding:6px 0}.wrap button{padding:6px 12px;min-height:38px;font-weight:500}
details{border:1px solid #2a4263;border-radius:10px;background:#0f1c30}summary{padding:12px 14px;cursor:pointer;font-weight:650;min-height:44px}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px;padding:2px 14px 14px}
.status{display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:44px;margin:10px 0}.status p{margin:0}.link{background:none;border:0;color:#9cddff;padding:8px 0}
.note{border-left:3px solid #ffd76a;padding:8px 12px;background:#141f35;color:#ecf4ff}
#list{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px;list-style:none;margin:0;padding:0}
.card{display:flex;flex-direction:column;justify-content:flex-start;width:100%;height:100%;text-align:left;padding:0;overflow:hidden;background:#101e33;border-color:#2a4263;font-weight:400}.card:hover{border-color:#9cddff}
.thumb{display:block;position:relative;aspect-ratio:4/3;width:100%;overflow:hidden;background:#050b14}.thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.time{position:absolute;right:6px;bottom:6px;background:rgba(0,0,0,.8);border-radius:5px;padding:1px 6px;font-size:.82rem;font-variant-numeric:tabular-nums}
.text{display:block;padding:10px 12px 12px;min-width:0}.text b,.text span{display:block;overflow-wrap:anywhere}.text b{line-height:1.3;margin-bottom:3px}.text span{font-size:.88rem;color:#b3c4dd}.text .score{color:#ffd88a}
dialog{width:min(760px,100%);max-width:100%;max-height:100dvh;margin:auto;border:1px solid #35507a;border-radius:14px;background:#0d192b;color:inherit;padding:16px;overflow:auto}dialog::backdrop{background:rgba(2,6,12,.8)}
.bar{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px}video{display:block;width:100%;max-height:68dvh;background:#000;border-radius:9px}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:12px 0}dt{color:#9fb2ce}dd{margin:0;overflow-wrap:anywhere}.pre{white-space:pre-wrap;overflow-wrap:anywhere;color:#ecf4ff}
.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}form{display:grid;gap:14px}form p{margin:0}.error{color:#ffb9bf}progress{width:100%;height:12px;accent-color:#9cddff}
@media(max-width:600px){#list{grid-template-columns:minmax(0,1fr);gap:10px}.card{flex-direction:row;align-items:stretch}.thumb{flex:0 0 34%;width:auto;aspect-ratio:auto;min-height:112px}.text{align-self:center;flex:1}dialog{margin:0;width:100%;min-height:100dvh;border:0;border-radius:0}}
@media(prefers-reduced-motion:no-preference){.card{transition:border-color .15s}}`;
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shell=body=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Clips · AVENGERS</title><style>'+CSS+'</style></head><body><main><a href="/">Back to Stat Center</a>'+body+'</main></body></html>';
function send(res,status,body){
  // Upload links go to vercel.com; playback links go to the private store.
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self' https://vercel.com; img-src "+STORE+"; media-src blob: "+STORE+"; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  res.setHeader('Content-Type','text/html; charset=utf-8');
  return res.status(status).send(shell(body));
}
const options=(o,first)=>(first===undefined?'':'<option value="">'+esc(first)+'</option>')+Object.entries(o).map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('');
const select=(name,label,o,first)=>'<label>'+label+'<select name="'+name+'">'+options(o,first)+'</select></label>';
const denied=res=>send(res,403,'<div class="head"><h1>Clips</h1></div><p>Clips are only for members of the AVENGERS Discord server. Guest passes can’t open them.</p><p><a href="/api/auth/discord/login?returnTo=%2Fapi%2Fclips">Sign in with Discord</a></p>');
const message=(res,status,text)=>send(res,status,'<div class="head"><h1>Clips</h1></div><p role="alert">'+esc(text)+'</p>');
function page(res){
  return send(res,200,
    '<div class="head"><h1>Clips</h1><button class="main" id="add" disabled>Add a clip</button></div>'+
    '<form id="filters" style="display:block"><label>Search<input type="search" name="q" placeholder="Title, player, hero or tag" autocomplete="off"></label>'+
    '<div class="chips" id="categories" role="group" aria-label="What the clip shows"></div>'+
    '<details id="more"><summary>Filters <span id="active"></span></summary><div class="grid2">'+
    select('kind','Event',KINDS,'Any event')+select('player','Player',{},'Anyone')+select('clan','Clan',{AVENGERS:'AVENGERS','AV-2':'AV-2'},'Either clan')+
    select('hero','Hero',{},'Any hero')+select('tag','Tag',{},'Any tag')+select('top','Finish',{1:'1st',3:'Top 3',10:'Top 10',25:'Top 25'},'Any finish')+
    select('length','Length',{short:'Under 30 seconds',medium:'30 to 59 seconds',long:'1 to 2 minutes'},'Any length')+
    '<label><span id="minLabel">Score at least</span><input name="min" type="number" inputmode="decimal" min="0" step="any"></label><label><span id="maxLabel">Score at most</span><input name="max" type="number" inputmode="decimal" min="0" step="any"></label>'+
    '<label>Sparks at least<input name="sparks" type="number" inputmode="numeric" min="0"></label><label>Played from<input name="from" type="date"></label><label>Played to<input name="to" type="date"></label>'+
    select('by','Added by',{},'Anyone')+
    '</div></details><div class="status"><p id="count" role="status">Loading clips…</p><button type="button" class="link" id="clear" hidden>Clear filters</button></div>'+
    '<label style="max-width:240px;margin-bottom:14px">Sort by<select name="sort">'+options({score:'Highest score',rank:'Best finish',played:'Latest played',short:'Shortest'},'Newest added')+'</select></label></form>'+
    '<p class="note" id="notice" hidden></p><ul id="list"></ul><div class="actions"><button id="show" hidden>Show more</button></div>'+
    '<dialog id="player" aria-labelledby="playTitle"><div class="bar"><h2 id="playTitle"></h2><button type="button" data-close>Close</button></div><video id="video" controls playsinline></video><p class="error" id="playError" role="alert"></p><div id="facts"></div>'+
    '<div class="actions"><button type="button" id="copy">Copy link</button><button type="button" id="edit">Edit</button><button type="button" class="danger" id="remove">Delete</button></div></dialog>'+
    '<dialog id="editor" aria-labelledby="editTitle"><div class="bar"><h2 id="editTitle">Add a clip</h2><button type="button" data-close>Close</button></div><form id="form">'+
    '<div id="fileRow"><label>Video, up to 2 minutes<input type="file" name="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"></label><p id="fileInfo" role="status"></p></div>'+
    '<label>Title<input name="title" maxlength="100" required autocomplete="off"></label>'+
    select('category','What it shows',CATEGORIES)+
    '<label>Player<input name="player" list="people" placeholder="Type part of a name" autocomplete="off" maxlength="128"></label><datalist id="people"></datalist>'+
    '<div id="resultRow" hidden><label>Result<select name="result"></select></label></div>'+
    '<div id="eventRow" class="grid2" style="padding:0">'+select('kind','Event',KINDS,'None')+'<label>Date played<input type="date" name="recordedOn"></label></div>'+
    '<div><label>Heroes, separated by commas<input name="heroes" autocomplete="off"></label><div class="chips wrap" id="heroPicks" role="group" aria-label="Add a hero"></div></div>'+
    '<label>Tags, separated by commas<input name="tags" autocomplete="off" placeholder="comeback, solo"></label>'+
    '<label>Notes<textarea name="notes" maxlength="1000"></textarea></label>'+
    '<progress id="progress" max="100" value="0" hidden aria-label="Upload progress"></progress><p id="formStatus" role="status"></p><p class="error" id="formError" role="alert"></p>'+
    '<div class="actions" style="margin:0"><button class="main" id="save">Upload clip</button></div></form></dialog>'+
    '<script src="/api/clips?view=script" defer></script>');
}
function browser(filterClips,C){
  const $=id=>document.getElementById(id),filters=$('filters'),form=$('form'),F=n=>filters.elements.namedItem(n),E=n=>form.elements.namedItem(n);
  const NAMES=['q','category','kind','player','clan','hero','tag','top','length','min','max','sparks','from','to','by','sort'],API='/api/clips';
  const UNITS={space:'billion lightyears',piggy:'lines',flash:'lines',kraken:'million damage'};
  let clips=[],people=[],category='',limit=48,open=null,editing=null,media=null,busy=false,retried=false,resultsFor=null,loaded=0,started=null;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;if(cls)n.className=cls;return n;};
  const num=(v,d=0)=>Number(v).toLocaleString('en-US',{maximumFractionDigits:d});
  const score=(kind,v)=>kind==='space'?num(v,1)+'B lightyears':kind==='kraken'?num(v,1)+'M damage':num(v)+' lines';
  const day=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
  const time=s=>{const n=Math.max(1,Math.round(s));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');};
  const place=n=>{const t=n%100,o=n%10;return num(n)+(t>10&&t<14?'th':o===1?'st':o===2?'nd':o===3?'rd':'th');};
  const split=v=>v.split(',').map(s=>s.trim()).filter(Boolean);
  const eventText=c=>c.kind?(c.result?c.result.label:C.kinds[c.kind])+(c.date?', '+day(c.date):''):c.date?day(c.date):'';
  async function call(query,body){
    const r=await fetch(API+(query||''),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
    let data={};try{data=await r.json();}catch{}
    if(!r.ok)throw Error(data.error||(r.redirected?'Your sign-in expired. Reload the page.':'Something went wrong. Try again.'));
    return data;
  }
  /* ---------- Filters ---------- */
  const state=()=>Object.fromEntries(NAMES.map(n=>[n,n==='category'?category:F(n).value.trim()]));
  function fill(select,values){
    const keep=select.value,first=select.options[0];
    select.replaceChildren(first,...values.map(v=>new Option(v,v)));
    if(keep&&!values.includes(keep))select.add(new Option(keep,keep));
    select.value=keep;
  }
  const distinct=values=>[...new Map(values.filter(Boolean).map(v=>[v.toLowerCase(),v])).values()].sort((a,b)=>a.localeCompare(b));
  function choices(){
    fill(F('player'),distinct(clips.map(c=>c.player)));fill(F('hero'),distinct(clips.flatMap(c=>c.heroes)));
    fill(F('tag'),distinct(clips.flatMap(c=>c.tags)));fill(F('by'),distinct(clips.map(c=>c.addedBy)));
    $('heroPicks').replaceChildren(...distinct([...C.heroes,...clips.flatMap(c=>c.heroes)]).slice(0,24).map(h=>{
      const b=el('button',h);b.type='button';b.onclick=()=>{const now=split(E('heroes').value),i=now.findIndex(x=>x.toLowerCase()===h.toLowerCase());
        if(i<0)now.push(h);else now.splice(i,1);E('heroes').value=now.join(', ');pressHeroes();};return b;}));
  }
  function pressHeroes(){const now=split(E('heroes').value).map(h=>h.toLowerCase());for(const b of $('heroPicks').children)b.setAttribute('aria-pressed',String(now.includes(b.textContent.toLowerCase())));}
  function address(id){
    const p=new URLSearchParams();for(const [k,v]of Object.entries(state()))if(v)p.set(k,v);
    if(id)p.set('clip',id);
    return API+(p.size||[...p].length?'?'+p:'');
  }
  function render(){
    const f=state(),unit=UNITS[f.kind],scored=Boolean(unit);
    for(const n of ['min','max']){F(n).disabled=!scored;F(n).placeholder=scored?unit:'Pick event';}
    F('sort').options[1].disabled=!scored;
    if(!scored&&f.sort==='score'){F('sort').value='';f.sort='';}
    for(const b of $('categories').children)b.setAttribute('aria-pressed',String(b.value===category));
    const extra=NAMES.filter(n=>!['q','category','sort'].includes(n)&&f[n]&&(scored||!['min','max'].includes(n))).length;
    $('active').textContent=extra?'('+extra+' on)':'';
    const any=Boolean(extra||f.q||f.category);$('clear').hidden=!any;
    const found=filterClips(clips,f);
    $('count').textContent=!clips.length?'No clips yet. Add the first one.':found.length?num(found.length)+(any?' of '+num(clips.length):'')+(clips.length===1||found.length===1&&!any?' clip':' clips'):'No clips match. Try fewer filters.';
    $('list').replaceChildren(...found.slice(0,limit).map(card));$('show').hidden=found.length<=limit;
    history.replaceState(null,'',address(open&&open.id));
  }
  function card(c){
    const li=el('li'),b=el('button',null,'card'),t=el('span',null,'thumb'),x=el('span',null,'text');b.type='button';
    if(c.thumb){const i=new Image();i.loading='lazy';i.alt='';i.onerror=()=>i.remove();i.src=c.thumb;t.append(i);}
    t.append(el('span',time(c.seconds),'time'));x.append(el('b',c.title));
    if(c.player)x.append(el('span',c.player));
    const e=eventText(c);if(e)x.append(el('span',e));
    if(c.result)x.append(el('span',score(c.kind,c.result.score)+(c.result.rank?', '+place(c.result.rank):''),'score'));
    b.append(t,x);b.onclick=()=>play(c);li.append(b);return li;
  }
  /* ---------- Player ---------- */
  async function source(at){
    const id=open.id,{url}=await call('?view=video&id='+id);
    if(!open||open.id!==id)return;
    const v=$('video');v.src=url;
    if(at)v.addEventListener('loadedmetadata',()=>{v.currentTime=at;},{once:true});
    v.play().catch(()=>{}); // some phones wait for a tap
  }
  async function play(c){
    open=c;retried=false;$('playTitle').textContent=c.title;$('playError').textContent='';
    const facts=el('dl'),add=(k,v)=>{if(v)facts.append(el('dt',k),el('dd',v));};
    add('Player',c.player);add('Event',eventText(c));
    if(c.result){add('Score',score(c.kind,c.result.score));add('Finish',c.result.rank?place(c.result.rank):'');add('Sparks',c.result.sparks?num(c.result.sparks):'');}
    add('Shows',C.categories[c.category]);add('Heroes',c.heroes.join(', '));add('Tags',c.tags.join(', '));
    add('Added',c.addedBy+', '+new Date(c.added).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}));
    $('facts').replaceChildren(...(c.notes?[el('p',c.notes,'pre')]:[]),facts);
    $('edit').hidden=$('remove').hidden=!c.canEdit;$('remove').textContent='Delete';$('copy').textContent='Copy link';
    if(!$('player').open)$('player').showModal();
    history.replaceState(null,'',address(c.id));
    try{await source();}catch(e){$('playError').textContent=e.message;}
  }
  $('video').addEventListener('error',async()=>{
    if(!open||!$('video').getAttribute('src'))return;
    if(retried){$('playError').textContent='This device can’t play this clip. Try another browser.';return;}
    retried=true;try{await source($('video').currentTime);}catch(e){$('playError').textContent=e.message;} // the link may have expired
  });
  $('player').addEventListener('close',()=>{const v=$('video');v.pause();v.removeAttribute('src');v.load();open=null;history.replaceState(null,'',address());});
  $('copy').onclick=async()=>{
    const link=location.origin+API+'?clip='+open.id;
    try{await navigator.clipboard.writeText(link);$('copy').textContent='Copied';}catch{prompt('Copy this link',link);}
  };
  $('remove').onclick=async()=>{
    if($('remove').textContent==='Delete'){$('remove').textContent='Tap again to delete for good';return;}
    const c=open;$('remove').disabled=true;
    try{await call('',{action:'delete',id:c.id});clips=clips.filter(x=>x.id!==c.id);$('player').close();choices();render();}
    catch(e){$('playError').textContent=e.message;}finally{$('remove').disabled=false;}
  };
  $('edit').onclick=()=>{const c=open;$('player').close();edit(c);};
  /* ---------- Add and edit ---------- */
  function edit(c){
    editing=c||null;media=null;resultsFor=null;form.reset();$('formError').textContent=$('formStatus').textContent=$('fileInfo').textContent='';$('progress').hidden=true;
    $('editTitle').textContent=c?'Edit clip':'Add a clip';$('save').textContent=c?'Save changes':'Upload clip';$('fileRow').hidden=Boolean(c);E('category').value=c?c.category:'highlight';
    if(c){for(const n of ['title','notes'])E(n).value=c[n];E('heroes').value=c.heroes.join(', ');E('tags').value=c.tags.join(', ');E('player').value=c.player||'';E('kind').value=c.kind||'';E('recordedOn').value=c.recordedOn||'';}
    else{try{E('player').value=localStorage.getItem('avengers-my-player')||'';}catch{}}
    pressHeroes();pickPlayer(c&&c.eventId?c.eventId+'~'+(c.poolSlot||''):'');$('editor').showModal();
  }
  async function pickPlayer(chosen){
    const typed=E('player').value.trim(),name=people.find(p=>p.toLowerCase()===typed.toLowerCase());
    if(name===resultsFor)return;
    resultsFor=name;$('resultRow').hidden=!name;E('result').replaceChildren(new Option('Loading results…',chosen||''));eventRow();
    if(!name)return;
    E('player').value=name;
    let rows=[],failed=false;try{rows=(await call('?view=results&player='+encodeURIComponent(name))).results;}catch{failed=true;}
    if(resultsFor!==name)return;
    const list=rows.map(r=>new Option(r.label+', '+day(r.date)+': '+score(r.kind,r.score)+(r.rank?', '+place(r.rank):''),r.eventId+'~'+(r.poolSlot||'')));
    if(chosen&&!list.some(o=>o.value===chosen))list.unshift(new Option('Keep the linked result',chosen));
    E('result').replaceChildren(new Option(failed?'Results didn’t load. You can link one later':'Not listed yet, or no result',''),...list);E('result').value=chosen||'';eventRow();
  }
  const eventRow=()=>{$('eventRow').hidden=Boolean(resultsFor&&E('result').value);};
  E('player').addEventListener('input',()=>pickPlayer());E('player').addEventListener('change',()=>pickPlayer());E('result').addEventListener('change',eventRow);E('heroes').addEventListener('input',pressHeroes);
  const wait=(target,name,ms)=>new Promise((ok,no)=>{
    const done=f=>()=>{clearTimeout(t);target.removeEventListener(name,good);target.removeEventListener('error',bad);f();},good=done(ok),bad=done(()=>no(Error(name))),t=setTimeout(bad,ms);
    target.addEventListener(name,good);target.addEventListener('error',bad);});
  /** Length and a preview picture are read on the device, before anything uploads. */
  async function inspect(file){
    const extension=({'video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm'}[file.type]||(file.name.match(/\.(mp4|mov|webm)$/i)||[])[1]||'').toLowerCase();
    if(!extension)throw Error('Use an MP4, MOV or WebM video.');
    if(file.size>C.maxBytes)throw Error('That video is '+num(file.size/1048576)+' MB. The limit is '+num(C.maxBytes/1048576)+' MB.');
    const v=document.createElement('video'),url=URL.createObjectURL(file);v.muted=true;v.playsInline=true;v.preload='auto';
    try{
      v.src=url;v.load();
      try{await wait(v,'loadedmetadata',15000);}catch{throw Error('This browser can’t read that video. Save it as an MP4 and try again.');}
      if(!Number.isFinite(v.duration)){v.currentTime=1e7;await wait(v,'durationchange',8000).catch(()=>{});} // screen recorders omit the length
      const duration=v.duration;
      if(!(duration>0)||!Number.isFinite(duration))throw Error('The length of that video couldn’t be read. Save it as an MP4 and try again.');
      if(duration>C.maxSeconds)throw Error('That video is '+time(duration)+' long. Trim it to 2 minutes or less.');
      let thumb=null;
      try{
        const ready=wait(v,'seeked',8000);v.currentTime=Math.min(duration/3,5);await ready;
        if(v.videoWidth){const k=Math.min(1,480/Math.max(v.videoWidth,v.videoHeight)),c=document.createElement('canvas');c.width=Math.round(v.videoWidth*k);c.height=Math.round(v.videoHeight*k);
          c.getContext('2d').drawImage(v,0,0,c.width,c.height);thumb=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.75));}
      }catch{} // a clip without a preview picture is still fine
      const edges=await Promise.all([file.slice(0,2097152),file.slice(-2097152)].map(b=>b.arrayBuffer())),text=edges.map(b=>new TextDecoder('latin1').decode(b)).join('');
      return {file,extension,duration,thumb,hevc:extension!=='webm'&&/hvc1|hev1/.test(text)};
    }finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(url);}
  }
  E('file').addEventListener('change',async()=>{
    const file=E('file').files[0];media=null;$('formError').textContent='';if(!file){$('fileInfo').textContent='';return;}
    $('fileInfo').textContent='Checking the video…';$('save').disabled=true;
    try{const m=await inspect(file);if(E('file').files[0]!==file)return;media=m;
      $('fileInfo').textContent=time(m.duration)+', '+num(file.size/1048576,1)+' MB.'+(m.hevc?' This is an iPhone HEVC video, which some Windows and Android browsers can’t play. To avoid that, set Camera > Formats to Most Compatible before recording.':'');}
    catch(e){$('fileInfo').textContent='';$('formError').textContent=e.message;}finally{$('save').disabled=false;}
  });
  const put=(url,body,type,progress)=>new Promise((ok,no)=>{
    const x=new XMLHttpRequest();x.open('PUT',url);x.setRequestHeader('Content-Type',type);
    if(progress)x.upload.onprogress=e=>{if(e.lengthComputable)progress(e.loaded/e.total);};
    x.onload=()=>x.status>=200&&x.status<300?ok():no(Error('The upload was refused. Try again.'));x.onerror=()=>no(Error('The upload was interrupted. Check your connection and try again.'));x.send(body);});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;$('formError').textContent='';
    const typed=E('player').value.trim(),linked=resultsFor?E('result').value:'',cut=linked.lastIndexOf('~');
    const details={title:E('title').value,notes:E('notes').value,category:E('category').value,player:typed||null,heroes:split(E('heroes').value),tags:split(E('tags').value),
      ...(linked?{eventId:linked.slice(0,cut),poolSlot:linked.slice(cut+1)||null}:{kind:E('kind').value||null,recordedOn:E('recordedOn').value||null})};
    if(!editing&&!media){$('formError').textContent='Choose a video first.';E('file').focus();return;}
    busy=true;$('save').disabled=true;
    try{
      if(editing){$('formStatus').textContent='Saving…';await call('',{action:'edit',id:editing.id,details});}
      else{
        $('formStatus').textContent='Uploading. Keep this page open.';$('progress').value=0;$('progress').hidden=false;
        // Trying again after a dropped connection continues the same clip instead of adding a second one.
        const again=started&&started.media===media&&Date.now()-started.at<1200000;
        if(!again)started={media,at:Date.now(),...await call('',{action:'begin',details,file:{extension:media.extension,bytes:media.file.size,duration:media.duration}})};
        const {id,uploads}=started;
        if(media.thumb)await put(uploads.thumb,media.thumb,'image/jpeg').catch(()=>{});
        await put(uploads.video,media.file,uploads.videoType,p=>{$('progress').value=p*100;});
        await call('',{action:'finish',id});started=null;
        if(again)await call('',{action:'edit',id,details});
      }
      busy=false;$('editor').close();await load();
    }catch(e){$('formError').textContent=e.message;}
    finally{busy=false;$('save').disabled=false;$('formStatus').textContent='';$('progress').hidden=true;}
  });
  /* ---------- Page ---------- */
  for(const d of document.querySelectorAll('dialog')){
    d.querySelector('[data-close]').onclick=()=>{if(!(busy&&d===$('editor')))d.close();};
    d.addEventListener('cancel',e=>{if(busy&&d===$('editor'))e.preventDefault();});
  }
  addEventListener('beforeunload',e=>{if(busy)e.preventDefault();});
  async function load(){
    const data=await call('?view=data');clips=data.clips;people=data.people;loaded=Date.now();
    $('people').replaceChildren(...people.map(p=>new Option(p,p)));
    $('notice').hidden=data.statsReady;$('notice').textContent='Scores and finishes didn’t load, so those filters won’t find anything right now. Reload in a minute.';
    $('add').disabled=false;choices();render();
  }
  for(const [v,l]of [['','All'],...Object.entries(C.categories)]){const b=el('button',l);b.type='button';b.value=v;b.onclick=()=>{category=v;limit=48;render();};$('categories').append(b);}
  const start=new URLSearchParams(location.search);
  for(const n of NAMES){const v=start.get(n);if(!v)continue;
    if(n==='category')category=Object.hasOwn(C.categories,v)?v:'';
    else{const f=F(n);if(['player','hero','tag','by'].includes(n))f.add(new Option(v,v));f.value=v;}}
  $('more').open=matchMedia('(min-width:900px)').matches;
  filters.addEventListener('submit',e=>e.preventDefault());
  filters.addEventListener('input',()=>{limit=48;render();});
  $('clear').onclick=()=>{const sort=F('sort').value;filters.reset();F('sort').value=sort;category='';limit=48;render();};
  $('show').onclick=()=>{limit+=48;render();};$('add').onclick=()=>edit();
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&loaded&&Date.now()-loaded>2700000&&!busy&&!open&&!$('editor').open)load().catch(()=>{});}); // preview links last an hour
  load().then(()=>{const id=start.get('clip');if(!id)return;const c=clips.find(x=>x.id===id);if(c)play(c);else{$('notice').textContent='That clip was removed.';$('notice').hidden=false;}})
    .catch(e=>{$('count').textContent=e.message;});
}
function script(res){
  res.setHeader('Content-Type','application/javascript; charset=utf-8');
  return res.status(200).send('('+browser+')('+filterClips+','+JSON.stringify({categories:CATEGORIES,kinds:KINDS,heroes:HEROES,maxSeconds:MAX_SECONDS,maxBytes:MAX_BYTES})+');');
}
module.exports={page,script,denied,message};
