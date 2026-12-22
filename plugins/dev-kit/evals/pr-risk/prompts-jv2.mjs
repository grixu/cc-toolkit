// Round 2 of Jev 1.16's own wording of the factor impact question. Round 1's team-tooling exclusion also caught tools
// whose run sends messages or changes production, and its look-only clause moved page content only part of the way;
// these levels bound the first and widen the second. Complexity is asked as in production.
import { promptVersion } from '../../../../scripts/decision-prompt-version.mjs'

const defect_impact = {
  type: "scale",
  instructions: "If the change in `diff` contains a mistake, what is the worst consequence once it is deployed? Follow the change to where it runs: in what users or production systems run, or only in tools the team itself uses while working on the code.",
  levels: [
    "A mistake in this change would not affect users, stored data or running systems.",
    "A mistake in this change would cause a minor glitch that people notice quickly and that loses no work or data, such as wrong text, page content, metadata, fonts, styling or layout while every action still works and no price, date, term or figure people rely on is wrong, a lost alert that nothing automatic acts on, or a disruption of tools only the team uses, unless running them sends messages, applies infrastructure changes to production or changes stored production data.",
    {
      description: "A mistake in this change would break or degrade one feature for some users until a fix or revert ships, and reverting restores everything.",
      notFor: "A wording, content or visual glitch while every action still works and no price, date, term or figure people rely on is wrong, or a failure of checks, hooks, scripts or agent instructions that only the team uses, that no deployment waits on and whose run sends no messages, applies no infrastructure changes to production and changes no stored production data."
    },
    {
      description: "A mistake in this change would break a core flow for most users, take a service down, or block other teams' builds or deployments, and reverting restores everything.",
      notFor: "A failure of checks, hooks, scripts or agent instructions that only the team uses, that no deployment waits on and whose run sends no messages, applies no infrastructure changes to production and changes no stored production data."
    },
    "A mistake in this change would expose data or access to the wrong people, such as one user's or organization's data to another, lose or corrupt stored data, or cause effects a revert cannot undo, such as sent messages, payments or deleted records."
  ]
}

const complexity = {
  type: "scale",
  instructions: "How complex is the change in `diff`? Judge how much a reader must understand together to know it is right, not how many lines it touches.",
  levels: [
    "Each edit replaces a value, a name, a piece of text or a location, and each one can be checked on its own by reading it.",
    "The change adds or alters one small piece of straightforward logic that a reader can follow from start to end within the diff.",
    "The change adds or alters several conditions, paths or transformations that must agree with each other, and a reader has to trace them together, within the diff, to see that they are right.",
    {
      description: "Whether the changed logic is right depends on how something outside the diff behaves: another component, a library, a tool, a platform or data the diff does not show.",
      notFor: "Calling code outside the diff the same way it was called before, or setting a value whose whole effect is visible in the diff."
    },
    "Whether the change is right depends on the order or timing in which things happen, or on state that several steps, runs, services or deployments read and change."
  ]
}

export const { apply, restoreAnswers } = promptVersion({ questions: { defect_impact, complexity } })
