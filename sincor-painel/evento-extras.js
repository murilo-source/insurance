// Programação e palestrantes, avaliação de quem esteve presente e custos e patrocínio do evento.
import { q, tx } from './db.js';
import { Erro, texto } from './validar.js';
import { jaComecou, horasDaProgramacao } from './datas.js';

const MAX_ITENS = 40;
const hora = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v ?? '')) ? String(v) : null);

export const programacaoDe = (eventoId) =>
  q('select inicio, fim, titulo, palestrante, apresentacao from palestras where evento_id = $1 order by ordem', [eventoId]);

// ---------- Avaliação ----------
// Responde quem teve a presença confirmada, depois do horário de início.
const podeAvaliar = (p) => p.status === 'ativo' && Boolean(p.checkin_em) && jaComecou(p.ev_quando);
export async function avaliacaoDoConvite(p) {
  if (!podeAvaliar(p)) return null;
  const [r] = await q('select recomenda, conteudo, organizacao, comentario from avaliacoes where participacao_id = $1', [p.id]);
  return { resposta: r || null };
}

const media = (lista) => (lista.length ? Math.round((lista.reduce((s, v) => s + v, 0) / lista.length) * 10) / 10 : null);
// NPS: percentual de notas 9 e 10 menos o percentual de notas de 0 a 6.
export function resumoDasNotas(linhas) {
  const notas = linhas.map((l) => l.recomenda);
  const promotores = notas.filter((n) => n >= 9).length;
  const detratores = notas.filter((n) => n <= 6).length;
  return {
    respostas: notas.length,
    nps: notas.length ? Math.round(((promotores - detratores) / notas.length) * 100) : null,
    recomenda: media(notas),
    conteudo: media(linhas.map((l) => l.conteudo).filter(Boolean)),
    organizacao: media(linhas.map((l) => l.organizacao).filter(Boolean)),
    promotores, neutros: notas.length - promotores - detratores, detratores,
  };
}

// Aceita "1.234,56", "1234.56" e "1.200".
export function lerValor(v) {
  let s = String(v ?? '').replace(/[R$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  if (!/^\d+(\.\d+)?$/.test(s) || !(n > 0 && n < 1e9)) throw new Erro(422, 'Informe o valor em reais, como 1.250,00.');
  return Math.round(n * 100) / 100;
}

// admin: gestor ou organizador; financas: gestor ou financeiro do evento.
export function rotasDoEvento(app, { admin, financas = admin, equipe, eventoPorId, conviteDe, limite }) {
  app.get('/api/eventos/:id/programacao', equipe, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const itens = await programacaoDe(ev.id);
    res.json({ itens, horas: horasDaProgramacao(itens) });
  });
  // Grava a programação inteira de uma vez.
  app.put('/api/eventos/:id/programacao', admin, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const recebidos = Array.isArray(req.body?.itens) ? req.body.itens : null;
    if (!recebidos) throw new Erro(422, 'Envie a programação.');
    const itens = recebidos
      .map((i) => ({
        inicio: hora(i?.inicio), fim: hora(i?.fim), titulo: texto(i?.titulo, 140),
        palestrante: texto(i?.palestrante, 100) || null, apresentacao: texto(i?.apresentacao, 140) || null,
      }))
      .filter((i) => i.titulo || i.palestrante || i.inicio);
    if (itens.length > MAX_ITENS) throw new Erro(422, `A programação aceita até ${MAX_ITENS} itens.`);
    for (const i of itens) {
      if (i.titulo.length < 2) throw new Erro(422, 'Dê um título a cada item da programação.');
      if (i.inicio && i.fim && i.fim <= i.inicio) throw new Erro(422, `"${i.titulo}": o fim precisa ser depois do início.`);
    }
    await tx(async (t) => {
      await t.q('delete from palestras where evento_id = $1', [ev.id]);
      for (const [ordem, i] of itens.entries()) {
        await t.q('insert into palestras (evento_id, ordem, inicio, fim, titulo, palestrante, apresentacao) values ($1,$2,$3,$4,$5,$6,$7)',
          [ev.id, ordem, i.inicio, i.fim, i.titulo, i.palestrante, i.apresentacao]);
      }
    });
    res.json({ itens, horas: horasDaProgramacao(itens) });
  });

  app.post('/api/publico/convite/:token/avaliacao', limite(120), async (req, res) => {
    const p = await conviteDe(req.params.token);
    if (!podeAvaliar(p)) throw new Erro(403, 'A avaliação abre para quem teve a presença confirmada no evento.');
    const nota = (v, de, ate) => (v === '' || v === null || v === undefined || !Number.isInteger(Number(v)) || v < de || v > ate ? null : Number(v));
    const recomenda = nota(req.body?.recomenda, 0, 10);
    if (recomenda === null) throw new Erro(422, 'Escolha uma nota de 0 a 10.');
    await q(
      `insert into avaliacoes (participacao_id, recomenda, conteudo, organizacao, comentario) values ($1,$2,$3,$4,$5)
       on conflict (participacao_id) do update set recomenda = excluded.recomenda, conteudo = excluded.conteudo,
         organizacao = excluded.organizacao, comentario = excluded.comentario`,
      [p.id, recomenda, nota(req.body?.conteudo, 1, 5), nota(req.body?.organizacao, 1, 5), String(req.body?.comentario ?? '').trim().slice(0, 600) || null],
    );
    res.json({ ok: true });
  });
  app.get('/api/eventos/:id/avaliacoes', admin, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const linhas = await q(
      `select a.recomenda, a.conteudo, a.organizacao, a.comentario from avaliacoes a
       join participacoes p on p.id = a.participacao_id where p.evento_id = $1 and p.status = 'ativo' order by md5(a.id::text)`,
      [ev.id],
    );
    // Os comentários saem sem nome e fora da ordem de chegada.
    res.json({
      resumo: resumoDasNotas(linhas), presentes: ev.presentes,
      comentarios: linhas.filter((l) => l.comentario).map((l) => ({ comentario: l.comentario, recomenda: l.recomenda })),
    });
  });

  const financeiroDe = async (ev) => {
    const itens = await q('select id, tipo, descricao, valor, registrado_por, criado_em from lancamentos where evento_id = $1 order by tipo, id', [ev.id]);
    const soma = (tipo) => itens.filter((i) => i.tipo === tipo).reduce((s, i) => s + Math.round(Number(i.valor) * 100), 0) / 100;
    const custos = soma('custo');
    const patrocinios = soma('patrocinio');
    return {
      itens: itens.map((i) => ({ ...i, valor: Number(i.valor) })), custos, patrocinios,
      saldo: Math.round((patrocinios - custos) * 100) / 100, presentes: ev.presentes,
      custo_por_presente: ev.presentes && custos ? Math.round((custos / ev.presentes) * 100) / 100 : null,
    };
  };
  app.get('/api/eventos/:id/financeiro', financas, async (req, res) => res.json(await financeiroDe(await eventoPorId(req.params.id))));
  app.post('/api/eventos/:id/financeiro', financas, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const tipo = req.body?.tipo;
    if (!['custo', 'patrocinio'].includes(tipo)) throw new Erro(422, 'Escolha custo ou patrocínio.');
    const descricao = texto(req.body?.descricao, 140);
    if (descricao.length < 2) throw new Erro(422, 'Descreva o lançamento.');
    await q('insert into lancamentos (evento_id, tipo, descricao, valor, registrado_por) values ($1,$2,$3,$4,$5)',
      [ev.id, tipo, descricao, lerValor(req.body?.valor), req.usuario.nome]);
    res.json(await financeiroDe(ev));
  });
  app.delete('/api/financeiro/:id', financas, async (req, res) => {
    const [l] = await q('delete from lancamentos where id = $1 returning evento_id', [Number(req.params.id) || 0]);
    if (!l) throw new Erro(404, 'Lançamento não encontrado.');
    res.json(await financeiroDe(await eventoPorId(l.evento_id)));
  });
}
