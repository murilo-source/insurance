// E-mails aos inscritos, enviados pelo Resend (https://resend.com):
//   confirmação logo depois da inscrição (ou da emissão do ingresso) e lembrete na véspera.
// Os e-mails entram numa fila no banco; se o envio falhar, o painel tenta de novo.
// Ligado só quando RESEND_API_KEY, EMAIL_REMETENTE e URL_PUBLICA estão definidos.
import crypto from 'node:crypto';
import { q } from './db.js';
import { gerarCertificado } from './certificado.js';
import { FUSO, diaEm, horaEm, somarDia, quandoPorExtenso, proximidadeDe } from './datas.js';

const MAX_TENTATIVAS = 6;
const MAX_POR_ENDERECO = 3; // e-mails de confirmação por endereço em 24 h
// Até este total os arquivos vão anexados; acima disso o e-mail leva só os links para baixar.
export const ANEXO_MAXIMO = 10 * 1024 * 1024;

export function lerAgradecimento(valor) {
  let c = {};
  try { c = JSON.parse(valor || '{}'); } catch { /* usa o padrão */ }
  return { assunto: '', mensagem: '', certificado: false, horas: 0, assinante: '', cargo: '', ...c };
}

export const emailLigado = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_REMETENTE && process.env.URL_PUBLICA);
const site = () => String(process.env.URL_PUBLICA || '').replace(/\/$/, '');

// ---------- Conteúdo ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// d: linha com os dados do participante e do evento.
export function montarEmail(tipo, d, agora = new Date()) {
  if (tipo === 'agradecimento') return montarAgradecimento(d);
  const primeiro = String(d.nome).split(' ')[0];
  const ingresso = d.ev_tipo === 'ingresso';
  const faltaFoto = ingresso && !d.tem_foto;
  const link = `${site()}/i/${d.token}`;
  const proximidade = proximidadeDe(d.ev_quando, agora);
  const lembrete = tipo === 'lembrete';
  const assunto = lembrete
    ? `É ${proximidade}: ${d.ev_nome}`
    : ingresso ? `Seu ingresso: ${d.ev_nome}` : `Inscrição confirmada: ${d.ev_nome}`;
  const titulo = lembrete ? `${primeiro}, é ${proximidade}!` : ingresso ? `${primeiro}, seu ingresso foi emitido` : `${primeiro}, sua inscrição está confirmada`;
  const instrucao = faltaFoto
    ? 'Falta só a sua selfie: abra o convite, envie a foto e o QR Code é liberado. O ingresso é pessoal e intransferível.'
    : ingresso
      ? 'Apresente o QR Code do seu convite na entrada. Ele vale uma única vez.'
      : 'Mostre o QR Code do seu convite na recepção para confirmar presença e concorrer aos sorteios.';
  const botao = faltaFoto ? 'Enviar minha foto' : 'Abrir meu convite';
  const linhas = [['Evento', d.ev_nome], ['Quando', quandoPorExtenso(d.ev_quando)], ['Local', d.ev_local]].filter(([, v]) => v);

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#eef1f6;font-family:Poppins,Segoe UI,Helvetica,Arial,sans-serif;color:#0e1622">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden">
<tr><td align="center" style="background:#002e5d;padding:30px 24px">
<img src="${esc(site())}/marca/sincor-go-40-anos.png" width="260" alt="Sincor-GO 40 anos" style="display:block;width:260px;max-width:80%;height:auto;border:0;color:#ffffff;font-size:22px;font-weight:700"></td></tr>
<tr><td style="padding:30px 30px 8px">
<h1 style="margin:0 0 18px;font-size:23px;line-height:1.25">${esc(titulo)}</h1>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f9;border-radius:14px">
${linhas.map(([r, v]) => `<tr><td style="padding:12px 18px 0;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7788">${esc(r)}</td></tr><tr><td style="padding:2px 18px 12px;font-size:16px;font-weight:600">${esc(v)}</td></tr>`).join('')}
</table>
<p style="margin:20px 0;font-size:15px;line-height:1.55">${esc(instrucao)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 18px"><tr><td align="center" style="background:#d3a94f;border-radius:999px">
<a href="${esc(link)}" style="display:inline-block;padding:15px 34px;font-size:16px;font-weight:700;color:#14213d;text-decoration:none">${esc(botao)}</a></td></tr></table>
<p style="margin:0 0 22px;font-size:12px;line-height:1.5;color:#6b7788;text-align:center">Se o botão não abrir, copie este endereço:<br><a href="${esc(link)}" style="color:#1a5296;word-break:break-all">${esc(link)}</a></p>
</td></tr>
<tr><td style="padding:18px 30px 24px;border-top:1px solid #e6eaf0;font-size:12px;line-height:1.5;color:#6b7788">Você recebeu este e-mail porque há ${ingresso ? 'um ingresso' : 'uma inscrição'} em seu nome neste evento do Sincor-GO. O link do convite é pessoal: não repasse.</td></tr>
</table></td></tr></table></body></html>`;

  const texto = [titulo, '', ...linhas.map(([r, v]) => `${r}: ${v}`), '', instrucao, '', `${botao}: ${link}`, '', 'Sincor-GO. O link do convite é pessoal: não repasse.'].join('\n');
  return { assunto, html, texto };
}

// Moldura comum: cabeçalho com a logo, miolo e rodapé.
const moldura = (miolo, rodape) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#eef1f6;font-family:Poppins,Segoe UI,Helvetica,Arial,sans-serif;color:#0e1622">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden">
<tr><td align="center" style="background:#002e5d;padding:30px 24px">
<img src="${esc(site())}/marca/sincor-go-40-anos.png" width="260" alt="Sincor-GO 40 anos" style="display:block;width:260px;max-width:80%;height:auto;border:0;color:#ffffff;font-size:22px;font-weight:700"></td></tr>
<tr><td style="padding:30px 30px 8px">${miolo}</td></tr>
<tr><td style="padding:18px 30px 24px;border-top:1px solid #e6eaf0;font-size:12px;line-height:1.5;color:#6b7788">${rodape}</td></tr>
</table></td></tr></table></body></html>`;
const botaoDourado = (link, rotulo) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 18px"><tr><td align="center" style="background:#d3a94f;border-radius:999px">
<a href="${esc(link)}" style="display:inline-block;padding:15px 34px;font-size:16px;font-weight:700;color:#14213d;text-decoration:none">${esc(rotulo)}</a></td></tr></table>`;

function montarAgradecimento(d) {
  const cfg = lerAgradecimento(d.ev_agradecimento);
  const primeiro = String(d.nome).split(' ')[0];
  const materiais = d.materiais || [];
  const assunto = cfg.assunto || `Obrigado pela presença: ${d.ev_nome}`;
  const mensagem = cfg.mensagem || `Foi uma alegria ter você no evento ${d.ev_nome}. Obrigado por participar!`;
  const links = materiais.map((m) => ({ nome: m.nome, url: `${site()}/i/${d.token}/material/${m.id}` }));
  const certificado = cfg.certificado ? `${site()}/i/${d.token}/certificado` : null;
  const miolo = `<h1 style="margin:0 0 16px;font-size:23px;line-height:1.25">${esc(primeiro)}, obrigado pela presença!</h1>
${mensagem.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}
${links.length ? `<p style="margin:20px 0 6px;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6b7788">Material do evento</p>
${links.map((l) => `<p style="margin:0 0 8px;font-size:15px"><a href="${esc(l.url)}" style="color:#1a5296;font-weight:600">${esc(l.nome)}</a></p>`).join('')}` : ''}
${certificado ? `<p style="margin:20px 0 12px;font-size:15px;line-height:1.55">Seu certificado de participação está em anexo.</p>${botaoDourado(certificado, 'Baixar certificado')}` : '<p style="margin:0 0 18px"></p>'}`;
  const html = moldura(miolo, 'Você recebeu este e-mail porque confirmou presença neste evento do Sincor-GO. Os links são pessoais: não repasse.');
  const textoPuro = [`${primeiro}, obrigado pela presença!`, '', mensagem, '', ...links.map((l) => `${l.nome}: ${l.url}`), certificado ? `Certificado: ${certificado}` : null, '', 'Sincor-GO']
    .filter((l) => l !== null).join('\n');
  return { assunto, html, texto: textoPuro };
}

export async function dadosDoEmail(participacaoId) {
  const [d] = await q(
    `select p.id, p.nome, p.email, p.token, p.status, (p.foto is not null) as tem_foto,
       p.checkin_em, e.id as ev_id, e.nome as ev_nome, e.quando as ev_quando, e.local as ev_local, e.tipo as ev_tipo,
       e.agradecimento as ev_agradecimento
     from participacoes p join eventos e on e.id = p.evento_id where p.id = $1`,
    [participacaoId],
  );
  if (d) d.materiais = await q('select id, nome, tamanho from materiais where evento_id = $1 order by id', [d.ev_id]);
  return d;
}

// ---------- Fila ----------
const marca = (token) => crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);

// Põe a confirmação na fila. "reenvio" (feito pela equipe) ignora o limite por endereço.
export async function enfileirarConfirmacao(participacaoId, { reenvio = false } = {}) {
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
    `insert into emails (participacao_id, tipo, para, chave) values ($1, 'confirmacao', $2, $3) on conflict (chave) do nothing returning id`,
    [d.id, d.email, chave],
  );
  if (novo.length) agendarEnvio();
  return Boolean(novo.length);
}

// Na véspera (a partir da hora marcada), põe o lembrete de quem se inscreveu antes daquele dia.
export async function enfileirarLembretes(agora = new Date()) {
  if (horaEm(agora) < Number(process.env.EMAIL_HORA_LEMBRETE ?? 9)) return 0;
  const hoje = diaEm(agora);
  const amanha = somarDia(hoje, 1);
  const pessoas = await q(
    `select p.id, p.email, p.token from participacoes p join eventos e on e.id = p.evento_id
     where left(coalesce(e.quando, ''), 10) = $1 and p.status = 'ativo' and p.email is not null
       and (p.criado_em at time zone '${FUSO}')::date < $2::date`,
    [amanha, hoje],
  );
  let novos = 0;
  for (const p of pessoas) {
    const r = await q(
      `insert into emails (participacao_id, tipo, para, chave) values ($1, 'lembrete', $2, $3) on conflict (chave) do nothing returning id`,
      [p.id, p.email, `lembrete:${p.id}:${marca(p.token)}:${amanha}`],
    );
    novos += r.length;
  }
  return novos;
}

// Agradecimento a quem confirmou presença; cada pessoa recebe uma vez.
export async function enfileirarAgradecimentos(eventoId) {
  const novos = await q(
    `insert into emails (participacao_id, tipo, para, chave)
     select id, 'agradecimento', email, 'agradecimento:' || id || ':' || left(token, 12) from participacoes
     where evento_id = $1 and status = 'ativo' and checkin_em is not null and email is not null
     on conflict (chave) do nothing returning id`,
    [eventoId],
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
    const pdf = await gerarCertificado({
      nome: d.nome, evento: d.ev_nome, quando: d.ev_quando, local: d.ev_local, horas: cfg.horas, assinante: cfg.assinante, cargo: cfg.cargo,
    });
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

// ---------- Envio ----------
let enviar = async (corpo, chave) => {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': chave },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(15_000),
  });
  if (r.ok) return;
  const j = await r.json().catch(() => ({}));
  throw Object.assign(new Error(`${j.name || 'erro'}: ${j.message || r.status}`), { status: r.status, nome: j.name });
};
export const trocarEnvioEmail = (fn) => { enviar = fn; }; // usado pelos testes

const mudar = (id, status, erro = null, esperaSeg = 0, contar = 0) =>
  q(
    `update emails set status = $2, erro = $3, tentativas = tentativas + $5,
       proxima_em = now() + ($4 || ' seconds')::interval, enviado_em = case when $2 = 'enviado' then now() end
     where id = $1`,
    [id, status, erro && String(erro).slice(0, 300), String(esperaSeg), contar],
  );

let rodando = false;
export async function processarFila({ pausaMs = 600, agora = new Date() } = {}) {
  if (rodando || !emailLigado()) return { enviados: 0 };
  rodando = true;
  let enviados = 0;
  try {
    const fila = await q(
      `select *, (criado_em < now() - interval '48 hours') as velho from emails
       where status = 'pendente' and proxima_em <= now() order by id limit 200`,
    );
    for (const item of fila) {
      const d = await dadosDoEmail(item.participacao_id);
      const passou = d && String(d.ev_quando || '').slice(0, 10) && String(d.ev_quando).slice(0, 10) < diaEm(agora);
      const agradecimento = item.tipo === 'agradecimento';
      const sobrou = agradecimento ? !d?.checkin_em : passou || (item.tipo === 'confirmacao' && item.velho);
      if (!d?.email || d.status !== 'ativo' || sobrou) {
        await mudar(item.id, 'descartado');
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
        await enviar(corpo, item.chave);
        await mudar(item.id, 'enviado');
        enviados++;
      } catch (e) {
        console.error('e-mail não enviado:', e.message);
        if (e.status === 429) {
          // Cota do dia ou do mês: espera uma hora. Excesso por segundo: meio minuto.
          await mudar(item.id, 'pendente', e.message, /quota/.test(e.nome || '') ? 3600 : 30);
          break;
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
  } finally {
    rodando = false;
  }
  return { enviados };
}

const automatico = () => process.env.EMAIL_AUTOMATICO !== '0';
function agendarEnvio() {
  if (automatico()) setImmediate(() => processarFila().catch((e) => console.error('fila de e-mail:', e.message)));
}
// A cada minuto: cria os lembretes da véspera e envia o que está na fila.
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
  setInterval(volta, 60_000).unref();
  setTimeout(volta, 3_000).unref();
}
