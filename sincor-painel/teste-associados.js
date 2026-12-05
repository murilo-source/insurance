// Associados: cadastro, situação, contribuições e adimplência, pausa dos benefícios, perfis,
// filiação aprovada, planilha, área do associado (convite, login, benefícios, pedidos) e carteirinha.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DADOS = 'memoria';
process.env.ADMIN_EMAIL = 'gestor@teste.test';
process.env.ADMIN_SENHA = 'senha-de-teste-123';
process.env.EMAIL_AUTOMATICO = '0';
process.env.WHATS_AUTOMATICO = '0';
if (process.env.BANCO) process.env.DATABASE_URL = process.env.BANCO;
else delete process.env.DATABASE_URL;

const { subir } = await import('./server.js');
const { q, fechar } = await import('./db.js');
const servidor = await subir(0);
const base = `http://localhost:${servidor.address().port}`;
test.after(async () => { servidor.close(); await fechar(); });

const pedir = async (caminho, { method, body, raw, cookie = '' } = {}) => {
  const r = await fetch(base + caminho, {
    method: method || (body || raw ? 'POST' : 'GET'),
    headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', ...(cookie ? { cookie } : {}) },
    body: raw ?? (body && JSON.stringify(body)),
  });
  const set = (r.headers.get('set-cookie') || '').split(';')[0];
  const tipo = r.headers.get('content-type') || '';
  return { status: r.status, corpo: tipo.includes('json') ? await r.json() : await r.text(), cookie: /^sessao(_assoc)?=./.test(set) ? set : '', tipo };
};
const ok = (r) => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.corpo)}`); return r.corpo; };
const diaMais = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

const ANA = '52998224725'; // CPF válido
const CORRETORA = '11222333000181'; // CNPJ válido
const BETO = '11144477735'; // CPF válido
let adm;
const ids = {};

test('o gestor de Eventos vira gestor de Associados e o administrador nasce com o módulo', async () => {
  adm = (await pedir('/api/login', { body: { email: 'gestor@teste.test', senha: 'senha-de-teste-123' } })).cookie;
  const eu = ok(await pedir('/api/eu', { cookie: adm }));
  assert.equal(eu.acessos.associados, 'gestor');
});

test('cadastro: novo associado, CPF repetido e edição ficam no registro', async () => {
  const r = ok(await pedir('/api/associados', { body: { documento: '529.982.247-25', nome: 'Ana Souza Lima', email: 'ana@teste.test', telefone: '(62) 99999-0001', susep: '123456', cidade: 'Goiânia' }, cookie: adm }));
  ids.ana = r.id;
  assert.equal((await pedir('/api/associados', { body: { documento: ANA, nome: 'Outra' }, cookie: adm })).status, 409);
  assert.equal((await pedir('/api/associados', { body: { documento: '123', nome: 'Inválido' }, cookie: adm })).status, 422);
  ids.corretora = ok(await pedir('/api/associados', { body: { documento: CORRETORA, nome: 'Corretora Exemplo Ltda', telefone: '62988880000' }, cookie: adm })).id;
  ok(await pedir(`/api/associados/ficha/${ids.ana}`, { method: 'PATCH', body: { cidade: 'Anápolis' }, cookie: adm }));
  const f = ok(await pedir(`/api/associados/ficha/${ids.ana}`, { cookie: adm }));
  assert.equal(f.associado.cidade, 'Anápolis');
  assert.equal(f.associado.status, 'ativo');
  assert.equal(f.associado.com_direitos, true);
  assert.match(f.associado.carteira, /^[0-9A-F]{10}$/);
  assert.ok(f.registro.some((x) => /mudou endereço/.test(x.acao)));
  assert.ok(f.registro.some((x) => x.acao === 'cadastrou'));
});

test('contribuições: lançar, lote sem dobra, baixa, estorno e cancelamento', async () => {
  // Uma vencida há 40 dias para a Ana.
  ok(await pedir(`/api/associados/ficha/${ids.ana}/contribuicoes`, { body: { competencia: diaMais(-40).slice(0, 7), descricao: 'Mensalidade', vencimento: diaMais(-40), valor: '80,00' }, cookie: adm }));
  assert.equal((await pedir(`/api/associados/ficha/${ids.ana}/contribuicoes`, { body: { competencia: diaMais(-40).slice(0, 7), descricao: 'Mensalidade', vencimento: diaMais(-40), valor: '80' }, cookie: adm })).status, 409);
  assert.equal((await pedir(`/api/associados/ficha/${ids.ana}/contribuicoes`, { body: { competencia: '2026-13', descricao: 'Mensalidade', vencimento: diaMais(1), valor: '80' }, cookie: adm })).status, 422);
  // Lote do mês que vem para o quadro todo: prévia, depois grava; repetir não dobra.
  const comp = diaMais(30).slice(0, 7);
  const corpo = { competencia: comp, descricao: 'Mensalidade', vencimento: diaMais(30), valor: '80,00', publico: 'todos' };
  const previa = ok(await pedir('/api/contribuicoes/lote', { body: corpo, cookie: adm }));
  assert.equal(previa.entram, 2);
  assert.equal(ok(await pedir('/api/contribuicoes/lote', { body: { ...corpo, confirmar: true }, cookie: adm })).criadas, 2);
  assert.equal(ok(await pedir('/api/contribuicoes/lote', { body: corpo, cookie: adm })).entram, 0);
  // Só PJ: a corretora já tem, então ninguém entra.
  assert.equal(ok(await pedir('/api/contribuicoes/lote', { body: { ...corpo, publico: 'pj' }, cookie: adm })).entram, 0);

  const atraso = ok(await pedir('/api/contribuicoes?filtro=atraso', { cookie: adm }));
  assert.equal(atraso.linhas.length, 1);
  assert.equal(atraso.linhas[0].nome, 'Ana Souza Lima');
  const painel = ok(await pedir('/api/associados/painel', { cookie: adm }));
  assert.equal(painel.em_atraso, 1);
  assert.equal(Number(painel.valor_atrasado), 80);
  assert.equal(ok(await pedir('/api/associados?filtro=atraso', { cookie: adm })).linhas.length, 1);

  // Corretora: baixa da do mês que vem, estorno e nova baixa; cancelamento pede motivo.
  const daCorretora = ok(await pedir(`/api/associados/ficha/${ids.corretora}`, { cookie: adm })).contribuicoes[0];
  assert.equal((await pedir(`/api/contribuicoes/${daCorretora.id}/baixa`, { body: { pago_em: diaMais(0) }, cookie: adm })).status, 422, 'sem meio');
  assert.equal((await pedir(`/api/contribuicoes/${daCorretora.id}/baixa`, { body: { pago_em: diaMais(2), meio: 'pix' }, cookie: adm })).status, 422, 'data futura');
  ok(await pedir(`/api/contribuicoes/${daCorretora.id}/baixa`, { body: { pago_em: diaMais(0), meio: 'pix' }, cookie: adm }));
  assert.equal((await pedir(`/api/contribuicoes/${daCorretora.id}/baixa`, { body: { meio: 'pix' }, cookie: adm })).status, 422, 'já paga');
  assert.equal((await pedir(`/api/contribuicoes/${daCorretora.id}/estorno`, { body: { motivo: '' }, cookie: adm })).status, 422);
  ok(await pedir(`/api/contribuicoes/${daCorretora.id}/estorno`, { body: { motivo: 'Pix de outra pessoa' }, cookie: adm }));
  ok(await pedir(`/api/contribuicoes/${daCorretora.id}/baixa`, { body: { pago_em: diaMais(0), valor_pago: '80', meio: 'boleto' }, cookie: adm }));
  const ficha = ok(await pedir(`/api/associados/ficha/${ids.corretora}`, { cookie: adm }));
  assert.equal(ficha.contribuicoes[0].situacao, 'paga');
  assert.equal(ficha.contribuicoes[0].meio, 'boleto');
  assert.ok(ficha.registro.some((x) => /estornou/.test(x.acao)));
  assert.equal(Number(ok(await pedir('/api/associados/painel', { cookie: adm })).recebido_mes), 80);
});

test('pausa dos benefícios: só depois que a Diretoria define a tolerância; preço de associado acompanha', async () => {
  const ev = ok(await pedir('/api/eventos', { body: { nome: 'Jantar dos Corretores', tipo: 'ingresso', quando: `${diaMais(20)}T20:00`, local: 'Sede' }, cookie: adm }));
  const cota = () => pedir(`/api/eventos/${ev.id}/cota?doc=${ANA}`, { cookie: adm }).then(ok);
  // Sem tolerância definida, o atraso aparece mas não pausa.
  assert.equal((await cota()).associado, true);
  ok(await pedir('/api/associados/ajustes', { method: 'PUT', body: { pausa_dias: 30, como_pagar: 'Pix: (62) 3945-0808', padrao: { descricao: 'Mensalidade', valor: '80', dia: 10 } }, cookie: adm }));
  assert.equal((await cota()).associado, false);
  const f = ok(await pedir(`/api/associados/ficha/${ids.ana}`, { cookie: adm }));
  assert.equal(f.associado.com_direitos, false);
  assert.equal(ok(await pedir('/api/associados?filtro=sem_direitos', { cookie: adm })).linhas.length, 1);
  // Tolerância maior que o atraso: volta a ter direito.
  ok(await pedir('/api/associados/ajustes', { method: 'PUT', body: { pausa_dias: 60 }, cookie: adm }));
  assert.equal((await cota()).associado, true);
  ok(await pedir('/api/associados/ajustes', { method: 'PUT', body: { pausa_dias: 30 }, cookie: adm }));
  assert.equal((await cota()).associado, false);
  // A baixa devolve os benefícios na hora.
  const vencida = f.contribuicoes.find((c) => c.atrasada);
  ok(await pedir(`/api/contribuicoes/${vencida.id}/baixa`, { body: { meio: 'dinheiro' }, cookie: adm }));
  assert.equal((await cota()).associado, true);
  // Suspenso perde o preço de associado mesmo em dia.
  ok(await pedir(`/api/associados/ficha/${ids.ana}/situacao`, { body: { status: 'suspenso', motivo: 'Decisão da Diretoria' }, cookie: adm }));
  assert.equal((await cota()).associado, false);
  assert.equal((await pedir(`/api/associados/ficha/${ids.ana}/situacao`, { body: { status: 'desligado' }, cookie: adm })).status, 422, 'sem motivo');
  ok(await pedir(`/api/associados/ficha/${ids.ana}/situacao`, { body: { status: 'ativo' }, cookie: adm }));
  assert.equal((await cota()).associado, true);
});

test('perfis: secretaria cadastra sem lançar; financeiro lança sem cadastrar; consulta só vê; terceiro não recebe', async () => {
  const novo = async (chave, perfil, vinculo = 'funcionario', extra = {}) => {
    const r = ok(await pedir('/api/membros/pessoas', { body: { nome: `Pessoa ${chave}`, email: `${chave}@teste.test`, vinculo, ...extra }, cookie: adm }));
    const c = await pedir(`/api/acesso/convite/${r.link.split('#/convite/')[1]}`, { body: { senha: `senha-${chave}-123`, termo: true } });
    if (perfil) ok(await pedir(`/api/membros/pessoas/${r.id}/acessos/associados`, { method: 'PUT', body: { perfil }, cookie: adm }));
    return { id: r.id, cookie: c.cookie };
  };
  const sec = await novo('secretaria', 'secretaria');
  const fin = await novo('financeiro', 'financeiro');
  ids.fin = fin;
  ids.novo = novo;
  const con = await novo('consulta', 'consulta');
  const sem = await novo('semassoc', null);
  const contrib = { competencia: '2027-01', descricao: 'Anuidade', vencimento: '2027-01-10', valor: '300' };

  ids.beto = ok(await pedir('/api/associados', { body: { documento: BETO, nome: 'Beto Corretor' }, cookie: sec.cookie })).id;
  assert.equal((await pedir(`/api/associados/ficha/${ids.beto}/contribuicoes`, { body: contrib, cookie: sec.cookie })).status, 403);
  assert.equal((await pedir('/api/associados/ajustes', { method: 'PUT', body: { pausa_dias: 1 }, cookie: sec.cookie })).status, 403);

  assert.equal((await pedir('/api/associados', { body: { documento: '39053344705', nome: 'Não pode' }, cookie: fin.cookie })).status, 403);
  ok(await pedir(`/api/associados/ficha/${ids.beto}/contribuicoes`, { body: contrib, cookie: fin.cookie }));
  assert.equal((await pedir(`/api/associados/ficha/${ids.beto}/convite`, { method: 'POST', cookie: fin.cookie })).status, 403);

  assert.equal(ok(await pedir('/api/associados', { cookie: con.cookie })).linhas.length, 3);
  const vista = ok(await pedir(`/api/associados/ficha/${ids.ana}`, { cookie: con.cookie }));
  assert.deepEqual(vista.documentos, []);
  assert.equal((await pedir(`/api/associados/ficha/${ids.ana}`, { method: 'PATCH', body: { cidade: 'X' }, cookie: con.cookie })).status, 403);
  assert.equal((await pedir('/api/contribuicoes/lote', { body: contrib, cookie: con.cookie })).status, 403);

  assert.equal((await pedir('/api/associados', { cookie: sem.cookie })).status, 403);
  assert.equal((await pedir('/api/associados/painel', { cookie: sem.cookie })).status, 403);

  const terceiro = await novo('agencia', null, 'terceiro', { organizacao: 'Agência X', valido_ate: diaMais(30) });
  assert.equal((await pedir(`/api/membros/pessoas/${terceiro.id}/acessos/associados`, { method: 'PUT', body: { perfil: 'consulta' }, cookie: adm })).status, 422);
});

test('documentos: anexar, abrir e apagar; filiação aprovada vira associado com os arquivos', async () => {
  ok(await pedir(`/api/associados/ficha/${ids.beto}/documentos?nome=${encodeURIComponent('comprovante.pdf')}`, { raw: Buffer.from('%PDF-1.4 teste'), cookie: adm }));
  assert.equal((await pedir(`/api/associados/ficha/${ids.beto}/documentos?nome=virus.exe`, { raw: Buffer.from('x'), cookie: adm })).status, 422);
  const doc = ok(await pedir(`/api/associados/ficha/${ids.beto}`, { cookie: adm })).documentos[0];
  const aberto = await pedir(`/api/associados/documentos/${doc.id}?ver=1`, { cookie: adm });
  assert.equal(aberto.status, 200);
  assert.match(aberto.tipo, /application\/pdf/);
  ok(await pedir(`/api/associados/documentos/${doc.id}`, { method: 'DELETE', cookie: adm }));

  // Filiação aprovada pelo Comitê (feita direto no banco: o fluxo do Comitê tem os próprios testes).
  const [{ id: dem }] = await q(`insert into comite_demandas (numero, ano, seq, tipo, solicitante, assunto, recebida_em, situacao, parecer, concluida_em)
    values ('DEM-900/2026', 2026, 900, 'filiacao', 'Carla Dias', 'Filiação', '2026-11-01', 'concluida', 'favoravel', '2026-11-20') returning id`);
  const [{ id: cad }] = await q(`insert into comite_cadastros (numero, ano, seq, token, tipo, nome, documento, email, telefone, dados, situacao, demanda_id, pacote)
    values ('CAD-900', 2026, 900, 'tok-900', 'pf', 'Carla Dias', '39053344705', 'carla@teste.test', '62977776666', '{"susep":"998877","cidade":"Rio Verde"}', 'no_comite', $1, $2) returning id`,
  [dem, Buffer.from('%PDF-1.4 ficha')]);
  await q(`insert into comite_cadastro_arquivos (cadastro_id, slot, nome, tipo, tamanho, sha256, conteudo) values ($1, 'rg', 'rg.pdf', 'application/pdf', 3, 'x', $2)`, [cad, Buffer.from('abc')]);
  const pendentes = ok(await pedir('/api/associados/filiacoes', { cookie: adm }));
  assert.equal(pendentes.length, 1);
  assert.equal(ok(await pedir('/api/associados/painel', { cookie: adm })).filiacoes, 1);
  ids.carla = ok(await pedir(`/api/associados/filiacoes/${cad}`, { method: 'POST', cookie: adm })).id;
  const carla = ok(await pedir(`/api/associados/ficha/${ids.carla}`, { cookie: adm }));
  assert.equal(carla.associado.susep, '998877');
  assert.equal(carla.associado.cidade, 'Rio Verde');
  assert.equal(carla.associado.filiado_em, '2026-11-20');
  assert.deepEqual(carla.documentos.map((d) => d.nome).sort(), ['Ficha de filiação CAD-900.pdf', 'rg.pdf']);
  assert.equal(ok(await pedir('/api/associados/filiacoes', { cookie: adm })).length, 0);
  assert.equal((await pedir(`/api/associados/filiacoes/${cad}`, { method: 'POST', cookie: adm })).status, 409);
});

let assoc; // sessão da Ana na área
test('área do associado: convite, senha, login por CPF e telas', async () => {
  const conv = ok(await pedir(`/api/associados/ficha/${ids.ana}/convite`, { method: 'POST', cookie: adm }));
  assert.match(conv.link, /\/associado#\/convite\/[\w-]{20,}$/);
  assert.match(conv.whatsapp, /^https:\/\/wa\.me\/5562999990001\?text=/);
  const token = conv.link.split('#/convite/')[1];
  const info = ok(await pedir(`/api/area/convite/${token}`));
  assert.equal(info.nome, 'Ana Souza Lima');
  assert.doesNotMatch(info.documento, /52998224725/);
  assert.equal((await pedir(`/api/area/convite/${token}`, { body: { senha: '52998224725' } })).status, 422, 'CPF como senha');
  const criada = await pedir(`/api/area/convite/${token}`, { body: { senha: 'senha-da-ana-1' } });
  assert.equal(criada.status, 200);
  assert.match(criada.cookie, /^sessao_assoc=/);
  assert.equal((await pedir(`/api/area/convite/${token}`, { body: { senha: 'outra-senha-1' } })).status, 404, 'uso único');

  // A sessão da área não abre o painel da equipe, e a da equipe não abre a área.
  assert.equal((await pedir('/api/associados', { cookie: criada.cookie })).status, 401);
  assert.equal((await pedir('/api/area/eu', { cookie: adm })).status, 401);

  assert.equal((await pedir('/api/area/entrar', { body: { documento: '529.982.247-25', senha: 'errada-123' } })).status, 401);
  const login = await pedir('/api/area/entrar', { body: { documento: '529.982.247-25', senha: 'senha-da-ana-1' } });
  assert.equal(login.status, 200);
  assoc = login.cookie;
  const eu = ok(await pedir('/api/area/eu', { cookie: assoc }));
  assert.equal(eu.associado.nome, 'Ana Souza Lima');
  assert.equal(eu.associado.com_direitos, true);
  assert.equal(eu.como_pagar, 'Pix: (62) 3945-0808');
  assert.match(eu.qr, /<svg/);
  assert.equal(eu.associado.observacoes, undefined);

  const cont = ok(await pedir('/api/area/conteudos', { cookie: assoc }));
  assert.equal(cont.conteudos.filter((c) => c.secao === 'beneficio').length, 7);
  assert.equal(cont.conteudos.filter((c) => c.secao === 'orientacao').length, 4);
  assert.ok(cont.conteudos.every((c) => c.conferir === undefined), 'nota interna não vai para o associado');
  const contrib = ok(await pedir('/api/area/contribuicoes', { cookie: assoc }));
  assert.ok(contrib.linhas.every((c) => c.associado_id === ids.ana));
  ok(await pedir('/api/area/dados', { method: 'PATCH', body: { email: 'ana.nova@teste.test', telefone: '62999990002' }, cookie: assoc }));
  assert.equal(ok(await pedir(`/api/associados/ficha/${ids.ana}`, { cookie: adm })).associado.email, 'ana.nova@teste.test');
});

test('pedidos: benefício com pedido, pausa bloqueia, equipe responde e o associado vê', async () => {
  const sesc = ok(await pedir('/api/area/conteudos', { cookie: assoc })).conteudos.find((c) => c.titulo === 'Sesc Goiás');
  assert.equal(sesc.aceita_pedido, true);
  const p = ok(await pedir('/api/area/pedidos', { body: { conteudo_id: sesc.id, texto: 'Para mim e meu filho de 15 anos.' }, cookie: assoc }));
  ok(await pedir(`/api/area/pedidos/${p.id}/arquivos?nome=certidao.pdf`, { raw: Buffer.from('%PDF-1.4 c'), cookie: assoc }));
  assert.equal((await pedir('/api/area/pedidos', { body: { assunto: 'x' }, cookie: assoc })).status, 422, 'sem texto');
  // Conteúdo sem pedido não aceita.
  const issqn = ok(await pedir('/api/area/conteudos', { cookie: assoc })).conteudos.find((c) => c.titulo === 'Estatuto, Código de Ética e Regimento');
  assert.equal((await pedir('/api/area/pedidos', { body: { conteudo_id: issqn.id }, cookie: assoc })).status, 404);

  // Com a Ana suspensa, o benefício fica pausado e o pedido é recusado na hora.
  ok(await pedir(`/api/associados/ficha/${ids.ana}/situacao`, { body: { status: 'suspenso', motivo: 'Teste de pausa' }, cookie: adm }));
  const pausado = ok(await pedir('/api/area/conteudos', { cookie: assoc }));
  assert.equal(pausado.com_direitos, false);
  assert.equal(pausado.conteudos.find((c) => c.id === sesc.id).bloqueado, true);
  assert.equal(pausado.conteudos.find((c) => c.id === issqn.id).bloqueado, false, 'orientação continua aberta');
  assert.equal((await pedir('/api/area/pedidos', { body: { conteudo_id: sesc.id }, cookie: assoc })).status, 403);
  ok(await pedir(`/api/associados/ficha/${ids.ana}/situacao`, { body: { status: 'ativo' }, cookie: adm }));

  const fila = ok(await pedir('/api/associados-pedidos', { cookie: adm }));
  assert.equal(fila.linhas.length, 1);
  const det = ok(await pedir(`/api/associados-pedidos/${p.id}`, { cookie: adm }));
  assert.equal(det.pedido.conteudo, 'Sesc Goiás');
  assert.equal(det.arquivos.length, 1);
  assert.equal((await pedir(`/api/associados-pedidos/${p.id}/responder`, { body: { status: 'atendido' }, cookie: adm })).status, 422, 'sem resposta');
  ok(await pedir(`/api/associados-pedidos/${p.id}/responder`, { body: { status: 'atendido', resposta: 'Autorização emitida. Retire na secretaria.' }, cookie: adm }));
  const meus = ok(await pedir('/api/area/pedidos', { cookie: assoc }));
  assert.equal(meus.linhas[0].status, 'atendido');
  assert.equal(meus.linhas[0].resposta, 'Autorização emitida. Retire na secretaria.');
  // O associado abre o arquivo do próprio pedido.
  const arq = meus.linhas[0].arquivos[0];
  assert.equal((await pedir(`/api/area/pedidos/arquivos/${arq.id}`, { cookie: assoc })).status, 200);
});

test('benefícios: a secretaria edita, despublica e anexa; o associado só vê o publicado', async () => {
  const lista = ok(await pedir('/api/area-conteudos', { cookie: adm })).conteudos;
  const zz = lista.find((c) => c.titulo === 'Postos Z+Z');
  assert.ok(zz.conferir, 'equipe vê a nota interna');
  assert.equal((await pedir(`/api/area-conteudos/${zz.id}`, { method: 'PUT', body: { ...zz, links: [{ rotulo: 'App', url: 'javascript:alert(1)' }] }, cookie: adm })).status, 422);
  ok(await pedir(`/api/area-conteudos/${zz.id}`, { method: 'PUT', body: { ...zz, publicado: false }, cookie: adm }));
  assert.equal(ok(await pedir('/api/area/conteudos', { cookie: assoc })).conteudos.some((c) => c.id === zz.id), false);
  const novo = ok(await pedir('/api/area-conteudos', { body: { secao: 'orientacao', categoria: 'Tributos', titulo: 'Simples Nacional', resumo: 'Como a corretora enquadra a atividade.', passos: ['Fale com o contador', ''], links: [{ rotulo: 'Receita', url: 'https://www.gov.br/receitafederal' }], publicado: true }, cookie: adm }));
  ok(await pedir(`/api/area-conteudos/${novo.id}/arquivos?nome=guia.pdf`, { raw: Buffer.from('%PDF-1.4 g'), cookie: adm }));
  const visto = ok(await pedir('/api/area/conteudos', { cookie: assoc })).conteudos.find((c) => c.id === novo.id);
  assert.deepEqual(visto.passos, ['Fale com o contador']);
  assert.equal(visto.arquivos.length, 1);
  assert.equal((await pedir(`/api/area/arquivos/${visto.arquivos[0].id}`, { cookie: assoc })).status, 200);
});

test('carteirinha pública mostra só nome e situação; desligar tira o acesso à área', async () => {
  const { associado } = ok(await pedir(`/api/associados/ficha/${ids.ana}`, { cookie: adm }));
  const c = ok(await pedir(`/api/publico/carteira/${associado.carteira}`));
  assert.deepEqual(Object.keys(c).sort(), ['hoje', 'nome', 'situacao', 'valida']);
  assert.equal(c.valida, true);
  assert.equal((await pedir('/api/publico/carteira/0000000000')).status, 404);
  const pagina = await pedir(`/carteira/${associado.carteira}`);
  assert.equal(pagina.status, 200);
  assert.match(pagina.corpo, /Carteirinha do associado/);

  ok(await pedir(`/api/associados/ficha/${ids.ana}/situacao`, { body: { status: 'desligado', motivo: 'Pediu desligamento' }, cookie: adm }));
  assert.equal((await pedir('/api/area/eu', { cookie: assoc })).status, 401);
  assert.equal((await pedir('/api/area/entrar', { body: { documento: ANA, senha: 'senha-da-ana-1' } })).status, 401);
  assert.equal(ok(await pedir(`/api/publico/carteira/${associado.carteira}`)).valida, false);
  assert.equal((await pedir(`/api/associados/ficha/${ids.ana}/convite`, { method: 'POST', cookie: adm })).status, 422);
});

test('planilha: prévia conta novos e desligados; "quadro completo" desliga quem ficou de fora', async () => {
  const csv = Buffer.from(`Nome;CPF/CNPJ\nAna Souza Lima;${ANA}\nCorretora Exemplo Ltda;${CORRETORA}\nDiego Novo;153.509.460-56\n`);
  const previa = ok(await pedir('/api/associados/importar?arquivo=q.csv&substituir=1', { raw: csv, cookie: adm }));
  assert.equal(previa.validos, 3);
  assert.equal(previa.novos, 1);
  assert.equal(previa.sairiam, 2, 'Beto e Carla');
  ok(await pedir('/api/associados/importar?arquivo=q.csv&substituir=1&confirmar=1', { raw: csv, cookie: adm }));
  const quadro = ok(await pedir('/api/associados', { cookie: adm })).linhas.map((a) => a.nome).sort();
  assert.deepEqual(quadro, ['Ana Souza Lima', 'Corretora Exemplo Ltda', 'Diego Novo']);
  const beto = ok(await pedir(`/api/associados/ficha/${ids.beto}`, { cookie: adm })).associado;
  assert.equal(beto.status, 'desligado');
  assert.match(beto.status_motivo, /Fora da planilha/);
  // A Ana, que estava desligada, volta ao quadro pela planilha.
  assert.equal(ok(await pedir(`/api/associados/ficha/${ids.ana}`, { cookie: adm })).associado.status, 'ativo');
});

test('a ficha e o registro guardam tudo com o nome de quem fez', async () => {
  const reg = ok(await pedir('/api/associados/registro', { cookie: adm }));
  assert.ok(reg.some((r) => /definiu a pausa dos benefícios após 30 dias/.test(r.acao)));
  assert.ok(reg.some((r) => /fez o pedido "Sesc Goiás"/.test(r.acao) && /\(associado\)/.test(r.autor_nome)));
  const [{ n }] = await q('select count(*)::int as n from associados_registro where autor_nome is null');
  assert.equal(n, 0);
});

test('valor com ponto decimal não vira milhar', async () => {
  const id = ok(await pedir('/api/associados', { body: { documento: '73195426846', nome: 'Carla Ponto Decimal' }, cookie: adm })).id;
  const c = ok(await pedir(`/api/associados/ficha/${id}/contribuicoes`, { body: { competencia: '2026-01', descricao: 'Mensalidade', vencimento: '2026-01-10', valor: '80.50' }, cookie: adm }));
  ok(await pedir(`/api/contribuicoes/${c.id}/baixa`, { body: { pago_em: '2026-01-10', valor_pago: '1.250,00', meio: 'pix' }, cookie: adm }));
  const f = ok(await pedir(`/api/associados/ficha/${id}`, { cookie: adm }));
  const l = f.contribuicoes.find((x) => x.id === c.id);
  assert.equal(Number(l.valor), 80.5);
  assert.equal(Number(l.valor_pago), 1250);
});

test('endereço completo e consultas internas de SUSEP e CEP (só para quem entrou)', async () => {
  const susep = await import('./susep.js');
  const cep = await import('./cep.js');
  const json = (corpo) => ({ ok: true, status: 200, json: async () => corpo });
  susep.trocarBusca(async () => json({ retorno: { registros: [{ cpfCnpj: '***985426**', protocolo: '202099999', situacao: 'Ativo', produtos: 'Danos', nome: 'Eva Corretora' }] } }));
  cep.trocarBusca(async (url) => (url.includes('brasilapi') ? json({ street: 'Rua 1', neighborhood: 'Setor Oeste', city: 'Goiânia', state: 'go' }) : json({})));
  assert.equal((await pedir('/api/susep/71298542600')).status, 401);
  assert.equal((await pedir('/api/cep/74110010')).status, 401);
  const s = ok(await pedir('/api/susep/71298542600', { cookie: adm }));
  assert.deepEqual([s.found, s.numero, s.nome, s.ativo], [true, '202099999', 'Eva Corretora', true]);
  const e = ok(await pedir('/api/cep/74110-010', { cookie: adm }));
  assert.deepEqual([e.rua, e.bairro, e.cidade, e.uf], ['Rua 1', 'Setor Oeste', 'Goiânia', 'GO']);
  const id = ok(await pedir('/api/associados', { body: { documento: '71298542600', nome: 'Eva Corretora', susep: s.numero, cep: '74110-010', rua: 'Rua 1', numero: '10', bairro: 'Setor Oeste', cidade: 'Goiânia', uf: 'go' }, cookie: adm })).id;
  let a = ok(await pedir(`/api/associados/ficha/${id}`, { cookie: adm })).associado;
  assert.deepEqual([a.cep, a.rua, a.numero, a.uf], ['74110010', 'Rua 1', '10', 'GO']);
  assert.equal((await pedir(`/api/associados/ficha/${id}`, { method: 'PATCH', body: { cep: '7411' }, cookie: adm })).status, 422);
  assert.equal((await pedir(`/api/associados/ficha/${id}`, { method: 'PATCH', body: { uf: 'Goiás' }, cookie: adm })).status, 422);
  ok(await pedir(`/api/associados/ficha/${id}`, { method: 'PATCH', body: { complemento: 'Sala 2' }, cookie: adm }));
  a = ok(await pedir(`/api/associados/ficha/${id}`, { cookie: adm })).associado;
  assert.deepEqual([a.complemento, a.rua], ['Sala 2', 'Rua 1'], 'o que não veio no pedido fica como estava');
});

test('formas de lançamento: anuidade à vista com o desconto da regra, parcelada e sem cobrança em dobro no ano', async () => {
  ok(await pedir('/api/associados/ajustes', { method: 'PUT', body: {
    padrao: { descricao: 'Mensalidade', valor: '80', dia: 10, anual: '900', avista_pct: '10', parcelas_max: 10 }, alcadas: { financeiro: '5', gestor: '15' } }, cookie: adm }));
  const aj = ok(await pedir('/api/associados/ajustes', { cookie: adm }));
  assert.deepEqual([aj.padrao.anual, aj.padrao.avista_pct, aj.alcadas.financeiro, aj.alcadas.gestor], ['900', 10, 5, 15]);
  ids.x = ok(await pedir('/api/associados', { body: { documento: '28491736573', nome: 'Xavier Anual' }, cookie: adm })).id;
  ids.y = ok(await pedir('/api/associados', { body: { documento: '51928374646', nome: 'Yara Parcelada' }, cookie: adm })).id;
  const anual = { plano: 'anual', ano: '2028', vencimento: '2028-01-10', valor: '900' };
  const pv = ok(await pedir(`/api/associados/ficha/${ids.x}/contribuicoes`, { body: { ...anual, previa: true }, cookie: adm }));
  assert.deepEqual([pv.total, pv.regra, pv.linhas.length], ['810.00', '90.00', 1]);
  ok(await pedir(`/api/associados/ficha/${ids.x}/contribuicoes`, { body: anual, cookie: adm }));
  let c = ok(await pedir(`/api/associados/ficha/${ids.x}`, { cookie: adm })).contribuicoes[0];
  assert.deepEqual([c.descricao, c.plano, c.valor, c.valor_cheio, c.desconto], ['Anuidade 2028', 'anual', '810.00', '900.00', '90.00']);
  const dobra = await pedir(`/api/associados/ficha/${ids.x}/contribuicoes`, { body: { plano: 'mensal', competencia: '2028-03', descricao: 'Mensalidade', vencimento: '2028-03-10', valor: '80' }, cookie: adm });
  assert.equal(dobra.status, 409);
  assert.match(dobra.corpo.erro, /em dobro/);
  assert.equal((await pedir(`/api/associados/ficha/${ids.x}/contribuicoes`, { body: { ...anual, plano: 'parcelado', parcelas: 3 }, cookie: adm })).status, 409);
  // Taxa avulsa no mesmo ano não é mensalidade: passa.
  ok(await pedir(`/api/associados/ficha/${ids.x}/contribuicoes`, { body: { plano: 'mensal', competencia: '2028-03', descricao: 'Taxa de evento', vencimento: '2028-03-10', valor: '30' }, cookie: adm }));

  ok(await pedir(`/api/associados/ficha/${ids.y}/contribuicoes`, { body: { plano: 'parcelado', ano: '2028', parcelas: 3, vencimento: '2028-01-31', valor: '1000' }, cookie: adm }));
  const ps = ok(await pedir(`/api/associados/ficha/${ids.y}`, { cookie: adm })).contribuicoes.filter((x) => x.plano === 'parcelado').sort((p, q) => p.parcela - q.parcela);
  assert.deepEqual(ps.map((x) => [x.parcela, x.parcelas, x.valor, x.vencimento]), [[1, 3, '333.34', '2028-01-31'], [2, 3, '333.33', '2028-02-29'], [3, 3, '333.33', '2028-03-31']]);
  assert.equal(new Set(ps.map((x) => x.grupo)).size, 1);
  assert.equal((await pedir(`/api/associados/ficha/${ids.y}/contribuicoes`, { body: { plano: 'parcelado', ano: '2028', parcelas: 11, vencimento: '2028-01-31', valor: '1000' }, cookie: adm })).status, 422);

  // Lote: quem tem a anuidade de 2028 não recebe a mensalidade de 2028.
  const lote = ok(await pedir('/api/contribuicoes/lote', { body: { plano: 'mensal', competencia: '2028-06', descricao: 'Mensalidade', vencimento: '2028-06-10', valor: '80' }, cookie: adm }));
  const quadro = ok(await pedir('/api/associados', { cookie: adm })).linhas.filter((a) => a.status !== 'desligado').length;
  assert.equal(lote.entram, quadro - 2);
  assert.equal(lote.ja_lancados, 2);
  const loteAnual = ok(await pedir('/api/contribuicoes/lote', { body: { plano: 'anual', ano: '2028', vencimento: '2028-01-10', valor: '900' }, cookie: adm }));
  assert.equal(loteAnual.ja_lancados, 2);
  assert.equal(loteAnual.por_associado, 'R$\u00a0810,00');
});

test('alçada de desconto: dentro vale na hora; acima espera outro gestor; recusa pede motivo; baixa a menor respeita a alçada', async () => {
  const fin = ids.fin.cookie;
  const g2 = await ids.novo('gestor2', 'gestor');
  const z = ok(await pedir('/api/associados', { body: { documento: '63718452928', nome: 'Zuleica Desconto' }, cookie: adm })).id;
  const mes = (m, extra = {}) => ({ plano: 'mensal', competencia: `2029-0${m}`, descricao: 'Mensalidade', vencimento: `2029-0${m}-10`, valor: '100', ...extra });
  const sem = await pedir(`/api/associados/ficha/${z}/contribuicoes`, { body: mes(1, { desconto: '5' }), cookie: fin });
  assert.equal(sem.status, 422, 'desconto sem motivo');
  let r = ok(await pedir(`/api/associados/ficha/${z}/contribuicoes`, { body: mes(1, { desconto: '5', desconto_motivo: 'Acordo antigo' }), cookie: fin }));
  assert.equal(r.precisa_aprovacao, false);
  r = ok(await pedir(`/api/associados/ficha/${z}/contribuicoes`, { body: mes(2, { desconto: '20', desconto_motivo: 'Corretor novo' }), cookie: fin }));
  assert.equal(r.precisa_aprovacao, true);
  r = ok(await pedir(`/api/associados/ficha/${z}/contribuicoes`, { body: mes(3, { desconto: '30', desconto_tipo: 'valor', desconto_motivo: 'Pedido do presidente' }), cookie: adm }));
  assert.equal(r.precisa_aprovacao, true, '30% passa da alçada do gestor (15%)');
  assert.equal((await pedir(`/api/associados/ficha/${z}/contribuicoes`, { body: mes(4, { desconto: '100', desconto_motivo: 'Isento' }), cookie: adm })).status, 422);

  let f = ok(await pedir(`/api/associados/ficha/${z}`, { cookie: adm }));
  const por = (m) => f.contribuicoes.find((x) => x.competencia === `2029-0${m}`);
  assert.deepEqual([por(1).valor, por(1).desconto], ['95.00', '5.00']);
  assert.deepEqual([por(2).valor, por(2).desconto_pedido], ['100.00', '20.00']);
  const pend = ok(await pedir('/api/associados/descontos', { cookie: adm }));
  const doFin = pend.find((x) => x.associado_id === z && x.pedido_por === 'Pessoa financeiro');
  const doAdm = pend.find((x) => x.associado_id === z && x.pedido_por !== 'Pessoa financeiro');
  assert.ok(doFin && doAdm);
  assert.equal(ok(await pedir('/api/associados/painel', { cookie: adm })).descontos_pendentes, 2);

  assert.equal((await pedir(`/api/associados/descontos/${doFin.id}/decidir`, { body: { aprovar: true }, cookie: fin })).status, 403, 'financeiro não decide');
  assert.equal((await pedir(`/api/associados/descontos/${doAdm.id}/decidir`, { body: { aprovar: true }, cookie: adm })).status, 403, 'quem pediu não aprova');
  assert.equal((await pedir(`/api/associados/descontos/${doAdm.id}/decidir`, { body: { aprovar: false }, cookie: g2.cookie })).status, 422, 'recusa sem motivo');
  ok(await pedir(`/api/associados/descontos/${doAdm.id}/decidir`, { body: { aprovar: false, resposta: 'Fora da política' }, cookie: g2.cookie }));
  ok(await pedir(`/api/associados/descontos/${doFin.id}/decidir`, { body: { aprovar: true }, cookie: adm }));
  assert.equal((await pedir(`/api/associados/descontos/${doFin.id}/decidir`, { body: { aprovar: true }, cookie: g2.cookie })).status, 409);
  f = ok(await pedir(`/api/associados/ficha/${z}`, { cookie: adm }));
  assert.deepEqual([por(2).valor, por(2).desconto, por(2).desconto_pedido], ['80.00', '20.00', null]);
  assert.deepEqual([por(3).valor, por(3).desconto, por(3).desconto_pedido], ['100.00', '0.00', null]);
  assert.deepEqual(f.descontos.map((x) => x.situacao).sort(), ['aprovado', 'recusado']);

  // Desconto numa contribuição já lançada: R$ 4 em 95 (4,21%) cabe na alçada do financeiro.
  ok(await pedir(`/api/contribuicoes/${por(1).id}/desconto`, { body: { desconto: '4', desconto_tipo: 'valor', desconto_motivo: 'Arredondar' }, cookie: fin }));
  f = ok(await pedir(`/api/associados/ficha/${z}`, { cookie: adm }));
  assert.deepEqual([por(1).valor, por(1).desconto], ['91.00', '9.00']);
  // Baixa a menor é desconto: acima da alçada barra; dentro pede motivo.
  const baixa = (v, extra = {}) => pedir(`/api/contribuicoes/${por(3).id}/baixa`, { body: { pago_em: '2026-12-01', valor_pago: v, meio: 'pix', ...extra }, cookie: fin });
  assert.equal((await baixa('90')).status, 422);
  assert.equal((await baixa('97')).status, 422, 'sem motivo');
  ok(await baixa('97', { desconto_motivo: 'Tarifa do Pix' }));
  f = ok(await pedir(`/api/associados/ficha/${z}`, { cookie: adm }));
  assert.deepEqual([por(3).situacao, por(3).valor_pago, por(3).desconto], ['paga', '97.00', '3.00']);
  assert.ok(f.registro.some((x) => /recusou o desconto de 30% .*Fora da política/.test(x.acao)));
  assert.ok(f.registro.some((x) => /aprovou o desconto de 20%/.test(x.acao)));
});
