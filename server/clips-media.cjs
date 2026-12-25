'use strict';
/**
 * Private Vercel Blob storage. Browsers upload to and play from the store
 * directly, using links that name one file and expire. The store's own
 * credentials never leave the server.
 */
const {TYPES,MAX_BYTES,fault}=require('./clips-core.cjs');
const MINUTE=60000,THUMB_BYTES=400*1024;
const video=c=>'clips/'+c.id+'.'+c.extension;
const thumb=c=>'clips/'+c.id+'.jpg';
function media(env=process.env,sdk){
  const blob=()=>{
    if(!env.BLOB_STORE_ID&&!env.BLOB_READ_WRITE_TOKEN)fault('Clip storage is not switched on yet.',503);
    return sdk||(sdk=require('@vercel/blob'));
  };
  let reading=null;
  async function readToken(now){
    // Signing is local; only issuing the token calls the store, so reuse it.
    if(!reading||reading.validUntil<now+90*MINUTE)
      reading=await blob().issueSignedToken({pathname:'*',operations:['get'],validUntil:now+360*MINUTE});
    return reading;
  }
  async function view(pathname,minutes,now=Date.now()){
    const {presignedUrl}=await blob().presignUrl(await readToken(now),{operation:'get',access:'private',pathname,validUntil:now+minutes*MINUTE});
    return presignedUrl;
  }
  async function upload(pathname,contentType,maximumSizeInBytes,now=Date.now()){
    const limits={allowedContentTypes:[contentType],maximumSizeInBytes,validUntil:now+30*MINUTE};
    const token=await blob().issueSignedToken({pathname,operations:['put'],...limits});
    const {presignedUrl}=await blob().presignUrl(token,{operation:'put',access:'private',pathname,...limits,addRandomSuffix:false,allowOverwrite:true});
    return presignedUrl;
  }
  async function head(pathname){
    try{return await blob().head(pathname);}
    catch(e){if(e?.name==='BlobNotFoundError'||/not exist|not found/i.test(e?.message||''))return null;throw e;}
  }
  return {
    configured:()=>Boolean(blob()),
    videoUrl:c=>view(video(c),30),
    thumbUrl:c=>view(thumb(c),60),
    uploads:async c=>({video:await upload(video(c),TYPES[c.extension],MAX_BYTES),videoType:TYPES[c.extension],thumb:await upload(thumb(c),'image/jpeg',THUMB_BYTES)}),
    check:async c=>{const [v,t]=await Promise.all([head(video(c)),head(thumb(c))]);return {bytes:v?.size||0,type:v?.contentType||'',hasThumb:Boolean(t?.size)};},
    erase:clips=>blob().del(clips.flatMap(c=>[video(c),thumb(c)]))
  };
}
module.exports={media,video,thumb};
