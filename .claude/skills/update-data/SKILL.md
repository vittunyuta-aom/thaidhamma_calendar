---
name: update-data
description: Refresh the calendar's data from the official sources — sync courses from thaidhamma.net and Dhammatapoda, bank holidays from the Bank of Thailand page, check public holidays and bridge days, validate, log the run in UPDATE_LOG.md and bump DATA_UPDATED. Run only when the owner asks ("อัปเดตเว็บ", "อัปเดตข้อมูล", "ไปอ่าน skill แล้วอัปเดต", "update/refresh/sync the data").
---

# Update the thaidhamma calendar data

Goal: bring `dhamma_events.json`, `holidays_bot.json`, `holidays_general.json` and `BRIDGES`
(in `index.html`) in line with the official sources, have the change checked, and hand it to the
owner for review. Read `CLAUDE.md` first — data formats, the year-boundary trap, the day-count checksum.

Run on request only — the owner comes back from time to time and says "อัปเดตเว็บ". Do the whole
run without stopping for questions unless a rule below says to ask.

**Owner's rules**
- Courses: the **websites** are the source of truth. The yearly PDF is optional — never wait for it
  or ask for it; use it only if the owner offers one for a year the websites don't list yet.
- Bank holidays: **the BOT page as of the day you look always wins** — add, rename and remove so our
  file matches it, special one-off holidays included.
- A source that cannot be reached (site down, refused, empty data, layout changed): **log it in
  `UPDATE_LOG.md` and carry on with the data we already have.** Do not guess and do not block the
  run waiting for the owner.
- A course that disappears from its website is marked cancelled with the date we found out
  (`sync-courses.js --apply` does this); cancelled courses are never deleted.
- Every run gets an entry in `UPDATE_LOG.md`, even when nothing changed.
- Never merge to `main` yourself: push to the working branch, show the owner the change, merge only
  when they say so.

## 0. Baseline

```bash
git pull --ff-only
node tools/check-data.js        # note every WARN/ERROR before changing anything
```

## 1. Courses — `tools/sync-courses.js`

```bash
node tools/sync-courses.js            # dry run: NEW / CHANGED / URL FILLED / GONE
node tools/sync-courses.js --apply    # writes NEW, CHANGED and URL FILLED
```

It reads two pages, each listing every upcoming course:
- thaidhamma.net — `https://www.thaidhamma.net/index.php?option=com_thaidhamma&Itemid=39&filter_locationid=0&lang=th`
- Dhammatapoda — `https://course.dhammatapoda.org/course`

and matches them to the JSON by registration `url` (course id), not by name.
- **CHANGED** — usually a cancellation (`… ยกเลิก (Cancelled)`) or a reworded course name. A new
  wording creates a new หลักสูตร filter entry; if it is only cosmetic, say so in the report.
- **GONE** — in our file, starts today or later, but no longer on the site. `--apply` turns it
  into `<code> ยกเลิก (Cancelled)` with `cancelled_on` = today; the popover shows
  "(อัปเดตเมื่อ …)". Every newly cancelled course gets the same stamp. List them in the report.
- **FAILED** for a site → the network refused it or the page layout changed. Report it; nothing
  from that site is reported as GONE.

A new year's courses appear on the sites as they are published, so this one command covers both
"new courses" and "next year's schedule". Use `tools/import-schedule.js <pdf>` only for a PDF the
owner gave you (see `tools/README.md`); the sync afterwards fills in the urls.

## 2. Bank holidays — `tools/sync-bot-holidays.js`

```bash
node tools/sync-bot-holidays.js          # dry run: + / ~ / - per year BOT publishes
node tools/sync-bot-holidays.js --apply  # make holidays_bot.json match BOT exactly
```

Source: `https://www.bot.or.th/th/financial-institutions-holiday.html` (the calendar widget's data).
Also read the text above the widget on that page — BOT announces special one-off holidays there
(e.g. "กำหนดให้วันพุธที่ 16 ธันวาคม 2569 เป็นวันหยุดทำการ…เป็นกรณีพิเศษ").

How BOT's page works: the HTML holds only the announcement text; the day-by-day list is loaded by
the page's script from a separate data URL (`…holidaycalendar_copy.yearslist.json`, then
`….model.<year>.json`), which is what the script reads. If it says **"BOT returned an EMPTY year
list"** or any fetch fails (on 2026-12-17 the list was empty and the owner could not open the site
either): act on the announcement text you can read, log the rest as unreachable in
`UPDATE_LOG.md`, and keep our existing bank-holiday data.

A day that is both a bank and a public holiday must also be in `holidays_general.json`.

## 3. Public holidays — `holidays_general.json` (manual)

Sources: Cabinet resolution on the year's holidays (มติ ครม., สำนักเลขาธิการคณะรัฐมนตรี `soc.go.th`),
Royal Gazette `ratchakitcha.soc.go.th`; cross-check with the year's myhora / kapook holiday page.
Watch: Buddhist days move every year, ชดเชย days, วันพืชมงคล (announced separately, government only),
special holidays added during the year. Never compute lunar dates or fill in from memory — if the
list is not out yet, say so and leave the provisional entries.

## 4. Bridge days — `BRIDGES` in `index.html`

A bridge day is one working weekday that, taken as leave, joins a holiday to a weekend (or two
holiday blocks). Derive from the merged holiday list; format
`'YYYY-MM-DD': 'ลา 1 วัน หยุดยาว <ช่วงวันที่> (<ชื่อวันหยุด>)'`, in date order. Show the owner the
proposed list before writing it. Remove a bridge that a new holiday has made a real holiday.

## 5. Log, check, stamp, hand over

1. Add an entry at the top of `UPDATE_LOG.md` (same layout as the previous ones): each source
   ✅ / ⚠️ / ❌ with what happened, what changed, what is still open.
2. `node tools/check-data.js` → must end with `0 error(s)`; explain each remaining WARN.
3. Set `DATA_UPDATED` in `index.html` to today — only if data changed.
4. Run the **change-checker** agent on the change (it is required before every commit; a hook also
   runs the validator on every data edit and before `git commit`).
5. Commit to the working branch with a message that lists the sources checked and the date, push.
6. Report to the owner in Thai: sources reached / refused, what changed (courses added / changed /
   cancelled, GONE list, holidays, bridges), what is provisional or not announced yet, and the diff
   summary (`git diff origin/main...HEAD --stat`). Ask before merging to `main`.
7. After a merge: Pages deploys from `main`; verify the live JSON with cache disabled.
