// Membros e acessos: perfis por módulo, convite de primeiro acesso, termo de sigilo, validade e registro.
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

const pedir = async (caminho, { method, body, cookie = '' } = {}) => {
  const r = await fetch(base + caminho, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body && JSON.stringify(body),
  });
  const set = r.headers.get('set-cookie') || '';
  const tipo = r.headers.get('content-type') || '';
  return { status: r.status, corpo: tipo.includes('json') ? await r.json() : await r.text(), cookie: set.startsWith('sessao=') ? set.split(';')[0] : '' };
};
const entrar = async (email, senha) => {
  const r = await pedir('/api/login', { body: { email, senha } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.cookie;
};
const tokenDe = (link) => link.split('#/convite/')[1];
const amanha = () => new Date(Date.now() + 864e5 * 30).toISOString().slice(0, 10);

let adm;
const pessoas = {};
// Cria a pessoa, usa o convite e devolve a sessão dela.
async function nova(chave, dados, { termo } = {}) {
  const r = await pedir('/api/membros/pessoas', { body: { nome: `Pessoa ${chave}`, email: `${chave}@teste.test`, ...dados }, cookie: adm });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.match(r.corpo.link, /^\/admin#\/convite\/[\w-]{20,}$/);
  const token = tokenDe(r.corpo.link);
  const c = await pedir(`/api/acesso/convite/${token}`, { body: { senha: `senha-${chave}-123`, termo } });
  assert.equal(c.status, 200, JSON.stringify(c.corpo));
  pessoas[chave] = { id: r.corpo.id, cookie: c.cookie, token };
  return pessoas[chave];
}
const dar = (chave, modulo, perfil) => pedir(`/api/membros/pessoas/${pessoas[chave].id}/acessos/${modulo}`, { method: 'PUT', body: { perfil }, cookie: adm });

test('o primeiro administrador nasce com os quatro módulos', async () => {
  adm = await entrar('gestor@teste.test', 'senha-de-teste-123');
  const eu = (await pedir('/api/eu', { cookie: adm })).corpo;
  assert.deepEqual(eu.acessos, { eventos: 'gestor', associados: 'gestor', comunicacao: 'completo', membros: 'administrador' });
  assert.equal(eu.termo_pendente, false);
});

test('convite: link de uso único cria a senha; sem módulos, nada abre', async () => {
  const p = await nova('semnada', { vinculo: 'funcionario' });
  assert.ok(p.cookie, 'o convite já abre a sessão');
  assert.equal((await pedir('/api/eventos', { cookie: p.cookie })).status, 403);
  assert.equal((await pedir('/api/membros/pessoas', { cookie: p.cookie })).status, 403);
  // O mesmo link não serve duas vezes.
  assert.equal((await pedir(`/api/acesso/convite/${p.token}`)).status, 404);
  assert.equal((await pedir(`/api/acesso/convite/${p.token}`, { body: { senha: 'outra-senha-123' } })).status, 404);
  // Entra com a senha que criou.
  await entrar('semnada@teste.test', 'senha-semnada-123');
  // Senha curta não passa; e-mail repetido não cria outra pessoa.
  const r = await pedir('/api/membros/pessoas', { body: { nome: 'Outra', email: 'semnada@teste.test' }, cookie: adm });
  assert.equal(r.status, 409);
});

test('organizador cria eventos, mas não vê CPF, associados, finanças nem acessos', async () => {
  const p = await nova('org', { vinculo: 'funcionario' });
  assert.equal((await dar('org', 'eventos', 'organizador')).status, 200);
  const ev = await pedir('/api/eventos', { body: { nome: 'Encontro de Teste', tipo: 'aberto', quando: '2026-12-20T19:00', local: 'Sede' }, cookie: p.cookie });
  assert.equal(ev.status, 200, JSON.stringify(ev.corpo));
  pessoas.evento = ev.corpo;
  const insc = await pedir(`/api/publico/evento/${ev.corpo.slug}/inscricao`, {
    body: { nome: 'Ana Souza Lima', cpf: '529.982.247-25', telefone: '(62) 99999-1111', email: 'ana@x.com', empresa: 'Corretora', consentimento: true },
  });
  assert.equal(insc.status, 200, JSON.stringify(insc.corpo));
  const lista = (await pedir(`/api/eventos/${ev.corpo.id}/participantes`, { cookie: p.cookie })).corpo;
  assert.equal(lista[0].cpf, undefined);
  assert.match(lista[0].cpf_mascarado, /\*/);
  const ficha = (await pedir(`/api/participantes/${lista[0].id}`, { cookie: p.cookie })).corpo;
  assert.doesNotMatch(String(ficha.participante.cpf), /52998224725/);
  assert.equal(ficha.participante.token, undefined);
  // O gestor vê tudo.
  const doGestor = (await pedir(`/api/eventos/${ev.corpo.id}/participantes`, { cookie: adm })).corpo;
  assert.equal(doGestor[0].cpf, '52998224725');
  for (const caminho of ['/api/associados', `/api/eventos/${ev.corpo.id}/financeiro`, '/api/pessoas', '/api/votacoes', '/api/membros/pessoas', '/api/whatsapp']) {
    assert.equal((await pedir(caminho, { cookie: p.cookie })).status, 403, caminho);
  }
  assert.equal((await pedir('/api/inicio', { cookie: p.cookie })).status, 200);
});

test('financeiro cuida dos custos e não mexe no evento', async () => {
  const p = await nova('fin', { vinculo: 'funcionario' });
  await dar('fin', 'eventos', 'financeiro');
  const id = pessoas.evento.id;
  assert.equal((await pedir(`/api/eventos/${id}/financeiro`, { cookie: p.cookie })).status, 200);
  assert.equal((await pedir(`/api/eventos/${id}`, { method: 'PATCH', body: { local: 'Outro lugar' }, cookie: p.cookie })).status, 403);
  assert.equal((await pedir('/api/eventos', { body: { nome: 'Não pode', tipo: 'aberto', quando: '2026-12-21T19:00', local: 'Sede' }, cookie: p.cookie })).status, 403);
  // Entrada na porta não é função do financeiro.
  const [ana] = (await pedir(`/api/eventos/${id}/participantes`, { cookie: adm })).corpo;
  assert.equal((await pedir(`/api/participantes/${ana.id}/checkin`, { method: 'POST', cookie: p.cookie })).status, 403);
  assert.equal((await pedir('/api/visitas', { cookie: p.cookie })).status, 403);
  assert.equal((await pedir(`/api/participantes/${ana.id}/checkin`, { method: 'POST', cookie: pessoas.org.cookie })).status, 200);
  assert.equal((await pedir(`/api/eventos/${id}/prestacao-contas.pdf`, { cookie: p.cookie })).status, 200);
  assert.equal((await pedir(`/api/eventos/${id}/prestacao-contas.pdf`, { cookie: pessoas.org.cookie })).status, 403);
});

test('site: editor escreve e manda para aprovação; só quem publica põe no ar', async () => {
  const ed = await nova('editor', { vinculo: 'terceiro', organizacao: 'Agência X', valido_ate: amanha() }, { termo: true });
  await dar('editor', 'comunicacao', 'editor');
  const tentou = await pedir('/api/publicacoes', { body: { titulo: 'Texto da agência', texto: 'Conteúdo de teste para o site.', publicar: true }, cookie: ed.cookie });
  assert.equal(tentou.status, 200, JSON.stringify(tentou.corpo));
  const id = tentou.corpo.id;
  let item = (await pedir('/api/publicacoes', { cookie: ed.cookie })).corpo.itens.find((x) => x.id === id);
  assert.equal(item.publicada_em, null, 'o editor não publica');
  assert.equal(item.para_aprovar, true);
  assert.equal((await pedir(`/api/publicacoes/${id}/no-site`, { body: { ativo: true }, cookie: ed.cookie })).status, 403);
  // E-mails e WhatsApp ficam fora do editor.
  assert.equal((await pedir('/api/whatsapp', { cookie: ed.cookie })).status, 403);
  // Quem publica aprova.
  assert.equal((await pedir(`/api/publicacoes/${id}/no-site`, { body: { ativo: true }, cookie: adm })).status, 200);
  item = (await pedir('/api/publicacoes', { cookie: adm })).corpo.itens.find((x) => x.id === id);
  assert.ok(item.publicada_em);
  assert.equal(item.para_aprovar, false);
  // O que está no ar não é mais do editor.
  assert.equal((await pedir(`/api/publicacoes/${id}`, { method: 'PUT', body: { titulo: 'Mudado', texto: 'Outro texto para o site.' }, cookie: ed.cookie })).status, 403);
  assert.equal((await pedir(`/api/publicacoes/${id}`, { method: 'DELETE', cookie: ed.cookie })).status, 403);
  // Rascunho guardado sem pedir aprovação.
  const rascunho = await pedir('/api/publicacoes', { body: { titulo: 'Ainda escrevendo', texto: 'Rascunho da agência.', aprovar: false }, cookie: ed.cookie });
  item = (await pedir('/api/publicacoes', { cookie: ed.cookie })).corpo.itens.find((x) => x.id === rascunho.corpo.id);
  assert.equal(item.para_aprovar, false);
});

test('terceiro: empresa e validade obrigatórias, termo de sigilo e nunca cuida de acessos', async () => {
  const sem = await pedir('/api/membros/pessoas', { body: { nome: 'Agência Sem Prazo', email: 'semprazo@teste.test', vinculo: 'terceiro', organizacao: 'Agência' }, cookie: adm });
  assert.equal(sem.status, 422);
  const semEmpresa = await pedir('/api/membros/pessoas', { body: { nome: 'Agência Sem Nome', email: 'semnome@teste.test', vinculo: 'terceiro', valido_ate: amanha() }, cookie: adm });
  assert.equal(semEmpresa.status, 422);
  const passado = await pedir('/api/membros/pessoas', { body: { nome: 'Agência Antiga', email: 'antiga@teste.test', vinculo: 'terceiro', organizacao: 'A', valido_ate: '2020-01-01' }, cookie: adm });
  assert.equal(passado.status, 422);

  const r = await pedir('/api/membros/pessoas', { body: { nome: 'Pessoa Termo', email: 'termo@teste.test', vinculo: 'terceiro', organizacao: 'Agência Y', valido_ate: amanha() }, cookie: adm });
  const token = tokenDe(r.corpo.link);
  const visto = (await pedir(`/api/acesso/convite/${token}`)).corpo;
  assert.equal(visto.termo.length, 5);
  assert.equal((await pedir(`/api/acesso/convite/${token}`, { body: { senha: 'senha-termo-123' } })).status, 422);
  const ok = await pedir(`/api/acesso/convite/${token}`, { body: { senha: 'senha-termo-123', termo: true } });
  assert.equal(ok.status, 200);
  const [u] = await q('select termo_aceito_em from usuarios where id = $1', [r.corpo.id]);
  assert.ok(u.termo_aceito_em);
  pessoas.termo = { id: r.corpo.id, cookie: ok.cookie };
  assert.equal((await dar('termo', 'membros', 'administrador')).status, 422);

  // Quem virou terceiro depois de ter senha aceita o termo antes de qualquer tela.
  await q("update usuarios set vinculo = 'terceiro', organizacao = 'Fornecedor', valido_ate = $2 where id = $1", [pessoas.fin.id, amanha()]);
  const eu = (await pedir('/api/eu', { cookie: pessoas.fin.cookie })).corpo;
  assert.equal(eu.termo_pendente, true);
  assert.equal((await pedir(`/api/eventos/${pessoas.evento.id}/financeiro`, { cookie: pessoas.fin.cookie })).status, 403);
  assert.equal((await pedir('/api/termo', { body: { aceito: true }, cookie: pessoas.fin.cookie })).status, 200);
  assert.equal((await pedir(`/api/eventos/${pessoas.evento.id}/financeiro`, { cookie: pessoas.fin.cookie })).status, 200);
});

test('validade vencida fecha a sessão aberta e o login avisa a data', async () => {
  await q("update usuarios set valido_ate = '2026-01-31' where id = $1", [pessoas.editor.id]);
  assert.equal((await pedir('/api/publicacoes', { cookie: pessoas.editor.cookie })).status, 401);
  const r = await pedir('/api/login', { body: { email: 'editor@teste.test', senha: 'senha-editor-123' } });
  assert.equal(r.status, 403);
  assert.match(r.corpo.erro || JSON.stringify(r.corpo), /31\/01\/2026/);
  // Senha errada não revela que a conta existe e venceu.
  assert.equal((await pedir('/api/login', { body: { email: 'editor@teste.test', senha: 'errada-1234' } })).status, 401);
});

test('ninguém mexe no próprio acesso; suspender tira de todos os aparelhos', async () => {
  const [{ id: meuId }] = await q("select id from usuarios where email = 'gestor@teste.test'");
  assert.equal((await pedir(`/api/membros/pessoas/${meuId}/acessos/membros`, { method: 'PUT', body: { perfil: null }, cookie: adm })).status, 422);
  assert.equal((await pedir(`/api/membros/pessoas/${meuId}/ativo`, { body: { ativo: false }, cookie: adm })).status, 422);
  assert.equal((await pedir(`/api/membros/pessoas/${meuId}`, { method: 'PATCH', body: { nome: 'Outro Nome' }, cookie: adm })).status, 422);

  assert.equal((await pedir(`/api/membros/pessoas/${pessoas.org.id}/ativo`, { body: { ativo: false }, cookie: adm })).status, 200);
  assert.equal((await pedir('/api/eventos', { cookie: pessoas.org.cookie })).status, 401);
  assert.equal((await pedir('/api/login', { body: { email: 'org@teste.test', senha: 'senha-org-123' } })).status, 401);
  // Suspensa não recebe acesso nem link.
  assert.equal((await dar('org', 'eventos', 'gestor')).status, 422);
  assert.equal((await pedir(`/api/membros/pessoas/${pessoas.org.id}/convite`, { method: 'POST', cookie: adm })).status, 422);
});

test('novo link de senha desfaz o anterior e derruba as sessões abertas', async () => {
  const antigo = await pedir(`/api/membros/pessoas/${pessoas.semnada.id}/convite`, { method: 'POST', cookie: adm });
  const novo = await pedir(`/api/membros/pessoas/${pessoas.semnada.id}/convite`, { method: 'POST', cookie: adm });
  assert.equal((await pedir(`/api/acesso/convite/${tokenDe(antigo.corpo.link)}`)).status, 404);
  const usado = await pedir(`/api/acesso/convite/${tokenDe(novo.corpo.link)}`, { body: { senha: 'senha-nova-semnada' } });
  assert.equal(usado.status, 200);
  assert.equal((await pedir('/api/eu', { cookie: pessoas.semnada.cookie })).status, 401);
  await entrar('semnada@teste.test', 'senha-nova-semnada');
});

test('registro guarda quem fez o quê, e o caminho antigo da Equipe dá os perfis equivalentes', async () => {
  const reg = (await pedir('/api/membros/registro', { cookie: adm })).corpo;
  const acoes = reg.map((r) => `${r.alvo_nome}: ${r.acao}`);
  assert.ok(acoes.some((a) => /Pessoa org: liberou Eventos \(Organizador\)/.test(a)), acoes.join('\n'));
  assert.ok(acoes.some((a) => /Pessoa org: suspendeu/.test(a)));
  assert.ok(acoes.some((a) => /aceitou o termo de sigilo/.test(a)));

  const r = await pedir('/api/equipe', { body: { nome: 'Portaria Antiga', email: 'portaria@teste.test', senha: 'senha-portaria-1', papel: 'portaria' }, cookie: adm });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const [p] = await q("select json_object_agg(a.modulo, a.perfil) as acessos from acessos a join usuarios u on u.id = a.usuario_id where u.email = 'portaria@teste.test'");
  assert.deepEqual(p.acessos, { eventos: 'portaria' });
});
