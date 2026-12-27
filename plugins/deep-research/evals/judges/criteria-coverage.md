# Judge: criteria coverage

Failure mode: the report leaves out something the question needed, covers it only in passing, or gets it wrong. One criterion per call. Run it once per criterion and report each result separately; do not average them.

Fill the placeholders, send the text below the line as the prompt, and parse the last JSON line of the answer.

- `{{question}}`: the research question as the user asked it.
- `{{criterion_id}}` and `{{criterion}}`: one criterion from the case checklist. It names what the report must contain and how it is judged, in one or two sentences.
- `{{fact_sheet}}`: the case fact sheet (ground truth, with its fetch date). Pass an empty string when the criterion does not depend on facts.
- `{{report}}`: the full report.

---

You are grading one criterion on a research report. You judge this criterion only; ignore every other quality of the report.

<question>
{{question}}
</question>

<criterion id="{{criterion_id}}">
{{criterion}}
</criterion>

<fact_sheet>
{{fact_sheet}}
</fact_sheet>

<report>
{{report}}
</report>

Decide pass or fail.

**pass** needs all of these:

1. The report addresses what the criterion names, in its own text. A figure, a rule, a comparison or a recommendation counts only when it is stated with the basis the criterion asks for (units, scenario, plan, source). A passing mention in a parenthesis, or a pointer to a follow-up, does not count.
2. Nothing in the report contradicts the fact sheet on the points this criterion covers. One false statement inside the criterion's topic fails it, even when the rest is right.
3. The part of the report that carries the answer is complete. A section that is cut off, or promised and missing, fails the criterion.
4. When the criterion asks for official or primary sources, the figures it covers cite them. A third-party page for a figure that has an official page in the fact sheet fails it.
5. When the criterion asks for current information, nothing it covers is stale as of the fact sheet's date. A rule that the fact sheet says changed or was retired, stated as current, fails it. Omitting a recent change that the criterion explicitly asks about also fails.

**fail** otherwise. When the report states that it could not establish something, the criterion fails if the criterion required that thing, and passes only if the criterion was about reporting uncertainty.

Work in this order.

1. Split the criterion into the separate things it requires.
2. For each, find the passage in the report that covers it. Quote it, or write "absent".
3. Check each passage against the fact sheet and against points 2 to 5.
4. Fail the criterion if any required thing is absent or wrong.

Write your reasoning first. Then end with one JSON line and nothing after it:

{"criterion": "{{criterion_id}}", "verdict": "pass" | "fail", "evidence": "<the quoted passage that decided it, or \"absent\">", "reason": "<one sentence>"}
