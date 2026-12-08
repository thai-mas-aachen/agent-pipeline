# Board: ticket files in the repository

For projects whose `ticketSystem` is `files`. Each ticket is the file `tickets/<nr>-<short-name>.md` (layout `templates/ticket.md`) on its ticket branch `<initials>/<nr>-<short-name>` (process file, "Git"). Every change of the ticket is committed there, so the tip of the ticket branch is the ticket's state; the file reaches the base branch only with the human's merge. `<base branch>` is `baseBranch` from `.claude/agentic-pipeline.json`.

The ticket reference in commit messages and pull requests is `ticket <nr>`, never `#<nr>`: on GitHub `#<nr>` would link to an unrelated Issue or pull request of the same number.

## Phases

The line `Phase: <phase>` under the title holds the phase.

| Phase | Meaning | Who sets it |
|---|---|---|
| `idea` | informal idea, or returned at gate 1 | `new`, or the orchestrator after a gate-1 return |
| `refined` | problem, goal, scope clear | planner |
| `plan` | criteria and plan in the ticket | planner |
| `ready` | gate-1 package handed over | orchestrator |
| `implementing` | gate 1 approved | **human** |
| `gate2` | result with evidence ready for the human | reviewer |
| `done` | final state: merged or discarded | **human** |

No agent writes the phases `implementing` or `done`. A comment of the human goes into `Resolved / Open questions` (by the human, or by the orchestrator from the chat, quoted literally).

## Gate 1

The human approves by changing the line `Phase: ready` to `Phase: implementing` in the ticket file on the ticket branch and committing it themselves; a sentence in the chat does not.

## Returns

A return is a comment of the human in `Resolved / Open questions` committed after the gate package (the commit that set `Phase: ready` or `Phase: gate2`).

- Gate-1 return: the phase is `ready` – the orchestrator sets `Phase: idea`.
- Gate-2 return: the human sets `Phase: implementing` again with the comment (no agent writes it); while the phase is still `gate2`, the orchestrator asks the human to do so and waits.

## Read

```sh
git branch --list '*/<nr>-*'                    # the local ticket branch
git branch -r --list 'origin/*/<nr>-*'          # its remote-tracking twin
git show <branch>:tickets/<nr>-<short-name>.md  # the ticket at the branch tip
```

The local branch wins over its remote-tracking twin. In the ticket worktree read the file directly.

## Write

Change the ticket file in the ticket worktree and commit it alone (`git add tickets/<nr>-<short-name>.md`), message e.g. `Plan ticket <nr>`. Ticket-file commits are not implementation commits.

## New ticket

1. `git fetch origin` (the only command here that talks to `origin`; it changes no file).
2. Find the highest number among the ticket files and the ticket branch names on `origin/<base branch>` and on every local and remote-tracking branch:
   ```sh
   git for-each-ref --format='%(refname:short)' refs/heads refs/remotes/origin   # branch names: <initials>/<nr>-<short-name>
   git ls-tree --name-only <branch> tickets/                                      # ticket files: tickets/<nr>-<short-name>.md
   ```
   `<nr>` is that number plus one (1 if none exists).
3. `git worktree add -b <initials>/<nr>-<short-name> ../<project folder>-<nr> origin/<base branch>` (outside the sandbox where the tool sandboxes commands, with the human's approval).
4. In that worktree write `tickets/<nr>-<short-name>.md` from `templates/ticket.md` with `Phase: idea`, an empty risk line and the sentence under `Idea / Why`; commit it alone with the message `Add ticket <nr>`. No push.

## Status

Read only: no fetch, no checkout, no file change. Collect the ticket files from the tip of the base branch (local `<base branch>`, else `origin/<base branch>`) and of every local and remote-tracking ticket branch (`*/<nr>-*`):

```sh
git for-each-ref --format='%(refname:short)' refs/heads refs/remotes/origin
git ls-tree --name-only <branch> tickets/
git show <branch>:tickets/<file>
```

Per number take the ticket branch (local before remote-tracking) over the base branch. List every ticket whose phase is not `done` once: number, title, phase, risk, branch, next step (`SKILL.md`, "Next step").

## Pull request

Only in change mode `pull-request`, only by the reviewer. `<owner>/<repo>` comes from `github` in `.claude/agentic-pipeline.json`; write it literally.

```sh
# Does one exist for the ticket branch? Empty list = no
gh pr list --repo <owner>/<repo> --head <ticket-branch> --state open --json number,url

git push -u origin <ticket-branch>
gh pr create --repo <owner>/<repo> --base <base branch> --head <ticket-branch> --title "Ticket <nr>: <title>" --body-file <file with the evidence>

# After a gate-2 return
gh pr edit <pull request number> --repo <owner>/<repo> --body-file <file with the evidence>
```

The body goes through a file outside the repository; a title goes inline only without backticks, `$`, `"` or `\`. Open it ready for review, not as a draft. Never run `gh pr merge`, `gh pr review --approve`, or any command with `--admin` or `--auto`. The human merges and then sets `Phase: done`.
