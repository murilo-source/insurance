// Avisos no celular (Web Push). A equipe e os participantes ativam em cada aparelho;
// o servidor envia pelo serviço de push do próprio navegador (Google, Apple, Mozilla, Microsoft).
import webpush from 'web-push';
import { q } from './db.js';
import { Erro, texto } from './validar.js';

// Só aceita endereços dos serviços de push conhecidos: o navegador é quem informa o endereço,
// e sem esta lista alguém poderia fazer o servidor chamar um endereço qualquer.
const SERVICOS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /\.push\.apple\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
];
const MAX_APARELHOS = 5;

let chaves;
// As chaves do serviço de avisos são criadas uma vez e ficam no banco.
export async function chavesAvisos() {
  if (chaves) return chaves;
  const novas = webpush.generateVAPIDKeys();
  await q(`insert into config (chave, valor) values ('avisos', $1) on conflict (chave) do nothing`, [JSON.stringify(novas)]);
  const [linha] = await q(`select valor from config where chave = 'avisos'`);
  chaves = JSON.parse(linha.valor);
  return chaves;
}

function lerAssinatura(a) {
  const endpoint = String(a?.endpoint ?? '');
  let url;
  try { url = new URL(endpoint); } catch { /* tratado abaixo */ }
  if (!url || url.protocol !== 'https:' || url.port || endpoint.length > 800 || !SERVICOS.some((r) => r.test(url.hostname))) {
    throw new Erro(422, 'Este navegador usa um serviço de avisos que o painel não reconhece.');
  }
  const p256dh = String(a?.keys?.p256dh ?? '');
  const auth = String(a?.keys?.auth ?? '');
  if (!/^[A-Za-z0-9_-]{80,100}=*$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,40}=*$/.test(auth)) {
    throw new Erro(422, 'Não consegui ativar os avisos neste aparelho. Tente de novo.');
  }
  return { endpoint, p256dh, auth };
}

// dono: { usuario: id } para a equipe ou { participacao: id } para quem tem convite.
export async function guardarAssinatura(assinatura, dono) {
  const a = lerAssinatura(assinatura);
  const u = dono.usuario ?? null;
  const p = dono.participacao ?? null;
  await q(
    `delete from push_assinaturas where endpoint = $1 and usuario_id is not distinct from $2 and participacao_id is not distinct from $3`,
    [a.endpoint, u, p],
  );
  await q('insert into push_assinaturas (endpoint, p256dh, auth, usuario_id, participacao_id) values ($1,$2,$3,$4,$5)', [a.endpoint, a.p256dh, a.auth, u, p]);
  // Cada pessoa mantém poucos aparelhos: os mais antigos saem.
  await q(
    `delete from push_assinaturas where id in (select id from push_assinaturas
       where usuario_id is not distinct from $1 and participacao_id is not distinct from $2 order by id desc offset ${MAX_APARELHOS})`,
    [u, p],
  );
}

let enviar = (assinatura, corpo, opcoes) => webpush.sendNotification(assinatura, corpo, opcoes);
export const trocarEnvio = (fn) => { enviar = fn; }; // usado pelos testes

// Envia para uma lista de assinaturas do banco. Falha de um aparelho não derruba os outros.
async function disparar(linhas, { titulo, mensagem, url }) {
  if (!linhas.length) return { enviados: 0, falhas: 0 };
  const { publicKey, privateKey } = await chavesAvisos();
  const site = process.env.URL_PUBLICA;
  const opcoes = {
    vapidDetails: { subject: site?.startsWith('https://') ? site : 'https://www.sincorgo.com.br', publicKey, privateKey },
    TTL: 6 * 3600,
    timeout: 10_000,
  };
  let enviados = 0;
  let falhas = 0;
  const unicos = new Map(linhas.map((l) => [`${l.endpoint}|${l.url ?? url}`, l]));
  const fila = [...unicos.values()];
  for (let i = 0; i < fila.length; i += 50) {
    await Promise.all(fila.slice(i, i + 50).map(async (l) => {
      const corpo = JSON.stringify({
        titulo: texto(titulo, 60), mensagem: texto(mensagem, 180), url: l.url ?? url ?? '/admin',
      });
      try {
        await enviar({ endpoint: l.endpoint, keys: { p256dh: l.p256dh, auth: l.auth } }, corpo, opcoes);
        enviados++;
      } catch (e) {
        falhas++;
        // 404 ou 410: o aparelho cancelou os avisos. Apaga para não insistir.
        if (e.statusCode === 404 || e.statusCode === 410) await q('delete from push_assinaturas where endpoint = $1', [l.endpoint]);
        else console.error('aviso não enviado:', e.statusCode || e.message);
      }
    }));
  }
  return { enviados, falhas };
}

export async function avisarUsuario(usuarioId, aviso) {
  return disparar(await q('select * from push_assinaturas where usuario_id = $1', [usuarioId]), aviso);
}
export async function avisarAdministradores(aviso) {
  return disparar(
    await q(`select s.* from push_assinaturas s join usuarios u on u.id = s.usuario_id
      where u.ativo and exists(select 1 from acessos a where a.usuario_id = u.id and a.modulo = 'eventos' and a.perfil = 'gestor')`),
    aviso,
  );
}
// Participantes de um evento; cada um recebe o link do próprio convite.
export async function avisarParticipantes(eventoId, aviso) {
  return disparar(
    await q(
      `select s.endpoint, s.p256dh, s.auth, '/i/' || p.token as url from push_assinaturas s
       join participacoes p on p.id = s.participacao_id where p.evento_id = $1 and p.status = 'ativo'`,
      [eventoId],
    ),
    aviso,
  );
}
export async function avisarParticipacao(participacaoId, aviso) {
  return disparar(
    await q(
      `select s.endpoint, s.p256dh, s.auth, '/i/' || p.token as url from push_assinaturas s
       join participacoes p on p.id = s.participacao_id where p.id = $1 and p.status = 'ativo'`,
      [participacaoId],
    ),
    aviso,
  );
}
