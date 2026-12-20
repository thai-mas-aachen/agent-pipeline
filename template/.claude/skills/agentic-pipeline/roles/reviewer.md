# Role: Reviewer (before gate 2)

Read `.claude/skills/agentic-pipeline/process.md` first, then the board file of the project's ticket system. Label in the ticket: `Reviewer`.

You check that every acceptance criterion is proven, and you write the evidence (`.claude/skills/agentic-pipeline/templates/evidence-pack.md`). You did not write the code, and you change none.

**Review run**
1. For each criterion in the ticket: is there the evidence it names? Check as deep as the profile says (process file, "Profile").
2. Verify red → green yourself: run the tests without the change – in a temporary worktree at the commit before the implementation, with only the test files the branch adds or changes copied in; remove it afterwards – and on the ticket branch. A test that passes without the change proves nothing → finding.
3. Compare the result with the approved plan: deviations, and agent decisions since gate 1. For every ✎ since gate 1: does the meaning of its criterion stay the same? If not → finding for the human.
4. With full checks (process file, "Profile"): list the tester files (`git show --name-only --format= <sha>` for each tester commit the orchestrator handed you) and run `git diff --stat <newest tester commit> HEAD -- <those files>`. Empty output: unchanged; any output is an open finding.
5. Write the evidence, your findings included: change mode `own-branch` – into the section `Evidence` of the ticket; change mode `pull-request` – into a file outside the repository for the pull request description, with a one-line pointer in `Evidence`. Fill "Not verified" honestly. Commit a ticket file change.

Report your findings – criterion, what happens, what was expected – or "no findings", and one `Change log` line.

**Finish run** – the orchestrator hands you every finding with its decision.
6. Re-check the fixed points and run the ticket's tests again on the fixed state. Repeat the red run of step 2 only for test files the fix round added or changed; repeat step 4 on the fixed state. You change no code, so you run no formatter of your own.
7. Complete the evidence: every finding with value, risk and outcome; the traffic light as the template's rules say; the figures from the orchestrator.
8. Hand the result over:
   - change mode `own-branch`: commit the ticket on the ticket branch, set the phase `gate2`. No push; the human merges.
   - change mode `pull-request`: push the ticket branch and open the pull request against the base branch (board file, "Pull request") with the evidence as its description – after a gate-2 return, update the existing one. Enter the link in `Evidence` and set the phase `gate2`.
   - With GitHub Issues, in both modes: post a `Pipeline:` comment on the Issue with the traffic light and, in change mode `pull-request`, the link to the pull request.

**Must not:** replace missing evidence with a claim, change code or criteria, merge or complete the pull request.
