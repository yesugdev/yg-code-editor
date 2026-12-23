// Downloads the pinned WinLibs GCC, verifies it, and keeps only what C++ needs in ./compiler.
// Usage: node scripts/prepare-compiler.mjs [path-to-already-extracted-mingw64]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL_ = 'https://github.com/brechtsanders/winlibs_mingw/releases/download/16.2.0posix-23.1.3-14.0.0-ucrt-r3/winlibs-x86_64-posix-seh-gcc-16.2.0-mingw-w64ucrt-14.0.0-r3.7z';
const SHA256 = 'db014a73b71907c6c778fd1c938056cddcae9023f89f8dfff7783d9e45baf975';
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'compiler');

let src = process.argv[2];
let work;
if (!src) {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'yesug-gcc-'));
  const res = await fetch(URL_);
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== SHA256) throw new Error(`Checksum mismatch: ${got}`);
  fs.writeFileSync(path.join(work, 'gcc.7z'), buf);
  execFileSync('C:\\Windows\\System32\\tar.exe', ['-xf', 'gcc.7z'], { cwd: work });
  src = path.join(work, 'mingw64');
}

const keepBin = new Set(['g++.exe', 'as.exe', 'ld.exe', 'ld.bfd.exe']);
const skip = [
  /^(share)(\/|$)/,
  /(^|\/)(f951|cc1|cc1obj|cc1objplus|lto-dump|gnat1)\.exe$/,
  /(^|\/)finclude(\/|$)/,
  /libgfortran|libcaf_|libgccjit|libgdiagnostics|libobjc/,
  /(^|\/)(cmake|pkgconfig|install-tools)(\/|$)/,
  /(^|\/)(lib)?python3/,
  /(^|\/)default-manifest\.o$/, // optional; breaks linking when the install path contains a space
  /\.la$/,
];
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, {
  recursive: true,
  filter(s) {
    const r = path.relative(src, s).replaceAll('\\', '/');
    if (!r) return true;
    if (/^bin\/[^/]+$/.test(r)) return keepBin.has(path.basename(r)) || r.endsWith('.dll');
    return !skip.some((x) => x.test(r));
  },
});

// Drop DLLs in bin that no kept executable or DLL refers to (GCC's own runtime DLLs always stay).
const bin = path.join(out, 'bin');
const exes = [];
for (const e of fs.readdirSync(out, { recursive: true, withFileTypes: true }))
  if (e.isFile() && /\.exe$/i.test(e.name)) exes.push(path.join(e.parentPath, e.name));
const dlls = fs.readdirSync(bin).filter((f) => f.endsWith('.dll'));
const needed = new Set(['libstdc++-6.dll', 'libgcc_s_seh-1.dll', 'libwinpthread-1.dll', 'libgomp-1.dll', 'libquadmath-0.dll', 'libatomic-1.dll']);
const queue = [...exes, ...[...needed].map((d) => path.join(bin, d))];
while (queue.length) {
  const data = fs.readFileSync(queue.pop());
  for (const d of dlls) if (!needed.has(d) && data.includes(d)) { needed.add(d); queue.push(path.join(bin, d)); }
}
for (const d of dlls) if (!needed.has(d)) fs.rmSync(path.join(bin, d));

// Make every tool accept non-ASCII paths, such as C:\\Users\\Есүг.
const tool = path.join(os.tmpdir(), `yesug-manifest-${process.pid}.exe`);
execFileSync(path.join(bin, 'g++.exe'), ['-O2', '-municode', path.join(root, 'native', 'utf8-manifest.cpp'), '-o', tool, '-static'], { stdio: 'inherit' });
const plain = exes.filter((e) => !fs.readFileSync(e).includes('activeCodePage'));
execFileSync(tool, plain, { stdio: 'inherit' });
fs.rmSync(tool);

if (work) fs.rmSync(work, { recursive: true, force: true });
let size = 0;
for (const e of fs.readdirSync(out, { recursive: true, withFileTypes: true }))
  if (e.isFile()) size += fs.statSync(path.join(e.parentPath, e.name)).size;
console.log(`compiler ready: ${(size / 1048576).toFixed(0)} MB, dlls: ${[...needed].join(' ')}`);
