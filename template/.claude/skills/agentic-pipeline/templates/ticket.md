# Template: ticket layout

One ticket carries the whole flow. The headings are fixed and stay English in every ticket language; the content uses `pipeline.ticketLanguage`.

- Ticket files (`templates/board-files.md`): the file `tickets/<nr>-<short-name>.md` in Markdown, exactly as below, phase and risk as the lines under the title.
- GitHub Issues (`templates/board-github.md`): the Issue body in Markdown, from `## Summary` on; title, phase and risk are the Issue title and its labels, not lines.

```markdown
# <nr> <title>

Phase: idea
Risk: risk:low

## Summary
<what is different at the end, 2–3 sentences>

## Idea / Why
<background, benefit, for whom, 2–3 sentences>

## Out of scope
<what does not belong, what is left out and when it would be needed>

## Acceptance criteria
- C1 WHEN … THEN … – Evidence: <test red → green / log excerpt / screenshot>

## Plan
<what exists; parts T1, T2 … each naming its criteria; notes for the security reviewer with full checks>

## Resolved / Open questions
| Question | Answer | Source |
|---|---|---|

Open questions: <each with a recommendation>

## Agent decisions
| No. | Phase | Question | Decision | Reason | Role |
|---|---|---|---|---|---|

## Evidence
<evidence (change mode own-branch) or the link to the pull request>

## Change log
- <DD.MM.> · <role> · <what> · <why> · <n> min, <new/continued>
```

## Rules

- A human takes in the top part in one minute: title, `Summary`, `Idea / Why` and a one-line summary per criterion together at most 200 words, in plain language.
- The phase line holds exactly one phase of the board file; the risk line exactly one of `risk:low`, `risk:medium`, `risk:high` (empty until the planner proposes one).
- No credentials, personal data or record values (process file, "Data and systems"); no e-mail address in a ticket file.
- `Change log`: the orchestrator adds the last part, the duration of the run and whether it started a new agent or continued one; it is left out for steps without a role.
- `Agent decisions`: one row per decision, numbered from 1; `Phase` is the ticket's phase when the row is written.
