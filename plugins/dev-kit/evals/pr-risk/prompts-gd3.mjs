import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

// Round 1 for Gemini Decision 2 on pr_risk: only the impact question changes. Gemini rated changes that only the team's
// own tooling runs as feature or core, while the judge rated them minor, and it called severe changes a revert fully undoes.
const defect_impact = {
  type: 'scale',
  instructions:
    "If the change in `diff` contains a mistake, what is the worst consequence for the product's users, its stored data and the systems it runs on? Read the paths in `files` to tell what reaches them: files that only the team's own tooling runs, such as CI workflows, git hooks, linters, local scripts, coding-agent instructions or a runtime version that only CI reads, never reach users, so a mistake there costs the team a failed check, a rerun or a revert.",
  levels: [
    'None: users, stored data and running systems stay unaffected.',
    "Minor: users notice wrong text or layout and lose no work or data, or the team's own CI checks, hooks, release jobs or local setup stop or misbehave until someone fixes them.",
    'One feature is broken or degraded for some users until a fix or revert ships, and reverting restores everything.',
    {
      description: "A core flow is broken for most users, a deployed service is down, or other teams' builds or deployments that consume this repository's packages or services are blocked, and reverting restores everything.",
      notFor: "A failure confined to this team's own checks or tooling.",
    },
    {
      description: 'Lasting harm: data or access exposed to the wrong people, stored data lost or corrupted, or effects a revert leaves in place, such as sent messages, payments or deleted records.',
      notFor: 'An outage or broken feature that leaves stored data intact and that reverting fully undoes.',
    },
  ],
}

export const { apply, restoreAnswers } = promptVersion({ questions: { defect_impact } })
