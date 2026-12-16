// Shared fixtures for the installer tests: a temporary folder holding a copy
// of this package (so a test can change its template and version) and project
// repositories the installer runs in.
//
// Contract with the installer, as these tests drive it from outside:
// - Entry point `bin/agent-pipeline.mjs`, started in the project folder.
// - `template/` mirrors the project layout; every file in it is a vendored path.
// - Without a terminal every choice is a numbered menu answered on stdin (see
//   drive.mjs): action lines contain "set up", "update" or "show state"; the
//   ticket-system menu has a line with "GitHub" and one with "file"; the
//   change-mode menu a line with "pull" and one with "own"; the profile menu
//   lines start with "quick", "standard" and "thorough"; base-branch lines
//   contain the branch name as a word.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const MANIFEST = '.claude/agentic-pipeline.json';
export const SKILL_DIR = '.claude/skills/agentic-pipeline';
export const BEGIN = '<!-- agentic-pipeline:begin -->';
export const END = '<!-- agentic-pipeline:end -->';
export const ROLE_FILES = ['planner', 'critic', 'implementer', 'reviewer', 'tester', 'security-reviewer']
  .map((role) => `${SKILL_DIR}/roles/${role}.md`);
export const ADAPTERS = ['.claude/agents/pipeline-critic.md', '.claude/agents/pipeline-security-reviewer.md'];

export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (text) => `(^|[\\s/])${escapeRegex(text)}(\\s|$)`;

// Menu answer rules (see drive.mjs); order matters, the first match decides.
export const rules = {
  action: (label) => ({ when: 'set up|update|show state', pick: [label] }),
  ticketSystem: (system) => ({ when: 'github', pick: [system === 'github' ? 'github' : 'file'] }),
  mode: (mode) => ({ when: 'pull', pick: [mode === 'pr' ? 'pull' : 'own'] }),
  profile: (profile) => ({ when: '^thorough', pick: [`^${profile}`] }),
  base: (branch) => ({ when: word('main'), pick: [word(branch)] }),
  cancelBase: { when: word('main'), cancel: true },
};

export const setupRules = ({ tickets = 'files', mode = 'own', profile = 'standard', base = 'main' } = {}) => [
  rules.action('set up'), rules.ticketSystem(tickets), rules.mode(mode), rules.profile(profile), rules.base(base),
];

export const sha256hex = (buffer) => createHash('sha256').update(buffer).digest('hex');

function findOnPath(name) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`${name} not found on PATH`);
}

export function writeTree(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    if (content && typeof content === 'object' && 'symlink' in content) symlinkSync(content.symlink, target);
    else writeFileSync(target, content);
  }
}

export function listTree(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTree(full, base));
    else out.push(full.slice(base.length + 1));
  }
  return out.sort();
}

// Byte-level state of a folder (without `.git`) plus its git state.
export function snapshot(dir, world) {
  const entries = {};
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      const rel = full.slice(dir.length + 1);
      if (rel === '.git') continue;
      if (entry.isSymbolicLink()) entries[rel] = `link:${readlinkSync(full)}`;
      else if (entry.isDirectory()) { entries[rel] = 'dir'; walk(full); }
      else entries[rel] = `file:${sha256hex(readFileSync(full))}`;
    }
  };
  walk(dir);
  return {
    entries,
    head: world.git(dir, 'rev-parse', 'HEAD'),
    status: world.git(dir, 'status', '--porcelain=v1', '-uall', '--ignored'),
    index: world.git(dir, 'ls-files', '--stage'),
  };
}

export const readManifest = (dir) => JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
export const writeManifest = (dir, json) => writeFileSync(join(dir, MANIFEST), `${JSON.stringify(json, null, 2)}\n`);

export function splitBlock(text) {
  const begin = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (begin < 0 || end < begin) return null;
  return { before: text.slice(0, begin), block: text.slice(begin, end + END.length), after: text.slice(end + END.length) };
}

export function createWorld(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agent-pipeline-test-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pkg = join(root, 'package');
  for (const part of ['bin', 'lib', 'template', 'package.json']) {
    cpSync(join(REPO_ROOT, part), join(pkg, part), { recursive: true });
  }
  const home = join(root, 'home');
  mkdirSync(home, { recursive: true });
  const gitconfig = join(home, '.gitconfig');
  writeFileSync(gitconfig, [
    '[user]', '\tname = Test User', '\temail = test@example.invalid',
    '[init]', '\tdefaultBranch = main',
    '[commit]', '\tgpgsign = false',
    '',
  ].join('\n'));

  const bins = {};
  const realGit = findOnPath('git');
  for (const [name, tools] of Object.entries({ all: ['node', 'git'], noGit: ['node'], withGh: ['node', 'git', 'gh'] })) {
    const dir = join(root, `bin-${name}`);
    mkdirSync(dir);
    symlinkSync(process.execPath, join(dir, 'node'));
    if (tools.includes('git')) symlinkSync(realGit, join(dir, 'git'));
    // A stand-in that fails if run: the installer may only look for gh.
    if (tools.includes('gh')) writeFileSync(join(dir, 'gh'), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
    bins[name] = dir;
  }

  const rulesFile = join(root, 'menu-rules.json');
  const env = (bin) => ({
    PATH: bins[bin],
    HOME: home,
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: '1',
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    LANG: 'C.UTF-8',
  });

  const world = {
    root, pkg,
    git(cwd, ...args) {
      const result = spawnSync(realGit, args, { cwd, env: env('all'), encoding: 'utf8' });
      if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${result.stderr}`);
      return result.stdout.trim();
    },
    commitAll(dir, message = 'commit') {
      world.git(dir, 'add', '-A');
      world.git(dir, 'commit', '-q', '--allow-empty', '-m', message);
      return world.git(dir, 'rev-parse', 'HEAD');
    },
    // Changes the package's template and sets a new version.
    changeTemplate({ version, write = {}, remove = [] } = {}) {
      writeTree(join(pkg, 'template'), write);
      for (const path of remove) rmSync(join(pkg, 'template', path));
      if (version) {
        const file = join(pkg, 'package.json');
        const json = JSON.parse(readFileSync(file, 'utf8'));
        json.version = version;
        writeFileSync(file, JSON.stringify(json, null, 2));
      }
    },
    version: () => JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version,
    templateFiles: () => listTree(join(pkg, 'template')),
    // Creates a project. origin: 'bare' (local bare repository), 'none', or a
    // URL (remote-tracking refs are created without fetching).
    project(name, {
      origin = 'bare',
      branches = [],
      head = 'main',
      files = { 'CLAUDE.md': '# Project\n\nProject rules.\n', 'README.md': '# Readme\n' },
    } = {}) {
      const dir = join(root, 'work', name);
      if (origin === 'bare') {
        const seed = join(root, 'seeds', name);
        mkdirSync(seed, { recursive: true });
        world.git(seed, 'init', '-q');
        writeTree(seed, files);
        world.commitAll(seed, 'initial');
        for (const branch of branches) world.git(seed, 'branch', branch);
        const bare = join(root, 'remotes', `${name}.git`);
        mkdirSync(dirname(bare), { recursive: true });
        world.git(root, 'clone', '-q', '--bare', seed, bare);
        world.git(bare, 'symbolic-ref', 'HEAD', `refs/heads/${head}`);
        mkdirSync(dirname(dir), { recursive: true });
        world.git(root, 'clone', '-q', bare, dir);
      } else {
        mkdirSync(dir, { recursive: true });
        world.git(dir, 'init', '-q');
        writeTree(dir, files);
        world.commitAll(dir, 'initial');
        for (const branch of branches) world.git(dir, 'branch', branch);
        if (origin !== 'none') {
          world.git(dir, 'remote', 'add', 'origin', origin);
          for (const branch of ['main', ...branches]) world.git(dir, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD');
          world.git(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${head}`);
        }
      }
      return dir;
    },
    snap: (dir) => snapshot(dir, world),
    // Runs the installer in `cwd` with the given menu rules; bin: 'all' | 'noGit' | 'withGh'.
    run(cwd, menuRules = [], { bin = 'all', args = [] } = {}) {
      writeFileSync(rulesFile, JSON.stringify(menuRules));
      const entry = join(pkg, 'bin', 'agent-pipeline.mjs');
      const driver = spawnSync(process.execPath, [join(REPO_ROOT, 'tests', 'drive.mjs'), entry, rulesFile, ...args], {
        cwd, env: env(bin), encoding: 'utf8', timeout: 60_000,
      });
      if (driver.status !== 0) throw new Error(`driver failed (${driver.status}): ${driver.stderr}`);
      const { status, stdout, stderr, calls } = JSON.parse(driver.stdout);
      return { status, out: `${stdout}\n${stderr}`, calls };
    },
    // Sets up a project and commits the result.
    setupAndCommit(dir, options) {
      const result = world.run(dir, setupRules(options));
      if (result.status !== 0) throw new Error(`setup failed (${result.status}):\n${result.out}`);
      world.commitAll(dir, 'set up pipeline');
      return result;
    },
  };
  return world;
}

export function assertRefused(assert, result, ...named) {
  assert.ok(result.status !== 0 && result.status !== null, `expected a non-zero exit, got ${result.status}:\n${result.out}`);
  assert.ok(!/Error\b|\n\s+at /.test(result.out), `a clean refusal, not a crash:\n${result.out}`);
  for (const text of named) assert.ok(result.out.includes(text), `output must name "${text}":\n${result.out}`);
}
