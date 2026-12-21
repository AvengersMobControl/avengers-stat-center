function b64urlToBytes(s){
  s=String(s||'').replace(/-/g,'+').replace(/_/g,'/');
  while(s.length%4)s+='=';
  const raw=atob(s);
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
function cookieValue(header,name){
  for(const part of String(header||'').split(';')){
    const i=part.indexOf('=');
    if(i>0 && part.slice(0,i).trim()===name) return decodeURIComponent(part.slice(i+1).trim());
  }
  return '';
}
async function validSession(token,secret){
  if(!token||!secret)return false;
  const [body,sig]=String(token).split('.');
  if(!body||!sig)return false;
  try{
    const key=await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      {name:'HMAC',hash:'SHA-256'},
      false,
      ['verify']
    );
    const ok=await crypto.subtle.verify(
      'HMAC',
      key,
      b64urlToBytes(sig),
      new TextEncoder().encode(body)
    );
    if(!ok)return false;
    const payload=JSON.parse(new TextDecoder().decode(b64urlToBytes(body)));
    if(payload.guest===true && payload.permanentGuest===true)return true;
    return Number(payload.exp||0)>Math.floor(Date.now()/1000);
  }catch{
    return false;
  }
}

export default async function middleware(request){
  const url=new URL(request.url);
  const p=url.pathname;

  // These endpoints perform their own authentication/authorization.
  if(
    p.startsWith('/api/auth/') ||
    p==='/api/roster-editor' ||
    // Private Kraken handlers enforce their own signed session and live guild membership checks.
    p==='/api/kraken/form' || p==='/api/kraken/data' ||
    p.startsWith('/api/discord/') ||
    // Single-purpose CANARY endpoint enforces its own strong, expiring token,
    // verified restricted runtime role, channel allowlist and send-once ledger.
    // Do NOT use a generic /api/discord prefix: only the exact one-off path.
    p==='/api/discord-canary' ||
    p==='/api/discord-publish-av2' ||
    // Oct20 one-shot publisher performs its own expiring nonce + DB reservation checks.
    p==='/api/discord-publish-oct20' ||
    // Allow only the SHA-pinned approved Oct20 static PNG fetched by the publisher.
    p==='/assets/reports/AVENGERS_Piggy_Flashes_October_20_2026_FINAL.png' ||
    // Allow only the SHA-pinned approved Oct25 Space PNG fetched by its one-time publisher.
    p==='/assets/reports/AVENGERS_Space_Race_October_25_2026.png' ||
    p==='/assets/reports/AVENGERS_Big_Pig_October_23_2026.png' ||
    // Standing event publisher (api/discord/publish-event.js): only event poster PNGs, which it SHA-checks.
    // Kraken added 2026-11-17 alongside its own one-time publish authorization (AUTH_KRAKEN_ONETIME) --
    // still excluded from the standing automatic-posting activation (AGENTS.md), same as before.
    // Optional (_Corrected|_v2|_v3...) suffix added 2026-11-18, Kraken only: a prior Kraken Discord
    // message can't be edited or deleted, so fixing wrong figures means posting a distinctly-identified
    // follow-up under a NEW (kind, eventId, clan) key -- which needs its own, differently-named asset
    // file alongside the original (never overwriting it) so the Neon send-once ledger sees a new key
    // instead of colliding with the already-reserved original send.
    // COMBINED added 2026-12-20, Kraken only: a merged AVENGERS+AV-2 poster for the new multi-file
    // "COMBINED" clan posts (api/discord/publish-event.js's filesOf()/matchApprovedUpdates()) -- the
    // combined PNG's own self-fetch during exactImage() needs the same allowlist bypass as the two
    // real clans, or it gets redirected to the login page and fails the SHA check.
    /^\/assets\/reports\/(AVENGERS|AV2|COMBINED)_(Space_Race|Big_Pig|Piggy_Flashes|Kraken|Weekly_Recap|Player_Ratings)_[A-Z][a-z]+_\d{1,2}_\d{4}(_(Corrected|v\d+))?\.png$/.test(p) ||
    p.startsWith('/api/guest/') ||
    p==='/mcp' ||
    p.startsWith('/.well-known/') ||
    p.startsWith('/oauth/')
  ) return;

  const session=cookieValue(request.headers.get('cookie'),'avengers_session');
  if(await validSession(session,process.env.AUTH_SECRET)) return;

  const login=new URL('/api/auth/discord/login',url.origin);
  login.searchParams.set('returnTo',p+url.search);
  return Response.redirect(login,302);
}
