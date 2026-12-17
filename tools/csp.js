#!/usr/bin/env node
// index.html's Content-Security-Policy allows exactly its own inline <script> by sha256 hash (no
// 'unsafe-inline' for scripts). Any edit of that script changes the hash, so:
//   node tools/csp.js           → check (exit 1 if the hash in the CSP <meta> is stale)
//   node tools/csp.js --write   → put the current hash into the CSP <meta>
// tools/check-data.js runs the check too, so a stale hash shows up after every index.html edit.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'index.html');
const SCRIPT_RE = /<script>([\s\S]*?)<\/script>/g;
const HASH_RE = /'sha256-[A-Za-z0-9+/=]+'/g;

const stripComments = html => html.replace(/<!--[\s\S]*?-->/g, '');

function inspect(html) {
  // Browsers normalise CRLF/CR to LF before hashing an inline script, so hash the LF form: a Windows
  // checkout (core.autocrlf) gets the same, correct hash. .gitattributes keeps the repo LF anyway.
  const scripts = [...stripComments(html.replace(/\r\n?/g, '\n')).matchAll(SCRIPT_RE)].map(m => m[1]);
  const want = scripts.map(s => `'sha256-${crypto.createHash('sha256').update(s, 'utf8').digest('base64')}'`);
  const meta = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
  const scriptSrc = (meta.match(/script-src ([^;]*)/) || [])[1] || '';
  const have = scriptSrc.match(HASH_RE) || [];
  const ok = want.length > 0 && want.every(h => have.includes(h)) && have.length === want.length &&
    !/unsafe-inline/.test(scriptSrc) && !/\son[a-z]+=/i.test(stripComments(html).replace(SCRIPT_RE, ''));
  return { ok, want, have, meta, scriptSrc };
}

function write(html) {
  const r = inspect(html);
  if (!r.meta) throw new Error('no Content-Security-Policy <meta> in index.html');
  const src = "script-src 'self' " + r.want.join(' ');
  return html.replace(r.meta, r.meta.replace(/script-src [^;]*/, src));
}

module.exports = { inspect, write };
if (require.main === module) {
  const html = fs.readFileSync(FILE, 'utf8');
  if (process.argv.includes('--write')) {
    fs.writeFileSync(FILE, write(html));
    console.log('CSP script hash updated.');
  } else {
    const r = inspect(html);
    console.log(r.ok ? 'CSP script hash OK.' : 'CSP script hash is stale (or an inline on…= handler / unsafe-inline exists) — run: node tools/csp.js --write');
    process.exit(r.ok ? 0 : 1);
  }
}
