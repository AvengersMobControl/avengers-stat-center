'use strict';
// Native, website-only release handoff. This runs TRUSTED main-branch code,
// never the candidate PR's code. The PR is an explicit, reviewed data-only opt-in.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const SHA=/^[a-f0-9]{64}$/;
const LEDGER='data/approved-event-updates.json';
const POTS='data/reviewed-flash-pot-headers.json';
const AUTH={kind:'standing-website-only',id:'leader-standing-website-publication-2026-10-22',date:'2026-10-22'};
const BRANCH=/^results\/auto-(\d{4}-\d{2}-\d{2})-[a-z0-9-]+$/;
const OWNER='nebbiajohn';
function validateAppend(base,next){
  assert(Array.isArray(base?.updates)&&Array.isArray(next?.updates),'Invalid ledger');
  assert.deepEqual({...next,updates:base.updates},base,'Ledger metadata changed');
  assert(next.updates.length>base.updates.length,'No new reviewed updates');
  assert.deepEqual(next.updates.slice(0,base.updates.length),base.updates,'Accepted history changed');
  return next.updates.slice(base.updates.length);
}
function reviewDigests(body){
  return String(body||'').split(/\r?\n/).flatMap(l=>{
    const m=/^AVENGERS-REVIEW ([a-f0-9]{64})$/.exec(l.trim());return m?[m[1]]:[];
  });
}
function eligible(pr,repo,sha){
  return pr?.state==='open'&&!pr.draft&&pr.user?.login?.toLowerCase()===OWNER&&
    pr.base?.ref==='main'&&pr.base?.repo?.full_name?.toLowerCase()===repo.toLowerCase()&&
    pr.head?.repo?.full_name?.toLowerCase()===repo.toLowerCase()&&pr.head?.sha===sha&&
    BRANCH.test(pr.head.ref);
}
function validatePots(base,next,updates){
  assert(base&&next&&typeof base==='object'&&typeof next==='object'&&!Array.isArray(base)&&!Array.isArray(next),'Invalid pot headers');
  for(const [id,header] of Object.entries(base))assert.deepEqual(next[id],header,'Existing pot header changed');
  for(const [id,h] of Object.entries(next)){
    if(Object.hasOwn(base,id))continue;
    const event=[...updates].reverse().find(u=>u.event?.id===id)?.event;
    assert(event?.kind==='flash'&&!event.metadata?.pool&&[1,2,3,4].includes(event.metadata?.flash),'Pot header not tied to a reviewed numbered Flash');
    assert(Number.isFinite(h?.potStars)&&h.potStars>0&&typeof h.potStarsDisplay==='string'&&/^\d+(?:\.\d+)?[KM]?$/i.test(h.potStarsDisplay),'Invalid pot value');
    assert(SHA.test(h.sourceImageSha256||'')&&event.sources?.includes('reviewed-image-sha256:'+h.sourceImageSha256),'Pot header lacks original evidence');
    assert(event.rows?.some(r=>r.clan==='AVENGERS'&&r.metadata?.lobby==='main'&&r.metadata.sourceImageSha256===h.sourceImageSha256),'Pot header lacks main-lobby row');
  }
}
function validateUpdate(update,run,reviewDay){
  assert.equal(update.approved,true,'Update lacks approval');
  assert.deepEqual(update.authorization,AUTH,'Not standing website-only authorization');
  const e=update.event;
  assert(['space','piggy','flash'].includes(e?.kind)&&['partial','final'].includes(e.status),'Manual-only or invalid event');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&Number.isFinite(Date.parse(e.date)),'Invalid event date');
  const age=(Date.parse(reviewDay)-Date.parse(e.date))/86400000;
  assert(age>=0&&age<=14,'Outside recent-results auto handoff window');
  const prior=run.before.ledger.events.find(x=>x.id===e.id);
  const next=run.after.ledger.events.find(x=>x.id===e.id);
  assert(next&&prior?.status!=='revoked'&&update.expectedRevision===(prior?.revision||0),'Stale or revoked event');
  assert(!run.unchanged,'No effective reviewed result change');
  const pool=next.metadata?.pool==='av2-week';
  const key=r=>r.player+(pool?'|'+r.metadata?.poolSlot:'');
  const old=new Map((prior?.rows||[]).map(r=>[key(r),r]));
  const newer=new Map(next.rows.map(r=>[key(r),r]));
  assert.equal(newer.size,next.rows.length,'Duplicate result keys');
  for(const [k,row] of old)assert.deepEqual(newer.get(k),row,'Accepted result changed or removed; manual correction required');
  for(const source of prior?.sources||[])assert(next.sources.includes(source),'Accepted source removed');
  const known=new Set(run.before.projection.people.map(p=>p.name));
  let added=0;
  for(const [k,row] of newer){
    if(old.has(k))continue;
    assert(known.has(row.player),'Unknown canonical identity; manual review required');
    assert(['AVENGERS','AV-2'].includes(row.clan),'Invalid event-time clan');
    if(e.kind==='flash')assert((pool?row.clan==='AV-2':row.clan==='AVENGERS')&&row.score!==1,'Invalid Flash clan or one-line placeholder');
    assert(Number.isFinite(row.score)&&row.score>=0,'Unknown score requires manual review');
    const h=row.metadata?.sourceImageSha256;
    assert(SHA.test(h||'')&&next.sources.includes('reviewed-image-sha256:'+h),'New row lacks bound original proof');
    added++;
  }
  assert(added>0,'No newly verified rows; manual path required');
  assert(run.after.projection.coverage.unassignedRows.length<=run.before.projection.coverage.unassignedRows.length,'New unassigned rows');
  return added;
}
async function run({github,context,core}){
  const repo=context.repo,full=repo.owner+'/'+repo.repo,wr=context.payload.workflow_run;
  if(wr?.event!=='pull_request'||wr.conclusion!=='success'||!BRANCH.test(wr.head_branch||'')||
     wr.head_repository?.full_name?.toLowerCase()!==full.toLowerCase())return core.info('Not a reviewed result handoff');
  const sha=wr.head_sha;
  let ids=(wr.pull_requests||[]).map(p=>p.number);
  if(!ids.length){
    const a=await github.rest.repos.listPullRequestsAssociatedWithCommit({...repo,commit_sha:sha,per_page:20});
    ids=a.data.map(p=>p.number);
  }
  const candidates=[];
  for(const n of new Set(ids)){
    const {data:p}=await github.rest.pulls.get({...repo,pull_number:n});
    if(eligible(p,full,sha))candidates.push(p);
  }
  if(!candidates.length)return core.info('No eligible open owner-reviewed PR');
  assert.equal(candidates.length,1,'Ambiguous reviewed PR');
  const pr=candidates[0],day=BRANCH.exec(pr.head.ref)[1];
  for(const [workflow_id,jobName] of [['required-checks.yml','unit-and-syntax'],['event-projection-test.yml','projection']]){
    const {data}=await github.rest.actions.listWorkflowRuns({...repo,workflow_id,head_sha:sha,event:'pull_request',per_page:20});
    const latest=data.workflow_runs.filter(r=>r.head_sha===sha&&r.head_branch===pr.head.ref&&r.event==='pull_request')
      .sort((a,b)=>b.id-a.id)[0];
    if(!latest||latest.status!=='completed'||latest.conclusion!=='success')return core.info('Waiting for exact-head successful '+workflow_id);
    const jobs=await github.rest.actions.listJobsForWorkflowRun({...repo,run_id:latest.id,filter:'latest',per_page:100});
    assert(jobs.data.jobs.some(j=>j.name===jobName&&j.status==='completed'&&j.conclusion==='success'),'Required named job not successful');
  }
  const main=async()=> (await github.rest.git.getRef({...repo,ref:'heads/main'})).data.object.sha;
  const parent=await main();
  assert.equal(parent,context.sha,'Trusted main checkout moved; restage against latest main');
  const cmp=(await github.rest.repos.compareCommitsWithBasehead({...repo,basehead:parent+'...'+sha})).data;
  assert(cmp.behind_by===0&&cmp.ahead_by===1&&cmp.merge_base_commit.sha===parent,'Reviewed PR must be one commit on exact current main');
  const files=(await github.rest.pulls.listFiles({...repo,pull_number:pr.number,per_page:10})).data;
  assert(files.length===pr.changed_files&&files.length<=2&&files.some(f=>f.filename===LEDGER),'Unexpected PR file count');
  assert(files.every(f=>[LEDGER,POTS].includes(f.filename)&&f.status==='modified'&&!f.previous_filename),'Only reviewed ledger and pot data permitted');
  async function jsonFile(file,ref){
    const {data:f}=await github.rest.repos.getContent({...repo,path:file,ref});
    assert(f.type==='file','Expected file');
    const b=f.encoding==='base64'&&f.content?f:(await github.rest.git.getBlob({...repo,file_sha:f.sha})).data;
    assert.equal(b.encoding,'base64','Invalid file encoding');
    return JSON.parse(Buffer.from(b.content,'base64').toString('utf8'));
  }
  const old=await jsonFile(LEDGER,parent),next=await jsonFile(LEDGER,sha);
  const additions=validateAppend(old,next),digests=reviewDigests(pr.body);
  assert.equal(digests.length,additions.length,'One exact guarded-review digest required per appended update');
  const oldPots=await jsonFile(POTS,parent),newPots=await jsonFile(POTS,sha);
  validatePots(oldPots,newPots,additions);
  // Only validated JSON data enters the trusted checkout. Never execute code from the PR.
  fs.writeFileSync(path.join(__dirname,'..',POTS),JSON.stringify(newPots,null,2)+'\n');
  const {preview,proposedReviewDigest}=require('./stage-event-update.cjs');
  let current=old.updates,rows=0;
  for(let i=0;i<additions.length;i++){
    const u=additions[i];
    assert.equal(proposedReviewDigest(current,u),digests[i],'Reviewed digest changed on current main');
    rows+=validateUpdate(u,preview(current,u,{requireApproval:true}),day);
    current=current.concat(u);
  }
  assert.equal(await main(),parent,'Main moved during validation; restage');
  const merged=(await github.rest.pulls.merge({...repo,pull_number:pr.number,sha,merge_method:'squash'})).data;
  assert(merged.merged&&/^[a-f0-9]{40}$/.test(merged.sha),'Guarded merge did not succeed');
  const mergedSha=merged.sha;
  core.notice('Merged reviewed results: PR #'+pr.number+', '+rows+' new rows, '+mergedSha);
  // GITHUB_TOKEN merges do not necessarily trigger push workflows. Explicit
  // workflow_dispatch is an allowed GitHub Actions event; retain Pages' full
  // tests, deploy and exact public browser/ledger/manifest verification.
  try{
    assert.equal(await main(),mergedSha,'Main moved after merge; latest release must be reconciled');
    const existing=(await github.rest.actions.listWorkflowRuns({...repo,workflow_id:'pages.yml',head_sha:mergedSha,per_page:10})).data.workflow_runs;
    if(!existing.some(r=>r.head_sha===mergedSha&&['queued','in_progress','completed','requested','waiting','pending'].includes(r.status)&&(!r.conclusion||r.conclusion==='success'))){
      await github.rest.repos.createCommitStatus({...repo,sha:mergedSha,state:'pending',context:'AVENGERS GitHub Pages production',description:'Guarded result handoff: awaiting exact public verification'});
      await github.rest.actions.createWorkflowDispatch({...repo,workflow_id:'pages.yml',ref:'main'});
    }
    core.notice('Pages release requested; publication is NOT verified until the existing Pages workflow verifies the exact live SHA.');
  }catch(e){
    await github.rest.repos.createCommitStatus({...repo,sha:mergedSha,state:'failure',context:'AVENGERS GitHub Pages production',description:'Guarded merge succeeded; Pages handoff needs recovery'}).catch(()=>{});
    throw e;
  }
}
module.exports={validateAppend,validatePots,validateUpdate,reviewDigests,eligible,run};
