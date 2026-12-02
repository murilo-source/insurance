// Fotografa cada slide em 3840×2160 pelo Chrome: o PDF fica igual em qualquer leitor,
// sem o serrilhado que as telas inclinadas ganhavam na impressão direta.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
// Sem argumento, usa esta pasta; com uma pasta, fotografa o slides.html dela.
const aqui = process.argv[2] ? `${process.argv[2].replace(/\/$/, '')}/` : fileURLToPath(new URL('.', import.meta.url));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const perfil = fs.mkdtempSync(`${aqui}chrome-`);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-partial-raster', '--num-raster-threads=1', '--enable-gpu-rasterization', '--hide-scrollbars', '--remote-debugging-port=9335', `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
try {
  let alvo;
  for (let i = 0; i < 60 && !alvo; i++) { alvo = await fetch('http://127.0.0.1:9335/json/list').then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => null); await esperar(250); }
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let n = 0; const fila = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { fila.get(d.id)(d); fila.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((r, f) => { const id = ++n; fila.set(id, (d) => (d.error ? f(new Error(`${method}: ${d.error.message}`)) : r(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 2, mobile: false });
  await cdp('Page.navigate', { url: `file://${aqui}slides.html` }); await esperar(5000);
  const ok = await js(`document.fonts.ready.then(() => ({ fonte: document.fonts.check('700 40px Poppins'), quebradas: [...document.images].filter((i) => !i.complete || !i.naturalWidth).map((i) => i.src), slides: document.querySelectorAll('.s').length }))`);
  console.log(JSON.stringify(ok));
  fs.rmSync(`${aqui}paginas`, { recursive: true, force: true });
  fs.mkdirSync(`${aqui}paginas`, { recursive: true });
  for (let i = 0; i < ok.slides; i++) {
    await js(`document.querySelectorAll('.s').forEach((e, k) => (e.style.display = k === ${i} ? '' : 'none')); new Promise((r) => setTimeout(r, 700))`);
    const s = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 93 });
    fs.writeFileSync(`${aqui}paginas/${String(i + 1).padStart(2, '0')}.jpg`, Buffer.from(s.data, 'base64'));
  }
  ws.close();
} finally {
  chrome.kill(); await esperar(800); fs.rmSync(perfil, { recursive: true, force: true }); process.exit(0);
}
