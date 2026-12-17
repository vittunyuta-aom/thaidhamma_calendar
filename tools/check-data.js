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

const root = path.join(__dirname, '..');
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
events.forEach((e, i) => {
  const id = `#${i} ${e.start} ${e.location} ${e.course}`;
  if (!e || typeof e !== 'object') { err(`#${i}: not an object`); return; }
  for (const f of ['start', 'end', 'location', 'course'])
    if (typeof e[f] !== 'string' || !e[f]) { err(`${id}: missing ${f}`); return; }
  if (!DATE.test(e.start) || !DATE.test(e.end)) { err(`${id}: bad date (must be a real YYYY-MM-DD)`); return; }
  if (e.end < e.start) err(`${id}: end ${e.end} < start (year-boundary trap?)`);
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
  const cat = category(e.course);
  catCount[cat] = (catCount[cat] || 0) + 1;
});
for (const [c, n] of Object.entries(catCount))
  if (n === 1) warn(`course category used only once (new wording? check it is intended): "${c}"`);

const starts = events.map(e => e.start).sort();
const ends = events.map(e => e.end).sort();
info(`events: ${events.length}, ${starts[0]} → ${ends.at(-1)}, venues: ${new Set(events.map(e => e.location)).size}`);

// ---- holidays -----------------------------------------------------------------------------
const lastYear = +ends.at(-1).slice(0, 4);
for (const [name, map] of [['holidays_bot.json', bot], ['holidays_general.json', pub]]) {
  const keys = Object.keys(map);
  keys.forEach(k => {
    if (!DATE.test(k)) err(`${name}: bad key ${k}`);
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
const bridges = [...(html.match(/const BRIDGES\s*=\s*\{([\s\S]*?)\n\};/) || [, ''])[1].matchAll(/'(\d{4}-\d{2}-\d{2})'/g)].map(m => m[1]);
bridges.forEach(b => {
  if (!DATE.test(b)) { err(`BRIDGES ${b}: not a real date`); return; }
  if (dow(b) === 0 || dow(b) === 6) err(`BRIDGES ${b}: is a weekend`);
  if (bot[b] || pub[b]) err(`BRIDGES ${b}: is already a holiday`);
});
const lastBridge = bridges.sort().at(-1);
const lastHoliday = Object.keys({ ...bot, ...pub }).sort().at(-1);
info(`bridges: ${bridges.length}, last ${lastBridge}`);
if (lastBridge && lastHoliday && lastBridge.slice(0, 4) < lastHoliday.slice(0, 4))
  warn(`BRIDGES stop at ${lastBridge} but holidays run to ${lastHoliday} — add bridge days for the later year(s)`);

const stamp = (html.match(/const DATA_UPDATED\s*=\s*'(\d{4}-\d{2}-\d{2})'/) || [])[1];
if (!stamp) err('DATA_UPDATED not found in index.html');
else info(`DATA_UPDATED = ${stamp} (bump to today after any data change)`);

console.log(`\n${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
