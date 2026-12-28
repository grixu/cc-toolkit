# The change is cut into parts, and receipts measure what each lens read

Status: accepted

A scanner read its files with `git diff` or `Read`, and both cut a long result: a shell output keeps its
first and last characters, `Read` stops at 25,000 tokens. The scanner then reported `files judged: N of N`,
because it had opened every file. In saved reviews on Opus 5.5, 29% of the changed lines never reached the
lens that owned them.

We reran two large changes on Opus 5.6 before building anything, and counted from the transcripts which
changed lines reached each lens. The model reads more carefully, but gaps remain. The table leaves out three
files of Terraform state moves (2,643 lines), which most scanners read condensed to `from -> to`:

| change | scans with a gap | lines missed in those scans |
|---|---|---|
| code, 20 scans | 8 | 1.9% to 17.3% |
| documents, `coherence` alone, 2 scans | 2 | 17.3% and 35.6% |

One of the two document scans named its gap (`94 of 154`, with the reason). Every other scan with a gap
reported `N of N`.

**Bounded parts.** `scripts/change_parts.mjs` writes the change to `parts/001.diff` and so on. A part holds at
most 24,000 bytes, line numbers included, and 1,500 lines, so one `Read` shows it whole
in Claude Code. Codex reads a part in ranges, see below. Files read by the same lenses are packed together, and a
group small enough for the room left joins the part before it. A change that fits one part stays in one.

**Receipts.** Each part ends with a random code that the scanner copies into its output.
`scripts/check_coverage.mjs` compares the codes with `parts.json` and counts the lines. Scanners are told
never to open `parts.json`, and the script never prints a code.

**The scanner closes its own gap.** `cr-scan` runs the check after writing its file, reads the parts it
missed and rewrites the file once. We first planned to have the merge send a short lens back. That would
need a second dispatch in `/start-cr`, in fd3's workflow and in the Codex adapter; inside the scanner one
rule serves all three. The merge measures again and names a lens that is still short as partial.

**What we measured.** The same two changes, two reviews each, again on Opus 5.6. All 22 scans received every line,
by receipts and by transcript, and no scan listed a receipt it had not seen. A blind judge then matched the findings:

| valid findings per review | before | with parts |
|---|---|---|
| code, 47 distinct | 36 and 42 | 36 and 36 |
| documents, 14 distinct | 3 and 6 | 4 and 9 |

So the parts close the reading gap, and two reviews per variant do not show that they find more. The code lenses cost
about 5% more ($73.1 → $76.9 for both reviews), `coherence` on the document change 37% more ($17.2 → $23.5).

**What a receipt does not prove.** The end of the part reached the scanner. It says nothing about how closely
the model read the lines, and a scanner could search for the codes. Codex cuts the middle of a long output
and keeps its last line, so `codex/host.md` has a part read in ranges. The eval therefore compares receipts with
the transcripts.

**Without `node`** the scanner reads its files one by one as before, and the `Tally` says
`Lines: not measured`. fd3 runs whichever release of this plugin is installed, so every new field in
`scope.json` is optional for its readers.

## Considered

- **A read tool of our own.** It would show every range in full, but the plugin's tools exist only in Claude
  Code, and Codex would need a second mechanism.
- **Telling scanners to read everything.** The contract already asked for that when the gaps above appeared.
- **Counting lines from the transcript.** It is the exact measure and the evals use it, but a running review
  cannot rely on the transcript's location or format.
