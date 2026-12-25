// Round gd4, for gemini-decision-2: gd3 with both questions adjusted after its live run (synthetic cases and a replay
// of real reviews), so any gain on the cases behind that run is in-sample. Guide quotes are from
// https://aistudio.google.com/docs/decisions-api (Best practices; Yes or no).
//
// Both keep their exclusion inside `instructions`: "Write the full question in the instructions", and in gd2 an
// exclusion moved into a criterion lost force.
//
// presentation_only: a markup-only edit of a page component fell from 0.85 to 0.60. The likely causes are gd3's leading
// file-kind clause and its "server-side" near miss, which also fits email templates and server-rendered pages. The
// question opens as production's does again, with its scope at the end: a user-interface file, an email template or a
// stylesheet, not any email text a program builds. The yes criterion says a script elsewhere in the file does not
// matter, and the no criterion names files with no markup, styles or translations of their own: "Complex rubrics work
// in one question when criteria are explicit".
//
// tooling: email templates compiled by a build, and scripts the product runs, rose towards yes. The likely cause is the
// generator and build-tool wording. The question now asks whether the file itself reaches the running product (build
// settings may still shape what ships), the no criterion says that what the product itself runs is the product even
// when a build compiles it, and the yes criterion is limited to the build and checks and names styling-tool settings:
// "Add criteria to define what yes and no mean when the question alone is ambiguous"; "Write explicit criteria". The
// near miss for runtime configuration is unchanged.
import { binary } from '../../../../scripts/decision-prompt-version.mjs'

export const variant = {
  questions: {
    tooling: binary(
      'Is the file at `path` used only by developers or CI to build, bundle, lint, format, test, generate code or run one-off maintenance, and is the file itself never loaded, read, sent, rendered or executed by the running product?',
      'It belongs to the build or the checks themselves and nothing in the running product loads it: a bundler, styling-tool, linter, formatter or test-runner config module, a build or release script, a code generator, a developer CLI, the configuration file of a documentation or static-site generator, configuration read only by a build or deploy tool, or a bundler\'s development-server settings.',
      'The running product imports, executes or loads it: application code, a server entry point, a production job or CLI the product ships. A page, component, template (email templates included), or a client or server script that the product itself runs, is the product, even when a build step compiles or bundles it. So is framework configuration that the deployed application process itself reads at startup to set its runtime settings, rendering or request handling, even when the same file also holds build settings.',
    ),
    presentation_only: binary(
      'Does `diff` change only the markup, styling, layout classes, theme values or visible text of a user-interface file, an email template or a stylesheet, leaving every script, binding, condition, handler and data flow as it was?',
      'Only template or JSX structure, CSS, class names, style theme or design-token values, copy or translations changed. A component, page or email template that also holds a script is still yes when the changed lines are only these.',
      'Any logic changed: a script block, a computed value, a condition, an event handler, a prop, a fetch, a binding expression. Or the file holds no markup, styles or translations of its own, such as a controller, service, route handler, middleware, worker or job, even when only a string, log message or comment differs.',
    ),
  },
}
