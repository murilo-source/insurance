// Telas que entraram depois da reunião de 02/12 (entrada com foto e prestação de contas). Sobe o painel em memória no próprio processo (envios trocados por registradores: nada sai daqui),
// preenche com dados fictícios e fotografa as telas reais pelo Chrome.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
const aqui = fileURLToPath(new URL('.', import.meta.url));
const PORTA = 3003;
const base = `http://127.0.0.1:${PORTA}`;
Object.assign(process.env, {
  DADOS: 'memoria', ADMIN_EMAIL: 'admin@exemplo.test', ADMIN_SENHA: 'senha-so-desta-captura', PORT: String(PORTA),
  EMAIL_AUTOMATICO: '0', WHATS_AUTOMATICO: '0', AVISO_SORTEIO_MS: '0',
  RESEND_API_KEY: 'falsa', EMAIL_REMETENTE: 'Sincor-GO <eventos@exemplo.test>', URL_PUBLICA: 'https://eventos.exemplo.test',
  EVOLUTION_URL: 'https://evolution.exemplo.test', EVOLUTION_API_KEY: 'falsa',
});
process.chdir(raiz);
const { subir } = await import(`${raiz}/server.js`);
const { q } = await import(`${raiz}/db.js`);
const email = await import(`${raiz}/email.js`);
const whats = await import(`${raiz}/whatsapp.js`);
email.trocarEnvioEmail(async () => {});
whats.trocarEvolution(async (metodo, caminho) => {
  if (caminho.startsWith('/instance/connectionState/')) return { instance: { state: 'open' } };
  if (caminho.startsWith('/instance/fetchInstances')) return [{ name: 'sincor-eventos', ownerJid: '5562900000000@s.whatsapp.net' }];
  return {};
});
const servidor = await subir(PORTA);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

let cookie = '';
async function api(caminho, body, method, anonimo) {
  const r = await fetch(base + caminho, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(anonimo ? {} : { Cookie: cookie }) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); if (!anonimo && set?.startsWith('sessao=')) cookie = set.split(';')[0];
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${caminho}: ${j.erro || r.status}`);
  return j;
}
await api('/api/login', { email: 'admin@exemplo.test', senha: 'senha-so-desta-captura' });
await api('/api/equipe', { nome: 'Marina Alves', email: 'marina@exemplo.test', senha: 'senha-so-desta-captura', papel: 'admin' });
await api('/api/login', { email: 'marina@exemplo.test', senha: 'senha-so-desta-captura' });

// ---------- Pessoas e eventos fictícios ----------
const digitos = (n) => { const d = String(200000000 + n * 7919).slice(-9).split('').map(Number); for (const t of [10, 11]) d.push(((d.reduce((s, v, i) => s + v * (t - i), 0) * 10) % 11) % 10); return d.join(''); };
const NOMES = ['Ana Ribeiro', 'Bruno Carvalho', 'Camila Nogueira', 'Diego Fontes', 'Eduarda Teles', 'Felipe Andrade', 'Gabriela Moura', 'Henrique Salles', 'Isabela Prado', 'João Pedro Lins',
  'Karina Vasques', 'Leonardo Braga', 'Mariana Couto', 'Nicolas Duarte', 'Olívia Sampaio', 'Paulo Menezes', 'Rafaela Queiroz', 'Samuel Barreto', 'Tatiane Rocha', 'Vitor Amaral',
  'Yasmin Falcão', 'André Pimentel', 'Beatriz Coelho', 'Caio Serrano', 'Débora Paixão', 'Elias Monteiro', 'Fernanda Luz', 'Gustavo Arantes', 'Helena Dantas', 'Igor Meireles'];
const CORRETORAS = ['Alfa', 'Boreal', 'Cedro', 'Delta', 'Farol', 'Girassol', 'Horizonte', 'Ipê'].map((n) => `${n} Corretora de Seguros`);
const gente = NOMES.map((nome, i) => ({ nome, cpf: digitos(i + 1), telefone: `629900${String(10000 + i).slice(-5)}`, email: `${nome.split(' ')[0].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}${i}@exemplo.test`, empresa: CORRETORAS[(i * 3) % 8], susep: `20${2000000 + i * 137}`, consentimento: true }));

for (const p of gente.slice(0, 18)) await api('/api/associados', { documento: p.cpf, nome: p.nome });
const parceiros = await api('/api/parceiros');
const parceiro = (n) => parceiros.find((p) => p.nome.startsWith(n))?.id;
const criar = (e) => api('/api/eventos', { tipo: 'aberto', local: 'Auditório do Sincor-GO, Goiânia', ...e });
const com = (p) => ({ ...p, perfil: 'corretor' });

// Evento já realizado, para a prestação de contas.
const forum = await criar({ nome: 'Fórum de Seguros de Goiás', quando: '2026-08-20T08:30', carga_horaria: '8', parceiro_id: parceiro('Porto') });
for (const p of gente.slice(0, 22)) await api(`/api/publico/evento/${forum.slug}/inscricao`, com(p), 'POST', true);
for (const p of (await api(`/api/eventos/${forum.id}/participantes`)).slice(0, 19)) await api(`/api/participantes/${p.id}/checkin`, null, 'POST');
const presentes = (await api(`/api/eventos/${forum.id}/participantes`)).filter((p) => p.checkin_em);
const notas = [10, 9, 10, 9, 8, 10, 9, 7, 10, 9, 10, 10];
for (const [i, p] of presentes.slice(0, 12).entries()) {
  const f = await api(`/api/participantes/${p.id}`);
  await api(`/api/publico/convite/${f.participante.token}/avaliacao`, { recomenda: notas[i], conteudo: 4 + (i % 2), organizacao: 5, comentario: i === 1 ? 'Conteúdo direto ao ponto.' : i === 4 ? 'Quero mais encontros assim.' : '' }, 'POST', true);
}
await q(`update participacoes set checkin_em = timestamptz '2026-08-20 08:05:00-03' + (id % 23) * interval '1 minute' where evento_id = $1 and checkin_em is not null`, [forum.id]);
await api(`/api/eventos/${forum.id}/agradecimento`, { certificado: true, horas: 8, assinante: 'Vinicius de Araújo Porto', cargo: 'Presidente do Sincor-GO' }, 'PUT');
const pdf = await fetch(`${base}/api/eventos/${forum.id}/prestacao-contas.pdf?certificados=1`, { headers: { Cookie: cookie } });
if (!pdf.ok) throw new Error(`prestação: ${pdf.status}`);
fs.writeFileSync(`${aqui}telas/prestacao.pdf`, Buffer.from(await pdf.arrayBuffer()));

// Evento com ingresso nominal.
const jantar = await criar({ nome: 'Jantar de Confraternização', quando: '2026-12-18T20:00', tipo: 'ingresso', local: 'Salão de eventos, Goiânia', parceiro_id: parceiro('Porto') });
for (const p of gente.slice(0, 6)) await api(`/api/eventos/${jantar.id}/ingressos`, { titular: com(p), categoria: 'associado', associacao: p.cpf, acompanhante: false, comprador: { nome: p.nome, cpf: p.cpf } });
const tokens = {};
for (const p of await api(`/api/eventos/${jantar.id}/participantes`)) tokens[p.nome] = (await api(`/api/participantes/${p.id}`)).participante.token;

// ---------- Chrome ----------
const perfil = fs.mkdtempSync(`${aqui}chrome-`);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=9334', `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
try {
  let alvo;
  for (let i = 0; i < 60 && !alvo; i++) { alvo = await fetch('http://127.0.0.1:9334/json/list').then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => null); await esperar(250); }
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let n = 0; const fila = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { fila.get(d.id)(d); fila.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((r, f) => { const id = ++n; fila.set(id, (d) => (d.error ? f(new Error(`${method}: ${d.error.message}`)) : r(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('Page.enable');
  await cdp('Network.setCookie', { name: 'sessao', value: cookie.split('=')[1], url: base });
  fs.mkdirSync(`${aqui}telas`, { recursive: true });
  const tela = async (modo) => cdp('Emulation.setDeviceMetricsOverride', modo === 'celular' ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  const abrir = async (url, ms = 2800) => { await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: base + url }); await esperar(ms); await js(`document.querySelector('#versao')?.remove(); document.fonts.ready.then(() => true)`); };
  const foto = async (nome, seletor) => {
    await js(`document.querySelector('#versao')?.remove()`);
    let clip;
    if (seletor) {
      const r = await js(`(() => { const e = document.querySelector(${JSON.stringify(seletor)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, width: b.width, height: b.height }; })()`);
      if (!r) throw new Error(`sem elemento ${seletor} em ${nome}`);
      clip = { ...r, scale: 1 };
    }
    const s = await cdp('Page.captureScreenshot', { format: 'png', ...(clip ? { clip, captureBeyondViewport: true } : {}) });
    fs.writeFileSync(`${aqui}telas/${nome}.png`, Buffer.from(s.data, 'base64'));
    console.log('foto', nome);
  };

  await tela('celular');
  await abrir(`/i/${tokens['Ana Ribeiro']}`, 3500); await foto('selfie-pedido');
  // Retrato desenhado: nenhuma pessoa real aparece na apresentação.
  const retrato = await js(`(() => { const c = document.createElement('canvas'); c.width = 480; c.height = 600; const g = c.getContext('2d'); const f = g.createLinearGradient(0,0,0,600); f.addColorStop(0,'#eef2f7'); f.addColorStop(1,'#cfd9e6'); g.fillStyle = f; g.fillRect(0,0,480,600); const oval = (x,y,rx,ry,cor) => { g.fillStyle = cor; g.beginPath(); g.ellipse(x,y,rx,ry,0,0,Math.PI*2); g.fill(); }; oval(240,250,150,170,'#3b2a22'); oval(240,640,215,200,'#14447a'); g.fillStyle = '#c99272'; g.fillRect(205,345,70,90); oval(240,265,108,132,'#d9a283'); oval(240,165,116,62,'#3b2a22'); oval(197,262,9,7,'#2a1c16'); oval(283,262,9,7,'#2a1c16'); g.strokeStyle = '#8d4f3d'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(240,312,38,0.18*Math.PI,0.82*Math.PI); g.stroke(); return c.toDataURL('image/jpeg', .86); })()`);
  await api(`/api/publico/convite/${tokens['Camila Nogueira']}/foto`, { foto: retrato, consentimento: true }, 'POST', true);
  await abrir(`/admin/portaria/${jantar.id}`, 3500);
  await js(`document.querySelector('#busca').value = 'Camila'; document.querySelector('#f-busca').requestSubmit()`); await esperar(2500);
  await js(`(() => { const i = [...document.images].find((x) => x.src.startsWith('data:image/jpeg')); if (i) i.scrollIntoView({ block: 'center' }); return Boolean(i); })()`); await esperar(900);
  console.log('foto na portaria:', await js(`[...document.images].some((x) => x.src.startsWith('data:image/jpeg'))`));
  await foto('portaria-foto');
  console.log(await js(`document.body.innerText.slice(0, 600)`));
  ws.close();
} finally {
  chrome.kill(); servidor.close();
  await esperar(800);
  fs.rmSync(perfil, { recursive: true, force: true });
  process.exit(0);
}
