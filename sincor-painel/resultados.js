// Início e resultados: o que vem pela frente, o que pede atenção e quanto o sindicato movimentou no ano.
// Presença é o que conta: inscrição ativa com entrada confirmada.
import { q } from './db.js';
import { FUSO, diaEm, agoraLocal, lembreteDe, jaComecou, horasDaProgramacao } from './datas.js';
import { resumoDasNotas } from './evento-extras.js';
import { celulaCsv, mascararCpf, texto } from './validar.js';
import { lerAgradecimento, emailLigado } from './email.js';
import * as whats from './whatsapp.js';
import { PRESIDENTE } from './diretoria.js';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const POR_PAGINA = 30;
// Horas de palestra do evento: o que foi informado, a carga do certificado ou a soma da programação.
const horasDe = (e) => Number(e.carga_horaria) || Number(lerAgradecimento(e.agradecimento).horas) || horasDaProgramacao(e.programacao);
const PROGRAMACAO = `(select json_agg(json_build_object('inicio', w.inicio, 'fim', w.fim)) from palestras w where w.evento_id = e.id)`;
const dinheiro = (centavos) => Math.round(centavos) / 100;
const redondo = (n) => Math.round(n * 10) / 10;
const anoPedido = (v) => (/^\d{4}$/.test(String(v)) ? String(v) : diaEm(new Date()).slice(0, 4));
// A empresa é identificada pelo CNPJ ou, sem ele, pelo nome escrito na inscrição.
// Seguradoras e parceiros ficam de fora da conta de corretoras.
const EMPRESA = `coalesce(nullif(p.cnpj, ''), nullif(lower(trim(p.empresa)), ''))`;

async function eventosDe(ano, assoc) {
  const linhas = await q(
    `select e.id, e.nome, e.quando, e.local, e.tipo, e.carga_horaria, e.agradecimento, e.lembrete_em, x.nome as parceiro,
       ${PROGRAMACAO} as programacao,
       (select coalesce(sum(l.valor), 0) from lancamentos l where l.evento_id = e.id and l.tipo = 'custo') as custos,
       (select coalesce(sum(l.valor), 0) from lancamentos l where l.evento_id = e.id and l.tipo = 'patrocinio') as patrocinios,
       count(p.id)::int as inscritos,
       count(p.id) filter (where p.checkin_em is not null)::int as presentes,
       count(p.id) filter (where p.checkin_em is not null and ${assoc})::int as associados,
       count(p.id) filter (where p.checkin_em is not null and p.perfil = 'parceiro')::int as de_parceiros
     from eventos e
     left join parceiros x on x.id = e.parceiro_id
     left join participacoes p on p.evento_id = e.id and p.status = 'ativo'
     where $1 = '' or left(coalesce(e.quando, ''), 4) = $1
     group by e.id, x.nome order by e.quando desc nulls last, e.id desc`,
    [ano],
  );
  return linhas.map(({ agradecimento, carga_horaria, programacao, ...e }) => ({
    ...e, custos: Number(e.custos), patrocinios: Number(e.patrocinios),
    horas: horasDe({ carga_horaria, agradecimento, programacao }), realizado: jaComecou(e.quando),
  }));
}

export async function resultadosDo(ano, assoc) {
  const eventos = await eventosDe(ano, assoc);
  const feitos = eventos.filter((e) => e.realizado);
  const ids = feitos.map((e) => e.id);
  const soma = (campo, lista = feitos) => lista.reduce((s, e) => s + e[campo], 0);
  // Quem esteve presente nos eventos do ano (uma linha por pessoa).
  const [pessoas] = await q(
    `with presentes as (
       select p.cpf, count(*)::int as vezes, bool_or(${assoc}) as associado, bool_or(p.perfil = 'corretor') as corretor
       from participacoes p where p.evento_id = any($1::int[]) and p.status = 'ativo' and p.checkin_em is not null group by p.cpf)
     select count(*)::int as unicas,
       count(*) filter (where vezes >= 2)::int as voltaram,
       count(*) filter (where associado)::int as associados,
       count(*) filter (where corretor)::int as corretores,
       count(*) filter (where not exists (
         select 1 from participacoes a join eventos e on e.id = a.evento_id
         where a.cpf = presentes.cpf and a.status = 'ativo' and a.checkin_em is not null and left(coalesce(e.quando, ''), 4) < $2))::int as estreantes
     from presentes`,
    [ids, ano],
  );
  const empresas = (perfil) => q(
    `select max(p.empresa) as nome, count(*)::int as presencas, count(distinct p.cpf)::int as pessoas
     from participacoes p where p.evento_id = any($1::int[]) and p.status = 'ativo' and p.checkin_em is not null and p.perfil = $2 and ${EMPRESA} is not null
     group by ${EMPRESA} order by presencas desc, pessoas desc, nome`,
    [ids, perfil],
  );
  const corretoras = await empresas('corretor');
  const seguradoras = await empresas('parceiro');
  const [mensagens] = await q(
    `select (select count(*) from emails where status = 'enviado' and to_char(enviado_em at time zone '${FUSO}', 'YYYY') = $1)::int as email,
       (select count(*) from whats where status = 'enviado' and to_char(enviado_em at time zone '${FUSO}', 'YYYY') = $1)::int as whatsapp`,
    [ano],
  );
  const [palestras] = await q(
    `select count(*)::int as total, count(distinct lower(trim(palestrante)))::int as palestrantes
     from palestras where evento_id = any($1::int[]) and palestrante is not null`,
    [ids],
  );
  const notas = await q(
    `select a.recomenda, a.conteudo, a.organizacao, p.evento_id from avaliacoes a join participacoes p on p.id = a.participacao_id
     where p.evento_id = any($1::int[]) and p.status = 'ativo'`,
    [ids],
  );
  const porMotivo = await q(
    `select motivo, count(*)::int as n from visitas where to_char(entrada at time zone '${FUSO}', 'YYYY') = $1 group by motivo order by n desc, motivo`,
    [ano],
  );
  const [visitantes] = await q(
    `select count(*)::int as total, count(distinct coalesce(cpf, lower(trim(nome))))::int as pessoas
     from visitas where to_char(entrada at time zone '${FUSO}', 'YYYY') = $1`,
    [ano],
  );
  // Custos e patrocínios contam em todos os eventos do ano, já realizados ou não.
  const centavos = (campo) => eventos.reduce((s, e) => s + Math.round(e[campo] * 100), 0);
  const presencas = soma('presentes');
  const inscritos = soma('inscritos');
  const parceiros = new Map();
  for (const e of feitos.filter((x) => x.parceiro)) {
    const p = parceiros.get(e.parceiro) || { nome: e.parceiro, eventos: 0, presencas: 0 };
    p.eventos += 1;
    p.presencas += e.presentes;
    parceiros.set(e.parceiro, p);
  }
  return {
    ano,
    totais: {
      eventos_realizados: feitos.length,
      eventos_programados: eventos.length - feitos.length,
      inscricoes: soma('inscritos', eventos),
      presencas,
      comparecimento: inscritos ? Math.round((presencas / inscritos) * 100) : null,
      pessoas: pessoas.unicas,
      estreantes: pessoas.estreantes,
      voltaram: pessoas.voltaram,
      associados: pessoas.associados,
      corretoras: corretoras.length,
      pessoas_corretores: pessoas.corretores,
      pessoas_parceiros: pessoas.unicas - pessoas.corretores,
      presencas_corretores: presencas - soma('de_parceiros'),
      presencas_parceiros: soma('de_parceiros'),
      empresas_parceiras: seguradoras.length,
      horas: redondo(soma('horas')),
      horas_pessoa: redondo(feitos.reduce((s, e) => s + e.horas * e.presentes, 0)),
      sem_horas: feitos.filter((e) => !e.horas).length,
      mensagens: mensagens.email + mensagens.whatsapp,
      palestras: palestras.total,
      palestrantes: palestras.palestrantes,
    },
    satisfacao: resumoDasNotas(notas),
    visitas: { ...visitantes, por_motivo: porMotivo },
    financeiro: {
      custos: dinheiro(centavos('custos')),
      patrocinios: dinheiro(centavos('patrocinios')),
      saldo: dinheiro(centavos('patrocinios') - centavos('custos')),
    },
    por_mes: MESES.map((mes, i) => {
      const doMes = feitos.filter((e) => Number(String(e.quando).slice(5, 7)) === i + 1);
      return { mes, eventos: doMes.length, presencas: soma('presentes', doMes) };
    }),
    eventos: eventos.map((e) => {
      const n = notas.filter((x) => x.evento_id === e.id);
      return { ...e, nps: resumoDasNotas(n).nps, respostas: n.length };
    }),
    corretoras: corretoras.slice(0, 10),
    seguradoras: seguradoras.slice(0, 10),
    parceiros: [...parceiros.values()].sort((a, b) => b.presencas - a.presencas || a.nome.localeCompare(b.nome)),
  };
}

// Banco de pessoas: quem se inscreveu e quem esteve presente, com o histórico de cada uma.
async function pessoasDe({ ano, busca }, assoc, limite, pular = 0) {
  const termo = texto(busca, 80).replace(/[\\%_]/g, '\\$&');
  const digitos = String(busca ?? '').replace(/\D/g, '');
  const linhas = await q(
    `with base as (
       select p.cpf, p.nome, p.empresa, p.perfil, p.telefone, p.email, p.checkin_em, p.criado_em, p.id, e.nome as evento, e.quando,
         e.carga_horaria, e.agradecimento, ${PROGRAMACAO} as programacao, ${assoc} as associado
       from participacoes p join eventos e on e.id = p.evento_id
       where p.status = 'ativo' and ($1 = '' or left(coalesce(e.quando, ''), 4) = $1))
     select cpf,
       (array_agg(nome order by id desc))[1] as nome,
       (array_agg(empresa order by id desc))[1] as empresa,
       (array_agg(perfil order by id desc))[1] as perfil,
       (array_agg(telefone order by id desc))[1] as telefone,
       (array_agg(email order by id desc))[1] as email,
       bool_or(associado) as associado,
       count(*)::int as inscricoes,
       count(checkin_em)::int as presencas,
       max(checkin_em) as ultima_presenca,
       json_agg(json_build_object('evento', evento, 'quando', quando, 'entrada', checkin_em, 'carga', carga_horaria, 'agradecimento', agradecimento, 'programacao', programacao)
         order by quando desc nulls last) as eventos,
       count(*) over ()::int as total
     from base group by cpf
     having $2 = '' or bool_or(nome ilike '%' || $2 || '%' or empresa ilike '%' || $2 || '%' or email ilike '%' || $2 || '%')
       or ($3 <> '' and cpf like '%' || $3 || '%')
     order by presencas desc, inscricoes desc, nome limit ${limite} offset ${pular}`,
    [ano, termo, digitos.length >= 3 ? digitos : ''],
  );
  return linhas.map(({ eventos, total, ...p }) => ({
    ...p,
    total,
    horas: redondo(eventos.filter((e) => e.entrada).reduce((s, e) => s + horasDe({ carga_horaria: e.carga, agradecimento: e.agradecimento, programacao: e.programacao }), 0)),
    eventos: eventos.map(({ evento, quando, entrada }) => ({ evento, quando, entrada })),
  }));
}

// O que a equipe precisa resolver, do mais urgente para o menos.
async function pendencias(eventos) {
  const lista = [];
  const w = await whats.resumo();
  if (!emailLigado()) lista.push({ texto: 'E-mail não configurado: as mensagens ficam na fila.', link: '#/comunicacao', acao: 'Ver a régua' });
  if (!w.configurado) lista.push({ texto: 'WhatsApp não configurado.', link: '#/whatsapp', acao: 'Abrir WhatsApp' });
  else if (w.estado !== 'open') lista.push({ texto: 'WhatsApp desconectado.', link: '#/whatsapp', acao: 'Conectar' });
  else if (!w.ativo) lista.push({ texto: 'Envio automático do WhatsApp pausado.', link: '#/whatsapp', acao: 'Abrir WhatsApp' });
  const [erros] = await q(`select ((select count(*) from emails where status = 'erro') + (select count(*) from whats where status = 'erro'))::int as n`);
  if (erros.n) lista.push({ texto: `${erros.n} mensagem(ns) com erro de envio.`, link: '#/comunicacao/registro', acao: 'Ver registro' });
  const [votos] = await q(
    `select (select count(*) from vot_eleitores e join votacoes v on v.id = e.votacao_id where e.situacao = 'pendente' and v.status <> 'lacrada')::int as pendentes,
       (select count(*) from vot_contestacoes where not resolvida)::int as contestados`,
  );
  if (votos.contestados) lista.push({ texto: `${votos.contestados} voto(s) contestado(s).`, link: '#/votacoes', acao: 'Conferir' });
  if (votos.pendentes) lista.push({ texto: `${votos.pendentes} voto(s) esperando conferência.`, link: '#/votacoes', acao: 'Conferir' });
  // Eventos dos últimos 60 dias com presença e sem agradecimento enviado.
  const limite = diaEm(new Date(Date.now() - 60 * 864e5));
  const comAgradecimento = new Set((await q(
    `select distinct p.evento_id as id from emails m join participacoes p on p.id = m.participacao_id where m.tipo = 'agradecimento'`,
  )).map((r) => r.id));
  for (const e of eventos.filter((x) => x.realizado && x.presentes && String(x.quando).slice(0, 10) >= limite && !comAgradecimento.has(x.id))) {
    lista.push({ texto: `${e.nome}: falta enviar o agradecimento.`, link: `#/evento/${e.id}`, acao: 'Abrir evento' });
  }
  for (const e of eventos.filter((x) => x.realizado && !x.horas)) {
    lista.push({ texto: `${e.nome}: sem horas de palestra informadas.`, link: `#/evento/${e.id}`, acao: 'Informar' });
  }
  for (const e of eventos.filter((x) => !x.quando)) lista.push({ texto: `${e.nome}: sem data.`, link: `#/evento/${e.id}`, acao: 'Informar' });
  return lista.slice(0, 12);
}

// admin: gestor ou organizador (números); gestor: a lista de pessoas, que tem dados pessoais.
export function rotasResultados(app, { admin, gestor = admin, associado }) {
  app.get('/api/inicio', admin, async (req, res) => {
    const todos = await eventosDe('', associado);
    const proximos = todos.filter((e) => e.quando && !e.realizado)
      .sort((a, b) => a.quando.localeCompare(b.quando)).slice(0, 4)
      .map((e) => ({ ...e, lembrete: lembreteDe(e) }));
    const ano = await resultadosDo(agoraLocal().slice(0, 4), associado);
    res.json({ proximos, pendencias: await pendencias(todos), ano: ano.ano, totais: ano.totais });
  });

  app.get('/api/resultados', admin, async (req, res) => {
    const anos = (await q(`select distinct left(quando, 4) as ano from eventos where quando ~ '^[0-9]{4}-' order by 1 desc`)).map((r) => r.ano);
    const ano = anoPedido(req.query.ano);
    res.json({ anos: anos.includes(ano) ? anos : [ano, ...anos].sort().reverse(), presidente: PRESIDENTE, ...(await resultadosDo(ano, associado)) });
  });

  const consulta = (req) => ({ ano: /^\d{4}$/.test(req.query.ano) ? req.query.ano : '', busca: req.query.busca });
  app.get('/api/pessoas', gestor, async (req, res) => {
    const pagina = Math.max(0, Math.trunc(Number(req.query.pagina)) || 0);
    const itens = await pessoasDe(consulta(req), associado, POR_PAGINA, pagina * POR_PAGINA);
    const total = itens[0]?.total ?? 0;
    res.json({
      total, pagina, mais: (pagina + 1) * POR_PAGINA < total,
      itens: itens.map(({ total: _t, cpf, ...p }) => ({ ...p, cpf: mascararCpf(cpf) })),
    });
  });
  app.get('/api/pessoas.csv', gestor, async (req, res) => {
    const linhas = await pessoasDe(consulta(req), associado, 50_000);
    const cab = ['Nome', 'CPF', 'Perfil', 'Corretora ou empresa', 'Celular', 'E-mail', 'Associado', 'Inscrições', 'Presenças', 'Horas de palestra', 'Última presença', 'Eventos em que esteve'];
    const corpo = linhas.map((p) =>
      [p.nome, p.cpf, p.perfil === 'parceiro' ? 'Seguradora ou parceiro' : 'Corretor', p.empresa, p.telefone, p.email, p.associado ? 'Sim' : 'Não', p.inscricoes, p.presencas, String(p.horas).replace('.', ','),
        p.ultima_presenca ? new Date(p.ultima_presenca).toLocaleString('pt-BR', { timeZone: FUSO }) : '',
        p.eventos.filter((e) => e.entrada).map((e) => e.evento).join(' | ')].map(celulaCsv).join(';'));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="pessoas-${diaEm(new Date())}.csv"` });
    res.send(`﻿${[cab.map(celulaCsv).join(';'), ...corpo].join('\r\n')}`);
  });
}
