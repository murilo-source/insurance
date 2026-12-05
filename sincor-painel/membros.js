// Membros e acessos: quem entra no portal, em quais módulos, com qual perfil e até quando.
// Um perfil por módulo (tabela acessos). O Comitê de Ética continua com as funções do Regimento
// (comite_membros), cuidadas pela presidência e pela secretaria do Comitê.
import crypto from 'node:crypto';
import { q, tx } from './db.js';
import { Erro, texto } from './validar.js';
import { diaEm } from './datas.js';
import { hashSenha } from './senhas.js';
import { FUNCOES } from './comite-regras.js';

export const MODULOS = { eventos: 'Eventos', associados: 'Associados', comunicacao: 'Comunicação', membros: 'Membros e acessos' };
// Na ordem de quem pode mais para quem pode menos.
export const PERFIS = {
  eventos: {
    gestor: ['Gestor', 'Tudo do módulo, inclusive a lista completa de inscritos e as exportações'],
    organizador: ['Organizador', 'Cria e edita eventos, programação, materiais, parceiros e sorteios; lista sem CPF'],
    financeiro: ['Financeiro', 'Custos, patrocínios e prestação de contas'],
    portaria: ['Portaria', 'Check-in e visitas à sede, com a lista mascarada'],
  },
  associados: {
    gestor: ['Gestor', 'Tudo do módulo: cadastro, situação, contribuições, benefícios, pedidos e ajustes'],
    secretaria: ['Secretaria', 'Cadastro, documentos, acesso à área, benefícios e pedidos; vê as contribuições sem lançar'],
    financeiro: ['Financeiro', 'Lança e dá baixa nas contribuições e acompanha a adimplência'],
    consulta: ['Consulta', 'Vê a lista e a situação de cada associado, sem mudar nada'],
  },
  comunicacao: {
    completo: ['Completa', 'Site, e-mails e WhatsApp'],
    publicador: ['Publicador', 'Escreve, aprova e publica no site'],
    editor: ['Editor', 'Escreve no site; publica depois da aprovação do sindicato'],
  },
  membros: {
    administrador: ['Administrador', 'Libera e retira acessos de qualquer pessoa'],
  },
};
export const VINCULOS = {
  diretoria: 'Diretoria', funcionario: 'Funcionário', comite: 'Comitê de Ética', voluntario: 'Voluntário', terceiro: 'Terceiro (agência, fornecedor)',
};
// Quem é de fora nunca cuida de acessos nem vê os dados dos associados (e o Comitê já é fechado aos membros dele).
const FECHADO_A_TERCEIROS = new Set(['membros', 'associados']);
const PRAZO_CONVITE_DIAS = 7;

export const TERMO_SIGILO = [
  'Vou usar o portal do Sincor-GO só para o trabalho combinado com o sindicato.',
  'Não copio, não guardo fora do portal e não repasso dados de corretores, participantes ou associados.',
  'Minha senha é pessoal e não a empresto a ninguém.',
  'Tudo o que faço no portal fica registrado com o meu nome.',
  'Ao fim do trabalho, ou quando o sindicato pedir, deixo de usar o acesso.',
];

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const idDe = (v) => Math.trunc(Number(v)) || 0;
export const hojeLocal = () => diaEm(new Date());
export const termoPendente = (u) => u.vinculo === 'terceiro' && !u.termo_aceito_em;

// Quem nasce pelo caminho antigo (primeiro administrador, tela Equipe) ganha os perfis equivalentes.
export async function concederPadrao(db, usuarioId, papel, por, { comunicacao = false } = {}) {
  const dar = [];
  if (papel === 'admin') dar.push(['eventos', 'gestor'], ['associados', 'gestor'], ['comunicacao', 'completo'], ['membros', 'administrador']);
  if (papel === 'portaria') dar.push(['eventos', 'portaria']);
  if (comunicacao && papel !== 'admin') dar.push(['comunicacao', 'completo']);
  for (const [modulo, perfil] of dar) {
    await db.q(`insert into acessos (usuario_id, modulo, perfil, concedido_por) values ($1,$2,$3,$4)
      on conflict (usuario_id, modulo) do update set perfil = excluded.perfil, concedido_por = excluded.concedido_por, concedido_em = now()`,
    [usuarioId, modulo, perfil, por]);
  }
}

export const anotarAcesso = (db, autor, alvo, acao) =>
  db.q('insert into acessos_registro (autor_id, autor_nome, alvo_id, alvo_nome, acao) values ($1,$2,$3,$4,$5)',
    [autor?.id ?? null, autor?.nome || 'Portal', alvo?.id ?? null, alvo?.nome ?? null, acao]);

// Link de uso único para criar a senha. Um novo link desfaz o anterior.
export async function novoConvite(db, usuarioId, por) {
  const token = crypto.randomBytes(24).toString('base64url');
  await db.q('delete from convites_acesso where usuario_id = $1 and usado_em is null', [usuarioId]);
  await db.q(`insert into convites_acesso (token_hash, usuario_id, criado_por, expira) values ($1,$2,$3, now() + interval '${PRAZO_CONVITE_DIAS} days')`,
    [sha(token), usuarioId, por]);
  return `/admin#/convite/${token}`;
}

// Conta nova que ainda não tem senha de verdade: ninguém consegue entrar com ela até usar o convite.
export const senhaInutil = () => hashSenha(crypto.randomBytes(24).toString('hex'));

const fmtDia = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10).split('-').reverse().join('/') : '');

function dataValidade(v, obrigatoria) {
  const s = String(v ?? '').trim();
  if (!s) {
    if (obrigatoria) throw new Erro(422, 'Para terceiros, informe até quando vale o acesso.');
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T12:00:00Z`))) throw new Erro(422, 'Data de validade inválida.');
  if (s < hojeLocal()) throw new Erro(422, 'A validade não pode ser no passado.');
  return s;
}

const PESSOA = `select u.id, u.nome, u.email, u.vinculo, u.organizacao, u.valido_ate::text as valido_ate, u.ativo, u.ultimo_acesso,
  u.trocar_senha, u.termo_aceito_em, u.criado_em,
  coalesce((select json_object_agg(a.modulo, a.perfil) from acessos a where a.usuario_id = u.id), '{}'::json) as acessos,
  (select m.funcao from comite_membros m where m.usuario_id = u.id and m.ativo) as comite_funcao,
  exists(select 1 from convites_acesso c where c.usuario_id = u.id and c.usado_em is null and c.expira > now()) as convite_aberto
  from usuarios u`;

const administradores = async (db = { q }, exceto = 0) =>
  (await db.q(`select count(*)::int as n from acessos a join usuarios u on u.id = a.usuario_id
    where a.modulo = 'membros' and u.ativo and (u.valido_ate is null or u.valido_ate >= $2) and u.id <> $1`, [exceto, hojeLocal()]))[0].n;

export function rotasMembros(app, { qualquer, acessosAdm, limite, abrirSessao }) {
  const pessoaDe = async (id) => {
    const [p] = await q(`${PESSOA} where u.id = $1`, [idDe(id)]);
    if (!p) throw new Erro(404, 'Pessoa não encontrada.');
    return p;
  };
  const naoEuMesmo = (req, p, oQue = 'mudar o próprio acesso') => {
    if (p.id === req.usuario.id) throw new Erro(422, `Peça a outro administrador para ${oQue}.`);
  };

  app.get('/api/membros/pessoas', acessosAdm, async (req, res) => {
    res.json({
      pessoas: await q(`${PESSOA} order by u.ativo desc, u.nome`),
      modulos: MODULOS, perfis: PERFIS, vinculos: VINCULOS, funcoes: FUNCOES, hoje: hojeLocal(),
    });
  });

  app.get('/api/membros/pessoas/:id', acessosAdm, async (req, res) => {
    const p = await pessoaDe(req.params.id);
    const [{ n: aparelhos }] = await q('select count(*)::int as n from sessoes where usuario_id = $1 and expira > now()', [p.id]);
    res.json({
      pessoa: p, aparelhos, eu: p.id === req.usuario.id,
      registro: await q('select quando, autor_nome, acao from acessos_registro where alvo_id = $1 order by quando desc, id desc limit 60', [p.id]),
      modulos: MODULOS, perfis: PERFIS, vinculos: VINCULOS, funcoes: FUNCOES, hoje: hojeLocal(),
    });
  });

  app.post('/api/membros/pessoas', acessosAdm, async (req, res) => {
    const nome = texto(req.body?.nome, 120);
    const email = texto(req.body?.email, 160).toLowerCase();
    const vinculo = VINCULOS[req.body?.vinculo] ? req.body.vinculo : 'funcionario';
    const organizacao = texto(req.body?.organizacao, 120) || null;
    if (nome.length < 3) throw new Erro(422, 'Informe o nome.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Erro(422, 'E-mail inválido.');
    const valido = dataValidade(req.body?.valido_ate, vinculo === 'terceiro');
    if (vinculo === 'terceiro' && !organizacao) throw new Erro(422, 'Informe a empresa do terceiro.');
    const [dup] = await q('select id from usuarios where email = $1', [email]);
    if (dup) throw new Erro(409, 'Já existe uma pessoa com este e-mail.');
    const r = await tx(async (db) => {
      const [{ id }] = await db.q(
        `insert into usuarios (nome, email, senha, papel, trocar_senha, vinculo, organizacao, valido_ate) values ($1,$2,$3,'equipe',true,$4,$5,$6) returning id`,
        [nome, email, senhaInutil(), vinculo, organizacao, valido]);
      await anotarAcesso(db, req.usuario, { id, nome }, `cadastrou (${VINCULOS[vinculo]}${organizacao ? `, ${organizacao}` : ''})`);
      return { id, link: await novoConvite(db, id, req.usuario.nome) };
    });
    res.json(r);
  });

  app.patch('/api/membros/pessoas/:id', acessosAdm, async (req, res) => {
    const p = await pessoaDe(req.params.id);
    naoEuMesmo(req, p, 'mudar o seu cadastro');
    const nome = req.body?.nome !== undefined ? texto(req.body.nome, 120) : p.nome;
    const vinculo = req.body?.vinculo !== undefined ? (VINCULOS[req.body.vinculo] ? req.body.vinculo : null) : p.vinculo;
    const organizacao = req.body?.organizacao !== undefined ? texto(req.body.organizacao, 120) || null : p.organizacao;
    if (nome.length < 3) throw new Erro(422, 'Informe o nome.');
    if (!vinculo) throw new Erro(422, 'Escolha o vínculo.');
    const valido = req.body?.valido_ate !== undefined ? dataValidade(req.body.valido_ate, vinculo === 'terceiro') : p.valido_ate;
    if (vinculo === 'terceiro') {
      if (!valido) throw new Erro(422, 'Para terceiros, informe até quando vale o acesso.');
      if (!organizacao) throw new Erro(422, 'Informe a empresa do terceiro.');
      if (Object.keys(p.acessos).some((m) => FECHADO_A_TERCEIROS.has(m))) throw new Erro(422, 'Retire antes os acessos a Membros e acessos e a Associados: terceiros não recebem esses módulos.');
    }
    await tx(async (db) => {
      await db.q('update usuarios set nome = $2, vinculo = $3, organizacao = $4, valido_ate = $5 where id = $1', [p.id, nome, vinculo, organizacao, valido]);
      const mudou = [
        nome !== p.nome && `nome para "${nome}"`,
        vinculo !== p.vinculo && `vínculo para ${VINCULOS[vinculo]}`,
        (organizacao || '') !== (p.organizacao || '') && `empresa para "${organizacao || '—'}"`,
        (valido || '') !== (p.valido_ate || '') && `validade para ${valido ? fmtDia(valido) : 'sem prazo'}`,
      ].filter(Boolean);
      if (mudou.length) await anotarAcesso(db, req.usuario, { id: p.id, nome }, `mudou ${mudou.join(', ')}`);
    });
    res.json({ ok: true });
  });

  app.put('/api/membros/pessoas/:id/acessos/:modulo', acessosAdm, async (req, res) => {
    const p = await pessoaDe(req.params.id);
    naoEuMesmo(req, p);
    const modulo = String(req.params.modulo);
    if (!PERFIS[modulo]) throw new Erro(422, 'Módulo desconhecido.');
    const perfil = req.body?.perfil ? String(req.body.perfil) : null;
    if (perfil && !PERFIS[modulo][perfil]) throw new Erro(422, 'Perfil desconhecido.');
    if (!p.ativo) throw new Erro(422, 'Reative a pessoa antes de liberar acessos.');
    if (perfil && p.vinculo === 'terceiro' && FECHADO_A_TERCEIROS.has(modulo)) throw new Erro(422, 'Terceiros não recebem acesso a este módulo.');
    if (!perfil && modulo === 'membros' && p.acessos.membros && !(await administradores(undefined, p.id))) {
      throw new Erro(422, 'Esta é a última pessoa que cuida dos acessos. Dê o acesso a outra pessoa antes.');
    }
    await tx(async (db) => {
      if (perfil) {
        await db.q(`insert into acessos (usuario_id, modulo, perfil, concedido_por) values ($1,$2,$3,$4)
          on conflict (usuario_id, modulo) do update set perfil = excluded.perfil, concedido_por = excluded.concedido_por, concedido_em = now()`,
        [p.id, modulo, perfil, req.usuario.nome]);
      } else {
        await db.q('delete from acessos where usuario_id = $1 and modulo = $2', [p.id, modulo]);
      }
      const antes = p.acessos[modulo];
      if (antes !== perfil) {
        await anotarAcesso(db, req.usuario, p, perfil
          ? `${antes ? 'trocou' : 'liberou'} ${MODULOS[modulo]} (${PERFIS[modulo][perfil][0]})`
          : `retirou ${MODULOS[modulo]}`);
      }
    });
    res.json({ ok: true });
  });

  // Novo link: primeiro acesso de quem ainda não entrou, ou nova senha de quem esqueceu.
  app.post('/api/membros/pessoas/:id/convite', acessosAdm, async (req, res) => {
    const p = await pessoaDe(req.params.id);
    naoEuMesmo(req, p, 'gerar um link para você');
    if (!p.ativo) throw new Erro(422, 'Reative a pessoa antes de gerar o link.');
    const link = await tx(async (db) => {
      const l = await novoConvite(db, p.id, req.usuario.nome);
      await anotarAcesso(db, req.usuario, p, p.trocar_senha ? 'gerou novo convite' : 'gerou link de nova senha');
      return l;
    });
    res.json({ link });
  });

  app.post('/api/membros/pessoas/:id/ativo', acessosAdm, async (req, res) => {
    const p = await pessoaDe(req.params.id);
    naoEuMesmo(req, p, 'suspender ou reativar você');
    const ativo = req.body?.ativo === true;
    if (!ativo && p.acessos.membros && !(await administradores(undefined, p.id))) {
      throw new Erro(422, 'Esta é a última pessoa que cuida dos acessos. Dê o acesso a outra pessoa antes.');
    }
    await tx(async (db) => {
      await db.q('update usuarios set ativo = $2 where id = $1', [p.id, ativo]);
      if (!ativo) {
        await db.q('delete from sessoes where usuario_id = $1', [p.id]);
        await db.q('delete from convites_acesso where usuario_id = $1 and usado_em is null', [p.id]);
      }
      await anotarAcesso(db, req.usuario, p, ativo ? 'reativou' : 'suspendeu (saiu de todos os aparelhos)');
    });
    res.json({ ok: true });
  });

  app.get('/api/membros/registro', acessosAdm, async (req, res) => {
    res.json(await q('select quando, autor_nome, alvo_id, alvo_nome, acao from acessos_registro order by quando desc, id desc limit 300'));
  });

  // ---------- Convite: criar a senha (e aceitar o termo, se for terceiro) ----------
  const conviteDe = async (token) => {
    const [c] = await q(
      `select c.usuario_id, u.nome, u.email, u.vinculo, u.termo_aceito_em, u.valido_ate::text as valido_ate from convites_acesso c join usuarios u on u.id = c.usuario_id
       where c.token_hash = $1 and c.usado_em is null and c.expira > now() and u.ativo`, [sha(token)]);
    if (!c || (c.valido_ate && c.valido_ate < hojeLocal())) throw new Erro(404, 'Este link não vale mais. Peça um novo ao Sincor-GO.');
    return c;
  };
  app.get('/api/acesso/convite/:token', limite(60), async (req, res) => {
    const c = await conviteDe(req.params.token);
    res.json({ nome: c.nome, email: c.email, termo: termoPendente(c) ? TERMO_SIGILO : null });
  });
  app.post('/api/acesso/convite/:token', limite(20), async (req, res) => {
    const c = await conviteDe(req.params.token);
    const senha = String(req.body?.senha ?? '');
    if (senha.length < 8) throw new Erro(422, 'A senha precisa de pelo menos 8 caracteres.');
    if (termoPendente(c) && req.body?.termo !== true) throw new Erro(422, 'Para entrar, leia e aceite o termo de sigilo.');
    await tx(async (db) => {
      const [usado] = await db.q('update convites_acesso set usado_em = now() where token_hash = $1 and usado_em is null returning usuario_id', [sha(req.params.token)]);
      if (!usado) throw new Erro(404, 'Este link não vale mais. Peça um novo ao Sincor-GO.');
      await db.q(`update usuarios set senha = $2, trocar_senha = false,
        termo_aceito_em = case when vinculo = 'terceiro' then coalesce(termo_aceito_em, now()) else termo_aceito_em end where id = $1`, [c.usuario_id, hashSenha(senha)]);
      // Nova senha: quem estava aberto com a antiga sai.
      await db.q('delete from sessoes where usuario_id = $1', [c.usuario_id]);
      await anotarAcesso(db, { id: c.usuario_id, nome: c.nome }, { id: c.usuario_id, nome: c.nome },
        termoPendente(c) ? 'criou a senha e aceitou o termo de sigilo' : 'criou a senha pelo link');
    });
    await abrirSessao(res, c.usuario_id);
    res.json({ ok: true });
  });

  // Terceiro que já tinha senha (o vínculo mudou depois): aceita o termo antes de seguir.
  app.get('/api/termo', qualquer, async (req, res) => res.json({ termo: TERMO_SIGILO, pendente: termoPendente(req.usuario) }));
  app.post('/api/termo', qualquer, async (req, res) => {
    if (req.body?.aceito !== true) throw new Erro(422, 'Marque que leu e aceita o termo.');
    if (!termoPendente(req.usuario)) return res.json({ ok: true });
    await tx(async (db) => {
      await db.q('update usuarios set termo_aceito_em = now() where id = $1', [req.usuario.id]);
      await anotarAcesso(db, req.usuario, req.usuario, 'aceitou o termo de sigilo');
    });
    res.json({ ok: true });
  });
}
