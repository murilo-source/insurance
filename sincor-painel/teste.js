// Teste de ponta a ponta da API, usando o banco embutido em memória.
import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';

process.env.DADOS = 'memoria';
process.env.ADMIN_EMAIL = 'admin@teste.local';
process.env.ADMIN_SENHA = 'senha-de-teste';
const { subir } = await import('./server.js');
const servidor = await subir(0);
const base = `http://localhost:${servidor.address().port}`;
test.after(() => servidor.close());

let cookieSessao = '';
async function api(caminho, { method, body, raw, anonimo } = {}) {
  const r = await fetch(base + caminho, {
    method: method || (body || raw ? 'POST' : 'GET'),
    headers: {
      'Content-Type': raw ? 'application/octet-stream' : 'application/json',
      ...(anonimo ? {} : { Cookie: cookieSessao }),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const set = r.headers.get('set-cookie');
  if (set && set.startsWith('sessao=') && !set.startsWith('sessao=;')) cookieSessao = set.split(';')[0];
  const tipo = r.headers.get('content-type') || '';
  return { status: r.status, json: tipo.includes('json') ? await r.json() : await r.text() };
}

const ana = { nome: 'Ana Souza Lima', cpf: '529.982.247-25', telefone: '(62) 99999-1111', email: 'ana@x.com', consentimento: true };
const bruno = { nome: 'Bruno Alves Costa', cpf: '111.444.777-35', telefone: '62988882222', cnpj: '11.222.333/0001-81', consentimento: true };
const carla = { nome: 'Carla Dias Rocha', cpf: '123.456.789-09', telefone: '62977773333', consentimento: true };
const FOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';

test('login e proteção das rotas', async () => {
  assert.equal((await api('/api/eventos', { anonimo: true })).status, 401);
  assert.equal((await api('/api/login', { body: { email: 'admin@teste.local', senha: 'errada' } })).status, 401);
  assert.equal((await api('/api/login', { body: { email: 'admin@teste.local', senha: 'senha-de-teste' } })).status, 200);
  assert.equal((await api('/api/eu')).json.papel, 'admin');
});

test('importa associados de CSV, com CPF sem zeros e linha inválida', async () => {
  // Bruno entra pelo CNPJ da corretora; 00000000191 é um CPF válido que o Excel reduziria a "191".
  const csv = 'Nome;CPF/CNPJ;Tipo\nAna Souza Lima;529.982.247-25;Corretor\nCorretora do Bruno;11.222.333/0001-81;Parceiro\nZero à Esquerda;191;Corretor\nLinha Ruim;123;Corretor\n';
  const previa = await api('/api/associados/importar?arquivo=lista.csv', { raw: Buffer.from(csv) });
  assert.equal(previa.json.gravado, false);
  assert.equal(previa.json.validos, 3);
  assert.equal(previa.json.ignoradas, 1);
  assert.equal((await api('/api/associados')).json.ativos, 0);
  const r = await api('/api/associados/importar?arquivo=lista.csv&confirmar=1&substituir=1', { raw: Buffer.from(csv) });
  assert.equal(r.json.gravado, true);
  const lista = (await api('/api/associados')).json;
  assert.equal(lista.ativos, 3);
  assert.ok(lista.linhas.some((a) => a.documento === '00000000191'));
});

let aberto;
const tokens = {};
test('evento aberto: inscrição pública, duplicidade e convite com QR legível', async () => {
  aberto = (await api('/api/eventos', { body: { nome: 'Café com o Corretor', tipo: 'aberto', quando: '2026-12-10T19:00', local: 'Sede' } })).json;
  assert.equal(aberto.slug, 'cafe-com-o-corretor');
  for (const [k, p] of Object.entries({ ana, bruno, carla })) {
    const r = await api(`/api/publico/evento/${aberto.slug}/inscricao`, { body: p, anonimo: true });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    tokens[k] = r.json.token;
  }
  // Mesmo CPF e celular: recupera o convite. Mesmo CPF e outro celular: recusa.
  const repetido = await api(`/api/publico/evento/${aberto.slug}/inscricao`, { body: ana, anonimo: true });
  assert.equal(repetido.json.token, tokens.ana);
  const intruso = await api(`/api/publico/evento/${aberto.slug}/inscricao`, { body: { ...ana, telefone: '62900000000' }, anonimo: true });
  assert.equal(intruso.status, 409);
  const ruim = await api(`/api/publico/evento/${aberto.slug}/inscricao`, { body: { ...ana, cpf: '111.111.111-11' }, anonimo: true });
  assert.equal(ruim.status, 422);
  const semTermo = await api(`/api/publico/evento/${aberto.slug}/inscricao`, { body: { ...carla, cpf: '00000000191', consentimento: false }, anonimo: true });
  assert.equal(semTermo.status, 422);

  const convite = (await api(`/api/publico/convite/${tokens.ana}`, { anonimo: true })).json;
  assert.equal(convite.cpf, '***.982.247-**');
  assert.ok(convite.qr.includes('<svg'));

  // O QR gerado precisa ser lido pelo mesmo leitor que a portaria usa.
  const png = PNG.sync.read(await QRCode.toBuffer(`${base}/i/${tokens.ana}`, { margin: 2, scale: 6 }));
  const lido = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.equal(lido.data, `${base}/i/${tokens.ana}`);
});

test('portaria: check-in por QR, QR repetido e QR inválido', async () => {
  const v = (await api(`/api/eventos/${aberto.id}/verificar`, { body: { codigo: `${base}/i/${tokens.ana}` } })).json;
  assert.equal(v.situacao, 'ok');
  assert.equal(v.participante.associado_hoje, true);
  assert.equal((await api(`/api/participantes/${v.participante.id}/checkin`, { method: 'POST' })).status, 200);
  assert.equal((await api(`/api/participantes/${v.participante.id}/checkin`, { method: 'POST' })).status, 409);
  const denovo = (await api(`/api/eventos/${aberto.id}/verificar`, { body: { codigo: tokens.ana } })).json;
  assert.equal(denovo.situacao, 'usado');
  assert.equal((await api(`/api/eventos/${aberto.id}/verificar`, { body: { codigo: 'nao-existe' } })).json.situacao, 'invalido');

  // Bruno (associado pelo CNPJ) e Carla (não associada) também entram.
  for (const k of ['bruno', 'carla']) {
    const f = (await api(`/api/eventos/${aberto.id}/verificar`, { body: { codigo: tokens[k] } })).json;
    assert.equal(f.participante.associado_hoje, k === 'bruno');
    await api(`/api/participantes/${f.participante.id}/checkin`, { method: 'POST' });
  }
  const ev = (await api(`/api/eventos/${aberto.id}`)).json;
  assert.deepEqual([ev.inscritos, ev.presentes, ev.associados_presentes], [3, 3, 2]);
});

test('sorteio: exclusivo de associados nunca sai para não associado e ninguém ganha duas vezes', async () => {
  const antes = (await api(`/api/eventos/${aberto.id}/sorteios`)).json;
  assert.deepEqual(antes.elegiveis, { todos: 3, associados: 2 });
  const ganhadores = [];
  for (let i = 0; i < 2; i++) {
    const s = (await api(`/api/eventos/${aberto.id}/sorteios`, { body: { publico: 'associados', titulo: `Prêmio ${i}` } })).json;
    assert.notEqual(s.ganhador.nome, carla.nome);
    ganhadores.push(s.ganhador.nome);
  }
  assert.equal(new Set(ganhadores).size, 2);
  const esgotado = await api(`/api/eventos/${aberto.id}/sorteios`, { body: { publico: 'associados' } });
  assert.equal(esgotado.status, 409);
  const geral = (await api(`/api/eventos/${aberto.id}/sorteios`, { body: { publico: 'todos', titulo: 'Geral' } })).json;
  assert.equal(geral.ganhador.nome, carla.nome);
  assert.equal((await api(`/api/eventos/${aberto.id}/sorteios`, { body: { publico: 'todos' } })).status, 409);
  const depois = (await api(`/api/eventos/${aberto.id}/sorteios`)).json;
  assert.equal(depois.historico.length, 3);
});

test('ingresso nominal: trava de associado, selfie, uso único e repasse', async () => {
  const ev = (await api('/api/eventos', { body: { nome: 'Jantar do Corretor', tipo: 'ingresso' } })).json;
  // Inscrição pública não vale para evento com ingresso.
  assert.equal((await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: ana, anonimo: true })).status, 403);

  const comprador = { nome: 'Ana Souza Lima', cpf: ana.cpf };
  // Ana (associada) tenta comprar ingresso de associado no nome da Carla (não associada): bloqueado.
  const fraude = await api(`/api/eventos/${ev.id}/ingressos`, { body: { titular: carla, comprador, categoria: 'associado' } });
  assert.equal(fraude.status, 422);
  // Como preço cheio, pode.
  const cheio = await api(`/api/eventos/${ev.id}/ingressos`, { body: { titular: carla, comprador, categoria: 'nao_associado' } });
  assert.equal(cheio.status, 200);
  const venda = (await api(`/api/eventos/${ev.id}/ingressos`, { body: { titular: ana, comprador, categoria: 'associado' } })).json;
  const token = venda.participante.token;

  // Sem selfie o QR não aparece.
  let convite = (await api(`/api/publico/convite/${token}`, { anonimo: true })).json;
  assert.equal(convite.precisa_foto, true);
  assert.equal(convite.qr, null);
  assert.equal((await api(`/api/publico/convite/${token}/foto`, { body: { foto: 'data:text/html;base64,AAAA', consentimento: true }, anonimo: true })).status, 422);
  assert.equal((await api(`/api/publico/convite/${token}/foto`, { body: { foto: FOTO, consentimento: true }, anonimo: true })).status, 200);
  // A selfie não pode ser trocada pelo titular.
  assert.equal((await api(`/api/publico/convite/${token}/foto`, { body: { foto: FOTO, consentimento: true }, anonimo: true })).status, 409);
  convite = (await api(`/api/publico/convite/${token}`, { anonimo: true })).json;
  assert.ok(convite.qr);

  // QR de um evento não entra em outro.
  assert.equal((await api(`/api/eventos/${aberto.id}/verificar`, { body: { codigo: token } })).json.situacao, 'invalido');
  const ficha = (await api(`/api/eventos/${ev.id}/verificar`, { body: { codigo: token } })).json;
  assert.equal(ficha.situacao, 'ok');
  assert.equal(ficha.participante.foto, FOTO);
  assert.equal(ficha.participante.comprador_nome, 'Ana Souza Lima');

  // Repasse para não associado só como preço cheio; o QR antigo morre.
  const id = venda.participante.id;
  const dani = { nome: 'Daniela Reis Prado', cpf: '935.411.347-80', telefone: '62966664444' };
  assert.equal((await api(`/api/participantes/${id}/transferir`, { body: { titular: dani } })).status, 422);
  const repasse = await api(`/api/participantes/${id}/transferir`, { body: { titular: dani, categoria: 'nao_associado', motivo: 'Não pode ir' } });
  assert.equal(repasse.status, 200);
  assert.notEqual(repasse.json.participante.token, token);
  assert.equal(repasse.json.participante.tem_foto, false);
  assert.equal((await api(`/api/eventos/${ev.id}/verificar`, { body: { codigo: token } })).json.situacao, 'invalido');
  assert.equal((await api(`/api/publico/convite/${token}`, { anonimo: true })).status, 404);
  const detalhe = (await api(`/api/participantes/${id}`)).json;
  assert.equal(detalhe.transferencias.length, 1);
  assert.equal(detalhe.situacao, 'atencao'); // sem selfie ainda

  // Entrada: usa uma vez; depois não pode mais repassar.
  await api(`/api/publico/convite/${repasse.json.participante.token}/foto`, { body: { foto: FOTO, consentimento: true }, anonimo: true });
  assert.equal((await api(`/api/participantes/${id}/checkin`, { method: 'POST' })).status, 200);
  assert.equal((await api(`/api/participantes/${id}/transferir`, { body: { titular: bruno, categoria: 'associado' } })).status, 409);

  // Associado que sai da lista depois da compra gera alerta na portaria.
  const vendaBruno = (await api(`/api/eventos/${ev.id}/ingressos`, { body: { titular: bruno, comprador: { nome: 'Bruno Alves Costa' }, categoria: 'associado' } })).json;
  const semBruno = 'Nome;CPF\nAna Souza Lima;529.982.247-25\n';
  await api('/api/associados/importar?arquivo=l.csv&confirmar=1&substituir=1', { raw: Buffer.from(semBruno) });
  const alerta = (await api(`/api/eventos/${ev.id}/verificar`, { body: { id: vendaBruno.participante.id } })).json;
  assert.equal(alerta.situacao, 'atencao');
  assert.ok(alerta.alertas.some((a) => a.includes('não consta mais')));

  const csv = (await api(`/api/eventos/${ev.id}/exportar.csv`)).json;
  assert.ok(csv.includes('Daniela Reis Prado'));
});

test('usuário de portaria confere e dá entrada, mas não sorteia nem vende', async () => {
  await api('/api/equipe', { body: { nome: 'Recepção Um', email: 'porta@teste.local', senha: 'portaria123', papel: 'portaria' } });
  const adminCookie = cookieSessao;
  await api('/api/login', { body: { email: 'porta@teste.local', senha: 'portaria123' } });
  assert.equal((await api(`/api/eventos/${aberto.id}/participantes?busca=ana`)).json.length, 1);
  assert.equal((await api(`/api/eventos/${aberto.id}/sorteios`, { body: { publico: 'todos' } })).status, 403);
  assert.equal((await api('/api/associados')).status, 403);
  assert.equal((await api('/api/logout', { method: 'POST' })).status, 200);
  assert.equal((await api('/api/eu')).status, 401);
  cookieSessao = adminCookie;
  assert.equal((await api('/api/eu')).status, 200);
});
