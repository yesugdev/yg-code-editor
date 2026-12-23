'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pickWorkspace } = require('../src/workspace');

test('falls back when Documents is missing, unknown or unusable', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yesug-ws-'));
  try {
    const file = path.join(home, 'a-file');
    fs.writeFileSync(file, '');
    const dir = pickWorkspace([
      () => { throw new Error("Failed to get 'documents' path"); },
      () => path.join(home, 'OneDrive', 'Documents'), () => file, () => '', () => home,
    ]);
    assert.equal(dir, path.join(home, 'Yesug Code'));
    assert.ok(fs.statSync(dir).isDirectory());
    assert.ok(!fs.existsSync(path.join(home, 'OneDrive')));
    assert.throws(() => pickWorkspace([() => path.join(home, 'nope')]));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
