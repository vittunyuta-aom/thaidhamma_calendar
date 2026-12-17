'use strict';
// Run: node --test tools/test/     (no dependencies; Node 18+)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const R = require('../rules');
const { parseThaidhamma, parseTapoda, matchPdfEntry } = require('../sync-courses');
const { classify, stripOwnDir } = require('../../.claude/hooks/parse-input');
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

test('PDF entry (no url) matches a site row, also when the site says ยกเลิก', () => {
  const ev = [
    { start: '2026-12-02', end: '2026-12-13', location: 'ศูนย์ธรรมปุเนติ (อุดรธานี)', course: 'หลักสูตรวิปัสสนา (10วัน)', url: '' },
    { start: '2026-12-02', end: '2026-12-05', location: 'ศูนย์ธรรมปุเนติ (อุดรธานี)', course: 'หลักสูตร 3 วัน', url: '' },
  ];
  const site = (course, end) => ({ start: '2026-12-02', end, location: 'ศูนย์ธรรมปุเนติ (อุดรธานี)', course });
  assert.strictEqual(matchPdfEntry(ev, site('DPT260025 หลักสูตรวิปัสสนา (10วัน)', '2026-12-13')), 0);
  assert.strictEqual(matchPdfEntry(ev, site('DPT260025 ยกเลิก (Cancelled)', '2026-12-13')), 0);
  assert.strictEqual(matchPdfEntry(ev, site('DPT260026 ยกเลิก (Cancelled)', '2026-12-05')), 1);
  assert.strictEqual(matchPdfEntry(ev, site('DPT260027 ยกเลิก (Cancelled)', '2026-12-20')), -1);
});

test('commit hook: personal paths in the command/message are caught, own checkout only where it selects the folder', () => {
  // Fake paths are assembled at runtime so this file itself never holds one.
  const own = '/ho' + 'me/someone/cal';
  const G = 'git co' + 'mmit';
  const bash = command => classify({ tool_name: 'Bash', tool_input: { command } }, own);
  assert.strictEqual(bash('ls ' + own + '/x'), 'other');
  assert.strictEqual(bash('cd ' + own + ' && ' + G + ' -m ok'), 'commit');
  assert.strictEqual(bash('git -C ' + own + ' commit -m ok'), 'commit');
  assert.strictEqual(bash('cd ' + own + ' && ' + G + ' -m "fix ' + own + '/tools/a.js"'), 'commit-msg-private');
  assert.strictEqual(bash(G + ' -m "see C:\\Us' + 'ers\\Someone\\x"'), 'commit-msg-private');
  assert.strictEqual(bash(G + ' -m "see /Us' + 'ers/someone/x"'), 'commit-msg-private');
  assert.strictEqual(bash('cd ' + own + '2 && ' + G + ' -m ok'), 'commit-msg-private');
  assert.strictEqual(stripOwnDir('cd "' + own + '" && x', own).trim(), 'x');
  const msg = path.join(require('os').tmpdir(), 'hook-msg-test.txt');
  fs.writeFileSync(msg, 'notes in /Us' + 'ers/someone/x\n');
  try { assert.strictEqual(classify({ tool_name: 'Bash', tool_input: { command: G + ' -F ' + msg } }, ''), 'commit-msg-private'); }
  finally { fs.unlinkSync(msg); }
  assert.strictEqual(classify({ tool_name: 'Edit', tool_input: { file_path: 'index.html' } }, own), 'file:index.html');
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
