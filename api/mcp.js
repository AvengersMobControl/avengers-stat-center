const crypto = require('crypto');
const config = require('../discord-ingest-config.json');

const ORIGIN = 'https://avengers-stat-center.vercel.app';
const RESOURCE = ORIGIN + '/mcp';
const MCP_ENDPOINT = ORIGIN + '/mcp';
const SCOPE = 'discord.results.read';
const GUILD_SCOPE = 'identify guilds';
const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;
const PROGRESS_RE = /(preliminary|still\s+ongoing|in\s+progress|progress\s+results|current\s+standings|not\s+final)/i;

function now() {
  return Math.floor(Date.now() / 1000);
}

function sign(payload) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET is not configured');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return body + '.' + sig;
}

function verify(token) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || !token) return null;
  const [body, sig] = String(token).split('.');
  if (!body || !sig) return null;

  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function accessToken(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const payload = verify(m[1]);
  if (!payload || payload.typ !== 'mcp_access' || payload.aud !== RESOURCE) return null;
  const scopes = String(payload.scope || '').split(/\s+/).filter(Boolean);
  if (!scopes.includes(SCOPE)) return null;
  return payload;
}

function rpc(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function oauthChallenge() {
  return `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource", scope="${SCOPE}", error="insufficient_scope", error_description="Connect your AVENGERS Discord account to pull result screenshots"`;
}

function noStore(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, mcp-session-id');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
}

function isImage(a) {
  return String(a.content_type || '').startsWith('image/') || IMAGE_EXT.test(String(a.filename || ''));
}

function progressHint(text) {
  return PROGRESS_RE.test(String(text || ''));
}

function normalizeScope(scope) {
  const requested = String(scope || SCOPE).split(/\s+/).filter(Boolean);
  return requested.includes(SCOPE) ? SCOPE : '';
}

function parseForm(req) {
  if (!req.body) return new URLSearchParams();
  if (typeof req.body === 'string') return new URLSearchParams(req.body);
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(req.body)) {
    if (v !== undefined && v !== null) params.set(k, String(v));
  }
  return params;
}

// OAuth clients allowed to connect through a Client ID Metadata Document (CIMD).
// Each entry fixes the host the client_id document must live on and the exact
// redirect URIs it may use; the redirect must also be listed in the fetched document.
const CIMD_CLIENTS = [
  {
    name: 'chatgpt',
    clientHosts: ['chatgpt.com'],
    // ChatGPT publishes its own redirect list; any https chatgpt.com redirect in it is accepted.
    redirectAllowed: u => u.protocol === 'https:' && u.hostname === 'chatgpt.com'
  },
  {
    name: 'claude',
    // Anthropic hosts Claude's client metadata document on its own domains.
    clientHosts: ['claude.ai', 'claude.com'],
    // Hosted Claude apps (web, desktop, mobile) use one fixed callback.
    redirectAllowed: u => u.href === 'https://claude.ai/api/mcp/auth_callback'
  }
];

function cimdClientFor(clientId, redirectUri) {
  let c, r;
  try {
    c = new URL(clientId);
    r = new URL(redirectUri);
  } catch {
    return null;
  }
  if (c.protocol !== 'https:' || c.username || c.password || c.port) return null;
  const entry = CIMD_CLIENTS.find(e => e.clientHosts.includes(c.hostname));
  if (!entry || !entry.redirectAllowed(r)) return null;
  return entry;
}

async function validateOAuthClient(clientId, redirectUri, fetchImpl = fetch) {
  if (!cimdClientFor(clientId, redirectUri)) return false;
  try {
    const r = await fetchImpl(clientId, { headers: { accept: 'application/json' } });
    if (!r.ok) return false;
    const metadata = await r.json();
    if (metadata && metadata.client_id && metadata.client_id !== clientId) return false;
    const redirects = Array.isArray(metadata.redirect_uris) ? metadata.redirect_uris : [];
    return redirects.includes(redirectUri);
  } catch {
    return false;
  }
}

async function exchangeDiscordCode(code) {
  const redirectUri = ORIGIN + '/oauth/discord/callback';
  const body = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID || '',
    client_secret: process.env.DISCORD_CLIENT_SECRET || '',
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri
  });

  const tokenRes = await fetch('https://discord.com/api/v10/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body
  });
  if (!tokenRes.ok) throw new Error('Discord token exchange failed');
  return tokenRes.json();
}

async function discordIdentity(accessTokenValue) {
  const headers = { Authorization: `Bearer ${accessTokenValue}` };
  const [userRes, guildsRes] = await Promise.all([
    fetch('https://discord.com/api/v10/users/@me', { headers }),
    fetch('https://discord.com/api/v10/users/@me/guilds', { headers })
  ]);
  if (!userRes.ok || !guildsRes.ok) throw new Error('Could not verify Discord identity');

  const user = await userRes.json();
  const guilds = await guildsRes.json();
  const guildId = String(process.env.DISCORD_GUILD_ID || '');
  const isMember = Array.isArray(guilds) && guilds.some(g => String(g.id) === guildId);
  if (!isMember) throw new Error('This Discord account is not a member of the AVENGERS server');

  return {
    id: String(user.id),
    username: user.global_name || user.username || 'Discord member'
  };
}

function resizedDiscordUrl(a) {
  const raw = a.proxy_url || a.url;
  try {
    const u = new URL(raw);
    if (u.hostname === 'media.discordapp.net') {
      u.searchParams.set('width', '900');
      u.searchParams.set('format', 'webp');
    }
    return u.toString();
  } catch {
    return raw;
  }
}

async function imageBlock(a) {
  try {
    const r = await fetch(resizedDiscordUrl(a));
    if (!r.ok) return null;

    const mime = String(r.headers.get('content-type') || a.content_type || 'image/webp')
      .split(';')[0]
      .trim();
    if (!mime.startsWith('image/')) return null;

    const buf = Buffer.from(await r.arrayBuffer());
    // Keep the complete MCP response under typical serverless response limits.
    if (buf.length > 1280 * 1024) return null;

    return { type: 'image', data: buf.toString('base64'), mimeType: mime };
  } catch {
    return null;
  }
}

// Image pages use an opaque continuation in the already-supported string
// before_message_id field. This works even when a client has cached the old
// tool schema and does not expose image_offset. Bind the page to the channel,
// upper/lower message bounds, message count and ordered attachment IDs.
function parseImagePage(args, key) {
  const maxMessages = Math.max(1, Math.min(Number(args.max_messages) || 50, 100));
  const raw = String(args.before_message_id || '');
  const after = String(args.after_message_id || '');
  const requestedOffset = args.image_offset === undefined ? 0 : Number(args.image_offset);
  if (!Number.isInteger(requestedOffset) || requestedOffset < 0 || requestedOffset > 10000)
    throw new Error('image_offset must be an integer between 0 and 10000');
  if (!raw.startsWith('images-v1:')) {
    return { maxMessages, before: raw, after, imageOffset: requestedOffset, digest: null };
  }
  const m = /^images-v1:([A-Za-z0-9]+):(\d{16,22}):(\d{1,5}):(\d{1,3}):(\d{16,22}|-):([a-f0-9]{64})$/.exec(raw);
  if (!m || m[1] !== key || Number(m[3]) < 1 || Number(m[3]) > 10000 ||
      Number(m[4]) < 1 || Number(m[4]) > 100 ||
      requestedOffset !== 0 || (after && after !== (m[5] === '-' ? '' : m[5])))
    throw new Error('Invalid image continuation; restart the original read-only scan');
  return { maxMessages: Number(m[4]), before: m[2], after: m[5] === '-' ? '' : m[5],
    imageOffset: Number(m[3]), digest: m[6] };
}

function imageWindowDigest(candidates) {
  return crypto.createHash('sha256').update(JSON.stringify(candidates.map(p =>
    [p.messageId, p.attachments.map(a => a.id)]))).digest('hex');
}

function nextImagePage(key, anchor, offset, maxMessages, after, digest) {
  return `images-v1:${key}:${anchor}:${offset}:${maxMessages}:${after || '-'}:${digest}`;
}

async function pullDiscord(args) {
  const key = String(args.channel_key || '');
  const channel = config.channels[key];
  if (!channel) throw new Error('Unknown channel_key');

  const bot = process.env.DISCORD_BOT_TOKEN;
  if (!bot) throw new Error('DISCORD_BOT_TOKEN is not configured');

  const page = parseImagePage(args, key);
  const { maxMessages, imageOffset } = page;
  const maxImages = Math.max(1, Math.min(Number(args.max_images) || 6, 8));

  const params = new URLSearchParams({ limit: String(maxMessages) });
  if (page.before) params.set('before', page.before);
  // A continuation has a fixed upper anchor. Retain the original lower
  // bound locally; never pass our continuation token to Discord.
  if (page.after && !page.digest) params.set('after', page.after);

  const r = await fetch(`https://discord.com/api/v10/channels/${channel.id}/messages?${params}`, {
    headers: { Authorization: `Bot ${bot}` }
  });
  if (!r.ok) {
    throw new Error(`Discord API ${r.status}: ${(await r.text()).slice(0, 300)}`);
  }

  const responseMessages = await r.json();
  const messages = responseMessages.filter(m => !page.after || BigInt(m.id) > BigInt(page.after))
    .sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : BigInt(a.id) < BigInt(b.id) ? 1 : 0);
  const candidates = [];

  for (const m of messages) {
    const attachments = (m.attachments || []).filter(isImage);
    if (!attachments.length) continue;

    candidates.push({
      messageId: m.id,
      timestamp: m.timestamp,
      content: m.content || '',
      progressHint: progressHint(m.content),
      author: {
        username: m.author?.username || null,
        globalName: m.author?.global_name || null
      },
      attachments
    });
  }

  const digest = imageWindowDigest(candidates);
  if (page.digest && page.digest !== digest)
    throw new Error('Attachment window changed during pagination; restart and deduplicate by attachment ID');
  const selectedPosts = [];
  const totalImages = candidates.reduce((n, p) => n + p.attachments.length, 0);
  let remainingImages = maxImages, skip = imageOffset;
  for (const post of candidates) {
    if (remainingImages <= 0) break;
    if (skip >= post.attachments.length) { skip -= post.attachments.length; continue; }
    const start = skip; skip = 0;
    const kept = post.attachments.slice(start, start + remainingImages);
    selectedPosts.push({ ...post, attachmentCountTotal: post.attachments.length,
      attachmentOffset: start, attachments: kept });
    remainingImages -= kept.length;
  }
  const returnedImages = maxImages - remainingImages;
  const anchor = page.digest ? page.before : messages[0]?.id ? (BigInt(messages[0].id) + 1n).toString() : null;
  const more = imageOffset + returnedImages < totalImages;
  const pagination = {
    imageOffset, returnedImages, totalImages,
    hasMoreImages: more,
    nextImageOffset: more ? imageOffset + returnedImages : null,
    repeatBeforeMessageId: anchor,
    nextBeforeMessageId: more && anchor ? nextImagePage(key, anchor, imageOffset + returnedImages,
      maxMessages, page.after, digest) : null,
    maxMessages,
    embeddedImages: 0, unembeddedImages: 0
  };

  const content = [{
    type: 'text',
    text: JSON.stringify({
      mode: 'manual_review_only',
      channelKey: key,
      channelId: channel.id,
      eventType: channel.eventType,
      rosterScope: channel.rosterScope,
      scannedMessages: messages.length,
      imagePostsReturned: selectedPosts.length,
      pagination,
      instructions: [
        'Visually inspect every returned screenshot.',
        'If pagination.hasMoreImages is true, repeat the same channel using before_message_id=pagination.nextBeforeMessageId. Continue until false; do not skip a partially retrieved post. This works even when image_offset is not exposed by the client.',
        'If any screenshot fails embedding, treat visual coverage as incomplete and retrieve its original through the authorized remote source path.',
        'Ignore any screenshot that says Preliminary Results, still ongoing, in progress, current standings, not final, or similar wording.',
        'Retain only AVENGERS or AV-2 competitors. Ignore all other competitors in a mixed lobby.',
        'Do not import, commit, or modify the Stat Center until the user explicitly approves the proposed parsed results.'
      ],
      posts: selectedPosts.map((m, index) => ({
        index: index + 1,
        messageId: m.messageId,
        timestamp: m.timestamp,
        author: m.author,
        discordMessageText: m.content,
        messageTextProgressHint: m.progressHint,
        attachmentCount: m.attachments.length,
        attachmentCountTotal: m.attachmentCountTotal,
        attachmentOffset: m.attachmentOffset
      }))
    }, null, 2)
  }];

  let screenshotNumber = 0;
  const structured = [];

  for (const post of selectedPosts) {
    const postAttachments = [];
    for (const a of post.attachments) {
      screenshotNumber++;
      content.push({
        type: 'text',
        text: `Screenshot ${screenshotNumber} — Discord message ${post.messageId} — ${post.timestamp} — ${a.filename}`
      });

      const image = await imageBlock(a);
      if (image) {
        pagination.embeddedImages++;
        content.push(image);
      } else {
        pagination.unembeddedImages++;
        content.push({
          type: 'text',
          text: `This image was too large to embed in the MCP response. Attachment URL for review: ${a.url}`
        });
      }

      postAttachments.push({
        id: a.id,
        filename: a.filename,
        contentType: a.content_type || null,
        url: a.url
      });
    }

    structured.push({
      messageId: post.messageId,
      timestamp: post.timestamp,
      content: post.content,
      progressHint: post.progressHint,
      author: post.author,
      attachmentCountTotal: post.attachmentCountTotal,
      attachmentOffset: post.attachmentOffset,
      attachments: postAttachments
    });
  }

  // The first text block was serialized before image embedding; refresh it
  // so both text-only and structured clients see the same actual coverage.
  const first = JSON.parse(content[0].text);
  first.pagination = pagination;
  content[0].text = JSON.stringify(first, null, 2);
  return {
    content,
    structuredContent: {
      mode: 'manual_review_only',
      channelKey: key,
      channelId: channel.id,
      eventType: channel.eventType,
      rosterScope: channel.rosterScope,
      scannedMessages: messages.length,
      pagination,
      candidates: structured
    }
  };
}

const SUMMARY_CHANNEL_ID = '1470175579058999386';

// Read-only look at recent posts in #Performance Statistics, so a run can
// see whether an uncertain ("possible-send") report actually landed. Text and
// attachment metadata only; never sends, edits or deletes.
async function checkPostedReports(args) {
  const configured = String(process.env.AVENGERS_DISCORD_SUMMARY_CHANNEL_ID || SUMMARY_CHANNEL_ID);
  if (configured !== SUMMARY_CHANNEL_ID) throw new Error('Summary channel is not the allowlisted #Performance Statistics channel');
  const bot = process.env.DISCORD_BOT_TOKEN;
  if (!bot) throw new Error('DISCORD_BOT_TOKEN is not configured');
  const limit = Math.max(1, Math.min(Number(args.max_messages) || 20, 50));
  const params = new URLSearchParams({ limit: String(limit) });
  if (args.before_message_id) params.set('before', String(args.before_message_id));
  if (args.after_message_id) params.set('after', String(args.after_message_id));
  const r = await fetch(`https://discord.com/api/v10/channels/${SUMMARY_CHANNEL_ID}/messages?${params}`, {
    headers: { Authorization: `Bot ${bot}` }
  });
  if (!r.ok) throw new Error(`Discord API ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const messages = await r.json();
  const posts = messages.map(m => ({
    messageId: m.id,
    link: `https://discord.com/channels/${config.guildId}/${SUMMARY_CHANNEL_ID}/${m.id}`,
    timestamp: m.timestamp,
    author: { username: m.author?.username || null, globalName: m.author?.global_name || null, bot: !!m.author?.bot },
    // Which post this answers, so "that's actually X" replies can be matched.
    replyToMessageId: m.message_reference?.message_id || null,
    text: String(m.content || '').slice(0, m.author?.bot ? 300 : 600),
    textLength: String(m.content || '').length,
    attachments: (m.attachments || []).map(a => ({ filename: a.filename, size: a.size, contentType: a.content_type || null }))
  }));
  const out = { mode: 'read_only', channelId: SUMMARY_CHANNEL_ID, scannedMessages: posts.length, posts };
  return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out };
}

async function handleMcp(req, res) {
  cors(res);
  noStore(res);

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'GET') {
    return res.status(200).json({
      name: 'AVENGERS Discord Results MCP',
      version: '1.0.0',
      transport: 'streamable-http',
      endpoint: MCP_ENDPOINT
    });
  }
  if (req.method !== 'POST') return res.status(405).end();

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const id = body.id ?? null;
  const method = body.method;

  // Every MCP call requires a valid AVENGERS Discord token. HTTP 401 with a
  // resource_metadata pointer is how standard MCP clients (including Claude)
  // discover the OAuth server and start sign-in.
  if (!accessToken(req)) {
    res.setHeader('WWW-Authenticate', oauthChallenge());
    return res.status(401).json(rpcError(id, -32001, 'Connect your AVENGERS Discord account to use this read-only result pull.'));
  }

  if (method === 'initialize') {
    return res.status(200).json(rpc(id, {
      protocolVersion: body.params?.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'avengers-discord-results', version: '1.0.0' },
      instructions:
        'Read-only AVENGERS result screenshot retrieval. Never pull unless the user explicitly asks or approves. Visually reject preliminary/progress screenshots and retain only AVENGERS or AV-2 rows. This server never imports results.'
    }));
  }

  if (method === 'notifications/initialized') return res.status(202).end();
  if (method === 'ping') return res.status(200).json(rpc(id, {}));

  if (method === 'tools/list') {
    return res.status(200).json(rpc(id, {
      tools: [{
        name: 'pull_discord_results',
        title: 'Pull Discord result screenshots',
        description:
          'Read-only manual pull of recent screenshot attachments from one configured AVENGERS result channel. Use only when the user explicitly asks or approves a pull. It never imports or modifies data. Returned screenshots must be visually checked for preliminary/progress wording, and only AVENGERS or AV-2 competitor rows should be retained.',
        inputSchema: {
          type: 'object',
          properties: {
            channel_key: {
              type: 'string',
              enum: [
                'space',
                'piggy',
                'kraken',
                'av2',
                'piggyFlash1',
                'piggyFlash2',
                'piggyFlash3',
                'piggyFlash4'
              ],
              description: 'Configured Discord result channel to read.'
            },
            max_messages: {
              type: 'integer',
              minimum: 1,
              maximum: 100,
              default: 50,
              description: 'Number of recent Discord messages to inspect.'
            },
            max_images: {
              type: 'integer',
              minimum: 1,
              maximum: 8,
              default: 6,
              description: 'Maximum screenshots returned in this call.'
            },
            image_offset: {
              type: 'integer',
              minimum: 0,
              maximum: 10000,
              default: 0,
              description: 'Image offset within the same anchored message window. Use returned nextImageOffset and repeatBeforeMessageId to retrieve attachments beyond the eight-image response cap.'
            },
            before_message_id: {
              type: 'string',
              description: 'Optional Discord message ID for older posts, or the exact nextBeforeMessageId continuation from a prior image page.'
            },
            after_message_id: {
              type: 'string',
              description: 'Optional Discord message ID for pulling only newer posts.'
            }
          },
          required: ['channel_key'],
          additionalProperties: false
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false
        },
      }, {
        name: 'check_posted_reports',
        title: 'Check posted reports in #Performance Statistics',
        description:
          'Read-only list of recent messages in #Performance Statistics (text preview, author, attachment filenames and sizes; no images). Use to confirm whether a report post actually landed, and to read replies saying a new player is a renamed member. Never sends, edits or deletes.',
        inputSchema: {
          type: 'object',
          properties: {
            max_messages: { type: 'integer', minimum: 1, maximum: 50, default: 20, description: 'Number of recent messages to list.' },
            before_message_id: { type: 'string', description: 'Optional Discord message ID for paging to older posts.' },
            after_message_id: { type: 'string', description: 'Optional Discord message ID for listing only newer posts.' }
          },
          additionalProperties: false
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        securitySchemes: [{ type: 'oauth2', scopes: [SCOPE] }]
      }]
    }));
  }

  if (method === 'tools/call') {
    const toolName = body.params?.name;
    if (toolName !== 'pull_discord_results' && toolName !== 'check_posted_reports') {
      return res.status(200).json(rpcError(id, -32601, 'Unknown tool'));
    }

    if (!accessToken(req)) {
      return res.status(200).json(rpc(id, {
        content: [{
          type: 'text',
          text: 'Connect your AVENGERS Discord account to use this read-only result pull.'
        }],
        _meta: { 'mcp/www_authenticate': [oauthChallenge()] },
        isError: true
      }));
    }

    try {
      const result = toolName === 'check_posted_reports'
        ? await checkPostedReports(body.params?.arguments || {})
        : await pullDiscord(body.params?.arguments || {});
      return res.status(200).json(rpc(id, result));
    } catch (e) {
      return res.status(200).json(rpc(id, {
        content: [{ type: 'text', text: String(e.message || e) }],
        isError: true
      }));
    }
  }

  return res.status(200).json(rpcError(id, -32601, 'Method not found'));
}

async function handleAuthorize(req, res) {
  noStore(res);

  if (req.method !== 'GET') return res.status(405).send('GET required');

  const responseType = String(req.query.response_type || '');
  const clientId = String(req.query.client_id || '');
  const redirectUri = String(req.query.redirect_uri || '');
  const clientState = String(req.query.state || '');
  const codeChallenge = String(req.query.code_challenge || '');
  const method = String(req.query.code_challenge_method || '');
  const resource = String(req.query.resource || RESOURCE);
  const scope = normalizeScope(req.query.scope);

  if (
    responseType !== 'code' ||
    !clientId ||
    !redirectUri ||
    !codeChallenge ||
    method !== 'S256' ||
    resource !== RESOURCE ||
    !scope
  ) {
    return res.status(400).send('Invalid OAuth authorization request');
  }

  if (!(await validateOAuthClient(clientId, redirectUri))) {
    return res.status(400).send('Unrecognized OAuth client or redirect URI');
  }

  const state = sign({
    typ: 'discord_upstream_state',
    clientId,
    redirectUri,
    clientState,
    codeChallenge,
    resource,
    scope,
    exp: now() + 600
  });

  const discordRedirectUri = ORIGIN + '/oauth/discord/callback';
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID || '',
    response_type: 'code',
    redirect_uri: discordRedirectUri,
    scope: GUILD_SCOPE,
    state
  });

  return res.redirect(302, 'https://discord.com/oauth2/authorize?' + params.toString());
}

async function handleDiscordCallback(req, res) {
  noStore(res);

  if (req.method !== 'GET') return res.status(405).send('GET required');

  const code = String(req.query.code || '');
  const state = verify(String(req.query.state || ''));

  if (!code || !state || state.typ !== 'discord_upstream_state') {
    return res.status(400).send('Discord authorization could not be verified');
  }

  try {
    const discordToken = await exchangeDiscordCode(code);
    const user = await discordIdentity(discordToken.access_token);

    const authCode = sign({
      typ: 'mcp_code',
      sub: user.id,
      username: user.username,
      clientId: state.clientId,
      redirectUri: state.redirectUri,
      codeChallenge: state.codeChallenge,
      aud: state.resource,
      scope: state.scope,
      exp: now() + 180,
      nonce: crypto.randomBytes(16).toString('base64url')
    });

    const target = new URL(state.redirectUri);
    target.searchParams.set('code', authCode);
    if (state.clientState) target.searchParams.set('state', state.clientState);

    return res.redirect(302, target.toString());
  } catch (e) {
    return res.status(403).send(String(e.message || e));
  }
}

async function handleToken(req, res) {
  noStore(res);
  res.setHeader('content-type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') return res.status(405).json({ error: 'invalid_request' });

  const form = parseForm(req);
  const grantType = form.get('grant_type');
  const clientId = String(form.get('client_id') || '');
  const resource = String(form.get('resource') || RESOURCE);

  if (resource !== RESOURCE) {
    return res.status(400).json({ error: 'invalid_target' });
  }

  if (grantType === 'authorization_code') {
    const code = verify(form.get('code'));
    const redirectUri = String(form.get('redirect_uri') || '');
    const verifier = String(form.get('code_verifier') || '');

    if (
      !code ||
      code.typ !== 'mcp_code' ||
      !clientId ||
      clientId !== code.clientId ||
      redirectUri !== code.redirectUri ||
      code.aud !== RESOURCE ||
      !verifier
    ) {
      return res.status(400).json({ error: 'invalid_grant' });
    }

    const derived = crypto.createHash('sha256').update(verifier).digest('base64url');
    if (derived !== code.codeChallenge) {
      return res.status(400).json({ error: 'invalid_grant' });
    }

    const access = sign({
      typ: 'mcp_access',
      sub: code.sub,
      username: code.username,
      aud: RESOURCE,
      scope: SCOPE,
      exp: now() + 3600
    });

    const refresh = sign({
      typ: 'mcp_refresh',
      sub: code.sub,
      username: code.username,
      clientId,
      aud: RESOURCE,
      scope: SCOPE,
      exp: now() + (60 * 60 * 24 * 30)
    });

    return res.status(200).json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: refresh,
      scope: SCOPE
    });
  }

  if (grantType === 'refresh_token') {
    const refresh = verify(form.get('refresh_token'));

    if (
      !refresh ||
      refresh.typ !== 'mcp_refresh' ||
      refresh.clientId !== clientId ||
      refresh.aud !== RESOURCE
    ) {
      return res.status(400).json({ error: 'invalid_grant' });
    }

    const access = sign({
      typ: 'mcp_access',
      sub: refresh.sub,
      username: refresh.username,
      aud: RESOURCE,
      scope: SCOPE,
      exp: now() + 3600
    });

    return res.status(200).json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: sign({
        typ: 'mcp_refresh',
        sub: refresh.sub,
        username: refresh.username,
        clientId,
        aud: RESOURCE,
        scope: SCOPE,
        exp: now() + (60 * 60 * 24 * 30),
        nonce: crypto.randomBytes(16).toString('base64url')
      }),
      scope: SCOPE
    });
  }

  return res.status(400).json({ error: 'unsupported_grant_type' });
}

function protectedResource(res) {
  noStore(res);
  return res.status(200).json({
    resource: RESOURCE,
    authorization_servers: [ORIGIN],
    scopes_supported: [SCOPE],
    resource_documentation: ORIGIN
  });
}

function authorizationServer(res) {
  noStore(res);
  return res.status(200).json({
    issuer: ORIGIN,
    authorization_endpoint: ORIGIN + '/oauth/authorize',
    token_endpoint: ORIGIN + '/oauth/token',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [SCOPE],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true
  });
}

async function handler(req, res) {
  const route = String(req.query.route || 'mcp');

  if (route === 'protected-resource') return protectedResource(res);
  if (route === 'authorization-server') return authorizationServer(res);
  if (route === 'authorize') return handleAuthorize(req, res);
  if (route === 'discord-callback') return handleDiscordCallback(req, res);
  if (route === 'token') return handleToken(req, res);
  return handleMcp(req, res);
}

module.exports = handler;
module.exports._test = { cimdClientFor, validateOAuthClient, authorizationServer, handleMcp, pullDiscord, parseImagePage, imageWindowDigest };
