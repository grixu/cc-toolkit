import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Round 3 for Gemini Decision 2 on pr_risk: gd4's impact question plus a complexity question. Gemini put most changes
// the judge called intricate (end-to-end tests, sign-in flows, tracing, deploy concurrency, cascading deletes) on
// "depends on something outside the diff", so the last level names those situations and the one before it narrows.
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

const complexity = {
  type: 'scale',
  instructions:
    'How much must a reader understand together to know that the change in `diff` is right? Pick the highest level that any part of the change reaches.',
  levels: [
    'Nothing beyond each edit: every one replaces a value, a name, a piece of text or a location and can be checked on its own.',
    'One small piece of straightforward logic, followed from start to end within the diff.',
    'Several conditions, paths or transformations that must agree with each other, traced together within the diff.',
    {
      description: 'Behaviour outside the diff that the changed logic newly relies on, such as how a library, tool, platform or another component works, while everything happens in one step and in one place.',
      notFor: 'Calling code outside the diff the same way it was called before, or setting a value whose whole effect is visible in the diff.',
    },
    "The order or timing in which things happen, or state that several steps, runs, services or deployments read and change: asynchronous or concurrent work, retries, caches, scheduled jobs, sessions, tokens or signed requests, cascading writes or deletes, end-to-end tests that wait on a running application, or pipelines and deployments that must run in step.",
  ],
}

export const { apply, restoreAnswers } = promptVersion({ questions: { defect_impact, complexity } })
