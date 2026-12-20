# Template: evidence (gate 2)

The reviewer writes it – change mode `own-branch`: into the section `Evidence` of the ticket; change mode `pull-request`: as the pull request description. `<ticket reference>` is `#<nr>` with GitHub Issues and `ticket <nr>` with ticket files. Goal: the human decides on the merge without reading code (except with a human code review, process file, "Profile"). Written in `pipeline.ticketLanguage`; copy the skeleton as it is, its headings translated when that is not English.

```markdown
# <light> <title> · <ticket reference> · Risk: <low/medium/high>

🟢 Ready to merge · 🟡 Ready with notes · 🔴 Not ready

Yellow because: <trigger> (<reference>); …   <only with 🟡>

## What was built
<2–3 sentences>

## Acceptance criteria
| # | Criterion (short) | Evidence | Status |
|---|---|---|---|
| C1 | … | Test `<name>` (red → green) | ✅ |

Tester's tests unchanged (full checks only): <yes / no, with the output of `git diff --stat <newest tester commit> HEAD -- <tester files>`>

## Findings
| Finding | From | Value | Risk | Outcome (fixed / left out with reason / put to the human (gate 2) / open) |
|---|---|---|---|---|

## Agent decisions (since gate 1), ✎ precisions and deviations from the plan
| No. | Question | Decision | Reason | Role |
|---|---|---|---|---|

## Not verified
- <honest gap> – <why not>

## Flow
Fix round: <yes/no> · Questions to the human: <n> · Agent decisions <n>, of them reverted <n>
Branch: <ticket-branch>
```

## Rules

- "Value" of a finding: what fixing it brings (high / medium / low); "Risk": what happens if it stays.
- One line per criterion. A criterion without evidence, or an open finding, makes it 🔴; the result is handed over all the same and the human decides.
- Otherwise 🟡 if at least one trigger applies: (a) a finding not fixed whose "Value" is medium or high; (b) a point only the human decides (process file, "Questions and decisions", item 2), or a point explicitly put to the human for gate 2; (c) a gap at an acceptance criterion – its evidence is only partial, only a substitute, or from before the fix round and not repeated after it (the red run of a test file the fix round left unchanged, against the unchanged commit before the implementation, counts as repeated); (d) a deviation from the approved plan. "Yellow because" names every trigger and where it stands.
- Otherwise 🟢. Findings left out with a reason whose "Value" is low, and routine gaps under "Not verified", do not change the light.
- A test counts only if the reviewer saw it fail without the change and pass with it.
- "Not verified" is mandatory, even when empty ("no known gaps").
- With full checks (process file, "Profile"), any changed tester file is an open finding.
- With a human code review (process file, "Profile") add the line "Code review by a human required" after the "Yellow because" line.
- No credentials, personal data or record values; screenshots, if any, show no credential and are not committed.
- With GitHub Issues the pull request description ends with the line `Closes #<nr>` (board file, "Pull request").
- A pull request description holds at most 65,536 characters; a longer evidence goes in as its short version: title line, "Yellow because", "What was built", the criteria table, every open finding and every finding that is trigger (a) or (b), "Not verified".
