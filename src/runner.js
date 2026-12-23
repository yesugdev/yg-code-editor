'use strict';
// Compiling and judging. No Electron imports, so it can be tested with plain node.
const { spawn, execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const MAX_SHOWN = 200_000;
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

const RELEASE = ['-O2'];
// Out-of-range access, bad iterators and undefined behaviour stop the program instead of passing silently.
const CHECKED = ['-O1', '-g', '-D_GLIBCXX_DEBUG', '-fsanitize=undefined', '-fsanitize-trap=undefined'];

function splitFlags(s) {
  return (String(s || '').match(/"[^"]*"|\S+/g) || []).map((f) => f.replace(/^"|"$/g, ''));
}

function parseDiagnostics(text, source) {
  const lines = source.split('\n');
  const out = [];
  for (const row of text.split(/\r?\n/)) {
    const m = /^main\.cpp:(\d+):(?:(\d+):)? (fatal error|error|warning|note): (.*)$/.exec(row);
    if (!m) continue;
    const line = Number(m[1]);
    // GCC reports byte columns; the editor counts UTF-16 units.
    const col = Buffer.from(lines[line - 1] || '').subarray(0, Number(m[2] || 1) - 1).toString().length + 1;
    out.push({ line, col, kind: m[3] === 'fatal error' ? 'error' : m[3], message: m[4] });
  }
  return out;
}

const tokens = (s) => s.match(/\S+/g) || [];
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Whitespace-insensitive comparison; numbers may differ by `eps` (absolute or relative) when eps > 0. */
function sameOutput(actual, expected, eps = 0) {
  const a = tokens(actual), b = tokens(expected);
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    if (x === b[i]) return true;
    if (!(eps > 0) || !NUM.test(x) || !NUM.test(b[i])) return false;
    const p = Number(x), q = Number(b[i]);
    return Math.abs(p - q) <= eps * Math.max(1, Math.abs(q));
  });
}

function killTree(child) {
  if (child.exitCode === null && child.pid) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
}

class Runner {
  constructor({ compilerDir, judge, dataDir }) {
    this.gpp = path.join(compilerDir, 'bin', 'g++.exe');
    this.judge = judge;
    this.dataDir = dataDir;
    this.active = new Set();
    this.pch = new Map();
    this.env = { ...process.env };
    for (const k of Object.keys(this.env)) if (/^path$/i.test(k)) delete this.env[k]; // usually spelled "Path"
    this.env.PATH = `${path.join(compilerDir, 'bin')};${process.env.PATH || ''}`;
    // A user's own GCC variables would make our compiler pick up foreign headers.
    for (const k of Object.keys(this.env))
      if (/^(CPATH|C_INCLUDE_PATH|CPLUS_INCLUDE_PATH|LIBRARY_PATH|GCC_EXEC_PREFIX|COMPILER_PATH)$/i.test(k)) delete this.env[k];
  }

  exec(file, args, { cwd, tracked = true, low = false } = {}) {
    // Stop may arrive between two processes, when there is nothing to kill yet.
    if (tracked && this.stopped) return Promise.resolve({ code: -1, out: '', err: '' });
    return new Promise((resolve, reject) => {
      const child = spawn(file, args, { cwd, env: this.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      if (low && child.pid) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
      if (tracked) this.active.add(child);
      const out = [], err = [];
      let size = 0;
      const take = (list) => (d) => { if ((size += d.length) < 4e6) list.push(d); };
      child.stdout.on('data', take(out));
      child.stderr.on('data', take(err));
      child.on('error', (e) => { this.active.delete(child); reject(e); });
      child.on('close', (code) => {
        this.active.delete(child);
        resolve({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() });
      });
    });
  }

  stop() {
    this.stopped = true;
    for (const c of this.active) killTree(c);
  }

  async version() {
    return (await this.exec(this.gpp, ['-dumpfullversion'], { tracked: false })).out.trim();
  }

  flags(opt) {
    return [`-std=${opt.std}`, ...(opt.checked ? CHECKED : RELEASE), ...splitFlags(opt.flags)];
  }

  /** Precompiles <bits/stdc++.h> for these flags. Runs in the background; compiling works without it. */
  warmUp(opt) {
    const flags = this.flags(opt);
    const key = sha(flags.join('\0'));
    if (this.pch.has(key)) return this.pch.get(key).promise;
    const entry = { ready: false };
    const root = path.join(this.dataDir, 'pch');
    const dir = path.join(root, key);
    const target = path.join(dir, 'bits', 'stdc++.h.gch');
    entry.promise = (async () => {
      const stamp = String((await fsp.stat(this.gpp)).mtimeMs);
      const stampFile = path.join(dir, 'stamp');
      const old = await fsp.readFile(stampFile, 'utf8').catch(() => '');
      if (old !== stamp || !fs.existsSync(target)) {
        await fsp.mkdir(path.dirname(target), { recursive: true });
        const src = path.join(dir, 'all.h');
        await fsp.writeFile(src, '#include <bits/stdc++.h>\n');
        const real = (await this.exec(this.gpp, ['-std=c++20', '-H', '-fsyntax-only', '-x', 'c++', src], { tracked: false, low: true }))
          .err.split(/\r?\n/).find((l) => l.startsWith('. '))?.slice(2);
        if (!real) return false;
        const tmp = path.join(dir, 'building.gch');
        const r = await this.exec(this.gpp, [...flags, '-x', 'c++-header', real, '-o', tmp], { tracked: false, low: true });
        if (r.code !== 0) return false;
        await fsp.rename(tmp, target);
        await fsp.writeFile(stampFile, stamp);
      }
      await fsp.utimes(dir, new Date(), new Date());
      await this.prune(root, 3);
      return (entry.ready = true);
    })().catch(() => false);
    entry.dir = dir;
    this.pch.set(key, entry);
    return entry.promise;
  }

  /** Keeps the `n` most recently used sub-directories of a cache directory. */
  async prune(root, n) {
    const dirs = [];
    for (const name of await fsp.readdir(root).catch(() => [])) {
      const p = path.join(root, name);
      dirs.push({ p, name, t: (await fsp.stat(p)).mtimeMs });
    }
    for (const d of dirs.sort((a, b) => b.t - a.t).slice(n)) {
      await fsp.rm(d.p, { recursive: true, force: true }).catch(() => {});
      this.pch.delete(d.name);
    }
  }

  async compile(file, source, opt) {
    const flags = this.flags(opt);
    const dir = path.join(this.dataDir, 'build', sha(file.toLowerCase()));
    await fsp.mkdir(dir, { recursive: true });
    const t0 = Date.now();
    const local = /^[ \t]*#[ \t]*include[ \t]*"/m.test(source); // local headers may change without the source changing
    const exe = path.join(dir, `p-${sha(flags.join('\0') + '\0' + source)}.exe`);
    if (!local && this.last?.exe === exe && fs.existsSync(exe)) return { ...this.last, cached: true, ms: 0 };

    for (const f of await fsp.readdir(dir)) if (/^p-.*\.exe$/.test(f)) await fsp.rm(path.join(dir, f), { force: true }).catch(() => {});
    await fsp.writeFile(path.join(dir, 'main.cpp'), source);
    const pch = this.pch.get(sha(flags.join('\0')));
    const args = [
      ...flags, '-fdiagnostics-color=never', '-fdiagnostics-column-unit=byte',
      ...(pch?.ready ? ['-I', pch.dir] : []),
      '-iquote', path.dirname(file),
      'main.cpp', '-o', path.basename(exe), '-static', '-Wl,--stack,268435456',
    ];
    const r = await this.exec(this.gpp, args, { cwd: dir });
    const text = r.err + r.out;
    const res = { ok: r.code === 0 && fs.existsSync(exe), exe, output: text, diagnostics: parseDiagnostics(text, source), ms: Date.now() - t0 };
    this.last = res.ok ? res : null;
    fsp.utimes(dir, new Date(), new Date()).then(() => this.prune(path.join(this.dataDir, 'build'), 20)).catch(() => {});
    return res;
  }

  async test(exe, cwd, t, opt) {
    const dir = path.dirname(exe);
    const [fin, fout, ferr] = ['in', 'out', 'err'].map((x) => path.join(dir, `test.${x}`));
    await fsp.writeFile(fin, t.input);
    const r = await this.exec(this.judge, ['run', exe, cwd, fin, fout, ferr, String(opt.timeLimit), String(opt.memoryLimit)]);
    if (this.stopped) return { id: t.id, verdict: 'stopped' };
    const j = JSON.parse(r.out);
    if (j.status === 'error') return { id: t.id, verdict: 'error', code: j.code };
    const stdout = await fsp.readFile(fout, 'utf8');
    const stderr = await fsp.readFile(ferr, 'utf8');
    let verdict;
    if (j.status !== 'ok') verdict = j.status;
    else if (j.code !== 0) verdict = j.kb >= opt.memoryLimit * 1024 * 0.9 || /bad_alloc/.test(stderr) ? 'mle' : 're';
    else if (!t.expected.trim()) verdict = 'done';
    else verdict = sameOutput(stdout, t.expected, opt.eps) ? 'ac' : 'wa';
    return {
      id: t.id, verdict, ms: j.ms, kb: j.kb, code: j.code,
      stdout: stdout.slice(0, MAX_SHOWN), stderr: stderr.slice(0, MAX_SHOWN), truncated: stdout.length > MAX_SHOWN,
    };
  }

  /** Compiles once, then runs the tests one at a time so timings stay reliable. */
  async run({ file, source, tests, opt }, emit) {
    if (this.busy) return { busy: true };
    this.busy = true;
    this.stopped = false;
    try {
      const c = await this.compile(file, source, opt);
      if (this.stopped) return { stopped: true };
      emit({ type: 'compiled', ok: c.ok, output: c.output, diagnostics: c.diagnostics, ms: c.ms, cached: !!c.cached });
      if (!c.ok) return { ok: false };
      for (const t of tests) {
        if (this.stopped) return { stopped: true };
        emit({ type: 'start', id: t.id });
        emit({ type: 'result', result: await this.test(c.exe, path.dirname(file), t, opt) });
      }
      return { ok: true, exe: c.exe };
    } finally {
      this.busy = false;
    }
  }

  openConsole(exe, cwd, retry = true) {
    const child = spawn(this.judge, ['console', exe, cwd], { detached: true, stdio: ['pipe', 'ignore', 'ignore'], env: this.env });
    child.stdin.on('error', () => {}); // the window may already be gone
    child.on('error', () => {});
    // Our console exits with 0. Any other code this early means its window was torn down while opening,
    // which can happen when the previous window is still closing, so open it again once.
    const opened = Date.now();
    child.on('exit', (code) => {
      if (retry && code !== 0 && this.console === child && Date.now() - opened < 1000) this.openConsole(exe, cwd, false);
    });
    child.unref();
    child.stdin.unref();
    this.console = child;
  }

  /** Closes the console opened last, together with the program in it. */
  async closeConsole() {
    const child = this.console;
    this.console = null;
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise((r) => child.once('exit', r));
    child.stdin.write('x');
    const timer = setTimeout(() => child.kill(), 1500);
    await gone;
    clearTimeout(timer);
  }
}

module.exports = { Runner, sameOutput, parseDiagnostics };
