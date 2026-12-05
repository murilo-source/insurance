// Comunicação com os inscritos: a régua de cada evento, os textos que saem e o registro de tudo
// o que entrou na fila (e-mail, WhatsApp e avisos no celular), para conferência.
import { q } from './db.js';
import { Erro, celulaCsv, texto } from './validar.js';
import { agoraLocal, FUSO, jaComecou } from './datas.js';
import { emailLigado, exemploParaPrevia } from './email.js';
import * as whats from './whatsapp.js';

const CANAIS = { email: 'E-mail', whatsapp: 'WhatsApp', aviso: 'Aviso no celular' };
const TIPOS = { confirmacao: 'Confirmação', lembrete: 'Lembrete', agradecimento: 'Agradecimento', aviso: 'Aviso' };
const SITUACOES = { enviado: 'Enviada', pendente: 'Na fila', erro: 'Com erro', descartado: 'Não enviada' };
const POR_PAGINA = 50;

// Tudo o que foi para a fila, de todos os canais, no mesmo formato.
const MENSAGENS = `
  select 'email' as canal, m.id, p.evento_id, m.tipo, p.nome, m.para as destino, m.status, m.erro as motivo, m.tentativas,
    m.criado_em, m.enviado_em, m.assunto as conteudo, m.pedido_por
  from emails m join participacoes p on p.id = m.participacao_id
  union all
  select 'whatsapp', m.id, p.evento_id, m.tipo, p.nome, coalesce(m.para, p.telefone),
    case when m.status = 'enviando' then 'pendente' else m.status end, m.erro, m.tentativas,
    m.criado_em, m.enviado_em, regexp_replace(m.texto, '/i/[A-Za-z0-9_-]+', '/i/…', 'g'), null
  from whats m join participacoes p on p.id = m.participacao_id
  union all
  select 'aviso', a.id, a.evento_id, 'aviso', null, a.enviados || ' aparelho(s)', 'enviado',
    case when a.falhas > 0 then a.falhas || ' aparelho(s) não receberam' end, 1,
    a.criado_em, a.criado_em, a.titulo || chr(10) || a.mensagem, a.pedido_por
  from avisos_enviados a`;

function filtros(consulta = {}) {
  const escolha = (v, mapa) => (Object.hasOwn(mapa, v) ? v : '');
  return {
    evento: Math.trunc(Number(consulta.evento)) || 0,
    canal: escolha(consulta.canal, CANAIS),
    tipo: escolha(consulta.tipo, TIPOS),
    situacao: escolha(consulta.situacao, SITUACOES),
    busca: texto(consulta.busca, 80).replace(/[\\%_]/g, '\\$&'),
  };
}
const ONDE = `where ($1::int = 0 or x.evento_id = $1) and ($2 = '' or x.canal = $2) and ($3 = '' or x.tipo = $3)
  and ($4 = '' or coalesce(x.nome, '') ilike '%' || $4 || '%' or coalesce(x.destino, '') ilike '%' || $4 || '%')`;
const parametros = (f) => [f.evento, f.canal, f.tipo, f.busca];
const lista = (f, limite, pular = 0) => q(
  `select x.*, e.nome as evento from (${MENSAGENS}) x join eventos e on e.id = x.evento_id ${ONDE}
   and ($5 = '' or x.status = $5)
   order by coalesce(x.enviado_em, x.criado_em) desc, x.canal, x.id desc limit ${limite} offset ${pular}`,
  [...parametros(f), f.situacao],
);

export function rotasComunicacao(app, { admin, eventoPorId, urlBase }) {
  // Régua do evento: cada etapa, quando sai e o que já aconteceu em cada canal.
  app.get('/api/comunicacao/regua', admin, async (req, res) => {
    const ev = await eventoPorId(req.query.evento);
    const contagem = await q(
      `select canal, tipo, status, count(*)::int as n, min(enviado_em) as primeiro, max(enviado_em) as ultimo
       from (${MENSAGENS}) x where evento_id = $1 group by canal, tipo, status`,
      [ev.id],
    );
    const [pessoas] = await q(
      `select count(*)::int as inscritos,
         count(*) filter (where email is null)::int as sem_email,
         count(*) filter (where telefone is null)::int as sem_celular,
         count(*) filter (where checkin_em is not null)::int as presentes,
         count(*) filter (where checkin_em is not null and email is not null)::int as presentes_com_email,
         count(*) filter (where email is not null and (criado_em at time zone '${FUSO}') < $2::timestamp)::int as lembrete_email,
         count(*) filter (where telefone is not null and checkin_em is null and (criado_em at time zone '${FUSO}') < $2::timestamp)::int as lembrete_whats
       from participacoes where evento_id = $1 and status = 'ativo'`,
      [ev.id, (ev.lembrete || agoraLocal()).replace('T', ' ')],
    );
    const w = await whats.resumo();
    res.json({
      evento: { id: ev.id, nome: ev.nome, quando: ev.quando, tipo: ev.tipo, lembrete: ev.lembrete, lembrete_escolhido: Boolean(ev.lembrete_em) },
      lembrete_venceu: Boolean(ev.lembrete && ev.lembrete <= agoraLocal()),
      comecou: jaComecou(ev.quando),
      canais: { email: { ligado: emailLigado() }, whatsapp: { configurado: w.configurado, estado: w.estado, ativo: w.ativo } },
      pessoas,
      contagem,
    });
  });

  // Textos de WhatsApp como a pessoa recebe, com dados de exemplo.
  app.get('/api/comunicacao/mensagens', admin, async (req, res) => {
    const d = await exemploParaPrevia(Math.trunc(Number(req.query.evento)) || 0);
    if (!d) throw new Erro(404, 'Evento não encontrado.');
    const ev = await eventoPorId(d.ev_id);
    const base = String(process.env.URL_PUBLICA || urlBase(req)).replace(/\/$/, '');
    // O lembrete é mostrado como chegaria no dia marcado para o envio.
    const noDia = ev.lembrete ? new Date(`${ev.lembrete.slice(0, 10)}T15:00:00Z`) : new Date();
    res.json({
      confirmacao: whats.textoMensagem('confirmacao', d, base),
      lembrete: whats.textoMensagem('lembrete', d, base, noDia),
    });
  });

  app.get('/api/comunicacao/registro', admin, async (req, res) => {
    const f = filtros(req.query);
    const pagina = Math.max(0, Math.trunc(Number(req.query.pagina)) || 0);
    const porSituacao = await q(
      `select x.status, count(*)::int as n from (${MENSAGENS}) x ${ONDE} group by x.status`,
      parametros(f),
    );
    const resumo = Object.fromEntries(porSituacao.map((r) => [r.status, r.n]));
    const total = f.situacao ? resumo[f.situacao] || 0 : porSituacao.reduce((s, r) => s + r.n, 0);
    const itens = await lista(f, POR_PAGINA, pagina * POR_PAGINA);
    res.json({ total, resumo, itens, pagina, mais: (pagina + 1) * POR_PAGINA < total });
  });

  // Planilha com os mesmos filtros, para arquivar ou prestar contas.
  app.get('/api/comunicacao/registro.csv', admin, async (req, res) => {
    const hora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { timeZone: FUSO }) : '');
    const cab = ['Entrou na fila', 'Enviada em', 'Canal', 'Mensagem', 'Evento', 'Pessoa', 'Destino', 'Situação', 'Motivo', 'Tentativas', 'Pedida por', 'Conteúdo'];
    const corpo = (await lista(filtros(req.query), 50_000)).map((m) =>
      [hora(m.criado_em), hora(m.enviado_em), CANAIS[m.canal], TIPOS[m.tipo], m.evento, m.nome, m.destino, SITUACOES[m.status], m.motivo,
        m.tentativas, m.pedido_por || 'Automático', m.conteudo].map(celulaCsv).join(';'));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="registro-de-mensagens-${agoraLocal().slice(0, 10)}.csv"` });
    res.send(`﻿${[cab.map(celulaCsv).join(';'), ...corpo].join('\r\n')}`);
  });
}
