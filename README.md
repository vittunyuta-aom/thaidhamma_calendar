# thaidhamma_calendar

A simplified, single-page **Thai Dhamma retreat calendar** (courses currently run Apr 2026 – Jan 2028,
พ.ศ. 2569–2571 — the range follows the data). It
overlays meditation retreat courses on a rolling calendar together with Thai public/bank holidays
and "bridge days" (take 1 day of leave for a long weekend).

Data is a simplified view of the schedule at
[thaidhamma.net](https://www.thaidhamma.net/index.php?option=com_thaidhamma&Itemid=39&filter_locationid=0&lang=th)
and [Dhammatapoda](https://course.dhammatapoda.org/course) (เขาใหญ่).

## Features

- Rolling calendar from the current month through the end of the data, Buddhist year labels (BE = CE + 543)
- Thai public holidays + bank-only holidays, color-coded
- Bridge-day suggestions, with a **toggle to show/hide them**
- Retreat courses loaded from `dhamma_events.json`, color-coded by venue
- Filter by venue (สถานที่), course (หลักสูตร), duration (ระยะเวลา) and start month (เดือนเริ่ม)
- Hover (desktop), tap a day (mobile — opens as a bottom sheet) or keyboard (Tab into the calendar,
  arrow keys to move, Enter) to open a
  popover of that day's courses — **click a course to jump to its registration page** on
  thaidhamma.net or dhammatapoda.org
- Cancelled courses (or ones gone from the site) stay listed in the popover, struck through with
  "ยกเลิก (อัปเดตเมื่อ …)", but are not counted as dots
- Header shows the **data last-updated date** ("อัปเดตข้อมูล …"), taken from `DATA_UPDATED` in
  `index.html` — bump it whenever course/holiday/bridge data changes (not for code-only changes)
- Print / Save-as-PDF friendly

## Data files

All data is loaded at runtime via `fetch` from three JSON files next to `index.html`:

### `dhamma_events.json` — retreat/course schedule

An array of objects:

```json
{
  "start": "2026-04-22",
  "end": "2026-05-03",
  "location": "ศูนย์ธรรมอาภา (พิษณุโลก)",
  "course": "DAB260016 หลักสูตรวิปัสสนา (10วัน)",
  "url": "https://www.thaidhamma.net/index.php?option=com_thaidhamma&task=coursedetail&id=...&Itemid=39",
  "type": "ฆราวาส,แม่ชี,ภิกษุณี",
  "gender": "ทั้งหมด",
  "age": "18 ปีขึ้นไป"
}
```

The calendar uses `start`, `end`, `location` (shown as venue), `course`, `url` (the registration
link — only the two official link shapes are rendered; anything else is dropped) and the optional
`cancelled_on` (`"YYYY-MM-DD"`, the day the cancellation was found; the course keeps its name). To
change the displayed courses, edit `dhamma_events.json` — no code changes needed — then run
`node tools/check-data.js`.

The 2027 (พ.ศ. 2570) entries were first imported from the official schedule PDF (no codes, no
links), then reconciled against the live websites on 2026-11-22: every course now carries its
code and registration link, courses the sites had rescheduled were replaced with the site's
dates, and the 26 Dhammatapoda 2027 courses were added. Dhammatapoda links point to each course's
page (`https://course.dhammatapoda.org/course/detail/<CODE>`). PDF-imported rows keep default
`type` / `gender` / `age` values.

Known gap: **ศูนย์ธรรมกาญจนา (กาญจนบุรี) has no 2027 courses** — neither the PDF nor the website
lists any yet.

### `holidays_bot.json` and `holidays_general.json` — holidays

Two separate files, each a date-keyed map:

```json
{ "2026-01-01": { "th": "วันขึ้นปีใหม่", "en": "New Year Day" } }
```

- `holidays_bot.json` — **bank (BOT) holidays** (days banks are closed)
- `holidays_general.json` — **general public holidays**

A date that appears in **both** files is rendered as a combined holiday (bank + public). The app
merges the two maps at load time. Bridge days remain defined in the `BRIDGES` object inside
`index.html` (2026 hand-picked; 2027 = a weekday that joins two days-off runs into 4+ days).
Holidays are populated for **2026 and 2027 (พ.ศ. 2569–2570)**; 2028 is not announced yet.

## Data sources / references

Verify against the official announcements before relying on these dates:

- **Course schedule** — [thaidhamma.net schedule](https://www.thaidhamma.net/index.php?option=com_thaidhamma&Itemid=39&filter_locationid=0&lang=th) (each event's `url` links to its `coursedetail` registration page) and [Dhammatapoda](https://course.dhammatapoda.org/course). The official "กำหนดการอบรมวิปัสสนากรรมฐาน ณ ศูนย์วิปัสสนาฯ ต่าง ๆ ปี พ.ศ. 2570" PDF was the initial 2027 source; the websites win where they differ.
- **Bank holidays (BOT)** — [Bank of Thailand financial-institution holidays](https://www.bot.or.th/th/financial-institutions-holiday.html)
- **Public / bank holidays (Thai calendar)** — [myhora 2570](https://myhora.com/calendar/holiday-2570.aspx) · [kapook 2570](https://calendar.kapook.com/2570/holiday)

> Note: 2027 Buddhist-holiday and in-lieu (ชดเชย) dates, and วันพืชมงคล (Royal Ploughing, announced
> later), should be re-checked against the official 2570 cabinet/BOT announcements. With the 2027
> courses loaded, the calendar now runs through Jan 2028, so all 2027 holidays are visible.

## Filters

The toolbar offers four multi-select filters — **สถานที่** (venue), **หลักสูตร** (course category, code
stripped), **ระยะเวลา** (duration: 1/3/10/20/30/45/60 วัน + อื่นๆ), **เดือนเริ่ม** (start month) — plus a
**Bridge Day** show/hide toggle.

## Developer tools

`tools/` holds dev-only Node scripts (no dependencies; nothing there runs on the site): the data
validator, the course and BOT-holiday sync tools and the PDF importer — see [`tools/README.md`](tools/README.md).
Tests: `node --test tools/test/*.test.js`. Each data refresh is logged in [`UPDATE_LOG.md`](UPDATE_LOG.md).

After editing anything inside `<script>` in `index.html` (bridge days, `DATA_UPDATED` …) run
`node tools/csp.js --write` — the page's Content-Security-Policy allows the script by its hash.

This repo is public. Enable the git hooks once per clone so a commit can never carry a personal
folder path: `git config core.hooksPath .githooks`.

## Running locally

Because the page fetches `dhamma_events.json`, it must be served over HTTP (opening the file
directly with `file://` will be blocked by the browser). From the project folder:

```bash
python -m http.server 8080
```

Then open <http://localhost:8080>.

## Deployment

Static site — push to `main` and GitHub Pages serves `index.html` and the JSON files as-is.
No build step. `_config.yml` keeps `tools/` and the notes off the published site.
