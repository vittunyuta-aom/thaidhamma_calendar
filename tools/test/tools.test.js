'use strict';
// Run: node --test tools/test/     (no dependencies; Node 18+)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const R = require('../rules');
const { parseThaidhamma, parseTapoda } = require('../sync-courses');
const { toIso } = require('../sync-bot-holidays');

const fx = f => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');

test('rules: course category / duration / span', () => {
  assert.strictEqual(R.courseCategory('DSN260008 หลักสูตรวิปัสสนา (10วัน)'), 'หลักสูตรวิปัสสนา (10วัน)');
  assert.strictEqual(R.courseCategory('หลักสูตรวิปัสสนา (10วัน)'), 'หลักสูตรวิปัสสนา (10วัน)');
  assert.strictEqual(R.courseDuration('หลักสูตรอบรม 10 วัน'), 10);
  assert.strictEqual(R.courseDuration('หลักสูตรสติปัฏฐาน'), null);
  assert.strictEqual(R.expectedSpan('หลักสูตรสติปัฏฐาน (เฉพาะศิษย์เก่า)'), 9);
  assert.strictEqual(R.expectedSpan('X (45วัน)'), 46);
});

test('rules: cancelled by cancelled_on or legacy text', () => {
  assert.ok(R.isCancelled({ course: 'DDN260013 ยกเลิก (Cancelled)' }));
  assert.ok(R.isCancelled({ course: 'DSN270004 หลักสูตรวิปัสสนา (10วัน)', cancelled_on: '2026-12-17' }));
  assert.ok(!R.isCancelled({ course: 'DSN270004 หลักสูตรวิปัสสนา (10วัน)' }));
});

test('rules: only the two registration-link shapes are valid', () => {
  assert.ok(R.isValidUrl(R.thaidhammaUrl(4834)));
  assert.ok(R.isValidUrl('https://course.dhammatapoda.org/course/detail/DTD260024'));
  for (const bad of [
    'javascript:alert(1)',
    'https://www.thaidhamma.net/index.php?option=com_thaidhamma&task=coursedetail&id=1&Itemid=39"><img src=x>',
    'http://www.thaidhamma.net/index.php?option=com_thaidhamma&task=coursedetail&id=1&Itemid=39',
    'https://course.dhammatapoda.org.evil.example/course/detail/DTD260024',
    'https://course.dhammatapoda.org/course/detail/DTD260024/../x',
  ]) assert.ok(!R.isValidUrl(bad), bad);
});

test('thaidhamma parser: dates, year rollover, canonical urls, hostile links skipped', () => {
  const { list, skipped } = parseThaidhamma(fx('thaidhamma.html'));
  assert.deepStrictEqual(list.map(e => [e.start, e.end]), [
    ['2026-12-02', '2027-01-17'], ['2026-12-02', '2026-12-13'], ['2027-01-06', '2027-01-17']]);
  assert.strictEqual(list[0].url, R.thaidhammaUrl(4834));
  assert.ok(list.every(e => R.isValidUrl(e.url)));
  assert.ok(R.CANCELLED_RE.test(list[1].course));
  assert.strictEqual(list[0].type, 'ฆราวาส,แม่ชี');
  assert.strictEqual(skipped.length, 2);
});

test('tapoda parser: BE → CE, Dec → Jan, foreign host skipped', () => {
  const { list, skipped } = parseTapoda(fx('tapoda.html'));
  assert.deepStrictEqual(list.map(e => [e.start, e.end, e.url.slice(-9)]), [
    ['2026-12-17', '2026-12-20', 'DTD260024'], ['2026-12-23', '2027-01-03', 'DTD260025']]);
  assert.strictEqual(skipped.length, 1);
});

test('BOT date reader', () => {
  assert.strictEqual(toIso({ date: 'วันศุกร์ที่ 1 มกราคม 2570' }, 2027), '2027-01-01');
  assert.strictEqual(toIso({ date: '14', month: 'เมษายน' }, 2027), '2027-04-14');
  assert.strictEqual(toIso({ date: 'Monday 5 July 2027' }, 2027), '2027-07-05');
  assert.throws(() => toIso({ date: '31', month: 'กุมภาพันธ์' }, 2027));
  assert.throws(() => toIso({ date: 'no date here' }, 2027));
});

test('the repo data passes the validator', () => {
  execFileSync(process.execPath, [path.join(__dirname, '..', 'check-data.js')], { stdio: 'pipe' });
});
