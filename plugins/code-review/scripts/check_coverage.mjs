#!/usr/bin/env node
// Measures which changed lines each lens received, from the receipts its output lists.
//
//   node check_coverage.mjs --context <dir> [--lens <lens>]
//
// Prints JSON: `lenses`, each with `files` and `lines` as read/total, `missing_parts`, `cut` (files with
// a line too long to show whole) and `unknown_receipts`; and `lines`, the changed lines read by every lens
// that owns them, among the lenses reported. It never prints a receipt: a scanner runs this too, and could copy one it never read.
import { measureCoverage } from './coverage.mjs'
import { contextArgument, optionalArgument } from './review_context.mjs'

console.log(JSON.stringify(measureCoverage(contextArgument(), optionalArgument('lens')), null, 2))
