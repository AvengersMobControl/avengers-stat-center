'use strict';
/**
 * Private Council check-in. Open to the roster owner and to live members of the
 * Discord server who hold the Council role; the role is checked on every request.
 * Read-only: published Pages exports in, one HTML page out.
 */
const auth=require('../server/kraken-entry-auth.cjs');
const {owner}=require('./roster-editor.js');
const {checkin,page}=require('../server/council-checkin.cjs');
const COUNCIL_ROLE='1427090799052587038';
const PAGES='https://avengersmobcontrol.github.io/avengers-stat-center/';
async function allowed(req,env=process.env,httpFetch=fetch){
  if(!auth.sessionFromRequest(req,env))return false;
  if(owner(req,env))return true;
  const member=await auth.authenticate(req,env,httpFetch);
  return Boolean(member&&member.roles.includes(COUNCIL_ROLE));
}
async function read(url){
  const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Published results are unavailable.');
  return r.json();
}
module.exports=async function handler(req,res){
  auth.headers(res);
  if(req.method!=='GET')return res.status(405).json({error:'Method not supported.'});
  let ok=false;
  try{ok=await allowed(req);}
  catch{return res.status(503).json({error:'Council access could not be checked. Try again shortly.'});}
  if(req.query?.view==='capability')return res.status(200).json({allowed:ok});
  if(!ok)return res.status(403).json({error:'This page is for the leader and Council.'});
  try{
    const manifest=await read(PAGES+'release-manifest.json'),file=manifest.exports?.projection;
    if(!/^exports\/projection\.[a-f0-9]{16}\.json$/.test(file||''))throw Error('Published results are unavailable.');
    const data=await read(PAGES+file);
    if(data.version!==manifest.version)throw Error('The site is updating.');
    const view=checkin(data.data,req.query?.clan==='AV-2'?'AV-2':'AVENGERS');
    const through=data.data.events.filter(e=>e.status!=='revoked').map(e=>e.date).sort().at(-1);
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.status(200).send(page(view,{through}));
  }catch{return res.status(503).json({error:'The check-in list could not load. Try again shortly.'});}
};
module.exports.allowed=allowed;
module.exports.COUNCIL_ROLE=COUNCIL_ROLE;
