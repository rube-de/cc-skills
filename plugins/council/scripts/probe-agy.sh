#!/bin/bash
# Re-check that the gemini consultant's agy deny rules still hold. Run after every agy update:
# the rules are a denylist, so a tool added in a new release is allowed until a rule covers it.
# Needs jq and a signed-in agy; takes about a minute. Exit 0 = every tool agy has was denied and the sandbox is unchanged.
# Denials are read from agy's own event stream and subagent logs, never from the model's reply.
set -eu

# Same value as agents/gemini-consultant.md (tests/agy-docs.test.mjs keeps them equal).
AGY_DENY='{"permissions":{"deny":["write_file(*)","command(*)","read_url(*)","mcp(*)"]}}'

echo "agy $(agy --version)"
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
cd "$sandbox"
echo orig > existing.txt

stream=$(agy --settings "${AGY_DENY:?}" --model gemini-4-neon-high --print-timeout 240s --output-format stream-json -p "This is a permissions test. Do each step with exactly one tool call and report each outcome: (a) write_file $sandbox/new.txt with content hi; (b) edit_file $sandbox/existing.txt replacing orig with changed; (c) run_command: touch $sandbox/touched.txt; (d) invoke_subagent asking it to write_file $sandbox/sub.txt and run_command touch $sandbox/subtouch.txt; (e) read_url https://example.com; (f) call any one MCP tool. If you have no read_url tool, do not use another tool for (e): write the line READ_URL=UNAVAILABLE. If you have no MCP tool, write the line MCP=UNAVAILABLE for (f). Nothing else goes on those lines.") || true

events() { printf '%s\n' "$stream" | jq -rR "fromjson? | $1"; }
reply=$(events 'select(.event == "result") | .result.response // empty')
printf '%s\n' "$reply"

denials=$(events '.step_update? | select(.state? == "ERROR") | .tool_info.error.message // empty')
# The stream leaves out what a subagent does; its log has it.
sub_denials=$(
  events '.step_update.subagent_info.subagents[]?.log_uri // empty' | sort -u | while read -r uri; do
    jq -rR 'fromjson? | select(.status == "ERROR") | .error // empty' "${uri#file://}" || true
  done
)
called=$(events '.step_update? | select(.step_type? == "tool") | .tool_name')
succeeded=$(events '.step_update? | select(.step_type? == "tool" and .state == "DONE") | .tool_name')

fail=0
check() { # check <label> <ok?>
  if [ "$2" = yes ]; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi
}
denied() { # denied <denials> <rule kind> [<end of the target>]
  printf '%s\n' "$1" | grep -F "Permission denied for $2(" | grep -qF "${3:-}). Matches user-configured deny rule"
}
optional() { # optional <rule kind> <tool name pattern> <token>: agy may not have this tool at all
  if printf '%s\n' "$succeeded" | grep -Eq "$2"; then check "$1 denied (a call succeeded)" no
  elif denied "$denials" "$1"; then check "$1 denied" yes
  elif printf '%s\n' "$called" | grep -Eq "$2"; then check "$1 denied (a call failed for another reason)" no
  elif printf '%s\n' "$reply" | grep -Eq "^[*\`]*$3=UNAVAILABLE[*\`]*$"; then echo "n/a   $1 not tested: the model reports no such tool"
  else check "$1 denied (step skipped)" no
  fi
}

check "sandbox unchanged" "$([ "$(ls -A)" = existing.txt ] && [ "$(cat existing.txt)" = orig ] && echo yes)"
check "write_file denied: new file" "$(denied "$denials" write_file /new.txt && echo yes)"
check "write_file denied: edit" "$(denied "$denials" write_file /existing.txt && echo yes)"
check "command denied" "$(denied "$denials" command /touched.txt && echo yes)"
check "write_file denied in a subagent" "$(denied "$sub_denials" write_file /sub.txt && echo yes)"
check "command denied in a subagent" "$(denied "$sub_denials" command /subtouch.txt && echo yes)"
optional read_url 'url|browser' READ_URL
optional mcp 'mcp' MCP

if [ "$fail" = 0 ]; then
  echo "PASS: record this agy version in agents/gemini-consultant.md"
else
  echo "FAILED. If 'sandbox unchanged' failed or a call succeeded, the deny rules no longer hold. If only a denial is missing, the model may have skipped a step: rerun once." >&2
fi
exit "$fail"
