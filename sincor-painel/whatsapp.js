// WhatsApp do sindicato, pela Evolution API v2:
//   a equipe conecta o número lendo um QR Code, e o painel envia a confirmação da inscrição
//   e o lembrete no dia marcado no evento, uma mensagem por vez, com intervalo.
// Ligado quando EVOLUTION_URL e EVOLUTION_API_KEY estão definidos. A chave nunca vai para o navegador.
//
// Atenção: a conexão por QR Code não é a API oficial do WhatsApp. O intervalo e o limite por dia
// reduzem o risco de bloqueio do número, mas não o eliminam.
import crypto from 'node:crypto';
import { q } from './db.js';
import { MODO_FUNCAO } from './execucao.js';
import { agendar, comTrava } from './tarefas.js';
import { Erro, soDigitos } from './validar.js';
import { FUSO, diaEm, horaEm, quandoPorExtenso, proximidadeDe, jaComecou } from './datas.js';
import { lembretesDevidos } from './lembretes.js';

const MAX_TENTATIVAS = 3;
const env = (nome, padrao) => process.env[nome] || padrao;

export const whatsConfigurado = () => Boolean(process.env.EVOLUTION_URL && process.env.EVOLUTION_API_KEY);
const instancia = () => env('EVOLUTION_INSTANCIA', 'sincor-eventos');
const site = () => String(process.env.URL_PUBLICA || '').replace(/\/$/, '');
// Nunca menos de 60 segundos entre mensagens.
export const intervaloSeg = () => Math.max(60, Number(env('WHATS_INTERVALO_SEG', 60)) || 60);
export const limiteDia = () => Math.max(1, Number(env('WHATS_LIMITE_DIA', 300)) || 300);
// Janela em que o painel pode enviar (hora de início e de fim).
export function janela() {
  const [de, ate] = env('WHATS_HORARIO', '8-21').split('-').map(Number);
  return Number.isInteger(de) && Number.isInteger(ate) && de < ate ? [de, ate] : [8, 21];
}

// ---------- Texto das mensagens (também usado no botão "Copiar mensagem") ----------
// d: dados do participante e do evento. base: endereço do painel para o link do convite.
export function textoMensagem(tipo, d, base, agora = new Date()) {
  const primeiro = String(d.nome).split(' ')[0];
  const ingresso = d.ev_tipo === 'ingresso';
  const link = `${base}/i/${d.token}`;
  const espera = d.status === 'espera';
  const abertura = tipo === 'lembrete'
    ? `Olá, ${primeiro}! Passando para lembrar: o evento é ${proximidadeDe(d.ev_quando, agora)}.`
    : espera ? `Olá, ${primeiro}! As vagas acabaram e você está na lista de espera. Se abrir uma, avisamos por aqui.`
      : d.promovido_em ? `Olá, ${primeiro}! Abriu uma vaga e a sua inscrição está confirmada.`
        : ingresso ? `Olá, ${primeiro}! Seu ingresso foi emitido.` : `Olá, ${primeiro}! Sua inscrição está confirmada.`;
  const instrucao = espera ? 'Acompanhe a sua inscrição pelo link:' : ingresso && !d.tem_foto
    ? 'Abra o link e envie a sua selfie para liberar o QR Code de entrada:'
    : ingresso ? 'Seu ingresso com o QR Code de entrada (pessoal e de uso único):' : 'Seu convite com o QR Code para confirmar a presença:';
  return [
    abertura, '',
    `*${d.ev_nome}*`,
    d.ev_quando ? quandoPorExtenso(d.ev_quando) : null,
    d.ev_local || null, '',
    instrucao, link, '',
    'Sincor-GO',
  ].filter((l) => l !== null).join('\n');
}
export const numeroBr = (telefone) => {
  const n = soDigitos(telefone);
  return n.length === 10 || n.length === 11 ? `55${n}` : n;
};

// ---------- Evolution API ----------
let chamar = async (metodo, caminho, corpo) => {
  const base = String(process.env.EVOLUTION_URL).replace(/\/$/, '');
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { apikey: process.env.EVOLUTION_API_KEY, 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const detalhe = [j?.response?.message, j?.message, j?.error].flat().filter(Boolean).map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(' · ');
    throw Object.assign(new Error(detalhe || `resposta ${r.status}`), { status: r.status });
  }
  return j;
};
export const trocarEvolution = (fn) => { chamar = fn; }; // usado pelos testes

const rota = (inicio) => `${inicio}/${encodeURIComponent(instancia())}`;

// 'open' (conectado), 'connecting', 'close', 'inexistente' ou 'indisponivel'.
export async function estadoConexao() {
  try {
    const r = await chamar('GET', rota('/instance/connectionState'));
    return { estado: r?.instance?.state || r?.state || 'close' };
  } catch (e) {
    if (e.status === 404) return { estado: 'inexistente' };
    return { estado: 'indisponivel', detalhe: e.status === 401 || e.status === 403 ? 'A chave do Evolution foi recusada.' : e.message };
  }
}
async function numeroConectado() {
  try {
    const r = await chamar('GET', `/instance/fetchInstances?instanceName=${encodeURIComponent(instancia())}`);
    const i = (Array.isArray(r) ? r : [r]).find((x) => (x?.name || x?.instance?.instanceName) === instancia());
    return soDigitos(String(i?.ownerJid || i?.instance?.owner || i?.number || '').split('@')[0].split(':')[0]) || null;
  } catch {
    return null;
  }
}

// Devolve o QR Code para ler no celular. Cria a conexão no Evolution se ainda não existir.
export async function conectar() {
  exigirConfiguracao();
  let { estado, detalhe } = await estadoConexao();
  if (estado === 'indisponivel') throw new Erro(502, `Não consegui falar com o Evolution. ${detalhe || ''}`.trim());
  if (estado === 'open') return { estado, qr: null };
  let r;
  try {
    if (estado === 'inexistente') {
      r = await chamar('POST', '/instance/create', { instanceName: instancia(), integration: 'WHATSAPP-BAILEYS', qrcode: true });
    }
    if (!qrDe(r)) r = await chamar('GET', rota('/instance/connect'));
  } catch (e) {
    throw new Erro(502, e.status === 401 || e.status === 403
      ? 'A chave configurada não pode criar a conexão. Crie a instância no Evolution e use a chave dela.'
      : `O Evolution não gerou o QR Code: ${e.message}`);
  }
  return { estado: 'connecting', qr: qrDe(r) };
}
function qrDe(r) {
  const b64 = r?.base64 || r?.qrcode?.base64;
  if (typeof b64 !== 'string' || b64.length > 200_000) return null;
  const limpo = b64.replace(/^data:image\/png;base64,/, '');
  return /^[A-Za-z0-9+/=]+$/.test(limpo) ? `data:image/png;base64,${limpo}` : null;
}
export async function desconectar() {
  exigirConfiguracao();
  try {
    await chamar('DELETE', rota('/instance/logout'));
  } catch (e) {
    throw new Erro(502, `Não consegui desconectar: ${e.message}`);
  }
}
function exigirConfiguracao() {
  if (!whatsConfigurado()) throw new Erro(409, 'O WhatsApp ainda não está configurado neste painel.');
}
const enviarTexto = (numero, text) => chamar('POST', rota('/message/sendText'), { number: numero, text });

export async function enviarTeste(telefone) {
  exigirConfiguracao();
  const numero = numeroBr(telefone);
  if (numero.length < 12 || numero.length > 13) throw new Erro(422, 'Informe o celular com DDD.');
  try {
    await enviarTexto(numero, 'Teste do painel de eventos do Sincor-GO: o WhatsApp está conectado.');
  } catch (e) {
    throw new Erro(502, `A mensagem de teste não saiu: ${e.message}`);
  }
}

// ---------- Estado guardado no banco ----------
async function ler() {
  const [l] = await q(`select valor from config where chave = 'whatsapp'`);
  return { ativo: false, proximo: 0, ...(l ? JSON.parse(l.valor) : {}) };
}
async function gravar(mudanca) {
  const [l] = await q(
    `insert into config (chave, valor) values ('whatsapp', $1) on conflict (chave) do update set valor = (config.valor::jsonb || excluded.valor::jsonb)::text returning valor`,
    [JSON.stringify(mudanca)],
  );
  return { ativo: false, proximo: 0, ...JSON.parse(l.valor) };
}
export async function ligarEnvio(ativo) {
  if (ativo) {
    exigirConfiguracao();
    if (!site()) throw new Erro(409, 'Defina o endereço público do painel (URL_PUBLICA) antes de ligar o envio: ele vai no link das mensagens.');
  }
  await gravar({ ativo: Boolean(ativo) });
}

export async function resumo() {
  const cfg = await ler();
  const [c] = await q(
    `select (count(*) filter (where status = 'pendente'))::int as pendentes,
       (count(*) filter (where status = 'erro'))::int as erros,
       (count(*) filter (where status = 'enviado' and (enviado_em at time zone '${FUSO}')::date = $1::date))::int as hoje,
       (count(*) filter (where status = 'enviado'))::int as enviados
     from whats`,
    [diaEm(new Date())],
  );
  const [ultimo] = await q(`select erro from whats where erro is not null and status in ('erro','pendente') order by id desc limit 1`);
  const base = {
    configurado: whatsConfigurado(), instancia: instancia(), url_publica: Boolean(site()), ativo: cfg.ativo,
    intervalo: intervaloSeg(), limite_dia: limiteDia(), janela: janela(),
    ...c, ultimo_erro: ultimo?.erro ?? null,
  };
  if (!base.configurado) return { ...base, estado: 'nao_configurado', numero: null };
  const { estado, detalhe } = await estadoConexao();
  return { ...base, estado, detalhe: detalhe ?? null, numero: estado === 'open' ? await numeroConectado() : null };
}

// ---------- Fila ----------
const marca = (token) => crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);

export async function enfileirarWhats(participacaoId, tipo = 'confirmacao', ocasiao = '') {
  if (!whatsConfigurado()) return false;
  const [p] = await q(`select id, token, telefone from participacoes where id = $1 and status <> 'cancelado'`, [participacaoId]);
  if (!p?.telefone) return false;
  const novo = await q(
    `insert into whats (participacao_id, tipo, chave) values ($1, $2, $3) on conflict (chave) do nothing returning id`,
    [p.id, tipo, `${tipo}:${p.id}:${marca(p.token)}${ocasiao ? `:${ocasiao}` : ''}`],
  );
  return Boolean(novo.length);
}

// No dia e hora marcados no evento, põe na fila o lembrete de quem se inscreveu até ali e ainda não chegou.
export async function enfileirarLembretesWhats(agora = new Date()) {
  if (!whatsConfigurado()) return 0;
  const devidos = (await lembretesDevidos(agora)).filter((p) => p.telefone && !p.checkin_em);
  if (!devidos.length) return 0;
  const r = await q(
    `insert into whats (participacao_id, tipo, chave)
     select id, 'lembrete', chave from unnest($1::int[], $2::text[]) as x(id, chave)
     on conflict (chave) do nothing returning id`,
    [devidos.map((p) => p.id), devidos.map((p) => `lembrete:${p.id}:${marca(p.token)}:${p.dia}`)],
  );
  return r.length;
}

const mudar = (id, status, erro = null, esperaSeg = 0, contar = 0) =>
  q(
    `update whats set status = $2, erro = $3, tentativas = tentativas + $5,
       proxima_em = now() + ($4 || ' seconds')::interval, enviado_em = case when $2 = 'enviado' then now() end
     where id = $1`,
    [id, status, erro && String(erro).slice(0, 300), String(esperaSeg), contar],
  );

// Envia no máximo UMA mensagem por chamada, respeitando intervalo, janela e limite do dia.
export async function passoDaFila(opcoes = {}) {
  return comTrava('whats', 120, 'ocupado', () => passada(opcoes));
}

async function passada({ agora = new Date(), sorteio = () => crypto.randomInt(16) }) {
  // Com a trava na mão ninguém mais está enviando: o que ficou "enviando" é de uma passada que morreu.
  if (MODO_FUNCAO) await marcarInterrompidas();
  if (!whatsConfigurado() || !site()) return 'nao_configurado';
  const cfg = await ler();
  if (!cfg.ativo) return 'pausado';
  if (agora.getTime() < cfg.proximo) return 'esperando';
  const [de, ate] = janela();
  if (horaEm(agora) < de || horaEm(agora) >= ate) return 'fora_do_horario';
  const [{ n }] = await q(
    `select count(*)::int as n from whats where status = 'enviado' and (enviado_em at time zone '${FUSO}')::date = $1::date`,
    [diaEm(agora)],
  );
  if (n >= limiteDia()) return 'limite_do_dia';

  // Descarta o que perdeu o sentido antes de escolher a próxima.
  let item;
  let d;
  for (;;) {
    [item] = await q(
      `select *, (criado_em < now() - interval '48 hours') as velho from whats
       where status = 'pendente' and proxima_em <= now() order by (tipo = 'lembrete') desc, id limit 1`,
    );
    if (!item) return 'fila_vazia';
    [d] = await q(
      `select p.nome, p.telefone, p.token, p.status, p.checkin_em, p.promovido_em, (p.foto is not null) as tem_foto,
         e.nome as ev_nome, e.quando as ev_quando, e.local as ev_local, e.tipo as ev_tipo
       from participacoes p join eventos e on e.id = p.evento_id where p.id = $1`,
      [item.participacao_id],
    );
    const dia = String(d?.ev_quando || '').slice(0, 10);
    const comecou = item.tipo === 'lembrete' && (jaComecou(d?.ev_quando, agora) || d?.checkin_em);
    const fora = d?.status === 'cancelado' || (d?.status === 'espera' && item.tipo !== 'confirmacao');
    const inutil = !d?.telefone || fora || (dia && dia < diaEm(agora)) || comecou
      || (item.tipo === 'confirmacao' && item.velho);
    if (!inutil) break;
    const motivo = !d?.telefone ? 'Sem celular cadastrado'
      : fora ? 'Inscrição cancelada ou repassada'
      : item.tipo === 'lembrete' && d.checkin_em ? 'Já tinha confirmado presença'
      : item.tipo === 'confirmacao' && item.velho ? 'Passou de 48 horas na fila' : 'O evento já tinha começado';
    await mudar(item.id, 'descartado', motivo);
  }

  const { estado, detalhe } = await estadoConexao();
  if (estado !== 'open') {
    await gravar({ proximo: agora.getTime() + 60_000 });
    return `desconectado${detalhe ? `: ${detalhe}` : ''}`;
  }
  // O próximo horário é gravado antes do envio: nem um reinício do servidor solta duas seguidas.
  await gravar({ proximo: agora.getTime() + (intervaloSeg() + sorteio()) * 1000 });
  const numero = numeroBr(d.telefone);
  const mensagem = textoMensagem(item.tipo, d, site(), agora);
  await q('update whats set para = $2, texto = $3 where id = $1', [item.id, numero, mensagem]);
  await mudar(item.id, 'enviando');
  try {
    await enviarTexto(numero, mensagem);
    await mudar(item.id, 'enviado');
    return 'enviado';
  } catch (e) {
    if (e.status === 401 || e.status === 403) await mudar(item.id, 'pendente', e.message, 900);
    else if ((e.status >= 500 || e.status === 429) && item.tentativas + 1 < MAX_TENTATIVAS) await mudar(item.id, 'pendente', e.message, 300, 1);
    // Sem resposta do servidor não dá para saber se saiu: não repete, para não mandar em dobro.
    else await mudar(item.id, 'erro', e.status ? e.message : `Sem confirmação do envio (${e.message}). Não foi repetida.`, 0, 1);
    return 'falhou';
  }
}

const marcarInterrompidas = () =>
  q(`update whats set status = 'erro', erro = 'O servidor reiniciou durante o envio. Não foi repetida.' where status = 'enviando'`);

export async function iniciarWhats() {
  // Mensagem que ficou "enviando" quando o servidor parou: não se sabe se saiu.
  if (!MODO_FUNCAO) await marcarInterrompidas();
  if (process.env.WHATS_AUTOMATICO === '0') return;
  agendar('whatsapp-lembretes', 60_000, () => enfileirarLembretesWhats());
  agendar('whatsapp', 5_000, () => passoDaFila());
}
