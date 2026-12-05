// Ensaio da montagem: sobe a função montada no Deno (o mesmo motor do Supabase), com banco em memória,
// e conversa com ela pela porta da Cloudflare. Nada sai do computador e nada é enviado.
// Uso: node ensaio-supabase.mjs. Com BANCO=postgres://... usa um Postgres de teste já com o banco.sql aplicado.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { montar } from './montar-supabase.mjs';

const { destino } = await montar();
const funcao = path.join(destino, 'supabase/functions/portal');
const config = JSON.parse(await readFile(path.join(funcao, 'deno.json'), 'utf8'));
delete config.imports['@electric-sql/pglite'];
config.imports['@electric-sql/pglite'] = 'npm:@electric-sql/pglite@0.6.1';
await writeFile(path.join(funcao, 'ensaio.json'), JSON.stringify(config));

// Só banco deste computador: o ensaio cria usuário e evento de mentira.
const BANCO = process.env.BANCO || '';
if (BANCO) assert.match(new URL(BANCO).hostname, /^(localhost|127\.0\.0\.1)$/, 'BANCO precisa ser deste computador');
const CHAVE = 'chave-de-ensaio';
const TAREFAS = 'tarefas-de-ensaio';
const filho = spawn('deno', ['run', '-A', '--node-modules-dir=manual', '--config', path.join(funcao, 'ensaio.json'), path.join(funcao, 'index.ts')], {
  env: {
    ...process.env, DADOS: BANCO ? '' : 'memoria', PORTAL_CHAVE: CHAVE, TAREFAS_CHAVE: TAREFAS,
    ADMIN_EMAIL: 'ensaio@example.com', ADMIN_SENHA: 'senha-so-de-ensaio', URL_PUBLICA: 'https://portal.example',
    EMAIL_AUTOMATICO: '', WHATS_AUTOMATICO: '', DATABASE_URL: BANCO, SUPABASE_DB_URL: '', RESEND_API_KEY: '', EVOLUTION_URL: '',
  },
});
let saida = '';
filho.stdout.on('data', (d) => (saida += d));
filho.stderr.on('data', (d) => (saida += d));

const base = 'http://127.0.0.1:8000/portal';
async function esperar() {
  for (let i = 0; i < 200; i++) {
    if (saida.includes('no ar')) return;
    if (filho.exitCode !== null) throw new Error('a função não subiu');
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('a função não subiu a tempo');
}

const passos = [];
const passo = async (nome, fn) => {
  await fn();
  passos.push(nome);
  console.log(`  ok  ${nome}`);
};

try {
  await esperar();
  const { default: porta } = await import(path.join(destino, 'cloudflare/_worker.js'));
  const env = {
    PORTAL_FUNCAO_URL: base, PORTAL_CHAVE: CHAVE,
    ASSETS: { fetch: async (req) => new Response(`tela:${new URL(req.url).pathname}`) },
  };
  let cookie = '';
  const pelo = (caminho, { method = 'GET', corpo, cabecalhos = {} } = {}) =>
    porta.fetch(new Request(`https://portal.example${caminho}`, {
      method,
      headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), 'cf-connecting-ip': '203.0.113.7', ...cabecalhos },
      body: corpo ? JSON.stringify(corpo) : undefined,
    }), env);
  const rotina = (nome, chave = TAREFAS) => fetch(`${base}/api/tarefas/${nome}`, { method: 'POST', headers: { 'x-tarefas-chave': chave } });

  await passo('sem a chave da porta a função recusa', async () => {
    const r = await fetch(`${base}/api/eu`);
    assert.equal(r.status, 403);
  });
  await passo('rotina com chave errada é recusada', async () => assert.equal((await rotina('preparar', 'outra')).status, 401));
  await passo('rotina "preparar" cria o primeiro administrador', async () => assert.equal((await rotina('preparar')).status, 200));
  await passo('rotinas não ficam expostas pela porta pública', async () => assert.equal((await pelo('/api/tarefas/preparar', { method: 'POST' })).status, 404));
  await passo('endereço bonito entrega a tela certa', async () => {
    assert.equal(await (await pelo('/admin')).text(), 'tela:/admin');
    assert.equal(await (await pelo('/admin/entrada/5')).text(), 'tela:/entrada');
    assert.equal((await pelo('/')).headers.get('location'), 'https://portal.example/admin');
  });
  await passo('pedido de outro site é bloqueado', async () => {
    const r = await pelo('/api/login', { method: 'POST', corpo: { email: 'a@b.co', senha: 'x' }, cabecalhos: { origin: 'https://outro.example' } });
    assert.equal(r.status, 403);
  });
  await passo('login com cookie seguro', async () => {
    const r = await pelo('/api/login', { method: 'POST', corpo: { email: 'ensaio@example.com', senha: 'senha-so-de-ensaio' }, cabecalhos: { origin: 'https://portal.example' } });
    assert.equal(r.status, 200, await r.clone().text());
    const c = r.headers.get('set-cookie');
    assert.match(c, /HttpOnly/);
    assert.match(c, /Secure/);
    cookie = c.split(';')[0];
  });
  let evento;
  await passo('cria evento e abre a página de inscrição com a prévia', async () => {
    const r = await pelo('/api/eventos', { method: 'POST', corpo: { nome: 'Evento de ensaio', tipo: 'aberto', quando: '2027-03-10T19:00', local: 'Sede' }, cabecalhos: { origin: 'https://portal.example' } });
    assert.ok(r.ok, await r.clone().text());
    const ev = await r.json();
    const pagina = await pelo(`/e/${ev.slug}`);
    assert.equal(pagina.status, 200);
    assert.match(pagina.headers.get('content-type'), /text\/html/);
    assert.equal(pagina.headers.get('x-frame-options'), 'DENY');
    assert.match(await pagina.text(), /og:title" content="Evento de ensaio/);
    evento = ev;
  });
  await passo('inscrição, convite com QR, presença e PDF com certificados', async () => {
    const origem = { origin: 'https://portal.example' };
    // Pessoa inventada (CPF de exemplo).
    const pessoa = { nome: 'Pessoa de Ensaio', cpf: '529.982.247-25', telefone: '(62) 99999-0000', email: 'ensaio.pessoa@example.com', empresa: 'Corretora de Ensaio', consentimento: true };
    const r = await pelo(`/api/publico/evento/${evento.slug}/inscricao`, { method: 'POST', corpo: pessoa, cabecalhos: origem });
    assert.equal(r.status, 200, await r.clone().text());
    const { token } = await r.json();
    const convite = await pelo(`/i/${token}`);
    assert.equal(convite.status, 200);
    assert.match(convite.headers.get('content-type'), /text\/html/);
    const v = await (await pelo(`/api/eventos/${evento.id}/verificar`, { method: 'POST', corpo: { codigo: `https://portal.example/i/${token}` }, cabecalhos: origem })).json();
    assert.equal(v.situacao, 'ok', JSON.stringify(v));
    assert.equal((await pelo(`/api/participantes/${v.participante.id}/checkin`, { method: 'POST', cabecalhos: origem })).status, 200);
    const pdf = await pelo(`/api/eventos/${evento.id}/prestacao-contas.pdf?certificados=1`);
    assert.equal(pdf.status, 200, await pdf.clone().text());
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  });
  await passo('todas as rotinas agendadas respondem', async () => {
    const { AGENDA } = await import('./montar-supabase.mjs');
    for (const nome of Object.keys(AGENDA)) {
      const r = await rotina(nome);
      assert.equal(r.status, 200, `${nome}: ${r.status} ${await r.text()}`);
    }
  });
  await passo('limite de tentativas fica no banco', async () => {
    let ultimo;
    for (let i = 0; i < 40; i++) {
      ultimo = await pelo('/api/login', { method: 'POST', corpo: { email: 'ninguem@example.com', senha: 'x' } });
      if (ultimo.status === 429) break;
    }
    assert.equal(ultimo.status, 429);
  });
  console.log(`\nEnsaio completo: ${passos.length} passos.`);
} catch (e) {
  console.error('\nFALHOU:', e.message, '\n--- saída da função ---\n', saida.slice(-3000));
  process.exitCode = 1;
} finally {
  filho.kill();
}
