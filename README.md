# Flygtrim

A PWA that tracks recency of experience for the Swedish UL pilot certificate (TSFS 2021:26):

- 12 hours of flight time and 12 take-offs/landings in the last 12 months (rolling)
- the earliest date you fall below the limit, and how much you need to have flown by each date
- passengers: 10 hours after the certificate was issued and 3 landings in the last 90 days
- the deadline for refresher training with an instructor

Static files on GitHub Pages; data and sign-in in Supabase. Password-less sign-in by email. Each user
only sees their own flights (row level security). Logbook pages can be read from photos with the
user's own Claude API key, which is stored only on the device.

**Language:** the app UI is Swedish. Everything else in this repository – code, comments, docs and
commit messages – is English.

## Files

| | |
|---|---|
| `index.html`, `styles.css`, `app.js`, `logic.js` | the app (`logic.js` is pure logic without DOM or network) |
| `config.js` | Supabase URL and public key for dev and prod |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: offline shell and home-screen icon |
| `vendor/supabase.js` | supabase-js 2.120.0 (UMD), vendored so the app does not depend on a CDN |
| `supabase/migrations/` | database schema and policies |
| `.github/workflows/supabase-migrations.yml` | optional: applies migrations automatically |

## 1. Supabase – two projects

Create two projects on supabase.com, e.g. `flygtrim-dev` and `flygtrim-prod`, in an EU region.
On creation, keep *Enable Data API*, *Grant API access to new tables automatically* and
*Enable RLS on new tables automatically* checked, and the default Postgres type.

Then, in **both** projects:

1. **Schema:** SQL Editor → run every file in `supabase/migrations/` in order.
   (Or with the CLI: `supabase link --project-ref <ref>` and `supabase db push`.)
2. **Sign-in:** Authentication → Sign In / Providers → Email: enabled, *Confirm email* enabled.
3. **Email:** the default template with a link works. On iPhone a link opens in Safari rather than in
   the installed app, so in the app you long-press the link in the email → *Copy Link* → paste it into
   the sign-in field (or tap *Klistra in*). The app verifies the link's one-time token itself.
   **Do not open the link first** – it can only be used once.

   To send a numeric code instead (requires custom SMTP, see below): Authentication → Emails →
   Templates → *Magic link* and *Confirm sign up*, and include `{{ .Token }}`. The app accepts both.
4. **URLs:** Authentication → URL Configuration
   - dev: Site URL `http://localhost:8000`
   - prod: Site URL `https://<your-user>.github.io/flygtrim/`
5. **Keys:** Project Settings → API → copy the *Project URL* and the *publishable/anon key* into
   `config.js` (dev and prod). **Never** use the secret/`service_role` key in the app.

### Prod: custom SMTP

Supabase's built-in email is meant for testing: it has low rate limits and generally only delivers to
members of the project's team. For prod, set up Authentication → Emails → SMTP Settings, e.g. with an
iCloud or Gmail app password, Resend or your regular mail provider. Rate limits can then be raised under
Authentication → Rate Limits.

### Close sign-ups (optional)

Once everyone who should use the app has signed in once: Authentication → Sign In / Providers →
disable *Allow new users to sign up*.

### Keep the free project awake

Free projects pause after a week without database activity. A Home Assistant automation that calls the
database a couple of times a week is enough:

```yaml
# configuration.yaml
rest_command:
  flygtrim_ping:
    url: "https://<prod-ref>.supabase.co/rest/v1/rpc/ping"
    method: POST
    headers:
      apikey: "<prod publishable key>"
      Content-Type: "application/json"
    payload: "{}"
```

and an automation with a time trigger (e.g. Monday and Thursday 04:00) that calls `rest_command.flygtrim_ping`.

## 2. GitHub Pages

Settings → Pages → *Deploy from a branch* → `main` / `(root)`. The app is served at
`https://<your-user>.github.io/flygtrim/`, where it uses the prod environment automatically.
`.nojekyll` makes GitHub publish the files as they are.

### Running locally against dev

```sh
python3 -m http.server 8000
```

and open `http://localhost:8000`. A yellow DEV badge shows that you are on dev.
`?env=prod` or `?env=dev` in the URL forces an environment.

## 3. First use

1. Open the app in Safari → Share → *Add to Home Screen*, then open it from the home screen.
2. Sign in with your email.
3. *Inställningar* → enter the certificate issue date and the refresher training deadline.
4. *Inställningar* → *Importera CSV* to import existing flights (save the file in Files first).
   **Never commit CSV files with flight data to this repository** – it is public, and `.gitignore`
   blocks `*.csv`.
5. Optional: add your Claude API key (from console.anthropic.com) for photo scanning. The key has to be
   entered once per device.

### CSV format

Columns `flight_date, dep_airport, arr_airport, off_time, on_time, flight_hours, role, landings, remarks`,
with `role` one of `dual`, `solo`, `pic`. The Swedish column names used by earlier exports
(`datum, fran, till, av, pa, tid, funktion, landningar, anm`) are also accepted. Rows that already exist
(same date, off time and flight time) are skipped.

## Releasing a new version

Bump `VERSION` in `sw.js` and `APP_VERSION` in `app.js`. The installed app then shows a
"new version – reload" banner instead of serving the old files from its cache.

## Database changes

Add a new file in `supabase/migrations/` (`YYYYMMDDhhmmss_description.sql`). Apply it to dev first, then
prod. The workflow in `.github/workflows/` does this automatically once the secrets listed in it are set:
a push to another branch goes to dev, a push to `main` goes to prod.

## Privacy

- Flights are stored in your Supabase project and are only visible to the signed-in user.
- The Claude key is stored in the browser's local storage on the device and is only sent to Anthropic.
- Photos are sent to Anthropic for reading and are not stored by Flygtrim.

Flygtrim is an aid. The logbook and the regulations take precedence.
