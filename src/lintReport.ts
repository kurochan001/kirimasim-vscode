// Saved lint reports and related locations. Only the verified range returned by the workspace reader can open an editor.
import { createHash } from 'node:crypto';
import { isObject, Json, ListItem } from './protocol';
import { comparisonSpec, ComparisonSpec } from './lintComparison';
import { logText } from './records';
import type { Translate } from './text';

export type Span = [number, number, number, number];
type Severity = 'error' | 'warning' | 'advice';
export interface LintLocation {
  message: string;
  position: string;
  file?: string;
  span?: Span;
  reason?: string;
}

export interface Finding extends LintLocation {
  rule: string;
  severity: Severity;
  summary: string;
  details: string;
  related: LintLocation[];
  status: string;
  review: 'known-debt' | 'waived' | 'new';
  comparison?: ComparisonSpec;
  waiver?: { until: number; label: string; reason: string };
  originals: { origin: string; id: string; message: string; span: Span }[];
}

export function editorHash(text: string): string {
  return createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('hex');
}

function range(raw: unknown): Span | undefined {
  return Array.isArray(raw) && raw.length === 4 && raw.every((n) => Number.isSafeInteger(n) && n >= 0)
    && (raw[0] < raw[2] || (raw[0] === raw[2] && raw[1] < raw[3])) ? raw as Span : undefined;
}

function reason(code: unknown, t: Translate): string {
  switch (code) {
    case 'macro': return t('Macro expansion without a physical range');
    case 'no-location': case 'no-range': return t('No source range');
    case 'external': case 'outside': return t('Outside the selected project');
    case 'untracked': return t('The location is not among the checked inputs');
    case 'waived': return t('Waived in the saved report');
    case 'encoding': return t('The input is not UTF-8 text');
    default: return t('Invalid source range');
  }
}

function oneLine(text: string): string {
  return logText(text).replace(/[\x00-\x1f\u2028-\u202e\u2066-\u2069]/g, ' ');
}

function place(row: Record<string, unknown>, message: string, t: Translate): LintLocation {
  const loc = isObject(row.location) ? row.location : undefined;
  const position = loc ? oneLine([loc.path, loc.line, loc.column].join(':')) : '';
  const file = typeof row.file === 'string' ? row.file : undefined;
  const span = file && !row.reason ? range(row.range) : undefined;
  return { message, position, file, span, reason: span ? undefined : reason(row.reason, t) };
}

function waiverDetails(row: ListItem, t: Translate): Finding['waiver'] {
  const review = row.waiver;
  if (review === undefined) {
    return;
  }
  if (row.status !== 'waived' || !isObject(review) || typeof review.expires !== 'string'
      || typeof review.reviewer !== 'string' || typeof review.reason !== 'string'
      || !/^\d{4}-\d\d-\d\d$/.test(review.expires)) {
    throw new Error(t('Malformed lint finding.'));
  }
  const day = Date.parse(review.expires + 'T00:00Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== review.expires) {
    throw new Error(t('Malformed lint finding.'));
  }
  const reviewer = oneLine(review.reviewer).replace(/\$\(/g, '$\u200b(');
  return { until: day + 86400000, label: t('Reviewed by {0} · Valid through {1} UTC', reviewer, review.expires),
    reason: t('Waiver reason: {0}', oneLine(review.reason)) };
}

/** Only applied waivers supply a deadline. Recheck long deadlines without overflowing Node timers. */
export function waiverDelay(rows: Finding[], now: number): number | undefined {
  let earliest = Infinity;
  for (const row of rows) {
    if (row.waiver) {
      earliest = Math.min(earliest, row.waiver.until);
    }
  }
  return earliest === Infinity ? undefined : Math.max(0, Math.min(86400000, earliest - now));
}

export function finding(row: ListItem, t: Translate): Finding {
  const severity = row.severity;
  if (typeof row.ruleId !== 'string' || typeof row.message !== 'string'
      || (severity !== 'error' && severity !== 'warning' && severity !== 'advice')) {
    throw new Error(t('Malformed lint finding.'));
  }
  const rule = oneLine(row.ruleId);
  const summary = oneLine(typeof row.summary === 'string' ? row.summary : row.message);
  const source = place(row, logText(row.message), t);
  const related = (source.span || row.reason === 'macro') && Array.isArray(row.related) ? row.related.filter(isObject).map((link) =>
    place(link, typeof link.message === 'string' && link.message ? oneLine(link.message) : t('Related location'), t)) : [];
  const references = related.length ? [t('Related locations'), ...related.map((r) =>
    [r.message, r.position, r.reason].filter(Boolean).join(' · '))] : [];
  const evidence = isObject(row.evidence) && Object.keys(row.evidence).length
    ? [t('Evidence (example values are illustrative)'), logText(JSON.stringify(row.evidence, null, 2))] : [];
  const originals: Finding['originals'] = [];
  for (const diag of Array.isArray(row.originals) ? row.originals.filter(isObject) : []) {
    const span = range(diag.range);
    if (span && (diag.origin === 'slang' || diag.origin === 'slang-tidy') && typeof diag.id === 'string' && typeof diag.message === 'string') {
      originals.push({ origin: diag.origin, id: diag.id, message: diag.message, span });
    }
  }
  const review = row.status === 'known-debt' || row.status === 'waived' ? row.status : 'new';
  const status = review === 'known-debt' ? t('Known lint debt') : review === 'waived' ? t('Waived finding') : t('New finding');
  const comparison = source.span && source.span[0] === source.span[2] ? comparisonSpec(row) : undefined;
  const header = [rule, severity, status, row.confidence, source.position].filter(Boolean).join(' · ');
  const waiver = waiverDetails(row, t);
  return { ...source, rule, severity, summary, originals, related, status, review, comparison, waiver,
    details: [header, source.message, ...(waiver ? [waiver.label, waiver.reason] : []), ...evidence, ...references].join('\n\n') };
}

/** Counts are independent of the gate and may overlap, for example an expired, unused waiver. */
export function policyMessage(raw: unknown, t: Translate): string {
  if (!isObject(raw)) {
    throw new Error(t('Malformed lint finding.'));
  }
  const count = (name: string) => {
    const n = raw[name];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) {
      throw new Error(t('Malformed lint finding.'));
    }
    return n;
  };
  const ambiguous = count('ambiguous');
  const debt = count('unmatched');
  const unused = count('unused');
  const expired = count('expired');
  return [ambiguous && t('Ambiguous matches {0}', ambiguous), debt && t('Unmatched debt {0}', debt),
    unused && t('Unused waivers {0}', unused), expired && t('Expired waivers {0}', expired)].filter(Boolean).join(' · ');
}

/** The short digest is a display hint only. Never print the values of user defines. */
export function configurationLabel(profile: unknown, digest: unknown, t: Translate): string {
  if ((profile !== 'rtl' && profile !== 'tb' && profile !== 'mixed')
      || typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)) {
    throw new Error(t('Malformed lint finding.'));
  }
  return profile + ' · ' + digest.slice(0, 12);
}

function gateOutcome(gate: 'pass' | 'fail', rows: Finding[], t: Translate): string {
  return gate === 'fail' ? t('Lint failed') : rows.length ? t('Lint passed with findings') : t('Lint passed');
}

export function reportMessage(gate: 'pass' | 'fail', rows: Finding[], t: Translate): string {
  return t('{0} · Findings {1} · Without editor marks {2}', gateOutcome(gate, rows, t),
    rows.length, rows.filter((row) => !row.span).length);
}

/** A passing gate can have findings. This record says nothing about subsequent DUT execution. */
export function gateMessage(gate: 'pass' | 'fail', rows: Finding[], t: Translate): string {
  const outcome = gateOutcome(gate, rows, t);
  const counts = { 'known-debt': 0, waived: 0, new: 0 };
  for (const row of rows) {
    counts[row.review]++;
  }
  return t('{0} · New {1} · Known debt {2} · Waived {3}. See the regression record for DUT test status.',
    outcome, counts.new, counts['known-debt'], counts.waived);
}

/** Keep the first finding on ties and expose every finding through its own hover and diagnostic. */
export function summaries(rows: Finding[], t: Translate): Map<number, string> {
  const groups = new Map<number, { top: Finding; others: number }>();
  const weight = { error: 3, warning: 2, advice: 1 };
  for (const row of rows) {
    if (!row.span) {
      continue;
    }
    const line = row.span[0];
    const group = groups.get(line);
    if (!group) {
      groups.set(line, { top: row, others: 0 });
    } else {
      group.others++;
      if (weight[row.severity] > weight[group.top.severity]) {
        group.top = row;
      }
    }
  }
  const labels = new Map<number, string>();
  for (const [line, { top, others }] of groups) {
    const icon = top.severity === 'error' ? '✖' : top.severity === 'warning' ? '⚠' : 'ⓘ';
    const text = Array.from(top.summary);
    const short = text.length > 120 ? text.slice(0, 119).join('') + '…' : top.summary;
    labels.set(line, icon + ' ' + (others ? t('{0} (+{1} more)', short, others) : short));
  }
  return labels;
}

export function targets(raw: unknown): Map<string, string> {
  if (!Array.isArray(raw) || !raw.every((r: Json) => isObject(r) && typeof r.path === 'string'
      && typeof r.textSha256 === 'string' && /^[a-f0-9]{64}$/.test(r.textSha256))) {
    throw new Error('Invalid lint targets');
  }
  return new Map(raw.map((r) => [r.path, r.textSha256]));
}
