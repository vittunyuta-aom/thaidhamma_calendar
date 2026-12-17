#!/usr/bin/env node
// Compare the live course schedules with dhamma_events.json. Dev-only; nothing here runs on the site.
//
//   node tools/sync-courses.js            → fetch both sites, print a diff (dry run)
//   node tools/sync-courses.js --apply    → write NEW / CHANGED / URL FILLED / cancellations
//   --force                               → apply even if the GONE safety limit is exceeded
//   --thaidhamma <file> / --tapoda <file> → read a saved HTML page instead of fetching
//
// Sources (the websites are the source of truth; the yearly PDF is only a fallback):
//   thaidhamma.net  — one page lists every upcoming course, grouped under "<month> <BE year>" headers
//   dhammatapoda    — one table, full Thai dates "6 ม.ค. 2570 - 17 ม.ค. 2570"
//
// Cancellations (owner's rule): a course is never deleted and keeps its original `course` text.
// It is marked by `cancelled_on` = the day we first saw it — when the site shows "ยกเลิก
// (Cancelled)" or when the course is GONE (starts today or later but is no longer listed). The site
// re-listing it clears the mark. The popover shows cancelled courses struck through.
//
// Safety: registration links are rebuilt from the course id / code (never copied raw from the page)
// and must match rules.isValidUrl. A source whose page yields far fewer courses than we expect is
// treated as FAILED, and --apply refuses when GONE exceeds max(10, 5%) of a source's upcoming
// courses unless --force — a truncated page must not cancel half the calendar.
'use strict';
const fs = require('fs');
const path = require('path');
const R = require('./rules');

const EVENTS = path.join(__dirname, '..', 'dhamma_events.json');
const TD_URL = 'https://www.thaidhamma.net/index.php?option=com_thaidhamma&Itemid=39&filter_locationid=0&lang=th';
const TAPO_URL = 'https://course.dhammatapoda.org/course';

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const mon = s => { const i = MONTHS.indexOf(s.trim()); if (i < 0) throw new Error('unknown month ' + s); return i + 1; };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const decode = s => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cells = row => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map(m => m[1]);
const normType = s => s.replace(/\s*,\s*/g, ',');

// curl, not fetch(): curl honours HTTPS_PROXY (cloud sessions), Node's fetch does not.
function load(url, file) {
  if (file) return fs.readFileSync(file, 'utf8');
  const { execFileSync } = require('child_process');
  return execFileSync('curl', ['-sSfL', '-m', '60', '-A', 'Mozilla/5.0 (calendar data sync)', url],
    { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
}

// thaidhamma.net: rows follow a month header <a name="M122026">; dates are "ธ.ค. 02 - ม.ค. 17".
// Returns { list, skipped } — rows whose link has no course id are skipped, not trusted.
function parseThaidhamma(html) {
  const list = [], skipped = [];
  let year = null, month = null;
  for (const row of html.split(/<tr\b/).slice(1)) {
    const h = row.match(/name="M(\d{2})(\d{4})"/);
    if (h) { month = +h[1]; year = +h[2]; continue; }
    if (!/eventdate/.test(row)) continue;
    const c = cells(row);
    const dm = decode(c[0] || '').match(/^(\S+)\s+(\d{1,2})\s*-\s*(\S+)\s+(\d{1,2})$/);
    if (!dm || year == null || c.length < 6) throw new Error('cannot parse thaidhamma row: ' + decode(c[0] || row.slice(0, 80)));
    const sm = mon(dm[1]), em = mon(dm[3]);
    const sy = sm < month ? year + 1 : year;           // header month is the start month; guard anyway
    const ey = em < sm ? sy + 1 : sy;                  // Dec → Jan rolls the year
    // Only a real course-detail link counts (relative, or absolute on the site); anything else is skipped.
    const href = decode((c[2].match(/href="([^"]+)"/) || [])[1] || '');
    const id = href.match(/^(?:https:\/\/www\.thaidhamma\.net\/)?index\.php\?option=com_thaidhamma&task=coursedetail&id=(\d+)&Itemid=39$/);
    const e = {
      start: iso(sy, sm, +dm[2]), end: iso(ey, em, +dm[4]),
      location: decode(c[1]), course: decode(c[2]), url: id ? R.thaidhammaUrl(id[1]) : '',
      type: normType(decode(c[3])), gender: decode(c[4]), age: decode(c[5]),
    };
    (R.isValidUrl(e.url) ? list : skipped).push(e);
  }
  return { list, skipped };
}

// dhammatapoda: <tr data-url=".../detail/CODE"> date | location | course | type | age
function parseTapoda(html) {
  const list = [], skipped = [];
  const full = s => {
    const m = (s || '').match(/(\d{1,2})\s+(\S+)\s+(\d{4})/);
    if (!m) throw new Error('cannot parse dhammatapoda date: ' + s);
    return iso(+m[3] - 543, mon(m[2]), +m[1]);
  };
  for (const m of html.matchAll(/<tr[^>]*data-url="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const c = cells(m[2]).map(decode);
    if (c.length < 5) throw new Error('cannot parse dhammatapoda row: ' + c.join(' | '));
    const [a, b] = c[0].split(/\s+-\s+/);
    const code = (decode(m[1]).match(/^https:\/\/course\.dhammatapoda\.org\/course\/detail\/([A-Z]{3}\d{6})$/) || [])[1];
    const e = { start: full(a), end: full(b), location: c[1], course: c[2],
      url: code ? `https://course.dhammatapoda.org/course/detail/${code}` : '',
      type: normType(c[3]), gender: 'ทั้งหมด', age: c[4] };
    (R.isValidUrl(e.url) ? list : skipped).push(e);
  }
  return { list, skipped };
}

// A PDF-imported entry (no url) for the same course as site row s, or -1. Normally start + venue +
// category; a site row that says "<code> ยกเลิก (Cancelled)" has no usable category, so then
// start + end + venue must match instead.
function matchPdfEntry(events, s) {
  const cancelled = R.CANCELLED_RE.test(s.course);
  return events.findIndex(e => !e.url && e.start === s.start && e.location === s.location &&
    (cancelled ? e.end === s.end : R.courseCategory(e.course) === R.courseCategory(s.course)));
}

const show = e => `${e.start} → ${e.end}  ${e.location}  ${e.course}`;

function main() {
  const args = process.argv.slice(2);
  const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
  const APPLY = args.includes('--apply'), FORCE = args.includes('--force');
  const raw = fs.readFileSync(EVENTS, 'utf8');
  const events = JSON.parse(raw);
  const today = R.todayTH();

  const sources = [];
  let failed = false;
  for (const [name, url, file, parse] of [
    ['thaidhamma.net', TD_URL, opt('--thaidhamma'), parseThaidhamma],
    ['dhammatapoda', TAPO_URL, opt('--tapoda'), parseTapoda],
  ]) {
    const host = new URL(url).host;
    try {
      const { list, skipped } = parse(load(url, file));
      skipped.forEach(s => console.log(`${name}: SKIPPED row with an unexpected link — ${show(s)}`));
      // How many upcoming, not-cancelled courses we hold for this source — a sanity floor.
      const expected = events.filter(e => e.start >= today && (e.url || '').includes(host) && !R.isCancelled(e)).length;
      if (!list.length) throw new Error('parsed 0 courses — page layout may have changed');
      if (expected >= 10 && list.length < expected * 0.5)
        throw new Error(`parsed only ${list.length} courses but we hold ${expected} upcoming — page truncated or layout changed`);
      console.log(`${name}: ${list.length} upcoming courses`);
      sources.push({ name, list, host, expected });
    } catch (e) {
      failed = true;
      console.log(`${name}: FAILED — ${e.message} (skipped; nothing from it is changed or reported as GONE)`);
    }
  }

  const byUrl = new Map(events.map((e, i) => [e.url, i]).filter(([u]) => u));
  const added = [], changed = [], gone = [], filled = [], cancelled = [], reopened = [];
  for (const { list } of sources) {
    for (const s of list) {
      const siteCancelled = R.CANCELLED_RE.test(s.course);
      let i = byUrl.get(s.url);
      if (i === undefined) {
        i = matchPdfEntry(events, s);
        if (i >= 0) {
          filled.push({ i, s });
          if (siteCancelled && !events[i].cancelled_on) cancelled.push({ i, why: 'site says ยกเลิก' });
          continue;
        }
        if (!siteCancelled) added.push(s);         // a new course that is already cancelled is not worth adding
        continue;
      }
      const e = events[i];
      // A cancelled course keeps its original text; the site's "<code> ยกเลิก (Cancelled)" is not a rename.
      const fields = siteCancelled ? ['start', 'end', 'location'] : ['start', 'end', 'location', 'course'];
      const diff = fields.filter(f => e[f] !== s[f]);
      if (diff.length) changed.push({ i, s, diff });
      if (siteCancelled && !e.cancelled_on) cancelled.push({ i, why: 'site says ยกเลิก' });
      if (!siteCancelled && e.cancelled_on) reopened.push({ i });
    }
  }
  for (const src of sources) {
    const live = new Set(src.list.map(s => s.url));
    src.gone = [];
    events.forEach((e, i) => {
      if (e.start >= today && (e.url || '').includes(src.host) && !live.has(e.url) && !R.isCancelled(e)) src.gone.push({ i, e });
    });
    gone.push(...src.gone);
  }

  console.log(`\nNEW (${added.length})`); added.forEach(s => console.log('  + ' + show(s) + '\n      ' + s.url));
  console.log(`\nCHANGED (${changed.length})`);
  changed.forEach(({ i, s, diff }) => diff.forEach(f => console.log(`  ~ #${i} ${R.courseCode(events[i].course) || s.url} ${f}: "${events[i][f]}" → "${s[f]}"`)));
  console.log(`\nCANCELLED on the site (${cancelled.length})`); cancelled.forEach(({ i }) => console.log('  x ' + show(events[i])));
  console.log(`\nRE-OPENED on the site (${reopened.length})`); reopened.forEach(({ i }) => console.log('  ↺ ' + show(events[i])));
  console.log(`\nURL FILLED for PDF-imported entries (${filled.length})`); filled.forEach(({ s }) => console.log('  ✓ ' + show(s)));
  console.log(`\nGONE from the site (${gone.length}) — --apply marks these cancelled (cancelled_on = ${today})`);
  gone.forEach(({ i, e }) => console.log(`  - #${i} ${show(e)}\n      ${e.url}`));

  // Safety limit: many GONE at once almost always means a broken page, not mass cancellations.
  const tooMany = sources.filter(s => s.gone.length > Math.max(10, Math.ceil(s.expected * 0.05)));
  tooMany.forEach(s => console.log(`\n!! ${s.name}: ${s.gone.length} GONE is above the safety limit — check the page; --apply needs --force`));

  if (failed) process.exitCode = 2;
  if (!APPLY) { console.log('\nDry run. Re-run with --apply to write the changes above.'); return; }
  if (tooMany.length && !FORCE) { console.log('\nRefusing to --apply: GONE above the safety limit (use --force if it is real).'); process.exitCode = 3; return; }

  changed.forEach(({ i, s, diff }) => diff.forEach(f => { events[i][f] = s[f]; }));
  [...cancelled, ...gone].forEach(({ i }) => { if (!events[i].cancelled_on) events[i].cancelled_on = today; });
  reopened.forEach(({ i }) => { delete events[i].cancelled_on; });
  // Take the site's wording (it carries the code) — unless the site row says ยกเลิก: keep our name then.
  filled.forEach(({ i, s }) => { events[i].url = s.url; if (!R.CANCELLED_RE.test(s.course)) events[i].course = s.course; });
  // Insert each new course before the first later-starting one; existing order is untouched.
  for (const s of added) {
    const at = events.findIndex(e => e.start > s.start);
    events.splice(at < 0 ? events.length : at, 0, s);
  }
  // Keep the file's existing line endings and trailing-newline style.
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const tail = /\r?\n$/.test(raw) ? eol : '';
  fs.writeFileSync(EVENTS, JSON.stringify(events, null, 2).replace(/\n/g, eol) + tail, 'utf8');
  console.log(`\nWrote ${EVENTS}. Now run: node tools/check-data.js`);
}

module.exports = { parseThaidhamma, parseTapoda, matchPdfEntry };
if (require.main === module) {
  try { main(); } catch (e) { console.error(e); process.exit(1); }
}
