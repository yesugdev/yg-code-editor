import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
await build({
  absWorkingDir: root,
  entryPoints: { renderer: 'src/ui/renderer.js', 'editor.worker': 'node_modules/monaco-editor/esm/vs/editor/editor.worker.js' },
  bundle: true, minify: true, format: 'iife', outdir: 'dist', target: 'chrome140',
  loader: { '.ttf': 'file' }, assetNames: '[name]', logLevel: 'warning',
});
fs.copyFileSync(path.join(root, 'src/ui/index.html'), path.join(root, 'dist/index.html'));
