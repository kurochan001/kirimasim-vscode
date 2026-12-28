// Text shown to people: summaries of runs, the trace table and the details of an item.
// Values from result files are always shown as plain text (ENV-07, ENV-09).

import { ANALYSES, analysisDetail, analysisFields, analysisRow } from './analyses';
import { attemptLabel, attemptStatus, regressionParts } from './attempts';
import { designLines } from './design';
import { attemptEvidence, simulatorError } from './evidence';
import { isObject } from './protocol';
import { shellWords, Translate } from './text';
import { logText, processState } from './records';
import { changeText, givenText, isControl, isGiven, seconds } from './spiceControl';
import { recordedMeasures } from './spiceMeasures';
import { entry, str, table } from './tables';

/** Exit codes the specification gives for each overall formal verdict (IO-03). */
export const FORMAL_EXIT: { [status: string]: number } = {
  BOUNDED_SAFE: 0, COVERED: 0, FAILED: 1, INCONSISTENT: 2, INCONCLUSIVE: 4,
};

/**
 * The native checker's trace as a table of samples. Rows are samples, never times (MAP-03).
 * Keep the heading as the field name. A translated one cannot line up with the rows, as the width
 * of a full-width character depends on the editor font.
 */
export function traceTable(trace: unknown, t: Translate, signals?: unknown): string[] {
  if (!Array.isArray(trace) || !trace.length || !trace.every(isObject)) {
    return [t('(no trace)')];
  }
  const rows = trace as Array<{ [name: string]: unknown }>;
  const names = Object.keys(rows[0]);
  const range = (name: string) => {
    const signal = isObject(signals) && isObject(signals[name]) ? signals[name] : undefined;
    return signal && Number(signal.width) > 1 ? `[${str(signal.left)}:${str(signal.right)}]` : '';
  };
  return table(['sample', ...names.map((name) => name + range(name))],
    rows.map((row, index) => [String(index), ...names.map((n) => bits(row[n]))]));
}

/** A vector of up to eight bits as its digits, and a wider one in hexadecimal. The heading has its range. */
function bits(value: unknown): string {
  return typeof value === 'string' && value.length > 8 && /^[01]+$/.test(value)
    ? `'h${BigInt('0b' + value).toString(16).toUpperCase().padStart(Math.ceil(value.length / 4), '0')}` : str(value);
}

/** What the evidence of the native checker needs besides the values at its samples. */
export function momentLines(detail: Fields, t: Translate): string[] {
  const list = (value: unknown) => Array.isArray(value) ? value.filter(isObject) : [];
  const pulsed = (p: Fields) => p.bit === undefined ? str(p.input) : t('{0} (bit {1}, counted from 0 at the right)', str(p.input), str(p.bit));
  const lines = [
    ...list(detail.resetPulses).map((p) => p.moment === undefined
      ? t('{0} changes for a moment before sample {1}.', pulsed(p), str(p.sample))
      : t('{0} changes for a moment before sample {1} (moment {2}).', pulsed(p), str(p.sample), str(p.moment))),
    ...list(detail.unknownReads).map((r) => readLine(r, t)),
  ];
  if (list(detail.trace).some((row) => Object.values(row).some((value) => typeof value === 'string' && value.includes('z')))) {
    lines.unshift(t('A z stands for a bit of an inout port that the design itself drives at this sample.'));
  }
  if (Array.isArray(detail.highClocks)) {
    lines.push(t('These clocks have no edge and are 1 all the time: {0}.', detail.highClocks.map(str).join(', ')));
  }
  if (detail.mayBeCanceled === true) {
    lines.push(t('The "disable iff" condition needs several signals at once. Some order of their changes could cancel this check for a moment.'));
  }
  if (detail.balancedClocks === true) {
    lines.push(t('This needs hardware in which the edge of a clock from a register comes together with the edge of its source. A simulator does not show such a path.'));
  }
  if (isObject(detail.simulationEnds)) {
    const { call, place, sample } = detail.simulationEnds;
    lines.push(t('A simulation of this path ends before it shows the target: {0} at {1} runs at sample {2}.', str(call), str(place), str(sample)));
  }
  return lines;
}

/** One value or order that the checker chose for the evidence. */
function readLine(r: Fields, t: Translate): string {
  const at = str(r.sample);
  if (r.call !== undefined) {
    const parts = [str(r.function), str(r.call), at, bits(r.value)];
    return r.argument === undefined
      ? r.combinational ? t('The C function {0}, called at {1} before sample {2}, has to return {3}.', ...parts)
        : t('The C function {0}, called at {1} after sample {2}, has to return {3}.', ...parts)
      : r.combinational ? t('The C function {0}, called at {1} before sample {2}, has to write {3} to {4}.', ...parts, str(r.argument))
        : t('The C function {0}, called at {1} after sample {2}, has to write {3} to {4}.', ...parts, str(r.argument));
  }
  return r.memory !== undefined ? t('Sample {0} reads {1} outside its range. The checker chose the value.', at, str(r.memory))
    : r.literal !== undefined ? t('Sample {0} needs a value for the X bits at {1}. The checker chose it.', at, str(r.literal))
    : r.lastWriter !== undefined ? t('After sample {0} two processes assign the same bits. The one at {1} has to run last.', at, str(r.lastWriter))
    : r.beforeStart !== undefined ? t('At sample {0} the function at {1} reads a value from before the first sample. The checker chose it.', at, str(r.beforeStart))
    : r.comparison !== undefined ? t('At sample {0} a value in the comparison at {1} can still be X. The checker chose the result.', at, str(r.comparison))
    : r.held !== undefined ? t('At sample {0} no path assigns {1}. The checker chose the value it keeps.', at, str(r.held))
    : r.floating !== undefined ? t('At sample {0} all drivers of {1} are Z for some bit. The checker chose the value.', at, str(r.floating))
    : r.conflict !== undefined ? t('At sample {0} two drivers of {1} differ in some bit. The checker chose the value.', at, str(r.conflict))
    : r.readBeforeChange !== undefined ? t('After sample {0} a process at a clock from a register reads {1}. It has to get the value from before the edge.', at, str(r.readBeforeChange))
    : r.readAfterChange !== undefined ? t('After sample {0} a process at a clock from a register reads {1}. It has to get the value from after the edge.', at, str(r.readAfterChange))
    : r.glitch !== undefined ? t('At sample {0} one source of the clock {1} ends its pulse while another begins. An edge has to come between them.', at, str(r.glitch))
      : t('At sample {0} one source of the clock {1} ends its pulse while another begins. No edge may come between them.', at, str(r.noGlitch));
}

/** What the verdicts of the native checker depend on besides the assumptions, and what they leave out. */
function conditionFields(value: unknown, t: Translate): Array<[string, string]> {
  const conditions = isObject(value) ? value : {};
  const names = (key: string) => Array.isArray(conditions[key]) ? (conditions[key] as unknown[]).map(str).join(', ') : '';
  const pairs = (key: string) => isObject(conditions[key]) ? Object.entries(conditions[key]) : [];
  const periods = Array.isArray(conditions.periods) ? conditions.periods.filter(isObject) : [];
  const rows: Array<[string, string]> = [
    [t('Not checked'), names('skipped')],
    [t('Can have any value'), names('free')],
    [t('Keep one value for the whole run'), names('stable')],
    [t('Fixed clock periods'), periods.map((p) => p.phase === undefined ? t('{0} every {1}', str(p.clock), str(p.period))
      : t('{0} every {1}, with a rising edge at {2}', str(p.clock), str(p.period), str(p.phase))).join(', ')],
    [t('C functions whose code was not read'), pairs('imported').map(([, declaration]) => str(declaration)).join(', ')],
    [t('Keep their value on some path of an always_comb'), pairs('incomplete').map(([name, place]) => `${name} (${str(place)})`).join(', ')],
    [t('Checked at the samples only, not between them'), names('combinational')],
    [t('Delays in the RTL'), conditions.delays === undefined ? '' : conditions.delays === 'ignored' ? t('ignored') : str(conditions.delays)],
  ];
  return rows.filter(([, text]) => text);
}

/** Warnings of a formal report about what all its verdicts cover. */
const CONDITION_WARNINGS = ['CONDITION_UNREADABLE', 'UNKNOWN_ENTRY'];

/** Whether a formal report has conditions that this version cannot show. Its verdicts may then cover less than they seem to. */
export function conditionsUnclear(opened: Fields): boolean {
  return Array.isArray(opened.warnings) && opened.warnings.some((w) => isObject(w) && CONDITION_WARNINGS.includes(str(w.code)));
}

/** The replays the reader confirmed. Only these give a sample a time (MAP-03). */
function replayLines(replays: unknown, t: Translate): string[] {
  const lines: string[] = [];
  for (const replay of Array.isArray(replays) ? replays.filter(isObject) : []) {
    const samples = Array.isArray(replay.samples) ? replay.samples.filter(isObject) : [];
    const values = samples.map((s) => (isObject(s.values) ? s.values : {}));
    const names = Object.keys(values[0] ?? {});
    lines.push('', t('Replay of the {0} witness on the original DUT: sample {1} is the rising edge at {2}.',
      str(replay.backend), str(replay.sample), str(replay.time)),
      t('Each row holds the values just before its edge. These times belong only to this replay.'),
      t('Waveform  {0}', str(replay.waveform)), '',
      ...table(['sample', 'time', 'tick', ...names], samples.map((s, i) =>
        [str(s.sample), str(s.time), str(s.tick), ...names.map((n) => bits(values[i][n]))])));
  }
  return lines;
}

/** What each checker said about a UNR point, with its own status and sample number. */
function checkerLines(detail: Fields, t: Translate): string[] {
  const lines = Object.entries(isObject(detail.backends) ? detail.backends : {}).map(([name, answer]) =>
    t('Checker {0}: {1}', name, Object.entries(isObject(answer) ? answer : {}).map(([k, v]) => `${k} ${str(v)}`).join(' · ')));
  for (const notice of Array.isArray(detail.notices) ? detail.notices.filter(isObject) : []) {
    lines.push(t('Notice from {0}: {1} ({2})', str(notice.backend), str(notice.verdict), str(notice.reason)));
  }
  return lines;
}

/** A coverage file number is local to the producer's source table (MAP-01). */
export function coveragePosition(source: unknown, t: Translate, file?: unknown): string {
  if (!Array.isArray(source)) {
    return t('Coverage position unavailable');
  }
  if (typeof file === 'string' && file) {
    if (String(source[1]) === '0') {
      return t('Reported source {0} (line unavailable)', file);
    }
    if (String(source[2]) === '0') {
      return t('Reported source {0}, line {1} (byte column unavailable)', file, str(source[1]));
    }
    return t('Reported source {0}, line {1}, byte column {2}', file, str(source[1]), str(source[2]));
  }
  const raw = str(source);
  if (String(source[1]) === '0') {
    return t('Coverage position {0} (line unavailable)', raw);
  }
  if (String(source[2]) === '0') {
    return t('Coverage position {0} (line {1}, byte column unavailable)', raw, str(source[1]));
  }
  return t('Coverage position {0} (file number, one-based line, one-based UTF-8 byte column)', raw);
}

/** Why a coverage row opens no RTL, or undefined when Go to Source can check a recorded input. */
export function sourceIssue(item: Record<string, unknown>, t: Translate): string | undefined {
  if (item.coverageSource) {
    return undefined;
  }
  if (typeof item.sourceFile !== 'string') {
    return t('The result has no source table, so no file is opened (MAP-01).');
  }
  if (!item.sourceFile) {
    return t('The source file is outside the coverage root, so the result does not name it (MAP-01).');
  }
  if (item.sourceRepeated) {
    return t('The source table uses this name more than once, so the position is ambiguous (MAP-01).');
  }
  if (Array.isArray(item.source) && String(item.source[1]) === '0') {
    return t('The result gives no line, so no file is opened (MAP-02).');
  }
  return t('This file is not a checked input of the recorded run, so it is not opened (MAP-01).');
}

/** The position of a coverage row, and what Go to Source does with it when the result names files. */
function sourceLines(detail: Fields, t: Translate): string[] {
  const position = coveragePosition(detail.source, t, detail.sourceFile);
  return detail.sourceFile === undefined ? [position]
    : [position, sourceIssue(detail, t) ?? t('Go to Source checks the simulated file against its recorded SHA-256 before opening.')];
}

export function coverageAssociation(verified: boolean, t: Translate): string {
  return verified ? t('The coverage file matches the SHA-256 in the simulation result.')
    : t('The simulation result has no coverage hash. The association is unverified.');
}

function duplicateCoverage(first: string, t: Translate): string {
  return t('Same file as {0}. Only the first reference is used.', first);
}

/** What the summary of kirimasim-uvm-template and its parts do not agree on. The parts are the evidence. */
function partWarning(issue: Fields, t: Translate): string | undefined {
  const part = str(issue.part);
  switch (issue.code) {
    case 'PART_MISSING':
      return t('The part {0} is missing. summary.json names it.', part);
    case 'PART_UNREADABLE':
      return t('The part {0} cannot be read. {1} in {2}', part, str(issue.reason), str(issue.path));
    case 'PART_NOT_LISTED':
      return t('The part {0} is there, but summary.json does not name it.', part);
    case 'FIGURE_OMITTED':
      return t('Cannot show {0} from summary.json. It is malformed or too large.', str(issue.field));
    case 'SUMMARY_MISMATCH':
      return t('{0} of {1}: summary.json says {2}, but the results say {3}.', str(issue.field), part, logText(str(issue.recorded)), logText(str(issue.found)));
    default:
      return undefined;
  }
}

function regressionWarning(issue: Fields, t: Translate): string {
  const message = lineWarning(issue, t);
  return issue.part === undefined ? message : `${str(issue.part)}: ${message}`;
}

function lineWarning(issue: Fields, t: Translate): string {
  if (issue.code === 'REPLAY_MISMATCH') {
    return t('Line {0} of results.jsonl was excluded because the item, test and seed did not match the replay selection.', str(issue.line));
  }
  if (issue.code === 'DUPLICATE_ATTEMPT' && typeof issue.firstLine === 'number') {
    return t('Lines {0} and {1} of results.jsonl identify the same attempt. Both were excluded.', str(issue.firstLine), str(issue.line));
  }
  if (issue.code === 'FIELD_OMITTED') {
    return t('Cannot show {0} from line {1} of results.jsonl. It is malformed or too large.', str(issue.field), str(issue.line));
  }
  if (issue.code === 'UNSUPPORTED_SCHEMA') {
    return t('Unsupported schema on line {0} of results.jsonl.', str(issue.line));
  }
  if (issue.code === 'LIMIT_EXCEEDED') {
    return t('JSON nesting exceeds the limit on line {0} of results.jsonl.', str(issue.line));
  }
  return typeof issue.field === 'string' ? t('Invalid {0} on line {1} of results.jsonl.', issue.field, str(issue.line))
    : str(issue.message);
}

export function issueLines(issues: unknown, t: Translate, kind?: unknown): string[] {
  if (!Array.isArray(issues)) {
    return [];
  }
  return issues.filter(isObject).map((i) => {
    const message = kind === 'regression' && typeof i.line === 'number' ? regressionWarning(i, t)
      : kind === 'regression' && (i.part !== undefined || i.code === 'FIGURE_OMITTED') ? partWarning(i, t) ?? str(i.message)
      : i.code === 'COVERAGE_HASH_MISMATCH' ? t('The SHA-256 of {0} differs from the simulation result.', str(i.path))
      : i.code === 'COVERAGE_PATH_MISMATCH' ? t('Counts withheld. Expected {0} without symbolic links.', str(i.expectedPath))
      : i.code === 'WAVEFORM_REPLACED' ? t('The waveform was replaced before the extension read it at completion.')
      : i.code === 'COVERAGE_HASH_INVALID' || i.code === 'WAVEFORM_HASH_INVALID' ? t('Invalid digest information in {0}.', str(i.field))
      : i.code === 'COVERAGE_UNREADABLE' && typeof i.duplicateOf === 'string'
        ? str(i.field) + ' · ' + duplicateCoverage(i.duplicateOf, t)
      : i.code === 'LOG_CHANGED' ? t('The SHA-256 of {0} differs from the completion record.', str(i.message))
      : i.code === 'LOG_SHARED' ? t('Cannot show {0} because it shares a file with {1}.', str(i.message), str(i.sharedWith))
      : i.code === 'LOG_CAPTURE_FAILED' ? t('Log capture could not start. Check the output directory before running again.')
      : i.code === 'LOG_UNAVAILABLE' ? t('Could not read {0}.', str(i.message))
      : i.code === 'CONDITION_UNREADABLE' ? t('{0} has an unexpected form. The verdicts may cover less than it seems.', str(i.field))
      : i.code === 'LEGAL_PATH_UNDECIDED'
        ? t('Every target is decided, but the checker did not find out whether the assumptions allow a path of the full depth.')
      : i.code === 'ANTECEDENT_NOT_REACHED'
        ? t('Within the depth no legal path triggers this assertion and completes it. The verdict may have tested nothing.')
      : i.code === 'ANTECEDENT_UNDECIDED'
        ? t('The report does not say whether a legal path triggers this assertion. The verdict may have tested nothing.')
      : i.code === 'UNKNOWN_ENTRY' && Array.isArray(i.fields)
        ? t('This version does not know these entries: {0}. They may limit what the verdicts cover.', i.fields.map(str).join(', '))
      : str(i.message);
    return t('- {0}: {1}', str(i.code), message);
  });
}

export interface RunView {
  kind: string;
  path: string;
  rootName: string;
  opened: { [key: string]: unknown };
  attempt?: { label: string; status: string; reason: string; origin: string };
}

/** IO-01: a result, a saved completion and a live observation are distinct sources. */
export function exitDisagrees(kind: string, o: RunView['opened']): boolean {
  if (kind === 'execution') {
    return o.exitMismatch === true;
  }
  const expected = kind === 'formal' && typeof o.status === 'string' && Object.hasOwn(FORMAL_EXIT, o.status)
    ? FORMAL_EXIT[o.status] : kind === 'simulation' || kind === 'unr' ? o.exitCode : undefined;
  return typeof expected === 'number' && [o.observedExitCode, o.recordedExitCode].some((code) =>
    typeof code === 'number' && code !== expected);
}

export function outputConflictWarning(t: Translate): string {
  return t('The output location changed or is already in use. Start a new run to use a fresh directory.');
}

export function inputsChangedWarning(t: Translate): string {
  return t('An input or executable changed or could not be verified before launch. Review a new preview before starting again.');
}

export function jobsRemainWarning(t: Translate): string {
  return t('kirimasim-regress ended with an error of its own or could not end a job. Jobs may still be running. Check stderr.log.');
}

export function designChangedWarning(t: Translate): string {
  return t('Could not verify design.json against the inspection output. Run Inspect Design again.');
}

export function exitWarning(kind: unknown, t: Translate): string {
  return kind === 'formal' ? t('The process exit code disagrees with the formal verdict. Check the report and logs.')
    : t('The process exit code disagrees with the result file. Check the result and logs.');
}

function planFields(o: RunView['opened'], t: Translate): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  const plan = isObject(o.plan) ? o.plan : undefined;
  if (plan) {
    rows.push([t('Formal plan'), str(plan.path)],
      [t('Targets and assumptions'), plan.matches === true ? t('match the plan') : t('plan mismatch')]);
    for (const [key, label] of [['missing', t('Missing from the report')], ['extra', t('Extra in the report')]]) {
      const items = plan[key];
      if (Array.isArray(items)) {
        for (const item of items.filter(isObject)) {
          rows.push([label, `${item.kind} ${item.id}`]);
        }
      }
    }
  } else {
    rows.push([t('Targets complete'), t('unconfirmed: no plan was given')]);
  }
  return rows;
}

type Fields = Record<string, unknown>;

/** IO-02 counters are decimal strings. Assertion failures are already included in errors. */
export function simulationAlerts(o: Fields, t: Translate): string[] {
  const reports = isObject(o.reports) ? o.reports : undefined;
  const diagnostics = isObject(o.diagnostics) ? o.diagnostics : undefined;
  const positive = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d*$/.test(value);
  const alerts: string[] = [];
  if (isObject(o.firstError) || positive(reports?.error) || positive(reports?.fatal) || positive(diagnostics?.errors)) {
    alerts.push(t('Error reported'));
  }
  const failures = reports?.assertion_failures;
  if (failures === null || positive(failures)) {
    alerts.push(t('Assertion failures {0}', failures ?? t('unknown')));
  }
  if (positive(reports?.warning) || positive(diagnostics?.warnings)) {
    alerts.push(t('Warning reported'));
  }
  if (positive(reports?.timing_violations)) {
    alerts.push(t('Timing violations {0}', reports.timing_violations));
  }
  return alerts;
}

export function missingReplayResults(o: Fields): boolean {
  return o.finished === true && isObject(o.replay) && typeof o.replay.matched === 'number'
    && typeof o.replay.attempts === 'number' && o.replay.matched < o.replay.attempts;
}

/** The regression that an attempt belongs to. */
export function partOf(o: Fields, detail: Fields): Fields {
  return regressionParts(o)?.find((part) => part.name === detail.part) ?? o;
}

const PART_CODES = ['PART_MISSING', 'PART_UNREADABLE', 'PART_NOT_LISTED', 'SUMMARY_MISMATCH'];

/** Whether the state of a regression needs a warning icon. */
export function regressionAlert(o: Fields): boolean {
  return (regressionParts(o) ?? [o]).some((part) => part.partial || part.rerunsWithoutOriginal || part.interrupted
    || part.cleanup_error || missingReplayResults(part))
    || (Array.isArray(o.warnings) && o.warnings.some((w) => isObject(w) && PART_CODES.includes(str(w.code))));
}

export function regressionState(o: Fields, t: Translate): string {
  const parts = regressionParts(o);
  if (parts) {
    const each = parts.map((part) => regressionState(part, t));
    const states = new Set(each).size === 1 ? [each[0]] : parts.map((part, index) => `${str(part.name)}: ${each[index]}`);
    const codes = Array.isArray(o.warnings) ? o.warnings.filter(isObject).map((w) => w.code) : [];
    if (codes.includes('PART_MISSING') || codes.includes('PART_UNREADABLE')) {
      states.push(t('Missing or unreadable part'));
    }
    if (codes.includes('PART_NOT_LISTED') || codes.includes('SUMMARY_MISMATCH')) {
      states.push(t('Conflicting summary'));
    }
    return states.join(' · ');
  }
  const states: string[] = [];
  if ([o.finished, o.interrupted, o.cleanup_error].some((v) => typeof v !== 'boolean')) {
    states.push(t('Completion unknown'));
  } else if (o.finished && (o.interrupted || o.cleanup_error)) {
    states.push(t('Conflicting completion flags (finished=true)'));
  } else {
    states.push(o.finished ? t('Finished') : t('Unfinished'));
  }
  if (o.interrupted === true) {
    states.push(t('Interrupted'));
  }
  if (o.cleanup_error === true) {
    states.push(t('Cleanup failed'));
  }
  if (missingReplayResults(o)) {
    states.push(t('Missing replay results'));
  }
  if (o.rerunsWithoutOriginal) {
    states.push(t('Diagnostic reruns without original results ({0})', str(o.rerunsWithoutOriginal)));
  }
  if (o.partial) {
    states.push(o.rejected === 1 ? t('Partially loaded · 1 rejected line') : t('Partially loaded · {0} rejected lines', str(o.rejected)));
  }
  return states.join(' · ');
}

/** Rounded down, so that 100.0 % means every one. */
function share([hit, all]: [number, number], t: Translate): string {
  return all ? `${(Math.floor(hit * 1000 / all) / 10).toFixed(1)} % (${t('{0} of {1}', String(hit), String(all))})` : t('nothing to count');
}

/** Numbers of the template that no row of a part repeats. */
function templateFigures(template: Fields, t: Translate): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  if (isObject(template.simulations)) {
    rows.push([t('Simulations'), t('{0} of {1} passed', str(template.simulations.passed), str(template.simulations.runs))]);
  }
  const { syncRandom } = template;
  if (isObject(syncRandom) && syncRandom.requested) {
    rows.push([t('Random synchronizer depths'), t('reported by {0} of {1} simulations', str(syncRandom.active), str(syncRandom.requested))]);
  }
  for (const [kind, counts] of Object.entries(isObject(template.formal) ? template.formal : {})) {
    rows.push([t('Formal · {0}', logText(kind)),
      Object.entries(isObject(counts) ? counts : {}).map(([status, count]) => `${str(count)} ${logText(status)}`).join(' · ')]);
  }
  for (const [build, found] of Object.entries(isObject(template.coverage) ? template.coverage : {})) {
    if (isObject(found) && isObject(found.shares)) {
      rows.push([t('Coverage · {0}', logText(build)), [found.runs === 1 ? t('1 run') : t('{0} runs', str(found.runs)),
        ...Object.entries(found.shares).map(([kind, pair]) => `${logText(kind)} ${share(pair as [number, number], t)}`)].join(' · ')]);
    }
  }
  return rows;
}

/** What summary.json of kirimasim-uvm-template says, then the state of each part (IO-06). Nothing is judged again. */
function templateFields(o: Fields, template: Fields, parts: Fields[], t: Translate): Array<[string, string]> {
  const commit = template.commit === null ? t('not in Git') : logText(str(template.commit));
  const rows: Array<[string, string]> = [
    [t('Kind'), t('Regression of kirimasim-uvm-template')],
    [t('Completion'), regressionState(o, t)],
  ];
  const items = new Map<string, string[]>();
  for (const [item, verdict] of Object.entries(isObject(template.items) ? template.items : {})) {
    items.set(str(verdict), [...(items.get(str(verdict)) ?? []), item]);
  }
  // What did not pass stands first, because a long list can hide the rest. A tag selects few items of a table.
  const rank = (verdict: string) => ['not run', 'pass', 'not selected'].indexOf(verdict);
  for (const [verdict, names] of [...items].sort(([a], [b]) => rank(a) - rank(b))) {
    rows.push([t('Items · {0}', logText(verdict)), `${names.length} · ${names.map(logText).join(', ')}`]);
  }
  for (const part of parts) {
    const counts = Object.entries(isObject(part.counts) ? part.counts : {}).map(([status, count]) => `${str(count)} ${status}`);
    if (part.reruns) {
      counts.push(part.reruns === 1 ? t('1 of them a diagnostic rerun') : t('{0} of them diagnostic reruns', str(part.reruns)));
    }
    rows.push([t('Part · {0}', str(part.name)), [regressionState(part, t), ...counts].join(' · ')]);
  }
  rows.push(...templateFigures(template, t), [t('Attempts loaded'), str(o.total)],
    ['run', `${logText(str(template.run))} · ${logText(str(template.date))}`],
    // The mark stands before the commit, so a narrow sidebar does not clip it.
    ['source.commit', template.changed === true ? t('Uncommitted changes on {0}', commit) : commit],
    ['partial', str(template.partial)]);
  if (template.masterSeed !== null) {
    rows.push([t('Master seed'), str(template.masterSeed)]);
  }
  for (const digest of new Set(parts.map((part) => str(part.planDigest)))) {
    rows.push([t('Plan digest'), digest]);
  }
  for (const [tool, version] of Object.entries(isObject(template.tools) ? template.tools : {})) {
    rows.push([`tools.${logText(tool)}`, logText(str(version))]);
  }
  return rows;
}

function regressionFields(o: Fields, t: Translate): Array<[string, string]> {
  const parts = regressionParts(o);
  if (parts && isObject(o.template)) {
    return templateFields(o, o.template, parts, t);
  }
  const rows: Array<[string, string]> = [
    [t('Kind'), t('Regression')],
    [t('Completion'), regressionState(o, t)],
    [t('Attempts loaded'), str(o.total)],
    ...(o.planFile === undefined ? [] : [[t('Plan'), logText(str(o.planFile))] as [string, string]]),
    [t('Plan digest'), str(o.planDigest)],
  ];
  if (o.waitingForResults) {
    rows.push([t('Results'), t('No results file yet')]);
  }
  if (isObject(o.selection)) {
    const s = o.selection;
    rows.push([t('Tests not selected'), str(s.not_selected)]);
    for (const key of ['items', 'tests', 'tags', 'priority', 'random_seeds']) {
      if (s[key] != null && (!Array.isArray(s[key]) || s[key].length)) {
        rows.push([`selection.${key}`, str(s[key])]);
      }
    }
  }
  if (o.masterSeed !== undefined) {
    rows.push([t('Master seed'), str(o.masterSeed)]);
  }
  if (isObject(o.replay)) {
    const source = logText(str(o.replay.source));
    rows.push([t('Replay'), o.replay.attempts === 1 ? t('1 selected attempt from {0}', source)
      : t('{0} selected attempts from {1}', str(o.replay.attempts), source)]);
    if (typeof o.replay.matched === 'number') {
      rows.push([t('Replay selections with results'), t('{0} of {1}', str(o.replay.matched), str(o.replay.attempts))]);
    }
  }
  if (isObject(o.counts)) {
    for (const [status, count] of Object.entries(o.counts)) {
      rows.push([t('Attempts · {0}', status), str(count)]);
    }
  }
  return rows;
}

/** Only a simulation result can establish whether its measurements were cut short. */
export function partialMeasurements(opened: Fields | undefined, t: Translate): string | undefined {
  if (!opened?.coveragePartial) {
    return;
  }
  const reason = isObject(opened.end) && opened.end.reason;
  return typeof reason === 'string' && reason
    ? t('Partial measurements ({0})', reason) : t('Partial measurements');
}

interface CoverageFile {
  index: number;
  reference: string;
}

// The reader keeps the original reference order, including missing and duplicate files.
// Index each opened list once so paging and the comparison picker need no per-row scan.
const coverageFiles = new WeakMap<unknown[], Map<string, CoverageFile>>();

export function coverageFile(opened: Fields | undefined, item: Fields): CoverageFile | undefined {
  const files = opened?.coverage;
  if (!Array.isArray(files) || files.length < 2) {
    return;
  }
  const provenance = isObject(item.provenance) ? item.provenance.coverage : undefined;
  const path = item.file ?? (isObject(provenance) ? provenance.path : undefined);
  if (typeof path !== 'string') {
    return;
  }
  let byPath = coverageFiles.get(files);
  if (!byPath) {
    byPath = new Map();
    for (const [index, file] of files.entries()) {
      if (isObject(file) && file.state === 'loaded' && typeof file.path === 'string') {
        byPath.set(file.path, { index, reference: logText(str(file.reference)) });
      }
    }
    coverageFiles.set(files, byPath);
  }
  return byPath.get(path);
}

/** A measurement carries its published identity even when it has no count. */
export function measurementLabel(item: Record<string, unknown>, t: Translate): string {
  if (item.category === 'bins') {
    const point = `${str(item.group)} ${str(item.instance)} · ${str(item.name)} #${str(item.point)}`;
    // The name comes first, because a narrow sidebar clips the end. Two bins of a point can have the same name.
    const name = item.binName ? ` · ${str(item.binName)}` : '';
    return item.bin === undefined ? point : `${point}${name} · bin ${str(item.bin)}`;
  }
  const position = !Array.isArray(item.source) ? '-'
    : item.sourceFile ? [item.sourceFile, ...item.source.slice(1)].join(':') : item.source.join(':');
  const arm = item.arm ? ` · ${str(item.arm)}` : '';
  return `${str(item.kind)} ${item.instance || t('no instance')} · ${position} #${str(item.ordinal)}${arm}`;
}

/** The name of a point: its full name, or its place for a line, branch or toggle of a UNR plan. */
export function pointName(item: Record<string, unknown>, t: Translate): string {
  if (item.category) {
    return measurementLabel(item, t);
  }
  if (item.ordinal === undefined) {
    return str(item.name ?? item.id);
  }
  // Without a row in the coverage file only the position in the plan is known.
  const source = isObject(item.source) ? item.source : {};
  return measurementLabel({ ...item, source: source.coverage ?? source.plan }, t);
}

export function measurementStatus(item: Record<string, unknown>, t: Translate): string {
  if (item.status === 'unmeasured') {
    return t('Unmeasured ({0})', str(item.reason));
  }
  if (item.category === 'code') {
    return t('Count {0}', str(item.count));
  }
  if (item.category === 'toggle') {
    return t('{0} of {1} bits rose and fell', str(item.both), str(item.width));
  }
  if (item.status === 'default') {
    return t('Hits {0} · default bin excluded from coverage', str(item.hits));
  }
  const result = item.status === 'covered' ? t('threshold met') : t('below threshold');
  return t('Hits {0} · threshold {1} · {2}', str(item.hits), str(item.at_least), result);
}

/** What was measured in one instance, in the order of the kinds. The reader counts reached, missed and unmeasured points. */
function instanceKinds(item: Record<string, unknown>): Array<[string, number, number, number]> {
  const counts = isObject(item.counts) ? item.counts : {};
  return ['line', 'branch', 'cover', 'toggle', 'expression', 'fsm'].flatMap((kind) => {
    const row = counts[kind];
    return Array.isArray(row) ? [[kind, Number(row[0]), Number(row[1]), Number(row[2])]] : [];
  });
}

export function instanceStatus(item: Record<string, unknown>, t: Translate): string {
  return instanceKinds(item).map(([kind, reached, missed]) =>
    `${kind} ${reached + missed ? `${reached}/${reached + missed}` : t('unmeasured')}`).join(' · ');
}

/** The counters of a cover statement. */
export function coverCounts(item: Record<string, unknown>, t: Translate): string {
  return item.kind === 'cover-sequence'
    ? t('{0} attempts · {1} matches', str(item.attempts), str(item.matches))
    : t('{0} attempts · {1} successes · {2} vacuous', str(item.attempts), str(item.successes), str(item.vacuous));
}

/** Offsets as descending ranges, such as `7:4, 0`. A long list keeps its count. */
export function bitRanges(offsets: number[], t: Translate): string {
  const ranges: Array<[number, number]> = [];
  for (const offset of [...offsets].reverse()) {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === offset + 1) {
      last[1] = offset;
    } else {
      ranges.push([offset, offset]);
    }
  }
  const shown = ranges.slice(0, 20).map(([high, low]) => high === low ? String(high) : `${high}:${low}`).join(', ');
  return ranges.length > 20 ? t('{0} and {1} more', shown, ranges.length - 20) : shown;
}

/** What each bit of a signal did. The file has offsets from the least significant bit, not the declared range. */
function toggleLines(detail: Fields, t: Translate): string[] {
  const lines = [t('Bits that rose: {0} of {1}. Bits that fell: {2} of {1}.', str(detail.rises), str(detail.width), str(detail.falls)),
    t('Bit 0 is the least significant bit, whatever range the declaration has. Changes from or to X and Z do not count.')];
  if (!Array.isArray(detail.bits)) {
    return [...lines, t('The signal is too wide to list its bits.')];
  }
  const bits = detail.bits.map((pair) => Array.isArray(pair) ? pair.map(str) : ['-', '-']);
  const without = (side: number): number[] => bits.flatMap((pair, i) => pair[side] === '0' ? [i] : []);
  for (const [side, text] of [[0, t('Never rose: {0}', bitRanges(without(0), t))], [1, t('Never fell: {0}', bitRanges(without(1), t))]] as const) {
    if (without(side).length) {
      lines.push(text);
    }
  }
  // The headings stay the same in every language, so the columns line up.
  const table = [['bit', '0->1', '1->0'], ...bits.map((pair, i) => [String(i), ...pair])];
  const widths = [0, 1, 2].map((column) => table.reduce((width, row) => Math.max(width, row[column].length), 0));
  const [head, ...rows] = table.map((row) => row.map((cell, column) => cell.padStart(widths[column])).join(' | '));
  return [...lines, '', head, widths.map((width) => '-'.repeat(width)).join('-+-'), ...rows];
}

/** Explain what the counter measures even when it is zero. Keep wide state values as strings. */
function counterMeaning(item: Fields, t: Translate): string | undefined {
  if (item.category !== 'code' || item.status === 'unmeasured' || typeof item.arm !== 'string') {
    return;
  }
  const [outcome, value] = item.arm.split('@');
  if (!value) {
    return;
  }
  if (item.kind === 'expression') {
    switch (outcome) {
      case 'true': case 'false':
        return t('Counts evaluations where term {0} was {1} and determined the result.', value, outcome);
      case 'true-masked': case 'false-masked':
        return t('Counts evaluations where term {0} was {1} without determining the result.', value, outcome.split('-')[0]);
      case 'skipped':
        return t('Counts short circuits that skipped term {0}.', value);
      case 'unknown':
        return t('Counts evaluations where term {0} had an unknown truth value.', value);
    }
  }
  if (item.kind === 'fsm') {
    if (outcome === 'arc') {
      if (value === 'other') {
        return t('Counts transitions between recognized states without a listed arc.');
      }
      const [from, to] = value.split('-');
      return t('Counts transitions from state {0} to state {1}. Holding a state adds nothing.', from, to);
    }
    if (outcome === 'state') {
      const state = value === 'unknown' ? t('a value with X or Z')
        : value === 'other' ? t('a known value outside the state set') : t('state {0}', value);
      return t('Counts the first sample and changes of value when the new sample is {0}.', state);
    }
  }
  return undefined;
}

type RunField = [label: string, value: string, action?: 'firstError'];

function coverageName(file: Fields, index: number, files: unknown[]): string {
  const reference = logText(str(file.reference));
  return files.length > 1 ? `[${index}] ${reference}` : reference;
}

/** Counts of sites in each file. Keep missing instrumentation and unmeasured rows out of the zero count. */
function measurementFields(files: unknown[], t: Translate): RunField[] {
  const rows: RunField[] = [];
  for (const [index, file] of files.entries()) {
    if (!isObject(file) || file.state !== 'loaded') {
      continue;
    }
    const suffix = files.length > 1 ? ' · ' + coverageName(file, index, files) : '';
    const label = (name: string) => name + suffix;
    const bins = file.binCounts;
    if (typeof file.definitions === 'string' && file.definitions !== 'functional-1') {
      rows.push([label(t('Functional coverage')), t('Unsupported functional definitions ({0})', logText(file.definitions))]);
    } else if (isObject(bins)) {
      rows.push([label(t('Functional bins')), t('Threshold met {0} · below threshold {1} · default {2} · unmeasured {3}',
        str(bins.covered), str(bins.below), str(bins.default), str(bins.unmeasured))]);
    }
    if (isObject(file.codeCounts)) {
      const labels = { line: t('Line points'), branch: t('Branch arms'),
        toggle: t('Rises and falls of bits'),
        expression: t('Expression outcomes'), fsm: t('FSM states and transitions') };
      for (const [kind, name] of Object.entries(labels)) {
        const counts = file.codeCounts[kind];
        if (isObject(counts)) {
          const values = [str(counts.executed), str(counts.zero), str(counts.unmeasured)];
          rows.push([label(name), kind !== 'line' && kind !== 'branch'
            ? t('Positive count {0} · zero count {1} · unmeasured {2}', ...values)
            : t('Executed {0} · zero count {1} · unmeasured {2}', ...values)]);
        }
      }
    } else if (file.codeDefinitions !== undefined && file.note) {
      rows.push([label(t('Code coverage')), t('Unsupported code definitions ({0})', logText(str(file.codeDefinitions)))]);
    } else if (file.definitions !== undefined && file.codeDefinitions === undefined) {
      rows.push([label(t('Code coverage')), t('No code section in this file')]);
    }
  }
  return rows;
}

/** The seeds of a rerun. A long list keeps its count. */
export function seedList(seeds: unknown, t: Translate): string {
  const all = Array.isArray(seeds) ? seeds : [];
  return shortList(all.map((seed) => seed === null ? t('unseeded') : str(seed)), t);
}

export function shortList(all: string[], t: Translate, total = all.length): string {
  const shown = all.slice(0, 20).join(', ');
  return total > 20 ? t('{0} and {1} more', shown, total - 20) : shown;
}

/** The variables that a rerun sets for its jobs. The reader takes only known names with checked values. */
export function variables(environment: unknown): string {
  return Object.entries(isObject(environment) ? environment : {}).map(([name, value]) => `${logText(name)}=${logText(str(value))}`).join(', ');
}

function rerunFields(o: Fields, t: Translate): RunField[] {
  return [[t('Test'), logText(str(o.test))], [t('Repeated seeds'), seedList(o.seeds, t)],
    [t('Repeated regression'), logText(str(o.rerunOf))], [t('Root of the plan'), logText(str(o.rerunRoot))],
    ...(o.environment ? [[t('Environment variables'), variables(o.environment)] as RunField] : [])];
}

/** What a regression ran of its plan. The options have the words of kirimasim-regress. */
function planRunFields(o: Fields, t: Translate): RunField[] {
  const names = (key: string) => Array.isArray(o[key]) ? o[key].map((name) => logText(str(name))) : [];
  const [tests, tags] = [names('tests'), names('tags')];
  const options = [o.randomSeeds && '--random-seeds', o.coverage === true && '--coverage', o.waveRerun && '--wave-rerun'].filter(Boolean);
  return [[t('Plan'), logText(str(o.plan))], [t('Tests'), [...tests.length ? [shortList(tests, t)] : [], ...tags.length ? [t('with the tag {0}', shortList(tags, t))] : []].join(', ')
      || t('all of the plan')],
    [t('Root of the plan'), logText(str(o.planRoot))], ...(options.length ? [[t('Options'), options.join(' ')] as RunField] : [])];
}

/** What dv.py of a UVM project ran of its item table. */
function uvmRunFields(o: Fields, t: Translate): RunField[] {
  const tags = Array.isArray(o.tags) ? o.tags.map((tag) => logText(str(tag))) : [];
  const options = [o.waveRerun && '--wave-rerun', o.evidence && '--evidence', o.formal && '--formal'].filter(Boolean);
  return [[t('Item table'), logText(str(o.table))], [t('Tests'), t('with the tag {0}', shortList(tags, t))],
    ...(options.length ? [[t('Options'), options.join(' ')] as RunField] : [])];
}

export function filesChangedWarning(t: Translate): string {
  return t('A file that the netlist uses changed during the run, so the waveform may belong to neither version. Its links to the schematic are off.');
}

/** What a run of kirimaspice read and wrote. */
function spiceFields(o: Fields, t: Translate): RunField[] {
  const names = (files: unknown) => Array.isArray(files) ? files.filter(isObject).map((f) => logText(str(f.path))) : [];
  const read = names(o.inputFiles);
  const { time, stop, changes = [] } = isControl(o.control) ? o.control : {};
  const measures = recordedMeasures(o);
  const failed = measures?.list.filter(({ value }) => value === null).length;
  return [[t('Netlist'), logText(str(o.netlist))],
    [t('Files read'), read.length ? read.join(', ') : t('not obtained')],
    ...(Array.isArray(o.waves) ? [[t('Waveforms'), names(o.waves).map((path) => path.slice(path.lastIndexOf('/') + 1)).join(', ') || t('none')] as RunField] : []),
    ...(measures ? [[t('Measures'), measures.refused !== undefined ? t('not obtained') : !measures.list.length ? t('none')
      : [String(measures.total ?? measures.list.length), ...(failed && measures.total === undefined ? [t('{0} failed', failed)] : [])].join(', ')] as RunField] : []),
    ...(isGiven(o.set) ? [[t('In place of the values of the netlist'), logText(givenText(o.set, t))] as RunField] : []),
    ...(Array.isArray(o.probe) ? [[t('Also recorded'), o.probe.map((name) => logText(str(name))).join(', ')] as RunField] : []),
    ...changes.map((change) => [t('Changed during the run'), `${seconds(change.time)}: ${logText(changeText(change, t))}`] as RunField),
    ...(time !== undefined && stop !== undefined ? [[t('Simulated time'), t('{0} of the requested {1}', seconds(time), seconds(stop))] as RunField] : [])];
}

/** Field rows of a run. Keep actions independent of the translated label. */
export function runFields(run: RunView, t: Translate): RunField[] {
  const o = run.opened;
  const coverage: unknown[] = Array.isArray(o.coverage) ? o.coverage : [];
  const rows: RunField[] = [
    [t('Workspace folder'), run.rootName],
    [t('Input'), run.path],
    [t('Run ID'), str(o.runId)],
  ];
  if (run.attempt) {
    // A simulator does not count the errors of a testbench, so its result alone can look like a pass.
    const { label, status, reason, origin } = run.attempt;
    rows.push([t('Regression attempt'), `${label} · ${status}${reason ? ` (${logText(reason)})` : ''}`],
      [t('Origin of the attempt'), `${origin} · ${t('The regression records no hash of this result.')}`]);
  }
  const observed = o.observedExitCode === null || o.observedExitCode === undefined
    ? t('not obtained') : str(o.observedExitCode);
  if (run.kind === 'execution') {
    rows.push(
      [t('Execution ID'), str(o.executionId)],
      [t('Operation'), [o.operation, o.backend].filter(Boolean).map(str).join(' · ')],
      ...(o.operation === 'rerun' ? rerunFields(o, t) : o.operation === 'regression' ? planRunFields(o, t)
        : o.operation === 'uvmRegression' ? uvmRunFields(o, t) : o.operation === 'spice' ? spiceFields(o, t) : [[t('Top'), str(o.top)] as RunField]),
      [t('Process state'), processState(o.state, t, o.cancelledBeforeLaunch === true)],
      [t('Started'), str(o.started)],
      [o.state === 'endUnconfirmed' ? t('Last recorded') : t('Ended'), str(o.ended)],
      [t('Recorded exit code'), str(o.recordedExitCode)],
      [t('Tool version'), typeof o.version === 'string' ? o.version : t('not obtained')],
      [t('Executable SHA-256'), str(o.executableSha256)],
    );
    if (o.stopReason) {
      rows.push([t('Stop reason'), o.stopReason === 'timeout' ? t('Time limit reached') : t('Stop requested')]);
    }
    if (typeof o.depth === 'number') {
      rows.push([t('Depth'), t('{0} samples (0 to {1})', o.depth, o.depth - 1)]);
    }
    if (isObject(o.scanInputs)) {
      rows.push(
        [t('UNR plan'), logText(str(o.scanInputs.plan))],
        [t('Simulation result'), logText(str(o.scanInputs.result))],
        [t('Coverage file'), logText(str(o.scanInputs.coverage))],
        [t('Formal source'), logText(str(o.scanInputs.dut))],
      );
    }
    if (Array.isArray(o.sourcePaths) && !['spice', 'regression', 'uvmRegression'].includes(str(o.operation))) {
      rows.push([t('Sources'), o.sourcePaths.map((s) => logText(str(s))).join(', ')]);
    }
    if (o.sourcesVerified === false && o.operation === 'spice') {
      rows.push([t('Warning'), filesChangedWarning(t)]);
    } else if (o.sourcesVerified === false) {
      rows.push([t('Warning'), t('Inputs changed or could not be checked after the run. Go to Source is unavailable.')]);
    }
    if (o.outputConflict) {
      rows.push([t('Warning'), outputConflictWarning(t)]);
    }
    if (o.inputsChanged) {
      rows.push([t('Warning'), inputsChangedWarning(t)]);
    }
    if (o.designChanged) {
      rows.push([t('Warning'), designChangedWarning(t)]);
    }
    if (o.completionMissing) {
      rows.push([t('Completion record'), t('Missing. Reopen to check again. No process will be stopped or restarted.')]);
    }
    if (o.inputMismatch) {
      rows.push([t('Warning'), t('The recorded result does not match the confirmed inputs.')]);
    }
    if (o.jobsMayRemain) {
      rows.push([t('Warning'), jobsRemainWarning(t)]);
    }
    if (Array.isArray(o.truncated) && o.truncated.length) {
      rows.push([t('Warning'), t('Truncated output in {0}', o.truncated.map(str).join(', '))]);
    }
  } else if (run.kind === 'regression') {
    rows.push(...regressionFields(o, t));
  } else if (ANALYSES.includes(run.kind)) {
    rows.push(...analysisFields(o, t));
  } else if (run.kind === 'formal') {
    const status = str(o.status);
    rows.push(
      [t('Kind'), t('formal ({0})', str(o.backend))],
      [t('Top'), str(o.top)],
      [t('Depth'), t('{0} samples (0 to {1})', str(o.depth), typeof o.depth === 'number' ? o.depth - 1 : '-')],
      [t('Overall verdict'), status],
      [t('Exit code expected by the specification'), Object.hasOwn(FORMAL_EXIT, status) ? String(FORMAL_EXIT[status]) : '-'],
      [t('Exit code of the process'), observed],
      [t('Assumptions'), Array.isArray(o.assumptions) && o.assumptions.length ? o.assumptions.map(str).join(', ') : t('none')],
    );
    rows.push(...conditionFields(o.conditions, t), ...planFields(o, t));
    if (isObject(o.versions)) {
      rows.push([t('Tool'), Object.entries(o.versions).map(([name, version]) => `${name} ${str(version)}`).join(', ')]);
    }
    if (Array.isArray(o.clocks)) {
      rows.push([t('Samples at'), o.clocks.map(str).join(', ') || t('no clock. One sample is one set of input values')]);
    }
    if (o.stopReason !== undefined) {
      rows.push([t('Search stopped early'), str(o.stopReason)]);
    }
    if (o.firstIllegal !== undefined) {
      rows.push([t('First sample without a legal path'), str(o.firstIllegal)]);
    }
    if (o.assumptionDepthRaw !== undefined) {
      rows.push([t('assumption_depth_raw (as written)'), t('{0}; nothing is concluded from 0', str(o.assumptionDepthRaw))]);
    }
  } else if (run.kind === 'design') {
    const tool = isObject(o.tool) ? o.tool : {};
    rows.push(
      [t('Kind'), t('Static design')],
      [t('Instances'), str(o.total)],
      [t('Tool'), [tool.name, tool.version, 'slang', tool.slang].map(str).join(' ')],
    );
    if (typeof o.observedExitCode === 'number') {
      rows.push([t('Exit code of the process'), observed]);
    }
  } else if (run.kind === 'simulation') {
    const end = isObject(o.end) ? o.end : undefined;
    const time = end && isObject(end.time) ? end.time : undefined;
    const tool = isObject(o.tool) ? o.tool : {};
    rows.push(
      [t('Kind'), t('simulation')],
      [t('Stage'), str(o.stage)],
      [t('End'), end ? t('{0} at {1} ({2} steps of {3})', str(end.reason), str(time?.text), str(time?.steps), str(time?.precision)) : t('not obtained')],
      [t('Exit code in the file'), str(o.exitCode)],
      [t('Exit code of the process'), observed],
      [t('Tool'), [tool.name, tool.version, tool.commit].filter(Boolean).map(str).join(' ')],
      [t('Seed'), str(o.seed)],
      [t('Arguments'), Array.isArray(o.args) ? shellWords(o.args.map(str)) : '-'],
    );
    if (isObject(o.reports)) {
      const r = o.reports;
      rows.push([t('Reports'), t('$info {0}, $warning {1}, $error {2}, $fatal {3}', str(r.info), str(r.warning), str(r.error), str(r.fatal))]);
      rows.push([t('Assertion failures'), r.assertion_failures === null ? t('unknown') : str(r.assertion_failures)]);
      if (r.timing_violations !== null && r.timing_violations !== undefined) {
        rows.push([t('Timing violations'), str(r.timing_violations)]);
      }
    }
    if (isObject(o.diagnostics)) {
      rows.push([t('Diagnostics'), t('{0} errors, {1} warnings', str(o.diagnostics.errors), str(o.diagnostics.warnings))]);
    }
    if (isObject(o.firstError)) {
      // Always retain the original coordinates, even when navigation is available.
      const fe = o.firstError;
      const where = [fe.file,
        fe.line !== undefined && str(fe.line) !== '0' ? t('line {0}', str(fe.line)) : undefined,
        fe.column !== undefined && str(fe.column) !== '0' ? t('UTF-8 byte column {0}', str(fe.column)) : undefined,
      ].filter((v) => v !== undefined).join(', ');
      const description = [fe.kind, fe.message].filter((v) => v !== undefined).map((v) => logText(str(v))).join(': ');
      rows.push([t('First error'), [description, where].filter(Boolean).join(' · '), 'firstError']);
    }
    const files = isObject(o.files) ? o.files : undefined;
    const waves = files && Array.isArray(files.waveforms) ? files.waveforms.map(str) : [];
    rows.push([t('Waveforms'), waves.length ? waves.join(', ') : t('none')]);
    if (o.waveformSha256 === null) {
      rows.push([t('Warning'), t('Cannot verify the waveform at completion. Check the run records or run the simulation again.')]);
    }
    const digests = Array.isArray(o.waveformDigests) ? o.waveformDigests : [];
    if (digests.some((d) => typeof d === 'string')) {
      digests.forEach((d, i) => typeof d === 'string' && rows.push([t('Waveform recorded by the simulator'),
        'SHA-256 ' + d.slice(0, 12) + (waves.length > 1 ? ' · ' + waves[i] : '')]));
    } else if (typeof o.waveformSha256 === 'string') {
      rows.push([t('Waveform at completion'), 'SHA-256 ' + o.waveformSha256.slice(0, 12)]);
    }
    const base = isObject(o.base) ? o.base : undefined;
    rows.push([t('Working directory of the run'), base ? t('{0} (from {1})', str(base.path), str(base.from)) : t('not known')]);
    for (const [index, c] of coverage.entries()) {
      if (!isObject(c)) {
        continue;
      }
      let status = str(c.reason);
      if (c.state === 'loaded') {
        const digest = str(c.sha256).slice(0, 12);
        status = c.verified === true ? t('Matches the simulation result, SHA-256 {0}', digest)
          : t('Association unverified, read SHA-256 {0}', digest);
      } else if (c.state === 'mismatch') {
        status = t('Counts withheld. Expected SHA-256 {0}, read {1}.', str(c.expectedSha256), str(c.sha256));
      } else if (c.state === 'unexpected') {
        status = t('Counts withheld. Expected {0} without symbolic links.', str(c.expectedPath));
      } else if (c.state === 'invalid') {
        status = t('Counts withheld. The recorded SHA-256 is invalid.');
      } else if (c.state === 'unreadable' && typeof c.duplicateOf === 'string') {
        status = duplicateCoverage(c.duplicateOf, t);
      }
      rows.push([t('Coverage {0}', coverageName(c, index, coverage)), status]);
    }
  } else if (run.kind === 'unr') {
    const sc = isObject(o.scanCounts) ? o.scanCounts : {};
    const analyzed = o.mode === 'analyze';
    const verdicts = Object.entries(isObject(o.verdictCounts) ? o.verdictCounts : {}).filter(([, count]) => count !== 0);
    const tool = isObject(o.tool) ? o.tool : {};
    rows.push(
      [t('Kind'), analyzed ? t('UNR analysis (U1)') : t('UNR scan (U0)')],
      [t('Exit code in the manifest'), str(o.exitCode)],
      [t('Exit code of the process'), observed],
      [t('Points'), Object.entries(sc).map(([k, v]) => `${k} ${str(v)}`).join(', ')],
      [t('Reachability'), analyzed ? verdicts.map(([k, v]) => `${k} ${str(v)}`).join(', ') : t('not run in U0')],
      [t('Review candidates'), str(o.candidates)],
      [t('Tool'), [tool.name, tool.version].filter(Boolean).map(str).join(' ')],
    );
  } else if (run.kind === 'coverage') {
    rows.push([t('Kind'), t('coverage file')]);
  }
  if (run.kind !== 'execution' && typeof o.recordedExitCode === 'number') {
    rows.push([t('Recorded exit code'), str(o.recordedExitCode)]);
  }
  if (exitDisagrees(run.kind, o)) {
    rows.push([t('Warning'), exitWarning(run.kind === 'execution' ? o.operation : run.kind, t)]);
  }
  if (run.kind === 'coverage' || run.kind === 'simulation') {
    const partial = partialMeasurements(o, t);
    if (partial) {
      rows.push([t('Coverage'), partial]);
    }
    rows.push(...measurementFields(coverage, t));
  }
  return rows;
}

export function noteLines(opened: { [key: string]: unknown }, t: Translate): string[] {
  const notes = [...(Array.isArray(opened.notes) ? opened.notes : []), ...(Array.isArray(opened.warnings) ? opened.warnings : [])];
  return issueLines(notes, t, opened.kind);
}

/** The details document of one item. */
export function detailDocument(run: RunView, detail: { [key: string]: unknown }, t: Translate, extra: string[] = []): string {
  const lines: string[] = [];
  const measurement = detail.category === 'code' || detail.category === 'bins' || detail.category === 'toggle';
  // A failure of a group has no signature of its own.
  const analysis = !ANALYSES.includes(run.kind) ? undefined : run.kind === 'triage' && detail.signature === undefined ? 'failures'
    : detail.goal !== undefined || detail.metric !== undefined ? 'diffGoals' : detail.side !== undefined ? 'diffReruns' : run.kind;
  const title = run.kind === 'regression' ? attemptLabel(detail, t) : analysis ? analysisRow(analysis, detail, t).label
    : measurement ? measurementLabel(detail, t) : str(detail.id ?? detail.name);
  lines.push(title, '='.repeat(Math.max(3, [...title].length)), '');
  if (isObject(detail.changed)) {
    lines.push(t('CHANGED: {0}', str(detail.changed.reason)),
      t('The evidence is withheld. Reopen the results to read the current files.'), '');
  }
  lines.push(...extra);
  const partial = partialMeasurements(run.opened, t);
  if (partial) {
    lines.push(partial, '');
  }
  if (analysis) {
    lines.push(...analysisDetail(run.kind, detail, t));
  } else if (run.kind === 'regression') {
    const regression = partOf(run.opened, detail);
    lines.push(regressionState(regression, t), t('Origin: {0} in {1}', str(detail.origin), run.path),
      t('Kind: {0}', str(detail.kind)), t('Attempt result {0}', attemptStatus(detail, t)),
      `class = ${str(detail.class)}    exit_code = ${str(detail.exit_code)}`,
      `plan.digest = ${str(regression.planDigest)}`);
    for (const key of ['reason', 'first_error', 'known_issue', 'directory']) {
      if (detail[key]) {
        lines.push(`${key} = ${logText(str(detail[key]))}`);
      }
      if (key === 'first_error' && isObject(detail.simulator_error)) {
        lines.push(`simulator_error = ${simulatorError(detail.simulator_error)}`);
      }
    }
    // One job of the UVM template can run several tests. Its summary names those that failed.
    if (Array.isArray(detail.failedRuns)) {
      lines.push('', t('Failed simulations of this job, from summary.json'), ...detail.failedRuns.filter(isObject).flatMap((failed) =>
        [`- ${logText(str(failed.run))}: ${logText(str(failed.reason))}`, `  ${t('Run it again with')}: ${logText(str(failed.again))}`]), '');
    }
    lines.push(...attemptEvidence(detail, t));
    if (Array.isArray(detail.command) && detail.command.length) {
      lines.push('', t('Recorded arguments (display only)'), shellWords(detail.command.map(logText)));
    }
  } else if (detail.category === 'instances') {
    // The headings stay the same in every language, so the columns line up.
    lines.push(t('Origin: {0}', str(detail.origin)), '',
      ...table(['', 'reached', 'missed', 'unmeasured'], instanceKinds(detail).map((row) => row.map(String))), '',
      t('Only this instance is counted, without the instances below it. A bit of a signal is reached if it rose and fell.'));
  } else if (measurement) {
    lines.push(t('Kind: {0}', str(detail.kind)), measurementStatus(detail, t));
    const meaning = counterMeaning(detail, t);
    if (meaning) {
      lines.push(meaning);
    }
    if (detail.category === 'bins') {
      lines.push(`bins = ${str(detail.bins)}    at_least = ${str(detail.at_least)}    weight = ${str(detail.weight)}`);
    }
    lines.push(...sourceLines(detail, t), t('Origin: {0}', str(detail.origin)));
    if (detail.width !== undefined) {
      lines.push('', ...toggleLines(detail, t));
    }
  } else if (run.kind === 'design') {
    lines.push(t('Origin: {0} in {1}', str(detail.origin), run.path));
    for (const line of designLines(detail, t)) {
      lines.push(line);
    }
  } else if (run.kind === 'formal') {
    if (run.opened.plan) {
      for (const [name, value] of planFields(run.opened, t)) {
        lines.push(t('{0}: {1}', name, value));
      }
    }
    lines.push(t('Kind: {0}', str(detail.kind)), t('Verdict: {0}', str(detail.status)));
    for (const [name, value] of conditionFields(run.opened.conditions, t)) {
      lines.push(t('{0}: {1}', name, value));
    }
    const warnings = Array.isArray(run.opened.warnings) ? run.opened.warnings.filter(isObject) : [];
    lines.push(...issueLines(warnings.filter((w) => [...CONDITION_WARNINGS, 'LEGAL_PATH_UNDECIDED'].includes(str(w.code))), t, 'formal'));
    if (detail.place !== undefined) {
      lines.push(t('No label in the source. Position (as written): {0}', str(detail.place)));
    }
    if (detail.sample !== undefined) {
      lines.push(t('Sample: {0} (a formal sample number, not a time)', str(detail.sample)));
    }
    lines.push(t('Origin: {0} in {1}', str(detail.origin), run.path));
    if (detail.vcd !== undefined) {
      lines.push(t('Evidence: VCD {0} (relative to the report)', str(detail.vcd)));
    }
    if (detail.checkedSamples !== undefined || detail.reason !== undefined) {
      lines.push(t('Search: {0} samples checked, reason {1}', str(detail.checkedSamples), str(detail.reason)));
    }
    if (isObject(detail.antecedent)) {
      const { status, sample, reason, checkedSamples } = detail.antecedent;
      lines.push(sample !== undefined ? t('Antecedent: {0} at sample {1}', str(status), str(sample))
        : reason === undefined && checkedSamples === undefined ? t('Antecedent: {0}', str(status))
          : t('Antecedent: {0}; {1} samples checked, reason {2}', str(status), str(checkedSamples), str(reason)));
    }
  } else if (run.kind === 'unr') {
    const counters = isObject(detail.counters) ? detail.counters : undefined;
    const source = isObject(detail.source) ? detail.source : {};
    const code = detail.ordinal !== undefined;
    const target = isObject(detail.target) ? detail.target : undefined;
    lines.push(
      t('Point: {0} ({1})', str(detail.id), str(detail.kind)),
      code ? t('Instance: {0}', str(detail.name)) : t('Full name: {0}', str(detail.name)),
      ...(code ? [t('Number at the position: {0}; arm: {1}', str(detail.ordinal), str(detail.arm) || '-')] : []),
      t('Scan: {0}; reachability: {1} ({2})', str(detail.scan), str(detail.verdict), str(detail.reason)),
      t('Counters: {0}', !counters ? t('unknown') : code ? t('Count {0}', str(counters.count)) : detail.kind === 'cover-sequence'
        ? t('{0} attempts, {1} matches', str(counters.attempts), str(counters.matches))
        : t('{0} attempts, {1} successes, {2} vacuous', str(counters.attempts), str(counters.successes), str(counters.vacuous))),
      t('Position in the plan: {0}', str(source.plan)), coveragePosition(source.coverage, t, detail.sourceFile),
      ...(target ? [t('Searched as the cover {0}: {1}', str(target.label), str(target.condition))] : []),
      t('Origin: {0}', str(detail.origin)), ...checkerLines(detail, t),
    );
    if (detail.message) {
      lines.push(t('Message: {0}', str(detail.message)));
    }
  } else {
    lines.push(t('Kind: {0}', str(detail.kind)), t('Full name: {0}', str(detail.name)));
    if (detail.kind === 'cover-sequence') {
      lines.push(t('{0} attempts, {1} matches', str(detail.attempts), str(detail.matches)));
    } else {
      lines.push(t('{0} attempts, {1} successes, {2} vacuous', str(detail.attempts), str(detail.successes), str(detail.vacuous)));
    }
    lines.push(...sourceLines(detail, t), t('Origin: {0}', str(detail.origin)));
  }
  const issues = issueLines(detail.issues, t, run.kind);
  if (issues.length) {
    lines.push('', t('Issues:'), ...issues);
  }
  if (Array.isArray(detail.trace)) {
    lines.push('', t('Trace: one row per formal sample. Samples are not times (MAP-03).'), '', ...traceTable(detail.trace, t, detail.signals));
  }
  const moments = run.kind === 'formal' ? momentLines(detail, t) : [];
  if (moments.length) {
    lines.push('', ...moments);
  }
  lines.push(...replayLines(run.kind === 'unr' ? detail.replays : undefined, t));
  const p = isObject(detail.provenance) ? detail.provenance : undefined;
  if (p) {
    lines.push('', t('Provenance:'));
    if (run.kind === 'simulation' && isObject(p.coverage)) {
      const file = coverageFile(run.opened, detail);
      if (file) {
        lines.push(`files.coverage[${file.index}] · ${file.reference}`);
      }
      lines.push(coverageAssociation(p.coverage.verified === true, t));
    }
    for (const [name, value] of Object.entries(p)) {
      lines.push(`- ${name}: ${typeof value === 'object' && value !== null ? JSON.stringify(value) : str(value)}`);
    }
  }
  return lines.map(entry).join('\n') + '\n';
}
