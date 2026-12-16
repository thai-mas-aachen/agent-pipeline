import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ADAPTERS, MANIFEST, ROLE_FILES, SKILL_DIR, assertRefused, createWorld, readManifest, rules, setupRules,
  sha256hex, splitBlock, writeManifest,
} from './helpers.mjs';

const GITHUB_HTTPS = 'https://github.com/acme/shop.git';
// A template version above every real one, for update tests.
const NEXT_VERSION = '90.0.0';

test('setup with ticket files and own-branch mode writes the template, manifest and CLAUDE.md block, commits nothing', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-files');
  const head = world.git(dir, 'rev-parse', 'HEAD');
  const result = world.run(dir, setupRules());
  assert.equal(result.status, 0, result.out);

  for (const rel of world.templateFiles()) {
    assert.equal(sha256hex(readFileSync(join(dir, rel))), sha256hex(readFileSync(join(world.pkg, 'template', rel))), rel);
  }
  for (const rel of [...ROLE_FILES, ...ADAPTERS, `${SKILL_DIR}/SKILL.md`]) assert.ok(world.templateFiles().includes(rel), rel);

  const manifest = readManifest(dir);
  assert.deepEqual(Object.keys(manifest).sort(), ['baseBranch', 'changeMode', 'paths', 'profile', 'templateVersion', 'ticketSystem']);
  assert.equal(manifest.ticketSystem, 'files');
  assert.equal(manifest.changeMode, 'own-branch');
  assert.equal(manifest.profile, 'standard');
  assert.equal(manifest.baseBranch, 'main');
  assert.equal(manifest.templateVersion, world.version());
  assert.deepEqual(Object.keys(manifest.paths).sort(), world.templateFiles());

  const claude = readFileSync(join(dir, 'CLAUDE.md'), 'utf8');
  const parts = splitBlock(claude);
  assert.ok(parts, claude);
  assert.equal(parts.before, '# Project\n\nProject rules.\n\n');
  assert.match(parts.block, /ticket files/);
  assert.match(parts.block, /own branch/);
  assert.match(parts.block, /Profile: `standard`/);
  assert.equal(world.git(dir, 'rev-parse', 'HEAD'), head, 'nothing committed');
});

test('setup with GitHub Issues and pull requests stores owner and repository from origin', async (t) => {
  const origins = {
    https: GITHUB_HTTPS,
    'https without .git': 'https://github.com/acme/shop',
    'https with user': 'https://token@github.com/acme/shop.git',
    ssh: 'git@github.com:acme/shop.git',
    'ssh url': 'ssh://git@github.com/acme/shop.git',
  };
  for (const [name, origin] of Object.entries(origins)) {
    await t.test(name, (tt) => {
      const world = createWorld(tt);
      const dir = world.project('p-gh', { origin });
      const result = world.run(dir, setupRules({ tickets: 'github', mode: 'pr' }));
      assert.equal(result.status, 0, result.out);
      const manifest = readManifest(dir);
      assert.equal(manifest.ticketSystem, 'github-issues');
      assert.equal(manifest.changeMode, 'pull-request');
      assert.deepEqual(manifest.github, { owner: 'acme', repo: 'shop' });
      assert.ok(!readFileSync(join(dir, MANIFEST), 'utf8').includes('@'));
      const { block } = splitBlock(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'));
      assert.match(block, /GitHub Issues of `acme\/shop`/);
      assert.match(block, /pull request into `acme\/shop`/);
    });
  }
});

test('setup stores the chosen profile in the manifest and the CLAUDE.md block', async (t) => {
  for (const profile of ['quick', 'thorough']) {
    await t.test(profile, (tt) => {
      const world = createWorld(tt);
      const dir = world.project('p-profile');
      const result = world.run(dir, setupRules({ profile }));
      assert.equal(result.status, 0, result.out);
      const menu = result.calls.find((call) => call.lines.some((line) => /^thorough/.test(line)));
      assert.deepEqual(menu.lines.map((line) => line.split(' ')[0]), ['quick', 'standard', 'thorough']);
      assert.equal(readManifest(dir).profile, profile);
      assert.match(splitBlock(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).block, new RegExp(`Profile: \`${profile}\``));
    });
  }
});

test('update adds the profile standard to a manifest without one and keeps a set profile', async (t) => {
  await t.test('without profile', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p-old');
    world.setupAndCommit(dir);
    const json = readManifest(dir);
    delete json.profile;
    writeManifest(dir, json);
    world.commitAll(dir, 'manifest before profiles');
    let result = world.run(dir, [], { args: ['status'] });
    assert.equal(result.status, 0, result.out);
    assert.match(result.out, /profile: standard/);
    result = world.run(dir, [], { args: ['update'] });
    assert.equal(result.status, 0, result.out);
    assert.match(result.out, /Profile: standard \(new setting/);
    assert.equal(readManifest(dir).profile, 'standard');
    assert.match(splitBlock(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).block, /Profile: `standard`/);
  });
  await t.test('with profile', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p-quick');
    world.setupAndCommit(dir, { profile: 'quick' });
    const result = world.run(dir, [], { args: ['update'] });
    assert.equal(result.status, 0, result.out);
    assert.doesNotMatch(result.out, /new setting/);
    assert.equal(readManifest(dir).profile, 'quick');
  });
});

test('setup again offers the current answers first, writes the new ones and lists what changed', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-again', { branches: ['develop'] });
  world.setupAndCommit(dir);
  const result = world.run(dir, setupRules({ profile: 'quick' }));
  assert.equal(result.status, 0, result.out);
  for (const first of ['ticket files', 'own branch', 'standard', 'main']) {
    const menu = result.calls.find((call) => call.lines.some((line) => line.startsWith(first)));
    assert.ok(menu.lines[0].startsWith(first) && menu.lines[0].endsWith('[current]'), `${first}: ${menu.lines}`);
    assert.equal(menu.lines.filter((line) => line.endsWith('[current]')).length, 1);
  }
  assert.match(result.out, /Set up again with version/);
  assert.match(result.out, /Changed answers:\n {4}profile: standard -> quick\n/);
  assert.doesNotMatch(result.out, /Warning|Next steps/);
  const manifest = readManifest(dir);
  assert.equal(manifest.profile, 'quick');
  assert.equal(manifest.ticketSystem, 'files');
  assert.deepEqual(Object.keys(manifest.paths).sort(), world.templateFiles());
  assert.match(splitBlock(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).block, /Profile: `quick`/);

  world.commitAll(dir, 'quick');
  const same = world.run(dir, setupRules({ profile: 'quick' }));
  assert.equal(same.status, 0, same.out);
  assert.match(same.out, /Answers unchanged\./);
});

test('setup again warns when the ticket system or the change mode changes', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-switch', { origin: GITHUB_HTTPS });
  world.setupAndCommit(dir, { tickets: 'github', mode: 'pr' });
  const result = world.run(dir, setupRules({ tickets: 'files', mode: 'own' }));
  assert.equal(result.status, 0, result.out);
  assert.match(result.out, /ticketSystem: github-issues -> files/);
  assert.match(result.out, /Warning: open tickets in github-issues are not moved/);
  assert.match(result.out, /Warning: tickets already at gate 2 keep their handover/);
  assert.match(result.out, /Next steps:/);
  const manifest = readManifest(dir);
  assert.equal(manifest.ticketSystem, 'files');
  assert.equal(manifest.github, undefined);
});

test('setup again refuses uncommitted manifest changes and a newer installed version, writing nothing', async (t) => {
  await t.test('uncommitted manifest', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p-dirty');
    world.setupAndCommit(dir);
    const json = readManifest(dir);
    json.profile = 'thorough';
    writeManifest(dir, json);
    const before = world.snap(dir);
    assertRefused(assert, world.run(dir, setupRules()), 'Uncommitted changes', MANIFEST);
    assert.deepEqual(world.snap(dir), before);
  });
  await t.test('newer installed version', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p-newer');
    world.setupAndCommit(dir);
    const json = readManifest(dir);
    json.templateVersion = '99.0.0';
    writeManifest(dir, json);
    world.commitAll(dir, 'newer');
    const before = world.snap(dir);
    const result = world.run(dir, setupRules());
    assertRefused(assert, result, 'newer than this installer');
    assert.equal(result.calls.length, 1, 'refused before the first answer menu');
    assert.deepEqual(world.snap(dir), before);
  });
});

test('setup with ticket files and own branch prints next steps without the GitHub CLI', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-steps-files');
  const result = world.run(dir, setupRules());
  assert.equal(result.status, 0, result.out);
  const steps = result.out.slice(result.out.indexOf('Next steps:'));
  assert.match(steps, /1\. Commit \.claude\/ and CLAUDE\.md and bring them onto main on origin/);
  assert.match(steps, /ticket worktrees start from origin\/main/);
  assert.match(steps, /\/agentic-pipeline new <one sentence>/);
  assert.match(steps, /Gate 1: change "Phase: ready" to "Phase: implementing" in the ticket file and commit it\./);
  assert.match(steps, /Gate 2: merge the ticket branch, then set "Phase: done" in the ticket file\./);
  assert.doesNotMatch(steps, /gh /);
});

test('setup with GitHub tells how to install gh when it is not on PATH', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-steps-nogh', { origin: GITHUB_HTTPS });
  const result = world.run(dir, setupRules({ tickets: 'github', mode: 'pr' }));
  assert.equal(result.status, 0, result.out);
  assert.match(result.out, /gh not found on PATH; the pipeline needs it for GitHub Issues and pull requests\./);
  assert.match(result.out, /brew install gh\), then sign in: gh auth login/);
  assert.match(result.out, /Gate 1: add the label gate1:approved to the Issue\./);
  assert.match(result.out, /Gate 2: merge the pull request \(it closes the Issue\)\./);
});

test('setup with gh on PATH points to gh auth status and never runs gh', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-steps-gh', { origin: GITHUB_HTTPS });
  const result = world.run(dir, setupRules({ tickets: 'files', mode: 'pr' }), { bin: 'withGh' });
  assert.equal(result.status, 0, result.out);
  assert.match(result.out, /check that gh is signed in with an account that may write to acme\/shop:/);
  assert.match(result.out, /gh auth status \(if not signed in: gh auth login\)/);
  assert.doesNotMatch(result.out, /not found/);
});

test('the action can be given as an argument and the base branch defaults to origin HEAD first', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-arg', { origin: GITHUB_HTTPS, branches: ['develop'], head: 'develop' });
  const result = world.run(dir, [rules.ticketSystem('github'), rules.mode('own'), rules.profile('standard'), rules.base('develop')], { args: ['setup'] });
  assert.equal(result.status, 0, result.out);
  assert.ok(!result.calls.some((call) => call.lines.some((line) => /set up/i.test(line))), 'no action menu');
  const baseMenu = result.calls.find((call) => call.lines.includes('main'));
  assert.equal(baseMenu.lines[0], 'develop');
  assert.equal(readManifest(dir).baseBranch, 'develop');
});

test('the installer works from a subfolder of the project', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-sub');
  mkdirSync(join(dir, 'src', 'deep'), { recursive: true });
  const result = world.run(join(dir, 'src', 'deep'), setupRules());
  assert.equal(result.status, 0, result.out);
  assert.ok(readManifest(dir));
});

test('GitHub Issues or pull requests with an origin that is not github.com is refused and writes nothing', async (t) => {
  for (const [tickets, mode] of [['github', 'own'], ['files', 'pr']]) {
    await t.test(`${tickets}/${mode}`, (tt) => {
      const world = createWorld(tt);
      const dir = world.project('p-azure', { origin: 'https://dev.azure.com/org/proj/_git/repo' });
      const before = world.snap(dir);
      assertRefused(assert, world.run(dir, setupRules({ tickets, mode })), 'not a github.com repository');
      assert.deepEqual(world.snap(dir), before);
    });
  }
});

test('a base branch with "@" is refused and nothing is written', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-at', { branches: ['feat@x'] });
  const before = world.snap(dir);
  assertRefused(assert, world.run(dir, setupRules({ base: 'feat@x' })), 'baseBranch');
  assert.deepEqual(world.snap(dir), before);
});

test('update overwrites local edits, deletes dropped paths and lists exactly the edited ones', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-up');
  world.setupAndCommit(dir);
  const edited = `${SKILL_DIR}/roles/planner.md`;
  const dropped = `${SKILL_DIR}/templates/gate-1-checklist.md`;
  const droppedEdited = `${SKILL_DIR}/roles/tester.md`;
  writeFileSync(join(dir, edited), 'local edit\n');
  writeFileSync(join(dir, droppedEdited), 'local edit\n');
  world.commitAll(dir, 'local edits');

  world.changeTemplate({
    version: NEXT_VERSION,
    write: { [`${SKILL_DIR}/templates/new.md`]: 'new\n', [`${SKILL_DIR}/SKILL.md`]: 'changed skill\n' },
    remove: [dropped, droppedEdited],
  });
  const result = world.run(dir, [rules.action('update')]);
  assert.equal(result.status, 0, result.out);

  assert.equal(readFileSync(join(dir, edited), 'utf8'), readFileSync(join(world.pkg, 'template', edited), 'utf8'));
  assert.equal(readFileSync(join(dir, `${SKILL_DIR}/SKILL.md`), 'utf8'), 'changed skill\n');
  assert.equal(readFileSync(join(dir, `${SKILL_DIR}/templates/new.md`), 'utf8'), 'new\n');
  assert.throws(() => readFileSync(join(dir, dropped)));
  assert.throws(() => readFileSync(join(dir, droppedEdited)));

  const manifest = readManifest(dir);
  assert.equal(manifest.templateVersion, NEXT_VERSION);
  assert.deepEqual(Object.keys(manifest.paths).sort(), world.templateFiles());
  assert.equal(manifest.ticketSystem, 'files', 'answers stay');

  const section = (title) => {
    const match = new RegExp(`${title}[^\\n]*:\\n((?: {4}.*\\n?)*)`).exec(result.out);
    return match ? match[1].trim().split('\n').map((line) => line.trim()) : [];
  };
  assert.deepEqual(section('Overwritten'), [edited]);
  assert.deepEqual(section('Deleted \\(changed locally'), [droppedEdited]);
  assert.deepEqual(section('Deleted \\(removed'), [dropped]);
});

test('update refuses an installed version newer than the installer', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-new');
  world.setupAndCommit(dir);
  const manifest = readManifest(dir);
  manifest.templateVersion = '9.0.0';
  writeManifest(dir, manifest);
  world.commitAll(dir, 'newer');
  const before = world.snap(dir);
  assertRefused(assert, world.run(dir, [], { args: ['update'] }), 'newer than this installer');
  assert.deepEqual(world.snap(dir), before);
});

test('update refuses an unsafe or unreadable manifest and leaves every file alone', async (t) => {
  const cases = {
    'not JSON': () => '{',
    'extra key': (json) => { json.extra = 'x'; },
    'extra github key': (json) => { json.github = { owner: 'a', repo: 'b', url: 'c' }; },
    '"@" in a value': (json) => { json.baseBranch = 'main@x'; },
    'quote in a value': (json) => { json.baseBranch = 'ma"in'; },
    'dollar in the owner': (json) => { json.ticketSystem = 'github-issues'; json.github = { owner: '$x', repo: 'b' }; },
    'github-issues without github': (json) => { json.ticketSystem = 'github-issues'; },
    'version not semver': (json) => { json.templateVersion = 'abc'; },
    'unknown profile': (json) => { json.profile = 'lazy'; },
    'path outside the pipeline': (json) => { json.paths['src/app.js'] = 'sha256:00'; },
    'path with ..': (json) => { json.paths['.claude/skills/agentic-pipeline/../../../x'] = 'sha256:00'; },
    'absolute path': (json) => { json.paths['/etc/passwd'] = 'sha256:00'; },
  };
  for (const [name, edit] of Object.entries(cases)) {
    await t.test(name, (tt) => {
      const world = createWorld(tt);
      const dir = world.project('p-bad');
      world.setupAndCommit(dir);
      const json = readManifest(dir);
      const replaced = edit(json);
      writeFileSync(join(dir, MANIFEST), typeof replaced === 'string' ? replaced : `${JSON.stringify(json, null, 2)}\n`);
      world.commitAll(dir, 'tamper');
      writeFileSync(join(dir, 'src-app.txt'), 'x');
      const before = world.snap(dir);
      assertRefused(assert, world.run(dir, [], { args: ['update'] }), MANIFEST);
      assert.deepEqual(world.snap(dir), before);
    });
  }
});

test('status shows "not set up", and for a set-up project its version and the locally changed paths, changing nothing', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-status');
  let before = world.snap(dir);
  let result = world.run(dir, [rules.action('show state')]);
  assert.equal(result.status, 0, result.out);
  assert.match(result.out, /Not set up/);
  assert.deepEqual(world.snap(dir), before);

  world.setupAndCommit(dir);
  writeFileSync(join(dir, `${SKILL_DIR}/process.md`), 'edited\n');
  before = world.snap(dir);
  result = world.run(dir, [], { args: ['status'] });
  assert.equal(result.status, 0, result.out);
  assert.match(result.out, new RegExp(`version ${world.version().replaceAll('.', '\\.')}`));
  assert.match(result.out, /Changed locally:\n {4}\.claude\/skills\/agentic-pipeline\/process\.md/);
  assert.deepEqual(world.snap(dir), before);
});

test('refusals: no git, not a repository, linked worktree, no origin, not set up', async (t) => {
  await t.test('no git on PATH', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p');
    assertRefused(assert, world.run(dir, setupRules(), { bin: 'noGit' }), 'git');
  });
  await t.test('not a git repository', (tt) => {
    const world = createWorld(tt);
    const dir = join(world.root, 'plain');
    mkdirSync(dir);
    assertRefused(assert, world.run(dir, setupRules()), 'Not inside a git repository');
  });
  await t.test('linked worktree', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p');
    const linked = join(world.root, 'linked');
    world.git(dir, 'worktree', 'add', '-q', linked, '-b', 'side');
    assertRefused(assert, world.run(linked, setupRules()), 'linked worktree');
  });
  await t.test('no origin', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p', { origin: 'none' });
    const result = world.run(dir, setupRules());
    assertRefused(assert, result, 'no remote "origin"');
    assert.ok(!result.calls.some((call) => call.lines.includes('main')), 'refused before the base-branch menu');
  });
  await t.test('update when not set up', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p');
    assertRefused(assert, world.run(dir, [], { args: ['update'] }), 'use "setup"');
  });
  await t.test('unknown argument', (tt) => {
    const world = createWorld(tt);
    const dir = world.project('p');
    const result = world.run(dir, [], { args: ['install'] });
    assert.equal(result.status, 2, result.out);
    assert.match(result.out, /Usage/);
  });
});

test('a cancelled menu exits non-zero and writes nothing', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-cancel');
  const before = world.snap(dir);
  const result = world.run(dir, [rules.action('set up'), rules.ticketSystem('files'), rules.mode('own'), rules.profile('standard'), rules.cancelBase]);
  assert.ok(result.calls.some((call) => call.lines.includes('main') && call.outcome === 'cancel'), 'cancelled at the base branch');
  assertRefused(assert, result, 'cancelled');
  assert.deepEqual(world.snap(dir), before);
});

test('pending changes, ignored paths, symbolic links and a broken CLAUDE.md marker block setup', async (t) => {
  const cases = {
    'uncommitted CLAUDE.md': (world, dir) => writeFileSync(join(dir, 'CLAUDE.md'), 'changed\n'),
    'untracked file at a template path': (world, dir) => {
      mkdirSync(join(dir, SKILL_DIR), { recursive: true });
      writeFileSync(join(dir, `${SKILL_DIR}/SKILL.md`), 'mine\n');
    },
    'ignored .claude/agents/': (world, dir) => {
      writeFileSync(join(dir, '.gitignore'), '.claude/agents/\n');
      world.commitAll(dir, 'ignore');
    },
    'symbolic link on .claude': (world, dir) => {
      mkdirSync(join(world.root, 'elsewhere'));
      symlinkSync(join(world.root, 'elsewhere'), join(dir, '.claude'));
      world.commitAll(dir, 'link');
    },
    'begin marker without end marker': (world, dir) => {
      writeFileSync(join(dir, 'CLAUDE.md'), '# P\n\n<!-- agentic-pipeline:begin -->\nold\n');
      world.commitAll(dir, 'marker');
    },
  };
  for (const [name, prepare] of Object.entries(cases)) {
    await t.test(name, (tt) => {
      const world = createWorld(tt);
      const dir = world.project('p-block');
      prepare(world, dir);
      const before = world.snap(dir);
      assertRefused(assert, world.run(dir, setupRules()));
      assert.deepEqual(world.snap(dir), before);
    });
  }
});

test('setup without CLAUDE.md creates it holding only the block', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-noclaude', { files: { 'README.md': '# R\n' } });
  const result = world.run(dir, setupRules());
  assert.equal(result.status, 0, result.out);
  const parts = splitBlock(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'));
  assert.equal(parts.before, '');
  assert.equal(parts.after, '\n');
});

test('update replaces only the CLAUDE.md block and keeps the text around it', (t) => {
  const world = createWorld(t);
  const dir = world.project('p-block-keep');
  world.setupAndCommit(dir);
  const path = join(dir, 'CLAUDE.md');
  writeFileSync(path, `${readFileSync(path, 'utf8')}\n## After\n\nMore rules.\n`);
  world.commitAll(dir, 'more rules');
  const before = splitBlock(readFileSync(path, 'utf8'));
  world.changeTemplate({ version: NEXT_VERSION });
  const result = world.run(dir, [], { args: ['update'] });
  assert.equal(result.status, 0, result.out);
  const after = splitBlock(readFileSync(path, 'utf8'));
  assert.equal(after.before, before.before);
  assert.equal(after.after, before.after);
});
