# Board: GitHub Issues

For projects whose `ticketSystem` is `github-issues`. `<owner>/<repo>` comes from `github` in `.claude/agentic-pipeline.json` (`owner`, `repo`); write it literally into every command as `--repo <owner>/<repo>`, like `<nr>` (no shell variables, never rely on `gh` guessing the repository from a remote).

The ticket is the Issue `#<nr>`. The pipeline reads and writes only its title, body, comments, labels and assignees, and reads its state (open or closed). No other field, no project board, no milestone.

## Phases

The phase is a label; an open Issue carries exactly one phase label.

| Phase | Label | Who sets it |
|---|---|---|
| `idea` | `pipeline:idea` | `new`, or the orchestrator after a gate-1 return |
| `refined` | `pipeline:refined` | planner |
| `plan` | `pipeline:plan` | planner |
| `ready` | `pipeline:ready` | orchestrator |
| `implementing` | `pipeline:implementing` + `gate1:approved` | **human** adds `gate1:approved` (gate 1); the orchestrator then replaces `pipeline:ready` with `pipeline:implementing` |
| `gate2` | `pipeline:gate2` + `gate1:approved` | reviewer |
| final state | Issue closed | **human** (closing it, or merging a pull request that says `Closes #<nr>`) |

- An open Issue without a phase label is not a pipeline ticket: the orchestrator stops and tells the human. The same with more than one phase label, or with `pipeline:implementing` or `pipeline:gate2` but without `gate1:approved`.
- Only the human adds or removes `gate1:approved` and closes or reopens the Issue. No agent does.

## Labels

| Label | Colour | Description |
|---|---|---|
| `pipeline:idea` | `d4c5f9` | Pipeline phase: idea |
| `pipeline:refined` | `c5def5` | Pipeline phase: refined |
| `pipeline:plan` | `bfdadc` | Pipeline phase: plan |
| `pipeline:ready` | `fbca04` | Pipeline phase: waiting for gate 1 |
| `pipeline:implementing` | `1d76db` | Pipeline phase: implementing |
| `pipeline:gate2` | `0e8a16` | Pipeline phase: waiting for gate 2 |
| `gate1:approved` | `0e8a16` | Set by a human: gate 1 approved |
| `risk:low` | `c2e0c6` | Pipeline risk: low |
| `risk:medium` | `fef2c0` | Pipeline risk: medium |
| `risk:high` | `e99695` | Pipeline risk: high |

Before the first label write of a run, list the labels; create each missing one from the table – only these, never with `--force`, never another label:

```sh
gh label list --repo <owner>/<repo> --limit 200 --json name --jq '.[].name'
gh label create "pipeline:idea" --repo <owner>/<repo> --color d4c5f9 --description "Pipeline phase: idea"
```

Set a phase or the risk by removing the former label of the same kind and adding the new one in one call:

```sh
gh issue edit <nr> --repo <owner>/<repo> --remove-label "pipeline:plan" --add-label "pipeline:ready"
gh issue edit <nr> --repo <owner>/<repo> --remove-label "risk:low" --add-label "risk:medium"
```

Other labels of the Issue stay untouched.

## Returns

A return is a comment of the human (Read, "Comments") written after the gate package (the latest `Pipeline:` comment of the orchestrator or reviewer).

- Gate-1 return: the Issue has `pipeline:ready` and no `gate1:approved` – the orchestrator sets `pipeline:idea`. With `gate1:approved` it is an approval; the comment goes as an answer to the implementer (`SKILL.md`, "Answers and ✎ after gate 1").
- Gate-2 return: the Issue has `pipeline:gate2` – the orchestrator sets `pipeline:implementing`.

## Read

```sh
gh issue view <nr> --repo <owner>/<repo> --json number,title,state,labels,assignees --jq '{number, title, state, labels: [.labels[].name], assignees: [.assignees[].login]}'
gh issue view <nr> --repo <owner>/<repo> --json body --jq .body

# Comments
gh issue view <nr> --repo <owner>/<repo> --json comments --jq '[.comments[] | {date: .createdAt, body: .body}]'
```

Agents and the human may share one `gh` login: every comment an agent writes starts with `Pipeline:`; any other comment is the human's – find the latest by `date`.

## Write

The ticket content lives in the Issue body in Markdown under the headings of `templates/ticket.md`. An update replaces the whole body: read it right before writing, change only your sections, write it back.

```sh
gh issue edit <nr> --repo <owner>/<repo> --body-file <file with the whole body>
gh issue comment <nr> --repo <owner>/<repo> --body-file <file starting with Pipeline:>
```

Bodies and comments always go through a file outside the repository (e.g. the system temp folder), never inline. A title goes inline in double quotes only without backticks, `$`, `"` or `\`; otherwise drop those characters. Commit messages with `#<nr>` link the commit to the Issue; never write `Closes`, `Fixes` or `Resolves` in a commit message.

## New ticket

```sh
gh issue create --repo <owner>/<repo> --title "<title>" --body-file <file> --label "pipeline:idea" --assignee "@me"
```

The Issue is assigned to the `gh` login (`@me`); no e-mail address is needed or written anywhere. If the assignment fails, create the Issue without `--assignee` and tell the human. The number is the last part of the URL `gh` prints.

## Status

```sh
gh issue list --repo <owner>/<repo> --state open --limit 200 --json number,title,labels --jq '[.[] | {number, title, labels: [.labels[].name]} | select(any(.labels[]; startswith("pipeline:")))]'
```

Similar tickets (planner): one search per key word of the title (at most three, each matching `[A-Za-z0-9._-]+`), open and closed, also Issues outside the pipeline:

```sh
gh issue list --repo <owner>/<repo> --state all --limit 20 --search "<word> in:title" --json number,title,state
```

## Gate 1

The human approves by adding the label `gate1:approved` to the Issue; a sentence in the chat does not.

## Pull request

Only in change mode `pull-request`, only by the reviewer. `<base branch>` comes from `baseBranch`.

```sh
# Does one exist for the ticket branch? Empty list = no
gh pr list --repo <owner>/<repo> --head <ticket-branch> --state open --json number,url

git push -u origin <ticket-branch>
gh pr create --repo <owner>/<repo> --base <base branch> --head <ticket-branch> --title "#<nr> <title>" --body-file <file with the evidence>

# After a gate-2 return
gh pr edit <pull request number> --repo <owner>/<repo> --body-file <file with the evidence>
```

The description ends with the line `Closes #<nr>`, so the human's merge closes the Issue. Open it ready for review, not as a draft. Never run `gh pr merge`, `gh pr review --approve`, `gh pr ready --undo`, or any command with `--admin` or `--auto`.
