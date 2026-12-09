/* Golden-master comparison.
 *
 * A golden file is the recorded output of the current prototype. The test
 * fails when the output changes in any byte, which is exactly the question
 * "does it still behave the same?". Regenerate deliberately with:
 *
 *   npm run test:update
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const GOLDEN_DIR = path.resolve(__dirname, '..', 'fixtures', 'golden');

function formatFiles(files) {
  return files.map((file) => '# ' + file.name + '\n' + file.content).join('\n');
}

function checkGolden(name, actual) {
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

module.exports = { checkGolden, formatFiles, GOLDEN_DIR };
