import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

const scale = (instructions, levels) => ({ type: 'scale', instructions, levels })

// Factor questions, which fe-eval.mjs measures.
const FACTORS = {
  complexity: scale('How much must a reader understand together to know that the change in `diff` is right?', [
    'Nothing beyond each edit: every one replaces a value, a name, a piece of text or a location and can be checked on its own.',
    'One small piece of straightforward logic, followed from start to end within the diff.',
    'Several conditions, paths or transformations that must agree with each other, traced together within the diff.',
    'Something outside the diff whose behaviour the changed logic newly relies on: another component, a library, a tool, a platform or data the diff leaves out.',
    'The order or timing in which things happen, or state that several steps, runs, services or deployments read and change.',
  ]),
  behaviour_change: scale(
    "How much does the change in `diff` alter what its users get? Its users are whoever runs, calls or sees what it changes: people, other programs, or the team's own tooling.",
    [
      'Nothing: its users get exactly what they got before, or only code that no user could reach is taken away.',
      'A little: something they already use reads or looks slightly different, or gives a different result only in an uncommon case.',
      'An addition: they get something new, and everything they already use works as before.',
      'A change in ordinary use: something they rely on gives a different result, accepts different input or applies under different conditions, while it stays the same feature.',
      'A replacement: something they relied on is replaced, taken away or reshaped, so they must change what they do or expect.',
    ],
  ),
  user_reach: scale('If the change in `diff` is wrong, how widely is that felt?', [
    'By no one: it changes nothing that anyone runs or sees.',
    "By this team alone: local development setup, coding-agent instructions, or the team's own CI checks or alerts.",
    'By some users of the product: one feature, an admin page or a rarely used path.',
    'By most users of the product: a core flow, a whole service or its public API.',
    'Beyond the product: other teams or outside consumers whose builds, deployments, packages, services or integrations depend on this repository.',
  ]),
  reversibility: scale('If the change in `diff` turns out wrong, how hard is it to undo?', [
    'Reverting the change restores everything.',
    'Reverting works together with a routine step: a redeploy, a restart, regenerated clients, or reverting two services together.',
    'Reverting leaves state that someone must repair by hand: written or migrated data, caches, indexes, flag state or downstream copies.',
    'The effects are permanent: messages sent, payments taken, data deleted or exposed, outside consumers already broken.',
  ]),
  failure_breadth: scale('How widely does the change in `diff` open new ways for the system to go wrong? Judge the situations it creates, whatever handling it adds for them.', [
    'It opens none: every remaining path behaves as before.',
    'In one place: one new or altered decision, input or call, where a mistake misbehaves only there.',
    'Across one component: several new or altered decisions, inputs or steps, where one failing can disturb the others.',
    'Between components: a new or altered format, contract or shared value that both sides must follow, so they can disagree.',
    'Beyond the code: new dependence on timing, load, the network, another service or stale state, so it can go wrong even when every written line is correct.',
  ]),
  failure_handling: scale('When the new or altered code in `diff` fails, how well is the failure handled?', [
    'It is hidden: the code ignores the failure and carries on with a wrong or missing result that no caller or person is told about.',
    'It is visible but uncontained: an error reaches the caller, while work already done can leave stored state inconsistent.',
    'It is contained: the code handles it where it happens, with an intended fallback or a clear error, and stored state stays consistent.',
    'It is recovered from: the code retries, rolls back or repairs, and the system returns to a known-good state.',
  ]),
  evidence_video: binary(
    'Does the change in `diff` alter how a user interface behaves while a person uses it?',
    'What happens after a person acts on a screen or terminal, or waits on it, changes: an interaction, the steps of a flow, navigation, a transition, or what appears while something loads or fails.',
    'Only what a screen shows at rest changes, or every user interface stays as it was.',
  ),
  evidence_screenshots: binary(
    'Does the change in `diff` alter what a screen shows at rest?',
    'A person comparing still images before and after would see a different layout, styling, content or rendered text.',
    'Every screen looks the same at rest, or what changes shows only while the interface is being used.',
  ),
  evidence_api_dump: binary(
    'Does the change in `diff` alter what this system accepts from or returns to another program across a process or network boundary?',
    'Code in `diff` changes a request, response, status code, event, message or file that another program sends or receives, including on an interface that no screen uses.',
    'Every such interface accepts and returns what it did before, or only functions, types or modules used inside the same running program change.',
  ),
  automation_testable: binary(
    'Could an automated test reasonably check the behaviour changed in `diff`, at effort proportionate to the change? Judge whether one could be written, whether or not this change includes it.',
    'A test could run the changed code or drive the interface it changes, and check what it computes, decides, stores, returns or renders.',
    'A meaningful check takes human judgement, or a live outside system whose conditions cannot be reproduced at proportionate effort.',
  ),
}

// The questions below are asked by the tool but by no runner that reaches Gemini yet, so they are unmeasured.
const PROSE_ONLY = 'Such a change is only described, in docs, a changelog entry or a spec, or `diff` has nothing to do with it.'

const DIFF = {
  defect_impact: scale('If the change in `diff` contains a mistake, what is the worst consequence once it is deployed?', [
    'None: users, stored data and running systems stay unaffected.',
    'A minor glitch, such as wrong text or layout, that people notice quickly and that costs no work or data.',
    'One feature is broken or degraded for some users until a fix or revert ships, and reverting restores everything.',
    "A core flow is broken for most users, a service is down, or other teams' builds or deployments are blocked, and reverting restores everything.",
    'Lasting harm: data or access exposed to the wrong people, stored data lost or corrupted, or effects a revert leaves in place, such as sent messages, payments or deleted records.',
  ]),
  defect_likelihood: scale('How hard is it to get the change in `diff` right?', [
    'Every edit is mechanical, and reading the diff confirms it.',
    'Small, straightforward logic that is evidently correct from the diff.',
    'Logic with new conditions, data transformations or edge cases, or logic that is right only if code or data outside the diff behaves as assumed.',
    'Intricate logic: concurrency, ordering, caching, scheduled jobs, state transitions, or several services or deployments that must change in step.',
  ]),
  schema_or_data_migration: binary(
    'Does `diff` change how data is stored, through a schema definition, a migration or a backfill?',
    'A schema definition, migration file or backfill changes the shape of stored data or rewrites it.',
    PROSE_ONLY,
  ),
  data_removal_or_rewrite: binary(
    'Does `diff` delete, overwrite or expire stored data, or remove or replace a resource that holds it?',
    'Code, a scheduled job or an infrastructure definition purges records, rewrites stored values, sets a retention or expiry rule, drops, replaces or upgrades in place a database, table or bucket, or makes a cleanup that removed nothing start removing data.',
    'The changes only read data, add new storage or remove temporary, build or cache files, or such a change is only described in prose.',
  ),
  irreversible_external_effect: binary(
    'Does `diff` change whether, when, how often or to whom the system sends invoices, payments or messages to customers or end users?',
    'Code changes the logic that issues invoices or other financial or legal documents, charges, refunds or confirms payments, or sends emails, messages or notifications to customers.',
    'Messages go only to the team that runs the system, only the look or wording of a message changes, the change is to infrastructure or other service calls, or such a change is only described in prose.',
  ),
  infrastructure_state_dependent: binary(
    'Does the correctness of an infrastructure change in `diff` depend on live state outside the diff?',
    'It imports existing resources into state, cuts capacity in use (instances, IP addresses, node pools, disks), or upgrades or replaces in place a resource that holds data or serves traffic.',
    'Its whole effect is visible in the diff: it adds resources, grants or swaps roles, removes unused resources, changes rotation, retention or expiry settings, or bumps a provider or module version. Or `diff` changes no infrastructure.',
  ),
  team_only_scope: binary(
    "Do all changes in `diff` reach only the team's own local setup, coding-agent instructions or team alerts?",
    'Everything is confined to developer machines, such as local compose files and scripts, to coding-agent instructions, rules or guards, or to alerts and notifications that go to the team.',
    'Some change reaches a deployed environment, a deployment or release pipeline, a build others depend on, or the product and its users.',
  ),
  data_access: binary(
    "Does `diff` change code that reads or writes the application's stored data?",
    "A database query, an ORM or repository call, a cache read, write or key, or a read or write of the application's data in object storage is added, removed or changed.",
    "Scripts only read or write build or generated files, front-end code only calls the application's own API, or storage appears only in prose, CI caches, schema migrations or configuration.",
  ),
  authorization: binary(
    'Does `diff` change who may do what?',
    'A permission check, role, access policy, guard or infrastructure access grant is added, removed or changed.',
    "Only the permissions of a CI/CD job or its token change, such as a workflow's `permissions:` block, or such a change is only described in prose.",
  ),
  authentication: binary(
    'Does `diff` change how users or services sign in or prove their identity?',
    'A login flow, session handling, token verification or identity federation changes.',
    PROSE_ONLY,
  ),
  secret_handling: binary(
    'Does `diff` change how a credential, key, token or other secret is issued, stored, rotated or redacted?',
    'A secret is created, moved, rotated, stored or redacted, or is kept in another place.',
    'An existing secret or environment variable is read the same way as before, a value that is no credential is added, or such a change is only described in prose.',
  ),
  api_contract: binary(
    'Does `diff` change or remove an existing part of an interface that another service or package relies on?',
    'An existing endpoint, request or response field, status code, event payload, shared schema or shared-package export is renamed, removed or changes shape or meaning.',
    'Only new endpoints or fields are added, the interface is internal to one service, such as its classes or helpers, or such a change is only described in prose.',
  ),
  dependency_added_or_removed: binary(
    'Does `diff` add a third-party dependency to a manifest or remove one from it?',
    'A manifest lists a third-party dependency it lacked before, or loses one.',
    'Only versions of dependencies already listed change, or a dependency appears only in prose.',
  ),
  cloud_infrastructure: binary(
    'Does `diff` change cloud resources declared as code?',
    'An infrastructure-as-code file adds, removes or changes a network, database, queue, bucket, IAM binding, DNS record or other cloud resource.',
    PROSE_ONLY,
  ),
  ci_cd_pipeline: binary(
    'Does `diff` change a CI/CD pipeline definition?',
    'A workflow file, reusable action, job, trigger, step, caching or pipeline permission changes.',
    PROSE_ONLY,
  ),
  runtime_environment: binary(
    'Does `diff` change how or where the application process runs?',
    'A container image, compose file, Kubernetes or Helm manifest, resource limit, replica count or health check changes.',
    PROSE_ONLY,
  ),
  feature_flag_gated: binary(
    'Does new or changed behaviour in `diff` run only where a feature flag or runtime toggle is on?',
    'Code checks a flag, such as a per-customer, per-instance or per-user one, before running that behaviour.',
    'The behaviour runs as soon as it is deployed: there is no flag check, a flag appears only in prose, or the check only picks an environment, such as production but not test.',
  ),
  unit_or_integration_tests: binary(
    'Does `diff` add or change unit or integration tests or their support files?',
    'A test, helper, fixture or runner configuration changes for tests that call application code directly or run it with its real dependencies.',
    'The tests drive the application through its UI or public API, such as browser tests and page objects, or tests appear only in prose.',
  ),
  e2e_tests: binary(
    'Does `diff` add or change end-to-end tests or their support files?',
    'A test, page object or fixture changes that drives the application through its UI or public API.',
    'The tests call application code directly, or tests appear only in prose.',
  ),
  performance_tests: binary(
    'Does `diff` add or change load, stress or benchmark tests?',
    'Such a test or its configuration changes.',
    'Only other kinds of tests change, or such tests appear only in prose.',
  ),
  infrastructure_tests: binary(
    'Does `diff` add or change tests of infrastructure, a deployed environment or access policies?',
    'The tested subject is an infrastructure definition, the health of a deployed environment, or a policy file tested in its policy language.',
    'The tests exercise application code, even code that manages policies or environments, or such tests appear only in prose.',
  ),
  ui_components: binary(
    "Does `diff` change the structure or text of the application's user-interface components or templates?",
    'A component or template changes its markup, layout, props, slots, labels or messages.',
    'Only logic, styling or files outside the interface change, or the interface is only described in prose.',
  ),
  ui_interactions: binary(
    'Does `diff` change how the user interface responds to the user?',
    'Client-side code changes event handling, state, forms, navigation, or loading and error states.',
    'Only markup, styling, text or server code changes, or the interface is only described in prose.',
  ),
  build_and_dev_tooling: binary(
    'Does `diff` change how code is built, linted, type-checked, bundled or run locally?',
    'A compiler, bundler, linter or task-runner configuration, a package script or a developer script changes.',
    'Only the version of such a tool changes, or tooling appears only in prose.',
  ),
  dependency_version_update: binary(
    'Does `diff` change the version of a dependency that already exists?',
    'A version changes in a manifest, runtime version file, base image tag, CI action pin or submodule pointer.',
    'Dependencies are only added or removed, or a version appears only in prose.',
  ),
  ai_assistant_instructions: binary(
    'Does `diff` change what AI coding assistants or LLM agents are told or how they are set up?',
    'A prompt, rule, skill, agent instruction file or assistant setting changes.',
    'AI assistants are only mentioned in text that gives them no instructions, such as a changelog entry.',
  ),
  observability: binary(
    "Is a main part of the changes in `diff` this system's own logging, metrics, tracing, monitors, alerts or dashboards?",
    'The changes alter how this system records, measures or alerts on its own behaviour.',
    'Telemetry takes only a line or two beside other work, appears only in prose, or is a product feature that shows metrics to users.',
  ),
  error_handling_and_validation: binary(
    'Is a main part of the changes in `diff` application code that validates input or handles runtime errors?',
    'Validation rules, thrown or caught errors, error responses, retries or fallbacks work differently, and that is a main point of the changes.',
    'Errors take only a line or two beside other work, or appear only in prose, monitors, alerts, CI scripts or infrastructure definitions.',
  ),
  visual_styling: mainPart('visual presentation', 'CSS, style classes, colours, spacing, sizing, icons or design tokens'),
  configuration: mainPart('runtime configuration of the application', 'config values and defaults, environment variables, config schemas or feature flag definitions'),
  documentation: mainPart('documentation for people', 'READMEs, guides, decision records, specs, runbooks or diagrams', '`prose`'),
  generated_artifacts: mainPart('machine-generated output', 'API specs or generated clients and types'),
  release_metadata: mainPart('release bookkeeping', "changesets, changelog entries or the project's own version number", '`prose` or `diff`'),
}

function mainPart(subject, examples, where = '`diff`') {
  return binary(
    `Is a main part of the changes in ${where} ${subject}?`,
    `Many of the changed lines are ${examples}.`,
    'Such lines are absent, or only one or two beside other work.',
  )
}

const INTENT_AND_POLICY = {
  behavior_change: binary(
    'Do the changes in `files` make an existing feature work differently for the people or API consumers who use it?',
    'An option, element, flow, default, limit or output they rely on is removed, moved or gives a different result, including through a fix, such as new status codes or new validation.',
    "Existing features work as before: only new capabilities appear, wording changes, code is restructured, a fix makes something work as it was meant to, or only the team's own tooling changes, such as CI, builds, infrastructure or developer scripts.",
  ),
  behavior_condition_change: binary(
    'Do some changes in `files` deliberately alter who gets an existing feature, or when it applies to them?',
    'Users of the product or its API get an existing feature under another condition: who sees or may use it, when it is enabled, or a threshold or limit.',
    "The conditions stay as they were, the feature is new, a fix makes a check work as it was meant to, or the condition belongs to the team's own tooling, such as CI, infrastructure or developer scripts.",
  ),
  rename_or_move: binary(
    'Are most of the changes in `files` renames or moves of files, symbols, routes or keys?',
    'The changes are mostly renames or moves, with the reference updates that follow them.',
    'Most changes add, remove or rewrite logic, and any rename is incidental.',
  ),
  code_removal: binary(
    'Do the changes in `files` take something away for good: functionality, an endpoint, a UI section, a resource or dead code?',
    'Something that existed is gone, and nothing takes its place.',
    'What is removed is replaced by a new version, moved elsewhere, or rewritten in a redesign or migration.',
  ),
  bug_fix: binary(
    'Do the changes in `files` correct a defect in existing behaviour?',
    'Something that gave a wrong result, failed or misbehaved now works the way it was meant to.',
    'They add a capability, change behaviour on purpose, restructure code or maintain tooling, and repair nothing broken.',
  ),
  refactor: binary(
    'Do the changes in `files` restructure existing code while keeping what it does?',
    'Scattered logic is consolidated, code moves between modules, or its structure changes for the same results.',
    'Code is added, removed or rewritten to give different results.',
  ),
  new_functionality: binary(
    'Do the changes in `files` add a capability that did not exist before?',
    'A new endpoint, page, module, command, job or option becomes available.',
    'Existing capabilities are changed, fixed, restructured or removed.',
  ),
  tests_required_by_policy: binary(
    'Does this change already have every test that `testing_policy` expects for the changes in `files`?',
    'A test in `tests_in_change` covers them, or the policy expects none for files or changes of this kind.',
    'The policy expects tests for files or changes of this kind, and `tests_in_change` lacks one that covers them.',
  ),
}

export const { apply, restoreAnswers } = promptVersion({ flipped: ['tests_required_by_policy'], questions: { ...FACTORS, ...DIFF, ...INTENT_AND_POLICY } })
