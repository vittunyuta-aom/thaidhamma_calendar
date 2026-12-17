#!/usr/bin/env node
// Validate the calendar's data files. Dev-only; nothing here runs on the site.
//   node tools/check-data.js            → report; exit 1 if any ERROR
// Checks: event fields/dates, end<start, day-count checksum, registration-link shape, cancelled_on,
// duplicates, one-off course categories, holiday keys/coverage, weekend holidays lacking an
// in-lieu day, bridge days and coverage, and the DATA_UPDATED stamp.
'use strict';
const fs = require('fs');
const path = require('path');
const R = require('./rules');
const csp = require('./csp');

// CHECK_DATA_ROOT: validate a copy elsewhere (used by the tests).
const root = process.env.CHECK_DATA_ROOT || path.join(__dirname, '..');
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const events = read('dhamma_events.json');
const bot = read('holidays_bot.json');
const pub = read('holidays_general.json');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

let errors = 0, warnings = 0;
const err = m => { errors++; console.log('ERROR  ' + m); };
const warn = m => { warnings++; console.log('WARN   ' + m); };
const info = m => console.log('INFO   ' + m);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// A real calendar date in YYYY-MM-DD (2026-02-31 is rejected, not silently rolled over).
const DATE = { test: s => typeof s === 'string' && DATE_RE.test(s) && !isNaN(toDate(s)) && toDate(s).toISOString().slice(0, 10) === s };
const toDate = s => new Date(s + 'T00:00:00Z');
const days = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
const dow = s => toDate(s).getUTCDay(); // 0 Sun … 6 Sat
const addDays = (s, n) => new Date(toDate(s).getTime() + n * 864e5).toISOString().slice(0, 10);

const category = R.courseCategory;
const today = R.todayTH();
if (!Array.isArray(events) || !events.length) { console.log('ERROR  dhamma_events.json: must be a non-empty array'); process.exit(1); }

// ---- events -------------------------------------------------------------------------------
const seen = new Map();
const catCount = {};
const thisYear = +today.slice(0, 4);
// A year far off is a typo (it would also stretch the calendar over hundreds of months).
const yearOk = s => { const y = +String(s).slice(0, 4); return y >= 2020 && y <= thisYear + 3; };
const venueCount = {};
events.forEach((e, i) => {
  if (!e || typeof e !== 'object') { err(`#${i}: not an object`); return; }
  const id = `#${i} ${e.start} ${e.location} ${e.course}`;
  for (const f of ['start', 'end', 'location', 'course'])
    if (typeof e[f] !== 'string' || !e[f]) { err(`${id}: missing ${f}`); return; }
  if (!DATE.test(e.start) || !DATE.test(e.end)) { err(`${id}: bad date (must be a real YYYY-MM-DD)`); return; }
  if (e.end < e.start) err(`${id}: end ${e.end} < start (year-boundary trap?)`);
  if (!yearOk(e.start) || !yearOk(e.end)) err(`${id}: year outside 2020–${thisYear + 3} — typo?`);
  // cancelled_on = the day we first saw the course cancelled or gone; the course keeps its name.
  if (e.cancelled_on !== undefined && (!DATE.test(e.cancelled_on) || e.cancelled_on > today))
    err(`${id}: cancelled_on "${e.cancelled_on}" must be a real YYYY-MM-DD, not in the future`);
  const want = R.expectedSpan(e.course);
  if (want !== undefined && days(e.start, e.end) !== want)
    err(`${id}: end-start = ${days(e.start, e.end)} days, expected ${want}`);
  // The site renders url as a link: only the two known registration-link shapes are allowed.
  if (e.url === undefined || e.url === '') warn(`${id}: no registration url`);
  else if (typeof e.url !== 'string' || !R.isValidUrl(e.url)) err(`${id}: url is not a known registration link: ${e.url}`);
  const key = `${e.start}|${e.location}|${category(e.course)}`;
  if (seen.has(key)) warn(`${id}: looks like a duplicate of #${seen.get(key)}`);
  else seen.set(key, i);
  if (e.url) {
    const k = 'url|' + e.url;
    if (seen.has(k)) err(`${id}: same url as #${seen.get(k)}`); else seen.set(k, i);
  }
  if (R.CANCELLED_RE.test(e.course)) return;   // legacy "<code> ยกเลิก (Cancelled)" text is not a category
  if (!R.isCancelled(e)) venueCount[e.location] = (venueCount[e.location] || 0) + 1;
  const cat = category(e.course);
  catCount[cat] = (catCount[cat] || 0) + 1;
});
for (const [c, n] of Object.entries(catCount))
  if (n === 1) warn(`course category used only once (new wording? check it is intended): "${c}"`);
// A venue name with very few rows is usually a new or misspelled venue (it gets its own colour/filter).
for (const [v, n] of Object.entries(venueCount))
  if (n <= 2) warn(`venue "${v}" has only ${n} open course(s) — new venue or a spelling variant?`);
const palette = ((html.match(/const palette\s*=\s*\[([\s\S]*?)\]/) || [])[1] || '').match(/#[0-9a-fA-F]{3,6}/g) || [];
if (Object.keys(venueCount).length > palette.length)
  warn(`${Object.keys(venueCount).length} venues but only ${palette.length} palette colours in index.html — colours repeat`);

// Only rows with usable dates (bad rows were reported above) feed the totals and coverage checks.
const okEvents = events.filter(e => e && typeof e === 'object' && DATE.test(e.start) && DATE.test(e.end));
if (!okEvents.length) { console.log(`\n${errors} error(s), ${warnings} warning(s)`); process.exit(1); }
const starts = okEvents.map(e => e.start).sort();
const ends = okEvents.map(e => e.end).sort();
info(`events: ${events.length}, ${starts[0]} → ${ends.at(-1)}, venues: ${new Set(okEvents.map(e => e.location)).size}`);

// ---- holidays -----------------------------------------------------------------------------
const lastYear = +ends.at(-1).slice(0, 4);
for (const [name, map] of [['holidays_bot.json', bot], ['holidays_general.json', pub]]) {
  const keys = Object.keys(map);
  keys.forEach(k => {
    if (!DATE.test(k)) err(`${name}: bad key ${k}`);
    else if (!yearOk(k)) err(`${name} ${k}: year outside 2020–${thisYear + 3} — typo?`);
    if (!map[k] || typeof map[k].th !== 'string' || !map[k].th || typeof map[k].en !== 'string' || !map[k].en)
      err(`${name} ${k}: needs both th and en`);
  });
  if (keys.join() !== [...keys].sort().join()) warn(`${name}: keys not in date order`);
  const years = new Set(keys.map(k => +k.slice(0, 4)));
  for (let y = +starts[0].slice(0, 4); y <= lastYear; y++)
    if (!years.has(y)) warn(`${name}: no holidays for ${y}, but courses run into ${y}`);
  // A holiday on a weekend usually gets a ชดเชย weekday (Thai rule). Flag ones that don't.
  keys.forEach(k => {
    const d = dow(k);
    if (d !== 0 && d !== 6) return;
    if (/ชดเชย|in lieu/i.test(map[k].th + map[k].en)) return;
    if (/สิ้นปี|ขึ้นปีใหม่|สงกรานต์/.test(map[k].th)) return; // handled as a block, check by hand
    let n = addDays(k, d === 6 ? 2 : 1);
    let found = false;
    for (let j = 0; j < 4; j++, n = addDays(n, 1)) if (map[n] && /ชดเชย/.test(map[n].th)) found = true;
    if (!found) warn(`${name} ${k} (${d === 6 ? 'Sat' : 'Sun'}) ${map[k].th}: no ชดเชย day after it — verify against the official announcement`);
  });
}
const both = Object.keys(bot).filter(k => pub[k]).length;
info(`holidays: bot ${Object.keys(bot).length}, general ${Object.keys(pub).length}, in both ${both}`);

// ---- bridges + DATA_UPDATED ---------------------------------------------------------------
const bridgeMap = Object.fromEntries([...(html.match(/const BRIDGES\s*=\s*\{([\s\S]*?)\n\};/) || [, ''])[1]
  .matchAll(/'(\d{4}-\d{2}-\d{2})'\s*:\s*'([^']*)'/g)].map(m => [m[1], m[2]]));
const bridges = Object.keys(bridgeMap);
// Rule: the leave day + the days off touching it = 4+ days in a row, at least one a holiday, and the
// label's "หยุดยาว D – D" names that run. Wrong in the future → ERROR; in the past → WARN.
const offDay = s => dow(s) === 0 || dow(s) === 6 || !!bot[s] || !!pub[s];
bridges.forEach(b => {
  if (!DATE.test(b)) { err(`BRIDGES ${b}: not a real date`); return; }
  if (!yearOk(b)) err(`BRIDGES ${b}: year outside 2020–${thisYear + 3} — typo?`);
  if (dow(b) === 0 || dow(b) === 6) { err(`BRIDGES ${b}: is a weekend`); return; }
  if (bot[b] || pub[b]) { err(`BRIDGES ${b}: is already a holiday`); return; }
  let a = b, z = b;
  while (offDay(addDays(a, -1))) a = addDays(a, -1);
  while (offDay(addDays(z, 1))) z = addDays(z, 1);
  let hasHoliday = false;
  for (let d = a; d <= z; d = addDays(d, 1)) if (bot[d] || pub[d]) hasHoliday = true;
  const len = days(a, z) + 1;
  const m = bridgeMap[b].match(/หยุดยาว\s+(\d{1,2})\D+?(\d{1,2})(?!\d)/);
  const labelOk = m && +m[1] === +a.slice(8) && +m[2] === +z.slice(8);
  const report = b >= today ? err : warn;
  if (len < 4 || !hasHoliday) report(`BRIDGES ${b}: taking it off gives ${a} → ${z} (${len} days${hasHoliday ? '' : ', no holiday'}) — not a long weekend`);
  else if (!labelOk) report(`BRIDGES ${b}: label says "${bridgeMap[b]}" but the run is ${a} → ${z}`);
});
const lastBridge = bridges.sort().at(-1);
const lastHoliday = Object.keys({ ...bot, ...pub }).sort().at(-1);
info(`bridges: ${bridges.length}, last ${lastBridge}`);
if (lastBridge && lastHoliday && lastBridge.slice(0, 4) < lastHoliday.slice(0, 4))
  warn(`BRIDGES stop at ${lastBridge} but holidays run to ${lastHoliday} — add bridge days for the later year(s)`);

if (!csp.inspect(html).ok) err('index.html: CSP script hash is stale (or an inline on…= handler exists) — run: node tools/csp.js --write');

const stamp = (html.match(/const DATA_UPDATED\s*=\s*'(\d{4}-\d{2}-\d{2})'/) || [])[1];
if (!stamp) err('DATA_UPDATED not found in index.html');
else info(`DATA_UPDATED = ${stamp} (bump to today after any data change)`);

console.log(`\n${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
