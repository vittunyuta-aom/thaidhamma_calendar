# thaidhamma_calendar

A static single-page Thai Buddhist Dhamma calendar (course data spans Apr 2026 – Jan 2028 / พ.ศ. 2569–2571, driven by the data). Displays Thai public holidays, bank holidays, bridge days, and retreat/course schedules at major Thai meditation centers. Hosted on GitHub Pages.

## Project Structure

```
index.html             — app shell: inline CSS + vanilla JS (no embedded data)
dhamma_events.json     — retreat/course schedule (loaded via fetch)
holidays_bot.json      — bank (BOT) holidays, date-keyed map (loaded via fetch)
holidays_general.json  — general public holidays, date-keyed map (loaded via fetch)
tools/                 — dev-only Node tools (excluded from Pages by _config.yml): shared rules, validator,
                         CSP hash, course + BOT holiday sync, PDF importer, tests (node --test tools/test/*.test.js)
.claude/skills/        — update-data skill: refresh data from the official sources
.claude/agents/        — change-checker agent: reviews every change before commit/merge
.claude/hooks/         — check-data.sh + parse-input.js, run by .claude/settings.json hooks
.githooks/             — real git hooks (pre-commit, commit-msg) + privacy-scan.js; enable per clone with
                         git config core.hooksPath .githooks
_config.yml            — GitHub Pages: publish only the site (tools/ and notes are excluded)
UPDATE_LOG.md          — log of each data update: sources reached/failed, what changed, what's open
README.md
```

**No build step.** Serve the folder with any static HTTP server (opening `index.html` from disk fails:
`fetch` is blocked on `file://`). `tools/` is developer tooling only — nothing there runs on the site,
and `_config.yml` keeps it off GitHub Pages.

## Architecture

`index.html` is the app shell (CSS + JS). All data is fetched from JSON files at runtime:

- **Data loading** — `Promise.all` fetches `dhamma_events.json`, `holidays_bot.json`,
  `holidays_general.json`. `initData()` builds `RETREATS`; `mergeHolidays()` combines the two
  holiday maps into `HOLIDAYS` (a date in both → `type:'both'`, bank-only → `'bot'`,
  public-only → `'pub'`). `BRIDGES` stays hardcoded in the `<script>` tag.
- **CSS** — CSS custom properties for color theming; responsive grid (4 → 3 → 2 → 1 cols)
- **Rendering** — `render()` shows months from the **current month** through the **latest month
  present in the data** (events + holidays + bridges), spanning year boundaries (e.g. 2026→2027).
  If opened after all data has passed, it falls back to the full data range. The header title/range
  (`#calTitle`/`#calSub`) is set dynamically, and `#calUpdated` shows the data last-updated date
  from the `DATA_UPDATED` constant (the date data last changed — not code changes).
- **Filtering** — four multi-select dropdowns driven by the `FILTERS` registry (venue, course,
  duration, start-month) plus a `showBridges` toggle. Course groups by **category**
  (`courseCategory()` strips the `DSN260008 ` code and applies `CATEGORY_ALIAS` → ~16 categories); duration buckets by the stated
  "X วัน" (`courseDuration()`, else `อื่นๆ`); month by `start` YYYY-MM. The day popover still shows
  the full course string (with code). To add a filter, add one entry to `FILTERS` + its dropdown markup.
- **Popover** — interactive `#tooltip`, built on demand by `buildTip(date)` with DOM APIs (text is
  never inserted as HTML; day cells carry only `data-date`). Mouse hover opens it on desktop; on
  touch screens a tap opens it as a bottom sheet. Keyboard: the calendar is one Tab stop (roving
  tabindex, `setRoving()`), arrow keys move by day/week, Enter/Space opens, Esc or tabbing out closes.
  Each open course row is an `<a href>` to its registration page — `safeUrl()` renders only the two
  official link shapes (same as `tools/rules.js`). Cancelled courses (`cancelled_on`, or legacy
  "ยกเลิก (Cancelled)" text) are listed struck through without a link and never count as dots,
  colours, the course count or filter options.
- **Security** — a CSP `<meta>` allows only the page's own origin; the inline script is allowed by its
  **sha256 hash** (no `'unsafe-inline'` for scripts, no `onclick=` attributes — controls are wired in
  `bindControls()`). **After any edit inside `<script>` (BRIDGES and `DATA_UPDATED` included) run
  `node tools/csp.js --write`**, or the browser blocks the whole script; `check-data.js` reports a
  stale hash. No third-party scripts, fonts or images.
- **Range cap** — at most 36 months are rendered, so a mistyped year cannot draw hundreds of months.
- **Local run** — must be served over HTTP (fetch is blocked on `file://`)

## Data Editing

- **Courses** — edit `dhamma_events.json`. Each entry: `start`, `end`, `location` (shown as
  venue), `course`, `url` (registration link), optional `cancelled_on` (YYYY-MM-DD the cancellation
  was found; the course keeps its original name and the popover shows it struck through with
  "ยกเลิก (อัปเดตเมื่อ …)"), plus `type`/`gender`/`age` (not used by the UI).
  Registration URLs follow `...&task=coursedetail&id=<ID>&Itemid=39` on thaidhamma.net.
  Note the `course` string text drives two filters: the **category** (code stripped) and the
  **duration** bucket (the "X วัน" number). Removing/changing that number reassigns its duration
  (no number → `อื่นๆ`).
  Dhammatapoda courses link to `https://course.dhammatapoda.org/course/detail/<CODE>`.
- **Course codes are optional.** `courseCategory()` strips a leading code only if present, so
  PDF-imported entries (no code, `url: ""`) group into the *same* categories as coded ones. When
  adding data, reuse an existing category string verbatim — a new wording silently creates a new
  หลักสูตร filter entry. `index.html` already renders empty-`url` rows as plain `<div>`s instead of
  links, so no code change is needed to omit a registration link.
- **Holidays** — edit `holidays_bot.json` (bank) and/or `holidays_general.json` (public). Each is
  a `"YYYY-MM-DD": { "th": ..., "en": ... }` map. Put a date in both files if it's both a bank and
  public holiday.
- **Bridge days** — still the `BRIDGES` object in `index.html` (`"YYYY-MM-DD"` → Thai string).
  Rule (enforced by `check-data.js`): the leave day plus the days off touching it make 4+ days in a
  row, at least one a holiday, and the label's "หยุดยาว D – D" names exactly that run. 2027 lists
  every weekday joining two days-off runs — re-derive when that year's holidays change.
- **Last-updated date** — after any data change (courses, holidays, bridges), set `DATA_UPDATED`
  in `index.html` to today's date (`"YYYY-MM-DD"`). The header shows it as "อัปเดตข้อมูล …".

`RETREATS`, `allVenues`, `allCourses` are derived from the events at load. Venue colors are
auto-assigned by index from the `palette` array into `venueColor` — no manual color map.

**Year-boundary trap:** a course that starts in December and ends in January must have the correct
end *year* (e.g. start `2026-12-30`, end `2027-01-10`). If `end < start` the course silently fails
to render (`inRange` does string comparison). When importing/scraping data, check for `end < start`.

**Day-count checksum.** `end - start` is fixed per course type across the whole dataset — use it to
catch import errors that rendering will not surface:

| type | days | type | days | type | days |
|----|----|----|----|----|----|
| 1 วัน | 0 | 10 วัน (incl. พิเศษ) | 11 | 30 วัน | 31 |
| 3 วัน | 3 | 20 วัน | 21 | 45 วัน | 46 |
| สติปัฏฐาน | 9 | | | 60 วัน | 61 |

(The 2570 PDF's one exception, ศูนย์ธรรมจันทปภา `2027-11-16`, was a typo — the website says
`2027-11-17`; fixed.) When reconciling PDF data with the website, the website wins. Note that **courses at one venue may legitimately overlap** (large centres
run parallel courses), so overlap is not an error signal.

**Importing a yearly schedule PDF.** Use `node tools/import-schedule.js <pdf>` (dry run) then
`--merge`. See `tools/README.md`. It reads the PDF content stream directly because
`pdftotext` mangles Thai combining marks (`สตปิ ฏั ฐาน`) and its columns can't be trusted; the
table's ruled lines give exact column/month boundaries and the ToUnicode CMaps give clean text.
Venue names, the year, and the grid are auto-detected. In the PDF a trailing `71` means BE 2571 =
**2028**, and `*` marks monk/novice-eligible courses. The importer enforces the checksum above and
refuses to merge on any warning unless `--force`.

**Validating data.** Run `node tools/check-data.js` after any data change: it checks dates, the
day-count checksum, registration-link shape, `cancelled_on`, duplicates, one-off categories,
holiday coverage, weekend holidays lacking a ชดเชย day, bridges (rule + label), venues with very
few rows (misspelling?), venues vs palette colours, years outside 2020…this year+3, and the CSP
script hash. Exit code 1 on errors. Tests:
`node --test tools/test/*.test.js`. The hook script `.claude/hooks/check-data.sh` (with
`parse-input.js`; wired in `.claude/settings.json`, it filters git commits itself) runs the validator after every Edit/Write of a data file or `index.html`,
and before every `git commit` also runs a **privacy scan** (`.githooks/privacy-scan.js --worktree`:
every change against HEAD plus untracked files — so `git add X && git commit` and `commit -a` are
covered — and the commit command/message, `-F` files included; the checkout's own folder is allowed
only as the `cd <dir> &&` / `git -C <dir>` that selects it). A personal home-folder path or a personal
email address (anything but example/.invalid/no-reply addresses) blocks the commit, as does a failing
check. The `pre-commit` hook validates the staged files (the index), not the working tree. The same scan runs as real git hooks from `.githooks/`
(`pre-commit`, `commit-msg`) for commits made outside Claude — enable once per clone with
`git config core.hooksPath .githooks`.

**Syncing from the sources.** The websites are the source of truth for courses — the yearly PDF is
optional. `node tools/sync-courses.js` diffs thaidhamma.net + Dhammatapoda against the JSON
(`--apply` to write). For bank holidays the BOT page *as of the day it is checked* always wins:
`node tools/sync-bot-holidays.js` (`--apply`); from some networks BOT returns no data and the script
says so. A source that can't be reached is logged in `UPDATE_LOG.md` and the existing data is
kept. Courses that the site cancels, or that disappear from it, keep their name and get
`cancelled_on` (shown in the popover as "ยกเลิก (อัปเดตเมื่อ …)"); a mass disappearance is refused
as a probably-broken page unless `--force`. The `update-data` skill walks through a full refresh;
it runs only when the owner asks.

**Privacy.** This repo is public. Never write a machine-specific absolute path (a home folder with
a user name), an email address or other personal details into any file or commit message; use
paths relative to the project root.

**Every change gets checked.** Before any commit, push or merge, run the `change-checker` agent
(`.claude/agents/change-checker.md`) on the change and fix what it reports. Never merge to `main`
without the owner reviewing the branch's changes first.

## Language

UI is bilingual Thai/English. The font stack names Sarabun / Noto Sans Thai, used only if installed
on the device — no web fonts are loaded (the page's CSP allows only its own origin).

## Deployment

Push to `main` → GitHub Pages auto-deploys. No CI pipeline.

**Caching:** after pushing data/code changes, GitHub Pages and browsers serve cached copies, so
updates may not appear immediately. The HTML self-heals (~10 min Pages cache); the JSON can linger
longer. To verify a deploy, fetch the live file with cache disabled rather than trusting a normal
browser load. The `fetch()` calls do not yet send `cache: 'no-cache'` — if stale data becomes a
recurring annoyance, add that option (revalidates via ETag) or a `?v=<version>` query stamp.

## Conventions

- Keep all CSS/JS inline in `index.html`; data lives in the JSON files (don't inline data back in)
- The data files must be served over HTTP (GitHub Pages, or a local static server) — `fetch` fails on `file://`
- Buddhist calendar year = Gregorian year + 543 (2026 = 2569)
- Date keys are always `"YYYY-MM-DD"` (Gregorian)
- Text files are LF (`.gitattributes`); `tools/csp.js` hashes the LF form, as browsers do
- Venue colors are auto-assigned from the `palette` array (16 colours) — `check-data.js` warns when venues outnumber them
