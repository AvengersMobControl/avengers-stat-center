'use strict';
/**
 * AV-2 screenshots just before the main results runs, and once more six hours after them
 * (leader 2026-12-28): Friday 7:50 AM and 1:50 PM, Sunday 4:50 PM and 10:50 PM Central. AV-2
 * often posts late: on December 27 all four Space Race posts came in after 6:30 PM. Same private intake as result-intake.js: it saves verified originals and
 * the machine read, and never writes the site or sends anything.
 */
const {scanChannel,safeError}=require('../../server/result-source-intake.cjs');
const {makeStore}=require('../../server/result-source-store.cjs');
const {parsePending}=require('../../server/result-vision.cjs');
const {authorized}=require('./result-intake.js');
const {central}=require('./council-sync.js');
const KEY='av2-hourly',DAYS=7,PAGES=12;
const RUNS={Fri:[7,13],Sun:[16,22]}; // Central hours; the UTC cron covers summer and winter time
const due=now=>{const c=central(now);return Boolean(RUNS[c.weekday]?.includes(c.hour));};
async function collect({store,token,now=Date.now(),scan=scanChannel,budgetMs=120000}){
  const start=Date.now(),total={pages:0,saved:0,complete:false};
  // The newest page comes first in every cycle, so a new post is never stuck behind old ones.
  while(total.pages<PAGES&&!total.complete&&Date.now()-start<budgetMs){
    const r=await scan({channelKey:'av2',checkpointKey:KEY,cutoffMs:now-DAYS*86400000,store,token});
    if(r.status==='busy')return {...total,status:'busy'};
    total.pages++;total.saved+=r.newOriginalProofs||0;total.complete=Boolean(r.cycleComplete);
  }
  return {...total,status:'ok'};
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  const env=process.env;
  if(req.method!=='GET'||env.VERCEL_ENV!=='production'||!authorized(req.headers?.authorization,env.CRON_SECRET))return res.status(404).json({ok:false});
  if(!due(new Date()))return res.status(200).json({ok:true,status:'not now'});
  try{
    const {neon}=require('@neondatabase/serverless'),sql=neon(env.AVENGERS_RESULTS_DATABASE_URL),query=(q,p)=>sql.query(q,p);
    const scan=await collect({store:makeStore({query}),token:env.DISCORD_BOT_TOKEN});
    const read=env.AVENGERS_VISION_PARSE==='on'?await parsePending({query,token:env.DISCORD_BOT_TOKEN,oidc:req.headers['x-vercel-oidc-token'],max:8,budgetMs:120000}):{status:'off'};
    console.info('[av2-intake] '+JSON.stringify({...scan,read:read.parsed??read.status}));
    return res.status(200).json({ok:true,scan,read:{status:read.status,parsed:read.parsed}});
  }catch(e){console.error('[av2-intake] '+safeError(e));return res.status(503).json({ok:false});}
};
module.exports.maxDuration=300;
module.exports.collect=collect;
module.exports.due=due;
