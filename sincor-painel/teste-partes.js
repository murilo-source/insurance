// Evento grande na versão em nuvem: certificados em partes e e-mails com anexo poucos por vez.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PDFDocument } from 'pdf-lib';

process.env.DADOS = 'memoria';
process.env.ADMIN_EMAIL = 'admin@example.com';
process.env.ADMIN_SENHA = 'senha-so-de-teste';
process.env.CERTIFICADOS_POR_PARTE = '2';
process.env.ANEXOS_POR_PASSADA = '2';
process.env.EMAIL_AUTOMATICO = '0';
process.env.WHATS_AUTOMATICO = '0';
process.env.RESEND_API_KEY = 're_teste';
process.env.EMAIL_REMETENTE = 'Teste <teste@example.com>';
process.env.URL_PUBLICA = 'https://portal.example';

const original = globalThis.fetch;
let enviados = 0;
globalThis.fetch = async (url, opcoes) => {
  if (String(url).startsWith('https://api.resend.com')) {
    enviados++;
    return Response.json({ id: `falso-${enviados}` });
  }
  return original(url, opcoes);
};

const { subir } = await import('./server.js');
const { q, fechar } = await import('./db.js');
const email = await import('./email.js');

let servidor;
let base;
let cookie;
let evento;
const api = (caminho, { method = 'GET', body } = {}) => original(`${base}${caminho}`, {
  method,
  headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

before(async () => {
  servidor = await subir(0);
  base = `http://127.0.0.1:${servidor.address().port}`;
  const login = await api('/api/login', { method: 'POST', body: { email: 'admin@example.com', senha: 'senha-so-de-teste' } });
  cookie = login.headers.get('set-cookie').split(';')[0];
  evento = await (await api('/api/eventos', { method: 'POST', body: { nome: 'Evento grande', tipo: 'aberto', quando: '2027-03-10T19:00', local: 'Sede' } })).json();
  for (let i = 1; i <= 5; i++) {
    await q(
      `insert into participacoes (evento_id, token, nome, cpf, email, telefone, consentimento_em, checkin_em, status)
       values ($1, $2, $3, $4, $5, $6, now(), now(), 'ativo')`,
      [evento.id, `token-de-teste-${i}`, `Pessoa ${i}`, `0000000000${i}`, `p${i}@example.com`, `6299999000${i}`],
    );
  }
});
after(async () => {
  globalThis.fetch = original;
  servidor.close();
  await fechar();
});

test('certificados de evento grande saem em partes', async () => {
  const semParte = await api(`/api/eventos/${evento.id}/certificados.pdf`);
  assert.equal(semParte.status, 422);
  assert.match((await semParte.json()).erro, /3 partes/);
  const paginas = [];
  for (let parte = 1; parte <= 3; parte++) {
    const r = await api(`/api/eventos/${evento.id}/certificados.pdf?parte=${parte}`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-disposition'), new RegExp(`parte-${parte}-de-3`));
    paginas.push((await PDFDocument.load(await r.arrayBuffer())).getPageCount());
  }
  assert.deepEqual(paginas, [2, 2, 1]);
  assert.equal((await api(`/api/eventos/${evento.id}/certificados.pdf?parte=4`)).status, 422);
  assert.equal((await api(`/api/eventos/${evento.id}/prestacao-contas.pdf?certificados=1`)).status, 422);
  assert.equal((await api(`/api/eventos/${evento.id}/prestacao-contas.pdf`)).status, 200);
  assert.equal((await (await api(`/api/eventos/${evento.id}/agradecimento`)).json()).certificados_por_parte, 2);
});

test('e-mail com certificado em anexo sai aos poucos, uma passada de cada vez', async () => {
  assert.equal((await api(`/api/eventos/${evento.id}/agradecimento`, { method: 'PUT', body: { certificado: true } })).status, 200);
  const r = await api(`/api/eventos/${evento.id}/agradecimento/enviar`, { method: 'POST' });
  assert.equal(r.status, 200, await r.clone().text());
  const passadas = [];
  for (let i = 0; i < 3; i++) passadas.push((await email.processarFila({ pausaMs: 0 })).enviados);
  assert.deepEqual(passadas, [2, 2, 1]);
  assert.equal(enviados, 5);
});
