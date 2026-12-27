import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('S2 the patterns of the language are regular expressions, also in the oldest supported VS Code', () => {
  const { wordPattern, folding: { markers } } = JSON.parse(readFileSync('syntaxes/spice.language.json', 'utf8'));
  assert.deepEqual('X1 in v(out) gain={2*k}'.match(new RegExp(wordPattern, 'g')), ['X1', 'in', 'v', 'out', 'gain', '2*k']);
  const [start, end] = [markers.start, markers.end].map((source: string) => new RegExp(source));
  assert.ok(start.test('.SUBCKT amp a b') && end.test('.ends amp') && start.test('  .control') && !end.test('.end') && !start.test('.ic v(a)=1'));
  assert.ok(!/\(\?[a-z-]+[:)]/.test(wordPattern + markers.start + markers.end), 'no inline flags');
});
