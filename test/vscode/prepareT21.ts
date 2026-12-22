// Pre-launch task for the dedicated T21 workspace. Keep generated files under out/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, 't21');
const source = join(__dirname, '..', '..', '..', 'docs', 'example', 'report.json');
const example = JSON.parse(readFileSync(source, 'utf8'));
const folders = ['a', 'b'].map(path => ({ path }));
for (const { path } of folders) {
  const folder = join(root, path);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'report.json'), JSON.stringify({ ...example, top: 'remote_' + path }));
}
writeFileSync(join(root, 't21.code-workspace'), JSON.stringify({ folders }));
