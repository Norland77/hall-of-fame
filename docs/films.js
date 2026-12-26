/* Кінозал слави — фільми й серіали. Дані: Cloudflare D1 через Worker, постери: IMDb, деталі: Wikidata/TVmaze. */
{
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtD = (iso) => { const [y, m, d] = String(iso || '').split('-'); return d ? `${d}.${m}.${y}` : ''; };
const fmtS = (iso) => { const [, m, d] = String(iso || '').split('-'); return d ? `${d}.${m}` : ''; };
const today = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
const WH = ['Кінотеатр', 'Netflix', 'Megogo', 'Sweet.tv', 'Kyivstar TV', 'HBO Max', 'Prime Video', 'Disney+', 'Apple TV+', 'YouTube', 'Blu-ray / DVD', 'Торрент', 'ТБ', 'Інше'];
const LANG = ['Дубляж', 'Оригінал', 'Оригінал з субтитрами', 'Багатоголосий'];
const KIND = { film: 'Фільм', series: 'Серіал', anime: 'Аніме' };
const MT = { tv: 'TV-серіал', movie: 'Фільм', ova: 'OVA', ona: 'ONA', special: 'Спешл', music: 'Кліп', tv_special: 'Спешл' };
const kindL = (f) => (f.kind === 'anime' ? 'Аніме' + (f.mt && MT[f.mt] ? ' · ' + MT[f.mt] : '') : KIND[f.kind]);
const LV = { story: { n: 'Переглянуто', d: 'Один повний перегляд', m: 'mB' }, dlc: { n: 'Двічі', d: 'Переглянуто вдруге — витримало повтор', m: 'mS' }, full: { n: 'Культове', d: 'Три й більше переглядів', m: 'mG' } };
const STEPS = ['story', 'dlc', 'full'];
const STEPN = ['Перший', 'Другий', 'Третій'];
const TAGS = ['Улюблене', 'Шедевр саундтреку', 'Плакав у фіналі', 'Перегляну ще', 'Ностальгія', 'Ідеальний фінал', 'Візуальний шедевр'];
const ROM = ['I', 'II', 'III'];
const pl = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? ' перегляд' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? ' перегляди' : ' переглядів');
const sl = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? ' сезон' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? ' сезони' : ' сезонів');
const hm = (min) => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h} год${m ? ' ' + m + ' хв' : ''}` : `${m} хв`; };

const CFG = window.HOF_CONFIG || {};
const WORKER = String(CFG.WORKER_URL || '').replace(/\/+$/, '');
const SB_URL = String(CFG.SUPABASE_URL || '').trim().replace(/\/(rest|auth)\/v1\/?.*$/, '').replace(/\/+$/, '');
const sb = window.HOF_SB || (SB_URL && CFG.SUPABASE_KEY && window.supabase ? window.supabase.createClient(SB_URL, String(CFG.SUPABASE_KEY).trim()) : null);
let me = null, films = [], ALL = [], loaded = false, RT = {};
const isAnimeHall = () => location.hash.startsWith('#anime');
function syncHall() { const a = isAnimeHall(); films = ALL.filter((f) => (f.kind === 'anime') === a); }
const rt = (f) => (f.imdb && RT[f.imdb]) || null;
const imdbN = (f) => (rt(f) && rt(f).imdb ? +rt(f).imdb : 0);
const votesTxt = (v) => { const n = parseInt(String(v || '').replace(/\D/g, ''), 10); if (!n) return ''; return n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' млн голосів' : n >= 1000 ? Math.round(n / 1000) + ' тис. голосів' : n + ' голосів'; };
async function loadRatings() {
  const ids = [...new Set(ALL.map((f) => f.imdb).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 40) {
    try { Object.assign(RT, await api('/mratings?ids=' + ids.slice(i, i + 40).join(','))); } catch (e) { console.error(e); }
  }
  if (ids.length) { renderAll(); if ($('#f-sheet').open && cur) openSheet(cur.id); }
}
const isOwner = () => !!me && (!CFG.OWNER_ID || me.id === CFG.OWNER_ID);

/* ---------- hall switch ---------- */
const hall = () => (location.hash === '#films' ? 'films' : isAnimeHall() ? 'anime' : 'games');
function applyHall() {
  const h = hall();
  const fh = h === 'films' || h === 'anime';
  document.body.classList.toggle('hall-films', fh);
  document.body.classList.toggle('hall-anime', h === 'anime');
  for (const a of document.querySelectorAll('[data-hall]')) a.setAttribute('aria-current', a.dataset.hall === h ? 'page' : 'false');
  document.title = h === 'anime' ? 'Аніме-зал слави' : h === 'films' ? 'Кінозал слави' : 'Зал слави';
  window.dispatchEvent(new CustomEvent('hallchange', { detail: h }));
  const q = location.hash.match(/[?&]hikka=(\w+)/), why = (location.hash.match(/[?&]why=([^&]+)/) || [])[1];
  if (q) { history.replaceState(null, '', '#anime'); setTimeout(() => toast(({ ok: 'Hikka підключено: зміни на сайті тепер ідуть і на Hikka', user: 'Hikka: увійди на Hikka тим акаунтом, чий нік вказано в налаштуваннях', bad: 'Hikka: некоректна відповідь', fail: 'Hikka: не вдалося отримати токен' }[q[1]] || 'Hikka: ' + q[1]) + (why ? ' (' + decodeURIComponent(why) + ')' : '')), 600); HKS = null; }
  if (fh) {
    if (!loaded) load();
    else { syncHall(); ui.col = 'all'; ui.kind = 'all'; ui.sel = 0; ui.chk = null; if (!films.some((f) => f.st === ui.st)) ui.st = 'done'; renderAll(); stage.sync(); }
  }
}
addEventListener('hashchange', applyHall);

/* ---------- data ---------- */
const complete = (f, v) => (f.kind === 'series' ? v.ss.length > 0 && v.ss.every(Boolean) : !!v.d);
const vDate = (f, v) => (f.kind === 'series' ? v.ss.filter(Boolean).sort().pop() || null : v.d || null);
function norm(f) {
  f.kind = ['series', 'anime'].includes(f.kind) ? f.kind : 'film';
  if (f.kind === 'anime') { f.eps = Math.max(0, +f.eps || 0); f.epw = Math.max(0, Math.min(f.eps || 10000, +f.epw || 0)); }
  f.views = Array.isArray(f.views) ? f.views : [];
  f.tags = Array.isArray(f.tags) ? f.tags : [];
  f.genres = Array.isArray(f.genres) ? f.genres : [];
  f.er = f.er && typeof f.er === 'object' && !Array.isArray(f.er) ? f.er : {};
  if (f.kind === 'series') { f.seasons = Math.max(1, Math.min(60, +f.seasons || 1)); for (const v of f.views) { v.ss = Array.isArray(v.ss) ? v.ss.slice(0, f.seasons) : []; while (v.ss.length < f.seasons) v.ss.push(null); } }
  if (!f.views.length) f.views.push(f.kind === 'series' ? { w: 'Netflix', lang: 'Дубляж', ss: Array(f.seasons).fill(null) } : { w: 'Netflix', lang: 'Дубляж', d: null });
  f.s = f.s === 0 ? 0 : +f.s || 8; f.hue = +f.hue || 210;
  const last = f.views[f.views.length - 1];
  f.w = last.w; f.lang = last.lang;
  f.n = f.views.filter((v) => complete(f, v)).length;
  if (f.st === 'watch' && f.kind === 'film') f.st = 'done';
  if (f.st === 'watch') {
    const er = Object.values(f.er || {}).filter((x) => typeof x === 'number');
    f.s = er.length ? Math.round(er.reduce((a, b) => a + b, 0) / er.length * 10) / 10 : f.kind === 'anime' ? +f.s || 0 : 0;
    const ds = [f.wD, ...f.views.map((v) => vDate(f, v))].filter(Boolean).sort();
    f.d = ds.pop() || today(); f.lv = null; f.pinned = false;
  } else if (f.st === 'plan') { f.s = 0; f.d = f.pD || today(); f.lv = null; f.pinned = false;
  } else if (f.st === 'drop') { f.d = f.dropD || today(); f.lv = null; } else { f.st = 'done'; const ds = f.views.map((v) => vDate(f, v)).filter(Boolean).sort(); f.d = ds.pop() || today(); f.lv = f.n >= 3 ? 'full' : f.n === 2 ? 'dlc' : 'story'; }
  f.min = f.kind === 'film' && f.dur ? f.dur * Math.max(1, f.n) : 0;
  return f;
}
const DOC = ['ai', 'cols', 'plot', 't', 'kind', 'year', 'dir', 'dur', 'seasons', 'genres', 'imdb', 'poster', 'customCover', 'hue', 'st', 'pr', 'dropD', 's', 'tags', 'r', 'pinned', 'views', 'er', 'wD', 'pD', 'hk', 'mt', 'eps', 'epw', 'hs', 'hold'];
const toDoc = (f) => Object.fromEntries(DOC.map((k) => [k, f[k] ?? null]));
async function api(path, method = 'GET', body) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if ((method !== 'GET' || path.startsWith('/hikka/')) && sb) { const { data } = await sb.auth.getSession(); if (data.session) headers.Authorization = 'Bearer ' + data.session.access_token; }
  const r = await fetch(WORKER + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
async function save(f) {
  if (f.id) await api('/films/' + f.id, 'PUT', toDoc(f));
  else { f.id = (await api('/films', 'POST', toDoc(f))).id; if (f.kind !== 'anime') setTimeout(runClassify, 300); }
  if (f.kind === 'anime' && f.hk && !hkQuiet) hikkaPush(f);
}
async function load() {
  loaded = true;
  if (!WORKER) { $('#f-out').innerHTML = '<p class="empty">Не задано адресу Worker у config.js.</p>'; return; }
  $('#f-out').innerHTML = '<p class="empty">Завантажуємо колекцію…</p>';
  try { [ALL] = await Promise.all([api('/films').then((x) => x.map(norm)), loadCols(), loadAnimeMeta()]); syncHall(); }
  catch (e) { console.error(e); loaded = false; $('#f-out').innerHTML = '<p class="empty">Не вдалося завантажити фільми. Спробуй оновити сторінку.</p>'; return; }
  renderAll(); stage.sync();
  loadRatings(); loadSignals(); runClassify();
}
function fail(e) { console.error(e); toast('Не вдалося зберегти: ' + (e && e.message ? e.message : 'помилка мережі')); load(); }
const ui = { chk: null, chkF: 'todo', st: 'done', kind: 'all', n: 'all', w: 'all', tag: 'all', col: 'all', sort: 'score', view: 'grid', q: '', sel: 0 };

/* ---------- collections: themes (keywords + Claude) + conditions + manual overrides ---------- */
const DEFAULT_COLS = [
  { id: 'war', name: 'Військові', hue: 95, desc: 'фільми про війну, армію, бойові дії й військових', kw: ['war', 'military', 'army', 'soldier', 'battle', 'combat', 'invasion', 'resistance movement', 'військ', 'війн', 'фронт'], ex: ['star wars', 'war of the worlds'] },
  { id: 'money', name: 'Про гроші й фінанси', hue: 140, desc: 'фінанси, банки, біржа, економічні кризи, великі гроші й аферисти', kw: ['financ', 'bank', 'stock market', 'stock trader', 'wall street', 'recession', 'investment', 'hedge fund', 'economic', 'mortgage', 'housing bubble', 'lehman', 'фінанс', 'банк', 'біржа', 'економічн'] },
  { id: 'space', name: 'Космос', hue: 230, desc: 'космос, космічні подорожі, астронавти, інші планети', kw: ['outer space', 'astronaut', 'spaceflight', 'space travel', 'interstellar', 'space exploration', 'mars', 'galaxy', 'космос', 'космічн', 'астронавт'] },
  { id: 'crime', name: 'Кримінал', hue: 0, desc: 'злочинний світ: мафія, гангстери, наркокартелі, пограбування, розслідування злочинів', kw: ['crime', 'mafia', 'gangster', 'heist', 'drug trafficking', 'cartel', 'organized crime', 'кримінал', 'мафі', 'гангстер'] },
  { id: 'true', name: 'Реальні події', hue: 30, desc: 'засновані на реальних подіях або біографії реальних людей', kw: ['biographical', 'biography', 'based on a true story', 'historical', 'біограф', 'історичн'] },
  { id: 'doc', name: 'Документальні', hue: 190, desc: 'документальні фільми й серіали', kw: ['documentary', 'документальн'] },
  { id: 'dys', name: 'Антиутопії', hue: 280, desc: 'антиутопії й постапокаліпсис', kw: ['dystopia', 'dystopian', 'post-apocalyptic', 'антиутоп', 'постапокаліп'] },
  { id: 'scifi', name: 'Фантастика', hue: 250, desc: 'наукова фантастика', kw: ['science fiction', 'sci-fi', 'фантастик'] },
  { id: 'horror', name: 'Жахи', hue: 340, desc: 'фільми жахів', kw: ['horror', 'жах'] },
  { id: 'anim', name: 'Анімація', hue: 45, desc: 'анімація й аніме', kw: ['animated', 'animation', 'anime', 'анімац', 'мульт'] },
  { id: 'comedy', name: 'Комедії', hue: 55, desc: 'комедії, де головне — посміятися', kw: ['comedy', 'комеді'], ex: ['comedy drama', 'драмеді'] },
  { id: 'ua', name: 'Українське кіно', hue: 210, desc: 'українські фільми й серіали або кіно про Україну', kw: ['ukrain', 'україн'] },
];
let COLS = DEFAULT_COLS.map((c) => ({ ...c })), SIG = {}, colEdit = false, clsBusy = false, clsMsg = '';
const META = { hidden: [], dismissed: [] };
let SUG = null, sugBusy = false, AG = [];
/* collections that appear on their own: franchise (Wikidata), director, decade */
const AUTOK = { fr: 'Франшиза', dir: 'Режисер', dec: 'Десятиліття' };
const AUTOSRC = { fr: 'з\'являється сама: франшиза чи серія фільмів за даними Wikidata', dir: 'з\'являється сама: 3 і більше фільмів цього режисера', dec: 'з\'являється сама: 3 і більше фільмів цього десятиліття' };
const hueOf = (t) => [...t].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
function autoGroups() {
  const g = new Map();
  const add = (id, name, type, f) => { let x = g.get(id); if (!x) g.set(id, (x = { id, name, type, isAuto: true, hue: hueOf(id), members: new Set() })); x.members.add(f.id); };
  for (const f of films) {
    for (const s of (SIG[f.imdb] || {}).ser || []) add('a-fr-' + s.q, s.name.replace(/\s*\([^)]*\)\s*$/, ''), 'fr', f);
    for (const d of String(f.dir || '').split(/,\s*/).filter(Boolean)) add('a-dir-' + d.toLowerCase().replace(/\s+/g, '-'), d, 'dir', f);
    if (f.year > 1880) { const dec = Math.floor(f.year / 10) * 10; add('a-dec-' + dec, `Кіно ${dec}-х`, 'dec', f); }
  }
  const min = { fr: 2, dir: 3, dec: 3 }, names = new Set(COLS.map((c) => c.name.toLowerCase()));
  let out = [...g.values()].filter((x) => x.members.size >= min[x.type] && !META.hidden.includes(x.id) && !names.has(x.name.toLowerCase()));
  // one franchise tile per set of films (e.g. «Дюна» franchise and «Dune» trilogy), Ukrainian name preferred
  const cyr = (x) => (/[а-яіїєґ]/i.test(x.name) ? 0 : 1), seen = new Set();
  out = out.sort((a, b) => cyr(a) - cyr(b)).filter((x) => { if (x.type !== 'fr') return true; const k = [...x.members].sort().join(','); if (seen.has(k)) return false; seen.add(k); return true; });
  if (out.filter((x) => x.type === 'dec').length < 2) out = out.filter((x) => x.type !== 'dec');
  const ord = { fr: 0, dir: 1, dec: 2 };
  return out.sort((a, b) => ord[a.type] - ord[b.type] || (a.type === 'dec' ? b.id.localeCompare(a.id) : b.members.size - a.members.size || a.name.localeCompare(b.name, 'uk')));
}
const aiOn = (c) => c.ai !== false;
const reEsc = (k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const kwRe = (list) => (list && list.length ? new RegExp('(?:^|[^\\p{L}\\p{N}])(?:' + list.map((k) => reEsc(k.trim())).filter(Boolean).join('|') + ')', 'iu') : null);
function compile(c) { c._kw = kwRe(c.kw); c._ex = kwRe(c.ex); return c; }
COLS.forEach(compile);
function signals(f) {
  const k = (RT[f.imdb] ? 1 : 0) + (SIG[f.imdb] ? 2 : 0);
  if (f._sig && f._sigK === k) return f._sig;
  const o = rt(f) || {}, s = SIG[f.imdb] || {};
  f._sigK = k;
  return (f._sig = { meta: [f.t, ...(f.genres || []), ...(s.gen || []), ...(s.subj || []), o.genre, o.country].filter(Boolean), plot: [f.plot, o.plot].filter(Boolean).join(' ') });
}

/* conditions ("smart" collections) */
const RF = {
  year: ['Рік', 'num'], s: ['Моя оцінка', 'num'], imdb: ['Оцінка IMDb', 'num'], diff: ['Моя оцінка мінус IMDb', 'num'], n: ['Повних переглядів', 'num'], dur: ['Тривалість, хв', 'num'],
  kind: ['Тип', 'kind'], st: ['Статус', 'st'], dir: ['Режисер', 'text'], w: ['Де дивився', 'text'], lang: ['Мова перегляду', 'text'], tag: ['Тег', 'text'], genre: ['Жанр', 'text'], country: ['Країна (англ.)', 'text'],
};
const OPS = { num: [['>=', 'не менше'], ['<=', 'не більше'], ['=', 'дорівнює']], text: [['has', 'містить'], ['not', 'не містить']], kind: [['=', 'це']], st: [['=', 'це']] };
const ENUMV = { kind: [['film', 'фільм'], ['series', 'серіал'], ['anime', 'аніме']], st: [['plan', 'заплановано'], ['watch', 'переглядаю'], ['done', 'переглянуто'], ['drop', 'закинуто']] };
function fval(f, k) {
  const o = rt(f) || {};
  switch (k) {
    case 'imdb': return imdbN(f) || null;
    case 'diff': return imdbN(f) ? Math.round((f.s - imdbN(f)) * 10) / 10 : null;
    case 'w': return (f.views || []).map((v) => v.w);
    case 'lang': return (f.views || []).map((v) => v.lang);
    case 'tag': return f.tags;
    case 'genre': return [...(f.genres || []), o.genre || ''];
    case 'country': return o.country || '';
    default: return f[k] ?? null;
  }
}
function ruleOk(f, r) {
  const t = (RF[r.f] || [])[1], v = fval(f, r.f);
  if (!t) return false;
  if (t === 'num') { const x = +String(r.v).replace(',', '.'); if (v === null || v === '' || isNaN(x)) return false; return r.op === '>=' ? v >= x : r.op === '<=' ? v <= x : Math.abs(v - x) < 1e-9; }
  if (t === 'text') { const hay = [].concat(v || []).join(' | ').toLowerCase(), has = hay.includes(String(r.v).trim().toLowerCase()); return r.op === 'not' ? !has : has; }
  return v === r.v;
}
const hasRules = (c) => !!(c.rules && c.rules.length);
const rulesOk = (c, f) => !hasRules(c) || (c.any ? c.rules.some((r) => ruleOk(f, r)) : c.rules.every((r) => ruleOk(f, r)));
const themed = (c) => !!((c.kw && c.kw.length) || aiOn(c));

/* automatic verdict: {s:'yes'|'maybe', why} or null */
function auto(c, f) {
  if (c.isAuto) return c.members.has(f.id) ? { s: 'yes', why: AUTOK[c.type].toLowerCase() } : null;
  if (c.kind && c.kind !== 'any' && c.kind !== f.kind) return null;
  if (!rulesOk(c, f)) return null;
  if (!themed(c)) return hasRules(c) ? { s: 'yes', why: 'підходить за умовами' } : null;
  const { meta, plot } = signals(f);
  if (c._ex && meta.some((t) => c._ex.test(t))) return null;
  const known = aiOn(c) && f.ai && f.ai.c && f.ai.c[c.id];
  const a = known ? f.ai.r[c.id] : null;
  const hit = c._kw && meta.find((t) => c._kw.test(t));
  if (hit) return known && !a ? { s: 'maybe', why: `тема «${hit}», але Claude вважає, що фільм не про це` } : { s: 'yes', why: a ? 'Claude: ' + a.why : `тема «${hit}»` };
  if (a) return { s: a.f === 'yes' ? 'yes' : 'maybe', why: 'Claude: ' + a.why };
  if (c._kw && c.plot && c._kw.test(plot) && !(c._ex && c._ex.test(plot))) return { s: 'maybe', why: 'ключове слово в описі' };
  return null;
}
function colState(f, c) {
  const m = f.cols || {};
  if ((m.add || []).includes(c.id)) return 'manual';
  const a = auto(c, f); if (!a) return null;
  if ((m.rm || []).includes(c.id)) return a.s === 'yes' ? 'removed' : 'dismissed';
  return a.s === 'yes' ? 'auto' : 'maybe';
}
const inCol = (f, c) => { const s = colState(f, c); return s === 'manual' || s === 'auto'; };
const colById = (id) => COLS.find((c) => c.id === id) || AG.find((c) => c.id === id);
const inUi = (n) => n + ' у колекції';
const sugs = () => (SUG && SUG.list ? SUG.list.filter((x) => !META.dismissed.includes(x.name) && !COLS.some((c) => c.name.toLowerCase() === x.name.toLowerCase())) : []);
const pending = () => films.flatMap((f) => COLS.filter((c) => colState(f, c) === 'maybe').map((c) => ({ f, c, why: auto(c, f).why })));
async function loadCols() {
  try {
    const [d, sg] = await Promise.all([api('/meta/collections'), api('/meta/suggest').catch(() => null)]);
    if (d && Array.isArray(d.list)) COLS = d.list.map(compile);
    if (d) { META.hidden = d.hidden || []; META.dismissed = d.dismissed || []; }
    SUG = sg;
  } catch (e) { console.error(e); }
}
async function loadSignals() {
  const ids = [...new Set(ALL.map((f) => f.imdb).filter(Boolean))].filter((id) => !SIG[id]);
  for (let i = 0; i < ids.length; i += 100) { try { Object.assign(SIG, await api('/msignals?ids=' + ids.slice(i, i + 100).join(','))); } catch (e) { console.error(e); } }
  if (ids.length) { renderAll(); if ($('#f-sheet').open && cur) openSheet(cur.id); }
}
async function saveCols() { await api('/meta/collections', 'PUT', { v: 3, list: COLS.map(({ _kw, _ex, ...c }) => c), hidden: META.hidden, dismissed: META.dismissed }); }
/* Claude proposes new themed collections: once there are 5+ films, then after every 5 new ones */
async function maybeSuggest(force) {
  if (!isOwner() || sugBusy || films.length < 5) return;
  if (!force && SUG && films.length - (SUG.n || 0) < 5) return;
  sugBusy = true;
  if (force) { $('#f-sugst').textContent = 'Claude думає над новими колекціями…'; }
  try {
    SUG = await api('/suggest', 'POST', { cols: COLS.map((c) => ({ name: c.name, desc: c.desc || '' })), dismissed: META.dismissed });
    if (force) $('#f-sugst').textContent = sugs().length ? '' : 'Нових ідей поки немає — спробуй, коли додаси ще фільмів.';
  } catch (e) {
    console.error(e);
    if (force) $('#f-sugst').textContent = /no-key|bad-key/.test(e.message) ? 'Claude ще не підключено (немає ключа API у Worker).' : 'Не вдалося: ' + e.message;
  }
  sugBusy = false;
  renderCols(); if ($('#f-inb').open) renderInbox();
}

/* Claude sorts films into collections (Worker /classify, owner only) */
async function runClassify(force) {
  if (!isOwner() || clsBusy || !WORKER) return;
  const cols = COLS.filter(aiOn).map((c) => ({ id: c.id, name: c.name, desc: c.desc || '' }));
  if (!cols.length) return;
  clsBusy = true;
  try {
    for (let guard = 0; guard < 60; guard++) {
      const r = await api('/classify', 'POST', { cols, force: !!force && guard === 0 });
      const got = Object.entries(r.done || {});
      for (const [id, ai] of got) { const f = films.find((x) => x.id === +id); if (f) f.ai = ai; }
      clsMsg = r.left ? `Claude розбирає фільми по колекціях… лишилось ${r.left}` : '';
      if (got.length || !r.left) { renderCols(); renderList(); if ($('#f-sheet').open && cur && r.done[cur.id]) openSheet(cur.id); }
      if (!r.left || !got.length) break;
    }
  } catch (e) {
    console.error(e);
    clsMsg = /no-key|bad-key/.test(e.message) ? 'Claude ще не підключено: у Worker немає ключа ANTHROPIC_API_KEY. Поки працюють ключові слова й умови.' : 'Claude не зміг розібрати фільми: ' + e.message;
    renderCols();
  }
  clsBusy = false;
  maybeSuggest();
}

function srcText(c) {
  if (c.isAuto) return AUTOSRC[c.type];
  const p = [];
  if (aiOn(c)) p.push('Claude за змістом');
  if (c.kw && c.kw.length) p.push('ключові слова');
  if (hasRules(c)) p.push((c.any ? 'будь-яка з умов' : 'усі умови') + ` (${c.rules.length})`);
  return p.length ? 'автоматично: ' + p.join(' + ') + ' · ручні правки важливіші' : 'лише ручна колекція';
}
function renderCols() {
  const own = isOwner();
  AG = autoGroups();
  const all = [...COLS, ...AG].map((c) => ({ c, items: films.filter((f) => inCol(f, c)).sort((x, y) => y.s - x.s) }));
  const rows = all.filter((x) => x.items.length);
  const empty = own ? all.filter((x) => !x.items.length && !x.c.isAuto) : [];
  if (ui.col !== 'all' && !colById(ui.col)) ui.col = 'all';
  const active = colById(ui.col), pend = own ? pending().length + sugs().length : 0;
  const btn = $('#f-colsb');
  btn.hidden = !rows.length && !own;
  btn.querySelector('.cdot').hidden = !pend;
  btn.setAttribute('aria-label', 'Колекції' + (pend ? ', є що перевірити' : ''));
  const n = active ? films.filter((f) => inCol(f, active)).length : 0;
  $('#f-cols').innerHTML = active ? `<div class="colbar"><span><i style="background:hsl(${+active.hue || 0} 70% 60%)"></i><b>${esc(active.name)}</b> · ${inUi(n)}${active.isAuto ? ' · ' + esc(AUTOK[active.type].toLowerCase()) : ''}</span>${own ? (active.isAuto ? '<button class="btn sm gl" type="button" data-fa="colhide">Сховати</button>' : `<button class="btn sm gl" type="button" data-fa="coledit" data-c="${esc(active.id)}">Налаштувати</button>`) : ''}<button class="btn sm gl" type="button" data-fa="colclear">Показати все</button></div>` : '';
  const tile = ({ c, items }) => `<button type="button" class="ctile${ui.col === c.id ? ' on' : ''}" data-fcol="${esc(c.id)}" style="--ch:${+c.hue || 0}" aria-pressed="${ui.col === c.id}"><span class="cstack">${items.slice(0, 3).map((f) => `<img src="${esc(cover(f))}" alt="" loading="lazy">`).join('')}</span><b>${esc(c.name)}</b><small>${c.isAuto ? AUTOK[c.type] + ' · ' + items.length : inUi(items.length)}</small></button>`;
  $('#f-colpin').innerHTML = `<h3 class="colph">Колекції</h3>
${own ? `<div class="row"><button class="btn sm${pend ? '' : ' gl'}" type="button" data-fa="inbox">Перевірити${pend ? ' · ' + pend : ''}</button><button class="btn sm gl" type="button" data-fa="colnew">+ Нова колекція</button></div>` : ''}
${own && clsMsg ? `<p class="delta">${esc(clsMsg)}</p>` : ''}
${rows.length ? `<div class="cgrid">${rows.map(tile).join('')}</div>` : '<p class="delta">Поки жодна колекція не має фільмів.</p>'}
${empty.length ? `<div><p class="sec">Порожні — їх бачиш лише ти</p><div class="cchips">${empty.map(({ c }) => `<button type="button" class="cchip off" data-fa="coledit" data-c="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div></div>` : ''}
${chkTiles()}
${own && META.hidden.length ? `<p class="delta">Сховано автоколекцій: ${META.hidden.length} · <button type="button" class="lnk" data-fa="colunhide">показати знову</button></p>` : ''}`;
  if (ui.chk) renderChk();
}
// ---- Чеклісти (docs/lists.json, генерує tools/lists.py) ----
let LISTS = null, listsP = null;
const loadLists = () => listsP || (listsP = fetch('lists.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((d) => { LISTS = d; return d; }).catch(() => null));
const seenMap = () => { const m = new Map(); for (const f of films) if (f.imdb && (f.st === 'done' || !m.has(f.imdb))) m.set(f.imdb, f); return m; };
const chkCount = (l, m) => l.items.filter((x) => { const f = m.get(x.imdb); return f && f.st === 'done'; }).length;
function chkTiles() {
  if (!LISTS || isAnimeHall()) return '';
  const m = seenMap();
  return `<div><p class="sec">Чеклісти</p><div class="chkts">${LISTS.lists.map((l) => { const n = chkCount(l, m), p = Math.round(n / l.items.length * 100); return `<button type="button" class="chkt" data-fa="chk" data-l="${esc(l.id)}"><span class="cstack">${l.items.slice(0, 3).map((x) => x.p ? `<img src="${esc(x.p.replace('SX600', 'SX120'))}" alt="" loading="lazy">` : '<i></i>').join('')}</span><span><b>${esc(l.name)}</b><span class="chkbar"><i style="width:${p}%"></i></span><small>${n} з ${l.items.length}${n ? ' · ' + p + '%' : ''}</small></span></button>`; }).join('')}</div></div>`;
}
function renderChk() {
  const l = LISTS && LISTS.lists.find((x) => x.id === ui.chk); if (!l) { ui.chk = null; return false; }
  const own = isOwner(), m = seenMap(), n = chkCount(l, m);
  const st = (x) => { const f = m.get(x.imdb); return !f ? 'todo' : f.st === 'done' ? 'seen' : f.st; };
  const cnt = { all: l.items.length, todo: l.items.filter((x) => st(x) !== 'seen').length, seen: n };
  const items = l.items.filter((x) => ui.chkF === 'all' || (ui.chkF === 'seen' ? st(x) === 'seen' : st(x) !== 'seen'));
  const sub = (x) => [x.y, l.id === 'top250' ? 'IMDb ' + x.r : x.aw && x.aw !== x.y ? 'нагорода ' + x.aw : null].filter(Boolean).join(' · ');
  const row = (x) => {
    const s = st(x), f = m.get(x.imdb);
    const body = `<span class="n">${x.n}</span>${x.p ? `<img src="${esc(x.p.replace('SX600', 'SX120'))}" alt="" loading="lazy">` : '<span class="ph"></span>'}<span><b>${esc(x.t || x.en)}</b><small>${esc(sub(x))}${s === 'drop' ? ' · закинуто' : s === 'watch' ? ' · переглядаю' : ''}</small></span>`;
    if (s === 'seen') return `<button type="button" class="chkr ok" data-fopen="${f.id}" aria-label="${esc(x.t || x.en)}: переглянуто, відкрити картку">${body}<span class="ck"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span></button>`;
    return `<div class="chkr${s === 'drop' ? ' dr' : ''}">${body}${own && s === 'todo' ? `<button type="button" class="btn sm gl" data-fa="chkadd" data-i="${esc(x.imdb)}" aria-label="Додати «${esc(x.t || x.en)}» в зал">+ Додати</button>` : `<a class="btn sm gl" href="https://www.imdb.com/title/${esc(x.imdb)}/" target="_blank" rel="noopener">IMDb</a>`}</div>`;
  };
  $('#f-colpin').innerHTML = `<button type="button" class="btn sm gl" data-fa="chkback" style="align-self:flex-start">← Колекції</button>
<h3 class="colph">${esc(l.name)}</h3>
<div class="chkp"><span class="chkbar"><i style="width:${Math.round(n / l.items.length * 100)}%"></i></span><small><b>${n} з ${l.items.length}</b> переглянуто · ${esc(l.src)} · оновлено ${esc(LISTS.at)}</small></div>
<div class="seg" role="group" aria-label="Показати">${[['todo', 'Ще не бачив'], ['seen', 'Бачив'], ['all', 'Усі']].map(([k, t]) => `<button type="button" data-fa="chkf" data-v="${k}" aria-pressed="${ui.chkF === k}">${t} <span style="opacity:.6">${cnt[k]}</span></button>`).join('')}</div>
<div class="chkl">${items.map(row).join('') || '<p class="delta">Тут поки порожньо.</p>'}</div>`;
  return true;
}
// ---- Hikka: налаштування, синхронізація, запис ----
let META_A = { hikka: '' }, HKS = null, hkBusy = false, hkQuiet = false;
const hkPend = new Map();
async function loadAnimeMeta() { try { const d = await api('/meta/anime'); if (d && typeof d === 'object') META_A = { hikka: '', ...d }; } catch (e) { /* немає налаштувань */ } }
const saveAnimeMeta = () => api('/meta/anime', 'PUT', META_A);
async function hkStatus() { if (HKS || !isOwner()) return; HKS = { loading: true }; try { HKS = await api('/hikka/status'); } catch (e) { HKS = { ready: false, connected: false }; } renderHk(); }
function renderHk() {
  const el = $('#f-hk'); if (!el) return;
  if (!isAnimeHall() || !isOwner()) { el.innerHTML = ''; return; }
  if (!HKS) hkStatus();
  if (!META_A.hikka) { el.innerHTML = `<div class="hkbar"><b>Hikka</b><span>Вкажи свій нік на hikka.io, щоб підтягнути список аніме</span><label class="vh" for="fhk-u">Нік на Hikka</label><input class="sel" id="fhk-u" placeholder="нік на Hikka" autocomplete="off"><button class="btn sm" type="button" data-fa="hkuser">Зберегти й синхронізувати</button></div>`; return; }
  const w = !HKS || HKS.loading ? '' : HKS.connected ? '<span class="hkok">запис на Hikka увімкнено</span>' : HKS.ready ? `<a class="btn sm gl" href="${esc(WORKER)}/hikka/connect">Підключити запис на Hikka</a>` : '<span>запис на Hikka вимкнено: потрібен клієнт Hikka в налаштуваннях Worker</span>';
  el.innerHTML = `<div class="hkbar"><b>Hikka · @${esc(META_A.hikka)}</b><span>${hkBusy ? 'синхронізую…' : META_A.synced ? 'синхронізовано ' + new Date(META_A.synced).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ще не синхронізовано'}</span>${w}<button class="btn sm" type="button" data-fa="hksync"${hkBusy ? ' disabled' : ''}>Синхронізувати</button><button class="btn sm gl" type="button" data-fa="hkedit">Змінити нік</button></div>`;
}
const HK2ST = { completed: 'done', watching: 'watch', on_hold: 'watch', dropped: 'drop', planned: 'plan' };
async function hikkaSync() {
  if (!META_A.hikka || hkBusy || !isOwner()) return;
  hkBusy = true; renderHk();
  let list;
  try { list = await api('/hlist?u=' + encodeURIComponent(META_A.hikka)); }
  catch (e) { hkBusy = false; renderHk(); toast('Hikka: ' + (e.message || 'помилка')); return; }
  let added = 0, upd = 0;
  hkQuiet = true;
  try {
    for (const w of list) {
      if (!w.slug) continue;
      const st = HK2ST[w.status] || 'plan', eps = w.eps || 0, epw = st === 'done' ? (eps || w.episodes) : w.episodes;
      const nViews = st === 'done' ? Math.max(1, (w.rewatches || 0) + 1) : 1;
      let f = ALL.find((x) => x.hk === w.slug);
      if (!f) {
        let hue = 0; for (const ch of w.t || w.slug) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
        const views = Array.from({ length: nViews }, () => ({ w: 'Інше', lang: 'Оригінал з субтитрами', d: st === 'done' ? (w.end || w.start || today()) : null }));
        f = norm({ id: null, kind: 'anime', hk: w.slug, t: w.t || w.slug, year: w.year, poster: w.poster, mt: w.mt, eps, epw, hs: w.hs, genres: w.genres || [], plot: w.plot, dir: null,
          st, s: w.score || 0, r: w.note || '', tags: [], hold: w.status === 'on_hold', wD: st === 'watch' ? w.start || today() : null, pD: st === 'plan' ? today() : null,
          dropD: st === 'drop' ? (w.end || today()) : null, pr: st === 'drop' && eps ? Math.max(5, Math.round(w.episodes / eps * 100)) : 40, hue, pinned: false, customCover: null, views, er: {} });
        await save(f); ALL.push(f); added++;
      } else {
        const snap = JSON.stringify(toDoc(f));
        f.st = st; f.hold = w.status === 'on_hold'; f.epw = epw; if (eps) f.eps = eps; if (w.hs) f.hs = w.hs; if (!f.poster && w.poster) f.poster = w.poster;
        if (w.score && Math.round(f.s || 0) !== w.score) f.s = w.score;
        if (st === 'drop' && !f.dropD) f.dropD = w.end || today();
        if (st === 'watch' && !f.wD) f.wD = w.start || today();
        if (st === 'done') { const have = f.views.filter((v) => v.d).length; for (let i = have; i < nViews; i++) { if (i === 0 && f.views[0] && !f.views[0].d) f.views[0].d = w.end || today(); else f.views.push({ w: f.w || 'Інше', lang: f.lang || 'Оригінал з субтитрами', d: w.end || today() }); } }
        norm(f);
        if (JSON.stringify(toDoc(f)) !== snap) { await save(f); upd++; }
      }
    }
  } catch (e) { console.error(e); toast('Hikka: синхронізацію перервано — ' + (e.message || 'помилка мережі')); }
  hkQuiet = false; hkBusy = false;
  META_A.synced = Date.now(); saveAnimeMeta().catch(() => {});
  syncHall(); renderAll(); stage.sync();
  toast(`Hikka: додано ${added}, оновлено ${upd}`);
}
function hikkaPush(f) {
  if (!HKS || !HKS.connected) return;
  clearTimeout(hkPend.get(f.hk));
  hkPend.set(f.hk, setTimeout(async () => {
    hkPend.delete(f.hk);
    const status = f.st === 'done' ? 'completed' : f.st === 'drop' ? 'dropped' : f.st === 'plan' ? 'planned' : f.hold ? 'on_hold' : 'watching';
    try { await api('/hikka/push', 'POST', { slug: f.hk, status, score: Math.round(f.s || 0), episodes: f.st === 'done' ? f.eps || f.epw : f.epw, rewatches: Math.max(0, f.n - 1) }); }
    catch (e) { if (/not-connected/.test(e.message)) { HKS = { ready: true, connected: false }; renderHk(); toast('Hikka: підключення втрачено, підключи запис ще раз'); } else toast('Hikka: не вдалося оновити — ' + e.message); }
  }, 1200));
}
const SLBL = { auto: 'авто', manual: 'вручну', maybe: 'можливо', removed: 'прибрано', dismissed: 'відхилено' };
function colSection(f) {
  const own = isOwner();
  const st = COLS.map((c) => { const a = auto(c, f); return { c, s: colState(f, c), why: a ? a.why : '' }; });
  const inn = [...st.filter((x) => x.s === 'auto' || x.s === 'manual'), ...AG.filter((c) => c.members.has(f.id)).map((c) => ({ c, s: 'auto', why: '' }))];
  if (!own && !inn.length) return '';
  const on = (x) => x.s === 'auto' || x.s === 'manual';
  if (own && colEdit) {
    return `<div><p class="sec">Колекції — натисни, щоб додати чи прибрати. Твоє рішення важливіше за автоматику</p><div class="cchips">${st.map((x) => `<button type="button" class="cchip${on(x) ? '' : ' off'}${x.s === 'removed' ? ' rm' : ''}" data-fa="coltog" data-c="${esc(x.c.id)}" aria-pressed="${on(x)}" title="${esc(x.why)}">${esc(x.c.name)}${SLBL[x.s] ? `<small>${SLBL[x.s]}</small>` : ''}</button>`).join('')}</div><div class="acts" style="margin-top:10px"><button class="btn sm" type="button" data-fa="colfix">Готово</button></div></div>`;
  }
  const maybe = own ? st.filter((x) => x.s === 'maybe') : [];
  return `<div><p class="sec">Колекції</p><div class="cchips">${inn.map((x) => `<button type="button" class="cchip" data-fcol="${esc(x.c.id)}" title="${esc(x.why)}">${esc(x.c.name)}<small>${SLBL[x.s]}</small></button>`).join('')}${!inn.length ? '<span style="color:var(--mute);font-size:14px">Поки ні в одній</span>' : ''}${own ? '<button type="button" class="cchip off" data-fa="colfix">Змінити</button>' : ''}</div>
${inn.filter((x) => x.why && x.s === 'auto' && !x.c.isAuto).map((x) => `<p class="delta" style="margin-top:6px"><b>${esc(x.c.name)}</b> — ${esc(x.why)}</p>`).join('')}
${maybe.map((x) => `<div class="inr" style="margin-top:8px"><div><b>Можливо, «${esc(x.c.name)}»?</b><small>${esc(x.why)}</small></div><button class="btn sm" type="button" data-fa="inyes" data-id="${f.id}" data-c="${esc(x.c.id)}">Так</button><button class="btn sm gl" type="button" data-fa="inno" data-id="${f.id}" data-c="${esc(x.c.id)}">Ні</button></div>`).join('')}</div>`;
}
/* manual decisions (saved on the film) */
async function decide(f, c, yes) {
  const prev = JSON.stringify(f.cols || null);
  const m = (f.cols = { add: ((f.cols || {}).add || []).filter((y) => y !== c.id), rm: ((f.cols || {}).rm || []).filter((y) => y !== c.id) });
  const a = auto(c, f);
  if (yes && !(a && a.s === 'yes')) m.add.push(c.id);
  if (!yes && a) m.rm.push(c.id);
  try { await save(f); } catch (e) { f.cols = JSON.parse(prev); toast('Не вдалося зберегти: ' + e.message); }
  renderCols(); renderList();
}
function renderInbox() {
  const list = pending(), sg = sugs();
  const byId = new Map(films.map((f) => [f.id, f]));
  $('#f-sugl').innerHTML = sg.map((x, i) => { const fs = x.films.map((id) => byId.get(id)).filter(Boolean); return `<div class="sug"><div class="sugh"><div><b>${esc(x.name)}</b><small>${esc(x.why)}</small></div><button class="btn sm" type="button" data-fa="sugyes" data-i="${i}">Створити</button><button class="btn sm gl" type="button" data-fa="sugno" data-i="${i}">Ні</button></div><div class="sugp">${fs.slice(0, 8).map((f) => `<img src="${esc(cover(f))}" alt="${esc(f.t)}" title="${esc(f.t)}">`).join('')}${fs.length > 8 ? `<span>+${fs.length - 8}</span>` : ''}</div></div>`; }).join('');
  $('#f-sugw').hidden = !sg.length && !$('#f-sugst').textContent;
  $('#f-inl').innerHTML = list.length ? list.map(({ f, c, why }) => `<div class="inr"><img src="${esc(cover(f))}" alt=""><div><b>${esc(f.t)}${f.year ? ` <span style="color:var(--mute);font-weight:500">${f.year}</span>` : ''}</b><small>→ ${esc(c.name)} · ${esc(why)}</small></div><button class="btn sm" type="button" data-fa="inyes" data-id="${f.id}" data-c="${esc(c.id)}">Так</button><button class="btn sm gl" type="button" data-fa="inno" data-id="${f.id}" data-c="${esc(c.id)}">Ні</button></div>`).join('') : (sg.length ? '' : '<p class="empty" style="padding:24px 0">Усе перевірено.</p>');
}

/* collection editor */
let colEditing = null, colArmed = false, rulesDraft = [];
const CF = $('#f-colf');
$('#fc-kind').innerHTML = [['any', 'Фільми й серіали'], ['film', 'Лише фільми'], ['series', 'Лише серіали']].map(([v, l]) => `<label><input type="radio" name="kind" value="${v}"><span>${l}</span></label>`).join('');
const splitKw = (v) => v.split(/[,;\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 80);
const ruleValid = (r) => RF[r.f] && String(r.v ?? '').trim() !== '';
function renderRules() {
  $('#fc-rules').innerHTML = rulesDraft.map((r, i) => {
    const t = RF[r.f][1];
    const val = ENUMV[t] ? `<select class="sel" data-ri="${i}" data-rk="v" aria-label="Значення">${ENUMV[t].map(([v, l]) => `<option value="${v}"${r.v === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input class="sel" data-ri="${i}" data-rk="v" value="${esc(r.v ?? '')}" ${t === 'num' ? 'inputmode="decimal" placeholder="число"' : 'placeholder="текст"'} aria-label="Значення">`;
    return `<div class="rrow"><select class="sel" data-ri="${i}" data-rk="f" aria-label="Поле">${Object.entries(RF).map(([k, [l]]) => `<option value="${k}"${r.f === k ? ' selected' : ''}>${l}</option>`).join('')}</select><select class="sel" data-ri="${i}" data-rk="op" aria-label="Умова">${OPS[t].map(([v, l]) => `<option value="${esc(v)}"${r.op === v ? ' selected' : ''}>${l}</option>`).join('')}</select>${val}<button class="btn sm gl" type="button" data-fa="ruledel" data-ri="${i}" aria-label="Прибрати умову">✕</button></div>`;
  }).join('');
  $('#fc-any').hidden = rulesDraft.length < 2;
}
function draftCol() {
  return compile({ id: colEditing ? colEditing.id : 'c' + Date.now().toString(36), name: CF.n.value.trim(), hue: +CF.hue.value, ai: CF.ai.checked, desc: CF.desc.value.trim().slice(0, 300),
    kw: splitKw(CF.kw.value), ex: splitKw(CF.ex.value), plot: CF.plot.checked, kind: CF.kind.value, rules: rulesDraft.filter(ruleValid).map((r) => ({ ...r })), any: CF.any.value === 'any' });
}
function preview() {
  const c = draftCol();
  $('#fc-sw').style.background = `hsl(${c.hue} 60% 45%)`;
  $('#fc-descw').hidden = !c.ai;
  const rows = films.map((f) => ({ f, s: colState(f, c), a: auto(c, f) })).filter((x) => x.s);
  const inn = rows.filter((x) => x.s === 'auto' || x.s === 'manual');
  const fresh = c.ai && (!colEditing || colEditing.name !== c.name || (colEditing.desc || '') !== c.desc || !aiOn(colEditing));
  $('#fc-cnt').textContent = (inn.length ? inUi(inn.length) : 'поки нічого') + (fresh ? ' · Claude перерозбере фільми після збереження' : '');
  const lbl = (x) => (x.s === 'manual' ? 'додано вручну' : x.s === 'removed' ? 'прибрано вручну' : x.s === 'dismissed' ? 'відхилено' : (x.s === 'maybe' ? 'можливо · ' : '') + x.a.why);
  $('#fc-prev').innerHTML = rows.map((x) => `<div class="${x.s === 'removed' || x.s === 'dismissed' ? 'rm' : ''}"><span>${esc(x.f.t)}</span><small>${esc(lbl(x))}</small></div>`).join('') || '<p class="delta">Увімкни Claude, додай ключові слова чи умови — або додавай фільми вручну з їхніх карток.</p>';
}
function openCol(c) {
  colEditing = c || null; colArmed = false; CF.reset();
  $('#fc-h').textContent = c ? 'Налаштувати колекцію' : 'Нова колекція';
  CF.n.value = c ? c.name : ''; CF.ai.checked = c ? aiOn(c) : true; CF.desc.value = c ? c.desc || '' : '';
  CF.kw.value = c ? (c.kw || []).join(', ') : ''; CF.ex.value = c ? (c.ex || []).join(', ') : '';
  CF.plot.checked = !!(c && c.plot); CF.kind.value = (c && c.kind) || 'any'; CF.hue.value = c ? c.hue : Math.floor(Math.random() * 360);
  CF.any.value = c && c.any ? 'any' : 'all';
  rulesDraft = c && c.rules ? c.rules.map((r) => ({ ...r })) : []; renderRules();
  $('#fc-del').hidden = !c; $('#fc-del').textContent = 'Видалити колекцію'; $('#fc-del').classList.remove('danger'); $('#fc-err').textContent = '';
  preview(); $('#f-cold').showModal(); CF.n.focus();
}
function ruleInput(e) {
  const el = e.target.closest('[data-rk]'); if (!el) return false;
  const r = rulesDraft[+el.dataset.ri]; r[el.dataset.rk] = el.value;
  if (el.dataset.rk === 'f') { const t = RF[r.f][1]; r.op = OPS[t][0][0]; r.v = ENUMV[t] ? ENUMV[t][0][0] : ''; renderRules(); }
  return true;
}
CF.addEventListener('input', (e) => { if (!(e.target.tagName === 'SELECT' && e.target.dataset.rk)) ruleInput(e); preview(); });
CF.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT' && e.target.dataset.rk) ruleInput(e); preview(); });
CF.addEventListener('submit', async (e) => {
  e.preventDefault(); if (!isOwner()) return;
  const c = draftCol(); if (!c.name) { $('#fc-err').textContent = 'Вкажи назву.'; CF.n.focus(); return; }
  const prev = COLS.slice();
  if (colEditing) COLS[COLS.indexOf(colEditing)] = c; else COLS.push(c);
  try { await saveCols(); } catch (err) { COLS = prev; $('#fc-err').textContent = 'Не вдалося зберегти: ' + err.message; return; }
  $('#f-cold').close(); ui.col = c.id; renderAll(); toast(colEditing ? 'Колекцію оновлено' : `Колекцію «${c.name}» створено`);
  if (c.ai) runClassify();
});

/* ---------- generative posters (fallback) ---------- */
function rng(seed) { let s = seed * 9301 + 49297; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); }
function fitTitle(x, text, maxW, maxLines, start) {
  for (let size = start; size >= 40; size -= 4) {
    x.font = `800 ${size}px Manrope, sans-serif`;
    const words = text.split(' '); const lines = []; let line = '';
    for (const w of words) { const tr = line ? line + ' ' + w : w; if (x.measureText(tr).width > maxW && line) { lines.push(line); line = w; } else line = tr; }
    lines.push(line);
    if (lines.length <= maxLines && lines.every((l) => x.measureText(l).width <= maxW)) return { size, lines };
  }
  x.font = '800 40px Manrope, sans-serif'; return { size: 40, lines: [text] };
}
function genPoster(f) {
  const W = 900, H = 1350; const k = document.createElement('canvas'); k.width = W; k.height = H; const x = k.getContext('2d');
  const r = rng((f.id || 7) * 13 + f.t.length); const h = f.hue; const hs = (dh, s, l, a = 1) => `hsla(${(h + dh + 360) % 360},${s}%,${l}%,${a})`;
  x.fillStyle = hs(0, 45, 12); x.fillRect(0, 0, W, H);
  x.filter = 'blur(80px)';
  for (const [dh, s, l, cx, cy, rad] of [[0, 70, 45, .25, .18, .7], [40, 75, 52, .85, .38, .6], [-50, 60, 30, .3, .85, .7]]) {
    const gx = x.createRadialGradient(cx * W, cy * H, 0, cx * W, cy * H, rad * W); gx.addColorStop(0, hs(dh, s, l, .95)); gx.addColorStop(1, hs(dh, s, l, 0)); x.fillStyle = gx; x.fillRect(0, 0, W, H);
  }
  x.filter = 'none';
  for (let i = 0; i < 7; i++) { x.fillStyle = hs(r() * 60 - 30, 60, 70, .05 + r() * .06); x.fillRect(0, H * (.1 + r() * .7), W, 2 + r() * 40); }
  const sh = x.createLinearGradient(0, H * .45, 0, H); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.85)'); x.fillStyle = sh; x.fillRect(0, H * .45, W, H * .55);
  x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '700 30px Manrope, sans-serif'; x.fillText(`${f.year || ''}${f.year ? ' · ' : ''}${kindL(f)}`.toUpperCase(), 60, 92);
  x.fillStyle = 'rgba(255,255,255,.5)'; x.fillRect(60, 112, 46, 3);
  const { size, lines } = fitTitle(x, f.t, W - 120, 3, 112);
  x.fillStyle = '#FFFFFF'; x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 24;
  const base = f.dir ? H - 120 : H - 70;
  lines.forEach((l, i) => x.fillText(l, 58, base - (lines.length - 1 - i) * size * 1.02));
  x.shadowBlur = 0;
  if (f.dir) { x.fillStyle = 'rgba(255,255,255,.7)'; x.font = '600 30px Manrope, sans-serif'; x.fillText(f.dir.split(', ')[0], 60, H - 62); }
  return k;
}
const cover = (f) => f.customCover || f.poster || f._img || (f._img = genPoster(f).toDataURL('image/jpeg', .9));

/* ---------- small pieces ---------- */
const medal = (lv, sz = 22) => { const L = LV[lv]; if (!L) return ''; return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 1h4l2 6H9z" fill="#6B7280"/><path d="M17 1h-4l-2 6h4z" fill="#9CA3AF"/><circle cx="12" cy="15" r="8" fill="url(#${L.m})"/><circle cx="12" cy="15" r="5.4" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1.2"/><path d="M12 11.6l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z" fill="rgba(0,0,0,.28)"/></svg>`; };
const ring = (s, cls = '') => `<span class="ring ${cls}" style="--v:${s * 10}"><b>${s.toFixed(1)}</b></span>`;
const ICON = {
  pin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z"/></svg>',
  re: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/></svg>',
};
const pantheon = () => { const done = films.filter((f) => f.st === 'done'); const pin = done.filter((f) => f.pinned).sort((a, b) => b.s - a.s); const rest = done.filter((f) => !f.pinned).sort((a, b) => b.s - a.s || b.d.localeCompare(a.d)); return [...pin, ...rest].slice(0, 3); };
const watchAt = (f) => { if (f.kind === 'anime') return { k: f.epw, cur: f.eps ? Math.min(f.eps, f.epw + 1) : f.epw + 1, p: f.eps ? Math.round(f.epw / f.eps * 100) : 0 }; const v = f.views[f.views.length - 1], k = v && v.ss ? v.ss.filter(Boolean).length : 0; return { k, cur: Math.min(f.seasons, k + 1), p: Math.round(k / f.seasons * 100) }; };
const meta = (f) => [kindL(f), f.year, f.st === 'done' ? pl(Math.max(1, f.n)) : f.st === 'watch' ? progT(f).toLowerCase() : f.st === 'plan' ? 'заплановано' : null].filter(Boolean).join(' · ');
function progT(f) { const w = watchAt(f); return f.kind === 'anime' ? `Серія ${w.cur} з ${f.eps || '?'}` : `Сезон ${w.cur} з ${f.seasons}`; }
const scoreT = (f) => (!f.s ? '—' : f.s.toFixed(1));
const size = (f) => (f.kind === 'series' ? sl(f.seasons) : f.kind === 'anime' ? (f.eps ? f.eps + ' еп.' : '') : f.dur ? hm(f.dur) : '');

/* ---------- render ---------- */
function renderHero() {
  if (hall() === 'games') return;
  const top = pantheon();
  if (!top.length) {
    $('#f-stage').hidden = true; $('#f-amb').style.backgroundImage = '';
    $('#f-info').innerHTML = `<div class="kick"><b>Пантеон</b></div><h1>${isOwner() ? (isAnimeHall() ? 'Аніме-зал чекає на перше аніме' : 'Кінозал чекає на перший фільм') : 'Тут поки порожньо'}</h1><p class="lede">${isOwner() ? 'Додай фільм чи серіал, який переглянув, і три найкращі стануть сюди.' : 'Власник ще не додав жодного фільму.'}</p>${isOwner() ? '<div class="row"><button class="btn" type="button" data-fa="add">Додати перший фільм</button></div>' : ''}`;
    return;
  }
  $('#f-stage').hidden = false;
  ui.sel = Math.min(ui.sel, top.length - 1); const f = top[ui.sel];
  document.documentElement.style.setProperty('--h', f.hue);
  $('#f-amb').style.backgroundImage = `url("${cover(f)}")`;
  $('#f-info').innerHTML = `<div class="kick"><b>Пантеон · ${ROM[ui.sel]}</b>${f.pinned ? 'закріплено вручну' : 'за оцінкою'}</div>
<h1>${esc(f.t)}</h1>
<div class="row">${ring(f.s)}<div class="row"><span class="pill">${ICON.re}${pl(Math.max(1, f.n))}</span><span class="pill">${kindL(f)}${f.year ? ' · ' + f.year : ''}</span>${f.dir ? `<span class="pill">${f.kind === 'series' ? 'автор' : f.kind === 'anime' ? 'студія' : 'реж.'} ${esc(f.dir)}</span>` : ''}${size(f) ? `<span class="pill">${size(f)}</span>` : ''}${imdbN(f) ? `<span class="pill">IMDb ${rt(f).imdb}</span>` : ''}</div></div>
${f.r ? `<p class="lede">${esc(f.r)}</p>` : ''}
<div class="row"><button class="btn" type="button" data-fopen="${f.id}">Відкрити картку</button>${isOwner() ? `<button class="btn gl" type="button" data-fa="add">${isAnimeHall() ? 'Додати аніме' : 'Додати фільм'}</button>` : ''}</div>`;
  $('#f-dots').innerHTML = top.map((_, i) => `<i class="${i === ui.sel ? 'on' : ''}"></i>`).join('');
  stage.focus(ui.sel);
}
const seg = (id, items, key) => { $(id).innerHTML = items.map(([k, l]) => `<button type="button" data-fset="${key}:${k}" aria-pressed="${ui[key] === k}">${l}</button>`).join(''); };
function renderBar() {
  const c = (s) => films.filter((f) => f.st === s).length;
  seg('#f-segS', [...(c('plan') || ui.st === 'plan' ? [['plan', `Заплановано <span style="opacity:.6">${c('plan')}</span>`]] : []), ...(c('watch') || ui.st === 'watch' ? [['watch', `Переглядаю <span style="opacity:.6">${c('watch')}</span>`]] : []), ['done', `Переглянуті <span style="opacity:.6">${c('done')}</span>`], ['drop', `Закинуті <span style="opacity:.6">${c('drop')}</span>`]], 'st');
  seg('#f-segK', [['all', 'Усе'], ['film', 'Фільми'], ['series', 'Серіали']], 'kind'); $('#f-segK').hidden = isAnimeHall(); renderHk();
  seg('#f-segV', [['grid', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg><span class="vh">Сітка</span>'], ['list', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span class="vh">Список</span>']], 'view');
  $('#f-n').hidden = ui.st !== 'done';
  const ws = WH.filter((w) => films.some((f) => f.w === w));
  if (ui.w !== 'all' && !ws.includes(ui.w)) ui.w = 'all';
  $('#f-w').innerHTML = '<option value="all">Усі сервіси</option>' + ws.map((w) => `<option${w === ui.w ? ' selected' : ''}>${esc(w)}</option>`).join('');
  const tags = [...new Set(films.flatMap((f) => f.tags))].sort((a, b) => a.localeCompare(b, 'uk'));
  if (ui.tag !== 'all' && !tags.includes(ui.tag)) ui.tag = 'all';
  $('#f-tag').hidden = !tags.length;
  $('#f-tag').innerHTML = '<option value="all">Усі теги</option>' + tags.map((t) => `<option${t === ui.tag ? ' selected' : ''}>${esc(t)}</option>`).join('');
}
function filtered() {
  const q = ui.q.trim().toLowerCase();
  const colSel = ui.col === 'all' ? null : colById(ui.col);
  const nOk = (f) => ui.n === 'all' || (ui.n === '4' ? f.n >= 4 : f.n === +ui.n);
  const list = films.filter((f) => f.st === ui.st && (ui.kind === 'all' || f.kind === ui.kind) && (ui.st !== 'done' || nOk(f)) && (ui.w === 'all' || f.w === ui.w) && (ui.tag === 'all' || f.tags.includes(ui.tag)) && (!colSel || inCol(f, colSel)) && (!q || f.t.toLowerCase().includes(q) || (f.dir || '').toLowerCase().includes(q)));
  const by = { score: (a, b) => b.s - a.s, date: (a, b) => b.d.localeCompare(a.d), views: (a, b) => b.n - a.n || b.s - a.s, imdb: (a, b) => imdbN(b) - imdbN(a) || b.s - a.s, year: (a, b) => (b.year || 0) - (a.year || 0), name: (a, b) => a.t.localeCompare(b.t, 'uk') };
  return list.sort(by[ui.sort]);
}
function renderList() {
  const list = filtered(); const top = pantheon();
  if (!list.length) { $('#f-out').innerHTML = `<p class="empty">${films.length ? 'Нічого не знайдено. Спробуй змінити фільтри або пошук.' : 'Колекція поки порожня.'}</p>`; return; }
  if (ui.view === 'grid') {
    $('#f-out').innerHTML = `<div class="grid">${list.map((f) => `<button type="button" class="card${f.st === 'drop' ? ' drop' : ''}" data-fopen="${f.id}" aria-label="${esc(f.t)}${f.st === 'watch' ? ', переглядаю' : ''}, оцінка ${f.s.toFixed(1)}">
<span class="cv"><img src="${esc(cover(f))}" alt="" loading="lazy">${f.st === 'drop' ? `<span class="badge">Кинув на ${f.pr}%</span>` : f.st === 'watch' ? `<span class="badge wt">${f.hold ? 'На паузі' : 'Переглядаю'} · ${f.kind === 'anime' ? 'E' : 'S'}${watchAt(f).cur}</span>` : f.st === 'plan' ? '<span class="badge">Заплановано</span>' : ''}${top.includes(f) ? `<span class="pin" title="У пантеоні">${ICON.pin}</span>` : ''}</span>
<span class="cm"><b>${esc(f.t)}</b><span class="s">${scoreT(f)}</span><small>${esc(meta(f))}</small></span>
${f.st === 'drop' ? `<span class="prog" aria-hidden="true"><i style="width:${f.pr}%"></i></span>` : f.st === 'watch' ? `<span class="prog wt" aria-hidden="true"><i style="width:${watchAt(f).p}%"></i></span>` : ''}</button>`).join('')}</div>`;
  } else {
    $('#f-out').innerHTML = `<div class="list">${list.map((f) => `<button type="button" class="li" data-fopen="${f.id}"><img src="${esc(cover(f))}" alt="">
<span><span class="t">${esc(f.t)}</span><small>${esc([kindL(f), f.year, f.dir].filter(Boolean).join(' · '))}</small></span>
<span class="hide">${imdbN(f) ? `IMDb ${rt(f).imdb}` : esc(f.w)}<small>${imdbN(f) ? esc(f.w) : esc(f.lang)}</small></span>
<span class="hide">${f.st === 'plan' ? `Заплановано<small>${fmtD(f.d)}</small>` : f.st === 'watch' ? `${progT(f)}<small>переглядаю</small>` : f.st === 'done' ? `${pl(Math.max(1, f.n))}<small>останній ${fmtD(f.d)}</small>` : `Кинув на ${f.pr}%<small>${fmtD(f.d)}</small>`}</span>
<span class="s">${scoreT(f)}</span></button>`).join('')}</div>`;
  }
}
function renderAll() { renderCols(); renderBar(); renderList(); renderHero(); }

/* ---------- detail sheet ---------- */
let cur = null, vEdit = null, armed = null, finEdit = false;
function watchBlock(f) {
  const own = isOwner(), w = watchAt(f), vi = f.views.length - 1, a = epAvg(f);
  const fin = own && finEdit ? `<div class="epe" style="padding:12px 0 0"><span style="flex-basis:100%;color:var(--mute);font-size:14px">Фінальна оцінка${a != null ? ` (за серіями ${a.toFixed(1)})` : ''}</span><input type="range" min="1" max="10" step="0.1" id="fe-fr" value="${a != null ? a : 8}" aria-label="Фінальна оцінка"><input class="sel" type="number" min="1" max="10" step="0.1" id="fe-frn" value="${(a != null ? a : 8).toFixed(1)}" aria-label="Оцінка числом"><button class="btn sm" type="button" data-fa="finok">Завершити</button><button class="btn sm gl" type="button" data-fa="finish">Скасувати</button></div>` : '';
  return `<div class="lvl" style="display:block"><b>${f.hold ? 'На паузі' : 'Переглядаю'}</b><span>${progT(f)}${f.wD ? ' · почав ' + fmtD(f.wD) : ''}${a != null ? ' · за серіями ' + a.toFixed(1) : ''}</span><div class="prog wt" style="margin-top:10px"><i style="width:${w.p}%"></i></div>
${own && !finEdit ? `<div class="row" style="gap:8px;margin-top:12px">${f.kind === 'anime' ? '<button class="btn sm" type="button" data-fa="epplus">+1 серія</button><button class="btn sm gl" type="button" data-fa="finish">Завершити</button>' : '<button class="btn sm" type="button" data-fa="finish">Завершити серіал</button>'}<button class="btn sm gl" type="button" data-fa="quit">Закинути</button></div>` : ''}${fin}</div>
${epSection(f)}
${f.kind === 'series' ? `<div><p class="sec">Сезони: познач, коли додивився сезон</p>${viewBlock(f, f.views[vi], vi)}</div>` : ''}`;
}
function planBlock(f) {
  return `<div class="lvl" style="display:block"><b>Заплановано</b><span>У списку з ${fmtD(f.d)}</span>${isOwner() ? `<div class="row" style="gap:8px;margin-top:12px"><button class="btn sm" type="button" data-fa="startw">${f.kind === 'film' ? 'Переглянуто' : 'Почати дивитись'}</button></div>` : ''}</div>
${epSection(f)}`;
}
/* ---------- серії: оцінки за кожну (f.er = {'s-e': 8.2}) ---------- */
const EPS = {}; let epS = null, epEdit = null;
const r1 = (x) => Math.round(x * 10) / 10;
const avgOf = (a) => (a.length ? r1(a.reduce((x, y) => x + y, 0) / a.length) : null);
const heatC = (v) => (v == null ? 'rgba(255,255,255,.06)' : `hsl(${Math.round(Math.max(0, Math.min(1, (v - 4) / 6)) * 130)} 62% ${v >= 9.5 ? 52 : 44}%)`);
const epAvg = (f) => avgOf(Object.values(f.er).filter((x) => typeof x === 'number'));
const epKey = (f) => (f.kind === 'anime' ? f.hk : f.kind === 'series' ? f.imdb : null) || null;
function loadEps(f) {
  const k = epKey(f); if (!k || EPS[k] !== undefined) return;
  EPS[k] = null;
  api(f.kind === 'anime' ? '/heps?slug=' + encodeURIComponent(k) : '/meps?v=2&id=' + encodeURIComponent(k)).then((d) => { EPS[k] = d && Array.isArray(d.seasons) ? d : { seasons: [] }; }).catch(() => { EPS[k] = { seasons: [] }; })
    .then(() => { if (cur && epKey(cur) === k && $('#f-sheet').open) openSheet(cur.id); });
}
let epMore = false;
const yrs = (eps) => { const ys = eps.map((e) => (e.d || '').slice(0, 4)).filter(Boolean).sort(); return !ys.length ? '' : ys[0] === ys[ys.length - 1] ? ys[0] : ys[0] + '–' + ys[ys.length - 1]; };
function epSection(f) {
  if (f.kind === 'film' || !epKey(f)) return '';
  const d = EPS[epKey(f)];
  if (!d) return '<div><p class="sec">Сезони й серії</p><p class="delta">Завантажую список серій…</p></div>';
  if (!d.seasons.length) return '';
  const own = isOwner(), now = today(), ss = d.seasons;
  const mine = (s, e) => (typeof f.er[s + '-' + e] === 'number' ? f.er[s + '-' + e] : null);
  if (!ss.some((x) => x.n === epS)) { const rated = ss.filter((x) => x.eps.some((e) => mine(x.n, e.e) != null)); epS = (rated.length ? rated[rated.length - 1] : ss[0]).n; }
  const all = ss.flatMap((x) => x.eps.map((e) => ({ s: x.n, ...e, v: mine(x.n, e.e) })));
  const rated = all.filter((e) => e.v != null), out = all.filter((e) => !e.d || e.d <= now);
  const best = rated.slice().sort((a, b) => b.v - a.v)[0];
  const sAvg = (x) => avgOf(x.eps.map((e) => mine(x.n, e.e)).filter((v) => v != null));
  const chipV = (v) => `<span class="es${v == null ? ' no' : ''}" style="${v != null ? 'background:' + heatC(v) : ''}">${v != null ? v.toFixed(1) : '—'}</span>`;
  const tabs = ss.map((x) => { const a = sAvg(x); return `<button type="button" class="stab${x.n === epS ? ' on' : ''}" data-fa="epsea" data-s="${x.n}" aria-pressed="${x.n === epS}">${x.p ? `<img src="${esc(x.p)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<span><b>S${x.n}</b><small>${a != null ? a.toFixed(1) : '—'}</small></span></button>`; }).join('');
  const sea = ss.find((x) => x.n === epS), sv = sAvg(sea), sr = sea.eps.filter((e) => mine(epS, e.e) != null).length;
  const bars = sea.eps.map((e) => { const v = mine(epS, e.e); return `<span title="E${e.e}${e.t ? ' · ' + esc(e.t) : ''}${v != null ? ' · ' + v.toFixed(1) : ''}"><i style="height:${v != null ? Math.max(8, Math.round((v - 4) / 6 * 100)) : 6}%;background:${v != null ? heatC(v) : 'rgba(255,255,255,.1)'}"></i><small>${sea.eps.length <= 20 || e.e === 1 || e.e % 5 === 0 ? e.e : '&nbsp;'}</small></span>`; }).join('');
  const LIM = 10, list = epMore || sea.eps.length <= LIM + 2 ? sea.eps : sea.eps.slice(0, LIM);
  let edH = '', edAt = -1;
  const stills = sea.eps.some((e) => e.i);
  const cards = list.map((e, idx) => {
    const k = epS + '-' + e.e, v = mine(epS, e.e), fut = e.d && e.d > now;
    const meta = [fut ? 'вийде ' + fmtD(e.d) : fmtD(e.d), e.imdb ? 'IMDb ' + e.imdb.toFixed(1) : ''].filter(Boolean).join(' · ');
    const inner = !stills ? `<span class="en">${e.e}</span><span class="et"><b>${esc(e.t || 'Серія ' + e.e)}</b><small>${esc(meta)}</small></span>${chipV(v)}` : `<span class="est${v == null ? ' dim' : ''}">${e.i ? `<img src="${esc(e.i)}" alt="" loading="lazy">` : ''}<span class="en">E${e.e}</span><span class="ec">${chipV(v)}</span></span><span class="eti"><b>${esc(e.t || 'Серія ' + e.e)}</b><small>${esc(meta)}</small></span>`;
    const ed = epEdit === k ? `<div class="epe epx"><span>S${epS}E${e.e} · ${esc(e.t || '')}</span><input type="range" min="1" max="10" step="0.1" id="fe-er" value="${v != null ? v : (mine(epS, e.e - 1) ?? (f.s || 8))}" aria-label="Оцінка серії"><input class="sel" type="number" min="1" max="10" step="0.1" id="fe-ern" value="${(v != null ? v : (mine(epS, e.e - 1) ?? (f.s || 8))).toFixed(1)}" aria-label="Оцінка числом"><button class="btn sm" type="button" data-fa="epsave" data-k="${k}">Зберегти</button>${v != null ? `<button class="btn sm gl" type="button" data-fa="epdel" data-k="${k}">Прибрати</button>` : ''}</div>` : '';
    if (ed) { edH = ed; edAt = stills ? Math.min(idx | 1, list.length - 1) : idx; }
    const cls = stills ? 'ecard' : 'ep';
    return own && !fut ? `<button type="button" class="${cls}${epEdit === k ? ' on' : ''}" data-fa="epedit" data-k="${k}" aria-expanded="${epEdit === k}">${inner}</button>` : `<div class="${cls}${fut ? ' fut' : ''}">${inner}</div>`;
  }).map((h, i) => (i === edAt ? h + edH : h)).join('');
  const sum = rated.length ? `Оцінено ${rated.length} з ${out.length} серій${best ? ` · найкраща S${best.s}E${best.e}${best.t ? ' «' + esc(best.t) + '»' : ''} — ${best.v.toFixed(1)}` : ''}` : (own ? 'Натисни на серію, щоб поставити оцінку, наприклад 8.2' : 'Оцінок за серії ще немає');
  return `${ss.length > 1 ? `<div><p class="sec">Сезони</p><div class="stabs">${tabs}</div></div>` : ''}
<div class="sblk">${sea.p ? `<img src="${esc(sea.p)}" alt="Постер ${epS} сезону">` : `<img src="${esc(cover(f))}" alt="">`}<div><div class="sbh"><b>${f.kind === 'anime' ? 'Епізоди' : 'Сезон ' + epS}</b><b>${sv != null ? sv.toFixed(1) : '—'}</b></div><small>${[yrs(sea.eps), sea.eps.length + ' ' + (sea.eps.length % 10 === 1 && sea.eps.length % 100 !== 11 ? 'серія' : [2, 3, 4].includes(sea.eps.length % 10) && ![12, 13, 14].includes(sea.eps.length % 100) ? 'серії' : 'серій'), 'оцінено ' + sr].filter(Boolean).join(' · ')}</small><div class="sbars">${bars}</div></div></div>
<p class="delta" style="margin-top:-8px">${sum}</p>
<div class="${stills ? 'egrid' : 'eps'}">${cards}</div>
${list.length < sea.eps.length ? `<button class="btn sm gl" type="button" data-fa="epmore" style="align-self:center">Ще ${sea.eps.length - list.length} ${sea.eps.length - list.length < 5 ? 'серії' : 'серій'}</button>` : ''}`;
}
function ladder(f) {
  const own = isOwner();
  const done = f.views.filter((v) => complete(f, v)).map((v) => vDate(f, v)).sort();
  const open = f.kind === 'series' ? f.views.find((v) => !complete(f, v)) : null;
  return `<ol class="steps">${STEPS.map((k, i) => {
    const d = i < 2 ? done[i] : done[done.length - 1] && done.length >= 3 ? done[2] : null;
    let ctl;
    if (d) ctl = `<small>${fmtD(d)}</small>`;
    else if (i === done.length && open) ctl = `<small>${open.ss.filter(Boolean).length} з ${f.seasons} сезонів</small>`;
    else if (i === done.length && own) ctl = '<button type="button" class="sd" data-fa="view">Додати перегляд</button>';
    else ctl = '<small>—</small>';
    return `<li class="step ${d ? 'done' : 'todo'}"><span class="dot">${d ? medal(k, 32) : '<i></i>'}</span><span class="sl">${STEPN[i]}</span>${ctl}</li>`;
  }).join('')}</ol>`;
}
function editor(f, v) {
  const k = vEdit.k, cur0 = k < 0 ? v.d : v.ss[k];
  const label = k < 0 ? 'Дата перегляду' : `Сезон ${k + 1} — коли додивився`;
  return `<div class="mse"><label for="fv-d">${label}</label><input class="sel" type="date" id="fv-d" value="${cur0 || today()}"><div class="acts"><button class="btn sm" type="button" data-fa="vsave">${cur0 ? 'Зберегти дату' : 'Позначити'}</button>${k >= 0 && cur0 ? '<button class="btn sm gl" type="button" data-fa="vclear">Прибрати позначку</button>' : ''}<button class="btn sm gl" type="button" data-fa="vcancel">Скасувати</button></div></div>`;
}
function viewBlock(f, v, vi) {
  const own = isOwner(), n = f.views.length;
  const del = own && n > 1 ? `<button type="button" class="del${armed === 'v:' + vi ? ' danger' : ''}" data-fa="vdel" data-v="${vi}">${armed === 'v:' + vi ? 'Точно видалити?' : 'Видалити'}</button>` : '';
  const ed = vEdit && vEdit.v === vi ? editor(f, v) : '';
  if (f.kind !== 'series') {
    const date = own ? `<button type="button" class="sd" data-fa="vdate" data-v="${vi}" data-k="-1">${v.d ? fmtD(v.d) : 'Вказати дату'}</button>` : `<small>${fmtD(v.d) || '—'}</small>`;
    return `<div class="runb vrow"><div class="runh"><span><b>Перегляд ${vi + 1} · ${esc(v.w)}</b><small style="display:block">${esc(v.lang)}</small></span><span class="row" style="gap:8px">${del}${date}</span></div>${ed}</div>`;
  }
  const k = v.ss.filter(Boolean).length;
  const note = k === f.seasons ? `завершено ${fmtD(vDate(f, v))}` : `триває · ${k} з ${f.seasons}`;
  const chips = v.ss.map((d, i) => own
    ? `<button type="button" class="sc${d ? ' on' : ''}" data-fa="vdate" data-v="${vi}" data-k="${i}" aria-label="Сезон ${i + 1}: ${d ? fmtD(d) : 'позначити'}"><b>S${i + 1}</b><span>${d ? fmtS(d) : 'Позначити'}</span></button>`
    : `<span class="sc${d ? ' on' : ''}"><b>S${i + 1}</b><span>${d ? fmtS(d) : '—'}</span></span>`).join('');
  return `<div class="runb"><div class="runh"><span><b>Перегляд ${vi + 1} · ${esc(v.w)}</b><small style="display:block">${esc(v.lang)} · ${note}</small></span>${del}</div><div class="ssg">${chips}</div>${ed}</div>`;
}
function openSheet(id) {
  const f = films.find((x) => x.id === id); if (!f) return; if (cur !== f) { vEdit = null; armed = null; colEdit = false; epS = null; epEdit = null; finEdit = false; epMore = false; } cur = f; if (f.kind !== 'film') loadEps(f);
  const own = isOwner(), top = pantheon(), rank = top.indexOf(f), lv = LV[f.lv];
  const views = f.views.map((v, vi) => [v, vi]).reverse();
  const facts = f.kind === 'film'
    ? [['Тривалість', f.dur ? hm(f.dur) : '—'], ['Разом у кріслі', f.min ? hm(f.min) : '—']]
    : f.kind === 'anime' ? [['Епізоди', f.eps ? `${f.epw && f.st !== 'done' ? f.epw + ' з ' : ''}${f.eps}` : '—'], ['Серія', f.dur ? f.dur + ' хв' : '—']]
    : [['Обсяг', sl(f.seasons)], ['Переглядів', f.n || '—']];
  facts.push(['Жанр', f.genres.length ? f.genres.join(', ') : '—'], ['Пантеон', rank >= 0 ? 'Місце ' + ROM[rank] : 'Ні']);
  const o = rt(f) || {};
  if (o.actors) facts.push(['У ролях', o.actors, 1]);
  if (o.awards) facts.push(['Нагороди', o.awards, 1]);
  if (o.box && f.kind === 'film') facts.push(['Касові збори (США)', o.box]);
  const plot = f.plot || o.plot;
  const sub = `${kindL(f)}${f.year ? ' · ' + f.year : ''}${f.kind === 'series' ? ' · ' + sl(f.seasons) : f.kind === 'anime' && f.eps ? ' · ' + f.eps + ' еп.' : ''}${f.dir ? `<br>${f.kind === 'series' ? 'автор' : f.kind === 'anime' ? 'студія' : 'реж.'} ${esc(f.dir)}` : ''}`;
  const ed = epKey(f) ? EPS[epKey(f)] : null;
  const head = f.kind !== 'film'
    ? `<div class="sban">${ed && ed.bg ? `<img class="sbg" src="${esc(ed.bg)}" alt="">` : `<img class="sbg blur" src="${esc(cover(f))}" alt="">`}<i></i><div class="sbin"><span class="cv"><img src="${esc(cover(f))}" alt="Постер ${esc(f.t)}"></span><div><h3>${esc(f.t)}</h3><div class="row" style="gap:10px;flex-wrap:nowrap">${!f.s ? '' : ring(f.s, 'sm')}<span class="sbs">${sub}</span></div></div></div></div>`
    : `<div class="shhead"><span class="cv"><img src="${esc(cover(f))}" alt="Постер ${esc(f.t)}"></span>
<div><h3>${esc(f.t)}</h3><div class="row" style="gap:8px">${ring(f.s, 'sm')}<span style="color:var(--mute);font-size:14px">${sub}</span></div></div></div>`;
  $('#f-shin').innerHTML = `${head}
${rates(f)}
${f.st === 'watch' ? watchBlock(f) : f.st === 'plan' ? planBlock(f) : f.st === 'done' ? `<div class="lvl">${medal(f.lv, 44)}<div><b>${esc(lv.n)}</b><span>${esc(lv.d)}</span></div></div>
${epSection(f)}
<div><p class="sec">${f.kind === 'series' ? 'Шлях до культового: перегляд зараховується, коли позначено всі сезони' : 'Шлях до культового: кожен повний перегляд — наступна медаль'}</p><div class="runb">${ladder(f)}</div></div>
<div><p class="sec">Перегляди</p><div style="display:flex;flex-direction:column;gap:8px">${views.map(([v, vi]) => viewBlock(f, v, vi)).join('')}</div>
${own ? `<div class="mini" id="f-mini" style="margin-top:10px"><label class="vh" for="fm-w">Де дивився</label><select class="sel" id="fm-w">${WH.map((w) => `<option${w === f.w ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select><label class="vh" for="fm-l">Мова</label><select class="sel" id="fm-l">${LANG.map((l) => `<option${l === f.lang ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><label class="vh" for="fm-d">${f.kind === 'series' ? 'Перший сезон переглянуто' : 'Дата перегляду'}</label><input class="sel" id="fm-d" type="date" value="${today()}"><button class="btn sm" type="button" data-fa="vadd">${f.kind === 'series' ? 'Почати новий перегляд (S1 позначено)' : 'Додати перегляд'}</button></div>` : ''}</div>`
  : `<div class="lvl" style="display:block"><b>Кинув на ${f.pr}%</b><span>${fmtD(f.d)} · ${esc(f.w)}</span><div class="prog" style="margin-top:10px"><i style="width:${f.pr}%"></i></div></div>`}
${f.st === 'drop' ? epSection(f) : ''}
${plot ? `<div><p class="sec">Про що</p><p class="plot">${esc(plot)}</p></div>` : ''}
<div class="facts">${facts.map(([a, b, w]) => `<div${w ? ' class="wide"' : ''}><span>${a}</span><strong>${esc(b)}</strong></div>`).join('')}</div>
${colSection(f)}
${f.tags.length ? `<div class="tags">${f.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
${f.r ? `<p class="quote">${esc(f.r)}</p>` : ''}
${own ? `<div class="acts"><button class="btn sm" type="button" data-fa="edit">Редагувати</button>${f.st === 'done' ? `<button class="btn sm gl" type="button" data-fa="view">+ Новий перегляд</button><button class="btn sm gl" type="button" data-fa="pin">${ICON.pin}${f.pinned ? 'Відкріпити з пантеону' : 'Закріпити в пантеоні'}</button>` : ''}<button class="btn sm gl" type="button" data-fa="cover">Свій постер</button>${f.customCover ? '<button class="btn sm gl" type="button" data-fa="uncover">Повернути автоматичний</button>' : ''}<button class="btn sm gl${armed === 'film' ? ' danger' : ''}" type="button" data-fa="del">${armed === 'film' ? 'Точно видалити?' : 'Видалити'}</button></div>` : ''}`;
  const d = $('#f-sheet'); if (!d.open) d.showModal();
}
function rates(f) {
  if (f.kind === 'anime') {
    const ea = epAvg(f), hs = +f.hs || 0;
    const d = hs && f.s ? Math.round((f.s - hs) * 10) / 10 : null;
    const cmp = d === null ? '' : Math.abs(d) < .3 ? `Твоя оцінка <b>${f.s.toFixed(1)}</b> майже збігається з Hikka` : `Твоя оцінка <b>${f.s.toFixed(1)}</b> — на ${Math.abs(d).toFixed(1).replace('.', ',')} ${d > 0 ? 'вища' : 'нижча'}, ніж на Hikka`;
    if (!hs && ea == null) return '';
    return `<div class="rates">${hs ? `<div class="rate"><span><i style="background:#8B5CF6"></i>Hikka</span><b>${hs.toFixed(1)}</b><small>оцінка спільноти</small></div>` : ''}${ea != null ? `<div class="rate mine"><span><i style="background:var(--gold)"></i>За серіями</span><b>${ea.toFixed(1)}</b><small>${Object.keys(f.er).length} оцінено</small></div>` : ''}</div>${cmp ? `<p class="delta">${cmp}</p>` : ''}`;
  }
  const o = rt(f); if (!o || (!o.imdb && !o.meta && !o.rt)) return '';
  const tile = (label, v, sub, c) => v ? `<div class="rate"><span><i style="background:${c}"></i>${label}</span><b>${esc(v)}</b><small>${esc(sub || '')}</small></div>` : '';
  const d = o.imdb && f.s ? Math.round((f.s - +o.imdb) * 10) / 10 : null;
  const cmp = d === null ? '' : Math.abs(d) < .3 ? `Твоя оцінка <b>${f.s.toFixed(1)}</b> майже збігається з IMDb` : `Твоя оцінка <b>${f.s.toFixed(1)}</b> — на ${Math.abs(d).toFixed(1).replace('.', ',')} ${d > 0 ? 'вища' : 'нижча'}, ніж на IMDb`;
  const ea = f.kind === 'series' ? epAvg(f) : null;
  return `<div class="rates">${tile('IMDb', o.imdb, votesTxt(o.votes), '#F5C518')}${tile('Metascore', o.meta, 'критики', '#66CC33')}${tile('Rotten Tomatoes', o.rt, 'критики', '#FA320A')}${ea != null ? `<div class="rate mine"><span><i style="background:var(--gold)"></i>За серіями</span><b>${ea.toFixed(1)}</b><small>${Object.keys(f.er).length} оцінено</small></div>` : ''}</div>${cmp ? `<p class="delta">${cmp}</p>` : ''}`;
}
function afterChange(f, msg, ic) { norm(f); renderAll(); stage.sync(); openSheet(f.id); if (msg) toast(msg, ic || ''); }

/* ---------- add / edit form ---------- */
const F = $('#f-edf');
const chips = (name, opts, type = 'radio') => opts.map(([v, l]) => `<label><input type="${type}" name="${name}" value="${esc(v)}"><span>${esc(l)}</span></label>`).join('');
$('#fe-kind').innerHTML = chips('kind', [['film', 'Фільм'], ['series', 'Серіал']]);
$('#fe-st').innerHTML = chips('st', [['plan', 'Заплановано'], ['watch', 'Переглядаю'], ['done', 'Переглянуто'], ['drop', 'Закинуто']]);
const formAnime = () => (editing ? editing.kind === 'anime' : isAnimeHall());
F.w.innerHTML = WH.map((w) => `<option>${esc(w)}</option>`).join('');
F.lang.innerHTML = LANG.map((l) => `<option>${esc(l)}</option>`).join('');
F.s.addEventListener('input', () => { $('#fe-so').textContent = (+F.s.value).toFixed(1); });
F.pr.addEventListener('input', () => { $('#fe-pro').textContent = F.pr.value + '%'; });
let editing = null, picked = null;
function syncForm(changed) {
  const anime = formAnime();
  F.querySelector('[name=kind]').closest('fieldset, .f').hidden = anime;
  if (!anime && changed === 'st' && F.st.value === 'watch') F.kind.value = 'series';
  if (changed === 'kind') { if (F.kind.value === 'series' && !editing && F.st.value === 'done') F.st.value = 'watch'; if (F.kind.value === 'film' && F.st.value === 'watch') F.st.value = 'done'; }
  const series = !anime && F.kind.value === 'series';
  const drop = F.st.value === 'drop', watch = F.st.value === 'watch', plan = F.st.value === 'plan';
  $('#fe-sw').hidden = !series;
  $('#fe-dw').hidden = drop || (series && !!editing && !watch && !plan);
  $('#fe-dl').textContent = plan ? 'Коли додав у плани' : watch ? 'Коли почав дивитись' : series ? 'Коли додивився (усі сезони)' : 'Дата перегляду';
  $('#fe-s').closest('.f').hidden = watch || plan;
  $('#fe-drw').hidden = !drop; $('#fe-prw').hidden = !drop;
}
F.addEventListener('change', (e) => { if (e.target.name === 'kind' || e.target.name === 'st') syncForm(e.target.name); });
function renderPick() {
  $('#fe-pick').innerHTML = picked ? `<div class="pk">${picked.poster ? `<img src="${esc(picked.poster)}" alt="">` : ''}<span>${esc(picked.name)}<small>${[picked.year, picked.dir, picked.kind === 'anime' ? (picked.eps ? picked.eps + ' еп.' : '') : picked.dur ? hm(picked.dur) : picked.seasons ? sl(picked.seasons) : ''].filter(Boolean).map(esc).join(' · ') || (picked.kind === 'anime' ? 'дані з Hikka' : 'дані з IMDb')}</small></span><button type="button" class="btn sm gl" data-fa="unpick">Прибрати</button></div>` : '';
}
let sugT = 0, sugReq = 0, sugList = [];
F.t.addEventListener('input', () => {
  clearTimeout(sugT); const v = F.t.value.trim();
  if (v.length < 2 || !WORKER) { $('#fe-sug').hidden = true; return; }
  sugT = setTimeout(async () => {
    const id = ++sugReq;
    try {
      const an = formAnime();
      const list = await api((an ? '/hsearch?q=' : '/msearch?q=') + encodeURIComponent(v)); if (id !== sugReq) return;
      sugList = (Array.isArray(list) ? list : []).map((x) => (an ? { ...x, kind: 'anime', stars: [x.mt && MT[x.mt], x.eps ? x.eps + ' еп.' : ''].filter(Boolean).join(' · ') } : x));
      $('#fe-sug').innerHTML = sugList.map((x, i) => `<button type="button" class="sg" data-fsug="${i}">${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<span><b>${esc(x.name)}</b><small>${[KIND[x.kind], x.year, x.stars].filter(Boolean).map(esc).join(' · ')}</small></span></button>`).join('');
      $('#fe-sug').hidden = !sugList.length;
    } catch (e) { $('#fe-sug').hidden = true; }
  }, 350);
});
async function pick(x) {
  if (x.kind === 'anime') {
    picked = { hk: x.id, name: x.name, year: x.year, kind: 'anime', poster: x.poster, mt: x.mt, eps: x.eps, hs: x.score };
    F.t.value = x.name; if (x.year) F.year.value = x.year; $('#fe-sug').hidden = true; renderPick(); syncForm();
    try {
      const d = await api('/hdetail?slug=' + encodeURIComponent(x.id));
      if (!picked || picked.hk !== x.id) return;
      Object.assign(picked, { plot: d.plot || null, dir: d.studio || null, dur: d.dur || null, genres: d.genres || [], eps: d.eps || picked.eps, hs: d.hs || picked.hs, mt: d.mt || picked.mt, poster: d.poster || picked.poster });
      renderPick();
    } catch (e) { /* деталі необов'язкові */ }
    return;
  }
  picked = { imdb: x.id, name: x.name, year: x.year, kind: x.kind, poster: x.poster };
  F.t.value = x.name; F.kind.value = x.kind; if (x.year) F.year.value = x.year;
  $('#fe-sug').hidden = true; renderPick(); syncForm('kind');
  try {
    const d = await api('/mdetail?id=' + encodeURIComponent(x.id));
    if (!picked || picked.imdb !== x.id) return;
    Object.assign(picked, { plot: d.plot || null, dir: d.dir || null, dur: d.dur || null, genres: d.genres || [], seasons: d.seasons || null });
    if (d.uk && F.t.value === x.name) { F.t.value = d.uk; picked.name = d.uk; }
    if (d.seasons && x.kind === 'series') F.seasons.value = d.seasons;
    renderPick();
  } catch (e) { /* деталі необов'язкові */ }
}
function openEd(f) {
  editing = f || null; F.reset(); $('#fe-sug').hidden = true; $('#fe-err').textContent = '';
  picked = f && (f.imdb || f.hk) ? { plot: f.plot, imdb: f.imdb, hk: f.hk, mt: f.mt, eps: f.eps, hs: f.hs, name: f.t, year: f.year, kind: f.kind, poster: f.poster, dir: f.dir, dur: f.dur, genres: f.genres, seasons: f.seasons } : null; renderPick();
  $('#fe-h').textContent = f ? 'Редагувати' : isAnimeHall() ? 'Додати аніме' : 'Додати фільм чи серіал'; $('#fe-ok').textContent = f ? 'Зберегти' : 'Внести в зал';
  const v = f || { t: '', kind: 'film', st: 'done', s: 8, tags: [], r: '', pr: 40, dropD: today(), seasons: 1, w: 'Netflix', lang: 'Дубляж' };
  const last = f ? f.views[f.views.length - 1] : null;
  F.t.value = v.t; F.kind.value = v.kind; F.st.value = v.st; F.s.value = v.s; F.r.value = v.r || ''; F.year.value = v.year || '';
  F.seasons.value = v.seasons || 1; F.w.value = v.w || 'Netflix'; F.lang.value = v.lang || 'Дубляж';
  F.d.value = last && last.d ? last.d : today(); F.dd.value = v.dropD || today(); F.pr.value = v.pr || 40;
  $('#fe-tg').innerHTML = chips('tags', [...new Set([...TAGS, ...films.flatMap((x) => x.tags), ...v.tags])].map((t) => [t, t]), 'checkbox'); $('#fe-tag').value = '';
  for (const c of F.querySelectorAll('[name=tags]')) c.checked = v.tags.includes(c.value);
  $('#fe-so').textContent = (+v.s).toFixed(1); $('#fe-pro').textContent = (v.pr || 40) + '%';
  syncForm(); if ($('#f-sheet').open && !f) $('#f-sheet').close(); $('#f-ed').showModal(); F.t.focus();
}
F.addEventListener('submit', async (e) => {
  e.preventDefault(); if (!isOwner()) return;
  const t = F.t.value.trim(); if (!t) { $('#fe-err').textContent = 'Вкажи назву.'; F.t.focus(); return; }
  const kind = formAnime() ? 'anime' : F.kind.value, st = F.st.value, seasons = Math.max(1, Math.min(60, parseInt(F.seasons.value, 10) || 1));
  const year = parseInt(F.year.value, 10);
  let hue = 0; for (const ch of t) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const data = { plot: picked ? picked.plot || null : null, t, kind, st, s: st === 'watch' || st === 'plan' ? (editing ? editing.s : 0) : +F.s.value, pD: st === 'plan' ? F.d.value || today() : null, r: F.r.value.trim(), year: year > 1870 && year < 2100 ? year : null, seasons: kind === 'series' ? seasons : null, pr: +F.pr.value, dropD: st === 'drop' ? (F.dd.value || today()) : null, wD: st === 'watch' ? (editing && editing.wD) || F.d.value || today() : (editing ? editing.wD || null : null), tags: [...F.querySelectorAll('[name=tags]:checked')].map((c) => c.value), imdb: picked ? picked.imdb : null, poster: picked ? picked.poster : null, dir: picked ? picked.dir || null : null, dur: picked ? picked.dur || null : null, genres: picked ? picked.genres || [] : [], ...(kind === 'anime' ? { hk: picked ? picked.hk || null : null, mt: picked ? picked.mt || null : null, eps: picked ? picked.eps || 0 : 0, hs: picked ? picked.hs || null : null, epw: st === 'done' ? (picked && picked.eps) || 0 : editing ? editing.epw : 0, hold: false } : {}) };
  const btn = $('#fe-ok'); btn.disabled = true; $('#fe-err').textContent = '';
  const before = pantheon().map((x) => x.id).join(), wasEditing = !!editing, date = F.d.value || today();
  const snap = editing ? JSON.stringify(toDoc(editing)) : null;
  let f;
  try {
    if (editing) {
      f = editing; const oldKind = f.kind;
      if (f.poster !== data.poster || f.t !== t) { delete f._img; delete f._tex; }
      Object.assign(f, data);
      if (oldKind !== kind) f.views = f.views.map((v) => (kind === 'series' ? { w: v.w, lang: v.lang, ss: Array(seasons).fill(v.d || null) } : { w: v.w, lang: v.lang, d: v.ss.filter(Boolean).sort().pop() || null }));
      const last = f.views[f.views.length - 1]; last.w = F.w.value; last.lang = F.lang.value;
      if (kind !== 'series' && st === 'done') last.d = date;
      if (st === 'drop') f.pinned = false;
      norm(f); await save(f);
    } else {
      const view = kind === 'series' ? { w: F.w.value, lang: F.lang.value, ss: Array(seasons).fill(st === 'done' ? date : null) } : { w: F.w.value, lang: F.lang.value, d: st === 'done' ? date : null };
      f = norm({ id: null, hue, pinned: false, customCover: null, ...data, views: [view] });
      await save(f); ALL.push(f); syncHall();
    }
  } catch (err) { btn.disabled = false; if (snap) Object.assign(editing, JSON.parse(snap)); $('#fe-err').textContent = 'Не вдалося зберегти: ' + (err.message || 'помилка мережі'); return; }
  btn.disabled = false; $('#f-ed').close();
  ui.st = f.st; ui.q = ''; $('#f-q').value = '';
  const after = pantheon(); const inP = after.map((x) => x.id).join() !== before && after.includes(f);
  if (inP) ui.sel = after.indexOf(f);
  renderAll(); stage.sync();
  if (wasEditing) openSheet(f.id);
  toast(inP ? `${f.t} — у пантеоні, місце ${ROM[after.indexOf(f)]}` : wasEditing ? 'Зміни збережено' : f.st === 'drop' ? `${f.t} — у закинутих` : f.st === 'watch' ? `${f.t} — переглядаєш` : `${f.t} внесено в зал`, inP ? medal('full', 22) : '');
  if (f.imdb && !RT[f.imdb]) loadRatings();
  if (f.imdb && !SIG[f.imdb]) loadSignals();
  if (!wasEditing) { const el = document.querySelector(`[data-fopen="${f.id}"].card, [data-fopen="${f.id}"].li`); if (el) { el.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'center' }); el.focus({ preventScroll: true }); } }
});

let tt; function toast(msg, ic = '') { const el = $('#toast'); el.innerHTML = ic + esc(msg); el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), 3400); }

/* ---------- events ---------- */
async function commit(f, mutate, msg, ic) {
  const snap = JSON.stringify(toDoc(f));
  mutate(f); norm(f);
  try { await save(f); } catch (err) { Object.assign(f, JSON.parse(snap)); norm(f); return fail(err); }
  afterChange(f, msg, ic);
}
const OWN = new Set(['epplus', 'startw', 'hkuser', 'hkedit', 'hksync', 'finish', 'finok', 'quit', 'epedit', 'epsave', 'epdel', 'chkadd', 'sugrun', 'sugyes', 'sugno', 'colhide', 'colunhide', 'inbox', 'inyes', 'inno', 'ruleadd', 'ruledel', 'colnew', 'coledit', 'coldel', 'coltog', 'colfix', 'tagadd', 'add', 'edit', 'pin', 'view', 'vadd', 'vdate', 'vsave', 'vclear', 'vdel', 'cover', 'uncover', 'del', 'export']);
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-fa],[data-fset],[data-fopen],[data-fsug],[data-fcol]'); if (!b) return;
  if (b.dataset.fcol) { const id = b.dataset.fcol; ui.col = ui.col === id && !b.closest('#f-shin') ? 'all' : id; if ($('#f-sheet').open) $('#f-sheet').close(); if ($('#f-colp').open) $('#f-colp').close(); renderCols(); renderList(); $('#f-collection').scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }); return; }
  if (b.dataset.fset) { const [k, v] = b.dataset.fset.split(':'); ui[k] = v; renderBar(); renderList(); return; }
  if (b.dataset.fopen) { openSheet(+b.dataset.fopen); return; }
  if (b.dataset.fsug) { const x = sugList[+b.dataset.fsug]; if (x) pick(x); return; }
  const a = b.dataset.fa;
  if (OWN.has(a) && !isOwner()) return;
  if (a !== 'del' && a !== 'vdel') armed = null;
  const f = cur;
  if (a === 'epplus') { await commit(cur, (x) => { x.epw = x.eps ? Math.min(x.eps, x.epw + 1) : x.epw + 1; x.hold = false; }, `${cur.t} — серія ${Math.min(cur.eps || 1e4, cur.epw + 1)}`); return; }
  if (a === 'startw') { const d = today(); await commit(cur, (x) => { if (x.kind === 'film') { x.st = 'done'; x.s = 8; const w = x.views[x.views.length - 1]; w.d = d; } else { x.st = 'watch'; x.wD = d; } }, cur.kind === 'film' ? `${cur.t} — переглянуто` : `${cur.t} — переглядаєш`); ui.st = cur.st; renderBar(); renderList(); return; }
  if (a === 'hkuser') { const v = ($('#fhk-u').value || '').trim().replace(/^@/, ''); if (!/^[A-Za-z0-9_.-]{2,64}$/.test(v)) { toast('Вкажи нік з Hikka'); return; } META_A.hikka = v; await saveAnimeMeta(); HKS = null; renderHk(); hikkaSync(); return; }
  if (a === 'hkedit') { META_A.hikka = ''; renderHk(); return; }
  if (a === 'hksync') { hikkaSync(); return; }
  if (a === 'finish') { finEdit = !finEdit; openSheet(cur.id); return; }
  if (a === 'finok') {
    const v = Math.round(Math.max(1, Math.min(10, parseFloat(String($('#fe-frn').value).replace(',', '.')) || 8)) * 10) / 10, d = today();
    finEdit = false; ui.st = 'done';
    await commit(cur, (x) => { x.st = 'done'; x.s = v; x.hold = false; const w = x.views[x.views.length - 1]; if (x.kind === 'series') w.ss = w.ss.map((y) => y || d); else { w.d = w.d || d; if (x.kind === 'anime' && x.eps) x.epw = x.eps; } }, `${cur.t} — переглянуто, ${v.toFixed(1)}`);
    renderBar(); renderList(); return;
  }
  if (a === 'quit') {
    const w = watchAt(cur); ui.st = 'drop';
    await commit(cur, (x) => { x.st = 'drop'; x.dropD = today(); x.pr = Math.max(5, w.p); x.s = x.s || 5; }, `${cur.t} — у закинутих`);
    renderBar(); renderList(); return;
  }
  if (a === 'epsea') { epS = +b.dataset.s; epEdit = null; epMore = false; openSheet(cur.id); return; }
  if (a === 'epmore') { epMore = true; openSheet(cur.id); return; }
  if (a === 'epedit') { epEdit = epEdit === b.dataset.k ? null : b.dataset.k; openSheet(cur.id); const n = $('#fe-ern'); if (n) n.focus(); return; }
  if (a === 'epsave' || a === 'epdel') {
    const k = b.dataset.k, [S, E] = k.split('-');
    const v = a === 'epdel' ? null : r1(Math.max(1, Math.min(10, parseFloat(String($('#fe-ern').value).replace(',', '.')) || 0)));
    if (a === 'epsave' && !(v >= 1)) return;
    epEdit = null;
    await commit(cur, (x) => { if (v == null) delete x.er[k]; else { x.er[k] = v; if (x.kind === 'anime' && x.st === 'watch') x.epw = Math.max(x.epw, +E); } }, v == null ? `S${S}E${E} — оцінку прибрано` : `S${S}E${E} — ${v.toFixed(1)}`);
    return;
  }
  if (a === 'colpanel') { ui.chk = null; renderCols(); $('#f-colp').showModal(); if (!LISTS) loadLists().then(() => $('#f-colp').open && renderCols()); }
  else if (a === 'chk') { ui.chk = b.dataset.l; renderCols(); $('#f-colpin').scrollTop = 0; $('#f-colp').scrollTop = 0; }
  else if (a === 'chkback') { ui.chk = null; renderCols(); }
  else if (a === 'chkf') { ui.chkF = b.dataset.v; renderCols(); }
  else if (a === 'chkadd') {
    const x = LISTS && ui.chk && LISTS.lists.find((l) => l.id === ui.chk).items.find((y) => y.imdb === b.dataset.i); if (!x) return;
    $('#f-colp').close(); openEd(); pick({ id: x.imdb, name: x.t || x.en, year: x.y, kind: 'film', poster: x.p || null });
  }
  else if (a === 'colnew') openCol();
  else if (a === 'coledit') { const c = colById(b.dataset.c || ui.col); if (c && !c.isAuto) openCol(c); }
  else if (a === 'colclear') { ui.col = 'all'; renderCols(); renderList(); }
  else if (a === 'coldel' && colEditing) {
    if (!colArmed) { colArmed = true; b.textContent = 'Точно видалити? Фільми лишаться'; b.classList.add('danger'); return; }
    const prev = COLS.slice(); COLS = COLS.filter((c) => c !== colEditing);
    try { await saveCols(); } catch (err) { COLS = prev; $('#fc-err').textContent = 'Не вдалося: ' + err.message; return; }
    $('#f-cold').close(); ui.col = 'all'; renderAll(); toast('Колекцію видалено');
  }
  else if (a === 'colfix' && f) { colEdit = !colEdit; openSheet(f.id); }
  else if (a === 'coltog' && f) {
    const c = colById(b.dataset.c); if (!c) return;
    const s = colState(f, c), on = s === 'manual' || s === 'auto';
    await decide(f, c, !on); openSheet(f.id); toast(on ? `Прибрано з «${c.name}»` : `Додано в «${c.name}»`);
  }
  else if (a === 'inyes' || a === 'inno') {
    const x = films.find((y) => y.id === +b.dataset.id), c = colById(b.dataset.c); if (!x || !c) return;
    await decide(x, c, a === 'inyes');
    if ($('#f-inb').open) { renderInbox(); if (!pending().length) setTimeout(() => $('#f-inb').open && $('#f-inb').close(), 700); }
    if ($('#f-sheet').open && cur === x) openSheet(x.id);
    toast(a === 'inyes' ? `Додано в «${c.name}»` : 'Більше не пропонуватиму');
  }
  else if (a === 'inbox') { $('#f-sugst').textContent = ''; renderInbox(); $('#f-inb').showModal(); }
  else if (a === 'sugrun') { maybeSuggest(true); renderInbox(); }
  else if (a === 'sugyes' || a === 'sugno') {
    const x = sugs()[+b.dataset.i]; if (!x) return;
    if (a === 'sugyes') COLS.push(compile({ id: 'c' + Date.now().toString(36), name: x.name, desc: x.desc, hue: hueOf(x.name), ai: true, kw: [], ex: [] }));
    else META.dismissed.push(x.name);
    try { await saveCols(); } catch (err) { if (a === 'sugyes') COLS.pop(); else META.dismissed.pop(); toast('Не вдалося зберегти: ' + err.message); return; }
    renderInbox(); renderCols();
    toast(a === 'sugyes' ? `Колекцію «${x.name}» створено — Claude розкладає фільми` : 'Більше не пропонуватиму');
    if (a === 'sugyes') runClassify();
  }
  else if (a === 'colhide') { const c = colById(ui.col); if (!c || !c.isAuto) return; META.hidden.push(c.id); try { await saveCols(); } catch (err) { META.hidden.pop(); toast('Не вдалося: ' + err.message); return; } ui.col = 'all'; renderCols(); renderList(); toast(`«${c.name}» сховано`); }
  else if (a === 'colunhide') { const prev = META.hidden; META.hidden = []; try { await saveCols(); } catch (err) { META.hidden = prev; toast('Не вдалося: ' + err.message); return; } renderCols(); }
  else if (a === 'ruleadd') { rulesDraft.push({ f: 'year', op: '>=', v: '' }); renderRules(); preview(); const r = $('#fc-rules').lastElementChild; if (r) r.querySelector('input,select:last-of-type').focus(); }
  else if (a === 'ruledel') { rulesDraft.splice(+b.dataset.ri, 1); renderRules(); preview(); }
  else if (a === 'tagadd') {
    const inp = $('#fe-tag'), t = inp.value.trim().replace(/\s+/g, ' ').slice(0, 30); if (!t) return;
    const ex = [...F.querySelectorAll('[name=tags]')].find((c) => c.value.toLowerCase() === t.toLowerCase());
    if (ex) ex.checked = true; else { $('#fe-tg').insertAdjacentHTML('beforeend', chips('tags', [[t, t]], 'checkbox')); [...F.querySelectorAll('[name=tags]')].pop().checked = true; }
    inp.value = ''; inp.focus();
  }
  else if (a === 'add') openEd();
  else if (a === 'close') b.closest('dialog').close();
  else if (a === 'unpick') { picked = null; renderPick(); }
  else if (a === 'prev' || a === 'next') { const n = pantheon().length; if (!n) return; ui.sel = (ui.sel + (a === 'next' ? 1 : n - 1)) % n; renderHero(); }
  else if (a === 'edit' && f) { $('#f-sheet').close(); openEd(f); }
  else if (a === 'pin' && f) {
    if (!f.pinned && films.filter((x) => x.pinned).length >= 3) { toast('У пантеоні вже три закріплені'); return; }
    await commit(f, (x) => { x.pinned = !x.pinned; }, f.pinned ? 'Відкріплено' : 'Закріплено в пантеоні');
    const top = pantheon(); if (top.includes(f)) { ui.sel = top.indexOf(f); renderHero(); }
  }
  else if (a === 'view') { const m = $('#f-mini'); if (!m) return; m.classList.add('on'); m.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'center' }); $('#fm-w').focus(); }
  else if (a === 'vadd' && f) {
    const d = $('#fm-d').value || today(), w = $('#fm-w').value, lang = $('#fm-l').value;
    await commit(f, (x) => { x.views.push(x.kind === 'series' ? { w, lang, ss: [d, ...Array(x.seasons - 1).fill(null)] } : { w, lang, d }); }, f.kind === 'series' ? 'Новий перегляд почато — позначай сезони' : 'Перегляд додано');
  }
  else if (a === 'vdate' && f) { vEdit = { v: +b.dataset.v, k: +b.dataset.k }; openSheet(f.id); const i = $('#fv-d'); if (i) i.focus(); }
  else if (a === 'vcancel' && f) { vEdit = null; openSheet(f.id); }
  else if (a === 'vsave' && f && vEdit) {
    const { v: vi, k } = vEdit, d = $('#fv-d').value || today(); vEdit = null;
    await commit(f, (x) => { const v = x.views[vi]; if (k < 0) v.d = d; else { v.ss[k] = d; for (let i = 0; i < k; i++) if (!v.ss[i]) v.ss[i] = d; } }, k < 0 ? `Дата перегляду — ${fmtD(d)}` : `Сезон ${k + 1} — ${fmtD(d)}`);
  }
  else if (a === 'vclear' && f && vEdit) {
    const { v: vi, k } = vEdit; vEdit = null;
    await commit(f, (x) => { const v = x.views[vi]; for (let i = k; i < v.ss.length; i++) v.ss[i] = null; }, 'Позначку прибрано');
  }
  else if (a === 'vdel' && f) {
    const vi = +b.dataset.v;
    if (armed !== 'v:' + vi) { armed = 'v:' + vi; openSheet(f.id); return; }
    armed = null; await commit(f, (x) => { x.views.splice(vi, 1); }, 'Перегляд видалено');
  }
  else if (a === 'del' && f) {
    if (armed !== 'film') { armed = 'film'; openSheet(f.id); return; }
    armed = null;
    try { await api('/films/' + f.id, 'DELETE'); } catch (err) { return fail(err); }
    if (f.customCover && f.customCover.includes('/covers/') && sb) sb.storage.from('covers').remove([f.customCover.split('/covers/')[1]]);
    ALL.splice(ALL.indexOf(f), 1); syncHall(); cur = null; $('#f-sheet').close(); ui.sel = 0; renderAll(); stage.sync(); toast(`${f.t} видалено`);
  }
  else if (a === 'cover') $('#f-file').click();
  else if (a === 'uncover' && f) {
    const old = f.customCover;
    await commit(f, (x) => { x.customCover = null; delete x._tex; }, 'Повернуто автоматичний постер');
    if (old && old.includes('/covers/') && sb) sb.storage.from('covers').remove([old.split('/covers/')[1]]);
  }
  else if (a === 'export') {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ exported: new Date().toISOString(), films: films.map((x) => ({ id: x.id, ...toDoc(x) })) }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `kinozal-${today()}.json`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
});
$('#f-file').addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = ''; const f = cur; if (!file || !f || !isOwner() || !sb) return;
  if (file.size > 8e6) { toast('Файл завеликий, до 8 МБ'); return; }
  const ext = { 'image/png': 'png', 'image/webp': 'webp' }[file.type] || 'jpg';
  const path = `${me.id}/film-${f.id}-${Date.now()}.${ext}`;
  try {
    toast('Завантажуємо постер…');
    const { error } = await sb.storage.from('covers').upload(path, file, { contentType: file.type, cacheControl: '31536000' }); if (error) throw error;
    const old = f.customCover, url = sb.storage.from('covers').getPublicUrl(path).data.publicUrl;
    await commit(f, (x) => { x.customCover = url; delete x._tex; }, 'Постер оновлено');
    if (old && old.includes('/covers/')) sb.storage.from('covers').remove([old.split('/covers/')[1]]);
  } catch (err) { fail(err); }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'fe-fr') $('#fe-frn').value = (+e.target.value).toFixed(1);
  else if (e.target.id === 'fe-frn') { const v = parseFloat(String(e.target.value).replace(',', '.')); if (v >= 1 && v <= 10) $('#fe-fr').value = v; }
  else if (e.target.id === 'fe-er') $('#fe-ern').value = (+e.target.value).toFixed(1);
  else if (e.target.id === 'fe-ern') { const v = parseFloat(String(e.target.value).replace(',', '.')); if (v >= 1 && v <= 10) $('#fe-er').value = v; }
});
document.addEventListener('keydown', (e) => { if (e.target.id === 'fe-ern' && e.key === 'Enter') { e.preventDefault(); const b = $('[data-fa=epsave]'); if (b) b.click(); } });
$('#fe-tag').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#fe-tagb').click(); } });
$('#f-tag').addEventListener('change', (e) => { ui.tag = e.target.value; renderList(); });
for (const d of [$('#f-sheet'), $('#f-ed'), $('#f-cold'), $('#f-inb'), $('#f-colp')]) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
$('#f-q').addEventListener('input', (e) => { ui.q = e.target.value; if (ui.q && $('#f-collection').getBoundingClientRect().top > innerHeight * .6) $('#f-collection').scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }); renderList(); });
$('#f-n').addEventListener('change', (e) => { ui.n = e.target.value; renderList(); });
$('#f-w').addEventListener('change', (e) => { ui.w = e.target.value; renderList(); });
$('#f-sort').addEventListener('change', (e) => { ui.sort = e.target.value; renderList(); });
if (!RM) {
  $('#f-out').addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const c = e.target.closest('.card'); if (!c) return; const cv = c.querySelector('.cv'), r = cv.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5; cv.style.setProperty('--ry', (px * 18).toFixed(1) + 'deg'); cv.style.setProperty('--rx', (-py * 12).toFixed(1) + 'deg'); cv.style.setProperty('--gx', ((px + .5) * 100).toFixed(0) + '%'); cv.style.setProperty('--gy', ((py + .5) * 100).toFixed(0) + '%'); });
  $('#f-out').addEventListener('pointerout', (e) => { const c = e.target.closest('.card'); if (!c || c.contains(e.relatedTarget)) return; const cv = c.querySelector('.cv'); for (const k of ['--rx', '--ry', '--gx', '--gy']) cv.style.removeProperty(k); });
}

/* ---------- 3D stage: Blu-ray cases ---------- */
const stage = (() => {
  const noop = { focus() {}, sync() {} };
  const T = window.THREE; const box = $('#f-stage'), cvs = $('#f-c3d');
  let R; try { if (!T) throw 0; R = new T.WebGLRenderer({ canvas: cvs, antialias: true, alpha: true }); } catch (e) { box.style.display = 'none'; return noop; }
  R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05; R.setClearColor(0x000000, 0);
  const scene = new T.Scene(); const cam = new T.PerspectiveCamera(28, 1, .1, 80);
  const room = new T.Scene(); room.add(new T.Mesh(new T.BoxGeometry(20, 12, 20), new T.MeshBasicMaterial({ color: '#16171c', side: T.BackSide })));
  const panel = (w, h, x, y, z, ry, rx, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(k, k, k * 1.02), side: T.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); room.add(m); };
  panel(8, 3, 0, 5.8, 0, 0, Math.PI / 2, 5); panel(3, 6, -9.5, 2, 2, Math.PI / 2, 0, 3); panel(3, 6, 9.5, 2, -2, -Math.PI / 2, 0, 2); panel(10, 2, 0, 1, 9.5, Math.PI, 0, 1.2);
  const pm = new T.PMREMGenerator(R); scene.environment = pm.fromScene(room, .03).texture; pm.dispose();
  const key = new T.DirectionalLight('#ffffff', .9); key.position.set(3, 6, 5); scene.add(key);
  const rim = new T.PointLight('#ffffff', 2.2, 12, 2); rim.position.set(0, 3, -3); scene.add(rim);
  const k0 = document.createElement('canvas'); k0.width = k0.height = 256; const x0 = k0.getContext('2d'); const g0 = x0.createRadialGradient(128, 128, 0, 128, 128, 128); g0.addColorStop(0, 'rgba(0,0,0,.85)'); g0.addColorStop(1, 'rgba(0,0,0,0)'); x0.fillStyle = g0; x0.fillRect(0, 0, 256, 256);
  const blobT = new T.CanvasTexture(k0);
  const plastic = new T.MeshPhysicalMaterial({ color: '#0e1a33', roughness: .3, metalness: 0, clearcoat: 1, clearcoatRoughness: .08 });
  const CW = 1.36, CH = 2.0, CD = .12, BAND = .14;
  const cases = [];
  for (let i = 0; i < 3; i++) {
    const grp = new T.Group();
    const body = new T.Mesh(new T.BoxGeometry(CW, CH, CD), plastic); grp.add(body);
    const front = new T.MeshPhysicalMaterial({ roughness: .3, clearcoat: 1, clearcoatRoughness: .05, envMapIntensity: .6 });
    const fm = new T.Mesh(new T.PlaneGeometry(CW - .06, CH - BAND - .06), front); fm.position.set(0, -BAND / 2, CD / 2 + .001); grp.add(fm);
    const backM = new T.MeshPhysicalMaterial({ roughness: .4, clearcoat: 1, color: '#555' });
    const bm = new T.Mesh(new T.PlaneGeometry(CW - .06, CH - BAND - .06), backM); bm.position.set(0, -BAND / 2, -CD / 2 - .001); bm.rotation.y = Math.PI; grp.add(bm);
    const spineM = new T.MeshPhysicalMaterial({ roughness: .35, clearcoat: 1 });
    const sm = new T.Mesh(new T.PlaneGeometry(CD - .01, CH - .04), spineM); sm.position.x = -CW / 2 - .001; sm.rotation.y = -Math.PI / 2; grp.add(sm);
    const bandM = new T.MeshPhysicalMaterial({ roughness: .3, clearcoat: 1 });
    const band = new T.Mesh(new T.PlaneGeometry(CW - .06, BAND), bandM); band.position.set(0, CH / 2 - BAND / 2 - .02, CD / 2 + .001); grp.add(band);
    grp.position.y = 1.0; scene.add(grp);
    const mir = grp.clone(); mir.scale.y = -1; const mm = {};
    mir.children.forEach((o, j) => { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = j === 0 ? .1 : .13; o.material.depthWrite = false; mm[j] = o.material; }); scene.add(mir);
    const blob = new T.Mesh(new T.PlaneGeometry(2.2, 1.0), new T.MeshBasicMaterial({ map: blobT, transparent: true, depthWrite: false })); blob.rotation.x = -Math.PI / 2; blob.position.y = .005; blob.renderOrder = 2; scene.add(blob);
    for (const o of [fm, bm, sm, body, band]) o.userData.slot = i;
    cases.push({ grp, mir, blob, front, backM, spineM, bandM, mm, id: null, pos: new T.Vector3(), rot: 0, sc: 1, hit: [fm, body, bm, sm, band] });
  }
  const texFrom = (f) => new Promise((res) => {
    if (f._tex) return res(f._tex);
    const img = new Image(); img.crossOrigin = 'anonymous'; img.onerror = () => res(null); img.onload = () => { const t = new T.Texture(img); t.encoding = T.sRGBEncoding; t.anisotropy = R.capabilities.getMaxAnisotropy(); t.needsUpdate = true; f._tex = t; res(t); }; img.src = /^https:\/\/cdn\.hikka\.io\//.test(cover(f)) ? WORKER + '/himg?u=' + encodeURIComponent(cover(f)) : cover(f);
  });
  const canvasTex = (w, h, draw) => { const k = document.createElement('canvas'); k.width = w; k.height = h; draw(k.getContext('2d')); const t = new T.CanvasTexture(k); t.encoding = T.sRGBEncoding; return t; };
  const spineTex = (f) => canvasTex(64, 1024, (x) => { x.fillStyle = `hsl(${f.hue},40%,14%)`; x.fillRect(0, 0, 64, 1024); x.save(); x.translate(42, 990); x.rotate(-Math.PI / 2); x.fillStyle = '#fff'; x.font = '800 30px Manrope, sans-serif'; x.fillText(f.t.length > 40 ? f.t.slice(0, 39) + '…' : f.t, 0, 0); x.restore(); });
  const bandTex = (f) => canvasTex(512, 54, (x) => { x.fillStyle = '#101116'; x.fillRect(0, 0, 512, 54); x.fillStyle = `hsl(${f.hue},70%,72%)`; x.font = '800 22px Manrope, sans-serif'; x.fillText(KIND[f.kind].toUpperCase().split('').join(' '), 18, 35); x.textAlign = 'right'; x.fillText(String(f.year || ''), 494, 35); });
  let sel = 0, top = [];
  function sync() {
    top = pantheon();
    cases.forEach((c, i) => {
      const f = top[i]; c.grp.visible = c.mir.visible = c.blob.visible = !!f; if (!f) return;
      const key2 = f.id + ':' + f.t + ':' + cover(f).slice(-60);
      if (c.id === key2) return; c.id = key2;
      texFrom(f).then((t) => { if (!t) return; for (const m of [c.front, c.backM, c.mm[1], c.mm[2]]) { m.map = t; m.needsUpdate = true; } });
      const stx = spineTex(f); for (const m of [c.spineM, c.mm[3]]) { m.map = stx; m.needsUpdate = true; }
      const btx = bandTex(f); for (const m of [c.bandM, c.mm[4]]) { m.map = btx; m.needsUpdate = true; }
      if (!RM) c.drop = 1;
    });
  }
  let visible = false, raf = 0, drag = null, spin = 0, spinV = 0, mx = 0, my = 0, tmx = 0, tmy = 0;
  const resize = () => { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); cam.userData.d = Math.max(9, 3.6 / (Math.tan(cam.fov * Math.PI / 360) * Math.min(cam.aspect, 1.6))); };
  new ResizeObserver(resize).observe(box);
  const ray = new T.Raycaster(), v2 = new T.Vector2();
  const pickS = (e) => { const r = cvs.getBoundingClientRect(); v2.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(v2, cam); const hit = ray.intersectObjects(cases.filter((c) => c.grp.visible).flatMap((c) => c.hit))[0]; return hit ? hit.object.userData.slot : null; };
  box.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY, m: 0 }; box.setPointerCapture(e.pointerId); box.classList.add('drag'); });
  box.addEventListener('pointermove', (e) => {
    const r = box.getBoundingClientRect(); tmx = (e.clientX - r.left) / r.width - .5; tmy = (e.clientY - r.top) / r.height - .5;
    if (!drag) { if (e.pointerType === 'mouse') cvs.style.cursor = pickS(e) !== null ? 'pointer' : ''; return; }
    const dx = e.clientX - drag.x; drag.m += Math.abs(dx) + Math.abs(e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; spinV = dx * .012; spin += spinV;
  });
  box.addEventListener('pointerup', (e) => {
    box.classList.remove('drag'); if (!drag) return; const moved = drag.m; drag = null;
    if (moved < 6) { const s = pickS(e); if (s === null) return; if (s === sel) openSheet(top[s].id); else { ui.sel = s; renderHero(); } }
  });
  box.addEventListener('pointercancel', () => { drag = null; box.classList.remove('drag'); });
  box.addEventListener('pointerleave', () => { tmx = tmy = 0; });
  new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible) { resize(); if (!raf) raf = requestAnimationFrame(loop); } }).observe(box);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && visible && !raf) { clock.getDelta(); raf = requestAnimationFrame(loop); } });
  const clock = new T.Clock(); const tmp = new T.Color();
  function loop() {
    raf = 0; if (!visible || document.hidden) return;
    const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime, n = top.length || 1;
    if (!RM) { mx += (tmx - mx) * .05; my += (tmy - my) * .05; }
    if (!drag) { spinV *= .9; spin += spinV; spin += (0 - spin) * (RM ? 1 : .06); }
    cases.forEach((c, i) => {
      if (!c.grp.visible) return;
      let rel = ((i - sel) % n + n) % n; if (n === 3 && rel === 2) rel = -1;
      const tx = rel * 2.2, tz = rel === 0 ? .6 : -.9, ts = rel === 0 ? 1.12 : .86, tr = rel === 0 ? spin + (RM ? 0 : Math.sin(t * .6) * .12) : -rel * .55;
      const k = RM ? 1 : .09; c.pos.x += (tx - c.pos.x) * k; c.pos.z += (tz - c.pos.z) * k; c.sc += (ts - c.sc) * k; c.rot += (tr - c.rot) * (rel === 0 ? .25 : k);
      if (c.drop > 0) c.drop = Math.max(0, c.drop - dt * 1.1);
      const lift = (c.drop ? (c.drop ** 3) * 4 : 0) + (rel === 0 && !RM ? Math.sin(t * 1.2) * .04 + .06 : 0);
      c.grp.position.set(c.pos.x, c.sc * 1.0 + lift, c.pos.z); c.grp.scale.setScalar(c.sc); c.grp.rotation.y = c.rot;
      c.mir.position.set(c.pos.x, -c.sc * 1.0 - lift, c.pos.z); c.mir.scale.set(c.sc, -c.sc, c.sc); c.mir.rotation.y = c.rot;
      c.blob.position.set(c.pos.x, .005, c.pos.z); c.blob.scale.setScalar(c.sc * (1 - Math.min(lift, 1) * .3)); c.blob.material.opacity = 1 - Math.min(lift, 1) * .6;
    });
    const f = top[sel]; if (f) { tmp.setHSL(f.hue / 360, .8, .6); rim.color.lerp(tmp, .05); }
    const d = cam.userData.d || 10; cam.position.set(mx * 1.4, 1.5 - my * .6, d); cam.lookAt(0, 1.05, 0);
    R.render(scene, cam); raf = requestAnimationFrame(loop);
  }
  return { focus(i) { sel = i; }, sync() { sync(); if (visible && !raf) raf = requestAnimationFrame(loop); } };
})();

/* ---------- start ---------- */
if (sb) {
  sb.auth.getSession().then(({ data }) => { me = data.session ? data.session.user : null; if (loaded) { renderAll(); runClassify(); } });
  sb.auth.onAuthStateChange((_ev, s) => { const was = isOwner(); me = s ? s.user : null; if (was !== isOwner() && loaded) { if ($('#f-sheet').open && cur) openSheet(cur.id); renderAll(); runClassify(); } });
}
applyHall();
}
