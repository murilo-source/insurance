// Excluir votação ou evento (só administrador). Não tem volta: pede o nome escrito
// e deixa registrado quem excluiu, quando e o que havia dentro.
import { q, tx } from './db.js';
import { Erro, texto } from './validar.js';

const iguais = (a, b) => texto(a, 200).toLocaleLowerCase('pt-BR') === texto(b, 200).toLocaleLowerCase('pt-BR');
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

const TIPOS = {
  evento: {
    tabela: 'eventos', rotulo: 'Evento',
    conteudo: `select
      (select count(*)::int from participacoes where evento_id = $1) as inscricoes,
      (select count(*)::int from participacoes where evento_id = $1 and checkin_em is not null) as presencas,
      (select count(*)::int from emails m join participacoes p on p.id = m.participacao_id where p.evento_id = $1 and m.status = 'enviado')
        + (select count(*)::int from whats m join participacoes p on p.id = m.participacao_id where p.evento_id = $1 and m.status = 'enviado') as mensagens,
      (select count(*)::int from avaliacoes a join participacoes p on p.id = a.participacao_id where p.evento_id = $1) as avaliacoes,
      (select count(*)::int from materiais where evento_id = $1) as arquivos,
      (select count(*)::int from lancamentos where evento_id = $1) as lancamentos`,
    itens: [['inscricoes', 'inscrição', 'inscrições'], ['presencas', 'presença confirmada', 'presenças confirmadas'], ['mensagens', 'mensagem no registro', 'mensagens no registro'],
      ['avaliacoes', 'avaliação', 'avaliações'], ['arquivos', 'arquivo', 'arquivos'], ['lancamentos', 'lançamento de custo ou patrocínio', 'lançamentos de custo ou patrocínio']],
  },
  votacao: {
    tabela: 'votacoes', rotulo: 'Votação',
    conteudo: `select
      (select count(*)::int from vot_eleitores where votacao_id = $1) as votos,
      (select count(*)::int from vot_categorias where votacao_id = $1) as categorias,
      (select count(*)::int from vot_contestacoes where votacao_id = $1) as contestacoes`,
    itens: [['votos', 'voto', 'votos'], ['categorias', 'categoria', 'categorias'], ['contestacoes', 'contestação', 'contestações']],
  },
};

async function olhar(tipo, id) {
  const t = TIPOS[tipo];
  const [registro] = await q(`select * from ${t.tabela} where id = $1`, [Number(id) || 0]);
  if (!registro) throw new Erro(404, `${t.rotulo} não encontrado${tipo === 'votacao' ? 'a' : ''}.`);
  const [contagem] = await q(t.conteudo, [registro.id]);
  const conteudo = t.itens.filter(([campo]) => contagem[campo]).map(([campo, um, varios]) => plural(contagem[campo], um, varios));
  return { t, registro, conteudo };
}

export function rotasExclusao(app, { admin }) {
  for (const [tipo, caminho] of [['evento', 'eventos'], ['votacao', 'votacoes']]) {
    // O que vai embora junto, para a pessoa saber antes de confirmar.
    app.get(`/api/${caminho}/:id/exclusao`, admin, async (req, res) => {
      const { registro, conteudo } = await olhar(tipo, req.params.id);
      res.json({ nome: registro.nome, conteudo, situacao: registro.status ?? null, lacrada: Boolean(registro.lacrada) });
    });
    app.delete(`/api/${caminho}/:id`, admin, async (req, res) => {
      const { t, registro, conteudo } = await olhar(tipo, req.params.id);
      if (!iguais(req.body?.nome, registro.nome)) throw new Erro(422, 'Escreva o nome exatamente como aparece para confirmar.');
      await tx(async (db) => {
        await db.q('insert into exclusoes (tipo, nome, conteudo, excluido_por) values ($1,$2,$3,$4)',
          [t.rotulo, registro.nome, conteudo.join(', ') || 'sem registros', req.usuario.nome]);
        await db.q(`delete from ${t.tabela} where id = $1`, [registro.id]);
      });
      res.json({ ok: true });
    });
  }
  app.get('/api/exclusoes', admin, async (req, res) =>
    res.json(await q('select tipo, nome, conteudo, excluido_por, criado_em from exclusoes order by id desc limit 100')));
}
