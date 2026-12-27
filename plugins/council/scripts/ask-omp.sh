#!/bin/bash
# Ask one omp model and print its answer. Fails, printing no answer, if any other model gave it.
# Usage: ask-omp.sh <provider/model[:effort]> <prompt>
# Attach files with a quoted absolute @path in the prompt: omp runs from an empty directory.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "Usage: ask-omp.sh <provider/model[:effort]> <prompt>" >&2
  exit 2
fi
if ! command -v jq >/dev/null 2>&1; then
  command -v jaq >/dev/null 2>&1 || { echo "ask-omp: needs jq or jaq" >&2; exit 1; }
  jq() { jaq "$@"; }
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/cwd"
cd "$tmp/cwd"

# Without this, omp answers from the user's retry.fallbackChains when the model has no login or quota,
# which also sends the prompt to a provider nobody picked.
printf 'retry:\n  modelFallback: false\n' > "$tmp/config.yml"

if ! omp -p --no-tools --config "$tmp/config.yml" --mode json --model "$1" "$2" > "$tmp/events" 2> "$tmp/stderr"; then
  cat "$tmp/stderr" >&2
  echo "ask-omp: omp failed, so there is no answer from $1" >&2
  exit 1
fi

jq -nR '[inputs | fromjson? | select(.type? == "message_end" and .message.role == "assistant") | .message] | last' < "$tmp/events" > "$tmp/reply"

expected="${1%:*}"
actual=$(jq -r 'if . == null then "" else "\(.provider)/\(.model)" end' "$tmp/reply")
if [ "$actual" != "$expected" ]; then
  echo "ask-omp: ${actual:-no model} answered instead of $expected; answer discarded" >&2
  exit 1
fi

problem=$(jq -r 'if .stopReason != "stop" then "stopped with \(.stopReason): \(.errorMessage // "no details")"
  elif ([.content[] | select(.type == "text") | .text] | join("") | test("\\S") | not) then "empty answer"
  else "" end' "$tmp/reply")
if [ -n "$problem" ]; then
  echo "ask-omp: $expected gave no complete answer ($problem)" >&2
  exit 1
fi

jq -r '[.content[] | select(.type == "text") | .text] | join("")' "$tmp/reply"
