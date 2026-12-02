# Flygtrim

En PWA som håller koll på aktuell erfarenhet för UL-certifikat (TSFS 2021:26):

- 12 h flygtid och 12 starter/landningar de senaste 12 månaderna (rullande)
- när du tidigast hamnar under gränsen, och vad du behöver ha flugit inför varje datum
- passagerare: 10 h efter certifikatet och 3 landningar senaste 90 dagarna
- senaste datum för repetitionsutbildning med instruktör

Statiska filer på GitHub Pages, data och inloggning i Supabase. Inloggning med engångskod via e-post,
inget lösenord. Varje användare ser bara sina egna pass (row level security). Fotoinläsning av
loggbokssidor med användarens egen Claude-nyckel, som bara sparas på enheten.

## Filer

| | |
|---|---|
| `index.html`, `styles.css`, `app.js`, `logic.js` | appen |
| `config.js` | Supabase-adress och publik nyckel för dev och prod |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: offline-skal och hemskärmsikon |
| `vendor/supabase.js` | supabase-js 2.120.0 (UMD), så appen inte beror på ett CDN |
| `supabase/migrations/` | databasschema och regler |
| `.github/workflows/supabase-migrations.yml` | valfritt: kör migrationer automatiskt |
| `import/loggbok-sid26-29.csv` | dina 23 pass från loggboken, för import |

## 1. Supabase – två projekt

Skapa två projekt på supabase.com, t.ex. `flygtrim-dev` och `flygtrim-prod`, region Stockholm (eu-north-1)
eller Frankfurt. Gör följande i **båda**:

1. **Schema:** SQL Editor → klistra in `supabase/migrations/20261202000000_init.sql` → Run.
   (Eller med CLI: `supabase link --project-ref <ref>` och `supabase db push`.)
2. **Inloggning:** Authentication → Sign In / Providers → Email: på. *Confirm email* på.
3. **Mejlet:** standardmallen med länk fungerar. På iPhone öppnas en länk i Safari och inte i den
   installerade appen, så i appen håller du fingret på länken i mejlet → *Kopiera länk* → klistrar in
   den i inloggningsrutan (eller trycker *Klistra in*). Appen verifierar länkens engångsnyckel själv.
   **Öppna inte länken först** – den kan bara användas en gång.

   Vill du hellre ha en sexsiffrig kod (kräver egen SMTP, se nedan): Authentication → Emails →
   Templates → *Magic Link* och *Confirm signup*, lägg in `{{ .Token }}` i mallen. Appen tar emot båda.
4. **Adresser:** Authentication → URL Configuration
   - dev: Site URL `http://localhost:8000`
   - prod: Site URL `https://<ditt-namn>.github.io/flygtrim/`
5. **Nycklar:** Project Settings → API → kopiera *Project URL* och *anon/publishable key* till
   `config.js` (dev resp. prod). Använd **aldrig** `service_role`-nyckeln i appen.

### Prod: egen e-post

Supabase inbyggda e-post är bara för test och har låga gränser. I prod: Authentication → Emails →
SMTP Settings och koppla t.ex. Resend eller din vanliga e-postleverantör.

### Stäng nyregistrering (valfritt)

När du och de som ska använda appen har loggat in en gång: Authentication → Sign In / Providers →
stäng av *Allow new users to sign up*. Då kan ingen annan skapa konto i ditt projekt.

### Håll gratisprojektet vaket

Gratisprojekt pausas efter en vecka utan aktivitet. En automation i Home Assistant som anropar
databasen några gånger i veckan räcker:

```yaml
# configuration.yaml
rest_command:
  flygtrim_ping:
    url: "https://<prod-ref>.supabase.co/rest/v1/rpc/ping"
    method: POST
    headers:
      apikey: "<prod anon key>"
      Content-Type: "application/json"
    payload: "{}"
```

och en automation med tidstrigger (t.ex. måndag och torsdag 04:00) som kör `rest_command.flygtrim_ping`.

## 2. GitHub Pages

1. Skapa repot `flygtrim` och pusha innehållet i den här mappen till `main`.
2. Settings → Pages → *Deploy from a branch* → `main` / `(root)`.
3. Appen finns på `https://<ditt-namn>.github.io/flygtrim/`. Där används prod-miljön automatiskt.

`.nojekyll` gör att GitHub publicerar filerna som de är.

### Lokalt mot dev

```sh
python3 -m http.server 8000
```
och öppna `http://localhost:8000`. En gul DEV-etikett visar att du är mot dev.
`?env=prod` eller `?env=dev` i adressen tvingar en miljö.

## 3. Första gången i appen

1. Öppna appen i Safari → Dela → *Lägg till på hemskärmen*. Öppna sedan från hemskärmen.
2. Logga in med e-post och koden du får.
3. Inställningar → fyll i certifikatdatum (2026-10-30) och senaste datum för repetitionsutbildning.
4. Inställningar → *Importera CSV* → välj `import/loggbok-sid26-29.csv` (spara den i Filer först).
5. Valfritt: lägg in din Claude-nyckel (från console.anthropic.com) för fotoinläsning.
   Nyckeln behöver läggas in en gång per enhet.

## Ny version

Höj `VERSION` i `sw.js` (och `APP_VERSION` i `app.js`) vid varje publicering. Då visar appen
*Ny version av Flygtrim finns – Ladda om* i stället för att hålla kvar den gamla.

## Databasändringar

Lägg en ny fil i `supabase/migrations/` (`ÅÅÅÅMMDDhhmmss_beskrivning.sql`). Kör mot dev först och
sedan mot prod. Workflowen i `.github/workflows/` gör det automatiskt om du lägger in hemligheterna
som står i filen: push till en annan gren → dev, push till `main` → prod.

## Integritet

- Passen lagras i ditt Supabase-projekt och syns bara för den inloggade användaren.
- Claude-nyckeln sparas i webbläsarens lokala lagring på enheten och skickas bara till Anthropic.
- Foton skickas till Anthropic för avläsning och sparas inte av Flygtrim.

Flygtrim är ett hjälpmedel. Loggboken och regelverket gäller.
