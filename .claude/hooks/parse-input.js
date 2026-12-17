#!/usr/bin/env node
// Used by check-data.sh: reads the Claude Code hook JSON on stdin and prints one word:
//   other               — a Bash command that is not a git commit
//   commit              — a git commit with a clean command/message
//   commit-msg-private  — a git commit whose command or message holds a personal absolute path
//   file:<path>         — an Edit/Write of <path>
//   bad                 — unreadable input
'use strict';
const fs = require('fs');
const path = require('path');

// Personal absolute paths — one definition, shared with the real git hooks.
const { PRIV_RE } = require('../../.githooks/privacy-scan');
// git [options, some with a value such as -C <dir>] commit — also after a quote or a path
// (`bash -c "git commit"`, `/usr/bin/git commit`). Aliases (`git ci`) are not seen here; the real
// git hooks in .githooks/ cover those.
const COMMIT_RE = /(^|[;&|(\s"'/])git\s+(-\S+\s+(?:[^-\s]\S*\s+)?)*commit\b/;
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The checkout's own folder is allowed ONLY where it selects the folder: a leading `cd <own> &&|;`
// or `git -C <own>`. Anywhere else (the message, a file argument) it counts like any personal path.
function stripOwnDir(cmd, own) {
  if (!own) return cmd;
  const o = '["\']?' + reEsc(own) + '/?["\']?';
  return cmd
    .replace(new RegExp('(^|[;&|]\\s*)cd\\s+' + o + '\\s*(&&|;)', 'g'), '$1')
    .replace(new RegExp('(\\bgit\\s+)-C\\s+' + o + '(?=\\s)', 'g'), '$1');
}

// Text of message files given with -F/--file (not "-", which is the heredoc already in the command).
function messageFiles(cmd, cwd) {
  const out = [];
  for (const m of cmd.matchAll(/(?:\s-F\s*|\s--file[=\s])(["']?)([^\s"']+)\1/g)) {
    if (m[2] === '-') continue;
    try { out.push(fs.readFileSync(path.resolve(cwd, m[2]), 'utf8')); } catch (_) { /* git will complain */ }
  }
  return out.join('\n');
}

function classify(j, own) {
  const t = j.tool_input || {};
  if (j.tool_name === 'Bash') {
    const c = t.command || '';
    if (!COMMIT_RE.test(c)) return 'other';
    const text = stripOwnDir(c, own) + '\n' + messageFiles(c, own || process.cwd());
    return PRIV_RE.test(text) ? 'commit-msg-private' : 'commit';
  }
  return 'file:' + (t.file_path || (j.tool_response && j.tool_response.filePath) || '');
}

module.exports = { classify, stripOwnDir, PRIV_RE };
if (require.main === module) {
  let s = '';
  process.stdin.on('data', d => s += d).on('end', () => {
    let j;
    try { j = JSON.parse(s); } catch (_) { console.log('bad'); return; }
    console.log(classify(j, process.env.PROJ_DIR || ''));
  });
}
