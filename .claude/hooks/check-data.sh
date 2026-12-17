#!/usr/bin/env bash
# Claude Code hook (see .claude/settings.json):
#   PostToolUse Edit|Write  → validate the data when a data file or index.html was edited
#   PreToolUse  Bash        → before `git commit`: validate the data AND scan the staged diff for
#                             personal absolute paths (user folders) — this repo is public.
# Exit 2 = blocking: Claude sees stderr and, for PreToolUse, the commit does not run.
# Parses the hook JSON with node (already required by the tools), so no jq is needed.
set -u
dir="${CLAUDE_PROJECT_DIR:-$(pwd)}"

read_input() {
  node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
  let j;try{j=JSON.parse(s)}catch(e){console.log("bad");return}
  const t=j.tool_input||{};
  if(j.tool_name==="Bash"){
    // Only a git commit counts — do not depend on the settings "if" filter being honoured.
    const c=t.command||"";
    if(!/(^|[;&|(\s])git\s+(-[^\s]+\s+)*commit\b/.test(c)){console.log("other");return}
    // The commit message is part of the command (-m / heredoc): it must not carry a personal path either.
    // The folder of this checkout (e.g. a cd before the commit) is not personal data; remove it first.
    const own=process.env.PROJ_DIR||"";
    const msg=own?c.split(own).join(""):c;
    console.log(new RegExp(process.env.PRIV_RE).test(msg)?"commit-msg-private":"commit");return}
  console.log("file:"+(t.file_path||(j.tool_response&&j.tool_response.filePath)||""))})'
}
# Personal absolute paths (Windows/macOS/Linux user folders). Deliberately strict: a generic example
# path in docs is blocked too — write those relative or as $CLAUDE_PROJECT_DIR instead.
export PRIV_RE='[A-Za-z]:[\\/]+Users[\\/]|/Users/[^/\s]+/|/home/[^/\s]+/'
export PROJ_DIR="$dir"
what=$(read_input) || { echo "check-data hook: node failed — calendar data was NOT checked" >&2; exit 2; }

run_validator() {
  local out
  if ! out=$(cd "$dir" && node tools/check-data.js 2>&1); then
    local errs
    errs=$(printf '%s\n' "$out" | grep -E '^ERROR|error\(s\)')
    [ -z "$errs" ] && errs=$(printf '%s\n' "$out" | tail -n 15)   # validator crashed: show why
    printf 'tools/check-data.js failed — fix before committing:\n%s\n' "$errs" >&2
    return 1
  fi
}

# Personal absolute paths (Windows/macOS/Linux user folders) must never enter this public repo.
privacy_scan() {
  local hits
  hits=$(cd "$dir" && git diff --cached -U0 --no-color -- . ':(exclude).claude/hooks/check-data.sh' \
    | grep -E '^\+' | grep -v '^+++' \
    | grep -nE '[A-Za-z]:[\\/]+Users[\\/]|/Users/[^/[:space:]]+/|/home/[^/[:space:]]+/' )   # same as PRIV_RE
  if [ -n "$hits" ]; then
    printf 'Privacy: the staged change adds a personal absolute path — use a relative path or $CLAUDE_PROJECT_DIR:\n%s\n' "$hits" >&2
    return 1
  fi
}

case "$what" in
  commit-msg-private)
    run_validator
    echo 'Privacy: the commit command/message contains a personal absolute path — remove it.' >&2
    exit 2 ;;
  commit)
    ok=0
    run_validator || ok=1
    privacy_scan || ok=1
    exit $((ok * 2)) ;;
  other) exit 0 ;;
  bad) run_validator || exit 2; exit 0 ;;
  file:*dhamma_events.json|file:*holidays_bot.json|file:*holidays_general.json|file:*index.html)
    run_validator || exit 2; exit 0 ;;
  *) exit 0 ;;
esac
