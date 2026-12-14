// Check that every message has its Japanese translation, and nothing else is in the bundles.
// Messages in src/ are single-quoted literals in calls t('...'); package.json uses %keys%.
// Usage: node scripts/check-l10n.mjs [--list]

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const problems = [];

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? files(join(dir, d.name)) : d.name.endsWith('.ts') ? [join(dir, d.name)] : []);
}

const messages = new Set();
for (const file of files(join(root, 'src'))) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
    messages.add(match[1].replace(/\\(.)/g, '$1'));
  }
  for (const match of text.matchAll(/\bt\(\s*[`"]/g)) {
    problems.push(`${file}: use a single-quoted literal in t(): ${text.slice(match.index, match.index + 40)}`);
  }
}

if (process.argv.includes('--list')) {
  console.log(JSON.stringify([...messages].sort(), null, 2));
  process.exit(0);
}

const bundle = JSON.parse(readFileSync(join(root, 'l10n', 'bundle.l10n.ja.json'), 'utf8'));
for (const m of messages) {
  if (!(m in bundle)) {
    problems.push(`l10n/bundle.l10n.ja.json lacks: ${m}`);
  }
}
for (const key of Object.keys(bundle)) {
  if (!messages.has(key)) {
    problems.push(`l10n/bundle.l10n.ja.json has an unused message: ${key}`);
  }
  const want = [...key.matchAll(/\{\d+\}/g)].map((x) => x[0]).sort().join();
  const have = [...bundle[key].matchAll(/\{\d+\}/g)].map((x) => x[0]).sort().join();
  if (want !== have) {
    problems.push(`placeholders differ for: ${key}`);
  }
}

const pkg = readFileSync(join(root, 'package.json'), 'utf8');
const nls = JSON.parse(readFileSync(join(root, 'package.nls.json'), 'utf8'));
const nlsJa = JSON.parse(readFileSync(join(root, 'package.nls.ja.json'), 'utf8'));
const used = new Set([...pkg.matchAll(/"%([^%"]+)%"/g)].map((m) => m[1]));
for (const key of used) {
  if (!(key in nls)) problems.push(`package.nls.json lacks: ${key}`);
  if (!(key in nlsJa)) problems.push(`package.nls.ja.json lacks: ${key}`);
}
for (const key of new Set([...Object.keys(nls), ...Object.keys(nlsJa)])) {
  if (!used.has(key)) problems.push(`package.nls has an unused key: ${key}`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`l10n: ${messages.size} messages and ${used.size} package keys have Japanese translations`);
