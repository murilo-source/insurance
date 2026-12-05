// Muita gente ao mesmo tempo, num Postgres de verdade e com duas cópias da função no ar.
// E-mail e WhatsApp são de mentira (anotados em arquivo): nada sai do computador.
// Uso: BANCO=postgres://postgres@127.0.0.1:55432/postgres node ensaio-simultaneo.mjs
// O usuário de BANCO precisa poder criar banco; o banco "simultaneo" é apagado e criado de novo.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { montar } from './montar-supabase.mjs';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const BANCO = process.env.BANCO || '';
assert.ok(BANCO, 'Informe BANCO=postgres://...');
assert.match(new URL(BANCO).hostname, /^(localhost|127\.0\.0\.1)$/, 'BANCO precisa ser deste computador');

const pasta = await mkdtemp(path.join(tmpdir(), 'simultaneo-'));
const REGISTRO = path.join(pasta, 'saidas.log');
await writeFile(REGISTRO, '');

const admin = new pg.Client({ connectionString: BANCO });
await admin.connect();
await admin.query('drop database if exists simultaneo with (force)');
await admin.query('create database simultaneo');
await admin.end();
const url = new URL(BANCO);
url.pathname = '/simultaneo';
const db = new pg.Client({ connectionString: url.href });
await db.connect();
await montar(path.join(pasta, 'publicar'));
await db.query(await readFile(path.join(pasta, 'publicar/supabase/banco.sql'), 'utf8'));
const um = async (sql, p) => (await db.query(sql, p)).rows[0];
const todos = async (sql, p) => (await db.query(sql, p)).rows;

// Finge o Resend e o Evolution, com um atraso que deixa as passadas se cruzarem.
await writeFile(path.join(pasta, 'fingir.mjs'), `
import { appendFileSync } from 'node:fs';
const original = globalThis.fetch;
const espera = () => new Promise((r) => setTimeout(r, 20 + Math.random() * 60));
globalThis.fetch = async (alvo, opcoes) => {
  const u = String(alvo);
  if (u.startsWith('https://api.resend.com')) {
    await espera();
    const corpo = JSON.parse(opcoes.body);
    appendFileSync(process.env.REGISTRO, JSON.stringify({ tipo: 'email', para: corpo.to[0], assunto: corpo.subject }) + '\\n');
    return Response.json({ id: 'falso' });
  }
  if (u.startsWith('http://evolution.ensaio')) {
    await espera();
    if (u.includes('/connectionState/')) return Response.json({ instance: { state: 'open' } });
    if (u.includes('/message/')) appendFileSync(process.env.REGISTRO, JSON.stringify({ tipo: 'whats', para: JSON.parse(opcoes.body).number }) + '\\n');
    return Response.json({ key: { id: 'falso' } });
  }
  return original(alvo, opcoes);
};
`);
await writeFile(path.join(pasta, 'subir.mjs'), `
const { subir } = await import(${JSON.stringify(path.join(RAIZ, 'server.js'))});
const s = await subir(0);
console.log('PORTA ' + s.address().port);
`);

const CHAVE = 'chave-de-ensaio';
const TAREFAS = 'tarefas-de-ensaio';
const filhos = [];
let saida = '';
async function copia() {
  const filho = spawn('node', ['--import', path.join(pasta, 'fingir.mjs'), path.join(pasta, 'subir.mjs')], {
    cwd: RAIZ,
    env: {
      PATH: process.env.PATH, TZ: 'UTC', PORTAL_MODO: 'funcao', DATABASE_URL: url.href, REGISTRO,
      PORTAL_CHAVE: CHAVE, TAREFAS_CHAVE: TAREFAS, ADMIN_EMAIL: 'ensaio@example.com', ADMIN_SENHA: 'senha-so-de-ensaio',
      URL_PUBLICA: 'https://portal.ensaio', RESEND_API_KEY: 're_ensaio', EMAIL_REMETENTE: 'Ensaio <ensaio@example.com>',
      EVOLUTION_URL: 'http://evolution.ensaio', EVOLUTION_API_KEY: 'falsa', WHATS_HORARIO: '0-24',
    },
  });
  filhos.push(filho);
  return new Promise((pronto, falhou) => {
    const ler = (d) => {
      saida += d;
      const m = /PORTA (\d+)/.exec(String(d));
      if (m) pronto(`http://127.0.0.1:${m[1]}/portal`);
    };
    filho.stdout.on('data', ler);
    filho.stderr.on('data', ler);
    filho.on('exit', () => falhou(new Error('a cópia da função não subiu')));
  });
}

let copias;
let vez = 0;
let ip = 0;
let cookie = '';
async function pedir(caminho, { method = 'GET', body, logado = false, de, em } = {}) {
  const base = copias[em ?? vez++ % copias.length];
  const r = await fetch(base + caminho, {
    method,
    headers: {
      'x-portal-chave': CHAVE, 'x-portal-host': 'portal.ensaio', 'x-portal-ip': de ?? `10.${(ip >> 8) & 255}.${ip++ & 255}.1`,
      ...(body ? { 'content-type': 'application/json' } : {}), ...(logado ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const texto = await r.text();
  let json;
  try { json = JSON.parse(texto); } catch { json = texto; }
  return { status: r.status, json, headers: r.headers };
}
const rotina = (nome, em) => fetch(`${copias[em]}/api/tarefas/${nome}`, { method: 'POST', headers: { 'x-tarefas-chave': TAREFAS } }).then((r) => r.json());
const contar = (lista) => lista.reduce((c, r) => ({ ...c, [r.status]: (c[r.status] || 0) + 1 }), {});
const juntos = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

function cpf(n) {
  const d = String(100000000 + n).split('').map(Number);
  for (const t of [9, 10]) {
    const s = d.reduce((a, v, i) => a + v * (t + 1 - i), 0);
    d.push(((s * 10) % 11) % 10);
  }
  return d.join('');
}
const pessoa = (n) => ({ nome: `Pessoa de Ensaio ${n}`, cpf: cpf(n), telefone: `629${String(80000000 + n)}`, email: `p${n}@example.com`, empresa: 'Corretora de Ensaio', consentimento: true });

const falhas = [];
async function passo(nome, fn) {
  try {
    await fn();
    console.log(`  ok  ${nome}`);
  } catch (e) {
    falhas.push(nome);
    console.log(`FALHOU  ${nome}\n        ${e.message.split('\n').slice(0, 4).join('\n        ')}`);
  }
}

try {
  copias = [await copia(), await copia()];
  await rotina('preparar', 0);
  const login = await pedir('/api/login', { method: 'POST', body: { email: 'ensaio@example.com', senha: 'senha-so-de-ensaio' } });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];
  const novoEvento = async (nome, extra) => (await pedir('/api/eventos', { method: 'POST', logado: true, body: { nome, tipo: 'aberto', quando: '2027-03-10T19:00', local: 'Sede', ...extra } })).json;
  const evento = await novoEvento('Evento com poucas vagas', { vagas: 5 });
  const inscrever = (p, slug = evento.slug) => pedir(`/api/publico/evento/${slug}/inscricao`, { method: 'POST', body: p });

  await passo('40 inscrições juntas em 5 vagas: 5 entram, 35 vão para a espera', async () => {
    const r = await juntos(40, (i) => inscrever(pessoa(i)));
    assert.deepEqual(contar(r), { 200: 40 });
    assert.deepEqual(await todos(`select status, count(*)::int as n from participacoes where evento_id = $1 group by status order by status`, [evento.id]),
      [{ status: 'ativo', n: 5 }, { status: 'espera', n: 35 }]);
  });

  await passo('o mesmo CPF clicado 12 vezes de uma vez: um convite só e nenhum erro de sistema', async () => {
    const outro = await novoEvento('Evento do clique repetido');
    const r = await juntos(12, () => inscrever(pessoa(100), outro.slug));
    assert.deepEqual(contar(r), { 200: 12 }, JSON.stringify(contar(r)));
    assert.equal(new Set(r.map((x) => x.json.token)).size, 1);
    assert.equal((await um('select count(*)::int as n from participacoes where evento_id = $1', [outro.id])).n, 1);
  });

  const ativos = await todos(`select id from participacoes where evento_id = $1 and status = 'ativo' order by id`, [evento.id]);
  await passo('o mesmo check-in em 10 aparelhos: só um vale', async () => {
    const r = await juntos(10, () => pedir(`/api/participantes/${ativos[0].id}/checkin`, { method: 'POST', logado: true }));
    assert.deepEqual(contar(r), { 200: 1, 409: 9 });
  });

  await passo('duas vagas liberadas ao mesmo tempo chamam exatamente dois da espera', async () => {
    const r = await juntos(2, (i) => pedir(`/api/participantes/${ativos[i + 1].id}/cancelar`, { method: 'POST', logado: true }));
    assert.deepEqual(contar(r), { 200: 2 });
    assert.equal((await um(`select count(*)::int as n from participacoes where evento_id = $1 and status = 'ativo'`, [evento.id])).n, 5);
  });

  await passo('5 sorteios clicados juntos: 5 ganhadores diferentes', async () => {
    await db.query(`update participacoes set checkin_em = coalesce(checkin_em, now()) where evento_id = $1 and status = 'ativo'`, [evento.id]);
    const r = await juntos(5, () => pedir(`/api/eventos/${evento.id}/sorteios`, { method: 'POST', logado: true, body: { publico: 'todos' } }));
    assert.deepEqual(contar(r), { 200: 5 });
    assert.equal((await um('select count(distinct ganhador_id)::int as n from sorteios where evento_id = $1', [evento.id])).n, 5);
  });

  await passo('o mesmo CPF votando 10 vezes de uma vez: um voto, sem erro de sistema', async () => {
    const v = await um(`insert into votacoes (slug, nome, status) values ('ensaio', 'Votação de ensaio', 'aberta') returning id`);
    const k = await um(`insert into vot_categorias (votacao_id, nome) values ($1, 'Categoria') returning id`, [v.id]);
    const c = await um(`insert into vot_candidatos (categoria_id, nome) values ($1, 'Indicado') returning id`, [k.id]);
    const corpo = { eleitor: { documento: cpf(500), nome: 'Eleitor de Ensaio', susep: '123456', telefone: '62999998888' }, consentimento: true, votos: { [k.id]: c.id } };
    const r = await juntos(10, () => pedir('/api/publico/votacao/ensaio/voto', { method: 'POST', body: corpo }));
    assert.deepEqual(contar(r), { 200: 1, 409: 9 }, JSON.stringify(contar(r)));
    assert.equal((await um('select count(*)::int as n from vot_cedulas')).n, 1);
  });

  await passo('8 pedidos de filiação ao mesmo tempo: todos entram, cada um com o seu número', async () => {
    const dados = (i) => ({ tipo: 'pf', aceite: true, nome: `Corretora de Ensaio ${i}`, documento: cpf(700 + i), rg: '1234567 SSP/GO', nascimento: '1985-04-12', susep: `10020030${i}`, telefone: '62991234567', email: `f${i}@example.com`, endereco: 'Rua das Flores, 100', cidade: 'Goiânia', uf: 'GO', cep: '74230010', tem_conjuge: false, tem_filhos: false });
    const r = await juntos(8, (i) => pedir('/api/publico/cadastro', { method: 'POST', body: dados(i) }));
    assert.deepEqual(contar(r), { 200: 8 }, JSON.stringify(contar(r)));
    assert.equal(new Set(r.map((x) => x.json.numero)).size, 8);
  });

  await passo('30 senhas erradas juntas do mesmo lugar: 10 tentativas e o resto bloqueado', async () => {
    const r = await juntos(30, () => pedir('/api/login', { method: 'POST', body: { email: 'ninguem@example.com', senha: 'x' }, de: '203.0.113.50' }));
    assert.equal(contar(r)[429], 20, JSON.stringify(contar(r)));
  });

  await passo('300 pedidos de uma vez: nenhum trava nem dá erro', async () => {
    const r = await juntos(300, (i) => (i % 3 === 0 ? pedir('/api/eventos', { logado: true }) : i % 3 === 1 ? pedir(`/e/${evento.slug}`) : inscrever(pessoa(1000 + i))));
    assert.deepEqual(contar(r), { 200: 300 }, JSON.stringify(contar(r)));
  });

  await passo('fila de e-mail com duas cópias disparando juntas: cada mensagem sai uma vez só', async () => {
    const pendentes = (await um(`select count(*)::int as n from emails where status = 'pendente'`)).n;
    const jaDescartados = (await um(`select count(*)::int as n from emails where status = 'descartado'`)).n; // quem saiu da espera
    assert.ok(pendentes > 50, `pendentes: ${pendentes}`);
    for (let volta = 0; volta < 60; volta++) {
      await juntos(6, (i) => rotina('emails', i % 2));
      if (!(await um(`select count(*)::int as n from emails where status = 'pendente' and proxima_em <= now()`)).n) break;
    }
    const linhas = (await readFile(REGISTRO, 'utf8')).trim().split('\n').map(JSON.parse).filter((x) => x.tipo === 'email');
    const chaves = linhas.map((x) => `${x.para}|${x.assunto}`);
    assert.equal(chaves.length - new Set(chaves).size, 0, 'saiu e-mail repetido');
    const enviados = (await um(`select count(*)::int as n from emails where status = 'enviado'`)).n;
    assert.equal(linhas.length, enviados);
    const descartados = (await um(`select count(*)::int as n from emails where status = 'descartado'`)).n - jaDescartados;
    assert.equal(enviados + descartados, pendentes, `${enviados} enviados + ${descartados} descartados, de ${pendentes}`);
    console.log(`        (${enviados} e-mails de mentira, nenhum repetido)`);
  });

  await passo('fila de WhatsApp com duas cópias disparando juntas: uma mensagem por intervalo', async () => {
    assert.equal((await pedir('/api/whatsapp/envio', { method: 'POST', logado: true, body: { ativo: true } })).status, 200);
    const antes = (await readFile(REGISTRO, 'utf8')).split('"whats"').length - 1;
    await juntos(10, (i) => rotina('whatsapp', i % 2));
    const depois = (await readFile(REGISTRO, 'utf8')).split('"whats"').length - 1;
    assert.equal(depois - antes, 1);
    assert.equal((await um(`select count(*)::int as n from whats where status in ('enviando','erro')`)).n, 0);
  });

  await passo('nenhuma trava ficou presa e a função não registrou erro', async () => {
    assert.equal((await um('select count(*)::int as n from travas')).n, 0);
    assert.doesNotMatch(saida, /deadlock|duplicate key|duplicar valor|TypeError|ECONN/i);
  });
} catch (e) {
  falhas.push('preparação');
  console.error(e.message);
} finally {
  for (const f of filhos) f.kill();
  await db.end();
  await writeFile(path.join(tmpdir(), 'simultaneo-saida.log'), saida);
  await rm(pasta, { recursive: true, force: true });
}
console.log(falhas.length ? `\n${falhas.length} falha(s). Registro da função: ${path.join(tmpdir(), 'simultaneo-saida.log')}` : '\nTudo certo.');
process.exitCode = falhas.length ? 1 : 0;
