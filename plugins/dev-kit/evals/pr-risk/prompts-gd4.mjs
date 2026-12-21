import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Round 2 for Gemini Decision 2 on pr_risk: only the impact question changes. Round 1 (gd3) fixed team tooling rated
// feature or core, but read deploy workflows, an agent skill's mailer and customer emails as tooling or text, so this
// wording judges a file by what it does when it runs, not by where it sits.
const defect_impact = {
  type: 'scale',
  instructions:
    "If the change in `diff` contains a mistake, what is the worst consequence for the product's users, its stored data and its running services? Judge each file by what it does when it runs, not by where it sits. Checks that only report to the team, such as linters, tests, git hooks, pull-request checks, local scripts and coding-agent rules or prompts, reach no user: a mistake there costs the team a failed check or a rerun. Code that deploys, releases, sends messages, writes data or serves traffic reaches users wherever it sits, including a deploy workflow, a script inside an agent skill or an infrastructure definition.",
  levels: [
    'None: users, stored data and running services stay unaffected.',
    "Minor: wrong text or layout on a screen that people notice quickly and that costs no work or data, or the team's own checks, hooks, local setup or agent instructions misbehave until someone fixes them.",
    "One feature is broken or degraded for some users, or this repository's deployments stop until the pipeline is fixed, and reverting restores everything.",
    {
      description: "A core flow is broken for most users, a deployed service is down, or other teams' builds or deployments that consume this repository's packages or services are blocked, and reverting restores everything.",
      notFor: "A failure confined to this team's own checks or tooling.",
    },
    {
      description: 'Lasting harm: data or access exposed to the wrong people, stored data lost or corrupted, or effects a revert leaves in place, such as messages sent to customers, payments or deleted records.',
      notFor: 'A broken feature or an outage that writes, sends or deletes nothing, so reverting fully undoes it.',
    },
  ],
}

export const { apply, restoreAnswers } = promptVersion({ questions: { defect_impact } })
