# PharmaCare Manager 1.4.0

Pharmacy till, stock, expiry and money records. Runs as a web app (`docs/`) and as an Android app (`android/`).

## Web app

Served by GitHub Pages from the `main` branch, top folder (repository Settings, Pages, "Deploy from a branch").
`index.html` there forwards to the built app in `docs/`.
After the first visit it opens without internet and can be added to the home screen.

Records are stored **only in the browser that made them**. Nothing is sent to GitHub or any server, so two devices do not
share stock, and clearing the browser data erases the records. Save a backup (More, Backup) regularly. The Android app and
the web app keep separate records; move between them with a backup file.

On a screen 900 px wide or more, Sell becomes a till: USB or Bluetooth barcode scanners work, F2 searches, F4 holds, F8 lists
held sales and F9 takes payment. Card payments are recorded, not processed: take the money on the bank's machine first.

Online orders (More, Online orders) covers orders from Ghana's national e-pharmacy platform, WhatsApp or the phone: pharmacist
check, packing, courier, counselling and the record of each sale. The app can also save a public order page for over-the-counter
items. Only a pharmacy registered with the Pharmacy Council may sell online, so the page stays a preview until the registration
number and the Council's authorisation are entered. The app does not connect to the national platform: copy its orders in.

The symptom guide must be reviewed and switched on by a pharmacist. The app does not replace a pharmacist's judgement.

## Source

- `www/` the app: `core.js` (database and rules), `app.js` (screens), `files.js` (PDF, Excel, receipts), `app.css`
- `www/drugs.js` the preloaded drug list, `www/guide.js` the symptom guide rules and their sources
- `web/` what the browser version adds: database in IndexedDB, offline support, icons, `build.py`
- `docs/` built web app. Do not edit: run `python3 web/build.py`
- `android/` native layer and `build.sh` (copy `www` to `android/assets/www`, raise `versionCode`, run it).
  The signing key is deliberately not in this repository; keep it safe and private.
- `test/` `cd lib && npm i`, then `node test/web.mjs` (browser version) or `node test/run.mjs` (app screens and rules)

Third-party code, fonts and data: see `THIRD_PARTY.md`.
