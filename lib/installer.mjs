// Installer logic: sets up, updates or shows the vendored pipeline in the git
// repository of the current folder. Every precondition is checked before the
// first write; a refused project is left untouched.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { choose, closePrompt } from './prompt.mjs';

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(PACKAGE, 'template');
const VERSION = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')).version;
const SOURCE = 'github:thai-mas-aachen/agent-pipeline';
const MANIFEST = '.claude/agentic-pipeline.json';
const CLAUDE = 'CLAUDE.md';
const BEGIN = '<!-- agentic-pipeline:begin -->';
const END = '<!-- agentic-pipeline:end -->';
// Paths an older template version may have vendored; only these may be
// deleted on update.
const OWNED = [
  /^\.claude\/skills\/agentic-pipeline\/[A-Za-z0-9._/-]+$/,
  /^\.claude\/agents\/pipeline-[a-z0-9-]+\.md$/,
];

const MANIFEST_KEYS = ['templateVersion', 'ticketSystem', 'changeMode', 'profile', 'baseBranch', 'github', 'paths'];
const GITHUB_KEYS = ['owner', 'repo'];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const ACTIONS = { setup, update, status };
const ACTION_LABELS = {
  setup: 'Set up this project (again: change the answers)',
  update: 'Update this project',
  status: 'Show state (changes nothing)',
};
const TICKET_SYSTEMS = {
  'github-issues': 'GitHub Issues (owner and repository from origin)',
  files: 'ticket files in the repository (tickets/)',
};
const CHANGE_MODES = {
  'pull-request': 'pull request (the reviewer pushes the ticket branch and opens it)',
  'own-branch': 'own branch (no push, the human merges)',
};
// How thoroughly the pipeline checks; a manifest without it counts as standard.
const PROFILES = {
  quick: 'quick (hobby, learning and prototype projects: fewer roles and checks)',
  standard: 'standard (regular projects)',
  thorough: 'thorough (customer and production systems, sensitive data: more roles and checks)',
};
const DEFAULT_PROFILE = 'standard';
const USAGE = `Usage: npx ${SOURCE} [setup | update | status]

Sets up, updates or shows the agentic pipeline in the git repository of the
current folder. Without an action it asks in a menu. Needs git on PATH;
nothing is committed. Version ${VERSION}. See README.md.
`;

class Refusal extends Error {
  constructor(message, paths = []) {
    super(paths.length ? `${message}\n${paths.map((p) => `    ${p}`).join('\n')}` : message);
  }
}

export async function main(argv, { cwd = process.cwd() } = {}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (argv.includes('--version')) {
    console.log(VERSION);
    return 0;
  }
  if (argv.length > 1 || (argv.length === 1 && !Object.hasOwn(ACTIONS, argv[0]))) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    if (!onPath('git')) throw new Refusal('Not found: git. Install it and start again.');
    const dir = openProject(cwd);
    const action = argv[0] ?? await pickKey(ACTION_LABELS, 'What should I do?');
    await ACTIONS[action](dir, listFiles(TEMPLATE));
    return 0;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error(error.message);
    return 1;
  } finally {
    closePrompt();
  }
}

// On a project already set up, setup asks every answer again with the current
// one first and otherwise works like update.
async function setup(dir, templateFiles) {
  const origin = originUrl(dir);
  const old = loadManifest(dir, templateFiles);
  if (old) checkNotNewer(old);
  const current = old ? { ...old, profile: old.profile ?? DEFAULT_PROFILE } : {};
  const ticketSystem = await pickKey(TICKET_SYSTEMS, 'Ticket system', current.ticketSystem);
  const changeMode = await pickKey(CHANGE_MODES, 'Change mode', current.changeMode);
  const profile = await pickKey(PROFILES, 'Profile (how thoroughly the pipeline checks)', current.profile);
  let github;
  if (ticketSystem === 'github-issues' || changeMode === 'pull-request') {
    github = parseGitHubOrigin(origin);
    if (!github) throw new Refusal(`origin is not a github.com repository: ${withoutUserinfo(origin)}`);
  }
  const baseBranch = await pickBaseBranch(dir, current.baseBranch);
  const answers = { ticketSystem, changeMode, profile, baseBranch, github };
  const unsafe = unsafeAnswers(answers);
  if (unsafe.length) throw new Refusal('Invalid values (allowed: branch names from [A-Za-z0-9._/-], GitHub names from [A-Za-z0-9._-], no "@"):', unsafe);
  const report = apply(dir, templateFiles, answers, old ? old.paths : null);
  if (!old) {
    console.log(`Set up with version ${VERSION}; nothing committed. Review with git status and git diff.`);
    printList('Overwritten (already present)', report.overwritten);
    printNextSteps(answers);
    return;
  }
  console.log(`Set up again with version ${VERSION} (was ${old.templateVersion}); nothing committed. Review with git status and git diff.`);
  const changes = ['ticketSystem', 'changeMode', 'profile', 'baseBranch']
    .filter((key) => current[key] !== answers[key]).map((key) => `${key}: ${current[key]} -> ${answers[key]}`);
  if (changes.length) printList('Changed answers', changes);
  else console.log('  Answers unchanged.');
  if (current.ticketSystem !== ticketSystem) {
    console.log(`  Warning: open tickets in ${current.ticketSystem} are not moved; the pipeline no longer finds them. Finish or move them by hand.`);
  }
  if (current.changeMode !== changeMode) {
    console.log('  Warning: tickets already at gate 2 keep their handover; the new change mode applies from the next one.');
  }
  printUpdateReport(report);
  if (current.ticketSystem !== ticketSystem || current.changeMode !== changeMode) printNextSteps(answers);
}

// Guides the human from the setup to the first ticket. Only looks for gh on
// PATH; never runs it.
function printNextSteps({ ticketSystem, changeMode, baseBranch, github }) {
  const issues = ticketSystem === 'github-issues';
  const pr = changeMode === 'pull-request';
  const steps = [
    [`Commit .claude/ and CLAUDE.md and bring them onto ${baseBranch} on origin (push or pull request):`,
      `ticket worktrees start from origin/${baseBranch}.`],
  ];
  if (github) {
    const uses = [issues && 'GitHub Issues', pr && 'pull requests'].filter(Boolean).join(' and ');
    steps.push(onPath('gh')
      ? [`GitHub CLI: check that gh is signed in with an account that may write to ${github.owner}/${github.repo}:`,
        'gh auth status (if not signed in: gh auth login)']
      : [`GitHub CLI: gh not found on PATH; the pipeline needs it for ${uses}.`,
        'Install it (https://cli.github.com/, on macOS: brew install gh), then sign in: gh auth login']);
  }
  steps.push(['In Claude Code, in this project (trust the folder when asked):',
    '/agentic-pipeline new <one sentence>   creates a ticket',
    '/agentic-pipeline <nr>                 runs it up to the next gate',
    '/agentic-pipeline status               lists the open tickets']);
  const gate1 = issues
    ? 'add the label gate1:approved to the Issue'
    : 'change "Phase: ready" to "Phase: implementing" in the ticket file and commit it';
  const merge = pr ? 'merge the pull request' : 'merge the ticket branch';
  const after = !issues ? ', then set "Phase: done" in the ticket file' : pr ? ' (it closes the Issue)' : ', then close the Issue';
  steps.push([`Gate 1: ${gate1}.`, `Gate 2: ${merge}${after}.`]);
  steps.push(['Optional, personal settings: git config --global pipeline.chatLanguage Deutsch', '(more in README.md, "Settings").']);
  console.log('\nNext steps:');
  steps.forEach(([first, ...rest], i) => {
    console.log(`  ${i + 1}. ${first}`);
    for (const line of rest) console.log(`     ${line}`);
  });
}

function checkNotNewer(old) {
  if (compareVersions(old.templateVersion, VERSION) > 0) {
    throw new Refusal(`Installed version ${old.templateVersion} is newer than this installer (${VERSION}); run the newer one.`);
  }
}

function update(dir, templateFiles) {
  originUrl(dir);
  const old = loadManifest(dir, templateFiles);
  if (!old) throw new Refusal(`Not set up (${MANIFEST} missing); use "setup".`);
  checkNotNewer(old);
  const { templateVersion, paths, ...answers } = old;
  const added = answers.profile === undefined;
  if (added) answers.profile = DEFAULT_PROFILE;
  const report = apply(dir, templateFiles, answers, paths);
  console.log(`Updated from ${old.templateVersion} to ${VERSION}; nothing committed. Review with git status and git diff.`);
  if (added) console.log(`  Profile: ${DEFAULT_PROFILE} (new setting; to change it, run setup again).`);
  printUpdateReport(report);
}

function printUpdateReport(report) {
  printList('Overwritten (changed locally, see git diff)', report.overwritten);
  printList('New in the template, already present (overwritten)', report.newExisting);
  printList('Deleted (changed locally, see git diff)', report.deletedEdited);
  printList('Deleted (removed from the template)', report.deletedPlain);
}

function status(dir, templateFiles) {
  const manifest = loadManifest(dir, templateFiles);
  if (!manifest) {
    console.log('Not set up.');
    return;
  }
  const paths = Object.keys(manifest.paths);
  checkLinks(dir, paths);
  const changed = paths.filter((rel) => !isUnchanged(dir, rel, manifest.paths[rel]));
  console.log(`Set up with version ${manifest.templateVersion}; this installer has version ${VERSION}.`);
  console.log(`  Ticket system: ${manifest.ticketSystem}, change mode: ${manifest.changeMode}, profile: ${manifest.profile ?? DEFAULT_PROFILE}, base branch: ${manifest.baseBranch}`);
  if (changed.length) printList('Changed locally', changed);
  else console.log('  No locally changed paths.');
}

// Writes the template, the manifest and the CLAUDE.md block; with `oldPaths`
// (update) also deletes paths dropped from the template.
function apply(dir, templateFiles, answers, oldPaths) {
  const writeSet = new Set(templateFiles);
  const deletes = oldPaths ? Object.keys(oldPaths).filter((rel) => !writeSet.has(rel)) : [];
  const touched = [...templateFiles, ...deletes, MANIFEST, CLAUDE];
  checkLinks(dir, touched);
  checkPending(dir, touched);
  checkIgnored(dir, touched);
  checkIgnoredInside(dir, touched);
  const claudePath = join(dir, CLAUDE);
  const claudeText = withBlock(lstatOrNull(claudePath) ? readFileSync(claudePath, 'utf8') : null, answers);

  const exists = (rel) => lstatOrNull(join(dir, rel)) !== null;
  const known = (rel) => oldPaths !== null && Object.hasOwn(oldPaths, rel);
  const edited = (rel) => known(rel) && !isUnchanged(dir, rel, oldPaths[rel]);
  const report = {
    // On update a vendored path deleted locally counts as edited: it is restored.
    overwritten: templateFiles.filter((rel) => (oldPaths === null ? exists(rel) : edited(rel))),
    newExisting: oldPaths ? templateFiles.filter((rel) => exists(rel) && !known(rel)) : [],
    deletedEdited: deletes.filter((rel) => exists(rel) && edited(rel)),
    deletedPlain: deletes.filter((rel) => exists(rel) && !edited(rel)),
  };

  const paths = {};
  for (const rel of templateFiles) {
    const content = readFileSync(join(TEMPLATE, rel));
    const target = join(dir, rel);
    const stat = lstatOrNull(target);
    if (stat && !stat.isFile()) rmSync(target, { recursive: true });
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    paths[rel] = hash(content);
  }
  for (const rel of deletes) rmSync(join(dir, rel), { recursive: true, force: true });

  const manifest = { templateVersion: VERSION, ...answers, paths };
  mkdirSync(dirname(join(dir, MANIFEST)), { recursive: true });
  writeFileSync(join(dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(claudePath, claudeText);
  return report;
}

// Reads and checks the manifest; null when the project is not set up. No path
// it names is touched before it passed the checks below.
function loadManifest(dir, templateFiles) {
  checkLinks(dir, [MANIFEST]);
  const file = join(dir, MANIFEST);
  if (!lstatOrNull(file)) return null;
  const raw = readFileSync(file, 'utf8');
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Refusal(`${MANIFEST} is not readable (not valid JSON).`);
  }
  const isText = (value) => typeof value === 'string';
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const valid = isObject(json)
    && Object.keys(json).every((key) => MANIFEST_KEYS.includes(key))
    && isText(json.templateVersion) && SEMVER.test(json.templateVersion)
    && Object.hasOwn(TICKET_SYSTEMS, json.ticketSystem) && Object.hasOwn(CHANGE_MODES, json.changeMode)
    && (json.profile === undefined || Object.hasOwn(PROFILES, json.profile))
    && isText(json.baseBranch)
    && (json.github === undefined || (isObject(json.github)
      && Object.keys(json.github).every((key) => GITHUB_KEYS.includes(key))
      && Object.values(json.github).every(isText)))
    && isObject(json.paths) && Object.values(json.paths).every(isText);
  if (!valid) throw new Refusal(`${MANIFEST} is not readable (unexpected content).`);
  const { templateVersion, paths, ...answers } = json;
  const invalid = unsafeAnswers(answers);
  if (raw.includes('@')) invalid.push('"@"');
  if (invalid.length) throw new Refusal(`${MANIFEST} has invalid or missing values:`, invalid);
  const current = new Set(templateFiles);
  const unsafe = Object.keys(json.paths).filter((rel) => isAbsolute(rel) || rel.split('/').includes('..')
    || !(current.has(rel) || OWNED.some((pattern) => pattern.test(rel))));
  if (unsafe.length) throw new Refusal(`${MANIFEST} names invalid paths (absolute, with "..", or not the pipeline's own):`, unsafe);
  return json;
}

function withBlock(text, answers) {
  const block = claudeBlock(answers);
  if (text === null) return `${block}\n`;
  const begin = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (begin < 0 && end < 0) return `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}\n${block}\n`;
  if (begin < 0 || end < begin) throw new Refusal(`${CLAUDE} has an incomplete marker (${BEGIN} … ${END}).`);
  return `${text.slice(0, begin)}${block}${text.slice(end + END.length)}`;
}

function claudeBlock({ ticketSystem, changeMode, profile, baseBranch, github }) {
  const tickets = ticketSystem === 'github-issues'
    ? `GitHub Issues of \`${github.owner}/${github.repo}\``
    : 'ticket files in `tickets/`, one per ticket branch';
  const mode = changeMode === 'pull-request'
    ? `pull request into \`${github.owner}/${github.repo}\``
    : 'own branch, no push; the human merges';
  return [
    BEGIN,
    '## Agentic pipeline',
    '',
    `This project uses the agentic pipeline (\`${SOURCE}\`): skill \`.claude/skills/agentic-pipeline/\` (\`/agentic-pipeline\`), settings in \`.claude/agentic-pipeline.json\`. \`npx ${SOURCE} update\` overwrites the vendored files and this block; change them in agent-pipeline.`,
    '',
    `- Ticket system: ${tickets}`,
    `- Change mode: ${mode}`,
    `- Profile: \`${profile}\``,
    `- Base branch: \`${baseBranch}\``,
    END,
  ].join('\n');
}

// Owner and repository of a github.com remote URL, or null.
export function parseGitHubOrigin(url) {
  const patterns = [
    /^https:\/\/(?:[^@/]+@)?github\.com\/([^/@]+)\/([^/@]+?)(?:\.git)?\/?$/,
    /^(?:ssh:\/\/)?git@github\.com[:/]([^/@]+)\/([^/@]+?)(?:\.git)?\/?$/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(url);
    if (match) return { owner: match[1], repo: match[2] };
  }
  return null;
}

async function pickBaseBranch(dir, current) {
  const prefix = 'refs/remotes/origin/';
  const branches = git(dir, 'for-each-ref', '--format=%(refname)', prefix)
    .split('\n').filter(Boolean).map((ref) => ref.slice(prefix.length)).filter((branch) => branch !== 'HEAD');
  if (!branches.length) throw new Refusal('No origin branches; run git fetch.');
  const head = gitRun(dir, 'symbolic-ref', '-q', `${prefix}HEAD`).stdout.trim().slice(prefix.length);
  branches.sort((a, b) => (b === head) - (a === head));
  if (current && branches.includes(current)) {
    return pickCurrentFirst(Object.fromEntries(branches.map((branch) => [branch, branch])), 'Base branch', current);
  }
  return (await pick(branches, 'Base branch'))[0];
}

// The top folder of the git repository holding `cwd`; refuses anything else.
function openProject(cwd) {
  const top = gitRun(cwd, 'rev-parse', '--show-toplevel');
  if (top.status !== 0) throw new Refusal(`Not inside a git repository: ${cwd}`);
  const dir = realpathSync(top.stdout.trim());
  if (lstatOrNull(join(dir, '.git'))?.isFile()) {
    throw new Refusal(`${dir} is a linked worktree; run the installer in the main repository.`);
  }
  return dir;
}

// Names of the answers that are missing or unsafe to write into CLAUDE.md and
// into the commands of the board files.
function unsafeAnswers({ ticketSystem, changeMode, baseBranch, github = {} }) {
  const unsafe = [];
  if (!/^[A-Za-z0-9._/-]+$/.test(baseBranch) || gitRun(PACKAGE, 'check-ref-format', '--branch', baseBranch).status !== 0) {
    unsafe.push(`baseBranch: ${baseBranch}`);
  }
  const required = ticketSystem === 'github-issues' || changeMode === 'pull-request';
  const patterns = { owner: /^[A-Za-z0-9-]+$/, repo: /^[A-Za-z0-9._-]+$/ };
  for (const key of GITHUB_KEYS) {
    const value = github[key];
    if (value === undefined ? required : !patterns[key].test(value) || /^\.+$/.test(value)) {
      unsafe.push(`github.${key}: ${value ?? '(missing)'}`);
    }
  }
  return unsafe;
}

function compareVersions(a, b) {
  const [pa, pb] = [a, b].map((v) => SEMVER.exec(v).slice(1).map(Number));
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

const withoutUserinfo = (url) => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, '$1');

function originUrl(dir) {
  const result = gitRun(dir, 'remote', 'get-url', 'origin');
  if (result.status !== 0) throw new Refusal('The project has no remote "origin".');
  return result.stdout.trim();
}

// Refuses symbolic links on the paths and their parent folders.
function checkLinks(dir, paths) {
  const links = new Set();
  for (const rel of paths) {
    const parts = rel.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const sub = parts.slice(0, i).join('/');
      const stat = lstatOrNull(join(dir, sub));
      if (!stat) break;
      if (stat.isSymbolicLink()) {
        links.add(sub);
        break;
      }
    }
  }
  if (links.size) throw new Refusal('Symbolic links on paths that would be written:', [...links]);
}

function checkPending(dir, paths) {
  const result = git(dir, '--literal-pathspecs', 'status', '--porcelain=v1', '-uall', '--', ...paths);
  if (result) throw new Refusal('Uncommitted changes on paths that would be written:', result.split('\n'));
}

function checkIgnored(dir, paths) {
  const result = gitRun(dir, 'check-ignore', '--', ...paths);
  if (result.status === 1) return;
  if (result.status !== 0) throw new Error(`git check-ignore failed in ${dir}: ${result.stderr}`);
  throw new Refusal('Paths matched by .gitignore that would be written:', result.stdout.trim().split('\n'));
}

// Refuses folders on the paths that hold ignored files, which removing the
// folder would destroy without a trace in git.
function checkIgnoredInside(dir, paths) {
  const folders = paths.filter((rel) => lstatOrNull(join(dir, rel))?.isDirectory());
  if (!folders.length) return;
  const ignored = git(dir, '--literal-pathspecs', 'ls-files', '-o', '-i', '--exclude-standard', '--', ...folders);
  if (ignored) throw new Refusal('Folders with files matched by .gitignore that would be removed:', ignored.split('\n'));
}

function isUnchanged(dir, rel, expected) {
  const stat = lstatOrNull(join(dir, rel));
  return Boolean(stat?.isFile()) && hash(readFileSync(join(dir, rel))) === expected;
}

async function pick(lines, prompt) {
  if (!lines.length) throw new Refusal(`Nothing to choose (${prompt}); nothing changed.`);
  const picked = await choose(prompt, lines);
  if (!picked) throw new Refusal(`Selection cancelled (${prompt}); nothing changed.`);
  return picked.map((i) => lines[i]);
}

async function pickKey(choices, prompt, current) {
  if (current !== undefined) return pickCurrentFirst(choices, prompt, current);
  const [line] = await pick(Object.values(choices), prompt);
  return Object.keys(choices).find((key) => choices[key] === line);
}

// Puts the current answer first and marks it, so Enter keeps it.
async function pickCurrentFirst(choices, prompt, current) {
  const keys = Object.keys(choices).sort((a, b) => (b === current) - (a === current));
  const lines = keys.map((key) => (key === current ? `${choices[key]} [current]` : choices[key]));
  const [line] = await pick(lines, prompt);
  return keys[lines.indexOf(line)];
}

function gitRun(cwd, ...args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', shell: false });
}

function git(cwd, ...args) {
  const result = gitRun(cwd, ...args);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${result.stderr}`);
  return result.stdout.trim();
}

function onPath(tool) {
  return (process.env.PATH ?? '').split(delimiter).some((dir) => {
    if (dir === '') return false;
    return [tool, `${tool}.exe`].some((name) => {
      try {
        return statSync(join(dir, name)).isFile();
      } catch {
        return false;
      }
    });
  });
}

function listFiles(root, prefix = '') {
  return readdirSync(join(root, prefix), { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? listFiles(root, rel) : [rel];
  }).sort();
}

function lstatOrNull(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

const hash = (buffer) => `sha256:${createHash('sha256').update(buffer).digest('hex')}`;

function printList(title, paths) {
  if (!paths.length) return;
  console.log(`  ${title}:`);
  for (const rel of paths) console.log(`    ${rel}`);
}
