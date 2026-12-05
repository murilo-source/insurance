// O que o portal entrega ao site do sindicato: as publicações escritas na tela Comunicação
// e a cópia das últimas publicações do Instagram.
import { q } from './db.js';
import { Erro } from './validar.js';
import { agendar } from './tarefas.js';
import { QUANTAS, sincronizarInstagram, situacaoDoInstagram, instagramLigado } from './instagram.js';

const NO_SITE = 12;
// A tela já reduz a foto; o limite fica abaixo do tamanho máximo de um pedido (1 MB).
const FOTO = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/;
const FOTO_MAXIMA = 900_000;
const limpo = (v) => String(v ?? '').replace(/\r\n?/g, '\n').trim();
const versao = (quando) => new Date(quando).getTime();

function conferir(corpo) {
  const titulo = limpo(corpo.titulo).replace(/\s+/g, ' ');
  const corpoDoTexto = limpo(corpo.texto);
  const foto = corpo.foto ? String(corpo.foto) : '';
  if (!titulo) throw new Erro(422, 'Informe o título.');
  if (titulo.length > 140) throw new Erro(422, 'O título pode ter até 140 letras.');
  if (!corpoDoTexto) throw new Erro(422, 'Escreva o texto.');
  if (corpoDoTexto.length > 6000) throw new Erro(422, 'O texto pode ter até 6.000 letras.');
  if (foto && (foto.length > FOTO_MAXIMA || !FOTO.test(foto))) throw new Erro(422, 'Não consegui usar essa foto. Escolha outra imagem.');
  return { titulo, texto: corpoDoTexto, foto };
}

function entregarFoto(res, dados, cache) {
  const imagem = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dados || '');
  if (!imagem) throw new Erro(404, 'Foto não encontrada.');
  res.set({ 'Content-Type': imagem[1], 'Cache-Control': cache });
  res.send(Buffer.from(imagem[2], 'base64'));
}

export function rotasSite(app, { comunicacao }) {
  agendar('instagram', 30 * 60_000, sincronizarInstagram, { aoSubirMs: 20_000 });

  // ---------- O que o site lê (público, só leitura) ----------
  app.get('/api/site', async (req, res) => {
    const publicacoes = await q(
      `select id, titulo, texto, publicada_em, atualizado_em, foto is not null as tem_foto
       from site_publicacoes where publicada_em is not null order by publicada_em desc, id desc limit ${NO_SITE}`);
    const posts = await q(
      `select midia, tipo, legenda, link, publicada_em, curtidas, comentarios
       from site_instagram order by publicada_em desc limit ${QUANTAS}`);
    const s = await situacaoDoInstagram();
    // O site fica em outro endereço; aqui só há o que já é público.
    // Sempre conferir de novo: o que for publicado ou tirado vale na próxima abertura do site.
    res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' });
    res.json({
      publicacoes: publicacoes.map((p) => ({
        id: p.id, titulo: p.titulo, texto: p.texto, data: p.publicada_em,
        foto: p.tem_foto ? `/site/foto/publicacao/${p.id}?v=${versao(p.atualizado_em)}` : null,
      })),
      instagram: {
        perfil: s.perfil || '', seguidores: s.seguidores ?? null, total: s.total ?? null, conferido_em: s.conferido_em || null,
        publicacoes: posts.map((p) => ({
          tipo: p.tipo, legenda: p.legenda, link: p.link, data: p.publicada_em, curtidas: p.curtidas, comentarios: p.comentarios,
          foto: `/site/foto/instagram/${encodeURIComponent(p.midia)}`,
        })),
      },
    });
  });

  // Rascunho não tem endereço público.
  app.get('/site/foto/publicacao/:id', async (req, res) => {
    const [p] = await q('select foto from site_publicacoes where id = $1 and publicada_em is not null', [Number(req.params.id) || 0]);
    entregarFoto(res, p?.foto, 'public, max-age=300');
  });
  app.get('/site/foto/instagram/:midia', async (req, res) => {
    const [p] = await q('select foto from site_instagram where midia = $1', [String(req.params.midia).slice(0, 60)]);
    entregarFoto(res, p?.foto, 'public, max-age=86400');
  });

  // ---------- Tela Comunicação > Publicações ----------
  app.get('/api/publicacoes', comunicacao, async (req, res) => {
    const itens = await q(
      `select id, titulo, texto, publicada_em, atualizado_em, autor_nome, foto is not null as tem_foto
       from site_publicacoes order by publicada_em is not null, coalesce(publicada_em, criado_em) desc, id desc`);
    res.json({
      itens: itens.map((p) => ({ ...p, foto: p.tem_foto ? `/api/publicacoes/${p.id}/foto?v=${versao(p.atualizado_em)}` : null })),
      no_site: NO_SITE,
      site: process.env.URL_SITE || '',
      instagram: await situacaoDoInstagram(),
    });
  });

  app.get('/api/publicacoes/:id/foto', comunicacao, async (req, res) => {
    const [p] = await q('select foto from site_publicacoes where id = $1', [Number(req.params.id) || 0]);
    entregarFoto(res, p?.foto, 'no-store');
  });

  app.post('/api/publicacoes', comunicacao, async (req, res) => {
    const d = conferir(req.body || {});
    const [p] = await q(
      `insert into site_publicacoes (titulo, texto, foto, publicada_em, autor_nome)
       values ($1, $2, $3, case when $4::boolean then now() end, $5) returning id`,
      [d.titulo, d.texto, d.foto || null, req.body.publicar === true, req.usuario.nome]);
    res.json({ id: p.id });
  });

  // Foto: sem mandar nada, fica a que estava; "tirar_foto" remove.
  app.put('/api/publicacoes/:id', comunicacao, async (req, res) => {
    const d = conferir(req.body || {});
    const [p] = await q(
      `update site_publicacoes set titulo = $2, texto = $3,
         foto = case when $5::boolean then null else coalesce($4, foto) end, atualizado_em = now()
       where id = $1 returning id`,
      [Number(req.params.id) || 0, d.titulo, d.texto, d.foto || null, req.body.tirar_foto === true && !d.foto]);
    if (!p) throw new Erro(404, 'Publicação não encontrada.');
    res.json({ id: p.id });
  });

  app.post('/api/publicacoes/:id/no-site', comunicacao, async (req, res) => {
    const [p] = await q(
      `update site_publicacoes set publicada_em = case when $2::boolean then coalesce(publicada_em, now()) end, atualizado_em = now()
       where id = $1 returning id, publicada_em`,
      [Number(req.params.id) || 0, req.body?.ativo === true]);
    if (!p) throw new Erro(404, 'Publicação não encontrada.');
    res.json(p);
  });

  app.delete('/api/publicacoes/:id', comunicacao, async (req, res) => {
    const [p] = await q('delete from site_publicacoes where id = $1 returning id', [Number(req.params.id) || 0]);
    if (!p) throw new Erro(404, 'Publicação não encontrada.');
    res.json({ ok: true });
  });

  app.post('/api/publicacoes/instagram', comunicacao, async (req, res) => {
    if (!instagramLigado()) throw new Erro(422, 'O Instagram ainda não foi ligado a este portal.');
    const r = await sincronizarInstagram();
    if (r.erro) throw new Erro(502, r.erro);
    res.json({ ...r, situacao: await situacaoDoInstagram() });
  });
}
