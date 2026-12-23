// Drives the real app through the DevTools protocol, with a throwaway profile.
// node test/e2e.mjs [path-to-installed-exe]    Screenshots go to $SHOTS when set.
import { spawn, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const exe = process.argv[2] || path.join(root, 'node_modules/electron/dist/electron.exe');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'yesug-e2e-'));
const port = 9300 + (process.pid % 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = process.env.SHOTS;

async function launch() {
  const env = { ...process.env, YESUG_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = spawn(exe, [...(process.argv[2] ? [] : [root]), `--remote-debugging-port=${port}`], { env, stdio: 'ignore' });
  let page;
  for (let i = 0; i < 150 && !page; i++) {
    page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.url.startsWith('app:'))).catch(() => null);
    if (!page) await sleep(100);
  }
  assert.ok(page, 'the window opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const wait = new Map(), errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) wait.get(d.id)(d.result || d);
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(JSON.stringify(d.params.args.map((a) => a.value || a.description)));
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text);
  };
  const cmd = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value; };
  const until = async (e, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (await js(e)) return; throw new Error(`timed out: ${e}\nsummary: ${await js("document.body.innerText.slice(-900)")}`); };
  const key = async (k, code, vk, modifiers = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
  const type = (text) => cmd('Input.insertText', { text });
  const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await cmd('Page.captureScreenshot')).data, 'base64')); };
  await cmd('Runtime.enable'); await cmd('Log.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  await until("document.body.dataset.ready === '1'");
  const close = async () => { const gone = new Promise((r) => app.on('exit', r)); execFileSync('taskkill', ['/PID', String(app.pid)], { stdio: 'ignore' }); /* WM_CLOSE, same as the X button */ await Promise.race([gone, sleep(8000).then(() => { throw new Error('did not close'); })]); };
  return { app, js, until, key, type, shot, close, errors };
}
const CTRL = 2, SHIFT = 8;
const verdicts = "[...document.querySelectorAll('.cell[data-v]')].map(c => c.dataset.v).join()";
const field = (id, v) => `(() => { const e = document.getElementById('${id}'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); })()`;
let a, failure;
try {
  a = await launch();
  await a.shot('1-empty');
  const newFile = async (name) => {
    await a.key('n', 'KeyN', 78, CTRL);
    await a.until("document.activeElement.matches('#tree input')");
    await a.type(name);
    await a.key('Enter', 'Enter', 13);
    await a.until(`document.querySelector('.tab[aria-selected=true] span')?.textContent === '${name}.cpp'`);
    await a.until("document.activeElement.closest('.monaco-editor')");
  };
  const replaceAll = async (src) => { await a.key('a', 'KeyA', 65, CTRL); await a.type(src); };

  await newFile('A');
  await a.type('int a, b; cin >> a >> b; cout << a + b << "\\n";');
  await a.js(field('input', '1 2')); await a.js(field('expected', '3'));
  await a.key('t', 'KeyT', 84, CTRL);
  await a.js(field('input', '10 20')); await a.js(field('expected', '31'));
  await a.key('F5', 'F5', 116);
  await a.until(`${verdicts} === 'ac,wa'`);
  assert.equal(await a.js("document.querySelector('.cell[aria-selected=true]').dataset.v"), 'wa', 'first failing test is selected');
  assert.equal(await a.js("document.querySelector('#output .bad').textContent"), '30');
  await a.shot('2-wrong-answer');
  await a.js("document.getElementById('accept').click()");
  assert.equal(await a.js(verdicts), 'ac,ac');

  await newFile('B');
  await replaceAll('#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n    int x = 1\n    cout << y;\n}\n');
  await a.key('F5', 'F5', 116);
  await a.until("!document.getElementById('problems').hidden && document.querySelectorAll('.problem.error').length === 1");
  await a.until("document.querySelectorAll('.squiggly-error').length > 0");
  await a.shot('3-compile-error');

  await replaceAll('#include <bits/stdc++.h>\nint main() { for (;;); }\n');
  await a.js(field('time', '30000'));
  await a.key('F5', 'F5', 116);
  await a.until("document.querySelector('.cell[data-v=running]')");
  await a.key('F5', 'F5', 116, SHIFT);
  await a.until("document.getElementById('run').textContent === 'Ажиллуулах'");
  await a.js(field('time', '500'));
  await a.key('F5', 'F5', 116);
  await a.until(`${verdicts} === 'tle'`);

  // F11 opens a console; pressing it again closes that one and opens a new one.
  const wsDir = path.join(profile, 'workspace');
  const pids = () => fs.readdirSync(wsDir).filter((f) => /^pid\d+\.txt$/.test(f)).map((f) => Number(f.slice(3, -4)));
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const waitFor = async (f) => { for (let i = 0; i < 300; i++, await sleep(50)) if (f()) return; throw new Error(`timed out: ${f}`); };
  await replaceAll('#include <bits/stdc++.h>\n#include <process.h>\nint main() { std::ofstream("pid" + std::to_string(_getpid()) + ".txt") << 1; int x; std::cin >> x; }\n');
  await a.key('F11', 'F11', 122);
  await waitFor(() => pids().length === 1);
  const [first] = pids();
  assert.ok(alive(first));
  await a.until("document.getElementById('run').textContent === 'Ажиллуулах'");
  await a.key('F11', 'F11', 122);
  await waitFor(() => pids().some((p) => p !== first && alive(p)));
  const second = pids().find((p) => p !== first && alive(p));
  assert.ok(!alive(first), 'the old console program ended');
  assert.ok(alive(second), 'the new console program is running');
  await a.until("document.getElementById('run').textContent === 'Ажиллуулах'");
  await a.js('window.api.closeConsole()');
  await waitFor(() => !alive(second));

  // Suggestions
  await replaceAll('');
  await a.type('dijk');
  await a.key(' ', 'Space', 32, CTRL);
  await a.until("document.querySelector('.suggest-widget.visible')?.innerText.includes('dijkstra')");
  await a.shot('4-suggest');
  await a.key('Escape', 'Escape', 27);
  await replaceAll('// сүүлийн хувилбар\nint main() {}\n');

  await a.key(',', 'Comma', 188, CTRL);
  await a.until("document.getElementById('settings').open");
  assert.match(await a.js("document.getElementById('s-gcc').textContent"), /GCC 16\.2/);
  await a.shot('5-settings');
  await a.js("document.getElementById('s-theme').value='light'; document.getElementById('s-save').click()");
  await a.until("document.documentElement.dataset.theme === 'light'");
  await a.js("document.querySelector('.tab').click()");
  await sleep(300);
  await a.shot('6-light');
  await a.key('w', 'KeyW', 87, CTRL);
  await a.until("document.querySelectorAll('.tab').length === 1");
  assert.deepEqual(a.errors, []);
  await a.close();   // closes right after typing: the text above must still reach the disk

  const ws = path.join(profile, 'workspace');
  assert.equal(fs.readFileSync(path.join(ws, 'B.cpp'), 'utf8'), '// сүүлийн хувилбар\nint main() {}\n');
  assert.match(fs.readFileSync(path.join(ws, 'A.cpp'), 'utf8'), /cin >> a >> b/);

  a = await launch();
  await a.until("document.querySelectorAll('.tab').length === 1");
  await a.js("[...document.querySelectorAll('.node')].find(n => n.innerText.trim() === 'A.cpp').click()");
  await a.until(`${verdicts} === ','`);
  assert.equal(await a.js("document.getElementById('expected').value"), '3', 'tests are remembered');
  assert.deepEqual(a.errors, []);
  await a.close();
  console.log('e2e passed');
} catch (e) {
  failure = e;
  console.error(e, a?.errors);
  if (a?.app.exitCode === null) await a.shot('failure').catch(() => {});
} finally {
  if (a?.app.exitCode === null) { try { execFileSync('taskkill', ['/PID', String(a.app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); } catch (e) { console.warn(`left behind: ${profile} (${e.code})`); }
}
process.exit(failure ? 1 : 0);
