#!/usr/bin/env node
// Runs the installer without a terminal and answers its plain numbered menus.
// Usage: drive.mjs <install> <rules.json> [installer args...]
// Rules: [{ "when": "<regex>", "pick": ["<regex>", ...] } | { "when": "<regex>", "cancel": true }]
// The first rule whose `when` matches any menu line decides: the numbers of
// the lines matching one of its `pick` patterns are answered (only the first
// in a single-choice menu), or the menu is cancelled with an empty answer.
// Without a matching rule or line it also answers empty. Prints
// { status, stdout, stderr, calls } as JSON; one call per menu.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [install, rulesFile, ...args] = process.argv.slice(2);
const rules = JSON.parse(readFileSync(rulesFile, 'utf8'));
const regex = (source) => new RegExp(source, 'i');
const child = spawn(process.execPath, [install, ...args], { stdio: 'pipe' });
const calls = [];
let stdout = '';
let stderr = '';
let pending = '';

child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
child.stdout.setEncoding('utf8').on('data', (chunk) => {
  stdout += chunk;
  pending += chunk;
  if (!pending.endsWith('> ')) return;
  const lines = [...pending.matchAll(/^ {2}(\d+)\) (.*)$/gm)].map((match) => match[2]);
  const multi = pending.includes('Numbers,');
  pending = '';
  const rule = rules.find((r) => lines.some((line) => regex(r.when).test(line)));
  let numbers = rule && !rule.cancel
    ? lines.flatMap((line, i) => (rule.pick.some((p) => regex(p).test(line)) ? [i + 1] : []))
    : [];
  if (!multi) numbers = numbers.slice(0, 1);
  const outcome = !rule ? 'no-rule' : rule.cancel ? 'cancel' : numbers.length ? 'picked' : 'no-match';
  calls.push({ lines, outcome, picked: numbers.map((n) => lines[n - 1]) });
  child.stdin.write(`${numbers.join(' ')}\n`);
});
child.on('close', (status) => {
  process.stdout.write(JSON.stringify({ status, stdout, stderr, calls }));
});
