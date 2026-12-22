import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { designLines, readDesignDetail } from '../src/design';
import { detailDocument, runFields } from '../src/format';
import { DetailResult, ServiceError } from '../src/protocol';
import { viewOf } from '../src/runs';
import { plain } from '../src/text';

const path = 'docs/example/design.json';
const { tool, instances } = JSON.parse(readFileSync(path, 'utf8'));
const design = { kind: 'design', path, rootName: 'fixtures', opened: { total: 4, tool } };

test('T13 identifies the declared parent and distinguishes raw bytes from UTF-8', () => {
  const param = { name: 'TEXT', kind: 'value', constType: 'string', value: 'ÿ', override: 'assignment' };
  const leaf = { kind: 'module', definition: 'label_cell', parentPath: 'byte_demo.nested' };
  const full = designLines({ ...leaf, parentExported: true, parameters: [param] }, plain).join('\n');
  assert.ok(full.includes('Parent instance · byte_demo.nested\n'));
  assert.ok(full.includes('TEXT = "ÿ"'));
  assert.ok(!full.includes('Original bytes'));
  const filtered = designLines({
    ...leaf, parentExported: false, parameters: [{ ...param, valueHex: 'ff' }],
  }, plain).join('\n');
  assert.ok(filtered.includes('Parent instance · byte_demo.nested (outside this export)'));
  assert.ok(filtered.includes('TEXT = "ÿ"  ·  Original bytes (hex) ff'));
  assert.ok(!designLines({ ...leaf, parentPath: undefined }, plain).join('\n').includes('Parent instance'));
});

test('T40 only a frame limit starts a second request for an instance', async () => {
  const detail = { runId: 'r1', itemId: 'p3', origin: 'instances[2]', ...instances[2] };
  const current = () => true;
  assert.equal(await readDesignDetail('r1', 'p3', path, async () => detail, current), detail);
  for (const error of [ServiceError.of('TIMEOUT', 'timeout'), ServiceError.of('LIMIT_EXCEEDED', 'file', { path })]) {
    let calls = 0;
    await assert.rejects(readDesignDetail('r1', 'p3', path, async () => { calls++; throw error; }, current), error);
    assert.equal(calls, 1);
  }
});

test('T13 and T40 verify the complete design before decoding a split character or showing ports', async () => {
  const ids = { runId: 'r1', itemId: 'p3', origin: 'instances[2]' };
  const detail = { ...ids, ...instances[2], name: '階層😀' };
  const bytes = Buffer.from(JSON.stringify(detail));
  const split = bytes.indexOf('😀') + 1;
  const digest = createHash('sha256').update(bytes).digest('hex');
  const read = async (offset?: number): Promise<DetailResult> => {
    if (offset === undefined) {
      throw ServiceError.of('LIMIT_EXCEEDED', 'frame');
    }
    assert.ok(offset === 0 || offset === split);
    const data = bytes.subarray(offset, offset === 0 ? split : undefined);
    return { ...ids, designBlock: { path, offset, size: bytes.length, sha256: digest,
      base64: data.toString('base64'), next: offset === 0 ? split : null } };
  };
  const run = (last: (part: DetailResult) => DetailResult, current = () => true) =>
    readDesignDetail('r1', 'p3', path, async (offset) => {
      const response = await read(offset);
      return offset === split ? last(response) : response;
    }, current);
  assert.deepEqual(await run((part) => part), detail);
  const changed = { ...ids, changed: { path, reason: 'changed' } };
  assert.deepEqual(await run(() => changed), changed);
  for (const update of [{ path: 'other' }, { offset: 0 }, { next: split }, { sha256: '0'.repeat(64) },
    { size: bytes.length + 1 }, { base64: Buffer.alloc(bytes.length - split).toString('base64') }]) {
    assert.equal(await run((part) => ({ ...part, designBlock: { ...part.designBlock as object, ...update } })), undefined);
  }
  assert.equal(await run((part) => ({ ...part, itemId: 'p4' })), undefined);
  assert.equal(await run((part) => ({ ...part, runId: 'r2' })), undefined);
  let active = true;
  assert.equal(await run((part) => { active = false; return part; }, () => active), undefined);
});

test('T13: static designs identify the tool and never show a verification verdict', () => {
  assert.equal(viewOf('design'), 'design');
  const rows = Object.fromEntries(runFields(design, plain));
  assert.match(rows.Tool, /kirimasim 0.6.2 slang/);
  assert.equal(rows.Instances, '4');
  assert.ok(!('Overall verdict' in rows));
  const text = detailDocument(design, { ...instances[2], name: instances[2].path, origin: 'instances[2]' }, plain);
  assert.match(text, /demo\.\\child\.0 /);
  assert.match(text, /source unverified/);
  assert.match(text, /packed \[31:16\] · 16 bits/);
  assert.match(text, /#2  output  single .*packed \[0:0\].*vector=true/);
  assert.match(text, /#3  input  scalar .*vector=false/);
  assert.match(text, /#5  interface  link  → demo.link$/m);
  assert.match(text, /4'b10xz  ·  override=none/);
  assert.doesNotMatch(text, /vacuous|attempts/);
});

test('T40 preserves exact decimal text and flags only the values too large to check', () => {
  const wide = 10n ** 4300n;
  const values = [
    { bin: '1101', dec: '-3' }, { bin: '1101', dec: '13' }, { bin: '1'.repeat(64), dec: '18446744073709551615' },
    { bin: wide.toString(2), dec: wide.toString(), decimalUnchecked: true },
  ];
  const lines = designLines({
    kind: 'module', definition: 'top',
    parameters: values.map((value, index) => ({ name: 'P' + index, kind: 'value', value, override: 'none' })),
  }, plain).filter((line) => line.startsWith('parameter '));
  assert.equal(lines.length, 4);
  for (const [i, { bin, dec }] of values.entries()) {
    assert.ok(lines[i].includes(`P${i} = ${bin.length}'b${bin}  (${dec})`));
    assert.equal(lines[i].includes('Decimal value too long to verify'), i === 3);
  }
});

test('T40: type parameters, empty strings and port parts keep their original meaning', () => {
  const type = { text: 'word', typedef: 'word', packed: [{ left: 1, right: -2 }], unpacked: [] };
  const lines = designLines({
    kind: 'module', definition: 'pipe',
    ports: [{ index: 0, kind: 'multi', direction: 'input', type, parts: [
      { index: 0, kind: 'data', direction: 'input', name: 'a', type, lowConn: 'top.a', lowConnKind: 'net' },
      { index: 1, kind: 'null' },
    ] }],
    parameters: [
      { name: 'T', kind: 'type', type, override: 'defparam' },
      { name: 's', kind: 'value', local: true, constType: 'string', value: '', override: 'none' },
    ],
  }, plain);
  assert.ok(lines.some((l) => l.startsWith('#0  input  ') && l.endsWith('Port parts (2)')));
  assert.ok(lines.includes('    #1  null'));
  assert.ok(lines.includes('        low   net top.a'));
  assert.ok(lines.some((l) => l.includes('parameter type T = word · typedef word · packed [1:-2]  ·  override=defparam')));
  assert.ok(lines.some((l) => l.includes('localparam s = ""')));
  assert.doesNotMatch(lines.join('\n'), /bits|undefined/);
});
