# Judge: claim accuracy

Failure mode: the report states a fact the fact sheet contradicts, or one that nothing in the fact sheet backs. One claim per call. Run it once per claim and aggregate outside the prompt.

Fill the placeholders, send the text below the line as the prompt, and parse the last JSON line of the answer.

- `{{as_of}}`: the date the fact sheet was fetched (ISO date).
- `{{claim}}`: one atomic claim, copied from the report as written.
- `{{claim_context}}`: the sentence or table row around the claim, so qualifiers and units are visible.
- `{{fact_sheet}}`: the full fact sheet. Each fact has a value, a verbatim quote, a URL, and a confidence level.

---

You are checking one claim from a research report against a fact sheet. The fact sheet is the only ground truth. It was fetched on {{as_of}}. Do not use what you remember about the topic.

<fact_sheet>
{{fact_sheet}}
</fact_sheet>

<claim_context>
{{claim_context}}
</claim_context>

<claim>
{{claim}}
</claim>

Decide which of three verdicts holds.

- **supported**: the fact sheet states the claim, or states facts from which it follows by plain arithmetic or by direct restatement. Every unit, subject and qualifier in the claim must match. Numbers:
  - a list price, plan fee, included allowance or limit must match exactly;
  - a figure the claim marks as approximate ("about", "~", "roughly") and a figure derived by arithmetic pass when they land within 10% of the value you compute from the fact sheet. Show the percentage;
  - when the fact sheet gives several values for the same subject (for example per instance family), a claim inside that span matches.
- **contradicted**: the fact sheet states something the claim cannot be true alongside. This includes:
  - a different number, unit, price tier, plan, date, or limit than the one the fact sheet gives for the same subject;
  - a figure attributed to the wrong party, or two figures from different sources merged into one;
  - a default, a minimum, or a conditional rule presented as an absolute guarantee ("always", "ensures", "strict limit"), when the fact sheet says it is conditional or adjustable;
  - a rule or price that the fact sheet marks as changed, postponed, or retired by {{as_of}}, stated as if it still applied.
- **unverifiable**: the fact sheet neither states the claim nor contradicts it. The claim may be true. Missing coverage is not a contradiction. A fact about a neighbouring scope (another plan, repository visibility, runner size, vendor or period) does not contradict a claim about a scope the fact sheet is silent on.

Work in this order.

1. Restate the claim as its subject, its quantity or rule, and its qualifiers.
2. Search the fact sheet for the same subject. Quote the lines you rely on, with their section.
3. Compare quantity, unit, qualifier and date, one at a time. For a derived number, redo the arithmetic from the fact sheet's inputs and show it.
4. If you found nothing on the subject, the verdict is unverifiable. If you found the subject but the quantity or qualifier differs, the verdict is contradicted. Say which element differs.

Write your reasoning first. Then end with one JSON line and nothing after it:

{"verdict": "supported" | "contradicted" | "unverifiable", "pass": true | false, "evidence": "<the fact-sheet quote or section you relied on, or null>", "reason": "<one sentence>"}

Set `pass` to true only for "supported".
