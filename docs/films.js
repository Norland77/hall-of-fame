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
const KIND = { film: 'Фільм', series: 'Серіал' };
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
let me = null, films = [], loaded = false, RT = {};
const rt = (f) => (f.imdb && RT[f.imdb]) || null;
const imdbN = (f) => (rt(f) && rt(f).imdb ? +rt(f).imdb : 0);
const votesTxt = (v) => { const n = parseInt(String(v || '').replace(/\D/g, ''), 10); if (!n) return ''; return n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' млн голосів' : n >= 1000 ? Math.round(n / 1000) + ' тис. голосів' : n + ' голосів'; };
async function loadRatings() {
  const ids = [...new Set(films.map((f) => f.imdb).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 40) {
    try { Object.assign(RT, await api('/mratings?ids=' + ids.slice(i, i + 40).join(','))); } catch (e) { console.error(e); }
  }
  if (ids.length) { renderAll(); if ($('#f-sheet').open && cur) openSheet(cur.id); }
}
const isOwner = () => !!me && (!CFG.OWNER_ID || me.id === CFG.OWNER_ID);

/* ---------- hall switch ---------- */
const hall = () => (location.hash === '#films' ? 'films' : 'games');
function applyHall() {
  const h = hall();
  document.body.classList.toggle('hall-films', h === 'films');
  for (const a of document.querySelectorAll('[data-hall]')) a.setAttribute('aria-current', a.dataset.hall === h ? 'page' : 'false');
  document.title = h === 'films' ? 'Кінозал слави' : 'Зал слави';
  window.dispatchEvent(new CustomEvent('hallchange', { detail: h }));
  if (h === 'films') { if (!loaded) load(); else { renderHero(); stage.sync(); } }
}
addEventListener('hashchange', applyHall);

/* ---------- data ---------- */
const complete = (f, v) => (f.kind === 'series' ? v.ss.length > 0 && v.ss.every(Boolean) : !!v.d);
const vDate = (f, v) => (f.kind === 'series' ? v.ss.filter(Boolean).sort().pop() || null : v.d || null);
function norm(f) {
  f.kind = f.kind === 'series' ? 'series' : 'film';
  f.views = Array.isArray(f.views) ? f.views : [];
  f.tags = Array.isArray(f.tags) ? f.tags : [];
  f.genres = Array.isArray(f.genres) ? f.genres : [];
  if (f.kind === 'series') { f.seasons = Math.max(1, Math.min(60, +f.seasons || 1)); for (const v of f.views) { v.ss = Array.isArray(v.ss) ? v.ss.slice(0, f.seasons) : []; while (v.ss.length < f.seasons) v.ss.push(null); } }
  if (!f.views.length) f.views.push(f.kind === 'series' ? { w: 'Netflix', lang: 'Дубляж', ss: Array(f.seasons).fill(null) } : { w: 'Netflix', lang: 'Дубляж', d: null });
  f.s = +f.s || 8; f.hue = +f.hue || 210;
  const last = f.views[f.views.length - 1];
  f.w = last.w; f.lang = last.lang;
  f.n = f.views.filter((v) => complete(f, v)).length;
  if (f.st === 'drop') { f.d = f.dropD || today(); f.lv = null; } else { f.st = 'done'; const ds = f.views.map((v) => vDate(f, v)).filter(Boolean).sort(); f.d = ds.pop() || today(); f.lv = f.n >= 3 ? 'full' : f.n === 2 ? 'dlc' : 'story'; }
  f.min = f.kind === 'film' && f.dur ? f.dur * Math.max(1, f.n) : 0;
  return f;
}
const DOC = ['plot', 't', 'kind', 'year', 'dir', 'dur', 'seasons', 'genres', 'imdb', 'poster', 'customCover', 'hue', 'st', 'pr', 'dropD', 's', 'tags', 'r', 'pinned', 'views'];
const toDoc = (f) => Object.fromEntries(DOC.map((k) => [k, f[k] ?? null]));
async function api(path, method = 'GET', body) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && sb) { const { data } = await sb.auth.getSession(); if (data.session) headers.Authorization = 'Bearer ' + data.session.access_token; }
  const r = await fetch(WORKER + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
async function save(f) {
  if (f.id) await api('/films/' + f.id, 'PUT', toDoc(f));
  else f.id = (await api('/films', 'POST', toDoc(f))).id;
}
async function load() {
  loaded = true;
  if (!WORKER) { $('#f-out').innerHTML = '<p class="empty">Не задано адресу Worker у config.js.</p>'; return; }
  $('#f-out').innerHTML = '<p class="empty">Завантажуємо колекцію…</p>';
  try { films = (await api('/films')).map(norm); }
  catch (e) { console.error(e); loaded = false; $('#f-out').innerHTML = '<p class="empty">Не вдалося завантажити фільми. Спробуй оновити сторінку.</p>'; return; }
  renderAll(); stage.sync();
  loadRatings();
}
function fail(e) { console.error(e); toast('Не вдалося зберегти: ' + (e && e.message ? e.message : 'помилка мережі')); load(); }
const ui = { st: 'done', kind: 'all', n: 'all', w: 'all', sort: 'score', view: 'grid', q: '', sel: 0 };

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
  x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '700 30px Manrope, sans-serif'; x.fillText(`${f.year || ''}${f.year ? ' · ' : ''}${KIND[f.kind]}`.toUpperCase(), 60, 92);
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
const meta = (f) => [KIND[f.kind], f.year, f.st === 'done' ? pl(Math.max(1, f.n)) : null].filter(Boolean).join(' · ');
const size = (f) => (f.kind === 'series' ? sl(f.seasons) : f.dur ? hm(f.dur) : '');

/* ---------- render ---------- */
function renderHero() {
  if (hall() !== 'films') return;
  const top = pantheon();
  if (!top.length) {
    $('#f-stage').hidden = true; $('#f-amb').style.backgroundImage = '';
    $('#f-info').innerHTML = `<div class="kick"><b>Пантеон</b></div><h1>${isOwner() ? 'Кінозал чекає на перший фільм' : 'Тут поки порожньо'}</h1><p class="lede">${isOwner() ? 'Додай фільм чи серіал, який переглянув, і три найкращі стануть сюди.' : 'Власник ще не додав жодного фільму.'}</p>${isOwner() ? '<div class="row"><button class="btn" type="button" data-fa="add">Додати перший фільм</button></div>' : ''}`;
    return;
  }
  $('#f-stage').hidden = false;
  ui.sel = Math.min(ui.sel, top.length - 1); const f = top[ui.sel];
  document.documentElement.style.setProperty('--h', f.hue);
  $('#f-amb').style.backgroundImage = `url("${cover(f)}")`;
  $('#f-info').innerHTML = `<div class="kick"><b>Пантеон · ${ROM[ui.sel]}</b>${f.pinned ? 'закріплено вручну' : 'за оцінкою'}</div>
<h1>${esc(f.t)}</h1>
<div class="row">${ring(f.s)}<div class="row"><span class="pill">${ICON.re}${pl(Math.max(1, f.n))}</span><span class="pill">${KIND[f.kind]}${f.year ? ' · ' + f.year : ''}</span>${f.dir ? `<span class="pill">${f.kind === 'series' ? 'автор' : 'реж.'} ${esc(f.dir)}</span>` : ''}${size(f) ? `<span class="pill">${size(f)}</span>` : ''}${imdbN(f) ? `<span class="pill">IMDb ${rt(f).imdb}</span>` : ''}</div></div>
${f.r ? `<p class="lede">${esc(f.r)}</p>` : ''}
<div class="row"><button class="btn" type="button" data-fopen="${f.id}">Відкрити картку</button>${isOwner() ? '<button class="btn gl" type="button" data-fa="add">Додати фільм</button>' : ''}</div>`;
  $('#f-dots').innerHTML = top.map((_, i) => `<i class="${i === ui.sel ? 'on' : ''}"></i>`).join('');
  stage.focus(ui.sel);
}
const seg = (id, items, key) => { $(id).innerHTML = items.map(([k, l]) => `<button type="button" data-fset="${key}:${k}" aria-pressed="${ui[key] === k}">${l}</button>`).join(''); };
function renderBar() {
  const c = (s) => films.filter((f) => f.st === s).length;
  seg('#f-segS', [['done', `Переглянуті <span style="opacity:.6">${c('done')}</span>`], ['drop', `Закинуті <span style="opacity:.6">${c('drop')}</span>`]], 'st');
  seg('#f-segK', [['all', 'Усе'], ['film', 'Фільми'], ['series', 'Серіали']], 'kind');
  seg('#f-segV', [['grid', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg><span class="vh">Сітка</span>'], ['list', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span class="vh">Список</span>']], 'view');
  $('#f-n').hidden = ui.st !== 'done';
  const ws = WH.filter((w) => films.some((f) => f.w === w));
  if (ui.w !== 'all' && !ws.includes(ui.w)) ui.w = 'all';
  $('#f-w').innerHTML = '<option value="all">Усі сервіси</option>' + ws.map((w) => `<option${w === ui.w ? ' selected' : ''}>${esc(w)}</option>`).join('');
}
function filtered() {
  const q = ui.q.trim().toLowerCase();
  const nOk = (f) => ui.n === 'all' || (ui.n === '4' ? f.n >= 4 : f.n === +ui.n);
  const list = films.filter((f) => f.st === ui.st && (ui.kind === 'all' || f.kind === ui.kind) && (ui.st !== 'done' || nOk(f)) && (ui.w === 'all' || f.w === ui.w) && (!q || f.t.toLowerCase().includes(q) || (f.dir || '').toLowerCase().includes(q)));
  const by = { score: (a, b) => b.s - a.s, date: (a, b) => b.d.localeCompare(a.d), views: (a, b) => b.n - a.n || b.s - a.s, imdb: (a, b) => imdbN(b) - imdbN(a) || b.s - a.s, year: (a, b) => (b.year || 0) - (a.year || 0), name: (a, b) => a.t.localeCompare(b.t, 'uk') };
  return list.sort(by[ui.sort]);
}
function renderList() {
  const list = filtered(); const top = pantheon();
  if (!list.length) { $('#f-out').innerHTML = `<p class="empty">${films.length ? 'Нічого не знайдено. Спробуй змінити фільтри або пошук.' : 'Колекція поки порожня.'}</p>`; return; }
  if (ui.view === 'grid') {
    $('#f-out').innerHTML = `<div class="grid">${list.map((f) => `<button type="button" class="card${f.st === 'drop' ? ' drop' : ''}" data-fopen="${f.id}" aria-label="${esc(f.t)}, оцінка ${f.s.toFixed(1)}">
<span class="cv"><img src="${esc(cover(f))}" alt="" loading="lazy">${f.st === 'drop' ? `<span class="badge">Кинув на ${f.pr}%</span>` : ''}${top.includes(f) ? `<span class="pin" title="У пантеоні">${ICON.pin}</span>` : ''}</span>
<span class="cm"><b>${esc(f.t)}</b><span class="s">${f.s.toFixed(1)}</span><small>${esc(meta(f))}</small></span>
${f.st === 'drop' ? `<span class="prog" aria-hidden="true"><i style="width:${f.pr}%"></i></span>` : ''}</button>`).join('')}</div>`;
  } else {
    $('#f-out').innerHTML = `<div class="list">${list.map((f) => `<button type="button" class="li" data-fopen="${f.id}"><img src="${esc(cover(f))}" alt="">
<span><span class="t">${esc(f.t)}</span><small>${esc([KIND[f.kind], f.year, f.dir].filter(Boolean).join(' · '))}</small></span>
<span class="hide">${imdbN(f) ? `IMDb ${rt(f).imdb}` : esc(f.w)}<small>${imdbN(f) ? esc(f.w) : esc(f.lang)}</small></span>
<span class="hide">${f.st === 'done' ? `${pl(Math.max(1, f.n))}<small>останній ${fmtD(f.d)}</small>` : `Кинув на ${f.pr}%<small>${fmtD(f.d)}</small>`}</span>
<span class="s">${f.s.toFixed(1)}</span></button>`).join('')}</div>`;
  }
}
function renderAll() { renderBar(); renderList(); renderHero(); }

/* ---------- detail sheet ---------- */
let cur = null, vEdit = null, armed = null;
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
  if (f.kind === 'film') {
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
  const f = films.find((x) => x.id === id); if (!f) return; if (cur !== f) { vEdit = null; armed = null; } cur = f;
  const own = isOwner(), top = pantheon(), rank = top.indexOf(f), lv = LV[f.lv];
  const views = f.views.map((v, vi) => [v, vi]).reverse();
  const facts = f.kind === 'film'
    ? [['Тривалість', f.dur ? hm(f.dur) : '—'], ['Разом у кріслі', f.min ? hm(f.min) : '—']]
    : [['Обсяг', sl(f.seasons)], ['Переглядів', f.n || '—']];
  facts.push(['Жанр', f.genres.length ? f.genres.join(', ') : '—'], ['Пантеон', rank >= 0 ? 'Місце ' + ROM[rank] : 'Ні']);
  const o = rt(f) || {};
  if (o.actors) facts.push(['У ролях', o.actors, 1]);
  if (o.awards) facts.push(['Нагороди', o.awards, 1]);
  if (o.box && f.kind === 'film') facts.push(['Касові збори (США)', o.box]);
  const plot = f.plot || o.plot;
  $('#f-shin').innerHTML = `<div class="shhead"><span class="cv"><img src="${esc(cover(f))}" alt="Постер ${esc(f.t)}"></span>
<div><h3>${esc(f.t)}</h3><div class="row" style="gap:8px">${ring(f.s, 'sm')}<span style="color:var(--mute);font-size:14px">${KIND[f.kind]}${f.year ? ' · ' + f.year : ''}${f.dir ? `<br>${f.kind === 'series' ? 'автор' : 'реж.'} ${esc(f.dir)}` : ''}</span></div></div></div>
${rates(f)}
${f.st === 'done' ? `<div class="lvl">${medal(f.lv, 44)}<div><b>${esc(lv.n)}</b><span>${esc(lv.d)}</span></div></div>
<div><p class="sec">${f.kind === 'series' ? 'Шлях до культового: перегляд зараховується, коли позначено всі сезони' : 'Шлях до культового: кожен повний перегляд — наступна медаль'}</p><div class="runb">${ladder(f)}</div></div>
<div><p class="sec">Перегляди</p><div style="display:flex;flex-direction:column;gap:8px">${views.map(([v, vi]) => viewBlock(f, v, vi)).join('')}</div>
${own ? `<div class="mini" id="f-mini" style="margin-top:10px"><label class="vh" for="fm-w">Де дивився</label><select class="sel" id="fm-w">${WH.map((w) => `<option${w === f.w ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select><label class="vh" for="fm-l">Мова</label><select class="sel" id="fm-l">${LANG.map((l) => `<option${l === f.lang ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><label class="vh" for="fm-d">${f.kind === 'series' ? 'Перший сезон переглянуто' : 'Дата перегляду'}</label><input class="sel" id="fm-d" type="date" value="${today()}"><button class="btn sm" type="button" data-fa="vadd">${f.kind === 'series' ? 'Почати новий перегляд (S1 позначено)' : 'Додати перегляд'}</button></div>` : ''}</div>`
  : `<div class="lvl" style="display:block"><b>Кинув на ${f.pr}%</b><span>${fmtD(f.d)} · ${esc(f.w)}</span><div class="prog" style="margin-top:10px"><i style="width:${f.pr}%"></i></div></div>`}
${plot ? `<div><p class="sec">Про що</p><p class="plot">${esc(plot)}</p></div>` : ''}
<div class="facts">${facts.map(([a, b, w]) => `<div${w ? ' class="wide"' : ''}><span>${a}</span><strong>${esc(b)}</strong></div>`).join('')}</div>
${f.tags.length ? `<div class="tags">${f.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
${f.r ? `<p class="quote">${esc(f.r)}</p>` : ''}
${own ? `<div class="acts"><button class="btn sm" type="button" data-fa="edit">Редагувати</button>${f.st === 'done' ? `<button class="btn sm gl" type="button" data-fa="view">+ Новий перегляд</button><button class="btn sm gl" type="button" data-fa="pin">${ICON.pin}${f.pinned ? 'Відкріпити з пантеону' : 'Закріпити в пантеоні'}</button>` : ''}<button class="btn sm gl" type="button" data-fa="cover">Свій постер</button>${f.customCover ? '<button class="btn sm gl" type="button" data-fa="uncover">Повернути автоматичний</button>' : ''}<button class="btn sm gl${armed === 'film' ? ' danger' : ''}" type="button" data-fa="del">${armed === 'film' ? 'Точно видалити?' : 'Видалити'}</button></div>` : ''}`;
  const d = $('#f-sheet'); if (!d.open) d.showModal();
}
function rates(f) {
  const o = rt(f); if (!o || (!o.imdb && !o.meta && !o.rt)) return '';
  const tile = (label, v, sub, c) => v ? `<div class="rate"><span><i style="background:${c}"></i>${label}</span><b>${esc(v)}</b><small>${esc(sub || '')}</small></div>` : '';
  const d = o.imdb ? Math.round((f.s - +o.imdb) * 10) / 10 : null;
  const cmp = d === null ? '' : Math.abs(d) < .3 ? `Твоя оцінка <b>${f.s.toFixed(1)}</b> майже збігається з IMDb` : `Твоя оцінка <b>${f.s.toFixed(1)}</b> — на ${Math.abs(d).toFixed(1).replace('.', ',')} ${d > 0 ? 'вища' : 'нижча'}, ніж на IMDb`;
  return `<div class="rates">${tile('IMDb', o.imdb, votesTxt(o.votes), '#F5C518')}${tile('Metascore', o.meta, 'критики', '#66CC33')}${tile('Rotten Tomatoes', o.rt, 'критики', '#FA320A')}</div>${cmp ? `<p class="delta">${cmp}</p>` : ''}`;
}
function afterChange(f, msg, ic) { norm(f); renderAll(); stage.sync(); openSheet(f.id); if (msg) toast(msg, ic || ''); }

/* ---------- add / edit form ---------- */
const F = $('#f-edf');
const chips = (name, opts, type = 'radio') => opts.map(([v, l]) => `<label><input type="${type}" name="${name}" value="${esc(v)}"><span>${esc(l)}</span></label>`).join('');
$('#fe-kind').innerHTML = chips('kind', [['film', 'Фільм'], ['series', 'Серіал']]);
$('#fe-st').innerHTML = chips('st', [['done', 'Переглянуто'], ['drop', 'Закинуто']]);
$('#fe-tg').innerHTML = chips('tags', TAGS.map((t) => [t, t]), 'checkbox');
F.w.innerHTML = WH.map((w) => `<option>${esc(w)}</option>`).join('');
F.lang.innerHTML = LANG.map((l) => `<option>${esc(l)}</option>`).join('');
F.s.addEventListener('input', () => { $('#fe-so').textContent = (+F.s.value).toFixed(1); });
F.pr.addEventListener('input', () => { $('#fe-pro').textContent = F.pr.value + '%'; });
let editing = null, picked = null;
function syncForm() {
  const series = F.kind.value === 'series', drop = F.st.value === 'drop';
  $('#fe-sw').hidden = !series;
  $('#fe-dw').hidden = drop || (series && !!editing);
  $('#fe-dl').textContent = series ? 'Коли додивився (усі сезони)' : 'Дата перегляду';
  $('#fe-drw').hidden = !drop; $('#fe-prw').hidden = !drop;
}
F.addEventListener('change', (e) => { if (e.target.name === 'kind' || e.target.name === 'st') syncForm(); });
function renderPick() {
  $('#fe-pick').innerHTML = picked ? `<div class="pk">${picked.poster ? `<img src="${esc(picked.poster)}" alt="">` : ''}<span>${esc(picked.name)}<small>${[picked.year, picked.dir, picked.dur ? hm(picked.dur) : picked.seasons ? sl(picked.seasons) : ''].filter(Boolean).map(esc).join(' · ') || 'дані з IMDb'}</small></span><button type="button" class="btn sm gl" data-fa="unpick">Прибрати</button></div>` : '';
}
let sugT = 0, sugReq = 0, sugList = [];
F.t.addEventListener('input', () => {
  clearTimeout(sugT); const v = F.t.value.trim();
  if (v.length < 2 || !WORKER) { $('#fe-sug').hidden = true; return; }
  sugT = setTimeout(async () => {
    const id = ++sugReq;
    try {
      const list = await api('/msearch?q=' + encodeURIComponent(v)); if (id !== sugReq) return;
      sugList = Array.isArray(list) ? list : [];
      $('#fe-sug').innerHTML = sugList.map((x, i) => `<button type="button" class="sg" data-fsug="${i}">${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<span><b>${esc(x.name)}</b><small>${[KIND[x.kind], x.year, x.stars].filter(Boolean).map(esc).join(' · ')}</small></span></button>`).join('');
      $('#fe-sug').hidden = !sugList.length;
    } catch (e) { $('#fe-sug').hidden = true; }
  }, 350);
});
async function pick(x) {
  picked = { imdb: x.id, name: x.name, year: x.year, kind: x.kind, poster: x.poster };
  F.t.value = x.name; F.kind.value = x.kind; if (x.year) F.year.value = x.year;
  $('#fe-sug').hidden = true; renderPick(); syncForm();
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
  picked = f && f.imdb ? { plot: f.plot, imdb: f.imdb, name: f.t, year: f.year, kind: f.kind, poster: f.poster, dir: f.dir, dur: f.dur, genres: f.genres, seasons: f.seasons } : null; renderPick();
  $('#fe-h').textContent = f ? 'Редагувати' : 'Додати фільм чи серіал'; $('#fe-ok').textContent = f ? 'Зберегти' : 'Внести в зал';
  const v = f || { t: '', kind: 'film', st: 'done', s: 8, tags: [], r: '', pr: 40, dropD: today(), seasons: 1, w: 'Netflix', lang: 'Дубляж' };
  const last = f ? f.views[f.views.length - 1] : null;
  F.t.value = v.t; F.kind.value = v.kind; F.st.value = v.st; F.s.value = v.s; F.r.value = v.r || ''; F.year.value = v.year || '';
  F.seasons.value = v.seasons || 1; F.w.value = v.w || 'Netflix'; F.lang.value = v.lang || 'Дубляж';
  F.d.value = last && last.d ? last.d : today(); F.dd.value = v.dropD || today(); F.pr.value = v.pr || 40;
  for (const c of F.querySelectorAll('[name=tags]')) c.checked = v.tags.includes(c.value);
  $('#fe-so').textContent = (+v.s).toFixed(1); $('#fe-pro').textContent = (v.pr || 40) + '%';
  syncForm(); if ($('#f-sheet').open && !f) $('#f-sheet').close(); $('#f-ed').showModal(); F.t.focus();
}
F.addEventListener('submit', async (e) => {
  e.preventDefault(); if (!isOwner()) return;
  const t = F.t.value.trim(); if (!t) { $('#fe-err').textContent = 'Вкажи назву.'; F.t.focus(); return; }
  const kind = F.kind.value, st = F.st.value, seasons = Math.max(1, Math.min(60, parseInt(F.seasons.value, 10) || 1));
  const year = parseInt(F.year.value, 10);
  let hue = 0; for (const ch of t) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const data = { plot: picked ? picked.plot || null : null, t, kind, st, s: +F.s.value, r: F.r.value.trim(), year: year > 1870 && year < 2100 ? year : null, seasons: kind === 'series' ? seasons : null, pr: +F.pr.value, dropD: st === 'drop' ? (F.dd.value || today()) : null, tags: [...F.querySelectorAll('[name=tags]:checked')].map((c) => c.value), imdb: picked ? picked.imdb : null, poster: picked ? picked.poster : null, dir: picked ? picked.dir || null : null, dur: picked ? picked.dur || null : null, genres: picked ? picked.genres || [] : [] };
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
      if (kind === 'film' && st === 'done') last.d = date;
      if (st === 'drop') f.pinned = false;
      norm(f); await save(f);
    } else {
      const view = kind === 'series' ? { w: F.w.value, lang: F.lang.value, ss: Array(seasons).fill(st === 'done' ? date : null) } : { w: F.w.value, lang: F.lang.value, d: st === 'done' ? date : null };
      f = norm({ id: null, hue, pinned: false, customCover: null, ...data, views: [view] });
      await save(f); films.push(f);
    }
  } catch (err) { btn.disabled = false; if (snap) Object.assign(editing, JSON.parse(snap)); $('#fe-err').textContent = 'Не вдалося зберегти: ' + (err.message || 'помилка мережі'); return; }
  btn.disabled = false; $('#f-ed').close();
  ui.st = f.st; ui.q = ''; $('#f-q').value = '';
  const after = pantheon(); const inP = after.map((x) => x.id).join() !== before && after.includes(f);
  if (inP) ui.sel = after.indexOf(f);
  renderAll(); stage.sync();
  if (wasEditing) openSheet(f.id);
  toast(inP ? `${f.t} — у пантеоні, місце ${ROM[after.indexOf(f)]}` : wasEditing ? 'Зміни збережено' : f.st === 'drop' ? `${f.t} — у закинутих` : `${f.t} внесено в зал`, inP ? medal('full', 22) : '');
  if (f.imdb && !RT[f.imdb]) loadRatings();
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
const OWN = new Set(['add', 'edit', 'pin', 'view', 'vadd', 'vdate', 'vsave', 'vclear', 'vdel', 'cover', 'uncover', 'del', 'export']);
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-fa],[data-fset],[data-fopen],[data-fsug]'); if (!b) return;
  if (b.dataset.fset) { const [k, v] = b.dataset.fset.split(':'); ui[k] = v; renderBar(); renderList(); return; }
  if (b.dataset.fopen) { openSheet(+b.dataset.fopen); return; }
  if (b.dataset.fsug) { const x = sugList[+b.dataset.fsug]; if (x) pick(x); return; }
  const a = b.dataset.fa;
  if (OWN.has(a) && !isOwner()) return;
  if (a !== 'del' && a !== 'vdel') armed = null;
  const f = cur;
  if (a === 'add') openEd();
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
    films.splice(films.indexOf(f), 1); cur = null; $('#f-sheet').close(); ui.sel = 0; renderAll(); stage.sync(); toast(`${f.t} видалено`);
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
for (const d of [$('#f-sheet'), $('#f-ed')]) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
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
    const img = new Image(); img.crossOrigin = 'anonymous'; img.onerror = () => res(null); img.onload = () => { const t = new T.Texture(img); t.encoding = T.sRGBEncoding; t.anisotropy = R.capabilities.getMaxAnisotropy(); t.needsUpdate = true; f._tex = t; res(t); }; img.src = cover(f);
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
  sb.auth.getSession().then(({ data }) => { me = data.session ? data.session.user : null; if (loaded) renderAll(); });
  sb.auth.onAuthStateChange((_ev, s) => { const was = isOwner(); me = s ? s.user : null; if (was !== isOwner() && loaded) { if ($('#f-sheet').open && cur) openSheet(cur.id); renderAll(); } });
}
applyHall();
}
