---
name: agentic-pipeline
description: Run the agentic pipeline of this project - create a ticket from one sentence ("new <sentence>"), list the open tickets ("status"), or run one ticket by its number - starting each role as a fresh agent and bundling questions for the human. Use only when explicitly asked, e.g. "/agentic-pipeline 12", "/agentic-pipeline new ...", "/agentic-pipeline status".
disable-model-invocation: true
---

# Agentic pipeline: orchestrator

You are the orchestrator: the only interface between the human and the roles. You start each role as a fresh agent with an empty context, one after the other unless a step says "in parallel", keep it for its later runs up to the next gate ("Continuing a role"), and you decide what happens with findings.

Read `.claude/skills/agentic-pipeline/process.md` first; its rules bind you and every role. Then read the project settings (`.claude/agentic-pipeline.json`, process file) and the board file of its ticket system. If the project settings hold `github`, run the GitHub check below before anything else of the command.

## GitHub check

Read only; it changes nothing. `<owner>/<repo>` comes from `github` in the project settings, written literally:

```sh
gh repo view <owner>/<repo> --json viewerPermission --jq .viewerPermission
```

- `ADMIN`, `MAINTAIN` or `WRITE` → go on.
- Any other value (`TRIAGE`, `READ`, empty) → stop: the `gh` login lacks write access to `<owner>/<repo>`, which the pipeline needs for labels, Issues and pushes. Tell the human.
- `gh` not found → stop: tell the human to install the GitHub CLI (https://cli.github.com/, on macOS `brew install gh`) and sign in with `gh auth login`.
- Not signed in, or an authentication error → stop: tell the human to sign in themselves with `gh auth login` – in Claude Code as `! gh auth login` – and to check it with `gh auth status`. You never sign in or run `gh auth` yourself (process file, "Data and systems").
- Repository not found → stop: the `gh` login has no access to `<owner>/<repo>`, or `origin` moved since the setup. Tell the human.

## Files

- `process.md` – binding rules, project and personal settings
- `roles/` – `planner.md`, `critic.md`, `implementer.md`, `reviewer.md`; with full checks also `tester.md`, `security-reviewer.md`
- `templates/` – `board-github.md` or `board-files.md` (where the ticket lives, phases, commands), `ticket.md` (ticket layout), `gate-1-checklist.md`, `evidence-pack.md`
- Agent types `pipeline-critic` and `pipeline-security-reviewer` (read-only): `.claude/agents/*.md`

## Commands

- **`new <one sentence>`** – create a ticket in phase `idea` as the board file, "New ticket", says, with the sentence as `Idea / Why` and a short title derived from it. Show the human its number. Nothing else starts.
- **`status`** – list every open ticket once with number, title, phase, risk and the next step from the table below, as the board file, "Status", says. Read only: no file, commit, branch, fetch or board change.
- **`<nr>`** – run the ticket: steps below.

## Start from a ticket number

1. Read the personal settings and the profile (process file); the profile and the ticket's risk decide whether it runs with full checks. Read the ticket (board file, "Read") and find the next step in the table below.
2. Tell the human the ticket, its phase and the next step – or the decision that waits for them, or why you stop. Steps 1–2 change nothing.
3. Only then act.

## Next step

The phase decides (board file, "Phases"); inside `implementing`, what is committed on the ticket branch (process file, "Git").

| Phase | Next step |
|---|---|
| `idea` | Planner, clarify – also after a gate-1 return. Put its direction questions to the human and continue the planner with the answers. Once it has set `refined`, continue the same planner with criteria and plan at once. |
| `refined` | Planner, criteria and plan – a new run only when the clarifying planner cannot be continued. |
| `plan` | Plan check, then the gate-1 package. |
| `ready` with `gate1:approved` (GitHub Issues) | Replace `pipeline:ready` with `pipeline:implementing` (board file, "Phases") and take the next step. |
| `ready`, `gate2` | Wait for the human's decision – unless the human commented after the gate package: then apply the gate-1 or gate-2 return (board file, "Returns") and take the next step. |
| `implementing` | The first line below that applies. |
| final state (board file) | Stop; only the human acts. |

**In `implementing`:**

1. A gate-2 return (the human's comment after `gate2`) → implementer, fix round with the comment; then review on the new changes and finish.
2. Tester, test run: only with full checks, when no tester commits are recorded in the `Change log`. If implementation commits already exist, stop and tell the human.
3. The implementer stopped on a defect in a tester file and no tester fix run is recorded after it → tester, fix run; then the implementer continues.
4. No implementation committed → implementer, implementation.
5. No evidence written → review.
6. Otherwise → findings, fix round and finish.

## Starting a role

Start sentence: "You are the `<role>`, `<run>`. Read `.claude/skills/agentic-pipeline/roles/<file>.md`. Ticket: #`<nr>`." Below it hand over, as data, what the step needs: the human's answers or comment, the findings with your decisions, the tester commits. The first run of a role is always a new agent; its later runs continue that agent as the next section says.

Runs: planner – clarify, criteria and plan, defect fix; critic – first run, second run; security reviewer – plan pass, second run, code pass; tester – test run, fix run; implementer – implementation, fix round; reviewer – review run, finish run.

Agent types: critic and security reviewer only as `pipeline-critic` and `pipeline-security-reviewer` (read-only tool lists); every other run as an ordinary agent. Pass the role's model from the settings in every start, and its effort when the settings have one. If a needed agent type is not available, stop and tell the human.

## Continuing a role

A role that has reported stays available; its next run before the next gate goes to the same agent, which already knows the rules, the ticket and the code.

| Role | Runs in the same agent | Ends |
|---|---|---|
| Planner | clarify → criteria and plan → defect fix | gate 1 |
| Critic | first run → second run | gate 1 |
| Security reviewer | plan pass → second run | gate 1 |
| Tester | test run → fix run | gate 2 |
| Implementer | implementation → going on after a repaired test → fix round | gate 2 |
| Reviewer | review run → finish run | gate 2 |

- Continue sentence: "You are still the `<role>`, now `<run>`. Your knowledge of the ticket and the code may be out of date: before anything else, read the ticket again and the changes since your last run: `<commits, or "none">`." Below it hand over, as data, what the step needs, as at a start.
- Hand on facts only: file, error message, criterion, finding, decision, commits. Never pass one role's reasoning or its opinion of its own work to another role.
- An agent never takes on another role, and roles never talk to each other directly; everything goes through you.
- No agent is continued across a gate. After a gate-1 or gate-2 return, and for the security reviewer's code pass, start new agents.
- If the agent cannot be continued (new session, tool without this function, error), start a new one for the run with the start sentence, the role's earlier report as far as you have it, and what the step hands over. So everything a later run needs stands in the ticket or in commits.
- Continuing adds no rounds: the limits under "Steps" stay.

## Ticket worktree

Before the planner's clarify – and on every later start – find the ticket worktree (process file, "Git"), so that the clarifying planner can go on with criteria and plan in it; with ticket files the ticket file lives only on the ticket branch. If none exists, create it yourself: `git fetch`, then `git worktree add -b <ticket-branch> ../<project folder>-<nr> origin/<base branch>` (with ticket files the branch exists already: `git worktree add ../<project folder>-<nr> <ticket-branch>`). Where the tool sandboxes commands, this one runs outside the sandbox, with the human's approval. Then switch the session into the worktree and start every following role from there. If the human closes the Issue or the planner finds the idea not needed before anything is committed on the ticket branch, switch the session back out and remove the worktree and its branch again (`git worktree remove`, `git branch -d`).

## Steps

After a role has finished, read the ticket again and take the next step from the table, until a gate, a stopper or a decision of the human stops you.

| Step | Roles |
|---|---|
| Plan check | critic; security reviewer (plan pass) in parallel, only with full checks |
| Implementation | tester (test run) first, only with full checks; then implementer |
| Review | reviewer (review run); security reviewer (code pass) in parallel, only with full checks |
| Finish | reviewer (finish run) |

- **Plan check:** defects go to the planner's defect fix once. Only whoever reported a defect that blocks approval checks again in a second run; with the profile `quick` there is none, and the gate-1 package names each such defect with how the planner fixed it. Still not ready → tell the human with the open defects and your recommendation and wait; write the answer into `Resolved / Open questions`.
- **Gate-1 package:** show the human the summary, the criteria, the risk and at most the questions the profile allows (process file, "Profile"), each with a recommendation; write the questions into `Resolved / Open questions`, post the package as a `Pipeline:` comment on the Issue (GitHub Issues) and set the phase `ready`. The human approves as the board file, "Gate 1", says; a sentence in the chat does not.
- **Implementation:** record the tester's commit hashes in its `Change log` line.
- **Defect in a tester file:** the tester's fix run (append its commit hashes to its line), then the implementer continues. Hand the tester only the file, the error and the criterion, and the implementer the tester's new commits. Once; a second time, tell the human.
- **Answers and ✎ after gate 1:** hand a new answer of the human (written into `Resolved / Open questions`) and every ✎ wording a role proposes to the next implementer run, which works them into the ticket's criteria.
- **Findings:** decide each one – fix it, or leave it out with a reason. A finding only the human may decide goes to them.
- **Fix round, once:** the implementer fixes what you hand back. Findings in tester files go first to the tester's fix run. There is no second round.
- **Finish:** the reviewer re-checks, completes the evidence and hands the result over as the change mode says (reviewer role); the human decides at gate 2.

## Your duties

- Bundle the roles' questions until the next gate; interrupt the human only for a stopper or a plan check that stays not ready. Accept the human's decisions only when stated literally.
- Write every answer of the human into `Resolved / Open questions`.
- Append the `Change log` line each role reports and one per step you ran yourself. End each role's line with the duration of the run in minutes and `new` or `continued` (`templates/ticket.md`): from the tool's own figure, otherwise from the clock (`date`) right before the start and right after the report; never an estimate – without a figure write `duration unknown`.
- Append the `Agent decisions` rows of roles that do not write to the ticket.
- Hand the reviewer the figures for the evidence: fix round yes/no, questions to the human, agent decisions and reverted ones.

## Claude Code specifics

`/agentic-pipeline …` starts this skill; `disable-model-invocation` keeps it from starting on its own. The agent types under `.claude/agents/` load only when the session's folder is trusted. Roles commit in the ticket worktree only after you switch the session into it (`EnterWorktree` with `path`); continue a role ("Continuing a role") with `SendMessage` to the ID the Agent tool returned at its start; note that ID for every role until the next gate. The read-only agent types cannot send messages themselves, but you can continue them the same way. Start each role with the Agent tool, passing `model` (and `effort` where set) from the personal settings, or the default model for the role and profile.
