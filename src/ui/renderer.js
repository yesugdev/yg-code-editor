import * as monaco from 'monaco-editor/editor/editor.api.js';
import 'monaco-editor/features/register.all.js';
import 'monaco-editor/languages/definitions/cpp/register.js';
import { registerCpp, defineThemes } from './cpp.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const api = window.api;
self.MonacoEnvironment = { getWorker: () => new Worker('editor.worker.js') };

const VERDICT = {
  ac: ['AC', 'Зөв', 'ac'], wa: ['WA', 'Буруу хариу', 'wa'], tle: ['TLE', 'Хугацаа хэтэрсэн', 'tle'], idle: ['ILE', 'Гацсан: CPU ашиглахгүй хүлээсээр байна', 'tle'],
  mle: ['MLE', 'Санах ой хэтэрсэн', 'tle'], ole: ['OLE', 'Гаралт хэт их (64 МБ-аас их)', 'tle'], re: ['RE', 'Ажиллах үеийн алдаа', 're'],
  error: ['!', 'Програм эхэлсэнгүй', 're'], done: ['OK', 'Ажиллаж дууссан', ''], running: ['···', 'Ажиллаж байна', ''],
};
const CRASH = {
  0xc0000005: 'Хориотой санах ойд хандсан (массивын хил эсвэл null заагч)', 0xc00000fd: 'Стек дүүрсэн (хэт гүн рекурс)',
  0xc0000094: 'Бүхэл тоог 0-д хуваасан', 0xc000001d: 'Тодорхойгүй үйлдэл: тооны халилт, буруу shift эсвэл хил хэтрэлт байж магадгүй',
  0xc0000409: 'Програм abort() дуудсан (assert эсвэл баригдаагүй exception)', 3: 'Програм abort() дуудсан (assert эсвэл баригдаагүй exception)',
};
const base = (p) => p.split(/[\\/]/).pop();
const dirOf = (p) => p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')));
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const isCode = (p) => /\.(cpp|cc|cxx|c|h|hpp)$/i.test(p);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const icon = (d) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 16 16"><path d="${d}"/></svg>`; return t.content.firstChild; };

let S, defaults, editor;
let docs = [];          // open files: { path, model, disk, view, data: { timeLimit, memoryLimit, tests }, results, sel }
let cur = null;
let running = null;     // the document whose tests are being run
const expanded = new Set();

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
const option = (d = cur) => ({ std: S.std, flags: S.flags, checked: S.checked, eps: S.eps, timeLimit: d?.data.timeLimit, memoryLimit: d?.data.memoryLimit });
const set = (patch) => { Object.assign(S, patch); api.settings(patch); };

/* ---------- documents ---------- */

async function saveDoc(d) {
  clearTimeout(d.timer);
  // Writes to one file are queued so an older text can never land on top of a newer one.
  d.saving = (d.saving || Promise.resolve()).then(async () => {
    const text = d.model.isDisposed() ? d.disk : d.model.getValue();
    if (text === d.disk) return;
    await api.write(d.path, text);
    d.disk = text;
  });
  const p = d.saving;
  d.saving = p.catch(() => {});
  return p;
}
const saveTests = (d) => { clearTimeout(d.testTimer); return api.testsSet(d.path, d.data); };
const flushDoc = async (d) => { await saveDoc(d); await saveTests(d); };

const openFile = guard(async (path) => {
  let d = docs.find((x) => same(x.path, path));
  if (!d) {
    const text = await api.read(path);
    const saved = await api.testsGet(path);
    d = docs.find((x) => same(x.path, path));
    if (!d) {
      const model = monaco.editor.createModel(text, isCode(path) ? 'cpp' : 'plaintext');
      d = { path, model, disk: model.getValue(), results: {}, data: saved?.tests?.length ? saved : { timeLimit: 2000, memoryLimit: 256, tests: [{ id: 1, input: '', expected: '' }] } };
      d.sel = d.data.tests[0].id;
      model.onDidChangeContent(() => {
        monaco.editor.setModelMarkers(model, 'gcc', []);
        d.stale = true;
        if (d === cur) renderSummary();
        clearTimeout(d.timer);
        d.timer = setTimeout(guard(() => saveDoc(d)), 700);
      });
      docs.push(d);
    }
  }
  show(d);
});

function show(d) {
  if (cur) cur.view = editor.saveViewState();
  cur = d || null;
  $('empty').hidden = !!cur;
  $('side').hidden = $('split').hidden = !cur;
  $('problems').hidden = true;
  editor.setModel(cur ? cur.model : null);
  if (cur) {
    if (cur.view) editor.restoreViewState(cur.view);
    editor.focus();
    $('time').value = cur.data.timeLimit;
    $('memory').value = cur.data.memoryLimit;
    renderTests();
    renderProblems();
  }
  document.title = cur ? `${base(cur.path)} - Yesug Code` : 'Yesug Code';
  renderTabs();
  markTree();
  updateButtons();
  set({ open: docs.map((x) => x.path), active: cur?.path || '' });
}

const closeDoc = guard(async (d, { discard } = {}) => {
  if (d === running) await api.stop();
  if (!discard) await flushDoc(d);
  clearTimeout(d.timer); clearTimeout(d.testTimer);
  const i = docs.indexOf(d);
  if (i < 0) return;
  docs.splice(i, 1);
  if (d === cur) { cur = null; show(docs[Math.min(i, docs.length - 1)]); } else show(cur);
  d.model.dispose();
});

function renderTabs() {
  $('tabs').replaceChildren(...docs.map((d) => {
    const close = el('button', { className: 'icon', title: 'Хаах (Ctrl+W)', onclick: (e) => { e.stopPropagation(); closeDoc(d); } }, icon('M3 3l10 10M13 3L3 13'));
    close.setAttribute('aria-label', `${base(d.path)} хаах`);
    const t = el('div', { className: 'tab', title: d.path, tabIndex: 0, onclick: () => show(d), onauxclick: (e) => e.button === 1 && closeDoc(d), onkeydown: (e) => e.key === 'Enter' && e.target === t && show(d) }, el('span', { textContent: base(d.path) }), close);
    t.setAttribute('role', 'tab');
    t.setAttribute('aria-selected', d === cur);
    return t;
  }));
  $('tabs').querySelector('[aria-selected=true]')?.scrollIntoView({ inline: 'nearest' });
}

/** Picks up edits made by other programs, unless there is unsaved text here. */
const syncFromDisk = guard(async () => {
  if (!S) return; // the window can gain focus before start-up finishes
  for (const d of [...docs]) {
    if (d.model.getValue() !== d.disk) continue;
    const text = await api.readIfExists(d.path);
    if (text === null || d.model.isDisposed() || d.model.getValue() !== d.disk) continue;
    const eol = d.model.getEOL();
    const norm = text.replace(/\r\n|\r|\n/g, eol);
    if (norm === d.disk) continue;
    d.disk = norm;
    d.model.pushEditOperations([], [{ range: d.model.getFullModelRange(), text: norm }], () => null);
  }
  await renderTree();
});

/* ---------- file tree ---------- */

let treeRun = 0;
async function renderTree() {
  const id = ++treeRun;
  $('folder').textContent = base(S.workspace) || S.workspace;
  const box = el('div');
  const fill = async (parent, dir, depth) => {
    for (const f of await api.list(dir).catch(() => [])) {
      const b = el('button', { className: 'node', title: f.name }, ...(f.dir ? [icon('M5 2l6 6-6 6')] : []), el('span', { textContent: f.name }));
      b.style.paddingLeft = `${6 + depth * 12 + (f.dir ? 0 : 15)}px`;
      b.dataset.path = f.path;
      b.oncontextmenu = (e) => { e.preventDefault(); treeMenu(e, f, b); };
      b.onkeydown = (e) => { if (e.key === 'F2') renameNode(f, b); if (e.key === 'Delete') trashNode(f); };
      parent.append(b);
      if (f.dir) {
        const open = expanded.has(f.path);
        b.classList.toggle('open', open);
        b.onclick = () => { open ? expanded.delete(f.path) : expanded.add(f.path); renderTree(); };
        if (open) await fill(parent, f.path, depth + 1);
      } else b.onclick = () => openFile(f.path);
    }
  };
  await fill(box, S.workspace, 0);
  if (id !== treeRun || $('tree').querySelector('input')) return;
  if (!box.childNodes.length) box.append(el('p', { textContent: 'Энэ хавтас хоосон байна. Ctrl+N дарж файл үүсгэнэ үү.', style: 'color:var(--muted);padding:0 6px' }));
  $('tree').replaceChildren(...box.childNodes);
  markTree();
}
const markTree = () => { for (const n of $('tree').querySelectorAll('.node')) n.classList.toggle('active', !!cur && same(n.dataset.path, cur.path)); };

/** Inline name field; resolves with the typed name, or null when cancelled. */
function askName(place, value, selectTo) {
  return new Promise((resolve) => {
    const input = el('input', { value, spellcheck: false, placeholder: 'A.cpp' });
    let done = false;
    const end = (v) => { if (done) return; done = true; input.remove(); resolve(v); };
    input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') end(input.value.trim() || null); if (e.key === 'Escape') end(null); };
    input.onblur = () => end(input.value.trim() && input.value !== value ? input.value.trim() : null);
    place(input);
    input.focus();
    input.setSelectionRange(0, selectTo ?? value.length);
  });
}

const targetDir = () => (cur && cur.path.toLowerCase().startsWith(S.workspace.toLowerCase() + '\\') ? dirOf(cur.path) : S.workspace);
const newFile = guard(async (dir) => {
  showFiles(true);
  const name = await askName((i) => $('tree').prepend(i), '');
  try { if (name) await openFile(await api.create(dir || targetDir(), name, /\.(txt|in|out|md)$/i.test(name) ? '' : S.template)); } finally { await renderTree(); }
  if (name && cur) placeCursor();
});
/** Puts the cursor on the first indented blank line, which is where the template expects code. */
function placeCursor() {
  const lines = cur.model.getLinesContent();
  const i = lines.findIndex((l) => /^\s+$/.test(l));
  if (i >= 0) editor.setPosition({ lineNumber: i + 1, column: lines[i].length + 1 });
  editor.focus();
}
const newFolder = guard(async (dir = S.workspace) => {
  showFiles(true);
  const name = await askName((i) => { i.placeholder = 'Хавтасны нэр'; $('tree').prepend(i); }, '');
  try { if (name) await api.mkdir(dir, name); } finally { await renderTree(); }
});
const renameNode = guard(async (f, node) => {
  const name = await askName((i) => node.replaceWith(i), f.name, f.dir ? undefined : f.name.lastIndexOf('.'));
  try {
    if (!name || name === f.name) return;
    const inside = docs.filter((d) => same(d.path, f.path) || d.path.toLowerCase().startsWith(f.path.toLowerCase() + '\\'));
    for (const d of inside) await flushDoc(d);
    const to = await api.rename(f.path, name);
    for (const d of inside) { d.path = to + d.path.slice(f.path.length); monaco.editor.setModelLanguage(d.model, isCode(d.path) ? 'cpp' : 'plaintext'); }
    show(cur);
  } finally { await renderTree(); }
});
const trashNode = guard(async (f) => {
  const inside = docs.filter((d) => same(d.path, f.path) || d.path.toLowerCase().startsWith(f.path.toLowerCase() + '\\'));
  for (const d of inside) await flushDoc(d);
  await api.trash(f.path);
  for (const d of inside) await closeDoc(d, { discard: true });
  await renderTree();
  toast(`${f.name} хогийн сав руу орлоо.`);
});
function menu(e, items) {
  const m = $('menu');
  m.replaceChildren(...items.map(([label, fn]) => { const b = el('button', { textContent: label, onclick: () => { m.hidden = true; fn(); } }); b.setAttribute('role', 'menuitem'); return b; }));
  m.hidden = false;
  m.style.left = `${Math.min(e.clientX, innerWidth - m.offsetWidth - 8)}px`;
  m.style.top = `${Math.min(e.clientY, innerHeight - m.offsetHeight - 8)}px`;
  m.firstChild.focus();
}
const treeMenu = (e, f, node) => menu(e, [
  ...(f.dir ? [['Энд шинэ файл', () => { expanded.add(f.path); newFile(f.path); }]] : []),
  ['Нэр солих', () => renameNode(f, node)],
  ['Хавтсанд харуулах', guard(() => api.reveal(f.path))],
  ['Устгах', () => trashNode(f)],
]);
addEventListener('mousedown', (e) => { if (!$('menu').contains(e.target)) $('menu').hidden = true; });

const pickFolder = guard(async () => {
  const dir = await api.pickFolder();
  if (dir) { expanded.clear(); set({ workspace: dir }); await renderTree(); }
});
const pickFile = guard(async () => { for (const f of await api.pickFile()) await openFile(f); });
const showFiles = (on = $('files').hidden) => { $('files').hidden = !on; };

/* ---------- tests ---------- */

const test = () => cur?.data.tests.find((t) => t.id === cur.sel);

function renderTests() {
  const cells = cur.data.tests.map((t, i) => {
    const r = cur.results[t.id];
    const v = r?.verdict || '';
    const share = !r?.ms && r?.verdict !== 'tle' ? 0 : Math.min(100, (r.ms / cur.data.timeLimit) * 100);
    const c = el('button', { className: `cell${share > 45 ? ' full' : ''}`, title: `Тест ${i + 1}${r?.ms != null ? `: ${VERDICT[v][1]}, ${r.ms} мс` : ''}`, onclick: () => select(t.id) },
      el('i'), el('span', {}, String(i + 1), el('small', { textContent: VERDICT[v]?.[0] || '–' })));
    c.dataset.v = v;
    c.style.setProperty('--h', `${share}%`);
    c.setAttribute('role', 'tab');
    c.setAttribute('aria-selected', t.id === cur.sel);
    c.oncontextmenu = (e) => { e.preventDefault(); select(t.id); menu(e, [['Зөвхөн үүнийг ажиллуулах', () => run([t.id])], ['Хуулбарлах', () => addTest(t)], ['Устгах', () => removeTest(t.id)]]); };
    c.onkeydown = (e) => { if (e.key === 'Delete') removeTest(t.id); };
    return c;
  });
  const add = el('button', { className: 'cell add', title: 'Тест нэмэх (Ctrl+T)', onclick: () => addTest() }, icon('M8 3v10M3 8h10'));
  add.setAttribute('aria-label', 'Тест нэмэх');
  $('cells').replaceChildren(...cells, add);
  const t = test();
  if ($('input').value !== t.input) $('input').value = t.input;
  if ($('expected').value !== t.expected) $('expected').value = t.expected;
  renderOutput();
  renderSummary();
}

function renderOutput() {
  const t = test(), r = cur.results[t.id], box = $('output');
  const rows = [];
  const line = (text, cls = '') => rows.push(el('div', { textContent: text, className: cls }));
  $('accept').hidden = !r?.stdout || r.stdout.trim() === t.expected.trim() || r.truncated;
  if (!r || r.verdict === 'stopped') line('F5 дарж ажиллуулна уу.', 'hint');
  else if (r.verdict === 'running') line('Ажиллаж байна', 'hint');
  else {
    if (r.verdict === 're') line(CRASH[r.code] || `Програм ${r.code | 0} кодтой дууссан`, 'err');
    if (r.verdict === 'error') line(`Програм эхэлсэнгүй (Windows алдаа ${r.code}). Antivirus хориглосон эсэхийг шалгана уу.`, 'err');
    if (r.stderr) for (const l of r.stderr.replace(/\s+$/, '').split(/\r?\n/).slice(0, 500)) line(l, 'err');
    const norm = (l = '') => l.trim().replace(/\s+/g, ' ');
    const out = (r.stdout || '').replace(/\s+$/, '').split(/\r?\n/);
    const want = t.expected.replace(/\s+$/, '').split(/\r?\n/);
    out.slice(0, 3000).forEach((l, i) => line(l, r.verdict === 'wa' && norm(l) !== norm(want[i]) ? 'bad' : ''));
    if (r.verdict === 'wa' && out.length < want.length) line(`${want.length - out.length} мөр дутуу`, 'hint');
    if (r.truncated || out.length > 3000) line('Гаралт урт тул эхний хэсгийг харуулав.', 'hint');
    if (!r.stdout && !r.stderr && ['done', 'wa', 'ac'].includes(r.verdict)) line('Програм юу ч хэвлээгүй.', 'hint');
  }
  box.replaceChildren(...rows);
}

function renderSummary() {
  const box = $('summary');
  if (cur.compiling) return box.replaceChildren('Compile хийж байна');
  if (cur.failed) return box.replaceChildren(el('b', { className: 'wa', textContent: 'Compile алдаатай' }));
  const r = cur.results[cur.sel];
  if (!r || !VERDICT[r.verdict]) return box.replaceChildren('');
  const [, name, cls] = VERDICT[r.verdict];
  const extra = r.ms != null ? `  ${r.ms} мс, ${(r.kb / 1024).toFixed(1)} МБ` : '';
  box.replaceChildren(el('b', { className: cls, textContent: name }), extra, cur.stale ? '  (код үүнээс хойш өөрчлөгдсөн)' : '');
}

function select(id) { cur.sel = id; renderTests(); }
function touchTests() { const d = cur; clearTimeout(d.testTimer); d.testTimer = setTimeout(guard(() => saveTests(d)), 500); }
function addTest(from) {
  if (!cur) return;
  const id = Math.max(0, ...cur.data.tests.map((t) => t.id)) + 1;
  cur.data.tests.push({ id, input: from?.input || '', expected: from?.expected || '' });
  select(id);
  touchTests();
  $('input').focus();
}
function removeTest(id) {
  const ts = cur.data.tests, i = ts.findIndex((t) => t.id === id);
  ts.splice(i, 1);
  delete cur.results[id];
  if (!ts.length) ts.push({ id: id + 1, input: '', expected: '' });
  if (!ts.some((t) => t.id === cur.sel)) cur.sel = ts[Math.min(i, ts.length - 1)].id;
  renderTests();
  touchTests();
}

/* ---------- compile and run ---------- */

function updateButtons() {
  const code = !!cur && isCode(cur.path);
  $('run').textContent = running ? 'Зогсоох' : 'Ажиллуулах';
  $('run').title = running ? 'Зогсоох (Shift+F5)' : 'Бүх тестийг ажиллуулах (F5)';
  $('run').disabled = !running && !code;
  $('console').disabled = !!running || !code;
}

const run = guard(async (ids, toConsole = false) => {
  if (running || !cur || !isCode(cur.path)) return;
  const d = (running = cur);
  try {
    updateButtons();
    if (toConsole) await api.closeConsole();
    await flushDoc(d);
    const tests = toConsole ? [] : d.data.tests.filter((t) => !ids || ids.includes(t.id));
    for (const t of tests) delete d.results[t.id];
    Object.assign(d, { compiling: true, failed: false, stale: false, problems: null });
    if (d === cur) { renderTests(); renderProblems(); }
    const end = await api.run({ file: d.path, source: d.model.getValue(), tests, opt: option(d) });
    if (toConsole && end.exe) await api.console(end.exe, d.path);
    // Bring the first failing test into view.
    const bad = tests.find((t) => !['ac', 'done', undefined].includes(d.results[t.id]?.verdict));
    if (bad) d.sel = bad.id;
  } finally {
    running = null;
    d.compiling = false;
    for (const [id, r] of Object.entries(d.results)) if (['running', 'stopped'].includes(r.verdict)) delete d.results[id];
    if (d === cur) renderTests();
    updateButtons();
  }
});

api.on('run-event', (e) => {
  const d = running;
  if (!d) return;
  if (e.type === 'compiled') {
    d.compiling = false;
    d.failed = !e.ok;
    d.problems = e;
    if (!d.stale && !d.model.isDisposed()) {
      const Sev = monaco.MarkerSeverity;
      monaco.editor.setModelMarkers(d.model, 'gcc', e.diagnostics.filter((x) => x.kind !== 'note').map((x) => {
        const line = Math.min(x.line, d.model.getLineCount());
        const w = d.model.getWordAtPosition({ lineNumber: line, column: x.col });
        return { startLineNumber: line, endLineNumber: line, startColumn: x.col, endColumn: w?.endColumn || x.col + 1, message: x.message, severity: x.kind === 'error' ? Sev.Error : Sev.Warning };
      }));
    }
    if (d === cur) renderProblems();
  } else if (e.type === 'start') d.results[e.id] = { verdict: 'running' };
  else if (d.data.tests.some((t) => t.id === e.result.id)) d.results[e.result.id] = e.result;
  if (d === cur) renderTests();
});

function renderProblems() {
  const p = cur?.problems;
  const list = p?.diagnostics || [];
  const linkOnly = p && !p.ok && !list.some((x) => x.kind === 'error');
  $('problems').hidden = !p || (p.ok && !list.length);
  if ($('problems').hidden) return;
  const n = (k) => list.filter((x) => x.kind === k).length;
  $('problems-title').textContent = [n('error') && `${n('error')} алдаа`, n('warning') && `${n('warning')} анхааруулга`].filter(Boolean).join(', ') || 'Compiler-ийн мэдээлэл';
  const go = (x) => { editor.setPosition({ lineNumber: x.line, column: x.col }); editor.revealLineInCenterIfOutsideViewport(x.line); editor.focus(); };
  $('problems-list').replaceChildren(
    ...list.map((x) => el('button', { className: `problem ${x.kind}`, onclick: () => go(x) }, el('b', { textContent: `${x.line}:${x.col}` }), el('span', { textContent: x.message }))),
    ...(linkOnly ? [el('pre', { textContent: p.output })] : []));
  const first = list.find((x) => x.kind === 'error');
  if (first && !p.shown) { p.shown = true; go(first); }
}

/* ---------- settings ---------- */

function applyTheme() {
  document.documentElement.dataset.theme = S.theme;
  monaco.editor.setTheme(S.theme);
  api.theme({ color: S.theme === 'dark' ? '#242e44' : '#e6ebf4', symbolColor: S.theme === 'dark' ? '#dfe6f3' : '#1d2a42', height: 44 }).catch(() => {});
}
function openSettings() {
  $('s-theme').value = S.theme; $('s-font').value = S.fontSize; $('s-eps').value = S.eps || ''; $('s-flags').value = S.flags; $('s-template').value = S.template;
  $('settings').returnValue = '';
  $('settings').showModal();
}
$('settings').onclose = () => {
  if ($('settings').returnValue !== 'save') return;
  const eps = Number($('s-eps').value.trim().replace(',', '.') || 0);
  set({
    theme: $('s-theme').value, fontSize: Math.min(32, Math.max(10, Number($('s-font').value) || defaults.fontSize)),
    eps: eps > 0 && eps < 1 ? eps : 0, flags: $('s-flags').value.trim(), template: $('s-template').value,
  });
  applyTheme();
  editor.updateOptions({ fontSize: S.fontSize });
  api.warmUp(option());
};

/* ---------- wiring ---------- */

const keys = {
  F5: () => run(), 'S-F5': () => api.stop(), 'C-Enter': () => run(), 'C-S-Enter': () => cur && run([cur.sel]), F11: () => run(null, true), F6: () => run(null, true),
  'C-n': () => newFile(), 'C-o': () => pickFile(), 'C-s': guard(async () => { if (cur) await flushDoc(cur); }), 'C-w': () => cur && closeDoc(cur),
  'C-t': () => addTest(), 'C-b': () => showFiles(), 'C-,': openSettings,
  'C-Tab': () => step(1), 'C-S-Tab': () => step(-1),
};
const step = (k) => { if (docs.length > 1) show(docs[(docs.indexOf(cur) + k + docs.length) % docs.length]); };
addEventListener('keydown', (e) => {
  if ($('settings').open) return;
  if (e.key === 'Escape') { $('menu').hidden = true; if (!editor.hasTextFocus()) editor.focus(); else if (!document.querySelector('.suggest-widget.visible, .find-widget.visible')) $('problems').hidden = true; return; }
  // Use the physical key so shortcuts also work on the Mongolian Cyrillic layout.
  const k = /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : e.code === 'Comma' ? ',' : e.key;
  const fn = !e.altKey && keys[`${e.ctrlKey ? 'C-' : ''}${e.shiftKey ? 'S-' : ''}${k}`];
  if (fn) { e.preventDefault(); e.stopPropagation(); fn(); }
}, true);

$('run').onclick = () => (running ? api.stop() : run());
$('console').onclick = () => run(null, true);
$('toggle-files').onclick = () => showFiles();
$('new-file').onclick = $('empty-new').onclick = () => newFile();
$('new-folder').onclick = () => newFolder();
$('empty-open').onclick = pickFile;
$('folder').onclick = pickFolder;
$('settings-open').onclick = openSettings;
$('problems-close').onclick = () => { $('problems').hidden = true; };
$('std').onchange = () => { set({ std: $('std').value }); api.warmUp(option()); };
$('checked').onchange = () => { set({ checked: $('checked').checked }); api.warmUp(option()); };
for (const k of ['input', 'expected']) $(k).oninput = () => {
  test()[k] = $(k).value;
  if (cur.results[cur.sel]) { delete cur.results[cur.sel]; renderTests(); }
  touchTests();
};
$('accept').onclick = () => {
  const r = cur.results[cur.sel];
  test().expected = r.stdout.replace(/\s+$/, '');
  if (['wa', 'done'].includes(r.verdict)) r.verdict = 'ac';
  renderTests();
  touchTests();
};
for (const [id, key] of [['time', 'timeLimit'], ['memory', 'memoryLimit']]) $(id).onchange = () => {
  const i = $(id);
  cur.data[key] = Math.round(Math.min(Number(i.max), Math.max(Number(i.min), Number(i.value) || (id === 'time' ? 2000 : 256))));
  i.value = cur.data[key];
  touchTests();
};
$('split').onpointerdown = (e) => {
  $('split').setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
  $('split').onpointermove = (m) => { $('side').style.width = `${Math.min(innerWidth * 0.6, Math.max(280, innerWidth - m.clientX - 3))}px`; };
  $('split').onpointerup = () => { $('split').onpointermove = null; document.body.classList.remove('resizing'); };
};
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  for (const f of [...e.dataTransfer.files]) { const p = api.pathOf(f); if (/\.(cpp|cc|cxx|c|h|hpp|txt|in|out|md)$/i.test(p)) await openFile(p); }
}, true);
api.on('open-file', openFile);
api.on('focus', syncFromDisk);
api.on('flush', async () => { await Promise.allSettled(docs.map(flushDoc)); api.flushed(); });

(async () => {
  const init = await api.init();
  S = init.settings;
  defaults = init.defaults;
  registerCpp(monaco);
  defineThemes(monaco);
  editor = monaco.editor.create($('editor'), {
    model: null, theme: S.theme, automaticLayout: true, fontSize: S.fontSize, fontFamily: '"Cascadia Code", Consolas, monospace', fontLigatures: false,
    minimap: { enabled: false }, tabSize: 4, scrollBeyondLastLine: false, padding: { top: 10 }, bracketPairColorization: { enabled: false },
    wordBasedSuggestions: 'off', stickyScroll: { enabled: false }, unicodeHighlight: { nonBasicASCII: false, ambiguousCharacters: true }, renderLineHighlight: 'line',
    overviewRulerLanes: 2, lineNumbersMinChars: 4, smoothScrolling: false, 'semanticHighlighting.enabled': false,
  });
  $('std').value = S.std;
  $('checked').checked = S.checked;
  $('s-gcc').textContent = init.gcc ? `Суулгасан compiler: GCC ${init.gcc}` : 'Compiler олдсонгүй. Програмаа дахин суулгана уу.';
  if (!init.gcc) toast('C++ compiler олдсонгүй. Yesug Code-ыг дахин суулгана уу.');
  applyTheme();
  const active = S.active;
  for (const p of [...S.open]) if ((await api.readIfExists(p)) !== null) await openFile(p);
  if (init.argFile) await openFile(init.argFile);
  else show(docs.find((d) => same(d.path, active)) || docs[0]);
  await renderTree();
  api.warmUp(option());
  document.body.dataset.ready = '1';
})();
