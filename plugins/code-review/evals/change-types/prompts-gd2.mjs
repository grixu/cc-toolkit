import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

export const { apply, restoreAnswers } = promptVersion({
  questions: {
    database: binary(
      'Does the file at `path` define how data is stored in a database, or the queries the program runs against it?',
      'A schema, a migration, an ORM model or entity, a repository, or a file holding SQL or query-builder calls.',
      'It uses data other code has loaded, calls an API, or keeps state only in memory or in the browser.',
    ),
    tooling: binary(
      'Is the file at `path` developer or CI tooling, separate from the running product?',
      'A bundler, linter, formatter or test-runner config module, a build or release script, a code generator, a developer CLI, or a one-off maintenance script.',
      'The running product imports or executes it: application code, a server entry point, a production job or a CLI the product ships.',
    ),
    migration: binary(
      'Is the file at `path` a database migration?',
      'A script that changes a schema or moves stored data once, run in order with other such scripts.',
      'A schema or model definition, a query, a seed or a script that can run at any time.',
    ),
    presentation_only: binary(
      'Is everything `diff` changes presentation: markup, styling, layout classes or visible text?',
      'Only template or JSX structure, CSS, class names, copy or translations changed.',
      'Some logic changed: a script block, a computed value, a condition, an event handler, a prop, a fetch or a binding expression.',
    ),
    raw_html_output: binary(
      'Does `diff` add or change a place that renders a string as raw HTML?',
      'An added or changed line uses v-html, dangerouslySetInnerHTML, innerHTML, an unescaped template tag or an equivalent, or changes the string passed to one.',
      'Strings are rendered as escaped text, or raw HTML appears only in lines the diff leaves as they were.',
    ),
  },
})
