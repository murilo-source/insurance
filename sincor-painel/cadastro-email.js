// E-mails do cadastro do corretor (Resend): protocolo, assinatura, análise, pendência de documentos, aprovação,
// recuperação do link e lembrete de cadastro não enviado. Só estes saem. Pedido não aprovado ou aprovado com ressalva
// não gera e-mail nenhum: a secretaria trata por fora. Fila no banco, com nova tentativa se o envio falhar.
import { q } from './db.js';
import { MODO_FUNCAO, lote } from './execucao.js';
import { comTrava } from './tarefas.js';
import { Erro } from './validar.js';
import { horaEm } from './datas.js';
import { emailLigado, enviarPeloResend } from './email.js';
import { moldura, paragrafo, botao, passos, rotulo, esc } from './email-modelos.js';
import { documentosExigidos } from './cadastro-pacote.js';

const MAX_TENTATIVAS = 6;
const site = () => String(process.env.URL_PUBLICA || '').replace(/\/$/, '');
const json = (v, vazio) => { try { return JSON.parse(v) ?? vazio; } catch { return vazio; } };
const primeiro = (nome) => String(nome || '').trim().split(/\s+/)[0] || '';

const cartaoProtocolo = (numero) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:2px 0 22px"><tr>
<td align="center" bgcolor="#f4f6fa" style="background:#f4f6fa;border:1px solid #e3e8f0;border-radius:18px;padding:18px 20px">
${rotulo('Protocolo', '#a07a2a')}<div style="font-size:26px;font-weight:800;letter-spacing:1px;color:#0e1622;margin-top:6px">${esc(numero)}</div></td></tr></table>`;

const lista = (itens) => `<ul style="margin:0 0 18px;padding-left:20px;font-size:15px;line-height:1.7;color:#344054">${itens.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;

// ---------- Textos e chaves de liga/desliga (editáveis em Comunicação › Filiação) ----------
// Variáveis nos textos: {primeiro_nome}, {nome} e {protocolo}. Os passos, o cartão do protocolo e o botão seguem fixos.
export const EMAILS_CADASTRO = {
  recebido: {
    nome: 'Pedido recebido', quando: 'Assim que o corretor envia o pedido (dados e documentos).',
    assunto: 'Recebemos o seu pedido de filiação · {protocolo}', titulo: 'Recebemos o seu pedido, {primeiro_nome}',
    intro: 'Seus dados e documentos chegaram ao Sincor-GO. Guarde o número do protocolo:',
  },
  assinatura: {
    nome: 'Formulário para assinar', quando: 'Quando a secretaria envia o formulário para assinatura pelo Autentique (o envio automático já é avisado no e-mail de pedido recebido).',
    assunto: 'Formulário para assinar · {protocolo}', titulo: 'O formulário está pronto para assinar',
    intro: 'Enviamos o formulário preenchido do pedido {protocolo} para este e-mail, pelo Autentique. Abra a mensagem (olhe também o spam), confira e assine. Quando você assinar, o pedido segue para o Comitê de Ética.',
  },
  analise: {
    nome: 'Pedido em análise', quando: 'Quando o pedido vai para o Comitê de Ética (assinatura recebida ou levado pela secretaria).',
    assunto: 'Pedido em análise no Comitê de Ética · {protocolo}', titulo: 'Seu pedido está em análise',
    intro: 'Recebemos tudo e o pedido foi para o Comitê de Ética do Sincor-GO. Se o Comitê precisar de algum documento ou ajuste, você recebe um e-mail com o que falta e como enviar.',
  },
  pendencia: {
    nome: 'Pendência de documentos', quando: 'Quando a secretaria pede documentos na ficha do pedido (botão "Pedir documentos"). O texto da pendência é escrito por ela em cada caso.',
    assunto: 'Precisamos de um ajuste nos documentos · {protocolo}', titulo: 'Falta resolver uma pendência',
    intro: 'Para seguir com o pedido {protocolo}, a secretaria do Sincor-GO precisa de ajuste nos documentos.',
  },
  aprovado: {
    nome: 'Pedido aprovado', quando: 'Quando a secretaria avisa a aprovação (botão na ficha, depois do parecer favorável). Pedido não aprovado ou com ressalva não recebe e-mail.',
    assunto: 'Seu pedido de filiação foi aprovado · {protocolo}', titulo: 'Pedido aprovado, {primeiro_nome}',
    intro: 'O Comitê de Ética do Sincor-GO aprovou o seu pedido de filiação.\n\nA secretaria do Sindicato entra em contato com você para os próximos passos. Seja bem-vindo(a)!',
  },
  acesso: {
    nome: 'Link de volta ao pedido', quando: 'Quando o corretor pede o link de volta na página do cadastro (informando CPF/CNPJ e o e-mail do cadastro).',
    assunto: 'Seu link do cadastro no Sincor-GO · {protocolo}', titulo: 'Acompanhe o seu pedido',
    intro: 'Aqui está o link para voltar ao seu pedido de filiação ao Sincor-GO.',
  },
  lembrete: {
    nome: 'Cadastro incompleto', quando: 'Uma vez, entre 9h e 18h, para quem começou o cadastro há 3 dias ou mais e não enviou. A secretaria também pode mandar pela ficha. Vem desligado.',
    assunto: 'Falta enviar o seu pedido de filiação · {protocolo}', titulo: 'Falta enviar o seu pedido',
    intro: 'Você começou o seu pedido de filiação ao Sincor-GO e ainda não enviou. O que foi salvo continua guardado: volte pelo botão abaixo, complete o que falta e envie.\n\nPedido não enviado é apagado 30 dias depois de começado.',
    ligadoPorPadrao: false,
  },
};
const ligadoPorPadrao = (tipo) => EMAILS_CADASTRO[tipo].ligadoPorPadrao !== false;
const DIAS_PARA_LEMBRAR = 3;
export const VARIAVEIS_EMAIL = ['{primeiro_nome}', '{nome}', '{protocolo}'];
const LIMITES = { assunto: 150, titulo: 120, intro: 1500 };

const subst = (texto, c) => String(texto).replace(/\{(primeiro_nome|nome|protocolo)\}/g, (_m, k) => ({ primeiro_nome: primeiro(c.nome), nome: c.nome || '', protocolo: c.numero || '' })[k]);

// Texto de cada tipo: o que a pessoa editou, ou o padrão.
export async function configuracao() {
  const linhas = await q('select tipo, ativo, assunto, titulo, intro, atualizado_em from cadastro_comunicacao');
  return Object.fromEntries(Object.entries(EMAILS_CADASTRO).map(([tipo, d]) => {
    const l = linhas.find((x) => x.tipo === tipo);
    return [tipo, {
      ativo: l ? l.ativo : ligadoPorPadrao(tipo),
      assunto: l?.assunto || d.assunto, titulo: l?.titulo || d.titulo, intro: l?.intro || d.intro,
      editado: Boolean(l && (l.assunto || l.titulo || l.intro)), atualizado_em: l?.atualizado_em || null,
    }];
  }));
}
export async function emailAtivo(tipo) { return (await configuracao())[tipo]?.ativo !== false; }

export async function guardarConfiguracao(tipo, b) {
  if (!EMAILS_CADASTRO[tipo]) return null;
  const [l] = await q('select ativo, assunto, titulo, intro from cadastro_comunicacao where tipo = $1', [tipo]);
  const novo = { ativo: b.ativo === undefined ? (l ? l.ativo : ligadoPorPadrao(tipo)) : Boolean(b.ativo) };
  for (const k of Object.keys(LIMITES)) {
    const v = b[k] === undefined ? undefined : String(b[k]).trim().slice(0, LIMITES[k]);
    // Vazio ou igual ao padrão: volta ao texto padrão.
    novo[k] = v === undefined ? (l?.[k] ?? null) : (v === '' || v === EMAILS_CADASTRO[tipo][k] ? null : v);
  }
  await q(
    `insert into cadastro_comunicacao (tipo, ativo, assunto, titulo, intro, atualizado_em) values ($1,$2,$3,$4,$5, now())
     on conflict (tipo) do update set ativo = $2, assunto = $3, titulo = $4, intro = $5, atualizado_em = now()`,
    [tipo, novo.ativo, novo.assunto, novo.titulo, novo.intro],
  );
  return (await configuracao())[tipo];
}

// ---------- Montagem ----------
const ROTULO_BOTAO = { recebido: 'Acompanhar o pedido', assinatura: 'Acompanhar o pedido', analise: 'Acompanhar o pedido', pendencia: 'Enviar os documentos', aprovado: '', acesso: 'Ver o pedido', lembrete: 'Continuar o cadastro' };
const PASSOS = (c) => (c.situacao === 'assinatura'
  ? ['Abra o e-mail do Autentique (olhe também o spam) e assine o formulário.', 'Assim que você assinar, o pedido segue para o Comitê de Ética.', 'A secretaria entra em contato quando houver novidade.']
  : ['A secretaria do Sincor-GO vai enviar o formulário preenchido para você assinar.', 'Depois da assinatura, o pedido segue para o Comitê de Ética.', 'Você acompanha tudo pelo botão abaixo.']);

// c: o cadastro (nome, numero, token, situacao, pendencia, slotsNomes). cfg: o texto em uso (veja configuracao).
export function montarEmailCadastro(tipo, c, cfg = EMAILS_CADASTRO[tipo], base = site()) {
  const link = `${base}/cadastro/${encodeURIComponent(c.token)}`;
  const assunto = subst(cfg.assunto, c);
  const titulo = subst(cfg.titulo, c);
  const intro = subst(cfg.intro, c);
  const botaoTexto = tipo === 'acesso' && c.situacao === 'rascunho' ? 'Continuar o cadastro' : ROTULO_BOTAO[tipo];
  const slots = c.slotsNomes || [];
  let miolo = paragrafo(esc(intro), 'white-space:pre-line');
  if (tipo === 'pendencia') {
    miolo += `${slots.length ? lista(slots) : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:0 0 20px"><tr><td style="background:#fbf1da;border-radius:14px;padding:14px 18px;font-size:14.5px;line-height:1.6;color:#4a3a10;white-space:pre-line">${esc(c.pendencia || '')}</td></tr></table>${paragrafo('Pelo botão abaixo você anexa os arquivos pedidos e envia. Não precisa preencher nada de novo.')}`;
  } else if (tipo !== 'lembrete') { // no lembrete, um cartão de protocolo pareceria pedido já recebido
    miolo += cartaoProtocolo(c.numero);
    if (tipo === 'recebido') miolo += `${paragrafo('<b>O que acontece agora</b>', 'margin-bottom:10px')}${passos(PASSOS(c))}`;
  }
  if (botaoTexto) miolo += botao(link, botaoTexto);
  const texto = [titulo, '', intro, '', tipo === 'pendencia' ? `${slots.map((t) => `- ${t}`).join('\n')}${slots.length ? '\n\n' : ''}${c.pendencia || ''}` : tipo === 'lembrete' ? '' : `Protocolo: ${c.numero}`,
    tipo === 'recebido' ? `\n${PASSOS(c).map((t, i) => `${i + 1}. ${t}`).join('\n')}` : '', botaoTexto ? `\n${botaoTexto}: ${link}` : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const html = moldura({
    site: base, d: {}, previa: `${c.numero}: ${titulo}`, chapeu: tipo === 'pendencia' ? 'Pendência' : 'Filiação', titulo, miolo,
    motivo: tipo === 'aprovado'
      ? 'Você recebeu este e-mail porque pediu filiação ao Sincor-GO pelo site.'
      : `Você recebeu este e-mail porque ${tipo === 'lembrete' ? 'começou um pedido de' : 'pediu'} filiação ao Sincor-GO pelo site. Se não foi você, pode ignorar esta mensagem.`,
  });
  return { assunto, html, texto };
}

// Coloca o e-mail na fila. Devolve false se o envio de e-mails não está ligado ou o cadastro não tem e-mail.
// extra distingue e-mails do mesmo tipo (por exemplo, cada pedido de pendência).
export async function enfileirar(cadastroId, tipo, extra = '') {
  if (!emailLigado() || !(await emailAtivo(tipo))) return false;
  const [c] = await q('select id, email from comite_cadastros where id = $1', [cadastroId]);
  if (!c?.email) return false;
  const r = await q(
    `insert into comite_cadastro_emails (cadastro_id, tipo, para, chave) values ($1,$2,$3,$4) on conflict (chave) do nothing returning id`,
    [c.id, tipo, c.email, `${c.id}:${tipo}:${extra}`],
  );
  if (r.length && !MODO_FUNCAO && process.env.EMAIL_AUTOMATICO !== '0') setImmediate(() => processarFila().catch((e) => console.error('e-mails do cadastro:', e.message)));
  return r.length > 0;
}

// Quem começou e parou: um lembrete por cadastro, em horário comercial. Quem já recebeu um (também pela secretaria) fica de fora.
export async function lembrarIncompletos(agora = new Date()) {
  const hora = horaEm(agora);
  if (hora < 9 || hora >= 18 || !emailLigado() || !(await emailAtivo('lembrete'))) return 0;
  const parados = await q(
    `select c.id from comite_cadastros c where c.situacao = 'rascunho' and coalesce(c.email, '') <> ''
       and c.criado_em <= $1::timestamptz - make_interval(days => $2) and c.criado_em > $1::timestamptz - interval '30 days'
       and not exists (select 1 from comite_cadastro_emails m where m.cadastro_id = c.id and m.tipo = 'lembrete')
     order by c.id`,
    [agora.toISOString(), DIAS_PARA_LEMBRAR],
  );
  let novos = 0;
  for (const c of parados) if (await enfileirar(c.id, 'lembrete')) novos++;
  return novos;
}

const mudar = (id, status, erro = null, esperaSeg = 0, contar = 0) =>
  q(
    `update comite_cadastro_emails set status = $2, erro = $3, tentativas = tentativas + $5,
       proxima_em = now() + ($4 || ' seconds')::interval, enviado_em = case when $2 = 'enviado' then now() end where id = $1`,
    [id, status, erro && String(erro).slice(0, 300), String(esperaSeg), contar],
  );

export async function processarFila(opcoes = {}) {
  if (!emailLigado()) return { enviados: 0 };
  return comTrava('emails-cadastro', lote('EMAIL_TRAVA_SEG', 900, 300), { enviados: 0 }, () => passada(opcoes));
}

async function passada({ pausaMs = 400 }) {
  let enviados = 0;
  const fila = await q(`select * from comite_cadastro_emails where status = 'pendente' and proxima_em <= now() order by id limit $1`, [lote('EMAIL_LOTE', 100, 10)]);
  const cfg = await configuracao();
  for (const item of fila) {
    if (cfg[item.tipo]?.ativo === false) { await mudar(item.id, 'descartado', 'Desativado em Comunicação'); continue; }
    const [c] = await q(
      `select id, numero, tipo, nome, email, token, situacao, dados, pendencia, pendencia_slots, pendencia_em, pendencia_resolvida_em from comite_cadastros where id = $1`,
      [item.cadastro_id],
    );
    const dados = json(c?.dados, {});
    if (!c?.email) { await mudar(item.id, 'descartado', 'Sem e-mail cadastrado'); continue; }
    if (item.tipo === 'pendencia' && (c.pendencia_resolvida_em || !c.pendencia_em || !item.chave.endsWith(`:${new Date(c.pendencia_em).getTime()}`))) {
      await mudar(item.id, 'descartado', 'A pendência já foi respondida ou trocada'); continue;
    }
    if (item.tipo === 'lembrete' && c.situacao !== 'rascunho') { await mudar(item.id, 'descartado', 'O pedido já foi enviado'); continue; }
    if (item.tipo === 'acesso' && Date.now() - new Date(item.criado_em).getTime() > 3600_000) { await mudar(item.id, 'descartado', 'Passou de uma hora na fila'); continue; }
    const nomes = new Map(documentosExigidos(c.tipo, dados).map((s) => [s.chave, `${s.grupo} · ${s.nome}`]));
    const m = montarEmailCadastro(item.tipo, { ...c, slotsNomes: json(c.pendencia_slots, []).map((k) => nomes.get(k)).filter(Boolean) }, cfg[item.tipo]);
    const corpo = { from: process.env.EMAIL_REMETENTE, to: [c.email], subject: m.assunto, html: m.html, text: m.texto };
    if (process.env.EMAIL_RESPOSTA) corpo.reply_to = process.env.EMAIL_RESPOSTA;
    try {
      await q('update comite_cadastro_emails set assunto = $2 where id = $1', [item.id, m.assunto]);
      await enviarPeloResend(corpo, `cadastro-${item.chave}`);
      await mudar(item.id, 'enviado');
      enviados++;
    } catch (e) {
      console.error('e-mail do cadastro não enviado:', e.message);
      if (e.status === 429) { await mudar(item.id, 'pendente', e.message, /quota/.test(e.nome || '') ? 3600 : 30); break; }
      if (e.status === 401 || e.status === 403) { await mudar(item.id, 'pendente', e.message, 900); break; }
      const temporario = !e.status || e.status >= 500;
      if (temporario && item.tentativas + 1 < MAX_TENTATIVAS) await mudar(item.id, 'pendente', e.message, 60 * 2 ** item.tentativas, 1);
      else await mudar(item.id, 'erro', e.message, 0, 1);
    }
    if (pausaMs) await new Promise((r) => setTimeout(r, pausaMs));
  }
  return { enviados };
}

// Histórico para a secretaria ver o que já saiu.
export const emailsDe = (cadastroId) =>
  q('select id, tipo, para, assunto, status, erro, criado_em, enviado_em from comite_cadastro_emails where cadastro_id = $1 order by id', [cadastroId]);

// ---------- Comunicação › Filiação: liga/desliga, textos e prévia (só administrador) ----------
export function rotasEmailsCadastro(app, { admin }) {
  const exemplo = { nome: 'Maria Aparecida Souza', numero: 'CAD-001/2026', token: 'exemplo-de-link', situacao: 'assinatura', pendencia: 'O RG está cortado. Envie a frente e o verso inteiros, em foco.', slotsNomes: ['Documentos pessoais · RG, frente e verso'] };
  const base = (req) => site() || `${req.protocol}://${req.get('host')}`;

  app.get('/api/comunicacao/filiacao', admin, async (req, res) => {
    const cfg = await configuracao();
    const contagem = await q(`select tipo, status, count(*)::int as n, max(coalesce(enviado_em, criado_em)) as ultimo from comite_cadastro_emails
      where criado_em > now() - interval '30 days' group by tipo, status`);
    const recentes = await q(`select m.id, m.tipo, m.para, m.assunto, m.status, m.erro, m.criado_em, m.enviado_em, c.numero, c.nome
      from comite_cadastro_emails m join comite_cadastros c on c.id = m.cadastro_id order by m.id desc limit 40`);
    res.json({
      ligado: emailLigado(), variaveis: VARIAVEIS_EMAIL,
      emails: Object.entries(EMAILS_CADASTRO).map(([tipo, d]) => ({
        tipo, nome: d.nome, quando: d.quando, ...cfg[tipo], padrao: { assunto: d.assunto, titulo: d.titulo, intro: d.intro },
        enviados: contagem.filter((x) => x.tipo === tipo && x.status === 'enviado').reduce((a, x) => a + x.n, 0),
        na_fila: contagem.filter((x) => x.tipo === tipo && x.status === 'pendente').reduce((a, x) => a + x.n, 0),
        com_erro: contagem.filter((x) => x.tipo === tipo && x.status === 'erro').reduce((a, x) => a + x.n, 0),
      })),
      recentes,
    });
  });

  app.put('/api/comunicacao/filiacao/:tipo', admin, async (req, res) => {
    if (!EMAILS_CADASTRO[req.params.tipo]) throw new Erro(404, 'E-mail desconhecido.');
    const novo = await guardarConfiguracao(req.params.tipo, req.body ?? {});
    res.json(novo);
  });

  // Prévia com o texto que ainda está sendo editado (sem gravar).
  app.post('/api/comunicacao/filiacao/:tipo/previa', admin, async (req, res) => {
    const tipo = req.params.tipo;
    if (!EMAILS_CADASTRO[tipo]) throw new Erro(404, 'E-mail desconhecido.');
    const salvo = (await configuracao())[tipo];
    const b = req.body ?? {};
    const pega = (k) => (typeof b[k] === 'string' && b[k].trim() ? b[k].trim().slice(0, LIMITES[k]) : salvo[k]);
    const m = montarEmailCadastro(tipo, exemplo, { assunto: pega('assunto'), titulo: pega('titulo'), intro: pega('intro') }, base(req));
    res.json({ assunto: m.assunto, html: m.html });
  });

  // Manda a prévia, com dados de exemplo, para o e-mail de quem está logado.
  app.post('/api/comunicacao/filiacao/:tipo/teste', admin, async (req, res) => {
    const tipo = req.params.tipo;
    if (!EMAILS_CADASTRO[tipo]) throw new Erro(404, 'E-mail desconhecido.');
    if (!emailLigado()) throw new Erro(409, 'O envio de e-mails não está ligado neste portal.');
    const para = req.usuario?.email;
    if (!para) throw new Erro(409, 'Seu usuário não tem e-mail cadastrado.');
    const salvo = (await configuracao())[tipo];
    const b = req.body ?? {};
    const pega = (k) => (typeof b[k] === 'string' && b[k].trim() ? b[k].trim().slice(0, LIMITES[k]) : salvo[k]);
    const m = montarEmailCadastro(tipo, exemplo, { assunto: pega('assunto'), titulo: pega('titulo'), intro: pega('intro') }, base(req));
    const corpo = { from: process.env.EMAIL_REMETENTE, to: [para], subject: `[TESTE] ${m.assunto}`, html: m.html, text: m.texto };
    if (process.env.EMAIL_RESPOSTA) corpo.reply_to = process.env.EMAIL_RESPOSTA;
    await enviarPeloResend(corpo, `cadastro-teste-${tipo}-${Date.now()}`);
    res.json({ para });
  });
}
