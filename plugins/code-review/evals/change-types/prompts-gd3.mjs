// Round gd3, for gemini-decision-2: production wording with two questions extended. Guide quotes are from
// https://aistudio.google.com/docs/decisions-api (Best practices; Yes or no).
//
// Both keep their exclusion inside `instructions`: "Write the full question in the instructions", and in gd2 an
// exclusion moved into a criterion lost force.
//
// tooling: a runtime configuration passed as a "config module". Question and yes criterion state the deciding property
// (what the running product loads); the no side names the near miss narrowly, as what the deployed process itself reads
// at startup, so that deploy rules and development-server settings stay tooling; the yes side names those and
// documentation or static-site generator configuration: "Add criteria to define what yes and no mean when the question
// alone is ambiguous"; "Write explicit criteria".
// presentation_only: nothing limited it to UI files, so a string-only edit of server code could fit. The question asks
// for the file kind first (theme and locale modules included), and the no criterion lists server-side and background
// code: "Complex rubrics work in one question when criteria are explicit".
import { binary } from '../../../../scripts/decision-prompt-version.mjs'

export const variant = {
  questions: {
    tooling: binary(
      'Is the file at `path` used only by developers or CI to build, bundle, lint, format, test, generate code or run one-off maintenance, and never loaded, read or run by the running product or anything it ships?',
      'Nothing in the running product loads it: a bundler, linter, formatter or test-runner config module, a build or release script, a code generator, a developer CLI, the configuration file of a documentation or static-site generator, or configuration read only by a build or deploy tool, or a bundler\'s development-server settings.',
      'The running product imports, executes or loads it: application code, a server entry point, a production job or CLI the product ships, or framework configuration that the deployed application process itself reads at startup to set its runtime settings, rendering or request handling, even when the same file also holds build settings.',
    ),
    presentation_only: binary(
      'Is the file at `path` a UI component, page, template, stylesheet, theme, translation file or email template, and does `diff` change only its markup, styling, layout classes, theme values or visible text, leaving every script, binding, condition, handler and data flow as it was?',
      'Only template or JSX structure, CSS, class names, style theme or design-token values, or the copy or translations of a page, component or email changed.',
      'Any logic changed: a script block, a computed value, a condition, an event handler, a prop, a fetch, a binding expression. Or the file is server-side or background code, such as a controller, service, route handler, request interceptor, worker or job, even when only a string, log message or comment differs.',
    ),
  },
}
