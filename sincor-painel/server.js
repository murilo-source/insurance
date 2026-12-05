import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerArquivo } from './arquivos.js';
import QRCode from 'qrcode';
import { iniciar, q, tx } from './db.js';
import { lerAssociados } from './planilha.js';
import { emailLigado, enfileirarConfirmacao, montarEmail, dadosDoEmail, iniciarEmails } from './email.js';
import * as whats from './whatsapp.js';
import { diaEm, lembreteDe, agoraLocal } from './datas.js';
import { rotasComunicacao } from './comunicacao.js';
import { rotasEmailsCadastro } from './cadastro-email.js';
import { rotasSite } from './site.js';
import { rotasResultados } from './resultados.js';
import { lotado, darVaga, preencherVagas } from './vagas.js';
import { rotasDoEvento, programacaoDe, avaliacaoDoConvite } from './evento-extras.js';
import { rotasVisitas } from './visitas.js';
import { rotasExclusao } from './exclusoes.js';
import { rotasPosEvento } from './pos-evento.js';
import { rotasComite, comiteDoUsuario, semearComite } from './comite.js';
import { rotasSuporte } from './suporte.js';
import { rotasMembros, concederPadrao, termoPendente, hojeLocal, anotarAcesso } from './membros.js';
import { hashSenha, senhaConfere } from './senhas.js';
import { chavesAvisos, guardarAssinatura, avisarUsuario, avisarAdministradores, avisarParticipantes, avisarParticipacao } from './avisos.js';
import { Erro, soDigitos, cpfValido, cnpjValido, mascararCpf, validarPessoa, texto, celulaCsv } from './validar.js';
import { consultarCnpj, paraPublico } from './cnpj.js';
import { MODO_FUNCAO, emSegundoPlano } from './execucao.js';
import { agendar, rodarTarefa } from './tarefas.js';
import { contarTentativa, passouDoLimite, limparLimites } from './limites.js';
import { portaDaFuncao, mesmaChave } from './porta-funcao.js';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const PUBLICO = path.join(RAIZ, 'public');
const PRODUCAO = MODO_FUNCAO || process.env.NODE_ENV === 'production';

// Verdadeiro quando o CPF do participante ou o CNPJ da empresa dele está na lista ativa de associados.
const ASSOC = `exists(select 1 from associados a where a.ativo and (a.documento = p.cpf or a.documento = p.cnpj))`;

// Campos calculados que acompanham cada participante nas consultas.
const CAMPOS = `${ASSOC} as associado_hoje,
  exists(select 1 from associados a where a.ativo and a.documento = p.associacao_doc) as associacao_ativa,
  (select a.nome from associados a where a.documento = p.associacao_doc) as associacao_nome`;

// Colunas da lista de participantes. A selfie fica de fora (só vai "tem_foto"):
// carregar a foto de cada linha deixava a lista e a planilha pesadas.
const COLUNAS_LISTA = `p.id, p.evento_id, p.nome, p.cpf, p.cnpj, p.email, p.telefone, p.empresa, p.perfil, p.susep, p.categoria,
  p.comprador_nome, p.checkin_em, p.checkin_via, p.status, p.criado_em, p.associacao_doc, p.acompanhante,
  (p.foto is not null) as tem_foto`;

const VERSAO = JSON.parse(await lerArquivo('package.json', 'utf8')).version;

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const novoToken = () => crypto.randomBytes(16).toString('base64url');
const SENHA_FALSA = hashSenha(crypto.randomBytes(12).toString('hex'));

const app = express();
// Fora da função, X-Forwarded-For só vale com TRUST_PROXY (portal atrás de um proxy conhecido);
// sem isso, qualquer um trocaria o cabeçalho a cada tentativa e escaparia do limite de senha.
app.set('trust proxy', MODO_FUNCAO ? 1 : (process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : false));
app.disable('x-powered-by');
if (MODO_FUNCAO) app.use(portaDaFuncao);
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer', // os links de convite carregam o token
    'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    ...(PRODUCAO ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  });
  next();
});
// O corpo bruto do webhook do Autentique fica guardado: a assinatura HMAC é calculada sobre ele.
app.use(express.json({ limit: '1mb', verify: (req, _res, corpo) => { if (req.url === '/api/autentique/webhook') req.rawBody = corpo; } }));

// Rotinas agendadas: no Supabase, o próprio banco chama cada uma pelo nome, com a chave dele.
app.post('/api/tarefas/:nome', async (req, res) => {
  if (!mesmaChave(req.headers['x-tarefas-chave'], process.env.TAREFAS_CHAVE)) throw new Erro(401, 'Chave inválida.');
  if (req.params.nome === 'preparar') {
    await prepararBanco();
    return res.json({ ok: true });
  }
  const r = await rodarTarefa(req.params.nome);
  if (!r.achou) throw new Erro(404, 'Rotina não encontrada.');
  res.json({ ok: true, resultado: r.resultado ?? null });
});

// Bloqueia chamadas de escrita vindas de outros sites.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET') {
    const origem = req.get('origin');
    let host = null;
    try { host = origem && new URL(origem).host; } catch { /* "null" ou endereço inválido */ }
    if (origem && host !== req.get('host')) throw new Erro(403, 'Origem não permitida.');
  }
  res.set('Cache-Control', 'no-store');
  next();
});

// Limite simples de tentativas por IP para os formulários públicos e o login.
function limite(maximo, janelaMin = 5) {
  return async (req, res, next) => {
    const n = await contarTentativa(`${req.ip}|${req.route?.path}`, janelaMin);
    if (n > maximo) throw new Erro(429, 'Muitas tentativas. Aguarde alguns minutos.');
    next();
  };
}
agendar('limpar-limites', 60 * 60_000, limparLimites);

// Confirmação por e-mail e WhatsApp. Nunca atrapalha a inscrição: se a fila falhar, o convite já está feito.
async function confirmarInscricao(participacaoId, { comWhats = true } = {}) {
  await enfileirarConfirmacao(participacaoId).catch((e) => console.error('confirmação por e-mail:', e.message));
  if (comWhats) await whats.enfileirarWhats(participacaoId).catch((e) => console.error('confirmação por WhatsApp:', e.message));
}

// ---------- Sessão ----------
function cookie(req, nome) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|; )${nome}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}
// regra(u): o que a pessoa precisa ter para usar a rota. Os acessos vêm junto com a sessão, numa consulta só.
function logado(regra) {
  return async (req, res, next) => {
    const c = cookie(req, 'sessao');
    const [u] = c
      ? await q(
          `select u.id, u.nome, u.email, u.papel, u.trocar_senha, u.vinculo, u.organizacao, u.termo_aceito_em,
             coalesce((select json_object_agg(a.modulo, a.perfil) from acessos a where a.usuario_id = u.id), '{}'::json) as acessos
           from sessoes s join usuarios u on u.id = s.usuario_id
           where s.token_hash = $1 and s.expira > now() and u.ativo and (u.valido_ate is null or u.valido_ate >= $2)`,
          [sha(c), hojeLocal()],
        )
      : [];
    if (!u) throw new Erro(401, 'Faça login para continuar.');
    // Senha entregue por outra pessoa vale só para o primeiro acesso: antes de qualquer coisa, o dono cria a dele.
    if (u.trocar_senha && !SEM_TROCA.has(req.path)) throw new Erro(403, 'Crie a sua senha antes de continuar.');
    if (termoPendente(u) && !SEM_TROCA.has(req.path)) throw new Erro(403, 'Aceite o termo de sigilo antes de continuar.');
    if (regra && !regra(u)) throw new Erro(403, 'Seu usuário não tem permissão para isso.');
    req.usuario = u;
    next();
  };
}
// tem('eventos') é qualquer perfil do módulo; tem('eventos', 'gestor', 'organizador') só esses.
const tem = (modulo, ...perfis) => (u) => (perfis.length ? perfis.includes(u.acessos?.[modulo]) : Boolean(u.acessos?.[modulo]));
const SEM_TROCA = new Set(['/api/eu', '/api/minha-senha', '/api/termo']);
const qualquer = logado();
// Eventos: o gestor faz tudo; o organizador monta os eventos sem ver CPF; o financeiro cuida das contas; a portaria recebe.
const equipe = logado(tem('eventos'));
const admin = logado(tem('eventos', 'gestor'));
const organiza = logado(tem('eventos', 'gestor', 'organizador'));
const financas = logado(tem('eventos', 'gestor', 'financeiro'));
// Quem atende na porta: check-in, lista de espera e visitas. O financeiro não faz entrada.
const atende = logado(tem('eventos', 'gestor', 'organizador', 'portaria'));
// Comunicação: e-mails e WhatsApp só no perfil completo; o site, também para quem publica e para quem só escreve.
const comunicacao = logado(tem('comunicacao', 'completo'));
const publica = logado(tem('comunicacao', 'completo', 'publicador'));
const escreve = logado(tem('comunicacao'));
const acessosAdm = logado(tem('membros', 'administrador'));

async function abrirSessao(res, usuarioId) {
  const token = novoToken() + novoToken();
  await q(`insert into sessoes (token_hash, usuario_id, expira) values ($1, $2, now() + interval '14 days')`, [sha(token), usuarioId]);
  await q('delete from sessoes where expira < now()');
  await q('update usuarios set ultimo_acesso = now() where id = $1', [usuarioId]);
  res.cookie('sessao', token, { httpOnly: true, sameSite: 'lax', secure: PRODUCAO, maxAge: 14 * 864e5, path: '/' });
}

app.post('/api/login', limite(10), async (req, res) => {
  const email = texto(req.body?.email).toLowerCase();
  if (await passouDoLimite(`login|${email}`, 10)) throw new Erro(429, 'Muitas tentativas para este e-mail. Espere 15 minutos.');
  const [u] = await q('select *, valido_ate::text as validade from usuarios where email = $1 and ativo', [email]);
  // Sem conta, confere contra uma senha falsa: o tempo de resposta não revela quem existe.
  const confere = senhaConfere(String(req.body?.senha ?? ''), u?.senha || SENHA_FALSA);
  if (!u || !confere) {
    await contarTentativa(`login|${email}`, 15);
    throw new Erro(401, 'E-mail ou senha incorretos.');
  }
  // Só depois da senha certa: assim o aviso não revela a quem não sabe a senha que a conta existe.
  const validade = u.validade;
  if (validade && validade < hojeLocal()) throw new Erro(403, `O seu acesso venceu em ${validade.split('-').reverse().join('/')}. Procure o Sincor-GO.`);
  await abrirSessao(res, u.id);
  res.json({ id: u.id, nome: u.nome, papel: u.papel });
});
app.post('/api/logout', async (req, res) => {
  const c = cookie(req, 'sessao');
  if (c) await q('delete from sessoes where token_hash = $1', [sha(c)]);
  res.clearCookie('sessao', { path: '/' });
  res.json({ ok: true });
});
app.get('/api/eu', qualquer, async (req, res) => res.json({
  ...req.usuario, comunicacao: Boolean(req.usuario.acessos.comunicacao), termo_pendente: termoPendente(req.usuario), ...(await comiteDoUsuario(req.usuario)),
}));
app.post('/api/minha-senha', qualquer, limite(10), async (req, res) => {
  const atual = String(req.body?.atual ?? '');
  const nova = String(req.body?.nova ?? '');
  const [u] = await q('select senha from usuarios where id = $1', [req.usuario.id]);
  if (!senhaConfere(atual, u.senha)) throw new Erro(422, 'A senha atual não confere.');
  if (nova.length < 8) throw new Erro(422, 'A senha nova precisa de pelo menos 8 caracteres.');
  if (nova === atual) throw new Erro(422, 'Escolha uma senha diferente da atual.');
  await q('update usuarios set senha = $2, trocar_senha = false where id = $1', [req.usuario.id, hashSenha(nova)]);
  // Os outros aparelhos que estavam abertos com a senha antiga saem.
  await q('delete from sessoes where usuario_id = $1 and token_hash <> $2', [req.usuario.id, sha(cookie(req, 'sessao'))]);
  res.json({ ok: true });
});
// Enquanto houver evento de exemplo (endereço começando em "exemplo-"), telas e relatório avisam que há dados fictícios.
app.get('/api/versao', async (req, res) => {
  const [tem] = await q(`select 1 as ok from eventos where slug like 'exemplo-%' limit 1`);
  res.json({ versao: VERSAO, ...(tem ? { exemplo: true } : {}) });
});

// ---------- Área pública ----------
const urlBase = (req) => (process.env.URL_PUBLICA || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

async function eventoPorSlug(slug) {
  const [ev] = await q('select * from eventos where slug = $1', [slug]);
  if (!ev) throw new Erro(404, 'Evento não encontrado.');
  return ev;
}

// Identidade visual do parceiro (seguradora) escolhido para o evento.
async function temaDe(parceiroId) {
  if (!parceiroId) return null;
  const [t] = await q('select nome, logo, cor, cor_destaque from parceiros where id = $1', [parceiroId]);
  return t || null;
}

// Dados da empresa na Receita, para preencher os formulários ao digitar o CNPJ.
app.get('/api/publico/cnpj/:cnpj', limite(60), async (req, res) => res.json(paraPublico(await consultarCnpj(req.params.cnpj))));
app.get('/api/cnpj/:cnpj', qualquer, limite(200), async (req, res) => res.json(await consultarCnpj(req.params.cnpj)));

app.get('/api/publico/evento/:slug', async (req, res) => {
  const ev = await eventoPorSlug(req.params.slug);
  res.json({
    nome: ev.nome, quando: ev.quando, local: ev.local, descricao: ev.descricao,
    tipo: ev.tipo, inscricoes_abertas: ev.inscricoes_abertas, tema: await temaDe(ev.parceiro_id), email: emailLigado(),
    programacao: await programacaoDe(ev.id), vagas_restantes: await vagasRestantes(ev),
  });
});

async function vagasRestantes(ev) {
  if (!ev.vagas) return null;
  const [{ n }] = await q(`select count(*)::int as n from participacoes where evento_id = $1 and status = 'ativo'`, [ev.id]);
  return Math.max(0, ev.vagas - n);
}

// No evento muita gente sai pelo mesmo Wi-Fi (um IP só), então o limite por IP é folgado.
app.post('/api/publico/evento/:slug/inscricao', limite(300), async (req, res) => {
  const ev = await eventoPorSlug(req.params.slug);
  if (ev.tipo !== 'aberto') throw new Erro(403, 'Este evento é só com ingresso. Procure o Sincor-GO.');
  if (!ev.inscricoes_abertas) throw new Erro(403, 'As inscrições deste evento estão encerradas.');
  const d = validarPessoa(req.body);
  if (req.body?.consentimento !== true) throw new Erro(422, 'É preciso aceitar o termo de uso dos dados.');
  const jaInscrito = async (consulta) => (await consulta(
    `select token, telefone from participacoes where evento_id = $1 and cpf = $2 and status <> 'cancelado'`,
    [ev.id, d.cpf],
  ))[0];
  // Quem repete CPF e celular está só recuperando o próprio convite.
  const chaveCpf = `${ev.id}|${d.cpf}`;
  const repetido = async (existente) => {
    if (await celularBloqueado(chaveCpf)) throw new Erro(429, 'Muitas tentativas com este CPF. Procure a recepção.');
    if (existente.telefone === d.telefone) return res.json({ token: existente.token, repetido: true });
    await contarErroCelular(chaveCpf);
    throw new Erro(409, 'Este CPF já está inscrito. Se for você, use o mesmo celular da inscrição ou procure a recepção.');
  };
  const antes = await jaInscrito(q);
  if (antes) return repetido(antes);
  const token = novoToken();
  // Quem se inscreve a partir do QR da entrada já fica com a presença confirmada,
  // desde que aquele aparelho ainda não tenha confirmado a presença de outra pessoa.
  const noLocal = codigoEntradaValido(ev, req.body?.codigo);
  const { novo, espera, naEntrada, ja } = await tx(async (t) => {
    const espera = await lotado(t.q, ev.id);
    // A trava de lotado() põe em fila os cliques repetidos: o segundo já encontra o primeiro.
    const ja = await jaInscrito(t.q);
    if (ja) return { ja };
    const naEntrada = noLocal && !espera && !aparelhoDe(req, ev);
    const [novo] = await t.q(
      `insert into participacoes (evento_id, token, nome, cpf, cnpj, email, telefone, empresa, susep, consentimento_em, checkin_em, checkin_via, status, perfil)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9, now(), case when $10 then now() end, case when $10 then 'inscricao' end, $11, $12) returning id`,
      [ev.id, token, d.nome, d.cpf, d.cnpj, d.email, d.telefone, d.empresa, d.susep, naEntrada, espera ? 'espera' : 'ativo', d.perfil],
    );
    return { novo, espera, naEntrada };
  });
  if (ja) return repetido(ja);
  if (naEntrada) marcarAparelho(res, ev, novo.id);
  // Quem se inscreve já na porta do evento não precisa de mensagem no WhatsApp.
  await confirmarInscricao(novo.id, { comWhats: !noLocal });
  res.json({ token, ...(espera ? { espera: true } : {}), ...(noLocal && !naEntrada ? { recepcao: true } : {}) });
});

// ---------- Presença pelo QR da entrada ----------
// O QR exibido na entrada carrega um código que muda a cada minuto e vale por 5,
// para que só confirme presença quem está de fato no local.
const JANELA_MS = 60_000;
const codigoEntrada = (ev, janela) =>
  crypto.createHmac('sha256', ev.segredo).update(`${ev.id}:${janela}`).digest('base64url').slice(0, 12);
function codigoEntradaValido(ev, codigo) {
  if (!ev.segredo || typeof codigo !== 'string' || !codigo) return false;
  const agora = Math.floor(Date.now() / JANELA_MS);
  for (let i = 0; i < 5; i++) if (codigoEntrada(ev, agora - i) === codigo) return true;
  return false;
}

// Cada aparelho confirma a presença de uma pessoa só por evento. O selo fica num cookie
// assinado com o segredo do evento; quem precisar confirmar outra pessoa vai à recepção.
const seloAparelho = (ev, pid) =>
  `${pid}.${crypto.createHmac('sha256', ev.segredo).update(`aparelho:${ev.id}:${pid}`).digest('base64url').slice(0, 16)}`;
function aparelhoDe(req, ev) {
  const c = cookie(req, `presenca_${ev.id}`);
  const pid = Number(String(c ?? '').split('.')[0]) || 0;
  return pid && c === seloAparelho(ev, pid) ? pid : 0;
}
function marcarAparelho(res, ev, pid) {
  res.cookie(`presenca_${ev.id}`, seloAparelho(ev, pid), {
    httpOnly: true, sameSite: 'lax', secure: PRODUCAO, maxAge: 3 * 864e5, path: '/',
  });
}

// Celular errado para um CPF: poucas tentativas, para ninguém adivinhar o número de outra pessoa.
const contarErroCelular = (chave) => contarTentativa(`celular|${chave}`, 10);
const celularBloqueado = (chave) => passouDoLimite(`celular|${chave}`, 5);

app.post('/api/publico/evento/:slug/presenca', limite(600), async (req, res) => {
  const ev = await eventoPorSlug(req.params.slug);
  if (ev.tipo !== 'aberto') throw new Erro(403, 'Neste evento a entrada é pela portaria, com o seu ingresso.');
  if (!codigoEntradaValido(ev, req.body?.codigo)) {
    throw new Erro(403, 'Este QR Code expirou. Aponte a câmera de novo para o QR da entrada.');
  }
  const cpf = soDigitos(req.body?.cpf);
  if (!cpfValido(cpf)) throw new Erro(422, 'CPF inválido.');
  const telefone = soDigitos(req.body?.telefone);
  if (telefone.length < 10 || telefone.length > 11) throw new Erro(422, 'Informe o celular usado na inscrição, com DDD.');
  const [p] = await q(
    `select id, nome, telefone, checkin_em, status from participacoes where evento_id = $1 and cpf = $2 and status <> 'cancelado'`,
    [ev.id, cpf],
  );
  if (!p) throw new Erro(404, 'Não encontrei inscrição com este CPF.');
  const chave = `${ev.id}:${cpf}`;
  if (await celularBloqueado(chave)) throw new Erro(429, 'Muitas tentativas para este CPF. Procure a recepção.');
  if (p.telefone !== telefone) {
    await contarErroCelular(chave);
    throw new Erro(403, 'O celular não confere com o da inscrição. Confira o número ou procure a recepção.');
  }
  if (p.status === 'espera') throw new Erro(403, 'Você está na lista de espera. Procure a recepção.');
  const outro = aparelhoDe(req, ev);
  if (outro && outro !== p.id) {
    throw new Erro(403, 'Este aparelho já confirmou a presença de outra pessoa. Procure a recepção.');
  }
  if (!p.checkin_em) {
    await q(`update participacoes set checkin_em = now(), checkin_via = 'entrada' where id = $1 and checkin_em is null`, [p.id]);
  }
  marcarAparelho(res, ev, p.id);
  res.json({ nome: p.nome.split(' ')[0], ja_estava: Boolean(p.checkin_em) });
});

app.get('/api/eventos/:id/qr-entrada', atende, async (req, res) => {
  let [ev] = await q('select * from eventos where id = $1', [Number(req.params.id) || 0]);
  if (!ev) throw new Erro(404, 'Evento não encontrado.');
  if (ev.tipo !== 'aberto') throw new Erro(422, 'O QR de entrada só existe em eventos de inscrição aberta.');
  if (!ev.segredo) [ev] = await q('update eventos set segredo = $2 where id = $1 returning *', [ev.id, novoToken()]);
  const url = `${urlBase(req)}/c/${ev.slug}?k=${codigoEntrada(ev, Math.floor(Date.now() / JANELA_MS))}`;
  res.json({ url, svg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) });
});

async function conviteDe(token) {
  const [p] = await q(
    `select p.*, e.nome as ev_nome, e.quando as ev_quando, e.local as ev_local, e.tipo as ev_tipo, e.parceiro_id as ev_parceiro
     from participacoes p join eventos e on e.id = p.evento_id where p.token = $1`,
    [token],
  );
  if (!p) throw new Erro(404, 'Convite não encontrado. Ele pode ter sido substituído; procure o Sincor-GO.');
  return p;
}

app.get('/api/publico/convite/:token', async (req, res) => {
  const p = await conviteDe(req.params.token);
  const precisaFoto = p.ev_tipo === 'ingresso' && !p.foto;
  const pronto = p.status === 'ativo' && !precisaFoto;
  res.json({
    evento: { nome: p.ev_nome, quando: p.ev_quando, local: p.ev_local, tipo: p.ev_tipo, tema: await temaDe(p.ev_parceiro) },
    nome: p.nome,
    cpf: mascararCpf(p.cpf),
    categoria: p.categoria,
    status: p.status,
    posicao: p.status === 'espera' ? (await q(`select count(*)::int as n from participacoes where evento_id = $1 and status = 'espera' and id <= $2`, [p.evento_id, p.id]))[0].n : null,
    programacao: await programacaoDe(p.evento_id),
    avaliacao: await avaliacaoDoConvite(p),
    presente: Boolean(p.checkin_em),
    precisa_foto: precisaFoto,
    foto: p.foto,
    qr: pronto
      ? await QRCode.toString(`${urlBase(req)}/i/${p.token}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      : null,
  });
});

app.post('/api/publico/convite/:token/foto', limite(30), async (req, res) => {
  const p = await conviteDe(req.params.token);
  if (p.status !== 'ativo') throw new Erro(403, p.status === 'espera' ? 'Você ainda está na lista de espera.' : 'Este ingresso foi cancelado.');
  if (p.foto) throw new Erro(409, 'A foto já foi enviada. Para trocar, fale com o Sincor-GO.');
  const foto = String(req.body?.foto ?? '');
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(foto) || foto.length > 400_000) {
    throw new Erro(422, 'Não foi possível ler a foto. Tente tirar outra.');
  }
  if (req.body?.consentimento !== true) throw new Erro(422, 'É preciso aceitar o termo de uso da imagem.');
  const r = await q(
    'update participacoes set foto = $1, consentimento_em = now() where id = $2 and foto is null returning id',
    [foto, p.id],
  );
  if (!r.length) throw new Erro(409, 'A foto já foi enviada.');
  res.json({ ok: true });
});

// ---------- Eventos ----------
function slugDe(nome) {
  return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'evento';
}
function dadosEvento(b = {}) {
  const nome = texto(b.nome, 120);
  if (nome.length < 3) throw new Erro(422, 'Informe o nome do evento.');
  if (!['aberto', 'ingresso'].includes(b.tipo)) throw new Erro(422, 'Escolha o tipo do evento.');
  return {
    nome,
    tipo: b.tipo,
    quando: texto(b.quando, 20) || null,
    local: texto(b.local, 160) || null,
    descricao: String(b.descricao ?? '').trim().slice(0, 1000) || null,
    cota: Math.min(50, Math.max(1, Math.trunc(Number(b.cota_associado)) || 2)),
    parceiro: Math.trunc(Number(b.parceiro_id)) || null,
    lembrete: texto(b.lembrete_em, 20) || null,
    horas: lerHoras(b.carga_horaria),
    vagas: Math.min(100_000, Math.max(0, Math.trunc(Number(b.vagas)) || 0)) || null,
  };
}

// Horas de palestra, aceitando vírgula ("1,5"). Vazio fica sem informar.
function lerHoras(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(String(v).trim().replace(',', '.'));
  if (!(n >= 0 && n <= 200)) throw new Erro(422, 'Informe as horas de palestra em número, como 2 ou 1,5.');
  return n ? Math.round(n * 10) / 10 : null;
}

// Dia e hora do lembrete: antes do evento e dentro do horário em que o painel envia.
function conferirLembrete(d, mudou) {
  if (!d.lembrete) return;
  const data = new Date(`${d.lembrete}:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(d.lembrete) || Number.isNaN(data.getTime()) || data.toISOString().slice(0, 16) !== d.lembrete) {
    throw new Erro(422, 'Informe o dia e a hora do lembrete.');
  }
  const dia = /^\d{4}-\d{2}-\d{2}/.exec(d.quando || '')?.[0];
  if (!dia) throw new Erro(422, 'Informe a data do evento antes de marcar o lembrete.');
  if (d.quando.length >= 16 ? d.lembrete >= d.quando.slice(0, 16) : d.lembrete.slice(0, 10) > dia) {
    throw new Erro(422, 'O lembrete precisa sair antes de o evento começar.');
  }
  const [de, ate] = whats.janela();
  const hora = Number(d.lembrete.slice(11, 13));
  if (hora < de || hora >= ate) throw new Erro(422, `Escolha um horário do lembrete entre ${de}h e ${ate}h.`);
  if (mudou && d.lembrete.slice(0, 10) < diaEm(new Date())) throw new Erro(422, 'O dia escolhido para o lembrete já passou.');
}

const RESUMO_EVENTO = `
  select e.*,
    (select count(*)::int from participacoes p where p.evento_id = e.id and p.status = 'ativo') as inscritos,
    (select count(*)::int from participacoes p where p.evento_id = e.id and p.status = 'espera') as em_espera,
    (select count(*)::int from participacoes p where p.evento_id = e.id and p.status = 'ativo' and p.checkin_em is not null) as presentes,
    (select count(*)::int from participacoes p where p.evento_id = e.id and p.status = 'ativo' and p.checkin_em is not null and ${ASSOC}) as associados_presentes
  from eventos e`;

async function conferirParceiro(d) {
  if (d.parceiro && !(await q('select 1 as ok from parceiros where id = $1', [d.parceiro])).length) d.parceiro = null;
}

async function eventoPorId(id) {
  const [ev] = await q(`${RESUMO_EVENTO} where e.id = $1`, [Number(id) || 0]);
  if (!ev) throw new Erro(404, 'Evento não encontrado.');
  delete ev.segredo;
  ev.tema = await temaDe(ev.parceiro_id);
  ev.lembrete = lembreteDe(ev);
  return ev;
}

app.get('/api/eventos', logado((u) => tem('eventos')(u) || tem('comunicacao', 'completo')(u)), async (req, res) => {
  res.json((await q(`${RESUMO_EVENTO} order by e.criado_em desc`)).map(({ segredo, agradecimento, ...e }) => e));
});
app.post('/api/eventos', organiza, async (req, res) => {
  const d = dadosEvento(req.body);
  conferirLembrete(d, true);
  await conferirParceiro(d);
  let slug = slugDe(d.nome);
  for (let i = 2; (await q('select 1 as ok from eventos where slug = $1', [slug])).length; i++) slug = `${slugDe(d.nome)}-${i}`;
  const [ev] = await q(
    'insert into eventos (slug, nome, tipo, quando, local, descricao, cota_associado, segredo, parceiro_id, lembrete_em, carga_horaria, vagas) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id',
    [slug, d.nome, d.tipo, d.quando, d.local, d.descricao, d.cota, novoToken(), d.parceiro, d.lembrete, d.horas, d.vagas],
  );
  res.json(await eventoPorId(ev.id));
});
app.get('/api/eventos/:id', equipe, async (req, res) => res.json(await eventoPorId(req.params.id)));
app.patch('/api/eventos/:id', organiza, async (req, res) => {
  const atual = await eventoPorId(req.params.id);
  const d = dadosEvento({ ...atual, ...req.body, tipo: atual.tipo });
  const abertas = typeof req.body?.inscricoes_abertas === 'boolean' ? req.body.inscricoes_abertas : atual.inscricoes_abertas;
  // Mudou a data do evento sem marcar outro lembrete: o lembrete volta para a véspera.
  const novaData = d.quando !== atual.quando;
  if (novaData && req.body?.lembrete_em === undefined) d.lembrete = null;
  const novoLembrete = d.lembrete !== atual.lembrete_em;
  if (novoLembrete || novaData) conferirLembrete(d, novoLembrete);
  await conferirParceiro(d);
  await q('update eventos set nome=$1, quando=$2, local=$3, descricao=$4, inscricoes_abertas=$5, cota_associado=$6, parceiro_id=$7, lembrete_em=$8, carga_horaria=$9, vagas=$10 where id=$11', [
    d.nome, d.quando, d.local, d.descricao, abertas, d.cota, d.parceiro, d.lembrete, d.horas, d.vagas, atual.id,
  ]);
  // Abriu mais vagas: chama quem está esperando.
  if (d.vagas !== atual.vagas) await preencherVagas(atual.id, req.usuario.nome);
  // Lembrete que ainda não saiu volta a ser calculado com a nova data. O antigo fica no registro.
  if (novoLembrete || novaData) {
    for (const fila of ['emails', 'whats']) {
      await q(`update ${fila} set status = 'descartado', chave = chave || ':antes:' || id,
          erro = case when status = 'pendente' then $2 else erro end
        where tipo = 'lembrete' and status in ('pendente', 'descartado') and chave not like '%:antes:%'
          and participacao_id in (select id from participacoes where evento_id = $1)`,
      [atual.id, `Data alterada por ${req.usuario.nome} antes do envio`]);
    }
  }
  res.json(await eventoPorId(atual.id));
});

// ---------- Participantes ----------
const paraLista = (p) => ({
  id: p.id, nome: p.nome, cpf: p.cpf, empresa: p.empresa, perfil: p.perfil, telefone: p.telefone, email: p.email,
  categoria: p.categoria, associado_hoje: p.associado_hoje, tem_foto: p.tem_foto ?? Boolean(p.foto),
  comprador_nome: p.comprador_nome, checkin_em: p.checkin_em, status: p.status, criado_em: p.criado_em,
  associacao_doc: p.associacao_doc, associacao_nome: p.associacao_nome, associacao_ativa: p.associacao_ativa,
  acompanhante: p.acompanhante, checkin_via: p.checkin_via,
});

async function participante(id) {
  const [p] = await q(
    `select p.*, ${CAMPOS}, e.tipo as ev_tipo from participacoes p
     join eventos e on e.id = p.evento_id where p.id = $1`,
    [Number(id) || 0],
  );
  if (!p) throw new Erro(404, 'Participante não encontrado.');
  return p;
}

const cpfMascarado = (cpf) => (/^\d{11}$/.test(cpf || '') ? `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**` : '');

// Monta o que a portaria vê: dados para conferência e os alertas.
function fichaPortaria(p) {
  const alertas = [];
  let situacao = 'ok';
  if (p.status === 'cancelado') {
    situacao = 'bloqueado';
    alertas.push('Ingresso CANCELADO. Não liberar a entrada.');
  } else if (p.status === 'espera') {
    situacao = 'bloqueado';
    alertas.push('Está na LISTA DE ESPERA, sem vaga confirmada.');
  } else if (p.checkin_em) {
    situacao = 'usado';
    const hora = new Date(p.checkin_em).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
    alertas.push(`Este QR Code JÁ FOI USADO às ${hora}.`);
  }
  if (p.status === 'ativo' && p.categoria === 'associado' && !p.associacao_ativa) {
    if (situacao === 'ok') situacao = 'atencao';
    alertas.push('Ingresso de associado, mas a associação usada na compra não consta mais na lista de associados.');
  }
  if (p.status === 'ativo' && p.ev_tipo === 'ingresso' && !p.foto) {
    if (situacao === 'ok') situacao = 'atencao';
    alertas.push('Titular não enviou a selfie. Confira um documento com foto.');
  }
  return {
    situacao,
    alertas,
    participante: {
      ...paraLista(p), cnpj: p.cnpj, susep: p.susep, foto: p.foto,
      comprador_cpf: p.comprador_cpf, comprador_telefone: p.comprador_telefone,
      token: p.token, evento_tipo: p.ev_tipo,
    },
  };
}

app.get('/api/eventos/:id/participantes', equipe, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  const busca = texto(req.query.busca, 80);
  const digitos = soDigitos(busca);
  const linhas = await q(
    `select ${COLUNAS_LISTA}, ${CAMPOS} from participacoes p
     where p.evento_id = $1
       and ($2 = '' or p.nome ilike '%' || $2 || '%' or coalesce(p.empresa,'') ilike '%' || $2 || '%'
            or ($3 <> '' and p.cpf like '%' || $3 || '%'))
     order by p.status, p.nome limit 2000`,
    [ev.id, busca, digitos],
  );
  const gestor = req.usuario.acessos.eventos === 'gestor';
  res.json(linhas.map((p) => (gestor ? paraLista(p) : { ...paraLista(p), cpf: undefined, cpf_mascarado: cpfMascarado(p.cpf) })));
});

// Corrige o perfil de quem marcou errado na inscrição.
app.post('/api/participantes/:id/perfil', admin, async (req, res) => {
  const perfil = req.body?.perfil;
  if (!['corretor', 'parceiro'].includes(perfil)) throw new Erro(422, 'Perfil inválido.');
  const p = await participante(req.params.id);
  await q('update participacoes set perfil = $2 where id = $1', [p.id, perfil]);
  res.json({ ok: true });
});

app.get('/api/participantes/:id', equipe, async (req, res) => {
  const p = await participante(req.params.id);
  const transferencias = await q(
    'select de_nome, de_cpf, para_nome, para_cpf, motivo, feito_em from transferencias where participacao_id = $1 order by feito_em',
    [p.id],
  );
  const ficha = fichaPortaria(p);
  // O link pessoal do convite é só do gestor: com ele se troca a selfie do titular.
  const perfil = req.usuario.acessos.eventos;
  if (perfil !== 'gestor') delete ficha.participante.token;
  // A portaria confere o documento na entrada; organizador e financeiro não precisam do CPF.
  if (!['gestor', 'portaria'].includes(perfil)) {
    if (ficha.participante.cpf) ficha.participante.cpf = cpfMascarado(ficha.participante.cpf);
    for (const t of transferencias) { t.de_cpf = t.de_cpf && cpfMascarado(t.de_cpf); t.para_cpf = t.para_cpf && cpfMascarado(t.para_cpf); }
  }
  res.json({ ...ficha, transferencias });
});

// Ingresso a preço de associado: sai da cota da associação (CPF ou CNPJ) usada na compra.
// Cada associação tem direito a "cota_associado" ingressos por evento: o do próprio associado
// e os de acompanhantes. Quem é associado na PF e na PJ tem uma cota para cada documento.
async function usoDaCota(ev, doc, ignorarId = 0) {
  return q(
    `select acompanhante from participacoes
     where evento_id = $1 and associacao_doc = $2 and categoria = 'associado' and status = 'ativo' and id <> $3`,
    [ev.id, doc, ignorarId],
  );
}
async function vinculoAssociado(ev, corpo, titular, ignorarId = 0) {
  const doc = soDigitos(corpo?.associacao);
  if (!cpfValido(doc) && !cnpjValido(doc)) throw new Erro(422, 'Informe o CPF ou CNPJ da associação usada na compra.');
  const [assoc] = await q('select nome from associados where ativo and documento = $1', [doc]);
  if (!assoc) throw new Erro(422, 'Este CPF/CNPJ não está na lista de associados. Emita como "Não associado (preço cheio)".');
  const usados = await usoDaCota(ev, doc, ignorarId);
  if (usados.length >= ev.cota_associado) {
    throw new Erro(422, `A cota de ${assoc.nome} já foi usada: ${usados.length} de ${ev.cota_associado} ingressos neste evento.`);
  }
  const acompanhante = corpo?.acompanhante === true;
  if (!acompanhante) {
    if (doc.length === 11 && titular.cpf !== doc) {
      throw new Erro(422, 'O CPF do titular é diferente do CPF do associado. Marque este ingresso como acompanhante.');
    }
    if (usados.some((u) => !u.acompanhante)) {
      throw new Erro(422, 'Esta associação já tem o ingresso do próprio associado. Os demais devem ser de acompanhantes.');
    }
  }
  return { doc, acompanhante };
}

app.get('/api/eventos/:id/cota', admin, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  const doc = soDigitos(req.query.doc);
  const [assoc] = await q('select nome from associados where ativo and documento = $1', [doc]);
  const usados = assoc ? await usoDaCota(ev, doc, Number(req.query.ignorar) || 0) : [];
  res.json({
    associado: Boolean(assoc), nome: assoc?.nome ?? null, cota: ev.cota_associado,
    usados: usados.length, tem_proprio: usados.some((u) => !u.acompanhante),
  });
});

// Venda de ingresso nominal (evento do tipo "ingresso").
app.post('/api/eventos/:id/ingressos', admin, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  if (ev.tipo !== 'ingresso') throw new Erro(422, 'Este evento é de inscrição aberta, não de ingresso.');
  if (await lotado(q, ev.id)) throw new Erro(422, `As ${ev.vagas} vagas já foram emitidas. Aumente as vagas em Editar evento para emitir mais.`);
  const d = validarPessoa(req.body?.titular);
  const categoria = req.body?.categoria;
  if (!['associado', 'nao_associado'].includes(categoria)) throw new Erro(422, 'Escolha a categoria do ingresso.');
  const compradorNome = texto(req.body?.comprador?.nome, 120);
  if (compradorNome.length < 5) throw new Erro(422, 'Informe o nome de quem comprou.');
  const compradorCpf = soDigitos(req.body?.comprador?.cpf);
  if (compradorCpf && !cpfValido(compradorCpf)) throw new Erro(422, 'CPF do comprador inválido.');
  const [dup] = await q(`select 1 as ok from participacoes where evento_id=$1 and cpf=$2 and status='ativo'`, [ev.id, d.cpf]);
  if (dup) throw new Erro(409, 'Já existe um ingresso ativo neste evento para este CPF.');
  const vinculo = categoria === 'associado' ? await vinculoAssociado(ev, req.body, d) : { doc: null, acompanhante: false };
  const [novo] = await q(
    `insert into participacoes (evento_id, token, nome, cpf, cnpj, email, telefone, empresa, susep, categoria,
       comprador_nome, comprador_cpf, comprador_telefone, associacao_doc, acompanhante, perfil)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`,
    [ev.id, novoToken(), d.nome, d.cpf, d.cnpj, d.email, d.telefone, d.empresa, d.susep, categoria,
      compradorNome, compradorCpf || null, soDigitos(req.body?.comprador?.telefone) || null,
      vinculo.doc, vinculo.acompanhante, d.perfil],
  );
  await confirmarInscricao(novo.id);
  res.json(fichaPortaria(await participante(novo.id)));
});

// Leitura do QR Code (ou busca por id) na portaria.
app.post('/api/eventos/:id/verificar', atende, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  let p;
  if (req.body?.id) {
    p = await participante(req.body.id);
  } else {
    const codigo = String(req.body?.codigo ?? '').trim().split('/i/').pop().split(/[?#]/)[0];
    const [achado] = codigo ? await q('select id from participacoes where token = $1', [codigo]) : [];
    if (!achado) {
      return res.json({ situacao: 'invalido', alertas: ['QR Code inválido ou substituído. Não liberar a entrada.'] });
    }
    p = await participante(achado.id);
  }
  if (p.evento_id !== ev.id) {
    return res.json({ situacao: 'invalido', alertas: ['Este QR Code é de OUTRO evento.'] });
  }
  res.json(fichaPortaria(p));
});

app.post('/api/participantes/:id/checkin', atende, async (req, res) => {
  const [ok] = await q(
    `update participacoes set checkin_em = now(), checkin_por = $2, checkin_via = 'portaria'
     where id = $1 and status = 'ativo' and checkin_em is null returning id`,
    [Number(req.params.id) || 0, req.usuario.id],
  );
  const p = await participante(req.params.id);
  if (!ok) throw new Erro(409, p.status === 'cancelado' ? 'Ingresso cancelado.' : p.status === 'espera' ? 'Está na lista de espera: dê a vaga antes.' : 'A presença já tinha sido confirmada.');
  res.json(fichaPortaria(p));
});
app.post('/api/participantes/:id/desfazer-checkin', admin, async (req, res) => {
  const p = await participante(req.params.id);
  const [ganhou] = await q('select 1 as ok from sorteios where ganhador_id = $1', [p.id]);
  if (ganhou) throw new Erro(409, 'Esta pessoa já foi sorteada; a presença não pode ser desfeita.');
  await q('update participacoes set checkin_em = null, checkin_por = null, checkin_via = null where id = $1', [p.id]);
  res.json(fichaPortaria(await participante(p.id)));
});
app.post('/api/participantes/:id/cancelar', admin, async (req, res) => {
  const p = await participante(req.params.id);
  await q(`update participacoes set status = 'cancelado' where id = $1`, [p.id]);
  // Vaga liberada vai para o primeiro da espera.
  if (p.status === 'ativo') await preencherVagas(p.evento_id, req.usuario.nome);
  res.json(fichaPortaria(await participante(p.id)));
});
// A equipe chama alguém da espera, mesmo com o evento lotado (decisão de quem está na portaria).
app.post('/api/participantes/:id/dar-vaga', atende, async (req, res) => {
  const p = await participante(req.params.id);
  if (!(await darVaga(p.id, req.usuario.nome))) throw new Erro(409, 'Esta pessoa não está na lista de espera.');
  res.json(fichaPortaria(await participante(p.id)));
});
app.post('/api/participantes/:id/resetar-foto', admin, async (req, res) => {
  const p = await participante(req.params.id);
  await q('update participacoes set foto = null where id = $1', [p.id]);
  res.json(fichaPortaria(await participante(p.id)));
});

// Repasse de ingresso: troca o titular, invalida o QR antigo e exige nova selfie.
app.post('/api/participantes/:id/transferir', admin, async (req, res) => {
  const p = await participante(req.params.id);
  if (p.ev_tipo !== 'ingresso') throw new Erro(422, 'Repasse só existe em eventos com ingresso.');
  if (p.status !== 'ativo') throw new Erro(409, 'Ingresso cancelado não pode ser repassado.');
  if (p.checkin_em) throw new Erro(409, 'Este ingresso já foi usado na entrada.');
  const d = validarPessoa(req.body?.titular);
  const categoria = req.body?.categoria || p.categoria;
  if (!['associado', 'nao_associado'].includes(categoria)) throw new Erro(422, 'Categoria inválida.');
  if (d.cpf === p.cpf) throw new Erro(422, 'O novo titular é a mesma pessoa.');
  const [dup] = await q(`select 1 as ok from participacoes where evento_id=$1 and cpf=$2 and status='ativo'`, [p.evento_id, d.cpf]);
  if (dup) throw new Erro(409, 'O novo titular já tem ingresso ativo neste evento.');
  // O ingresso repassado continua contando na cota da associação que comprou.
  const vinculo = categoria === 'associado'
    ? await vinculoAssociado(
        await eventoPorId(p.evento_id),
        { associacao: req.body?.associacao || p.associacao_doc, acompanhante: req.body?.acompanhante ?? true },
        d, p.id)
    : { doc: null, acompanhante: false };
  await tx(async (t) => {
    await t.q('delete from push_assinaturas where participacao_id = $1', [p.id]); // os avisos eram do titular anterior
    await t.q(
      'insert into transferencias (participacao_id, de_nome, de_cpf, para_nome, para_cpf, motivo, feito_por) values ($1,$2,$3,$4,$5,$6,$7)',
      [p.id, p.nome, p.cpf, d.nome, d.cpf, texto(req.body?.motivo, 300) || null, req.usuario.id],
    );
    await t.q(
      `update participacoes set token=$1, nome=$2, cpf=$3, cnpj=$4, email=$5, telefone=$6, empresa=$7, susep=$8,
         categoria=$9, foto=null, consentimento_em=null, associacao_doc=$11, acompanhante=$12, perfil=$13 where id=$10`,
      [novoToken(), d.nome, d.cpf, d.cnpj, d.email, d.telefone, d.empresa, d.susep, categoria, p.id,
        vinculo.doc, vinculo.acompanhante, d.perfil],
    );
  });
  // Novo titular, novo convite: a confirmação vai para o e-mail dele.
  await confirmarInscricao(p.id);
  res.json(fichaPortaria(await participante(p.id)));
});

app.get('/api/eventos/:id/exportar.csv', admin, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  const linhas = await q(
    `select ${COLUNAS_LISTA}, ${CAMPOS} from participacoes p where p.evento_id = $1 order by p.nome`,
    [ev.id],
  );
  const hora = (d) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
  const cab = ['Nome', 'CPF', 'Perfil', 'Empresa', 'CNPJ', 'Celular', 'E-mail', 'SUSEP', 'Associado', 'Categoria', 'Associação usada', 'Documento da associação', 'Acompanhante', 'Comprador', 'Status', 'Presença', 'Presença por'];
  const corpo = linhas.map((p) =>
    [p.nome, p.cpf, p.perfil === 'parceiro' ? 'Seguradora ou parceiro' : 'Corretor', p.empresa, p.cnpj, p.telefone, p.email, p.susep, p.associado_hoje ? 'Sim' : 'Não',
      p.categoria === 'associado' ? 'Associado' : p.categoria === 'nao_associado' ? 'Não associado' : '',
      p.associacao_nome, p.associacao_doc, p.categoria === 'associado' ? (p.acompanhante ? 'Sim' : 'Não') : '',
      p.comprador_nome, p.status, hora(p.checkin_em),
      { portaria: 'Recepção', entrada: 'QR da entrada', inscricao: 'Inscrição no local' }[p.checkin_via] || ''].map(celulaCsv).join(';'),
  );
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${ev.slug}.csv"` });
  res.send('﻿' + [cab.map(celulaCsv).join(';'), ...corpo].join('\r\n'));
});

app.get('/api/qr', equipe, async (req, res) => {
  const t = String(req.query.texto ?? '').slice(0, 500);
  res.type('image/svg+xml').send(await QRCode.toString(t || ' ', { type: 'svg', margin: 1 }));
});

// ---------- Sorteios ----------
const ELEGIVEL = `p.evento_id = $1 and p.status = 'ativo' and p.checkin_em is not null
  and not exists (select 1 from sorteios s where s.ganhador_id = p.id)`;

app.get('/api/eventos/:id/sorteios', equipe, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  const [cont] = await q(
    `select count(*)::int as todos, (count(*) filter (where ${ASSOC}))::int as associados
     from participacoes p where ${ELEGIVEL}`,
    [ev.id],
  );
  const historico = await q(
    `select s.id, s.titulo, s.publico, s.ausente, s.sorteado_em, p.nome, p.empresa
     from sorteios s join participacoes p on p.id = s.ganhador_id where s.evento_id = $1 order by s.id desc`,
    [ev.id],
  );
  res.json({ evento: { id: ev.id, nome: ev.nome, tema: ev.tema }, elegiveis: cont, historico });
});

app.post('/api/eventos/:id/sorteios', organiza, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  const publico = req.body?.publico;
  if (!['todos', 'associados'].includes(publico)) throw new Erro(422, 'Escolha quem participa do sorteio.');
  const titulo = texto(req.body?.titulo, 120) || 'Sorteio';
  const resultado = await tx(async (t) => {
    // Trava por evento: dois cliques simultâneos não sorteiam a mesma pessoa.
    await t.q('select pg_advisory_xact_lock($1)', [ev.id]);
    const elegiveis = await t.q(
      `select p.id, p.nome, p.empresa from participacoes p
       where ${ELEGIVEL} ${publico === 'associados' ? `and ${ASSOC}` : ''}`,
      [ev.id],
    );
    if (!elegiveis.length) throw new Erro(409, 'Não há ninguém elegível para este sorteio.');
    const ganhador = elegiveis[crypto.randomInt(elegiveis.length)];
    const [s] = await t.q(
      'insert into sorteios (evento_id, titulo, publico, ganhador_id, feito_por) values ($1,$2,$3,$4,$5) returning id',
      [ev.id, titulo, publico, ganhador.id, req.usuario.id],
    );
    // Nomes só para a animação da roleta.
    const outros = elegiveis.filter((e) => e.id !== ganhador.id).map((e) => e.nome);
    for (let i = outros.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [outros[i], outros[j]] = [outros[j], outros[i]];
    }
    return {
      id: s.id, titulo, publico, total: elegiveis.length,
      ganhador: { nome: ganhador.nome, empresa: ganhador.empresa },
      ganhadorId: ganhador.id,
      nomes: outros.slice(0, 60),
    };
  });
  const { ganhadorId, ...resposta } = resultado;
  res.json(resposta);
  // O celular do ganhador só toca depois que a roleta do telão parar.
  emSegundoPlano(new Promise((pronto) => {
    setTimeout(() => {
      avisarParticipacao(ganhadorId, { titulo: 'Você foi sorteado!', mensagem: `${titulo} · ${ev.nome}. Procure a equipe do Sincor-GO.` })
        .catch((e) => console.error('aviso do sorteio:', e.message))
        .finally(pronto);
    }, Number(process.env.AVISO_SORTEIO_MS ?? 10_000)).unref();
  }));
});

// Ganhador não estava na sala: fica registrado e continua fora dos próximos sorteios.
app.post('/api/sorteios/:id/ausente', organiza, async (req, res) => {
  await q('update sorteios set ausente = true where id = $1', [Number(req.params.id) || 0]);
  res.json({ ok: true });
});

// ---------- Associados ----------
app.get('/api/associados', admin, async (req, res) => {
  const busca = texto(req.query.busca, 80);
  const digitos = soDigitos(busca);
  const [cont] = await q('select (count(*) filter (where ativo))::int as ativos, count(*)::int as total from associados');
  const linhas = await q(
    `select * from associados where ativo and ($1 = '' or nome ilike '%' || $1 || '%' or ($2 <> '' and documento like '%' || $2 || '%'))
     order by nome limit 300`,
    [busca, digitos],
  );
  res.json({ ...cont, linhas });
});

async function gravarAssociados(lista, substituir) {
  await tx(async (t) => {
    if (substituir) await t.q('update associados set ativo = false, atualizado_em = now() where ativo');
    for (let i = 0; i < lista.length; i += 500) {
      const lote = lista.slice(i, i + 500);
      await t.q(
        `insert into associados (documento, nome, tipo)
         select * from unnest($1::text[], $2::text[], $3::text[])
         on conflict (documento) do update set nome = excluded.nome, tipo = excluded.tipo, ativo = true, atualizado_em = now()`,
        [lote.map((a) => a.documento), lote.map((a) => a.nome), lote.map((a) => a.tipo)],
      );
    }
  });
}

app.post('/api/associados', admin, async (req, res) => {
  const documento = soDigitos(req.body?.documento);
  if (!cpfValido(documento) && !cnpjValido(documento)) throw new Erro(422, 'Informe um CPF ou CNPJ válido.');
  const nome = texto(req.body?.nome, 200);
  if (nome.length < 3) throw new Erro(422, 'Informe o nome.');
  await gravarAssociados([{ documento, nome, tipo: req.body?.tipo === 'parceiro' ? 'parceiro' : 'corretor' }], false);
  res.json({ ok: true });
});

app.post('/api/associados/importar', admin, express.raw({ type: 'application/octet-stream', limit: '15mb' }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro(422, 'Arquivo vazio.');
  let lido;
  try {
    lido = await lerAssociados(req.body, String(req.query.arquivo ?? ''));
  } catch {
    throw new Erro(422, 'Não consegui ler a planilha. Use um arquivo .xlsx ou .csv.');
  }
  if (!lido.associados.length) throw new Erro(422, 'Nenhum CPF ou CNPJ válido encontrado na planilha.');
  const substituir = req.query.substituir === '1';
  if (req.query.confirmar === '1') await gravarAssociados(lido.associados, substituir);
  res.json({
    gravado: req.query.confirmar === '1',
    validos: lido.associados.length,
    ignoradas: lido.ignoradas,
    linhas: lido.total,
    amostra: lido.associados.slice(0, 5),
  });
});

app.delete('/api/associados/:id', admin, async (req, res) => {
  await q('update associados set ativo = false, atualizado_em = now() where id = $1', [Number(req.params.id) || 0]);
  res.json({ ok: true });
});

// ---------- Parceiros (seguradoras que dão a identidade visual do evento) ----------
app.get('/api/parceiros', equipe, async (req, res) => {
  res.json(await q('select id, nome, logo, cor, cor_destaque from parceiros order by nome'));
});
app.post('/api/parceiros', organiza, async (req, res) => {
  const nome = texto(req.body?.nome, 80);
  if (nome.length < 2) throw new Erro(422, 'Informe o nome do parceiro.');
  const cor = String(req.body?.cor ?? '');
  const destaque = String(req.body?.cor_destaque ?? '');
  if (!/^#[0-9a-f]{6}$/i.test(cor) || !/^#[0-9a-f]{6}$/i.test(destaque)) throw new Erro(422, 'Escolha as duas cores.');
  const logo = req.body?.logo ? String(req.body.logo) : null;
  if (logo && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > 500_000)) {
    throw new Erro(422, 'Não consegui usar essa imagem de logo. Tente um PNG ou JPG menor.');
  }
  const id = Number(req.body?.id) || 0;
  if (id) {
    // Sem logo novo, mantém o que já estava gravado.
    await q('update parceiros set nome=$1, cor=$2, cor_destaque=$3, logo=coalesce($4, logo) where id=$5', [nome, cor, destaque, logo, id]);
  } else {
    await q('insert into parceiros (nome, cor, cor_destaque, logo) values ($1,$2,$3,$4)', [nome, cor, destaque, logo]);
  }
  res.json({ ok: true });
});
// Parceiros do Sincor-GO já conhecidos. Inclui os que ainda não existem pelo nome e
// completa o logo de quem está só com o nome; nunca troca um logo já gravado.
async function carregarParceirosIniciais() {
  const lista = JSON.parse(await lerArquivo('parceiros-iniciais.json', 'utf8'));
  const existentes = new Map((await q('select id, lower(nome) as nome, logo from parceiros')).map((p) => [p.nome, p]));
  let novos = 0;
  let completados = 0;
  for (const p of lista) {
    const atual = existentes.get(p.nome.toLowerCase());
    if (!atual) {
      await q('insert into parceiros (nome, cor, cor_destaque, logo) values ($1,$2,$3,$4)', [p.nome, p.cor, p.cor_destaque, p.logo]);
      novos++;
    } else if (!atual.logo && p.logo) {
      await q('update parceiros set logo = $2, cor = $3, cor_destaque = $4 where id = $1', [atual.id, p.logo, p.cor, p.cor_destaque]);
      completados++;
    }
  }
  return { novos, completados };
}
app.post('/api/parceiros/iniciais', organiza, async (req, res) => {
  res.json(await carregarParceirosIniciais());
});
app.delete('/api/parceiros/:id', organiza, async (req, res) => {
  await q('delete from parceiros where id = $1', [Number(req.params.id) || 0]);
  res.json({ ok: true });
});

// ---------- Votações (ex.: Prêmio Bandeirante) ----------
// Vota quem tem registro de corretor na SUSEP, pessoa física ou jurídica: um voto por CPF ou CNPJ.
// O voto entra na hora, mas só é contado depois que a equipe confere o registro do eleitor.
// Nenhuma tela ou planilha mostra em quem cada eleitor votou; ao lacrar, o vínculo é apagado.
async function votacaoPorSlug(slug) {
  const [v] = await q('select * from votacoes where slug = $1', [slug]);
  if (!v) throw new Erro(404, 'Votação não encontrada.');
  return v;
}
async function votacaoPorId(id) {
  const [v] = await q('select * from votacoes where id = $1', [Number(id) || 0]);
  if (!v) throw new Erro(404, 'Votação não encontrada.');
  return v;
}
async function categoriasDe(votacaoId) {
  const cats = await q('select id, nome from vot_categorias where votacao_id = $1 order by ordem, id', [votacaoId]);
  const cands = await q(
    `select c.id, c.categoria_id, c.nome, c.detalhe from vot_candidatos c
     join vot_categorias k on k.id = c.categoria_id where k.votacao_id = $1 order by c.ordem, c.id`,
    [votacaoId],
  );
  return cats.map((k) => ({
    ...k,
    candidatos: cands.filter((c) => c.categoria_id === k.id).map(({ categoria_id, ...c }) => c),
  }));
}
function documentoEleitor(valor) {
  const doc = soDigitos(valor);
  if (!cpfValido(doc) && !cnpjValido(doc)) throw new Erro(422, 'Informe um CPF ou CNPJ válido.');
  return doc;
}

app.get('/api/publico/votacao/:slug', async (req, res) => {
  const v = await votacaoPorSlug(req.params.slug);
  res.json({
    nome: v.nome, descricao: v.descricao, status: v.status, tema: await temaDe(v.parceiro_id),
    categorias: v.status === 'aberta' ? await categoriasDe(v.id) : [],
  });
});

// Primeiro passo do eleitor: avisa logo se aquele documento já votou.
app.post('/api/publico/votacao/:slug/identificar', limite(40), async (req, res) => {
  const v = await votacaoPorSlug(req.params.slug);
  if (v.status !== 'aberta') throw new Erro(403, 'Esta votação não está aberta.');
  const doc = documentoEleitor(req.body?.documento);
  const [ja] = await q('select 1 as ok from vot_eleitores where votacao_id = $1 and documento = $2', [v.id, doc]);
  if (ja) throw new Erro(409, 'Já existe um voto registrado para este CPF/CNPJ.');
  res.json({ ok: true });
});

// "Não fui eu": quem encontra um voto já registrado no próprio documento avisa a equipe.
// Nada muda no voto; a equipe confere e decide se anula e libera um voto novo.
app.post('/api/publico/votacao/:slug/contestar', limite(10), async (req, res) => {
  const v = await votacaoPorSlug(req.params.slug);
  if (v.lacrada) throw new Erro(403, 'Esta votação já foi lacrada. Procure o Sincor-GO.');
  const doc = documentoEleitor(req.body?.documento);
  const nome = texto(req.body?.nome, 160);
  if (nome.length < 5) throw new Erro(422, 'Informe o seu nome completo.');
  const telefone = soDigitos(req.body?.telefone);
  if (telefone.length < 10 || telefone.length > 11) throw new Erro(422, 'Informe o celular com DDD.');
  const [el] = await q('select 1 as ok from vot_eleitores where votacao_id = $1 and documento = $2', [v.id, doc]);
  if (!el) throw new Erro(404, 'Não há voto registrado para este CPF/CNPJ.');
  const [{ n }] = await q('select count(*)::int as n from vot_contestacoes where votacao_id = $1 and documento = $2', [v.id, doc]);
  if (n < 3) {
    await q('insert into vot_contestacoes (votacao_id, documento, nome, telefone) values ($1,$2,$3,$4)', [v.id, doc, nome, telefone]);
    emSegundoPlano(avisarAdministradores({ titulo: 'Voto contestado', mensagem: `${v.nome}: alguém avisou que não reconhece um voto.`, url: `/admin#/votacao/${v.id}` })
      .catch((e) => console.error('aviso de contestação:', e.message)));
  }
  res.json({ ok: true });
});

app.post('/api/publico/votacao/:slug/voto', limite(20), async (req, res) => {
  const v = await votacaoPorSlug(req.params.slug);
  if (v.status !== 'aberta') throw new Erro(403, 'Esta votação não está aberta.');
  const e = req.body?.eleitor ?? {};
  const doc = documentoEleitor(e.documento);
  const nome = texto(e.nome, 160);
  if (nome.length < 5) throw new Erro(422, doc.length === 11 ? 'Informe o nome completo.' : 'Informe a razão social da corretora.');
  const susep = texto(e.susep, 30).replace(/[^0-9A-Za-z.\-/]/g, '');
  if (soDigitos(susep).length < 5) throw new Erro(422, 'Informe o número do registro SUSEP.');
  const telefone = soDigitos(e.telefone);
  if (telefone.length < 10 || telefone.length > 11) throw new Erro(422, 'Informe o celular com DDD.');
  if (req.body?.consentimento !== true) throw new Erro(422, 'É preciso aceitar o termo de uso dos dados.');

  // Confere cada escolha: a categoria é desta votação e o candidato é daquela categoria.
  const categorias = await categoriasDe(v.id);
  const escolhas = [];
  for (const [catId, candId] of Object.entries(req.body?.votos ?? {})) {
    const cat = categorias.find((k) => k.id === Number(catId));
    const cand = cat?.candidatos.find((c) => c.id === Number(candId));
    if (!cand) throw new Erro(422, 'Há uma escolha inválida na cédula. Recarregue a página e vote de novo.');
    escolhas.push([cat.id, cand.id]);
  }
  if (!escolhas.length) throw new Erro(422, 'Escolha pelo menos um indicado.');

  await tx(async (t) => {
    // Um por documento: se dois votos chegam juntos, o segundo espera o primeiro e não entra.
    const [el] = await t.q(
      'insert into vot_eleitores (votacao_id, documento, nome, susep, telefone) values ($1,$2,$3,$4,$5) on conflict (votacao_id, documento) do nothing returning id',
      [v.id, doc, nome, susep, telefone],
    );
    if (!el) throw new Erro(409, 'Já existe um voto registrado para este CPF/CNPJ.');
    const cedula = crypto.randomUUID();
    await t.q('insert into vot_cedulas (id, votacao_id, eleitor_id) values ($1,$2,$3)', [cedula, v.id, el.id]);
    for (const [cat, cand] of escolhas) {
      await t.q('insert into vot_votos (cedula_id, categoria_id, candidato_id) values ($1,$2,$3)', [cedula, cat, cand]);
    }
  });
  res.json({ ok: true });
});

const RESUMO_VOTACAO = `
  select v.*,
    (select count(*)::int from vot_eleitores e where e.votacao_id = v.id) as eleitores,
    (select count(*)::int from vot_eleitores e where e.votacao_id = v.id and e.situacao = 'pendente') as pendentes,
    (select count(*)::int from vot_eleitores e where e.votacao_id = v.id and e.situacao = 'validado') as validados,
    (select count(*)::int from vot_eleitores e where e.votacao_id = v.id and e.situacao = 'recusado') as recusados,
    (select count(distinct c.documento)::int from vot_contestacoes c where c.votacao_id = v.id and not c.resolvida) as contestados
  from votacoes v`;
const apuracaoTravada = (v) => Boolean(v.apurar_em && agoraLocal() < v.apurar_em);
function dataDaApuracao(valor) {
  const t = String(valor ?? '').trim();
  if (!t) return null;
  const real = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t) && !Number.isNaN(Date.parse(`${t}Z`)) && new Date(`${t}Z`).toISOString().slice(0, 16) === t;
  if (!real) throw new Erro(422, 'Informe a data e a hora da apuração.');
  return t;
}
async function votacaoCompleta(id) {
  const [v] = await q(`${RESUMO_VOTACAO} where v.id = $1`, [Number(id) || 0]);
  if (!v) throw new Erro(404, 'Votação não encontrada.');
  return { ...v, categorias: await categoriasDe(v.id) };
}

app.get('/api/votacoes', admin, async (req, res) => res.json(await q(`${RESUMO_VOTACAO} order by v.criado_em desc`)));
app.post('/api/votacoes', admin, async (req, res) => {
  const nome = texto(req.body?.nome, 120);
  if (nome.length < 3) throw new Erro(422, 'Informe o nome da votação.');
  let slug = slugDe(nome);
  for (let i = 2; (await q('select 1 as ok from votacoes where slug = $1', [slug])).length; i++) slug = `${slugDe(nome)}-${i}`;
  const [v] = await q('insert into votacoes (slug, nome, descricao) values ($1,$2,$3) returning id', [
    slug, nome, String(req.body?.descricao ?? '').trim().slice(0, 600) || null,
  ]);
  res.json(await votacaoCompleta(v.id));
});
app.get('/api/votacoes/:id', admin, async (req, res) => res.json(await votacaoCompleta(req.params.id)));
app.patch('/api/votacoes/:id', admin, async (req, res) => {
  const v = await votacaoPorId(req.params.id);
  const b = req.body ?? {};
  if (v.lacrada && b.status && b.status !== v.status) throw new Erro(409, 'Votação lacrada não pode ser reaberta.');
  const status = ['rascunho', 'aberta', 'encerrada'].includes(b.status) ? b.status : v.status;
  if (status === 'aberta' && !(await categoriasDe(v.id)).some((k) => k.candidatos.length)) {
    throw new Erro(422, 'Cadastre as categorias e os indicados antes de abrir a votação.');
  }
  const d = { parceiro: 'parceiro_id' in b ? Math.trunc(Number(b.parceiro_id)) || null : v.parceiro_id };
  await conferirParceiro(d);
  const apurarEm = 'apurar_em' in b ? dataDaApuracao(b.apurar_em) : v.apurar_em;
  // Com voto na urna, a trava só pode ficar mais longa: senão bastaria apagar a data para ver a parcial.
  if (apuracaoTravada(v) && (apurarEm === null || apurarEm < v.apurar_em)) {
    const [tem] = await q('select 1 as ok from vot_eleitores where votacao_id = $1 limit 1', [v.id]);
    if (tem) throw new Erro(409, 'Já há votos: a data da apuração só pode ser adiada.');
  }
  await q('update votacoes set nome=$1, descricao=$2, status=$3, parceiro_id=$4, apurar_em=$6 where id=$5', [
    texto(b.nome ?? v.nome, 120) || v.nome,
    'descricao' in b ? String(b.descricao ?? '').trim().slice(0, 600) || null : v.descricao,
    status, d.parceiro, v.id, apurarEm,
  ]);
  res.json(await votacaoCompleta(v.id));
});

// Substitui categorias e indicados de uma vez. Só enquanto ninguém votou.
app.put('/api/votacoes/:id/categorias', admin, async (req, res) => {
  const v = await votacaoPorId(req.params.id);
  const [tem] = await q('select 1 as ok from vot_cedulas where votacao_id = $1 limit 1', [v.id]);
  if (tem) throw new Erro(409, 'Já existem votos: as categorias e os indicados não podem mais ser alterados.');
  const cats = (Array.isArray(req.body?.categorias) ? req.body.categorias : [])
    .map((k) => ({
      nome: texto(k?.nome, 120),
      candidatos: (Array.isArray(k?.candidatos) ? k.candidatos : [])
        .map((c) => ({ nome: texto(c?.nome, 120), detalhe: texto(c?.detalhe, 120) || null }))
        .filter((c) => c.nome),
    }))
    .filter((k) => k.nome);
  if (cats.some((k) => k.candidatos.length < 2)) throw new Erro(422, 'Cada categoria precisa de pelo menos dois indicados.');
  await tx(async (t) => {
    await t.q('delete from vot_categorias where votacao_id = $1', [v.id]);
    for (const [i, k] of cats.entries()) {
      const [cat] = await t.q('insert into vot_categorias (votacao_id, nome, ordem) values ($1,$2,$3) returning id', [v.id, k.nome, i]);
      for (const [j, c] of k.candidatos.entries()) {
        await t.q('insert into vot_candidatos (categoria_id, nome, detalhe, ordem) values ($1,$2,$3,$4)', [cat.id, c.nome, c.detalhe, j]);
      }
    }
  });
  res.json(await votacaoCompleta(v.id));
});

// Lista de eleitores para conferência do registro. Não traz nenhuma informação do voto.
app.get('/api/votacoes/:id/eleitores', admin, async (req, res) => {
  const v = await votacaoPorId(req.params.id);
  const busca = texto(req.query.busca, 80);
  const situacao = ['pendente', 'validado', 'recusado'].includes(req.query.situacao) ? req.query.situacao : '';
  res.json(await q(
    `select e.id, e.nome, e.documento, e.susep, e.telefone, e.situacao, e.criado_em,
       exists(select 1 from associados a where a.ativo and a.documento = e.documento) as associado,
       -- Sinais para a conferência (nenhum deles revela o voto):
       -- quantos outros votos desta votação usaram o mesmo celular;
       (select count(*)::int from vot_eleitores o where o.votacao_id = e.votacao_id and o.telefone = e.telefone and o.id <> e.id) as mesmo_celular,
       -- o celular informado é diferente do que este CPF usou nos eventos;
       (exists(select 1 from participacoes p where (p.cpf = e.documento or p.cnpj = e.documento) and p.telefone is not null)
         and not exists(select 1 from participacoes p where (p.cpf = e.documento or p.cnpj = e.documento) and p.telefone = e.telefone)) as celular_diferente,
       -- alguém avisou que não reconhece este voto.
       (select json_build_object('nome', c.nome, 'telefone', c.telefone, 'quando', c.criado_em)
          from vot_contestacoes c where c.votacao_id = e.votacao_id and c.documento = e.documento and not c.resolvida
          order by c.id desc limit 1) as contestacao
     from vot_eleitores e
     where e.votacao_id = $1 and ($2 = '' or e.situacao = $2)
       and ($3 = '' or e.nome ilike '%' || $3 || '%' or ($4 <> '' and e.documento like '%' || $4 || '%'))
     order by exists(select 1 from vot_contestacoes c where c.votacao_id = e.votacao_id and c.documento = e.documento and not c.resolvida) desc,
       (e.situacao = 'pendente') desc, e.nome limit 3000`,
    [v.id, situacao, busca, soDigitos(busca)],
  ));
});
app.post('/api/vot-eleitores/:id/situacao', admin, async (req, res) => {
  const situacao = req.body?.situacao;
  if (!['pendente', 'validado', 'recusado'].includes(situacao)) throw new Erro(422, 'Situação inválida.');
  const [e] = await q(
    'select e.id, v.lacrada from vot_eleitores e join votacoes v on v.id = e.votacao_id where e.id = $1',
    [Number(req.params.id) || 0],
  );
  if (!e) throw new Erro(404, 'Eleitor não encontrado.');
  if (e.lacrada) throw new Erro(409, 'Votação lacrada: a conferência está encerrada.');
  await q('update vot_eleitores set situacao = $2, conferido_por = $3, conferido_em = now() where id = $1', [e.id, situacao, req.usuario.id]);
  res.json({ ok: true });
});

async function eleitorAberto(id) {
  const [e] = await q(
    'select e.id, e.votacao_id, e.documento, v.lacrada from vot_eleitores e join votacoes v on v.id = e.votacao_id where e.id = $1',
    [Number(id) || 0],
  );
  if (!e) throw new Erro(404, 'Eleitor não encontrado.');
  if (e.lacrada) throw new Erro(409, 'Votação lacrada: a conferência está encerrada.');
  return e;
}
// Anula o voto (apaga a cédula sem mostrar o conteúdo) e libera o CPF/CNPJ para votar de novo.
app.post('/api/vot-eleitores/:id/anular', admin, async (req, res) => {
  const e = await eleitorAberto(req.params.id);
  await tx(async (t) => {
    await t.q('delete from vot_cedulas where eleitor_id = $1', [e.id]);
    await t.q('delete from vot_eleitores where id = $1', [e.id]);
    await t.q('update vot_contestacoes set resolvida = true where votacao_id = $1 and documento = $2', [e.votacao_id, e.documento]);
  });
  res.json({ ok: true });
});
// A equipe conferiu e o voto é mesmo do titular: encerra o aviso e mantém o voto.
app.post('/api/vot-eleitores/:id/manter', admin, async (req, res) => {
  const e = await eleitorAberto(req.params.id);
  await q('update vot_contestacoes set resolvida = true where votacao_id = $1 and documento = $2', [e.votacao_id, e.documento]);
  res.json({ ok: true });
});

// Valida de uma vez os eleitores cujo CPF/CNPJ consta numa planilha de registros ativos.
app.post('/api/votacoes/:id/validar-planilha', admin, express.raw({ type: 'application/octet-stream', limit: '15mb' }), async (req, res) => {
  const v = await votacaoPorId(req.params.id);
  if (v.lacrada) throw new Erro(409, 'Votação lacrada: a conferência está encerrada.');
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro(422, 'Arquivo vazio.');
  let lido;
  try {
    lido = await lerAssociados(req.body, String(req.query.arquivo ?? ''));
  } catch {
    throw new Erro(422, 'Não consegui ler a planilha. Use um arquivo .xlsx ou .csv.');
  }
  const docs = lido.associados.map((a) => a.documento);
  const validados = await q(
    `update vot_eleitores set situacao = 'validado', conferido_por = $3, conferido_em = now()
     where votacao_id = $1 and situacao = 'pendente' and documento = any($2)
       -- Sinal de suspeita (mesmo celular em outro voto, celular diferente do usado nos eventos
       -- ou contestação aberta): fica pendente, para conferir um a um.
       and not exists(select 1 from vot_eleitores o where o.votacao_id = vot_eleitores.votacao_id and o.telefone = vot_eleitores.telefone and o.id <> vot_eleitores.id)
       and not (exists(select 1 from participacoes p where (p.cpf = vot_eleitores.documento or p.cnpj = vot_eleitores.documento) and p.telefone is not null)
                and not exists(select 1 from participacoes p where (p.cpf = vot_eleitores.documento or p.cnpj = vot_eleitores.documento) and p.telefone = vot_eleitores.telefone))
       and not exists(select 1 from vot_contestacoes c where c.votacao_id = vot_eleitores.votacao_id and c.documento = vot_eleitores.documento and not c.resolvida)
     returning id`,
    [v.id, docs, req.usuario.id],
  );
  const [{ n: suspeitos }] = await q(
    `select count(*)::int as n from vot_eleitores where votacao_id = $1 and situacao = 'pendente' and documento = any($2)`, [v.id, docs]);
  res.json({ na_planilha: docs.length, validados: validados.length, para_conferir: suspeitos });
});

// Apuração: conta só as cédulas de eleitores validados (ou todas as que restaram, se lacrada).
// Antes da data marcada, não sai nenhum número de voto, nem para o administrador.
app.get('/api/votacoes/:id/resultado', admin, async (req, res) => {
  const v = await votacaoCompleta(req.params.id);
  const cabecalho = {
    votacao: { id: v.id, nome: v.nome, status: v.status, lacrada: v.lacrada, apurar_em: v.apurar_em },
    eleitores: { total: v.eleitores, pendentes: v.pendentes, validados: v.validados, recusados: v.recusados },
  };
  if (apuracaoTravada(v)) return res.json({ ...cabecalho, bloqueada: true, categorias: [] });
  const contagem = await q(
    `select vt.candidato_id, count(*)::int as votos
     from vot_votos vt join vot_cedulas c on c.id = vt.cedula_id
     left join vot_eleitores e on e.id = c.eleitor_id
     where c.votacao_id = $1 and (c.eleitor_id is null or e.situacao = 'validado')
     group by vt.candidato_id`,
    [v.id],
  );
  const votosDe = new Map(contagem.map((c) => [c.candidato_id, c.votos]));
  res.json({
    ...cabecalho,
    bloqueada: false,
    categorias: v.categorias.map((k) => {
      const candidatos = k.candidatos
        .map((c) => ({ ...c, votos: votosDe.get(c.id) || 0 }))
        .sort((a, b) => b.votos - a.votos || a.nome.localeCompare(b.nome));
      return { id: k.id, nome: k.nome, total: candidatos.reduce((s, c) => s + c.votos, 0), candidatos };
    }),
  });
});

// Lacrar: descarta as cédulas de quem não foi validado e apaga o vínculo eleitor-cédula das demais.
app.post('/api/votacoes/:id/lacrar', admin, async (req, res) => {
  const v = await votacaoCompleta(req.params.id);
  if (v.status !== 'encerrada') throw new Erro(409, 'Encerre a votação antes de lacrar.');
  if (v.pendentes) throw new Erro(409, `Ainda há ${v.pendentes} eleitor(es) aguardando conferência. Valide ou recuse todos antes de lacrar.`);
  if (v.contestados) throw new Erro(409, `Há ${v.contestados} voto(s) contestado(s) sem decisão. Anule ou mantenha cada um antes de lacrar.`);
  await tx(async (t) => {
    await t.q(
      `delete from vot_cedulas c using vot_eleitores e
       where c.eleitor_id = e.id and c.votacao_id = $1 and e.situacao <> 'validado'`,
      [v.id],
    );
    await t.q('update vot_cedulas set eleitor_id = null where votacao_id = $1', [v.id]);
    await t.q('update votacoes set lacrada = true where id = $1', [v.id]);
  });
  res.json(await votacaoCompleta(v.id));
});

// ---------- Avisos no celular ----------
app.get('/api/avisos/chave', async (req, res) => res.json({ chave: (await chavesAvisos()).publicKey }));
app.post('/api/avisos/assinar', qualquer, async (req, res) => {
  await guardarAssinatura(req.body?.assinatura, { usuario: req.usuario.id });
  res.json({ ok: true });
});
app.post('/api/publico/convite/:token/avisos', limite(120), async (req, res) => {
  const p = await conviteDe(req.params.token);
  if (p.status !== 'ativo') throw new Erro(403, p.status === 'espera' ? 'Você ainda está na lista de espera.' : 'Este ingresso foi cancelado.');
  await guardarAssinatura(req.body?.assinatura, { participacao: p.id });
  res.json({ ok: true });
});
// Ao sair do painel, o aparelho deixa de receber os avisos da equipe.
app.post('/api/avisos/sair', qualquer, async (req, res) => {
  await q('delete from push_assinaturas where usuario_id = $1 and endpoint = $2', [req.usuario.id, String(req.body?.endpoint ?? '')]);
  res.json({ ok: true });
});
app.post('/api/avisos/teste', qualquer, limite(10), async (req, res) => {
  res.json(await avisarUsuario(req.usuario.id, { titulo: 'Sincor-GO Eventos', mensagem: 'Os avisos estão funcionando neste aparelho.' }));
});
app.get('/api/eventos/:id/aviso', organiza, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  const [c] = await q(
    `select count(distinct s.endpoint)::int as aparelhos, count(distinct p.id)::int as pessoas
     from push_assinaturas s join participacoes p on p.id = s.participacao_id where p.evento_id = $1 and p.status = 'ativo'`,
    [ev.id],
  );
  res.json(c);
});
app.post('/api/eventos/:id/aviso', organiza, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  const titulo = texto(req.body?.titulo, 60);
  const mensagem = texto(req.body?.mensagem, 180);
  if (titulo.length < 3 || mensagem.length < 3) throw new Erro(422, 'Escreva o título e a mensagem do aviso.');
  const r = await avisarParticipantes(ev.id, { titulo, mensagem });
  await q('insert into avisos_enviados (evento_id, titulo, mensagem, enviados, falhas, pedido_por) values ($1,$2,$3,$4,$5,$6)',
    [ev.id, titulo, mensagem, r.enviados, r.falhas, req.usuario.nome]);
  res.json(r);
});

// ---------- E-mails (Resend) ----------
app.get('/api/eventos/:id/emails', comunicacao, async (req, res) => {
  const ev = await eventoPorId(req.params.id);
  const [c] = await q(
    `select (count(*) filter (where m.status = 'enviado'))::int as enviados,
       (count(*) filter (where m.status = 'pendente'))::int as pendentes,
       (count(*) filter (where m.status = 'erro'))::int as erros
     from emails m join participacoes p on p.id = m.participacao_id where p.evento_id = $1`,
    [ev.id],
  );
  const [{ n: semEmail }] = await q(`select count(*)::int as n from participacoes where evento_id = $1 and status = 'ativo' and email is null`, [ev.id]);
  const [ultimo] = await q(
    `select m.erro from emails m join participacoes p on p.id = m.participacao_id
     where p.evento_id = $1 and m.erro is not null and m.status in ('pendente','erro') order by m.id desc limit 1`,
    [ev.id],
  );
  res.json({ ligado: emailLigado(), ...c, sem_email: semEmail, ultimo_erro: ultimo?.erro ?? null });
});
app.post('/api/participantes/:id/email', admin, async (req, res) => {
  const p = await participante(req.params.id);
  if (p.status !== 'ativo') throw new Erro(409, 'Inscrição cancelada não recebe e-mail.');
  if (!p.email) throw new Erro(422, 'Esta pessoa não tem e-mail cadastrado.');
  if (!emailLigado()) throw new Erro(409, 'O envio de e-mail ainda não está configurado neste painel.');
  await enfileirarConfirmacao(p.id, { reenvio: true, por: req.usuario.nome });
  res.json({ ok: true });
});
// Mostra como o e-mail vai ficar, sem enviar nada.
app.get('/api/participantes/:id/email-previa', admin, async (req, res) => {
  const d = await dadosDoEmail(Number(req.params.id) || 0);
  if (!d) throw new Erro(404, 'Participante não encontrado.');
  const tipo = ['lembrete', 'agradecimento'].includes(req.query.tipo) ? req.query.tipo : 'confirmacao';
  res.type('html').send(montarEmail(tipo, d, new Date(), `${req.protocol}://${req.get('host')}`).html);
});

// ---------- Depois do evento ----------
rotasPosEvento(app, { admin: organiza, gestor: admin, financas, comunicacao, eventoPorId, limite });

// ---------- Comunicação: régua, modelos e registro ----------
rotasComunicacao(app, { admin: comunicacao, eventoPorId, urlBase });
rotasEmailsCadastro(app, { admin: comunicacao });

// ---------- Site do sindicato: publicações e Instagram ----------
rotasSite(app, { escreve, publica });

// ---------- Início, resultados e banco de pessoas ----------
rotasResultados(app, { admin: organiza, gestor: admin, associado: ASSOC });

// ---------- Programação, avaliação, custos e visitas ----------
rotasDoEvento(app, { admin: organiza, financas, equipe, eventoPorId, conviteDe, limite });
rotasVisitas(app, { admin, equipe: atende });
rotasExclusao(app, { admin });

// ---------- Comitê de Ética ----------
rotasComite(app, { logado: qualquer, limite, senhaConfere, hashSenha });
rotasMembros(app, { qualquer, acessosAdm, limite, abrirSessao });

// ---------- Suporte ----------
rotasSuporte(app, { qualquer, limite });

// ---------- WhatsApp ----------
// Mensagem pronta para a equipe copiar ou abrir no WhatsApp (funciona mesmo sem o envio automático).
app.get('/api/participantes/:id/mensagem', equipe, async (req, res) => {
  const d = await dadosDoEmail(Number(req.params.id) || 0);
  if (!d || d.status !== 'ativo') throw new Erro(404, 'Participante não encontrado ou cancelado.');
  const [{ telefone }] = await q('select telefone from participacoes where id = $1', [d.id]);
  const texto = whats.textoMensagem(req.query.tipo === 'lembrete' ? 'lembrete' : 'confirmacao', d, urlBase(req));
  const numero = telefone ? whats.numeroBr(telefone) : '';
  res.json({ texto, link: `https://wa.me/${numero}?text=${encodeURIComponent(texto)}` });
});
app.get('/api/whatsapp', comunicacao, async (req, res) => res.json(await whats.resumo()));
app.post('/api/whatsapp/conectar', comunicacao, async (req, res) => res.json(await whats.conectar()));
app.post('/api/whatsapp/desconectar', comunicacao, async (req, res) => {
  await whats.ligarEnvio(false);
  await whats.desconectar();
  res.json({ ok: true });
});
app.post('/api/whatsapp/envio', comunicacao, async (req, res) => {
  await whats.ligarEnvio(req.body?.ativo === true);
  res.json(await whats.resumo());
});
app.post('/api/whatsapp/teste', comunicacao, limite(10), async (req, res) => {
  await whats.enviarTeste(req.body?.telefone);
  res.json({ ok: true });
});

// ---------- Equipe (caminho antigo, mantido para scripts e testes) ----------
// A tela agora é Membros e acessos; estas rotas viram perfis da tabela acessos.
app.get('/api/equipe', acessosAdm, async (req, res) => {
  res.json(await q(`select u.id, u.nome, u.email, u.papel, u.ativo,
    exists(select 1 from acessos a where a.usuario_id = u.id and a.modulo = 'comunicacao') as comunicacao from usuarios u order by u.nome`));
});
app.post('/api/equipe', acessosAdm, async (req, res) => {
  const nome = texto(req.body?.nome, 120);
  const email = texto(req.body?.email, 160).toLowerCase();
  const senha = String(req.body?.senha ?? '');
  if (nome.length < 3) throw new Erro(422, 'Informe o nome.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Erro(422, 'E-mail inválido.');
  if (senha.length < 8) throw new Erro(422, 'A senha precisa de pelo menos 8 caracteres.');
  const papel = req.body?.papel === 'admin' ? 'admin' : 'portaria';
  const [dup] = await q('select 1 as ok from usuarios where email = $1', [email]);
  if (dup) throw new Erro(409, 'Já existe um usuário com este e-mail.');
  await tx(async (db) => {
    const [{ id }] = await db.q('insert into usuarios (nome, email, senha, papel) values ($1,$2,$3,$4) returning id', [nome, email, hashSenha(senha), papel]);
    await concederPadrao(db, id, papel, req.usuario.nome);
    await anotarAcesso(db, req.usuario, { id, nome }, papel === 'admin' ? 'cadastrou como administrador' : 'cadastrou na portaria');
  });
  res.json({ ok: true });
});
app.post('/api/equipe/:id/comunicacao', acessosAdm, async (req, res) => {
  const id = Number(req.params.id) || 0;
  const [u] = await q('select id, nome, papel from usuarios where id = $1', [id]);
  if (!u) throw new Erro(404, 'Usuário não encontrado.');
  if (u.papel === 'admin') throw new Erro(422, 'O administrador já tem acesso à Comunicação.');
  const ativo = req.body?.ativo === true;
  await tx(async (db) => {
    if (ativo) await concederPadrao(db, id, null, req.usuario.nome, { comunicacao: true });
    else await db.q(`delete from acessos where usuario_id = $1 and modulo = 'comunicacao'`, [id]);
    await anotarAcesso(db, req.usuario, u, ativo ? 'liberou Comunicação (Completa)' : 'retirou Comunicação');
  });
  res.json({ ok: true });
});
app.post('/api/equipe/:id/ativo', acessosAdm, async (req, res) => {
  const id = Number(req.params.id) || 0;
  if (id === req.usuario.id) throw new Erro(422, 'Você não pode desativar o próprio usuário.');
  await q('update usuarios set ativo = $2 where id = $1', [id, req.body?.ativo === true]);
  await q('delete from sessoes where usuario_id = $1', [id]);
  res.json({ ok: true });
});

// ---------- Páginas ----------
const pagina = (arquivo) => (req, res) => res.sendFile(path.join(PUBLICO, arquivo));

// Páginas que circulam por link: o servidor escreve título, descrição e imagem de prévia
// (o que o WhatsApp mostra), porque ele não executa o JavaScript da página.
const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const quandoTexto = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(v || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` às ${m[4]}` : ''}` : v || '';
};
// Volta ao site do sindicato, nas páginas que trazem a marca. Só aparece com URL_SITE (http ou https) definida.
const voltarAoSite = () => {
  const u = (process.env.URL_SITE || '').trim();
  if (!/^https?:\/\//i.test(u)) return '';
  return `<a class="voltar-site" href="${escHtml(u)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>Voltar ao site</a>`;
};
const comPrevia = (arquivo, dados) => async (req, res) => {
  const base = urlBase(req);
  const d = (await dados(req.params)) || { titulo: 'Eventos | Sincor-GO', descricao: 'Eventos do Sindicato dos Corretores de Seguros de Goiás.' };
  const metas = [
    ['og:type', 'website'], ['og:locale', 'pt_BR'], ['og:site_name', 'Sincor-GO'],
    ['og:title', d.titulo], ['og:description', d.descricao],
    ['og:image', `${base}/marca/compartilhar.png`], ['og:image:width', '1200'], ['og:image:height', '630'],
  ].map(([p, c]) => `<meta property="${p}" content="${escHtml(c)}">`);
  metas.push(`<meta name="description" content="${escHtml(d.descricao)}">`, '<meta name="twitter:card" content="summary_large_image">');
  const html = (await lerArquivo(`public/${arquivo}`, 'utf8'))
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escHtml(d.titulo)}</title>\n${metas.join('\n')}`)
    .replace('<!--voltar-ao-site-->', () => voltarAoSite());
  res.type('html').send(html);
};
const resumoEvento = (ev) => [quandoTexto(ev.quando), ev.local].filter(Boolean).join(' · ');
const eventoDaPrevia = async (slug) => (await q('select nome, quando, local from eventos where slug = $1', [slug]))[0];

app.get('/', (req, res) => res.redirect('/admin'));
app.get('/e/:slug', comPrevia('inscricao.html', async ({ slug }) => {
  const ev = await eventoDaPrevia(slug);
  return ev && { titulo: `${ev.nome} | Sincor-GO`, descricao: `Faça sua inscrição. ${resumoEvento(ev)}`.trim() };
}));
app.get('/c/:slug', comPrevia('presenca.html', async ({ slug }) => {
  const ev = await eventoDaPrevia(slug);
  return ev && { titulo: `Presença · ${ev.nome}`, descricao: `Confirme sua presença. ${resumoEvento(ev)}`.trim() };
}));
// A prévia do convite não leva o nome da pessoa: o link pode ser colado em um grupo.
app.get('/i/:token', comPrevia('convite.html', async ({ token }) => {
  const [ev] = await q('select e.nome, e.quando, e.local from participacoes p join eventos e on e.id = p.evento_id where p.token = $1', [token]);
  return ev && { titulo: `Seu convite · ${ev.nome}`, descricao: resumoEvento(ev) || 'Convite do Sincor-GO.' };
}));
// Cadastro do corretor para se filiar: o endereço com o código (/cadastro/<código>) volta ao pedido em andamento.
app.get(['/cadastro', '/cadastro/:token'], comPrevia('cadastro.html', async () => ({ titulo: 'Filie-se | Sincor-GO', descricao: 'Cadastro de corretor de seguros (pessoa física ou jurídica) para se filiar ao SINCOR-GO.' })));
app.get('/v/:slug', comPrevia('votar.html', async ({ slug }) => {
  const [v] = await q('select nome from votacoes where slug = $1', [slug]);
  return v && { titulo: `${v.nome} | Votação Sincor-GO`, descricao: 'Vote pelo celular. Voto secreto, um por CPF ou CNPJ.' };
}));
app.get('/admin/entrada/:id', pagina('entrada.html'));
app.get('/admin', pagina('admin.html'));
app.get('/admin/portaria/:id', pagina('portaria.html'));
app.get('/admin/sorteio/:id', pagina('sorteio.html'));
// Leitores de PDF, Word e Excel do portal: saem do próprio servidor (pasta vendor, com as licenças).
app.use('/vendor/leitor', express.static(path.join(RAIZ, 'vendor'), { maxAge: '1d', index: false }));
app.get('/vendor/jsQR.js', (req, res) => res.sendFile(path.join(RAIZ, 'node_modules/jsqr/dist/jsQR.js')));
// Foto da tela para o suporte (html2canvas-pro, licença MIT).
app.get('/vendor/html2canvas-pro.js', (req, res) => res.sendFile(path.join(RAIZ, 'node_modules/html2canvas-pro/dist/html2canvas-pro.esm.js'), { maxAge: '1d' }));
// Teste de bancada da leitura facial: a biblioteca e os modelos saem do próprio servidor, sem endereço de fora.
const HUMAN = path.join(RAIZ, 'node_modules/@vladmandic/human');
const MODELOS_FACIAIS = new Set(['blazeface', 'facemesh', 'faceres', 'antispoof', 'liveness'].flatMap((m) => [`${m}.json`, `${m}.bin`]));
app.get('/admin/facial', pagina('facial.html'));
app.get('/admin/relatorio', pagina('relatorio.html'));
app.get('/vendor/human/human.esm.js', (req, res) => res.sendFile(path.join(HUMAN, 'dist/human.esm.js'), { maxAge: '1d' }));
app.get('/vendor/human/models/:arquivo', (req, res) => {
  if (!MODELOS_FACIAIS.has(req.params.arquivo)) throw new Erro(404, 'Arquivo não encontrado.');
  res.sendFile(path.join(HUMAN, 'models', req.params.arquivo), { maxAge: '1d' });
});
app.use(express.static(PUBLICO, { extensions: [], index: false }));

app.use('/api', (req, res) => res.status(404).json({ erro: 'Não encontrado.' }));
app.use((err, req, res, next) => {
  // 23505: o banco recusou um registro repetido (dois cliques, duas pessoas no mesmo instante).
  const status = err.status || (err.type === 'entity.too.large' ? 413 : err.code === '23505' ? 409 : 500);
  if (err.code === '23505') console.error('registro repetido:', err.constraint || err.table || '');
  else if (status >= 500) console.error(err);
  const mensagem = err instanceof Erro ? err.message : status === 413 ? 'Arquivo grande demais.'
    : status === 409 ? 'Isto já tinha sido registrado. Atualize a tela e confira.' : 'Erro inesperado. Tente de novo.';
  res.status(status).json({ erro: mensagem });
});

async function garantirAdmin() {
  const [tem] = await q('select 1 as ok from usuarios limit 1');
  if (tem) return;
  await carregarParceirosIniciais(); // banco novo já nasce com os parceiros do sindicato
  if (MODO_FUNCAO && !(process.env.ADMIN_EMAIL && process.env.ADMIN_SENHA)) throw new Erro(422, 'Defina ADMIN_EMAIL e ADMIN_SENHA antes de preparar o banco.');
  const email = (process.env.ADMIN_EMAIL || 'admin@sincor.local').toLowerCase();
  const senha = process.env.ADMIN_SENHA || crypto.randomBytes(9).toString('base64url');
  await tx(async (db) => {
    const [{ id }] = await db.q(`insert into usuarios (nome, email, senha, papel) values ('Administrador', $1, $2, 'admin') returning id`, [email, hashSenha(senha)]);
    await concederPadrao(db, id, 'admin', 'Primeiro acesso do portal');
  });
  console.log(`\nPrimeiro acesso criado:\n  e-mail: ${email}\n  senha:  ${process.env.ADMIN_SENHA ? '(a definida em ADMIN_SENHA)' : senha}\n`);
}

// Primeiro administrador, parceiros e dados fixos do Comitê. Não repete o que já existe.
async function prepararBanco() {
  await garantirAdmin();
  await semearComite();
}

export async function subir(porta = Number(process.env.PORT) || 3000) {
  const banco = await iniciar();
  // Na função isto roda uma vez só, pela rotina "preparar": várias cópias acordando juntas não podem criar em dobro.
  if (!MODO_FUNCAO) {
    await q('delete from travas'); // um programa só: trava que sobrou é de antes de reiniciar
    await prepararBanco();
  }
  iniciarEmails();
  await whats.iniciarWhats();
  return new Promise((resolve) => {
    const servidor = app.listen(porta, process.env.HOST || '127.0.0.1', () => {
      console.log(`Painel Sincor-GO no ar: http://localhost:${servidor.address().port}/admin  [banco: ${banco}]`);
      resolve(servidor);
    });
  });
}

if (!MODO_FUNCAO && process.argv[1] === fileURLToPath(import.meta.url)) subir();
