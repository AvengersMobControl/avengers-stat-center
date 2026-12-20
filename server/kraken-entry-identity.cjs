'use strict';
// Read-only account lookup; Discord identity proof is stored privately in Neon.
async function linkedProfiles(discordUserId,env=process.env){
 if(!/^\d{17,22}$/.test(String(discordUserId||'')))return [];
 if(!env.AVENGERS_IDENTITY_DATABASE_URL)return [];
 const {neon}=require('@neondatabase/serverless');
 const sql=neon(env.AVENGERS_IDENTITY_DATABASE_URL);
 const rows=await sql.query(
  'SELECT canonical_name FROM avengers_identity_private.discord_bindings '+
  'WHERE discord_user_id=$1 AND verified_at IS NOT NULL ORDER BY canonical_name',
  [discordUserId]);
 return [...new Set(rows.map(r=>String(r.canonical_name)))];
}
function selectProfile(profiles,requested,requireChoice=false){
 const name=typeof requested==='string'?requested.trim():'';
 if(name&&!profiles.includes(name)){const e=new Error('Game account is not linked to your Discord identity');e.status=403;throw e;}
 if(name)return name;
 if(profiles.length===1)return profiles[0];
 if(profiles.length>1&&requireChoice){
  const e=new Error('Choose which of your game accounts is submitting this run');e.status=400;throw e;
 }
 return null; // unlinked users remain clearly flagged for leader review.
}
// Self-reported names are scoped to the submitting Discord account and event.
// Reserved storage key keeps them distinct from verified canonical bindings.
const REPORTED_PREFIX='UNVERIFIED: ';
const LEGACY_PROFILE='__legacy_unlinked__';
function isReportedProfile(key){return typeof key==='string'&&key.startsWith(REPORTED_PREFIX);}
function reportedProfileKey(input){
 const name=typeof input==='string'?input.normalize('NFC').trim():'';
 if(name.length<2||name.length>128-REPORTED_PREFIX.length||/[\u0000-\u001f\u007f]/.test(name)||isReportedProfile(name)||name===LEGACY_PROFILE){
  const e=new Error('Enter your in-game name (2–116 characters, no control characters)');e.status=400;throw e;
 }
 return REPORTED_PREFIX+name;
}
function entryProfiles(linked,existing){
 const verified=linked.filter(x=>!isReportedProfile(x)&&x!==LEGACY_PROFILE);
 return [...new Set([...verified,...existing.filter(isReportedProfile),...(existing.includes(null)?[LEGACY_PROFILE]:[])])];
}
function selectEntryProfile(choices,requested,required=false){
 const name=typeof requested==='string'?requested.trim():'';
 if(name&&!choices.includes(name)){const e=new Error('Choose one of your own game accounts or enter a new name');e.status=403;throw e;}
 if(name)return name;
 if(choices.length===1)return choices[0];
 if(required){const e=new Error(choices.length?'Choose your game account':'Enter your in-game name first');e.status=400;throw e;}
 return null;
}
function storageProfile(key){return key===LEGACY_PROFILE?null:key;}
function reportedName(key){return isReportedProfile(key)?key.slice(REPORTED_PREFIX.length):null;}
module.exports={linkedProfiles,selectProfile,reportedProfileKey,isReportedProfile,entryProfiles,selectEntryProfile,storageProfile,reportedName,LEGACY_PROFILE};
