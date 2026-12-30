import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { configurationLabel, editorHash, finding, gateMessage, policyMessage, reportMessage, summaries, waiverDelay } from '../src/lintReport';
import { comparisons } from '../src/lintComparison';
import { plain } from '../src/text';

const row = { itemId: 'p1', file: 'in.sv', ruleId: 'KL-TB-001', severity: 'warning', range: [2, 8, 2, 18],
  summary: 'X/Z may hide a mismatch', message: 'Flag X/Z', evidence: { example: '1\'bx' } };

test('P1 one summary per line, highest severity first with a stable tie', () => {
  const warning = finding(row, plain);
  const error = finding({ ...row, itemId: 'p2', severity: 'error', summary: 'Stop' }, plain);
  const other = finding({ ...row, itemId: 'p3', severity: 'error', summary: 'Also' }, plain);
  const info = finding({ ...row, itemId: 'p4', severity: 'advice', range: [1, 2, 1, 3] }, plain);
  const none = finding({ ...row, reason: 'macro' }, plain);
  assert.deepEqual([...summaries([warning, error, other, none, info], plain)],
    [[2, '✖ Stop (+2 more)'], [1, 'ⓘ X/Z may hide a mismatch']]);
  assert.match(warning.details, /illustrative[^]*1'bx/);
  assert.match(none.reason ?? '', /Macro/);
  assert.equal(none.span, undefined);
});

test('P1 invalid or missing coordinates, command links and secrets are not actionable', () => {
  for (const range of [null, [], [0, 2, 0, 2], [0, 1, -1, 4], [1, 0, 0, 0], [0, 0, 0, 1.5]]) {
    const bad = finding({ ...row, range, message: '[run](command:unsafe)\npassword=hidden' }, plain);
    assert.equal(bad.span, undefined);
    assert.doesNotMatch(bad.details, /command:|hidden/);
  }
  assert.throws(() => finding({ ...row, severity: 'other' }, plain));
});

test('P3 verified waiver details keep review text inert and hide credentials', () => {
  const waiver = { reason: '[link](command:run)\npassword=hidden', reviewer: 'review $(alert)\u202e', expires: '2028-02-29' };
  const reviewed = finding({ ...row, status: 'waived', reason: 'waived', waiver }, plain);
  assert.match(reviewed.details, /Reviewed by review .*Valid through 2028-02-29 UTC/);
  assert.match(reviewed.details, /Waiver reason: \[link\]/);
  assert.doesNotMatch(reviewed.details, /command:|hidden|\$\(alert\)|\u202e/);
  assert.equal(reviewed.span, undefined);
  assert.throws(() => finding({ ...row, waiver }, plain));
  for (const patch of [{ reason: [] }, { expires: '2027-02-29' }, { expires: '2028-2-1' }, { reviewer: 7 }]) {
    assert.throws(() => finding({ ...row, status: 'waived', waiver: { ...waiver, ...patch } }, plain));
  }
});

test('P3 recheck at the first UTC midnight after an applied waiver expires', () => {
  const reviewed = (expires: string) => finding({ ...row, status: 'waived', reason: 'waived',
    waiver: { reviewer: 'RTL', reason: 'A deliberate skip', expires } }, plain);
  const now = Date.parse('2027-01-01T01:00:00+01:00');
  const rows = [reviewed('2099-12-31'), finding(row, plain)];
  assert.equal(waiverDelay([], now), undefined);
  assert.equal(waiverDelay([rows[1]], now), undefined);
  assert.equal(waiverDelay(rows, now), 86400000);
  rows.push(reviewed('2026-12-31'));
  assert.equal(waiverDelay(rows, now - 1), 1);
  assert.equal(waiverDelay(rows, now), 0);
  assert.equal(waiverDelay(rows, now + 1), 0);
});

test('P1 compare editor text separately from the raw bytes checked by the reader', () => {
  const text = '日本😀\ntb\n';
  assert.equal(editorHash(text.replace(/\n/g, '\r\n')), createHash('sha256').update(text).digest('hex'));
  assert.notEqual(editorHash(text), editorHash(text + ' '));
});

test('P2 only mapped related locations of a verified finding can be selected', () => {
  const loc = { path: 'inc.svh', line: 4, column: 8 };
  const target = { message: 'declared here', location: loc, file: loc.path, range: [3, 5, 3, 11] };
  const related = [target, { ...target, reason: 'outside', message: '[go](command:run)' },
    { location: loc, reason: 'macro' }, { ...target, range: [0, 2, 0, 1] }];
  const found = finding({ ...row, related }, plain);
  assert.deepEqual(found.related.map((link) => link.span), [target.range, undefined, undefined, undefined]);
  assert.match(found.details, /declared here · inc.svh:4:8/);
  assert.match(found.details, /Macro expansion/);
  assert.doesNotMatch(found.details, /command:/);
  assert.deepEqual(finding({ ...row, related, reason: 'untracked' }, plain).related, []);
});

const spec = { originalSha256: editorHash('got != exp'), intents: ['reject-unknown', 'match-unknown'] };
const comparison = { ...row, origin: 'kirima-lint', status: 'new', scope: 'project', comparison: spec };

test('P3 locally reconstructed choices describe different X and Z policies', () => {
  const choices = finding(comparison, plain).comparison!;
  const input = comparisons(choices, 'got != exp', plain);
  assert.deepEqual(input.map((c) => c.replacement), ['$isunknown({got, exp}) || (got !== exp)', 'got !== exp']);
  assert.match(input[0].detail, /trigger the error/);
  assert.match(input[1].detail, /uninitialized/);
  const original = 'value$0\t!= ref_val';
  const changed = { ...choices, originalSha256: editorHash(original) };
  assert.equal(comparisons(changed, original, plain)[1].replacement, 'value$0 !== ref_val');
});

test('P3 no fixes for forged suggestions, multiple lines, waived findings or complex operands', () => {
  const invalid = [
    { status: 'known-debt' }, { status: 'waived' }, { scope: 'external' }, { origin: 'slang' }, { ruleId: 'other' },
    { reason: 'macro' }, { range: [0, 0, 1, 3] }, { comparison: {} }, { comparison: { ...spec, intents: ['other'] } },
    { comparison: { ...spec, intents: ['match-unknown', 'match-unknown'] } }, { comparison: { ...spec, originalSha256: 'x' } },
  ];
  for (const patch of invalid) {
    assert.equal(finding({ ...comparison, ...patch }, plain).comparison, undefined);
  }
  const parsed = finding(comparison, plain).comparison!;
  assert.deepEqual(comparisons(parsed, 'new != exp', plain), []);
  for (const lhs of ['call()', 'a.b', '`NAME', 'x[0]', 'exp', 'x /*comment*/', 'foo\n']) {
    const text = lhs + ' != exp';
    assert.deepEqual(comparisons({ ...parsed, originalSha256: editorHash(text) }, text, plain), []);
  }
});

test('P2 an unmapped expansion keeps verified argument links without making its own range editable', () => {
  const related = [{ file: 'tb.sv', location: { path: 'tb.sv', line: 4, column: 43 }, range: [3, 36, 3, 38] },
    { reason: 'macro', location: { path: 'tb.sv', line: 4, column: 11 } }];
  const macro = finding({ ...comparison, related, reason: 'macro' }, plain);
  assert.equal(macro.span, undefined);
  assert.equal(macro.comparison, undefined);
  assert.deepEqual(macro.related.map((r) => r.span), [[3, 36, 3, 38], undefined]);
  for (const reason of ['untracked', 'outside', 'external', 'waived', 'invalid-range']) {
    assert.deepEqual(finding({ ...comparison, related, reason }, plain).related, []);
  }
});

test('P3 show only nonzero policy counts, independently of finding counts', () => {
  const none = { ambiguous: 0, unmatched: 0, unused: 0, expired: 0 };
  assert.equal(policyMessage(none, plain), '');
  assert.equal(policyMessage({ ...none, unused: 1, expired: 1 }, plain), 'Unused waivers 1 · Expired waivers 1');
  assert.equal(policyMessage({ ...none, ambiguous: 3, unmatched: 2 }, plain), 'Ambiguous matches 3 · Unmatched debt 2');
  for (const invalid of [undefined, null, '3', -1, 2.5, Infinity, false]) {
    assert.throws(() => policyMessage({ ...none, unused: invalid }, plain));
  }
});

test('P5 label the checked configuration and distinguish clean and unmarked results', () => {
  assert.equal(configurationLabel('tb', '1234567890abcdef'.repeat(4), plain), 'tb · 1234567890ab');
  assert.throws(() => configurationLabel('tb', 'a'.repeat(12), plain));
  assert.throws(() => configurationLabel('project', '0'.repeat(64), plain));
  const hidden = finding({ ...row, reason: 'macro' }, plain);
  assert.equal(reportMessage('pass', [hidden], plain), 'Lint passed with findings · Findings 1 · Without editor marks 1');
  assert.match(reportMessage('pass', [], plain), /^Lint passed · Findings 0/);
  assert.match(reportMessage('fail', [finding(row, plain), hidden], plain), /^Lint failed · Findings 2 · Without editor marks 1/);
});

test('P5 report the lint gate independently of review counts and DUT tests', () => {
  const rows = ['new', 'waived', 'known-debt'].map((status) => finding({ ...row, status }, plain));
  assert.match(gateMessage('fail', rows, plain), /^Lint failed · New 1 · Known debt 1 · Waived 1\. See the regression record/);
  assert.match(gateMessage('pass', rows.slice(1), plain), /^Lint passed with findings · New 0/);
  assert.match(gateMessage('pass', [], plain), /^Lint passed · New 0 · Known debt 0 · Waived 0/);
});
