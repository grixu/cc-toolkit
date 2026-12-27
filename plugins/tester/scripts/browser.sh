#!/usr/bin/env bash
# Runs one agent-browser command for a UI suite and records it in evidence/<suite id>.log.
#
#   bash "$WORK/scripts/browser.sh" <suite id> <agent-browser arguments...>
#
# Prints the output and exits with agent-browser's own status. The suite gets its own browser
# session, named after the run. Lives in the run directory, so a rerun finds the recorded command.
set -uo pipefail

if [ $# -lt 2 ]; then
  echo "usage: browser.sh <suite id> <agent-browser arguments...>" >&2
  exit 2
fi

work="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
suite="$1"
shift
log="$work/evidence/$suite.log"

session_name() {
  local run started
  run="$(basename "$work")"
  started="${run#*T}"
  [[ "$run" =~ ^[0-9]{8}T[0-9]{6}Z ]] || started="${run##*.}"
  printf '%s-%s' "$suite" "${started:0:6}" | tr '[:upper:]' '[:lower:]'
}

# The log outlives the run while secrets/ does not, so a typed password must not reach it.
without_secrets() {
  local text="$1" file line
  for file in "$work"/secrets/*; do
    [ -f "$file" ] || continue
    while IFS= read -r line || [ -n "$line" ]; do
      [ "${#line}" -ge 6 ] && text="${text//"$line"/[secret]}"
    done <"$file"
  done
  printf '%s\n' "$text"
}

# Single quotes, not printf %q: bash 3.2 escapes every non-ASCII byte, and a rerun reads this line.
quoted() {
  local closed_escaped_reopened="'\\''" escaped
  # Unquoted on purpose: bash 3.2 adds backslashes to the replacement inside double quotes.
  escaped=${1//\'/$closed_escaped_reopened}
  case "$1" in
    '' | *[!A-Za-z0-9@%+=:,./_-]*) printf "'%s'" "$escaped" ;;
    *) printf '%s' "$1" ;;
  esac
}

command_line() {
  local argument
  printf 'agent-browser'
  for argument in "$@"; do
    # Redacted before quoting, which could change how a password looks.
    printf ' %s' "$(quoted "$(without_secrets "$argument")")"
  done
}

# Every --json answer repeats the browser's launch details, which bury the value a check asserts on.
without_launch_details() {
  local trimmed
  trimmed="$(jq -c 'if (.data | type) == "object" then del(.data.lifecycle) else . end' <<<"$1" 2>/dev/null)" || trimmed=""
  printf '%s\n' "${trimmed:-$1}"
}

AGENT_BROWSER_SESSION="$(session_name)"
export AGENT_BROWSER_SESSION
mkdir -p "$work/evidence"

output="$(agent-browser "$@" 2>&1)"
status=$?
output="$(without_launch_details "$output")"

{
  printf '$ %s\n' "$(command_line "$@")"
  without_secrets "$output"
  printf '[exit %s]\n\n' "$status"
} >>"$log"

printf '%s\n' "$output"
exit "$status"
