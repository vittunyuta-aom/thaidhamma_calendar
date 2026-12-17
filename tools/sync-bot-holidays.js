#!/usr/bin/env node
// Compare the Bank of Thailand's financial-institution holiday list with holidays_bot.json.
// Dev-only; nothing here runs on the site.
//
//   node tools/sync-bot-holidays.js                 → dry run: diff every year BOT publishes
//   node tools/sync-bot-holidays.js --apply         → make holidays_bot.json match BOT for those years
//   node tools/sync-bot-holidays.js --year 2570     → only that BE year
//
// Rule (project owner): the BOT page *as of the day you look* is the truth for bank holidays.
// --apply therefore adds, renames AND removes entries so each published year matches BOT exactly,
// including special one-off holidays. It never touches holidays_general.json.
//
// The page (https://www.bot.or.th/th/financial-institutions-holiday.html) renders a <bot-holiday>
// widget that loads   <component>.yearslist.json   then   <component>.model.<year>.json
// → { holidayCalendarLists: [{ month, date, holidayDescription }] }.
// From some networks (seen from a US-hosted cloud session) BOT answers with an empty yearsList;
// the script then stops and says so — fall back to copying the list from the page by hand.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const FILE = path.join(__dirname, '..', 'holidays_bot.json');
const HOST = 'https://www.bot.or.th';
const COMP = {
  th: '/content/bot/th/financial-institutions-holiday/jcr:content/root/container/holidaycalendar_copy',
  en: '/content/bot/en/financial-institutions-holiday/jcr:content/root/container/holidaycalendar',
};
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const ONLY = (() => { const i = args.indexOf('--year'); return i >= 0 ? args[i + 1] : null; })();

const get = url => JSON.parse(execFileSync('curl', ['-sSfL', '-m', '60', '-A', 'Mozilla/5.0 (calendar data sync)', url],
  { encoding: 'utf8', maxBuffer: 16 << 20 }));
// Re-read the component path from the live page in case BOT renames the widget.
function component(lang) {
  try {
    const html = execFileSync('curl', ['-sSfL', '-m', '60', `${HOST}/${lang}/financial-institutions-holiday.html`], { encoding: 'utf8', maxBuffer: 16 << 20 });
    const m = html.match(/<bot-holiday[^>]*url="([^"]+)\.model"/);
    if (m) return m[1];
  } catch (_) { /* fall back to the known path */ }
  return COMP[lang];
}

const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const TH_ABBR = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = n => String(n).padStart(2, '0');

// Accepts "1 มกราคม", "วันศุกร์ที่ 1 มกราคม 2570", "Friday 1 January 2027", "January 1", "2027-01-01" …
// Month: the row's own text first, then the group's `month` label. Year: from the text, else the list's year.
function toIso(row, ceYear) {
  const text = `${row.date || ''}`;
  const iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  const monthOf = s => {
    const low = (s || '').toLowerCase();
    for (let i = 0; i < 12; i++) if (low.includes(TH_MONTHS[i]) || low.includes(TH_ABBR[i]) || low.includes(EN_MONTHS[i]) || low.includes(EN_MONTHS[i].slice(0, 3) + ' ')) return i + 1;
    return null;
  };
  const m = monthOf(text) || monthOf(row.month);
  const day = (text.replace(/\d{4}/g, '').match(/\b(\d{1,2})\b|(\d{1,2})/) || [])[0];
  const y4 = (text.match(/\d{4}/) || [])[0];
  const y = y4 ? (+y4 > 2400 ? +y4 - 543 : +y4) : ceYear;
  if (!m || !day) throw new Error(`cannot read a date from ${JSON.stringify(row)}`);
  return `${y}-${pad(m)}-${pad(+day)}`;
}

function fetchYears(lang) {
  const comp = component(lang);
  const years = get(`${HOST}${comp}.yearslist.json`).yearsList || [];
  return { comp, years };
}

const th = fetchYears('th');
if (!th.years.length) {
  console.log('BOT returned an EMPTY year list — the holiday data is not reachable from this network.');
  console.log('Nothing compared. Copy the list from https://www.bot.or.th/th/financial-institutions-holiday.html by hand,');
  console.log('or run this script from a machine in Thailand.');
  process.exit(2);
}
let en = { comp: null, years: [] };
try { en = fetchYears('en'); } catch (_) { /* English names are optional */ }

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
let changes = 0;
for (const beYear of th.years.filter(y => !ONLY || String(y) === ONLY)) {
  const ce = +beYear > 2400 ? +beYear - 543 : +beYear;
  const rows = get(`${HOST}${th.comp}.model.${beYear}.json`).holidayCalendarLists || [];
  if (!rows.length) { console.log(`${beYear}: BOT lists no holidays — skipped`); continue; }
  const enNames = {};
  const enYear = en.years.find(y => +y === ce || +y - 543 === ce);
  if (enYear) for (const r of get(`${HOST}${en.comp}.model.${enYear}.json`).holidayCalendarLists || []) {
    try { enNames[toIso(r, ce)] = r.holidayDescription.trim(); } catch (_) { /* ignore */ }
  }
  const bot = {};
  for (const r of rows) bot[toIso(r, ce)] = r.holidayDescription.trim();

  const ours = Object.keys(data).filter(k => k.startsWith(ce + '-'));
  console.log(`\n${beYear} (${ce}): BOT ${Object.keys(bot).length} days, ours ${ours.length}`);
  for (const k of Object.keys(bot).sort()) {
    if (!data[k]) { changes++; console.log(`  + ${k} ${bot[k]}`); if (APPLY) data[k] = { th: bot[k], en: enNames[k] || data[k]?.en || bot[k] }; }
    else if (data[k].th !== bot[k]) { changes++; console.log(`  ~ ${k} "${data[k].th}" → "${bot[k]}"`); if (APPLY) data[k] = { th: bot[k], en: enNames[k] || data[k].en }; }
  }
  for (const k of ours) if (!bot[k]) {
    // Special one-off days are sometimes announced only in the page text above the widget
    // (e.g. 2026-12-16). Never drop those automatically — a human checks the page text.
    if (/พิเศษ|special/i.test(data[k].th + ' ' + data[k].en)) { console.log(`  ? ${k} ${data[k].th} — special day not in the widget; kept, check the page text`); continue; }
    changes++; console.log(`  - ${k} ${data[k].th} (not on BOT's list)`); if (APPLY) delete data[k];
  }
}
console.log(`\n${changes} difference(s).`);
if (APPLY && changes) {
  const sorted = Object.fromEntries(Object.keys(data).sort().map(k => [k, data[k]]));
  const raw = fs.readFileSync(FILE, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  // Same layout as the hand-written file: one holiday per line.
  const body = Object.entries(sorted).map(([k, v]) => `  ${JSON.stringify(k)}: { "th": ${JSON.stringify(v.th)}, "en": ${JSON.stringify(v.en)} }`).join(',' + eol);
  fs.writeFileSync(FILE, '{' + eol + body + eol + '}' + (/\r?\n$/.test(raw) ? eol : ''), 'utf8');
  console.log(`Wrote ${FILE}. Check that the ชดเชย names read well, then run: node tools/check-data.js`);
} else if (!APPLY && changes) console.log('Dry run. Re-run with --apply to make holidays_bot.json match BOT.');
