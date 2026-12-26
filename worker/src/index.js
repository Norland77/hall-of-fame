import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
// Зал слави — Cloudflare Worker.
//   GET /search?q=назва   → пошук гри в IGDB (назва, рік, платформи, id обкладинки)
//   GET /img/<image_id>   → обкладинка з IGDB з CORS-заголовками (для сторінки і 3D-сцени)
//   GET /msearch?q=назва  → пошук фільму чи серіалу (IMDb suggestions, без ключа)
//   GET /mdetail?id=tt…   → українська назва, режисер, тривалість, жанри (Wikidata), сезони (TVmaze)
//   GET /meps?id=tt…       → серії серіалу по сезонах (TVmaze) з оцінками IMDb кожної серії (OMDb)
//   GET /hsearch?q=…       → пошук аніме на Hikka (hikka.io), без ключа
//   GET /hdetail?slug=…    → деталі аніме з Hikka: укр. назва, опис, жанри, студія, серії
//   GET /heps?slug=…       → серії аніме (Hikka) у форматі /meps
//   GET /hlist?u=нік       → публічний список переглядів користувача Hikka
//   GET /hikka/connect     → перенаправлення на сторінку дозволу Hikka (секрет HIKKA_CLIENT_REF)
//   GET /hikka/callback    → Hikka повертає reference, Worker обмінює його на токен (HIKKA_CLIENT_SECRET)
//   GET /hikka/status      → чи підключено запис на Hikka (лише власник)
//   POST /hikka/push       → оновити запис у списку Hikka (лише власник)
//   GET /mratings?ids=tt… → IMDb, Metascore, Rotten Tomatoes, нагороди (OMDb, кеш на добу)
//   GET /ginfo?ids=1,2    → ігри з IGDB: оцінка критиків і гравців, розробник, жанри, час проходження
//   GET /msignals?ids=tt… → теми й жанри з Wikidata (для автоколекцій), одним запитом
//   POST /classify        → Claude розкладає фільми по колекціях (лише власник, ключ ANTHROPIC_API_KEY)
//   POST /suggest         → Claude пропонує нові тематичні колекції (лише власник), результат у meta/suggest
//   GET|PUT /meta/<key>   → налаштування (напр. колекції кінозалу), запис лише власник
//   GET /films            → усі фільми (публічно, Cloudflare D1)
//   POST /films, PUT|DELETE /films/<id> → лише власник (перевірка токена Supabase)
//   cron (раз на день)    → легкий запит до Supabase, щоб безкоштовний проєкт не призупинявся

const IMG_SIZE = 't_cover_big_2x'; // 528×748
const TOKEN_CACHE_KEY = 'https://hof.internal/twitch-token';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    try {
      if (url.pathname === '/films' || url.pathname.startsWith('/films/')) return await films(request, url, env, cors);
      if (url.pathname.startsWith('/meta/')) return await meta(request, url, env, cors);
      if (url.pathname === '/classify' && request.method === 'POST') return await classify(request, env, ctx, cors);
      if (url.pathname === '/suggest' && request.method === 'POST') return await suggest(request, env, ctx, cors);
      if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405, cors);
      if (url.pathname === '/msearch') return await msearch(url, ctx, cors);
      if (url.pathname === '/mdetail') return await mdetail(url, ctx, cors);
      if (url.pathname === '/himg') return await himg(url, ctx);
      if (url.pathname === '/hsearch') return await hsearch(url, ctx, cors);
      if (url.pathname === '/hdetail') return await hdetail(url, ctx, cors);
      if (url.pathname === '/heps') return await heps(url, ctx, cors);
      if (url.pathname === '/hlist') return await hlist(url, cors);
      if (url.pathname.startsWith('/hikka/')) return await hikkaAuth(request, url, env, cors);
      if (url.pathname === '/meps') return await meps(url, env, ctx, cors);
      if (url.pathname === '/mratings') return await mratings(url, env, ctx, cors);
      if (url.pathname === '/ginfo') return await ginfo(url, env, ctx, cors);
      if (url.pathname === '/msignals') return await msignals(url, ctx, cors);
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
    ctx.waitUntil(hikkaKeepAlive(env).catch((e) => console.error('hikka keepalive', e)));
  },
};

function corsHeaders(request, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
  const origin = (request.headers.get('Origin') || '').toLowerCase();
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || 'null',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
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

  const out = (await igdb(env, ctx, 'games', `search "${q}"; fields name,first_release_date,cover.image_id,platforms.abbreviation,platforms.name; limit 8;`)).map((g) => ({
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

const sbBase = (env) => String(env.SUPABASE_URL || '').replace(/\/(rest|auth)\/v1\/?.*$/, '').replace(/\/+$/, '');
const sbKey = (env) => env.SUPABASE_KEY || env.SUPABASE_PUBLISHABLE;

async function keepSupabaseAwake(env) {
  if (!env.SUPABASE_URL || !sbKey(env)) return;
  const res = await fetch(`${sbBase(env)}/rest/v1/games?select=id&limit=1`, {
    headers: { apikey: sbKey(env), Authorization: `Bearer ${sbKey(env)}` },
  });
  console.log('supabase keep-alive', res.status);
}

/* ---------- Кінозал: пошук ---------- */
const cached = async (key, ttl, ctx, make) => {
  const k = new Request('https://hof.internal/' + key);
  const hit = await caches.default.match(k);
  if (hit) return hit.json();
  const val = await make();
  ctx.waitUntil(caches.default.put(k, new Response(JSON.stringify(val), { headers: { 'Cache-Control': `max-age=${ttl}` } })));
  return val;
};
const poster = (u) => (typeof u === 'string' && /^https:\/\/m\.media-amazon\.com\/images\//.test(u) ? u.replace(/\._V1_.*\.jpg$/, '._V1_SX600.jpg') : null);
const KINDS = { feature: 'film', 'TV movie': 'film', 'TV series': 'series', 'TV mini-series': 'series', 'TV miniseries': 'series' };

async function msearch(url, ctx, cors) {
  const q = (url.searchParams.get('q') || '').replace(/[\/\\?#%]/g, ' ').trim().slice(0, 80);
  if (q.length < 2) return json([], 200, cors);
  const out = await cached('msearch?q=' + encodeURIComponent(q.toLowerCase()), 86400, ctx, async () => {
    const res = await fetch(`https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(q.toLowerCase())}.json`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error('imdb ' + res.status);
    const d = await res.json();
    return (d.d || []).filter((x) => /^tt\d+$/.test(x.id) && KINDS[x.q]).slice(0, 8).map((x) => ({ id: x.id, name: x.l, year: x.y || null, kind: KINDS[x.q], poster: poster(x.i && x.i.imageUrl), stars: x.s || '' }));
  });
  return json(out, 200, cors);
}

async function mdetail(url, ctx, cors) {
  const id = url.searchParams.get('id') || '';
  if (!/^tt\d{4,10}$/.test(id)) return json({ error: 'bad id' }, 400, cors);
  const out = await cached('mdetail5?id=' + id, 604800, ctx, async () => {
    const sparql = `SELECT ?uk ?en ?dur ?wiki (GROUP_CONCAT(DISTINCT ?dl;separator=", ") AS ?dirs) (GROUP_CONCAT(DISTINCT ?cl;separator=", ") AS ?creators) (GROUP_CONCAT(DISTINCT ?gl;separator="|") AS ?genres) WHERE { ?item wdt:P345 "${id}". OPTIONAL{?item rdfs:label ?uk FILTER(lang(?uk)="uk")} OPTIONAL{?item rdfs:label ?en FILTER(lang(?en)="en")} OPTIONAL{?item wdt:P2047 ?dur} OPTIONAL{?item wdt:P57 ?d. ?d rdfs:label ?dl FILTER(lang(?dl)="uk")} OPTIONAL{?item wdt:P170 ?c. ?c rdfs:label ?cl FILTER(lang(?cl)="uk")} OPTIONAL{?item wdt:P136 ?g. ?g rdfs:label ?gl FILTER(lang(?gl)="uk")} OPTIONAL{?art schema:about ?item; schema:isPartOf <https://uk.wikipedia.org/>; schema:name ?wiki} } GROUP BY ?uk ?en ?dur ?wiki LIMIT 1`;
    const [wd, tv] = await Promise.all([
      wikidata(sparql).then((x) => (x && !x.err ? x : wikidata(sparql))),
      fetch(`https://api.tvmaze.com/lookup/shows?imdb=${id}`, { redirect: 'follow' }).then(async (r) => {
        if (!r.ok) return null;
        const show = await r.json();
        const ss = await fetch(`https://api.tvmaze.com/shows/${show.id}/seasons`).then((x) => (x.ok ? x.json() : []));
        return { seasons: ss.filter((x) => x.premiereDate).length || ss.length, runtime: show.averageRuntime || show.runtime || null };
      }).catch(() => null),
    ]);
    const partial = !wd || !!wd.err;
    const b = (!partial && wd.results && wd.results.bindings[0]) || {};
    const v = (k) => (b[k] && b[k].value) || null;
    const genres = (v('genres') || '').split('|').filter(Boolean).map((g) => g.replace(/\s*фільм$/i, '').replace(/^фільм[- ]/i, '')).filter((g) => g.length < 30).slice(0, 2);
    const names = (v('creators') || v('dirs') || '').split(', ').filter(Boolean);
    let plot = null;
    if (v('wiki')) {
      const w = await fetch('https://uk.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(v('wiki').replace(/ /g, '_')), { headers: { 'User-Agent': 'HallOfFamePersonal/1.0 (https://norland77.github.io/hall-of-fame/)' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (w && w.extract) plot = w.extract.length > 700 ? w.extract.slice(0, w.extract.lastIndexOf('. ', 700) + 1 || 700) : w.extract;
    }
    const res = { plot, uk: v('uk'), en: v('en'), dur: v('dur') ? Math.round(+v('dur')) : null, dir: names.length > 3 ? null : names.join(', ') || null, genres, seasons: tv ? tv.seasons : null, epMin: tv ? tv.runtime : null };
    if (partial) { const e = new Error('partial'); e.partial = res; throw e; }
    return res;
  }).catch((e) => { if (e.partial) return e.partial; throw e; });
  return json(out, 200, cors);
}

const wikidata = (sparql) => fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(sparql), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'HallOfFamePersonal/1.0 (https://norland77.github.io/hall-of-fame/)' } })
  .then(async (r) => (r.ok ? r.json() : { err: r.status + ' ' + (await r.text()).slice(0, 120) })).catch((e) => ({ err: String(e) }));

/* ---------- Кінозал: зберігання (Cloudflare D1) ---------- */
let schemaReady = false;
async function db(env) {
  if (!env.DB) throw new Error('D1 not bound');
  if (!schemaReady) {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, doc TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS priv (k TEXT PRIMARY KEY, doc TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS films (id INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
    schemaReady = true;
  }
  return env.DB;
}
async function isOwner(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer ([\w.-]{20,4000})$/);
  if (!m || !env.OWNER_ID) return false;
  const res = await fetch(`${sbBase(env)}/auth/v1/user`, { headers: { apikey: sbKey(env), Authorization: `Bearer ${m[1]}` } });
  if (!res.ok) return false;
  const u = await res.json();
  return !!u && u.id === env.OWNER_ID;
}
async function readDoc(request) {
  const text = await request.text();
  if (text.length > 60000) throw new Error('too large');
  const d = JSON.parse(text);
  if (!d || typeof d !== 'object' || Array.isArray(d) || typeof d.t !== 'string' || !d.t.trim() || d.t.length > 200) throw new Error('bad doc');
  delete d.id;
  return JSON.stringify(d);
}
async function films(request, url, env, cors) {
  const D = await db(env);
  const idPart = url.pathname.slice('/films/'.length);
  if (request.method === 'GET') {
    const { results } = await D.prepare('SELECT id, doc FROM films ORDER BY id').all();
    return json(results.map((r) => ({ ...JSON.parse(r.doc), id: r.id })), 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  if (!(await isOwner(request, env))) return json({ error: 'Потрібно увійти як власник залу' }, 401, cors);
  let doc;
  if (request.method !== 'DELETE') { try { doc = await readDoc(request); } catch (e) { return json({ error: 'Некоректні дані' }, 400, cors); } }
  if (request.method === 'POST' && url.pathname === '/films') {
    const r = await D.prepare('INSERT INTO films (doc) VALUES (?) RETURNING id').bind(doc).first();
    return json({ id: r.id }, 200, cors);
  }
  const id = parseInt(idPart, 10);
  if (!(id > 0)) return json({ error: 'not found' }, 404, cors);
  if (request.method === 'PUT') {
    const r = await D.prepare("UPDATE films SET doc = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(doc, id).run();
    return r.meta.changes ? json({ id }, 200, cors) : json({ error: 'not found' }, 404, cors);
  }
  if (request.method === 'DELETE') {
    await D.prepare('DELETE FROM films WHERE id = ?').bind(id).run();
    return json({ ok: true }, 200, cors);
  }
  return json({ error: 'method not allowed' }, 405, cors);
}

async function igdb(env, ctx, endpoint, body) {
  const token = await twitchToken(env, ctx);
  const res = await fetch('https://api.igdb.com/v4/' + endpoint, {
    method: 'POST',
    headers: { 'Client-ID': env.TWITCH_CLIENT_ID, Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
    body,
  });
  if (res.status === 401) { memToken = null; await caches.default.delete(TOKEN_CACHE_KEY); }
  if (!res.ok) throw new Error('igdb ' + endpoint + ' ' + res.status);
  return res.json();
}

/* ---------- Оцінки фільмів (OMDb) ---------- */
const num = (x) => (x && x !== 'N/A' ? x : null);
async function omdb(id, env, ctx) {
  return cached('omdb2?id=' + id, 86400, ctx, async () => {
    const r = await fetch(`https://www.omdbapi.com/?i=${id}&apikey=${encodeURIComponent(env.OMDB_KEY)}`);
    const d = await r.json();
    if (d.Response !== 'True') throw new Error('omdb ' + (d.Error || r.status));
    const rt = (d.Ratings || []).find((x) => x.Source === 'Rotten Tomatoes');
    return { genre: num(d.Genre), lang: num(d.Language), imdb: num(d.imdbRating), votes: num(d.imdbVotes), meta: num(d.Metascore), rt: rt ? rt.Value : null, awards: num(d.Awards), box: num(d.BoxOffice), actors: num(d.Actors), plot: num(d.Plot), writer: num(d.Writer), country: num(d.Country) };
  });
}
async function meps(url, env, ctx, cors) {
  const id = url.searchParams.get('id') || '';
  if (!/^tt\d{4,10}$/.test(id)) return json({ error: 'bad id' }, 400, cors);
  const out = await cached('meps2?id=' + id, 43200, ctx, async () => {
    const lr = await fetch(`https://api.tvmaze.com/lookup/shows?imdb=${id}`, { redirect: 'follow' });
    if (!lr.ok) return { seasons: [] };
    const show = await lr.json();
    const tv = (p) => fetch(`https://api.tvmaze.com/shows/${show.id}/${p}`).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    const [eps, sea, imgs] = await Promise.all([tv('episodes'), tv('seasons'), tv('images')]);
    const img = (x) => (x && (x.medium || x.original)) || null;
    const bgs = (Array.isArray(imgs) ? imgs : []).filter((x) => x.type === 'background').sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0));
    const res = bgs[0] && bgs[0].resolutions ? bgs[0].resolutions : null;
    const bg = res ? (res.medium || res.original || {}).url || null : null;
    const sImg = new Map((Array.isArray(sea) ? sea : []).map((x) => [x.number, img(x.image)]));
    const by = new Map();
    for (const e of eps) {
      if (!e.season || !e.number) continue;
      if (!by.has(e.season)) by.set(e.season, []);
      by.get(e.season).push({ e: e.number, t: e.name || null, d: e.airdate || null, m: e.runtime || null, i: img(e.image) });
    }
    const nums = [...by.keys()].sort((a, b) => a - b);
    if (env.OMDB_KEY) {
      await Promise.all(nums.slice(0, 30).map(async (n) => {
        try {
          const r = await fetch(`https://www.omdbapi.com/?i=${id}&Season=${n}&apikey=${encodeURIComponent(env.OMDB_KEY)}`);
          const d = await r.json();
          if (d.Response !== 'True') return;
          const map = new Map((d.Episodes || []).map((x) => [+x.Episode, num(x.imdbRating)]));
          for (const e of by.get(n)) { const v = map.get(e.e); if (v) e.imdb = +v; }
        } catch (err) { /* без оцінок IMDb */ }
      }));
    }
    return { bg, seasons: nums.map((n) => ({ n, p: sImg.get(n) || null, eps: by.get(n).sort((a, b) => a.e - b.e) })) };
  });
  return json(out, 200, { ...cors, 'Cache-Control': 'public, max-age=3600' });
}
/* ---------- Аніме: Hikka (hikka.io) ---------- */
const HK = 'https://api.hikka.io';
const hkName = (a) => (a && (a.title_ua || a.title_en || a.title_ja)) || '';
const hkImg = (u) => (typeof u === 'string' && /^https:\/\/cdn\.hikka\.io\//.test(u) ? u : null);
const hkDate = (t) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : null);
const mdPlain = (t) => String(t || '').replace(/\u200b/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1').trim();
async function hk(path, init) {
  const r = await fetch(HK + path, { ...init, headers: { 'Content-Type': 'application/json', 'User-Agent': 'HallOfFame/1.0', ...((init && init.headers) || {}) } });
  if (!r.ok) { const b = await r.json().catch(() => ({})); const e = new Error('hikka ' + r.status + (b.code ? ' ' + b.code : '')); e.status = r.status; e.code = b.code || ''; throw e; }
  return r.json();
}
async function himg(url, ctx) {
  const u = url.searchParams.get('u') || '';
  if (!/^https:\/\/cdn\.hikka\.io\/[\w\-./]+\.(jpe?g|png|webp)$/i.test(u)) return new Response('bad url', { status: 400 });
  const key = new Request('https://hof.internal/himg?u=' + encodeURIComponent(u));
  const hit = await caches.default.match(key);
  if (hit) return hit;
  const r = await fetch(u, { headers: { 'User-Agent': 'HallOfFame/1.0' } });
  if (!r.ok) return new Response('upstream ' + r.status, { status: 502 });
  const res = new Response(r.body, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'image/jpeg', 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*' } });
  ctx.waitUntil(caches.default.put(key, res.clone()));
  return res;
}
async function hsearch(url, ctx, cors) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
  if (q.length < 2) return json([], 200, cors);
  const out = await cached('hsearch?q=' + encodeURIComponent(q.toLowerCase()), 86400, ctx, async () => {
    const d = await hk('/anime?page=1&size=10', { method: 'POST', body: JSON.stringify({ query: q }) });
    return (d.list || []).map((a) => ({ id: a.slug, name: hkName(a), en: a.title_en || a.title_ja || '', year: a.year || null, poster: hkImg(a.image), mt: a.media_type || null, eps: a.episodes_total || a.episodes_released || null, score: a.score || null }));
  });
  return json(out, 200, cors);
}
async function hdetail(url, ctx, cors) {
  const slug = url.searchParams.get('slug') || '';
  if (!/^[a-z0-9-]{3,120}$/.test(slug)) return json({ error: 'bad slug' }, 400, cors);
  const out = await cached('hdetail1?slug=' + slug, 604800, ctx, async () => {
    const a = await hk('/anime/' + slug);
    return {
      uk: hkName(a), en: a.title_en || null, year: a.year || null, mt: a.media_type || null, poster: hkImg(a.image),
      eps: a.episodes_total || a.episodes_released || null, dur: a.duration || null, hs: a.score || null,
      plot: mdPlain(a.synopsis_ua || a.synopsis_en).slice(0, 1200) || null,
      genres: (a.genres || []).map((g) => g.name_ua || g.name_en).filter(Boolean).slice(0, 5),
      studio: (a.companies || []).filter((c) => c.type === 'studio' && c.company).map((c) => c.company.name).slice(0, 2).join(', ') || null,
    };
  });
  return json(out, 200, cors);
}
async function heps(url, ctx, cors) {
  const slug = url.searchParams.get('slug') || '';
  if (!/^[a-z0-9-]{3,120}$/.test(slug)) return json({ error: 'bad slug' }, 400, cors);
  const out = await cached('heps1?slug=' + slug, 43200, ctx, async () => {
    const a = await hk('/anime/' + slug);
    const eps = [];
    for (let page = 1; page <= 20; page++) {
      const d = await hk(`/anime/${slug}/episodes?page=${page}&size=100`).catch(() => null);
      if (!d) break;
      for (const e of d.list || []) eps.push({ e: e.index, t: e.title_ua || e.title_en || e.title_ja || null, d: hkDate(e.aired), m: a.duration || null });
      if (!d.pagination || page >= d.pagination.pages) break;
    }
    const total = a.episodes_total || a.episodes_released || 0;
    const have = new Set(eps.map((e) => e.e));
    for (let i = 1; i <= Math.min(total, 2000); i++) if (!have.has(i)) eps.push({ e: i, t: null, d: null, m: a.duration || null });
    eps.sort((x, y) => x.e - y.e);
    return { bg: null, seasons: eps.length ? [{ n: 1, p: hkImg(a.image), eps }] : [] };
  });
  return json(out, 200, { ...cors, 'Cache-Control': 'public, max-age=3600' });
}
async function hlist(url, cors) {
  const u = url.searchParams.get('u') || '';
  if (!/^[A-Za-z0-9_.-]{2,64}$/.test(u)) return json({ error: 'bad user' }, 400, cors);
  const out = [];
  try {
    for (let page = 1; page <= 30; page++) {
      const d = await hk(`/watch/${encodeURIComponent(u)}/list?page=${page}&size=100`, { method: 'POST', body: '{}' });
      for (const w of d.list || []) {
        const a = w.anime || {};
        out.push({ slug: a.slug, status: w.status, score: w.score || 0, episodes: w.episodes || 0, rewatches: w.rewatches || 0, start: hkDate(w.start_date), end: hkDate(w.end_date), note: w.note || null, updated: w.updated || 0,
          t: hkName(a), year: a.year || null, poster: hkImg(a.image), mt: a.media_type || null, eps: a.episodes_total || a.episodes_released || null, hs: a.score || null,
          genres: (a.genres || []).map((g) => g.name_ua || g.name_en).filter(Boolean).slice(0, 5), plot: mdPlain(a.synopsis_ua || '').slice(0, 1200) || null });
      }
      if (!d.pagination || page >= d.pagination.pages) break;
    }
  } catch (e) { return json({ error: e.status === 404 ? 'Користувача Hikka не знайдено' : 'Hikka недоступна' }, e.status === 404 ? 404 : 502, cors); }
  return json(out, 200, { ...cors, 'Cache-Control': 'no-store' });
}
async function privGet(env, k) { const D = await db(env); const r = await D.prepare('SELECT doc FROM priv WHERE k = ?').bind(k).first(); return r ? JSON.parse(r.doc) : null; }
async function privSet(env, k, v) { const D = await db(env); await D.prepare('INSERT INTO priv (k, doc) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET doc = excluded.doc, updated_at = CURRENT_TIMESTAMP').bind(k, JSON.stringify(v)).run(); }
async function hikkaAuth(request, url, env, cors) {
  const p = url.pathname;
  const site = String(env.ALLOWED_ORIGINS || '').split(',')[0].trim().replace(/\/+$/, '') + '/hall-of-fame/#anime';
  if (p === '/hikka/connect') {
    if (!env.HIKKA_CLIENT_REF) return new Response('HIKKA_CLIENT_REF не задано', { status: 503 });
    return Response.redirect(`https://hikka.io/oauth?reference=${encodeURIComponent(env.HIKKA_CLIENT_REF)}&scope=read:user-details,read:watchlist,update:watchlist`, 302);
  }
  if (p === '/hikka/callback') {
    const ref = url.searchParams.get('reference') || '';
    if (!/^[0-9a-f-]{20,60}$/i.test(ref) || !env.HIKKA_CLIENT_SECRET) return Response.redirect(site + '?hikka=bad', 302);
    let step = 'token';
    try {
      const tok = await hk('/auth/token', { method: 'POST', body: JSON.stringify({ request_reference: ref, client_secret: String(env.HIKKA_CLIENT_SECRET).trim() }) });
      step = 'me';
      const me = await hk('/user/me', { headers: { auth: tok.secret } });
      step = 'save';
      const cfg = (await (await db(env)).prepare("SELECT doc FROM meta WHERE k = 'anime'").first()) || null;
      const want = cfg ? String(JSON.parse(cfg.doc).hikka || '').toLowerCase() : '';
      if (!want || want !== String(me.username || '').toLowerCase()) return Response.redirect(site + '?hikka=user', 302);
      await privSet(env, 'hikka', { secret: tok.secret, user: me.username, at: Date.now() });
      return Response.redirect(site + '?hikka=ok', 302);
    } catch (e) { console.error(e); await privSet(env, 'hikka_err', { step, code: e.code || '', status: e.status || 0, msg: String(e.message || '').slice(0, 200), at: new Date().toISOString() }).catch(() => {}); return Response.redirect(site + '?hikka=fail&why=' + encodeURIComponent(step + ':' + (e.code || e.status || e.message || '').toString().slice(0, 60)), 302); }
  }
  if (!(await isOwner(request, env))) return json({ error: 'Потрібно увійти як власник залу' }, 401, cors);
  const t = await privGet(env, 'hikka');
  if (p === '/hikka/status') return json({ ready: !!env.HIKKA_CLIENT_REF, connected: !!t, user: t ? t.user : null }, 200, cors);
  if (p === '/hikka/push' && request.method === 'POST') {
    if (!t) return json({ error: 'not-connected' }, 409, cors);
    const b = await request.json().catch(() => null);
    if (!b || !/^[a-z0-9-]{3,120}$/.test(b.slug || '')) return json({ error: 'bad slug' }, 400, cors);
    const ST = ['completed', 'watching', 'planned', 'on_hold', 'dropped'];
    if (b.remove) { await fetch(`${HK}/watch/${b.slug}`, { method: 'DELETE', headers: { auth: t.secret } }); return json({ ok: true }, 200, cors); }
    if (!ST.includes(b.status)) return json({ error: 'bad status' }, 400, cors);
    const body = { status: b.status, score: Math.max(0, Math.min(10, Math.round(+b.score || 0))), episodes: Math.max(0, Math.min(10000, parseInt(b.episodes, 10) || 0)), rewatches: Math.max(0, Math.min(100, parseInt(b.rewatches, 10) || 0)) };
    const r = await fetch(`${HK}/watch/${b.slug}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', auth: t.secret }, body: JSON.stringify(body) });
    if (r.status === 401 || r.status === 403) { await (await db(env)).prepare("DELETE FROM priv WHERE k = 'hikka'").run(); return json({ error: 'not-connected' }, 409, cors); }
    if (!r.ok) return json({ error: 'hikka ' + r.status, detail: (await r.text()).slice(0, 300) }, 502, cors);
    return json({ ok: true }, 200, cors);
  }
  return json({ error: 'not found' }, 404, cors);
}
async function hikkaKeepAlive(env) {
  if (!env.DB) return;
  const t = await privGet(env, 'hikka');
  if (t) await fetch(HK + '/user/me', { headers: { auth: t.secret } });
}
async function mratings(url, env, ctx, cors) {
  if (!env.OMDB_KEY) return json({}, 200, cors);
  const ids = [...new Set((url.searchParams.get('ids') || '').split(',').filter((x) => /^tt\d{4,10}$/.test(x)))].slice(0, 40);
  const out = {};
  await Promise.all(ids.map(async (id) => { try { out[id] = await omdb(id, env, ctx); } catch (e) { /* немає даних */ } }));
  return json(out, 200, { ...cors, 'Cache-Control': 'public, max-age=3600' });
}

/* ---------- Додаткова інформація про ігри (IGDB) ---------- */
async function ginfo(url, env, ctx, cors) {
  const ids = [...new Set((url.searchParams.get('ids') || '').split(',').map((x) => parseInt(x, 10)).filter((x) => x > 0))].sort((a, b) => a - b).slice(0, 400);
  if (!ids.length) return json({}, 200, cors);
  const out = await cached('ginfo?ids=' + ids.join(','), 86400, ctx, async () => {
    const list = ids.join(',');
    const [games, ttb] = await Promise.all([
      igdb(env, ctx, 'games', `fields aggregated_rating,aggregated_rating_count,rating,rating_count,genres.name,involved_companies.developer,involved_companies.company.name; where id = (${list}); limit 500;`),
      igdb(env, ctx, 'game_time_to_beats', `fields game_id,hastily,normally,completely,count; where game_id = (${list}); limit 500;`).catch(() => []),
    ]);
    const res = {};
    const h = (sec) => (sec ? Math.round(sec / 360) / 10 : null);
    for (const g of games) {
      res[g.id] = {
        critics: g.aggregated_rating ? Math.round(g.aggregated_rating) : null,
        criticsN: g.aggregated_rating_count || 0,
        users: g.rating ? Math.round(g.rating) : null,
        usersN: g.rating_count || 0,
        genres: (g.genres || []).map((x) => x.name).slice(0, 3),
        dev: (g.involved_companies || []).filter((x) => x.developer && x.company).map((x) => x.company.name).slice(0, 2),
      };
    }
    for (const t of ttb) if (res[t.game_id]) res[t.game_id].ttb = { story: h(t.hastily), dlc: h(t.normally), full: h(t.completely), n: t.count || 0 };
    return res;
  });
  return json(out, 200, { ...cors, 'Cache-Control': 'public, max-age=3600' });
}

/* ---------- Теми для автоколекцій (Wikidata) ---------- */
async function msignals(url, ctx, cors) {
  const ids = [...new Set((url.searchParams.get('ids') || '').split(',').filter((x) => /^tt\d{4,10}$/.test(x)))].sort().slice(0, 100);
  if (!ids.length) return json({}, 200, cors);
  const out = await signalsFor(ids, ctx);
  return json(out, 200, { ...cors, 'Cache-Control': 'public, max-age=3600' });
}
function signalsFor(ids, ctx) {
  ids = [...new Set(ids)].sort();
  if (!ids.length) return Promise.resolve({});
  return cached('msignals2?ids=' + ids.join(','), 86400, ctx, async () => {
    // subj — теми (P921), gen — жанри (P136), ser — франшиза чи серія фільмів (P179/P8345), без «списків найкращого»
    const sparql = `SELECT ?id (GROUP_CONCAT(DISTINCT ?sl;separator="|") AS ?subj) (GROUP_CONCAT(DISTINCT ?gl;separator="|") AS ?gen) (GROUP_CONCAT(DISTINCT ?sv;separator="|") AS ?ser) WHERE { VALUES ?id { ${ids.map((x) => `"${x}"`).join(' ')} } ?f wdt:P345 ?id. OPTIONAL{?f wdt:P921 ?s. ?s rdfs:label ?sl FILTER(lang(?sl)="en")} OPTIONAL{?f wdt:P136 ?g. ?g rdfs:label ?gl FILTER(lang(?gl)="en")} OPTIONAL{ ?f wdt:P179|wdt:P8345 ?se. FILTER NOT EXISTS { ?se wdt:P31 wd:Q13406463 } ?se rdfs:label ?el FILTER(lang(?el)="uk" || lang(?el)="en") BIND(CONCAT(STRAFTER(STR(?se),"entity/"),"~",lang(?el),"~",?el) AS ?sv) } } GROUP BY ?id`;
    let wd = await wikidata(sparql);
    if (!wd || wd.err) wd = await wikidata(sparql);
    if (!wd || wd.err) throw new Error('wikidata');
    const res = {};
    for (const b of wd.results.bindings) {
      const sp = (k) => (b[k] ? b[k].value.split('|').filter(Boolean) : []);
      const ser = {};
      for (const x of sp('ser')) { const [q, lang, ...name] = x.split('~'); if (!ser[q] || lang === 'uk') ser[q] = name.join('~'); }
      res[b.id.value] = { subj: sp('subj').slice(0, 20), gen: sp('gen').slice(0, 12), ser: Object.entries(ser).slice(0, 4).map(([q, name]) => ({ q, name })) };
    }
    return res;
  }).catch(() => ({}));
}

/* ---------- Налаштування (D1, таблиця meta) ---------- */
async function meta(request, url, env, cors) {
  const key = url.pathname.slice('/meta/'.length);
  if (!/^[a-z0-9_-]{1,40}$/.test(key)) return json({ error: 'bad key' }, 400, cors);
  const D = await db(env);
  if (request.method === 'GET') {
    const r = await D.prepare('SELECT doc FROM meta WHERE k = ?').bind(key).first();
    return json(r ? JSON.parse(r.doc) : null, 200, { ...cors, 'Cache-Control': 'no-store' });
  }
  if (request.method !== 'PUT') return json({ error: 'method not allowed' }, 405, cors);
  if (!(await isOwner(request, env))) return json({ error: 'Потрібно увійти як власник залу' }, 401, cors);
  const text = await request.text();
  if (text.length > 100000) return json({ error: 'Завеликий документ' }, 400, cors);
  try { const d = JSON.parse(text); if (!d || typeof d !== 'object') throw 0; } catch (e) { return json({ error: 'Некоректні дані' }, 400, cors); }
  await D.prepare('INSERT INTO meta (k, doc) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET doc = excluded.doc, updated_at = CURRENT_TIMESTAMP').bind(key, text).run();
  return json({ ok: true }, 200, cors);
}

/* ---------- Claude: розбір фільмів по колекціях ---------- */
const CLASSIFY_MODEL = 'claude-opus-5-5';
const PER_CALL = 8;      // фільмів в одному запиті до Claude
const PER_REQUEST = 16;  // фільмів за один виклик /classify (решту сторінка дошле наступним)
async function hashStr(t) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function classify(request, env, ctx, cors) {
  if (!(await isOwner(request, env))) return json({ error: 'Потрібно увійти як власник залу' }, 401, cors);
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'no-key' }, 503, cors);
  let body;
  try { body = JSON.parse(await request.text()); } catch (e) { return json({ error: 'Некоректні дані' }, 400, cors); }
  const cols = (Array.isArray(body.cols) ? body.cols : [])
    .filter((c) => c && typeof c.id === 'string' && /^[\w-]{1,40}$/.test(c.id) && typeof c.name === 'string')
    .slice(0, 60)
    .map((c) => ({ id: c.id, name: c.name.slice(0, 60), desc: String(c.desc || '').slice(0, 300) }));
  if (!cols.length) return json({ done: {}, left: 0 }, 200, cors);
  const colH = {};
  for (const c of cols) colH[c.id] = await hashStr(c.name + '|' + c.desc);
  const D = await db(env);
  const { results } = await D.prepare('SELECT id, doc FROM films ORDER BY id').all();
  const only = Array.isArray(body.ids) && body.ids.length ? new Set(body.ids.map(Number)) : null;
  // Для кожного фільму — колекції, для яких розбору ще немає або опис колекції змінився.
  const todo = results.map((r) => ({ id: r.id, doc: JSON.parse(r.doc) }))
    .filter((r) => (!only || only.has(r.id)) && r.doc.kind !== 'anime')
    .map((r) => ({ ...r, stale: cols.filter((c) => body.force || !(r.doc.ai && r.doc.ai.c && r.doc.ai.c[c.id] === colH[c.id])) }))
    .filter((r) => r.stale.length);
  const batch = todo.slice(0, PER_REQUEST);
  if (!batch.length) return json({ done: {}, left: 0 }, 200, cors);

  // Що відомо про кожен фільм: теми й жанри з Wikidata, жанр/країна/опис з OMDb, опис з Вікіпедії.
  const sig = await signalsFor(batch.map((r) => r.doc.imdb).filter(Boolean), ctx);
  const om = {};
  await Promise.all(batch.filter((r) => r.doc.imdb).map(async (r) => { om[r.id] = await omdb(r.doc.imdb, env, ctx).catch(() => null); }));
  const card = (r) => {
    const d = r.doc, o = om[r.id] || {}, w = sig[d.imdb] || {};
    return { id: r.id, title: d.t, kind: d.kind === 'series' ? 'series' : 'film', year: d.year || null, director: d.dir || null,
      genres: [...new Set([...(d.genres || []), ...(w.gen || []), ...(o.genre ? o.genre.split(', ') : [])])].slice(0, 12),
      topics: (w.subj || []).slice(0, 15), country: o.country || null,
      plot: String(d.plot || o.plot || '').slice(0, 900) || null };
  };

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const done = {};
  let errors = 0;
  for (let i = 0; i < batch.length; i += PER_CALL) {
    const part = batch.slice(i, i + PER_CALL);
    const use = cols.filter((c) => part.some((r) => r.stale.includes(c)));
    const ids = use.map((c) => c.id);
  const Schema = z.object({ films: z.array(z.object({
    id: z.number().int(),
    matches: z.array(z.object({ collection: z.enum(ids), fit: z.enum(['yes', 'maybe']), why: z.string() })),
  })) });
  const system = `You sort a person's watched films and TV series into their personal collections.
Collections (id: name — what belongs there):
${use.map((c) => `- ${c.id}: ${c.name}${c.desc ? ' — ' + c.desc : ''}`).join('\n')}

For every film you receive, list the collections it belongs to.
- fit "yes": the collection's theme is central to the film (what it is about, its setting, or its genre), so a viewer browsing that collection would expect to find it.
- fit "maybe": the theme is clearly present but secondary, or you are unsure. These are shown to the owner for review.
- Leave out collections that only touch the film in passing. An empty list is fine.
- Use what you know about the title as well as the data given; the data may be incomplete.
- "why": one short reason in Ukrainian (up to 12 words), e.g. «історія краху банку Lehman Brothers».
Return every film id you were given exactly once.`;
    try {
      const msg = await client.beta.messages.parse({
        model: CLASSIFY_MODEL,
        max_tokens: 16000,
        output_config: { effort: 'low', format: betaZodOutputFormat(Schema) },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content: JSON.stringify(part.map(card)) }],
      });
      if (msg.stop_reason === 'refusal' || !msg.parsed_output) { errors++; continue; }
      const byId = new Map(msg.parsed_output.films.map((f) => [f.id, f.matches]));
      for (const r of part) {
        const m = byId.get(r.id); if (!m) { errors++; continue; }
        const old = r.doc.ai && r.doc.ai.c ? r.doc.ai : { c: {}, r: {} };
        const res = Object.fromEntries(Object.entries(old.r || {}).filter(([k]) => !ids.includes(k)));
        for (const x of m) if (ids.includes(x.collection)) res[x.collection] = { f: x.fit, why: x.why.slice(0, 120) };
        const ai = { at: new Date().toISOString().slice(0, 10), c: { ...old.c, ...Object.fromEntries(use.map((c) => [c.id, colH[c.id]])) }, r: res };
        // Зберігаємо лише поле ai, не чіпаючи решти документа (власник міг щойно щось змінити).
        await D.prepare("UPDATE films SET doc = json_set(doc, '$.ai', json(?)) WHERE id = ?").bind(JSON.stringify(ai), r.id).run();
        done[r.id] = ai;
      }
    } catch (e) {
      errors++;
      if (e instanceof Anthropic.AuthenticationError) return json({ error: 'bad-key' }, 503, cors);
      if (e instanceof Anthropic.RateLimitError) break;
      if (e instanceof Anthropic.APIError) console.error('claude', e.status, e.message);
      else console.error('classify', e);
    }
  }
  return json({ done, left: todo.length - Object.keys(done).length, errors }, 200, cors);
}

/* ---------- Claude: пропозиції нових колекцій ---------- */
async function suggest(request, env, ctx, cors) {
  if (!(await isOwner(request, env))) return json({ error: 'Потрібно увійти як власник залу' }, 401, cors);
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'no-key' }, 503, cors);
  let body;
  try { body = JSON.parse(await request.text()); } catch (e) { return json({ error: 'Некоректні дані' }, 400, cors); }
  const str = (x, n) => String(x || '').slice(0, n);
  const cols = (Array.isArray(body.cols) ? body.cols : []).slice(0, 80).map((c) => ({ name: str(c && c.name, 60), desc: str(c && c.desc, 200) })).filter((c) => c.name);
  const dismissed = (Array.isArray(body.dismissed) ? body.dismissed : []).slice(0, 200).map((x) => str(x, 60)).filter(Boolean);
  const D = await db(env);
  const { results } = await D.prepare('SELECT id, doc FROM films ORDER BY id').all();
  const list = results.map((r) => ({ id: r.id, doc: JSON.parse(r.doc) }));
  if (list.length < 5) return json({ list: [], n: list.length }, 200, cors);
  const imdbIds = [...new Set(list.map((r) => r.doc.imdb).filter(Boolean))];
  const sig = {};
  for (let i = 0; i < imdbIds.length; i += 100) Object.assign(sig, await signalsFor(imdbIds.slice(i, i + 100), ctx));
  const films = list.slice(0, 600).map((r) => {
    const d = r.doc, w = sig[d.imdb] || {};
    return { id: r.id, title: d.t, year: d.year || null, kind: d.kind === 'series' ? 'series' : 'film',
      genres: [...new Set([...(d.genres || []), ...(w.gen || [])])].slice(0, 6), topics: (w.subj || []).slice(0, 8), plot: str(d.plot, 160) || undefined };
  });
  const ids = new Set(films.map((f) => f.id));
  const Schema = z.object({ suggestions: z.array(z.object({
    name: z.string(), desc: z.string(), why: z.string(), films: z.array(z.number().int()),
  })) });
  const system = `You help a person organise their personal film and TV collection into themed collections.
You get every title they have watched and the collections they already have. Propose up to 5 NEW themed collections that would genuinely help them browse.
Rules:
- Each proposal must fit at least 3 of the given titles; list their ids in "films".
- Do not repeat or rephrase an existing collection, nor any idea the person already rejected.
- Not by franchise, director or decade: those collections are created automatically.
- Avoid themes so broad they would swallow most of the collection (e.g. "Драми"), and themes so narrow they fit only by coincidence.
- Good themes are subjects, settings or moods people browse by, e.g. «Шпигуни», «Подорожі в часі», «Спорт», «Холодна війна», «Виживання».
- "name": in Ukrainian, 1-4 words. "desc": in Ukrainian, one line describing what belongs (it is later used to sort new titles). "why": in Ukrainian, up to 15 words, why this fits their collection.
- If nothing worthwhile stands out, return an empty list.`;
  const user = JSON.stringify({ existing_collections: cols, rejected_ideas: dismissed, titles: films });
  try {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    const msg = await client.beta.messages.parse({
      model: CLASSIFY_MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: betaZodOutputFormat(Schema) },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages: [{ role: 'user', content: user }],
    });
    if (msg.stop_reason === 'refusal' || !msg.parsed_output) return json({ error: 'Claude не відповів' }, 502, cors);
    const taken = new Set([...cols.map((c) => c.name.toLowerCase()), ...dismissed.map((x) => x.toLowerCase())]);
    const out = msg.parsed_output.suggestions
      .map((x) => ({ name: str(x.name, 40).trim(), desc: str(x.desc, 300).trim(), why: str(x.why, 160).trim(), films: [...new Set(x.films)].filter((id) => ids.has(id)) }))
      .filter((x) => x.name && x.films.length >= 3 && !taken.has(x.name.toLowerCase()))
      .slice(0, 5);
    const doc = { at: new Date().toISOString().slice(0, 10), n: list.length, list: out };
    await D.prepare('INSERT INTO meta (k, doc) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET doc = excluded.doc, updated_at = CURRENT_TIMESTAMP').bind('suggest', JSON.stringify(doc)).run();
    return json(doc, 200, cors);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'bad-key' }, 503, cors);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Claude перевантажений, спробую пізніше' }, 429, cors);
    if (e instanceof Anthropic.APIError) { console.error('claude', e.status, e.message); return json({ error: 'Claude: ' + e.status }, 502, cors); }
    console.error('suggest', e);
    return json({ error: 'Не вдалося' }, 500, cors);
  }
}
