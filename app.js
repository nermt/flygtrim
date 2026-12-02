// Flygtrim – UI, sign-in and data access against Supabase.
// All user-facing strings are Swedish by design; code and comments are English.
const APP_VERSION = '1.2.0';
const $ = (id) => document.getElementById(id);
const ENV = window.FLYGTRIM_ENV;
const CFG = window.FLYGTRIM_ENVS[ENV];
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: `flygtrim-auth-${ENV}` },
});

const FLIGHT_COLUMNS = 'id,flight_date,dep_airport,arr_airport,off_time,on_time,flight_hours,role,landings,remarks';
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const VIEWS = ['overview', 'flights', 'settings'];

const state = { user: null, flights: [], settings: { cert_date: null, rep_deadline: null }, view: 'overview', scanned: [] };

// Local storage: an offline cache of the user's data, plus the Claude key (which never leaves the device
// except in requests to Anthropic).
const store = {
  prefix: () => `flygtrim:${ENV}:${state.user?.id}`,
  saveCache() {
    try {
      localStorage.setItem(this.prefix() + ':flights.v2', JSON.stringify(state.flights));
      localStorage.setItem(this.prefix() + ':settings', JSON.stringify(state.settings));
    } catch {}
  },
  loadCache() {
    try {
      state.flights = JSON.parse(localStorage.getItem(this.prefix() + ':flights.v2') || '[]');
      state.settings = JSON.parse(localStorage.getItem(this.prefix() + ':settings') || 'null') || state.settings;
    } catch {}
  },
  get claudeKey() { try { return localStorage.getItem('flygtrim:claude-key') || ''; } catch { return ''; } },
  set claudeKey(v) { try { v ? localStorage.setItem('flygtrim:claude-key', v) : localStorage.removeItem('flygtrim:claude-key'); } catch {} },
  get model() { try { return localStorage.getItem('flygtrim:claude-model') || DEFAULT_MODEL; } catch { return DEFAULT_MODEL; } },
  set model(v) { try { v ? localStorage.setItem('flygtrim:claude-model', v) : localStorage.removeItem('flygtrim:claude-model'); } catch {} },
};

function showMsg(el, text, cls) { el.textContent = text || ''; el.classList.remove('ok', 'warn', 'bad'); if (cls) el.classList.add(cls); }
function setStatusClass(el, c) { el.classList.remove('ok', 'warn', 'bad'); if (c) el.classList.add(c); }

/** Maps errors from Supabase, Anthropic or the network to a Swedish message for the user. */
function errorText(e) {
  const m = e?.message || String(e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Ingen anslutning till servern.';
  if (/rate limit/i.test(m)) return 'För många försök. Vänta en stund och försök igen.';
  if (/expired|invalid/i.test(m) && /link/i.test(m)) return 'Länken är redan använd eller har gått ut. Skicka ett nytt mejl.';
  if (/expired|invalid/i.test(m) && /otp|token/i.test(m)) return 'Koden är fel eller har gått ut.';
  return m;
}

// ---------- views ----------
function show(view) {
  state.view = view;
  for (const v of ['login', ...VIEWS]) $(`view-${v}`).hidden = v !== view;
  $('tabbar').hidden = view === 'login';
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (view !== 'login') { try { history.replaceState(null, '', `#${view}`); } catch {} }
  render();
  window.scrollTo(0, 0);
}
document.querySelectorAll('#tabbar button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

// ---------- sign-in ----------
let pendingEmail = '';

$('form-email').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  pendingEmail = ev.target.email.value.trim();
  const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true;
  showMsg($('login-msg'), 'Skickar mejl…');
  const { error } = await sb.auth.signInWithOtp({ email: pendingEmail, options: { shouldCreateUser: true } });
  btn.disabled = false;
  if (error) return showMsg($('login-msg'), errorText(error), 'bad');
  $('sent-to').textContent = pendingEmail; $('sent-info').hidden = false;
  $('form-email').hidden = true; $('form-code').hidden = false;
  showMsg($('login-msg'), '');
  $('form-code').code.focus();
});

// Accepts either a numeric code or the link from the email (pasted).
// The link carries a hashed one-time token that the app verifies itself, so the link never has to be
// opened in Safari. On iOS an installed web app has storage separate from Safari and would otherwise
// not end up signed in.
async function signIn(input) {
  const s = input.trim();
  if (/^\d{6,10}$/.test(s)) {
    if (!pendingEmail) throw new Error('Skriv först in din e-post för att använda en kod.');
    const { error } = await sb.auth.verifyOtp({ email: pendingEmail, token: s, type: 'email' });
    if (error) throw error;
    return;
  }
  const link = FT.tokenFromLink(s);
  if (!link) throw new Error('Det där ser varken ut som en kod eller som länken från mejlet.');
  const types = ['email', ...(link.type && link.type !== 'email' ? [link.type] : [])];
  let lastError;
  for (const type of types) {
    const { error } = await sb.auth.verifyOtp({ token_hash: link.token, type });
    if (!error) return;
    lastError = error;
  }
  throw lastError;
}

$('form-code').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true;
  showMsg($('login-msg'), 'Loggar in…');
  try { await signIn(ev.target.code.value); showMsg($('login-msg'), ''); ev.target.code.value = ''; }
  catch (e) { showMsg($('login-msg'), errorText(e), 'bad'); }
  btn.disabled = false;
});
$('btn-paste').addEventListener('click', async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t) { $('form-code').code.value = t.trim(); $('form-code').requestSubmit(); }
  } catch { showMsg($('login-msg'), 'Kunde inte läsa urklipp. Klistra in i fältet i stället.', 'warn'); }
});
$('btn-have-link').addEventListener('click', () => {
  pendingEmail = $('form-email').email.value.trim();
  $('sent-info').hidden = true;
  $('form-email').hidden = true; $('form-code').hidden = false; showMsg($('login-msg'), '');
});
$('btn-other-email').addEventListener('click', () => { $('form-code').hidden = true; $('form-email').hidden = false; showMsg($('login-msg'), ''); });
$('logout').addEventListener('click', async () => {
  await sb.auth.signOut();
  state.flights = []; state.user = null;
});

sb.auth.onAuthStateChange((event, session) => {
  const user = session?.user || null;
  if (user && user.id !== state.user?.id) {
    state.user = user;
    store.loadCache();
    const h = location.hash.slice(1);
    show(VIEWS.includes(h) ? h : 'overview');
    setTimeout(loadAll, 0); // outside the auth callback, as supabase-js recommends
  } else if (!user) {
    state.user = null;
    $('form-code').hidden = true; $('form-email').hidden = false;
    show('login');
  }
});

// ---------- data ----------
async function loadAll() {
  if (!state.user) return;
  try {
    const [f, s] = await Promise.all([
      sb.from('flights').select(FLIGHT_COLUMNS).order('flight_date', { ascending: true }).order('off_time', { ascending: true }),
      sb.from('settings').select('cert_date,rep_deadline').maybeSingle(),
    ]);
    if (f.error) throw f.error;
    if (s.error) throw s.error;
    state.flights = f.data.map((r) => ({ ...r, flight_hours: Number(r.flight_hours) }));
    state.settings = s.data || { cert_date: null, rep_deadline: null };
    store.saveCache();
    $('offline-msg').hidden = true;
  } catch (e) {
    $('offline-msg').hidden = false;
    $('offline-msg').textContent = navigator.onLine
      ? `Kunde inte hämta passen: ${errorText(e)} Visar senast sparade.`
      : 'Ingen anslutning – visar senast sparade pass.';
  }
  render();
}

async function insertFlights(rows) {
  const { error } = await sb.from('flights').insert(rows.map((r) => ({ ...FT.normalizeFlight(r), user_id: state.user.id })));
  if (error) throw error;
  await loadAll();
}

// ---------- rendering ----------
function render() {
  if (!state.user) return;
  if (state.view === 'overview') renderOverview();
  if (state.view === 'flights') renderFlights();
  if (state.view === 'settings') renderSettings();
}

function renderOverview() {
  const r = FT.computeRecency(state.flights, { certDate: state.settings.cert_date });
  const current = r.hours >= 12 && r.landings >= 12;
  $('status-word').textContent = current ? 'uppfyller' : 'uppfyller inte'; setStatusClass($('status-word'), current ? 'ok' : 'bad');
  $('first-shortfall').textContent = state.flights.length && r.firstShortfall ? FT.fmtDate(r.firstShortfall) : '–';
  $('hours').textContent = FT.fmtNum(r.hours); setStatusClass($('hours'), r.hours >= 12 ? null : 'bad');
  $('landings').textContent = r.landings; setStatusClass($('landings'), r.landings >= 12 ? null : 'bad');
  $('pace').textContent = r.hoursPerMonth != null ? FT.fmtNum(Math.round(r.hoursPerMonth * 10) / 10) : '–';
  if (r.paxHours == null) {
    $('pax-status').textContent = '–'; setStatusClass($('pax-status'), null);
    $('pax-hours').textContent = '–';
  } else {
    const ok = r.paxHours >= 10 && r.paxLandings90d >= 3;
    $('pax-status').textContent = ok ? 'Tillåtet' : 'Inte än'; setStatusClass($('pax-status'), ok ? 'ok' : 'warn');
    $('pax-hours').textContent = FT.fmtNum(r.paxHours);
  }
  $('pax-landings').textContent = r.paxLandings90d;
  if (state.settings.rep_deadline) {
    const d = FT.parseDate(state.settings.rep_deadline);
    $('refresher').textContent = FT.fmtDate(d);
    const days = Math.round((d - FT.todayUTC()) / 864e5);
    setStatusClass($('refresher'), days < 0 ? 'bad' : days < 90 ? 'warn' : null);
    $('refresher-sub').textContent = days < 0 ? 'Datumet har passerat' : `Senast, om ${days} dagar`;
  } else {
    $('refresher').textContent = '–'; $('refresher-sub').textContent = 'Ställ in datum under Inställningar';
  }

  const tb = $('dropoff-rows'); tb.replaceChildren();
  for (const step of r.dropoff) {
    const tr = tb.insertRow();
    const cell = (t, cls) => { const td = tr.insertCell(); td.textContent = t; if (cls) td.className = cls; };
    const needH = Math.max(0, 12 - step.hours), needL = Math.max(0, 12 - step.landings);
    cell(FT.fmtDate(step.d));
    cell(FT.fmtNum(step.hours), 'num');
    cell(FT.fmtNum(needH), 'num' + (needH > 0 ? ' warn' : ''));
    cell(step.landings, 'num');
    cell(needL, 'num' + (needL > 0 ? ' warn' : ''));
  }
  drawChart(r.dropoff);
}

/** Step chart of hours left in the window if no more flights are flown. Plain SVG, no chart library. */
function drawChart(data) {
  const el = $('chart'); el.replaceChildren();
  if (data.length < 2) { el.textContent = state.flights.length ? 'Inga pass inom de senaste 12 månaderna.' : 'Inga pass ännu. Lägg till under Pass.'; return; }
  const W = Math.max(280, el.clientWidth - 16), H = 260, m = { t: 12, r: 16, b: 28, l: 34 };
  const x0 = +data[0].d, x1 = +FT.addMonths(data[data.length - 1].d, 1);
  const ymax = Math.ceil(Math.max(14, ...data.map((a) => a.hours)) / 5) * 5;
  const X = (d) => m.l + (+d - x0) / (x1 - x0) * (W - m.l - m.r);
  const Y = (v) => H - m.b - v / ymax * (H - m.t - m.b);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Timmar kvar inom 12-månadersfönstret över tid om inga nya pass flygs');
  const add = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; svg.append(e); return e; };
  for (let v = 0; v <= ymax; v += 5) {
    add('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), stroke: 'var(--grid)' });
    add('text', { x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, v);
  }
  const step = Math.max(1, Math.ceil(12 / Math.floor(W / 80)));
  for (let d = new Date(Date.UTC(data[0].d.getUTCFullYear(), data[0].d.getUTCMonth() + 1, 1)), i = 0; +d < x1; d = FT.addMonths(d, 1), i++) {
    if (i % step) continue;
    add('text', { x: X(d), y: H - 8, 'text-anchor': 'middle' }, FT.fmtMonth(d));
  }
  add('line', { x1: m.l, x2: W - m.r, y1: Y(12), y2: Y(12), stroke: 'var(--muted)', 'stroke-dasharray': '4 3' });
  add('text', { x: W - m.r, y: Y(12) - 5, 'text-anchor': 'end' }, '12 h');
  let p = `M${X(data[0].d)},${Y(data[0].hours)}`;
  for (let i = 1; i < data.length; i++) p += `H${X(data[i].d)}V${Y(data[i].hours)}`;
  p += `H${X(new Date(x1))}`;
  add('path', { d: p, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2 });
  for (const a of data) add('circle', { cx: X(a.d), cy: Y(a.hours), r: 3.5, fill: a.hours < 12 ? 'var(--bad)' : 'var(--accent)' });
  el.append(svg);
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; el.append(tip);
  const showTip = (ev) => {
    const rect = svg.getBoundingClientRect();
    const px = (ev.clientX - rect.left) / rect.width * W;
    let a = data[0]; for (const q of data) if (X(q.d) <= px) a = q;
    const need = Math.max(0, 12 - a.hours);
    tip.hidden = false;
    tip.textContent = `${FT.fmtDate(a.d)}: ${FT.fmtNum(a.hours)} h, ${a.landings} landn.` + (need > 0 ? ` · behöver ${FT.fmtNum(need)} nya h` : '');
    const sx = X(a.d) / W * rect.width;
    tip.style.left = Math.min(Math.max(0, sx - tip.offsetWidth / 2), el.clientWidth - tip.offsetWidth) + 'px';
    tip.style.top = Math.max(0, Y(a.hours) / H * rect.height - 34) + 'px';
  };
  svg.addEventListener('pointermove', showTip);
  svg.addEventListener('pointerdown', showTip);
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
}

function renderFlights() {
  const hasKey = !!store.claudeKey;
  $('scan-on').hidden = !hasKey; $('scan-off').hidden = hasKey;
  const tb = $('flight-rows'); tb.replaceChildren();
  const sorted = [...state.flights].sort((a, b) => b.flight_date.localeCompare(a.flight_date) || (b.off_time || '').localeCompare(a.off_time || ''));
  if (!sorted.length) { const td = tb.insertRow().insertCell(); td.colSpan = 8; td.textContent = 'Inga pass ännu.'; return; }
  for (const f of sorted) {
    const tr = tb.insertRow();
    const cell = (t, cls) => { const td = tr.insertCell(); td.textContent = t; if (cls) td.className = cls; return td; };
    cell(f.flight_date); cell(f.dep_airport); cell(f.arr_airport); cell(FT.fmtNum(+f.flight_hours), 'num');
    cell(f.role); cell(f.landings, 'num'); cell(f.remarks || '');
    // Two-tap delete instead of confirm(), which is unreliable in standalone web apps.
    const btn = document.createElement('button'); btn.className = 'ghost small'; btn.textContent = 'Ta bort';
    btn.addEventListener('click', async () => {
      if (btn.dataset.armed !== '1') {
        btn.dataset.armed = '1'; btn.textContent = 'Säker?';
        setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Ta bort'; }, 3000);
        return;
      }
      btn.disabled = true;
      const { error } = await sb.from('flights').delete().eq('id', f.id);
      if (error) { btn.disabled = false; btn.textContent = 'Fel'; return; }
      await loadAll();
    });
    cell('').append(btn);
  }
}

function renderSettings() {
  $('me').textContent = state.user?.email || '';
  $('cert-form').cert_date.value = state.settings.cert_date || '';
  $('cert-form').rep_deadline.value = state.settings.rep_deadline || '';
  $('key-form').key.value = store.claudeKey ? '••••••••' + store.claudeKey.slice(-4) : '';
  $('key-form').model.value = store.model === DEFAULT_MODEL ? '' : store.model;
  $('version').textContent = APP_VERSION;
  $('env-name').textContent = ENV;
}

// ---------- forms ----------
$('add-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const data = Object.fromEntries(new FormData(ev.target));
  try {
    await insertFlights([data]);
    showMsg($('add-msg'), 'Sparat.', 'ok');
    for (const k of ['flight_hours', 'off_time', 'on_time', 'remarks']) ev.target[k].value = '';
  } catch (e) { showMsg($('add-msg'), errorText(e), 'bad'); }
});

$('cert-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const row = { user_id: state.user.id, cert_date: ev.target.cert_date.value || null, rep_deadline: ev.target.rep_deadline.value || null };
  const { error } = await sb.from('settings').upsert(row, { onConflict: 'user_id' });
  if (error) return showMsg($('cert-msg'), errorText(error), 'bad');
  state.settings = { cert_date: row.cert_date, rep_deadline: row.rep_deadline };
  store.saveCache();
  showMsg($('cert-msg'), 'Sparat.', 'ok');
});

$('key-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const k = ev.target.key.value.trim();
  if (k && !k.startsWith('••')) { // the masked value means "unchanged"
    if (!/^sk-ant-/.test(k)) return showMsg($('key-msg'), 'Nyckeln ska börja med sk-ant-', 'bad');
    store.claudeKey = k;
  }
  store.model = ev.target.model.value.trim();
  showMsg($('key-msg'), 'Sparat på den här enheten.', 'ok');
  renderSettings();
});
$('clear-key').addEventListener('click', () => { store.claudeKey = ''; showMsg($('key-msg'), 'Nyckeln är borttagen.', 'ok'); renderSettings(); });

// ---------- CSV ----------
$('csv-file').addEventListener('change', async (ev) => {
  const file = ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  try {
    const rows = FT.parseCSV(await file.text());
    const seen = new Set(state.flights.map(FT.flightKey));
    const fresh = [], failed = [];
    rows.forEach((r, i) => {
      try {
        const n = FT.normalizeFlight(r);
        if (!seen.has(FT.flightKey(n))) { fresh.push(n); seen.add(FT.flightKey(n)); }
      } catch (e) { failed.push(`rad ${i + 2}: ${e.message}`); }
    });
    if (fresh.length) await insertFlights(fresh);
    showMsg($('csv-msg'),
      `${fresh.length} pass importerade, ${rows.length - fresh.length - failed.length} fanns redan.` + (failed.length ? ` Fel: ${failed.slice(0, 3).join('; ')}` : ''),
      failed.length ? 'warn' : 'ok');
  } catch (e) { showMsg($('csv-msg'), errorText(e), 'bad'); }
});
$('export-csv').addEventListener('click', () => {
  const blob = new Blob([FT.toCSV(state.flights)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `flygtrim-${FT.isoDate(FT.todayUTC())}.csv`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

// ---------- photo scan ----------
// Prompt for Claude. Output keys match the flights table so rows can be saved as-is after review.
const SCAN_PROMPT = `The images show pages from a pilot logbook (EASA format; one spread = left page + right page).
Transcribe every flight as one row. Reply ONLY with a JSON array, no other text, where each object has:
- "flight_date": "YYYY-MM-DD" (the logbook writes dd/mm/yy)
- "dep_airport", "arr_airport": ICAO codes for departure and arrival
- "off_time", "on_time": departure and arrival time in UTC as "HHMM"
- "flight_hours": total flight time in hours as a decimal number
- "role": "dual" if the time is in the Dual column, "solo" if in the SOLO column, "pic" if in the PIC column
- "landings": day plus night landings (integer)
- "remarks": the text under Remarks and endorsements
- "uncertain": a short note in Swedish if anything on the row is hard to read or crossed out, otherwise ""
Skip total rows (Total this page, Brought forward, Total to date) and empty rows.
If the off/on times and the total time disagree, use the total time and mention it in "uncertain".`;

/** Downscales a photo to at most 1800 px and returns it as an Anthropic image content block. */
function toImageBlock(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1800 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      resolve({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: cv.toDataURL('image/jpeg', 0.85).split(',')[1] } });
    };
    img.onerror = () => reject(new Error(`Kunde inte läsa ${file.name}`));
    img.src = URL.createObjectURL(file);
  });
}

/** Sends the photos straight from the browser to the Anthropic API with the user's own key. */
async function scanPhotos(files) {
  const content = await Promise.all(files.map(toImageBlock));
  content.push({ type: 'text', text: SCAN_PROMPT });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': store.claudeKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model: store.model, max_tokens: 8000, messages: [{ role: 'user', content }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new Error('Claude-nyckeln godtogs inte. Kontrollera den under Inställningar.');
    throw new Error(`Claude svarade ${res.status}: ${data?.error?.message || ''}`);
  }
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const start = text.indexOf('['), end = text.lastIndexOf(']');
  if (start < 0 || end < start) throw new Error('Kunde inte tolka svaret.');
  return JSON.parse(text.slice(start, end + 1)).filter((r) => r && typeof r === 'object').map((r) => {
    try { return { ...FT.normalizeFlight(r), uncertain: String(r.uncertain || '') }; }
    catch (err) { return { ...r, uncertain: `${err.message}. ${r.uncertain || ''}` }; }
  });
}

$('scan-files').addEventListener('change', () => { $('scan-btn').disabled = !$('scan-files').files.length; });
$('scan-btn').addEventListener('click', async () => {
  const files = [...$('scan-files').files].slice(0, 8);
  $('scan-btn').disabled = true;
  showMsg($('scan-msg'), `Läser av ${files.length} bild(er)… det kan ta en halv minut.`);
  try {
    state.scanned = await scanPhotos(files);
    showReview();
    showMsg($('scan-msg'), `${state.scanned.length} rader hittade. Granska och spara.`);
  } catch (e) { showMsg($('scan-msg'), errorText(e), 'bad'); }
  $('scan-btn').disabled = false;
});

const REVIEW_FIELDS = ['flight_date', 'dep_airport', 'arr_airport', 'off_time', 'on_time', 'flight_hours', 'role', 'landings', 'remarks'];

function showReview() {
  const seen = new Set(state.flights.map(FT.flightKey));
  const tb = $('review-rows'); tb.replaceChildren();
  state.scanned.forEach((r, i) => {
    const tr = tb.insertRow();
    let duplicate = false; try { duplicate = seen.has(FT.flightKey(FT.normalizeFlight(r))); } catch {}
    const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = !duplicate; chk.dataset.i = i; chk.className = 'pick';
    tr.insertCell().append(chk);
    for (const k of REVIEW_FIELDS) {
      const td = tr.insertCell(); let inp;
      if (k === 'role') { inp = document.createElement('select'); for (const o of ['pic', 'solo', 'dual']) inp.add(new Option(o, o)); }
      else inp = document.createElement('input');
      inp.value = r[k] ?? '';
      const update = () => { state.scanned[i][k] = inp.value; };
      inp.addEventListener('input', update); inp.addEventListener('change', update);
      td.append(inp);
    }
    const note = tr.insertCell();
    note.textContent = (duplicate ? 'Finns redan. ' : '') + (r.uncertain || '');
    if (duplicate || r.uncertain) note.className = 'warn';
  });
  $('review').hidden = false;
}
$('cancel-scan').addEventListener('click', () => { state.scanned = []; $('review').hidden = true; showMsg($('scan-msg'), ''); });
$('save-scan').addEventListener('click', async () => {
  const picked = [...document.querySelectorAll('.pick')].filter((c) => c.checked).map((c) => state.scanned[+c.dataset.i]);
  if (!picked.length) return;
  try {
    await insertFlights(picked);
    showMsg($('scan-msg'), `${picked.length} pass sparade.`, 'ok');
    state.scanned = []; $('review').hidden = true; $('scan-files').value = ''; $('scan-btn').disabled = true;
  } catch (e) { showMsg($('scan-msg'), errorText(e), 'bad'); }
});

// ---------- misc ----------
document.querySelector('#add-form [name=flight_date]').value = FT.isoDate(FT.todayUTC());
if (ENV !== 'prod') { $('env-badge').hidden = false; $('env-badge').textContent = ENV.toUpperCase(); }
let resizeTimer; window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });
window.addEventListener('online', loadAll);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadAll(); });

// Service worker: offline shell plus a "new version" banner instead of silently serving stale files.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const showBanner = () => { $('update-banner').hidden = false; };
    if (reg.waiting && navigator.serviceWorker.controller) showBanner();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showBanner(); });
    });
    $('reload').addEventListener('click', () => { (reg.waiting || reg.installing)?.postMessage('skipWaiting'); });
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; location.reload(); } });
}

// Start: without a session, show the sign-in view.
sb.auth.getSession().then(({ data }) => { if (!data.session) show('login'); });
