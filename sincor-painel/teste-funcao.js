// A versão que roda no Supabase e na Cloudflare: trancas, rotinas, banco e a porta pública.
// O ensaio com a função montada de verdade é à parte: npm run ensaio (precisa do Deno).
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

process.env.DADOS = 'memoria';
process.env.ADMIN_EMAIL = 'admin@example.com';
process.env.ADMIN_SENHA = 'senha-so-de-teste';
for (const nome of ['EMAIL_AUTOMATICO', 'WHATS_AUTOMATICO', 'RESEND_API_KEY', 'EVOLUTION_URL', 'DATABASE_URL']) delete process.env[nome];

const { subir } = await import('./server.js');
const { q, fechar } = await import('./db.js');
const { comTrava, tarefasRegistradas } = await import('./tarefas.js');
const { contarTentativa, limparLimites } = await import('./limites.js');
const { AGENDA, montar } = await import('./montar-supabase.mjs');

let servidor;
let pasta;
before(async () => {
  servidor = await subir(0);
  pasta = await mkdtemp(path.join(tmpdir(), 'montagem-'));
  await montar(path.join(pasta, 'publicar'));
});
after(async () => {
  servidor.close();
  await fechar();
  await rm(pasta, { recursive: true, force: true });
});

const montado = (...p) => readFile(path.join(pasta, 'publicar', ...p), 'utf8');

test('toda rotina do programa tem horário marcado no banco, e vice-versa', async () => {
  assert.deepEqual(tarefasRegistradas().sort(), Object.keys(AGENDA).sort());
});

test('trava: uma passada por vez, e trava vencida não prende a fila', async () => {
  let soltar;
  const primeira = comTrava('teste', 60, 'ocupada', () => new Promise((r) => (soltar = r)));
  while (!soltar) await new Promise((r) => setTimeout(r, 5));
  assert.equal(await comTrava('teste', 60, 'ocupada', async () => 'entrou'), 'ocupada');
  soltar('feita');
  assert.equal(await primeira, 'feita');
  assert.equal(await comTrava('teste', 60, 'ocupada', async () => 'entrou'), 'entrou');
  await q(`insert into travas (nome, dono, ate) values ('morta', 'x', now() - interval '1 second')`);
  assert.equal(await comTrava('morta', 60, 'ocupada', async () => 'entrou'), 'entrou');
});

test('limite de tentativas conta no banco e recomeça quando a janela vence', async () => {
  assert.equal(await contarTentativa('teste|a', 5), 1);
  assert.equal(await contarTentativa('teste|a', 5), 2);
  await q(`update limites set ate = now() - interval '1 second' where chave = 'teste|a'`);
  assert.equal(await contarTentativa('teste|a', 5), 1);
  await q(`update limites set ate = now() - interval '1 second'`);
  await limparLimites();
  assert.equal((await q('select count(*)::int as n from limites'))[0].n, 0);
});

test('banco.sql: roda duas vezes e nenhuma tabela fica aberta para a chave pública', async () => {
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated;');
  // Como no Supabase: o que nascer na pasta pública já vem liberado para esses papéis.
  await db.exec('alter default privileges in schema public grant all on tables to anon, authenticated;');
  const sql = await montado('supabase/banco.sql');
  await db.exec(sql);
  await db.exec(sql);
  const { rows } = await db.query(`
    select c.relname as nome, c.relrowsecurity as trancada,
      has_table_privilege('anon', c.oid, 'select') as anonimo, has_table_privilege('authenticated', c.oid, 'select') as logado
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`);
  assert.ok(rows.length > 20);
  assert.deepEqual(rows.filter((t) => !t.trancada || t.anonimo || t.logado), []);
  await db.close();
});

test('rotinas.sql: chama a função certa com a chave guardada no cofre', async () => {
  const db = new PGlite();
  // Imitação do que o Supabase oferece (pg_cron, pg_net e o cofre).
  await db.exec(`
    create role anon; create role authenticated;
    create schema cron; create schema net; create schema vault;
    create table cron.marcadas (nome text primary key, quando text, comando text);
    create table cron.job_run_details (end_time timestamptz);
    create function cron.schedule(nome text, quando text, comando text) returns bigint language sql as
      $$insert into cron.marcadas values (nome, quando, comando) on conflict (nome) do update set quando = excluded.quando returning 1::bigint$$;
    create table net.chamadas (url text, headers jsonb);
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as
      $$insert into net.chamadas values (url, headers) returning 1::bigint$$;
    create table vault.decrypted_secrets (name text, decrypted_secret text);
    insert into vault.decrypted_secrets values ('portal_funcao', 'https://x.example/functions/v1/portal'), ('portal_tarefas_chave', 'chave-t');
  `);
  const sql = (await montado('supabase/rotinas.sql')).replace(/^create extension.*$/gm, '');
  await db.exec(sql);
  const chamadas = (await db.query('select * from net.chamadas')).rows;
  assert.deepEqual(chamadas, [{ url: 'https://x.example/functions/v1/portal/api/tarefas/preparar', headers: { 'Content-Type': 'application/json', 'x-tarefas-chave': 'chave-t' } }]);
  const marcadas = (await db.query('select nome, comando from cron.marcadas')).rows;
  assert.equal(marcadas.length, Object.keys(AGENDA).length + 1);
  for (const m of marcadas) await db.exec(m.comando);
  assert.equal((await db.query(`select has_function_privilege('anon', 'public.portal_chamar(text)', 'execute') as p`)).rows[0].p, false);
  await db.close();
});

test('porta da Cloudflare: põe a chave, ignora o que vem de fora e devolve o tipo certo', async () => {
  const { default: porta } = await import(path.join(pasta, 'publicar/cloudflare/_worker.js'));
  const original = globalThis.fetch;
  let pedido;
  globalThis.fetch = async (url, opcoes) => {
    pedido = { url, headers: opcoes.headers };
    return new Response('<p>oi</p>', { headers: { 'content-type': 'text/plain', 'x-portal-tipo': 'text/html; charset=utf-8', 'content-security-policy': 'sandbox' } });
  };
  const env = { PORTAL_FUNCAO_URL: 'https://x.example/functions/v1/portal/', PORTAL_CHAVE: 'certa', ASSETS: { fetch: async (r) => new Response(new URL(r.url).pathname) } };
  try {
    const r = await porta.fetch(new Request('https://portal.example/e/cafe?c=1', {
      headers: { 'x-portal-chave': 'falsa', 'x-portal-ip': '1.1.1.1', 'x-tarefas-chave': 'x', 'cf-connecting-ip': '203.0.113.9' },
    }), env);
    assert.equal(pedido.url, 'https://x.example/functions/v1/portal/e/cafe?c=1');
    assert.equal(pedido.headers.get('x-portal-chave'), 'certa');
    assert.equal(pedido.headers.get('x-portal-ip'), '203.0.113.9');
    assert.equal(pedido.headers.get('x-portal-host'), 'portal.example');
    assert.equal(pedido.headers.get('x-tarefas-chave'), null);
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(r.headers.get('content-security-policy'), null);
    assert.equal(r.headers.get('x-portal-tipo'), null);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');

    for (const [de, para] of [['/admin', '/admin'], ['/admin/sorteio/7', '/sorteio'], ['/admin/relatorio', '/relatorio'], ['/estilo.css', '/estilo.css']]) {
      assert.equal(await (await porta.fetch(new Request(`https://portal.example${de}`), env)).text(), para);
    }
    assert.equal((await porta.fetch(new Request('https://portal.example/api/tarefas/emails', { method: 'POST' }), env)).status, 404);
    assert.equal((await porta.fetch(new Request('https://portal.example/api/eu'), { ...env, PORTAL_CHAVE: '' })).status, 503);
    globalThis.fetch = async () => { throw new Error('fora'); };
    assert.equal((await porta.fetch(new Request('https://portal.example/api/eu'), env)).status, 502);
  } finally {
    globalThis.fetch = original;
  }
});

test('clique repetido na inscrição: um convite só, sem erro de sistema', async () => {
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const post = (caminho, body, cookie) => fetch(base + caminho, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const login = await post('/api/login', { email: 'admin@example.com', senha: 'senha-so-de-teste' });
  const evento = await (await post('/api/eventos', { nome: 'Clique repetido', tipo: 'aberto', quando: '2027-03-10T19:00' }, login.headers.get('set-cookie').split(';')[0])).json();
  const pessoa = { nome: 'Pessoa de Teste', cpf: '529.982.247-25', telefone: '(62) 99999-0000', email: 'pessoa@example.com', empresa: 'Corretora', consentimento: true };
  const r = await Promise.all(Array.from({ length: 8 }, () => post(`/api/publico/evento/${evento.slug}/inscricao`, pessoa)));
  assert.deepEqual(r.map((x) => x.status), Array(8).fill(200));
  assert.equal(new Set((await Promise.all(r.map((x) => x.json()))).map((x) => x.token)).size, 1);
});
