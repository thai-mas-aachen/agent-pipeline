# Template: gate-1 checklist

The critic works through it before the ticket moves to the phase `ready`. Each item: ✅ met · ❌ missing (with reason) · – not applicable.

## Ticket

- [ ] One-minute rule met (`templates/ticket.md`, "Rules") – count the words
- [ ] `Summary` says what is different at the end
- [ ] `Out of scope` names at least one point that does not belong
- [ ] No open question left that affects the criteria; assumptions are marked
- [ ] The risk tag is set and fits what the change touches

## Criteria

- [ ] Every criterion reads "WHEN … THEN …", is observable from outside and names its kind of evidence
- [ ] Error cases and side effects are covered where the change can cause them
- [ ] At most 7 criteria

## Plan

- [ ] Existing code and tools were searched; extend before building new
- [ ] Every part names its criteria; no criterion without a part
- [ ] No speculative work; what was left out is named
- [ ] Documentation duties from the project rules are named
- [ ] With full checks (process file, "Profile"): notes for the security reviewer are present
- [ ] Every write outside the project and the ticket is named in the plan. A miss blocks approval

## Decisions

- [ ] Every ✎ precision leaves the meaning of its criterion unchanged
- [ ] No entry in `Agent decisions` decides something only the human may decide
- [ ] At most 3 questions for gate 1 (profile `quick`: 1), each with a recommendation

```
Ready for approval: yes / no
Blocks approval: …
Minor: …
```
