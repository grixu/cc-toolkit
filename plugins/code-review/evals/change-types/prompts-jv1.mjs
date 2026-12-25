// jv1: rewords the two questions behind jev-1.16.0's risky answers. Sources and URLs: local/models/research-jev.md.
//
// tooling. Target: framework or runtime configuration the running app loads is not tooling.
// - Production's yes side offers "config module", which such a file also matches. The line is now when the file is
//   read or run (model-jaggedness, literal reading: state the exact condition; SKILL.md: ask the concrete thing).
// - The confusing case is named on the no side as a kind of situation (SKILL.md: name the case that causes
//   confusion), in line with the instruction (model-jaggedness: criteria extend the instruction).
// - "and never by the running product" is dropped for one positive condition (noul page: one question per Noul,
//   high means yes).
// - The no side covers a file that mixes runtime configuration with build options.
// - Build, documentation, static-site and deploy settings stay named on the yes side, so those stay clearly yes. Only
//   seed scripts for local or test data are named: a seed run by a production deploy is not tooling.
//
// presentation_only. Target: only UI or email templates and stylesheets count; a server file whose diff only changes
// strings, log messages or comments does not.
// - The instruction is one positive condition on every change in the diff (noul page: high means yes), and names
//   where the change must be (literal reading); "theme configuration" keeps a theme change a yes.
// - The server-side case is a concrete situation on the no side (SKILL.md: a concrete false criterion); the logic
//   exclusions are kept, and class and style props are excepted so a JSX component can still be yes.
// - The logic exclusions now live only in the no side, not in the instruction.
// - The one condition still joins where the change is with what it changes. The variant format cannot add a question,
//   so a split would need one in production's set (SKILL.md: a separate question).
import { binary } from '../../../../scripts/decision-prompt-version.mjs'

export const variant = {
  questions: {
    tooling: binary(
      'Is the file at `path` read or run only to develop, build, test, release or do one-off maintenance on the product?',
      'A build, release, code generation or maintenance script, a seed script for local or test data, a build helper or developer CLI, or settings read only by a bundler, linter, formatter, test runner, CSS build, documentation build, static-site build or deploy step.',
      'The running product uses it: application code, a server entry point, a scheduled job, a CLI the product ships, or configuration the running app loads when it starts or serves requests, even if the same file also sets build options.',
    ),
    presentation_only: binary(
      'Is every change in `diff` to the markup, styles, displayed copy or translations of a UI component, page, email template, stylesheet or theme configuration?',
      'Only template or JSX structure, CSS, class names, theme values, or copy and translations shown on a screen or in an email changed.',
      'A script block, computed value, condition, event handler, fetch, binding expression, or a prop other than class or style changed; or the file is a server module such as a controller, service or job, even if only its strings, log messages or comments changed.',
    ),
  },
}
