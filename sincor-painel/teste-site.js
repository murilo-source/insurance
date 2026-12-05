// Publicações do site e cópia do Instagram, com um Instagram de mentira respondendo no lugar da Meta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.DADOS = 'memoria';
process.env.ADMIN_EMAIL = 'adm@teste.test';
process.env.ADMIN_SENHA = 'senha-de-teste-123';
process.env.EMAIL_AUTOMATICO = '0';
process.env.WHATS_AUTOMATICO = '0';
// BANCO=postgres://... roda estes testes em um Postgres de verdade, vazio.
if (process.env.BANCO) process.env.DATABASE_URL = process.env.BANCO;
else delete process.env.DATABASE_URL;
delete process.env.INSTAGRAM_TOKEN;

// ---------- Instagram de mentira ----------
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
const meta = { posts: [], pedidos: [], recusar: '', renovacoes: 0, soNumeros: false };
const falso = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  meta.pedidos.push(u.pathname);
  const json = (status, corpo) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(corpo)); };
  if (u.pathname.startsWith('/foto/')) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(JPEG); }
  if (meta.recusar) return json(400, { error: { message: `${meta.recusar} ${u.searchParams.get('access_token')}` } });
  if (u.pathname === '/refresh_access_token') { meta.renovacoes += 1; return json(200, { access_token: 'codigo-renovado', expires_in: 5_184_000 }); }
  if (u.pathname === '/v27.0/me') return json(200, { username: 'sindicato.teste', followers_count: 4059, media_count: 3956 });
  if (u.pathname === '/v27.0/me/media') return json(200, { data: meta.soNumeros ? meta.posts.map((p) => ({ id: p.id })) : meta.posts });
  const um = meta.posts.find((p) => u.pathname === `/v27.0/${p.id}`);
  return um ? json(200, um) : json(404, { error: { message: 'não existe' } });
});
await new Promise((r) => falso.listen(0, '127.0.0.1', r));
const baseFalsa = `http://127.0.0.1:${falso.address().port}`;
process.env.INSTAGRAM_API = baseFalsa;

const { subir } = await import('./server.js');
const { q, fechar } = await import('./db.js');
const { exportar } = await import('./backup.js');
const { sincronizarInstagram } = await import('./instagram.js');
const servidor = await subir(0);
const base = `http://localhost:${servidor.address().port}`;
test.after(async () => { servidor.close(); falso.close(); await fechar(); });

// O endereço da foto é https na vida real; aqui o Instagram de mentira atende por http.
const original = globalThis.fetch;
globalThis.fetch = (e, o) => original(String(e).replace('https://fotos.teste', `${baseFalsa}/foto`), o);

let cookie = '';
const pedir = async (caminho, { method, body, anonimo } = {}) => {
  const r = await original(base + caminho, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(anonimo ? {} : { cookie }) },
    body: body && JSON.stringify(body),
  });
  const tipo = r.headers.get('content-type') || '';
  return { status: r.status, h: r.headers, corpo: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
};
const FOTO = `data:image/jpeg;base64,${JPEG.toString('base64')}`;
const post = (n, extra) => ({
  id: `100${n}`, media_type: 'IMAGE', media_url: `https://fotos.teste/${n}.jpg`, permalink: `https://www.instagram.com/p/${n}/`,
  timestamp: `2026-12-0${n}T12:00:00+0000`, caption: `Legenda ${n}`, like_count: n * 10, comments_count: n, ...extra,
});

test('só quem tem a Comunicação publica', async () => {
  for (const [caminho, method] of [['/api/publicacoes', 'GET'], ['/api/publicacoes', 'POST'], ['/api/publicacoes/1', 'DELETE'], ['/api/publicacoes/instagram', 'POST']]) {
    assert.equal((await pedir(caminho, { method, anonimo: true })).status, 401, `${method} ${caminho}`);
  }
  const r = await pedir('/api/login', { body: { email: 'adm@teste.test', senha: 'senha-de-teste-123' } });
  assert.equal(r.status, 200);
  cookie = r.h.get('set-cookie').split(';')[0];
});

test('agenda do site: só evento com data, de hoje em diante; sem evento, lista vazia', async () => {
  assert.deepEqual((await pedir('/api/site', { anonimo: true })).corpo.eventos, []);
  const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  for (const [slug, quando, tipo] of [['passado', `${dia(-3)}T19:00`, 'aberto'], ['sem-data', null, 'aberto'], ['a-definir', 'a definir', 'aberto'],
    ['jantar', `${dia(20)}T20:00`, 'ingresso'], ['cafe', `${dia(5)}T08:30`, 'aberto']]) {
    await q('insert into eventos (slug, nome, quando, tipo, segredo) values ($1, $2, $3, $4, $5)', [slug, `Evento ${slug}`, quando, tipo, `segredo-${slug}`]);
  }
  let ev = (await pedir('/api/site', { anonimo: true })).corpo.eventos;
  assert.deepEqual(ev.map((e) => e.nome), ['Evento cafe', 'Evento jantar']);
  assert.deepEqual([ev[0].link, ev[1].tipo], ['/e/cafe', 'ingresso']);
  assert.ok(!JSON.stringify(ev).includes('segredo-'), 'o segredo do evento não sai no site');
  await q(`delete from eventos where slug in ('passado', 'sem-data', 'a-definir', 'jantar', 'cafe')`);
  ev = (await pedir('/api/site', { anonimo: true })).corpo.eventos;
  assert.deepEqual(ev, [], 'evento apagado some do site');
});

test('rascunho não aparece; publicada aparece com a foto; tirada some', async () => {
  const novo = await pedir('/api/publicacoes', { body: { titulo: '  Natal   solidário ', texto: 'Linha um\r\nLinha dois', foto: FOTO } });
  assert.equal(novo.status, 200);
  const { id } = novo.corpo;
  let site = await pedir('/api/site', { anonimo: true });
  assert.equal(site.corpo.publicacoes.length, 0);
  assert.equal((await pedir(`/site/foto/publicacao/${id}`, { anonimo: true })).status, 404, 'foto de rascunho é fechada');
  assert.equal((await pedir(`/api/publicacoes/${id}/foto`)).status, 200);

  assert.equal((await pedir(`/api/publicacoes/${id}/no-site`, { body: { ativo: true } })).status, 200);
  site = await pedir('/api/site', { anonimo: true });
  assert.equal(site.h.get('access-control-allow-origin'), '*');
  assert.equal(site.h.get('cache-control'), 'no-cache');
  const [p] = site.corpo.publicacoes;
  assert.deepEqual([p.titulo, p.texto], ['Natal solidário', 'Linha um\nLinha dois']);
  assert.ok(!JSON.stringify(site.corpo).includes('Administrador'), 'o nome de quem publicou não sai no site');
  const foto = await pedir(p.foto, { anonimo: true });
  assert.deepEqual([foto.status, foto.h.get('content-type'), foto.corpo.equals(JPEG)], [200, 'image/jpeg', true]);

  // Editar sem mandar foto mantém a que estava; "tirar_foto" remove.
  await pedir(`/api/publicacoes/${id}`, { method: 'PUT', body: { titulo: 'Novo título', texto: 'Outro' } });
  assert.ok((await pedir('/api/site')).corpo.publicacoes[0].foto);
  await pedir(`/api/publicacoes/${id}`, { method: 'PUT', body: { titulo: 'Novo título', texto: 'Outro', tirar_foto: true } });
  assert.equal((await pedir('/api/site')).corpo.publicacoes[0].foto, null);

  await pedir(`/api/publicacoes/${id}/no-site`, { body: { ativo: false } });
  assert.equal((await pedir('/api/site')).corpo.publicacoes.length, 0);
  assert.equal((await pedir(`/api/publicacoes/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await pedir(`/api/publicacoes/${id}`, { method: 'DELETE' })).status, 404);
});

test('recusa o que não serve', async () => {
  for (const body of [{ titulo: '', texto: 'x' }, { titulo: 'x', texto: ' ' }, { titulo: 'x'.repeat(141), texto: 'x' },
    { titulo: 'x', texto: 'x', foto: 'data:image/svg+xml;base64,PHN2Zz4=' }, { titulo: 'x', texto: 'x', foto: `data:image/jpeg;base64,/9j/${'A'.repeat(900_000)}` }]) {
    assert.equal((await pedir('/api/publicacoes', { body })).status, 422);
  }
  assert.equal((await pedir('/api/publicacoes', { method: 'PUT', body: {} })).status, 404);
  assert.equal((await pedir('/api/publicacoes/999', { method: 'PUT', body: { titulo: 'a', texto: 'b' } })).status, 404);
});

test('sem código de acesso, o Instagram fica desligado', async () => {
  assert.deepEqual(await sincronizarInstagram(), { desligado: true });
  assert.equal((await pedir('/api/publicacoes/instagram', { method: 'POST' })).status, 422);
  assert.equal(meta.pedidos.length, 0);
  assert.equal((await pedir('/api/publicacoes')).corpo.instagram.ligado, false);
});

test('publicação nova entra, foto é copiada uma vez só e apagada sai', async () => {
  process.env.INSTAGRAM_TOKEN = 'codigo-do-segredo';
  meta.posts = [post(2, { media_type: 'VIDEO', media_url: undefined, thumbnail_url: 'https://fotos.teste/capa.jpg' }), post(1)];
  assert.deepEqual(await sincronizarInstagram(), { conferidas: 2, novas: 2 });
  let ig = (await pedir('/api/site', { anonimo: true })).corpo.instagram;
  assert.deepEqual([ig.perfil, ig.seguidores, ig.total], ['sindicato.teste', 4059, 3956]);
  assert.deepEqual(ig.publicacoes.map((p) => [p.tipo, p.legenda, p.curtidas]), [['Reel', 'Legenda 2', 20], ['Foto', 'Legenda 1', 10]]);
  assert.equal((await pedir(ig.publicacoes[0].foto, { anonimo: true })).status, 200);

  const antes = meta.pedidos.filter((c) => c.startsWith('/foto/')).length;
  meta.posts = [post(3, { media_type: 'CAROUSEL_ALBUM', caption: undefined, like_count: undefined }), post(2, { like_count: 99, media_type: 'VIDEO' })];
  assert.deepEqual(await sincronizarInstagram(), { conferidas: 2, novas: 1 });
  assert.equal(meta.pedidos.filter((c) => c.startsWith('/foto/')).length, antes + 1);
  ig = (await pedir('/api/site')).corpo.instagram;
  assert.deepEqual(ig.publicacoes.map((p) => [p.tipo, p.legenda, p.curtidas]), [['Carrossel', '', null], ['Reel', 'Legenda 2', 99]]);

  // Lista só com os números: busca uma por uma.
  meta.soNumeros = true;
  meta.posts = [post(4), ...meta.posts];
  assert.deepEqual(await sincronizarInstagram(), { conferidas: 3, novas: 1 });
  meta.soNumeros = false;

  // Lista vazia não apaga o que já está no site.
  meta.posts = [];
  await sincronizarInstagram();
  assert.equal((await pedir('/api/site')).corpo.instagram.publicacoes.length, 3);
});

test('recusa da Meta: o site fica como estava e o código não aparece em lugar nenhum', async () => {
  meta.recusar = 'Acesso vencido';
  const r = await sincronizarInstagram();
  meta.recusar = '';
  assert.match(r.erro, /recusou.*Acesso vencido/);
  assert.ok(!r.erro.includes('codigo-do-segredo'));
  const tela = (await pedir('/api/publicacoes')).corpo;
  assert.equal(tela.instagram.erro, r.erro);
  assert.ok(!JSON.stringify(tela).includes('codigo-'));
  assert.ok(!JSON.stringify((await pedir('/api/site')).corpo).includes('codigo-'));
  assert.equal((await pedir('/api/site')).corpo.instagram.publicacoes.length, 3);
});

test('renova o código no segundo dia e usa o novo do segredo quando trocado', async () => {
  const ler = async () => JSON.parse((await q(`select valor from config where chave = 'instagram_token'`))[0].valor);
  assert.equal(meta.renovacoes, 0);
  const guardado = await ler();
  await q(`update config set valor = $1 where chave = 'instagram_token'`, [JSON.stringify({ ...guardado, desde: Date.now() - 26 * 3_600_000 })]);
  meta.posts = [post(4)];
  await sincronizarInstagram();
  assert.deepEqual([meta.renovacoes, (await ler()).codigo, (await ler()).renovado], [1, 'codigo-renovado', true]);
  await sincronizarInstagram();
  assert.equal(meta.renovacoes, 1, 'só volta a renovar depois de uma semana');

  assert.ok(!JSON.stringify(await exportar()).includes('codigo-renovado'), 'a cópia de segurança não leva o código');

  process.env.INSTAGRAM_TOKEN = 'outro-codigo';
  await sincronizarInstagram();
  assert.deepEqual([(await ler()).codigo, (await ler()).renovado], ['outro-codigo', false]);
});
