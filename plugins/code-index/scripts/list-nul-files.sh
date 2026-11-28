#!/usr/bin/env bash
#
# list-nul-files.sh — list the text files under <root> that contain NUL bytes,
#                     which llama.cpp cannot tokenize.
#
# Usage:
#   list-nul-files.sh <root>
#
# Reads the files zg would scan (.gitignore and any .zgignore applied) and
# prints each match relative to <root>, one per line. Binaries also hold NULs
# but zg skips them, so a match must be valid UTF-8 once the NULs are gone, and
# its NULs must be rare.

set -euo pipefail

[[ $# -eq 1 && -d "$1" ]] || { echo "usage: list-nul-files.sh <root>" >&2; exit 2; }
cd "$1"

rg_args=(--files)
[[ -f .zgignore ]] && rg_args+=(--ignore-file .zgignore)

zg --rg "${rg_args[@]}" | perl -ne '
    use constant { MAX_BYTES => 64 * 1024 * 1024, MAX_STRAY_NULS => 16, MAX_NUL_PERCENT => 1 };
    chomp; my $f = $_; next unless -f $f;
    my $size = -s _; next if $size == 0 || $size > MAX_BYTES;
    open(my $fh, "<:raw", $f) or next; local $/; my $data = <$fh>; close $fh;
    my $nul = ($data =~ tr/\0//); next unless $nul;
    (my $text = $data) =~ tr/\0//d; next unless utf8::decode($text);
    print "$f\n" if $nul <= MAX_STRAY_NULS || $nul * 100 < $size * MAX_NUL_PERCENT;
  '
