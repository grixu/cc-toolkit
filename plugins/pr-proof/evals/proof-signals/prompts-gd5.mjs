import { binary, promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Written for gemini-decision-2: gd4 plus effect_shown_locally, which the eval reads to skip every proof when it is low.
export const { apply, restoreAnswers } = promptVersion({
  // Production sends `commits` empty, so it tells the model nothing.
  input: ({ commits: _empty, ...state }) => state,
  flipped: ['no_behavior_change'],
  questions: {
    appearance_changed: binary(
      'Does `diff` change how a screen of this project looks, in a way one still image of that screen shows in full?',
      'A page or component the project renders shows a different layout, styling, text, or a new or removed element or column as soon as it loads, so a single screenshot captures the whole difference.',
      'The difference itself appears only after an interaction on the screen, such as hovering, opening something or scrolling; or the change is in documentation, diagrams, messages sent outside the app or backend code with no rendered screen. A restyled page reached by navigation or behind a login still counts as yes.',
    ),
    ui_flow_changed: binary(
      'Does `diff` change what a user experiences while they act in this project\'s UI, such as moving between steps or states?',
      'A new, removed or changed interaction, navigation, form, dialog, menu or page; what a user sees depending on their role or state; or behaviour while scrolling, hovering or animating, all visible in the app run locally.',
      'Only a static look that one screenshot shows changes; or `diff` touches only backend code, generated client types, tests, documentation or diagrams, so no user interaction changes.',
    ),
    endpoint_response_changed: binary(
      'Does `diff` change what an HTTP or RPC endpoint returns to its caller?',
      'Its status, body, fields, error codes or headers change, or which callers it allows. A new endpoint, route or RPC method counts.',
      'Every endpoint answers each request as before; only generated API specs or client types change; or `diff` touches no code an endpoint runs.',
    ),
    command_output_changed: binary(
      'Does `diff` change what a command a developer runs by hand on their own machine prints or does?',
      'A CLI, script, generator, build tool, test runner configuration, local dev-server start or a database migration a developer runs locally shows a different output or result in a terminal.',
      'The change runs only in CI or GitHub Actions workflows, in infrastructure or deployment configuration applied to a remote environment, or inside a long-running server or background process whose logs show only in a deployed environment; or it changes only agent instructions written as prose, documentation, or test cases themselves.',
    ),
    no_behavior_change: binary(
      'Does `diff` change what the project does when a developer runs it on their own machine?',
      'Running the app, its API or one of its commands locally behaves or looks different after this change.',
      'The change is documentation, comments, agent instructions, version bumps, CI or GitHub Actions workflows, deployment or infrastructure configuration applied to a remote environment, removal of unreachable code, or a refactor that keeps behaviour. Local setup such as docker-compose, environment examples or dev-server configuration is not this.',
    ),
  },
  added: {
    effect_shown_locally: binary(
      'Can a reviewer see the effect of `diff` by running this project on a developer\'s machine?',
      'Starting the app, calling its API or running one of its commands locally shows the change on screen, in a response or in terminal output.',
      'The effect can be observed only in CI or GitHub Actions runs, only in a deployed or remote environment, only in chat notifications sent to outside services, or only in documentation or agent instructions; or the change has no visible effect. An email a developer can catch locally counts as yes.',
    ),
  },
})
