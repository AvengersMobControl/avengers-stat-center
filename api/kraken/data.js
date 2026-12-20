'use strict';
const auth=require('../../server/kraken-entry-auth.cjs');
const store=require('../../server/kraken-entry-store.cjs');
const identities=require('../../server/kraken-entry-identity.cjs');
async function profilesFor(q,user,event){
 const existing=await store.existingProfiles(q,user.id,event);
 let linked;
 try{linked=await identities.linkedProfiles(user.id);}
 catch{
  // An identity lookup outage is not a membership denial. Resume only
  // this Discord user's existing event runs; allow self-reported new names.
  linked=existing.filter(x=>typeof x==='string'&&!identities.isReportedProfile(x));
  console.warn('Private Kraken identity lookup temporarily unavailable; allowing member-owned entry');
 }
 return identities.entryProfiles(linked,existing);
}
async function initState(q,user,event,requested){
 const profiles=await profilesFor(q,user,event);
 const selected=identities.selectEntryProfile(profiles,requested);
 return {event,testMode:process.env.AVENGERS_KRAKEN_TEST_MODE==='true',who:{name:user.username,admin:await auth.isReviewer(user)},
  profiles,selectedProfile:selected,routes:await store.routes(q,event),loadouts:await store.loadouts(q),
  ...(selected?await store.current(q,user.id,event,identities.storageProfile(selected)):{run:null,battles:[],next:null,lookupIssue:null})};
}
module.exports=async function handler(req,res){
 auth.headers(res);
 if(!['GET','POST'].includes(req.method))return auth.json(res,405,{error:'Method not allowed'});
 let user;
 try{user=await auth.authenticate(req);}catch{return auth.json(res,503,{error:'Member verification unavailable'});}
 if(!user)return auth.json(res,403,{error:'Verified non-guest AVENGERS Discord membership is required'});
 if(req.method==='POST'&&!auth.guardPost(req))return auth.json(res,403,{error:'Origin or content type not accepted'});
 try{
  const event=store.checkEvent(process.env),q=store.connection();
  if(req.method==='GET'){
   const mode=String(req.query?.mode||'init');
   if(mode==='init'){
    return auth.json(res,200,await initState(q,user,event,req.query?.profile));
   }
   if(!await auth.isReviewer(user))return auth.json(res,403,{error:'Reviewer access required'});
   const selected=await store.reviewEvent(q,event,req.query?.event);
   if(mode==='review')return auth.json(res,200,{event:selected.key,archived:selected.archived,events:selected.events,runs:await store.reviewList(q,selected.key,selected.archived)});
   if(mode==='review-csv'){
    const csv=await store.exportReview(q,selected.key,selected.archived);
    res.setHeader('Content-Type','text/csv; charset=utf-8');
    res.setHeader('Content-Disposition','attachment; filename="avengers-kraken-'+
     (selected.testMode?'TEST-REVIEW-DO-NOT-IMPORT-':'review-')+selected.key+'.csv"');
    return res.status(200).send(csv);
   }
   if(mode==='csv'){
    const csv=await store.exportApproved(q,selected.key);
    res.setHeader('Content-Type','text/csv; charset=utf-8');
    res.setHeader('Content-Disposition','attachment; filename="avengers-kraken-'+(selected.testMode?'TEST-DO-NOT-IMPORT-':'approved-')+selected.key+'.csv"');
    return res.status(200).send(csv);
   }
   return auth.json(res,404,{error:'Unknown mode'});
  }
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
  if(!body||typeof body!=='object'||Array.isArray(body)||JSON.stringify(body).length>3500)
   return auth.json(res,400,{error:'Invalid request body'});
  if(body.event!==event)return auth.json(res,409,{error:'Kraken event changed. Refresh the form before continuing.'});
  if(['edit','approve','reject','exported'].includes(body.action)){
   if(!await auth.isReviewer(user))return auth.json(res,403,{error:'Reviewer access required'});
   return auth.json(res,200,{runs:await store.reviewAction(q,user,event,body.action,body)});
  }
  const profiles=await profilesFor(q,user,event);
  if(body.action==='nameAccount'){
   let key=identities.reportedProfileKey(body.name);
   const attach=body.attachLegacy===true;
   const matching=profiles.find(p=>p!==identities.LEGACY_PROFILE&&
    (identities.reportedName(p)||p).toLowerCase()===identities.reportedName(key).toLowerCase());
   if(matching&&!attach)return auth.json(res,200,await initState(q,user,event,matching));
   if(matching&&attach)return auth.json(res,409,{error:'That name already has an account option. Select it or enter a different name to preserve the unnamed run.'});
   if(attach&&!profiles.includes(identities.LEGACY_PROFILE))return auth.json(res,409,{error:'No unnamed run to rename'});
   await store.nameAccount(q,user,event,key,attach);
   return auth.json(res,200,await initState(q,user,event,key));
  }
  const selected=identities.selectEntryProfile(profiles,body.profile,true);
  const profile=identities.storageProfile(selected);
  let result;
  if(body.action==='start')result=await store.start(q,user,event,String(body.routeId||''),profile);
  else if(body.action==='save')result=await store.save(q,user,event,profile,body);
  else if(body.action==='undo')result=await store.undo(q,user,event,profile);
  else if(body.action==='reopen')result=await store.reopen(q,user,event,profile);
  else if(body.action==='editBattle')result=await store.editBattle(q,user,event,profile,body);
  else if(body.action==='submit')result=await store.submit(q,user,event,profile);
  else return auth.json(res,400,{error:'Unknown action'});
  return auth.json(res,200,result);
 }catch(e){
  const status=Number(e.status)||500;
  if(status>=500)console.error('Private Kraken entry action failed',e.message);
  return auth.json(res,status,{error:status>=500?'Private Kraken service unavailable':e.message});
 }
};
