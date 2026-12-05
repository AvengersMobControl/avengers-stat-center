'use strict';
// Keep stitched finals readable without adding gateway requests or storing
// extra images. These crops are transient MODEL INPUT, not source proofs.
const SIGNATURE=Buffer.from([137,80,78,71,13,10,26,10]);
const MAX_PIXELS=20_000_000,MAX_TILES=12,MAX_ENCODED_BYTES=30*1024*1024;
function visionImages(bytes,contentType){
  const source=Buffer.from(bytes);
  const single=()=>[{bytes:source,contentType}];
  if(contentType!=='image/png'||source.length<24||!source.subarray(0,8).equals(SIGNATURE))return single();
  const width=source.readUInt32BE(16),height=source.readUInt32BE(20);
  if(height<=2048||height/width<=2.5)return single();
  if(!width||!height||width>2048||width*height>MAX_PIXELS)throw Error('vision-image-too-large');
  const tileHeight=Math.min(1800,Math.max(900,width*2)),overlap=Math.min(320,Math.max(180,Math.round(width*.35)));
  const step=tileHeight-overlap;
  const count=Math.ceil((height-tileHeight)/step)+1;
  if(count>MAX_TILES)throw Error('vision-image-too-large');
  const {PNG}=require('pngjs');
  const original=PNG.sync.read(source,{checkCRC:true});
  if(original.width!==width||original.height!==height)throw Error('vision-image-dimension-mismatch');
  const images=[];let size=0;
  for(let y=0;y<height;y+=step){
    const h=Math.min(tileHeight,height-y),tile=new PNG({width,height:h});
    original.data.copy(tile.data,0,y*width*4,(y+h)*width*4);
    const encoded=PNG.sync.write(tile,{deflateLevel:3});
    size+=encoded.length;
    if(size>MAX_ENCODED_BYTES)throw Error('vision-image-too-large');
    images.push({bytes:encoded,contentType:'image/png',y,height:h});
    if(y+h===height)break;
  }
  return images;
}
module.exports={visionImages};
