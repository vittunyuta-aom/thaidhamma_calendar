'use strict';
// Run: node --test tools/test/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync, spawnSync } = require('child_process');
const R = require('../rules');
const csp = require('../csp');

const ROOT = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

// Pull a top-level `const NAME = …;` or `function NAME(…){…}` out of index.html's inline script.
function grab(re) { const m = HTML.match(re); assert.ok(m, 'not found in index.html: ' + re); return m[0]; }
const siteRules = (() => {
  const src = [
    grab(/const DATE_RE = [^\n]*\n/),
    grab(/const CATEGORY_ALIAS = \{[\s\S]*?\n\};/),
    grab(/function courseCategory\(course\)\{[\s\S]*?\n\}/),
    grab(/function courseDuration\(course\)\{[\s\S]*?\n\}/),
    grab(/const CANCELLED_RE = [^\n]*\n/),
    grab(/const URL_RES = \[[\s\S]*?\];/),
    grab(/const safeUrl = [^\n]*\n/),
    'this.out = { courseCategory, courseDuration, CANCELLED_RE, URL_RES, safeUrl, CATEGORY_ALIAS };',
  ].join('\n');
  const ctx = {};
  vm.runInNewContext(src, ctx);
  return ctx.out;
})();

test('index.html keeps the same rules as tools/rules.js', () => {
  const courses = ['DSN260008 หลักสูตรวิปัสสนา (10วัน)', 'หลักสูตรวิปัสสนา (10วัน)', 'DTD270001 หลักสูตรอบรม 10 วัน',
    'หลักสูตรสติปัฏฐาน (เฉพาะศิษย์เก่า)', 'DSN270099 หลักสูตรสติปัฏฐาน (เฉพาะศิษย์เก่า)', 'X', 'DDN260013 ยกเลิก (Cancelled)'];
  for (const c of courses) {
    assert.strictEqual(siteRules.courseCategory(c), R.courseCategory(c), c);
    assert.strictEqual(siteRules.courseDuration(c), R.courseDuration(c) === null ? 'อื่นๆ' : R.courseDuration(c) + ' วัน', c);
    assert.strictEqual(siteRules.CANCELLED_RE.test(c), R.CANCELLED_RE.test(c), c);
  }
  assert.deepStrictEqual(Array.from(siteRules.URL_RES, String), R.URL_RES.map(String));   // other realm: compare as strings
  assert.deepStrictEqual({ ...siteRules.CATEGORY_ALIAS }, R.CATEGORY_ALIAS);
  for (const u of [R.thaidhammaUrl(5), 'https://course.dhammatapoda.org/course/detail/DTD260024', 'javascript:alert(1)', 'https://x.example/'])
    assert.strictEqual(siteRules.safeUrl(u), R.isValidUrl(u) ? u : '', u);
});

test('CSP: script allowed by hash only, no inline handlers', () => {
  const r = csp.inspect(HTML);
  assert.ok(r.ok, 'run node tools/csp.js --write');
  assert.ok(!/'unsafe-inline'/.test(r.scriptSrc));
  // A changed script makes the hash stale.
  assert.ok(!csp.inspect(HTML.replace('</script>', '//x\n</script>')).ok);
  // A Windows checkout (CRLF) hashes the same as the browser does (LF), and --write keeps that hash.
  const crlf = HTML.replace(/\n/g, '\r\n');
  assert.ok(csp.inspect(crlf).ok, 'CRLF copy must still pass');
  assert.deepStrictEqual(csp.inspect(csp.write(crlf)).want, r.want);
  // An inline handler is refused even with a fresh hash.
  assert.ok(!csp.inspect(csp.write(HTML.replace('id="printBtn"', 'id="printBtn" onclick="x()"'))).ok);
});

// The validator on a modified copy of the repo data.
function checkCopy(mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-'));
  try {
    for (const f of ['index.html', 'dhamma_events.json', 'holidays_bot.json', 'holidays_general.json'])
      fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
    mutate(dir);
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'check-data.js')],
      { env: { ...process.env, CHECK_DATA_ROOT: dir }, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const editJson = (dir, f, fn) => { const p = path.join(dir, f); fs.writeFileSync(p, JSON.stringify(fn(JSON.parse(fs.readFileSync(p, 'utf8'))))); };
const editHtml = (dir, fn) => { const p = path.join(dir, 'index.html'); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };

test('validator: a null row is an ERROR, not a crash', () => {
  const r = checkCopy(d => editJson(d, 'dhamma_events.json', ev => (ev.push(null), ev)));
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /ERROR\s+#\d+: not an object/);
  assert.doesNotMatch(r.out, /TypeError/);
});

test('validator: a far-off year and a bad url are ERRORs', () => {
  const r = checkCopy(d => editJson(d, 'dhamma_events.json', ev => {
    ev[0] = { ...ev[0], start: '2126-12-09', end: '2126-12-20' };
    ev[1] = { ...ev[1], url: 'javascript:alert(1)' };
    return ev;
  }));
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /year outside/);
  assert.match(r.out, /not a known registration link/);
});

test('validator: bridge days must make a real long weekend with a matching label', () => {
  const add = (b, label) => checkCopy(d => editHtml(d, h => csp.write(h.replace("const BRIDGES = {\n", `const BRIDGES = {\n  '${b}': '${label}',\n`))));
  // 2027-08-16 Mon: leave gives Sat 14 – Mon 16 = 3 days only.
  assert.match(add('2027-08-16', 'ลา 1 วัน หยุดยาว 14 – 16 ส.ค. (x)').out, /ERROR\s+BRIDGES 2027-08-16: .*not a long weekend/);
  // 2027-04-05 is a good bridge, but a wrong label is caught.
  const dup = checkCopy(d => editHtml(d, h => csp.write(h.replace("'2027-04-05': 'ลา 1 วัน หยุดยาว 3 – 6 เม.ย.", "'2027-04-05': 'ลา 1 วัน หยุดยาว 3 – 9 เม.ย."))));
  assert.match(dup.out, /ERROR\s+BRIDGES 2027-04-05: label says/);
  assert.strictEqual(checkCopy(() => {}).code, 0);
});

test('privacy scan: staged, unstaged, untracked and message', () => {
  const scanner = path.join(ROOT, '.githooks', 'privacy-scan.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'priv-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  const run = (...a) => spawnSync(process.execPath, [scanner, ...a], { cwd: dir, encoding: 'utf8' });
  const fake = '/Us' + 'ers/someone/project';      // assembled so this file never holds one
  try {
    g('init', '-q'); g('config', 'user.email', 'test@example.invalid'); g('config', 'user.name', 'test');
    g('config', 'core.hooksPath', '/dev/null');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'clean\n'); g('add', '.'); g('commit', '-qm', 'init');
    assert.strictEqual(run('--worktree').status, 0);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'clean\nsee ' + fake + '/x\n');           // tracked, not staged
    assert.strictEqual(run('--staged').status, 0);
    const w = run('--worktree');
    assert.strictEqual(w.status, 1);
    assert.match(w.stderr, /a\.txt:2/);
    assert.doesNotMatch(w.stderr, /someone/);                                          // masked
    g('add', 'a.txt');
    assert.strictEqual(run('--staged').status, 1);
    g('reset', '-q', 'a.txt'); g('checkout', '-q', 'a.txt');
    fs.writeFileSync(path.join(dir, 'new.txt'), fake + '\n');                           // untracked
    assert.strictEqual(run('--worktree').status, 1);
    fs.rmSync(path.join(dir, 'new.txt'));
    const msg = path.join(dir, 'MSG'); fs.writeFileSync(msg, 'fix ' + fake + '/a\n');
    assert.strictEqual(run('--message', msg).status, 1);
    // Personal email blocked (and masked); placeholder and no-reply trailers allowed.
    const person = 'some.one' + '@' + 'gmail.com';
    fs.writeFileSync(msg, 'thanks ' + person + '\n');
    const e = run('--message', msg);
    assert.strictEqual(e.status, 1);
    assert.doesNotMatch(e.stderr, /some\.one/);
    fs.writeFileSync(msg, 'Co-Authored-By: X <noreply' + '@anthropic.com>\nmail me@example.com or a@b.invalid\n');
    assert.strictEqual(run('--message', msg).status, 0);
    // No file is exempt as a whole: a path added to the scanner itself is still caught.
    fs.mkdirSync(path.join(dir, '.githooks'));
    fs.writeFileSync(path.join(dir, '.githooks', 'privacy-scan.js'), '// see ' + fake + '/x\n');
    assert.strictEqual(run('--worktree').status, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
