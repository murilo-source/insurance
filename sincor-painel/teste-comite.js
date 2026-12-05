// Comitê de Ética de ponta a ponta: acesso, rito do Regimento e assinatura de ata.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { PDFDocument } from 'pdf-lib';

process.env.DADOS = 'memoria';
process.env.EMAIL_AUTOMATICO = '0';
process.env.WHATS_AUTOMATICO = '0';
process.env.ADMIN_EMAIL = 'admin@teste.local';
process.env.ADMIN_SENHA = 'senha-de-teste';
process.env.TRUST_PROXY = '1'; // os testes simulam aparelhos diferentes pelo X-Forwarded-For
const { subir } = await import('./server.js');
const { q } = await import('./db.js');
const { diaEm, somarDia } = await import('./datas.js');
const { exportar } = await import('./backup.js');
const regras = await import('./comite-regras.js');
const cnpj = await import('./cnpj.js');
const susep = await import('./susep.js');
const cepMod = await import('./cep.js');
const emailPortal = await import('./email.js');
const cadEmail = await import('./cadastro-email.js');
const comum = await import('./public/formatos.js');
const servidor = await subir(0);
const base = `http://localhost:${servidor.address().port}`;
test.after(() => servidor.close());

const hoje = diaEm(new Date());
const ha = (n) => somarDia(hoje, -n);

// Cada chamada vem de um endereço diferente, para o limite de tentativas não interferir no roteiro.
let aparelho = 0;
async function chamar(cookie, caminho, body, method, bruto) {
  const r = await fetch(base + caminho, {
    method: method || (body || bruto ? 'POST' : 'GET'),
    headers: { 'Content-Type': bruto ? 'application/octet-stream' : 'application/json', ...(cookie ? { Cookie: cookie } : {}), 'X-Forwarded-For': `10.0.${(aparelho / 250) | 0}.${++aparelho % 250}` },
    body: bruto ?? (body ? JSON.stringify(body) : undefined),
  });
  const tipo = r.headers.get('content-type') || '';
  const set = r.headers.get('set-cookie') || '';
  return { status: r.status, json: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), tipo, cookie: set.split(';')[0] };
}
async function entrar(email, senha) {
  const r = await chamar(null, '/api/login', { email, senha });
  assert.equal(r.status, 200, `login ${email}`);
  return r.cookie;
}
const ok = async (promessa) => { const r = await promessa; assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json; };

// O portal já nasce com a composição do sindicato; o teste dá acesso a estes.
const PESSOAS = {
  pres: 'Raimundo Dionísio Ribeiro', vice: 'Cláudio Miguel de Pádua', sec: 'Isaias Fernandes de Paula', cons1: 'Carlos Alberto Machado Ferreira',
  cons2: 'Júlio César Coelho Guilherme', cons3: 'Juvair Gonçalves Ferreira', sup: 'Alexandre Miranda Teles',
};
const c = {}; // cookie de cada um
const id = {}; // id de membro

test('regras puras: apuração, faltas, rodízio e prazos', () => {
  assert.equal(regras.apurar({ procedente: 3, improcedente: 1 }), 'procedente');
  assert.equal(regras.apurar({ procedente: 2, improcedente: 2 }), null);
  assert.equal(regras.apurar({ procedente: 2, improcedente: 2, qualidade: 'improcedente' }), 'improcedente');
  const f = regras.faltasSeguidas(['ausente', 'ausente', 'justificado', 'ausente', 'ausente', 'ausente'].map((situacao) => ({ membro_id: 1, situacao })));
  assert.equal(f.get(1), 3);
  assert.equal(regras.vencimento('2026-12-20', 15), '2027-01-04');
  assert.equal(regras.faseDepois('parecer', 'notificacao'), 'parecer', 'a fase não volta para trás');
  assert.equal(regras.proximoDoRodizio([{ id: 1, nome: 'A' }, { id: 2, nome: 'B' }], new Map([[1, 9]])).id, 2);
});

test('o Comitê nasce com a composição, sem acesso para ninguém', async () => {
  c.admin = await entrar('admin@teste.local', 'senha-de-teste');
  assert.equal((await ok(chamar(c.admin, '/api/eu'))).montar_comite, true);
  const inicio = await ok(chamar(c.admin, '/api/comite/membros'));
  assert.equal(inicio.montando, true);
  assert.equal(inicio.membros.length, 12);
  assert.ok(inicio.membros.every((m) => m.ativo && !m.acesso));
  assert.deepEqual(inicio.membros.filter((m) => m.apoio).map((m) => m.nome), ['Micheline Pires Costa Cardoso', 'Murilo de Paula Gomide'], 'apoio pedido pelo sindicato');
  assert.deepEqual(inicio.membros.reduce((s, x) => ({ ...s, [x.funcao]: (s[x.funcao] || 0) + 1 }), {}), { presidente: 1, vice: 1, secretario: 1, conselheiro: 3, suplente: 6 });
  for (const [k, nome] of Object.entries(PESSOAS)) id[k] = inicio.membros.find((m) => m.nome === nome).id;
  id.semAcesso = inicio.membros.find((m) => m.nome === 'Murilo de Paula Gomide').id;
  // Os dados do rito não aparecem para o administrador, mesmo montando.
  assert.equal((await chamar(c.admin, '/api/comite/processos')).status, 403);
});

test('o administrador libera o presidente e deixa de cuidar do Comitê', async () => {
  const curta = await chamar(c.admin, `/api/comite/membros/${id.pres}/acesso`, { email: 'pres@teste.local', senha: '123' });
  assert.equal(curta.status, 422);
  await ok(chamar(c.admin, `/api/comite/membros/${id.pres}/acesso`, { email: 'pres@teste.local', senha: 'provisoria-1' }));
  assert.equal((await chamar(c.admin, '/api/comite/membros')).status, 403);
  assert.equal((await chamar(c.admin, `/api/comite/membros/${id.vice}/acesso`, { email: 'vice@teste.local', senha: 'provisoria-1' })).status, 403);
  assert.equal((await chamar(c.admin, '/api/comite/painel')).status, 403);
});

test('senha provisória só serve para criar a própria', async () => {
  const primeiro = await entrar('pres@teste.local', 'provisoria-1');
  assert.equal((await ok(chamar(primeiro, '/api/eu'))).trocar_senha, true);
  assert.equal((await chamar(primeiro, '/api/comite/processos')).status, 403);
  assert.equal((await chamar(primeiro, '/api/minha-senha', { atual: 'errada-123', nova: 'senha-nova-pres' })).status, 422);
  assert.equal((await chamar(primeiro, '/api/minha-senha', { atual: 'provisoria-1', nova: 'provisoria-1' })).status, 422);
  await ok(chamar(primeiro, '/api/minha-senha', { atual: 'provisoria-1', nova: 'senha-do-pres' }));
  c.pres = primeiro;
  await ok(chamar(c.pres, '/api/comite/processos'));
});

test('presidente libera os demais; vagas, nomes e e-mails não repetem', async () => {
  for (const k of Object.keys(PESSOAS).filter((x) => x !== 'pres')) {
    await ok(chamar(c.pres, `/api/comite/membros/${id[k]}/acesso`, { email: `${k}@teste.local`, senha: 'provisoria-1' }));
    c[k] = await entrar(`${k}@teste.local`, 'provisoria-1');
    await ok(chamar(c[k], '/api/minha-senha', { atual: 'provisoria-1', nova: `senha-do-${k}` }));
  }
  assert.equal((await chamar(c.pres, `/api/comite/membros/${id.vice}/acesso`, { email: 'outro@teste.local', senha: 'provisoria-1' })).status, 409, 'já tem acesso');
  assert.equal((await chamar(c.pres, `/api/comite/membros/${id.semAcesso}/acesso`, { email: 'vice@teste.local', senha: 'provisoria-1' })).status, 409, 'e-mail de outro membro');
  assert.equal((await chamar(c.pres, '/api/comite/membros', { nome: 'Outro', funcao: 'conselheiro' })).status, 409, 'vagas ocupadas');
  assert.equal((await chamar(c.pres, '/api/comite/membros', { nome: 'juvair goncalves ferreira', funcao: 'juridico' })).status, 409, 'mesmo nome sem acento');
  await ok(chamar(c.pres, '/api/comite/membros', { nome: 'Assessor Fictício', funcao: 'juridico' }));
  const { membros } = await ok(chamar(c.pres, '/api/comite/membros'));
  assert.equal(membros.filter((m) => m.acesso).length, 7);
  assert.equal(membros.length, 13);
});

test('quem é só do Comitê não entra nos eventos', async () => {
  for (const caminho of ['/api/eventos', '/api/visitas', '/api/parceiros', '/api/associados', '/api/equipe']) {
    assert.equal((await chamar(c.sec, caminho)).status, 403, caminho);
  }
});

let ped;
const dados = {
  origem: 'denuncia', recebido_em: `${ha(40)}T10:00`, recebido_por: 'Recepção do Sincor', forma: 'Envelope lacrado',
  reclamante_nome: 'Reclamante Fictício', reclamado_nome: 'Reclamado Fictício', assunto: 'Conduta com cliente', relato: 'Relato escrito do caso.',
};
const ato = (quem, corpo) => chamar(c[quem], `/api/comite/processos/${ped}/atos`, corpo);

test('recebimento exige reclamação por escrito e numera por ano', async () => {
  assert.equal((await chamar(c.cons1, '/api/comite/processos', dados)).status, 403);
  assert.equal((await chamar(c.sec, '/api/comite/processos', { ...dados, relato: '' })).status, 422);
  const p = await ok(chamar(c.sec, '/api/comite/processos', dados));
  ped = p.id;
  assert.equal(p.numero, `PED-001/${ha(40).slice(0, 4)}`);
  const d = await ok(chamar(c.sec, `/api/comite/processos/${ped}`));
  assert.deepEqual(d.permitidos.map((x) => x.tipo).sort(), ['anotacao', 'autuacao']);
});

test('suplente só vê quando incluído; impedido não vê de jeito nenhum', async () => {
  assert.equal((await chamar(c.sup, `/api/comite/processos/${ped}`)).status, 404);
  assert.equal((await ok(chamar(c.sup, '/api/comite/processos'))).processos.length, 0);
  await ok(chamar(c.pres, `/api/comite/processos/${ped}/convocados`, { membro_id: id.sup }));
  await ok(chamar(c.sup, `/api/comite/processos/${ped}`));
  await ok(chamar(c.pres, `/api/comite/processos/${ped}/impedimentos`, { membro_id: id.cons2, motivo: 'Parte interessada no caso' }));
  assert.equal((await chamar(c.cons2, `/api/comite/processos/${ped}`)).status, 404);
  assert.equal((await ok(chamar(c.cons2, '/api/comite/processos'))).processos.length, 0);
  assert.equal((await ok(chamar(c.cons2, '/api/comite/painel'))).numeros.em_andamento, 0);
  assert.equal((await chamar(c.cons2, `/api/comite/registro?alvo=${encodeURIComponent('PED-001/' + ha(40).slice(0, 4))}`)).status, 403);
});

test('distribuição, prazo de 15 dias, prorrogação e defesa', async () => {
  await ok(ato('sec', { tipo: 'autuacao', data: ha(39) }));
  assert.equal((await ato('pres', { tipo: 'distribuicao', data: ha(38), membro_id: id.cons2 })).status, 422, 'impedido não relata');
  assert.equal((await ato('pres', { tipo: 'distribuicao', data: ha(38), membro_id: id.sup })).status, 422, 'suplente não relata');
  assert.equal((await ato('sec', { tipo: 'distribuicao', data: ha(38), membro_id: id.cons1 })).status, 403, 'só a presidência distribui');
  await ok(ato('pres', { tipo: 'distribuicao', data: ha(38), membro_id: id.cons1 }));
  let d = await ok(chamar(c.pres, `/api/comite/processos/${ped}`));
  assert.equal(d.prazos.find((p) => p.tipo === 'parecer_relator').vence, somarDia(ha(38), 15));
  await ok(ato('pres', { tipo: 'prorrogacao', data: ha(30), dias: 10, texto: 'Aguardando documentos da seguradora' }));
  d = await ok(chamar(c.pres, `/api/comite/processos/${ped}`));
  assert.equal(d.prazos.find((p) => p.tipo === 'parecer_relator').vence, somarDia(ha(38), 25));

  assert.equal((await ato('sec', { tipo: 'defesa', data: ha(1), forma: 'revelia' })).status, 403, 'sem notificação não há defesa');
  await ok(ato('sec', { tipo: 'notificacao', data: ha(37), meio: 'Correio com aviso de recebimento' }));
  assert.equal((await ato('sec', { tipo: 'defesa', data: ha(1), forma: 'revelia' })).status, 409, 'sem o AR o prazo não começou');
  await ok(ato('sec', { tipo: 'recebimento', data: ha(35) }));
  assert.equal((await ato('sec', { tipo: 'defesa', data: ha(25), forma: 'revelia' })).status, 409, 'prazo ainda correndo');
  await ok(ato('sec', { tipo: 'defesa', data: ha(15), forma: 'revelia' }));
});

let reuniao;
test('reunião: menos de três efetivos fica sem quórum', async () => {
  const nova = await ok(chamar(c.sec, '/api/comite/reunioes', { tipo: 'ordinaria', quando: `${ha(10)}T09:00`, local: 'Sede do SINCOR-GO', pauta: `Leitura do parecer do PED-001/${ha(40).slice(0, 4)}\nAssuntos gerais`, extras: [id.sup] }));
  reuniao = nova.id;
  const poucos = await ok(chamar(c.sec, `/api/comite/reunioes/${reuniao}/chamada`, { presencas: [{ membro_id: id.pres, situacao: 'presente' }, { membro_id: id.sec, situacao: 'presente' }, { membro_id: id.vice, situacao: 'ausente' }] }));
  assert.equal(poucos.situacao, 'sem_quorum');
  assert.equal((await chamar(c.sec, '/api/comite/atas', { reuniao_id: reuniao })).status, 409);
  // A pauta chega "reservada" a quem está impedido no processo citado.
  const vista = await ok(chamar(c.cons2, `/api/comite/reunioes/${reuniao}`));
  assert.deepEqual(vista.pauta, ['Assunto reservado', 'Assuntos gerais']);
  assert.equal(vista.pauta_texto, null);
  const ics = await chamar(c.sec, `/api/comite/reunioes/${reuniao}/agenda.ics`);
  assert.match(ics.json.toString(), /BEGIN:VEVENT/);
  assert.doesNotMatch(ics.json.toString(), /PED-/);
});

const presencas = () => [
  { membro_id: id.pres, situacao: 'presente' }, { membro_id: id.sec, situacao: 'presente' }, { membro_id: id.vice, situacao: 'presente' },
  { membro_id: id.cons1, situacao: 'presente' }, { membro_id: id.cons2, situacao: 'ausente' }, { membro_id: id.sup, situacao: 'presente', substituindo: true },
  { membro_id: id.semAcesso, situacao: 'presente' }, // suplente presente que ainda não entra no portal
];

test('deliberação exige parecer, quórum, voto de qualidade e penalidade válida', async () => {
  const r = await ok(chamar(c.sec, `/api/comite/reunioes/${reuniao}/chamada`, { presencas: presencas() }));
  assert.deepEqual([r.situacao, r.efetivos], ['realizada', 5]);
  const voto = { tipo: 'deliberacao', data: ha(10), reuniao_id: reuniao, procedente: 2, improcedente: 2, texto: 'Fundamentação da decisão' };
  assert.equal((await ato('pres', voto)).status, 403, 'sem parecer do relator');
  assert.equal((await ato('vice', { tipo: 'parecer_relator', data: ha(12), texto: 'Não sou o relator' })).status, 200, 'a presidência registra em nome do relator');
  assert.equal((await ato('pres', voto)).status, 422, 'empate sem voto de qualidade');
  assert.equal((await ato('pres', { ...voto, qualidade: 'procedente' })).status, 422, 'procedente sem penalidade');
  assert.equal((await ato('pres', { ...voto, qualidade: 'procedente', penalidades: ['multa'], multa: 13 })).status, 422);
  assert.equal((await ato('pres', { ...voto, procedente: 9, qualidade: 'procedente', penalidades: ['advertencia'] })).status, 422, 'mais votos que presentes');
  await ok(ato('pres', { ...voto, qualidade: 'procedente', penalidades: ['exclusao', 'susep'] }));
  const d = await ok(chamar(c.pres, `/api/comite/processos/${ped}`));
  assert.equal(d.fase, 'deliberado');
  assert.equal(d.resultado, 'procedente');
});

test('remessa, ciência, recurso à Assembleia na exclusão e encerramento', async () => {
  await ok(ato('sec', { tipo: 'remessa', data: ha(9) }));
  await ok(ato('sec', { tipo: 'decisao', data: ha(8), ciencia_em: ha(7), texto: 'Diretoria acompanhou o Comitê' }));
  let d = await ok(chamar(c.sec, `/api/comite/processos/${ped}`));
  assert.equal(d.prazos.find((p) => p.tipo === 'recurso').vence, somarDia(ha(7), 30));
  await ok(ato('sec', { tipo: 'recurso', data: ha(2) }));
  d = await ok(chamar(c.sec, `/api/comite/processos/${ped}`));
  assert.equal(d.atos.at(-1).dados.orgao, 'Assembleia Geral');
  assert.equal((await chamar(c.pres, `/api/comite/processos/${ped}`, { numero: d.numero }, 'DELETE')).status, 409, 'processo com atos não se apaga');
  await ok(ato('sec', { tipo: 'encerramento', data: hoje, texto: 'Concluído' }));
  d = await ok(chamar(c.sec, `/api/comite/processos/${ped}`));
  assert.deepEqual(d.permitidos.map((x) => x.tipo), ['anotacao']);
  assert.ok(d.prazos.every((p) => p.situacao === 'cumprido'));
});

test('documentos: numeração das peças e acesso', async () => {
  await ok(chamar(c.sec, `/api/comite/documentos?processo=${ped}&nome=reclamacao.pdf`, null, 'POST', Buffer.from('%PDF-1.4 teste')));
  await ok(chamar(c.sec, `/api/comite/documentos?processo=${ped}&nome=ar.jpg`, null, 'POST', Buffer.from('foto')));
  assert.equal((await chamar(c.sec, `/api/comite/documentos?processo=${ped}&nome=virus.exe`, null, 'POST', Buffer.from('x'))).status, 422);
  const d = await ok(chamar(c.sec, `/api/comite/processos/${ped}`));
  assert.deepEqual(d.documentos.map((x) => x.peca), [1, 2]);
  const baixado = await chamar(c.vice, `/api/comite/documentos/${d.documentos[0].id}`);
  assert.equal(baixado.status, 200);
  assert.equal(baixado.json.toString(), '%PDF-1.4 teste');
  assert.equal((await chamar(c.cons2, `/api/comite/documentos/${d.documentos[0].id}`)).status, 404);
  assert.equal((await chamar(c.admin, `/api/comite/documentos/${d.documentos[0].id}`)).status, 403);
});

test('documentos só na sede: computador autorizado, só no leitor, sem baixar', async () => {
  const d = await ok(chamar(c.sec, `/api/comite/processos/${ped}`));
  const doc = d.documentos[0].id;
  const ver = (cookie, extra = {}) => fetch(`${base}/api/comite/documentos/${doc}?ver=1`, { headers: { Cookie: cookie, 'Sec-Fetch-Dest': 'empty', ...extra } }).then((r) => r.status);
  assert.equal((await ok(chamar(c.vice, '/api/comite/sede'))).ativo, false);
  // Sem computador autorizado o modo não liga, e só quem cuida do Comitê autoriza.
  assert.equal((await chamar(c.sec, '/api/comite/sede', { ativo: true })).status, 409);
  assert.equal((await chamar(c.cons1, '/api/comite/sede/autorizar', { nome: 'Notebook de casa' })).status, 403);
  const autorizado = await chamar(c.sec, '/api/comite/sede/autorizar', { nome: 'Sala do Comitê' });
  assert.equal(autorizado.status, 200);
  assert.match(autorizado.cookie, /^comite_aparelho=/);
  const sede = `${c.vice}; ${autorizado.cookie}`;
  assert.equal((await chamar(sede, '/api/comite/sede/autorizar', { nome: 'De novo' })).status, 409);
  await ok(chamar(c.sec, '/api/comite/sede', { ativo: true }));
  // Fora da sede, nada abre; na sede, abre no leitor, mas não baixa nem abre direto numa aba.
  assert.equal(await ver(c.vice), 403);
  assert.equal(await ver(sede), 200);
  assert.equal((await chamar(sede, `/api/comite/documentos/${doc}`)).status, 403, 'baixar');
  assert.equal(await ver(sede, { 'Sec-Fetch-Dest': 'document' }), 403, 'aba nova');
  assert.equal((await chamar(sede, `/api/comite/processos/${ped}/notificacao.pdf?baixar=1`)).status, 403);
  const estado = await ok(chamar(sede, '/api/comite/sede'));
  assert.equal(estado.ativo, true);
  assert.equal(estado.este.nome, 'Sala do Comitê');
  // O registro diz em qual computador o documento foi aberto.
  const [r] = await q(`select acao from comite_registro where acao like 'abriu a peça%' order by id desc limit 1`);
  assert.match(r.acao, /no computador "Sala do Comitê"/);
  // Retirada a autorização, o computador para de abrir.
  await ok(chamar(c.sec, `/api/comite/sede/aparelhos/${estado.aparelhos[0].id}/revogar`, null, 'POST'));
  assert.equal(await ver(sede), 403);
  // Desligado, tudo volta ao normal.
  await ok(chamar(c.sec, '/api/comite/sede', { ativo: false }));
  assert.equal(await ver(c.vice), 200);
  assert.equal((await chamar(c.vice, `/api/comite/documentos/${doc}`)).status, 200);
});

test('leitor: abre no portal, entrega o áudio em pedaços, registra e respeita o acesso', async () => {
  const gravacao = Buffer.from('0123456789abcdef');
  await ok(chamar(c.sec, `/api/comite/documentos?processo=${ped}&nome=audiencia.opus`, null, 'POST', gravacao));
  await ok(chamar(c.sec, `/api/comite/documentos?processo=${ped}&nome=oficio.eml`, null, 'POST', Buffer.from('assunto')));
  const d = await ok(chamar(c.sec, `/api/comite/processos/${ped}`));
  const [som, email] = ['audiencia.opus', 'oficio.eml'].map((nome) => d.documentos.find((x) => x.nome === nome));
  const pedir = (doc, faixa, quem = c.vice) => fetch(`${base}/api/comite/documentos/${doc.id}?ver=1`, { headers: { Cookie: quem, ...(faixa ? { Range: faixa } : {}) } });
  const registros = async () => (await ok(chamar(c.sec, `/api/comite/registro?alvo=${encodeURIComponent(d.numero)}`))).map((r) => r.acao);
  const antes = (await registros()).length;

  const inteiro = await pedir(som);
  assert.equal(inteiro.status, 200);
  assert.match(inteiro.headers.get('content-disposition'), /^inline/);
  assert.equal(inteiro.headers.get('content-type'), 'audio/ogg');
  assert.equal(inteiro.headers.get('accept-ranges'), 'bytes');
  assert.equal(await inteiro.text(), gravacao.toString());

  for (const [faixa, trecho, intervalo] of [['bytes=0-1', '01', '0-1'], ['bytes=10-', 'abcdef', '10-15'], ['bytes=-3', 'def', '13-15']]) {
    const r = await pedir(som, faixa);
    assert.equal(r.status, 206, faixa);
    assert.equal(r.headers.get('content-range'), `bytes ${intervalo}/16`);
    assert.equal(await r.text(), trecho);
  }
  assert.equal((await pedir(som, 'bytes=99-')).status, 416);
  const novos = (await registros()).slice(0, (await registros()).length - antes);
  assert.deepEqual(novos, [`abriu a peça ${som.peca}`], 'os pedaços não enchem o registro');

  // O que o leitor não abre sai sempre como arquivo para baixar.
  assert.match((await pedir(email)).headers.get('content-disposition'), /^attachment/);
  assert.equal((await registros())[0], `baixou a peça ${email.peca}`);
  assert.equal((await pedir(som, null, c.cons2)).status, 404);
  assert.equal((await pedir(som, null, c.admin)).status, 403);

  for (const arquivo of ['pdfjs/pdf.min.mjs', 'pdfjs/pdf.worker.min.mjs', 'pdfjs/wasm/jbig2.wasm', 'jszip/jszip.min.js', 'docx/docx-preview.min.js', 'xlsx/xlsx.full.min.js']) {
    assert.equal((await fetch(`${base}/vendor/leitor/${arquivo}`)).status, 200, arquivo);
  }
});

test('ata: minuta, campos em branco, assinatura com senha, reabertura e integridade', async () => {
  const nova = await ok(chamar(c.sec, '/api/comite/atas', { reuniao_id: reuniao }));
  const url = `/api/comite/atas/${nova.id}`;
  let a = await ok(chamar(c.sec, url));
  assert.match(a.texto, /Reunião Ordinária/);
  assert.equal(a.signatarios.length, 6, 'presentes assinam');
  assert.equal((await chamar(c.cons2, url)).status, 404, 'impedido em assunto da pauta não lê a ata');
  assert.equal((await chamar(c.sec, `${url}/enviar`, {})).status, 422, 'campos em branco');
  const texto = a.texto.replace(/Leitura da ata anterior: /, 'Leitura da ata anterior: aprovada.').replace(/Deliberação: /g, 'Deliberação: aprovado por unanimidade.');
  await ok(chamar(c.sec, url, { texto }));
  const semAcesso = await chamar(c.sec, `${url}/enviar`, {});
  assert.equal(semAcesso.status, 422);
  assert.match(semAcesso.json.erro, /sem acesso para assinar: Murilo/);
  await ok(chamar(c.sec, url, { texto, signatarios: ['pres', 'sec', 'vice', 'cons1', 'sup'].map((k) => id[k]) }));
  await ok(chamar(c.sec, `${url}/enviar`, {}));
  assert.equal((await chamar(c.sec, url, { texto: `${texto} alterado` })).status, 409);
  assert.equal((await ok(chamar(c.pres, '/api/comite/painel'))).numeros.assinar, 1);
  assert.equal((await chamar(c.pres, `${url}/assinar`, { senha: 'errada-000', li: true })).status, 422);
  assert.equal((await chamar(c.pres, `${url}/assinar`, { senha: 'senha-do-pres' })).status, 422, 'precisa marcar que leu');
  await ok(chamar(c.pres, `${url}/assinar`, { senha: 'senha-do-pres', li: true }));
  assert.equal((await chamar(c.pres, `${url}/assinar`, { senha: 'senha-do-pres', li: true })).status, 409);
  // Reabrir anula o que já foi assinado.
  await ok(chamar(c.sec, `${url}/reabrir`, { motivo: 'Corrigir um nome' }));
  a = await ok(chamar(c.sec, url));
  assert.ok(a.signatarios.every((s) => !s.assinado_em));
  await ok(chamar(c.sec, `${url}/enviar`, {}));
  for (const k of ['pres', 'sec', 'vice', 'cons1', 'sup']) await ok(chamar(c[k], `${url}/assinar`, { senha: `senha-do-${k}`, li: true }));
  a = await ok(chamar(c.sec, url));
  assert.deepEqual([a.situacao, a.integra], ['assinada', true]);
  assert.equal((await chamar(c.sec, `${url}/reabrir`, { motivo: 'Tentar mudar' })).status, 409);
  const pdf = await chamar(c.sup, `${url}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.json.subarray(0, 4).toString(), '%PDF');
  // Alguém mexendo direto no banco é percebido.
  await q('update comite_atas set texto = texto || $2 where id = $1', [nova.id, ' (alterado)']);
  assert.equal((await ok(chamar(c.sec, url))).integra, false);
});

test('demandas: responsável, parecer da presidência e acesso do suplente', async () => {
  const d = await ok(chamar(c.sec, '/api/comite/demandas', { tipo: 'rc', solicitante: 'Corretora Fictícia', assunto: 'Análise de proposta de RC', recebida_em: ha(5), prazo: ha(1) }));
  assert.equal((await chamar(c.sup, `/api/comite/demandas/${d.id}`)).status, 404);
  await ok(chamar(c.sec, `/api/comite/demandas/${d.id}/atos`, { tipo: 'atribuicao', responsavel_id: id.sup, prazo: somarDia(hoje, 5) }));
  await ok(chamar(c.sup, `/api/comite/demandas/${d.id}`));
  assert.equal((await chamar(c.sec, `/api/comite/demandas/${d.id}/atos`, { tipo: 'parecer', parecer: 'favoravel', texto: 'Tudo certo com a proposta' })).status, 403);
  await ok(chamar(c.pres, `/api/comite/demandas/${d.id}/atos`, { tipo: 'parecer', parecer: 'favoravel', texto: 'Tudo certo com a proposta' }));
  const fim = await ok(chamar(c.pres, `/api/comite/demandas/${d.id}`));
  assert.deepEqual([fim.situacao, fim.parecer_nome], ['concluida', 'Favorável']);
});

test('conta que já existia precisa de senha nova para entrar no Comitê', async () => {
  await ok(chamar(c.admin, '/api/equipe', { nome: 'Paula da Portaria', email: 'portaria@teste.local', senha: 'senha-que-o-admin-sabe', papel: 'portaria' }));
  const cookie = await entrar('portaria@teste.local', 'senha-que-o-admin-sabe');
  await ok(chamar(c.pres, '/api/comite/membros', { nome: 'Paula da Portaria', email: 'portaria@teste.local', funcao: 'juridico' }));
  assert.equal((await chamar(cookie, '/api/comite/painel')).status, 403);
  assert.equal((await chamar(cookie, '/api/eventos')).status, 403);
  await ok(chamar(cookie, '/api/minha-senha', { atual: 'senha-que-o-admin-sabe', nova: 'senha-so-da-paula' }));
  await ok(chamar(cookie, '/api/comite/painel'));
  await ok(chamar(cookie, '/api/eventos'));
});

test('suplente em substituição só vota o processo a que teve acesso', async () => {
  const outro = await ok(chamar(c.sec, '/api/comite/processos', { ...dados, recebido_em: `${ha(20)}T10:00`, assunto: 'Segundo caso fictício' }));
  const passo = (quem, corpo) => chamar(c[quem], `/api/comite/processos/${outro.id}/atos`, corpo);
  await ok(passo('sec', { tipo: 'autuacao', data: ha(19) }));
  await ok(passo('pres', { tipo: 'distribuicao', data: ha(18), membro_id: id.cons1 }));
  await ok(passo('sec', { tipo: 'parecer_relator', data: ha(6), texto: 'Parecer fictício do relator' }));
  const r = await ok(chamar(c.sec, '/api/comite/reunioes', { tipo: 'extraordinaria', quando: `${ha(3)}T09:00`, local: 'Sede do SINCOR-GO', extras: [id.sup] }));
  const chamada = await ok(chamar(c.sec, `/api/comite/reunioes/${r.id}/chamada`, { presencas: [
    { membro_id: id.pres, situacao: 'presente' }, { membro_id: id.sec, situacao: 'presente' },
    { membro_id: id.vice, situacao: 'ausente' }, { membro_id: id.sup, situacao: 'presente', substituindo: true },
  ] }));
  assert.equal(chamada.situacao, 'realizada', 'o quórum da reunião continua contando o substituto');
  const voto = { tipo: 'deliberacao', data: ha(3), reuniao_id: r.id, procedente: 0, improcedente: 3, texto: 'Fundamentação da decisão' };
  const semAcesso = await passo('pres', voto);
  assert.equal(semAcesso.status, 409);
  assert.match(semAcesso.json.erro, /ainda não tem acesso/);
  const aMais = await passo('pres', { ...voto, improcedente: 2 });
  assert.equal(aMais.status, 409, 'sem o substituto não há três em condições de votar');
  await ok(chamar(c.pres, `/api/comite/processos/${outro.id}/convocados`, { membro_id: id.sup }));
  await ok(passo('pres', voto));
  const d = await ok(chamar(c.sup, `/api/comite/processos/${outro.id}`));
  assert.equal(d.atos.at(-1).dados.votantes, 3);
});

test('apoio vê e lança tudo, sem votar; só dirigente dá ou retira', async () => {
  await ok(chamar(c.pres, `/api/comite/membros/${id.semAcesso}/acesso`, { email: 'apoio@teste.local', senha: 'provisoria-1' }));
  c.apoio = await entrar('apoio@teste.local', 'provisoria-1');
  await ok(chamar(c.apoio, '/api/minha-senha', { atual: 'provisoria-1', nova: 'senha-do-apoio' }));
  assert.equal((await ok(chamar(c.apoio, '/api/eu'))).comite.apoio, true);
  assert.equal((await ok(chamar(c.apoio, '/api/comite/processos'))).processos.length, 2, 'vê os dois processos');
  assert.equal((await ok(chamar(c.apoio, '/api/comite/painel'))).pode.lancar, true);
  const dem = await ok(chamar(c.apoio, '/api/comite/demandas', { tipo: 'filiacao', solicitante: 'Interessado Fictício', assunto: 'Pedido de filiação', recebida_em: ha(1) }));
  await ok(chamar(c.apoio, `/api/comite/documentos?demanda=${dem.id}&nome=ficha.pdf`, null, 'POST', Buffer.from('%PDF ficha')));
  const proc = await ok(chamar(c.apoio, '/api/comite/processos', { ...dados, recebido_em: `${ha(1)}T08:00`, assunto: 'Caso lançado pelo apoio' }));
  await ok(chamar(c.apoio, `/api/comite/processos/${proc.id}/atos`, { tipo: 'autuacao', data: hoje }));
  // Impedimento continua valendo para quem apoia.
  await ok(chamar(c.pres, `/api/comite/processos/${proc.id}/impedimentos`, { membro_id: id.semAcesso, motivo: 'Interesse no caso' }));
  assert.equal((await chamar(c.apoio, `/api/comite/processos/${proc.id}`)).status, 404);
  // Não é efetivo: não relata nem conta no quórum.
  assert.equal((await chamar(c.pres, `/api/comite/processos/${ped}/atos`, { tipo: 'anotacao', data: hoje, texto: 'Anotação do presidente' })).status, 200);
  const r = await ok(chamar(c.apoio, '/api/comite/reunioes', { tipo: 'ordinaria', quando: `${ha(1)}T09:00`, local: 'Sede do SINCOR-GO' }));
  const chamada = await ok(chamar(c.apoio, `/api/comite/reunioes/${r.id}/chamada`, { presencas: [{ membro_id: id.pres, situacao: 'presente' }, { membro_id: id.sec, situacao: 'presente' }, { membro_id: id.semAcesso, situacao: 'presente' }] }));
  assert.deepEqual([chamada.situacao, chamada.efetivos], ['sem_quorum', 2]);
  // Dar apoio é do dirigente; quem só apoia não passa adiante.
  assert.equal((await chamar(c.apoio, `/api/comite/membros/${id.sup}/apoio`, { apoio: true })).status, 403);
  assert.equal((await chamar(c.cons1, `/api/comite/membros/${id.sup}/apoio`, { apoio: true })).status, 403);
  await ok(chamar(c.pres, `/api/comite/membros/${id.semAcesso}/apoio`, { apoio: false }));
  assert.equal((await ok(chamar(c.apoio, '/api/comite/processos'))).processos.length, 0, 'voltou a ser só suplente');
  assert.equal((await chamar(c.apoio, '/api/comite/demandas', { tipo: 'rc', solicitante: 'Alguém', assunto: 'Outro pedido', recebida_em: ha(1) })).status, 403);
  await ok(chamar(c.pres, `/api/comite/membros/${id.semAcesso}/apoio`, { apoio: true }));
});

test('convocação: Google Agenda com os e-mails, WhatsApp, e a pauta fica de fora', async () => {
  const futuro = somarDia(hoje, 12);
  assert.equal((await chamar(c.sec, `/api/comite/membros/${id.cons2}/contato`, { email: 'sem-arroba' })).status, 422);
  await ok(chamar(c.sec, `/api/comite/membros/${id.cons1}/contato`, { email: 'caio@exemplo.test', telefone: '(62) 99999-0000' }));
  const r = await ok(chamar(c.sec, '/api/comite/reunioes', { tipo: 'ordinaria', quando: `${futuro}T09:00`, local: 'Sede do SINCOR-GO', pauta: 'Assunto reservado de teste' }));
  const d = await ok(chamar(c.sec, `/api/comite/reunioes/${r.id}`));
  assert.equal(d.chamar.pessoas.length, 14, 'todos os membros ativos são convocados, suplentes também');
  assert.ok(d.presencas.some((x) => x.funcao === 'suplente' && !x.substituindo));
  const url = new URL(d.chamar.google);
  assert.equal(url.host, 'calendar.google.com');
  assert.equal(url.searchParams.get('dates'), `${futuro.replace(/-/g, '')}T090000/${futuro.replace(/-/g, '')}T110000`);
  assert.ok(url.searchParams.get('add').split(',').includes('caio@exemplo.test'), 'contato vale mais que o e-mail de acesso');
  assert.doesNotMatch(decodeURIComponent(d.chamar.google), /reservado de teste|PED-/i);
  const pessoa = d.chamar.pessoas.find((x) => x.nome.startsWith('Carlos'));
  assert.match(pessoa.whatsapp, /^https:\/\/wa\.me\/5562999990000\?text=/);
  assert.equal((await ok(chamar(c.cons2, `/api/comite/reunioes/${r.id}`))).chamar, null);
  // O suplente convocado lê a pauta (com o que não pode ver reservado) e continua na lista se a chamada não o marcar.
  assert.deepEqual((await ok(chamar(c.sup, `/api/comite/reunioes/${r.id}`))).pauta, ['Assunto reservado de teste']);
});

test('ata pronta e arquivo geral', async () => {
  const pdf = Buffer.from('%PDF-1.4 ata antiga');
  const consulta = `quando=${ha(200)}T09:00&tipo=ordinaria&local=Sede&nome=ata-antiga.pdf`;
  assert.equal((await chamar(c.cons1, `/api/comite/atas/pronta?${consulta}`, null, 'POST', pdf)).status, 403);
  assert.equal((await chamar(c.sec, `/api/comite/atas/pronta?quando=${somarDia(hoje, 3)}T09:00&nome=x.pdf`, null, 'POST', pdf)).status, 422);
  const nova = await ok(chamar(c.apoio, `/api/comite/atas/pronta?${consulta}`, null, 'POST', pdf));
  const a = await ok(chamar(c.pres, `/api/comite/atas/${nova.id}`));
  assert.deepEqual([a.situacao, a.integra, a.documentos.length, a.signatarios.length], ['arquivada', null, 1, 0]);
  assert.equal((await chamar(c.pres, `/api/comite/atas/${nova.id}/pdf`)).status, 409);
  assert.equal((await chamar(c.sec, `/api/comite/atas/${nova.id}/enviar`, {})).status, 409);

  assert.equal((await chamar(c.cons1, '/api/comite/documentos?nome=regimento.pdf', null, 'POST', pdf)).status, 403);
  await ok(chamar(c.sec, '/api/comite/documentos?geral=1&nome=regimento.pdf', null, 'POST', pdf));
  await ok(chamar(c.sec, '/api/comite/documentos?geral=1&nome=modelo.docx', null, 'POST', Buffer.from('docx')));
  const arquivo = await ok(chamar(c.cons1, '/api/comite/arquivo'));
  assert.deepEqual([arquivo.documentos.length, arquivo.pode_anexar], [2, false]);
  assert.equal((await chamar(c.cons1, `/api/comite/documentos/${arquivo.documentos[0].id}`)).status, 200);
  assert.equal((await chamar(c.sec, `/api/comite/arquivo/${a.documentos[0].id}`, null, 'DELETE')).status, 404, 'peça de ata não se retira');
  await ok(chamar(c.sec, `/api/comite/arquivo/${arquivo.documentos[0].id}`, null, 'DELETE'));
  assert.equal((await ok(chamar(c.sec, '/api/comite/arquivo'))).documentos.length, 1);
});

test('filiação: documentos analisados, voto de cada membro e parecer só depois', async () => {
  const dem = await ok(chamar(c.sec, '/api/comite/demandas', { tipo: 'filiacao', solicitante: 'Corretora Fictícia', assunto: 'Pedido de filiação', recebida_em: ha(2) }));
  const url = `/api/comite/demandas/${dem.id}`;
  // Todo membro enxerga o pedido que vai a voto, mesmo sem ser responsável.
  let d = await ok(chamar(c.sup, url));
  assert.equal(d.voto.situacao, 'fechada');
  assert.equal(d.pode.analisar, false);
  assert.equal((await chamar(c.sec, `${url}/votacao`, { abrir: true })).status, 409, 'sem documento não abre');
  await ok(chamar(c.sec, `/api/comite/documentos?demanda=${dem.id}&nome=contrato-social.pdf`, null, 'POST', Buffer.from('%PDF contrato')));
  assert.equal((await chamar(c.sec, `${url}/votacao`, { abrir: true })).status, 409, 'documento sem análise não abre');
  const doc = (await ok(chamar(c.sec, url))).documentos[0];
  const analise = `/api/comite/documentos/${doc.id}/analise`;
  assert.equal((await chamar(c.sup, analise, { situacao: 'ok' })).status, 403);
  assert.equal((await chamar(c.sec, analise, { situacao: 'pendencia' })).status, 422, 'pendência pede motivo');
  await ok(chamar(c.sec, analise, { situacao: 'pendencia', obs: 'Falta a última alteração' }));
  d = await ok(chamar(c.sec, url));
  assert.deepEqual([d.documentos[0].analise, d.voto.pendencias, d.voto.impede], ['pendencia', 1, null]);
  await ok(chamar(c.sec, analise, { situacao: 'ok' }));
  assert.equal((await chamar(c.sup, `${url}/voto`, { voto: 'sim' })).status, 409, 'ainda não abriu');
  assert.equal((await chamar(c.sup, `${url}/votacao`, { abrir: true })).status, 403);
  await ok(chamar(c.sec, `${url}/votacao`, { abrir: true }));
  assert.equal((await chamar(c.sec, `${url}/atos`, { tipo: 'parecer', parecer: 'favoravel', texto: 'Antes da hora' })).status, 403, 'secretário não dá parecer');
  assert.equal((await chamar(c.pres, `${url}/atos`, { tipo: 'parecer', parecer: 'favoravel', texto: 'Antes da hora' })).status, 409);
  assert.equal((await ok(chamar(c.sup, '/api/comite/painel'))).numeros.votar >= 1, true);
  await ok(chamar(c.pres, `${url}/voto`, { voto: 'sim' }));
  assert.equal((await chamar(c.sup, `${url}/voto`, { voto: 'nao' })).status, 422, 'quem reprova explica');
  await ok(chamar(c.sup, `${url}/voto`, { voto: 'nao', comentario: 'Documentação incompleta' }));
  await ok(chamar(c.sup, `${url}/voto`, { voto: 'abstencao' }));
  await ok(chamar(c.sec, `${url}/voto`, { voto: 'sim' }));
  d = await ok(chamar(c.cons1, url));
  assert.deepEqual([d.voto.apuracao.sim, d.voto.apuracao.nao, d.voto.apuracao.abstencao, d.voto.votos.length], [2, 0, 1, 3], 'trocar o voto não duplica');
  assert.ok(d.voto.faltam.some((x) => !x.acesso), 'mostra quem ainda não entra no portal');
  assert.equal(d.voto.pode.votar, true);
  assert.equal((await chamar(c.cons1, `${url}/votacao`, { abrir: false })).status, 403);
  assert.equal((await chamar(c.sec, `${url}/relatorio.pdf`)).status, 409, 'o relatório só sai depois de encerrada');
  await ok(chamar(c.sec, `${url}/votacao`, { abrir: false }));
  assert.equal((await chamar(c.cons1, `${url}/voto`, { voto: 'sim' })).status, 409, 'encerrada');
  assert.equal((await chamar(c.cons1, `${url}/relatorio.pdf`)).status, 403);
  assert.equal((await ok(chamar(c.sec, url))).voto.pode.relatorio, true);
  const relatorio = await chamar(c.sec, `${url}/relatorio.pdf`);
  assert.deepEqual([relatorio.status, relatorio.tipo, relatorio.json.subarray(0, 4).toString()], [200, 'application/pdf', '%PDF']);
  const anexo = await fetch(`${base}${url}/relatorio.pdf?baixar=1`, { headers: { Cookie: c.sec } });
  assert.match(anexo.headers.get('content-disposition'), /^attachment; filename="Relatorio-DEM-\d{3}-\d{4}\.pdf"$/);
  await ok(chamar(c.pres, `${url}/atos`, { tipo: 'parecer', parecer: 'favoravel', texto: 'Aprovado pela maioria dos votos' }));
  assert.equal((await chamar(c.pres, `${url}/relatorio.pdf`)).status, 200, 'continua disponível depois do parecer');
  assert.equal((await chamar(c.sec, analise, { situacao: 'ok' })).status, 409);
  assert.equal((await chamar(c.sec, `${url}/votacao`, { abrir: true })).status, 409);
  // Demanda que não vai a voto continua reservada.
  const rc = await ok(chamar(c.sec, '/api/comite/demandas', { tipo: 'rc', solicitante: 'Outra Fictícia', assunto: 'Proposta de RC', recebida_em: ha(2) }));
  assert.equal((await chamar(c.sup, `/api/comite/demandas/${rc.id}`)).status, 404);
  assert.equal((await chamar(c.sec, `/api/comite/demandas/${rc.id}/votacao`, { abrir: true })).status, 409);
  // A renovação também não vai a voto: não aparece a quem não é responsável e aceita parecer direto.
  const renova = await ok(chamar(c.sec, '/api/comite/demandas', { tipo: 'renovacao', solicitante: 'Associada Fictícia', assunto: 'Renovação anual', recebida_em: ha(2) }));
  assert.equal((await chamar(c.sup, `/api/comite/demandas/${renova.id}`)).status, 404);
  assert.equal((await ok(chamar(c.sec, `/api/comite/demandas/${renova.id}`))).voto, undefined);
  assert.equal((await chamar(c.sec, `/api/comite/demandas/${renova.id}/votacao`, { abrir: true })).status, 409);
  await ok(chamar(c.pres, `/api/comite/demandas/${renova.id}/atos`, { tipo: 'parecer', parecer: 'favoravel', texto: 'Documentação em dia' }));
});

test('reunião híbrida: sala do Meet à mão e convite enviado pelo Google', async () => {
  const quando = `${somarDia(hoje, 6)}T19:00`;
  const base_ = { tipo: 'extraordinaria', quando, local: 'Sede', pauta: 'Assunto sigiloso da pauta', hibrida: 'on' };
  // Sem a agenda ligada: aceita só endereço do Meet, guardado e repetido na convocação.
  assert.equal((await chamar(c.sec, '/api/comite/reunioes', { ...base_, meet_link: 'https://exemplo.test/sala' })).status, 422);
  const manual = await ok(chamar(c.sec, '/api/comite/reunioes', { ...base_, meet_link: 'https://meet.google.com/abc-defg-hij?authuser=0' }));
  assert.equal(manual.convite, null);
  let r = await ok(chamar(c.sec, `/api/comite/reunioes/${manual.id}`));
  assert.deepEqual([r.hibrida, r.meet_link, r.chamar.automatico, r.google.ligada], [true, 'https://meet.google.com/abc-defg-hij', false, false]);
  assert.match(r.chamar.mensagem, /híbrida[\s\S]*meet\.google\.com\/abc-defg-hij/);
  assert.equal((await chamar(c.sec, `/api/comite/reunioes/${manual.id}/convite`, {})).status, 409);
  await ok(chamar(c.sec, `/api/comite/reunioes/${manual.id}/sala`, { meet_link: 'https://meet.google.com/zzz-yyyy-xxx' }));
  assert.match((await chamar(c.sec, `/api/comite/reunioes/${manual.id}/agenda.ics`)).json.toString(), /URL:https:\/\/meet\.google\.com\/zzz-yyyy-xxx/);
  await ok(chamar(c.sec, `/api/comite/reunioes/${manual.id}`, { cancelar: true }));

  // Um Google de mentira, só para conferir o que o portal pede.
  const pedidos = [];
  let recusar = false;
  const google = createServer((req, res) => {
    let corpo = '';
    req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      pedidos.push(JSON.parse(corpo));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(recusar ? { erro: 'Chave recusada.' } : { ok: true, meet: 'https://meet.google.com/aaa-bbbb-ccc' }));
    });
  });
  await new Promise((feito) => google.listen(0, '127.0.0.1', feito));
  Object.assign(process.env, { GOOGLE_AGENDA_URL: `http://127.0.0.1:${google.address().port}/exec`, GOOGLE_AGENDA_CHAVE: 'chave-de-teste' });
  try {
    assert.equal((await ok(chamar(c.sec, '/api/comite/agenda'))).google.ligada, true);
    const presencial = await ok(chamar(c.sec, '/api/comite/reunioes', { ...base_, hibrida: undefined }));
    assert.deepEqual([presencial.convite, pedidos.length], [null, 0], 'presencial não vai ao Google');

    const nova = await ok(chamar(c.sec, '/api/comite/reunioes', base_));
    assert.equal(nova.convite.enviado, true);
    const pedido = pedidos[0];
    assert.deepEqual([pedido.acao, pedido.chave, pedido.inicio, pedido.fim], ['convidar', 'chave-de-teste', quando, `${quando.slice(0, 10)}T21:00`]);
    assert.ok(pedido.convidados.length >= 6 && pedido.convidados.every((e) => e.includes('@')));
    assert.ok(!JSON.stringify(pedido).includes('sigiloso'), 'a pauta não vai ao Google');
    r = await ok(chamar(c.sup, `/api/comite/reunioes/${nova.id}`));
    assert.deepEqual([r.meet_link, r.chamar, r.google, r.google_chave], ['https://meet.google.com/aaa-bbbb-ccc', null, null, undefined]);
    assert.equal((await chamar(c.sup, `/api/comite/reunioes/${nova.id}/convite`, {})).status, 403);

    // Mudar o horário e reenviar atualizam o mesmo evento; pauta nova não dispara convite.
    await ok(chamar(c.sec, `/api/comite/reunioes/${nova.id}`, { ...base_, pauta: 'Outra pauta' }));
    assert.equal(pedidos.length, 1);
    await ok(chamar(c.sec, `/api/comite/reunioes/${nova.id}`, { ...base_, quando: `${somarDia(hoje, 7)}T18:00` }));
    await ok(chamar(c.sec, `/api/comite/reunioes/${nova.id}/convite`, {}));
    assert.deepEqual(pedidos.map((x) => x.reuniao), Array(3).fill(pedido.reuniao));
    // Deixou de ser híbrida: sai da agenda. Voltou e foi cancelada: sai de novo.
    await ok(chamar(c.sec, `/api/comite/reunioes/${nova.id}`, { ...base_, hibrida: undefined }));
    assert.deepEqual([pedidos.at(-1).acao, (await ok(chamar(c.sec, `/api/comite/reunioes/${nova.id}`))).meet_link], ['cancelar', null]);
    await ok(chamar(c.sec, `/api/comite/reunioes/${nova.id}`, base_));
    await ok(chamar(c.sec, `/api/comite/reunioes/${nova.id}`, { cancelar: true }));
    assert.deepEqual(pedidos.slice(-2).map((x) => x.acao), ['convidar', 'cancelar']);

    // Se o Google recusa, a reunião fica convocada e o motivo aparece.
    recusar = true;
    const falha = await ok(chamar(c.sec, '/api/comite/reunioes', base_));
    assert.deepEqual([falha.convite.enviado, falha.convite.erro], [false, 'Chave recusada.']);
    r = await ok(chamar(c.sec, `/api/comite/reunioes/${falha.id}`));
    assert.deepEqual([r.situacao, r.chamar.erro, r.chamar.enviado_em], ['convocada', 'Chave recusada.', null]);
  } finally {
    delete process.env.GOOGLE_AGENDA_URL;
    delete process.env.GOOGLE_AGENDA_CHAVE;
    google.close();
  }
});

test('CNPJ: consulta na Receita com reserva, formulários preenchidos e dados guardados no pedido', async () => {
  const CNPJ = '00000000000191';
  const urls = [];
  const responder = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo });
  const empresa = { razao_social: 'EMPRESA  FICTICIA LTDA', nome_fantasia: 'FICTICIA', descricao_situacao_cadastral: 'ATIVA', data_inicio_atividade: '2001-02-03', cnae_fiscal_descricao: 'Corretores de seguros',
    descricao_tipo_de_logradouro: 'RUA', logradouro: '', numero: '10', bairro: 'CENTRO', municipio: 'GOIANIA', uf: 'GO', cep: '74000000', ddd_telefone_1: '6230000000', email: 'CONTATO@EXEMPLO.TEST' };
  let fora = false;
  cnpj.trocarBusca(async (url) => {
    urls.push(new URL(url).host);
    if (fora) return responder(500);
    if (url.includes('brasilapi')) return responder(503); // a primeira fonte caiu: vale a reserva
    if (url.includes('minhareceita')) return responder(200, empresa);
    return responder(200, { tipo_logradouro: 'RUA', logradouro: 'DAS FLORES', numero: '10' }); // completa o endereço
  });
  try {
    const completo = await ok(chamar(c.sec, `/api/cnpj/${CNPJ}`));
    assert.deepEqual([completo.razao_social, completo.ativa, completo.telefone, completo.email], ['EMPRESA FICTICIA LTDA', true, '6230000000', 'contato@exemplo.test']);
    assert.equal(completo.endereco, 'RUA DAS FLORES, 10 - CENTRO - GOIANIA/GO - CEP 74000-000');
    assert.deepEqual([completo.logradouro, completo.numero], ['RUA DAS FLORES', '10'], 'rua e número também vêm separados');
    assert.deepEqual(urls, ['brasilapi.com.br', 'minhareceita.org', 'api.opencnpj.org']);
    const publico = await ok(chamar(null, `/api/publico/cnpj/${CNPJ}`));
    assert.deepEqual(Object.keys(publico).sort(), ['ativa', 'cidade', 'nome_fantasia', 'razao_social', 'situacao', 'uf'], 'ao público não vai contato nem endereço');
    assert.equal(urls.length, 3, 'a segunda consulta saiu do que já estava guardado');
    assert.equal((await chamar(null, `/api/cnpj/${CNPJ}`)).status, 401);
    assert.equal((await chamar(null, '/api/publico/cnpj/11111111111111')).status, 422);

    const pedido = await ok(chamar(c.sec, '/api/comite/demandas', { tipo: 'filiacao', solicitante: 'Empresa Fictícia', assunto: 'Pedido de filiação', documento: '00.000.000/0001-91' }));
    let d = await ok(chamar(c.sec, `/api/comite/demandas/${pedido.id}`));
    assert.deepEqual([d.documento, d.receita.razao_social], [CNPJ, 'EMPRESA FICTICIA LTDA']);
    assert.equal((await chamar(c.sec, '/api/comite/demandas', { tipo: 'filiacao', solicitante: 'Outra', assunto: 'Pedido de filiação', documento: '00.000.000/0001-00' })).status, 422);
    // Com a Receita fora do ar o pedido é aberto do mesmo jeito, e dá para consultar depois.
    cnpj.trocarBusca(async () => responder(500));
    const semDados = await ok(chamar(c.sec, '/api/comite/demandas', { tipo: 'filiacao', solicitante: 'Sem Dados', assunto: 'Pedido de filiação', documento: CNPJ }));
    assert.equal((await ok(chamar(c.sec, `/api/comite/demandas/${semDados.id}`))).receita, null);
    assert.equal((await chamar(c.sec, `/api/comite/demandas/${semDados.id}/receita`, {})).status, 502);
    cnpj.trocarBusca(async () => responder(200, { ...empresa, logradouro: 'NOVA', descricao_situacao_cadastral: 'BAIXADA' }));
    await ok(chamar(c.sec, `/api/comite/demandas/${semDados.id}/receita`, {}));
    d = await ok(chamar(c.sec, `/api/comite/demandas/${semDados.id}`));
    assert.deepEqual([d.receita.situacao, d.receita.ativa], ['BAIXADA', false]);
    cnpj.trocarBusca(async () => responder(404));
    assert.equal((await chamar(c.sec, `/api/cnpj/${CNPJ}`)).status, 404);

    // Documentos e telefones: a mesma conferência das telas.
    assert.deepEqual([comum.documentoValido('00.000.000/0001-91'), comum.documentoValido('00.000.000/0001-90'), comum.documentoValido('529.982.247-25'), comum.documentoValido('111.111.111-11')], [true, false, true, false]);
    assert.deepEqual(['62900001234', '62 900001234', '+55 (62) 90000-1234'].map(comum.fmtTel), Array(3).fill('(62) 90000-1234'));
    assert.deepEqual(['62 900001234', 'joao@exemplo.test', 'Rua 5, 100', '74000-000'].map(comum.fmtContato), ['(62) 90000-1234', 'joao@exemplo.test', 'Rua 5, 100', '74000-000']);
  } finally {
    cnpj.trocarBusca(async () => responder(500));
  }
});

test('notificação ao denunciado: texto do modelo, cópias no mesmo PDF e controle de acesso', async () => {
  const proc = await ok(chamar(c.sec, '/api/comite/processos', {
    origem: 'denuncia', recebido_em: `${ha(2)}T10:00`, recebido_por: 'Secretaria', forma: 'Envelope lacrado', assunto: 'Reclamação fictícia sobre atendimento',
    reclamante_nome: 'Pessoa Reclamante Fictícia', reclamado_nome: 'Corretora Reclamada Fictícia Ltda', reclamado_doc: '00000000000191', reclamado_susep: '123456', relato: 'Relato fictício para o teste.',
  }));
  const url = `/api/comite/processos/${proc.id}`;
  let p = await ok(chamar(c.sec, url));
  assert.equal(p.notificacao.salva, null);
  assert.deepEqual(p.notificacao.assinam.map((a) => a.funcao), ['presidente', 'secretario']);
  assert.match(p.notificacao.sugestao.entrega, /Rua C-145/);
  assert.equal((await chamar(c.sec, `${url}/notificacao.pdf`)).status, 409, 'sem preparar não há PDF');

  const folha = await PDFDocument.create();
  folha.addPage([300, 300]); folha.addPage([300, 300]);
  await ok(chamar(c.sec, `/api/comite/documentos?processo=${proc.id}&nome=reclamacao.pdf`, null, 'POST', Buffer.from(await folha.save())));
  await ok(chamar(c.sec, `/api/comite/documentos?processo=${proc.id}&nome=planilha.xlsx`, null, 'POST', Buffer.from('x')));
  p = await ok(chamar(c.sec, url));
  assert.equal(p.notificacao.sugestao.resumo, '', 'o resumo é escrito caso a caso');
  const pedido = { ...p.notificacao.sugestao, resumo: 'suposta falha no atendimento (fictício)', assina: 'presidente', documentos: p.documentos.map((d) => d.id), juntar: true, controle: false };
  assert.equal((await chamar(c.sec, `${url}/notificacao`, { ...pedido, documentos: [999999] })).status, 422);
  assert.equal((await chamar(c.sec, `${url}/notificacao`, { ...pedido, assina: 'conselheiro' })).status, 422, 'só Presidente ou Secretário assinam');
  assert.equal((await chamar(c.cons1, `${url}/notificacao`, pedido)).status, 403);
  await ok(chamar(c.sec, `${url}/notificacao`, pedido));
  const paginas = async () => {
    const r = await chamar(c.sec, `${url}/notificacao.pdf`);
    assert.deepEqual([r.status, r.tipo], [200, 'application/pdf']);
    return (await PDFDocument.load(r.json)).getPageCount();
  };
  const comCopias = await paginas();
  await ok(chamar(c.sec, `${url}/notificacao`, { ...pedido, juntar: false }));
  assert.equal(comCopias - await paginas(), 2, 'as duas páginas da cópia vão no mesmo PDF');
  assert.notEqual((await chamar(c.cons1, `${url}/notificacao.pdf`)).status, 200);

  p = await ok(chamar(c.sec, url));
  assert.equal(p.notificacao.salva.oficio, pedido.oficio);
  assert.notEqual(p.notificacao.sugestao.oficio, pedido.oficio, 'o próximo ofício recebe o número seguinte');
  // De ofício não há reclamação a notificar.
  const interno = await ok(chamar(c.sec, '/api/comite/processos', { origem: 'oficio', recebido_em: `${ha(1)}T10:00`, recebido_por: 'Secretaria', forma: 'Conhecimento do Comitê', assunto: 'Apuração preventiva', reclamado_nome: 'Corretor Fictício' }));
  assert.equal((await ok(chamar(c.sec, `/api/comite/processos/${interno.id}`))).notificacao, null);
  assert.equal((await chamar(c.sec, `/api/comite/processos/${interno.id}/notificacao`, pedido)).status, 409);
});

test('termo de comparecimento e parecer do relator: minuta, registro no processo e quem vê', async () => {
  const proc = await ok(chamar(c.sec, '/api/comite/processos', {
    origem: 'denuncia', recebido_em: `${ha(9)}T10:00`, recebido_por: 'Secretaria', forma: 'Envelope lacrado', assunto: 'Outra reclamação fictícia',
    reclamante_nome: 'Reclamante Fictício', reclamado_nome: 'Reclamado Fictício', reclamado_susep: '999', relato: 'Relato fictício.',
  }));
  const url = `/api/comite/processos/${proc.id}`;
  let p = await ok(chamar(c.sec, url));
  assert.deepEqual([p.modelos.termo, p.modelos.parecer, p.modelos.pecas.length], [true, false, 0], 'sem relator não há parecer');
  assert.equal(p.modelos.membros.length >= 11, true);
  const presentes = p.modelos.membros.filter((m) => ['presidente', 'secretario'].includes(m.funcao)).map((m) => m.id);
  const termo = { condicao: 'denunciado', finalidade: 'defesa', data: ha(1), hora: '19:00', nome: 'Reclamado Fictício', cpf: '52998224725', presentes, declaracoes: '' };
  assert.equal((await chamar(c.sec, `${url}/pecas`, { tipo: 'termo', dados: { ...termo, cpf: '11111111111' } })).status, 422);
  assert.equal((await chamar(c.sec, `${url}/pecas`, { tipo: 'termo', dados: termo, registrar: true })).status, 422, 'sem declarações não registra');
  assert.equal((await chamar(c.sec, `${url}/pecas`, { tipo: 'termo', dados: { ...termo, declaracoes: 'Declarou o que sabia.' }, registrar: true })).status, 409, 'precisa autuar antes');
  const minuta = await ok(chamar(c.sec, `${url}/pecas`, { tipo: 'termo', dados: termo }));
  const pdf = async (id, quem = c.sec) => chamar(quem, `${url}/pecas/${id}/pdf`);
  assert.deepEqual([(await pdf(minuta.id)).status, (await pdf(minuta.id)).tipo], [200, 'application/pdf']);
  await ok(chamar(c.sec, `${url}/atos`, { tipo: 'autuacao', data: ha(8) }));
  await ok(chamar(c.sec, `${url}/pecas`, { tipo: 'termo', id: minuta.id, dados: { ...termo, declaracoes: 'Declarou o que sabia.' }, registrar: true }));
  assert.equal((await chamar(c.sec, `${url}/pecas`, { tipo: 'termo', id: minuta.id, dados: termo })).status, 409, 'registrado não muda');
  assert.equal((await chamar(c.sec, `${url}/pecas/${minuta.id}`, null, 'DELETE')).status, 409);

  // Processo recém-recebido: autuar e designar o relator de uma vez, só quando pedido.
  const cru = await ok(chamar(c.sec, '/api/comite/processos', { origem: 'oficio', recebido_em: `${ha(3)}T10:00`, recebido_por: 'Secretaria', forma: 'Conhecimento do Comitê', assunto: 'Apuração para designar', reclamado_nome: 'Pessoa Fictícia' }));
  const direto = `/api/comite/processos/${cru.id}/atos`;
  assert.equal((await chamar(c.pres, direto, { tipo: 'distribuicao', membro_id: id.cons2, data: ha(2) })).status, 403, 'sem pedir a autuação não distribui');
  assert.equal((await chamar(c.cons1, direto, { tipo: 'distribuicao', membro_id: id.cons2, data: ha(2), autuar: true })).status, 403);
  await ok(chamar(c.pres, direto, { tipo: 'distribuicao', membro_id: id.cons2, data: ha(2), autuar: true }));
  const feito = await ok(chamar(c.pres, `/api/comite/processos/${cru.id}`));
  assert.deepEqual([feito.fase, feito.atos.map((a) => a.tipo), Boolean(feito.relator)], ['instrucao', ['autuacao', 'distribuicao'], true]);

  // Parecer: só depois da distribuição; a minuta é do relator e da secretaria.
  p = await ok(chamar(c.sec, url));
  const relator = id.cons1;
  await ok(chamar(c.pres, `${url}/atos`, { tipo: 'distribuicao', membro_id: relator, data: ha(5) }));
  const parecer = { data: ha(1), relatorio: 'Relatório fictício do caso.', fundamentacao: 'Fundamentação fictícia do caso.', conclusao: '', penas: [] };
  assert.equal((await chamar(c.cons3, `${url}/pecas`, { tipo: 'parecer', dados: parecer })).status === 200, false, 'outro conselheiro não escreve');
  const rascunho = await ok(chamar(c.cons1, `${url}/pecas`, { tipo: 'parecer', dados: parecer }));
  assert.equal((await chamar(c.cons1, `${url}/pecas`, { tipo: 'parecer', dados: parecer })).status, 409, 'uma minuta por vez');
  assert.equal((await pdf(rascunho.id, c.cons1)).status, 200);
  const outro = await chamar(c.cons3, url);
  if (outro.status === 200) assert.ok(!outro.json.modelos.pecas.some((x) => x.tipo === 'parecer'), 'minuta não aparece a outro membro');
  assert.equal((await pdf(rascunho.id, c.cons3)).status, 404);
  const registrar = (dados) => chamar(c.cons1, `${url}/pecas`, { tipo: 'parecer', id: rascunho.id, dados, registrar: true });
  assert.equal((await registrar(parecer)).status, 422, 'sem conclusão');
  assert.equal((await registrar({ ...parecer, conclusao: 'improcedente', penas: ['advertencia'] })).status, 422);
  assert.equal((await registrar({ ...parecer, conclusao: 'procedente', penas: ['multa'], multa: 20 })).status, 422);
  await ok(registrar({ ...parecer, conclusao: 'procedente', penas: ['multa', 'susep'], multa: 3, justificativa: 'Gravidade média.' }));
  p = await ok(chamar(c.sec, url));
  assert.equal(p.fase, 'parecer');
  assert.ok(p.prazos.find((x) => x.tipo === 'parecer_relator').cumprido_em, 'o prazo do relator fica cumprido');
  assert.match(p.atos.find((a) => a.tipo === 'parecer_relator').texto, /Conclusão: procedente\. Penalidade sugerida: Multa/);
  assert.equal(p.modelos.pecas.filter((x) => x.registrado_em && !x.editavel).length, 2);
});

test('ata pelo Autentique: teste, reabertura, webhook, recusa e arquivo assinado guardado', async () => {
  const crypto = await import('node:crypto');
  const PDF_ASSINADO = Buffer.from('%PDF-1.4 assinado pelo autentique falso');
  // Autentique de mentira: guarda o que recebe e deixa o teste decidir quem assinou.
  const falso = { pedidos: [], docs: new Map(), n: 0 };
  const lado = createServer(async (req, res) => {
    const partes = [];
    for await (const p of req) partes.push(p);
    const corpo = Buffer.concat(partes);
    if (req.url === '/assinado.pdf') { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(PDF_ASSINADO); }
    let op;
    if ((req.headers['content-type'] || '').startsWith('multipart/')) {
      const f = await new Response(corpo, { headers: { 'content-type': req.headers['content-type'] } }).formData();
      op = { ...JSON.parse(f.get('operations')), arquivo: Buffer.from(await f.get('0').arrayBuffer()) };
    } else op = JSON.parse(corpo.toString());
    falso.pedidos.push({ auth: req.headers.authorization, ...op });
    const responder = (data) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data })); };
    if (op.query.includes('createDocument')) {
      const id = `documento-${String(++falso.n).padStart(4, '0')}`;
      const signers = op.variables.signers.map((x, i) => ({ public_id: `assinante-${falso.n}-${i}`, email: x.email, viewed: null, signed: null, rejected: null }));
      falso.docs.set(id, { id, signatures: signers, finalizado: false, apagado: false });
      return responder({ createDocument: { id, name: op.variables.document.name, signatures: signers.map(({ public_id, email }) => ({ public_id, email })) } });
    }
    if (op.query.includes('deleteDocument')) { falso.docs.get(op.query.match(/id: "([^"]+)"/)[1]).apagado = true; return responder({ deleteDocument: true }); }
    if (op.query.includes('document(id')) {
      const d = falso.docs.get(op.query.match(/id: "([^"]+)"/)[1]);
      return responder({ document: { id: d.id, files: { original: null, signed: d.finalizado ? `http://localhost:${lado.address().port}/assinado.pdf` : null }, signatures: d.signatures } });
    }
    return responder({ me: { id: '1', name: 'Conta de teste', email: 'conta@teste.local' } });
  });
  await new Promise((pronto) => lado.listen(0, pronto));
  const evento = (email, tipo, extra = {}) => { const d = [...falso.docs.values()].at(-1); const x = d.signatures.find((y) => y.email === email); x[tipo] = { ip: '203.0.113.7', reason: null, created_at: '2026-12-02T12:00:00.000000Z', ...extra }; };
  const esperar = async (condicao) => { for (let i = 0; i < 60; i++) { if (await condicao()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const webhook = (corpo, segredo = 'segredo-de-teste') => fetch(`${base}/api/autentique/webhook`, {
    method: 'POST', body: corpo,
    headers: { 'Content-Type': 'application/json', ...(segredo ? { 'X-Autentique-Signature': crypto.createHmac('sha256', segredo).update(corpo).digest('hex') } : {}) },
  });
  const ligar = { AUTENTIQUE_URL: `http://localhost:${lado.address().port}/graphql`, AUTENTIQUE_TOKEN: 'token-falso-de-teste' };
  try {
    // Reunião e ata.
    const r = await ok(chamar(c.sec, '/api/comite/reunioes', { tipo: 'extraordinaria', quando: `${ha(2)}T10:00`, local: 'Sede do SINCOR-GO' }));
    await ok(chamar(c.sec, `/api/comite/reunioes/${r.id}/chamada`, { presencas: ['pres', 'sec', 'vice', 'cons1'].map((k) => ({ membro_id: id[k], situacao: 'presente' })) }));
    const nova = await ok(chamar(c.sec, '/api/comite/atas', { reuniao_id: r.id }));
    const url = `/api/comite/atas/${nova.id}`;
    const a0 = await ok(chamar(c.sec, url));
    const texto = a0.texto.replace(/Leitura da ata anterior: /, 'Leitura da ata anterior: aprovada.').replace(/Deliberação: /g, 'Deliberação: aprovado por unanimidade.');
    await ok(chamar(c.sec, url, { texto }));
    // O e-mail de contato, quando existe, vale mais que o do acesso (o conselheiro tem um cadastrado em outro teste).
    const mail = { pres: 'pres@teste.local', sec: 'sec@teste.local', vice: 'vice@teste.local', cons1: 'caio@exemplo.test' };
    const emails = Object.values(mail).sort();

    // Desligado: nada muda.
    assert.deepEqual(await ok(chamar(c.sec, '/api/comite/autentique')), { ligado: false, teste: true, webhook: false });
    assert.equal((await chamar(c.sec, `${url}/enviar`, { via: 'autentique' })).status, 409);
    assert.equal((await ok(chamar(c.sec, url))).situacao, 'rascunho');
    assert.equal((await chamar(c.cons1, '/api/comite/autentique')).status, 403, 'só a secretaria vê o estado do Autentique');

    // Modo teste (o padrão): o documento sai como sandbox e a ata nunca vira "assinada".
    Object.assign(process.env, ligar);
    assert.deepEqual(await ok(chamar(c.sec, '/api/comite/autentique')), { ligado: true, teste: true, webhook: false });
    assert.equal((await ok(chamar(c.sec, url))).modos.autentique, true);
    await ok(chamar(c.sec, `${url}/enviar`, { via: 'autentique' }));
    const envio = falso.pedidos.find((x) => x.query.includes('createDocument'));
    assert.equal(envio.auth, 'Bearer token-falso-de-teste');
    assert.equal(envio.variables.sandbox, true);
    assert.deepEqual(envio.variables.signers.map((x) => x.email).sort(), emails);
    assert.ok(envio.variables.signers.every((x) => x.action === 'SIGN'));
    assert.equal(envio.arquivo.subarray(0, 5).toString(), '%PDF-');
    let a = await ok(chamar(c.sec, url));
    assert.deepEqual([a.situacao, a.via, a.autentique.teste], ['assinatura', 'autentique', true]);
    assert.equal((await chamar(c.pres, `${url}/assinar`, { senha: 'senha-do-pres', li: true })).status, 409, 'pelo Autentique não se assina com a senha do portal');
    assert.equal((await ok(chamar(c.pres, url))).pode.assinar, false);
    assert.equal((await ok(chamar(c.pres, '/api/comite/painel'))).numeros.assinar, 0);
    for (const e of emails) evento(e, 'signed');
    await ok(chamar(c.sec, `${url}/autentique/atualizar`, {}));
    a = await ok(chamar(c.sec, url));
    assert.deepEqual([a.situacao, a.autentique.teste_concluido, a.signatarios.every((s) => s.assinado_em)], ['assinatura', true, true], 'sandbox não vale como ata assinada');
    // Reabrir apaga o documento de teste e devolve a ata ao rascunho.
    await ok(chamar(c.sec, `${url}/reabrir`, { motivo: 'Refazer pelo modo real' }));
    assert.equal([...falso.docs.values()][0].apagado, true);
    a = await ok(chamar(c.sec, url));
    assert.deepEqual([a.situacao, a.via, a.autentique, a.signatarios.every((s) => !s.assinado_em)], ['rascunho', 'portal', null, true]);

    // Modo real, com webhook.
    process.env.AUTENTIQUE_SANDBOX = '0';
    process.env.AUTENTIQUE_WEBHOOK_SECRET = 'segredo-de-teste';
    await ok(chamar(c.sec, `${url}/enviar`, { via: 'autentique' }));
    assert.equal(falso.pedidos.filter((x) => x.query.includes('createDocument')).at(-1).variables.sandbox, false);
    const id2 = [...falso.docs.keys()].at(-1);
    const aviso = (tipo, dados) => JSON.stringify({ event: { type: tipo, data: dados } });
    assert.equal((await webhook(aviso('signature.accepted', { object: 'signature', document: id2 }), null)).status, 401, 'sem assinatura');
    assert.equal((await webhook(aviso('signature.accepted', { object: 'signature', document: id2 }), 'outro-segredo')).status, 401, 'assinatura de outro');
    evento(mail.pres, 'signed');
    evento(mail.sec, 'signed');
    evento(mail.cons1, 'rejected', { reason: 'Discordo da deliberação' });
    assert.equal((await webhook(aviso('signature.accepted', { object: 'signature', document: id2 }))).status, 200);
    assert.ok(await esperar(async () => (await ok(chamar(c.sec, url))).signatarios.filter((s) => s.assinado_em).length === 2), 'o aviso dispara a conferência');
    a = await ok(chamar(c.sec, url));
    const recusou = a.signatarios.find((s) => s.nome === PESSOAS.cons1);
    assert.deepEqual([recusou.recusa_motivo, a.situacao], ['Discordo da deliberação', 'assinatura']);
    // O conselheiro mudou de ideia e assinou; falta o vice.
    const d2 = falso.docs.get(id2);
    d2.signatures.find((x) => x.email === mail.cons1).rejected = null;
    evento(mail.cons1, 'signed');
    evento(mail.vice, 'signed');
    d2.finalizado = true;
    assert.equal((await webhook(aviso('document.finished', { object: 'document', id: id2 }))).status, 200);
    assert.ok(await esperar(async () => (await ok(chamar(c.sec, url))).situacao === 'assinada'), 'todos assinaram: ata assinada');
    a = await ok(chamar(c.sec, url));
    assert.equal(a.integra, true);
    assert.ok(a.documentos.some((d) => /assinada no Autentique/.test(d.nome)));
    const pdf = await chamar(c.pres, `${url}/pdf`);
    assert.deepEqual([pdf.status, pdf.json.equals(PDF_ASSINADO)], [200, true], 'o PDF da ata assinada é o arquivo assinado');
    assert.equal((await chamar(c.sec, `${url}/reabrir`, { motivo: 'Tentar mudar' })).status, 409);
    delete process.env.AUTENTIQUE_WEBHOOK_SECRET;
    assert.equal((await webhook(aviso('document.finished', { object: 'document', id: id2 }))).status, 404, 'sem segredo o webhook não existe');
  } finally {
    for (const k of ['AUTENTIQUE_URL', 'AUTENTIQUE_TOKEN', 'AUTENTIQUE_SANDBOX', 'AUTENTIQUE_WEBHOOK_SECRET']) delete process.env[k];
    lado.close();
  }
});

test('cadastro público do corretor: documentos, pacote assinado pelo Autentique e demanda de filiação', async () => {
  const crypto = await import('node:crypto');
  const { cpfValido, cnpjValido } = await import('./validar.js');
  const PDF_ASSINADO = Buffer.from('%PDF-1.4 pacote assinado pelo autentique falso');
  const falso = { pedidos: [], docs: new Map(), n: 0 };
  const lado = createServer(async (req, res) => {
    const partes = [];
    for await (const p of req) partes.push(p);
    const corpo = Buffer.concat(partes);
    if (req.url === '/assinado.pdf') { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(PDF_ASSINADO); }
    let op;
    if ((req.headers['content-type'] || '').startsWith('multipart/')) {
      const f = await new Response(corpo, { headers: { 'content-type': req.headers['content-type'] } }).formData();
      op = { ...JSON.parse(f.get('operations')), arquivo: Buffer.from(await f.get('0').arrayBuffer()) };
    } else op = JSON.parse(corpo.toString());
    falso.pedidos.push(op);
    const responder = (data) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data })); };
    if (op.query.includes('createDocument')) {
      const id = `cadastro-doc-${String(++falso.n).padStart(4, '0')}`;
      const signers = op.variables.signers.map((x, i) => ({ public_id: `signer-${falso.n}-${i}`, email: x.email, viewed: null, signed: null, rejected: null }));
      falso.docs.set(id, { id, signatures: signers, finalizado: false, apagado: false });
      return responder({ createDocument: { id, name: op.variables.document.name, signatures: signers.map(({ public_id, email }) => ({ public_id, email })) } });
    }
    if (op.query.includes('deleteDocument')) { falso.docs.get(op.query.match(/id: "([^"]+)"/)[1]).apagado = true; return responder({ deleteDocument: true }); }
    if (op.query.includes('document(id')) {
      const d = falso.docs.get(op.query.match(/id: "([^"]+)"/)[1]);
      return responder({ document: { id: d.id, files: { original: null, signed: d.finalizado ? `http://localhost:${lado.address().port}/assinado.pdf` : null }, signatures: d.signatures } });
    }
    return responder({ me: { id: '1', name: 'Conta de teste', email: 'conta@teste.local' } });
  });
  await new Promise((pronto) => lado.listen(0, pronto));
  const esperar = async (condicao) => { for (let i = 0; i < 60; i++) { if (await condicao()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  // Receita de mentira: só conhece o CNPJ do teste, com endereço, telefone e sócios.
  cnpj.trocarBusca(async (url) => (url.includes('brasilapi') && url.includes('11222333000181')
    ? { status: 200, ok: true, json: async () => ({ razao_social: 'CORRETORA CERRADO SEGUROS LTDA', nome_fantasia: 'CERRADO SEGUROS', descricao_situacao_cadastral: 'ATIVA', descricao_tipo_de_logradouro: 'AVENIDA', logradouro: 'GOIAS', numero: '500', bairro: 'CENTRO', municipio: 'GOIANIA', uf: 'GO', cep: '74005010', ddd_telefone_1: '6233334444', email: 'CONTATO@CERRADO.TEST', qsa: [{ nome_socio: 'CARLOS EDUARDO LIMA', qualificacao_socio: 'Sócio-Administrador' }, { nome_socio: 'FERNANDA LIMA PIRES', qualificacao_socio: 'Sócio' }] }) }
    : { status: 404, ok: false, json: async () => ({}) }));
  const PDF = Buffer.from('%PDF-1.4 documento de teste');
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('dados')]);
  const dadosPf = { tipo: 'pf', aceite: true, nome: 'Maria Aparecida Souza', documento: '52998224725', rg: '1234567 SSP/GO', nascimento: '1985-04-12', susep: '100200300', telefone: '62991234567', email: 'maria@corretora.test', endereco: 'Rua das Flores, 100, Setor Bueno', cidade: 'Goiânia', uf: 'GO', cep: '74230010', tem_conjuge: true, conjuge_nome: 'José Souza', tem_filhos: true, filhos_nomes: 'Ana Souza, Pedro Souza' };
  assert.ok(cpfValido(dadosPf.documento) && cnpjValido('11222333000181'));
  const enviar = (token, slot, nome, corpo) => chamar(null, `/api/publico/cadastro/${token}/arquivo?slot=${slot}&nome=${encodeURIComponent(nome)}`, null, 'POST', corpo);
  try {
    // Dados: autorização, validações e CPF repetido.
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPf, aceite: false })).status, 422, 'sem autorização não segue');
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPf, documento: '11111111111' })).status, 422);
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPf, email: 'sem-arroba' })).status, 422);
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPf, tipo: 'xx' })).status, 422);
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPf, conjuge_nome: '' })).status, 422, 'cônjuge incluído pede o nome');
    const criado = await ok(chamar(null, '/api/publico/cadastro', dadosPf));
    assert.match(criado.numero, /^CAD-001\/\d{4}$/);
    assert.equal((await chamar(null, '/api/publico/cadastro', dadosPf)).status, 409, 'o mesmo CPF não abre dois pedidos');
    assert.equal((await chamar(null, '/api/publico/cadastro/token-que-nao-existe-1234567890')).status, 404);
    const t = criado.token;
    const url = `/api/publico/cadastro/${t}`;
    let p = await ok(chamar(null, url));
    assert.deepEqual(p.documentos.map((s) => s.chave), ['titular_rg', 'titular_cpf', 'titular_endereco', 'titular_foto', 'conjuge_rg', 'conjuge_cpf', 'conjuge_certidao', 'filhos']);
    assert.equal(p.situacao, 'rascunho');
    assert.equal((await chamar(null, `${url}/finalizar`, {})).status, 422, 'sem documentos não finaliza');

    // CNH: um só envio vale como RG e CPF; desmarcar volta aos dois e leva o arquivo da CNH junto.
    assert.equal((await chamar(null, `${url}/cnh`, { pessoa: 'ninguem', cnh: true })).status, 422);
    p = await ok(chamar(null, `${url}/cnh`, { pessoa: 'titular', cnh: true }));
    assert.deepEqual(p.documentos.map((x) => x.chave).slice(0, 3), ['titular_cnh', 'titular_endereco', 'titular_foto'], 'a CNH substitui RG e CPF');
    assert.equal((await enviar(t, 'titular_rg', 'rg.pdf', PDF)).status, 422, 'com a CNH marcada, o RG separado não existe');
    p = await ok(enviar(t, 'titular_cnh', 'cnh.pdf', PDF));
    assert.equal(p.documentos.find((x) => x.chave === 'titular_cnh').enviados.length, 1);
    p = await ok(chamar(null, `${url}/cnh`, { pessoa: 'titular', cnh: false }));
    assert.deepEqual(p.documentos.slice(0, 2).map((x) => [x.chave, x.enviados.length]), [['titular_rg', 0], ['titular_cpf', 0]]);
    assert.equal((await ok(chamar(null, url))).dados.titular_cnh, false);
    // A escolha pela CNH sobrevive a "Corrigir meus dados".
    await ok(chamar(null, `${url}/cnh`, { pessoa: 'conjuge', cnh: true }));
    p = await ok(chamar(null, url, dadosPf, 'PUT'));
    assert.ok(p.documentos.some((x) => x.chave === 'conjuge_cnh') && !p.documentos.some((x) => x.chave === 'conjuge_rg'));
    p = await ok(chamar(null, `${url}/cnh`, { pessoa: 'conjuge', cnh: false }));
    // Endereço em campos separados: rua, número, complemento e bairro formam o endereço da ficha; sem número não passa.
    assert.equal((await chamar(null, url, { ...dadosPf, rua: 'Rua das Flores', numero: '', bairro: 'Setor Bueno' }, 'PUT')).status, 422);
    await ok(chamar(null, url, { ...dadosPf, rua: 'Rua das Flores', numero: '100', complemento: 'Sala 2', bairro: 'Setor Bueno' }, 'PUT'));
    const [{ dados: gravado }] = await q('select dados from comite_cadastros where documento = $1 order by id desc limit 1', [dadosPf.documento]);
    const g = typeof gravado === 'string' ? JSON.parse(gravado) : gravado;
    assert.deepEqual([g.endereco, g.rua, g.numero, g.complemento, g.bairro], ['Rua das Flores, 100, Sala 2, Setor Bueno', 'Rua das Flores', '100', 'Sala 2', 'Setor Bueno']);
    await ok(chamar(null, url, dadosPf, 'PUT'));

    // Arquivos: só o tipo certo, conferido pelo conteúdo.
    assert.equal((await enviar(t, 'titular_foto', 'foto.pdf', PDF)).status, 422, 'foto só em JPG ou PNG');
    assert.equal((await enviar(t, 'titular_rg', 'rg.pdf', Buffer.from('isto nao e um pdf'))).status, 422, 'o conteúdo precisa ser do tipo do nome');
    assert.equal((await enviar(t, 'titular_rg', 'rg.exe', PDF)).status, 422);
    assert.equal((await enviar(t, 'nao_existe', 'rg.pdf', PDF)).status, 422);
    assert.equal((await enviar(t, 'contrato_social', 'contrato.pdf', PDF)).status, 422, 'contrato social é de pessoa jurídica');
    await ok(enviar(t, 'titular_rg', 'rg-antigo.pdf', PDF));
    p = (await ok(enviar(t, 'titular_rg', 'rg.pdf', PDF)));
    assert.deepEqual(p.documentos.find((s) => s.chave === 'titular_rg').enviados.map((f) => f.nome), ['rg.pdf'], 'documento de um arquivo só: o novo troca o antigo');
    for (const [slot, nome, corpo] of [['titular_cpf', 'cpf.jpg', JPG], ['titular_endereco', 'conta.pdf', PDF], ['titular_foto', 'foto.png', PNG], ['conjuge_rg', 'rg-conjuge.pdf', PDF], ['conjuge_cpf', 'cpf-conjuge.png', PNG]]) await ok(enviar(t, slot, nome, corpo));
    assert.equal((await chamar(null, `${url}/finalizar`, {})).status, 422, 'falta a certidão e os documentos dos filhos');
    await ok(enviar(t, 'conjuge_certidao', 'certidao.pdf', PDF));
    p = await ok(enviar(t, 'filhos', 'ana.pdf', PDF));
    p = await ok(enviar(t, 'filhos', 'pedro.jpg', JPG));
    assert.equal(p.documentos.find((s) => s.chave === 'filhos').enviados.length, 2, 'filhos aceita vários arquivos');
    // Corrigir os dados: tirar o cônjuge apaga os documentos dele.
    p = await ok(chamar(null, url, { ...dadosPf, tem_conjuge: false, conjuge_nome: undefined }, 'PUT'));
    assert.equal(p.documentos.some((s) => s.grupo === 'Cônjuge'), false);
    p = await ok(chamar(null, url, dadosPf, 'PUT'));
    assert.equal(p.documentos.find((s) => s.chave === 'conjuge_rg').enviados.length, 0, 'os arquivos do cônjuge saíram com ele');
    for (const [slot, nome] of [['conjuge_rg', 'rg-conjuge.pdf'], ['conjuge_cpf', 'cpf-conjuge.pdf'], ['conjuge_certidao', 'certidao.pdf']]) await ok(enviar(t, slot, nome, PDF));
    const removivel = p.documentos.find((s) => s.chave === 'filhos').enviados[0];
    p = await ok(chamar(null, `${url}/arquivo/${removivel.id}`, null, 'DELETE'));
    assert.equal(p.documentos.find((s) => s.chave === 'filhos').enviados.length, 1);
    await ok(enviar(t, 'filhos', 'ana.pdf', PDF));

    // E-mails do cadastro: Resend de mentira, fila rodada à mão.
    const enviadosPorEmail = [];
    Object.assign(process.env, { RESEND_API_KEY: 'chave-falsa', EMAIL_REMETENTE: 'Sincor <teste@sincor.test>', URL_PUBLICA: 'http://sincor.test', EMAIL_AUTOMATICO: '0' });
    emailPortal.trocarEnvioEmail(async (corpo) => { enviadosPorEmail.push(corpo); });
    const despachar = async () => { await cadEmail.processarFila({ pausaMs: 0 }); };
    const assuntos = () => enviadosPorEmail.map((m) => m.subject);
    // Sem o Autentique, o pedido fica recebido, com o pacote pronto para a secretaria.
    p = await ok(chamar(null, `${url}/finalizar`, {}));
    assert.deepEqual([p.situacao, p.pacote], ['enviado', true]);
    assert.equal(p.email_ligado, true);
    await despachar();
    assert.equal(enviadosPorEmail.length, 1, 'ao enviar o pedido sai o e-mail com o protocolo');
    assert.deepEqual(enviadosPorEmail[0].to, ['maria@corretora.test']);
    assert.match(enviadosPorEmail[0].subject, /^Recebemos o seu pedido de filiação · CAD-001\/\d{4}$/);
    assert.ok(enviadosPorEmail[0].html.includes('CAD-001') && enviadosPorEmail[0].text.includes(`http://sincor.test/cadastro/${t}`), 'protocolo e link de acompanhamento');
    assert.equal((await chamar(null, `${url}/finalizar`, {})).status, 409);
    assert.equal((await enviar(t, 'titular_rg', 'rg.pdf', PDF)).status, 409, 'enviado não aceita mais arquivos');
    const pacote = await chamar(null, `${url}/pacote.pdf`);
    assert.equal(pacote.status, 200);
    assert.equal(pacote.json.subarray(0, 5).toString(), '%PDF-');
    const doc = await PDFDocument.load(pacote.json);
    assert.ok(doc.getPageCount() >= 5, 'proposta, dois termos de ética, seguro de vida e relação dos documentos');
    // Acesso da secretaria; quem não é da secretaria não vê.
    assert.equal((await chamar(c.cons1, '/api/comite/cadastros')).status, 403);
    assert.equal((await chamar(null, '/api/comite/cadastros')).status, 401);
    let lista = await ok(chamar(c.sec, '/api/comite/cadastros'));
    assert.deepEqual([lista.cadastros.length, lista.cadastros[0].situacao, lista.autentique.ligado], [1, 'enviado', false]);
    const id1 = lista.cadastros[0].id;
    let det = await ok(chamar(c.sec, `/api/comite/cadastros/${id1}`));
    assert.deepEqual([det.documentos.flatMap((s) => s.enviados).length, det.pode.enviar_assinatura, det.modelos_provisorios], [9, false, { proposta: true, vida: true }]);
    const arq = det.documentos[0].enviados[0];
    const baixado = await chamar(c.sec, `/api/comite/cadastros/${id1}/arquivos/${arq.id}`);
    assert.deepEqual([baixado.status, baixado.json.equals(PDF)], [200, true]);
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${id1}/autentique/enviar`, {})).status, 409, 'Autentique desligado');

    // Recuperar o link: sempre a mesma resposta; o e-mail só vai para o endereço do cadastro.
    assert.equal((await chamar(null, '/api/publico/cadastro-recuperar', { documento: '123', email: 'maria@corretora.test' })).status, 422);
    await ok(chamar(null, '/api/publico/cadastro-recuperar', { documento: '529.982.247-25', email: 'outra@pessoa.test' }));
    await despachar();
    assert.equal(enviadosPorEmail.length, 1, 'e-mail que não é do cadastro não recebe nada');
    await ok(chamar(null, '/api/publico/cadastro-recuperar', { documento: '52998224725', email: 'MARIA@corretora.test' }));
    await despachar();
    assert.deepEqual([enviadosPorEmail.length, enviadosPorEmail[1].to, /^Seu link do cadastro/.test(enviadosPorEmail[1].subject)], [2, ['maria@corretora.test'], true]);
    assert.ok(enviadosPorEmail[1].text.includes(t));

    // Pendência de documentos: a secretaria pede, o corretor recebe e anexa só o que foi pedido.
    const pendUrl = `/api/comite/cadastros/${id1}/pendencia`;
    assert.equal((await chamar(c.cons1, pendUrl, { slots: ['titular_rg'], texto: 'O RG está cortado, envie inteiro.' })).status, 403);
    assert.equal((await chamar(c.sec, pendUrl, { slots: [], texto: 'O RG está cortado, envie inteiro.' })).status, 422, 'marque ao menos um documento');
    assert.equal((await chamar(c.sec, pendUrl, { slots: ['titular_rg'], texto: 'curto' })).status, 422);
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/pendencia', { ativo: false }, 'PUT'));
    assert.equal((await chamar(c.sec, pendUrl, { slots: ['titular_rg'], texto: 'O RG está cortado, envie inteiro.' })).status, 409, 'e-mail desligado em Comunicação');
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/pendencia', { ativo: true }, 'PUT'));
    await ok(chamar(c.sec, pendUrl, { slots: ['titular_rg', 'nao_existe'], texto: 'O RG está cortado, envie inteiro.' }));
    await despachar();
    assert.equal(enviadosPorEmail.length, 3);
    assert.match(enviadosPorEmail[2].subject, /^Precisamos de um ajuste nos documentos · CAD-001/);
    assert.ok(enviadosPorEmail[2].text.includes('O RG está cortado, envie inteiro.') && /Titular · /.test(enviadosPorEmail[2].text), 'o e-mail traz o texto e o documento pedido');
    p = await ok(chamar(null, url));
    assert.equal(p.pendencia.texto, 'O RG está cortado, envie inteiro.');
    assert.deepEqual(p.documentos.filter((s) => s.pendente).map((s) => s.chave), ['titular_rg']);
    assert.equal((await enviar(t, 'titular_cpf', 'cpf-novo.pdf', PDF)).status, 409, 'só aceita o que foi pedido');
    assert.equal((await chamar(null, `${url}/pendencia/responder`, {})).status, 422, 'precisa anexar o documento pedido');
    await ok(enviar(t, 'titular_rg', 'rg-inteiro.pdf', PDF));
    p = await ok(chamar(null, `${url}/pendencia/responder`, {}));
    assert.equal(p.pendencia, null);
    assert.equal((await chamar(null, `${url}/pendencia/responder`, {})).status, 409, 'já respondida');
    det = await ok(chamar(c.sec, `/api/comite/cadastros/${id1}`));
    assert.deepEqual([det.pendencia.aberta, det.documentos.find((s) => s.chave === 'titular_rg').enviados.map((f) => f.nome)], [false, ['rg-inteiro.pdf']]);
    assert.equal(det.emails.enviados.filter((m) => m.status === 'enviado').length, 3, 'a ficha mostra os e-mails enviados');

    // Autentique em modo teste: o documento sai como sandbox, o teste conclui e nada vai ao Comitê.
    Object.assign(process.env, { AUTENTIQUE_URL: `http://localhost:${lado.address().port}/graphql`, AUTENTIQUE_TOKEN: 'token-falso-de-teste' });
    await ok(chamar(c.sec, `/api/comite/cadastros/${id1}/autentique/enviar`, {}));
    const envio = falso.pedidos.find((x) => x.query.includes('createDocument'));
    assert.equal(envio.variables.sandbox, true);
    assert.deepEqual(envio.variables.signers, [{ email: 'maria@corretora.test', action: 'SIGN' }]);
    assert.deepEqual(envio.arquivo.equals(pacote.json), true, 'o Autentique recebe exatamente o pacote que o corretor vê');
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${id1}/autentique/enviar`, {})).status, 409, 'não envia duas vezes');
    p = await ok(chamar(null, url));
    assert.deepEqual([p.situacao, p.assinatura.via, p.assinatura.teste, p.assinatura.assinou], ['assinatura', 'autentique', true, false]);
    const primeiro = [...falso.docs.values()][0];
    primeiro.signatures[0].viewed = { ip: '203.0.113.9', created_at: '2026-12-02T12:00:00.000000Z' };
    await ok(chamar(c.sec, `/api/comite/cadastros/${id1}/autentique/atualizar`, {}));
    assert.equal((await ok(chamar(null, url))).assinatura.visto, true);
    primeiro.signatures[0].signed = { ip: '203.0.113.9', created_at: '2026-12-02T12:05:00.000000Z' };
    await ok(chamar(c.sec, `/api/comite/cadastros/${id1}/autentique/atualizar`, {}));
    det = await ok(chamar(c.sec, `/api/comite/cadastros/${id1}`));
    assert.deepEqual([det.situacao, det.autentique.teste_concluido, det.demanda], ['assinatura', true, null], 'assinatura de teste não vale');

    // Modo real: refaz o envio, o webhook avisa e a demanda de filiação nasce com tudo anexado.
    process.env.AUTENTIQUE_SANDBOX = '0';
    process.env.AUTENTIQUE_WEBHOOK_SECRET = 'segredo-de-teste';
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${id1}/autentique/atualizar`, {})).status, 200);
    await ok(chamar(c.sec, `/api/comite/cadastros/${id1}/autentique/enviar`, { refazer: true }));
    assert.equal(primeiro.apagado, true, 'o documento de teste foi apagado no Autentique');
    const real = [...falso.docs.values()].at(-1);
    assert.equal(falso.pedidos.filter((x) => x.query.includes('createDocument')).at(-1).variables.sandbox, false);
    real.signatures[0].signed = { ip: '203.0.113.9', created_at: '2026-12-02T13:00:00.000000Z' };
    real.finalizado = true;
    const aviso = JSON.stringify({ event: { type: 'document.finished', data: { object: 'document', id: real.id } } });
    const r = await fetch(`${base}/api/autentique/webhook`, { method: 'POST', body: aviso, headers: { 'Content-Type': 'application/json', 'X-Autentique-Signature': crypto.createHmac('sha256', 'segredo-de-teste').update(aviso).digest('hex') } });
    assert.equal(r.status, 200);
    assert.ok(await esperar(async () => (await ok(chamar(c.sec, `/api/comite/cadastros/${id1}`))).situacao === 'no_comite'), 'assinado: cai na esteira do Comitê');
    det = await ok(chamar(c.sec, `/api/comite/cadastros/${id1}`));
    assert.equal(det.levado_por, 'Autentique');
    const demanda = await ok(chamar(c.pres, `/api/comite/demandas/${det.demanda.id}`));
    assert.deepEqual([demanda.tipo, demanda.solicitante, demanda.documento, demanda.situacao], ['filiacao', 'Maria Aparecida Souza', '52998224725', 'aberta']);
    assert.equal(demanda.documentos.length, 10, 'pacote assinado + 9 documentos do corretor');
    assert.match(demanda.documentos[0].nome, /Formulários assinados\.pdf$/);
    assert.ok(demanda.documentos.some((d) => d.nome === 'Titular - Foto 3x4.png'));
    assert.equal(demanda.documentos.filter((d) => /^Filhos - RG, CPF ou certidão de nascimento [12]\.(pdf|jpg)$/.test(d.nome)).length, 2, 'cada arquivo dos filhos tem o seu número');
    assert.ok(demanda.voto, 'a filiação entra na votação dos membros');
    p = await ok(chamar(null, url));
    assert.equal(p.situacao, 'no_comite');
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${id1}`, null, 'DELETE')).status, 409, 'o que está no Comitê fica');
    assert.equal((await chamar(null, '/api/publico/cadastro', dadosPf)).status, 409, 'demanda aberta: não abre outro pedido');
    const lido = await chamar(c.pres, `/api/comite/documentos/${demanda.documentos[0].id}`);
    assert.deepEqual([lido.status, lido.json.equals(PDF_ASSINADO)], [200, true], 'o arquivo assinado fica na demanda');
    // Chegou ao Comitê: sai o e-mail de pedido em análise; os de assinatura saíram quando a secretaria enviou.
    await despachar();
    assert.equal(assuntos().filter((a) => /^Formulário para assinar/.test(a)).length, 2, 'envio em teste e reenvio em modo real');
    assert.equal(assuntos().filter((a) => /^Pedido em análise no Comitê de Ética/.test(a)).length, 1);
    // Pendência com o pedido já no Comitê: o arquivo novo entra como peça da demanda, sem apagar o antigo.
    await ok(chamar(c.sec, pendUrl, { slots: ['titular_endereco'], texto: 'O comprovante de endereço está vencido.' }));
    await despachar();
    await ok(enviar(t, 'titular_endereco', 'conta-nova.pdf', PDF));
    await ok(chamar(null, `${url}/pendencia/responder`, {}));
    const comReenvio = await ok(chamar(c.pres, `/api/comite/demandas/${det.demanda.id}`));
    assert.equal(comReenvio.documentos.length, 11);
    assert.match(comReenvio.documentos.at(-1).nome, /^Titular - .*\(reenvio\)\.pdf$/);
    // Aprovação: só com parecer favorável; reprovação e ressalva não geram e-mail nenhum.
    const aprovar = `/api/comite/cadastros/${id1}/avisar-aprovacao`;
    assert.equal((await chamar(c.sec, aprovar, {})).status, 409, 'sem parecer não há aviso');
    await q(`update comite_demandas set parecer = 'desfavoravel', situacao = 'concluida' where id = $1`, [det.demanda.id]);
    assert.equal((await chamar(c.sec, aprovar, {})).status, 409, 'parecer desfavorável: nada é enviado');
    await q(`update comite_demandas set parecer = 'favoravel' where id = $1`, [det.demanda.id]);
    assert.equal((await chamar(c.cons1, aprovar, {})).status, 403);
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/aprovado', { ativo: false }, 'PUT'));
    assert.equal((await chamar(c.sec, aprovar, {})).status, 409, 'e-mail de aprovação desligado');
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/aprovado', { ativo: true }, 'PUT'));
    det = await ok(chamar(c.sec, `/api/comite/cadastros/${id1}`));
    assert.equal(det.aprovacao.favoravel, true);
    const antes = enviadosPorEmail.length;
    await ok(chamar(c.sec, aprovar, {}));
    await despachar();
    assert.equal(enviadosPorEmail.length, antes + 1);
    assert.match(enviadosPorEmail.at(-1).subject, /^Seu pedido de filiação foi aprovado · CAD-001/);
    assert.equal((await chamar(c.sec, aprovar, {})).status, 409, 'já avisado');
    assert.equal(enviadosPorEmail.filter((m) => /rovad/.test(m.subject)).length, 1);

    // Comunicação › Filiação: liga/desliga, texto editável, prévia e teste (só o administrador).
    assert.equal((await chamar(c.sec, '/api/comunicacao/filiacao')).status, 403);
    let cfg = await ok(chamar(c.admin, '/api/comunicacao/filiacao'));
    assert.deepEqual(cfg.emails.map((e) => e.tipo), ['recebido', 'assinatura', 'analise', 'pendencia', 'aprovado', 'acesso', 'lembrete']);
    assert.equal(cfg.emails.every((e) => e.ativo === (e.tipo !== 'lembrete') && !e.editado), true, 'só o lembrete vem desligado');
    assert.ok(cfg.recentes.length >= 5);
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/recebido', { assunto: 'Chegou! Protocolo {protocolo}', intro: 'Olá, {primeiro_nome}. Anotamos tudo.' }, 'PUT'));
    cfg = await ok(chamar(c.admin, '/api/comunicacao/filiacao'));
    assert.equal(cfg.emails[0].editado, true);
    const previa = await ok(chamar(c.admin, '/api/comunicacao/filiacao/recebido/previa', { titulo: 'Outro título para {nome}' }));
    assert.equal(previa.assunto, 'Chegou! Protocolo CAD-001/2026');
    assert.ok(previa.html.includes('Olá, Maria. Anotamos tudo.') && previa.html.includes('Outro título para Maria Aparecida Souza'));
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/recebido', { ativo: false }, 'PUT'));
    assert.equal(await cadEmail.enfileirar(id1, 'recebido', 'x'), false, 'desligado não entra na fila');
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/recebido', { ativo: true, assunto: '', titulo: '', intro: '' }, 'PUT'));
    assert.equal((await ok(chamar(c.admin, '/api/comunicacao/filiacao'))).emails[0].editado, false, 'voltou ao texto padrão');
    const teste = await ok(chamar(c.admin, '/api/comunicacao/filiacao/aprovado/teste', {}));
    assert.equal(teste.para, 'admin@teste.local');
    assert.match(enviadosPorEmail.at(-1).subject, /^\[TESTE\] /);
    assert.equal((await chamar(c.admin, '/api/comunicacao/filiacao/inexistente', { ativo: false }, 'PUT')).status, 404);

    // Cadastro incompleto: vem desligado; ligado, sai um lembrete por pedido, 3 dias depois e em horário comercial.
    const doLembrete = async () => (await ok(chamar(c.admin, '/api/comunicacao/filiacao'))).emails.find((e) => e.tipo === 'lembrete');
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/lembrete', { titulo: 'Falta pouco para enviar' }, 'PUT'));
    assert.equal((await doLembrete()).ativo, false, 'editar o texto não liga');
    const meioDia = new Date();
    meioDia.setUTCHours(15, 0, 0, 0); // 12h em Goiânia
    const rascunho = async (seq, dias) => (await q(
      `insert into comite_cadastros (numero, ano, seq, token, tipo, nome, documento, email, telefone, dados, aceite_em, criado_em)
       values ($1, 2026, $2, $3, 'pf', 'Pessoa Que Parou', $4, $5, '62999990000', '{}', now(), $6) returning id`,
      [`CAD-${seq}/2026`, seq, `token-de-rascunho-numero-${seq}`, `000000${seq}00`, `parou${seq}@teste.local`, new Date(meioDia - dias * 864e5).toISOString()],
    ))[0].id;
    const [parado, recente] = [await rascunho(901, 4), await rascunho(902, 2)];
    assert.equal(await cadEmail.lembrarIncompletos(meioDia), 0, 'desligado');
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${parado}/lembrete`, {})).status, 409, 'desligado também para a secretaria');
    await ok(chamar(c.admin, '/api/comunicacao/filiacao/lembrete', { ativo: true }, 'PUT'));
    assert.equal(await cadEmail.lembrarIncompletos(new Date(meioDia - 4 * 3600e3)), 0, '8h: fora do horário');
    assert.equal(await cadEmail.lembrarIncompletos(meioDia), 1, 'só o que está parado há 3 dias');
    assert.equal(await cadEmail.lembrarIncompletos(meioDia), 0, 'um por pedido');
    await despachar();
    const lembrete = enviadosPorEmail.at(-1);
    assert.deepEqual([lembrete.to, lembrete.subject], [['parou901@teste.local'], 'Falta enviar o seu pedido de filiação · CAD-901/2026']);
    assert.ok(lembrete.text.includes('token-de-rascunho-numero-901') && !lembrete.text.includes('Protocolo:') && lembrete.html.includes('começou um pedido'));
    // Pela ficha: no máximo um por dia, só pela secretaria e só para quem não enviou.
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${parado}/lembrete`, {})).status, 409, 'acabou de sair');
    assert.equal((await chamar(c.cons1, `/api/comite/cadastros/${recente}/lembrete`, {})).status, 403);
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${id1}/lembrete`, {})).status, 409, 'pedido já enviado');
    await ok(chamar(c.sec, `/api/comite/cadastros/${recente}/lembrete`, {}));
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${recente}/lembrete`, {})).status, 409);
    await despachar();
    assert.deepEqual(enviadosPorEmail.at(-1).to, ['parou902@teste.local']);
    await q('delete from comite_cadastros where id in ($1, $2)', [parado, recente]);
    delete process.env.AUTENTIQUE_WEBHOOK_SECRET;
    for (const k of ['AUTENTIQUE_URL', 'AUTENTIQUE_TOKEN', 'AUTENTIQUE_SANDBOX']) delete process.env[k];
    for (const k of ['RESEND_API_KEY', 'EMAIL_REMETENTE', 'URL_PUBLICA', 'EMAIL_AUTOMATICO']) delete process.env[k];

    // Pessoa jurídica, sem Autentique: a secretaria leva ao Comitê dizendo como conferiu a assinatura.
    const outro = { nome: 'Paulo Roberto Dias', cpf: '529.982.247-25' };
    const dadosPj = { tipo: 'pj', aceite: true, socios: [outro, { nome: '', cpf: '' }], nome: 'Corretora Cerrado Seguros Ltda', nome_fantasia: 'Cerrado Seguros', documento: '11222333000181', susep: '200300400', telefone: '6233334444', email: 'contato@cerrado.test', endereco: 'Av. Goiás, 500, Centro', cidade: 'Goiânia', uf: 'GO', titular_nome: 'Carlos Eduardo Lima', titular_cpf: '11144477735', rt_nome: 'Fernanda Lima Pires', rt_cpf: '39053344705', tem_conjuge: false, tem_filhos: false };
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPj, titular_cpf: '12345678900' })).status, 422);
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPj, documento: '11222333000182' })).status, 422, 'CNPJ inválido');
    // Demais sócios: nome e CPF de cada um, sem repetir o titular nem entre si.
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPj, socios: [{ nome: 'Fulano', cpf: '' }] })).status, 422, 'sócio sem CPF');
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPj, socios: [{ ...outro, cpf: '111.444.777-35' }] })).status, 422, 'repete o titular');
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPj, socios: [outro, outro] })).status, 422, 'repete entre si');
    assert.equal((await chamar(null, '/api/publico/cadastro', { ...dadosPj, socios: Array.from({ length: 31 }, () => outro) })).status, 422);
    const receita = await ok(chamar(null, '/api/publico/cadastro-cnpj/11222333000181'));
    assert.deepEqual([receita.rua, receita.bairro, receita.cep, receita.telefone, receita.email, receita.socios.map((x) => x.nome)],
      ['AVENIDA GOIAS, 500', 'CENTRO', '74005010', '6233334444', 'contato@cerrado.test', ['CARLOS EDUARDO LIMA', 'FERNANDA LIMA PIRES']]);
    assert.equal((await chamar(null, '/api/publico/cadastro-cnpj/11222333000182')).status, 422);
    assert.equal((await chamar(null, '/api/publico/cadastro-cnpj/11444777000161')).status, 404, 'CNPJ que a Receita não conhece');
    // SUSEP de mentira: a empresa (CNPJ), uma pessoa (CPF mascarado, como a SUSEP devolve) e uma pessoa com registro suspenso.
    const regSusep = (cpfCnpj, protocolo, nome, situacao) => ({ corretorId: 'x', cpfCnpj, protocolo, nome, recadastrado: true, situacao, produtos: 'Seguros de Danos, Seguros de Pessoas' });
    susep.trocarBusca(async (url) => {
      const doc = url.split('cpfCnpj=')[1];
      const registros = doc === '11222333000181' ? [regSusep(doc, '200300400', 'CORRETORA CERRADO SEGUROS LTDA', 'Ativo')]
        : doc === '52998224725' ? [regSusep('***982247**', '100200300', 'MARIA APARECIDA SOUZA', 'Ativo')]
        : doc === '11144477735' ? [regSusep('***444777**', '300400500', 'JOAO SUSPENSO', 'Cancelado')]
        : doc === '39053344705' ? [regSusep('***999999**', '999', 'OUTRA PESSOA', 'Ativo')] : [];
      return { ok: true, status: 200, json: async () => ({ retorno: { registros } }) };
    });
    assert.deepEqual(await ok(chamar(null, '/api/publico/cadastro-susep/11222333000181')),
      { found: true, numero: '200300400', situacao: 'Ativo', ativo: true, produtos: 'Seguros de Danos, Seguros de Pessoas', nome: 'CORRETORA CERRADO SEGUROS LTDA' });
    const porCpf = await ok(chamar(null, '/api/publico/cadastro-susep/529.982.247-25'));
    assert.deepEqual([porCpf.found, porCpf.numero, porCpf.nome, porCpf.ativo], [true, '100200300', 'MARIA APARECIDA SOUZA', true]);
    assert.equal((await ok(chamar(null, '/api/publico/cadastro-susep/11144477735'))).ativo, false, 'registro que não está ativo');
    assert.equal((await ok(chamar(null, '/api/publico/cadastro-susep/39053344705'))).found, false, 'CPF mascarado que não bate com o digitado');
    assert.equal((await ok(chamar(null, '/api/publico/cadastro-susep/11444777000161'))).found, false, 'sem registro na SUSEP');
    assert.equal((await chamar(null, '/api/publico/cadastro-susep/12345678900')).status, 422, 'CPF inválido');
    susep.trocarBusca(async () => { throw new Error('fora do ar'); });
    assert.equal((await chamar(null, '/api/publico/cadastro-susep/52998224725')).status, 502, 'SUSEP fora do ar: preenche à mão');
    const pj = await ok(chamar(null, '/api/publico/cadastro', dadosPj));
    const [{ dados: gravados }] = await q('select dados from comite_cadastros order by id desc limit 1');
    assert.deepEqual((typeof gravados === 'string' ? JSON.parse(gravados) : gravados).socios, [{ nome: 'Paulo Roberto Dias', cpf: '52998224725' }], 'a linha vazia some, o sócio fica guardado');
    assert.match(pj.numero, /^CAD-002\//);
    const urlPj = `/api/publico/cadastro/${pj.token}`;
    p = await ok(chamar(null, urlPj));
    assert.deepEqual(p.documentos.map((s) => s.chave), ['contrato_social', 'titular_rg', 'titular_cpf', 'titular_endereco', 'titular_foto', 'rt_foto']);
    for (const [slot, nome, corpo] of [['contrato_social', 'contrato.pdf', PDF], ['titular_rg', 'rg.jpg', JPG], ['titular_cpf', 'cpf.pdf', PDF], ['titular_endereco', 'luz.pdf', PDF], ['titular_foto', 'foto.jpg', JPG], ['rt_foto', 'foto-rt.png', PNG]]) await ok(enviar(pj.token, slot, nome, corpo));
    p = await ok(chamar(null, `${urlPj}/finalizar`, {}));
    assert.equal(p.situacao, 'enviado');
    const idPj = (await ok(chamar(c.sec, '/api/comite/cadastros'))).cadastros.find((x) => x.numero === pj.numero).id;
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${idPj}/enviar-ao-comite`, { motivo: 'curto' })).status, 422);
    const levado = await ok(chamar(c.sec, `/api/comite/cadastros/${idPj}/enviar-ao-comite`, { motivo: 'Assinado em papel e conferido pela secretaria' }));
    const demandaPj = await ok(chamar(c.pres, `/api/comite/demandas/${levado.demanda_id}`));
    assert.match(demandaPj.descricao, /SEM assinatura eletrônica/);
    assert.match(demandaPj.documentos[0].nome, /sem assinatura eletrônica/);
    assert.equal(demandaPj.documentos.length, 7);
    assert.equal((await chamar(c.sec, `/api/comite/cadastros/${idPj}/enviar-ao-comite`, { motivo: 'Assinado em papel e conferido pela secretaria' })).status, 409);

    // Cadastro que não terminou pode ser excluído pela secretaria, com os arquivos.
    const sobra = await ok(chamar(null, '/api/publico/cadastro', { ...dadosPf, documento: '11144477735', email: 'outro@corretora.test', tem_conjuge: false, tem_filhos: false }));
    await ok(enviar(sobra.token, 'titular_rg', 'rg.pdf', PDF));
    const idSobra = (await ok(chamar(c.sec, '/api/comite/cadastros'))).cadastros.find((x) => x.numero === sobra.numero).id;
    await ok(chamar(c.sec, `/api/comite/cadastros/${idSobra}`, null, 'DELETE'));
    assert.equal((await chamar(null, `/api/publico/cadastro/${sobra.token}`)).status, 404);
    assert.equal((await q('select count(*)::int as n from comite_cadastro_arquivos where cadastro_id = $1', [idSobra]))[0].n, 0);
    // Tudo fica no registro do Comitê.
    const registro = (await q("select acao from comite_registro where alvo like 'CAD-%'")).map((x) => x.acao).join('|');
    assert.match(registro, /recebeu o cadastro do corretor/);
    assert.match(registro, /abriu a demanda DEM-/);
  } finally {
    for (const k of ['AUTENTIQUE_URL', 'AUTENTIQUE_TOKEN', 'AUTENTIQUE_SANDBOX', 'AUTENTIQUE_WEBHOOK_SECRET']) delete process.env[k];
    lado.close();
  }
});

test('desligar membro corta o acesso, e a cópia de segurança leva o Comitê', async () => {
  assert.equal((await chamar(c.pres, `/api/comite/membros/${id.pres}`, { ativo: false })).status, 422, 'ninguém se desliga sozinho');
  await ok(chamar(c.pres, `/api/comite/membros/${id.sup}`, { ativo: false }));
  assert.equal((await chamar(c.sup, '/api/comite/painel')).status, 401);
  const copia = await exportar();
  assert.equal(copia.tabelas.comite_processos.length, 7);
  assert.equal(copia.tabelas.comite_pecas.length, 2);
  const [{ n: docs }] = await q('select count(*)::int as n from comite_documentos');
  assert.ok(copia.tabelas.comite_documentos.length === docs && docs >= 11 && copia.tabelas.comite_signatarios.length === 9);
  assert.equal(copia.tabelas.comite_cadastros.length, 2);
  assert.equal(copia.tabelas.comite_cadastro_arquivos.length, 15, 'os documentos do corretor vão na cópia');
  assert.equal(copia.tabelas.comite_demanda_votos.length, 3);
});

test('Comunicação é um módulo à parte: administrador ou quem ele marcar na Equipe', async () => {
  await ok(chamar(c.admin, '/api/equipe', { nome: 'Ana da Portaria', email: 'ana@teste.local', senha: 'provisoria-1', papel: 'portaria' }));
  const [{ id: ana }] = await q("select id from usuarios where email = 'ana@teste.local'");
  await q('update usuarios set trocar_senha = false where id = $1', [ana]);
  const cAna = await entrar('ana@teste.local', 'provisoria-1');
  const rotas = ['/api/whatsapp', '/api/comunicacao/filiacao'];

  // Sem a marca: nada de Comunicação, e /api/eu avisa a tela.
  assert.equal((await ok(chamar(cAna, '/api/eu'))).comunicacao, false);
  for (const r of rotas) assert.equal((await chamar(cAna, r)).status, 403, r);
  assert.equal((await chamar(cAna, '/api/equipe/' + ana + '/comunicacao', { ativo: true })).status, 403, 'só o administrador marca');

  // Marcada: entra nas rotas de e-mail e WhatsApp, mas não vira administradora do resto.
  await ok(chamar(c.admin, `/api/equipe/${ana}/comunicacao`, { ativo: true }));
  assert.equal((await ok(chamar(cAna, '/api/eu'))).comunicacao, true);
  for (const r of rotas) assert.equal((await chamar(cAna, r)).status, 200, r);
  assert.equal((await chamar(cAna, '/api/eventos')).status, 200, 'a tela de e-mails lista os eventos');
  assert.equal((await chamar(cAna, '/api/equipe')).status, 403);
  assert.equal((await chamar(cAna, '/api/comite/painel')).status, 403);
  assert.equal((await ok(chamar(c.admin, '/api/equipe'))).find((u) => u.id === ana).comunicacao, true);

  // Tirada a marca, o acesso acaba na hora. O administrador não precisa de marca.
  await ok(chamar(c.admin, `/api/equipe/${ana}/comunicacao`, { ativo: false }));
  assert.equal((await chamar(cAna, '/api/whatsapp')).status, 403);
  assert.equal((await ok(chamar(c.admin, '/api/eu'))).comunicacao, true);
  const [adm] = await q("select id from usuarios where papel = 'admin' limit 1");
  assert.equal((await chamar(c.admin, `/api/equipe/${adm.id}/comunicacao`, { ativo: true })).status, 422);
});

test('CNPJ: a fonte principal vem sem e-mail e telefone, e a OpenCNPJ completa', async () => {
  const responder = (corpo) => ({ ok: true, status: 200, json: async () => corpo });
  const base = { razao_social: 'MG GESTAO LTDA', descricao_situacao_cadastral: 'ATIVA', descricao_tipo_de_logradouro: 'RUA', logradouro: 'CENTRAL', numero: '1', municipio: 'GOIANIA', uf: 'GO', cep: '74000000' };
  cnpj.trocarBusca(async (url) => (url.includes('opencnpj')
    ? responder({ email: 'CONTATO@MGRISCOS.COM', telefones: [{ ddd: '62', numero: '96862769', is_fax: false }] })
    : responder({ ...base, email: null, ddd_telefone_1: '' })));
  try {
    const e = await cnpj.consultarCnpj('00000000000191');
    assert.deepEqual([e.email, e.telefone], ['contato@mgriscos.com', '6296862769']);
  } finally {
    cnpj.trocarBusca(async () => ({ ok: false, status: 500, json: async () => ({}) }));
  }
});

test('CEP: endereço pela BrasilAPI, reserva no ViaCEP e CEP que não existe', async () => {
  const r = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo });
  const chamadas = [];
  cepMod.trocarBusca(async (url) => {
    chamadas.push(new URL(url).host);
    if (url.includes('brasilapi')) return url.endsWith('74230010') ? r(200, { cep: '74230010', state: 'go', city: 'Goiânia', neighborhood: 'Setor Bueno', street: 'Rua T-30' })
      : url.endsWith('74000000') ? r(503) : r(404, {});
    return url.includes('74000000') ? r(200, { logradouro: 'Rua 1', bairro: 'Centro', localidade: 'Goiânia', uf: 'GO' }) : r(200, { erro: 'true' });
  });
  try {
    assert.deepEqual(await ok(chamar(null, '/api/publico/cadastro-cep/74230-010')), { found: true, cep: '74230010', rua: 'Rua T-30', bairro: 'Setor Bueno', cidade: 'Goiânia', uf: 'GO' });
    assert.deepEqual(chamadas, ['brasilapi.com.br']);
    const reserva = await ok(chamar(null, '/api/publico/cadastro-cep/74000000'));
    assert.deepEqual([reserva.found, reserva.rua, reserva.cidade], [true, 'Rua 1', 'Goiânia'], 'a primeira fonte caiu: vale a reserva');
    assert.deepEqual(await ok(chamar(null, '/api/publico/cadastro-cep/99999999')), { found: false });
    assert.equal((await chamar(null, '/api/publico/cadastro-cep/123')).status, 422);
    const antes = chamadas.length;
    await ok(chamar(null, '/api/publico/cadastro-cep/74230010'));
    assert.equal(chamadas.length, antes, 'a segunda consulta saiu do que estava guardado');
  } finally {
    cepMod.trocarBusca(async () => r(500));
  }
});
