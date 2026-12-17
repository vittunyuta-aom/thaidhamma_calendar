'use strict';
// Shared data rules for the dev tools (check-data.js, sync-courses.js, tests).
// index.html keeps its own inline copies of courseCategory()/courseDuration()/isCancelled()
// (no build step, no modules on the site) — if you change a rule here, change it there too.

// Leading course code, e.g. "DSN260008 " or "DTD270006 ".
const CODE_RE = /^[A-Za-z]{2,6}\d{6}/;
// A course whose text says it is cancelled (legacy entries; new ones use cancelled_on).
const CANCELLED_RE = /ยกเลิก|Cancelled/i;

// The same course type written two ways on the sites → one หลักสูตร filter entry. Only exact
// equivalents belong here; the data keeps the sites' own wording.
const CATEGORY_ALIAS = {
  'หลักสูตรสติปัฏฐาน (เฉพาะศิษย์เก่า)': 'หลักสูตรสติปัฏฐาน (เฉพาะศิษย์เก่าที่มีคุณสมบัติครบตามข้อกำหนด*)',
};

const courseCode = c => (String(c).match(CODE_RE) || [''])[0];
const courseCategory = c => {
  const cat = String(c).replace(new RegExp(CODE_RE.source + '\\s+'), '').trim() || String(c);
  return Object.prototype.hasOwnProperty.call(CATEGORY_ALIAS, cat) ? CATEGORY_ALIAS[cat] : cat;
};
const courseDuration = c => { const m = String(c).match(/(\d+)\s*วัน/); return m ? +m[1] : null; };
const isCancelled = e => !!e.cancelled_on || CANCELLED_RE.test(e.course || '');

// end - start in days, fixed per course type (see CLAUDE.md "Day-count checksum").
const SPAN = { 1: 0, 3: 3, 10: 11, 20: 21, 30: 31, 45: 46, 60: 61 };
const expectedSpan = c => /สติปัฏฐาน/.test(c) ? 9 : SPAN[courseDuration(c)];

// The only registration-link shapes the site may render. Anchored: nothing may follow.
const URL_RES = [
  /^https:\/\/www\.thaidhamma\.net\/index\.php\?option=com_thaidhamma&task=coursedetail&id=\d+&Itemid=39$/,
  /^https:\/\/course\.dhammatapoda\.org\/course\/detail\/[A-Z]{3}\d{6}$/,
];
const isValidUrl = u => URL_RES.some(re => re.test(u));
const thaidhammaUrl = id => `https://www.thaidhamma.net/index.php?option=com_thaidhamma&task=coursedetail&id=${id}&Itemid=39`;

// Today as YYYY-MM-DD in Thai time (the sites and the owner are in Thailand).
const todayTH = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

module.exports = { CODE_RE, CANCELLED_RE, CATEGORY_ALIAS, URL_RES, courseCode, courseCategory, courseDuration, isCancelled,
  expectedSpan, isValidUrl, thaidhammaUrl, todayTH };
