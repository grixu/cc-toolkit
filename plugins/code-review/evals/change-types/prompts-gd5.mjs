// Round gd5, for gemini-decision-2: gd4 with presentation_only extended to whitespace-only edits of UI files. The
// wording comes from live runs on synthetic cases and replayed real reviews, so any gain on those cases is in-sample.
// Guide quotes are from https://aistudio.google.com/docs/decisions-api (Best practices; Yes or no).
//
// presentation_only: removing a blank line inside a component's script block fell to 0.13. The likely cause is that
// gd4 listed only visual kinds, asked for every script "as it was" and named "a script block" as changed logic. The
// question now allows a whitespace-only change and asks that script code be unchanged apart from whitespace; the yes
// criterion limits this to indentation, line breaks and blank lines outside string contents; the no criterion turns on
// code being edited, not on a judgement about behaviour, so a refactor stays no. It exempts markup, class names, styles,
// theme values and copy, which in JSX or a theme module are lines of a script. Server-side modules stay no, whitespace
// included: "Write the full question in the instructions"; "Write explicit criteria".
//
// tooling is gd4's: the question and criteria turn on whether the running product itself loads or runs the file, a
// build step or not, and name framework configuration read at startup as the near miss.
import { binary } from '../../../../scripts/decision-prompt-version.mjs'

export const variant = {
  questions: {
    tooling: binary(
      'Is the file at `path` used only by developers or CI to build, bundle, lint, format, test, generate code or run one-off maintenance, and is the file itself never loaded, read, sent, rendered or executed by the running product?',
      'It belongs to the build or the checks themselves and nothing in the running product loads it: a bundler, styling-tool, linter, formatter or test-runner config module, a build or release script, a code generator, a developer CLI, the configuration file of a documentation or static-site generator, configuration read only by a build or deploy tool, or a bundler\'s development-server settings.',
      'The running product imports, executes or loads it: application code, a server entry point, a production job or CLI the product ships. A page, component, template (email templates included), or a client or server script that the product itself runs, is the product, even when a build step compiles or bundles it. So is framework configuration that the deployed application process itself reads at startup to set its runtime settings, rendering or request handling, even when the same file also holds build settings.',
    ),
    presentation_only: binary(
      'Does `diff` change only the markup, styling, layout classes, theme values or visible text of a user-interface file, an email template or a stylesheet, or only its whitespace, leaving the code of every script, binding, condition and handler unchanged apart from whitespace?',
      'Only template or JSX structure, CSS, class names, style theme or design-token values, copy or translations changed. A change only to indentation, line breaks or blank lines in such a file is yes, inside a script block too, as long as no string\'s content changes. A component, page or email template that also holds a script is still yes when the changed lines are only these.',
      'Any code other than markup, class names, styles, theme values or copy was edited beyond whitespace: a line of a script, a computed value, condition, event handler, prop, fetch or binding expression was added, removed or rewritten, even if it seems to do the same thing. Or the file holds no markup, styles or translations of its own, such as a controller, service, route handler, middleware, worker or job, even when only a string, log message, comment, indentation or blank line differs.',
    ),
  },
}
