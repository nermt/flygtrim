// Flygtrim – gränssnitt, inloggning och data mot Supabase.
const APP_VERSION = '1.1.0';
const $ = (id) => document.getElementById(id);
const ENV = window.FLYGTRIM_ENV;
const CFG = window.FLYGTRIM_ENVS[ENV];
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: `flygtrim-auth-${ENV}` },
});

const state = { user: null, flights: [], settings: { cert_date: null, rep_deadline: null }, view: 'oversikt', scanned: [] };
const LS = {
  key: () => `flygtrim:${ENV}:${state.user?.id}`,
  saveCache() { try { localStorage.setItem(this.key() + ':flights', JSON.stringify(state.flights)); localStorage.setItem(this.key() + ':settings', JSON.stringify(state.settings)); } catch {} },
  loadCache() {
    try {
      state.flights = JSON.parse(localStorage.getItem(this.key() + ':flights') || '[]');
      state.settings = JSON.parse(localStorage.getItem(this.key() + ':settings') || 'null') || state.settings;
    } catch {}
  },
  get claudeKey() { try { return localStorage.getItem('flygtrim:claude-key') || ''; } catch { return ''; } },
  set claudeKey(v) { try { v ? localStorage.setItem('flygtrim:claude-key', v) : localStorage.removeItem('flygtrim:claude-key'); } catch {} },
  get model() { try { return localStorage.getItem('flygtrim:claude-model') || 'claude-sonnet-5-5'; } catch { return 'claude-sonnet-5-5'; } },
  set model(v) { try { v ? localStorage.setItem('flygtrim:claude-model', v) : localStorage.removeItem('flygtrim:claude-model'); } catch {} },
};

function msg(el, text, cls) { el.textContent = text || ''; el.classList.remove('ok', 'warn', 'bad'); if (cls) el.classList.add(cls); }
function setClass(el, c) { el.classList.remove('ok', 'warn', 'bad'); if (c) el.classList.add(c); }
function felText(e) {
  const m = e?.message || String(e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Ingen anslutning till servern.';
  if (/rate limit/i.test(m)) return 'För många försök. Vänta en stund och försök igen.';
  if (/expired|invalid/i.test(m) && /link/i.test(m)) return 'Länken är redan använd eller har gått ut. Skicka ett nytt mejl.';
  if (/expired|invalid/i.test(m) && /otp|token/i.test(m)) return 'Koden är fel eller har gått ut.';
  return m;
}

// ---------- vyer ----------
function show(view) {
  state.view = view;
  for (const v of ['login', 'oversikt', 'pass', 'installningar']) $(`view-${v}`).hidden = v !== view;
  $('tabbar').hidden = view === 'login';
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (view !== 'login') { try { history.replaceState(null, '', `#${view}`); } catch {} }
  render();
  window.scrollTo(0, 0);
}
document.querySelectorAll('#tabbar button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

// ---------- inloggning ----------
let pendingEmail = '';
$('form-email').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  pendingEmail = ev.target.email.value.trim();
  const btn = ev.target.querySelector('button'); btn.disabled = true;
  msg($('login-msg'), 'Skickar kod…');
  const { error } = await sb.auth.signInWithOtp({ email: pendingEmail, options: { shouldCreateUser: true } });
  btn.disabled = false;
  if (error) return msg($('login-msg'), felText(error), 'bad');
  $('sent-to').textContent = pendingEmail; $('sent-info').hidden = false;
  $('form-email').hidden = true; $('form-code').hidden = false;
  msg($('login-msg'), '');
  $('form-code').code.focus();
});
// Tar emot antingen en sexsiffrig kod eller länken från mejlet (inklistrad).
// Länken innehåller en hashad engångsnyckel som appen verifierar själv, så länken behöver aldrig öppnas
// i Safari – på iPhone har en installerad webbapp egen lagring och skulle annars inte bli inloggad.
async function loggaIn(input) {
  const s = input.trim();
  if (/^\d{6,10}$/.test(s)) {
    if (!pendingEmail) throw new Error('Skriv först in din e-post för att använda en kod.');
    const { error } = await sb.auth.verifyOtp({ email: pendingEmail, token: s, type: 'email' });
    if (error) throw error;
    return;
  }
  const hash = FT.tokenFromLink(s);
  if (!hash) throw new Error('Det där ser varken ut som en kod eller som länken från mejlet.');
  const typer = ['email', ...(hash.type && hash.type !== 'email' ? [hash.type] : [])];
  let sista;
  for (const type of typer) {
    const { error } = await sb.auth.verifyOtp({ token_hash: hash.token, type });
    if (!error) return;
    sista = error;
  }
  throw sista;
}

$('form-code').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true;
  msg($('login-msg'), 'Loggar in…');
  try { await loggaIn(ev.target.code.value); msg($('login-msg'), ''); ev.target.code.value = ''; }
  catch (e) { msg($('login-msg'), felText(e), 'bad'); }
  btn.disabled = false;
});
$('btn-paste').addEventListener('click', async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t) { $('form-code').code.value = t.trim(); $('form-code').requestSubmit(); }
  } catch { msg($('login-msg'), 'Kunde inte läsa urklipp. Klistra in i fältet i stället.', 'warn'); }
});
$('btn-have-link').addEventListener('click', () => {
  pendingEmail = $('form-email').email.value.trim();
  $('sent-info').hidden = true;
  $('form-email').hidden = true; $('form-code').hidden = false; msg($('login-msg'), '');
});
$('btn-other-email').addEventListener('click', () => { $('form-code').hidden = true; $('form-email').hidden = false; msg($('login-msg'), ''); });
$('logout').addEventListener('click', async () => {
  await sb.auth.signOut();
  state.flights = []; state.user = null;
});

sb.auth.onAuthStateChange((event, session) => {
  const user = session?.user || null;
  if (user && user.id !== state.user?.id) {
    state.user = user;
    LS.loadCache();
    const h = location.hash.slice(1);
    show(['oversikt', 'pass', 'installningar'].includes(h) ? h : 'oversikt');
    setTimeout(loadAll, 0);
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
      sb.from('flights').select('id,datum,fran,till,av,pa,tid,funktion,landningar,anm').order('datum', { ascending: true }).order('av', { ascending: true }),
      sb.from('settings').select('cert_date,rep_deadline').maybeSingle(),
    ]);
    if (f.error) throw f.error;
    if (s.error) throw s.error;
    state.flights = f.data.map((r) => ({ ...r, tid: Number(r.tid) }));
    state.settings = s.data || { cert_date: null, rep_deadline: null };
    LS.saveCache();
    $('offline-msg').hidden = true;
  } catch (e) {
    $('offline-msg').hidden = false;
    $('offline-msg').textContent = navigator.onLine ? `Kunde inte hämta passen: ${felText(e)} Visar senast sparade.` : 'Ingen anslutning – visar senast sparade pass.';
  }
  render();
}

async function insertFlights(rows) {
  const { error } = await sb.from('flights').insert(rows.map((r) => ({ ...FT.normalize(r), user_id: state.user.id })));
  if (error) throw error;
  await loadAll();
}

// ---------- rendering ----------
function render() {
  if (!state.user) return;
  if (state.view === 'oversikt') renderOversikt();
  if (state.view === 'pass') renderPass();
  if (state.view === 'installningar') renderInstallningar();
}

function renderOversikt() {
  const r = FT.compute(state.flights, { cert: state.settings.cert_date });
  const ok = r.timmar >= 12 && r.landningar >= 12;
  $('lage').textContent = ok ? 'uppfyller' : 'uppfyller inte'; setClass($('lage'), ok ? 'ok' : 'bad');
  $('forsta').textContent = state.flights.length && r.forsta ? FT.datum(r.forsta) : '–';
  $('timmar').textContent = FT.tal(r.timmar); setClass($('timmar'), r.timmar >= 12 ? null : 'bad');
  $('landningar').textContent = r.landningar; setClass($('landningar'), r.landningar >= 12 ? null : 'bad');
  $('takt').textContent = r.takt != null ? FT.tal(Math.round(r.takt * 10) / 10) : '–';
  if (r.paxH == null) {
    $('paxstatus').textContent = '–'; setClass($('paxstatus'), null);
    $('paxh').textContent = '–';
  } else {
    const pax = r.paxH >= 10 && r.paxL >= 3;
    $('paxstatus').textContent = pax ? 'Tillåtet' : 'Inte än'; setClass($('paxstatus'), pax ? 'ok' : 'warn');
    $('paxh').textContent = FT.tal(r.paxH);
  }
  $('paxl').textContent = r.paxL;
  if (state.settings.rep_deadline) {
    const d = FT.parse(state.settings.rep_deadline);
    $('rep').textContent = FT.datum(d);
    const dagar = Math.round((d - FT.todayUTC()) / 864e5);
    setClass($('rep'), dagar < 0 ? 'bad' : dagar < 90 ? 'warn' : null);
    $('rep-sub').textContent = dagar < 0 ? 'Datumet har passerat' : `Senast, om ${dagar} dagar`;
  } else { $('rep').textContent = '–'; $('rep-sub').textContent = 'Ställ in datum under Inställningar'; }

  const tb = $('avfall'); tb.replaceChildren();
  for (const a of r.avfall) {
    const tr = tb.insertRow();
    const c = (t, cls) => { const td = tr.insertCell(); td.textContent = t; if (cls) td.className = cls; };
    const bh = Math.max(0, 12 - a.h), bl = Math.max(0, 12 - a.l);
    c(FT.datum(a.d)); c(FT.tal(a.h), 'num'); c(FT.tal(bh), 'num' + (bh > 0 ? ' warn' : '')); c(a.l, 'num'); c(bl, 'num' + (bl > 0 ? ' warn' : ''));
  }
  drawChart(r.avfall);
}

function drawChart(data) {
  const el = $('chart'); el.replaceChildren();
  if (data.length < 2) { el.textContent = state.flights.length ? 'Inga pass inom de senaste 12 månaderna.' : 'Inga pass ännu. Lägg till under Pass.'; return; }
  const W = Math.max(280, el.clientWidth - 16), H = 260, m = { t: 12, r: 16, b: 28, l: 34 };
  const x0 = +data[0].d, x1 = +FT.addMonths(data[data.length - 1].d, 1);
  const ymax = Math.ceil(Math.max(14, ...data.map((a) => a.h)) / 5) * 5;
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
    add('text', { x: X(d), y: H - 8, 'text-anchor': 'middle' }, FT.manad(d));
  }
  add('line', { x1: m.l, x2: W - m.r, y1: Y(12), y2: Y(12), stroke: 'var(--muted)', 'stroke-dasharray': '4 3' });
  add('text', { x: W - m.r, y: Y(12) - 5, 'text-anchor': 'end' }, '12 h');
  let p = `M${X(data[0].d)},${Y(data[0].h)}`;
  for (let i = 1; i < data.length; i++) p += `H${X(data[i].d)}V${Y(data[i].h)}`;
  p += `H${X(new Date(x1))}`;
  add('path', { d: p, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2 });
  for (const a of data) add('circle', { cx: X(a.d), cy: Y(a.h), r: 3.5, fill: a.h < 12 ? 'var(--bad)' : 'var(--accent)' });
  el.append(svg);
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; el.append(tip);
  const showTip = (ev) => {
    const rect = svg.getBoundingClientRect();
    const px = (ev.clientX - rect.left) / rect.width * W;
    let a = data[0]; for (const q of data) if (X(q.d) <= px) a = q;
    const bh = Math.max(0, 12 - a.h);
    tip.hidden = false;
    tip.textContent = `${FT.datum(a.d)}: ${FT.tal(a.h)} h, ${a.l} landn.` + (bh > 0 ? ` · behöver ${FT.tal(bh)} nya h` : '');
    const sx = X(a.d) / W * rect.width;
    tip.style.left = Math.min(Math.max(0, sx - tip.offsetWidth / 2), el.clientWidth - tip.offsetWidth) + 'px';
    tip.style.top = Math.max(0, Y(a.h) / H * rect.height - 34) + 'px';
  };
  svg.addEventListener('pointermove', showTip);
  svg.addEventListener('pointerdown', showTip);
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
}

function renderPass() {
  const har = !!LS.claudeKey;
  $('scan-on').hidden = !har; $('scan-off').hidden = har;
  const tb = $('passrows'); tb.replaceChildren();
  const sorted = [...state.flights].sort((a, b) => b.datum.localeCompare(a.datum) || (b.av || '').localeCompare(a.av || ''));
  if (!sorted.length) { const td = tb.insertRow().insertCell(); td.colSpan = 8; td.textContent = 'Inga pass ännu.'; return; }
  for (const f of sorted) {
    const tr = tb.insertRow();
    const c = (t, cls) => { const td = tr.insertCell(); td.textContent = t; if (cls) td.className = cls; return td; };
    c(f.datum); c(f.fran); c(f.till); c(FT.tal(+f.tid), 'num'); c(f.funktion); c(f.landningar, 'num'); c(f.anm || '');
    const btn = document.createElement('button'); btn.className = 'ghost small'; btn.textContent = 'Ta bort';
    btn.addEventListener('click', async () => {
      if (btn.dataset.armed !== '1') { btn.dataset.armed = '1'; btn.textContent = 'Säker?'; setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Ta bort'; }, 3000); return; }
      btn.disabled = true;
      const { error } = await sb.from('flights').delete().eq('id', f.id);
      if (error) { btn.disabled = false; btn.textContent = 'Fel'; return; }
      await loadAll();
    });
    c('').append(btn);
  }
}

function renderInstallningar() {
  $('me').textContent = state.user?.email || '';
  $('certform').cert_date.value = state.settings.cert_date || '';
  $('certform').rep_deadline.value = state.settings.rep_deadline || '';
  $('keyform').key.value = LS.claudeKey ? '••••••••' + LS.claudeKey.slice(-4) : '';
  $('keyform').model.value = LS.model === 'claude-sonnet-5-5' ? '' : LS.model;
  $('version').textContent = APP_VERSION;
  $('envname').textContent = ENV;
}

// ---------- formulär ----------
$('addform').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fd = Object.fromEntries(new FormData(ev.target));
  try {
    await insertFlights([fd]);
    msg($('addmsg'), 'Sparat.', 'ok');
    for (const k of ['tid', 'av', 'pa', 'anm']) ev.target[k].value = '';
  } catch (e) { msg($('addmsg'), felText(e), 'bad'); }
});

$('certform').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const row = { user_id: state.user.id, cert_date: ev.target.cert_date.value || null, rep_deadline: ev.target.rep_deadline.value || null };
  const { error } = await sb.from('settings').upsert(row, { onConflict: 'user_id' });
  if (error) return msg($('certmsg'), felText(error), 'bad');
  state.settings = { cert_date: row.cert_date, rep_deadline: row.rep_deadline };
  LS.saveCache();
  msg($('certmsg'), 'Sparat.', 'ok');
});

$('keyform').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const k = ev.target.key.value.trim();
  if (k && !k.startsWith('••')) {
    if (!/^sk-ant-/.test(k)) return msg($('keymsg'), 'Nyckeln ska börja med sk-ant-', 'bad');
    LS.claudeKey = k;
  }
  LS.model = ev.target.model.value.trim();
  msg($('keymsg'), 'Sparat på den här enheten.', 'ok');
  renderInstallningar();
});
$('clearkey').addEventListener('click', () => { LS.claudeKey = ''; msg($('keymsg'), 'Nyckeln är borttagen.', 'ok'); renderInstallningar(); });

// ---------- CSV ----------
$('csvfile').addEventListener('change', async (ev) => {
  const file = ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  try {
    const rows = FT.parseCSV(await file.text());
    const finns = new Set(state.flights.map(FT.nyckel));
    const nya = [], fel = [];
    rows.forEach((r, i) => {
      try { const n = FT.normalize(r); if (!finns.has(FT.nyckel(n))) { nya.push(n); finns.add(FT.nyckel(n)); } }
      catch (e) { fel.push(`rad ${i + 2}: ${e.message}`); }
    });
    if (nya.length) await insertFlights(nya);
    msg($('csvmsg'), `${nya.length} pass importerade, ${rows.length - nya.length - fel.length} fanns redan.` + (fel.length ? ` Fel: ${fel.slice(0, 3).join('; ')}` : ''), fel.length ? 'warn' : 'ok');
  } catch (e) { msg($('csvmsg'), felText(e), 'bad'); }
});
$('exportcsv').addEventListener('click', () => {
  const blob = new Blob([FT.toCSV(state.flights)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `flygtrim-${FT.iso(FT.todayUTC())}.csv`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

// ---------- fotoinläsning ----------
const SCAN_PROMPT = `Bilderna visar sidor ur en pilotloggbok (EASA-format, ett uppslag = vänster + höger sida).
Skriv av varje flygpass som en rad. Svara ENBART med en JSON-array, utan annan text, där varje objekt har:
- "datum": "ÅÅÅÅ-MM-DD" (loggboken skriver dd/mm/yy)
- "fran", "till": ICAO-kod för avgång och ankomst
- "av", "pa": avgångs- och ankomsttid UTC som "HHMM"
- "tid": total flygtid i timmar som decimaltal
- "funktion": "dual" om tiden står i Dual-kolumnen, "solo" om den står i SOLO-kolumnen, "pic" om den står i PIC-kolumnen
- "landningar": summan av dag- och nattlandningar (heltal)
- "anm": texten under Remarks and endorsements
- "osaker": kort text om något på raden är svårläst eller överstruket, annars ""
Hoppa över summeringsrader (Total this page, Brought forward, Total to date) och tomma rader.
Om tiderna av/på och total tid inte stämmer överens, använd total tid och nämn det i "osaker".`;

function shrink(file) {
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

async function scan(files) {
  const content = await Promise.all(files.map(shrink));
  content.push({ type: 'text', text: SCAN_PROMPT });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': LS.claudeKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model: LS.model, max_tokens: 8000, messages: [{ role: 'user', content }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new Error('Claude-nyckeln godtogs inte. Kontrollera den under Inställningar.');
    throw new Error(`Claude svarade ${res.status}: ${data?.error?.message || ''}`);
  }
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const s = text.indexOf('['), e = text.lastIndexOf(']');
  if (s < 0 || e < s) throw new Error('Kunde inte tolka svaret.');
  return JSON.parse(text.slice(s, e + 1)).filter((r) => r && typeof r === 'object').map((r) => {
    try { return { ...FT.normalize(r), osaker: String(r.osaker || '') }; }
    catch (err) { return { ...r, osaker: `${err.message}. ${r.osaker || ''}` }; }
  });
}

$('files').addEventListener('change', () => { $('scanbtn').disabled = !$('files').files.length; });
$('scanbtn').addEventListener('click', async () => {
  const files = [...$('files').files].slice(0, 8);
  $('scanbtn').disabled = true;
  msg($('scanmsg'), `Läser av ${files.length} bild(er)… det kan ta en halv minut.`);
  try {
    state.scanned = await scan(files);
    showReview();
    msg($('scanmsg'), `${state.scanned.length} rader hittade. Granska och spara.`);
  } catch (e) { msg($('scanmsg'), felText(e), 'bad'); }
  $('scanbtn').disabled = false;
});

function showReview() {
  const finns = new Set(state.flights.map(FT.nyckel));
  const tb = $('reviewrows'); tb.replaceChildren();
  state.scanned.forEach((r, i) => {
    const tr = tb.insertRow();
    let dup = false; try { dup = finns.has(FT.nyckel(FT.normalize(r))); } catch {}
    const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = !dup; chk.dataset.i = i; chk.className = 'pick';
    tr.insertCell().append(chk);
    for (const k of ['datum', 'fran', 'till', 'av', 'pa', 'tid', 'funktion', 'landningar', 'anm']) {
      const td = tr.insertCell(); let inp;
      if (k === 'funktion') { inp = document.createElement('select'); for (const o of ['pic', 'solo', 'dual']) inp.add(new Option(o, o)); }
      else inp = document.createElement('input');
      inp.value = r[k] ?? '';
      const upd = () => { state.scanned[i][k] = inp.value; };
      inp.addEventListener('input', upd); inp.addEventListener('change', upd);
      td.append(inp);
    }
    const note = tr.insertCell(); note.textContent = (dup ? 'Finns redan. ' : '') + (r.osaker || ''); if (dup || r.osaker) note.className = 'warn';
  });
  $('review').hidden = false;
}
$('cancelscan').addEventListener('click', () => { state.scanned = []; $('review').hidden = true; msg($('scanmsg'), ''); });
$('savescan').addEventListener('click', async () => {
  const picked = [...document.querySelectorAll('.pick')].filter((c) => c.checked).map((c) => state.scanned[+c.dataset.i]);
  if (!picked.length) return;
  try {
    await insertFlights(picked);
    msg($('scanmsg'), `${picked.length} pass sparade.`, 'ok');
    state.scanned = []; $('review').hidden = true; $('files').value = ''; $('scanbtn').disabled = true;
  } catch (e) { msg($('scanmsg'), felText(e), 'bad'); }
});

// ---------- övrigt ----------
document.querySelector('#addform [name=datum]').value = FT.iso(FT.todayUTC());
if (ENV !== 'prod') { $('envbadge').hidden = false; $('envbadge').textContent = ENV.toUpperCase(); }
let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 150); });
window.addEventListener('online', loadAll);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadAll(); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const visa = () => { $('update-banner').hidden = false; };
    if (reg.waiting && navigator.serviceWorker.controller) visa();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) visa(); });
    });
    $('reload').addEventListener('click', () => { (reg.waiting || reg.installing)?.postMessage('skipWaiting'); });
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; location.reload(); } });
}

// Starta: om ingen session finns visas inloggningen.
sb.auth.getSession().then(({ data }) => { if (!data.session) show('login'); });
