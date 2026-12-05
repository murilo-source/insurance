// Publicações do Instagram do sindicato para o site novo.
// A conta (comercial ou de criador) gera um código de acesso no painel de desenvolvedor da Meta e ele
// entra no segredo INSTAGRAM_TOKEN. O portal confere o perfil de tempos em tempos, guarda uma cópia
// das fotos (o visitante do site não fala com a Meta) e renova o código antes de vencer.
// O código nunca vai para o registro de erros nem para a cópia de segurança.
import crypto from 'node:crypto';
import { q, tx } from './db.js';
import { comTrava } from './tarefas.js';

export const QUANTAS = 12;
const VERSAO = 'v27.0';
const API = () => (process.env.INSTAGRAM_API || 'https://graph.instagram.com').replace(/\/$/, '');
const HORA = 3_600_000;
const FOTO_MAXIMA = 3_000_000;
const TIPOS = { IMAGE: 'Foto', VIDEO: 'Reel', CAROUSEL_ALBUM: 'Carrossel' };
const CAMPOS = 'id,media_type,media_url,thumbnail_url,permalink,timestamp,caption,like_count,comments_count';

export const instagramLigado = () => Boolean(process.env.INSTAGRAM_TOKEN);

async function ler(chave) {
  const [r] = await q('select valor from config where chave = $1', [chave]);
  return r ? JSON.parse(r.valor) : null;
}
const gravar = (chave, valor) =>
  q('insert into config (chave, valor) values ($1, $2) on conflict (chave) do update set valor = excluded.valor', [chave, JSON.stringify(valor)]);

// Só o motivo que a Meta devolve; o endereço (que leva o código) fica de fora.
async function pedir(caminho, parametros) {
  let r;
  try {
    r = await fetch(`${API()}${caminho}?${new URLSearchParams(parametros)}`, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new Error('Sem resposta do Instagram.');
  }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) {
    const motivo = String(j?.error?.message || '').split(parametros.access_token).join('***').slice(0, 200);
    throw new Error(`O Instagram recusou o pedido (${r.status})${motivo ? `: ${motivo}` : ''}.`);
  }
  return j;
}

// O código vale 60 dias e pode ser renovado depois de 24 horas. Renova uma vez no primeiro dia e
// depois a cada semana. Se alguém gravar um código novo no segredo, é o novo que passa a valer.
async function codigoDeAcesso(agora) {
  const doSegredo = process.env.INSTAGRAM_TOKEN;
  const origem = crypto.createHash('sha256').update(doSegredo).digest('hex');
  let guardado = await ler('instagram_token');
  if (guardado?.origem !== origem) {
    guardado = { origem, codigo: doSegredo, desde: agora, renovado: false };
    await gravar('instagram_token', guardado);
  }
  if (agora - guardado.desde < (guardado.renovado ? 7 * 24 * HORA : 25 * HORA)) return { codigo: guardado.codigo };
  try {
    const r = await pedir('/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: guardado.codigo });
    if (!r.access_token) throw new Error('O Instagram não devolveu o código renovado.');
    await gravar('instagram_token', { origem, codigo: r.access_token, desde: agora, renovado: true });
    return { codigo: r.access_token };
  } catch (e) {
    return { codigo: guardado.codigo, aviso: `Não consegui renovar o acesso. ${e.message}` };
  }
}

async function baixarFoto(endereco) {
  const r = await fetch(endereco, { signal: AbortSignal.timeout(20_000) });
  const tipo = (r.headers.get('content-type') || '').split(';')[0].trim();
  if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(tipo)) return null;
  const dados = Buffer.from(await r.arrayBuffer());
  return dados.length && dados.length <= FOTO_MAXIMA ? `data:${tipo};base64,${dados.toString('base64')}` : null;
}

const numero = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

async function passada() {
  const agora = Date.now();
  const { codigo, aviso } = await codigoDeAcesso(agora);
  const situacao = (await ler('instagram_situacao')) || {};
  try {
    // Nome e números do perfil são um enfeite: se faltarem, as publicações seguem.
    const perfil = await pedir(`/${VERSAO}/me`, { fields: 'username,followers_count,media_count', access_token: codigo }).catch(() => null);
    const lista = await pedir(`/${VERSAO}/me/media`, { fields: CAMPOS, limit: QUANTAS, access_token: codigo });
    if (!Array.isArray(lista.data)) throw new Error('O Instagram respondeu sem a lista de publicações.');

    const jaTem = new Set((await q('select midia from site_instagram')).map((r) => r.midia));
    const vistas = [];
    let novas = 0;
    for (const item of lista.data.slice(0, QUANTAS)) {
      // Se a lista vier só com os números, busca cada publicação.
      const m = item.media_type ? item : await pedir(`/${VERSAO}/${encodeURIComponent(item.id)}`, { fields: CAMPOS, access_token: codigo });
      if (!m.id || !/^https:\/\//.test(m.permalink || '')) continue;
      vistas.push(String(m.id));
      const dados = [String(m.id), TIPOS[m.media_type] || 'Foto', String(m.caption || '').slice(0, 2200), m.permalink,
        new Date(m.timestamp || agora).toISOString(), numero(m.like_count), numero(m.comments_count)];
      if (jaTem.has(dados[0])) {
        await q(
          `update site_instagram set tipo = $2, legenda = $3, link = $4, publicada_em = $5, curtidas = $6, comentarios = $7, atualizado_em = now()
           where midia = $1`, dados);
        continue;
      }
      const endereco = m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url || m.thumbnail_url;
      const foto = endereco ? await baixarFoto(endereco).catch(() => null) : null;
      if (!foto) continue; // sem imagem não há o que mostrar; tenta de novo na próxima vez
      await q(
        `insert into site_instagram (midia, tipo, legenda, link, publicada_em, curtidas, comentarios, foto)
         values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (midia) do nothing`, [...dados, foto]);
      novas += 1;
    }
    // O que foi apagado no Instagram (ou saiu das mais recentes) sai do site também.
    // Uma lista vazia não apaga nada: pode ser falha do outro lado.
    if (vistas.length) {
      await tx(async (db) => {
        const linhas = await db.q('select midia from site_instagram');
        for (const { midia } of linhas) if (!vistas.includes(midia)) await db.q('delete from site_instagram where midia = $1', [midia]);
      });
    }
    await gravar('instagram_situacao', {
      conferido_em: new Date(agora).toISOString(),
      perfil: perfil?.username || situacao.perfil || '',
      seguidores: numero(perfil?.followers_count) ?? situacao.seguidores ?? null,
      total: numero(perfil?.media_count) ?? situacao.total ?? null,
      erro: aviso || '',
    });
    return { conferidas: vistas.length, novas };
  } catch (e) {
    await gravar('instagram_situacao', { ...situacao, erro: e.message, erro_em: new Date(agora).toISOString() });
    return { erro: e.message };
  }
}

export async function sincronizarInstagram() {
  if (!instagramLigado()) return { desligado: true };
  return comTrava('instagram', 120, { ocupado: true }, passada);
}

export async function situacaoDoInstagram() {
  const [{ n }] = await q('select count(*)::int as n from site_instagram');
  return { ligado: instagramLigado(), guardadas: n, ...((await ler('instagram_situacao')) || {}) };
}
