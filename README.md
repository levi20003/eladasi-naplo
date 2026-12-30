# Eladási napló

Napló használt holmit árulóknak: eladások, készlet, bizonylatok, adóhatárok és éves összesítő.

| Hely | Mi van benne |
|---|---|
| `index.html`, `aszf.html`, `adatkezeles.html`, `elallas.html` | Nyitóoldal kalkulátorral, jogi oldalak |
| `app/` | Az alkalmazás (telepíthető weboldal, fordítási lépés nélkül) |
| `supabase/` | Adatbázis és a három szerveroldali függvény: `api`, `stripe-webhook`, `scan` |
| `config.js` | Kapcsolók, nyilvános kulcs, eladói adatok |

`live: false` mellett az app csak a készüléken tárol adatot, regisztráció és fizetés nélkül.

## Élesítés

1. Futtasd sorrendben a `supabase/migrations` összes SQL-jét (a `live: true` előtt mindegyik kell), és telepítsd a három függvényt. A `stripe-webhook` függvénynél a JWT-ellenőrzés legyen kikapcsolva, mert a Stripe aláírását ellenőrzi.
2. Titkok a Supabase-ben: `SITE_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PRICE_MONTH`, `PRICE_YEAR`, `PRICE_BIZ`. A képről rögzítéshez `ANTHROPIC_API_KEY`, és ha más modell kell, `AI_MODEL`.
3. Stripe webhook: `checkout.session.completed` és `customer.subscription.*` események.
4. Supabase Auth: saját SMTP, a weboldal címe a Site URL és a Redirect URLs között, jelszó legalább 10 karakter.
5. `config.js`: eladói adatok, majd `live: true`. A képről rögzítéshez `ai: true`.

## Adószabályok

Az `app/tax.js` évhez köti a szabályokat, az app és a kalkulátor ugyanazt a számítást használja. Új évet csak hivatalos (NAV vagy jogszabályi) forrás ellenőrzése után vegyél fel, forrással és dátummal. Hiányzó évnél az app nem mutat határt és adót.

## Tesztek

- `npm test`: számítás, mentés, visszatöltés
- `npm run test:db`: jogosultságok és lomtár, csak eldobható Postgresen
- `npm run test:ui`: felület telefonméretben (`npm install --no-save playwright@1.63.0 && npx playwright install chromium`)

A GitHub mindhármat lefuttatja minden pull requestnél és a main ág minden változásánál.
