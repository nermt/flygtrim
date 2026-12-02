// Flygtrim – pure logic with no DOM or network access, so it can be tested on its own.
// User-facing strings (month names, error messages) are Swedish on purpose: the app UI is Swedish.
(function (root) {
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

  const parseDate = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const isoDate = (d) => d.toISOString().slice(0, 10);
  const fmtDate = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const fmtMonth = (d) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const fmtNum = (x) => (Math.round(x * 100) / 100).toString().replace('.', ',');
  const addMonths = (d, n) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; };
  const addDays = (d, n) => new Date(+d + n * 864e5);
  const todayUTC = (now = new Date()) => new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const expiresOn = (d) => addDays(addMonths(d, 12), 1); // first day a flight no longer counts

  /** Recency per TSFS 2021:26, computed from a list of flights. */
  function computeRecency(flights, { certDate = null, today = todayUTC() } = {}) {
    const fl = flights.map((f) => ({ d: parseDate(f.flight_date), hours: +f.flight_hours, landings: +f.landings }));
    const start = addMonths(today, -12);
    const inWindow = fl.filter((f) => f.d >= start && f.d <= today).sort((a, b) => a.d - b.d);
    const hours = sum(inWindow, (f) => f.hours);
    const landings = sum(inWindow, (f) => f.landings);

    // Step through the dates on which flights drop out of the 12-month window.
    const dropoff = [{ d: today, hours, landings }];
    const groups = new Map();
    for (const f of inWindow) { const k = isoDate(expiresOn(f.d)); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
    let h = hours, l = landings, belowHours = null, belowLandings = null;
    for (const k of [...groups.keys()].sort()) {
      const fs = groups.get(k);
      h = Math.max(0, h - sum(fs, (f) => f.hours));
      l -= sum(fs, (f) => f.landings);
      const d = parseDate(k);
      if (!belowHours && h < 12 - 1e-9) belowHours = d;
      if (!belowLandings && l < 12) belowLandings = d;
      dropoff.push({ d, hours: h, landings: l });
    }
    let firstShortfall = belowHours && belowLandings ? (belowHours < belowLandings ? belowHours : belowLandings) : (belowHours || belowLandings);
    if (hours < 12 || landings < 12) firstShortfall = today;
    const months = firstShortfall ? Math.max(1, (firstShortfall - today) / (30.44 * 864e5)) : null;
    const cert = certDate ? parseDate(certDate) : null;
    return {
      hours, landings, firstShortfall, dropoff,
      hoursPerMonth: months ? 12 / months : null,
      paxHours: cert ? sum(fl.filter((f) => f.d > cert && f.d <= today), (f) => f.hours) : null,
      paxLandings90d: sum(fl.filter((f) => f.d > addDays(today, -90) && f.d <= today), (f) => f.landings),
    };
  }

  // Accept both the English column names and the Swedish ones used by older CSV exports.
  const ALIASES = {
    flight_date: ['flight_date', 'date', 'datum'],
    dep_airport: ['dep_airport', 'from', 'fran'],
    arr_airport: ['arr_airport', 'to', 'till'],
    off_time: ['off_time', 'off', 'av'],
    on_time: ['on_time', 'on', 'pa'],
    flight_hours: ['flight_hours', 'hours', 'tid'],
    role: ['role', 'funktion'],
    landings: ['landings', 'landningar'],
    remarks: ['remarks', 'anm'],
  };
  const pick = (r, key) => { for (const a of ALIASES[key]) if (r[a] != null && r[a] !== '') return r[a]; return ''; };

  /** Normalizes a flight from the form, a CSV row or a photo scan. Throws Error with a Swedish message. */
  function normalizeFlight(r) {
    const date = String(pick(r, 'flight_date')).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(parseDate(date)) || isoDate(parseDate(date)) !== date) throw new Error(`Ogiltigt datum: ${date || '(tomt)'}`);
    const hours = Number(String(pick(r, 'flight_hours')).replace(',', '.'));
    if (!(hours > 0 && hours <= 24)) throw new Error('Flygtiden måste vara mellan 0 och 24 h');
    const landings = Number(String(pick(r, 'landings') || '0').trim() || 0);
    if (!Number.isInteger(landings) || landings < 0 || landings > 200) throw new Error('Ogiltigt antal landningar');
    const role = String(pick(r, 'role')).trim().toLowerCase();
    if (!['dual', 'solo', 'pic'].includes(role)) throw new Error('Funktion måste vara dual, solo eller pic');
    const clock = (v) => { const s = String(v ?? '').replace(/\D/g, ''); return s ? s.padStart(4, '0').slice(-4) : ''; };
    const airport = (v) => String(v ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
    return {
      flight_date: date,
      dep_airport: airport(pick(r, 'dep_airport')),
      arr_airport: airport(pick(r, 'arr_airport')),
      off_time: clock(pick(r, 'off_time')),
      on_time: clock(pick(r, 'on_time')),
      flight_hours: Math.round(hours * 100) / 100,
      role,
      landings,
      remarks: String(pick(r, 'remarks')).trim().slice(0, 200),
    };
  }

  /** Key used to detect duplicates on import. */
  const flightKey = (f) => `${f.flight_date}|${f.off_time || ''}|${Number(f.flight_hours)}`;

  /** Minimal CSV parser (comma separated, double-quote escaping). Returns objects keyed by lowercased header. */
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', quoted = false;
    text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = ''; if (row.some((x) => x !== '')) rows.push(row); row = [];
      } else cell += c;
    }
    row.push(cell); if (row.some((x) => x !== '')) rows.push(row);
    if (!rows.length) return [];
    const head = rows[0].map((h) => h.trim().toLowerCase());
    return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  }

  const CSV_COLUMNS = ['flight_date', 'dep_airport', 'arr_airport', 'off_time', 'on_time', 'flight_hours', 'role', 'landings', 'remarks'];

  function toCSV(flights) {
    const esc = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return [CSV_COLUMNS.join(','), ...flights.map((f) => CSV_COLUMNS.map((c) => esc(f[c])).join(','))].join('\n') + '\n';
  }

  /** Extracts the one-time token from the Supabase link in the sign-in email.
   *  The link looks like https://<ref>.supabase.co/auth/v1/verify?token=<hash>&type=magiclink&redirect_to=…
   *  (or a custom link carrying token_hash=…). Returns {token, type} or null. */
  function tokenFromLink(text) {
    const m = String(text).match(/https?:\/\/\S+/);
    if (!m) return null;
    let url;
    try { url = new URL(m[0].replace(/[>)\]"'.,]+$/, '')); } catch { return null; }
    const p = url.searchParams;
    const token = p.get('token_hash') || p.get('token');
    if (!token || token.length < 16) return null;
    const t = (p.get('type') || '').toLowerCase();
    const type = t === 'magiclink' || t === 'signup' ? t : t === 'email' ? 'email' : null;
    return { token, type };
  }

  root.FT = {
    MONTHS, parseDate, isoDate, fmtDate, fmtMonth, fmtNum, addMonths, addDays, todayUTC,
    computeRecency, normalizeFlight, flightKey, parseCSV, toCSV, tokenFromLink,
  };
})(typeof window !== 'undefined' ? window : globalThis);
