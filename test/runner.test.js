'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Runner, sameOutput } = require('../src/runner');

const root = path.resolve(__dirname, '..');
// Set YESUG_RESOURCES to test an installed copy instead of the working tree.
const res = process.env.YESUG_RESOURCES;
const compilerDir = res ? path.join(res, 'compiler') : path.join(root, 'compiler');
const judge = res ? path.join(res, 'judge.exe') : path.join(root, 'native', 'judge.exe');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yesug тест '));
test.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

const opt = { std: 'c++20', flags: '-Wall -Wextra', timeLimit: 1000, memoryLimit: 256, eps: 0, checked: false };
let n = 0;
async function go(source, tests = [{ input: '', expected: '' }], o = {}, prepare) {
  const dir = path.join(base, `бодлого ${++n}`);
  fs.mkdirSync(dir);
  const r = new Runner({ compilerDir, judge, dataDir: path.join(dir, 'data') });
  const merged = { ...opt, ...o };
  if (prepare) await prepare(r, merged, dir);
  const ev = [];
  const end = await r.run({ file: path.join(dir, 'a.cpp'), source, tests: tests.map((t, id) => ({ id, ...t })), opt: merged }, (e) => ev.push(e));
  return { r, dir, end, compiled: ev.find((e) => e.type === 'compiled'), results: ev.filter((e) => e.type === 'result').map((e) => e.result) };
}
const H = '#include <bits/stdc++.h>\nusing namespace std;\n';
const verdict = async (src, o, t) => (await go(H + src, t, o)).results[0].verdict;

test('sameOutput', () => {
  assert.ok(sameOutput('1 2\n3 \n', '1  2 3'));
  assert.ok(!sameOutput('1 2', '1 2 3'));
  assert.ok(!sameOutput('0.3333333', '0.3333334'));
  assert.ok(sameOutput('0.3333333', '0.3333334', 1e-6));
  assert.ok(!sameOutput('yes', 'no', 1));
});

const conc = { concurrency: 3 };
test('compiler and judge', conc, async (t) => {
  const cases = {
    'AC, WA and no expected output': async () => {
      const x = await go(H + 'int main(){int a,b;cin>>a>>b;cout<<a+b<<endl;}', [
        { input: '1 2', expected: '3' }, { input: '1 2', expected: '4' }, { input: '5 5', expected: '' }]);
      assert.deepEqual(x.results.map((r) => r.verdict), ['ac', 'wa', 'done']);
      assert.equal(x.results[2].stdout.trim(), '10');
      assert.ok(x.results[0].kb > 0);
    },
    'compile error has a position, after non-ASCII text': async () => {
      const x = await go('int main(){\n\tauto s = "сайн"; foo();\n}\n');
      assert.equal(x.compiled.ok, false);
      const d = x.compiled.diagnostics.find((e) => e.kind === 'error');
      assert.deepEqual([d.line, d.col], [2, 19]);
    },
    'infinite loop is TLE': async () => assert.equal(await verdict('int main(){volatile int x=0;for(;;)x=x+1;}'), 'tle'),
    'sleeping forever is stopped': async () => assert.equal(await verdict('int main(){for(;;)this_thread::sleep_for(1s);}', { timeLimit: 200 }), 'idle'),
    'null write is RE': async () => assert.equal(await verdict('int main(){volatile int*p=nullptr;*p=1;}'), 're'),
    'too much memory is MLE': async () => assert.equal(await verdict('int main(){vector<vector<int>>v;for(;;)v.emplace_back(1<<20,1);}', { timeLimit: 5000 }), 'mle'),
    'endless output is stopped': async () => assert.equal(await verdict('int main(){for(;;)puts("xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");}', { timeLimit: 20000 }), 'ole'),
    'recursion one million deep': async () => assert.equal(await verdict('int f(int n){volatile char b[64];b[0]=n;return n?f(n-1)+b[0]*0+1:0;}int main(){cout<<f(1000000);}', {}, [{ input: '', expected: '1000000' }]), 'ac'),
    'checked mode catches out-of-range': async () => {
      const src = 'int main(){vector<int>v(3);int i;cin>>i;v[i]=1;cout<<v[i];}';
      assert.equal(await verdict(src, { checked: true }, [{ input: '3', expected: '' }]), 're');
    },
    'checked mode catches overflow': async () => assert.equal(await verdict('int main(){int x;cin>>x;x+=x;cout<<x;}', { checked: true }, [{ input: '2000000000', expected: '' }]), 're'),
    'precompiled header, pragmas, pbds and C++23': async () => {
      const warm = async (r, o) => assert.equal(await r.warmUp(o), true);
      const src = '#pragma GCC optimize("O3,unroll-loops")\n#pragma GCC target("avx2")\n' + H +
        '#include <ext/pb_ds/assoc_container.hpp>\nint main(){__gnu_pbds::tree<int,__gnu_pbds::null_type,less<int>,__gnu_pbds::rb_tree_tag,__gnu_pbds::tree_order_statistics_node_update>t;t.insert(4);cout<<t.order_of_key(9);}';
      const x = await go(src, [{ input: '', expected: '1' }], { std: 'c++23' }, warm);
      assert.equal(x.results[0]?.verdict, 'ac', x.compiled.output);
    },
    'precompiled header with default flags, then a cached build': async () => {
      const warm = async (r, o) => assert.equal(await r.warmUp(o), true);
      const y = await go(H + 'int main(){cout<<1;}', [{ input: '', expected: '1' }], {}, warm);
      assert.equal(y.results[0].verdict, 'ac');
      const again = [];
      await y.r.run({ file: path.join(y.dir, 'a.cpp'), source: H + 'int main(){cout<<1;}', tests: [], opt }, (e) => again.push(e));
      assert.equal(again[0].cached, true);
    },
    'local header and file input next to the source': async () => {
      const x = await go('#include "lib.h"\n#include <fstream>\n#include <iostream>\nint main(){std::ifstream f("in.txt");int a;f>>a;std::cout<<twice(a);}', [{ input: '', expected: '14' }], {}, (_r, _o, dir) => {
        fs.writeFileSync(path.join(dir, 'lib.h'), 'inline int twice(int x){return 2*x;}');
        fs.writeFileSync(path.join(dir, 'in.txt'), '7');
      });
      assert.equal(x.results[0]?.verdict, 'ac', x.compiled.output);
    },
    'console: reopened once if torn down at start, closed on request': async () => {
      const x = await go('#include <cstdio>\n#include <process.h>\nint main(){char n[40];sprintf(n,"pid%d.txt",_getpid());fclose(fopen(n,"w"));getchar();}', []);
      const pids = () => fs.readdirSync(x.dir).filter((f) => f.startsWith('pid')).map((f) => Number(f.slice(3, -4)));
      const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
      const count = async (n) => { for (let i = 0; i < 400 && pids().length < n; i++) await new Promise((r) => setTimeout(r, 10)); assert.equal(pids().length, n); };
      x.r.openConsole(x.end.exe, x.dir);
      const first = x.r.console;
      await new Promise((r) => setTimeout(r, 100));
      first.kill();
      await new Promise((r) => first.once('exit', r));
      assert.notEqual(x.r.console, first, 'opened again');
      const before = pids().length;
      await count(before + 1);
      assert.equal(pids().filter(alive).length, 1);
      await x.r.closeConsole();
      assert.equal(pids().filter(alive).length, 0, 'nothing is left when closeConsole returns');
    },
    'stop works at any moment': async () => {
      for (const at of ['compile', 'start']) {
        const t0 = Date.now();
        const x = await go('int main(){for(volatile int i=0;;)i=i+1;}', [{ input: '', expected: '' }], { timeLimit: 20000 }, (r) => {
          if (at === 'compile') { const real = r.compile.bind(r); r.compile = (...a) => { const p = real(...a); r.stop(); return p; }; }
          else { const real = r.test.bind(r); r.test = (...a) => { const p = real(...a); r.stop(); return p; }; }
        });
        assert.ok(x.end.stopped || x.results[0].verdict === 'stopped', at);
        assert.ok(Date.now() - t0 < 15000, at);
      }
    },
    'killing the judge at any moment leaves nothing behind': async () => {
      const x = await go('int main(){for(volatile int i=0;;)i=i+1;}', []);
      const { spawn, execFileSync } = require('node:child_process');
      fs.writeFileSync(path.join(x.dir, 'i'), '');
      const image = fs.readFileSync(x.end.exe);
      let stuck = 0;
      await Promise.all([0, 1, 2, 3].map(async (lane) => {
        for (let i = 0; i < 30; i++) {
          // A file Windows has not seen before takes longer to start, which widens the window for trouble.
          const exe = path.join(x.dir, `orphan-${lane}-${i}.exe`);
          fs.writeFileSync(exe, Buffer.concat([image, Buffer.from(`${Math.random()}`)]));
          const f = (n) => path.join(x.dir, `${n}${lane}`);
          const c = spawn(judge, ['run', exe, x.dir, path.join(x.dir, 'i'), f('o'), f('e'), '20000', '256'], { windowsHide: true });
          const closed = new Promise((r) => c.on('close', () => r(true)));
          await new Promise((r) => setTimeout(r, i * 4));
          c.kill();
          if (!(await Promise.race([closed, new Promise((r) => setTimeout(r, 1500, false))]))) stuck++;
        }
      }));
      await new Promise((r) => setTimeout(r, 300));
      const left = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'latin1' }).split('\n').filter((l) => l.startsWith('"orphan-'));
      for (const l of left) process.kill(Number(l.split('","')[1]));
      assert.deepEqual({ stuck, left: left.length }, { stuck: 0, left: 0 });
    },
    'stop ends a running test': async () => {
      const x = await go(H + 'int main(){for(;;);}', [{ input: '', expected: '' }], { timeLimit: 30000 }, (r) => {
        const real = r.test.bind(r);
        r.test = (...a) => { setTimeout(() => r.stop(), 300); return real(...a); };
      });
      assert.equal(x.results[0].verdict, 'stopped');
    },
  };
  await Promise.all(Object.entries(cases).map(([name, fn]) => t.test(name, fn)));
});
