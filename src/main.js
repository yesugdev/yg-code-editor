'use strict';
const { app, BrowserWindow, dialog, ipcMain, protocol, net, shell } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Runner } = require('./runner');
const { pickWorkspace } = require('./workspace');

const root = path.join(__dirname, '..');
const res = app.isPackaged ? process.resourcesPath : root;
const SOURCE = /\.(cpp|cc|cxx|c|h|hpp|txt|in|out|md)$/i;

// Tests and scripts can point the app at a throwaway profile.
if (process.env.YESUG_PROFILE) app.setPath('userData', process.env.YESUG_PROFILE);

const TEMPLATE = `#include <bits/stdc++.h>
using namespace std;

using ll = long long;

void solve() {
    
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t = 1;
    // cin >> t;
    while (t--) solve();
}
`;
const DEFAULTS = {
  std: 'c++20', flags: '-Wall -Wextra', checked: false, eps: 0,
  theme: 'dark', fontSize: 15, template: TEMPLATE,
  workspace: '', open: [], active: '',
};

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win, runner, settings;
const user = (...p) => path.join(app.getPath('userData'), ...p);

/** Writes through a temporary file so a crash never leaves a half-written file. */
async function writeSafe(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await fsp.writeFile(tmp, text);
    await fsp.rename(tmp, file);
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    // Renaming over a file fails when another program holds it open; writing in place may still work.
    if (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES') await fsp.writeFile(file, text);
    else throw e;
  }
}

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(user('settings.json'), 'utf8')); } catch {}
  settings = { ...DEFAULTS, ...saved };
  if (!settings.workspace || !fs.existsSync(settings.workspace)) {
    if (process.env.YESUG_PROFILE) fs.mkdirSync(settings.workspace = user('workspace'), { recursive: true });
    else settings.workspace = pickWorkspace([
      () => app.getPath('documents'), () => path.join(app.getPath('home'), 'Documents'), () => app.getPath('home'), () => app.getPath('userData'),
    ]);
  }
}

let settingsWrite = Promise.resolve();
const saveSettings = () => (settingsWrite = settingsWrite.then(() => writeSafe(user('settings.json'), JSON.stringify(settings, null, 2))).catch(() => {}));

const testsFile = (file) => user('tests', crypto.createHash('sha1').update(path.resolve(file).toLowerCase()).digest('hex') + '.json');
const fileArg = (argv) => argv.slice(1).find((a) => SOURCE.test(a) && fs.existsSync(a));

async function move(from, to) {
  if (from.toLowerCase() !== to.toLowerCase() && fs.existsSync(to)) throw new Error('Ийм нэртэй файл аль хэдийн байна.');
  const files = [];
  if ((await fsp.stat(from)).isDirectory()) {
    for (const e of await fsp.readdir(from, { recursive: true, withFileTypes: true }))
      if (e.isFile()) files.push(path.relative(from, path.join(e.parentPath, e.name)));
  } else files.push('');
  await fsp.rename(from, to);
  for (const f of files) await fsp.rename(testsFile(path.join(from, f)), testsFile(path.join(to, f))).catch(() => {});
  return to;
}

function checkName(name) {
  if (!name || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name)) throw new Error('Файлын нэрэнд < > : " / \\ | ? * тэмдэгт орж болохгүй.');
}

const api = {
  init: async () => ({
    settings, defaults: DEFAULTS, argFile: fileArg(process.argv) || '',
    gcc: await runner.version().catch(() => ''),
  }),
  settings: (patch) => { Object.assign(settings, patch); saveSettings(); },
  warmUp: (opt) => runner.warmUp(opt),
  list: async (dir) => (await fsp.readdir(dir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.') && (e.isDirectory() || SOURCE.test(e.name)))
    .map((e) => ({ name: e.name, path: path.join(dir, e.name), dir: e.isDirectory() }))
    .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, undefined, { numeric: true })),
  read: async (file) => (await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, ''),
  readIfExists: (file) => api.read(file).catch(() => null),
  write: (file, text) => writeSafe(file, text),
  create: async (dir, name, text) => {
    checkName(name);
    const file = path.join(dir, SOURCE.test(name) ? name : `${name}.cpp`);
    await fsp.writeFile(file, text, { flag: 'wx' }).catch((e) => {
      throw e.code === 'EEXIST' ? new Error('Ийм нэртэй файл аль хэдийн байна.') : e;
    });
    return file;
  },
  mkdir: async (dir, name) => { checkName(name); await fsp.mkdir(path.join(dir, name)); },
  rename: (from, name) => { checkName(name); return move(from, path.join(path.dirname(from), name)); },
  trash: (file) => shell.trashItem(file),
  reveal: (file) => shell.showItemInFolder(file),
  pickFolder: async () => (await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: settings.workspace })).filePaths[0],
  pickFile: async () => (await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'], defaultPath: settings.workspace,
    filters: [{ name: 'C++', extensions: ['cpp', 'cc', 'cxx', 'c', 'h', 'hpp'] }, { name: 'Бүх файл', extensions: ['*'] }],
  })).filePaths,
  testsGet: async (file) => { try { return JSON.parse(await fsp.readFile(testsFile(file), 'utf8')); } catch { return null; } },
  testsSet: async (file, data) => { await fsp.mkdir(user('tests'), { recursive: true }); await writeSafe(testsFile(file), JSON.stringify(data)); },
  run: (job) => runner.run(job, (e) => { if (!win.isDestroyed()) win.webContents.send('run-event', e); }),
  console: (exe, file) => runner.openConsole(exe, path.dirname(file)),
  closeConsole: () => runner.closeConsole(),
  stop: () => runner.stop(),
  theme: (o) => win.setTitleBarOverlay(o),
};

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 860, minHeight: 540, show: false,
    title: 'Yesug Code', icon: path.join(root, 'build', 'icon.ico'), backgroundColor: settings.theme === 'dark' ? '#1c2436' : '#f3f5fa',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#8e9bb5', height: 44 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !process.env.YESUG_PROFILE },
  });
  win.removeMenu();
  win.once('ready-to-show', () => {
    // Automated runs stay off screen, out of the way of whoever is using the computer.
    if (process.env.YESUG_PROFILE) { win.setPosition(-6000, 0); win.showInactive(); } else { win.maximize(); win.show(); }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Let the page flush unsaved text before the window goes away.
  let closing = false;
  win.on('close', (e) => {
    if (closing) return;
    e.preventDefault();
    const finish = () => { if (!closing) { closing = true; win.close(); } };
    ipcMain.once('flushed', async () => { await settingsWrite; finish(); });
    win.webContents.send('flush');
    setTimeout(finish, 3000);
  });
  win.webContents.on('render-process-gone', () => { closing = true; });
  win.on('focus', () => win.webContents.send('focus'));
  win.loadURL('app://ui/index.html');
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const f = fileArg(argv);
    if (f) win.webContents.send('open-file', path.resolve(f));
  });
  app.whenReady().then(() => {
    loadSettings();
    const dist = path.join(root, 'dist');
    protocol.handle('app', (req) => {
      const file = path.join(dist, path.normalize(decodeURIComponent(new URL(req.url).pathname)));
      if (!file.startsWith(dist + path.sep)) return new Response('', { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
    runner = new Runner({
      compilerDir: path.join(res, 'compiler'),
      judge: app.isPackaged ? path.join(res, 'judge.exe') : path.join(root, 'native', 'judge.exe'),
      dataDir: app.isPackaged && !process.env.YESUG_PROFILE ? path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'YesugCodeCache') : user('cache'),
    });
    for (const name of Object.keys(api))
      ipcMain.handle(name, async (_e, ...args) => {
        try { return { ok: await api[name](...args) }; } catch (e) { return { error: e.message }; }
      });
    createWindow();
  }).catch((e) => {
    // Without a window the process would linger unseen and block every later launch.
    dialog.showErrorBox('Yesug Code эхэлсэнгүй', String(e?.stack || e));
    app.exit(1);
  });
  app.on('window-all-closed', () => { runner?.stop(); app.quit(); });
}
