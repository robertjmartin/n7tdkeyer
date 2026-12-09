/* Golden-master comparison.
 *
 * A golden file is the recorded output of the current prototype. The test
 * fails when the output changes in any byte, which is exactly the question
 * "does it still behave the same?". Regenerate deliberately with:
 *
 *   npm run test:update
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const GOLDEN_DIR = path.resolve(HERE, '..', 'fixtures', 'golden');

export function formatFiles(files) {
  return files.map((file) => '# ' + file.name + '\n' + file.content).join('\n');
}

export function checkGolden(name, actual) {
  const file = path.join(GOLDEN_DIR, name);
  const text = typeof actual === 'string' ? actual : JSON.stringify(actual, null, 2) + '\n';

  if (process.env.UPDATE_GOLDEN === '1') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return;
  }

  if (!fs.existsSync(file)) {
    assert.fail('Missing golden file ' + name + '. Run `npm run test:update` and review the diff.');
  }
  assert.equal(text, fs.readFileSync(file, 'utf8'),
    'Golden mismatch in ' + name + '. If the change is intended, run `npm run test:update`.');
}
