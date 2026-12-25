'use strict';
const {fault,DAILY_UPLOADS}=require('./clips-core.cjs');
const T='avengers_clips_private.clips';
const COLUMNS='id,status,title,notes,category,player,event_id,pool_slot,kind,to_char(recorded_on,\'YYYY-MM-DD\') AS recorded_on,'+
  'heroes,tags,extension,duration_seconds,bytes,has_thumb,uploader_id,uploader_name,created_at';
function connection(env=process.env){
  if(!env.AVENGERS_CLIPS_DATABASE_URL)fault('Clips are not switched on yet.',503);
  const {neon}=require('@neondatabase/serverless');
  const sql=neon(env.AVENGERS_CLIPS_DATABASE_URL);
  return (query,params=[])=>sql.query(query,params);
}
const ready=q=>q('SELECT '+COLUMNS+' FROM '+T+" WHERE status='ready' ORDER BY created_at DESC LIMIT 5000");
async function one(q,id){return (await q('SELECT '+COLUMNS+' FROM '+T+' WHERE id=$1',[id]))[0]||null;}
async function begin(q,member,d,f){
  const rows=await q('INSERT INTO '+T+'(title,notes,category,player,event_id,pool_slot,kind,recorded_on,heroes,tags,extension,duration_seconds,bytes,uploader_id,uploader_name) '+
    'SELECT $1,$2,$3,$4,$5,$6::smallint,$7,$8::date,$9::text[],$10::text[],$11,$12::numeric,$13::bigint,$14,$15 '+
    'WHERE (SELECT count(*) FROM '+T+" WHERE uploader_id=$14 AND created_at>now()-interval '1 day')<$16::int RETURNING id",
    [d.title,d.notes,d.category,d.player,d.eventId,d.poolSlot,d.kind,d.recordedOn,d.heroes,d.tags,f.extension,f.duration,f.bytes,member.id,member.username,DAILY_UPLOADS]);
  if(!rows.length)fault('You have reached today\u2019s limit of '+DAILY_UPLOADS+' clips. Try again tomorrow.',429);
  return rows[0].id;
}
const finish=(q,id,bytes,hasThumb)=>q('UPDATE '+T+" SET status='ready',bytes=$2,has_thumb=$3,updated_at=now() WHERE id=$1 AND status='uploading' RETURNING id",[id,bytes,hasThumb]);
const edit=(q,id,member,d)=>q('UPDATE '+T+" SET title=$2,notes=$3,category=$4,player=$5,event_id=$6,pool_slot=$7,kind=$8,recorded_on=$9::date,heroes=$10::text[],tags=$11::text[],updated_at=now(),updated_by=$12 WHERE id=$1 AND status='ready' RETURNING id",
  [id,d.title,d.notes,d.category,d.player,d.eventId,d.poolSlot,d.kind,d.recordedOn,d.heroes,d.tags,member.id]);
const remove=(q,id,by)=>q('UPDATE '+T+" SET status='deleted',deleted_at=now(),deleted_by=$2 WHERE id=$1 AND status<>'deleted' RETURNING id",[id,by]);
const filesRemoved=(q,ids)=>q('UPDATE '+T+' SET files_removed_at=now() WHERE id=ANY($1::uuid[])',[ids]);
/** Abandoned uploads and deletions whose files are still there. */
async function leftovers(q){
  await q('UPDATE '+T+" SET status='deleted',deleted_at=now(),deleted_by='abandoned' WHERE status='uploading' AND created_at<now()-interval '1 day'");
  return q('SELECT id,extension FROM '+T+" WHERE status='deleted' AND files_removed_at IS NULL ORDER BY deleted_at LIMIT 10");
}
module.exports={connection,ready,one,begin,finish,edit,remove,filesRemoved,leftovers};
