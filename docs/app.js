/* Зал слави — логіка сторінки. Дані: Supabase, обкладинки: IGDB через Cloudflare Worker. */
{
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtD = (iso) => { const [y, m, d] = String(iso).split('-'); return d ? `${d}.${m}.${y}` : ''; };
const today = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
const PLATS = ['PC', 'PS5', 'PS4', 'PS2', 'Switch', 'Steam Deck', 'GBA', 'Xbox', 'Інша'];
const LV = { story: { n: 'Сюжет', d: 'Пройдено основну історію', m: 'mB', c: 'var(--bronze)' }, dlc: { n: 'Сюжет + DLC', d: 'Основна гра і всі доповнення', m: 'mS', c: 'var(--silver)' }, full: { n: '100%', d: 'Усе зібрано, усі досягнення', m: 'mG', c: 'var(--gold)' } };
const DF = { easy: 'Легка', normal: 'Нормальна', hard: 'Складна', max: 'Максимальна' };
const TAGS = ['Улюблене', 'Шедевр саундтреку', 'Плакав у фіналі', 'Перепройду', 'Ностальгія', 'Хардкор'];
const STEPS = ['story', 'dlc', 'full'];
const SN = { story: 'Сюжет', dlc: 'DLC', full: '100%' };
function norm(g) {
  if (!g.runs.length) g.runs.push({ id: null, p: 'PC', h: 0, ms: { story: null, dlc: null, full: null } });
  const last = g.runs[g.runs.length - 1];
  g.p = last.p; g.h = g.runs.reduce((a, r) => a + (r.h || 0), 0);
  if (g.st === 'done') {
    const all = g.runs.flatMap((r) => Object.values(r.ms).filter(Boolean)).sort();
    g.d = all[all.length - 1] || today();
    g.lv = g.runs.some((r) => r.ms.full) ? 'full' : g.runs.some((r) => r.ms.dlc) ? 'dlc' : 'story';
  } else { g.d = g.dropD || today(); g.lv = null; }
  return g;
}

/* ---------- Supabase ---------- */
const CFG = window.HOF_CONFIG || {};
const WORKER = String(CFG.WORKER_URL || '').replace(/\/+$/, '');
const CONFIGURED = /^https:\/\/.+/.test(CFG.SUPABASE_URL || '') && !!CFG.SUPABASE_KEY && !/ТВІЙ|ВСТАВ/.test(CFG.SUPABASE_URL + CFG.SUPABASE_KEY);
const SB_URL = String(CFG.SUPABASE_URL || '').trim().replace(/\/(rest|auth)\/v1\/?.*$/, '').replace(/\/+$/, '');
const sb = CONFIGURED && window.supabase ? window.supabase.createClient(SB_URL, String(CFG.SUPABASE_KEY).trim()) : null;
window.HOF_SB = sb;
let games = [];
let GI = {};
const GENRE = { 'Role-playing (RPG)': 'RPG', 'Turn-based strategy (TBS)': 'покрокова стратегія', 'Real Time Strategy (RTS)': 'стратегія в реальному часі', Adventure: 'пригоди', Shooter: 'шутер', Platform: 'платформер', Puzzle: 'головоломка', Racing: 'перегони', Simulator: 'симулятор', Strategy: 'стратегія', Fighting: 'файтинг', Indie: 'інді', "Hack and slash/Beat 'em up": 'слешер', Sport: 'спорт', Arcade: 'аркада', Music: 'музична', Tactical: 'тактика', 'Visual Novel': 'візуальна новела', 'Card & Board Game': 'карткова', 'Point-and-click': 'квест', 'Quiz/Trivia': 'вікторина', Pinball: 'пінбол' };
const gi = (g) => (g.igdbId && GI[g.igdbId]) || null;
const hrs = (x) => (x < 10 ? String(x).replace('.', ',') : Math.round(x)) + ' год';
const kN = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',') + ' тис.' : String(n));
const diffTxt = (mine, other, who) => { const d = Math.round((mine - other) * 10) / 10; return Math.abs(d) < .3 ? `Твоя оцінка <b>${mine.toFixed(1)}</b> майже збігається з ${who}` : `Твоя оцінка <b>${mine.toFixed(1)}</b> — на ${Math.abs(d).toFixed(1).replace('.', ',')} ${d > 0 ? 'вища' : 'нижча'}, ніж ${who}`; };
async function loadInfo() {
  const ids = [...new Set(games.map((g) => g.igdbId).filter(Boolean))];
  if (!ids.length || !WORKER) return;
  try { const r = await fetch(`${WORKER}/ginfo?ids=${ids.join(',')}`); if (r.ok) { GI = await r.json(); renderAll(); if ($('#sheet').open && cur) openSheet(cur.id); } } catch (e) { console.error(e); }
}
let me = null;
const isOwner = () => !!me && (!CFG.OWNER_ID || me.id === CFG.OWNER_ID);
const runFromDb = (r) => ({ id: r.id, p: r.platform, h: r.hours, ms: { story: r.story_at, dlc: r.dlc_at, full: r.full_at } });
const fromDb = (row) => norm({ id: row.id, t: row.title, hue: row.hue, st: row.status, pr: row.drop_progress ?? 40, dropD: row.drop_date, diff: row.difficulty, ach: row.ach_total ? [row.ach_got || 0, row.ach_total] : null, s: +row.score, tags: row.tags || [], r: row.review || '', noDlc: row.no_dlc, pinned: row.pinned, igdbId: row.igdb_id, igdbCover: row.igdb_cover, customCover: row.custom_cover, year: row.release_year, runs: (row.runs || []).sort((a, b) => a.id - b.id).map(runFromDb) });
const gameToDb = (g) => ({ title: g.t, hue: g.hue, status: g.st, drop_progress: g.st === 'drop' ? g.pr : null, drop_date: g.st === 'drop' ? g.dropD : null, difficulty: g.diff, ach_got: g.ach ? g.ach[0] : null, ach_total: g.ach ? g.ach[1] : null, score: g.s, tags: g.tags, review: g.r || null, no_dlc: !!g.noDlc, pinned: !!g.pinned, igdb_id: g.igdbId || null, igdb_cover: g.igdbCover || null, custom_cover: g.customCover || null, release_year: g.year || null });
const runToDb = (r) => ({ platform: r.p, hours: r.h || 0, story_at: r.ms.story, dlc_at: r.ms.dlc, full_at: r.ms.full });
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
async function loadGames() {
  let req = sb.from('games').select('*, runs(*)').order('id');
  if (CFG.OWNER_ID) req = req.eq('owner', CFG.OWNER_ID);
  games = (await q(req)).map(fromDb);
}
async function dbSaveRun(g, r) {
  if (r.id) await q(sb.from('runs').update(runToDb(r)).eq('id', r.id));
  else r.id = (await q(sb.from('runs').insert({ ...runToDb(r), game_id: g.id }).select('id').single())).id;
}
async function dbSaveGame(g, isNew) {
  if (isNew) g.id = (await q(sb.from('games').insert(gameToDb(g)).select('id').single())).id;
  else await q(sb.from('games').update(gameToDb(g)).eq('id', g.id));
  await dbSaveRun(g, g.runs[g.runs.length - 1]);
}
async function resync() { try { await loadGames(); renderAll(); stage.sync(); } catch (e) { console.error(e); } }
function fail(e) { console.error(e); toast('Не вдалося зберегти: ' + (e && e.message ? e.message : 'помилка мережі')); resync(); }
const ui = { st: 'done', lv: 'all', plat: 'all', sort: 'score', view: 'grid', q: '', sel: 0 };

/* ---------- generative covers ---------- */
function rng(seed) { let s = seed * 9301 + 49297; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); }
let grainTile;
function grain() {
  if (grainTile) return grainTile;
  const k = document.createElement('canvas'); k.width = k.height = 256; const x = k.getContext('2d'); const im = x.createImageData(256, 256);
  for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 22; }
  x.putImageData(im, 0, 0); return (grainTile = k);
}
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
function genCover(g) {
  const W = 900, H = 1200; const k = document.createElement('canvas'); k.width = W; k.height = H; const x = k.getContext('2d');
  const r = rng(g.id * 7 + g.t.length); const h = g.hue; const hs = (dh, s, l, a = 1) => `hsla(${(h + dh + 360) % 360},${s}%,${l}%,${a})`;
  x.fillStyle = hs(0, 45, 12); x.fillRect(0, 0, W, H);
  x.filter = 'blur(70px)';
  for (const [dh, s, l, cx, cy, rad] of [[0, 70, 45, .2, .15, .7], [40, 75, 50, .85, .3, .6], [-50, 60, 30, .3, .8, .7], [180, 50, 55, .9, .9, .35]]) {
    const gx = x.createRadialGradient(cx * W, cy * H, 0, cx * W, cy * H, rad * W); gx.addColorStop(0, hs(dh, s, l, .95)); gx.addColorStop(1, hs(dh, s, l, 0)); x.fillStyle = gx; x.fillRect(0, 0, W, H);
  }
  x.filter = 'none';
  const style = g.id % 5;
  if (style === 0) {
    const cx = W * (.55 + r() * .2), cy = H * .34, R = W * .26;
    const glow = x.createRadialGradient(cx, cy, R * .8, cx, cy, R * 2.2); glow.addColorStop(0, hs(30, 90, 70, .5)); glow.addColorStop(1, hs(30, 90, 70, 0)); x.fillStyle = glow; x.fillRect(0, 0, W, H);
    const sun = x.createLinearGradient(0, cy - R, 0, cy + R); sun.addColorStop(0, hs(45, 95, 82)); sun.addColorStop(1, hs(10, 85, 55)); x.fillStyle = sun; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
    for (let layer = 0; layer < 4; layer++) {
      const base = H * (.5 + layer * .1); x.beginPath(); x.moveTo(0, H); let px = 0; x.lineTo(0, base);
      while (px < W) { px += 40 + r() * 90; x.lineTo(px, base - r() * (180 - layer * 30)); }
      x.lineTo(W, H); x.closePath(); x.fillStyle = hs(-20 + layer * 6, 45, 22 - layer * 4, .92); x.fill();
    }
  } else if (style === 1) {
    const cx = W * .5, cy = H * .38;
    x.lineWidth = 2; for (let i = 0; i < 14; i++) { x.strokeStyle = hs(20 + i * 4, 70, 75, .12 + i * .015); x.beginPath(); x.ellipse(cx, cy, 120 + i * 34, (120 + i * 34) * .38, -.35, 0, 7); x.stroke(); }
    const pl = x.createRadialGradient(cx - 70, cy - 80, 10, cx, cy, 230); pl.addColorStop(0, hs(40, 80, 80)); pl.addColorStop(.5, hs(10, 65, 45)); pl.addColorStop(1, hs(-30, 60, 12)); x.fillStyle = pl; x.beginPath(); x.arc(cx, cy, 210, 0, 7); x.fill();
    for (let i = 0; i < 120; i++) { x.fillStyle = `rgba(255,255,255,${r() * .7})`; x.fillRect(r() * W, r() * H * .9, 2, 2); }
  } else if (style === 2) {
    for (let i = 0; i < 9; i++) {
      const y0 = H * (.25 + i * .075), amp = 30 + r() * 50, f = .004 + r() * .004, ph = r() * 6;
      x.beginPath(); x.moveTo(0, H); for (let px = 0; px <= W; px += 10) x.lineTo(px, y0 + Math.sin(px * f + ph) * amp); x.lineTo(W, H); x.closePath();
      const wg = x.createLinearGradient(0, y0 - amp, 0, H); wg.addColorStop(0, hs(i * 9 - 20, 70, 60 - i * 4, .55)); wg.addColorStop(1, hs(i * 9 - 20, 60, 10, .2)); x.fillStyle = wg; x.fill();
    }
  } else if (style === 3) {
    const aw = W * .44, ah = H * .6, ax = (W - aw) / 2, ay = H * .14;
    const lg = x.createRadialGradient(W / 2, ay + ah * .4, 10, W / 2, ay + ah * .4, W * .7); lg.addColorStop(0, hs(30, 90, 75, .55)); lg.addColorStop(1, hs(30, 90, 60, 0)); x.fillStyle = lg; x.fillRect(0, 0, W, H);
    x.beginPath(); x.moveTo(ax, ay + ah); x.lineTo(ax, ay + aw / 2); x.arc(W / 2, ay + aw / 2, aw / 2, Math.PI, 0); x.lineTo(ax + aw, ay + ah); x.closePath();
    const ag = x.createLinearGradient(0, ay, 0, ay + ah); ag.addColorStop(0, hs(40, 95, 85)); ag.addColorStop(1, hs(10, 80, 50)); x.fillStyle = ag; x.fill();
    x.fillStyle = hs(-40, 40, 8); x.fillRect(W / 2 - 10, ay + ah - 70, 20, 70); x.beginPath(); x.arc(W / 2, ay + ah - 84, 13, 0, 7); x.fill();
    x.fillStyle = hs(-30, 40, 9); x.fillRect(0, ay + ah, W, H - ay - ah);
  } else {
    for (let i = 0; i < 26; i++) {
      x.beginPath(); const cx = r() * W, cy = r() * H * .8, s = 80 + r() * 260; x.moveTo(cx, cy - s); x.lineTo(cx + s * (.4 + r() * .5), cy + s * .3); x.lineTo(cx - s * (.4 + r() * .5), cy + s * (.2 + r() * .5)); x.closePath();
      x.fillStyle = hs(r() * 80 - 40, 70, 40 + r() * 35, .18 + r() * .3); x.fill();
    }
  }
  const sh = x.createLinearGradient(0, H * .5, 0, H); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.82)'); x.fillStyle = sh; x.fillRect(0, H * .5, W, H * .5);
  const vg = x.createRadialGradient(W / 2, H / 2, W * .4, W / 2, H / 2, W * .95); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.45)'); x.fillStyle = vg; x.fillRect(0, 0, W, H);
  x.fillStyle = x.createPattern(grain(), 'repeat'); x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '700 30px Manrope, sans-serif'; x.fillText(g.p.toUpperCase(), 60, 92);
  x.fillStyle = 'rgba(255,255,255,.5)'; x.fillRect(60, 112, 46, 3);
  const { size, lines } = fitTitle(x, g.t, W - 120, 3, 112);
  x.fillStyle = '#FFFFFF'; x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 24;
  lines.forEach((l, i) => x.fillText(l, 58, H - 70 - (lines.length - 1 - i) * size * 1.02));
  x.shadowBlur = 0;
  return k;
}
const cover = (g) => g.customCover || (g.igdbCover && WORKER ? `${WORKER}/img/${g.igdbCover}` : (g._img || (g._img = genCover(g).toDataURL('image/jpeg', .9))));

/* ---------- small pieces ---------- */
const medal = (lv, sz = 22) => { const L = LV[lv]; if (!L) return ''; return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 1h4l2 6H9z" fill="#6B7280"/><path d="M17 1h-4l-2 6h4z" fill="#9CA3AF"/><circle cx="12" cy="15" r="8" fill="url(#${L.m})"/><circle cx="12" cy="15" r="5.4" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1.2"/><path d="M12 11.6l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z" fill="rgba(0,0,0,.28)"/></svg>`; };
const ring = (s, cls = '') => `<span class="ring ${cls}" style="--v:${s * 10}"><b>${s.toFixed(1)}</b></span>`;
const pantheon = () => { const done = games.filter((g) => g.st === 'done'); const pin = done.filter((g) => g.pinned).sort((a, b) => b.s - a.s); const rest = done.filter((g) => !g.pinned).sort((a, b) => b.s - a.s || b.d.localeCompare(a.d)); return [...pin, ...rest].slice(0, 3); };
const ROM = ['I', 'II', 'III'];
const icon = { pin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z"/></svg>' };

/* ---------- render ---------- */
function renderHero() {
  const top = pantheon();
  if (!top.length) {
    $('#stage').hidden = true; $('#amb').style.backgroundImage = '';
    $('#info').innerHTML = `<div class="kick"><b>Пантеон</b></div><h1>${isOwner() ? 'Зал чекає на першу гру' : 'Тут поки порожньо'}</h1><p class="lede">${isOwner() ? 'Додай гру, яку пройшов, і три найкращі стануть сюди.' : sb ? 'Власник залу ще не додав жодної гри.' : 'Заповни config.js: адресу Supabase, ключ і адресу Worker. Інструкція — у README.'}</p>${isOwner() ? '<div class="row"><button class="btn" type="button" data-act="add">Додати першу гру</button></div>' : ''}`;
    return;
  }
  $('#stage').hidden = false;
  ui.sel = Math.min(ui.sel, top.length - 1); const g = top[ui.sel];
  document.documentElement.style.setProperty('--h', g.hue);
  $('#amb').style.backgroundImage = `url(${cover(g)})`;
  const lv = g.lv && LV[g.lv];
  $('#info').innerHTML = `<div class="kick"><b>Пантеон · ${ROM[ui.sel]}</b>${g.pinned ? 'закріплено вручну' : 'за оцінкою'}</div>
<h1>${esc(g.t)}</h1>
<div class="row">${ring(g.s)}<div class="row"><span class="pill">${medal(g.lv, 18)}${lv ? esc(lv.n) : ''}</span><span class="pill">${esc(g.p)}</span>${gi(g) && gi(g).critics ? `<span class="pill">Критики ${gi(g).critics}</span>` : ''}<span class="pill">${g.h} год</span>${g.diff === 'max' || g.diff === 'hard' ? `<span class="pill">${DF[g.diff]} складність</span>` : ''}</div></div>
${g.r ? `<p class="lede">${esc(g.r)}</p>` : ''}
<div class="row"><button class="btn" type="button" data-open="${g.id}">Відкрити картку</button>${isOwner() ? '<button class="btn gl" type="button" data-act="add">Додати гру</button>' : ''}</div>`;
  $('#dots').innerHTML = top.map((_, i) => `<i class="${i === ui.sel ? 'on' : ''}"></i>`).join('');
  stage.focus(ui.sel);
}
function renderBar() {
  const n = (s) => games.filter((g) => g.st === s).length;
  $('#segS').innerHTML = [['done', 'Пройдені', n('done')], ['drop', 'Закинуті', n('drop')]].map(([k, l, c]) => `<button type="button" data-st="${k}" aria-pressed="${ui.st === k}">${l} <span style="opacity:.6">${c}</span></button>`).join('');
  $('#segL').hidden = ui.st !== 'done';
  $('#segL').innerHTML = [['all', 'Усі', ''], ['story', 'Сюжет', 'story'], ['dlc', '+DLC', 'dlc'], ['full', '100%', 'full']].map(([k, l, m]) => `<button type="button" data-lv="${k}" aria-pressed="${ui.lv === k}">${m ? medal(m, 18) : ''}${l}</button>`).join('');
  const ps = PLATS.filter((p) => games.some((g) => g.p === p));
  if (ui.plat !== 'all' && !ps.includes(ui.plat)) ui.plat = 'all';
  $('#plat').innerHTML = `<option value="all">Усі платформи</option>` + ps.map((p) => `<option${p === ui.plat ? ' selected' : ''}>${esc(p)}</option>`).join('');
  $('#segV').innerHTML = [['grid', 'Сітка', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>'], ['list', 'Список', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>']].map(([k, l, ic]) => `<button type="button" data-view="${k}" aria-pressed="${ui.view === k}" aria-label="${l}">${ic}</button>`).join('');
}
function filtered() {
  const q = ui.q.trim().toLowerCase();
  const list = games.filter((g) => g.st === ui.st && (ui.st !== 'done' || ui.lv === 'all' || g.lv === ui.lv) && (ui.plat === 'all' || g.p === ui.plat) && (!q || g.t.toLowerCase().includes(q)));
  const by = { score: (a, b) => b.s - a.s, date: (a, b) => b.d.localeCompare(a.d), hours: (a, b) => b.h - a.h, critics: (a, b) => ((gi(b) || {}).critics || 0) - ((gi(a) || {}).critics || 0) || b.s - a.s, name: (a, b) => a.t.localeCompare(b.t, 'uk') };
  return list.sort(by[ui.sort]);
}
function renderList() {
  const list = filtered(); const top = pantheon();
  if (!list.length) { $('#out').innerHTML = '<p class="empty">Нічого не знайдено. Спробуй змінити фільтри або пошук.</p>'; return; }
  if (ui.view === 'grid') {
    $('#out').innerHTML = `<div class="grid">${list.map((g) => `<button type="button" class="card${g.st === 'drop' ? ' drop' : ''}" data-open="${g.id}" aria-label="${esc(g.t)}, ${esc(g.p)}, оцінка ${g.s.toFixed(1)}">
<span class="cv"><img src="${cover(g)}" alt="" loading="lazy">${g.st === 'done' ? `<span class="badge">${medal(g.lv, 20)}${esc(LV[g.lv].n)}</span>` : `<span class="badge">Кинув на ${g.pr}%</span>`}${top.includes(g) ? `<span class="pin" title="У пантеоні">${icon.pin}</span>` : ''}</span>
<span class="cm"><b>${esc(g.t)}</b><span class="s">${g.s.toFixed(1)}</span><small>${esc(g.p)} · ${g.d.slice(0, 4)} · ${g.h} год</small></span>
${g.st === 'drop' ? `<span class="prog" aria-hidden="true"><i style="width:${g.pr}%"></i></span>` : ''}</button>`).join('')}</div>`;
  } else {
    $('#out').innerHTML = `<div class="list">${list.map((g) => `<button type="button" class="li" data-open="${g.id}"><img src="${cover(g)}" alt="">
<span><span class="t">${esc(g.t)}</span><small>${esc(g.p)} · ${fmtD(g.d)}</small></span>
<span class="hide">${g.st === 'done' ? `<span class="row" style="gap:4px" aria-label="Етапи: ${esc(LV[g.lv].n)}">${miniSteps(g)}</span><small>${esc(LV[g.lv].n)} · ${DF[g.diff]}</small>` : `Кинув на ${g.pr}%<small>${g.h} год</small>`}</span>
<span class="hide">${g.ach ? `${g.ach[0]} / ${g.ach[1]}<span class="prog" style="margin-top:6px"><i style="width:${Math.round(g.ach[0] / Math.max(1, g.ach[1]) * 100)}%"></i></span>` : '<small>Без досягнень</small>'}</span>
<span class="s">${g.s.toFixed(1)}</span></button>`).join('')}</div>`;
  }
}
function miniSteps(g) { return STEPS.filter((k) => !(k === 'dlc' && g.noDlc)).map((k) => `<span style="display:inline-flex;opacity:${g.runs.some((r) => r.ms[k]) ? 1 : .2}">${medal(k, 20)}</span>`).join(''); }
function renderAll() { renderBar(); renderList(); renderHero(); }

/* ---------- detail sheet ---------- */
let cur = null, msEdit = null, armed = null;
function stepper(g, r, ri) {
  const own = isOwner();
  return `<ol class="steps">${STEPS.map((k) => {
    const skip = k === 'dlc' && g.noDlc, d = r.ms[k];
    const ctl = skip ? '<small>Немає DLC</small>' : own ? `<button type="button" class="sd" data-act="ms" data-run="${ri}" data-k="${k}" aria-label="${SN[k]}: ${d ? 'змінити дату ' + fmtD(d) : 'позначити'}">${d ? fmtD(d) : 'Позначити'}</button>` : `<small>${d ? fmtD(d) : '—'}</small>`;
    return `<li class="step ${skip ? 'skip' : d ? 'done' : 'todo'}"><span class="dot">${d && !skip ? medal(k, 32) : '<i></i>'}</span><span class="sl">${SN[k]}</span>${ctl}</li>`;
  }).join('')}</ol>`;
}
function runBlock(g, r, ri) {
  const n = g.runs.length, last = ri === n - 1;
  const ed = msEdit && msEdit.run === ri ? `<div class="mse"><label for="ms-d">${SN[msEdit.k]} — дата</label><input class="sel" type="date" id="ms-d" value="${r.ms[msEdit.k] || today()}"><div class="acts"><button class="btn sm" type="button" data-act="mssave">${r.ms[msEdit.k] ? 'Зберегти дату' : 'Позначити'}</button>${r.ms[msEdit.k] && msEdit.k !== 'story' ? '<button class="btn sm gl" type="button" data-act="msclear">Прибрати позначку</button>' : ''}<button class="btn sm gl" type="button" data-act="mscancel">Скасувати</button></div></div>` : '';
  const del = isOwner() && n > 1 ? `<button type="button" class="del${armed === 'run:' + ri ? ' danger' : ''}" data-act="delrun" data-run="${ri}">${armed === 'run:' + ri ? 'Точно видалити?' : 'Видалити'}</button>` : '';
  return `<div class="runb"><div class="runh"><b>${n > 1 ? `Проходження ${ri + 1}` : 'Проходження'} · ${esc(r.p)}</b><span class="row" style="gap:10px"><small>${r.h} год${last && n > 1 ? ' · останнє' : ''}</small>${del}</span></div>${stepper(g, r, ri)}${ed}</div>`;
}
function openSheet(id) {
  const g = games.find((x) => x.id === id); if (!g) return; if (cur !== g) { msEdit = null; armed = null; } cur = g;
  const own = isOwner();
  const top = pantheon(); const rank = top.indexOf(g); const lv = LV[g.lv];
  const achP = g.ach ? Math.round(g.ach[0] / Math.max(1, g.ach[1]) * 100) : 0;
  const runs = g.runs.map((r, ri) => [r, ri]).reverse();
  $('#shin').innerHTML = `<div class="shhead"><span class="cv" id="shcv"><img src="${esc(cover(g))}" alt="Обкладинка ${esc(g.t)}"></span>
<div><h3>${esc(g.t)}</h3><div class="row" style="gap:8px">${ring(g.s, 'sm')}<span style="color:var(--mute);font-size:14px">${esc(g.p)}${g.year ? ' · ' + g.year : ''}<br>${g.st === 'done' ? 'Останній етап' : 'Закинуто'} ${fmtD(g.d)}</span></div></div></div>
${rates(g)}
${g.st === 'done' ? `<div class="lvl">${medal(g.lv, 44)}<div><b>${esc(lv.n)}</b><span>${esc(lv.d)}</span></div></div>` : `<div class="lvl" style="display:block"><b>Кинув на ${g.pr}%</b><span>${g.h} год награно</span><div class="prog" style="margin-top:10px"><i style="width:${g.pr}%"></i></div></div>`}
${g.st === 'done' ? `<div><p class="sec">${own ? 'Етапи — познач, коли пройшов сюжет, DLC і добив на 100%' : 'Етапи проходження'}</p><div style="display:flex;flex-direction:column;gap:10px">${runs.map(([r, ri]) => runBlock(g, r, ri)).join('')}</div>
${own ? `<div class="mini" id="mini" style="margin-top:10px"><label class="vh" for="m-p">Платформа</label><select class="sel" id="m-p">${PLATS.map((p) => `<option${p === g.p ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select><label class="vh" for="m-h">Годин</label><input class="sel" id="m-h" type="number" min="0" placeholder="Годин" inputmode="numeric"><label class="vh" for="m-d">Сюжет пройдено</label><input class="sel" id="m-d" type="date" value="${today()}"><button class="btn sm" type="button" data-act="saverun">Додати нове проходження</button></div>` : ''}</div>` : ''}
${ttbBlock(g)}
<div class="facts"><div><span>Час усього</span><strong>${g.h} год</strong></div><div><span>Складність</span><strong>${DF[g.diff]}</strong></div>
<div><span>Досягнення</span><strong>${g.ach ? `${g.ach[0]} / ${g.ach[1]}` : '—'}</strong>${g.ach ? `<div class="prog" style="margin-top:8px"><i style="width:${achP}%"></i></div>` : ''}</div>
<div><span>Пантеон</span><strong>${rank >= 0 ? 'Місце ' + ROM[rank] : 'Ні'}</strong></div>${gi(g) && gi(g).dev.length ? `<div><span>Розробник</span><strong>${esc(gi(g).dev.join(', '))}</strong></div>` : ''}${gi(g) && gi(g).genres.length ? `<div><span>Жанр</span><strong>${esc(gi(g).genres.map((x) => GENRE[x] || x).join(', '))}</strong></div>` : ''}</div>
${g.tags.length ? `<div class="tags">${g.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
${g.r ? `<p class="quote">${esc(g.r)}</p>` : ''}
${own ? `<div class="acts"><button class="btn sm" type="button" data-act="edit">Редагувати</button>${g.st === 'done' ? `<button class="btn sm gl" type="button" data-act="pin">${icon.pin}${g.pinned ? 'Відкріпити з пантеону' : 'Закріпити в пантеоні'}</button><button class="btn sm gl" type="button" data-act="run">+ Нове проходження</button>` : ''}<button class="btn sm gl" type="button" data-act="cover">Своя обкладинка</button>${g.customCover ? '<button class="btn sm gl" type="button" data-act="uncover">Повернути автоматичну</button>' : ''}<button class="btn sm gl${armed === 'game' ? ' danger' : ''}" type="button" data-act="delgame">${armed === 'game' ? 'Точно видалити гру?' : 'Видалити гру'}</button></div>` : ''}`;
  const d = $('#sheet'); if (!d.open) d.showModal();
  const cv = $('#shcv');
  if (!RM) { cv.onpointermove = (e) => { const r = cv.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5; cv.style.setProperty('--ry', px * 22 + 'deg'); cv.style.setProperty('--rx', -py * 16 + 'deg'); cv.style.setProperty('--gx', (px + .5) * 100 + '%'); cv.style.setProperty('--gy', (py + .5) * 100 + '%'); }; cv.onpointerleave = () => { cv.style.removeProperty('--rx'); cv.style.removeProperty('--ry'); }; }
}
function rates(g) {
  const x = gi(g); if (!x || (!x.critics && !x.users)) return '';
  const tile = (label, v, n, c, what) => v ? `<div class="rate"><span><i style="background:${c}"></i>${label}</span><b>${v}</b><small>${n ? kN(n) + ' ' + what : ''}</small></div>` : '';
  const cmp = x.critics ? diffTxt(g.s, x.critics / 10, 'у критиків') : diffTxt(g.s, x.users / 10, 'у гравців');
  return `<div class="rates">${tile('Критики', x.critics, x.criticsN, '#F4CB5C', 'рецензій')}${tile('Гравці', x.users, x.usersN, '#7DD3FC', 'оцінок')}</div><p class="delta">${cmp}</p>`;
}
function ttbBlock(g) {
  const t = gi(g) && gi(g).ttb; if (!t || !(t.story || t.dlc || t.full)) return '';
  const cell = (l, v) => `<div><span>${l}</span><b>${v ? hrs(v) : '—'}</b></div>`;
  const ref = t.full && g.lv === 'full' ? t.full : t.dlc && g.lv === 'dlc' ? t.dlc : t.story || t.dlc;
  const cmp = ref && g.h ? ` Ти награв <b>${g.h} год</b>${g.h > ref * 1.15 ? ', більше за середнє' : g.h < ref * .85 ? ', швидше за середнє' : ', приблизно як усі'}.` : '';
  return `<div><p class="sec">Середній час проходження${t.n ? ` · ${t.n} гравців в IGDB` : ''}</p><div class="ttb" style="margin-top:0">${cell('Сюжет', t.story)}${cell('Сюжет і доп.', t.dlc)}${cell('100%', t.full)}</div>${cmp ? `<p class="delta" style="margin-top:8px">${cmp.trim()}</p>` : ''}</div>`;
}
function afterChange(g, msg, ic) { norm(g); renderAll(); stage.sync(); openSheet(g.id); if (msg) toast(msg, ic || ''); }

/* ---------- add / edit form ---------- */
const chips = (name, opts, type = 'radio') => opts.map(([v, l, extra]) => `<label><input type="${type}" name="${name}" value="${esc(v)}"><span>${extra || ''}${esc(l)}</span></label>`).join('');
$('#e-p').innerHTML = PLATS.map((p) => `<option>${esc(p)}</option>`).join('');
$('#e-st').innerHTML = chips('st', [['done', 'Пройдено'], ['drop', 'Закинуто']]);
$('#e-ms').innerHTML = STEPS.map((k) => `<div class="msrow"><label class="ck"><input type="checkbox" name="m_${k}">${medal(k, 24)}<span>${{ story: 'Сюжет пройдено', dlc: 'DLC пройдено', full: 'Добито на 100%' }[k]}</span></label><label class="vh" for="e-d-${k}">Дата: ${SN[k]}</label><input class="sel" type="date" id="e-d-${k}" name="d_${k}" disabled>${k === 'dlc' ? '<label class="ck small"><input type="checkbox" name="nodlc">Немає DLC</label>' : '<span></span>'}</div>`).join('');
$('#e-df').innerHTML = chips('diff', Object.entries(DF));
$('#e-tg').innerHTML = chips('tags', TAGS.map((t) => [t, t]), 'checkbox');
const F = $('#edf');
$('#e-s').addEventListener('input', (e) => { $('#e-so').textContent = (+e.target.value).toFixed(1); });
$('#e-pr').addEventListener('input', (e) => { $('#e-pro').textContent = e.target.value + '%'; });
function setStep(k, on) { const c = F['m_' + k], d = F['d_' + k]; c.checked = on; d.disabled = !on; if (on && !d.value) d.value = today(); }
function syncDlc() { const no = F.nodlc.checked; F.m_dlc.disabled = no; if (no) setStep('dlc', false); F.d_dlc.disabled = no || !F.m_dlc.checked; }
F.addEventListener('change', (e) => {
  const n = e.target.name;
  if (n === 'st') syncSt();
  else if (n === 'nodlc') syncDlc();
  else if (n && n.startsWith('m_')) {
    const k = n.slice(2), on = e.target.checked, i = STEPS.indexOf(k);
    setStep(k, on);
    if (on) STEPS.slice(0, i).forEach((kk) => { if (!(kk === 'dlc' && F.nodlc.checked)) setStep(kk, true); });
    else STEPS.slice(i + 1).forEach((kk) => setStep(kk, false));
    syncDlc();
  }
});
function syncSt() { const drop = F.st.value === 'drop'; $('#e-msw').hidden = drop; $('#e-prw').hidden = !drop; $('#e-dw').hidden = !drop; }

/* IGDB search through the worker */
let picked = null, sugList = [], sugT = 0, sugReq = 0;
function renderPick() {
  $('#pick').innerHTML = picked && picked.cover !== undefined ? `<div class="pk">${picked.cover ? `<img src="${esc(WORKER)}/img/${esc(picked.cover)}" alt="">` : ''}<span>${esc(picked.name)}<small>${picked.year || ''} · обкладинка з IGDB</small></span><button type="button" class="btn sm gl" data-act="unpick">Прибрати</button></div>` : '';
}
F.t.addEventListener('input', () => {
  clearTimeout(sugT); const v = F.t.value.trim();
  if (v.length < 2 || !WORKER) { $('#sug').hidden = true; return; }
  sugT = setTimeout(async () => {
    const id = ++sugReq;
    try {
      const r = await fetch(`${WORKER}/search?q=${encodeURIComponent(v)}`); if (!r.ok) throw new Error(r.status);
      const list = await r.json(); if (id !== sugReq) return;
      sugList = Array.isArray(list) ? list : [];
      $('#sug').innerHTML = sugList.map((x, i) => `<button type="button" class="sg" data-sug="${i}">${x.cover ? `<img src="${esc(WORKER)}/img/${esc(x.cover)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<span><b>${esc(x.name)}</b><small>${x.year || '—'}${x.platforms && x.platforms.length ? ' · ' + esc(x.platforms.slice(0, 4).join(', ')) : ''}</small></span></button>`).join('');
      $('#sug').hidden = !sugList.length;
    } catch (e) { $('#sug').hidden = true; }
  }, 350);
});

let editing = null;
function openEd(g) {
  editing = g || null; F.reset(); $('#sug').hidden = true;
  picked = g && g.igdbId ? { id: g.igdbId, cover: g.igdbCover || null, name: g.t, year: g.year } : null; renderPick();
  $('#edh').textContent = g ? 'Редагувати гру' : 'Додати гру'; $('#e-ok').textContent = g ? 'Зберегти' : 'Внести в зал';
  const r = g ? g.runs[g.runs.length - 1] : { p: 'PC', h: '', ms: { story: today(), dlc: null, full: null } };
  const v = g || { t: '', st: 'done', diff: 'normal', s: 8, tags: [], r: '', pr: 40, ach: null, noDlc: false, dropD: today() };
  F.t.value = v.t; F.p.value = r.p; F.h.value = r.h; F.st.value = v.st; F.diff.value = v.diff; F.s.value = v.s; F.r.value = v.r || '';
  F.d.value = v.dropD || today(); F.pr.value = v.pr || 40; F.a1.value = v.ach ? v.ach[0] : ''; F.a2.value = v.ach ? v.ach[1] : '';
  F.nodlc.checked = !!v.noDlc;
  for (const k of STEPS) { F['d_' + k].value = r.ms[k] || ''; setStep(k, !!r.ms[k]); }
  syncDlc();
  $('#e-msn').textContent = g && g.runs.length > 1 ? `Етапи останнього проходження (№${g.runs.length}). Попередні — в картці гри.` : 'Можна позначити лише сюжет, а DLC і 100% додати пізніше в картці гри.';
  for (const c of F.querySelectorAll('[name=tags]')) c.checked = v.tags.includes(c.value);
  $('#e-so').textContent = (+v.s).toFixed(1); $('#e-pro').textContent = (v.pr || 40) + '%'; $('#e-err').textContent = '';
  syncSt(); if ($('#sheet').open && !g) $('#sheet').close(); $('#ed').showModal(); F.t.focus();
}
F.addEventListener('submit', async (e) => {
  e.preventDefault(); if (!isOwner()) return;
  const t = F.t.value.trim(); if (!t) { $('#e-err').textContent = 'Вкажи назву гри.'; F.t.focus(); return; }
  const a1 = parseInt(F.a1.value, 10), a2 = parseInt(F.a2.value, 10);
  if (Number.isFinite(a1) && Number.isFinite(a2) && a1 > a2) { $('#e-err').textContent = 'Отриманих досягнень не може бути більше, ніж усього.'; F.a1.focus(); return; }
  const st = F.st.value, ms = {};
  for (const k of STEPS) ms[k] = st === 'done' && F['m_' + k].checked && !(k === 'dlc' && F.nodlc.checked) ? (F['d_' + k].value || today()) : null;
  if (st === 'done' && !ms.story) { $('#e-err').textContent = 'Познач хоча б сюжет або обери статус «Закинуто».'; F.m_story.focus(); return; }
  const before = pantheon().map((g) => g.id).join();
  let hue = 0; for (const ch of t) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const hours = Math.max(0, parseInt(F.h.value, 10) || 0);
  const data = { t, st, pr: +F.pr.value, diff: F.diff.value, s: +F.s.value, r: F.r.value.trim(), noDlc: F.nodlc.checked, dropD: st === 'drop' ? (F.d.value || today()) : null, tags: [...F.querySelectorAll('[name=tags]:checked')].map((c) => c.value), ach: Number.isFinite(a1) && Number.isFinite(a2) && a2 > 0 ? [a1, a2] : null, igdbId: picked ? picked.id : null, igdbCover: picked ? picked.cover : null, year: picked ? picked.year : null };
  const btn = $('#e-ok'); btn.disabled = true; $('#e-err').textContent = '';
  const wasEditing = !!editing;
  let g;
  try {
    if (editing) {
      g = editing; const r = g.runs[g.runs.length - 1];
      if (g.igdbCover !== data.igdbCover || g.t !== t) { delete g._img; delete g._tex; }
      Object.assign(g, data); r.p = F.p.value; r.h = hours; if (st === 'done') r.ms = ms;
      if (st === 'drop') g.pinned = false;
      norm(g); await dbSaveGame(g, false);
    } else {
      g = norm({ id: null, hue, pinned: false, customCover: null, ...data, runs: [{ id: null, p: F.p.value, h: hours, ms }] });
      await dbSaveGame(g, true); games.push(g);
    }
  } catch (err) { btn.disabled = false; $('#e-err').textContent = 'Не вдалося зберегти: ' + (err.message || 'помилка мережі'); if (wasEditing) resync(); return; }
  btn.disabled = false; $('#ed').close();
  ui.st = g.st; ui.lv = 'all'; ui.q = ''; $('#q').value = '';
  const after = pantheon(); const inP = after.map((x) => x.id).join() !== before && after.includes(g);
  if (inP) ui.sel = after.indexOf(g);
  renderAll(); stage.sync();
  if (wasEditing) openSheet(g.id);
  toast(inP ? `${g.t} — у пантеоні, місце ${ROM[after.indexOf(g)]}` : wasEditing ? 'Зміни збережено' : g.st === 'drop' ? `${g.t} — у закинутих` : `${g.t} внесено в зал`, inP ? medal('full', 22) : '');
  if (g.igdbId && !GI[g.igdbId]) loadInfo();
  if (!wasEditing) { const el = document.querySelector(`[data-open="${g.id}"].card, [data-open="${g.id}"].li`); if (el) { el.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'center' }); el.focus({ preventScroll: true }); } }
});

/* ---------- login ---------- */
$('#lf').addEventListener('submit', async (e) => {
  e.preventDefault(); if (!sb) return;
  const email = $('#l-e').value.trim(); const msg = $('#l-msg');
  if (!/^\S+@\S+\.\S+$/.test(email)) { msg.textContent = 'Перевір адресу пошти.'; return; }
  $('#l-ok').disabled = true; msg.textContent = 'Надсилаємо…';
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
  $('#l-ok').disabled = false;
  msg.textContent = error ? 'Не вдалося: ' + error.message : 'Готово. Відкрий лист і натисни посилання — повернешся сюди вже залогіненим.';
});

let tt; function toast(msg, ic = '') { const el = $('#toast'); el.innerHTML = ic + esc(msg); el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), 3400); }

/* ---------- events ---------- */
const OWN = new Set(['add', 'edit', 'pin', 'ms', 'mssave', 'msclear', 'run', 'saverun', 'cover', 'uncover', 'delgame', 'delrun', 'export']);
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act],[data-st],[data-lv],[data-view],[data-open],[data-sug]'); if (!b) return;
  if (b.dataset.st) { ui.st = b.dataset.st; renderBar(); renderList(); return; }
  if (b.dataset.lv) { ui.lv = b.dataset.lv; renderBar(); renderList(); return; }
  if (b.dataset.view) { ui.view = b.dataset.view; renderBar(); renderList(); return; }
  if (b.dataset.open) { openSheet(+b.dataset.open); return; }
  if (b.dataset.sug) { const x = sugList[+b.dataset.sug]; if (!x) return; picked = x; F.t.value = x.name; $('#sug').hidden = true; renderPick(); return; }
  const a = b.dataset.act;
  if (OWN.has(a) && !isOwner()) return;
  if (a !== 'delgame' && a !== 'delrun' && armed) { armed = null; }
  if (a === 'add') openEd();
  else if (a === 'close') b.closest('dialog').close();
  else if (a === 'auth') { if (me) { await sb.auth.signOut(); toast('Ти вийшов'); } else if (sb) { $('#l-msg').textContent = ''; $('#login').showModal(); $('#l-e').focus(); } else toast('Спершу заповни config.js'); }
  else if (a === 'unpick') { picked = null; renderPick(); }
  else if (a === 'prev' || a === 'next') { const n = pantheon().length; if (!n) return; ui.sel = (ui.sel + (a === 'next' ? 1 : n - 1)) % n; renderHero(); }
  else if (a === 'edit' && cur) { $('#sheet').close(); openEd(cur); }
  else if (a === 'pin' && cur) {
    if (!cur.pinned && games.filter((g) => g.pinned).length >= 3) { toast('У пантеоні вже три закріплені гри'); return; }
    cur.pinned = !cur.pinned;
    try { await q(sb.from('games').update({ pinned: cur.pinned }).eq('id', cur.id)); } catch (err) { return fail(err); }
    const top = pantheon(); if (top.includes(cur)) ui.sel = top.indexOf(cur);
    afterChange(cur, cur.pinned ? 'Закріплено в пантеоні' : 'Відкріплено');
  }
  else if (a === 'ms' && cur) { msEdit = { run: +b.dataset.run, k: b.dataset.k }; openSheet(cur.id); const inp = $('#ms-d'); if (inp) inp.focus(); }
  else if (a === 'mscancel' && cur) { msEdit = null; openSheet(cur.id); }
  else if (a === 'mssave' && cur && msEdit) {
    const r = cur.runs[msEdit.run], k = msEdit.k, d = $('#ms-d').value || today(), prev = { ...r.ms }, filled = [];
    r.ms[k] = d;
    STEPS.slice(0, STEPS.indexOf(k)).forEach((kk) => { if (kk === 'dlc' && cur.noDlc) return; if (!r.ms[kk]) { r.ms[kk] = d; filled.push(SN[kk]); } });
    try { await dbSaveRun(cur, r); } catch (err) { r.ms = prev; return fail(err); }
    msEdit = null;
    afterChange(cur, `${SN[k]} — ${fmtD(d)}${filled.length ? '. Також позначено: ' + filled.join(', ') : ''}`, medal(k, 22));
  }
  else if (a === 'msclear' && cur && msEdit) {
    const r = cur.runs[msEdit.run], k = msEdit.k, prev = { ...r.ms };
    STEPS.slice(STEPS.indexOf(k)).forEach((kk) => { r.ms[kk] = null; });
    try { await dbSaveRun(cur, r); } catch (err) { r.ms = prev; return fail(err); }
    msEdit = null; afterChange(cur, `Позначку «${SN[k]}» прибрано`);
  }
  else if (a === 'run') { const m = $('#mini'); m.classList.toggle('on'); if (m.classList.contains('on')) $('#m-p').focus(); }
  else if (a === 'saverun' && cur) {
    const r = { id: null, p: $('#m-p').value, h: Math.max(0, parseInt($('#m-h').value, 10) || 0), ms: { story: $('#m-d').value || today(), dlc: null, full: null } };
    try { await dbSaveRun(cur, r); } catch (err) { return fail(err); }
    cur.runs.push(r); afterChange(cur, 'Нове проходження додано — тепер можна позначати його етапи');
  }
  else if (a === 'delrun' && cur) {
    const ri = +b.dataset.run;
    if (armed !== 'run:' + ri) { armed = 'run:' + ri; openSheet(cur.id); return; }
    armed = null; const r = cur.runs[ri];
    try { await q(sb.from('runs').delete().eq('id', r.id)); } catch (err) { return fail(err); }
    cur.runs.splice(ri, 1); afterChange(cur, 'Проходження видалено');
  }
  else if (a === 'delgame' && cur) {
    if (armed !== 'game') { armed = 'game'; openSheet(cur.id); return; }
    armed = null; const g = cur;
    try { await q(sb.from('games').delete().eq('id', g.id)); } catch (err) { return fail(err); }
    if (g.customCover && g.customCover.includes('/covers/')) sb.storage.from('covers').remove([g.customCover.split('/covers/')[1]]);
    games.splice(games.indexOf(g), 1); cur = null; $('#sheet').close(); ui.sel = 0; renderAll(); stage.sync(); toast(`${g.t} видалено`);
  }
  else if (a === 'uncover' && cur) {
    const g = cur, old = g.customCover; g.customCover = null;
    try { await q(sb.from('games').update({ custom_cover: null }).eq('id', g.id)); } catch (err) { g.customCover = old; return fail(err); }
    if (old && old.includes('/covers/')) sb.storage.from('covers').remove([old.split('/covers/')[1]]);
    delete g._tex; afterChange(g, 'Повернуто автоматичну обкладинку');
  }
  else if (a === 'export') {
    const data = games.map((g) => ({ ...gameToDb(g), runs: g.runs.map(runToDb) }));
    const url = URL.createObjectURL(new Blob([JSON.stringify({ exported: new Date().toISOString(), games: data }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `hall-of-fame-${today()}.json`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  else if (a === 'cover') $('#file').click();
});

$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !cur || !isOwner()) return;
  if (f.size > 8e6) { toast('Файл завеликий, до 8 МБ'); return; }
  const g = cur, ext = { 'image/png': 'png', 'image/webp': 'webp' }[f.type] || 'jpg';
  const path = `${me.id}/${g.id}-${Date.now()}.${ext}`;
  try {
    toast('Завантажуємо обкладинку…');
    await q(sb.storage.from('covers').upload(path, f, { contentType: f.type, cacheControl: '31536000' }));
    const old = g.customCover;
    g.customCover = sb.storage.from('covers').getPublicUrl(path).data.publicUrl;
    await q(sb.from('games').update({ custom_cover: g.customCover }).eq('id', g.id));
    if (old && old.includes('/covers/')) sb.storage.from('covers').remove([old.split('/covers/')[1]]);
    delete g._tex; renderList(); renderHero(); stage.sync(); openSheet(g.id); toast('Обкладинку оновлено');
  } catch (err) { fail(err); }
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
$('#q').addEventListener('input', (e) => { ui.q = e.target.value; if (ui.q && $('#collection').getBoundingClientRect().top > innerHeight * .6) $('#collection').scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }); renderList(); });
$('#plat').addEventListener('change', (e) => { ui.plat = e.target.value; renderList(); });
$('#sort').addEventListener('change', (e) => { ui.sort = e.target.value; renderList(); });
if (!RM) {
  $('#out').addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const c = e.target.closest('.card'); if (!c) return; const cv = c.querySelector('.cv'), r = cv.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5; cv.style.setProperty('--ry', (px * 18).toFixed(1) + 'deg'); cv.style.setProperty('--rx', (-py * 12).toFixed(1) + 'deg'); cv.style.setProperty('--gx', ((px + .5) * 100).toFixed(0) + '%'); cv.style.setProperty('--gy', ((py + .5) * 100).toFixed(0) + '%'); });
  $('#out').addEventListener('pointerout', (e) => { const c = e.target.closest('.card'); if (!c || c.contains(e.relatedTarget)) return; const cv = c.querySelector('.cv'); for (const k of ['--rx', '--ry', '--gx', '--gy']) cv.style.removeProperty(k); });
}

/* ---------- 3D stage ---------- */
const stage = (() => {
  const noop = { focus() {}, sync() {} };
  const T = window.THREE; const box = $('#stage'), cvs = $('#c3d');
  let R; try { if (!T) throw 0; R = new T.WebGLRenderer({ canvas: cvs, antialias: true, alpha: true }); } catch (e) { box.style.display = 'none'; return noop; }
  R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05; R.setClearColor(0x000000, 0);
  const scene = new T.Scene(); const cam = new T.PerspectiveCamera(28, 1, .1, 80);
  const room = new T.Scene(); room.add(new T.Mesh(new T.BoxGeometry(20, 12, 20), new T.MeshBasicMaterial({ color: '#16171c', side: T.BackSide })));
  const panel = (w, h, x, y, z, ry, rx, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(k, k, k * 1.02), side: T.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); room.add(m); };
  panel(8, 3, 0, 5.8, 0, 0, Math.PI / 2, 5); panel(3, 6, -9.5, 2, 2, Math.PI / 2, 0, 3); panel(3, 6, 9.5, 2, -2, -Math.PI / 2, 0, 2); panel(10, 2, 0, 1, 9.5, Math.PI, 0, 1.2);
  const pm = new T.PMREMGenerator(R); scene.environment = pm.fromScene(room, .03).texture; pm.dispose();
  const key = new T.DirectionalLight('#ffffff', .9); key.position.set(3, 6, 5); scene.add(key);
  const rim = new T.PointLight('#ffffff', 2.2, 12, 2); rim.position.set(0, 3, -3); scene.add(rim);
  const radial = (stops) => { const k = document.createElement('canvas'); k.width = k.height = 256; const x = k.getContext('2d'); const g = x.createRadialGradient(128, 128, 0, 128, 128, 128); stops.forEach(([o, c]) => g.addColorStop(o, c)); x.fillStyle = g; x.fillRect(0, 0, 256, 256); return new T.CanvasTexture(k); };
    const blobT = radial([[0, 'rgba(0,0,0,.85)'], [1, 'rgba(0,0,0,0)']]);
  const plastic = new T.MeshPhysicalMaterial({ color: '#0d0e12', roughness: .35, metalness: 0, clearcoat: 1, clearcoatRoughness: .08 });
  const pages = new T.MeshStandardMaterial({ color: '#d9d6cf', roughness: .8 });
  const cases = [];
  for (let i = 0; i < 3; i++) {
    const grp = new T.Group();
    const body = new T.Mesh(new T.BoxGeometry(1.5, 2.0, .17), plastic); grp.add(body);
    const edge = new T.Mesh(new T.PlaneGeometry(.15, 1.92), pages); edge.position.set(.751, 0, 0); edge.rotation.y = Math.PI / 2; grp.add(edge);
    const front = new T.MeshPhysicalMaterial({ roughness: .32, clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: .6 });
    const fm = new T.Mesh(new T.PlaneGeometry(1.44, 1.92), front); fm.position.z = .0865; grp.add(fm);
    const backM = new T.MeshPhysicalMaterial({ roughness: .4, clearcoat: 1, color: '#555' });
    const bm = new T.Mesh(new T.PlaneGeometry(1.44, 1.92), backM); bm.position.z = -.0865; bm.rotation.y = Math.PI; grp.add(bm);
    const spineM = new T.MeshPhysicalMaterial({ roughness: .35, clearcoat: 1 });
    const sm = new T.Mesh(new T.PlaneGeometry(.16, 1.92), spineM); sm.position.x = -.752; sm.rotation.y = -Math.PI / 2; grp.add(sm);
    grp.position.y = 1.0; scene.add(grp);
    const mir = grp.clone(); mir.scale.y = -1; const mm = {};
    mir.children.forEach((o, j) => { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = j === 0 ? .1 : .13; o.material.depthWrite = false; mm[j] = o.material; }); scene.add(mir);
    const blob = new T.Mesh(new T.PlaneGeometry(2.4, 1.1), new T.MeshBasicMaterial({ map: blobT, transparent: true, depthWrite: false })); blob.rotation.x = -Math.PI / 2; blob.position.y = .005; blob.renderOrder = 2; scene.add(blob);
    for (const o of [fm, bm, sm, body]) o.userData.slot = i;
    cases.push({ grp, mir, blob, front, backM, spineM, mm, id: null, pos: new T.Vector3(), rot: 0, sc: 1, hit: [fm, body, bm, sm] });
  }
  const texFrom = (g) => new Promise((res) => {
    if (g._tex) return res(g._tex);
    const img = new Image(); img.crossOrigin = 'anonymous'; img.onerror = () => res(null); img.onload = () => { const t = new T.Texture(img); t.encoding = T.sRGBEncoding; t.anisotropy = R.capabilities.getMaxAnisotropy(); t.needsUpdate = true; g._tex = t; res(t); }; img.src = cover(g);
  });
  const spineTex = (g) => { const k = document.createElement('canvas'); k.width = 96; k.height = 1152; const x = k.getContext('2d'); x.fillStyle = `hsl(${g.hue},40%,14%)`; x.fillRect(0, 0, 96, 1152); x.save(); x.translate(60, 1100); x.rotate(-Math.PI / 2); x.fillStyle = '#fff'; x.font = '800 40px Manrope, sans-serif'; x.fillText(g.t.length > 34 ? g.t.slice(0, 33) + '…' : g.t, 0, 0); x.restore(); x.fillStyle = 'rgba(255,255,255,.7)'; x.font = '700 26px Manrope, sans-serif'; x.textAlign = 'center'; x.fillText(g.p.slice(0, 5).toUpperCase(), 48, 60); const t = new T.CanvasTexture(k); t.encoding = T.sRGBEncoding; return t; };
  let sel = 0, top = [];
  function sync() {
    top = pantheon();
    cases.forEach((c, i) => {
      const g = top[i]; c.grp.visible = c.mir.visible = c.blob.visible = !!g; if (!g) return;
      const key2 = g.id + ':' + g.t + ':' + cover(g).slice(-60);
      if (c.id === key2) return; c.id = key2;
      texFrom(g).then((t) => { if (!t) return; for (const m of [c.front, c.backM, c.mm[2], c.mm[3]]) { m.map = t; m.needsUpdate = true; } });
      const stx = spineTex(g); for (const m of [c.spineM, c.mm[4]]) { m.map = stx; m.needsUpdate = true; }
      if (!RM) c.drop = 1;
    });
  }
  let w = 1, h = 1, visible = true, raf = 0, drag = null, spin = 0, spinV = 0, mx = 0, my = 0, tmx = 0, tmy = 0;
  const resize = () => { w = box.clientWidth; h = box.clientHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); cam.userData.d = Math.max(9, 3.6 / (Math.tan(cam.fov * Math.PI / 360) * Math.min(cam.aspect, 1.6))); };
  new ResizeObserver(resize).observe(box);
  const ray = new T.Raycaster(), v2 = new T.Vector2();
  const pick = (e) => { const r = cvs.getBoundingClientRect(); v2.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(v2, cam); const hit = ray.intersectObjects(cases.filter((c) => c.grp.visible).flatMap((c) => c.hit))[0]; return hit ? hit.object.userData.slot : null; };
  box.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY, m: 0 }; box.setPointerCapture(e.pointerId); box.classList.add('drag'); });
  box.addEventListener('pointermove', (e) => {
    const r = box.getBoundingClientRect(); tmx = (e.clientX - r.left) / r.width - .5; tmy = (e.clientY - r.top) / r.height - .5;
    if (!drag) { if (e.pointerType === 'mouse') cvs.style.cursor = pick(e) !== null ? 'pointer' : ''; return; }
    const dx = e.clientX - drag.x; drag.m += Math.abs(dx) + Math.abs(e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; spinV = dx * .012; spin += spinV;
  });
  const up = (e) => {
    box.classList.remove('drag'); if (!drag) return; const moved = drag.m; drag = null;
    if (moved < 6) { const s = pick(e); if (s === null) return; if (s === sel) openSheet(top[s].id); else { ui.sel = s; renderHero(); } }
  };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', () => { drag = null; box.classList.remove('drag'); });
  box.addEventListener('pointerleave', () => { tmx = tmy = 0; });
  new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible && !raf) raf = requestAnimationFrame(loop); }).observe(box);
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
      const tx = rel * 2.35, tz = rel === 0 ? .6 : -.9, ts = rel === 0 ? 1.12 : .86, tr = rel === 0 ? spin + (RM ? 0 : Math.sin(t * .6) * .12) : -rel * .55;
      const k = RM ? 1 : .09; c.pos.x += (tx - c.pos.x) * k; c.pos.z += (tz - c.pos.z) * k; c.sc += (ts - c.sc) * k; c.rot += (tr - c.rot) * (rel === 0 ? .25 : k);
      if (c.drop > 0) c.drop = Math.max(0, c.drop - dt * 1.1);
      const lift = (c.drop ? (c.drop ** 3) * 4 : 0) + (rel === 0 && !RM ? Math.sin(t * 1.2) * .04 + .06 : 0);
      c.grp.position.set(c.pos.x, c.sc * 1.0 + lift, c.pos.z); c.grp.scale.setScalar(c.sc); c.grp.rotation.y = c.rot;
      c.mir.position.set(c.pos.x, -c.sc * 1.0 - lift, c.pos.z); c.mir.scale.set(c.sc, -c.sc, c.sc); c.mir.rotation.y = c.rot;
      c.blob.position.set(c.pos.x, .005, c.pos.z); c.blob.scale.setScalar(c.sc * (1 - Math.min(lift, 1) * .3)); c.blob.material.opacity = 1 - Math.min(lift, 1) * .6;
    });
    const g = top[sel]; if (g) { tmp.setHSL(g.hue / 360, .8, .6); rim.color.lerp(tmp, .05); }
    const d = cam.userData.d || 10; cam.position.set(mx * 1.4, 1.5 - my * .6, d); cam.lookAt(0, 1.05, 0);
    R.render(scene, cam); raf = requestAnimationFrame(loop);
  }
  return { focus(i) { sel = i; }, sync() { sync(); if (visible && !raf) raf = requestAnimationFrame(loop); } };
})();

/* ---------- start ---------- */
function applyAuth() { document.body.classList.toggle('ro', !isOwner()); const b = $('#auth'); b.textContent = me ? 'Вийти' : 'Увійти'; b.hidden = !sb; }
async function init() {
  await Promise.race([Promise.all(['800 100px Manrope', '700 30px Manrope'].map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
  applyAuth();
  if (!sb) { renderAll(); $('#out').innerHTML = '<p class="empty">Сайт ще не підключено до бази. Заповни config.js за інструкцією з README.</p>'; return; }
  const { data } = await sb.auth.getSession(); me = data.session ? data.session.user : null; applyAuth();
  sb.auth.onAuthStateChange((_ev, s) => { const was = isOwner(); me = s ? s.user : null; applyAuth(); if (was !== isOwner()) { if ($('#sheet').open && cur) openSheet(cur.id); renderAll(); } });
  $('#out').innerHTML = '<p class="empty">Завантажуємо колекцію…</p>';
  try { await loadGames(); }
  catch (e) { console.error(e); renderHero(); $('#out').innerHTML = '<p class="empty">Не вдалося завантажити дані. Перевір config.js і чи не призупинено проєкт у Supabase.</p>'; return; }
  renderAll(); stage.sync();
  loadInfo();
}
window.addEventListener('hallchange', (e) => { if (e.detail === 'games' && games.length) { renderHero(); stage.sync(); } });
init();
}
