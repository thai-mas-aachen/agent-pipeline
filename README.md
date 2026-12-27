# agent-pipeline

An agentic pipeline for Claude Code on GitHub. One ticket – a GitHub Issue or a ticket file in the repository – carries the whole flow through six roles (planner, critic, implementer, reviewer, tester, security reviewer) and two human gates. Changes arrive as a pull request that closes the Issue, or on an own branch the human merges. The agents run locally in Claude Code, under the developer's own `gh` login.

It is the GitHub counterpart of the Azure DevOps template `AgenticPipeline`: same roles, gates and rules; GitHub Issues, labels and `gh` instead of Azure Boards, tags and `az`.

## Prerequisites

- Node.js 18 or later (no npm packages needed)
- git
- For GitHub Issues or pull-request mode: the [GitHub CLI](https://cli.github.com/) `gh`, signed in with your own account (`gh auth status`) that may write to the repository. The installer itself never runs `gh`: it only looks for it on `PATH` and says how to install it or check the sign-in.
- A `github.com` `origin` for GitHub Issues or pull-request mode

## Installation

In the project you want to equip:

```sh
cd ~/src/my-project
npx github:thai-mas-aachen/agent-pipeline          # menu: set up, update or show state
npx github:thai-mas-aachen/agent-pipeline setup    # or name the action directly
```

The installer works on the git repository of the current folder (also from a subfolder). On a terminal it shows full-screen menus: ↑/↓ moves, Enter chooses, q (or Esc) quits without changing anything. Without a terminal the menus are numbered lists read from stdin; an empty answer cancels. Nothing is committed: review with `git status` / `git diff` and commit yourself.

To use a fixed version instead of the current `main`, name a release tag:

```sh
npx github:thai-mas-aachen/agent-pipeline#v0.1.0 setup
```

## Actions

- **setup** – sets up a project. Asks for the ticket system (GitHub Issues, or ticket files in `tickets/`), the change mode (pull request, or own branch without push), the profile (see below) and the base branch (from the `origin/*` branches, `origin/HEAD` first). Owner and repository are taken from the GitHub URL of `origin`. It writes:
  - `.claude/skills/agentic-pipeline/` – orchestrator skill, process rules, six role files, templates
  - `.claude/agents/pipeline-critic.md`, `pipeline-security-reviewer.md` – read-only agent types
  - `.claude/agentic-pipeline.json` – manifest: template version, a hash per vendored file, your answers
  - a marked block in `CLAUDE.md` (created if missing); the rest of `CLAUDE.md` stays unchanged

  Afterwards it prints the next steps for the chosen answers: commit the files and bring them onto the base branch on `origin` (ticket worktrees start from there), install or sign in to `gh` where needed, the `/agentic-pipeline` commands, and how gate 1 and gate 2 work.

  On a project already set up, **setup** changes the answers: every menu shows the current answer first, marked `[current]`, so Enter keeps it. Otherwise it works like `update` and then lists the changed answers. Changing the ticket system or the change mode prints a warning: open tickets in the old ticket system are not moved, and tickets already at gate 2 keep their handover.
- **update** – brings a set-up project to the installer's version (see below).
- **status** – shows "not set up", or installed and current version plus the vendored paths changed locally. Changes nothing.

The installer refuses – naming the cause and the paths – and leaves the project untouched when: the folder is not in a git repository or is in a linked worktree; there is no `origin` (setup, update); it is not set up (update); the installed version is newer than the installer (setup, update); a path it would write or delete has uncommitted changes, is ignored by git, is a folder holding ignored files, or is (or lies under) a symbolic link; GitHub Issues or pull request is chosen with an `origin` that is not on `github.com`; there are no `origin/*` branches; the base branch contains `@` or characters outside `[A-Za-z0-9._/-]`; the manifest is unreadable, has unknown keys, lacks the GitHub names it needs, contains `@` or an unsafe value, or names a path that is not the pipeline's own; `CLAUDE.md` has a begin marker without an end marker.

## Using the pipeline

In Claude Code, inside a set-up project:

- `/agentic-pipeline new <one sentence>` – creates a ticket: an Issue with the label `pipeline:idea`, assigned to you; or a ticket branch `<initials>/<nr>-<short-name>` holding `tickets/<nr>-<short-name>.md`
- `/agentic-pipeline status` – lists the open tickets with phase and next step, read only
- `/agentic-pipeline <nr>` – runs the ticket up to the next gate

With GitHub Issues or pull-request mode every command first checks, read only, that `gh` is installed, signed in and may write to the repository (`gh repo view <owner>/<repo> --json viewerPermission`). If not, it stops and says what to do; signing in (`! gh auth login` in Claude Code) is always left to you.

Each role starts as a fresh agent, so the checking roles judge independently. Up to the next gate the orchestrator keeps it for its later runs (for example the reviewer's re-check after the fix round) instead of starting over; roles never talk to each other directly. The ticket's `Change log` records how long each run took and whether its agent was new or continued.

### Phases on GitHub Issues

| Phase | Labels | Set by |
|---|---|---|
| idea → refined → plan | `pipeline:idea`, `pipeline:refined`, `pipeline:plan` | `new`, planner |
| ready (waiting for gate 1) | `pipeline:ready` | orchestrator |
| implementing | `pipeline:implementing` + `gate1:approved` | **you** add `gate1:approved` |
| gate2 (waiting for gate 2) | `pipeline:gate2` + `gate1:approved` | reviewer |
| done | Issue closed | **you** – merging the pull request (`Closes #<nr>`) closes it |

The risk is a label too: `risk:low`, `risk:medium` or `risk:high`. Together with the project's profile it decides which roles run. The orchestrator creates missing pipeline labels itself.

- **Gate 1:** add the label `gate1:approved` to the Issue – or return it with a comment.
- **Gate 2:** merge the pull request from its evidence – or return it with a comment, or close it.

With ticket files, gate 1 is changing `Phase: ready` to `Phase: implementing` in the ticket file and committing it; gate 2 is merging the ticket branch (and setting `Phase: done`).

## Settings

Personal settings live in your git configuration, never in the repository; global values apply to every project, also to those with the Azure DevOps variant:

| Key | Meaning | Default |
|---|---|---|
| `pipeline.chatLanguage` | language of the chat | the language you write in |
| `pipeline.ticketLanguage` | language of tickets, comments, evidence, pull requests | English |
| `pipeline.model.<role>` | model per role (`preparer` = planner, `critic`, `security-reviewer`, `tester`, `implementer`, `reviewer`) | `opus` or `sonnet` (see `process.md`); with the profile `quick` `sonnet` |
| `pipeline.effort.<role>` | reasoning effort per role (`low` … `max`) | tool default |

```sh
git config --global pipeline.chatLanguage Deutsch
git config --local pipeline.ticketLanguage English
```

Project settings (ticket system, change mode, profile, base branch, GitHub owner and repository) are the answers stored in `.claude/agentic-pipeline.json` at setup.

### Profile

The profile sets how thoroughly the pipeline checks, for the whole project; the risk still comes from each ticket.

| | `quick` | `standard` | `thorough` |
|---|---|---|---|
| Meant for | hobby, learning and prototype projects | regular projects | customer and production systems, sensitive data |
| Separate tester and security reviewer | `risk:high` | `risk:medium`, `risk:high` | every risk |
| You read the code at gate 2 | `risk:high` | `risk:high` | `risk:medium`, `risk:high` |
| Second critic run after a blocking defect | no | yes | yes |
| Questions at gate 1 | at most 1 | at most 3 | at most 3 |
| Checks cover | cases that can occur in real use | every relevant case | every relevant case |
| Default model of every role | `sonnet` | see `process.md` | see `process.md` |

Security gaps reachable in real use and data loss are checked in every profile. To change the profile later, run `setup` again and choose another one; commit the result. A project set up before the profile existed counts as `standard`, and `update` writes it into the manifest.

## Update behaviour

`update` overwrites every vendored file with the current template, deletes files dropped from the template, replaces the `CLAUDE.md` block and writes the new version and hashes into the manifest; your answers stay (a missing profile is added as `standard`). Local edits are not merged: the output lists every locally edited path that was overwritten or deleted, and every new template path that already existed. Because the installer refuses while any path it writes has uncommitted changes, every overwritten edit is visible in `git diff` and remains in the history. Keep project-specific rules outside the vendored files, e.g. in `CLAUDE.md` outside the marked block.

Raise `version` in `package.json` with every template change: it is the version written into the manifests.

## Development

```sh
npm test
```

The tests run the installer on temporary git repositories and answer its numbered menus through `tests/drive.mjs`; `tests/template.test.mjs` checks the template's rules (labels, `gh` commands, read-only agents, packed files). The template lives in `template/`, mirroring the project layout; every file in it is vendored.
