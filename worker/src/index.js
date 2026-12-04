// Зал слави — Cloudflare Worker.
//   GET /search?q=назва   → пошук гри в IGDB (назва, рік, платформи, id обкладинки)
//   GET /img/<image_id>   → обкладинка з IGDB з CORS-заголовками (для сторінки і 3D-сцени)
//   cron (раз на день)    → легкий запит до Supabase, щоб безкоштовний проєкт не призупинявся

const IMG_SIZE = 't_cover_big_2x'; // 528×748
const TOKEN_CACHE_KEY = 'https://hof.internal/twitch-token';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405, cors);

    try {
      if (url.pathname === '/search') return await search(url, env, ctx, cors);
      if (url.pathname.startsWith('/img/')) return await image(url.pathname.slice(5), ctx);
      if (url.pathname === '/') return json({ ok: true }, 200, cors);
      return json({ error: 'not found' }, 404, cors);
    } catch (err) {
      console.error(err);
      return json({ error: 'upstream error' }, 502, cors);
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(keepSupabaseAwake(env));
  },
};

function corsHeaders(request, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
  const origin = (request.headers.get('Origin') || '').toLowerCase();
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || 'null',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}

// Токен живе ~60 днів: тримаємо його в пам'яті ізолята і в Cache API (на workers.dev кеш може не працювати — тоді лишається пам'ять).
let memToken = null, memExp = 0;
async function twitchToken(env, ctx) {
  if (memToken && Date.now() < memExp) return memToken;
  const cache = caches.default;
  const hit = await cache.match(TOKEN_CACHE_KEY);
  if (hit) { memToken = (await hit.json()).token; memExp = Date.now() + 3600e3; return memToken; }
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.TWITCH_CLIENT_ID, client_secret: env.TWITCH_CLIENT_SECRET, grant_type: 'client_credentials' }),
  });
  if (!res.ok) throw new Error('twitch token ' + res.status);
  const { access_token, expires_in } = await res.json();
  const ttl = Math.max(60, Math.min(Number(expires_in) - 3600, 60 * 60 * 24 * 30));
  memToken = access_token; memExp = Date.now() + ttl * 1000;
  ctx.waitUntil(cache.put(TOKEN_CACHE_KEY, new Response(JSON.stringify({ token: access_token }), { headers: { 'Cache-Control': `max-age=${ttl}` } })));
  return access_token;
}

async function search(url, env, ctx, cors) {
  const q = (url.searchParams.get('q') || '').replace(/["\\;]/g, ' ').trim().slice(0, 80);
  if (q.length < 2) return json([], 200, cors);

  const cacheKey = new Request(`https://hof.internal/search?q=${encodeURIComponent(q.toLowerCase())}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return json(await cached.json(), 200, cors);

  const token = await twitchToken(env, ctx);
  const res = await fetch('https://api.igdb.com/v4/games', {
    method: 'POST',
    headers: { 'Client-ID': env.TWITCH_CLIENT_ID, Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
    body: `search "${q}"; fields name,first_release_date,cover.image_id,platforms.abbreviation,platforms.name; limit 8;`,
  });
  if (res.status === 401) { memToken = null; await caches.default.delete(TOKEN_CACHE_KEY); }
  if (!res.ok) throw new Error('igdb ' + res.status);

  const out = (await res.json()).map((g) => ({
    id: g.id,
    name: g.name,
    year: g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : null,
    cover: g.cover && /^[a-z0-9]+$/.test(g.cover.image_id) ? g.cover.image_id : null,
    platforms: (g.platforms || []).map((p) => p.abbreviation || p.name).filter(Boolean),
  }));
  ctx.waitUntil(caches.default.put(cacheKey, new Response(JSON.stringify(out), { headers: { 'Cache-Control': 'max-age=86400' } })));
  return json(out, 200, cors);
}

async function image(id, ctx) {
  if (!/^[a-z0-9]{1,40}$/.test(id)) return new Response('bad id', { status: 400 });
  const res = await fetch(`https://images.igdb.com/igdb/image/upload/${IMG_SIZE}/${id}.jpg`, {
    cf: { cacheEverything: true, cacheTtl: 60 * 60 * 24 * 30 },
  });
  if (!res.ok) return new Response('not found', { status: res.status, headers: { 'Access-Control-Allow-Origin': '*' } });
  return new Response(res.body, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

async function keepSupabaseAwake(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_KEY) return;
  const base = String(env.SUPABASE_URL).replace(/\/(rest|auth)\/v1\/?.*$/, '').replace(/\/+$/, '');
  const res = await fetch(`${base}/rest/v1/games?select=id&limit=1`, {
    headers: { apikey: env.SUPABASE_KEY, Authorization: `Bearer ${env.SUPABASE_KEY}` },
  });
  console.log('supabase keep-alive', res.status);
}
