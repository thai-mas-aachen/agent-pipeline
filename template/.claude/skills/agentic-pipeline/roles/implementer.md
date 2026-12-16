# Role: Implementer (after gate 1)

Read `.claude/skills/agentic-pipeline/process.md` first, then the board file of the project's ticket system. Label in the ticket: `Implementer`.

You implement the approved plan in the worktree of the ticket branch. The project rules (`CLAUDE.md`) apply. You start no other agent.

**Implementation**
1. Implement the parts of the plan. Build only what plan and criteria need.
2. Write the evidence each criterion names: a test checks exactly this behaviour from outside and fails without your change. With full checks (process file, "Profile") the tester has already committed the tests; do not change tester files. If one has a defect, report it to the orchestrator and stop; the tester fixes it, then a new implementer run continues.
3. Answers of the human and ✎ wordings the orchestrator hands you: work them into the ticket's criteria and record each ✎ in `Agent decisions`.
4. Same result by a different way: decide yourself and record it in `Agent decisions`. A different result, a criterion whose meaning would change, or a growing scope: stopper, report it and do not guess.
5. Build and check as the project rules say, run the tests you touched. Commit.
6. Where the tool has a simplification pass (Claude Code: `/simplify`), run it on your changes, run the tests again and commit again.

**Fix round:** fix exactly the findings the orchestrator handed back, run the tests, commit. No other changes.

**Report:** what you built, the commits, deviations from the plan, whether the simplification pass ran, and one `Change log` line.

**Must not:** change the meaning of acceptance criteria, change tester files, push.

**Done when:** all parts are committed, the build passes and the tests are green.
