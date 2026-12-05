// Suporte: chamado com foto e informações do sistema, quem vê o quê, atendimento, prazo em horas úteis e aviso no celular.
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
const { trocarEnvio } = await import('./avisos.js');
const { somarHorasUteis, horasUteisEntre, limparTexto } = await import('./suporte.js');
const servidor = await subir(0);
const base = `http://localhost:${servidor.address().port}`;
test.after(async () => { servidor.close(); await fechar(); });

const enviados = [];
trocarEnvio(async (assinatura, corpo) => { enviados.push({ endpoint: assinatura.endpoint, ...JSON.parse(corpo) }); });

const pedir = async (caminho, { method, body, raw, cookie = '' } = {}) => {
  const r = await fetch(base + caminho, {
    method: method || (body || raw ? 'POST' : 'GET'),
    headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', ...(cookie ? { cookie } : {}) },
    body: raw ?? (body && JSON.stringify(body)),
  });
  const set = r.headers.get('set-cookie') || '';
  const tipo = r.headers.get('content-type') || '';
  return {
    status: r.status, tipo, disposicao: r.headers.get('content-disposition') || '',
    corpo: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), cookie: set.startsWith('sessao=') ? set.split(';')[0] : '',
  };
};
const entrar = async (email, senha) => {
  const r = await pedir('/api/login', { body: { email, senha } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.cookie;
};
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

let adm;
let ana;
let beto;
async function pessoa(chave) {
  const r = await pedir('/api/membros/pessoas', { body: { nome: `Pessoa ${chave}`, email: `${chave}@teste.test`, vinculo: 'funcionario' }, cookie: adm });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const c = await pedir(`/api/acesso/convite/${r.corpo.link.split('#/convite/')[1]}`, { body: { senha: `senha-${chave}-123` } });
  assert.equal(c.status, 200);
  return { id: r.corpo.id, cookie: c.cookie };
}

test('horas úteis: seg. a sex., 8h às 18h de Brasília', () => {
  // Sexta 17h (20h UTC) + 2 h úteis = segunda 9h (12h UTC).
  assert.equal(somarHorasUteis('2026-12-04T20:00:00Z', 2).toISOString(), '2026-12-07T12:00:00.000Z');
  // Sábado conta a partir de segunda 8h.
  assert.equal(somarHorasUteis('2026-12-05T15:00:00Z', 8).toISOString(), '2026-12-07T19:00:00.000Z');
  // Antes das 8h começa às 8h.
  assert.equal(somarHorasUteis('2026-12-07T09:00:00Z', 1).toISOString(), '2026-12-07T12:00:00.000Z');
  assert.equal(horasUteisEntre('2026-12-04T20:00:00Z', '2026-12-07T12:00:00Z'), 2);
  assert.equal(horasUteisEntre('2026-12-05T12:00:00Z', '2026-12-06T20:00:00Z'), 0);
});

test('limpeza: CPF, CNPJ, e-mail e códigos não ficam guardados', () => {
  const t = limparTexto('cpf 123.456.789-09 cnpj 12.345.678/0001-90 mail fulano@x.com tk eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc');
  assert.doesNotMatch(t, /123\.456|12\.345|fulano@|eyJhbG/);
});

test('abrir chamado com foto e contexto; o administrador recebe o aviso', async () => {
  adm = await entrar('gestor@teste.test', 'senha-de-teste-123');
  ana = await pessoa('ana');
  beto = await pessoa('beto');
  const [eu] = await q('select id from usuarios where email = $1', ['gestor@teste.test']);
  await q("insert into push_assinaturas (endpoint, p256dh, auth, usuario_id) values ('https://fcm.googleapis.com/fcm/send/adm', 'x', 'y', $1)", [eu.id]);
  await q("insert into push_assinaturas (endpoint, p256dh, auth, usuario_id) values ('https://fcm.googleapis.com/fcm/send/ana', 'x', 'y', $1)", [ana.id]);

  assert.equal((await pedir('/api/suporte/chamados', { body: { titulo: 'ok' }, cookie: ana.cookie })).status, 422);
  assert.equal((await pedir('/api/suporte/chamados', { body: { titulo: 'Sem login' } })).status, 401);
  const r = await pedir('/api/suporte/chamados', {
    cookie: ana.cookie,
    body: {
      titulo: 'O QR da portaria não abre', descricao: 'Toquei em Abrir portaria e ficou em branco.', tipo: 'erro', prioridade: 'urgente',
      contexto: { rota: '#/evento/3', senha: 'nao-guarda', pessoa: { nome: 'Pessoa ana', cpf: '12345678909' }, erros_recentes: [{ texto: 'falhou para ana@teste.test' }] },
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.numero_txt, 'SUP-0001');
  assert.equal(r.corpo.sla_horas, 2);
  assert.ok(enviados.some((e) => e.endpoint.endsWith('/adm') && e.titulo === 'Suporte SUP-0001' && e.url === `/admin#/chamado/${r.corpo.id}`));
  assert.ok(!enviados.some((e) => e.endpoint.endsWith('/ana')), 'quem abriu não recebe o próprio aviso');

  const id = r.corpo.id;
  const foto = await pedir(`/api/suporte/chamados/${id}/anexos?origem=captura&nome=tela.png`, { raw: PNG, cookie: ana.cookie });
  assert.equal(foto.status, 200, JSON.stringify(foto.corpo));
  // Só uma foto da tela; tipo estranho não entra.
  assert.equal((await pedir(`/api/suporte/chamados/${id}/anexos?origem=captura&nome=tela2.png`, { raw: PNG, cookie: ana.cookie })).status, 409);
  assert.equal((await pedir(`/api/suporte/chamados/${id}/anexos?nome=virus.exe`, { raw: PNG, cookie: ana.cookie })).status, 422);
  assert.equal((await pedir(`/api/suporte/chamados/${id}/anexos?nome=planilha.xlsx`, { raw: PNG, cookie: ana.cookie })).status, 200);

  const d = (await pedir(`/api/suporte/chamados/${id}`, { cookie: ana.cookie })).corpo;
  assert.equal(d.atende, false);
  assert.equal(d.chamado.contexto.senha, undefined);
  assert.equal(d.chamado.contexto.pessoa.cpf, undefined);
  assert.doesNotMatch(JSON.stringify(d.chamado.contexto), /ana@teste/);
  assert.equal(d.anexos.length, 2);
  const img = await pedir(`/api/suporte/anexos/${d.anexos[0].id}`, { cookie: ana.cookie });
  assert.equal(img.tipo, 'image/png');
  assert.match(img.disposicao, /^inline/);
  const xls = await pedir(`/api/suporte/anexos/${d.anexos[1].id}`, { cookie: ana.cookie });
  assert.match(xls.disposicao, /^attachment/);
});

test('cada um vê só os próprios chamados; o administrador vê a fila', async () => {
  const [c] = await q('select id from suporte_chamados where numero = 1');
  assert.equal((await pedir(`/api/suporte/chamados/${c.id}`, { cookie: beto.cookie })).status, 404);
  const [a] = await q('select id from suporte_anexos where chamado_id = $1 limit 1', [c.id]);
  assert.equal((await pedir(`/api/suporte/anexos/${a.id}`, { cookie: beto.cookie })).status, 404);
  assert.equal((await pedir('/api/suporte/chamados', { cookie: beto.cookie })).corpo.chamados.length, 0);
  const fila = (await pedir('/api/suporte/chamados', { cookie: adm })).corpo;
  assert.equal(fila.atende, true);
  assert.equal(fila.chamados.length, 1);
  assert.equal(fila.chamados[0].numero_txt, 'SUP-0001');
  assert.equal((await pedir(`/api/suporte/chamados/${c.id}`, { method: 'PATCH', body: { status: 'em_andamento' }, cookie: beto.cookie })).status, 403);
  const resumo = (await pedir('/api/suporte/resumo', { cookie: adm })).corpo;
  assert.equal(resumo.abertos, 1);
  assert.equal(resumo.sem_resposta, 1);
});

test('atendimento: resposta, prioridade, resolver com recado e reabrir ao escrever', async () => {
  const [c] = await q('select id from suporte_chamados where numero = 1');
  enviados.length = 0;
  let r = await pedir(`/api/suporte/chamados/${c.id}/mensagens`, { body: { texto: 'Qual navegador você usa?' }, cookie: adm });
  assert.equal(r.status, 200);
  assert.ok(enviados.some((e) => e.endpoint.endsWith('/ana')), 'quem abriu recebe a resposta');
  r = await pedir(`/api/suporte/chamados/${c.id}`, { method: 'PATCH', body: { status: 'aguardando', prioridade: 'alta' }, cookie: adm });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  let d = (await pedir(`/api/suporte/chamados/${c.id}`, { cookie: adm })).corpo;
  assert.ok(d.chamado.primeira_resposta_em);
  assert.equal(d.chamado.sla_horas, 4);
  assert.equal((await pedir('/api/suporte/resumo', { cookie: ana.cookie })).corpo.aguardando, 1);
  // A resposta de quem abriu tira o chamado de "aguardando".
  r = await pedir(`/api/suporte/chamados/${c.id}/mensagens`, { body: { texto: 'Safari no iPhone.', com_arquivo: true }, cookie: ana.cookie });
  assert.equal((await pedir(`/api/suporte/chamados/${c.id}/anexos?nome=print.png&evento=${r.corpo.evento_id}`, { raw: PNG, cookie: ana.cookie })).status, 200);
  d = (await pedir(`/api/suporte/chamados/${c.id}`, { cookie: ana.cookie })).corpo;
  assert.equal(d.chamado.status, 'em_andamento');
  assert.ok(d.anexos.some((a) => a.evento_id === r.corpo.evento_id));
  // Resolver pede a resposta.
  assert.equal((await pedir(`/api/suporte/chamados/${c.id}`, { method: 'PATCH', body: { status: 'resolvido' }, cookie: adm })).status, 422);
  enviados.length = 0;
  r = await pedir(`/api/suporte/chamados/${c.id}`, { method: 'PATCH', body: { status: 'resolvido', texto: 'Corrigido. Pode atualizar e testar.' }, cookie: adm });
  assert.equal(r.status, 200);
  assert.ok(enviados.some((e) => e.endpoint.endsWith('/ana') && e.mensagem.includes('Corrigido')));
  d = (await pedir(`/api/suporte/chamados/${c.id}`, { cookie: ana.cookie })).corpo;
  assert.ok(d.chamado.resolvido_em);
  assert.equal(d.chamado.atrasado, false);
  // Quem abriu escreve de novo: reabre.
  await pedir(`/api/suporte/chamados/${c.id}/mensagens`, { body: { texto: 'Voltou a acontecer.' }, cookie: ana.cookie });
  d = (await pedir(`/api/suporte/chamados/${c.id}`, { cookie: ana.cookie })).corpo;
  assert.equal(d.chamado.status, 'aberto');
  assert.equal(d.chamado.resolvido_em, null);
  assert.deepEqual(d.eventos.map((e) => e.tipo), ['abertura', 'comentario', 'status', 'prioridade', 'comentario', 'status', 'status', 'comentario', 'status']);
});

test('responsável só de Membros e acessos; a cópia de segurança leva o suporte', async () => {
  const [c] = await q('select id from suporte_chamados where numero = 1');
  assert.equal((await pedir(`/api/suporte/chamados/${c.id}`, { method: 'PATCH', body: { responsavel_id: beto.id }, cookie: adm })).status, 422);
  const [eu] = await q('select id from usuarios where email = $1', ['gestor@teste.test']);
  assert.equal((await pedir(`/api/suporte/chamados/${c.id}`, { method: 'PATCH', body: { responsavel_id: eu.id }, cookie: adm })).status, 200);
  const { exportar } = await import('./backup.js');
  const copia = await exportar();
  assert.equal(copia.tabelas.suporte_chamados.length, 1);
  assert.ok(copia.tabelas.suporte_anexos.length >= 3);
});
