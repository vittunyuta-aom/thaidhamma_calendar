#!/usr/bin/env bash
# Claude Code hook: run the data validator when a data file changes, or before a git commit.
# Exit 2 = blocking error: Claude sees stderr (and a PreToolUse commit is stopped).
# Parses the hook JSON with node (already required by the tools), so no jq is needed.
set -u
dir="${CLAUDE_PROJECT_DIR:-$(pwd)}"
f=$(node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
  let j={};try{j=JSON.parse(s)}catch(e){console.log("?");return}
  if(j.tool_name==="Bash"){console.log("commit");return}
  console.log((j.tool_input&&j.tool_input.file_path)||(j.tool_response&&j.tool_response.filePath)||"")})') || {
  echo "check-data hook: node failed — calendar data was NOT checked" >&2; exit 2; }
case "$f" in
  commit|"?"|*dhamma_events.json|*holidays_bot.json|*holidays_general.json|*index.html) ;;
  *) exit 0 ;;
esac
if ! out=$(cd "$dir" && node tools/check-data.js 2>&1); then
  printf 'tools/check-data.js found errors — fix them before committing:\n%s\n' "$(printf '%s\n' "$out" | grep -E '^ERROR|error\(s\)')" >&2
  exit 2
fi
exit 0
