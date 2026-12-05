// Suporte do portal: quem usa abre um chamado com a foto da tela; o administrador de Membros e acessos atende.
// Prazo em horas úteis (seg. a sex., 8h às 18h, horário de Brasília). Nada sai por e-mail: o aviso vai no celular.
import express from 'express';
import { q, tx } from './db.js';
import { Erro, texto } from './validar.js';
import { avisarUsuario } from './avisos.js';

export const TIPOS = {
  erro: 'Erro ou algo quebrado', duvida: 'Dúvida de como fazer', melhoria: 'Sugestão de melhoria', acesso: 'Acesso ou permissão', outro: 'Outro assunto',
};
export const PRIORIDADES = {
  urgente: ['Não consigo trabalhar', 2], alta: ['Atrapalha muito o meu trabalho', 4], normal: ['Consigo trabalhar, mas precisa de ajuste', 8], baixa: ['Sem pressa', 24],
};
export const STATUS = { aberto: 'Aberto', em_andamento: 'Em andamento', aguardando: 'Aguardando retorno', resolvido: 'Resolvido' };

// ---------- Horas úteis ----------
const FUSO_MS = -3 * 3600e3; // Brasília, sem horário de verão desde 2019
const ABRE = 8;
const FECHA = 18;
const HORA = 3600e3;
// Meia-noite local do dia de t, em ms UTC, e o dia da semana local.
function diaDe(t) {
  const d = new Date(t + FUSO_MS);
  return { base: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - FUSO_MS, semana: d.getUTCDay() };
}
export function somarHorasUteis(inicio, horas) {
  let t = +new Date(inicio);
  let resta = horas * HORA;
  for (let i = 0; i < 1000 && resta > 0; i++) {
    const { base, semana } = diaDe(t);
    const abre = base + ABRE * HORA;
    const fecha = base + FECHA * HORA;
    if (semana === 0 || semana === 6 || t >= fecha) { t = base + 24 * HORA + ABRE * HORA; continue; }
    if (t < abre) t = abre;
    const parte = Math.min(resta, fecha - t);
    t += parte;
    resta -= parte;
  }
  return new Date(t);
}
export function horasUteisEntre(a, b) {
  let t = +new Date(a);
  const fim = +new Date(b);
  let total = 0;
  for (let i = 0; i < 1000 && t < fim; i++) {
    const { base, semana } = diaDe(t);
    if (semana !== 0 && semana !== 6) {
      const de = Math.max(t, base + ABRE * HORA);
      const ate = Math.min(fim, base + FECHA * HORA);
      if (ate > de) total += ate - de;
    }
    t = base + 24 * HORA;
  }
  return total / HORA;
}

// ---------- Contexto que o navegador manda (tela, versão, erros) ----------
// O navegador já limpa; aqui limpa de novo e corta o tamanho, para nada sensível nem enorme ficar guardado.
export function limparTexto(s, max = 300) {
  return String(s ?? '')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g, '[token]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[cnpj]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
    .replace(/[A-Za-z0-9_-]{40,}/g, '[código]')
    .slice(0, max);
}
function limparContexto(v, nivel = 0) {
  if (v == null || typeof v === 'boolean' || typeof v === 'number') return v ?? null;
  if (typeof v === 'string') return limparTexto(v, 500);
  if (nivel > 3) return null;
  if (Array.isArray(v)) return v.slice(0, 25).map((x) => limparContexto(x, nivel + 1));
  if (typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).slice(0, 30)
      .filter(([k]) => !/senha|token|cookie|cpf/i.test(k))
      .map(([k, x]) => [k.slice(0, 40), limparContexto(x, nivel + 1)]));
  }
  return null;
}

// ---------- Anexos ----------
const ANEXOS = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  mp4: 'video/mp4', mov: 'video/quicktime',
};
const NA_TELA = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
export const ANEXO_MAXIMO = 10 * 1024 * 1024;
const ANEXOS_POR_CHAMADO = 12;

const idDe = (v) => Math.trunc(Number(v)) || 0;
const numeroTxt = (n) => `SUP-${String(n).padStart(4, '0')}`;
export const atende = (u) => u?.acessos?.membros === 'administrador';

// Campos calculados para a tela: prazo, horas gastas, atraso.
export function situacao(c, agora = new Date()) {
  const fim = c.resolvido_em ? new Date(c.resolvido_em) : agora;
  const gastas = horasUteisEntre(c.aberto_em, fim);
  const sla = PRIORIDADES[c.prioridade]?.[1] ?? 8;
  return {
    numero_txt: numeroTxt(c.numero), sla_horas: sla, horas_gastas: Math.round(gastas * 10) / 10,
    restante: Math.round((sla - gastas) * 10) / 10, atrasado: !c.resolvido_em && gastas > sla,
  };
}
const comSituacao = (c) => ({ ...c, ...situacao(c) });

const LISTA = `select c.id, c.numero, c.usuario_id, c.aberto_por_nome, c.titulo, c.tipo, c.prioridade, c.status, c.aberto_em, c.prazo_em,
  c.primeira_resposta_em, c.resolvido_em, c.atualizado_em, c.responsavel_id, r.nome as responsavel_nome,
  (select count(*)::int from suporte_eventos e where e.chamado_id = c.id and e.tipo = 'comentario') as mensagens
  from suporte_chamados c left join usuarios r on r.id = c.responsavel_id`;

async function chamadoDe(id, u) {
  const [c] = await q(`select c.*, r.nome as responsavel_nome from suporte_chamados c left join usuarios r on r.id = c.responsavel_id where c.id = $1`, [idDe(id)]);
  if (!c || (!atende(u) && c.usuario_id !== u.id)) throw new Erro(404, 'Chamado não encontrado.');
  return c;
}
async function administradores() {
  return q(`select u.id from usuarios u join acessos a on a.usuario_id = u.id and a.modulo = 'membros' and a.perfil = 'administrador' where u.ativo`);
}
// O aviso nunca derruba o chamado.
async function avisar(ids, aviso) {
  for (const id of new Set(ids)) await avisarUsuario(id, aviso).catch((e) => console.error('aviso do suporte:', e.message));
}

export function rotasSuporte(app, { qualquer, limite }) {
  app.get('/api/suporte/chamados', qualquer, async (req, res) => {
    const todos = atende(req.usuario) && req.query.meus !== '1';
    const linhas = todos ? await q(`${LISTA} order by c.id desc limit 500`) : await q(`${LISTA} where c.usuario_id = $1 order by c.id desc limit 200`, [req.usuario.id]);
    res.json({ atende: atende(req.usuario), chamados: linhas.map(comSituacao) });
  });

  app.post('/api/suporte/chamados', qualquer, limite(20), async (req, res) => {
    const b = req.body || {};
    const titulo = texto(b.titulo, 140);
    if (titulo.length < 3) throw new Erro(422, 'Escreva em poucas palavras qual é o problema.');
    const tipo = TIPOS[b.tipo] ? b.tipo : 'erro';
    const prioridade = PRIORIDADES[b.prioridade] ? b.prioridade : 'normal';
    const contexto = limparContexto(b.contexto && typeof b.contexto === 'object' ? b.contexto : {});
    if (JSON.stringify(contexto).length > 40_000) throw new Erro(422, 'Informações do sistema grandes demais.');
    const agora = new Date();
    const c = await tx(async (db) => {
      await db.q('select pg_advisory_xact_lock(1, 7)');
      const [{ n }] = await db.q('select coalesce(max(numero), 0) + 1 as n from suporte_chamados');
      const [novo] = await db.q(
        `insert into suporte_chamados (numero, usuario_id, aberto_por_nome, titulo, descricao, tipo, prioridade, contexto, aberto_em, prazo_em)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
        [n, req.usuario.id, req.usuario.nome, titulo, texto(b.descricao, 4000) || null, tipo, prioridade, JSON.stringify(contexto), agora,
          somarHorasUteis(agora, PRIORIDADES[prioridade][1])],
      );
      await db.q(`insert into suporte_eventos (chamado_id, autor_id, autor_nome, tipo) values ($1,$2,$3,'abertura')`, [novo.id, req.usuario.id, req.usuario.nome]);
      return novo;
    });
    const s = situacao(c);
    await avisar((await administradores()).map((a) => a.id).filter((id) => id !== req.usuario.id), {
      titulo: `Suporte ${s.numero_txt}`, mensagem: `${req.usuario.nome.split(' ')[0]}: ${titulo}`, url: `/admin#/chamado/${c.id}`,
    });
    res.json({ id: c.id, numero: c.numero, numero_txt: s.numero_txt, sla_horas: s.sla_horas, prazo_em: c.prazo_em });
  });

  app.get('/api/suporte/chamados/:id', qualquer, async (req, res) => {
    const c = await chamadoDe(req.params.id, req.usuario);
    const eventos = await q('select id, autor_id, autor_nome, tipo, de, para, texto, criado_em from suporte_eventos where chamado_id = $1 order by id', [c.id]);
    const anexos = await q('select id, evento_id, origem, nome, tipo, tamanho, criado_em from suporte_anexos where chamado_id = $1 order by id', [c.id]);
    const pessoas = atende(req.usuario)
      ? await q(`select u.id, u.nome from usuarios u join acessos a on a.usuario_id = u.id and a.modulo = 'membros' where u.ativo order by u.nome`) : [];
    res.json({ atende: atende(req.usuario), chamado: comSituacao(c), eventos, anexos, pessoas, status: STATUS, prioridades: PRIORIDADES, tipos: TIPOS });
  });

  // Foto da tela e arquivos: um por vez, em bytes. A foto só na abertura, por quem abriu.
  app.post('/api/suporte/chamados/:id/anexos', qualquer, limite(60), express.raw({ type: 'application/octet-stream', limit: ANEXO_MAXIMO }), async (req, res) => {
    const c = await chamadoDe(req.params.id, req.usuario);
    const nome = texto(req.query.nome, 150).replace(/[\\/"\r\n]/g, '-');
    const tipo = ANEXOS[nome.toLowerCase().split('.').pop()];
    if (!nome.includes('.') || !tipo) throw new Erro(422, 'Anexe imagem, PDF, Word, Excel, texto ou vídeo curto.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro(422, 'Arquivo vazio.');
    const origem = req.query.origem === 'captura' ? 'captura' : 'anexo';
    const [{ n, fotos }] = await q(`select count(*)::int as n, count(*) filter (where origem = 'captura')::int as fotos from suporte_anexos where chamado_id = $1`, [c.id]);
    if (n >= ANEXOS_POR_CHAMADO) throw new Erro(422, `Cada chamado guarda até ${ANEXOS_POR_CHAMADO} arquivos.`);
    if (origem === 'captura' && (fotos || c.usuario_id !== req.usuario.id || !NA_TELA.has(tipo))) throw new Erro(409, 'A foto da tela vai só na abertura do chamado.');
    let eventoId = null;
    if (req.query.evento) {
      const [e] = await q('select id from suporte_eventos where id = $1 and chamado_id = $2 and autor_id = $3', [idDe(req.query.evento), c.id, req.usuario.id]);
      if (!e) throw new Erro(404, 'Mensagem não encontrada.');
      eventoId = e.id;
    }
    await q('insert into suporte_anexos (chamado_id, evento_id, origem, nome, tipo, tamanho, conteudo) values ($1,$2,$3,$4,$5,$6,$7)',
      [c.id, eventoId, origem, nome, tipo, req.body.length, req.body]);
    res.json({ ok: true });
  });

  app.get('/api/suporte/anexos/:id', qualquer, async (req, res) => {
    const [a] = await q('select id, chamado_id, nome, tipo, conteudo from suporte_anexos where id = $1', [idDe(req.params.id)]);
    if (!a) throw new Erro(404, 'Arquivo não encontrado.');
    await chamadoDe(a.chamado_id, req.usuario);
    const naTela = NA_TELA.has(a.tipo) || (a.tipo === 'application/pdf' && req.query.ver === '1');
    res.set({
      'Content-Type': a.tipo,
      'Content-Disposition': `${naTela ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
      'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, max-age=300',
    });
    res.send(Buffer.from(a.conteudo));
  });

  // Mensagem de quem abriu ou de quem atende. Quem abriu escrevendo num chamado resolvido o reabre.
  app.post('/api/suporte/chamados/:id/mensagens', qualquer, limite(40), async (req, res) => {
    const c = await chamadoDe(req.params.id, req.usuario);
    const t = texto(req.body?.texto, 4000);
    const comArquivo = Boolean(req.body?.com_arquivo);
    if (!t && !comArquivo) throw new Erro(422, 'Escreva a mensagem.');
    const eu = req.usuario;
    const doAtendimento = atende(eu) && c.usuario_id !== eu.id;
    const evento = await tx(async (db) => {
      const [e] = await db.q(`insert into suporte_eventos (chamado_id, autor_id, autor_nome, tipo, texto) values ($1,$2,$3,'comentario',$4) returning id`,
        [c.id, eu.id, eu.nome, t || null]);
      if (!doAtendimento && c.status === 'resolvido') {
        await db.q(`update suporte_chamados set status = 'aberto', resolvido_em = null where id = $1`, [c.id]);
        await db.q(`insert into suporte_eventos (chamado_id, autor_id, autor_nome, tipo, de, para) values ($1,$2,$3,'status','resolvido','aberto')`, [c.id, eu.id, eu.nome]);
      } else if (!doAtendimento && c.status === 'aguardando') {
        await db.q(`update suporte_chamados set status = 'em_andamento' where id = $1`, [c.id]);
        await db.q(`insert into suporte_eventos (chamado_id, autor_id, autor_nome, tipo, de, para) values ($1,$2,$3,'status','aguardando','em_andamento')`, [c.id, eu.id, eu.nome]);
      }
      await db.q(`update suporte_chamados set atualizado_em = now()${doAtendimento ? ', primeira_resposta_em = coalesce(primeira_resposta_em, now())' : ''} where id = $1`, [c.id]);
      return e;
    });
    const s = situacao(c);
    const para = doAtendimento ? [c.usuario_id].filter(Boolean) : (await administradores()).map((a) => a.id).filter((id) => id !== eu.id);
    await avisar(para, { titulo: `Suporte ${s.numero_txt}`, mensagem: `${eu.nome.split(' ')[0]} escreveu: ${t || 'enviou um arquivo'}`, url: `/admin#/chamado/${c.id}` });
    res.json({ ok: true, evento_id: evento.id });
  });

  // Atendimento: status, prioridade e responsável. Resolver pede a resposta para quem abriu.
  app.patch('/api/suporte/chamados/:id', qualquer, async (req, res) => {
    if (!atende(req.usuario)) throw new Erro(403, 'Só quem atende o suporte muda o chamado.');
    const c = await chamadoDe(req.params.id, req.usuario);
    const b = req.body || {};
    const eu = req.usuario;
    const mudou = [];
    await tx(async (db) => {
      const evento = (tipo, de, para, t = null) => db.q(
        'insert into suporte_eventos (chamado_id, autor_id, autor_nome, tipo, de, para, texto) values ($1,$2,$3,$4,$5,$6,$7)', [c.id, eu.id, eu.nome, tipo, de, para, t],
      );
      if (b.status !== undefined && b.status !== c.status) {
        if (!STATUS[b.status]) throw new Erro(422, 'Status inválido.');
        const resposta = texto(b.texto, 2000);
        if (b.status === 'resolvido' && resposta.length < 3) throw new Erro(422, 'Escreva a resposta para quem abriu o chamado.');
        await db.q(`update suporte_chamados set status = $2, resolvido_em = ${b.status === 'resolvido' ? 'now()' : 'null'},
          primeira_resposta_em = coalesce(primeira_resposta_em, now()) where id = $1`, [c.id, b.status]);
        await evento('status', c.status, b.status, b.status === 'resolvido' ? resposta : null);
        mudou.push(`agora está ${STATUS[b.status].toLowerCase()}${b.status === 'resolvido' ? `: ${resposta}` : ''}`);
      }
      if (b.prioridade !== undefined && b.prioridade !== c.prioridade) {
        if (!PRIORIDADES[b.prioridade]) throw new Erro(422, 'Prioridade inválida.');
        await db.q('update suporte_chamados set prioridade = $2, prazo_em = $3 where id = $1', [c.id, b.prioridade, somarHorasUteis(c.aberto_em, PRIORIDADES[b.prioridade][1])]);
        await evento('prioridade', c.prioridade, b.prioridade);
      }
      if (b.responsavel_id !== undefined && (idDe(b.responsavel_id) || null) !== c.responsavel_id) {
        const novo = idDe(b.responsavel_id) || null;
        let nome = null;
        if (novo) {
          const [p] = await db.q(`select u.nome from usuarios u join acessos a on a.usuario_id = u.id and a.modulo = 'membros' where u.id = $1 and u.ativo`, [novo]);
          if (!p) throw new Erro(422, 'Escolha alguém de Membros e acessos.');
          nome = p.nome;
        }
        await db.q('update suporte_chamados set responsavel_id = $2 where id = $1', [c.id, novo]);
        await evento('responsavel', c.responsavel_nome, nome);
      }
      await db.q('update suporte_chamados set atualizado_em = now() where id = $1', [c.id]);
    });
    if (mudou.length && c.usuario_id && c.usuario_id !== eu.id) {
      await avisar([c.usuario_id], { titulo: `Suporte ${situacao(c).numero_txt}`, mensagem: `O seu chamado ${mudou.join('; ')}`, url: `/admin#/chamado/${c.id}` });
    }
    res.json({ ok: true });
  });

  // Números para o cartão do Início e o selo do botão.
  app.get('/api/suporte/resumo', qualquer, async (req, res) => {
    if (!atende(req.usuario)) {
      const [r] = await q(`select count(*) filter (where status = 'aguardando')::int as aguardando from suporte_chamados where usuario_id = $1`, [req.usuario.id]);
      return res.json({ atende: false, ...r });
    }
    const abertos = await q(`${LISTA} where c.status <> 'resolvido'`);
    const s = abertos.map(comSituacao);
    res.json({ atende: true, abertos: s.length, atrasados: s.filter((c) => c.atrasado).length, sem_resposta: s.filter((c) => !c.primeira_resposta_em).length });
  });
}
