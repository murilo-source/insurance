// Teste de ponta a ponta da API, usando o banco embutido em memória.
import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';

process.env.DADOS = 'memoria';
process.env.EMAIL_AUTOMATICO = '0';
process.env.WHATS_AUTOMATICO = '0';
process.env.ADMIN_EMAIL = 'admin@teste.local';
process.env.ADMIN_SENHA = 'senha-de-teste';
const { subir } = await import('./server.js');
const db = await import('./db.js');
const servidor = await subir(0);
const base = `http://localhost:${servidor.address().port}`;
test.after(() => servidor.close());

let cookieSessao = '';
async function api(caminho, { method, body, raw, anonimo, cookie } = {}) {
  const r = await fetch(base + caminho, {
    method: method || (body || raw ? 'POST' : 'GET'),
    headers: {
      'Content-Type': raw ? 'application/octet-stream' : 'application/json',
      ...(cookie ? { Cookie: cookie } : anonimo ? {} : { Cookie: cookieSessao }),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const set = r.headers.get('set-cookie');
  if (set && set.startsWith('sessao=') && !set.startsWith('sessao=;')) cookieSessao = set.split(';')[0];
  const tipo = r.headers.get('content-type') || '';
  return { status: r.status, json: tipo.includes('json') ? await r.json() : await r.text(), cookie: set ? set.split(';')[0] : '' };
}

// E-mail e corretora são obrigatórios em toda inscrição e emissão.
const pessoa = (d) => ({ email: `p${d.cpf.replace(/\D/g, '')}@x.com`, empresa: 'Corretora Teste', ...d });
const ana = pessoa({ nome: 'Ana Souza Lima', cpf: '529.982.247-25', telefone: '(62) 99999-1111', email: 'ana@x.com', consentimento: true });
const bruno = pessoa({ nome: 'Bruno Alves Costa', cpf: '111.444.777-35', telefone: '62988882222', cnpj: '11.222.333/0001-81', consentimento: true });
const carla = pessoa({ nome: 'Carla Dias Rocha', cpf: '123.456.789-09', telefone: '62977773333', consentimento: true });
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
  for (const falta of [{ email: '' }, { empresa: '' }, { email: 'sem-arroba' }, { email: 'a@b.com,c@d.com' }]) {
    const r = await api(`/api/publico/evento/${aberto.slug}/inscricao`, { body: { ...carla, cpf: '00000000191', ...falta }, anonimo: true });
    assert.equal(r.status, 422, JSON.stringify(falta));
  }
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

test('ingresso nominal: cota por associação (PF e PJ), acompanhantes, selfie, uso único e repasse', async () => {
  // Lista: Ana associada na PF; a corretora do Bruno associada na PJ.
  await api('/api/associados/importar?arquivo=l.csv&confirmar=1&substituir=1', {
    raw: Buffer.from('Nome;CPF/CNPJ\nAna Souza Lima;529.982.247-25\nCorretora do Bruno;11.222.333/0001-81\n'),
  });
  const CNPJ = '11222333000181';
  const ev = (await api('/api/eventos', { body: { nome: 'Jantar do Corretor', tipo: 'ingresso', cota_associado: 2 } })).json;
  assert.equal(ev.cota_associado, 2);
  // Inscrição pública não vale para evento com ingresso.
  assert.equal((await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: ana, anonimo: true })).status, 403);

  const comprador = { nome: 'Ana Souza Lima', cpf: ana.cpf };
  const vender = (titular, extra) => api(`/api/eventos/${ev.id}/ingressos`, { body: { titular, comprador, categoria: 'associado', ...extra } });
  const dani = pessoa({ nome: 'Daniela Reis Prado', cpf: '935.411.347-80', telefone: '62966664444' });
  const eva = pessoa({ nome: 'Eva Martins Sá', cpf: '000.000.001-91', telefone: '62955554444' });

  // Preço de associado exige dizer de qual associação sai a cota, e ela precisa estar na lista.
  assert.equal((await vender(carla, {})).status, 422);
  assert.equal((await vender(carla, { associacao: carla.cpf })).status, 422);
  // Carla não é a Ana: só entra na cota da Ana como acompanhante.
  assert.equal((await vender(carla, { associacao: ana.cpf })).status, 422);
  const venda = (await vender(ana, { associacao: ana.cpf })).json;
  assert.equal(venda.participante.acompanhante, false);
  const acomp = await vender(carla, { associacao: ana.cpf, acompanhante: true });
  assert.equal(acomp.status, 200);
  assert.equal(acomp.json.participante.associacao_nome, 'Ana Souza Lima');
  // Cota da PF esgotada (2 de 2)...
  const estouro = await vender(dani, { associacao: ana.cpf, acompanhante: true });
  assert.equal(estouro.status, 422);
  assert.match(estouro.json.erro, /2 de 2/);
  // ...mas a cota da PJ é outra, e também tem limite.
  assert.equal((await vender(dani, { associacao: CNPJ, acompanhante: true })).status, 200);
  const vendaBruno = (await vender(bruno, { associacao: CNPJ })).json;
  assert.equal((await vender(eva, { associacao: CNPJ, acompanhante: true })).status, 422);
  const cota = (await api(`/api/eventos/${ev.id}/cota?doc=${CNPJ}`)).json;
  assert.deepEqual([cota.associado, cota.usados, cota.cota, cota.tem_proprio], [true, 2, 2, true]);
  // Fora da cota, só como preço cheio.
  assert.equal((await api(`/api/eventos/${ev.id}/ingressos`, { body: { titular: eva, comprador, categoria: 'nao_associado' } })).status, 200);

  // Sem selfie o QR não aparece.
  const token = venda.participante.token;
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

  // Repasse: continua na cota da Ana (como acompanhante), QR antigo morre, selfie zera.
  const id = venda.participante.id;
  const fabio = pessoa({ nome: 'Fábio Nunes Teles', cpf: '390.533.447-05', telefone: '62944443333' });
  const repasse = await api(`/api/participantes/${id}/transferir`, { body: { titular: fabio, motivo: 'Não pode ir' } });
  assert.equal(repasse.status, 200, JSON.stringify(repasse.json));
  assert.notEqual(repasse.json.participante.token, token);
  assert.equal(repasse.json.participante.tem_foto, false);
  assert.equal(repasse.json.participante.acompanhante, true);
  assert.equal(repasse.json.participante.associacao_doc, '52998224725');
  assert.equal((await api(`/api/eventos/${ev.id}/cota?doc=52998224725`)).json.usados, 2);
  assert.equal((await api(`/api/eventos/${ev.id}/verificar`, { body: { codigo: token } })).json.situacao, 'invalido');
  assert.equal((await api(`/api/publico/convite/${token}`, { anonimo: true })).status, 404);
  const detalhe = (await api(`/api/participantes/${id}`)).json;
  assert.equal(detalhe.transferencias.length, 1);
  assert.equal(detalhe.situacao, 'atencao'); // sem selfie ainda

  // Entrada: usa uma vez; depois não pode mais repassar.
  await api(`/api/publico/convite/${repasse.json.participante.token}/foto`, { body: { foto: FOTO, consentimento: true }, anonimo: true });
  assert.equal((await api(`/api/participantes/${id}/checkin`, { method: 'POST' })).status, 200);
  assert.equal((await api(`/api/participantes/${id}/transferir`, { body: { titular: ana } })).status, 409);

  // Associação que sai da lista depois da compra gera alerta na portaria.
  await api('/api/associados/importar?arquivo=l.csv&confirmar=1&substituir=1', { raw: Buffer.from('Nome;CPF\nAna Souza Lima;529.982.247-25\n') });
  const alerta = (await api(`/api/eventos/${ev.id}/verificar`, { body: { id: vendaBruno.participante.id } })).json;
  assert.equal(alerta.situacao, 'atencao');
  assert.ok(alerta.alertas.some((a) => a.includes('não consta mais')));

  const csv = (await api(`/api/eventos/${ev.id}/exportar.csv`)).json;
  assert.ok(csv.includes('Daniela Reis Prado'));
});

test('QR da entrada: presença com CPF e celular, um aparelho por pessoa, código expirado e inscrição na hora', async () => {
  const ev = (await api('/api/eventos', { body: { nome: 'Encontro Regional', tipo: 'aberto' } })).json;
  const { token } = (await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: ana, anonimo: true })).json;
  await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: bruno, anonimo: true });
  const entrada = (await api(`/api/eventos/${ev.id}/qr-entrada`)).json;
  const codigo = new URL(entrada.url).searchParams.get('k');
  assert.ok(entrada.url.includes(`/c/${ev.slug}?k=`) && entrada.svg.includes('<svg'));
  const presenca = (corpo, cookie) => api(`/api/publico/evento/${ev.slug}/presenca`, { body: corpo, anonimo: true, cookie });
  assert.equal((await presenca({ cpf: ana.cpf, telefone: ana.telefone, codigo: 'codigo-velho' })).status, 403);
  assert.equal((await presenca({ cpf: carla.cpf, telefone: carla.telefone, codigo })).status, 404);
  // Só o CPF não basta: precisa do celular usado na inscrição.
  assert.equal((await presenca({ cpf: ana.cpf, codigo })).status, 422);
  assert.equal((await presenca({ cpf: ana.cpf, telefone: bruno.telefone, codigo })).status, 403);
  const ok = await presenca({ cpf: ana.cpf, telefone: ana.telefone, codigo });
  assert.deepEqual(ok.json, { nome: 'Ana', ja_estava: false });
  assert.ok(ok.cookie.startsWith(`presenca_${ev.id}=`));
  assert.equal((await presenca({ cpf: ana.cpf, telefone: ana.telefone, codigo }, ok.cookie)).json.ja_estava, true);
  assert.equal((await api(`/api/publico/convite/${token}`, { anonimo: true })).json.presente, true);
  // O aparelho da Ana não confirma a presença do Bruno, nem com selo adulterado ele passa por ela.
  assert.equal((await presenca({ cpf: bruno.cpf, telefone: bruno.telefone, codigo }, ok.cookie)).status, 403);
  // Quem se inscreve pelo QR da entrada já entra presente; pelo link comum ou em aparelho já usado, não.
  const naHora = await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: { ...carla, codigo }, anonimo: true });
  assert.equal(naHora.json.recepcao, undefined);
  const dani = pessoa({ nome: 'Dani Reis Prado', cpf: '390.533.447-05', telefone: '62966664444', consentimento: true });
  const emprestado = await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: { ...dani, codigo }, anonimo: true, cookie: ok.cookie });
  assert.equal(emprestado.json.recepcao, true);
  // Bruno, no próprio aparelho, confirma normalmente.
  assert.equal((await presenca({ cpf: bruno.cpf, telefone: bruno.telefone, codigo })).status, 200);
  const depois = (await api(`/api/eventos/${ev.id}`)).json;
  assert.deepEqual([depois.inscritos, depois.presentes], [4, 3]);
  assert.equal(depois.segredo, undefined);
  // A lista mostra por onde veio a presença e não carrega a selfie.
  const lista = (await api(`/api/eventos/${ev.id}/participantes`)).json;
  assert.deepEqual(
    Object.fromEntries(lista.map((p) => [p.nome.split(' ')[0], p.checkin_via])),
    { Ana: 'entrada', Bruno: 'entrada', Carla: 'inscricao', Dani: null },
  );
  assert.ok(lista.every((p) => !('foto' in p) && p.tem_foto === false));
  // Depois de 5 celulares errados, aquele CPF fica travado por alguns minutos.
  for (let i = 0; i < 5; i++) await presenca({ cpf: dani.cpf, telefone: '62900000000', codigo });
  assert.equal((await presenca({ cpf: dani.cpf, telefone: dani.telefone, codigo })).status, 429);
});

test('parceiro dá a identidade visual do evento', async () => {
  const LOGO = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal((await api('/api/parceiros', { body: { nome: 'Seguradora X', cor: 'azul', cor_destaque: '#ffcc00' } })).status, 422);
  assert.equal((await api('/api/parceiros', { body: { nome: 'Seguradora X', cor: '#004488', cor_destaque: '#ffcc00', logo: LOGO } })).status, 200);
  const lista = (await api('/api/parceiros')).json;
  // O banco novo já vem com os parceiros do sindicato, com logo e cores.
  // Todos em PNG: é o que o e-mail e o certificado em PDF conseguem mostrar.
  assert.ok(lista.filter((x) => x.logo && x.nome !== 'Seguradora X').every((x) => x.logo.startsWith('data:image/png;base64,')));
  assert.equal((await api('/api/parceiros/iniciais', { method: 'POST' })).json.novos, 0);
  const p = lista.find((x) => x.nome === 'Seguradora X');
  const ev = (await api('/api/eventos', { body: { nome: 'Noite da Seguradora X', tipo: 'aberto', parceiro_id: p.id } })).json;
  const pub = (await api(`/api/publico/evento/${ev.slug}`, { anonimo: true })).json;
  assert.deepEqual(pub.tema, { nome: 'Seguradora X', logo: LOGO, cor: '#004488', cor_destaque: '#ffcc00' });
  // Editar sem mandar logo mantém o logo; trocar o parceiro do evento e apagar o parceiro.
  await api('/api/parceiros', { body: { id: p.id, nome: 'Seguradora XYZ', cor: '#112233', cor_destaque: '#ffcc00' } });
  assert.equal((await api(`/api/publico/evento/${ev.slug}`, { anonimo: true })).json.tema.logo, LOGO);
  assert.equal((await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { parceiro_id: null } })).json.tema, null);
  await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { parceiro_id: p.id } });
  await api(`/api/parceiros/${p.id}`, { method: 'DELETE' });
  assert.equal((await api(`/api/publico/evento/${ev.slug}`, { anonimo: true })).json.tema, null);
});

test('votação: voto por CPF e CNPJ, conferência do registro, apuração secreta e lacre', async () => {
  const v = (await api('/api/votacoes', { body: { nome: 'Prêmio Bandeirante 2026' } })).json;
  assert.equal(v.slug, 'premio-bandeirante-2026');
  // Não abre sem indicados; categoria com um indicado só é recusada.
  assert.equal((await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { status: 'aberta' } })).status, 422);
  assert.equal((await api(`/api/votacoes/${v.id}/categorias`, { method: 'PUT', body: { categorias: [{ nome: 'Só um', candidatos: [{ nome: 'A' }] }] } })).status, 422);
  const cfg = (await api(`/api/votacoes/${v.id}/categorias`, { method: 'PUT', body: { categorias: [
    { nome: 'Seguradora do Ano', candidatos: [{ nome: 'Seguradora A' }, { nome: 'Seguradora B' }] },
    { nome: 'Gerente Comercial', candidatos: [{ nome: 'Fulano', detalhe: 'Seguradora A' }, { nome: 'Beltrana', detalhe: 'Seguradora B' }] },
  ] } })).json;
  const [seg, ger] = cfg.categorias;
  const [A, B] = seg.candidatos;
  const pub = () => api(`/api/publico/votacao/${v.slug}`, { anonimo: true });
  assert.deepEqual((await pub()).json.categorias, []); // fechada não mostra a cédula
  await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { status: 'aberta' } });
  assert.equal((await pub()).json.categorias.length, 2);

  const votar = (eleitor, votos) => api(`/api/publico/votacao/${v.slug}/voto`, { anonimo: true, body: { eleitor: { telefone: '62999990000', susep: '10.2034567', ...eleitor }, votos, consentimento: true } });
  // PF e PJ votam, cada documento uma vez.
  assert.equal((await votar({ nome: 'Ana Souza Lima', documento: ana.cpf }, { [seg.id]: A.id, [ger.id]: ger.candidatos[0].id })).status, 200);
  assert.equal((await votar({ nome: 'Corretora do Bruno Ltda', documento: '11.222.333/0001-81' }, { [seg.id]: A.id })).status, 200);
  assert.equal((await votar({ nome: 'Carla Dias Rocha', documento: carla.cpf }, { [seg.id]: B.id })).status, 200);
  assert.equal((await votar({ nome: 'Ana Souza Lima', documento: ana.cpf }, { [seg.id]: B.id })).status, 409);
  assert.equal((await api(`/api/publico/votacao/${v.slug}/identificar`, { anonimo: true, body: { documento: ana.cpf } })).status, 409);
  assert.equal((await api(`/api/publico/votacao/${v.slug}/identificar`, { anonimo: true, body: { documento: bruno.cpf } })).status, 200);
  // Cédula inválida: candidato de outra categoria, sem escolhas, sem SUSEP, documento ruim.
  assert.equal((await votar({ nome: 'Bruno Alves Costa', documento: bruno.cpf }, { [seg.id]: ger.candidatos[0].id })).status, 422);
  assert.equal((await votar({ nome: 'Bruno Alves Costa', documento: bruno.cpf }, {})).status, 422);
  assert.equal((await votar({ nome: 'Bruno Alves Costa', documento: bruno.cpf, susep: '12' }, { [seg.id]: A.id })).status, 422);
  assert.equal((await votar({ nome: 'Bruno Alves Costa', documento: '111.111.111-11' }, { [seg.id]: A.id })).status, 422);
  // Com votos, a cédula não muda mais.
  assert.equal((await api(`/api/votacoes/${v.id}/categorias`, { method: 'PUT', body: { categorias: [] } })).status, 409);

  // Antes da conferência nada conta.
  const resultado = async () => (await api(`/api/votacoes/${v.id}/resultado`)).json;
  let r = await resultado();
  assert.deepEqual(r.eleitores, { total: 3, pendentes: 3, validados: 0, recusados: 0 });
  assert.equal(r.categorias[0].total, 0);
  // A lista de eleitores não revela o voto.
  const eleitores = (await api(`/api/votacoes/${v.id}/eleitores`)).json;
  assert.equal(eleitores.length, 3);
  assert.ok(eleitores.every((e) => !('candidato_id' in e) && !('votos' in e) && !('cedula' in e)));
  // Planilha de registros ativos valida Ana e a corretora; Carla é recusada à mão.
  const pl = (await api(`/api/votacoes/${v.id}/validar-planilha?arquivo=susep.csv`, { raw: Buffer.from('Nome;CPF/CNPJ\nAna;529.982.247-25\nCorretora;11.222.333/0001-81\n') })).json;
  // Os dois estão na planilha, mas votaram com o mesmo celular: ficam para conferir um a um.
  assert.deepEqual(pl, { na_planilha: 2, validados: 0, para_conferir: 2 });
  for (const e of eleitores.filter((x) => !x.nome.startsWith('Carla'))) {
    assert.equal((await api(`/api/vot-eleitores/${e.id}/situacao`, { body: { situacao: 'validado' } })).status, 200);
  }
  const idCarla = eleitores.find((e) => e.nome.startsWith('Carla')).id;
  // Os três votos usaram o mesmo celular, e o da Ana não é o que ela usou nos eventos.
  const eAna = eleitores.find((e) => e.nome.startsWith('Ana'));
  assert.equal(eAna.mesmo_celular, 2);
  assert.equal(eAna.celular_diferente, true);
  assert.equal(eAna.contestacao, null);
  // "Não fui eu": Carla avisa que não reconhece o voto; quem não tem voto não contesta.
  const contestar = (corpo) => api(`/api/publico/votacao/${v.slug}/contestar`, { anonimo: true, body: corpo });
  assert.equal((await contestar({ documento: bruno.cpf, nome: 'Bruno Alves Costa', telefone: bruno.telefone })).status, 404);
  assert.equal((await contestar({ documento: carla.cpf, nome: 'Carla Dias Rocha', telefone: carla.telefone })).status, 200);
  const comAviso = (await api(`/api/votacoes/${v.id}/eleitores`)).json;
  assert.equal(comAviso[0].id, idCarla); // contestado vem primeiro
  assert.equal(comAviso[0].contestacao.telefone, carla.telefone);
  assert.equal((await api(`/api/votacoes/${v.id}`)).json.contestados, 1);
  // A equipe anula: a cédula some sem ser mostrada e o CPF fica livre para votar de novo.
  assert.equal((await api(`/api/vot-eleitores/${idCarla}/anular`, { anonimo: true, method: 'POST' })).status, 401);
  assert.equal((await api(`/api/vot-eleitores/${idCarla}/anular`, { method: 'POST' })).status, 200);
  assert.equal((await api(`/api/votacoes/${v.id}`)).json.contestados, 0);
  assert.equal((await resultado()).eleitores.total, 2);
  assert.equal((await votar({ nome: 'Carla Dias Rocha', documento: carla.cpf, telefone: carla.telefone }, { [seg.id]: B.id })).status, 200);
  const idCarla2 = (await api(`/api/votacoes/${v.id}/eleitores`)).json.find((e) => e.nome.startsWith('Carla')).id;
  // Contestação sem decisão segura o lacre; "manter" encerra o aviso sem mexer no voto.
  await contestar({ documento: ana.cpf, nome: 'Ana Souza Lima', telefone: ana.telefone });
  assert.equal((await api(`/api/votacoes/${v.id}/lacrar`, { method: 'POST' })).status, 409); // ainda aberta
  await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { status: 'encerrada' } });
  assert.equal((await votar({ nome: 'Bruno Alves Costa', documento: bruno.cpf }, { [seg.id]: A.id })).status, 403);
  assert.equal((await api(`/api/votacoes/${v.id}/lacrar`, { method: 'POST' })).status, 409); // Carla pendente
  await api(`/api/vot-eleitores/${idCarla2}/situacao`, { body: { situacao: 'recusado' } });
  const travado = await api(`/api/votacoes/${v.id}/lacrar`, { method: 'POST' });
  assert.equal(travado.status, 409); // contestação da Ana sem decisão
  assert.match(travado.json.erro, /contestado/);
  assert.equal((await api(`/api/vot-eleitores/${eAna.id}/manter`, { method: 'POST' })).status, 200);
  r = await resultado();
  assert.deepEqual(r.categorias[0].candidatos.map((c) => [c.nome, c.votos]), [['Seguradora A', 2], ['Seguradora B', 0]]);
  assert.equal(r.categorias[1].total, 1);

  // Data da apuração: travada, nenhum número de voto sai; com voto na urna, a data só pode ser adiada.
  const marcar = (apurar_em) => api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { apurar_em } });
  assert.equal((await marcar('31/12/2099 18:00')).status, 422);
  assert.equal((await marcar('2099-02-31T18:00')).status, 422);
  assert.equal((await marcar('2099-12-10T18:00')).json.apurar_em, '2099-12-10T18:00');
  const travada = await resultado();
  assert.equal(travada.bloqueada, true);
  assert.deepEqual(travada.categorias, []);
  assert.equal(travada.eleitores.validados, r.eleitores.validados);
  assert.equal((await marcar('')).status, 409);
  assert.equal((await marcar('2099-12-09T18:00')).status, 409);
  assert.equal((await marcar('2099-12-20T18:00')).status, 200);
  assert.equal((await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { descricao: 'Só o texto' } })).json.apurar_em, '2099-12-20T18:00');
  // Passada a data (acertada direto no banco), a contagem aparece e a data volta a ser livre.
  await db.q('update votacoes set apurar_em = $2 where id = $1', [v.id, '2020-01-01T08:00']);
  assert.equal((await resultado()).bloqueada, false);
  assert.equal((await marcar('')).json.apurar_em, null);
  // Sem nenhum voto, a data é livre para marcar, antecipar e retirar.
  const vazia = (await api('/api/votacoes', { body: { nome: 'Votação ainda sem voto' } })).json;
  for (const data of ['2099-12-10T18:00', '2099-12-01T18:00', '']) {
    assert.equal((await api(`/api/votacoes/${vazia.id}`, { method: 'PATCH', body: { apurar_em: data } })).status, 200);
  }

  // Lacre: resultado igual, vínculo apagado, nada mais muda.
  const lacrada = await api(`/api/votacoes/${v.id}/lacrar`, { method: 'POST' });
  assert.equal(lacrada.json.lacrada, true);
  assert.deepEqual((await resultado()).categorias[0].candidatos.map((c) => c.votos), [2, 0]);
  assert.equal((await api(`/api/vot-eleitores/${idCarla2}/situacao`, { body: { situacao: 'validado' } })).status, 409);
  assert.equal((await api(`/api/vot-eleitores/${eAna.id}/anular`, { method: 'POST' })).status, 409);
  assert.equal((await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { status: 'aberta' } })).status, 409);
  // Rotas da votação são só de administrador.
  assert.equal((await api(`/api/votacoes/${v.id}/resultado`, { anonimo: true })).status, 401);
});

test('ícones e prévia do link: logo do sindicato e título do evento, sem o nome da pessoa', async () => {
  for (const arq of ['/favicon.ico', '/icones/icone-180.png', '/icones/icone-192.png', '/marca/sincor-go.png', '/marca/compartilhar.png']) {
    assert.equal((await fetch(base + arq)).status, 200, arq);
  }
  const ev = (await api('/api/eventos', { body: { nome: 'Noite <Especial> "40"', tipo: 'aberto', quando: '2026-12-10T19:00', local: 'Goiânia' } })).json;
  const { token } = (await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: ana, anonimo: true })).json;
  const html = async (c) => (await api(c, { anonimo: true })).json;
  const inscricao = await html(`/e/${ev.slug}`);
  assert.match(inscricao, /<meta property="og:title" content="Noite &lt;Especial&gt; &quot;40&quot; \| Sincor-GO">/);
  assert.match(inscricao, /og:image" content="http:\/\/localhost:\d+\/marca\/compartilhar\.png"/);
  assert.match(inscricao, /10\/12\/2026 às 19:00 · Goiânia/);
  assert.ok(!inscricao.includes('<Especial>'));
  const convite = await html(`/i/${token}`);
  assert.match(convite, /Seu convite · Noite/);
  assert.ok(!convite.includes('Ana Souza'));
  assert.match(await html('/e/nao-existe'), /og:title" content="Eventos \| Sincor-GO"/);
  for (const c of [`/e/${ev.slug}`, `/c/${ev.slug}`, `/i/${token}`, '/v/qualquer', '/admin', '/admin/portaria/1', '/admin/sorteio/1', '/admin/entrada/1']) {
    assert.match(await html(c), /href="\/favicon\.ico"/, c);
  }
});

test('usuário de portaria confere e dá entrada, mas não sorteia nem vende', async () => {
  await api('/api/equipe', { body: { nome: 'Recepção Um', email: 'porta@teste.local', senha: 'portaria123', papel: 'portaria' } });
  const adminCookie = cookieSessao;
  await api('/api/login', { body: { email: 'porta@teste.local', senha: 'portaria123' } });
  const lista = (await api(`/api/eventos/${aberto.id}/participantes?busca=ana`)).json;
  assert.equal(lista.length, 1);
  // A portaria vê o CPF mascarado na lista e a ficha não traz o link pessoal do convite.
  assert.equal(lista[0].cpf, undefined);
  assert.match(lista[0].cpf_mascarado, /^\*\*\*\.\d{3}\.\d{3}-\*\*$/);
  const ficha = (await api(`/api/participantes/${lista[0].id}`)).json;
  assert.equal(ficha.participante.token, undefined);
  assert.equal(ficha.participante.cpf.length, 11); // na ficha, o CPF inteiro para conferir com o documento
  assert.equal((await api(`/api/eventos/${aberto.id}/sorteios`, { body: { publico: 'todos' } })).status, 403);
  assert.equal((await api('/api/associados')).status, 403);
  assert.equal((await api('/api/logout', { method: 'POST' })).status, 200);
  assert.equal((await api('/api/eu')).status, 401);
  cookieSessao = adminCookie;
  assert.equal((await api('/api/eu')).status, 200);
});

test('filie-se: nome da página e volta ao site só com endereço válido', async () => {
  const pagina = async () => (await fetch(`${base}/cadastro`)).text();
  const antes = process.env.URL_SITE;
  try {
    delete process.env.URL_SITE;
    const sem = await pagina();
    assert.match(sem, /<h1>Filie-se ao sindicato<\/h1>/);
    assert.match(sem, /<title>Filie-se \| Sincor-GO<\/title>/);
    assert.ok(!sem.includes('Voltar ao site') && !sem.includes('<!--voltar-ao-site-->'));
    process.env.URL_SITE = 'https://site.sincor.test/?a=1&b="2"';
    assert.ok((await pagina()).includes('href="https://site.sincor.test/?a=1&amp;b=&quot;2&quot;"'));
    process.env.URL_SITE = 'javascript:alert(1)';
    assert.ok(!(await pagina()).includes('Voltar ao site'));
  } finally {
    if (antes === undefined) delete process.env.URL_SITE; else process.env.URL_SITE = antes;
  }
});

test('perfil: seguradora e parceiro contam à parte das corretoras', async () => {
  assert.equal((await api('/api/login', { body: { email: 'admin@teste.local', senha: 'senha-de-teste' } })).status, 200);
  const ev = (await api('/api/eventos', { body: { nome: 'Encontro com parceiros', tipo: 'aberto', quando: '2001-05-10T08:30', local: 'Sede' } })).json;
  const gente = [
    pessoa({ nome: 'Paula Corretora Nunes', cpf: '390.533.447-05', telefone: '62911110001', consentimento: true }),
    pessoa({ nome: 'Pedro Seguradora Reis', cpf: '935.411.347-80', telefone: '62911110002', empresa: 'Seguradora Teste', perfil: 'parceiro', consentimento: true }),
  ];
  for (const g of gente) assert.equal((await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: g, anonimo: true })).status, 200);
  const errado = await api(`/api/publico/evento/${ev.slug}/inscricao`, { body: { ...gente[0], perfil: 'outro' }, anonimo: true });
  assert.equal(errado.status, 422);
  const lista = (await api(`/api/eventos/${ev.id}/participantes`)).json;
  for (const p of lista) await api(`/api/participantes/${p.id}/checkin`, { method: 'POST' });

  const r = (await api('/api/resultados?ano=2001')).json;
  assert.equal(r.totais.presencas, 2);
  assert.equal(r.totais.presencas_corretores, 1);
  assert.equal(r.totais.presencas_parceiros, 1);
  assert.equal(r.totais.corretoras, 1);
  assert.equal(r.totais.pessoas_parceiros, 1);
  assert.deepEqual(r.seguradoras.map((x) => x.nome), ['Seguradora Teste']);
  assert.match((await api(`/api/eventos/${ev.id}/exportar.csv`)).json, /Seguradora ou parceiro/);

  // A equipe corrige quem marcou errado.
  const parceiro = lista.find((p) => p.perfil === 'parceiro');
  assert.equal((await api(`/api/participantes/${parceiro.id}/perfil`, { body: { perfil: 'corretor' } })).status, 200);
  assert.equal((await api('/api/resultados?ano=2001')).json.totais.presencas_parceiros, 0);
});

test('segurança: X-Forwarded-For não escapa do limite de senha; erro por e-mail também conta', async () => {
  const tentar = (ip, email = 'ninguem@teste.local') => fetch(`${base}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify({ email, senha: 'errada' }),
  }).then((r) => r.status);
  const respostas = [];
  for (let i = 0; i < 12; i++) respostas.push(await tentar(`10.9.9.${i}`, `alguem${i}@teste.local`));
  assert.ok(respostas.includes(429), `sem bloqueio: ${respostas.join(',')}`);
});

test('segurança: Origin "null" é recusada sem erro 500', async () => {
  const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'null' }, body: '{}' });
  assert.equal(r.status, 403);
});
