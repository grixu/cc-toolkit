import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Written for TypeSafe jev-1.16.0: positive questions, near-misses named on the no side.
export const questions = {
  appearance_changed: binary(
    'Does `diff` change what a person sees on a screen of the app, such as layout, styling, colours or visible text?',
    'Edits to components, templates, pages or stylesheets that render in the app, so a screenshot taken before and after the change would differ.',
    'Backend code, API schemas and generated client types, webhook or message handlers, Slack or email templates, CI, infrastructure and docs; also UI logic that changes behaviour while the rendered look stays the same.',
  ),
  ui_flow_changed: binary(
    'Does `diff` change how a user moves through the app\'s screens, or what the UI does in response to clicks, typing or navigation?',
    'Changed routes, forms, modals, event handlers, conditions that show or hide UI, or permission checks that change what a user can open or do on a screen.',
    'A change to look or text alone; backend endpoints, flags or DTOs with their consuming screens outside `diff`; agent skills or instructions that describe UI work; CI, infrastructure and docs.',
  ),
  endpoint_response_changed: binary(
    'Does `diff` change what an HTTP or RPC endpoint of this project returns to its caller: status, body fields, error codes, headers or who may call it?',
    'Edits to controllers, route handlers, webhook receivers, response DTOs or access guards that a request to the server running on a developer\'s machine would reveal.',
    'Calls this project makes to other services; API docs or generated types alone; infrastructure and CI.',
  ),
  command_output_changed: binary(
    'Does `diff` change what a developer sees in their terminal when running a command of this project locally, such as a CLI, script, generator, migration, build, lint or test run?',
    'Changed command-line tools, package scripts, generators, migrations, local jobs, or build, lint and tool config whose printed output, prompts or exit status differ on a developer\'s machine.',
    'Application logs a running server or worker writes; CI workflows and GitHub Actions; Terraform, Helm, Kubernetes or other deployment config; agent skills and docs.',
  ),
  no_behavior_change: binary(
    'Does `diff` change what the project does when a reviewer runs it on a developer\'s machine?',
    'Code that runs locally now behaves differently: a screen, an endpoint, a command or the data it stores changes.',
    'Docs, comments, agent instructions or skills, tests alone, the project\'s own version number, refactors that keep behaviour, CI workflows, deployment and infrastructure config, or effects that appear in Slack, CI or a deployed environment.',
  ),
}

export const { apply, restoreAnswers } = promptVersion({ questions, flipped: ['no_behavior_change'] })
