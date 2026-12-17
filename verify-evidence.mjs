#!/usr/bin/env node
// Checks that every file:line the labels cite, and every file:line the engine's output points at,
// exists in the project at its pinned commit. Each project is fetched from its own repository at
// that commit (one shallow fetch, nothing installed or run).
//
//   node verify-evidence.mjs                   fetch into .corpus/ and check
//   node verify-evidence.mjs --corpus <dir>    use checkouts already at <dir>/<id>
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const corpusArg = process.argv.indexOf('--corpus');
const root = corpusArg > -1 ? resolve(process.argv[corpusArg + 1]) : join(dirname(fileURLToPath(import.meta.url)), '.corpus');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function checkout(project) {
  const dir = join(root, project.id);
  if (existsSync(join(dir, '.git')) && git(dir, 'rev-parse', 'HEAD') === project.commit) return dir;
  if (corpusArg > -1) throw new Error(`${project.id}: ${dir} is not at ${project.commit}`);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, '.git'))) {
    git(dir, 'init', '--quiet');
    git(dir, 'remote', 'add', 'origin', project.repo);
  }
  git(dir, 'fetch', '--quiet', '--depth', '1', 'origin', project.commit);
  git(dir, 'checkout', '--quiet', '--force', 'FETCH_HEAD');
  return dir;
}

const lineCounts = new Map();
function lines(file) {
  if (!lineCounts.has(file)) lineCounts.set(file, readFileSync(file, 'utf8').split('\n').length);
  return lineCounts.get(file);
}

/** `path`, `path:line` or `path:line:column`, looked up from the repository root and, for IaC, each scanned folder. */
function exists(dir, bases, reference) {
  const match = /^(.+?)(?::(\d+))?(?::\d+)?$/.exec(reference);
  const [, file, line] = match;
  for (const base of bases) {
    const full = join(dir, base, ...file.split('/'));
    if (!existsSync(full)) continue;
    if (line === undefined || Number(line) <= lines(full)) return true;
  }
  return false;
}

let checked = 0;
const missing = [];
for (const project of read('./corpus.json')) {
  const dir = checkout(project);
  const scopes = [].concat(project.scope ?? []);
  const bases = ['', ...scopes];
  const labels = read(`./labels/${project.id}.json`);
  for (const label of labels.expect) {
    for (const reference of label.evidence ?? []) {
      checked++;
      if (!exists(dir, [''], reference)) missing.push(`${project.id} label ${label.control}: ${reference}`);
    }
  }
  const result = read(`./results/${project.id}.json`);
  for (const assessment of result.assessments) {
    for (const evidence of assessment.explanation.contributingEvidences ?? []) {
      for (const part of String(evidence.location ?? '').split(' & ')) {
        const reference = part.trim();
        // Project-wide evidence and the scanners' own files name no single place in the code.
        if (!reference || reference.startsWith('(') || reference.startsWith('.security/')) continue;
        checked++;
        if (!exists(dir, bases, reference)) missing.push(`${project.id} result ${assessment.controlId}: ${reference}`);
      }
    }
  }
  console.log(`${project.id}: checked at ${project.commit.slice(0, 7)}`);
}

console.log(`\n${checked} references checked, ${missing.length} missing`);
if (missing.length > 0) {
  for (const entry of missing) console.error(`  - ${entry}`);
  process.exit(1);
}
