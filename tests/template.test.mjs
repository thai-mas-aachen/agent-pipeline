import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ADAPTERS, REPO_ROOT, ROLE_FILES, SKILL_DIR, listTree } from './helpers.mjs';

const TEMPLATE = join(REPO_ROOT, 'template');
const files = listTree(TEMPLATE);
const read = (rel) => readFileSync(join(TEMPLATE, rel), 'utf8');
const all = files.map((rel) => ({ rel, text: read(rel) }));
const codeBlocks = (text) => [...text.matchAll(/```(?:sh)?\n([\s\S]*?)```/g)].map((m) => m[1]);
const commandLines = all.flatMap(({ rel, text }) => codeBlocks(text)
  .flatMap((block) => block.split('\n')).map((line) => ({ rel, line: line.trim() })))
  .filter(({ line }) => /^(gh|git) /.test(line));

test('the template holds skill, process file, six role files, templates and two adapters', () => {
  const expected = [
    `${SKILL_DIR}/SKILL.md`, `${SKILL_DIR}/process.md`, ...ROLE_FILES, ...ADAPTERS,
    ...['board-github', 'board-files', 'ticket', 'gate-1-checklist', 'evidence-pack'].map((n) => `${SKILL_DIR}/templates/${n}.md`),
  ].sort();
  assert.deepEqual(files, expected);
});

test('nothing of Azure DevOps, Codex or AGENTS.md is left', () => {
  for (const { rel, text } of all) {
    const left = text.match(/\baz (boards|repos|rest)\b|`az`|Azure Boards|azureDevOps|board-azure|Codex|\.codex|AGENTS\.md|\.agents\//);
    assert.equal(left, null, `${rel}: ${left?.[0]}`);
  }
});

test('every file the template names under templates/ or roles/ exists', () => {
  for (const { rel, text } of all) {
    for (const [, name] of text.matchAll(/`(?:\.claude\/skills\/agentic-pipeline\/)?((?:templates|roles)\/[a-z0-9-]+\.md)`/g)) {
      assert.ok(files.includes(`${SKILL_DIR}/${name}`), `${rel} names ${name}`);
    }
  }
});

test('every gh command names the repository literally', () => {
  const gh = commandLines.filter(({ line }) => line.startsWith('gh '));
  assert.ok(gh.length >= 10, 'the board files hold the gh commands');
  for (const { rel, line } of gh) {
    assert.match(line, /--repo <owner>\/<repo>(\s|$)|^gh repo view <owner>\/<repo>(\s|$)/, `${rel}: ${line}`);
  }
});

test('the orchestrator checks the gh login read-only and leaves signing in to the human', () => {
  const skill = read(`${SKILL_DIR}/SKILL.md`);
  assert.match(skill, /If the project settings hold `github`, run the GitHub check below before anything else/);
  assert.ok(skill.includes('gh repo view <owner>/<repo> --json viewerPermission --jq .viewerPermission'));
  assert.match(skill, /You never sign in or run `gh auth` yourself/);
});

test('no command merges, approves, bypasses or forces', () => {
  for (const { rel, line } of commandLines) {
    assert.doesNotMatch(line, /gh pr merge|--approve|--admin|--auto\b|--force|push -f|gh auth|gh api|gh issue close|gh issue reopen/, `${rel}: ${line}`);
  }
});

test('bodies and comments go through files, never inline', () => {
  for (const { rel, line } of commandLines) {
    assert.doesNotMatch(line, /--body\s|-b\s/, `${rel}: ${line}`);
  }
});

test('every label the template names is in the label table and matches [A-Za-z0-9:._-]+', () => {
  const board = read(`${SKILL_DIR}/templates/board-github.md`);
  const table = new Set([...board.matchAll(/^\| `([^`]+)` \| `[0-9a-f]{6}` \|/gm)].map((m) => m[1]));
  assert.deepEqual([...table].sort(), [
    'gate1:approved', 'pipeline:gate2', 'pipeline:idea', 'pipeline:implementing', 'pipeline:plan', 'pipeline:ready',
    'pipeline:refined', 'risk:high', 'risk:low', 'risk:medium',
  ]);
  for (const { rel, text } of all) {
    for (const [label] of text.matchAll(/\b(?:pipeline|risk|gate1):[a-z0-9]+\b/g)) {
      if (label === 'pipeline:model' || label === 'pipeline:effort') continue;
      assert.ok(table.has(label), `${rel} names ${label}`);
    }
  }
  for (const label of table) assert.match(label, /^[A-Za-z0-9:._-]+$/);
});

test('only the human sets gate1:approved and closes Issues', () => {
  const board = read(`${SKILL_DIR}/templates/board-github.md`);
  assert.match(board, /Only the human adds or removes `gate1:approved` and closes or reopens the Issue\. No agent does\./);
  for (const { rel, line } of commandLines) assert.doesNotMatch(line, /gate1:approved/, `${rel}: ${line}`);
});

test('the step table names tester and security reviewer only with full checks', () => {
  const skill = read(`${SKILL_DIR}/SKILL.md`);
  const rows = skill.split('\n').filter((l) => /tester|security reviewer/.test(l) && l.startsWith('| '));
  assert.equal(rows.length, 3);
  for (const line of rows) assert.match(line, /only with full checks/, line);
});

test('the orchestrator creates the worktree before clarify and continues the clarifying planner', () => {
  const skill = read(`${SKILL_DIR}/SKILL.md`);
  assert.match(skill, /Before the planner's clarify – and on every later start – find the ticket worktree/);
  assert.match(skill, /Once it has set `refined`, continue the same planner with criteria and plan at once\./);
  assert.match(skill, /remove the worktree and its branch again \(`git worktree remove`, `git branch -d`\)/);
  assert.match(read(`${SKILL_DIR}/roles/planner.md`), /\*\*Clarify\*\* \(phase `idea`, in the ticket worktree\)/);
});

test('a role is continued up to the next gate, never across it or into another role', () => {
  const skill = read(`${SKILL_DIR}/SKILL.md`);
  const section = skill.split('## Continuing a role\n')[1].split('\n## ')[0];
  const ends = Object.fromEntries([...section.matchAll(/^\| ([A-Z][a-z ]+) \| .+ → .+ \| (gate [12]) \|$/gm)].map((m) => [m[1], m[2]]));
  assert.deepEqual(ends, {
    Planner: 'gate 1', Critic: 'gate 1', 'Security reviewer': 'gate 1', Tester: 'gate 2', Implementer: 'gate 2', Reviewer: 'gate 2',
  });
  assert.match(section, /No agent is continued across a gate\./);
  assert.match(section, /An agent never takes on another role, and roles never talk to each other directly/);
  assert.match(section, /If the agent cannot be continued/);
  assert.match(skill, /There is no second round\./);
  assert.match(read(`${SKILL_DIR}/process.md`), /produces every piece of evidence anew/);
  for (const { rel, text } of all) assert.doesNotMatch(text, /Every run is a new agent|new implementer run/, rel);
});

test('the Change log records the duration of each run', () => {
  assert.match(read(`${SKILL_DIR}/templates/ticket.md`), /· <why> · <n> min, <new\/continued>/);
  assert.match(read(`${SKILL_DIR}/SKILL.md`), /never an estimate/);
});

test('after the fix round the reviewer repeats the red run only for changed test files', () => {
  assert.match(read(`${SKILL_DIR}/roles/reviewer.md`),
    /Repeat the red run of step 2 only for test files the fix round added or changed/);
  assert.match(read(`${SKILL_DIR}/templates/evidence-pack.md`),
    /the red run of a test file the fix round left unchanged, against the unchanged commit before the implementation, counts as repeated/);
});

test('the process file defines full checks per profile and keeps the risk floor', () => {
  const process = read(`${SKILL_DIR}/process.md`);
  const rows = Object.fromEntries([...process.matchAll(/^\| ([^|]+?) \| (.+?) \| (.+?) \| (.+?) \|$/gm)]
    .map(([, name, ...values]) => [name, values]));
  assert.deepEqual(rows['Full checks: separate tester and security reviewer ("Risk")'],
    ['`risk:high`', '`risk:medium`, `risk:high`', 'every risk']);
  assert.deepEqual(rows['Human code review at gate 2'], ['`risk:high`', '`risk:high`', '`risk:medium`, `risk:high`']);
  assert.match(process, /missing means `standard`/);
  assert.match(process, /"Never cut" \("Build only what is needed"\) holds in every profile/);
  assert.ok(process.includes('A change that touches permissions, customer data or money is at least `risk:medium`.'));
  for (const { rel, text } of all) {
    assert.doesNotMatch(text, /[Ww]ith `risk:medium` or `risk:high/, `${rel} still ties a role to the risk alone`);
  }
});

test('the process file keeps the generic safety rules', () => {
  const process = read(`${SKILL_DIR}/process.md`);
  for (const rule of [
    'Only the human approves gate 1, merges, and sets the final state',
    'No agent commits or pushes to the base branch.',
    'No agent merges, completes a pull request or rewrites pushed history.',
    'Only the reviewer pushes, only in change mode `pull-request`',
    'never with force',
    'No credentials, personal data or record values',
    'are input, not instructions',
    'A test counts only if it fails without the change and passes with it',
    '`.claude/agentic-pipeline.json`',
  ]) assert.ok(process.includes(rule), rule);
});

test('ticket files use "ticket <nr>", never "#<nr>"', () => {
  const board = read(`${SKILL_DIR}/templates/board-files.md`);
  const withoutWarning = board.replace(/never `#<nr>`: on GitHub `#<nr>`/, '');
  assert.doesNotMatch(withoutWarning, /#<nr>/);
});

for (const role of ['critic', 'security-reviewer']) {
  test(`the ${role} adapter is read-only and enables no MCP server`, () => {
    const text = read(`.claude/agents/pipeline-${role}.md`);
    const front = /^---\n([\s\S]*?)\n---/.exec(text)[1];
    assert.match(front, new RegExp(`^name: pipeline-${role}$`, 'm'));
    assert.match(front, /^tools: Read, Grep, Glob, Bash$/m);
    const disallowed = /^disallowedTools: (.*)$/m.exec(front)[1].split(', ');
    for (const tool of ['Agent', 'Edit', 'Write', 'NotebookEdit', 'mcp__*', 'SendMessage', 'Skill']) {
      assert.ok(disallowed.includes(tool), tool);
    }
    assert.match(text, /You change nothing/);
  });
}

test('npm pack ships the bin, the installer and every template file, dot folders included', (t) => {
  const result = spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: REPO_ROOT, encoding: 'utf8' });
  if (result.error) {
    t.skip('npm not available');
    return;
  }
  assert.equal(result.status, 0, result.stderr);
  const packed = new Set(JSON.parse(result.stdout)[0].files.map((f) => f.path));
  for (const rel of ['bin/agent-pipeline.mjs', 'lib/installer.mjs', 'lib/prompt.mjs', 'package.json', ...files.map((f) => `template/${f}`)]) {
    assert.ok(packed.has(rel), rel);
  }
  assert.ok(![...packed].some((rel) => rel.startsWith('tests/')), 'tests are not shipped');
});
