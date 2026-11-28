#!/usr/bin/env bash
#
# scan.sh — summarize what a zvec-grep index of <root> would contain, so the
#           setup skill can propose exclusions from numbers instead of guesses.
#
# Usage:
#   scan.sh <root>
#
# Lists the files zg would scan (its own ripgrep, .gitignore and .zgignore
# applied) and prints, as tab-separated sections: totals, top directories,
# extensions, largest files, generated-looking paths, files with NUL bytes, the
# machine (OS, CPU, memory, GPU device), and zg's model and device defaults.

# No pipefail: the `sort | head` reports end on SIGPIPE by design.
set -eu

[[ $# -eq 1 && -d "$1" ]] || { echo "usage: scan.sh <root>" >&2; exit 2; }
command -v zg >/dev/null || { echo "scan: zg is not installed" >&2; exit 2; }

root="$(cd "$1" && pwd -P)"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
rg_args=(--files)
[[ -f "$root/.zgignore" ]] && rg_args+=(--ignore-file "$root/.zgignore")

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

# path <TAB> bytes for every file zg would scan.
( cd "$root" && zg --rg "${rg_args[@]}" ) | ( cd "$root" && perl -ne '
    chomp; next unless -f $_; print "$_\t", -s _, "\n";
  ' ) >"$tmp"
[[ -s "$tmp" ]] || { echo "scan: zg listed no files under $root" >&2; exit 1; }

human() { awk '{ s=$1; u="B"; if (s>=1048576) { s/=1048576; u="MB" } else if (s>=1024) { s/=1024; u="KB" } printf "%.1f %s", s, u }' <<<"$1"; }

files="$(wc -l <"$tmp" | tr -d ' ')"
bytes="$(awk -F'\t' '{ b+=$2 } END { print b+0 }' "$tmp")"

echo "== totals"
printf 'files\t%d\nbytes\t%d\n' "$files" "$bytes"

echo
echo "== top directories (depth 2): files, bytes, path"
awk -F'\t' '{
    n = split($1, p, "/"); d = (n > 2) ? p[1] "/" p[2] : (n == 2 ? p[1] : ".");
    c[d]++; b[d] += $2
  } END { for (d in c) printf "%d\t%d\t%s\n", c[d], b[d], d }' "$tmp" | sort -t$'\t' -k2,2nr | head -25

echo
echo "== extensions: files, bytes, ext"
awk -F'\t' '{
    f = $1; sub(/.*\//, "", f); e = (f ~ /\./) ? f : "(none)"; sub(/.*\./, "", e);
    c[e]++; b[e] += $2
  } END { for (e in c) printf "%d\t%d\t%s\n", c[e], b[e], e }' "$tmp" | sort -t$'\t' -k2,2nr | head -20

echo
echo "== largest files: bytes, path"
sort -t$'\t' -k2,2nr "$tmp" | head -20 | awk -F'\t' '{ printf "%d\t%s\n", $2, $1 }'

echo
echo "== generated-looking paths: files, bytes, pattern"
awk -F'\t' '{
    f = $1; hit = "";
    if (f ~ /(^|\/)(dist|build|out|coverage|\.next|\.nuxt|\.output|storybook-static|renders|snapshots|__snapshots__|fixtures|vendor|generated|__generated__)\//) {
      m = f; sub(/\/[^\/]*$/, "", m); hit = m
    } else if (f ~ /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/) {
      hit = f
    } else if (f ~ /\.(min\.js|min\.css|map|lock|snap)$/) {
      match(f, /(\.min)?\.[^.\/]+$/); hit = "*" substr(f, RSTART)
    }
    if (hit != "") { c[hit]++; b[hit] += $2 }
  } END { for (h in c) printf "%d\t%d\t%s\n", c[h], b[h], h }' "$tmp" | sort -t$'\t' -k2,2nr | head -25

echo
echo "== files with NUL bytes in mostly-text content (index-guard excludes these)"
"$script_dir/list-nul-files.sh" "$root" || true

echo
echo "== environment: key, value"
os="$(uname -s)"
arch="$(uname -m)"
cpu="unknown"; cores="unknown"; mem_bytes=""; device="cpu"; device_why="no supported GPU found"
case "$os" in
  Darwin)
    cpu="$(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo unknown)"
    cores="$(sysctl -n hw.ncpu 2>/dev/null || echo unknown)"
    mem_bytes="$(sysctl -n hw.memsize 2>/dev/null || true)"
    # zg's Metal backend targets Apple Silicon; an Intel Mac builds on the CPU.
    if [[ "$arch" == arm64 ]]; then device="metal"; device_why="Apple Silicon"; fi ;;
  Linux)
    cpu="$(awk -F': *' '/^model name/ { print $2; exit }' /proc/cpuinfo 2>/dev/null)"
    cpu="${cpu:-unknown}"
    cores="$(nproc 2>/dev/null || echo unknown)"
    mem_bytes="$(awk '/^MemTotal:/ { print $2 * 1024; exit }' /proc/meminfo 2>/dev/null)"
    if command -v nvidia-smi >/dev/null && nvidia-smi -L >/dev/null 2>&1; then
      device="cuda"; device_why="$(nvidia-smi -L 2>/dev/null | head -1)"
    elif command -v vulkaninfo >/dev/null && vulkaninfo --summary >/dev/null 2>&1; then
      device="vulkan"; device_why="vulkaninfo found a Vulkan device"
    fi ;;
esac
printf 'os\t%s %s\n' "$os" "$arch"
printf 'cpu\t%s\n' "$cpu"
printf 'cores\t%s\n' "$cores"
if [[ -n "$mem_bytes" ]]; then
  printf 'memory\t%s\n' "$(awk '{ printf "%.1f GB", $1 / 1073741824 }' <<<"$mem_bytes")"
else
  printf 'memory\tunknown\n'
fi
printf 'gpu device\t%s (%s)\n' "$device" "$device_why"

echo
echo "== zg defaults for new indexes: setting, value, source"
# zg's own order after an explicit CLI flag: environment, then configuration.
# Only model and device fields are read, because the file also holds provider API keys.
config="$HOME/.zvec-grep/config.json"
config_rows=""
if [[ -f "$config" ]]; then
  config_rows="$(perl -MJSON::PP -0777 -ne '
      my $c = decode_json($_);
      my $m = ($c->{defaults} // {})->{embedding};
      print "model\t$m\n" if defined $m && !ref $m;
      my $models = $c->{models} // {};
      for my $name (sort keys %$models) {
        my $d = ref $models->{$name} eq "HASH" ? $models->{$name}{device} : undef;
        print "device $name\t$d\n" if defined $d && !ref $d;
      }
    ' "$config" 2>/dev/null)" || config_rows=""
fi
if [[ -n "${ZVEC_GREP_EMBEDDING:-}" ]]; then
  printf 'model\t%s\tenvironment (ZVEC_GREP_EMBEDDING)\n' "$ZVEC_GREP_EMBEDDING"
elif grep -q '^model	' <<<"$config_rows"; then
  printf '%s\tconfiguration (%s)\n' "$(grep '^model	' <<<"$config_rows")" "$config"
else
  printf 'model\tnone\tzg picks a model by itself\n'
fi
if [[ -n "${ZVEC_GREP_DEVICE:-}" ]]; then
  printf 'device\t%s\tenvironment (ZVEC_GREP_DEVICE)\n' "$ZVEC_GREP_DEVICE"
fi
grep '^device ' <<<"$config_rows" | while IFS= read -r row; do
  printf '%s\tconfiguration (%s)\n' "$row" "$config"
done

echo
echo "== summary: $files files, $(human "$bytes")"
