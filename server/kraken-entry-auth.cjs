'use strict';
const crypto=require('node:crypto');
function sessionFromRequest(req,env=process.env){
 const secret=env.AUTH_SECRET;
 const item=String(req.headers?.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('avengers_session='));
 let token;try{token=item?decodeURIComponent(item.slice('avengers_session='.length)):null;}catch{return null;}
 if(!secret||!token)return null;
 const [body,sig,extra]=token.split('.');
 if(!body||!sig||extra||body.length>4000)return null;
 const expected=crypto.createHmac('sha256',secret).update(body).digest('base64url');
 if(sig.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))return null;
 try{
  const p=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));
  if(p.guest===true||p.permanentGuest===true||!Number.isFinite(p.exp)||p.exp<=Date.now()/1000||
    !/^\d{17,22}$/.test(String(p.sub||'')))return null;
  return {id:String(p.sub),username:String(p.username||'Discord member').slice(0,100)};
 }catch{return null;}
}
async function authenticate(req,env=process.env,httpFetch=fetch){
 const member=sessionFromRequest(req,env);
 if(!member)return null;
 return verifyMembership(member,env,httpFetch);
}
async function verifyMembership(member,env=process.env,httpFetch=fetch){
 if(!member||!/^\d{17,22}$/.test(String(member.id||'')))return null;
 if(!/^\d{17,22}$/.test(String(env.DISCORD_GUILD_ID||''))||!env.DISCORD_BOT_TOKEN)throw Error('Discord membership service not configured');
 const r=await httpFetch('https://discord.com/api/v10/guilds/'+env.DISCORD_GUILD_ID+
  '/members/'+member.id,{headers:{Authorization:'Bot '+env.DISCORD_BOT_TOKEN},
    signal:AbortSignal.timeout(8000)});
 if(r.status===404)return null;
 if(r.status!==200)throw Error('Discord membership verification temporarily unavailable ('+r.status+')');
 const guildMember=await r.json();
 if(String(guildMember?.user?.id)!==member.id)return null;
 return {...member,roles:Array.isArray(guildMember.roles)?guildMember.roles:[]};
}
async function isReviewer(user,env=process.env){
 // The user requested private compilation/CSV for their own verified Discord
 // account only, not other guild owners, administrators or Manage-Guild roles.
 // Authenticate the live guild membership before calling this helper.
 if(!user||!/^[0-9]{17,22}$/.test(String(user.id||'')))return false;
 const allowed=String(env.AVENGERS_KRAKEN_REVIEWER_IDS||'')
  .split(',').map(s=>s.trim()).filter(s=>/^[0-9]{17,22}$/.test(s));
 return allowed.length>0&&allowed.includes(user.id);
}
function guardPost(req,env=process.env){
 const origin=String(req.headers?.origin||'');
 const expected=String(env.AVENGERS_KRAKEN_ORIGIN||'');
 return Boolean(/^https:\/\/[a-z0-9.-]+(?::\d+)?$/.test(expected)&&origin===expected &&
  req.headers?.['content-type']?.split(';')[0]?.trim()==='application/json');
}
function headers(res){
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('Pragma','no-cache');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Frame-Options','DENY');
}
function json(res,status,data){headers(res);return res.status(status).json(data);}
module.exports={sessionFromRequest,authenticate,verifyMembership,isReviewer,guardPost,headers,json};
