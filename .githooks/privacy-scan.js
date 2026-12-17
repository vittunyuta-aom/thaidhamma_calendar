#!/usr/bin/env node
// Blocks personal data from entering this PUBLIC repo: a machine-specific absolute path that holds a
// user name (Windows / macOS user folder, Linux home folder), or an email address that is not a known
// placeholder / no-reply address. Used by:
//   .githooks/pre-commit   → --staged          (real git hook: any client, any machine)
//   .githooks/commit-msg   → --message <file>
//   .claude/hooks/check-data.sh → --worktree   (before Claude runs `git commit`: tracked changes vs
//                                               HEAD + untracked files, so `git add X && git commit`
//                                               and `git commit -a` are covered too)
// Exit 1 and a list of file:line hits (the matched text itself is masked) when something is found.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Deliberately strict: a generic example path is blocked too — write paths relative to the repo.
const PRIV_RE = /[A-Za-z]:[\\/]+Users[\\/]|\/Users\/[^/\s]+\/|\/home\/[^/\s]+\//;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// Addresses that are never personal: documentation/test domains and no-reply attribution trailers.
// A public contact address (e.g. a centre's) that must appear in the repo: add its domain here.
const EMAIL_OK = e => /@(example\.(com|org|net)|[A-Za-z0-9.-]*\.invalid|users\.noreply\.github\.com)$/i.test(e) ||
  /^noreply@anthropic\.com$/i.test(e);
const hasPersonal = text => PRIV_RE.test(text) || (text.match(EMAIL_RE) || []).some(e => !EMAIL_OK(e));
// Only the lines that define the patterns themselves are exempt — not whole files.
const isPatternLine = (file, text) => file === '.githooks/privacy-scan.js' && /^\s*const (PRIV_RE|EMAIL_RE) = /.test(text);

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20 });
const mask = line => line.replace(new RegExp(PRIV_RE.source, 'g'), '<personal path>')
  .replace(EMAIL_RE, e => EMAIL_OK(e) ? e : '<email>').slice(0, 120);

// Added lines of a unified diff → [{ file, line, text }]
function addedLines(diff) {
  const out = [];
  let file = null, n = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) { file = l.slice(4).replace(/^b\//, ''); continue; }
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (h) { n = +h[1]; continue; }
    if (l.startsWith('+')) { out.push({ file, line: n, text: l.slice(1) }); n++; }
    else if (!l.startsWith('-') && !l.startsWith('\\')) n++;
  }
  return out;
}

function scanText(text, file) {
  return text.split('\n').map((t, i) => ({ file, line: i + 1, text: t }))
    .filter(x => hasPersonal(x.text) && !isPatternLine(x.file, x.text));
}

function scan(mode, arg, cwd) {
  if (mode === '--message') return scanText(fs.readFileSync(arg, 'utf8'), 'commit message');
  const diffArgs = mode === '--staged' ? ['diff', '--cached'] : ['diff', 'HEAD'];
  let hits = addedLines(git([...diffArgs, '-U0', '--no-color', '--no-ext-diff'], cwd))
    .filter(x => x.file && hasPersonal(x.text) && !isPatternLine(x.file, x.text));
  if (mode === '--worktree') {
    for (const f of git(['ls-files', '--others', '--exclude-standard', '-z'], cwd).split('\0').filter(Boolean)) {
      const p = path.join(cwd, f);
      try {
        if (fs.statSync(p).size > (4 << 20)) continue;
        const buf = fs.readFileSync(p);
        if (buf.includes(0)) continue;               // binary
        hits = hits.concat(scanText(buf.toString('utf8'), f));
      } catch (_) { /* vanished */ }
    }
  }
  return hits;
}

module.exports = { PRIV_RE, hasPersonal, scan, addedLines };
if (require.main === module) {
  const [mode, arg] = process.argv.slice(2);
  if (!['--staged', '--worktree', '--message'].includes(mode)) {
    console.error('usage: privacy-scan.js --staged | --worktree | --message <file>');
    process.exit(2);
  }
  const cwd = git(['rev-parse', '--show-toplevel'], process.cwd()).trim();
  const hits = scan(mode, arg, cwd);
  if (hits.length) {
    console.error('Privacy: a personal absolute path (user folder) or email address would enter this public');
    console.error('repo — use a path relative to the project root, and no personal email:');
    hits.slice(0, 20).forEach(h => console.error(`  ${h.file}:${h.line}: ${mask(h.text)}`));
    process.exit(1);
  }
}
