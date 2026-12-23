'use strict';
const fs = require('node:fs');
const path = require('node:path');

/**
 * Creates and returns the first usable "Yesug Code" folder. `parents` are functions because looking one up can
 * itself fail: Windows may point Documents at a OneDrive folder that no longer exists.
 */
function pickWorkspace(parents) {
  let last;
  for (const parent of parents) {
    try {
      const base = parent();
      if (!base || !fs.statSync(base).isDirectory()) continue;
      const dir = path.join(base, 'Yesug Code');
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch (e) { last = e; }
  }
  throw last || new Error('Файл хадгалах хавтас үүсгэж чадсангүй.');
}

module.exports = { pickWorkspace };
