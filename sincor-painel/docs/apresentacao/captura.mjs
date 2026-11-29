// Sobe o painel em memória no próprio processo (envios trocados por registradores: nada sai daqui),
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
const programa = (ev) => api(`/api/eventos/${ev.id}/programacao`, { itens: [
  { inicio: '08:30', fim: '09:00', titulo: 'Café e credenciamento' },
  { inicio: '09:00', fim: '10:30', titulo: 'O mercado de seguros em 2027', palestrante: 'Renata Villar', apresentacao: 'Especialista convidada' },
  { inicio: '10:45', fim: '12:00', titulo: 'Vendas consultivas na prática', palestrante: 'Otávio Brandão', apresentacao: 'Consultor comercial' },
] }, 'PUT');

const passados = [['Café com o Corretor', '2026-02-11T08:30', '2', 18, 15, 'Allianz'], ['Workshop Vida e Previdência', '2026-03-18T09:00', '4', 24, 21, 'Capemisa'], ['Palestra LGPD na Prática', '2026-05-06T08:30', '1,5', 16, 11, 'Bradesco'],
  ['Encontro de Benefícios', '2026-06-24T09:00', '3', 22, 17, 'Sompo'], ['Fórum de Seguros de Goiás', '2026-08-20T08:30', '8', 30, 27, 'Porto'], ['Encontro de Auto e Frota', '2026-10-14T08:30', '4', 26, 20, 'Tokio'], ['Café de Novembro', '2026-11-12T08:30', '2', 19, 16, 'Mapfre']];
const feitos = [];
for (const [nome, quando, carga_horaria, ins, pres, marca] of passados) {
  const ev = await criar({ nome, quando, carga_horaria, parceiro_id: parceiro(marca) });
  await programa(ev);
  for (let i = 0; i < ins; i++) await api(`/api/publico/evento/${ev.slug}/inscricao`, gente[(i + feitos.length * 2) % 30], 'POST', true);
  const l = await api(`/api/eventos/${ev.id}/participantes`);
  for (const p of l.slice(0, pres)) await api(`/api/participantes/${p.id}/checkin`, null, 'POST');
  const presentes = (await api(`/api/eventos/${ev.id}/participantes`)).filter((p) => p.checkin_em);
  const notas = [10, 9, 10, 9, 8, 10, 9, 7, 10, 9, 6, 10];
  for (const [i, p] of presentes.slice(0, 10).entries()) {
    const f = await api(`/api/participantes/${p.id}`);
    await api(`/api/publico/convite/${f.participante.token}/avaliacao`, { recomenda: notas[(i + feitos.length) % 12], conteudo: 4 + (i % 2), organizacao: 5 - (i % 3 === 0 ? 1 : 0), comentario: i === 1 ? 'Conteúdo direto ao ponto.' : '' }, 'POST', true);
  }
  await api(`/api/eventos/${ev.id}/financeiro`, { tipo: 'custo', descricao: 'Café e estrutura', valor: String(900 + ins * 35) });
  await api(`/api/eventos/${ev.id}/financeiro`, { tipo: 'patrocinio', descricao: 'Cota de apoio', valor: String(1500 + ins * 60) });
  feitos.push(ev);
}
// Zera a fila antes do evento principal: há um limite de confirmações por endereço em 24 h.
await q('delete from emails');
const proximo = await criar({ nome: 'Encontro de Corretores 2026', quando: '2026-12-10T08:30', carga_horaria: '3', vagas: 26, parceiro_id: parceiro('Allianz'), descricao: 'Uma manhã para falar de mercado, vendas e do que vem em 2027.' });
await programa(proximo);
for (const p of gente.slice(0, 24)) await api(`/api/publico/evento/${proximo.slug}/inscricao`, p, 'POST', true);
const jantar = await criar({ nome: 'Jantar de Confraternização', quando: '2026-12-18T20:00', tipo: 'ingresso', local: 'Salão de eventos, Goiânia', parceiro_id: parceiro('Porto') });
for (const p of gente.slice(0, 12)) await api(`/api/eventos/${jantar.id}/ingressos`, { titular: p, categoria: 'associado', associacao: p.cpf, acompanhante: false, comprador: { nome: p.nome, cpf: p.cpf } });
for (const [nome, motivo, i] of [['Marcos Vieira', 'Associação', 0], ['Luana Peixoto', 'Atendimento', 1], ['Rogério Nunes', 'Curso ou treinamento', 2], ['Sílvia Ramos', 'Documentos', 3]]) await api('/api/visitas', { nome, motivo, empresa: CORRETORAS[i] });
const votacao = await api('/api/votacoes', { nome: 'Prêmio Bandeirante 2026', descricao: 'Vote nos destaques do ano. Um voto por CPF ou CNPJ.' });
await api(`/api/votacoes/${votacao.id}/categorias`, { categorias: [
  { nome: 'Seguradora do Ano', candidatos: [{ nome: 'Seguradora A' }, { nome: 'Seguradora B' }, { nome: 'Seguradora C' }] },
  { nome: 'Profissional Destaque', candidatos: [{ nome: 'Carla Mendes', detalhe: 'Seguradora A' }, { nome: 'Rui Tavares', detalhe: 'Seguradora B' }] },
] }, 'PUT');
await api(`/api/votacoes/${votacao.id}`, { status: 'aberta' }, 'PATCH');

// Depois do evento: agradecimento com material e certificado.
await api(`/api/eventos/${proximo.id}/agradecimento`, { certificado: true, horas: 3, assinante: 'Vinicius de Araújo Porto', cargo: 'Presidente do Sincor-GO' }, 'PUT');
{
  const r = await fetch(`${base}/api/eventos/${proximo.id}/materiais?nome=${encodeURIComponent('Apresentação.pdf')}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Cookie: cookie }, body: Buffer.alloc(1_400_000, 32) });
  if (!r.ok) throw new Error(`material: ${r.status}`);
  const c = await fetch(`${base}/api/eventos/${proximo.id}/certificado-previa`, { headers: { Cookie: cookie } });
  if (!c.ok) throw new Error(`certificado: ${c.status}`);
  fs.writeFileSync(`${aqui}certificado.pdf`, Buffer.from(await c.arrayBuffer()));
}

// Algumas mensagens "saem" (nos registradores), para a régua e o registro mostrarem o histórico.
for (let i = 0; i < 5; i++) await email.processarFila({ pausaMs: 0 });
await api('/api/whatsapp/envio', { ativo: true });
await q(`delete from whats where participacao_id not in (select id from participacoes where evento_id = $1)`, [proximo.id]);
const dezHoras = new Date(`${new Date().toISOString().slice(0, 10)}T13:00:00Z`);
for (let i = 0; i < 17; i++) await whats.passoDaFila({ agora: new Date(dezHoras.getTime() + i * 90_000), sorteio: () => 0 });
console.log('dados prontos');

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
  const tokenDe = async (eventoId, filtro = () => true) => { const l = (await api(`/api/eventos/${eventoId}/participantes`)).filter(filtro); return (await api(`/api/participantes/${l[0].id}`)).participante.token; };
  const forum = feitos[4];

  await tela('celular');
  await abrir(`/e/${proximo.slug}`); await foto('inscricao');
  await js(`document.querySelector('.programa').scrollIntoView(); scrollBy(0, -120)`); await esperar(900); await foto('programacao');
  await abrir(`/i/${await tokenDe(proximo.id)}`);
  await js(`document.querySelector('.bilhete').scrollIntoView(); scrollBy(0, -24)`); await esperar(900); await foto('convite');
  await abrir(`/i/${await tokenDe(forum.id, (p) => p.checkin_em)}`);
  await js(`document.querySelector('#f-avaliar').scrollIntoView(); scrollBy(0, -20); for (const [n, v] of [['recomenda', 10], ['conteudo', 5], ['organizacao', 5]]) document.querySelector('input[name=' + n + '][value="' + v + '"]').click()`); await esperar(900); await foto('avaliacao');
  await abrir('/admin#/inicio', 3000); await foto('inicio-celular');
  await abrir(`/admin/portaria/${proximo.id}`);
  await js(`document.querySelector('#busca').value = 'Camila'; document.querySelector('#f-busca').requestSubmit()`); await esperar(1500);
  await js(`(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) w.currentNode.nodeValue = w.currentNode.nodeValue.replace(/\\d{2}\\/\\d{2}, \\d{2}:\\d{2}/, '10/12, 08:12'); })()`); await foto('portaria');
  await abrir(`/v/${votacao.slug}`); await foto('votacao');
  await js(`(() => { const f = document.querySelector('#form'); const v = { documento: '${digitos(1)}', nome: 'Ana Ribeiro', susep: '202012345', telefone: '62990010000' }; for (const [k, x] of Object.entries(v)) { f.elements[k].value = x; f.elements[k].dispatchEvent(new Event('input', { bubbles: true })); } f.elements.consentimento.checked = true; f.requestSubmit(); })()`); await esperar(2000);
  await js(`document.querySelectorAll('fieldset').forEach((c) => c.querySelector('input[type=radio]').click()); scrollTo(0, document.querySelector('.folha').getBoundingClientRect().top + scrollY - 28)`); await esperar(1500); await foto('cedula');
  await js(`document.querySelector('#revisar').click()`); await esperar(1500); await js(`document.querySelector('#enviar').click()`); await esperar(1500);
  await js(`scrollTo(0, 0)`); await esperar(1200); await foto('voto-ok');
  await abrir(`/admin#/comunicacao/modelos/${proximo.id}`, 3500);
  await js(`(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) w.currentNode.nodeValue = w.currentNode.nodeValue.replace('https://eventos.exemplo.test/i/exemplo', 'exemplo.test/seu-convite'); })()`); await foto('balao-confirmacao', '.grade-mensagens > div:nth-child(1) .balao'); await foto('balao-lembrete', '.grade-mensagens > div:nth-child(2) .balao');
  await abrir(`/api/eventos/${proximo.id}/email-previa?tipo=confirmacao`); await foto('email');
  await abrir(`/api/eventos/${proximo.id}/email-previa?tipo=agradecimento`); await foto('agradecimento');
  await abrir('/admin#/visitas', 2500); await js(`document.querySelector('#visitas-hoje').previousElementSibling.scrollIntoView(); scrollBy(0, -70)`); await esperar(500); await foto('visitas');

  await tela('computador');
  await abrir(`/admin/entrada/${proximo.id}`, 3500); await foto('entrada');
  await q('update participacoes set checkin_em = null where evento_id = $1', [proximo.id]);
  await abrir('/admin#/inicio', 3000); await foto('inicio');
  await abrir(`/admin#/comunicacao/${proximo.id}`, 3500); await foto('regua');
  await abrir(`/admin#/comunicacao/registro/${proximo.id}`, 3500); await js(`scrollTo(0, 260)`); await esperar(500); await foto('registro');
  await abrir('/admin#/resultados', 3000); await foto('resultados');
  await abrir(`/admin/sorteio/${forum.id}`, 3500);
  await js(`document.querySelector('#premio').value = 'Kit Sincor-GO'; document.querySelector('#sortear').click()`); await esperar(11500);
  await js(`[...document.querySelectorAll('button')].filter((b) => /sortear outro/i.test(b.textContent)).forEach((b) => (b.style.visibility = 'hidden'))`); await foto('sorteio');
  await abrir('/admin/relatorio?ano=2026', 4000);
  const folhas = await js(`document.querySelectorAll('.folha').length`);
  for (let i = 1; i <= Math.min(folhas, 5); i++) await foto(`relatorio-${i}`, `.folha:nth-of-type(${i})`);
  const r = await api('/api/resultados?ano=2026');
  await tela('celular');
  for (const [arquivo, marca, nome, quando] of [['parceiro-porto', 'Porto', 'Café com o Corretor', '2027-02-10T08:30'], ['parceiro-bradesco', 'Bradesco', 'Workshop Vida e Previdência', '2027-03-17T09:00'], ['parceiro-tokio', 'Tokio', 'Encontro de Auto e Frota', '2027-05-12T08:30']]) {
    const ev = await criar({ nome, quando, parceiro_id: parceiro(marca) });
    await programa(ev);
    await abrir(`/e/${ev.slug}`, 3500); await foto(arquivo);
  }
  fs.writeFileSync(`${aqui}numeros.json`, JSON.stringify({ totais: r.totais, satisfacao: r.satisfacao, visitas: r.visitas.total }, null, 2));
  console.log(JSON.stringify(r.totais), folhas);
  ws.close();
} finally {
  chrome.kill(); servidor.close();
  await esperar(800);
  fs.rmSync(perfil, { recursive: true, force: true });
  process.exit(0);
}
