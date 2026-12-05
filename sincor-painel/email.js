// E-mails aos inscritos, enviados pelo Resend (https://resend.com): confirmação logo depois da
// inscrição (ou da emissão do ingresso), lembrete no dia marcado no evento e agradecimento depois dele.
// Os e-mails entram numa fila no banco; se o envio falhar, o painel tenta de novo.
// Ligado só quando RESEND_API_KEY, EMAIL_REMETENTE e URL_PUBLICA estão definidos.
import crypto from 'node:crypto';
import { q } from './db.js';
import { ANEXOS_POR_PASSADA, MODO_FUNCAO, lote } from './execucao.js';
import { agendar, comTrava } from './tarefas.js';
import { certificadoDe } from './certificado.js';
import { diaEm, jaComecou } from './datas.js';
import { lembretesDevidos } from './lembretes.js';
import { montarEmail as desenhar, lerAgradecimento, exemploDe } from './email-modelos.js';

const MAX_TENTATIVAS = 6;
const MAX_POR_ENDERECO = 3; // e-mails de confirmação por endereço em 24 h
// Até este total os arquivos vão anexados; acima disso o e-mail leva só os links para baixar.
export const ANEXO_MAXIMO = 10 * 1024 * 1024;

export { lerAgradecimento };

export const emailLigado = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_REMETENTE && process.env.URL_PUBLICA);
const site = () => String(process.env.URL_PUBLICA || '').replace(/\/$/, '');
// Marca da instalação na chave do Resend: o portal de teste e o do ar nunca se confundem.
const instalacao = () => crypto.createHash('sha256').update(site() || 'local').digest('hex').slice(0, 8);

// ---------- Conteúdo ----------
// base: endereço usado nos links e imagens. Nas prévias é o próprio endereço do painel.
export const montarEmail = (tipo, d, agora = new Date(), base = site()) => desenhar(tipo, d, { site: base, agora });

// Dados do evento com o parceiro que dá o apoio (para o logo no e-mail).
export async function eventoParaEmail(eventoId) {
  const [e] = await q(
    `select e.id, e.nome, e.quando, e.local, e.tipo, e.agradecimento, e.lembrete_em, e.parceiro_id, x.nome as parceiro_nome, (x.logo is not null) as parceiro_logo
     from eventos e left join parceiros x on x.id = e.parceiro_id where e.id = $1`,
    [eventoId],
  );
  if (!e) return null;
  e.materiais = await q('select id, nome, tamanho from materiais where evento_id = $1 order by id', [e.id]);
  return e;
}

export async function dadosDoEmail(participacaoId) {
  const [d] = await q(
    `select p.id, p.nome, p.email, p.token, p.status, p.promovido_em, (p.foto is not null) as tem_foto,
       p.checkin_em, e.id as ev_id, e.nome as ev_nome, e.quando as ev_quando, e.local as ev_local, e.tipo as ev_tipo,
       e.agradecimento as ev_agradecimento, e.parceiro_id, x.nome as parceiro_nome, (x.logo is not null) as parceiro_logo
     from participacoes p join eventos e on e.id = p.evento_id left join parceiros x on x.id = e.parceiro_id where p.id = $1`,
    [participacaoId],
  );
  if (d) d.materiais = await q('select id, nome, tamanho from materiais where evento_id = $1 order by id', [d.ev_id]);
  return d;
}

// ---------- Fila ----------
const marca = (token) => crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);

// Põe a confirmação na fila. "reenvio" (feito pela equipe) ignora o limite por endereço.
export async function enfileirarConfirmacao(participacaoId, { reenvio = false, por = null } = {}) {
  const d = await dadosDoEmail(participacaoId);
  if (!d?.email) return false;
  if (!reenvio) {
    const [{ n }] = await q(
      `select count(*)::int as n from emails where para = $1 and tipo = 'confirmacao' and criado_em > now() - interval '24 hours'`,
      [d.email],
    );
    if (n >= MAX_POR_ENDERECO) return false;
  }
  const chave = `confirmacao:${d.id}:${marca(d.token)}${reenvio ? `:${Date.now()}` : ''}`;
  const novo = await q(
    `insert into emails (participacao_id, tipo, para, chave, pedido_por) values ($1, 'confirmacao', $2, $3, $4) on conflict (chave) do nothing returning id`,
    [d.id, d.email, chave, por],
  );
  if (novo.length) agendarEnvio();
  return Boolean(novo.length);
}

// No dia e hora marcados no evento, põe na fila o lembrete de quem se inscreveu até ali.
export async function enfileirarLembretes(agora = new Date()) {
  const devidos = (await lembretesDevidos(agora)).filter((p) => p.email);
  if (!devidos.length) return 0;
  const r = await q(
    `insert into emails (participacao_id, tipo, para, chave)
     select id, 'lembrete', para, chave from unnest($1::int[], $2::text[], $3::text[]) as x(id, para, chave)
     on conflict (chave) do nothing returning id`,
    [devidos.map((p) => p.id), devidos.map((p) => p.email), devidos.map((p) => `lembrete:${p.id}:${marca(p.token)}:${p.dia}`)],
  );
  return r.length;
}

// Agradecimento a quem confirmou presença; cada pessoa recebe uma vez.
export async function enfileirarAgradecimentos(eventoId, por = null) {
  const novos = await q(
    `insert into emails (participacao_id, tipo, para, chave, pedido_por)
     select id, 'agradecimento', email, 'agradecimento:' || id || ':' || left(token, 12), $2::text from participacoes
     where evento_id = $1 and status = 'ativo' and checkin_em is not null and email is not null
     on conflict (chave) do nothing returning id`,
    [eventoId, por],
  );
  // O que tinha dado erro volta para a fila.
  const refeitos = await q(
    `update emails m set status = 'pendente', tentativas = 0, erro = null, proxima_em = now() from participacoes p
     where p.id = m.participacao_id and p.evento_id = $1 and m.tipo = 'agradecimento' and m.status = 'erro' returning m.id`,
    [eventoId],
  );
  if (novos.length || refeitos.length) agendarEnvio();
  return novos.length + refeitos.length;
}

// Anexos do agradecimento: certificado da pessoa e, se couber, o material do evento.
async function anexosDe(d) {
  const cfg = lerAgradecimento(d.ev_agradecimento);
  const anexos = [];
  if (cfg.certificado) {
    const pdf = await certificadoDe(d.ev_id, [d.nome]);
    anexos.push({ filename: 'Certificado de participacao.pdf', content: pdf.toString('base64') });
  }
  const total = d.materiais.reduce((s, m) => s + m.tamanho, 0);
  if (total && total <= ANEXO_MAXIMO) {
    for (const m of await q('select nome, conteudo from materiais where evento_id = $1 order by id', [d.ev_id])) {
      anexos.push({ filename: m.nome, content: Buffer.from(m.conteudo).toString('base64') });
    }
  }
  return anexos;
}

// Envia um exemplo para a própria equipe conferir como chega.
export async function enviarEmailTeste(eventoId, tipo, para) {
  const ev = await eventoParaEmail(eventoId);
  const d = exemploDe(ev, ev.materiais);
  const m = montarEmail(tipo, d);
  const corpo = { from: process.env.EMAIL_REMETENTE, to: [para], subject: `[Teste] ${m.assunto}`, html: m.html, text: m.texto };
  if (tipo === 'agradecimento') {
    const anexos = await anexosDe({ ...d, nome: 'Maria Exemplo da Silva' });
    if (anexos.length) corpo.attachments = anexos;
  }
  await enviar(corpo, `teste:${eventoId}:${tipo}:${Date.now()}`);
}
export const exemploParaPrevia = async (eventoId) => {
  const ev = await eventoParaEmail(eventoId);
  return ev && exemploDe(ev, ev.materiais);
};

// ---------- Envio ----------
let enviar = async (corpo, chave) => {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `${instalacao()}:${chave}`.slice(0, 256) },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(15_000),
  });
  if (r.ok) return;
  const j = await r.json().catch(() => ({}));
  throw Object.assign(new Error(`${j.name || 'erro'}: ${j.message || r.status}`), { status: r.status, nome: j.name });
};
export const trocarEnvioEmail = (fn) => { enviar = fn; }; // usado pelos testes
// Mesmo envio da fila de inscritos, para outros e-mails do portal (cadastro do corretor).
export const enviarPeloResend = (corpo, chave) => enviar(corpo, chave);

const mudar = (id, status, erro = null, esperaSeg = 0, contar = 0) =>
  q(
    `update emails set status = $2, erro = $3, tentativas = tentativas + $5,
       proxima_em = now() + ($4 || ' seconds')::interval, enviado_em = case when $2 = 'enviado' then now() end
     where id = $1`,
    [id, status, erro && String(erro).slice(0, 300), String(esperaSeg), contar],
  );

export async function processarFila(opcoes = {}) {
  if (!emailLigado()) return { enviados: 0 };
  return comTrava('emails', lote('EMAIL_TRAVA_SEG', 900, 300), { enviados: 0 }, () => passada(opcoes));
}

async function passada({ pausaMs = 600, agora = new Date() }) {
  let enviados = 0;
  const fila = await q(
    `select *, (criado_em < now() - interval '48 hours') as velho from emails
     where status = 'pendente' and proxima_em <= now() order by id limit $1`,
    [lote('EMAIL_LOTE', 200, 10)],
  );
  let comAnexo = 0;
  for (const item of fila) {
    const d = await dadosDoEmail(item.participacao_id);
    const passou = d && String(d.ev_quando || '').slice(0, 10) && String(d.ev_quando).slice(0, 10) < diaEm(agora);
    const agradecimento = item.tipo === 'agradecimento';
    const sobrou = agradecimento ? !d?.checkin_em
      : passou || (item.tipo === 'confirmacao' && item.velho) || (item.tipo === 'lembrete' && jaComecou(d?.ev_quando, agora));
    const fora = d?.status === 'cancelado' || (d?.status === 'espera' && item.tipo !== 'confirmacao');
    if (!d?.email || fora || sobrou) {
      const motivo = !d?.email ? 'Sem e-mail cadastrado'
        : fora ? 'Inscrição cancelada ou repassada'
        : agradecimento ? 'Presença não confirmada'
        : item.tipo === 'confirmacao' && item.velho && !passou ? 'Passou de 48 horas na fila' : 'O evento já tinha começado';
      await mudar(item.id, 'descartado', motivo);
      continue;
    }
    const m = montarEmail(item.tipo, d, agora);
    const corpo = { from: process.env.EMAIL_REMETENTE, to: [d.email], subject: m.assunto, html: m.html, text: m.texto };
    if (process.env.EMAIL_RESPOSTA) corpo.reply_to = process.env.EMAIL_RESPOSTA;
    try {
      if (agradecimento) {
        const anexos = await anexosDe(d);
        if (anexos.length) corpo.attachments = anexos;
      }
      await q('update emails set assunto = $2, para = $3 where id = $1', [item.id, m.assunto, d.email]);
      await enviar(corpo, item.chave);
      await mudar(item.id, 'enviado');
      enviados++;
      // Anexo pesa: o resto da fila fica para a próxima passada.
      if (corpo.attachments && ++comAnexo >= ANEXOS_POR_PASSADA) break;
    } catch (e) {
      console.error('e-mail não enviado:', e.message);
      if (e.status === 429) {
        // Cota do dia ou do mês: espera uma hora. Excesso por segundo: meio minuto.
        await mudar(item.id, 'pendente', e.message, /quota/.test(e.nome || '') ? 3600 : 30);
        break;
      }
      if (e.status === 409) {
        // O Resend ainda está com a mesma chave em andamento (passada anterior): tenta de novo depois.
        await mudar(item.id, 'pendente', e.message, 120);
        continue;
      }
      if (e.status === 401 || e.status === 403) {
        // Chave ou domínio com problema: nada sai até corrigir, então não gasta tentativas.
        await mudar(item.id, 'pendente', e.message, 900);
        break;
      }
      const temporario = !e.status || e.status >= 500;
      if (temporario && item.tentativas + 1 < MAX_TENTATIVAS) {
        await mudar(item.id, 'pendente', e.message, 60 * 2 ** item.tentativas, 1);
      } else {
        await mudar(item.id, 'erro', e.message, 0, 1);
      }
    }
    if (pausaMs) await new Promise((r) => setTimeout(r, pausaMs));
  }
  return { enviados };
}

const automatico = () => process.env.EMAIL_AUTOMATICO !== '0';
function agendarEnvio() {
  // Na função quem envia é a rotina agendada: aproveitar o pedido de quem se inscreveu gastaria o tempo dele.
  if (!MODO_FUNCAO && automatico()) setImmediate(() => processarFila().catch((e) => console.error('fila de e-mail:', e.message)));
}
// A cada minuto: cria os lembretes que chegaram na hora e envia o que está na fila.
export function iniciarEmails() {
  if (!automatico()) return;
  const volta = async () => {
    try {
      if (!emailLigado()) return;
      await enfileirarLembretes();
      await processarFila();
    } catch (e) {
      console.error('e-mails:', e.message);
    }
  };
  agendar('emails', 60_000, volta, { aoSubirMs: 3_000 });
}
