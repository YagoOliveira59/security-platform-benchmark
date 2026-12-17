#!/usr/bin/env node
// Scores the engine's output (results/) against the blind labels (labels/) and checks the floors
// (floors.json). Plain Node, no dependencies.
//
//   node score.mjs              tables and every disagreement
//   node score.mjs --check      the same, and exit 1 below a floor or on an inconsistent file
//   node score.mjs --markdown   the results tables of the README
//
// The arithmetic is the private repository's measure-recall.ts (app suite) and measure-iac.ts
// (iac suite), copied rule for rule.
import { readFileSync } from 'node:fs';

const CHECK = process.argv.includes('--check');
const MARKDOWN = process.argv.includes('--markdown');
const GAP = new Set(['AUSENTE', 'PARCIAL']);
const CLEAN = new Set(['IMPLEMENTADO', 'NAO_APLICAVEL']);

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const corpus = read('./corpus.json');
const floors = read('./floors.json');
const problems = [];
const pct = (n, d) => (d === 0 ? 'n/a' : `${Math.round((100 * n) / d)}%`);

function consistency(project, labels, result) {
  if (result.project !== project.id) problems.push(`${project.id}: results file names project ${result.project}`);
  if (result.commit !== project.commit) problems.push(`${project.id}: results were produced at ${result.commit}, corpus pins ${project.commit}`);
  if (labels.commit && !project.commit.startsWith(labels.commit) && !labels.commit.startsWith(project.commit.slice(0, 7))) {
    problems.push(`${project.id}: labels name commit ${labels.commit}, corpus pins ${project.commit}`);
  }
}

// ---------- app suite: one label per control, the engine's status for that control ----------
function scoreApp(labels, statusOf) {
  const s = { gaps: 0, detected: 0, exact: 0, clean: 0, falseAlarms: 0, falseClean: 0, abstentions: 0, disagreements: [] };
  for (const { control, status: expected } of labels) {
    const actual = statusOf(control);
    if (actual === 'EVIDENCIA_INSUFICIENTE') s.abstentions++;
    if (GAP.has(expected)) {
      s.gaps++;
      if (GAP.has(actual)) {
        s.detected++;
        if (actual === expected) s.exact++;
        else s.disagreements.push(['GRADE', control, expected, actual, 'gap found, other grade']);
      } else if (actual === 'EVIDENCIA_INSUFICIENTE') {
        s.disagreements.push(['ABSTAIN', control, expected, actual, 'gap not found; the engine abstained']);
      } else {
        if (CLEAN.has(actual)) s.falseClean++;
        s.disagreements.push(['MISS', control, expected, actual, CLEAN.has(actual) ? 'gap called clean (false clean)' : 'gap not found']);
      }
    } else {
      s.clean++;
      if (GAP.has(actual)) {
        s.falseAlarms++;
        s.disagreements.push(['FALSE ALARM', control, expected, actual, 'gap reported on a control in place or not applicable']);
      } else if (actual === 'EVIDENCIA_INSUFICIENTE') {
        s.disagreements.push(['ABSTAIN', control, expected, actual, 'the engine abstained']);
      } else if (actual === 'NAO_ASSESSADO') {
        s.disagreements.push(['NOT ASSESSED', control, expected, actual, 'control not assessed']);
      } else if ((actual === 'NAO_APLICAVEL') !== (expected === 'NAO_APLICAVEL')) {
        s.disagreements.push(['APPLICABILITY', control, expected, actual, 'neither is a gap; applicability differs']);
      }
    }
  }
  return s;
}

const app = [];
for (const project of corpus.filter((p) => p.suite === 'app')) {
  const labelFile = read(`./labels/${project.id}.json`);
  const result = read(`./results/${project.id}.json`);
  consistency(project, labelFile, result);
  // dynamicOnly and sarifOnly labels grade controls no static rule covers: listed, not counted.
  const labels = labelFile.expect.filter((l) => !l.dynamicOnly && !l.sarifOnly);
  const apart = labelFile.expect.filter((l) => l.dynamicOnly || l.sarifOnly);
  const statusOf = (control) => result.assessments.find((a) => a.controlId === control)?.status ?? 'NAO_ASSESSADO';
  const s = scoreApp(labels, statusOf);
  const ref = scoreApp(labels, (control) => result.referenceWithoutSource?.statuses?.[control] ?? 'NAO_ASSESSADO');
  const silentZeros = result.silentZeros ?? [];
  const floor = floors[project.id] ?? {};
  const failures = [];
  const recall = s.gaps === 0 ? 0 : s.detected / s.gaps;
  const precision = s.detected + s.falseAlarms === 0 ? 0 : s.detected / (s.detected + s.falseAlarms);
  if (floor.minDetectionRecall !== undefined && recall < floor.minDetectionRecall) failures.push(`detection ${(100 * recall).toFixed(1)}% < ${(100 * floor.minDetectionRecall).toFixed(1)}%`);
  if (floor.minPrecision !== undefined && precision < floor.minPrecision) failures.push(`precision ${(100 * precision).toFixed(1)}% < ${(100 * floor.minPrecision).toFixed(1)}%`);
  if (floor.maxFalseAlarms !== undefined && s.falseAlarms > floor.maxFalseAlarms) failures.push(`${s.falseAlarms} false alarms > ${floor.maxFalseAlarms}`);
  if (floor.maxFalseClean !== undefined && s.falseClean > floor.maxFalseClean) failures.push(`${s.falseClean} false clean > ${floor.maxFalseClean}`);
  if (floor.maxSilentZero !== undefined && silentZeros.length > floor.maxSilentZero) failures.push(`${silentZeros.length} silent zeros > ${floor.maxSilentZero}`);
  problems.push(...failures.map((f) => `${project.id}: ${f}`));
  app.push({ project, labels, apart, s, ref, silentZeros, failures });
}

// ---------- iac suite: the rule RULE-IAC-<control> grades the scanners' findings ----------
const iac = [];
for (const project of corpus.filter((p) => p.suite === 'iac')) {
  const labelFile = read(`./labels/${project.id}.json`);
  const result = read(`./results/${project.id}.json`);
  consistency(project, labelFile, result);
  const c = { gaps: 0, detected: 0, exact: 0, insufficient: 0, noRule: 0, misses: 0, clean: 0, falseAlarms: 0, disagreements: [] };
  for (const label of labelFile.expect) {
    const assessment = result.assessments.find((a) => a.explanation.appliedRule === `RULE-IAC-${label.control}`);
    const graded = assessment?.status ?? 'NO RULE';
    if (GAP.has(label.status)) {
      c.gaps++;
      if (!assessment) (c.noRule++, c.disagreements.push(['NO RULE', label.control, label.status, graded, 'no curated check maps to the control']));
      else if (GAP.has(graded)) {
        c.detected++;
        if (graded === label.status) c.exact++;
        else c.disagreements.push(['GRADE', label.control, label.status, graded, 'gap found, other grade']);
      } else if (graded === 'EVIDENCIA_INSUFICIENTE') (c.insufficient++, c.disagreements.push(['INSUFFICIENT', label.control, label.status, graded, 'no mapped check fired']));
      else (c.misses++, c.disagreements.push(['MISS', label.control, label.status, graded, 'gap called clean']));
    } else {
      c.clean++;
      if (assessment && GAP.has(graded)) (c.falseAlarms++, c.disagreements.push(['FALSE ALARM', label.control, label.status, graded, 'gap reported on a clean label']));
    }
  }
  // A control the engine grades but the labels never mention could hide a false alarm nobody sees.
  const mentioned = new Set([...labelFile.expect, ...(labelFile.unlabeled ?? [])].map((entry) => (typeof entry === 'string' ? entry : entry.control)));
  const unmentioned = result.assessments.filter((a) => a.explanation.appliedRule.startsWith('RULE-IAC-') && !mentioned.has(a.controlId));
  const floor = floors[project.id] ?? {};
  const failures = [];
  if (floor.minDetected !== undefined && c.detected < floor.minDetected) failures.push(`detected ${c.detected} < ${floor.minDetected}`);
  if (floor.maxFalseAlarms !== undefined && c.falseAlarms > floor.maxFalseAlarms) failures.push(`false alarms ${c.falseAlarms} > ${floor.maxFalseAlarms}`);
  if (floor.maxMisses !== undefined && c.misses > floor.maxMisses) failures.push(`misses ${c.misses} > ${floor.maxMisses}`);
  failures.push(...unmentioned.map((a) => `${a.controlId} is graded but missing from the labels`));
  problems.push(...failures.map((f) => `${project.id}: ${f}`));
  iac.push({ project, c, failures });
}

// ---------- report ----------
const verdict = (failures) => (failures.length === 0 ? 'pass' : 'FAIL');
if (MARKDOWN) {
  console.log('| App | Gap detection | Exact grade | Precision | False clean | Abstained | Without reading code | Floor |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const { project, s, ref, failures } of app) {
    console.log(
      `| ${project.name} | ${pct(s.detected, s.gaps)} (${s.detected} of ${s.gaps}) | ${pct(s.exact, s.gaps)} | ${pct(s.detected, s.detected + s.falseAlarms)} (${s.falseAlarms} false alarms) | ${s.falseClean} | ${s.abstentions} | ${pct(ref.detected, ref.gaps)} | ${verdict(failures)} |`
    );
  }
  console.log('');
  console.log('| Infrastructure as code | Labeled gaps | Detected | No check fired | No mapped check | Clean labels | False alarms | Floor |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const { project, c, failures } of iac) {
    console.log(`| ${project.name} | ${c.gaps} | ${c.detected} (${pct(c.detected, c.gaps)}) | ${c.insufficient} | ${c.noRule} | ${c.clean} | ${c.falseAlarms} | ${verdict(failures)} |`);
  }
} else {
  console.log('App suite: the engine reading source code, scored per control against blind labels\n');
  for (const { project, labels, apart, s, ref, silentZeros, failures } of app) {
    console.log(`${project.name} (${project.commit.slice(0, 7)}), ${labels.length} labels counted${apart.length ? `, ${apart.length} listed apart (dynamic or SARIF only)` : ''}`);
    console.log(`  detection ${pct(s.detected, s.gaps)} (${s.detected}/${s.gaps}) · exact grade ${pct(s.exact, s.gaps)} · precision ${pct(s.detected, s.detected + s.falseAlarms)} (${s.falseAlarms} false alarms of ${s.clean} clean labels)`);
    console.log(`  false clean ${s.falseClean} · abstained ${s.abstentions} · silent zeros ${silentZeros.length} · floor: ${verdict(failures)}${failures.length ? ` (${failures.join('; ')})` : ''}`);
    console.log(`  without reading source code: detection ${pct(ref.detected, ref.gaps)}, exact grade ${pct(ref.exact, ref.gaps)}`);
    for (const [kind, control, expected, actual, note] of s.disagreements) console.log(`    ${kind.padEnd(13)} ${control.padEnd(22)} label ${expected.padEnd(22)} engine ${actual.padEnd(22)} ${note}`);
    console.log('');
  }
  console.log('IaC suite: Trivy and KICS findings graded per control by the engine, against blind labels\n');
  for (const { project, c, failures } of iac) {
    console.log(`${project.name} (${project.commit.slice(0, 7)}), ${c.gaps} labeled gaps, ${c.clean} clean labels`);
    console.log(`  detected ${c.detected} (${pct(c.detected, c.gaps)}) · exact ${c.exact} · no check fired ${c.insufficient} · no mapped check ${c.noRule} · misses ${c.misses} · false alarms ${c.falseAlarms} · floor: ${verdict(failures)}${failures.length ? ` (${failures.join('; ')})` : ''}`);
    for (const [kind, control, expected, actual, note] of c.disagreements) console.log(`    ${kind.padEnd(13)} ${control.padEnd(22)} label ${expected.padEnd(22)} engine ${actual.padEnd(22)} ${note}`);
    console.log('');
  }
}

if (problems.length > 0) {
  console.error(`${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  if (CHECK) process.exit(1);
} else if (CHECK && !MARKDOWN) {
  console.log('Every floor holds and every file is consistent.');
}
