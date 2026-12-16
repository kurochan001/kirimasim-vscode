import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { designLines } from '../src/design';
import { detailDocument, runFields } from '../src/format';
import { viewOf } from '../src/runs';
import { plain } from '../src/text';

const path = 'docs/example/design.json';
const { tool, instances } = JSON.parse(readFileSync(path, 'utf8'));
const design = { kind: 'design', path, rootName: 'fixtures', opened: { total: 4, tool } };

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
  assert.ok(lines.includes('    #1  null'));
  assert.ok(lines.includes('        low   net top.a'));
  assert.ok(lines.some((l) => l.includes('parameter type T = word · typedef word · packed [1:-2]  ·  override=defparam')));
  assert.ok(lines.some((l) => l.includes('localparam s = ""')));
  assert.doesNotMatch(lines.join('\n'), /bits|undefined/);
});
