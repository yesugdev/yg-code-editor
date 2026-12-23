import { execFileSync } from 'node:child_process';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
execFileSync(path.join(root, 'compiler/bin/g++.exe'),
  ['-std=c++20', '-O2', '-s', '-Wall', '-municode', 'native/judge.cpp', '-o', 'native/judge.exe', '-static'],
  { cwd: root, stdio: 'inherit' });
