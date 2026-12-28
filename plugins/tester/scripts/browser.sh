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

# The log outlives the run while secrets/ does not, so no password or session value may reach it.
without_secrets() {
  local text="$1" file secret
  for file in "$work"/secrets/*; do
    [ -f "$file" ] || continue
    while IFS= read -r secret; do
      [ "${#secret}" -ge 6 ] && text="${text//"$secret"/[secret]}"
    done < <(secrets_in "$file")
  done
  printf '%s\n' "$text"
}

# A browser command carries a cookie or token without the header around it, so each value is
# listed on its own, after the whole line that holds it.
secrets_in() {
  local line pair
  if jq -e 'type == "object" or type == "array"' "$1" >/dev/null 2>&1; then
    secrets_in_json "$1"
    return
  fi
  while IFS= read -r line || [ -n "$line" ]; do
    printf '%s\n' "$line" "${line#*: }" "${line##* }"
    while IFS= read -r pair; do
      printf '%s\n' "${pair#*=}"
    done < <(printf '%s\n' "$line" | tr ';' '\n')
  done <"$1"
}

# By key, because a saved browser state also holds words a check asserts on, such as false.
secrets_in_json() {
  jq -r '.. | objects | to_entries[]
    | select(.key | test("^value$|authorization|cookie|token|secret|password"; "i"))
    | .value | strings | ., (split(" ") | last)' "$1"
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

# A login reads the cookie before anything saves it to secrets/, so masking cannot catch it there.
session_word_in() {
  local argument
  for argument in "$@"; do
    case "$argument" in
      cookies | storage | state | auth | credentials | headers | --headers) printf '%s' "$argument" && return 0 ;;
      *document.cookie* | *localStorage* | *sessionStorage*) printf 'eval' && return 0 ;;
    esac
  done
  return 1
}

# Logged as the call a rerun repeats: a bare agent-browser would leave the suite's session.
script_call() {
  # shellcheck disable=SC2016 # $WORK stays a reference, since a rerun has its own.
  printf 'bash "$WORK/scripts/browser.sh" %s' "$suite"
}

command_line() {
  local argument
  script_call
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
  if session_word="$(session_word_in "$@")"; then
    printf '$ %s %s [session state: arguments and output not logged]\n' "$(script_call)" "$session_word"
  else
    printf '$ %s\n' "$(command_line "$@")"
    without_secrets "$output"
  fi
  printf '[exit %s]\n\n' "$status"
} >>"$log"

printf '%s\n' "$output"
exit "$status"
