// Flygtrim – ren logik utan DOM eller nätverk, så att den går att testa.
(function (root) {
  const MAN = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

  const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const iso = (d) => d.toISOString().slice(0, 10);
  const datum = (d) => `${d.getUTCDate()} ${MAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const manad = (d) => `${MAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const tal = (x) => (Math.round(x * 100) / 100).toString().replace('.', ',');
  const addMonths = (d, n) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; };
  const addDays = (d, n) => new Date(+d + n * 864e5);
  const todayUTC = (now = new Date()) => new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const utfall = (d) => addDays(addMonths(d, 12), 1); // första dagen passet inte längre räknas

  /** Räknar flygvana enligt TSFS 2021:26 från en lista pass. */
  function compute(flights, { cert = null, today = todayUTC() } = {}) {
    const fl = flights.map((f) => ({ d: parse(f.datum), tid: +f.tid, land: +f.landningar }));
    const start = addMonths(today, -12);
    const inWin = fl.filter((f) => f.d >= start && f.d <= today).sort((a, b) => a.d - b.d);
    const timmar = sum(inWin, (f) => f.tid);
    const landningar = sum(inWin, (f) => f.land);

    const avfall = [{ d: today, h: timmar, l: landningar }];
    const groups = new Map();
    for (const f of inWin) { const k = iso(utfall(f.d)); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
    let h = timmar, l = landningar, underH = null, underL = null;
    for (const k of [...groups.keys()].sort()) {
      const fs = groups.get(k);
      h = Math.max(0, h - sum(fs, (f) => f.tid));
      l -= sum(fs, (f) => f.land);
      const d = parse(k);
      if (!underH && h < 12 - 1e-9) underH = d;
      if (!underL && l < 12) underL = d;
      avfall.push({ d, h, l });
    }
    let forsta = underH && underL ? (underH < underL ? underH : underL) : (underH || underL);
    if (timmar < 12 || landningar < 12) forsta = today;
    const man = forsta ? Math.max(1, (forsta - today) / (30.44 * 864e5)) : null;
    const certD = cert ? parse(cert) : null;
    return {
      timmar, landningar, forsta, avfall,
      takt: man ? 12 / man : null,
      paxH: certD ? sum(fl.filter((f) => f.d > certD && f.d <= today), (f) => f.tid) : null,
      paxL: sum(fl.filter((f) => f.d > addDays(today, -90) && f.d <= today), (f) => f.land),
    };
  }

  /** Normaliserar ett pass från formulär, CSV eller fotoinläsning. Kastar Error med svensk text. */
  function normalize(r) {
    const datumS = String(r.datum ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datumS) || isNaN(parse(datumS)) || iso(parse(datumS)) !== datumS) throw new Error(`Ogiltigt datum: ${datumS || '(tomt)'}`);
    const tid = Number(String(r.tid ?? '').replace(',', '.'));
    if (!(tid > 0 && tid <= 24)) throw new Error('Flygtiden måste vara mellan 0 och 24 h');
    const land = Number(String(r.landningar ?? '0').trim() || 0);
    if (!Number.isInteger(land) || land < 0 || land > 200) throw new Error('Ogiltigt antal landningar');
    const funktion = String(r.funktion ?? '').trim().toLowerCase();
    if (!['dual', 'solo', 'pic'].includes(funktion)) throw new Error('Funktion måste vara dual, solo eller pic');
    const klock = (v) => { const s = String(v ?? '').replace(/\D/g, ''); return s ? s.padStart(4, '0').slice(-4) : ''; };
    const plats = (v) => String(v ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
    return {
      datum: datumS, fran: plats(r.fran), till: plats(r.till), av: klock(r.av), pa: klock(r.pa),
      tid: Math.round(tid * 100) / 100, funktion, landningar: land, anm: String(r.anm ?? '').trim().slice(0, 200),
    };
  }

  const nyckel = (f) => `${f.datum}|${f.av || ''}|${Number(f.tid)}`;

  /** Enkel CSV-läsare (komma, citattecken). */
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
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

  function toCSV(flights) {
    const cols = ['datum', 'fran', 'till', 'av', 'pa', 'tid', 'funktion', 'landningar', 'anm'];
    const esc = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return [cols.join(','), ...flights.map((f) => cols.map((c) => esc(f[c])).join(','))].join('\n') + '\n';
  }

  /** Plockar ut engångsnyckeln ur Supabase-länken i inloggningsmejlet.
   *  Länken ser ut som https://<ref>.supabase.co/auth/v1/verify?token=<hash>&type=magiclink&redirect_to=…
   *  (eller en egen länk med token_hash=…). Returnerar {token, type} eller null. */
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

  root.FT = { MAN, parse, iso, datum, manad, tal, addMonths, addDays, todayUTC, compute, normalize, nyckel, parseCSV, toCSV, tokenFromLink };
})(typeof window !== 'undefined' ? window : globalThis);
