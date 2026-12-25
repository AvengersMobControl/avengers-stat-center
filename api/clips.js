'use strict';
/**
 * Private clip library. Every request needs a signed Discord session (never a
 * guest pass) and live membership of the AVENGERS server.
 */
const auth=require('../server/kraken-entry-auth.cjs');
const {owner}=require('./roster-editor.js');
const core=require('../server/clips-core.cjs');
const store=require('../server/clips-store.cjs');
const {media}=require('../server/clips-media.cjs');
const {results}=require('../server/clips-results.cjs');
const page=require('../server/clips-view.cjs');
const ORIGIN='https://avengers-stat-center.vercel.app';
const UUID=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const MEMBER_CACHE=60000; // someone who leaves the server loses access within a minute
function create({env=process.env,httpFetch=(...a)=>fetch(...a),connect=store.connection,files=media(env),published=results(),origin=ORIGIN,log=console.error}={}){
  const members=new Map();
  async function signedIn(req){
    const session=auth.sessionFromRequest(req,env);
    if(!session)return null;
    const hit=members.get(session.id);
    if(hit&&Date.now()-hit.at<MEMBER_CACHE)return {...hit.member,username:session.username};
    const member=await auth.authenticate(req,env,httpFetch);
    if(!member){members.delete(session.id);return null;}
    if(members.size>500)members.clear();
    members.set(session.id,{at:Date.now(),member});
    return member;
  }
  async function tidy(q){
    const rows=await store.leftovers(q);
    if(!rows.length)return;
    await files.erase(rows);
    await store.filesRemoved(q,rows.map(r=>r.id));
  }
  async function clip(q,id){
    const row=UUID.test(String(id||''))?await store.one(q,id):null;
    if(!row||row.status==='deleted')core.fault('That clip is no longer here.',404);
    return row;
  }
  async function get(req,res,member){
    const view=req.query?.view,leader=Boolean(owner(req,env));
    const q=connect(env);files.configured();
    if(view==='data'){
      const [rows,index]=await Promise.all([store.ready(q),published().catch(()=>null)]);
      const clips=await Promise.all(rows.map(async row=>({...core.present(row,index,member,leader),thumb:row.has_thumb?await files.thumbUrl(row):null})));
      return res.status(200).json({clips,statsReady:Boolean(index),
        people:index?[...index.people.keys()].sort((a,b)=>a.localeCompare(b)):[]});
    }
    if(view==='results'){
      const index=await published().catch(()=>core.fault('Results could not load. Try again shortly.',503));
      return res.status(200).json({results:index.rowsFor(String(req.query.player||'').slice(0,128)).slice(0,60)
        .map(({eventId,poolSlot,label,date,score,rank,kind})=>({eventId,poolSlot,label,date,score,rank,kind}))});
    }
    if(view==='video'){
      const row=await clip(q,req.query.id);
      if(row.status!=='ready')core.fault('That clip is still uploading.',409);
      return res.status(200).json({url:await files.videoUrl(row)});
    }
    return res.status(404).json({error:'Not found.'});
  }
  async function post(req,res,member){
    if(!auth.guardPost(req,{AVENGERS_KRAKEN_ORIGIN:origin}))core.fault('Use the Clips page on the signed-in site.',403);
    const body=req.body||{},q=connect(env),leader=Boolean(owner(req,env));files.configured();
    const index=()=>published().catch(()=>core.fault('Player names could not load. Try again shortly.',503));
    if(body.action==='begin'){
      const f=core.file(body.file),d=core.details(body.details,await index());
      await tidy(q).catch(e=>log('clips tidy failed',e.message));
      const id=await store.begin(q,member,d,f);
      return res.status(201).json({id,uploads:await files.uploads({id,extension:f.extension})});
    }
    const row=await clip(q,body.id),mine=row.uploader_id===member.id;
    if(body.action==='finish'){
      if(!mine)core.fault('Only the person uploading can finish this clip.',403);
      if(row.status==='ready')return res.status(200).json({id:row.id});
      const found=await files.check(row);
      if(!found.bytes)core.fault('The video did not finish uploading. Try again.',409);
      if(found.bytes>core.MAX_BYTES||found.type.split(';')[0]!==core.TYPES[row.extension])core.fault('That file is not a supported video.',422);
      await store.finish(q,row.id,found.bytes,found.hasThumb);
      return res.status(200).json({id:row.id});
    }
    if(!mine&&!leader)core.fault('Only the person who added this clip or the leader can change it.',403);
    if(body.action==='edit'){
      const saved=await store.edit(q,row.id,member,core.details(body.details,await index()));
      if(!saved.length)core.fault('That clip is no longer here.',404);
      return res.status(200).json({id:row.id});
    }
    if(body.action==='delete'){
      await store.remove(q,row.id,member.id);
      // Hidden already. If erasing fails now, the next upload retries it.
      await files.erase([row]).then(()=>store.filesRemoved(q,[row.id])).catch(e=>log('clip files not erased yet',e.message));
      return res.status(200).json({id:row.id});
    }
    core.fault('Unknown action.');
  }
  return async function handler(req,res){
    auth.headers(res);
    if(!['GET','POST'].includes(req.method))return res.status(405).json({error:'Method not supported.'});
    const wantsPage=req.method==='GET'&&req.query?.view===undefined;
    try{
      if(req.query?.view==='script'&&req.method==='GET')return page.script(res); // code only, no clip data
      let member;
      try{member=await signedIn(req);}
      catch{core.fault('Your server membership could not be checked. Try again shortly.',503);}
      if(!member){
        if(wantsPage)return page.denied(res);
        core.fault('Clips are for members of the AVENGERS Discord server.',403);
      }
      if(wantsPage)return page.page(res);
      return await (req.method==='GET'?get:post)(req,res,member);
    }catch(e){
      if(!e.expose)log('clips request failed',e.message);
      const status=e.expose?e.status:503,error=e.expose?e.message:'Clips are temporarily unavailable. Try again shortly.';
      return wantsPage?page.message(res,status,error):res.status(status).json({error});
    }
  };
}
module.exports=create();
module.exports.create=create;
