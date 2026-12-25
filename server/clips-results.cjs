'use strict';
/** Published results, kept in memory between requests and refreshed when the site publishes. */
const {resultIndex}=require('./clips-core.cjs');
const PAGES='https://avengersmobcontrol.github.io/avengers-stat-center/';
function results(httpFetch=(...a)=>fetch(...a),clock=Date.now){
  let index=null,version=null,checked=0,pending=null;
  async function read(url){
    const r=await httpFetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw Error('Published results are unavailable.');
    return r.json();
  }
  async function refresh(){
    const manifest=await read(PAGES+'release-manifest.json');
    if(manifest.version!==version||!index){
      const [projection,aliases]=await Promise.all(['projection','identityAliases'].map(async name=>{
        const file=manifest.exports?.[name];
        if(!new RegExp('^exports/'+name+'\\.[a-f0-9]{16}\\.json$').test(file||''))throw Error('Published results are unavailable.');
        const data=await read(PAGES+file);
        if(data.version!==manifest.version)throw Error('The site is updating.');
        return data.data;
      }));
      index=resultIndex(projection,aliases);version=manifest.version;
    }
    checked=clock();
    return index;
  }
  return async()=>{
    if(index&&clock()-checked<60000)return index;
    pending||=refresh().finally(()=>{pending=null;});
    try{return await pending;}
    catch(e){if(index){checked=clock();return index;}throw e;} // last good copy beats none
  };
}
module.exports={results};
