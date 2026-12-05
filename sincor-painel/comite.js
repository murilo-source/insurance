// Comitê de Ética: membros, processos, demandas, agenda, atas e assinaturas.
// Tudo aqui é sigiloso (Regimento, arts. 4º, § 3º, e 11): só membro do Comitê entra, e quem está
// impedido em um processo não o enxerga em tela nenhuma.
import express from 'express';
import crypto from 'node:crypto';
import { q, travarNumeracao, tx } from './db.js';
import { emSegundoPlano, MODO_FUNCAO } from './execucao.js';
import { Erro, texto, soDigitos, cpfValido, cnpjValido } from './validar.js';
import { diaEm, agoraLocal } from './datas.js';
import { avisarUsuario } from './avisos.js';
import { desenharAta } from './comite-ata.js';
import { desenharRelatorio } from './comite-relatorio.js';
import { desenharNotificacao, ENTREGA_PADRAO } from './comite-notificacao.js';
import { desenharTermo, desenharParecer, CONDICOES, FINALIDADES } from './comite-modelos.js';
import { agendaLigada, pedirAgenda, MEET } from './agenda-google.js';
import { ligarAutentique } from './comite-autentique.js';
import { ligarCadastro } from './cadastro-corretor.js';
import { autentiqueLigado, modoTeste } from './autentique.js';
import { consultarCnpj } from './cnpj.js';
import { COMPOSICAO } from './comite-composicao.js';
import { novoConvite, senhaInutil, anotarAcesso } from './membros.js';
import {
  FUNCOES, VAGAS, TITULARES, PRESIDE, SECRETARIA, PRAZOS, QUORUM, FALTAS_SEGUIDAS, FASES, PENALIDADES, ATOS,
  faseDepois, vencimento, situacaoDoPrazo, proximoDoRodizio, apurar, faltasSeguidas, resumoDaAta, minutaDaAta, dataCurta,
} from './comite-regras.js';

export const TIPOS_DE_DEMANDA = {
  filiacao: 'Pedido de filiação', renovacao: 'Renovação de associado', rc: 'Seguro de responsabilidade civil do corretor',
  orientacao: 'Orientação preventiva', consulta: 'Consulta', outro: 'Outro assunto',
};
const FORMAS = ['Envelope lacrado', 'Entregue em mãos', 'E-mail', 'Correio', 'Reunião da Diretoria', 'Conhecimento do Comitê'];
const ARQUIVOS = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  odt: 'application/vnd.oasis.opendocument.text', eml: 'message/rfc822', p7s: 'application/pkcs7-signature',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg',
};
// O que o leitor do portal abre na tela. O resto só se baixa.
const LEGIVEIS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'docx', 'xls', 'xlsx', 'mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus']);
const ARQUIVO_MAXIMO = 20 * 1024 * 1024;

const hoje = () => diaEm(new Date());
const numeroDe = (prefixo, seq, ano) => `${prefixo}-${String(seq).padStart(3, '0')}/${ano}`;
const idDe = (v) => Math.trunc(Number(v)) || 0;
const longo = (v, max = 8000) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const lista = (v) => (Array.isArray(v) ? v : []);
const json = (v, vazio) => { try { return JSON.parse(v) ?? vazio; } catch { return vazio; } };

function dia(valor, campo, { obrigatorio = true } = {}) {
  const v = String(valor ?? '').trim();
  if (!v && !obrigatorio) return null;
  const certo = /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`))
    && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
  if (!certo) throw new Erro(422, `Informe ${campo}.`);
  return v;
}
function momento(valor, campo) {
  const v = String(valor ?? '').trim().slice(0, 16);
  if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Erro(422, `Informe ${campo} com dia e hora.`);
  dia(v.slice(0, 10), campo);
  return v;
}
function passado(valor, campo) {
  const v = dia(valor, campo);
  if (v > hoje()) throw new Erro(422, `${campo[0].toUpperCase()}${campo.slice(1)} não pode ser no futuro.`);
  return v;
}

// ---------- Quem é quem ----------
const MEMBRO = `select m.id, m.usuario_id, m.funcao, m.ativo, m.apoio, m.contato_email, m.telefone, coalesce(m.nome, u.nome) as nome, u.email, coalesce(u.ativo, true) as usuario_ativo
  from comite_membros m left join usuarios u on u.id = m.usuario_id`;
const membros = () => q(`${MEMBRO} order by m.ativo desc, array_position(array['presidente','vice','secretario','conselheiro','suplente','juridico'], m.funcao), coalesce(m.nome, u.nome)`);
const ativos = async () => (await membros()).filter((m) => m.ativo && m.usuario_ativo);
const eTitular = (m) => TITULARES.includes(m.funcao);
// Apoio faz o que a presidência e a secretaria fazem, e vê o que um efetivo vê. Não vota nem conta no quórum.
const preside = (m) => m.apoio || PRESIDE.includes(m.funcao);
const secretaria = (m) => m.apoio || SECRETARIA.includes(m.funcao);
const veTudo = (m) => m.apoio || eTitular(m);
// Quem pode dar ou retirar o apoio: os dirigentes (ou o administrador, enquanto eles não entram).
const DIRIGENTES = ['presidente', 'vice', 'secretario'];
// O administrador do portal só mexe nos membros enquanto o presidente e o secretário não têm acesso.
// Para reconhecer o mesmo nome escrito com ou sem acento.
const chaveNome = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
const semComando = async () => !(await q(`select 1 as ok from comite_membros where funcao in ('presidente','secretario') and usuario_id is not null limit 1`)).length;

// Um portal sem nenhum membro nasce com a composição publicada pelo sindicato, ainda sem acesso para ninguém.
export async function semearComite() {
  if ((await q('select 1 as ok from comite_membros limit 1')).length) return;
  await tx(async (db) => {
    for (const c of COMPOSICAO) await db.q('insert into comite_membros (nome, funcao, apoio) values ($1,$2,$3)', [c.nome, c.funcao, Boolean(c.apoio)]);
  });
}

export async function comiteDoUsuario(u) {
  const [m] = await q('select id, funcao, apoio from comite_membros where usuario_id = $1 and ativo', [u.id]);
  return {
    comite: m ? { membro_id: m.id, funcao: m.funcao, apoio: m.apoio, funcao_nome: FUNCOES[m.funcao], secretaria: secretaria(m), gere_membros: preside(m) || secretaria(m) } : null,
    montar_comite: !m && u.acessos?.membros === 'administrador' && (await semComando()),
  };
}

const anotar = (req, acao, alvo = null, db = { q }) =>
  db.q('insert into comite_registro (usuario_id, nome, acao, alvo) values ($1,$2,$3,$4)',
    [req.usuario.id, req.usuario.nome, req.aparelho ? `${acao} (no computador "${req.aparelho.nome}")` : acao, alvo]);

// ---------- Documentos só na sede ----------
// Com o modo ligado, os arquivos do Comitê só saem para um computador autorizado pessoalmente
// pela presidência ou secretaria, e só para o leitor do portal: nada é baixado nem aberto em outra aba.
const SEDE = 'comite_sede';
const SELO = 'comite_aparelho';
const shaSelo = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const seloDe = (req) => (req.headers.cookie || '').match(new RegExp(`(?:^|; )${SELO}=([^;]+)`))?.[1] || '';
export const soNaSede = async () => (await q('select valor from config where chave = $1', [SEDE]))[0]?.valor === '1';
async function aparelhoDe(req, { usar = false } = {}) {
  const selo = seloDe(req);
  if (!selo) return null;
  const [a] = usar
    ? await q('update comite_aparelhos set ultimo_uso = now() where token_hash = $1 and revogado_em is null returning id, nome', [shaSelo(selo)])
    : await q('select id, nome from comite_aparelhos where token_hash = $1 and revogado_em is null', [shaSelo(selo)]);
  return a || null;
}
// Fica depois de membro(): confere o computador e a forma de abrir.
const naSede = async (req, res, next) => {
  if (!(await soNaSede())) return next();
  req.aparelho = await aparelhoDe(req, { usar: true });
  if (!req.aparelho) throw new Erro(403, 'Os documentos do Comitê só abrem no computador autorizado da sede.');
  if (req.query.baixar === '1') throw new Erro(403, 'Com os documentos só na sede, nada é baixado: abra no leitor do portal.');
  // Aberto direto numa aba, o navegador mostraria o botão de baixar do próprio leitor de PDF.
  if (['document', 'iframe', 'frame', 'embed', 'object'].includes(req.get('sec-fetch-dest'))) throw new Erro(403, 'Abra o documento pelo leitor do portal.');
  req.soNaSede = true;
  next();
};

// Aviso no celular sem detalhe nenhum: o assunto é sigiloso e aparece na tela bloqueada.
async function avisarMembros(ids, mensagem, url) {
  for (const m of (await ativos()).filter((x) => x.usuario_id && ids.includes(x.id))) {
    emSegundoPlano(avisarUsuario(m.usuario_id, { titulo: 'Comitê de Ética', mensagem, url }).catch((e) => console.error('aviso do comitê:', e.message)));
  }
}

// ---------- Visibilidade ----------
// Titular vê todos os processos; suplente e consultor jurídico, só aqueles em que foram incluídos.
const PODE_VER = `not exists(select 1 from comite_impedimentos i where i.processo_id = p.id and i.membro_id = $1)
  and ($2 or p.relator_id = $1 or p.revisor_id = $1
    or exists(select 1 from comite_convocados c where c.processo_id = p.id and c.membro_id = $1))`;
const visiveis = (m, extra = '', params = []) =>
  q(`select p.* from comite_processos p where ${PODE_VER} ${extra}`, [m.id, veTudo(m), ...params]);

async function processoDe(id, m) {
  const [p] = await visiveis(m, 'and p.id = $3', [idDe(id)]);
  // Mesma resposta para "não existe" e "não é seu": a existência também é sigilosa.
  if (!p) throw new Erro(404, 'Processo não encontrado.');
  return p;
}

const CITADOS = /PED-\d{3,}\/\d{4}/g;
const numerosDaPauta = (pauta) => [...new Set(pauta.join('\n').match(CITADOS) || [])];

// Pauta como cada membro pode ler: item que cita processo fora do seu alcance vira "Assunto reservado".
async function pautaPara(m, reuniao, convocado) {
  const pauta = json(reuniao.pauta, []);
  if (!veTudo(m) && !convocado) return null;
  const meus = new Set((await visiveis(m)).map((p) => p.numero));
  return pauta.map((item) => ((item.match(CITADOS) || []).every((n) => meus.has(n)) ? item : 'Assunto reservado'));
}

async function impedidoNaReuniao(membroId, reuniao) {
  const numeros = numerosDaPauta(json(reuniao.pauta, []));
  if (!numeros.length) return false;
  const [r] = await q(
    `select 1 as ok from comite_impedimentos i join comite_processos p on p.id = i.processo_id
     where i.membro_id = $1 and p.numero = any($2) limit 1`,
    [membroId, numeros],
  );
  return Boolean(r);
}

const DOCS = 'select id, peca, nome, tipo, tamanho, sha256, autor_nome, criado_em, analise, analise_obs, analisado_por, analisado_em from comite_documentos';
const atosDe = async (campo, id) => (await q(`select * from comite_atos where ${campo} = $1 order by id`, [id]))
  .map((a) => ({ ...a, dados: json(a.dados, {}), nome: ATOS[a.tipo]?.nome || a.tipo, artigo: ATOS[a.tipo]?.artigo || null }));

const prazoPronto = (p) => ({ ...p, nome: PRAZOS[p.tipo].nome, artigo: PRAZOS[p.tipo].artigo, ...situacaoDoPrazo(p, hoje()) });

// O que este membro pode registrar neste processo agora.
function atosPermitidos(m, p, atos) {
  const tem = (tipo) => atos.some((a) => a.tipo === tipo);
  const quem = {
    preside: preside(m), secretaria: secretaria(m), membro: true,
    relator: p.relator_id === m.id || secretaria(m), revisor: p.revisor_id === m.id || secretaria(m),
  };
  const cabe = {
    autuacao: p.fase === 'recebido',
    distribuicao: !tem('deliberacao'),
    prorrogacao: tem('distribuicao') && !tem('parecer_relator'),
    notificacao: true,
    recebimento: tem('notificacao'),
    defesa: tem('notificacao'),
    termo: true,
    parecer_relator: Boolean(p.relator_id) && !tem('deliberacao'),
    revisor: tem('parecer_relator') && !tem('deliberacao'),
    parecer_revisor: Boolean(p.revisor_id) && !tem('deliberacao'),
    deliberacao: tem('parecer_relator') && !tem('deliberacao'),
    remessa: tem('deliberacao') && !tem('remessa'),
    decisao: tem('remessa') && !tem('decisao'),
    recurso: tem('decisao') && !tem('recurso'),
    julgamento: tem('recurso') && !tem('julgamento'),
    encerramento: true,
    anotacao: true,
  };
  return Object.keys(ATOS).filter((tipo) => {
    if (!quem[ATOS[tipo].quem]) return false;
    if (tipo === 'anotacao') return true;
    if (p.fase === 'encerrado') return false;
    if (p.fase === 'recebido') return tipo === 'autuacao';
    return cabe[tipo];
  });
}

export function rotasComite(app, { logado, limite, senhaConfere, hashSenha }) {
  // Toda rota do Comitê passa por aqui: usuário logado e membro ativo.
  const membro = (grupo) => [logado, async (req, res, next) => {
    const [m] = await q(`${MEMBRO} where m.usuario_id = $1 and m.ativo`, [req.usuario.id]);
    if (!m) throw new Erro(403, 'Área restrita aos membros do Comitê de Ética.');
    if (grupo === 'preside' && !preside(m)) throw new Erro(403, 'Só o Presidente (ou o Vice) faz isso.');
    if (grupo === 'secretaria' && !secretaria(m)) throw new Erro(403, 'Só o Secretário ou a presidência fazem isso.');
    req.membro = m;
    next();
  }];
  const arquivo = (grupo) => [...membro(grupo), naSede];
  const cuidaDaSede = (m) => preside(m) || secretaria(m) || m.apoio;
  app.get('/api/comite/sede', membro(), async (req, res) => {
    const gestor = cuidaDaSede(req.membro);
    res.json({
      ativo: await soNaSede(),
      este: await aparelhoDe(req),
      nome: req.usuario.nome,
      pode_gerir: gestor,
      aparelhos: gestor ? await q(`select id, nome, autorizado_por, criado_em, ultimo_uso from comite_aparelhos where revogado_em is null order by criado_em`) : [],
    });
  });
  const gestorDaSede = [...membro(), (req, res, next) => {
    if (!cuidaDaSede(req.membro)) throw new Erro(403, 'Só a presidência, a secretaria ou o apoio cuidam dos computadores da sede.');
    next();
  }];
  // A autorização vale para o navegador de onde ela é feita: quem autoriza precisa estar no computador.
  app.post('/api/comite/sede/autorizar', gestorDaSede, async (req, res) => {
    const nome = texto(req.body?.nome, 60);
    if (nome.length < 3) throw new Erro(422, 'Dê um nome ao computador (por exemplo, Sala do Comitê).');
    if (await aparelhoDe(req)) throw new Erro(409, 'Este computador já está autorizado.');
    const selo = crypto.randomBytes(32).toString('base64url');
    await q('insert into comite_aparelhos (nome, token_hash, autorizado_por) values ($1, $2, $3)', [nome, shaSelo(selo), req.usuario.nome]);
    await anotar(req, `autorizou o computador "${nome}" a abrir os documentos`, 'Sede');
    res.cookie(SELO, selo, { httpOnly: true, sameSite: 'strict', secure: MODO_FUNCAO || process.env.NODE_ENV === 'production', maxAge: 400 * 864e5, path: '/' });
    res.json({ ok: true });
  });
  app.post('/api/comite/sede/aparelhos/:id/revogar', gestorDaSede, async (req, res) => {
    const [a] = await q('update comite_aparelhos set revogado_em = now(), revogado_por = $2 where id = $1 and revogado_em is null returning nome', [idDe(req.params.id), req.usuario.nome]);
    if (!a) throw new Erro(404, 'Computador não encontrado.');
    await anotar(req, `retirou a autorização do computador "${a.nome}"`, 'Sede');
    res.json({ ok: true });
  });
  app.post('/api/comite/sede', gestorDaSede, async (req, res) => {
    const ativo = req.body?.ativo === true;
    if (ativo && !(await q('select 1 from comite_aparelhos where revogado_em is null limit 1')).length) {
      throw new Erro(409, 'Autorize primeiro o computador da sede: sem ele, ninguém abriria os documentos.');
    }
    await q(`insert into config (chave, valor) values ($1, $2) on conflict (chave) do update set valor = excluded.valor`, [SEDE, ativo ? '1' : '0']);
    await anotar(req, ativo ? 'ligou: documentos só no computador da sede' : 'desligou: documentos abrem em qualquer aparelho', 'Sede');
    res.json({ ok: true });
  });

  const membroDe = async (id, { titular = false } = {}) => {
    const m = (await ativos()).find((x) => x.id === idDe(id));
    if (!m) throw new Erro(422, 'Escolha um membro ativo do Comitê.');
    if (titular && !eTitular(m)) throw new Erro(422, 'Só um membro efetivo pode ser escolhido aqui.');
    return m;
  };

  // ---------- Membros ----------
  const quemCuidaDosMembros = [logado, async (req, res, next) => {
    const [m] = await q(`${MEMBRO} where m.usuario_id = $1 and m.ativo`, [req.usuario.id]);
    const montando = req.usuario.acessos?.membros === 'administrador' && (await semComando());
    if (!m && !montando) throw new Erro(403, 'Área restrita aos membros do Comitê de Ética.');
    req.membro = m || null;
    req.montando = montando;
    req.gereMembros = montando || (m ? preside(m) || secretaria(m) : false);
    req.daApoio = montando || (m ? DIRIGENTES.includes(m.funcao) : false);
    next();
  }];
  app.get('/api/comite/membros', quemCuidaDosMembros, async (req, res) => {
    const todos = await membros();
    res.json({
      pode_gerir: req.gereMembros, pode_apoio: req.daApoio, montando: req.montando, funcoes: FUNCOES, vagas: VAGAS,
      membros: todos.map((m) => ({ id: m.id, nome: m.nome, funcao: m.funcao, funcao_nome: FUNCOES[m.funcao], ativo: m.ativo && m.usuario_ativo, acesso: Boolean(m.usuario_id), apoio: m.apoio, email: req.gereMembros ? m.email : null,
        contato_email: req.gereMembros ? m.contato_email : null, telefone: req.gereMembros ? m.telefone : null, eu: m.usuario_id === req.usuario.id })),
    });
  });

  async function conferirVaga(funcao, ignorar = 0) {
    if (!FUNCOES[funcao]) throw new Erro(422, 'Escolha a função no Comitê.');
    const ocupadas = (await ativos()).filter((m) => m.funcao === funcao && m.id !== ignorar).length;
    if (ocupadas >= VAGAS[funcao]) {
      throw new Erro(409, VAGAS[funcao] === 1 ? `O Comitê já tem ${FUNCOES[funcao]}. Mude a função de quem ocupa antes.` : `As ${VAGAS[funcao]} vagas de ${FUNCOES[funcao]} já estão ocupadas.`);
    }
  }
  // Art. 8º, parágrafo único.
  const exigirPleno = (funcao, pleno) => {
    if (funcao === 'presidente' && pleno !== true && pleno !== 'on') throw new Erro(422, 'O presidente precisa ser corretor habilitado em todos os ramos. Marque a confirmação.');
  };

  // Liga um membro a um usuário do portal (o que já existe com o e-mail, ou um novo) e grava junto.
  // Sem senha provisória, a conta nova nasce com um link de uso único para a pessoa criar a dela.
  async function vincular(req, { nome, email, senha }, gravar) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Erro(422, 'E-mail inválido.');
    const [existente] = await q('select id from usuarios where email = $1', [email]);
    if (existente && (await q('select 1 as ok from comite_membros where usuario_id = $1', [existente.id])).length) throw new Erro(409, 'Este e-mail já é de um membro do Comitê.');
    if (!existente && senha && senha.length < 8) throw new Erro(422, 'A senha provisória precisa de pelo menos 8 caracteres.');
    return tx(async (db) => {
      let id = existente?.id;
      let link = null;
      if (!id) {
        [{ id }] = await db.q(`insert into usuarios (nome, email, senha, papel, trocar_senha, vinculo) values ($1,$2,$3,'comite',true,'comite') returning id`,
          [nome, email, senha ? hashSenha(senha) : senhaInutil()]);
        if (!senha) link = await novoConvite(db, id, req.usuario.nome);
        await anotarAcesso(db, req.usuario, { id, nome }, 'cadastrou pelo Comitê de Ética');
      } else if (id !== req.usuario.id) {
        // A senha dessa conta pode ter sido criada por outra pessoa: para assinar, o dono cria uma só dele.
        await db.q('update usuarios set trocar_senha = true where id = $1', [id]);
      }
      await gravar(db, id);
      return { link };
    });
  }

  app.post('/api/comite/membros', quemCuidaDosMembros, async (req, res) => {
    if (!req.gereMembros) throw new Erro(403, 'Só o Presidente ou o Secretário cadastram membros.');
    const nome = texto(req.body?.nome, 120);
    const email = texto(req.body?.email, 160).toLowerCase();
    const funcao = String(req.body?.funcao ?? '');
    if (nome.length < 3) throw new Erro(422, 'Informe o nome.');
    await conferirVaga(funcao);
    if ((await membros()).some((m) => chaveNome(m.nome) === chaveNome(nome))) throw new Erro(409, 'Esta pessoa já está na lista do Comitê.');
    exigirPleno(funcao, req.body?.pleno);
    let link = null;
    if (email) {
      ({ link } = await vincular(req, { nome, email, senha: String(req.body?.senha ?? '') },
        (db, id) => db.q('insert into comite_membros (usuario_id, nome, funcao) values ($1,$2,$3)', [id, nome, funcao])));
    } else {
      await q('insert into comite_membros (nome, funcao) values ($1,$2)', [nome, funcao]);
    }
    await anotar(req, 'incluiu membro', `${nome} · ${FUNCOES[funcao]}`);
    res.json({ ok: true, link });
  });

  app.post('/api/comite/membros/:id/acesso', quemCuidaDosMembros, async (req, res) => {
    if (!req.gereMembros) throw new Erro(403, 'Só o Presidente ou o Secretário liberam acessos.');
    const [m] = await q(`${MEMBRO} where m.id = $1 and m.ativo`, [idDe(req.params.id)]);
    if (!m) throw new Erro(404, 'Membro não encontrado.');
    if (m.usuario_id) throw new Erro(409, 'Este membro já tem acesso.');
    const { link } = await vincular(req, { nome: m.nome, email: texto(req.body?.email, 160).toLowerCase(), senha: String(req.body?.senha ?? '') },
      (db, id) => db.q('update comite_membros set usuario_id = $2 where id = $1', [m.id, id]));
    await anotar(req, 'liberou o acesso', `${m.nome} · ${FUNCOES[m.funcao]}`);
    res.json({ ok: true, link });
  });

  app.post('/api/comite/membros/:id', quemCuidaDosMembros, async (req, res) => {
    if (!req.gereMembros) throw new Erro(403, 'Só o Presidente ou o Secretário alteram membros.');
    const [m] = await q(`${MEMBRO} where m.id = $1`, [idDe(req.params.id)]);
    if (!m) throw new Erro(404, 'Membro não encontrado.');
    if (m.usuario_id === req.usuario.id) throw new Erro(422, 'Peça a outro dirigente do Comitê para alterar o seu próprio cadastro.');
    const funcao = req.body?.funcao ? String(req.body.funcao) : m.funcao;
    const ativo = typeof req.body?.ativo === 'boolean' ? req.body.ativo : m.ativo;
    if (ativo) await conferirVaga(funcao, m.id);
    if (funcao !== m.funcao) exigirPleno(funcao, req.body?.pleno);
    await q('update comite_membros set funcao = $2, ativo = $3 where id = $1', [m.id, funcao, ativo]);
    // Quem é só do Comitê e saiu não tem mais o que acessar.
    if (!ativo) await q(`delete from sessoes where usuario_id = $1 and not exists(select 1 from acessos where usuario_id = $1)`, [m.usuario_id]);
    await anotar(req, ativo ? 'alterou membro' : 'desligou membro', `${m.nome} · ${FUNCOES[funcao]}`);
    res.json({ ok: true });
  });

  app.post('/api/comite/membros/:id/apoio', quemCuidaDosMembros, async (req, res) => {
    if (!req.daApoio) throw new Erro(403, 'Só o Presidente, o Vice ou o Secretário dão ou retiram o apoio.');
    const [m] = await q(`${MEMBRO} where m.id = $1 and m.ativo`, [idDe(req.params.id)]);
    if (!m) throw new Erro(404, 'Membro não encontrado.');
    const apoio = req.body?.apoio === true;
    await q('update comite_membros set apoio = $2 where id = $1', [m.id, apoio]);
    await anotar(req, apoio ? 'deu apoio (acesso a tudo)' : 'retirou o apoio', m.nome);
    res.json({ ok: true });
  });
  // E-mail e WhatsApp para convocar.
  app.post('/api/comite/membros/:id/contato', quemCuidaDosMembros, async (req, res) => {
    if (!req.gereMembros) throw new Erro(403, 'Só a secretaria ou a presidência alteram contatos.');
    const [m] = await q(`${MEMBRO} where m.id = $1`, [idDe(req.params.id)]);
    if (!m) throw new Erro(404, 'Membro não encontrado.');
    const email = texto(req.body?.email, 160).toLowerCase();
    const telefone = soDigitos(req.body?.telefone);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Erro(422, 'E-mail inválido.');
    if (telefone && (telefone.length < 10 || telefone.length > 11)) throw new Erro(422, 'Informe o celular com DDD, ou deixe em branco.');
    await q('update comite_membros set contato_email = $2, telefone = $3 where id = $1', [m.id, email || null, telefone || null]);
    await anotar(req, 'atualizou contato', m.nome);
    res.json({ ok: true });
  });

  // ---------- Painel do Comitê ----------
  app.get('/api/comite/painel', membro(), async (req, res) => {
    const m = req.membro;
    const processos = await visiveis(m);
    const prazos = processos.length
      ? (await q('select * from comite_prazos where processo_id = any($1) and cumprido_em is null order by vence', [processos.map((p) => p.id)])).map(prazoPronto)
      : [];
    const nomes = new Map((await membros()).map((x) => [x.id, x.nome]));
    const numero = new Map(processos.map((p) => [p.id, p.numero]));
    const assinar = await q(
      `select a.id, a.numero, r.quando from comite_signatarios s join comite_atas a on a.id = s.ata_id join comite_reunioes r on r.id = a.reuniao_id
       where s.membro_id = $1 and s.assinado_em is null and a.situacao = 'assinatura' and a.assinatura_via = 'portal' order by r.quando`,
      [m.id],
    );
    const reunioes = await q(
      `select r.*, exists(select 1 from comite_presencas c where c.reuniao_id = r.id and c.membro_id = $1) as convocado
       from comite_reunioes r where r.situacao = 'convocada' order by r.quando limit 5`,
      [m.id],
    );
    const demandas = await q(
      `select count(*)::int as n from comite_demandas where situacao in ('aberta','analise') and ($2 or responsavel_id = $1 or tipo = 'filiacao')`,
      [m.id, veTudo(m)],
    );
    const votar = m.funcao === 'juridico' ? [] : await q(
      `select d.id, d.numero, d.assunto from comite_demandas d where d.votacao = 'aberta' and d.situacao in ('aberta','analise')
         and not exists(select 1 from comite_demanda_votos v where v.demanda_id = d.id and v.membro_id = $1) order by d.id`,
      [m.id],
    );
    let faltas = [];
    if (secretaria(m)) {
      const chamadas = await q(
        `select c.membro_id, c.situacao from comite_presencas c join comite_reunioes r on r.id = c.reuniao_id
         where r.situacao in ('realizada','sem_quorum') order by r.quando, r.id`,
      );
      const seguidas = faltasSeguidas(chamadas);
      faltas = (await ativos()).filter((x) => eTitular(x) && seguidas.get(x.id) >= FALTAS_SEGUIDAS).map((x) => ({ nome: x.nome, faltas: seguidas.get(x.id) }));
    }
    const fases = {};
    for (const p of processos) fases[p.fase] = (fases[p.fase] || 0) + 1;
    res.json({
      eu: { nome: m.nome, funcao: `${FUNCOES[m.funcao]}${m.apoio ? ' · apoio à secretaria' : ''}` },
      pode: { lancar: secretaria(m) },
      numeros: { em_andamento: processos.filter((p) => p.fase !== 'encerrado').length, vencidos: prazos.filter((p) => p.situacao === 'vencido').length, demandas: demandas[0].n, assinar: assinar.length, votar: votar.length },
      votar,
      fases: Object.entries(FASES).filter(([k]) => fases[k]).map(([k, nome]) => ({ fase: k, nome, n: fases[k] })),
      prazos: prazos.slice(0, 12).map((p) => ({ ...p, processo: numero.get(p.processo_id), responsavel: nomes.get(p.membro_id) || null })),
      assinar, faltas, quorum: QUORUM,
      reunioes: await Promise.all(reunioes.map(async (r) => ({ id: r.id, tipo: r.tipo, quando: r.quando, local: r.local, pauta: await pautaPara(m, r, r.convocado) }))),
    });
  });

  // ---------- Processos ----------
  app.get('/api/comite/processos', membro(), async (req, res) => {
    const processos = await visiveis(req.membro, 'order by p.ano desc, p.seq desc');
    const nomes = new Map((await membros()).map((x) => [x.id, x.nome]));
    const abertos = processos.length
      ? await q('select * from comite_prazos where processo_id = any($1) and cumprido_em is null order by vence', [processos.map((p) => p.id)])
      : [];
    res.json({
      pode_criar: secretaria(req.membro), formas: FORMAS, fases: FASES,
      processos: processos.map((p) => {
        const prazo = abertos.find((x) => x.processo_id === p.id);
        return {
          id: p.id, numero: p.numero, origem: p.origem, assunto: p.assunto, reclamado: p.reclamado_nome, reclamante: p.reclamante_nome,
          recebido_em: p.recebido_em, fase: p.fase, fase_nome: FASES[p.fase], relator: nomes.get(p.relator_id) || null,
          prazo: prazo ? prazoPronto(prazo) : null,
        };
      }),
    });
  });

  app.post('/api/comite/processos', membro('secretaria'), async (req, res) => {
    const b = req.body ?? {};
    const origem = b.origem === 'oficio' ? 'oficio' : 'denuncia';
    const d = {
      recebido_em: momento(b.recebido_em, 'quando o documento foi recebido'), recebido_por: texto(b.recebido_por, 120), forma: String(b.forma ?? ''),
      reclamante_nome: texto(b.reclamante_nome, 160) || null, reclamante_doc: texto(b.reclamante_doc, 20) || null, reclamante_contato: texto(b.reclamante_contato, 160) || null,
      reclamado_nome: texto(b.reclamado_nome, 160), reclamado_doc: texto(b.reclamado_doc, 20) || null, reclamado_susep: texto(b.reclamado_susep, 30) || null,
      reclamado_contato: texto(b.reclamado_contato, 160) || null, assunto: texto(b.assunto, 160), relato: longo(b.relato) || null,
    };
    if (d.recebido_em > agoraLocal()) throw new Erro(422, 'O recebimento não pode ser no futuro.');
    if (d.recebido_por.length < 3) throw new Erro(422, 'Informe quem recebeu.');
    if (!FORMAS.includes(d.forma)) throw new Erro(422, 'Informe como chegou.');
    if (d.reclamado_nome.length < 3) throw new Erro(422, 'Informe o reclamado.');
    if (d.assunto.length < 5) throw new Erro(422, 'Resuma o assunto.');
    // Art. 17: reclamação só por escrito, com reclamante e reclamado identificados.
    if (origem === 'denuncia' && (!d.reclamante_nome || !d.relato)) throw new Erro(422, 'Reclamação precisa identificar o reclamante e trazer o relato (art. 17).');
    const ano = Number(d.recebido_em.slice(0, 4));
    const novo = await tx(async (db) => {
      await travarNumeracao(db);
      const [{ seq }] = await db.q('select coalesce(max(seq), 0) + 1 as seq from comite_processos where ano = $1', [ano]);
      const numero = numeroDe('PED', seq, ano);
      const colunas = Object.keys(d);
      const [p] = await db.q(
        `insert into comite_processos (numero, ano, seq, origem, criado_por, ${colunas.join(', ')})
         values ($1,$2,$3,$4,$5, ${colunas.map((_, i) => `$${i + 6}`).join(', ')}) returning id, numero`,
        [numero, ano, seq, origem, req.usuario.id, ...colunas.map((c) => d[c])],
      );
      await anotar(req, 'registrou o recebimento', numero, db);
      return p;
    });
    res.json(novo);
  });

  app.get('/api/comite/processos/:id', membro(), async (req, res) => {
    const m = req.membro;
    const p = await processoDe(req.params.id, m);
    const todos = await membros();
    const nome = (id) => todos.find((x) => x.id === id)?.nome || null;
    const atos = await atosDe('processo_id', p.id);
    const impedimentos = await q('select membro_id, motivo, registrado_por, criado_em from comite_impedimentos where processo_id = $1', [p.id]);
    const impedidos = new Set(impedimentos.map((i) => i.membro_id));
    const convocados = (await q('select membro_id from comite_convocados where processo_id = $1', [p.id])).map((c) => c.membro_id);
    const livres = todos.filter((x) => x.ativo && x.usuario_ativo && !impedidos.has(x.id));
    // Última vez que cada um recebeu um processo, para o rodízio do art. 14.
    const ultimas = new Map((await q(`select (dados::json->>'membro_id')::int as id, max(id)::int as ult from comite_atos where tipo = 'distribuicao' group by 1`)).map((r) => [r.id, r.ult]));
    const efetivos = livres.filter(eTitular);
    const rodizio = proximoDoRodizio(efetivos.filter((x) => x.funcao !== 'presidente'), ultimas);
    const reunioes = await q(`select id, quando, tipo from comite_reunioes where situacao = 'realizada' order by quando desc limit 12`);
    await anotar(req, 'abriu o processo', p.numero);
    res.json({
      ...p, fase_nome: FASES[p.fase], relator: nome(p.relator_id), revisor: nome(p.revisor_id), atos,
      prazos: (await q('select * from comite_prazos where processo_id = $1 order by vence, id', [p.id])).map((x) => ({ ...prazoPronto(x), responsavel: nome(x.membro_id) })),
      documentos: await q(`${DOCS} where processo_id = $1 order by peca`, [p.id]),
      impedimentos: impedimentos.map((i) => ({ ...i, nome: nome(i.membro_id) })),
      convocados: convocados.map((id) => ({ membro_id: id, nome: nome(id) })),
      permitidos: atosPermitidos(m, p, atos).map((tipo) => ({ tipo, nome: ATOS[tipo].nome, artigo: ATOS[tipo].artigo || null })),
      notificacao: podeNotificar(m, p) ? await dadosDaNotificacao(p, todos) : null,
      modelos: await modelosDoProcesso(m, p, atos, todos),
      pode: {
        preside: preside(m), secretaria: secretaria(m), anexar: veTudo(m) || p.relator_id === m.id || p.revisor_id === m.id || convocados.includes(m.id),
        excluir: preside(m) && !atos.length && !(await q('select 1 as ok from comite_documentos where processo_id = $1 union all select 1 from comite_pecas where processo_id = $1', [p.id])).length,
      },
      escolhas: {
        efetivos: efetivos.map((x) => ({ id: x.id, nome: x.nome, funcao: FUNCOES[x.funcao], acesso: Boolean(x.usuario_id) })),
        membros: todos.filter((x) => x.ativo && x.usuario_ativo).map((x) => ({ id: x.id, nome: x.nome, funcao: FUNCOES[x.funcao], titular: eTitular(x), apoio: x.apoio })),
        rodizio: rodizio?.id || null, reunioes, penalidades: PENALIDADES,
      },
    });
  });

  // ---------- Notificação ao denunciado (art. 20) ----------
  // Só reclamação por escrito é notificada; a assinatura é do Presidente ou, na falta, do Secretário.
  const podeNotificar = (m, p) => secretaria(m) && p.origem === 'denuncia' && p.fase !== 'encerrado';
  const QUEM_ASSINA = ['presidente', 'secretario'];
  async function dadosDaNotificacao(p, todos) {
    const salva = json(p.notificacao, null);
    const impedidos = new Set((await q('select membro_id from comite_impedimentos where processo_id = $1', [p.id])).map((x) => x.membro_id));
    const assinam = QUEM_ASSINA.map((funcao) => {
      const x = todos.find((t) => t.ativo && t.funcao === funcao && !impedidos.has(t.id));
      return x ? { funcao, funcao_nome: FUNCOES[funcao], nome: x.nome } : null;
    }).filter(Boolean);
    // Das outras notificações só se usa o número do ofício.
    const outras = (await q('select notificacao from comite_processos where notificacao is not null order by id desc')).map((x) => json(x.notificacao, {}));
    const ano = hoje().slice(0, 4);
    const ultimo = Math.max(0, ...outras.map((x) => (String(x.oficio).endsWith(`/${ano}`) ? parseInt(x.oficio, 10) || 0 : 0)));
    return {
      salva, assinam,
      sugestao: {
        oficio: `${String(ultimo + 1).padStart(3, '0')}/${ano}`, data: hoje(), resumo: '', // o resumo vai na carta: é escrito caso a caso
        entrega: ENTREGA_PADRAO, email: '', // endereço e e-mail são do notificado deste processo
      },
    };
  }
  app.post('/api/comite/processos/:id/notificacao', membro('secretaria'), async (req, res) => {
    const p = await processoDe(req.params.id, req.membro);
    if (!podeNotificar(req.membro, p)) throw new Erro(409, 'A notificação é para reclamação por escrito em andamento.');
    const b = req.body ?? {};
    const { assinam } = await dadosDaNotificacao(p, await membros());
    const n = {
      oficio: texto(b.oficio, 30), data: dia(b.data, 'a data do ofício'), resumo: texto(b.resumo, 900), entrega: texto(b.entrega, 250), endereco: texto(b.endereco, 250),
      email: texto(b.email, 160).toLowerCase(), assina: String(b.assina ?? ''),
      documentos: [...new Set(lista(b.documentos).map(idDe).filter(Boolean))], juntar: b.juntar === true, controle: b.controle === true,
    };
    if (!n.oficio) throw new Erro(422, 'Informe o número do ofício.');
    if (n.resumo.length < 10) throw new Erro(422, 'Escreva o resumo objetivo dos fatos.');
    if (n.entrega.length < 10) throw new Erro(422, 'Informe onde a defesa deve ser entregue.');
    if (n.email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(n.email)) throw new Erro(422, 'E-mail do Comitê inválido.');
    if (!assinam.some((a) => a.funcao === n.assina)) throw new Erro(422, 'Escolha quem assina: o Presidente ou o Secretário.');
    const [{ total }] = await q('select count(*)::int as total from comite_documentos where processo_id = $1 and id = any($2)', [p.id, n.documentos]);
    if (total !== n.documentos.length) throw new Erro(422, 'Há documento marcado que não é deste processo.');
    await q('update comite_processos set notificacao = $2 where id = $1', [p.id, JSON.stringify(n)]);
    await anotar(req, `preparou a notificação (ofício ${n.oficio})`, p.numero);
    res.json({ ok: true });
  });
  app.get('/api/comite/processos/:id/notificacao.pdf', arquivo(), async (req, res) => {
    const m = req.membro;
    const p = await processoDe(req.params.id, m);
    if (!secretaria(m)) throw new Erro(403, 'A notificação é gerada pela secretaria ou pela presidência.');
    const n = json(p.notificacao, null);
    if (!n) throw new Erro(409, 'Prepare a notificação primeiro.');
    const assina = (await dadosDaNotificacao(p, await membros())).assinam.find((a) => a.funcao === n.assina)
      || { funcao_nome: FUNCOES[n.assina], nome: null };
    const documentos = n.documentos.length
      ? await q('select nome, tipo, conteudo from comite_documentos where processo_id = $1 and id = any($2) order by peca', [p.id, n.documentos]) : [];
    let controle = null;
    if (n.controle) {
      const atos = await atosDe('processo_id', p.id);
      const envio = atos.filter((a) => a.tipo === 'notificacao').pop();
      const recibo = atos.filter((a) => (a.tipo === 'recebimento' || a.tipo === 'notificacao') && a.dados.vence).pop();
      controle = { enviado: envio?.data, meio: envio?.dados.meio, recebido: recibo?.dados.recebida_em, vence: recibo?.dados.vence };
    }
    const formatado = (v) => {
      const d = soDigitos(v);
      if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
      return d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : v;
    };
    const pdf = await desenharNotificacao({
      ...n, processo: { ...p, reclamado_doc: p.reclamado_doc && formatado(p.reclamado_doc), reclamado_contato: n.endereco ?? p.reclamado_contato }, assina,
      documentos: documentos.map((d) => ({ ...d, conteudo: Buffer.from(d.conteudo) })), controle,
    });
    await anotar(req, 'gerou o PDF da notificação', p.numero);
    const nome = `Notificacao-${p.numero.replace('/', '-')}.pdf`;
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `${req.query.baixar === '1' ? 'attachment' : 'inline'}; filename="${nome}"` });
    res.send(pdf);
  });

  // ---------- Termo de comparecimento e parecer do relator (modelos do Comitê) ----------
  // Rascunho de termo é da secretaria; o de parecer, também do relator. Registrado, quem vê o processo lê.
  const podeFazer = (m, p, atos, tipo) => {
    if (p.origem !== 'denuncia' || p.fase === 'encerrado') return false;
    if (tipo === 'termo') return secretaria(m);
    return Boolean(p.relator_id) && (secretaria(m) || p.relator_id === m.id) && !atos.some((a) => a.tipo === 'deliberacao');
  };
  const podeLer = (m, p, peca) => Boolean(peca.registrado_em) || secretaria(m) || (peca.tipo === 'parecer' && p.relator_id === m.id);
  async function modelosDoProcesso(m, p, atos, todos) {
    if (p.origem !== 'denuncia') return null;
    const pecas = (await q('select * from comite_pecas where processo_id = $1 order by id', [p.id])).filter((x) => podeLer(m, p, x))
      .map((x) => ({ ...x, dados: json(x.dados, {}), editavel: !x.registrado_em && podeFazer(m, p, atos, x.tipo) }));
    const termo = podeFazer(m, p, atos, 'termo');
    return {
      pecas, termo, parecer: podeFazer(m, p, atos, 'parecer'),
      membros: termo ? todos.filter((x) => x.ativo).map((x) => ({ id: x.id, nome: x.nome, funcao: x.funcao, funcao_nome: FUNCOES[x.funcao] })) : [],
    };
  }
  async function lerTermo(b) {
    const todos = (await membros()).filter((x) => x.ativo);
    const marcados = new Set(lista(b.presentes).map(idDe));
    const cpf = soDigitos(b.cpf);
    if (cpf && !cpfValido(cpf)) throw new Erro(422, 'CPF inválido: confira os números.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.hora ?? ''))) throw new Erro(422, 'Informe a hora.');
    if (!CONDICOES[b.condicao]) throw new Erro(422, 'Informe em que condição a pessoa compareceu.');
    if (!FINALIDADES[b.finalidade]) throw new Erro(422, 'Informe para que a pessoa compareceu.');
    const nome = texto(b.nome, 160);
    if (nome.length < 3) throw new Erro(422, 'Informe quem compareceu.');
    return {
      data: dia(b.data, 'a data'), hora: b.hora, condicao: b.condicao, finalidade: b.finalidade, nome,
      cpf: cpf ? cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : '', susep: texto(b.susep, 30), acompanhante: texto(b.acompanhante, 160),
      // Os nomes ficam guardados como estavam no dia, na ordem do Regimento.
      presentes: todos.filter((x) => marcados.has(x.id)).map((x) => ({ id: x.id, nome: x.nome, funcao_nome: FUNCOES[x.funcao] })),
      declaracoes: longo(b.declaracoes, 6000), documentos: longo(b.documentos, 1000),
    };
  }
  function lerParecer(b) {
    const penas = [...new Set(lista(b.penas))].filter((x) => PENALIDADES[x]);
    return {
      data: dia(b.data, 'a data'), relatorio: longo(b.relatorio, 3500), fundamentacao: longo(b.fundamentacao, 3500),
      conclusao: ['procedente', 'improcedente'].includes(b.conclusao) ? b.conclusao : '', penas,
      multa: penas.includes('multa') ? Math.trunc(Number(b.multa)) || null : null,
      suspensao: penas.includes('suspensao') ? texto(b.suspensao, 80) : '',
      afastamento: penas.includes('afastamento') ? Math.trunc(Number(b.afastamento)) || null : null,
      justificativa: longo(b.justificativa, 2000),
    };
  }
  // O que precisa estar completo para virar ato do processo, e o texto que fica nos andamentos.
  function textoDoAto(tipo, d) {
    if (d.data > hoje()) throw new Erro(422, 'Só dá para registrar com data de hoje ou anterior.');
    if (tipo === 'termo') {
      if (d.declaracoes.length < 5) throw new Erro(422, 'Para registrar, escreva o resumo das declarações.');
      if (!d.presentes.length) throw new Erro(422, 'Para registrar, marque os membros presentes.');
      return `Termo de comparecimento de ${d.nome} (${CONDICOES[d.condicao]}), em ${dataCurta(d.data)} às ${d.hora}, para ${FINALIDADES[d.finalidade]}.\n\nDeclarações: ${d.declaracoes}`;
    }
    if (d.relatorio.length < 10 || d.fundamentacao.length < 10) throw new Erro(422, 'Para registrar, preencha o relatório e a fundamentação.');
    if (!d.conclusao) throw new Erro(422, 'Para registrar, marque a conclusão.');
    if (d.conclusao === 'improcedente' && d.penas.length) throw new Erro(422, 'Reclamação improcedente não leva penalidade.');
    if (d.penas.includes('multa') && !(d.multa >= 1 && d.multa <= 12)) throw new Erro(422, 'A multa vai de 1 a 12 contribuições sociais.');
    if (d.penas.includes('suspensao') && !d.suspensao) throw new Erro(422, 'Informe por quanto tempo é a suspensão.');
    if (d.penas.includes('afastamento') && !(d.afastamento >= 2)) throw new Erro(422, 'O afastamento é de no mínimo 2 anos.');
    const penas = d.penas.map((k) => PENALIDADES[k]).join('; ');
    return `Conclusão: ${d.conclusao}.${penas ? ` Penalidade sugerida: ${penas}.` : ''}\n\nRelatório: ${d.relatorio}\n\nFundamentação: ${d.fundamentacao}${d.justificativa ? `\n\nJustificativa da penalidade: ${d.justificativa}` : ''}`;
  }
  app.post('/api/comite/processos/:id/pecas', membro(), async (req, res) => {
    const m = req.membro;
    const p = await processoDe(req.params.id, m);
    const b = req.body ?? {};
    const tipo = b.tipo === 'parecer' ? 'parecer' : 'termo';
    const atos = await atosDe('processo_id', p.id);
    if (!podeFazer(m, p, atos, tipo)) throw new Erro(403, tipo === 'parecer' ? 'O parecer é do relator, depois da distribuição.' : 'O termo é lavrado pela secretaria ou pela presidência.');
    let antes = null;
    if (b.id) {
      [antes] = await q('select * from comite_pecas where id = $1 and processo_id = $2 and tipo = $3', [idDe(b.id), p.id, tipo]);
      if (!antes) throw new Erro(404, 'Documento não encontrado.');
      if (antes.registrado_em) throw new Erro(409, 'Já foi registrado no processo: não muda mais.');
    } else if (tipo === 'parecer' && (await q(`select 1 as ok from comite_pecas where processo_id = $1 and tipo = 'parecer' and registrado_em is null`, [p.id])).length) {
      throw new Erro(409, 'Já há um parecer em minuta: altere o que existe.');
    }
    const d = tipo === 'termo' ? await lerTermo(b.dados ?? {}) : lerParecer(b.dados ?? {});
    const registrar = b.registrar === true;
    const ato = tipo === 'termo' ? 'termo' : 'parecer_relator';
    const escrito = registrar ? textoDoAto(tipo, d) : null;
    if (registrar && !atosPermitidos(m, p, atos).includes(ato)) {
      throw new Erro(409, p.fase === 'recebido' ? 'Autue o processo antes de registrar.' : 'Este registro não cabe agora no processo.');
    }
    const id = await tx(async (db) => {
      const [peca] = antes
        ? await db.q(`update comite_pecas set dados = $2, atualizado_em = now(), registrado_em = ${registrar ? 'now()' : 'null'} where id = $1 returning id`, [antes.id, JSON.stringify(d)])
        : await db.q(`insert into comite_pecas (processo_id, tipo, dados, autor_nome, registrado_em) values ($1,$2,$3,$4,${registrar ? 'now()' : 'null'}) returning id`, [p.id, tipo, JSON.stringify(d), req.usuario.nome]);
      if (registrar) {
        await db.q('insert into comite_atos (processo_id, tipo, data, texto, dados, autor_id, autor_nome) values ($1,$2,$3,$4,$5,$6,$7)',
          [p.id, ato, d.data, escrito, JSON.stringify(tipo === 'termo' ? { especie: 'comparecimento', peca: peca.id } : { peca: peca.id }), req.usuario.id, req.usuario.nome]);
        await db.q('update comite_processos set fase = $2 where id = $1', [p.id, faseDepois(p.fase, ato)]);
        if (ato === 'parecer_relator') await db.q(`update comite_prazos set cumprido_em = $2 where processo_id = $1 and tipo = 'parecer_relator' and cumprido_em is null`, [p.id, d.data]);
      }
      await anotar(req, `${registrar ? 'registrou' : 'salvou'}: ${tipo === 'termo' ? 'termo de comparecimento' : 'parecer do relator'}`, p.numero, db);
      return peca.id;
    });
    res.json({ id });
  });
  async function pecaDe(req) {
    const p = await processoDe(req.params.id, req.membro);
    const [peca] = await q('select * from comite_pecas where id = $1 and processo_id = $2', [idDe(req.params.peca), p.id]);
    if (!peca || !podeLer(req.membro, p, peca)) throw new Erro(404, 'Documento não encontrado.');
    return { p, peca };
  }
  app.get('/api/comite/processos/:id/pecas/:peca/pdf', arquivo(), async (req, res) => {
    const { p, peca } = await pecaDe(req);
    const d = json(peca.dados, {});
    let pdf;
    if (peca.tipo === 'termo') pdf = await desenharTermo({ processo: p, termo: d });
    else {
      const atos = await atosDe('processo_id', p.id);
      // Vale a distribuição que antecede o parecer e a prorrogação dada depois dela.
      const distribuicao = atos.filter((a) => a.tipo === 'distribuicao').pop();
      const prorroga = atos.filter((a) => a.tipo === 'prorrogacao' && a.id > (distribuicao?.id || 0)).pop();
      pdf = await desenharParecer({
        processo: p, parecer: d, registrado: Boolean(peca.registrado_em), relator: distribuicao?.dados.membro || null, nomeado: distribuicao?.data, prazo: distribuicao?.dados.vence,
        prorrogacao: prorroga ? { ate: prorroga.dados.vence, data: prorroga.data } : null,
      });
    }
    await anotar(req, `gerou o PDF: ${peca.tipo === 'termo' ? 'termo de comparecimento' : 'parecer do relator'}`, p.numero);
    const nome = `${peca.tipo === 'termo' ? 'Termo' : 'Parecer'}-${p.numero.replace('/', '-')}.pdf`;
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `${req.query.baixar === '1' ? 'attachment' : 'inline'}; filename="${nome}"` });
    res.send(pdf);
  });
  // Só minuta se apaga.
  app.delete('/api/comite/processos/:id/pecas/:peca', membro(), async (req, res) => {
    const { p, peca } = await pecaDe(req);
    if (peca.registrado_em) throw new Erro(409, 'Já foi registrado no processo: não se apaga.');
    if (!podeFazer(req.membro, p, await atosDe('processo_id', p.id), peca.tipo)) throw new Erro(403, 'Você não pode apagar este documento.');
    await q('delete from comite_pecas where id = $1', [peca.id]);
    await anotar(req, `apagou minuta de ${peca.tipo === 'termo' ? 'termo' : 'parecer'}`, p.numero);
    res.json({ ok: true });
  });

  // Registro criado por engano, ainda sem nenhum ato: o presidente pode apagar, e fica anotado.
  app.delete('/api/comite/processos/:id', membro('preside'), async (req, res) => {
    const p = await processoDe(req.params.id, req.membro);
    const [uso] = await q(`select (select count(*) from comite_atos where processo_id = $1)::int + (select count(*) from comite_documentos where processo_id = $1)::int + (select count(*) from comite_pecas where processo_id = $1)::int as n`, [p.id]);
    if (uso.n) throw new Erro(409, 'Este processo já tem atos ou documentos: encerre em vez de apagar.');
    if (texto(req.body?.numero, 30).toUpperCase() !== p.numero) throw new Erro(422, `Escreva ${p.numero} para confirmar.`);
    await tx(async (db) => {
      await db.q('delete from comite_processos where id = $1', [p.id]);
      await anotar(req, 'apagou registro sem atos', p.numero, db);
    });
    res.json({ ok: true });
  });

  app.post('/api/comite/processos/:id/atos', membro(), async (req, res) => {
    const m = req.membro;
    const p = await processoDe(req.params.id, m);
    const b = req.body ?? {};
    const tipo = String(b.tipo ?? '');
    const atos = await atosDe('processo_id', p.id);
    // Processo recém-recebido pode ser autuado e distribuído de uma vez, a pedido (art. 19, § 2º).
    const permitidos = atosPermitidos(m, p, atos);
    const autuarJunto = tipo === 'distribuicao' && b.autuar === true && permitidos.includes('autuacao') && preside(m);
    if (!ATOS[tipo] || !(permitidos.includes(tipo) || autuarJunto)) throw new Erro(403, 'Este ato não cabe agora ou não é da sua função.');
    const data = passado(b.data || hoje(), 'a data do ato');
    let obs = longo(b.texto) || null;
    const dados = {};
    const depois = []; // gravações que acompanham o ato, na mesma transação
    const avisos = []; // só saem depois de gravado
    const cumprir = (qual) => depois.push((db) => db.q('update comite_prazos set cumprido_em = $3 where processo_id = $1 and tipo = $2 and cumprido_em is null', [p.id, qual, data]));
    const abrirPrazo = (qual, vence, membroId = null) => depois.push(async (db) => {
      await db.q('delete from comite_prazos where processo_id = $1 and tipo = $2 and cumprido_em is null', [p.id, qual]);
      await db.q('insert into comite_prazos (processo_id, tipo, vence, membro_id) values ($1,$2,$3,$4)', [p.id, qual, vence, membroId]);
    });
    const exigirTexto = (oque) => { if (!obs || obs.length < 5) throw new Erro(422, `Escreva ${oque}.`); };
    const ultimo = (t) => [...atos].reverse().find((a) => a.tipo === t);

    if (tipo === 'distribuicao' || tipo === 'revisor') {
      const escolhido = await membroDe(b.membro_id, { titular: true });
      const [imp] = await q('select 1 as ok from comite_impedimentos where processo_id = $1 and membro_id = $2', [p.id, escolhido.id]);
      if (imp) throw new Erro(422, 'Este membro está impedido neste processo (art. 23).');
      Object.assign(dados, { membro_id: escolhido.id, membro: escolhido.nome });
      if (tipo === 'distribuicao') {
        if (escolhido.id === p.revisor_id) throw new Erro(422, 'Relator e revisor precisam ser pessoas diferentes.');
        dados.vence = vencimento(data, PRAZOS.parecer_relator.dias);
        depois.push((db) => db.q('update comite_processos set relator_id = $2 where id = $1', [p.id, escolhido.id]));
        abrirPrazo('parecer_relator', dados.vence, escolhido.id);
        avisos.push(() => avisarMembros([escolhido.id], 'Um processo foi distribuído a você.', `/admin#/processo/${p.id}`));
      } else {
        if (escolhido.id === p.relator_id) throw new Erro(422, 'Relator e revisor precisam ser pessoas diferentes.');
        dados.vence = dia(b.vence, 'o prazo dado ao revisor');
        if (dados.vence < data) throw new Erro(422, 'O prazo do revisor não pode ser anterior à designação.');
        depois.push((db) => db.q('update comite_processos set revisor_id = $2 where id = $1', [p.id, escolhido.id]));
        abrirPrazo('revisao', dados.vence, escolhido.id);
        avisos.push(() => avisarMembros([escolhido.id], 'Você foi designado revisor de um processo.', `/admin#/processo/${p.id}`));
      }
    }
    if (tipo === 'prorrogacao') {
      const dias = Math.trunc(Number(b.dias));
      if (!(dias >= 1 && dias <= 60)) throw new Erro(422, 'Informe de 1 a 60 dias.');
      exigirTexto('a justificativa da prorrogação');
      const [aberto] = await q(`select * from comite_prazos where processo_id = $1 and tipo = 'parecer_relator' and cumprido_em is null`, [p.id]);
      if (!aberto) throw new Erro(409, 'Não há prazo de relator em aberto.');
      dados.dias = dias;
      dados.vence = vencimento(aberto.vence, dias);
      depois.push((db) => db.q('update comite_prazos set vence = $2 where id = $1', [aberto.id, dados.vence]));
    }
    if (tipo === 'notificacao' || tipo === 'recebimento') {
      if (tipo === 'notificacao') {
        dados.meio = texto(b.meio, 60);
        if (!dados.meio) throw new Erro(422, 'Informe como a notificação foi enviada.');
      }
      const recebida = tipo === 'recebimento' ? data : dia(b.recebida_em, 'a data de recebimento', { obrigatorio: false });
      if (recebida) {
        if (recebida > hoje() || (tipo === 'notificacao' && recebida < data)) throw new Erro(422, 'Confira a data de recebimento.');
        const enviada = tipo === 'notificacao' ? data : ultimo('notificacao')?.data;
        if (enviada && recebida < enviada) throw new Erro(422, 'O recebimento não pode ser anterior ao envio.');
        dados.recebida_em = recebida;
        dados.vence = vencimento(recebida, PRAZOS.defesa.dias);
        abrirPrazo('defesa', dados.vence);
      }
    }
    if (tipo === 'defesa') {
      dados.forma = ['escrita', 'oral', 'revelia'].includes(b.forma) ? b.forma : null;
      if (!dados.forma) throw new Erro(422, 'Informe se a defesa foi escrita, oral ou se houve revelia.');
      const [prazo] = await q(`select * from comite_prazos where processo_id = $1 and tipo = 'defesa' order by id desc limit 1`, [p.id]);
      if (dados.forma === 'revelia') {
        if (!prazo) throw new Erro(409, 'Registre primeiro o recebimento da notificação: sem ele o prazo não começou.');
        if (data <= prazo.vence) throw new Erro(409, `O prazo de defesa vai até ${dataCurta(prazo.vence)}. A revelia só cabe depois.`);
        if (atos.some((a) => a.tipo === 'defesa' && a.dados.forma !== 'revelia')) throw new Erro(409, 'Já há defesa registrada.');
      } else if (prazo && data > prazo.vence) {
        dados.fora_do_prazo = true;
      }
      cumprir('defesa');
    }
    if (tipo === 'termo') {
      dados.especie = b.especie === 'ajustamento' ? 'ajustamento' : 'comparecimento';
      exigirTexto('o que ficou registrado no termo');
    }
    if (tipo === 'parecer_relator') { exigirTexto('o parecer'); cumprir('parecer_relator'); }
    if (tipo === 'parecer_revisor') { exigirTexto('a análise'); cumprir('revisao'); }
    if (tipo === 'deliberacao') {
      const [r] = await q(`select * from comite_reunioes where id = $1 and situacao = 'realizada'`, [idDe(b.reuniao_id)]);
      if (!r) throw new Erro(422, 'Escolha a reunião realizada em que o Comitê deliberou.');
      if (data < r.quando.slice(0, 10)) throw new Erro(422, 'A deliberação não pode ser anterior à reunião.');
      // Vota quem está presente, desimpedido e é efetivo ou substitui um. O substituto só conta
      // depois de ter acesso ao processo: não se vota o que não se pôde ler.
      const [{ n, sem_acesso: semAcesso }] = await q(
        `select count(*) filter (where x.funcao = any($3) or a.tem)::int as n,
           count(*) filter (where not (x.funcao = any($3)) and not a.tem)::int as sem_acesso
         from comite_presencas c join comite_membros x on x.id = c.membro_id
         cross join lateral (select exists(select 1 from comite_convocados v where v.processo_id = $2 and v.membro_id = x.id)
           or exists(select 1 from comite_processos pr where pr.id = $2 and x.id in (pr.relator_id, pr.revisor_id)) as tem) a
         where c.reuniao_id = $1 and c.situacao = 'presente' and (x.funcao = any($3) or c.substituindo)
           and not exists(select 1 from comite_impedimentos i where i.processo_id = $2 and i.membro_id = x.id)`,
        [r.id, p.id, TITULARES],
      );
      const aviso = semAcesso ? ` ${semAcesso === 1 ? 'Um suplente em substituição ainda não tem acesso a este processo e não conta' : `${semAcesso} suplentes em substituição ainda não têm acesso a este processo e não contam`}: a presidência libera na aba Quem acessa.` : '';
      if (n < QUORUM) throw new Erro(409, `Sem quórum para este processo: ${n} membro(s) em condições de votar, e são necessários ${QUORUM} (art. 4º, § 2º).${aviso}`);
      const votos = { procedente: Math.trunc(Number(b.procedente)) || 0, improcedente: Math.trunc(Number(b.improcedente)) || 0, abstencao: Math.trunc(Number(b.abstencao)) || 0 };
      if (Object.values(votos).some((v) => v < 0) || votos.procedente + votos.improcedente + votos.abstencao > n || votos.procedente + votos.improcedente < 1) {
        throw new Erro(422, `Confira os votos: há ${n} membro(s) em condições de votar.${aviso}`);
      }
      const resultado = apurar({ ...votos, qualidade: b.qualidade });
      if (!resultado) throw new Erro(422, 'Houve empate: informe o voto de qualidade do presidente (art. 16, § 1º).');
      const penas = [...new Set(lista(b.penalidades).concat(typeof b.penalidades === 'string' ? [b.penalidades] : []))].filter((x) => PENALIDADES[x]);
      if (resultado === 'procedente' && !penas.length) throw new Erro(422, 'Reclamação procedente: marque ao menos uma penalidade a sugerir.');
      if (resultado === 'improcedente' && penas.length) throw new Erro(422, 'Reclamação improcedente não leva penalidade.');
      if (penas.includes('multa')) {
        dados.multa = Math.trunc(Number(b.multa));
        if (!(dados.multa >= 1 && dados.multa <= 12)) throw new Erro(422, 'A multa vai de 1 a 12 contribuições sociais.');
      }
      if (penas.includes('afastamento')) {
        dados.anos = Math.trunc(Number(b.anos));
        if (!(dados.anos >= 2 && dados.anos <= 20)) throw new Erro(422, 'O afastamento é de no mínimo 2 anos.');
      }
      exigirTexto('a fundamentação da decisão');
      Object.assign(dados, { reuniao_id: r.id, reuniao: r.quando, votantes: n, votos, resultado, penalidades: penas });
      if (votos.procedente === votos.improcedente) dados.qualidade = b.qualidade;
      depois.push((db) => db.q('update comite_processos set resultado = $2 where id = $1', [p.id, resultado]));
      cumprir('parecer_relator'); cumprir('revisao'); cumprir('defesa');
    }
    if (tipo === 'decisao') {
      exigirTexto('o que a Diretoria decidiu');
      const parte = dia(b.ciencia_em, 'o dia em que a parte tomou ciência');
      if (parte > hoje() || parte < data) throw new Erro(422, 'A ciência não pode ser anterior à decisão nem futura.');
      dados.ciencia_em = parte;
      dados.vence = vencimento(parte, PRAZOS.recurso.dias);
      abrirPrazo('recurso', dados.vence);
    }
    if (tipo === 'recurso') {
      // Art. 25, § 1º: exclusão é apreciada pela Assembleia Geral.
      const exclusao = ultimo('deliberacao')?.dados.penalidades?.includes('exclusao');
      dados.orgao = exclusao ? 'Assembleia Geral' : 'Diretoria Plena';
      const [prazo] = await q(`select * from comite_prazos where processo_id = $1 and tipo = 'recurso' order by id desc limit 1`, [p.id]);
      if (prazo && data > prazo.vence) dados.fora_do_prazo = true;
      cumprir('recurso');
    }
    if (tipo === 'julgamento') exigirTexto('o resultado do recurso');
    if (tipo === 'encerramento') {
      exigirTexto('o motivo do encerramento');
      depois.push((db) => db.q('update comite_prazos set cumprido_em = $2 where processo_id = $1 and cumprido_em is null', [p.id, data]));
    }
    if (tipo === 'anotacao') exigirTexto('o andamento');

    await tx(async (db) => {
      if (autuarJunto) {
        await db.q('insert into comite_atos (processo_id, tipo, data, texto, dados, autor_id, autor_nome) values ($1,$2,$3,$4,$5,$6,$7)',
          [p.id, 'autuacao', data, null, '{}', req.usuario.id, req.usuario.nome]);
        await anotar(req, `registrou: ${ATOS.autuacao.nome}`, p.numero, db);
      }
      await db.q('insert into comite_atos (processo_id, tipo, data, texto, dados, autor_id, autor_nome) values ($1,$2,$3,$4,$5,$6,$7)',
        [p.id, tipo, data, obs, JSON.stringify(dados), req.usuario.id, req.usuario.nome]);
      await db.q('update comite_processos set fase = $2 where id = $1', [p.id, faseDepois(p.fase, tipo)]);
      for (const gravar of depois) await gravar(db);
      await anotar(req, `registrou: ${ATOS[tipo].nome}`, p.numero, db);
    });
    for (const f of avisos) await f();
    res.json({ ok: true });
  });

  // Art. 23: membro envolvido fica fora de tudo que for daquele processo.
  app.post('/api/comite/processos/:id/impedimentos', membro('preside'), async (req, res) => {
    const p = await processoDe(req.params.id, req.membro);
    const alvo = await membroDe(req.body?.membro_id);
    if (req.body?.retirar === true) {
      await q('delete from comite_impedimentos where processo_id = $1 and membro_id = $2', [p.id, alvo.id]);
      await anotar(req, `retirou impedimento de ${alvo.nome}`, p.numero);
      return res.json({ ok: true });
    }
    if (alvo.id === req.membro.id) throw new Erro(422, 'Para se declarar impedido, peça ao Vice-Presidente que registre.');
    const motivo = texto(req.body?.motivo, 300);
    if (motivo.length < 5) throw new Erro(422, 'Escreva o motivo do impedimento.');
    await tx(async (db) => {
      await db.q(
        `insert into comite_impedimentos (processo_id, membro_id, motivo, registrado_por) values ($1,$2,$3,$4)
         on conflict (processo_id, membro_id) do update set motivo = excluded.motivo`,
        [p.id, alvo.id, motivo, req.usuario.nome],
      );
      await db.q('delete from comite_convocados where processo_id = $1 and membro_id = $2', [p.id, alvo.id]);
      await db.q('delete from comite_prazos where processo_id = $1 and membro_id = $2 and cumprido_em is null', [p.id, alvo.id]);
      await db.q('update comite_processos set relator_id = nullif(relator_id, $2), revisor_id = nullif(revisor_id, $2) where id = $1', [p.id, alvo.id]);
      await anotar(req, `registrou impedimento de ${alvo.nome}`, p.numero, db);
    });
    res.json({ ok: true });
  });
  app.post('/api/comite/processos/:id/convocados', membro('preside'), async (req, res) => {
    const p = await processoDe(req.params.id, req.membro);
    const alvo = await membroDe(req.body?.membro_id);
    if (veTudo(alvo)) throw new Erro(422, 'Este membro já tem acesso.');
    if (req.body?.retirar === true) await q('delete from comite_convocados where processo_id = $1 and membro_id = $2', [p.id, alvo.id]);
    else {
      if ((await q('select 1 as ok from comite_impedimentos where processo_id = $1 and membro_id = $2', [p.id, alvo.id])).length) throw new Erro(422, 'Este membro está impedido neste processo.');
      await q('insert into comite_convocados (processo_id, membro_id) values ($1,$2) on conflict do nothing', [p.id, alvo.id]);
      await avisarMembros([alvo.id], 'Você foi incluído em um processo.', `/admin#/processo/${p.id}`);
    }
    await anotar(req, `${req.body?.retirar === true ? 'retirou o acesso de' : 'deu acesso a'} ${alvo.nome}`, p.numero);
    res.json({ ok: true });
  });

  // ---------- Demandas ----------
  const SITUACOES = { aberta: 'Aberta', analise: 'Em análise', concluida: 'Concluída', cancelada: 'Cancelada' };
  const PARECERES = { favoravel: 'Favorável', desfavoravel: 'Desfavorável', orientacao: 'Orientação' };
  // Só o pedido de filiação vai a voto (decisão do sindicato), e por isso todos os membros o enxergam.
  const VOTAVEIS = ['filiacao'];
  const VOTOS = { sim: 'Aprovo', nao: 'Não aprovo', abstencao: 'Abstenção' };
  const encerradaDemanda = (d) => ['concluida', 'cancelada'].includes(d.situacao);
  const podeAnalisar = (m, d) => secretaria(m) || preside(m) || d.responsavel_id === m.id;
  async function demandaDe(id, m) {
    const [d] = await q('select * from comite_demandas where id = $1 and ($3 or responsavel_id = $2 or tipo = any($4))', [idDe(id), m.id, veTudo(m), VOTAVEIS]);
    if (!d) throw new Erro(404, 'Demanda não encontrada.');
    return d;
  }
  function lerDocumento(valor) {
    const documento = soDigitos(valor);
    if (!documento) return null;
    if (!(documento.length === 14 ? cnpjValido(documento) : cpfValido(documento))) throw new Erro(422, 'CPF ou CNPJ inválido: confira os números.');
    return documento;
  }
  const demandaPronta = (d, todos) => ({
    ...d, receita: json(d.receita, null), tipo_nome: TIPOS_DE_DEMANDA[d.tipo], situacao_nome: SITUACOES[d.situacao], parecer_nome: PARECERES[d.parecer] || null,
    responsavel: todos.find((x) => x.id === d.responsavel_id)?.nome || null,
    atrasada: Boolean(d.prazo && d.prazo < hoje() && ['aberta', 'analise'].includes(d.situacao)),
  });
  app.get('/api/comite/demandas', membro(), async (req, res) => {
    const todos = await membros();
    const linhas = await q(`select d.*, (d.votacao = 'aberta' and not exists(select 1 from comite_demanda_votos v where v.demanda_id = d.id and v.membro_id = $1)) as falta_eu
      from comite_demandas d where $2 or d.responsavel_id = $1 or d.tipo = any($3)
      order by (d.situacao in ('aberta','analise')) desc, d.prazo nulls last, d.id desc`, [req.membro.id, veTudo(req.membro), VOTAVEIS]);
    res.json({
      pode_criar: secretaria(req.membro), tipos: TIPOS_DE_DEMANDA,
      efetivos: todos.filter((x) => x.ativo && x.usuario_ativo).map((x) => ({ id: x.id, nome: x.nome })),
      demandas: linhas.map((d) => demandaPronta(d, todos)),
    });
  });
  app.post('/api/comite/demandas', membro('secretaria'), async (req, res) => {
    const b = req.body ?? {};
    if (!TIPOS_DE_DEMANDA[b.tipo]) throw new Erro(422, 'Escolha o tipo da demanda.');
    const solicitante = texto(b.solicitante, 160);
    const assunto = texto(b.assunto, 160);
    if (solicitante.length < 3) throw new Erro(422, 'Informe quem pediu.');
    if (assunto.length < 5) throw new Erro(422, 'Resuma o assunto.');
    const recebida = passado(b.recebida_em || hoje(), 'a data de recebimento');
    const prazo = dia(b.prazo, 'o prazo', { obrigatorio: false });
    const responsavel = b.responsavel_id ? await membroDe(b.responsavel_id) : null;
    const documento = lerDocumento(b.documento);
    // A consulta na Receita não impede a abertura: se falhar, dá para consultar depois.
    const receita = documento?.length === 14 ? await consultarCnpj(documento).catch(() => null) : null;
    const ano = Number(recebida.slice(0, 4));
    const nova = await tx(async (db) => {
      await travarNumeracao(db);
      const [{ seq }] = await db.q('select coalesce(max(seq), 0) + 1 as seq from comite_demandas where ano = $1', [ano]);
      const numero = numeroDe('DEM', seq, ano);
      const [d] = await db.q(
        `insert into comite_demandas (numero, ano, seq, tipo, solicitante, assunto, descricao, recebida_em, prazo, responsavel_id, criado_por, documento, receita)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id, numero`,
        [numero, ano, seq, b.tipo, solicitante, assunto, longo(b.descricao) || null, recebida, prazo, responsavel?.id || null, req.usuario.id, documento, receita && JSON.stringify(receita)],
      );
      await anotar(req, 'abriu demanda', numero, db);
      return d;
    });
    if (responsavel) await avisarMembros([responsavel.id], 'Uma demanda foi passada a você.', `/admin#/demanda/${nova.id}`);
    res.json(nova);
  });
  // Informa ou atualiza o CNPJ de quem pediu, com os dados da Receita.
  app.post('/api/comite/demandas/:id/receita', membro('secretaria'), async (req, res) => {
    const d = await demandaDe(req.params.id, req.membro);
    if (encerradaDemanda(d)) throw new Erro(409, 'A demanda já foi encerrada.');
    const documento = lerDocumento(req.body?.documento || d.documento);
    if (!documento) throw new Erro(422, 'Informe o CPF ou CNPJ.');
    const receita = documento.length === 14 ? await consultarCnpj(documento) : null;
    await q('update comite_demandas set documento = $2, receita = $3 where id = $1', [d.id, documento, receita && JSON.stringify(receita)]);
    await anotar(req, 'atualizou o CPF/CNPJ do pedido', d.numero);
    res.json({ ok: true });
  });
  app.get('/api/comite/demandas/:id', membro(), async (req, res) => {
    const m = req.membro;
    const d = await demandaDe(req.params.id, m);
    const todos = await membros();
    await anotar(req, 'abriu a demanda', d.numero);
    const NOMES = { anotacao: 'Andamento', atribuicao: 'Responsável e prazo', parecer: 'Parecer', cancelamento: 'Cancelamento', analise: 'Análise de documento', votacao: 'Votação' };
    res.json({
      ...demandaPronta(d, todos),
      ...(VOTAVEIS.includes(d.tipo) ? { voto: await quadroDeVotos(d, m) } : {}),
      atos: (await atosDe('demanda_id', d.id)).map((a) => ({ ...a, nome: NOMES[a.tipo] || a.nome })),
      documentos: await q(`${DOCS} where demanda_id = $1 order by peca`, [d.id]),
      efetivos: todos.filter((x) => x.ativo && x.usuario_ativo).map((x) => ({ id: x.id, nome: x.nome })),
      pode: { secretaria: secretaria(m), parecer: preside(m), anotar: veTudo(m) || d.responsavel_id === m.id, analisar: !encerradaDemanda(d) && podeAnalisar(m, d) },
    });
  });
  app.post('/api/comite/demandas/:id/atos', membro(), async (req, res) => {
    const m = req.membro;
    const d = await demandaDe(req.params.id, m);
    const b = req.body ?? {};
    const tipo = String(b.tipo ?? '');
    const encerrada = ['concluida', 'cancelada'].includes(d.situacao);
    const pode = {
      anotacao: veTudo(m) || d.responsavel_id === m.id,
      atribuicao: secretaria(m) && !encerrada,
      parecer: preside(m) && !encerrada,
      cancelamento: secretaria(m) && !encerrada,
    }[tipo];
    if (!pode) throw new Erro(403, 'Este registro não cabe agora ou não é da sua função.');
    let obs = longo(b.texto) || null;
    const dados = {};
    let mudar = null;
    let avisar = null;
    if (tipo !== 'atribuicao' && (!obs || obs.length < 5)) throw new Erro(422, 'Escreva o texto.');
    if (tipo === 'atribuicao') {
      const alvo = await membroDe(b.responsavel_id);
      const prazo = dia(b.prazo, 'o prazo', { obrigatorio: false });
      Object.assign(dados, { responsavel: alvo.nome, prazo });
      mudar = ['update comite_demandas set responsavel_id = $2, prazo = $3, situacao = $4 where id = $1', [d.id, alvo.id, prazo, 'analise']];
      avisar = alvo.id;
    }
    if (tipo === 'parecer') {
      if (VOTAVEIS.includes(d.tipo) && d.votacao !== 'encerrada') throw new Erro(409, 'Este pedido vai a voto: encerre a votação antes do parecer.');
      if (!PARECERES[b.parecer]) throw new Erro(422, 'Escolha o sentido do parecer.');
      dados.parecer = PARECERES[b.parecer];
      mudar = [`update comite_demandas set parecer = $2, parecer_texto = $3, situacao = 'concluida', concluida_em = $4 where id = $1`, [d.id, b.parecer, obs, hoje()]];
    }
    if (tipo === 'cancelamento') mudar = [`update comite_demandas set situacao = 'cancelada', concluida_em = $2 where id = $1`, [d.id, hoje()]];
    await tx(async (db) => {
      await db.q('insert into comite_atos (demanda_id, tipo, data, texto, dados, autor_id, autor_nome) values ($1,$2,$3,$4,$5,$6,$7)',
        [d.id, tipo, hoje(), obs, JSON.stringify(dados), req.usuario.id, req.usuario.nome]);
      if (mudar) await db.q(...mudar);
      await anotar(req, `registrou: ${tipo}`, d.numero, db);
    });
    if (avisar) await avisarMembros([avisar], 'Uma demanda foi passada a você.', `/admin#/demanda/${d.id}`);
    res.json({ ok: true });
  });

  // ---------- Votação da demanda ----------
  async function quadroDeVotos(d, m) {
    const votos = await q(
      `select membro_id, voto, comentario, nome, funcao, votado_em from comite_demanda_votos where demanda_id = $1
       order by array_position(array['presidente','vice','secretario','conselheiro','suplente','juridico'], funcao), nome`,
      [d.id],
    );
    // O consultor jurídico não vota (art. 4º, § 1º).
    const eleitores = (await ativos()).filter((x) => x.funcao !== 'juridico');
    const contar = (v) => votos.filter((x) => x.voto === v).length;
    const analises = await q('select analise from comite_documentos where demanda_id = $1', [d.id]);
    const semAnalise = analises.filter((x) => !x.analise).length;
    const impede = !analises.length ? 'Anexe os documentos do pedido.' : semAnalise ? `Falta analisar ${semAnalise === 1 ? '1 documento' : `${semAnalise} documentos`}.` : null;
    return {
      situacao: d.votacao, opcoes: VOTOS, impede,
      pendencias: analises.filter((x) => x.analise === 'pendencia').length,
      apuracao: { sim: contar('sim'), nao: contar('nao'), abstencao: contar('abstencao'), efetivos: votos.filter((x) => TITULARES.includes(x.funcao)).length, total: eleitores.length },
      votos: votos.map((x) => ({ ...x, funcao_nome: FUNCOES[x.funcao] })),
      faltam: eleitores.filter((x) => !votos.some((v) => v.membro_id === x.id)).map((x) => ({ nome: x.nome, funcao_nome: FUNCOES[x.funcao], acesso: Boolean(x.usuario_id) })),
      meu: votos.find((x) => x.membro_id === m.id) || null,
      pode: {
        votar: d.votacao === 'aberta' && !encerradaDemanda(d) && m.funcao !== 'juridico', conduzir: !encerradaDemanda(d) && (secretaria(m) || preside(m)),
        relatorio: d.votacao === 'encerrada' && (secretaria(m) || preside(m)),
      },
    };
  }
  const registrarNaDemanda = (db, req, demandaId, tipo, texto_, dados = {}) =>
    db.q('insert into comite_atos (demanda_id, tipo, data, texto, dados, autor_id, autor_nome) values ($1,$2,$3,$4,$5,$6,$7)',
      [demandaId, tipo, hoje(), texto_, JSON.stringify(dados), req.usuario.id, req.usuario.nome]);

  app.post('/api/comite/demandas/:id/votacao', membro(), async (req, res) => {
    const m = req.membro;
    const d = await demandaDe(req.params.id, m);
    if (!VOTAVEIS.includes(d.tipo)) throw new Erro(409, 'Só pedido de filiação vai a voto.');
    if (!(secretaria(m) || preside(m))) throw new Erro(403, 'Quem abre e encerra a votação é a secretaria ou a presidência.');
    if (encerradaDemanda(d)) throw new Erro(409, 'A demanda já foi encerrada.');
    const quadro = await quadroDeVotos(d, m);
    const abrir = req.body?.abrir === true;
    if (abrir && d.votacao === 'aberta') throw new Erro(409, 'A votação já está aberta.');
    if (abrir && quadro.impede) throw new Erro(409, quadro.impede);
    if (!abrir && d.votacao !== 'aberta') throw new Erro(409, 'Não há votação aberta.');
    const { sim, nao, abstencao } = quadro.apuracao;
    await tx(async (db) => {
      await db.q(`update comite_demandas set votacao = $2, situacao = 'analise' where id = $1`, [d.id, abrir ? 'aberta' : 'encerrada']);
      // Ao encerrar, fica guardado quem tinha direito a voto e não votou (o relatório não muda se a composição mudar).
      await registrarNaDemanda(db, req, d.id, 'votacao', abrir ? 'Votação aberta aos membros.' : `Votação encerrada: ${sim} pela aprovação, ${nao} contra, ${abstencao} em abstenção.`,
        abrir ? {} : { naoVotaram: quadro.faltam.map(({ nome, funcao_nome }) => ({ nome, funcao_nome })) });
      await anotar(req, abrir ? 'abriu a votação' : 'encerrou a votação', d.numero, db);
    });
    if (abrir) await avisarMembros((await ativos()).map((x) => x.id), 'Há uma votação aguardando o seu voto.', `/admin#/demanda/${d.id}`);
    res.json({ ok: true });
  });
  // Cada um vota com o próprio acesso; a votação é aberta (todos veem quem votou em quê).
  app.post('/api/comite/demandas/:id/voto', membro(), async (req, res) => {
    const m = req.membro;
    const d = await demandaDe(req.params.id, m);
    if (d.votacao !== 'aberta' || encerradaDemanda(d)) throw new Erro(409, 'Esta votação não está aberta.');
    if (m.funcao === 'juridico') throw new Erro(403, 'O consultor jurídico não vota.');
    const voto = String(req.body?.voto ?? '');
    if (!VOTOS[voto]) throw new Erro(422, 'Escolha o seu voto.');
    const comentario = longo(req.body?.comentario, 1000) || null;
    if (voto === 'nao' && (!comentario || comentario.length < 5)) throw new Erro(422, 'Ao não aprovar, escreva o motivo.');
    await tx(async (db) => {
      await db.q(
        `insert into comite_demanda_votos (demanda_id, membro_id, voto, comentario, nome, funcao) values ($1,$2,$3,$4,$5,$6)
         on conflict (demanda_id, membro_id) do update set voto = excluded.voto, comentario = excluded.comentario, votado_em = now()`,
        [d.id, m.id, voto, comentario, m.nome, m.funcao],
      );
      await anotar(req, `votou (${VOTOS[voto]})`, d.numero, db);
    });
    res.json({ ok: true });
  });
  // Relatório da votação, para a Diretoria anexar ao processo do pedido.
  app.get('/api/comite/demandas/:id/relatorio.pdf', arquivo(), async (req, res) => {
    const m = req.membro;
    const d = await demandaDe(req.params.id, m);
    if (!VOTAVEIS.includes(d.tipo)) throw new Erro(409, 'Só pedido de filiação tem relatório de votação.');
    if (!(secretaria(m) || preside(m))) throw new Erro(403, 'O relatório é gerado pela secretaria ou pela presidência.');
    if (d.votacao !== 'encerrada') throw new Erro(409, 'O relatório sai depois de encerrada a votação.');
    const todos = await membros();
    const atos = await atosDe('demanda_id', d.id);
    const ultimo = (filtro) => atos.filter(filtro).pop();
    const abertura = ultimo((a) => a.tipo === 'votacao' && a.texto.startsWith('Votação aberta'));
    const fim = ultimo((a) => a.tipo === 'votacao' && a.texto.startsWith('Votação encerrada'));
    const quadro = await quadroDeVotos(d, m);
    const documentos = (await q(`${DOCS} where demanda_id = $1 order by peca`, [d.id]))
      .map((x) => ({ ...x, depois: new Date(x.criado_em) > new Date(fim.criado_em) }));
    const assinam = ['presidente', 'secretario'].map((funcao) => ({ funcao_nome: FUNCOES[funcao], nome: todos.find((x) => x.ativo && x.funcao === funcao)?.nome || null }));
    const pdf = await desenharRelatorio({
      demanda: { ...demandaPronta(d, todos), parecer_por: ultimo((a) => a.tipo === 'parecer')?.autor_nome || null },
      documentos,
      votos: quadro.votos.map((v) => ({ ...v, voto_nome: VOTOS[v.voto] })),
      naoVotaram: fim.dados.naoVotaram || quadro.faltam,
      votacao: { aberta: abertura?.criado_em, encerrada: fim.criado_em, apuracao: quadro.apuracao, hoje: hoje() },
      efetivos: quadro.apuracao.efetivos, assinam, geradoPor: req.usuario.nome,
    });
    await anotar(req, 'gerou o relatório para a Diretoria', d.numero);
    const nome = `Relatorio-${d.numero.replace('/', '-')}.pdf`;
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `${req.query.baixar === '1' ? 'attachment' : 'inline'}; filename="${nome}"` });
    res.send(pdf);
  });
  // Conferência de cada documento anexado ao pedido.
  app.post('/api/comite/documentos/:id/analise', membro(), async (req, res) => {
    const [doc] = await q('select id, nome, demanda_id from comite_documentos where id = $1', [idDe(req.params.id)]);
    if (!doc?.demanda_id) throw new Erro(404, 'Documento de demanda não encontrado.');
    const d = await demandaDe(doc.demanda_id, req.membro);
    if (encerradaDemanda(d)) throw new Erro(409, 'A demanda já foi encerrada.');
    if (!podeAnalisar(req.membro, d)) throw new Erro(403, 'A análise é da secretaria, da presidência ou do responsável pela demanda.');
    const situacao = ['ok', 'pendencia'].includes(req.body?.situacao) ? req.body.situacao : null;
    if (!situacao) throw new Erro(422, 'Diga se o documento está certo ou tem pendência.');
    const obs = longo(req.body?.obs, 500) || null;
    if (situacao === 'pendencia' && (!obs || obs.length < 5)) throw new Erro(422, 'Escreva qual é a pendência.');
    await tx(async (db) => {
      await db.q('update comite_documentos set analise = $2, analise_obs = $3, analisado_por = $4, analisado_em = now() where id = $1', [doc.id, situacao, obs, req.membro.nome]);
      await registrarNaDemanda(db, req, d.id, 'analise', `${doc.nome}: ${situacao === 'ok' ? 'está certo' : 'com pendência'}${obs ? `. ${obs}` : '.'}`);
      await anotar(req, `analisou documento (${situacao === 'ok' ? 'certo' : 'pendência'})`, d.numero, db);
    });
    res.json({ ok: true });
  });

  // ---------- Documentos ----------
  // O que a pessoa pode ver ou anexar, conforme o "dono" do documento.
  async function dono(m, { processo, demanda, ata }) {
    if (processo) {
      const p = await processoDe(processo, m);
      return { coluna: 'processo_id', id: p.id, alvo: p.numero, anexar: true };
    }
    if (demanda) {
      const d = await demandaDe(demanda, m);
      return { coluna: 'demanda_id', id: d.id, alvo: d.numero, anexar: veTudo(m) || d.responsavel_id === m.id };
    }
    if (ata) {
      const a = await ataDe(ata, m);
      return { coluna: 'ata_id', id: a.id, alvo: a.numero, anexar: secretaria(m) };
    }
    // Sem dono: arquivo geral do Comitê (regimento, ofícios), aberto a todos os membros.
    return { coluna: null, id: null, alvo: 'Arquivo do Comitê', anexar: secretaria(m) };
  }
  const GERAL = 'processo_id is null and demanda_id is null and ata_id is null';
  function lerArquivo(req) {
    const nome = texto(req.query.nome, 150).replace(/[\\/"\r\n]/g, '-');
    const tipo = ARQUIVOS[nome.toLowerCase().split('.').pop()];
    if (!nome.includes('.') || !tipo) throw new Erro(422, 'Anexe PDF, imagem, Word, Excel, áudio ou e-mail salvo.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro(422, 'Arquivo vazio.');
    return { nome, tipo, tamanho: req.body.length, sha256: crypto.createHash('sha256').update(req.body).digest('hex'), conteudo: req.body };
  }
  app.get('/api/comite/arquivo', membro(), async (req, res) => {
    res.json({ pode_anexar: secretaria(req.membro), documentos: await q(`${DOCS} where ${GERAL} order by peca desc`) });
  });
  // Só o arquivo geral permite retirar; peça de processo, demanda ou ata não se apaga.
  app.delete('/api/comite/arquivo/:id', membro('secretaria'), async (req, res) => {
    const [doc] = await q(`delete from comite_documentos where id = $1 and ${GERAL} returning nome`, [idDe(req.params.id)]);
    if (!doc) throw new Erro(404, 'Documento não encontrado no arquivo geral.');
    await anotar(req, `retirou do arquivo: ${doc.nome}`, 'Arquivo do Comitê');
    res.json({ ok: true });
  });
  app.post('/api/comite/documentos', membro(), express.raw({ type: 'application/octet-stream', limit: ARQUIVO_MAXIMO }), async (req, res) => {
    const d = await dono(req.membro, req.query);
    if (!d.anexar) throw new Erro(403, 'Você não pode anexar aqui.');
    const a = lerArquivo(req);
    await tx(async (db) => {
      await travarNumeracao(db);
      const [{ peca }] = d.coluna
        ? await db.q(`select coalesce(max(peca), 0) + 1 as peca from comite_documentos where ${d.coluna} = $1`, [d.id])
        : await db.q(`select coalesce(max(peca), 0) + 1 as peca from comite_documentos where ${GERAL}`);
      await db.q(`insert into comite_documentos (${d.coluna || 'processo_id'}, peca, nome, tipo, tamanho, sha256, conteudo, autor_nome) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [d.id, peca, a.nome, a.tipo, a.tamanho, a.sha256, a.conteudo, req.usuario.nome]);
      await anotar(req, `anexou a peça ${peca}`, d.alvo, db);
    });
    res.json({ ok: true });
  });
  // Com ?ver=1 o arquivo abre no leitor do portal; sem isso, é baixado. As duas coisas ficam no registro.
  // O áudio chega em pedaços (o iPhone exige), por isso a abertura entra no registro uma vez a cada 10 minutos.
  const abertos = new Map();
  app.get('/api/comite/documentos/:id', arquivo(), async (req, res) => {
    const [doc] = await q('select id, peca, nome, tipo, tamanho, processo_id, demanda_id, ata_id from comite_documentos where id = $1', [idDe(req.params.id)]);
    if (!doc) throw new Erro(404, 'Documento não encontrado.');
    const d = await dono(req.membro, { processo: doc.processo_id, demanda: doc.demanda_id, ata: doc.ata_id });
    const ler = req.query.ver === '1' && LEGIVEIS.has(doc.nome.toLowerCase().split('.').pop());
    if (!ler && req.soNaSede) throw new Erro(403, 'Com os documentos só na sede, este arquivo não é baixado. Peça à secretaria uma versão em PDF.');
    if (!ler) await anotar(req, `baixou a peça ${doc.peca}`, d.alvo);
    else {
      const chave = `${req.usuario.id}|${doc.id}`;
      if (!(Date.now() - abertos.get(chave) < 10 * 60_000)) {
        abertos.set(chave, Date.now());
        await anotar(req, `abriu a peça ${doc.peca}`, d.alvo);
      }
    }
    res.set({
      'Content-Type': doc.tipo, 'Accept-Ranges': 'bytes',
      'Content-Disposition': `${ler ? 'inline' : 'attachment'}; filename="${doc.nome.normalize('NFD').replace(/[^\w. ()-]/g, '')}"; filename*=UTF-8''${encodeURIComponent(doc.nome)}`,
    });
    const pedido = ler ? req.range(doc.tamanho) : undefined;
    if (pedido === -1) return res.status(416).set('Content-Range', `bytes */${doc.tamanho}`).end();
    const faixa = Array.isArray(pedido) && pedido.type === 'bytes' && pedido.length === 1 ? pedido[0] : null;
    const [{ parte }] = faixa
      ? await q('select substring(conteudo from $2::int for $3::int) as parte from comite_documentos where id = $1', [doc.id, faixa.start + 1, faixa.end - faixa.start + 1])
      : await q('select conteudo as parte from comite_documentos where id = $1', [doc.id]);
    if (faixa) res.status(206).set('Content-Range', `bytes ${faixa.start}-${faixa.end}/${doc.tamanho}`);
    res.set('Content-Length', String(parte.length));
    res.end(Buffer.from(parte));
  });
  app.get('/api/comite/registro', membro('secretaria'), async (req, res) => {
    // Sempre de um processo por vez: um registro geral mostraria os processos em que a pessoa está impedida.
    const [p] = await visiveis(req.membro, 'and p.numero = $3', [texto(req.query.alvo, 60)]);
    if (!p) throw new Erro(404, 'Processo não encontrado.');
    res.json(await q('select nome, acao, criado_em from comite_registro where alvo = $1 order by id desc limit 100', [p.numero]));
  });

  // ---------- Agenda e reuniões ----------
  const convocadoEm = async (reuniaoId, membroId) =>
    Boolean((await q('select 1 as ok from comite_presencas where reuniao_id = $1 and membro_id = $2', [reuniaoId, membroId])).length);
  async function reuniaoDe(id) {
    const [r] = await q('select * from comite_reunioes where id = $1', [idDe(id)]);
    if (!r) throw new Erro(404, 'Reunião não encontrada.');
    return r;
  }
  app.get('/api/comite/agenda', membro(), async (req, res) => {
    const m = req.membro;
    const linhas = await q('select * from comite_reunioes order by quando desc limit 100');
    const atas = await q('select id, reuniao_id, numero, situacao from comite_atas');
    const reunioes = [];
    for (const r of linhas) {
      const pauta = await pautaPara(m, r, await convocadoEm(r.id, m.id));
      reunioes.push({ id: r.id, tipo: r.tipo, quando: r.quando, local: r.local, hibrida: r.hibrida, situacao: r.situacao, itens: pauta?.length ?? null, ata: atas.find((a) => a.reuniao_id === r.id) || null });
    }
    const processos = await visiveis(m);
    const prazos = processos.length
      ? (await q('select * from comite_prazos where processo_id = any($1) and cumprido_em is null order by vence', [processos.map((p) => p.id)]))
        .map((x) => ({ ...prazoPronto(x), processo: processos.find((p) => p.id === x.processo_id).numero }))
      : [];
    res.json({
      pode_criar: secretaria(m), reunioes, prazos, google: secretaria(m) ? await situacaoDoConvite() : null,
    });
  });

  const pautaDe = (v) => String(v ?? '').split('\n').map((l) => texto(l, 300)).filter(Boolean).slice(0, 40);
  async function lerReuniao(b) {
    const d = {
      tipo: b.tipo === 'extraordinaria' ? 'extraordinaria' : 'ordinaria',
      quando: momento(b.quando, 'a reunião'),
      local: texto(b.local, 160),
      pauta: JSON.stringify(pautaDe(b.pauta)),
      convidados: texto(b.convidados, 300) || null,
      hibrida: b.hibrida === true || b.hibrida === 'on',
    };
    if (d.local.length < 3) throw new Erro(422, 'Informe o local.');
    // Sala criada à mão: só endereço do Google Meet.
    const sala = texto(b.meet_link, 120).split('?')[0].replace(/\/$/, '');
    if (d.hibrida && sala && !MEET.test(sala)) throw new Erro(422, 'O link da sala precisa ser como https://meet.google.com/abc-defg-hij');
    d.meet_link = d.hibrida ? sala || null : null;
    return d;
  }
  app.post('/api/comite/reunioes', membro('secretaria'), async (req, res) => {
    const d = await lerReuniao(req.body ?? {});
    // A convocação vai sempre para todos os membros ativos, efetivos e suplentes.
    const ids = (await ativos()).map((x) => x.id);
    const nova = await tx(async (db) => {
      const [r] = await db.q('insert into comite_reunioes (tipo, quando, local, pauta, convidados, criado_por, hibrida, meet_link) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id',
        [d.tipo, d.quando, d.local, d.pauta, d.convidados, req.usuario.id, d.hibrida, d.meet_link]);
      for (const id of ids) await db.q('insert into comite_presencas (reuniao_id, membro_id) values ($1,$2)', [r.id, id]);
      await anotar(req, 'convocou reunião', dataCurta(d.quando), db);
      return r;
    });
    // Híbrida com a agenda ligada: o Google cria a sala e envia o convite na hora. Se falhar, a reunião fica convocada.
    const envio = d.hibrida && agendaLigada() ? await enviarConvite(req, nova.id) : null;
    await avisarMembros(ids.filter((i) => i !== req.membro.id), `Reunião ${d.hibrida ? 'híbrida ' : ''}convocada para ${dataCurta(d.quando)} às ${d.quando.slice(11, 16)}. Confirme a sua presença.`, `/admin#/reuniao/${nova.id}`);
    res.json({ ...nova, convite: envio });
  });
  // O convite leva dia, hora, local e, na híbrida, a sala do Meet. A pauta é sigilosa e fica no portal.
  const TITULO_CONVITE = 'Reunião do Comitê de Ética do SINCOR-GO';
  const emailDe = (x) => x.contato_email || x.email || null;
  const fimDe = (quando) => {
    const [h, min] = quando.slice(11, 16).split(':').map(Number);
    return `${quando.slice(0, 10)}T${String(Math.min(h + 2, 23)).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };
  const mensagemDe = (r) => [
    'Convocação · Comitê de Ética do SINCOR-GO', '',
    `Reunião ${r.tipo === 'ordinaria' ? 'ordinária' : 'extraordinária'}${r.hibrida ? ' híbrida' : ''} em ${dataCurta(r.quando)} às ${r.quando.slice(11, 16)}.`,
    `Local: ${r.local}.`,
    ...(r.hibrida ? [r.meet_link ? `Participação a distância pelo Google Meet: ${r.meet_link}` : 'Participação a distância pelo Google Meet (o link vai no convite da agenda).'] : []),
    '', 'Sessão fechada e confidencial. Por favor, confirme a sua presença.',
  ].join('\n');
  const paraConvidar = async (reuniaoId) => {
    const chamados = (await q('select membro_id from comite_presencas where reuniao_id = $1', [reuniaoId])).map((c) => c.membro_id);
    return (await ativos()).filter((x) => chamados.includes(x.id));
  };
  async function situacaoDoConvite() {
    const todos = await ativos();
    return { ligada: agendaLigada(), com_email: todos.filter(emailDe).length, sem_email: todos.filter((x) => !emailDe(x)).map((x) => x.nome) };
  }
  // Cria (ou atualiza) o evento no Google, que manda o convite a quem tem e-mail cadastrado.
  async function enviarConvite(req, reuniaoId) {
    const r = await reuniaoDe(reuniaoId);
    const lista = await paraConvidar(r.id);
    const emails = [...new Set(lista.map(emailDe).filter(Boolean).map((e) => e.toLowerCase()))];
    const sem_email = lista.filter((x) => !emailDe(x)).map((x) => x.nome);
    const chave = r.google_chave || crypto.randomUUID();
    try {
      if (!emails.length) throw new Error('Nenhum membro tem e-mail cadastrado.');
      // A chave fica guardada antes do pedido: se a resposta se perder, o reenvio atualiza o mesmo evento.
      await q('update comite_reunioes set google_chave = $2 where id = $1', [r.id, chave]);
      const g = await pedirAgenda({
        acao: 'convidar', reuniao: chave, titulo: TITULO_CONVITE, local: r.local, inicio: r.quando, fim: fimDe(r.quando), convidados: emails,
        descricao: mensagemDe({ ...r, meet_link: null }).replace(' (o link vai no convite da agenda)', ''),
      });
      const sala = MEET.test(g.meet || '') ? g.meet : null;
      await q('update comite_reunioes set meet_link = coalesce($2, meet_link), google_em = now(), google_erro = $3 where id = $1',
        [r.id, sala, sala ? null : 'O convite saiu, mas o Google não devolveu a sala do Meet. Reenvie em instantes.']);
      await anotar(req, `enviou o convite pelo Google Agenda (${emails.length} e-mails)`, dataCurta(r.quando));
      return { enviado: true, convidados: emails.length, sem_email };
    } catch (e) {
      await q('update comite_reunioes set google_erro = $2 where id = $1', [r.id, String(e.message).slice(0, 300)]);
      return { enviado: false, erro: e.message, sem_email };
    }
  }
  // Tira o evento da agenda de todos (reunião cancelada ou que deixou de ser híbrida).
  async function retirarConvite(req, r) {
    if (!r.google_chave) return;
    try {
      if (!agendaLigada()) throw new Error('A agenda do Google não está ligada.');
      await pedirAgenda({ acao: 'cancelar', reuniao: r.google_chave });
      await q('update comite_reunioes set google_chave = null, google_em = null, google_erro = null where id = $1', [r.id]);
      await anotar(req, 'retirou o convite do Google Agenda', dataCurta(r.quando));
    } catch (e) {
      await q('update comite_reunioes set google_erro = $2 where id = $1', [r.id, `O convite continua na agenda de todos: apague o evento no Google Agenda. (${e.message})`.slice(0, 300)]);
    }
  }
  app.post('/api/comite/reunioes/:id/convite', membro('secretaria'), limite(20), async (req, res) => {
    const r = await reuniaoDe(req.params.id);
    if (r.situacao !== 'convocada') throw new Erro(409, 'Só dá para convidar para reunião que ainda não aconteceu.');
    if (!r.hibrida) throw new Erro(409, 'Marque a reunião como híbrida para enviar o convite com o Meet.');
    if (!agendaLigada()) throw new Erro(409, 'O envio automático pelo Google ainda não está ligado.');
    res.json(await enviarConvite(req, r.id));
  });
  // Sala criada à mão (enquanto o envio automático não está ligado).
  app.post('/api/comite/reunioes/:id/sala', membro('secretaria'), async (req, res) => {
    const r = await reuniaoDe(req.params.id);
    if (r.situacao !== 'convocada' || !r.hibrida) throw new Erro(409, 'Esta reunião não recebe sala do Meet.');
    const sala = texto(req.body?.meet_link, 120).split('?')[0].replace(/\/$/, '');
    if (!MEET.test(sala)) throw new Erro(422, 'O link da sala precisa ser como https://meet.google.com/abc-defg-hij');
    await q('update comite_reunioes set meet_link = $2 where id = $1', [r.id, sala]);
    await anotar(req, 'informou a sala do Meet', dataCurta(r.quando));
    res.json({ ok: true });
  });
  async function convite(r, ids) {
    const lista = (await ativos()).filter((x) => ids.includes(x.id));
    const mensagem = mensagemDe(r);
    const carimbo = (v) => `${v.replace(/[-:]/g, '')}00`;
    const emails = [...new Set(lista.map(emailDe).filter(Boolean))];
    const google = new URLSearchParams({ action: 'TEMPLATE', text: TITULO_CONVITE, dates: `${carimbo(r.quando)}/${carimbo(fimDe(r.quando))}`, ctz: 'America/Sao_Paulo', location: r.local, details: mensagem });
    if (emails.length) google.set('add', emails.join(','));
    return {
      mensagem, google: `https://calendar.google.com/calendar/render?${google}`, com_email: emails.length,
      automatico: r.hibrida && agendaLigada(), enviado_em: r.google_em, erro: r.google_erro,
      sem_email: lista.filter((x) => !emailDe(x)).map((x) => x.nome),
      pessoas: lista.map((x) => ({ nome: x.nome, whatsapp: x.telefone ? `https://wa.me/55${x.telefone}?text=${encodeURIComponent(mensagem)}` : null })),
    };
  }

  app.get('/api/comite/reunioes/:id', membro(), async (req, res) => {
    const m = req.membro;
    const r = await reuniaoDe(req.params.id);
    const presencas = await q(
      `select c.membro_id, c.situacao, c.substituindo, x.funcao, coalesce(x.nome, u.nome) as nome from comite_presencas c
       join comite_membros x on x.id = c.membro_id left join usuarios u on u.id = x.usuario_id where c.reuniao_id = $1
       order by array_position(array['presidente','vice','secretario','conselheiro','suplente','juridico'], x.funcao), coalesce(x.nome, u.nome)`,
      [r.id],
    );
    const convocado = presencas.some((c) => c.membro_id === m.id);
    const [ata] = await q('select id, numero, situacao from comite_atas where reuniao_id = $1', [r.id]);
    const efetivos = presencas.filter((c) => c.situacao === 'presente' && (TITULARES.includes(c.funcao) || c.substituindo)).length;
    res.json({
      ...r, pauta: await pautaPara(m, r, convocado), pauta_texto: secretaria(m) && !(await impedidoNaReuniao(m.id, r)) ? json(r.pauta, []).join('\n') : null,
      presencas: presencas.map((c) => ({ ...c, funcao_nome: FUNCOES[c.funcao], titular: TITULARES.includes(c.funcao) })),
      fora: (await ativos()).filter((x) => !presencas.some((c) => c.membro_id === x.id)).map((x) => ({ id: x.id, nome: x.nome, funcao: FUNCOES[x.funcao] })),
      efetivos, quorum: QUORUM, ata: ata || null,
      chamar: secretaria(m) && r.situacao === 'convocada' ? await convite(r, presencas.map((c) => c.membro_id)) : null,
      google_chave: undefined, google_erro: undefined, google: secretaria(m) ? await situacaoDoConvite() : null,
      pode: { secretaria: secretaria(m), chamada: secretaria(m) && r.situacao !== 'cancelada' && !ata && r.quando.slice(0, 10) <= hoje(), editar: secretaria(m) && r.situacao === 'convocada' },
    });
  });
  app.post('/api/comite/reunioes/:id', membro('secretaria'), async (req, res) => {
    const r = await reuniaoDe(req.params.id);
    if (r.situacao !== 'convocada') throw new Erro(409, 'Só dá para alterar reunião que ainda não aconteceu.');
    const chamados = (await q('select membro_id from comite_presencas where reuniao_id = $1', [r.id])).map((c) => c.membro_id).filter((i) => i !== req.membro.id);
    if (req.body?.cancelar === true) {
      await q(`update comite_reunioes set situacao = 'cancelada' where id = $1`, [r.id]);
      await anotar(req, 'cancelou reunião', dataCurta(r.quando));
      await retirarConvite(req, r);
      await avisarMembros(chamados, `A reunião de ${dataCurta(r.quando)} foi cancelada.`, `/admin#/reuniao/${r.id}`);
      return res.json({ ok: true });
    }
    const d = await lerReuniao(req.body ?? {});
    // Quem está impedido em um item não lê a pauta inteira, então também não a reescreve.
    if (await impedidoNaReuniao(req.membro.id, r)) d.pauta = r.pauta;
    // Sem link novo no formulário, a sala que já existe continua.
    const sala = d.hibrida ? d.meet_link || r.meet_link : null;
    await q('update comite_reunioes set tipo=$2, quando=$3, local=$4, pauta=$5, convidados=$6, hibrida=$7, meet_link=$8 where id=$1',
      [r.id, d.tipo, d.quando, d.local, d.pauta, d.convidados, d.hibrida, sala]);
    await anotar(req, 'alterou reunião', dataCurta(d.quando));
    let envio = null;
    if (!d.hibrida) await retirarConvite(req, r);
    else if (agendaLigada() && (!r.hibrida || !r.google_em || d.quando !== r.quando || d.local !== r.local || d.tipo !== r.tipo)) envio = await enviarConvite(req, r.id);
    if (d.quando !== r.quando || d.local !== r.local) await avisarMembros(chamados, `A reunião mudou: ${dataCurta(d.quando)} às ${d.quando.slice(11, 16)}.`, `/admin#/reuniao/${r.id}`);
    res.json({ ok: true, convite: envio });
  });
  // Chamada: marca quem veio. Com menos de três efetivos a reunião fica "sem quórum" (art. 4º, § 2º).
  app.post('/api/comite/reunioes/:id/chamada', membro('secretaria'), async (req, res) => {
    const r = await reuniaoDe(req.params.id);
    if (r.situacao === 'cancelada') throw new Erro(409, 'Reunião cancelada.');
    if (r.quando.slice(0, 10) > hoje()) throw new Erro(409, 'A chamada é feita no dia da reunião ou depois.');
    if ((await q('select 1 as ok from comite_atas where reuniao_id = $1', [r.id])).length) throw new Erro(409, 'A ata já foi aberta: a chamada não muda mais.');
    const todos = await ativos();
    const marcados = lista(req.body?.presencas)
      .map((x) => ({ membro: todos.find((t) => t.id === idDe(x.membro_id)), situacao: x.situacao, substituindo: x.substituindo === true }))
      .filter((x) => x.membro && ['presente', 'justificado', 'ausente'].includes(x.situacao));
    if (!marcados.length) throw new Erro(422, 'Marque a presença de cada convocado.');
    const substitutos = marcados.filter((x) => x.substituindo && x.membro.funcao === 'suplente' && x.situacao === 'presente').length;
    const titularesFora = marcados.filter((x) => eTitular(x.membro) && x.situacao !== 'presente').length;
    if (substitutos > titularesFora) throw new Erro(422, 'Há mais suplentes substituindo do que efetivos ausentes.');
    const efetivos = marcados.filter((x) => x.situacao === 'presente' && (eTitular(x.membro) || (x.substituindo && x.membro.funcao === 'suplente'))).length;
    const situacao = efetivos >= QUORUM ? 'realizada' : 'sem_quorum';
    // Quem foi convocado e ficou sem marcação continua na lista, como convocado.
    const semMarca = (await q('select membro_id from comite_presencas where reuniao_id = $1', [r.id]))
      .map((c) => c.membro_id).filter((i) => !marcados.some((x) => x.membro.id === i));
    await tx(async (db) => {
      await db.q('delete from comite_presencas where reuniao_id = $1', [r.id]);
      for (const i of semMarca) await db.q('insert into comite_presencas (reuniao_id, membro_id) values ($1,$2)', [r.id, i]);
      for (const x of marcados) {
        await db.q('insert into comite_presencas (reuniao_id, membro_id, situacao, substituindo) values ($1,$2,$3,$4)',
          [r.id, x.membro.id, x.situacao, x.substituindo && x.membro.funcao === 'suplente' && x.situacao === 'presente']);
      }
      await db.q('update comite_reunioes set situacao = $2 where id = $1', [r.id, situacao]);
      await anotar(req, `fez a chamada (${efetivos} efetivos)`, dataCurta(r.quando), db);
    });
    res.json({ situacao, efetivos, quorum: QUORUM });
  });
  // Arquivo de agenda para o celular. Só data, hora e local: a pauta não sai do portal.
  app.get('/api/comite/reunioes/:id/agenda.ics', membro(), async (req, res) => {
    const r = await reuniaoDe(req.params.id);
    const carimbo = (v) => v.replace(/[-:]/g, '');
    const limpo = (v) => String(v).replace(/([\\;,])/g, '\\$1');
    const [h, min] = r.quando.slice(11, 16).split(':').map(Number);
    const fim = `${r.quando.slice(0, 10)}T${String(Math.min(h + 2, 23)).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="reuniao-comite.ics"' });
    res.send([
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sincor-GO//Comite de Etica//PT', 'BEGIN:VEVENT', `UID:comite-reuniao-${r.id}@sincor-go`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      `DTSTART;TZID=America/Sao_Paulo:${carimbo(r.quando)}00`, `DTEND;TZID=America/Sao_Paulo:${carimbo(fim)}00`,
      `SUMMARY:${r.situacao === 'cancelada' ? 'CANCELADA: ' : ''}Reunião do Comitê de Ética`, `LOCATION:${limpo(r.local)}`,
      ...(r.hibrida && r.meet_link ? [`DESCRIPTION:Participação pelo Google Meet: ${r.meet_link}`, `URL:${r.meet_link}`] : []),
      'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Reunião do Comitê de Ética amanhã', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR', '',
    ].join('\r\n'));
  });

  // ---------- Atas e assinaturas ----------
  const signatariosDe = (ataId) => q(
    `select * from comite_signatarios where ata_id = $1
     order by array_position(array['presidente','vice','secretario','conselheiro','suplente','juridico'], funcao), nome`,
    [ataId],
  );
  // Assina quem foi chamado; lê quem assina, e os efetivos que não estejam impedidos em assunto daquela reunião.
  async function ataDe(id, m) {
    const [a] = await q('select * from comite_atas where id = $1', [idDe(id)]);
    if (a) {
      const assina = Boolean((await q('select 1 as ok from comite_signatarios where ata_id = $1 and membro_id = $2', [a.id, m.id])).length);
      if (assina && a.situacao !== 'rascunho') return a;
      if (veTudo(m) && !(await impedidoNaReuniao(m.id, await reuniaoDe(a.reuniao_id)))) return a;
    }
    throw new Erro(404, 'Ata não encontrada.');
  }
  const conferir = async (a) => resumoDaAta({ numero: a.numero, texto: a.texto, reuniao: await reuniaoDe(a.reuniao_id), signatarios: await signatariosDe(a.id) });
  // Assinatura pelo Autentique (comite-autentique.js): envio, acompanhamento, webhook e rotas próprias.
  const autentique = ligarAutentique(app, { membro, limite, ataDe, signatariosDe, ativos, secretaria, avisarMembros, anotar });
  // Cadastro público do corretor: pacote assinado pelo Autentique e, depois, a demanda de filiação.
  const cadastro = ligarCadastro(app, { membro, arquivo, limite, anotar, ativos, secretaria, avisarMembros, numeroDe });
  autentique.tambemAvisar(cadastro.aoReceberDocumento);

  app.get('/api/comite/atas', membro(), async (req, res) => {
    const m = req.membro;
    const linhas = await q(
      `select a.*, r.quando, r.tipo,
         (select count(*)::int from comite_signatarios s where s.ata_id = a.id) as total,
         (select count(*)::int from comite_signatarios s where s.ata_id = a.id and s.assinado_em is not null) as assinadas,
         exists(select 1 from comite_signatarios s where s.ata_id = a.id and s.membro_id = $1 and s.assinado_em is null and a.assinatura_via = 'portal') as falta_eu
       from comite_atas a join comite_reunioes r on r.id = a.reuniao_id order by a.ano desc, a.seq desc`,
      [m.id],
    );
    const minhas = [];
    for (const a of linhas) if (await ataDe(a.id, m).catch(() => null)) minhas.push({ id: a.id, numero: a.numero, situacao: a.situacao, quando: a.quando, tipo: a.tipo, total: a.total, assinadas: a.assinadas, falta_eu: a.falta_eu && a.situacao === 'assinatura' });
    const semAta = secretaria(m)
      ? await q(`select id, quando, tipo from comite_reunioes r where situacao = 'realizada' and not exists(select 1 from comite_atas a where a.reuniao_id = r.id) order by quando desc`)
      : [];
    res.json({ atas: minhas, sem_ata: semAta, pode_inserir: secretaria(m), autentique: secretaria(m) ? { ligado: autentiqueLigado(), teste: modoTeste() } : null });
  });
  // Ata que já veio pronta (anterior ao portal, ou assinada em papel): cria a reunião e guarda o arquivo.
  app.post('/api/comite/atas/pronta', membro('secretaria'), express.raw({ type: 'application/octet-stream', limit: ARQUIVO_MAXIMO }), async (req, res) => {
    const quando = momento(req.query.quando, 'a reunião');
    if (quando > agoraLocal()) throw new Erro(422, 'Ata pronta é de reunião que já aconteceu.');
    const tipoReuniao = req.query.tipo === 'extraordinaria' ? 'extraordinaria' : 'ordinaria';
    const local = texto(req.query.local, 160) || 'Sede do SINCOR-GO';
    const arquivo = lerArquivo(req);
    const ano = Number(quando.slice(0, 4));
    const nova = await tx(async (db) => {
      await travarNumeracao(db);
      const [r] = await db.q(`insert into comite_reunioes (tipo, quando, local, situacao, criado_por) values ($1,$2,$3,'realizada',$4) returning id`, [tipoReuniao, quando, local, req.usuario.id]);
      const [{ seq }] = await db.q('select coalesce(max(seq), 0) + 1 as seq from comite_atas where ano = $1', [ano]);
      const numero = numeroDe('ATA', seq, ano);
      const [a] = await db.q(`insert into comite_atas (numero, ano, seq, reuniao_id, texto, situacao, criado_por) values ($1,$2,$3,$4,$5,'arquivada',$6) returning id, numero`,
        [numero, ano, seq, r.id, `Ata inserida pronta, em arquivo: ${arquivo.nome}.`, req.usuario.id]);
      await db.q('insert into comite_documentos (ata_id, peca, nome, tipo, tamanho, sha256, conteudo, autor_nome) values ($1,1,$2,$3,$4,$5,$6,$7)',
        [a.id, arquivo.nome, arquivo.tipo, arquivo.tamanho, arquivo.sha256, arquivo.conteudo, req.usuario.nome]);
      await anotar(req, 'inseriu ata pronta', numero, db);
      return a;
    });
    res.json(nova);
  });

  app.post('/api/comite/atas', membro('secretaria'), async (req, res) => {
    const r = await reuniaoDe(req.body?.reuniao_id);
    if (r.situacao !== 'realizada') throw new Erro(409, 'A ata é aberta depois da chamada de uma reunião com quórum.');
    if (await impedidoNaReuniao(req.membro.id, r)) throw new Erro(403, 'Você está impedido em assunto desta reunião: outro dirigente deve lavrar a ata.');
    if ((await q('select 1 as ok from comite_atas where reuniao_id = $1', [r.id])).length) throw new Erro(409, 'Esta reunião já tem ata.');
    const presencas = await q(
      `select c.membro_id, c.situacao, c.substituindo, x.funcao, coalesce(x.nome, u.nome) as nome from comite_presencas c
       join comite_membros x on x.id = c.membro_id left join usuarios u on u.id = x.usuario_id where c.reuniao_id = $1
       order by array_position(array['presidente','vice','secretario','conselheiro','suplente','juridico'], x.funcao), coalesce(x.nome, u.nome)`,
      [r.id],
    );
    const por = (s) => presencas.filter((c) => c.situacao === s);
    const textoMinuta = minutaDaAta({ reuniao: r, pauta: json(r.pauta, []), presentes: por('presente'), justificados: por('justificado'), ausentes: por('ausente') });
    const assinam = [];
    for (const c of por('presente')) if (c.funcao !== 'juridico' && !(await impedidoNaReuniao(c.membro_id, r))) assinam.push(c);
    const ano = Number(r.quando.slice(0, 4));
    const nova = await tx(async (db) => {
      await travarNumeracao(db);
      const [{ seq }] = await db.q('select coalesce(max(seq), 0) + 1 as seq from comite_atas where ano = $1', [ano]);
      const numero = numeroDe('ATA', seq, ano);
      const [a] = await db.q('insert into comite_atas (numero, ano, seq, reuniao_id, texto, criado_por) values ($1,$2,$3,$4,$5,$6) returning id, numero',
        [numero, ano, seq, r.id, textoMinuta, req.usuario.id]);
      for (const c of assinam) await db.q('insert into comite_signatarios (ata_id, membro_id, nome, funcao) values ($1,$2,$3,$4)', [a.id, c.membro_id, c.nome, c.funcao]);
      await anotar(req, 'abriu a ata', numero, db);
      return a;
    });
    res.json(nova);
  });
  app.get('/api/comite/atas/:id', membro(), async (req, res) => {
    const m = req.membro;
    const a = await ataDe(req.params.id, m);
    const r = await reuniaoDe(a.reuniao_id);
    const signatarios = await signatariosDe(a.id);
    const eu = signatarios.find((s) => s.membro_id === m.id);
    // Íntegra: o que está guardado ainda é o que cada um assinou.
    const integra = ['rascunho', 'arquivada'].includes(a.situacao) ? null : (await conferir(a)) === a.hash && signatarios.every((s) => !s.assinado_em || s.hash === a.hash);
    await anotar(req, 'abriu a ata', a.numero);
    res.json({
      ...a, reuniao: { id: r.id, quando: r.quando, tipo: r.tipo, local: r.local }, integra,
      signatarios: signatarios.map((s) => ({
        membro_id: s.membro_id, nome: s.nome, funcao_nome: FUNCOES[s.funcao], assinado_em: s.assinado_em,
        ...(a.assinatura_via === 'autentique' ? { visto_em: s.visto_em, recusou_em: s.recusou_em, recusa_motivo: s.recusa_motivo } : {}),
      })),
      via: a.assinatura_via,
      autentique: a.assinatura_via === 'autentique' ? {
        teste: a.autentique_teste, enviado_em: a.autentique_enviado_em, checado_em: a.autentique_checado_em,
        erro: secretaria(m) ? a.autentique_erro : null,
        teste_concluido: a.autentique_teste && a.situacao === 'assinatura' && signatarios.every((s) => s.assinado_em),
        arquivo_id: a.autentique_arquivo_id,
      } : null,
      modos: secretaria(m) && a.situacao === 'rascunho' ? { autentique: autentiqueLigado(), teste: modoTeste() } : null,
      candidatos: secretaria(m) && a.situacao === 'rascunho'
        ? (await q(`select c.membro_id, coalesce(x.nome, u.nome) as nome, x.funcao, x.usuario_id from comite_presencas c join comite_membros x on x.id = c.membro_id left join usuarios u on u.id = x.usuario_id where c.reuniao_id = $1 and c.situacao = 'presente' order by 2`, [r.id]))
          .map(({ usuario_id: conta, ...c }) => ({ ...c, acesso: Boolean(conta), funcao_nome: FUNCOES[c.funcao], assina: signatarios.some((s) => s.membro_id === c.membro_id) }))
        : [],
      documentos: await q(`${DOCS} where ata_id = $1 order by peca`, [a.id]),
      pode: { secretaria: secretaria(m), assinar: a.situacao === 'assinatura' && a.assinatura_via === 'portal' && Boolean(eu) && !eu.assinado_em },
    });
  });
  app.post('/api/comite/atas/:id', membro('secretaria'), async (req, res) => {
    const a = await ataDe(req.params.id, req.membro);
    if (a.situacao !== 'rascunho') throw new Erro(409, 'A ata saiu para assinatura: para mudar, reabra.');
    const novo = longo(req.body?.texto, 40000);
    if (novo.length < 50) throw new Erro(422, 'O texto da ata está curto demais.');
    let escolhidos = Array.isArray(req.body?.signatarios) ? req.body.signatarios.map(idDe) : null;
    if (escolhidos) {
      const reuniao = await reuniaoDe(a.reuniao_id);
      for (const id of escolhidos) {
        if (await impedidoNaReuniao(id, reuniao)) throw new Erro(422, 'Um dos marcados está impedido em assunto desta reunião e não pode receber a ata.');
      }
    }
    await tx(async (db) => {
      await db.q('update comite_atas set texto = $2 where id = $1', [a.id, novo]);
      if (escolhidos) {
        const presentes = await db.q(
          `select c.membro_id, coalesce(x.nome, u.nome) as nome, x.funcao from comite_presencas c join comite_membros x on x.id = c.membro_id left join usuarios u on u.id = x.usuario_id
           where c.reuniao_id = $1 and c.situacao = 'presente'`,
          [a.reuniao_id],
        );
        await db.q('delete from comite_signatarios where ata_id = $1', [a.id]);
        for (const c of presentes.filter((x) => escolhidos.includes(x.membro_id))) {
          await db.q('insert into comite_signatarios (ata_id, membro_id, nome, funcao) values ($1,$2,$3,$4)', [a.id, c.membro_id, c.nome, c.funcao]);
        }
      }
    });
    res.json({ ok: true });
  });
  app.post('/api/comite/atas/:id/enviar', membro('secretaria'), async (req, res) => {
    const a = await ataDe(req.params.id, req.membro);
    if (a.situacao !== 'rascunho') throw new Erro(409, 'Esta ata já saiu para assinatura.');
    const signatarios = await signatariosDe(a.id);
    // Art. 12, § 4º: sem a assinatura do presidente ou do secretário o ato é nulo.
    if (!signatarios.some((s) => SECRETARIA.includes(s.funcao))) throw new Erro(422, 'Inclua o Presidente ou o Secretário entre os signatários (art. 12, § 4º).');
    const peloAutentique = req.body?.via === 'autentique';
    if (!peloAutentique) {
      const semAcesso = await q(
        `select s.nome from comite_signatarios s join comite_membros x on x.id = s.membro_id where s.ata_id = $1 and x.usuario_id is null order by s.nome`,
        [a.id],
      );
      if (semAcesso.length) throw new Erro(422, `Ainda sem acesso para assinar: ${semAcesso.map((s) => s.nome).join(', ')}. Libere o acesso em Membros ou desmarque.`);
    }
    if (/^(Leitura da ata anterior|Deliberação):\s*$/m.test(a.texto)) throw new Erro(422, 'Há campos em branco na ata ("Leitura da ata anterior" ou "Deliberação"). Complete antes de enviar.');
    const hash = await conferir(a);
    if (peloAutentique) {
      await autentique.enviar(req, a, signatarios, hash);
      return res.json({ ok: true });
    }
    await q(`update comite_atas set situacao = 'assinatura', hash = $2, fechada_em = now() where id = $1`, [a.id, hash]);
    await anotar(req, 'enviou para assinatura', a.numero);
    await avisarMembros(signatarios.map((s) => s.membro_id), 'Há uma ata aguardando a sua assinatura.', `/admin#/ata/${a.id}`);
    res.json({ ok: true });
  });
  app.post('/api/comite/atas/:id/reabrir', membro('secretaria'), async (req, res) => {
    const a = await ataDe(req.params.id, req.membro);
    if (a.situacao === 'assinada') throw new Erro(409, 'Ata assinada por todos não se altera. Registre a correção na ata de uma próxima reunião.');
    if (a.situacao !== 'assinatura') throw new Erro(409, 'Esta ata já está em rascunho.');
    const motivo = texto(req.body?.motivo, 300);
    if (motivo.length < 5) throw new Erro(422, 'Escreva o motivo: as assinaturas já colhidas são anuladas.');
    const anuladas = (await signatariosDe(a.id)).filter((s) => s.assinado_em).map((s) => s.nome);
    const aviso = await autentique.cancelar(a); // apaga o documento no Autentique, se a ata saiu por lá
    await tx(async (db) => {
      await db.q(`update comite_atas set situacao = 'rascunho', hash = null, fechada_em = null where id = $1`, [a.id]);
      await db.q('update comite_signatarios set assinado_em = null, hash = null, ip = null, aparelho = null where ata_id = $1', [a.id]);
      await autentique.limparDaAta(db, a.id);
      await anotar(req, `reabriu a ata: ${motivo}${anuladas.length ? ` (anulou assinatura de ${anuladas.join(', ')})` : ''}${aviso ? `; ${aviso}` : ''}`, a.numero, db);
    });
    res.json({ ok: true });
  });
  // Assinatura: o próprio usuário, com a senha digitada de novo na hora.
  app.post('/api/comite/atas/:id/assinar', membro(), limite(10), async (req, res) => {
    const m = req.membro;
    const a = await ataDe(req.params.id, m);
    if (a.situacao !== 'assinatura') throw new Erro(409, 'Esta ata não está aberta para assinatura.');
    if (a.assinatura_via === 'autentique') throw new Erro(409, 'Esta ata é assinada pelo Autentique: use o link que chegou no seu e-mail.');
    const [u] = await q('select senha from usuarios where id = $1', [req.usuario.id]);
    if (!senhaConfere(String(req.body?.senha ?? ''), u.senha)) throw new Erro(422, 'Senha incorreta.');
    if (req.body?.li !== true) throw new Erro(422, 'Marque que leu a ata.');
    if ((await conferir(a)) !== a.hash) throw new Erro(409, 'O conteúdo guardado não confere com o que foi enviado. Reabra a ata.');
    const r = await tx(async (db) => {
      const feito = await db.q(
        `update comite_signatarios set assinado_em = now(), hash = $3, ip = $4, aparelho = $5
         where ata_id = $1 and membro_id = $2 and assinado_em is null returning membro_id`,
        [a.id, m.id, a.hash, String(req.ip || ''), texto(req.get('user-agent'), 300)],
      );
      if (!feito.length) throw new Erro(409, 'Não há assinatura pendente para você nesta ata.');
      const [{ n }] = await db.q('select count(*)::int as n from comite_signatarios where ata_id = $1 and assinado_em is null', [a.id]);
      if (!n) await db.q(`update comite_atas set situacao = 'assinada' where id = $1`, [a.id]);
      await anotar(req, 'assinou a ata', a.numero, db);
      return { faltam: n };
    });
    res.json(r);
  });
  app.get('/api/comite/atas/:id/pdf', arquivo(), async (req, res) => {
    const a = await ataDe(req.params.id, req.membro);
    if (a.situacao === 'arquivada') throw new Erro(409, 'Esta ata foi inserida pronta: baixe o arquivo anexado.');
    if (a.assinatura_via === 'autentique' && a.situacao === 'assinada' && a.autentique_arquivo_id) {
      const [guardado] = await q('select conteudo from comite_documentos where id = $1 and ata_id = $2', [a.autentique_arquivo_id, a.id]);
      if (guardado) {
        await anotar(req, 'baixou o PDF assinado da ata', a.numero);
        res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${a.numero.replace('/', '-')}-assinada.pdf"` });
        return res.send(Buffer.from(guardado.conteudo)); // o banco devolve Uint8Array
      }
    }
    const pdf = await desenharAta({ ata: a, signatarios: await signatariosDe(a.id) });
    await anotar(req, 'gerou o PDF da ata', a.numero);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${a.numero.replace('/', '-')}.pdf"` });
    res.send(pdf);
  });
}
