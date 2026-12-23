// Draws build/icon.ico. Run with: npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="256" height="256">
<rect x="2" y="2" width="60" height="60" rx="13" fill="#242e44"/>
<g fill="#46557a"><rect x="12" y="13" width="11" height="38" rx="3"/><rect x="26.500" y="13" width="11" height="38" rx="3"/><rect x="41" y="13" width="11" height="38" rx="3"/></g>
<rect x="12" y="35" width="11" height="16" rx="3" fill="#7fce96"/><rect x="26.500" y="26" width="11" height="25" rx="3" fill="#7cb8ee"/><rect x="41" y="17" width="11" height="34" rx="3" fill="#ecc069"/></svg>`;
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 300, height: 300, show: false, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,<body>');
  const url = await w.webContents.executeJavaScript(`new Promise((ok) => { const i = new Image(); i.onload = () => {
    ok([256, 48, 32, 16].map((s) => { const c = document.createElement('canvas'); c.width = c.height = s; c.getContext('2d').drawImage(i, 0, 0, s, s); return c.toDataURL('image/png').split(',')[1]; })); };
    i.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}'; })`);
  const png = url.map((u) => Buffer.from(u, 'base64'));
  const head = Buffer.alloc(6 + 16 * png.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(png.length, 4);
  let at = head.length;
  png.forEach((b, i) => {
    const o = 6 + 16 * i, s = [0, 48, 32, 16][i];
    head[o] = s; head[o + 1] = s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12);
    at += b.length;
  });
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.ico'), Buffer.concat([head, ...png]));
  app.quit();
});
