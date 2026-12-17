#!/usr/bin/env node
// Compare the live course schedules with dhamma_events.json. Dev-only; nothing here runs on the site.
//
//   node tools/sync-courses.js            → fetch both sites, print a diff (dry run)
//   node tools/sync-courses.js --apply    → also write NEW and CHANGED courses into dhamma_events.json
//   --thaidhamma <file> / --tapoda <file> → read a saved HTML page instead of fetching
//
// Sources (the websites are the source of truth; the yearly PDF is only a fallback):
//   thaidhamma.net  — one page lists every upcoming course, grouped under "<month> <BE year>" headers
//   dhammatapoda    — one table, full Thai dates "6 ม.ค. 2570 - 17 ม.ค. 2570"
// Both list only upcoming courses, so a course in the JSON that starts today or later but is
// missing from the site is GONE. Owner's rule: --apply marks GONE courses as cancelled
// ("<code> ยกเลิก (Cancelled)") and every newly cancelled course gets cancelled_on = today, which the
// popover shows as "(อัปเดตเมื่อ …)". Cancelled entries are kept, never deleted.
'use strict';
const fs = require('fs');
const path = require('path');

const EVENTS = path.join(__dirname, '..', 'dhamma_events.json');
const TD_URL = 'https://www.thaidhamma.net/index.php?option=com_thaidhamma&Itemid=39&filter_locationid=0&lang=th';
const TD_BASE = 'https://www.thaidhamma.net/';
const TAPO_URL = 'https://course.dhammatapoda.org/course';

const args = process.argv.slice(2);
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const APPLY = args.includes('--apply');

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const mon = s => { const i = MONTHS.indexOf(s.trim()); if (i < 0) throw new Error('unknown month ' + s); return i + 1; };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const decode = s => s.replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const cells = row => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map(m => m[1]);
const normType = s => s.replace(/\s*,\s*/g, ',');

// curl, not fetch(): curl honours HTTPS_PROXY (cloud sessions), Node's fetch does not.
async function load(url, file) {
  if (file) return fs.readFileSync(file, 'utf8');
  const { execFileSync } = require('child_process');
  return execFileSync('curl', ['-sSfL', '-m', '60', '-A', 'Mozilla/5.0 (calendar data sync)', url],
    { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
}

// thaidhamma.net: rows follow a month header <a name="M122026">; dates are "ธ.ค. 02 - ม.ค. 17".
function parseThaidhamma(html) {
  const out = [];
  let year = null, month = null;
  for (const row of html.split(/<tr\b/).slice(1)) {
    const h = row.match(/name="M(\d{2})(\d{4})"/);
    if (h) { month = +h[1]; year = +h[2]; continue; }
    if (!/eventdate/.test(row)) continue;
    const c = cells(row);
    const dm = decode(c[0]).match(/^(\S+)\s+(\d{1,2})\s*-\s*(\S+)\s+(\d{1,2})$/);
    if (!dm || year == null) throw new Error('cannot parse thaidhamma row: ' + decode(c[0]));
    const sm = mon(dm[1]), em = mon(dm[3]);
    const sy = sm < month ? year + 1 : year;           // header month is the start month; guard anyway
    const ey = em < sm ? sy + 1 : sy;                  // Dec → Jan rolls the year
    const href = (c[2].match(/href="([^"]+)"/) || [])[1];
    out.push({
      start: iso(sy, sm, +dm[2]), end: iso(ey, em, +dm[4]),
      location: decode(c[1]), course: decode(c[2]),
      url: href ? TD_BASE + decode(href) : '',
      type: normType(decode(c[3])), gender: decode(c[4]), age: decode(c[5]),
    });
  }
  return out;
}

// dhammatapoda: <tr data-url=".../detail/CODE"> date | location | course | type | age
function parseTapoda(html) {
  const out = [];
  const full = s => { const m = s.match(/(\d{1,2})\s+(\S+)\s+(\d{4})/); return iso(+m[3] - 543, mon(m[2]), +m[1]); };
  for (const m of html.matchAll(/<tr[^>]*data-url="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const c = cells(m[2]).map(decode);
    const [a, b] = c[0].split(/\s+-\s+/);
    out.push({ start: full(a), end: full(b), location: c[1], course: c[2], url: m[1],
      type: normType(c[3]), gender: 'ทั้งหมด', age: c[4] });
  }
  return out;
}

const CANCELLED = /ยกเลิก|Cancelled/i;
const category = c => c.replace(/^[A-Za-z]{2,6}\d{6}\s+/, '').trim() || c;
const FIELDS = ['start', 'end', 'location', 'course'];

(async () => {
  const raw = fs.readFileSync(EVENTS, 'utf8');
  const events = JSON.parse(raw);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }); // YYYY-MM-DD, Thai time

  const sources = [];
  let failed = false;
  for (const [name, url, file, parse] of [
    ['thaidhamma.net', TD_URL, opt('--thaidhamma'), parseThaidhamma],
    ['dhammatapoda', TAPO_URL, opt('--tapoda'), parseTapoda],
  ]) {
    try {
      const list = parse(await load(url, file));
      if (!list.length) throw new Error('parsed 0 courses — page layout may have changed');
      console.log(`${name}: ${list.length} upcoming courses`);
      sources.push({ name, list, host: new URL(url).host });
    } catch (e) {
      failed = true;
      console.log(`${name}: FAILED — ${e.message} (skipped; nothing about it is reported as GONE)`);
    }
  }

  const byUrl = new Map(events.map((e, i) => [e.url, i]).filter(([u]) => u));
  const added = [], changed = [], gone = [], filled = [];
  for (const { list } of sources) {
    for (const s of list) {
      let i = byUrl.get(s.url);
      if (i === undefined) {
        // A PDF-imported entry (no url) for the same course? match by start + venue + category.
        i = events.findIndex(e => !e.url && e.start === s.start && e.location === s.location && category(e.course) === category(s.course));
        if (i >= 0) { filled.push({ i, s }); continue; }
        added.push(s); continue;
      }
      const e = events[i];
      const diff = FIELDS.filter(f => e[f] !== s[f]);
      if (diff.length) changed.push({ i, s, diff });
    }
  }
  for (const { list, host } of sources) {
    const live = new Set(list.map(s => s.url));
    events.forEach((e, i) => {
      if (e.start >= today && e.url && e.url.includes(host) && !live.has(e.url) && !CANCELLED.test(e.course)) gone.push({ i, e });
    });
  }

  const show = e => `${e.start} → ${e.end}  ${e.location}  ${e.course}`;
  console.log(`\nNEW (${added.length})`); added.forEach(s => console.log('  + ' + show(s) + '\n      ' + s.url));
  console.log(`\nCHANGED (${changed.length})`);
  changed.forEach(({ i, s, diff }) => diff.forEach(f => console.log(`  ~ #${i} ${(events[i].course.match(/^[A-Za-z]{2,6}\d{6}/) || [s.url])[0]} ${f}: "${events[i][f]}" → "${s[f]}"`)));
  console.log(`\nURL FILLED for PDF-imported entries (${filled.length})`); filled.forEach(({ s }) => console.log('  ✓ ' + show(s)));
  console.log(`\nGONE from the site (${gone.length}) — --apply marks these ยกเลิก (Cancelled) with today's date`);
  gone.forEach(({ i, e }) => console.log(`  - #${i} ${show(e)}\n      ${e.url}`));

  if (failed) process.exitCode = 2;
  if (!APPLY) { console.log('\nDry run. Re-run with --apply to write NEW / CHANGED / URL FILLED / GONE.'); return; }
  changed.forEach(({ i, s, diff }) => diff.forEach(f => { events[i][f] = s[f]; }));
  const code = c => (c.match(/^[A-Za-z]{2,6}\d{6}/) || [''])[0];
  gone.forEach(({ i }) => { events[i].course = (code(events[i].course) + ' ยกเลิก (Cancelled)').trim(); });
  // Stamp the day we first saw each cancellation.
  [...changed, ...gone].forEach(({ i }) => { if (CANCELLED.test(events[i].course) && !events[i].cancelled_on) events[i].cancelled_on = today; });
  // A course the site re-opened loses its cancellation stamp.
  changed.forEach(({ i }) => { if (!CANCELLED.test(events[i].course)) delete events[i].cancelled_on; });
  filled.forEach(({ i, s }) => { events[i].url = s.url; events[i].course = s.course; });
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
})().catch(e => { console.error(e); process.exit(1); });
