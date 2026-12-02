// Sobe o portal em memória, monta um Comitê inteiro com dados fictícios (nomes inclusive) e fotografa
// as telas e os documentos de verdade. Nada é enviado e o banco de verdade não é tocado.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');
const aqui = fileURLToPath(new URL('.', import.meta.url));
const PORTA = 3003;
const base = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-so-desta-captura';
Object.assign(process.env, {
  DADOS: 'memoria', ADMIN_EMAIL: 'admin@exemplo.test', ADMIN_SENHA: SENHA, PORT: String(PORTA),
  EMAIL_AUTOMATICO: '0', WHATS_AUTOMATICO: '0', GOOGLE_AGENDA_URL: '', GOOGLE_AGENDA_CHAVE: '',
});
process.chdir(raiz);
const { subir } = await import(`${raiz}/server.js`);
const { q } = await import(`${raiz}/db.js`);
const { diaEm, somarDia } = await import(`${raiz}/datas.js`);
const cnpj = await import(`${raiz}/cnpj.js`);
const { folhasDoComite } = await import(`${raiz}/comite-folha.js`);
cnpj.trocarBusca(async () => ({ ok: true, status: 200, json: async () => ({
  razao_social: 'HORIZONTE CORRETORA DE SEGUROS LTDA', nome_fantasia: 'HORIZONTE SEGUROS', descricao_situacao_cadastral: 'ATIVA', data_inicio_atividade: '2014-03-10',
  cnae_fiscal_descricao: 'Corretores e agentes de seguros', descricao_tipo_de_logradouro: 'RUA', logradouro: 'DAS ACÁCIAS', numero: '100', bairro: 'SETOR CENTRAL', municipio: 'GOIANIA', uf: 'GO', cep: '74000000',
}) }));
const servidor = await subir(PORTA);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const hoje = diaEm(new Date());
const ha = (n) => somarDia(hoje, -n);
const em = (n) => somarDia(hoje, n);

let aparelho = 0;
async function chamar(cookie, caminho, body, method) {
  const bruto = Buffer.isBuffer(body);
  const r = await fetch(base + caminho, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': bruto ? 'application/octet-stream' : 'application/json', ...(cookie ? { Cookie: cookie } : {}), 'X-Forwarded-For': `10.0.${(aparelho / 250) | 0}.${++aparelho % 250}` },
    body: bruto ? body : body ? JSON.stringify(body) : undefined,
  });
  const binario = !(r.headers.get('content-type') || '').includes('json');
  const j = binario ? Buffer.from(await r.arrayBuffer()) : await r.json();
  if (!r.ok) throw new Error(`${caminho}: ${j.erro || r.status}`);
  if (caminho === '/api/login') return r.headers.get('set-cookie').split(';')[0];
  return j;
}
const entrar = (email, senha = SENHA) => chamar(null, '/api/login', { email, senha });

// ---------- Composição fictícia (os nomes do cadastro são trocados antes de tudo) ----------
const NOVOS = {
  presidente: ['Helena Prado Martins'], vice: ['Otávio Brandão Lima'], secretario: ['Renata Villar Couto'],
  conselheiro: ['Sérgio Amaral Pinto', 'Lúcia Fontes Rocha', 'Marcelo Dantas Reis'],
  suplente: ['Patrícia Salles Moura', 'André Pimentel Neves', 'Cristina Lopes Farias', 'Eduardo Teles Brito', 'Juliana Serrano Dias', 'Rafael Queiroz Alves'],
};
const cadastro = await q('select id, funcao from comite_membros order by id');
const fila = structuredClone(NOVOS);
const ids = {};
const CHAVES = { presidente: ['pres'], vice: ['vice'], secretario: ['sec'], conselheiro: ['c1', 'c2', 'c3'], suplente: ['s1', 's2', 's3', 's4', 's5', 's6'] };
const chaves = structuredClone(CHAVES);
for (const m of cadastro) { ids[chaves[m.funcao].shift()] = m.id; await q('update comite_membros set nome = $2 where id = $1', [m.id, fila[m.funcao].shift()]); }
const restantes = await q(`select nome from comite_membros where nome not in (${Object.values(NOVOS).flat().map((_, i) => `$${i + 1}`).join(',')})`, Object.values(NOVOS).flat());
if (restantes.length) throw new Error('Sobrou nome verdadeiro no cadastro.');

const c = { admin: await entrar('admin@exemplo.test') };
const dar = async (quem, k) => {
  await chamar(quem, `/api/comite/membros/${ids[k]}/acesso`, { email: `${k}@exemplo.test`, senha: 'provisoria-1' });
  c[k] = await entrar(`${k}@exemplo.test`, 'provisoria-1');
  await chamar(c[k], '/api/minha-senha', { atual: 'provisoria-1', nova: SENHA });
};
await dar(c.admin, 'pres');
for (const k of ['vice', 'sec', 'c1', 'c2', 'c3', 's1', 's2']) await dar(c.pres, k);
let n = 0;
for (const k of Object.keys(ids)) await chamar(c.sec, `/api/comite/membros/${ids[k]}/contato`, { email: `${k}@exemplo.test`, telefone: `(62) 90000-${String(1001 + n++)}` });

// ---------- Documentos fictícios ----------
async function carta(titulo, paragrafos) {
  const f = await folhasDoComite('Documento de exemplo');
  f.titulo(titulo);
  for (const p of paragrafos) f.paragrafo(p);
  f.assinaturas([['Marina Alves Cardoso']]);
  return f.fechar(titulo, 'Documento fictício, criado para a apresentação');
}
const reclamacao = await carta('Reclamação ao Comitê de Ética', [
  'Eu, Marina Alves Cardoso, venho apresentar ao Comitê de Ética reclamação sobre o atendimento recebido na renovação do seguro do meu veículo, contratado por intermédio da Horizonte Corretora de Seguros.',
  'Solicitei por escrito, em mais de uma ocasião, as condições da renovação e a cópia da proposta assinada. As mensagens não foram respondidas e a renovação foi enviada à seguradora com coberturas diferentes das que eu havia pedido.',
  'Anexo as mensagens trocadas, o comprovante de envio e a planilha com os valores pagos, e peço que o Comitê analise a conduta adotada.',
]);
const anexar = (alvo, nome, conteudo = reclamacao) => chamar(c.sec, `/api/comite/documentos?${alvo}&nome=${encodeURIComponent(nome)}`, conteudo);

// ---------- Processos ----------
const PARTES = { reclamado_nome: 'Horizonte Corretora de Seguros Ltda', reclamado_doc: '11222333000181', reclamado_susep: '202012345' };
const processo = (extra) => chamar(c.sec, '/api/comite/processos', { origem: 'denuncia', recebido_por: 'Secretaria do Comitê', forma: 'Envelope lacrado', ...PARTES, ...extra });
const ato = (p, quem, corpo) => chamar(c[quem], `/api/comite/processos/${p.id}/atos`, corpo);

const p1 = await processo({ recebido_em: `${ha(34)}T10:00`, assunto: 'Divergência entre a proposta e a apólice', reclamante_nome: 'Paulo Menezes Duarte', reclamado_nome: 'Corretor Gustavo Arantes', reclamado_doc: '52998224725', reclamado_susep: '202098765', relato: 'Relato fictício do caso.' });
await ato(p1, 'sec', { tipo: 'autuacao', data: ha(33) });
await ato(p1, 'pres', { tipo: 'distribuicao', data: ha(32), membro_id: ids.c2 });
await ato(p1, 'sec', { tipo: 'notificacao', data: ha(31), meio: 'Correio com aviso de recebimento' });
await ato(p1, 'pres', { tipo: 'prorrogacao', data: ha(18), dias: 15, texto: 'Aguardando a defesa e os documentos da seguradora' });
await ato(p1, 'sec', { tipo: 'recebimento', data: ha(28) });
await ato(p1, 'sec', { tipo: 'defesa', data: ha(14), forma: 'escrita', texto: 'Defesa escrita entregue na sede, com documentos.' });
await anexar(`processo=${p1.id}`, 'reclamacao-assinada.pdf');
await chamar(c.c2, `/api/comite/processos/${p1.id}/pecas`, { tipo: 'parecer', registrar: true, dados: {
  data: ha(2),
  relatorio: 'O reclamante afirma que a apólice emitida não incluiu a cobertura pedida na proposta. Notificado, o reclamado apresentou defesa escrita no prazo, acompanhada das mensagens trocadas e da proposta enviada à seguradora.',
  fundamentacao: 'Os documentos mostram que a cobertura foi pedida por escrito e não constou da proposta transmitida. O corretor tem o dever de conferir a proposta e de informar o segurado sobre qualquer alteração antes da emissão, o que não ficou demonstrado no caso.',
  conclusao: 'procedente', penas: ['advertencia'], justificativa: 'Falta sem dano comprovado e sem registro anterior contra o reclamado, o que recomenda a pena mais branda.',
} });

const p2 = await processo({ recebido_em: `${ha(11)}T14:30`, assunto: 'Atendimento na renovação de seguro de veículo', reclamante_nome: 'Marina Alves Cardoso', reclamante_contato: '62900002001', relato: 'A reclamante relata falta de resposta aos pedidos de informação e renovação enviada com coberturas diferentes das solicitadas.' });
await ato(p2, 'sec', { tipo: 'autuacao', data: ha(10) });
await ato(p2, 'pres', { tipo: 'distribuicao', data: ha(9), membro_id: ids.c1 });
for (const nome of ['reclamacao-assinada.pdf', 'comprovante-de-envio.pdf']) await anexar(`processo=${p2.id}`, nome);
await anexar(`processo=${p2.id}`, 'mensagem-de-audio.mp3', Buffer.alloc(420_000));
await anexar(`processo=${p2.id}`, 'valores-pagos.xlsx', Buffer.alloc(38_000));
let d2 = await chamar(c.sec, `/api/comite/processos/${p2.id}`);
await chamar(c.sec, `/api/comite/processos/${p2.id}/notificacao`, { ...d2.notificacao.sugestao, resumo: 'suposta falta de resposta aos pedidos de informação e envio da renovação com coberturas diferentes das solicitadas', endereco: 'Rua das Acácias, 100, Setor Central, Goiânia-GO, CEP 74000-000', email: 'comite@exemplo.test', assina: 'presidente', documentos: d2.documentos.slice(0, 1).map((x) => x.id), juntar: false, controle: false });
await ato(p2, 'sec', { tipo: 'notificacao', data: ha(8), meio: 'Correio com aviso de recebimento' });
await ato(p2, 'sec', { tipo: 'recebimento', data: ha(6) });
await chamar(c.pres, `/api/comite/processos/${p2.id}/impedimentos`, { membro_id: ids.c3, motivo: 'Relação comercial com uma das partes' });
const termo = await chamar(c.sec, `/api/comite/processos/${p2.id}/pecas`, { tipo: 'termo', dados: { condicao: 'denunciante', finalidade: 'esclarecimentos', data: ha(1), hora: '19:00', nome: 'Marina Alves Cardoso', cpf: '52998224725', presentes: [ids.pres, ids.sec, ids.c1], declaracoes: 'Confirmou os fatos narrados na reclamação e informou que pediu a renovação por mensagem, sem receber a proposta para conferência antes do envio à seguradora.', documentos: 'cópia das mensagens trocadas.' } });

await processo({ recebido_em: `${ha(1)}T09:15`, assunto: 'Uso indevido de material de divulgação', reclamante_nome: 'Cedro Corretora de Seguros Ltda', reclamado_nome: 'Delta Corretora de Seguros Ltda', reclamado_doc: '', reclamado_susep: '202055501', relato: 'Relato fictício do caso.' });

// ---------- Reuniões e atas ----------
const PRESENTES = ['pres', 'vice', 'sec', 'c1', 'c2'];
async function reuniao(dias, pauta, assinar) {
  const r = await chamar(c.sec, '/api/comite/reunioes', { tipo: 'ordinaria', quando: `${ha(dias)}T19:00`, local: 'Sede do SINCOR-GO', pauta });
  await chamar(c.sec, `/api/comite/reunioes/${r.id}/chamada`, { presencas: Object.keys(ids).map((k) => ({ membro_id: ids[k], situacao: PRESENTES.includes(k) ? 'presente' : k === 'c3' ? 'justificado' : 'ausente' })) });
  const nova = await chamar(c.sec, '/api/comite/atas', { reuniao_id: r.id });
  const a = await chamar(c.sec, `/api/comite/atas/${nova.id}`);
  const texto = a.texto.replace(/Leitura da ata anterior: /, 'Leitura da ata anterior: aprovada.').replace(/Deliberação: /g, 'Deliberação: aprovado por unanimidade.');
  await chamar(c.sec, `/api/comite/atas/${nova.id}`, { texto, signatarios: PRESENTES.map((k) => ids[k]) });
  await chamar(c.sec, `/api/comite/atas/${nova.id}/enviar`, {});
  for (const k of assinar) await chamar(c[k], `/api/comite/atas/${nova.id}/assinar`, { senha: SENHA, li: true });
  return nova.id;
}
const ataPronta = await reuniao(35, 'Distribuição de processo\nCalendário das reuniões\nAssuntos gerais', PRESENTES);
const ataAssinar = await reuniao(5, 'Acompanhamento dos prazos\nPedidos de filiação\nAssuntos gerais', ['vice', 'sec', 'c1']);
const proxima = await chamar(c.sec, '/api/comite/reunioes', { tipo: 'ordinaria', quando: `${em(8)}T19:00`, local: 'Sede do SINCOR-GO', pauta: 'Leitura do parecer do relator\nPedido de filiação em votação\nAssuntos gerais', hibrida: 'on', meet_link: 'https://meet.google.com/exe-mplo-abc' });

// ---------- Demandas: duas filiações (uma votando, outra encerrada) e uma consulta ----------
const DOCUMENTOS = ['ficha-de-filiacao.pdf', 'contrato-social.pdf', 'certidao-susep.pdf', 'comprovante-de-endereco.pdf'];
async function filiacao(solicitante, documento, dias, votos) {
  const d = await chamar(c.sec, '/api/comite/demandas', { tipo: 'filiacao', solicitante, assunto: 'Pedido de filiação ao Sindicato', documento, recebida_em: ha(dias), prazo: em(10) });
  for (const nome of DOCUMENTOS) await anexar(`demanda=${d.id}`, nome);
  const { documentos } = await chamar(c.sec, `/api/comite/demandas/${d.id}`);
  for (const x of documentos) await chamar(c.sec, `/api/comite/documentos/${x.id}/analise`, { situacao: 'ok' });
  await chamar(c.sec, `/api/comite/demandas/${d.id}/votacao`, { abrir: true });
  for (const [k, voto, comentario] of votos) await chamar(c[k], `/api/comite/demandas/${d.id}/voto`, { voto, comentario });
  return d;
}
const encerrada = await filiacao('Girassol Corretora de Seguros Ltda', '11222333000181', 20, [['pres', 'sim'], ['vice', 'sim'], ['sec', 'sim'], ['c1', 'sim'], ['c2', 'sim'], ['c3', 'abstencao'], ['s1', 'sim'], ['s2', 'sim']]);
await chamar(c.sec, `/api/comite/demandas/${encerrada.id}/votacao`, { abrir: false });
await chamar(c.pres, `/api/comite/demandas/${encerrada.id}/atos`, { tipo: 'parecer', parecer: 'favoravel', texto: 'Documentação conferida e pedido aprovado pelos membros que votaram. O Comitê opina favoravelmente à filiação.' });
const aberta = await filiacao('Horizonte Corretora de Seguros Ltda', '11222333000181', 4, [['vice', 'sim'], ['sec', 'sim'], ['c1', 'sim'], ['s1', 'abstencao']]);
const consulta = await chamar(c.sec, '/api/comite/demandas', { tipo: 'rc', solicitante: 'Boreal Corretora de Seguros Ltda', assunto: 'Análise de proposta de RC Profissional', recebida_em: ha(3), prazo: em(4) });
await chamar(c.sec, `/api/comite/demandas/${consulta.id}/atos`, { tipo: 'atribuicao', responsavel_id: ids.s2, prazo: em(4) });
console.log('dados prontos');

// ---------- Documentos que o portal gera (primeira página de cada um) ----------
fs.mkdirSync(`${aqui}telas`, { recursive: true });
fs.mkdirSync(`${aqui}img`, { recursive: true });
const documento = async (nome, caminho) => {
  const pdf = await chamar(c.sec, caminho);
  fs.writeFileSync(`${aqui}telas/${nome}.pdf`, pdf);
  execFileSync('pdftoppm', ['-r', '110', '-png', '-f', '1', '-singlefile', `${aqui}telas/${nome}.pdf`, `${aqui}img/doc-${nome}`]);
  console.log('documento', nome);
};
await documento('notificacao', `/api/comite/processos/${p2.id}/notificacao.pdf`);
await documento('termo', `/api/comite/processos/${p2.id}/pecas/${termo.id}/pdf`);
const d1 = await chamar(c.sec, `/api/comite/processos/${p1.id}`);
await documento('parecer', `/api/comite/processos/${p1.id}/pecas/${d1.modelos.pecas[0].id}/pdf`);
await documento('ata', `/api/comite/atas/${ataPronta}/pdf`);
await documento('relatorio', `/api/comite/demandas/${encerrada.id}/relatorio.pdf`);

// ---------- Chrome ----------
const perfil = fs.mkdtempSync(`${aqui}chrome-`);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=9334', `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
try {
  let alvo;
  for (let i = 0; i < 60 && !alvo; i++) { alvo = await fetch('http://127.0.0.1:9334/json/list').then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => null); await esperar(250); }
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let seq = 0; const pendentes = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { pendentes.get(d.id)(d); pendentes.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((r, f) => { const id = ++seq; pendentes.set(id, (d) => (d.error ? f(new Error(`${method}: ${d.error.message}`)) : r(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description} em ${expression}`); return r.result.value; };
  await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('Page.enable');
  await cdp('Network.setCookie', { name: 'sessao', value: c.pres.split('=')[1], url: base });
  const tela = (modo) => cdp('Emulation.setDeviceMetricsOverride', modo === 'celular' ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  const limpar = () => js(`document.querySelector('#versao')?.remove(); document.querySelector('#avisos-aparelho')?.remove(); document.fonts.ready.then(() => true)`);
  const abrir = async (rota, ms = 2600) => { await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: `${base}/admin#/${rota}` }); await esperar(ms); await limpar(); };
  const foto = async (nome) => {
    await limpar(); await esperar(250);
    const s = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${aqui}telas/${nome}.png`, Buffer.from(s.data, 'base64'));
    console.log('foto', nome);
  };
  // Leva um trecho da tela para o alto, com uma folga.
  const rolar = (seletor, folga = 20, texto) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(seletor)})].find((x) => !${JSON.stringify(texto || '')} || x.textContent.includes(${JSON.stringify(texto || '')})); if (!e) throw new Error('sem ' + ${JSON.stringify(seletor)}); scrollTo(0, e.getBoundingClientRect().top + scrollY - ${folga}); })()`);

  await tela('computador');
  await abrir('comite'); await foto('painel');
  await abrir(`processo/${p2.id}`); await foto('processo');
  await js(`document.querySelector('[data-aba=andamentos]').click()`); await rolar('.abas', 24); await esperar(400); await foto('andamentos');
  await js(`document.querySelector('[data-aba=acesso]').click()`); await esperar(500); await rolar('.abas', 24); await foto('acesso');
  await js(`document.querySelector('[data-aba=documentos]').click()`); await esperar(500); await rolar('.abas', 24); await foto('pecas');
  await js(`document.querySelector('[data-abrir]').click()`); await esperar(4500); await foto('visor');
  await abrir(`reuniao/${proxima.id}`); await foto('reuniao');
  await abrir(`demanda/${aberta.id}`); await foto('demanda');
  await abrir('agenda'); await foto('agenda');
  await abrir('atas'); await foto('atas');

  await tela('celular');
  await abrir('comite'); await foto('m-painel');
  await abrir(`processo/${p2.id}`); await foto('m-processo');
  await abrir(`demanda/${aberta.id}`); await rolar('h2', 18, 'Votação'); await esperar(500); await foto('m-voto');
  await abrir(`ata/${ataAssinar}`); await foto('m-ata');
  await abrir(`reuniao/${proxima.id}`); await foto('m-reuniao');
  ws.close();
} finally {
  chrome.kill(); servidor.close();
  await esperar(800);
  fs.rmSync(perfil, { recursive: true, force: true });
  process.exit(0);
}
