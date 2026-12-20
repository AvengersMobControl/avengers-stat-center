'use strict';
// Generic private persistence; NO route/map data or credentials are committed.
const {stepsFor,progress,nextBattle,validateBattle,fault,safeCsv}=require('./kraken-entry-core.cjs');
const SCHEMA='avengers_kraken_private';
const identity=require('./kraken-entry-identity.cjs');
function connection(env=process.env){
 if(!env.AVENGERS_KRAKEN_DATABASE_URL)fault('Private Kraken database not configured',503);
 const {neon}=require('@neondatabase/serverless');
 const sql=neon(env.AVENGERS_KRAKEN_DATABASE_URL);
 return (query,params=[])=>sql.query(query,params);
}
async function audit(q,runId,user,action,details={}){
 await q('INSERT INTO '+SCHEMA+'.audit(run_id,actor_id,action,detail) VALUES ($1,$2,$3,$4::jsonb)',
  [runId,user,action,JSON.stringify(details)]);
}
function checkEvent(env){
 const k=String(env.AVENGERS_KRAKEN_ACTIVE_EVENT||'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(k))fault('Kraken event is not opened for entries yet',503);
 return k;
}
async function routes(q,event){
 const rows=await q('SELECT route_id,title,revision FROM '+SCHEMA+'.event_routes WHERE event_key=$1 AND active=true ORDER BY title',[event]);
 return [{id:'custom',title:'Custom Route'},...rows.map(r=>({id:r.route_id,title:r.title,revision:r.revision}))];
}
async function loadouts(q){
 const rows=await q('SELECT code,title FROM '+SCHEMA+'.loadout_catalog ORDER BY code');
 return rows.map(r=>({code:r.code,title:r.title}));
}
async function loadoutCodes(q){return (await loadouts(q)).map(r=>r.code);}
async function sequence(q,event){
 const rows=await q('SELECT tickets_left,map_code FROM '+SCHEMA+'.event_map_sequence WHERE event_key=$1',[event]);
 return Object.fromEntries(rows.map(r=>[String(r.tickets_left),r.map_code]));
}
function privateLastMapChoices(env=process.env){
 // Authoritative candidates are private Vercel configuration, not committed
 // into the PUBLIC repository or Pages static bundles.
 return String(env.AVENGERS_KRAKEN_LAST_MAP_CHOICES||'')
  .split(',').map(x=>x.trim()).filter(x=>/^M([1-9]|10)$/.test(x));
}
async function own(q,user,event,canonicalName=null){
 const rows=await q('SELECT * FROM '+SCHEMA+'.runs WHERE event_key=$1 AND discord_user_id=$2 AND status<>$3 AND COALESCE(canonical_name,\'\')=COALESCE($4,\'\') ORDER BY created_at DESC LIMIT 1',
  [event,user,'rejected',canonicalName]);
 return rows[0]||null;
}
async function existingProfiles(q,user,event){
 const rows=await q('SELECT canonical_name FROM '+SCHEMA+'.runs WHERE event_key=$1 AND discord_user_id=$2 AND status<>$3',[event,user,'rejected']);
 return rows.map(r=>r.canonical_name);
}
async function nameAccount(q,user,event,key,attachLegacy=false){
 if(!identity.isReportedProfile(key))fault('Invalid reported name');
 const existing=await own(q,user.id,event,key);
 if(attachLegacy){
  if(existing)fault('That name already has a run; choose a different name to preserve both runs',409);
  const old=await own(q,user.id,event,null);
  if(!old||!['draft','pending'].includes(old.status))fault('No unnamed draft or pending run to name',409);
  const changed=await q('UPDATE '+SCHEMA+'.runs SET canonical_name=$4,updated_at=now() WHERE id=$1 AND discord_user_id=$2 AND event_key=$3 AND canonical_name IS NULL AND status IN (\'draft\',\'pending\') RETURNING id',[old.id,user.id,event,key]);
  if(changed.length!==1)fault('Run changed; refresh the form',409);
  await audit(q,old.id,user.id,'start',{kind:'name_unlinked_run',reportedName:identity.reportedName(key)});
 }else if(!existing){
  await start(q,user,event,'custom',key);
 }
 return current(q,user.id,event,key);
}
async function getBattles(q,runId){
 return q('SELECT id,battle_no,tickets_left,map_code,tickets_used,loadout,damage_m,notes FROM '+SCHEMA+'.battles WHERE run_id=$1 AND voided_at IS NULL ORDER BY battle_no',[runId]);
}
async function current(q,user,event,canonicalName=null){
 const run=await own(q,user,event,canonicalName);
 if(!run)return {run:null,battles:[],next:null};
 const battles=await getBattles(q,run.id);
 let next=null,lookupIssue=null;
 if(run.status==='draft'){
  try{next=nextBattle(run,battles,await sequence(q,event),privateLastMapChoices(),await loadoutCodes(q));}
  catch(e){lookupIssue=e.message;}
 }
 return {run:{id:run.id,status:run.status,routeId:run.customized?'custom':run.route_id||'custom',
    originalRouteId:run.route_id||null,customized:Boolean(run.customized),
    event:run.event_key,canonicalName:run.canonical_name||null,
    submittedAt:run.submitted_at,reviewNote:run.review_note},battles,next,lookupIssue};
}
async function start(q,user,event,routeId,canonicalName=null){
 if(!/^(custom|[a-z0-9_-]{2,40})$/.test(routeId||''))fault('Select a valid route');
 let name=null,version=null,snapshot=null;
 if(routeId!=='custom'){
  const rows=await q('SELECT revision,steps FROM '+SCHEMA+'.event_routes WHERE route_id=$1 AND event_key=$2 AND active=true',[routeId,event]);
  if(rows.length!==1)fault('That route is not available',404);
  name=routeId;version=Number(rows[0].revision);
  snapshot=stepsFor(rows[0].steps,await loadoutCodes(q)).map(s=>({map:s.map,ticketsUsed:s.ticketsUsed,loadout:s.loadout}));
 }
 const existing=await own(q,user.id,event,canonicalName);
 if(existing){
  if(existing.status!=='draft')return current(q,user.id,event,canonicalName);
  const old=await getBattles(q,existing.id);
  if(old.length&&existing.route_id!==name)fault('Undo existing battles before changing routes',409);
  if(!old.length){
   await q('UPDATE '+SCHEMA+'.runs SET route_id=$2,route_revision=$3,route_snapshot=$4::jsonb,customized=false,customized_at=NULL,updated_at=now() WHERE id=$1 AND status=$5',
    [existing.id,name,version,snapshot?JSON.stringify(snapshot):null,'draft']);
  }
  return current(q,user.id,event,canonicalName);
 }
 const inserted=await q('INSERT INTO '+SCHEMA+'.runs(event_key,discord_user_id,discord_username,canonical_name,route_id,route_revision,route_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) ON CONFLICT DO NOTHING RETURNING id',
  [event,user.id,user.username,canonicalName,name,version,snapshot?JSON.stringify(snapshot):null]);
 if(inserted.length===1)await audit(q,inserted[0].id,user.id,'start',{routeId:routeId});
 return current(q,user.id,event,canonicalName);
}
async function save(q,user,event,canonicalName,input){
 const run=await own(q,user.id,event,canonicalName);
 if(!run||run.status!=='draft')fault('No editable Kraken draft',409);
 const battles=await getBattles(q,run.id);
 const next=nextBattle(run,battles,await sequence(q,event),privateLastMapChoices(),await loadoutCodes(q));
 const b=validateBattle(input,next,await loadoutCodes(q));
 const becomesCustom=Boolean(run.route_snapshot&&!run.customized&&
  next.autoTickets!==null&&b.ticketsUsed!==next.autoTickets);
 // The server recomputes all fields; client-supplied map, player or battle numbers are ignored.
 const rows=await q('INSERT INTO '+SCHEMA+'.battles(run_id,battle_no,tickets_left,map_code,tickets_used,loadout,damage_m,notes) SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE EXISTS(SELECT 1 FROM '+SCHEMA+'.runs WHERE id=$1 AND discord_user_id=$9 AND status=$10) AND (SELECT count(*) FROM '+SCHEMA+'.battles WHERE run_id=$1 AND voided_at IS NULL)=$11 ON CONFLICT DO NOTHING RETURNING id',
  [run.id,b.battleNo,b.ticketsLeft,b.map,b.ticketsUsed,b.loadout,b.damage,b.notes,user.id,'draft',b.battleNo-1]);
 if(rows.length!==1)fault('Another edit was saved; reload the current battle',409);
 if(becomesCustom){
  const switched=await q('UPDATE '+SCHEMA+
   '.runs SET customized=true,customized_at=now(),updated_at=now() WHERE id=$1 AND discord_user_id=$2 AND status=$3 AND customized=false RETURNING id',
   [run.id,user.id,'draft']);
  if(switched.length!==1)fault('Route changed during save; refresh',409);
 }
 await audit(q,run.id,user.id,'battle_saved',{battle:b.battleNo,kind:'new-battle',
  convertedFromPreset:becomesCustom,originalRoute:becomesCustom?run.route_id:null});
 return current(q,user.id,event,canonicalName);
}
async function undo(q,user,event,canonicalName){
 const run=await own(q,user.id,event,canonicalName);
 if(!run||run.status!=='draft')fault('No editable draft',409);
 const rows=await q('UPDATE '+SCHEMA+'.battles SET voided_at=now() WHERE id=(SELECT id FROM '+SCHEMA+'.battles WHERE run_id=$1 AND voided_at IS NULL ORDER BY battle_no DESC LIMIT 1) AND voided_at IS NULL RETURNING battle_no',[run.id]);
 if(rows.length===1)await audit(q,run.id,user.id,'undo',{battle:rows[0].battle_no});
 return current(q,user.id,event,canonicalName);
}
async function submit(q,user,event,canonicalName){
 const run=await own(q,user.id,event,canonicalName);
 if(!run||run.status!=='draft')fault('No editable draft',409);
 const battles=await getBattles(q,run.id);
 if(!progress(battles).complete)fault('Use all 56 tickets before submitting',409);
 if(run.route_snapshot&&!run.customized&&battles.length!==stepsFor(run.route_snapshot,await loadoutCodes(q)).length)
  fault('Preset route is incomplete',409);
 const rows=await q("UPDATE "+SCHEMA+".runs SET status='pending',submitted_at=now(),updated_at=now() WHERE id=$1 AND discord_user_id=$2 AND status='draft' RETURNING id",
  [run.id,user.id]);
 if(rows.length!==1)fault('Already submitted',409);
 await audit(q,run.id,user.id,'submit',{battles:battles.length});
 return current(q,user.id,event,canonicalName);
}

async function reopen(q,user,event,canonicalName){
 const run=await own(q,user.id,event,canonicalName);
 if(!run||!['pending','approved'].includes(run.status))
  fault('Only pending or approved (not exported) submissions can be reopened',409);
 const rows=await q('UPDATE '+SCHEMA+
  '.runs SET status=$3,submitted_at=NULL,review_note=NULL,reviewed_at=NULL,reviewed_by=NULL,updated_at=now() '+
  'WHERE id=$1 AND discord_user_id=$2 AND status=$4 RETURNING id',
  [run.id,user.id,'draft',run.status]);
 if(rows.length!==1)fault('Submission was already reviewed or changed; refresh',409);
 await audit(q,run.id,user.id,'start',{kind:'reopened-submission',previousStatus:run.status,priorApprovalInvalidated:run.status==='approved'});
 return current(q,user.id,event,canonicalName);
}
async function editBattle(q,user,event,canonicalName,input){
 const run=await own(q,user.id,event,canonicalName);
 if(!run||run.status!=='draft')fault('Reopen the pending submission before editing',409);
 const number=Number(input.battleNo);
 if(!Number.isInteger(number)||number<1||number>56)fault('Choose a valid battle');
 const battles=await getBattles(q,run.id);
 const old=battles[number-1];
 if(!old||Number(old.battle_no)!==number)fault('This battle is not in your draft',404);
 const earlier=battles.slice(0,number-1);
 const previous=progress(earlier);
 if(previous.remaining!==Number(old.tickets_left))fault('Stored ticket balances are inconsistent',409);
 const changed=validateBattle(input,{complete:false,nextNumber:number,
  remaining:previous.remaining,map:old.map_code,autoTickets:null,autoLoadout:null},await loadoutCodes(q));
 const changedTickets=changed.ticketsUsed!==Number(old.tickets_used);
 const later=battles.length-number;
 const becomesCustom=Boolean(changedTickets&&run.route_snapshot&&!run.customized);
 // A change to a past ticket allocation invalidates all subsequent map and
 // ticket balances. Preserve those old rows (voided, not deleted) for audit.
 // A confirmation parameter prevents accidental loss of the active entries.
 if(changedTickets&&later>0&&input.confirmDiscardLater!==true)
  fault('Changing tickets will archive '+later+' later battle(s); confirm to continue',409);
 let edited;
 if(changedTickets){
  const results=await q('WITH later AS ('+
   'UPDATE '+SCHEMA+'.battles SET voided_at=now() WHERE run_id=$1 AND battle_no>$2 AND voided_at IS NULL RETURNING id), '+
   'edited AS (UPDATE '+SCHEMA+
   '.battles SET tickets_used=$3,loadout=$4,damage_m=$5,notes=$6 WHERE run_id=$1 AND battle_no=$2 AND voided_at IS NULL RETURNING id) '+
   'SELECT (SELECT count(*) FROM later)::int AS archived,(SELECT count(*) FROM edited)::int AS edited',
   [run.id,number,changed.ticketsUsed,changed.loadout,changed.damage,changed.notes]);
  edited=Number(results[0]?.edited||0);
  if(edited===1&&becomesCustom){
   await q('UPDATE '+SCHEMA+
    '.runs SET customized=true,customized_at=now(),updated_at=now() WHERE id=$1 AND discord_user_id=$2 AND status=$3 AND customized=false',
    [run.id,user.id,'draft']);
  }
 }else{
  const updated=await q('UPDATE '+SCHEMA+
   '.battles SET loadout=$3,damage_m=$4,notes=$5 WHERE run_id=$1 AND battle_no=$2 AND voided_at IS NULL RETURNING id',
   [run.id,number,changed.loadout,changed.damage,changed.notes]);
  edited=updated.length;
 }
 if(edited!==1)fault('Another edit changed this battle; reload',409);
 await audit(q,run.id,user.id,'battle_saved',{kind:'member-edit',
  battle:number,ticketsBefore:Number(old.tickets_used),ticketsAfter:changed.ticketsUsed,
  loadoutBefore:old.loadout,loadoutAfter:changed.loadout,
  damageBefore:String(old.damage_m),damageAfter:String(changed.damage),
  archivedLaterBattles:changedTickets?later:0,convertedFromPreset:becomesCustom});
 return current(q,user.id,event,canonicalName);
}

async function events(q,activeEvent){
 const rows=await q('SELECT event_key,test_mode FROM '+SCHEMA+'.events WHERE event_key<=$1 ORDER BY event_key DESC',[activeEvent]);
 return rows.map(r=>({key:r.event_key,testMode:Boolean(r.test_mode),archived:r.event_key!==activeEvent}));
}
async function reviewEvent(q,activeEvent,requested){
 const key=requested===undefined||requested===null||requested===''?activeEvent:String(requested);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(key))fault('Invalid review event');
 const list=await events(q,activeEvent);
 const selected=list.find(e=>e.key===key);
 if(!selected)fault('Review event not found',404);
 return {...selected,events:list};
}
async function reviewList(q,event,includeDrafts=false){
 const rows=await q('SELECT id,event_key,discord_user_id,discord_username,canonical_name,route_id,customized,status,submitted_at,reviewed_at,reviewed_by,review_note FROM '+SCHEMA+'.runs WHERE event_key=$1 AND ($2::boolean OR status<>$3) ORDER BY submitted_at DESC NULLS LAST LIMIT 200',[event,includeDrafts,'draft']);
 const ids=rows.map(r=>r.id);
 const details=await Promise.all(ids.map(id=>getBattles(q,id)));
 return rows.map((run,i)=>({...run,canonical_name:identity.isReportedProfile(run.canonical_name)?null:run.canonical_name,reported_name:identity.reportedName(run.canonical_name),battles:details[i]}));
}
async function reviewAction(q,reviewer,event,action,input){
 if(!/^[a-f0-9-]{36}$/.test(String(input.runId||'')))fault('Invalid review ID');
 const id=input.runId;
 const rows=await q('SELECT id,status FROM '+SCHEMA+'.runs WHERE id=$1 AND event_key=$2',[id,event]);
 if(rows.length!==1)fault('Submission not found',404);
 const status=rows[0].status;
 if(action==='edit'){
  if(status!=='pending')fault('Only pending runs may be edited',409);
  const battle=Number(input.battleNo),damage=Number(input.damage),notes=String(input.notes||'').trim();
  if(!Number.isInteger(battle)||battle<1||battle>56||input.damage===null||input.damage===undefined||
    String(input.damage).trim()===''||!Number.isFinite(damage)||damage<0||damage>999999999999||
    Math.round(damage*1000)!==damage*1000||notes.length>500)fault('Invalid correction');
  const updated=await q('UPDATE '+SCHEMA+'.battles SET damage_m=$3,notes=$4 WHERE run_id=$1 AND battle_no=$2 AND voided_at IS NULL RETURNING id',
    [id,battle,damage,notes]);
  if(updated.length!==1)fault('Battle missing',404);
  await audit(q,id,reviewer.id,'edit_damage',{battle});
 }else if(['approve','reject','exported'].includes(action)){
  if(status!==(action==='exported'?'approved':'pending'))fault('Invalid review status transition',409);
  const note=String(input.reason||'').trim().slice(0,500);
  if(action==='reject'&&!note)fault('A rejection reason is required');
  const target=action==='approve'?'approved':action==='reject'?'rejected':'exported';
  const updated=await q('UPDATE '+SCHEMA+'.runs SET status=$3,reviewed_by=$4,reviewed_at=now(),review_note=$5,updated_at=now() WHERE id=$1 AND event_key=$2 AND status=$6 RETURNING id',
    [id,event,target,reviewer.id,note,status]);
  if(updated.length!==1)fault('Review status changed; refresh',409);
  await audit(q,id,reviewer.id,action,{note});
 }else fault('Unknown review action');
 return reviewList(q,event);
}
async function exportReview(q,event,includeDrafts=false){
 // Private leader-only review export: show *all* submitted statuses, including
 // pending rows. Never require approval simply to inspect the input.
 const runs=await reviewList(q,event,includeDrafts);
 const lines=[['Event','Status','Canonical Player','Discord Username','Discord User ID',
  'Run ID','Route','Original Preset','Submitted At','Reviewed At','Review Note',
  'Battles in Run','Tickets Used in Run','Total Damage (M)','Run DPT (M)',
  'Battle #','Tickets Left','Map','Tickets Used','Loadout',
  'Battle Damage (M)','Battle DPT (M)','Notes','Reported game name (unverified)']];
 for(const run of runs){
  const tickets=run.battles.reduce((s,b)=>s+Number(b.tickets_used),0);
  const damage=run.battles.reduce((s,b)=>s+Number(b.damage_m),0);
  for(const b of run.battles){
   lines.push([run.event_key,run.status,run.canonical_name||'UNLINKED',
    run.discord_username,run.discord_user_id,run.id,
    run.customized?'custom':run.route_id||'custom',run.route_id||'',
    run.submitted_at||'',run.reviewed_at||'',run.review_note||'',
    run.battles.length,tickets,damage,tickets?damage/tickets:'',
    b.battle_no,b.tickets_left,b.map_code,b.tickets_used,b.loadout,
    b.damage_m,Number(b.damage_m)/Number(b.tickets_used),b.notes,run.reported_name||'']);
  }
 }
 return safeCsv(lines);
}
async function exportApproved(q,event){
 const runs=await reviewList(q,event);
 const lines=[['Event','Canonical player','Discord username','Discord User ID','Run ID','Route','Original preset','Battle #','Tickets Left','Map','Tickets Used','Loadout','Damage (M)','Damage/Ticket (M)','Notes','Reported game name (unverified)']];
 for(const run of runs.filter(r=>r.status==='approved')){
  for(const b of run.battles){
   lines.push([run.event_key,run.canonical_name||'UNLINKED',run.discord_username,run.discord_user_id,run.id,
    run.customized?'custom':run.route_id||'custom',run.route_id||'',b.battle_no,b.tickets_left,b.map_code,b.tickets_used,
    b.loadout,b.damage_m,Number(b.damage_m)/Number(b.tickets_used),b.notes,run.reported_name||'']);
  }
 }
 return safeCsv(lines);
}
module.exports={existingProfiles,nameAccount,connection,checkEvent,routes,loadouts,sequence,current,start,save,undo,reopen,editBattle,submit,events,reviewEvent,reviewList,reviewAction,exportReview,exportApproved};
