---
name: update-data
description: Refresh the calendar's data from the official sources — check thaidhamma.net and Dhammatapoda for new/changed/cancelled courses, the Bank of Thailand and Cabinet announcements for bank and public holidays, work out bridge days, validate, and bump DATA_UPDATED. Use when asked to "update/refresh/sync the data", "อัปเดตข้อมูล", "เช็คว่ามีคอร์สใหม่ไหม", "BOT ประกาศวันหยุดหรือยัง", or at the start of a new year.
---

# Update the thaidhamma calendar data

Goal: bring `dhamma_events.json`, `holidays_bot.json`, `holidays_general.json` and `BRIDGES`
(in `index.html`) in line with the official sources, then validate and report.
Read `CLAUDE.md` first — it has the data formats, the year-boundary trap and the day-count checksum.

## 0. Baseline

```bash
git pull --ff-only
node tools/check-data.js        # the validator; note every WARN/ERROR before changing anything
```

Record: event date range, holiday years present, last bridge date, `DATA_UPDATED`.

## 1. Where to check — sources

| Data | Source (official first) | What to look for |
|---|---|---|
| Courses (Dhamma.org Thailand) | thaidhamma.net schedule: `https://www.thaidhamma.net/index.php?option=com_thaidhamma&Itemid=39&filter_locationid=0&lang=th` (one `filter_locationid` per venue) | new courses, changed dates, `ยกเลิก (Cancelled)`, new venues. Each row's detail page is `...task=coursedetail&id=<ID>&Itemid=39` → that is the `url` |
| Courses (yearly PDF) | "กำหนดการอบรมวิปัสสนากรรมฐาน ณ ศูนย์วิปัสสนาฯ ต่าง ๆ ปี พ.ศ. 25NN" on thaidhamma.net, usually published late in the previous year | a whole new year → import with `node tools/import-schedule.js <pdf>` (dry run) then `--merge` (see `tools/README.md`). Website wins over the PDF |
| Courses (Dhammatapoda, Khao Yai) | `https://course.dhammatapoda.org/course` | codes `DTD…`; url `https://course.dhammatapoda.org/course/detail/<CODE>` |
| Bank holidays | Bank of Thailand: `https://www.bot.or.th/th/financial-institutions-holiday.html` (ประกาศ ธปท. เรื่อง วันหยุดตามประเพณีของสถาบันการเงิน ประจำปี) — usually announced in the 4th quarter of the previous year | the full year list. Bank-only days → `holidays_bot.json` only |
| Public holidays | Cabinet resolution on annual public holidays (มติ ครม. / สำนักเลขาธิการคณะรัฐมนตรี, `soc.go.th`), Royal Gazette `ratchakitcha.soc.go.th`. Cross-check: myhora / kapook calendar pages for the year | Buddhist-day dates (มาฆ/วิสาข/อาสาฬห/เข้าพรรษา, lunar → change every year), ชดเชย days, วันพืชมงคล (announced separately, government-only, not a bank holiday) |
| Special one-off holidays | Cabinet news during the year (วันหยุดพิเศษ / วันหยุดราชการเพิ่มเติม) and any matching BOT announcement | add to the file(s) that the announcement covers; these often turn an existing bridge day into a real holiday → remove that bridge |

If a fetch is refused by the network (cloud sessions only allow listed hosts), ask the user to
allow the host (`www.thaidhamma.net`, `www.bot.or.th`, `course.dhammatapoda.org`, `www.soc.go.th`)
or to paste the list / attach the PDF. Never fill in holidays from memory or by computing lunar
dates — if the official list is not out yet, say so and leave the existing (provisional) entries.

## 2. Courses

1. For each venue, compare the website list with `dhamma_events.json` by `url` (course id) —
   not by name, names drift.
   - **New** on the site → add an entry (`start`, `end`, `location`, `course`, `url`, `type`, `gender`, `age`).
   - **Dates changed** → fix `start`/`end`.
   - **Cancelled** → keep the entry but set `course` to the site's wording (`ยกเลิก (Cancelled)`), or remove it if the site removed it.
   - PDF-imported entries with `url: ""` → fill in the url once the site lists the course.
2. Reuse an existing category string verbatim (`node tools/check-data.js` warns on one-off
   categories). The "X วัน" number in `course` drives the duration filter.
3. `location` must match an existing venue string exactly, otherwise it becomes a new venue.
4. December→January courses: the end **year** must roll over.

## 3. Holidays

1. Check whether the official list for the next year is out (BOT for bank, Cabinet for public).
   Report clearly: *announced / not yet announced / announced but differs from our data*.
2. Compare date by date with the JSON. Each entry: `"YYYY-MM-DD": { "th": "…", "en": "…" }`.
   A date that is both a bank and a public holiday goes in **both** files.
3. Weekend holidays normally get a ชดเชย weekday — the validator flags ones without; confirm each
   against the announcement rather than inventing one.
4. Add the next year once courses run into it (the validator warns "no holidays for YYYY").

## 4. Bridge days (`BRIDGES` in `index.html`)

A bridge day is a single working weekday that, if taken as leave, joins a holiday to a weekend
(or two holiday blocks) into a long break. Derive from the **merged** holiday list:
- weekday, not a holiday itself, with a holiday/weekend on both sides of a 1-day gap
  (e.g. holiday Thu → Fri is a bridge; holiday Tue → Mon is a bridge).
- Format: `'YYYY-MM-DD': 'ลา 1 วัน หยุดยาว <ช่วงวันที่> (<ชื่อวันหยุด>)'`, kept in date order.
- Show the user the proposed list before writing it; remove any bridge that a new special
  holiday has turned into a real holiday (the validator errors on that).

## 5. Validate, stamp, report

```bash
node tools/check-data.js     # must end with 0 error(s); explain any remaining WARN
```

- Set `DATA_UPDATED` in `index.html` to today (only if data actually changed).
- Preview with the `preview` skill (needs an HTTP server) and spot-check a changed month.
- Report to the user in Thai: what was checked, which sources were reachable, what changed
  (added / changed / cancelled courses, holidays, bridges), what is still provisional or not yet announced.

## 6. Commit / deploy

- Commit data changes with a message listing the sources checked.
- Pushing to `main` deploys to GitHub Pages — confirm with the user before pushing to `main`.
- After deploy, verify the live JSON with cache disabled (Pages/browser caches can lag).
