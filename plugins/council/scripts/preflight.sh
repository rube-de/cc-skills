#!/bin/bash
# Council plugin pre-flight check — runs on SessionStart
# Verifies external CLI tools are available for enabled council consultants

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CONFIG_UTIL="${SCRIPT_DIR}/council-config.sh"

if ! command -v jq >/dev/null 2>&1 && ! command -v jaq >/dev/null 2>&1; then
  echo "Council plugin: missing both 'jq' and 'jaq' (required for configuration and dynamic dispatch). Falling back to basic CLI checks."
  missing=()
  for cli in codex agy omp; do
    command -v "$cli" >/dev/null 2>&1 || missing+=("$cli")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    echo "Council plugin: CLIs not on PATH: ${missing[*]}. No config could be read, so every consultant's CLI was checked; only consultants that need a missing CLI are unavailable."
  fi
  exit 0
fi

if [ -x "$CONFIG_UTIL" ]; then
  if ! "$CONFIG_UTIL" exists; then
    echo "Council plugin: no active config found (or git-tracked/symlinked config ignored). Run /council:config to set active consultants."
  fi
  # Check CLIs solely for enabled consultants
  "$CONFIG_UTIL" check-cli || true
else
  # Fallback if config utility unavailable
  missing=()
  for cli in codex agy omp; do
    command -v "$cli" >/dev/null 2>&1 || missing+=("$cli")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    echo "Council plugin: CLIs not on PATH: ${missing[*]}. No config could be read, so every consultant's CLI was checked; only consultants that need a missing CLI are unavailable."
  fi
fi

exit 0
