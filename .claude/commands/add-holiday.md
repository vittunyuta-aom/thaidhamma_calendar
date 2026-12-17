Help the user add a public holiday, bank holiday, or bridge day to the calendar.

Holidays now live in TWO JSON files (date-keyed maps), loaded via fetch:
- `holidays_bot.json` — bank (BOT) holidays, days banks are closed
- `holidays_general.json` — general public holidays

Each entry: `"YYYY-MM-DD": { "th": "ชื่อไทย", "en": "English name" }`

A date that is BOTH a bank and public holiday must be added to BOTH files (the app merges them
and renders it as a combined holiday).

Bridge days are still the `BRIDGES` object inside `index.html`: `"YYYY-MM-DD"` → Thai description.

Steps:
1. Ask whether this is: bank-only, public-only, both, or a bridge day.
2. Ask for the date and the Thai (+ English) name (or Thai description for a bridge day).
3. Add to the correct file(s), keeping keys in date order. For bank holidays the BOT page as of
   today wins (`node tools/sync-bot-holidays.js`); log anything unconfirmed in `UPDATE_LOG.md`.
4. A new holiday changes the bridge days: remove a bridge that is now a holiday, and re-derive that
   year's `BRIDGES` (a working weekday whose leave makes 4+ days off in a row incl. a holiday; the
   label's "หยุดยาว D – D" must name that run).
5. Run `node tools/check-data.js` (0 errors — it checks the bridge rule and labels) and show the
   added entry.

After adding, set `DATA_UPDATED` in `index.html` to today's date so the header's "อัปเดตข้อมูล" date stays current,
then run `node tools/csp.js --write` (BRIDGES and DATA_UPDATED are inside the script the CSP allows by hash).
