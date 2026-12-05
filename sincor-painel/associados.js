// Associados: cadastro, situação (ativo, suspenso, desligado), contribuições e adimplência, documentos,
// benefícios e orientações da área do associado, pedidos e o acesso do próprio associado (área logada).
// Nada sai por e-mail: o convite da área é um link que a equipe manda pelo WhatsApp.
import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import { q, tx } from './db.js';
import { Erro, texto, soDigitos, cpfValido, cnpjValido } from './validar.js';
import { lerAssociados } from './planilha.js';
import { hashSenha, senhaConfere } from './senhas.js';
import { hojeLocal } from './membros.js';
import { avisarUsuario } from './avisos.js';
import { contarTentativa, passouDoLimite } from './limites.js';
// "80,50", "80.50" e "1.250,00" (a mesma leitura dos preços dos eventos).
import { lerValor } from './evento-extras.js';

export const STATUS = { ativo: 'Ativo', suspenso: 'Suspenso', desligado: 'Desligado' };
export const MEIOS = { pix: 'Pix', boleto: 'Boleto', transferencia: 'Transferência', dinheiro: 'Dinheiro', cartao: 'Cartão', outro: 'Outro' };
export const PEDIDO_STATUS = { aberto: 'Aberto', andamento: 'Em andamento', atendido: 'Atendido', recusado: 'Recusado' };
const ARQUIVOS = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const NA_TELA = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const ARQUIVO_MAXIMO = 10 * 1024 * 1024;
const PRAZO_CONVITE_DIAS = 7;
const SESSAO_DIAS = 30;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const idDe = (v) => Math.trunc(Number(v)) || 0;
const SENHA_FALSA = hashSenha(crypto.randomBytes(12).toString('hex'));
const fmtDia = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
// "2026-09" vira "09/2026"; competência anual fica "2026".
const fmtComp = (c) => String(c || '').split('-').reverse().join('/');
const fmtValor = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataValida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

// Em atraso: contribuição aberta com vencimento antes de hoje (horário de Goiânia).
const HOJE = `(now() at time zone 'America/Sao_Paulo')::date`;
const RESUMO = `a.id, a.documento, a.nome, a.tipo, a.status, a.ativo, a.susep, a.email, a.telefone, a.cidade, a.cep, a.rua, a.numero, a.complemento, a.bairro, a.uf,
  a.filiado_em::text as filiado_em, a.ultimo_acesso, (a.senha is not null) as tem_acesso, associado_com_direitos(a.id) as com_direitos,
  (select count(*)::int from contribuicoes c where c.associado_id = a.id and c.situacao = 'aberta' and c.vencimento < ${HOJE}) as atrasadas,
  (select coalesce(sum(c.valor), 0)::text from contribuicoes c where c.associado_id = a.id and c.situacao = 'aberta' and c.vencimento < ${HOJE}) as valor_atrasado,
  (select min(c.vencimento)::text from contribuicoes c where c.associado_id = a.id and c.situacao = 'aberta' and c.vencimento < ${HOJE}) as atraso_desde,
  (select max(c.pago_em)::text from contribuicoes c where c.associado_id = a.id and c.situacao = 'paga') as ultimo_pagamento`;
const CONTRIB = `c.id, c.associado_id, c.competencia, c.descricao, c.vencimento::text as vencimento, c.valor::text as valor, c.situacao,
  c.pago_em::text as pago_em, c.valor_pago::text as valor_pago, c.meio, c.baixa_por, c.baixa_em, c.motivo, c.criada_por, c.criada_em,
  c.plano, c.parcela, c.parcelas, c.grupo, c.valor_cheio::text as valor_cheio, c.desconto::text as desconto, c.desconto_motivo, c.desconto_pedido::text as desconto_pedido,
  (c.situacao = 'aberta' and c.vencimento < ${HOJE}) as atrasada`;

export const anotar = (db, autor, associadoId, acao) =>
  db.q('insert into associados_registro (associado_id, autor_id, autor_nome, acao) values ($1,$2,$3,$4)',
    [associadoId, autor?.id ?? null, autor?.nome || 'Portal', acao]);

async function ajustes() {
  const linhas = await q(`select chave, valor from config where chave in ('associados_pausa_dias','associados_como_pagar','associados_padrao','associados_alcadas')`);
  const c = Object.fromEntries(linhas.map((l) => [l.chave, l.valor]));
  let padrao = {};
  let alcadas = {};
  try { padrao = JSON.parse(c.associados_padrao || '{}'); } catch { /* fica vazio */ }
  try { alcadas = JSON.parse(c.associados_alcadas || '{}'); } catch { /* fica vazio */ }
  return {
    pausa_dias: c.associados_pausa_dias ? Number(c.associados_pausa_dias) : null,
    como_pagar: c.associados_como_pagar || '',
    padrao: {
      descricao: padrao.descricao || 'Mensalidade', valor: padrao.valor || '', dia: padrao.dia || 10,
      // Anuidade: valor cheio do ano, desconto de quem paga à vista (regra da Diretoria) e o máximo de parcelas.
      anual: padrao.anual || '', avista_pct: Number(padrao.avista_pct) || 0, parcelas_max: Number(padrao.parcelas_max) || 12,
    },
    // Desconto máximo (em %) que cada perfil dá sozinho. Acima disso, o desconto espera um gestor aprovar.
    alcadas: { financeiro: Number(alcadas.financeiro) || 0, gestor: Number(alcadas.gestor) || 0 },
  };
}

function lerDocumento(v) {
  const d = soDigitos(v);
  if (!cpfValido(d) && !cnpjValido(d)) throw new Erro(422, 'Informe um CPF ou CNPJ válido.');
  return d;
}
function camposCadastro(b, atual = {}) {
  const v = (k, max) => (b[k] !== undefined ? texto(b[k], max) : atual[k] ?? '');
  const nome = v('nome', 200);
  if (nome.length < 3) throw new Erro(422, 'Informe o nome.');
  const email = v('email', 160).toLowerCase();
  if (email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(email)) throw new Erro(422, 'E-mail inválido.');
  const telefone = b.telefone !== undefined ? soDigitos(b.telefone) : atual.telefone || '';
  if (telefone && (telefone.length < 10 || telefone.length > 11)) throw new Erro(422, 'Informe o telefone com DDD.');
  const filiado = b.filiado_em !== undefined ? String(b.filiado_em || '') : atual.filiado_em || '';
  if (filiado && (!dataValida(filiado) || filiado > hojeLocal())) throw new Erro(422, 'Data de filiação inválida.');
  const tipo = b.tipo !== undefined ? (b.tipo === 'parceiro' ? 'parceiro' : 'corretor') : atual.tipo || 'corretor';
  const cep = b.cep !== undefined ? soDigitos(b.cep) : atual.cep || '';
  if (cep && cep.length !== 8) throw new Erro(422, 'CEP inválido: são 8 números.');
  const uf = v('uf', 20).toUpperCase();
  if (uf && !/^[A-Z]{2}$/.test(uf)) throw new Erro(422, 'UF inválida: use a sigla (ex.: GO).');
  return {
    nome, tipo, email: email || null, telefone: telefone || null, susep: v('susep', 40) || null, cidade: v('cidade', 80) || null,
    cep: cep || null, rua: v('rua', 160) || null, numero: v('numero', 20) || null, complemento: v('complemento', 80) || null, bairro: v('bairro', 80) || null, uf: uf || null,
    filiado_em: filiado || null, observacoes: b.observacoes !== undefined ? String(b.observacoes ?? '').trim().slice(0, 2000) || null : atual.observacoes ?? null,
  };
}
// ---------- Formas de lançamento, desconto e alçada ----------
// Contas em centavos para a soma das parcelas fechar com o total.
export const PLANOS = { mensal: 'Mensal', anual: 'Anuidade à vista', parcelado: 'Anuidade parcelada' };
const centavos = (v) => Math.round(Number(v) * 100);
const reais = (c) => (c / 100).toFixed(2);
// 1000 em 3 vira [334, 333, 333]: o centavo que sobra vai nas primeiras.
const dividir = (total, n) => Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));
// Mesmo dia nos meses seguintes; dia 31 em mês curto vira o último dia do mês.
function somarMeses(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}
// Mensal: um mês (competência AAAA-MM). Anuidade: o ano (AAAA), à vista (com o desconto da regra) ou em parcelas.
function lerPlano(b, aj) {
  const plano = PLANOS[b.plano] ? b.plano : 'mensal';
  const vencimento = String(b.vencimento || '');
  if (!dataValida(vencimento)) throw new Erro(422, plano === 'parcelado' ? 'Informe o vencimento da 1ª parcela.' : 'Informe o vencimento.');
  const cheio = lerValor(b.valor);
  if (plano === 'mensal') {
    const competencia = texto(b.competencia, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(competencia)) throw new Erro(422, 'Informe o mês da competência.');
    const descricao = texto(b.descricao, 80) || aj.padrao.descricao;
    if (descricao.length < 3) throw new Erro(422, 'Informe a descrição (ex.: Mensalidade).');
    return { plano, competencia, descricao, vencimento, cheio, parcelas: 1, regra: 0 };
  }
  const ano = String(b.ano || b.competencia || '').slice(0, 4);
  if (!/^20\d{2}$/.test(ano)) throw new Erro(422, 'Informe o ano da anuidade.');
  const parcelas = plano === 'parcelado' ? Math.trunc(Number(b.parcelas)) : 1;
  if (plano === 'parcelado' && !(parcelas >= 2 && parcelas <= aj.padrao.parcelas_max)) throw new Erro(422, `Parcelas: de 2 a ${aj.padrao.parcelas_max}.`);
  // O desconto de quem paga a anuidade à vista é regra da Diretoria: entra sozinho, sem alçada.
  const regra = plano === 'anual' ? Math.round((centavos(cheio) * aj.padrao.avista_pct) / 100) : 0;
  return { plano, competencia: ano, descricao: `Anuidade ${ano}`, vencimento, cheio, parcelas, regra };
}
// Desconto extra, em % ou em R$, sempre com motivo. 100% não é desconto: é isenção (cancelar com o motivo).
function lerDesconto(b, base) {
  const bruto = String(b.desconto ?? '').trim();
  if (!bruto || /^0+([.,]0+)?$/.test(bruto)) return { c: 0, pct: 0 };
  let c;
  if (b.desconto_tipo === 'valor') c = centavos(lerValor(bruto));
  else {
    const pct = Number(bruto.replace('%', '').replace(',', '.'));
    if (!(pct > 0 && pct <= 100)) throw new Erro(422, 'Desconto em %: um número de 0 a 100.');
    c = Math.round((base * pct) / 100);
  }
  if (c >= base) throw new Erro(422, 'Desconto do valor inteiro é isenção: cancele a contribuição e escreva o motivo.');
  const motivo = texto(b.desconto_motivo, 300);
  if (motivo.length < 5) throw new Erro(422, 'Escreva o motivo do desconto.');
  return { c, pct: Math.round((c / base) * 10000) / 100, motivo };
}
const alcadaDe = (usuario, aj) => aj.alcadas[usuario.acessos?.associados] ?? 0;
const fmtPct = (p) => `${String(p).replace('.', ',')}%`;
// As linhas do lançamento: valor de cada parcela, o cheio, o desconto já dado e o que espera aprovação.
function montarLinhas(p, extra, aprovado) {
  const cheioC = centavos(p.cheio);
  const totalC = cheioC - p.regra - (aprovado ? extra : 0);
  const n = p.parcelas;
  const cheios = dividir(cheioC, n);
  const valores = dividir(totalC, n);
  const pedidos = dividir(aprovado ? 0 : extra, n);
  return valores.map((v, i) => ({
    competencia: p.competencia, descricao: p.descricao, vencimento: somarMeses(p.vencimento, i),
    valor: reais(v), valor_cheio: reais(cheios[i]), desconto: reais(cheios[i] - v), desconto_pedido: pedidos[i] ? reais(pedidos[i]) : null,
    parcela: n > 1 ? i + 1 : null, parcelas: n > 1 ? n : null,
  }));
}
// Anuidade e mensalidade do mesmo ano não se somam: quem pagou o ano não recebe a mensalidade, e vice-versa.
async function cobreAno(db, associadoId, p, aj) {
  const ano = p.competencia.slice(0, 4);
  if (p.plano === 'mensal') {
    if (p.descricao.toLowerCase() !== aj.padrao.descricao.toLowerCase()) return '';
    const [x] = await db.q(`select descricao from contribuicoes where associado_id = $1 and situacao <> 'cancelada' and competencia = $2 and plano in ('anual','parcelado') limit 1`, [associadoId, ano]);
    return x ? `Já tem ${x.descricao}: a ${p.descricao.toLowerCase()} de ${fmtComp(p.competencia)} seria cobrança em dobro.` : '';
  }
  const [x] = await db.q(`select descricao, competencia from contribuicoes where associado_id = $1 and situacao <> 'cancelada'
    and (competencia = $2 or (plano = 'mensal' and competencia like $2 || '-%' and lower(descricao) = lower($3))) order by competencia limit 1`, [associadoId, ano, aj.padrao.descricao]);
  if (!x) return '';
  return x.competencia === ano ? `Já tem ${x.descricao}.` : `Já tem ${x.descricao.toLowerCase()} em ${ano} (${fmtComp(x.competencia)}): a anuidade seria cobrança em dobro. Cancele as mensalidades antes.`;
}
// Grava as linhas; com desconto acima da alçada, abre o pedido de aprovação ligado a elas.
async function gravarLinhas(db, usuario, associadoId, p, linhas, d, { lote = false } = {}) {
  const grupo = linhas.length > 1 ? crypto.randomUUID() : null;
  const motivoDesconto = [p.regra ? 'Desconto à vista (regra da Diretoria)' : '', d.c && !linhas[0].desconto_pedido ? d.motivo : ''].filter(Boolean).join('; ') || null;
  const ids = [];
  for (const l of linhas) {
    const [x] = await db.q(`insert into contribuicoes (associado_id, competencia, descricao, vencimento, valor, criada_por, plano, parcela, parcelas, grupo, valor_cheio, desconto, desconto_motivo, desconto_pedido)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
    [associadoId, l.competencia, l.descricao, l.vencimento, l.valor, usuario.nome, p.plano, l.parcela, l.parcelas, grupo, l.valor_cheio, l.desconto, Number(l.desconto) ? motivoDesconto : null, l.desconto_pedido]).catch((e) => {
      if (e.code === '23505') throw new Erro(409, `Já existe ${l.descricao} ${fmtComp(l.competencia)}${l.parcela ? ` (parcela ${l.parcela})` : ''} para este associado.`);
      throw e;
    });
    ids.push(x.id);
  }
  const total = linhas.reduce((s, l) => s + centavos(l.valor), 0);
  const forma = p.parcelas > 1 ? `em ${p.parcelas} parcelas de ${fmtValor(linhas[0].valor)}` : `à vista, ${fmtValor(reais(total))}`;
  const dado = linhas.reduce((s, l) => s + centavos(l.desconto), 0);
  await anotar(db, usuario, associadoId, `lançou ${p.descricao}${p.plano === 'mensal' ? ` ${fmtComp(p.competencia)}` : ''}${lote ? ' em lote' : ''} ${p.plano === 'mensal' ? `(${fmtValor(linhas[0].valor)}, vence ${fmtDia(linhas[0].vencimento)})` : forma}${dado ? ` com desconto de ${fmtValor(reais(dado))}` : ''}`);
  if (linhas[0].desconto_pedido) {
    await db.q(`insert into contribuicoes_descontos (associado_id, contribuicoes, valor, percentual, base, motivo, pedido_por_id, pedido_por)
      values ($1,$2,$3,$4,$5,$6,$7,$8)`, [associadoId, ids, reais(d.c), d.pct, reais(total), d.motivo, usuario.id ?? null, usuario.nome]);
    await anotar(db, usuario, associadoId, `pediu aprovação de desconto de ${fmtPct(d.pct)} (${fmtValor(reais(d.c))}) em ${p.descricao}: ${d.motivo}`);
  }
  return ids;
}
function lerArquivo(req) {
  const nome = texto(req.query.nome, 150).replace(/[\\/"\r\n]/g, '-');
  const tipo = ARQUIVOS[nome.toLowerCase().split('.').pop()];
  if (!nome.includes('.') || !tipo) throw new Erro(422, 'Envie PDF, imagem, Word ou Excel.');
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro(422, 'Arquivo vazio.');
  return { nome, tipo, dados: req.body };
}
function enviarArquivo(res, a, conteudo, ver) {
  const naTela = NA_TELA.has(a.tipo) || (a.tipo === 'application/pdf' && ver);
  res.set({
    'Content-Type': a.tipo,
    'Content-Disposition': `${naTela ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
    'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    'Cache-Control': 'private, max-age=300',
  });
  res.send(Buffer.from(conteudo));
}
const recebe = express.raw({ type: 'application/octet-stream', limit: ARQUIVO_MAXIMO });

// Conteúdo de benefício ou orientação, como a secretaria escreve.
function lerConteudo(b) {
  const secao = b.secao === 'orientacao' ? 'orientacao' : 'beneficio';
  const titulo = texto(b.titulo, 120);
  if (titulo.length < 3) throw new Erro(422, 'Informe o título.');
  const categoria = texto(b.categoria, 60) || (secao === 'beneficio' ? 'Benefícios' : 'Orientações');
  const resumo = String(b.resumo ?? '').trim().slice(0, 3000);
  if (resumo.length < 10) throw new Erro(422, 'Escreva o resumo (o que é).');
  const lista = (v, max) => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((s) => texto(s, max)).filter(Boolean).slice(0, 20);
  const links = (Array.isArray(b.links) ? b.links : []).map((l) => ({ rotulo: texto(l?.rotulo, 120), url: String(l?.url ?? '').trim().slice(0, 600) }))
    .filter((l) => l.rotulo || l.url).slice(0, 12);
  for (const l of links) {
    if (!/^https:\/\/[^\s"'<>]+$/i.test(l.url)) throw new Erro(422, `Link inválido em "${l.rotulo || 'sem nome'}": use um endereço que comece com https://`);
    if (!l.rotulo) throw new Erro(422, 'Dê um nome a cada link.');
  }
  const aceita = b.aceita_pedido === true;
  return {
    secao, categoria, titulo, resumo, para_quem: String(b.para_quem ?? '').trim().slice(0, 1500) || null,
    passos: lista(b.passos, 600), documentos: lista(b.documentos, 300), contatos: String(b.contatos ?? '').trim().slice(0, 800) || null, links,
    aceita_pedido: aceita, rotulo_pedido: aceita ? texto(b.rotulo_pedido, 40) || 'Fazer pedido' : null,
    so_com_direitos: b.so_com_direitos !== false, conferir: String(b.conferir ?? '').trim().slice(0, 1500) || null,
    ordem: Math.max(0, Math.min(9999, idDe(b.ordem) || 100)), publicado: b.publicado === true,
  };
}

export function rotasAssociados(app, { logado, tem, limite, urlBase, producao }) {
  const ver = logado(tem('associados'));
  const cadastra = logado(tem('associados', 'gestor', 'secretaria'));
  const financeiro = logado(tem('associados', 'gestor', 'financeiro'));
  const gestor = logado(tem('associados', 'gestor'));
  const documentos = logado(tem('associados', 'gestor', 'secretaria', 'financeiro'));

  const associadoDe = async (id, db = { q }) => {
    const [a] = await db.q(`select ${RESUMO}, a.observacoes, a.status_motivo, a.cadastro_id, a.carteira, a.criado_em, a.atualizado_em from associados a where a.id = $1`, [idDe(id)]);
    if (!a) throw new Erro(404, 'Associado não encontrado.');
    return a;
  };

  // ---------- Painel ----------
  app.get('/api/associados/painel', ver, async (req, res) => {
    const [n] = await q(`select
        count(*) filter (where status = 'ativo')::int as ativos,
        count(*) filter (where status = 'suspenso')::int as suspensos,
        count(*) filter (where status = 'desligado')::int as desligados,
        count(*) filter (where status <> 'desligado' and associado_com_direitos(id))::int as com_direitos,
        count(*) filter (where status <> 'desligado' and senha is not null)::int as com_acesso
      from associados`);
    const [c] = await q(`select
        count(distinct associado_id) filter (where situacao = 'aberta' and vencimento < ${HOJE})::int as em_atraso,
        coalesce(sum(valor) filter (where situacao = 'aberta' and vencimento < ${HOJE}), 0)::text as valor_atrasado,
        coalesce(sum(valor) filter (where situacao = 'aberta' and vencimento >= ${HOJE}), 0)::text as a_vencer,
        coalesce(sum(valor_pago) filter (where situacao = 'paga' and to_char(pago_em, 'YYYY-MM') = to_char(${HOJE}, 'YYYY-MM')), 0)::text as recebido_mes,
        coalesce(sum(valor_pago) filter (where situacao = 'paga' and extract(year from pago_em) = extract(year from ${HOJE})), 0)::text as recebido_ano
      from contribuicoes c join associados a on a.id = c.associado_id where a.status <> 'desligado'`);
    const [p] = await q(`select count(*) filter (where status in ('aberto','andamento'))::int as pedidos from associados_pedidos`);
    const [dp] = await q(`select count(*)::int as descontos_pendentes from contribuicoes_descontos where situacao = 'pendente'`);
    const [f] = await q(`select count(*)::int as filiacoes from comite_cadastros k join comite_demandas d on d.id = k.demanda_id
      where d.parecer = 'favoravel' and d.situacao = 'concluida' and not exists (select 1 from associados a where a.documento = k.documento and a.status <> 'desligado')`);
    const meses = await q(`select to_char(pago_em, 'YYYY-MM') as mes, sum(valor_pago)::text as valor from contribuicoes
      where situacao = 'paga' and pago_em >= date_trunc('month', ${HOJE}) - interval '11 months' group by 1 order by 1`);
    res.json({ ...n, ...c, ...p, ...dp, ...f, meses, ajustes: await ajustes(), hoje: hojeLocal() });
  });

  // ---------- Lista e ficha ----------
  app.get('/api/associados', ver, async (req, res) => {
    const busca = texto(req.query.busca, 80);
    const digitos = soDigitos(busca);
    const filtro = String(req.query.filtro || 'quadro');
    const onde = {
      quadro: `a.status <> 'desligado'`,
      ativo: `a.status = 'ativo'`,
      suspenso: `a.status = 'suspenso'`,
      desligado: `a.status = 'desligado'`,
      atraso: `a.status <> 'desligado' and exists (select 1 from contribuicoes c where c.associado_id = a.id and c.situacao = 'aberta' and c.vencimento < ${HOJE})`,
      sem_direitos: `a.status <> 'desligado' and not associado_com_direitos(a.id)`,
      sem_acesso: `a.status <> 'desligado' and a.senha is null`,
      todos: 'true',
    }[filtro] || `a.status <> 'desligado'`;
    const linhas = await q(
      `select ${RESUMO} from associados a where ${onde}
         and ($1 = '' or a.nome ilike '%' || $1 || '%' or ($2 <> '' and (a.documento like '%' || $2 || '%' or a.susep like '%' || $2 || '%')))
       order by a.nome limit 500`, [busca, digitos]);
    const [{ total }] = await q(`select count(*)::int as total from associados a where ${onde}`);
    res.json({ linhas, total, status: STATUS });
  });

  app.get('/api/associados/ficha/:id', ver, async (req, res) => {
    const a = await associadoDe(req.params.id);
    const u = req.usuario.acessos.associados;
    const veDocs = u !== 'consulta';
    res.json({
      associado: a, perfil: u, status: STATUS, meios: MEIOS, pedido_status: PEDIDO_STATUS, hoje: hojeLocal(),
      contribuicoes: await q(`select ${CONTRIB} from contribuicoes c where c.associado_id = $1 order by c.vencimento desc, c.id desc`, [a.id]),
      documentos: veDocs ? await q('select id, origem, nome, tipo, tamanho, enviado_por, criado_em from associados_documentos where associado_id = $1 order by id', [a.id]) : [],
      pedidos: await q('select id, assunto, status, criado_em, respondido_em from associados_pedidos where associado_id = $1 order by id desc limit 50', [a.id]),
      registro: await q('select quando, autor_nome, acao from associados_registro where associado_id = $1 order by id desc limit 80', [a.id]),
      descontos: await q(`select id, contribuicoes, valor::text as valor, percentual::text as percentual, motivo, pedido_por, pedido_por_id, pedido_em, situacao, decidido_por, decidido_em, resposta
        from contribuicoes_descontos where associado_id = $1 order by id desc limit 30`, [a.id]),
      eu: req.usuario.id, alcada: alcadaDe(req.usuario, await ajustes()), planos: PLANOS,
      convite_aberto: Boolean((await q('select 1 as ok from associados_convites where associado_id = $1 and usado_em is null and expira > now()', [a.id]))[0]),
    });
  });

  app.post('/api/associados', cadastra, async (req, res) => {
    const documento = lerDocumento(req.body?.documento);
    const d = camposCadastro(req.body || {});
    const [dup] = await q('select id, status from associados where documento = $1', [documento]);
    if (dup) throw new Erro(409, dup.status === 'desligado' ? 'Este CPF/CNPJ já foi associado e está desligado. Abra a ficha e reative.' : 'Este CPF/CNPJ já está no quadro.');
    const id = await tx(async (db) => {
      const [{ id }] = await db.q(`insert into associados (documento, nome, tipo, email, telefone, susep, cidade, filiado_em, observacoes, cep, rua, numero, complemento, bairro, uf)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
      [documento, d.nome, d.tipo, d.email, d.telefone, d.susep, d.cidade, d.filiado_em || hojeLocal(), d.observacoes, d.cep, d.rua, d.numero, d.complemento, d.bairro, d.uf]);
      await anotar(db, req.usuario, id, 'cadastrou');
      return id;
    });
    res.json({ id });
  });

  app.patch('/api/associados/ficha/:id', cadastra, async (req, res) => {
    const a = await associadoDe(req.params.id);
    const d = camposCadastro(req.body || {}, a);
    await tx(async (db) => {
      await db.q(`update associados set nome = $2, tipo = $3, email = $4, telefone = $5, susep = $6, cidade = $7, filiado_em = $8, observacoes = $9,
        cep = $10, rua = $11, numero = $12, complemento = $13, bairro = $14, uf = $15, atualizado_em = now() where id = $1`,
        [a.id, d.nome, d.tipo, d.email, d.telefone, d.susep, d.cidade, d.filiado_em, d.observacoes, d.cep, d.rua, d.numero, d.complemento, d.bairro, d.uf]);
      const nomes = { nome: 'nome', tipo: 'tipo', email: 'e-mail', telefone: 'telefone', susep: 'SUSEP', filiado_em: 'data de filiação', observacoes: 'observações' };
      const endereco = ['cep', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];
      const mudou = Object.keys(nomes).filter((k) => (d[k] ?? '') !== (a[k] ?? '')).map((k) => nomes[k]);
      if (endereco.some((k) => (d[k] ?? '') !== (a[k] ?? ''))) mudou.push('endereço');
      if (mudou.length) await anotar(db, req.usuario, a.id, `mudou ${mudou.join(', ')}`);
    });
    res.json({ ok: true });
  });

  // Ativo, suspenso ou desligado. Suspender e desligar pedem o motivo; quem sai perde o acesso à área.
  app.post('/api/associados/ficha/:id/situacao', cadastra, async (req, res) => {
    const a = await associadoDe(req.params.id);
    const status = String(req.body?.status || '');
    if (!STATUS[status]) throw new Erro(422, 'Escolha a situação.');
    const motivo = texto(req.body?.motivo, 300);
    if (status !== 'ativo' && motivo.length < 5) throw new Erro(422, 'Escreva o motivo.');
    if (status === a.status) throw new Erro(422, `Já está ${STATUS[status].toLowerCase()}.`);
    await tx(async (db) => {
      await db.q('update associados set status = $2, ativo = $3, status_motivo = $4, atualizado_em = now() where id = $1', [a.id, status, status !== 'desligado', status === 'ativo' ? null : motivo]);
      if (status === 'desligado') {
        await db.q('delete from associados_sessoes where associado_id = $1', [a.id]);
        await db.q('delete from associados_convites where associado_id = $1 and usado_em is null', [a.id]);
      }
      await anotar(db, req.usuario, a.id, `${{ ativo: 'reativou', suspenso: 'suspendeu', desligado: 'desligou' }[status]}${motivo ? `: ${motivo}` : ''}`);
    });
    res.json({ ok: true });
  });

  // Planilha: acrescenta e atualiza. "Substituir" desliga quem não está nela (com o motivo registrado).
  app.post('/api/associados/importar', cadastra, recebe, async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro(422, 'Arquivo vazio.');
    let lido;
    try {
      lido = await lerAssociados(req.body, String(req.query.arquivo ?? ''));
    } catch {
      throw new Erro(422, 'Não consegui ler a planilha. Use um arquivo .xlsx ou .csv.');
    }
    if (!lido.associados.length) throw new Erro(422, 'Nenhum CPF ou CNPJ válido encontrado na planilha.');
    const substituir = req.query.substituir === '1';
    const docs = lido.associados.map((a) => a.documento);
    const [{ novos }] = await q('select ($2::int - count(*))::int as novos from associados where documento = any($1)', [docs, docs.length]);
    const [{ sairiam }] = substituir
      ? await q(`select count(*)::int as sairiam from associados where status <> 'desligado' and not (documento = any($1))`, [docs]) : [{ sairiam: 0 }];
    if (req.query.confirmar === '1') {
      await tx(async (db) => {
        if (substituir) {
          const sai = await db.q(`update associados set status = 'desligado', ativo = false, status_motivo = $2, atualizado_em = now()
            where status <> 'desligado' and not (documento = any($1)) returning id`, [docs, `Fora da planilha importada em ${fmtDia(hojeLocal())}`]);
          for (const s of sai) {
            await db.q('delete from associados_sessoes where associado_id = $1', [s.id]);
            await anotar(db, req.usuario, s.id, 'desligou: fora da planilha importada');
          }
        }
        for (let i = 0; i < lido.associados.length; i += 500) {
          const lote = lido.associados.slice(i, i + 500);
          const voltas = await db.q(
            `insert into associados (documento, nome, tipo, filiado_em)
             select d, n, t, $4::date from unnest($1::text[], $2::text[], $3::text[]) as x(d, n, t)
             on conflict (documento) do update set nome = excluded.nome, tipo = excluded.tipo, atualizado_em = now(),
               status = case when associados.status = 'desligado' then 'ativo' else associados.status end, ativo = true,
               status_motivo = case when associados.status = 'desligado' then null else associados.status_motivo end
             returning id, (xmax = 0) as novo`,
            [lote.map((a) => a.documento), lote.map((a) => a.nome), lote.map((a) => a.tipo), hojeLocal()]);
          for (const v of voltas) await anotar(db, req.usuario, v.id, v.novo ? 'cadastrou pela planilha' : 'atualizou pela planilha');
        }
      });
    }
    res.json({
      gravado: req.query.confirmar === '1', validos: lido.associados.length, ignoradas: lido.ignoradas, linhas: lido.total,
      novos, sairiam, amostra: lido.associados.slice(0, 5),
    });
  });

  // ---------- Filiações aprovadas pelo Comitê que ainda não viraram associados ----------
  app.get('/api/associados/filiacoes', cadastra, async (req, res) => {
    res.json(await q(`select k.id, k.numero, k.tipo, k.nome, k.documento, k.email, k.telefone, d.numero as demanda, d.concluida_em
      from comite_cadastros k join comite_demandas d on d.id = k.demanda_id
      where d.parecer = 'favoravel' and d.situacao = 'concluida'
        and not exists (select 1 from associados a where a.documento = k.documento and a.status <> 'desligado')
      order by d.concluida_em desc nulls last, k.id desc limit 100`));
  });
  app.post('/api/associados/filiacoes/:id', cadastra, async (req, res) => {
    const [k] = await q(`select k.*, d.concluida_em from comite_cadastros k join comite_demandas d on d.id = k.demanda_id
      where k.id = $1 and d.parecer = 'favoravel' and d.situacao = 'concluida'`, [idDe(req.params.id)]);
    if (!k) throw new Erro(404, 'Filiação aprovada não encontrada.');
    let dados = {};
    try { dados = JSON.parse(k.dados || '{}'); } catch { /* sem dados extras */ }
    const filiado = dataValida(String(k.concluida_em || '').slice(0, 10)) ? String(k.concluida_em).slice(0, 10) : hojeLocal();
    const id = await tx(async (db) => {
      const [ja] = await db.q('select id, status from associados where documento = $1', [k.documento]);
      if (ja && ja.status !== 'desligado') throw new Erro(409, 'Este CPF/CNPJ já está no quadro.');
      const cepFil = soDigitos(dados.cep);
      const ufFil = texto(dados.uf, 2).toUpperCase();
      const campos = [k.nome, 'corretor', k.email, soDigitos(k.telefone) || null, texto(dados.susep, 40) || null, texto(dados.cidade, 80) || null, filiado, k.id,
        cepFil.length === 8 ? cepFil : null, texto(dados.rua ?? dados.endereco, 160) || null, texto(dados.numero, 20) || null, texto(dados.complemento, 80) || null,
        texto(dados.bairro, 80) || null, /^[A-Z]{2}$/.test(ufFil) ? ufFil : null];
      let id;
      if (ja) {
        await db.q(`update associados set nome = $2, tipo = $3, email = $4, telefone = $5, susep = $6, cidade = $7, filiado_em = $8, cadastro_id = $9,
          cep = $10, rua = $11, numero = $12, complemento = $13, bairro = $14, uf = $15,
          status = 'ativo', ativo = true, status_motivo = null, atualizado_em = now() where id = $1`, [ja.id, ...campos]);
        id = ja.id;
      } else {
        [{ id }] = await db.q(`insert into associados (documento, nome, tipo, email, telefone, susep, cidade, filiado_em, cadastro_id, cep, rua, numero, complemento, bairro, uf)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`, [k.documento, ...campos]);
      }
      // Os documentos da filiação vêm junto (cópia), com a ficha assinada quando houver.
      await db.q(`insert into associados_documentos (associado_id, origem, nome, tipo, tamanho, conteudo, enviado_por)
        select $1, 'filiacao', nome, tipo, tamanho, conteudo, $3 from comite_cadastro_arquivos where cadastro_id = $2 order by id`, [id, k.id, `Filiação ${k.numero}`]);
      const ficha = k.assinado_arquivo || k.pacote;
      if (ficha) {
        await db.q(`insert into associados_documentos (associado_id, origem, nome, tipo, tamanho, conteudo, enviado_por) values ($1,'filiacao',$2,'application/pdf',$3,$4,$5)`,
          [id, `Ficha de filiação ${k.numero}${k.assinado_arquivo ? ' (assinada)' : ''}.pdf`, ficha.length, ficha, `Filiação ${k.numero}`]);
      }
      await anotar(db, req.usuario, id, `${ja ? 'reativou' : 'cadastrou'} pela filiação ${k.numero}, aprovada pelo Comitê`);
      return id;
    });
    res.json({ id });
  });

  // ---------- Documentos ----------
  app.post('/api/associados/ficha/:id/documentos', cadastra, limite(60), recebe, async (req, res) => {
    const a = await associadoDe(req.params.id);
    const f = lerArquivo(req);
    await tx(async (db) => {
      await db.q(`insert into associados_documentos (associado_id, origem, nome, tipo, tamanho, conteudo, enviado_por) values ($1,'secretaria',$2,$3,$4,$5,$6)`,
        [a.id, f.nome, f.tipo, f.dados.length, f.dados, req.usuario.nome]);
      await anotar(db, req.usuario, a.id, `anexou ${f.nome}`);
    });
    res.json({ ok: true });
  });
  app.get('/api/associados/documentos/:id', documentos, async (req, res) => {
    const [d] = await q('select nome, tipo, conteudo from associados_documentos where id = $1', [idDe(req.params.id)]);
    if (!d) throw new Erro(404, 'Documento não encontrado.');
    enviarArquivo(res, d, d.conteudo, req.query.ver === '1');
  });
  app.delete('/api/associados/documentos/:id', cadastra, async (req, res) => {
    const [d] = await q('select id, associado_id, origem, nome from associados_documentos where id = $1', [idDe(req.params.id)]);
    if (!d) throw new Erro(404, 'Documento não encontrado.');
    if (d.origem === 'filiacao') throw new Erro(422, 'Os documentos da filiação ficam guardados.');
    await tx(async (db) => {
      await db.q('delete from associados_documentos where id = $1', [d.id]);
      await anotar(db, req.usuario, d.associado_id, `apagou o documento ${d.nome}`);
    });
    res.json({ ok: true });
  });

  // ---------- Contribuições ----------
  app.get('/api/contribuicoes', ver, async (req, res) => {
    const filtro = String(req.query.filtro || 'atraso');
    const competencia = texto(req.query.competencia, 7);
    const onde = {
      atraso: `c.situacao = 'aberta' and c.vencimento < ${HOJE}`,
      aberta: `c.situacao = 'aberta'`,
      paga: `c.situacao = 'paga'`,
      cancelada: `c.situacao = 'cancelada'`,
      todas: 'true',
    }[filtro] || `c.situacao = 'aberta' and c.vencimento < ${HOJE}`;
    const linhas = await q(`select ${CONTRIB}, a.nome, a.documento, a.status as associado_status, a.telefone from contribuicoes c join associados a on a.id = c.associado_id
      where ${onde} and ($1 = '' or c.competencia = $1) order by c.vencimento ${filtro === 'paga' ? 'desc' : 'asc'}, a.nome limit 1000`, [competencia]);
    const competencias = (await q('select distinct competencia from contribuicoes order by competencia desc limit 36')).map((r) => r.competencia);
    res.json({ linhas, competencias, meios: MEIOS, hoje: hojeLocal() });
  });

  // Lançamento individual: mensal, anuidade à vista ou parcelada, com desconto (motivo e alçada). "previa" só calcula.
  app.post('/api/associados/ficha/:id/contribuicoes', financeiro, async (req, res) => {
    const a = await associadoDe(req.params.id);
    if (a.status === 'desligado') throw new Erro(422, 'Associado desligado: reative antes de lançar.');
    const b = req.body || {};
    const aj = await ajustes();
    // Formato antigo (competência AAAA = anuidade à vista) continua aceito.
    if (!b.plano && /^\d{4}$/.test(String(b.competencia || ''))) b.plano = 'anual';
    const p = lerPlano(b, aj);
    const d = lerDesconto(b, centavos(p.cheio) - p.regra);
    const alcada = alcadaDe(req.usuario, aj);
    const aprovado = d.pct <= alcada;
    const linhas = montarLinhas(p, d.c, aprovado);
    const dobra = await cobreAno({ q }, a.id, p, aj);
    if (b.previa) {
      return res.json({ linhas, total: reais(linhas.reduce((s, l) => s + centavos(l.valor), 0)), regra: reais(p.regra), desconto: reais(d.c), percentual: d.pct,
        precisa_aprovacao: d.c > 0 && !aprovado, alcada, aviso: dobra });
    }
    if (dobra) throw new Erro(409, dobra);
    const ids = await tx((db) => gravarLinhas(db, req.usuario, a.id, p, linhas, d));
    res.json({ ok: true, id: ids[0], ids, precisa_aprovacao: d.c > 0 && !aprovado });
  });

  // Lançamento em lote para o quadro (ativos e suspensos), sem desconto individual. Sem "confirmar", só conta quem entra.
  // Fica de fora quem já tem a mesma contribuição ou quem já tem o ano coberto (anuidade x mensalidade).
  app.post('/api/contribuicoes/lote', financeiro, async (req, res) => {
    const b = req.body || {};
    const aj = await ajustes();
    if (!b.plano && /^\d{4}$/.test(String(b.competencia || ''))) b.plano = 'anual';
    const p = lerPlano(b, aj);
    const linhas = montarLinhas(p, 0, true);
    const publico = ['todos', 'pf', 'pj'].includes(b.publico) ? b.publico : 'todos';
    const ano = p.competencia.slice(0, 4);
    const doQuadro = `a.status <> 'desligado' ${publico === 'pf' ? 'and length(a.documento) = 11' : publico === 'pj' ? 'and length(a.documento) = 14' : ''}`;
    const jaTem = p.plano === 'mensal'
      ? `exists (select 1 from contribuicoes x where x.associado_id = a.id and x.situacao <> 'cancelada' and ((x.competencia = $1::text and x.descricao = $2::text)
          or ($4::boolean and x.competencia = $3::text and x.plano in ('anual','parcelado'))))`
      : `exists (select 1 from contribuicoes x where x.associado_id = a.id and x.situacao <> 'cancelada' and (x.competencia = $3::text
          or (x.plano = 'mensal' and x.competencia like $3::text || '-%' and lower(x.descricao) = lower($5::text))))`;
    const args = [p.competencia, p.descricao, ano, p.descricao.toLowerCase() === aj.padrao.descricao.toLowerCase(), aj.padrao.descricao];
    // Postgres quer todos os parâmetros com tipo, mesmo os que esta forma não usa: entram num filtro neutro.
    const todos = `$1::text is not null and $2::text is not null and $3::text is not null and $4::boolean is not null and $5::text is not null`;
    const sqlEntram = `select a.id from associados a where ${todos} and ${doQuadro} and not ${jaTem}`;
    const sqlJa = `select count(*)::int as ja from associados a where ${todos} and ${doQuadro} and ${jaTem}`;
    const entram = await q(sqlEntram, args);
    const [{ ja }] = await q(sqlJa, args);
    const porAssociado = linhas.reduce((s, l) => s + centavos(l.valor), 0);
    if (b.confirmar !== true) {
      return res.json({ entram: entram.length, ja_lancados: ja, total: fmtValor(reais(entram.length * porAssociado)), por_associado: fmtValor(reais(porAssociado)),
        parcela: p.parcelas > 1 ? fmtValor(linhas[0].valor) : null, parcelas: p.parcelas, regra: reais(p.regra) });
    }
    if (!entram.length) throw new Erro(422, 'Ninguém para lançar: todos já têm esta contribuição ou o ano coberto.');
    const criadas = await tx(async (db) => {
      for (const x of entram) await gravarLinhas(db, req.usuario, x.id, p, linhas, { c: 0 }, { lote: true });
      return entram.length;
    });
    res.json({ criadas });
  });

  const contribuicaoDe = async (id, db = { q }) => {
    const [c] = await db.q(`select ${CONTRIB} from contribuicoes c where c.id = $1`, [idDe(id)]);
    if (!c) throw new Erro(404, 'Contribuição não encontrada.');
    return c;
  };
  app.post('/api/contribuicoes/:id/baixa', financeiro, async (req, res) => {
    const c = await contribuicaoDe(req.params.id);
    if (c.situacao !== 'aberta') throw new Erro(422, 'Só contribuição em aberto recebe baixa.');
    const pago = String(req.body?.pago_em || hojeLocal());
    if (!dataValida(pago) || pago > hojeLocal()) throw new Erro(422, 'Data do pagamento inválida.');
    const valor = req.body?.valor_pago !== undefined && req.body.valor_pago !== '' ? lerValor(req.body.valor_pago) : Number(c.valor);
    const meio = MEIOS[req.body?.meio] ? req.body.meio : null;
    if (!meio) throw new Erro(422, 'Escolha como foi pago.');
    // Receber menos que o valor é dar desconto: pede o motivo e respeita a alçada de quem dá a baixa.
    const falta = centavos(c.valor) - centavos(valor);
    let abate = null;
    if (falta > 0) {
      const pct = Math.round((falta / centavos(c.valor)) * 10000) / 100;
      const alcada = alcadaDe(req.usuario, await ajustes());
      if (pct > alcada) throw new Erro(422, `Receber ${fmtValor(reais(falta))} a menos é desconto de ${fmtPct(pct)}, acima da sua alçada (${fmtPct(alcada)}). Peça o desconto e espere a aprovação de um gestor.`);
      const motivo = texto(req.body?.desconto_motivo, 300);
      if (motivo.length < 5) throw new Erro(422, `O valor pago é ${fmtValor(reais(falta))} menor: escreva o motivo do desconto.`);
      abate = { c: falta, pct, motivo };
    }
    await tx(async (db) => {
      const [ok] = await db.q(`update contribuicoes set situacao = 'paga', pago_em = $2, valor_pago = $3, meio = $4, baixa_por = $5, baixa_em = now(), motivo = null,
          desconto = desconto + $6, desconto_motivo = coalesce($7, desconto_motivo), desconto_pedido = null
        where id = $1 and situacao = 'aberta' returning id`, [c.id, pago, valor, meio, req.usuario.nome, abate ? reais(abate.c) : '0', abate ? [c.desconto_motivo, `Na baixa: ${abate.motivo}`].filter(Boolean).join('; ') : null]);
      if (!ok) throw new Erro(409, 'Outra pessoa mexeu nesta contribuição. Atualize a tela.');
      await anotar(db, req.usuario, c.associado_id, `deu baixa em ${c.descricao} ${fmtComp(c.competencia)}${c.parcela ? ` (parcela ${c.parcela}/${c.parcelas})` : ''}: ${fmtValor(valor)} por ${MEIOS[meio]} em ${fmtDia(pago)}${abate ? `, com desconto de ${fmtPct(abate.pct)}: ${abate.motivo}` : ''}`);
    });
    res.json({ ok: true });
  });
  // Estorno: a baixa foi por engano; volta a ficar em aberto, com o motivo registrado.
  app.post('/api/contribuicoes/:id/estorno', financeiro, async (req, res) => {
    const c = await contribuicaoDe(req.params.id);
    if (c.situacao !== 'paga') throw new Erro(422, 'Só contribuição paga pode ser estornada.');
    const motivo = texto(req.body?.motivo, 300);
    if (motivo.length < 5) throw new Erro(422, 'Escreva o motivo do estorno.');
    await tx(async (db) => {
      await db.q(`update contribuicoes set situacao = 'aberta', pago_em = null, valor_pago = null, meio = null, baixa_por = null, baixa_em = null, motivo = $2 where id = $1`, [c.id, `Estorno: ${motivo}`]);
      await anotar(db, req.usuario, c.associado_id, `estornou a baixa de ${c.descricao} ${fmtComp(c.competencia)}: ${motivo}`);
    });
    res.json({ ok: true });
  });
  app.post('/api/contribuicoes/:id/cancelar', financeiro, async (req, res) => {
    const c = await contribuicaoDe(req.params.id);
    if (c.situacao !== 'aberta') throw new Erro(422, 'Só contribuição em aberto pode ser cancelada.');
    const motivo = texto(req.body?.motivo, 300);
    if (motivo.length < 5) throw new Erro(422, 'Escreva o motivo do cancelamento.');
    await tx(async (db) => {
      await db.q(`update contribuicoes set situacao = 'cancelada', motivo = $2 where id = $1`, [c.id, motivo]);
      await anotar(db, req.usuario, c.associado_id, `cancelou ${c.descricao} ${fmtComp(c.competencia)}: ${motivo}`);
    });
    res.json({ ok: true });
  });

  // Desconto numa contribuição em aberto. Dentro da alçada vale na hora; acima, espera um gestor aprovar.
  app.post('/api/contribuicoes/:id/desconto', financeiro, async (req, res) => {
    const c = await contribuicaoDe(req.params.id);
    if (c.situacao !== 'aberta') throw new Erro(422, 'Só contribuição em aberto recebe desconto.');
    if (c.desconto_pedido) throw new Erro(409, 'Já há um desconto desta contribuição esperando aprovação.');
    const d = lerDesconto(req.body || {}, centavos(c.valor));
    if (!d.c) throw new Erro(422, 'Informe o desconto.');
    const alcada = alcadaDe(req.usuario, await ajustes());
    const nome = `${c.descricao}${c.parcela ? ` (parcela ${c.parcela}/${c.parcelas})` : ` ${fmtComp(c.competencia)}`}`;
    await tx(async (db) => {
      if (d.pct <= alcada) {
        await db.q(`update contribuicoes set valor = valor - $2, desconto = desconto + $2, valor_cheio = coalesce(valor_cheio, valor),
          desconto_motivo = concat_ws('; ', desconto_motivo, $3::text) where id = $1 and situacao = 'aberta'`, [c.id, reais(d.c), d.motivo]);
        await anotar(db, req.usuario, c.associado_id, `deu desconto de ${fmtPct(d.pct)} (${fmtValor(reais(d.c))}) em ${nome}: ${d.motivo}`);
      } else {
        await db.q('update contribuicoes set desconto_pedido = $2 where id = $1', [c.id, reais(d.c)]);
        await db.q(`insert into contribuicoes_descontos (associado_id, contribuicoes, valor, percentual, base, motivo, pedido_por_id, pedido_por)
          values ($1,$2,$3,$4,$5,$6,$7,$8)`, [c.associado_id, [c.id], reais(d.c), d.pct, c.valor, d.motivo, req.usuario.id ?? null, req.usuario.nome]);
        await anotar(db, req.usuario, c.associado_id, `pediu aprovação de desconto de ${fmtPct(d.pct)} (${fmtValor(reais(d.c))}) em ${nome}: ${d.motivo}`);
      }
    });
    res.json({ ok: true, precisa_aprovacao: d.pct > alcada });
  });

  app.get('/api/associados/descontos', ver, async (req, res) => {
    const situacao = ['pendente', 'aprovado', 'recusado', 'sem_efeito'].includes(req.query.situacao) ? req.query.situacao : 'pendente';
    res.json(await q(`select d.id, d.associado_id, a.nome, d.valor::text as valor, d.percentual::text as percentual, d.base::text as base, d.motivo,
        d.pedido_por, d.pedido_por_id, d.pedido_em, d.situacao, d.decidido_por, d.decidido_em, d.resposta,
        (select string_agg(c.descricao || coalesce(' ' || c.parcela || '/' || c.parcelas, ''), ', ' order by c.vencimento) from contribuicoes c where c.id = any(d.contribuicoes)) as sobre
      from contribuicoes_descontos d join associados a on a.id = d.associado_id where d.situacao = $1 order by d.id desc limit 200`, [situacao]));
  });
  // Só um gestor decide, e nunca o próprio pedido. Aprovado, o desconto vale nas parcelas ainda em aberto.
  app.post('/api/associados/descontos/:id/decidir', gestor, async (req, res) => {
    const [d] = await q('select * from contribuicoes_descontos where id = $1', [idDe(req.params.id)]);
    if (!d) throw new Erro(404, 'Pedido de desconto não encontrado.');
    if (d.situacao !== 'pendente') throw new Erro(409, 'Este pedido já foi decidido.');
    if (d.pedido_por_id != null && d.pedido_por_id === req.usuario.id) throw new Erro(403, 'Quem pediu o desconto não aprova o próprio pedido: outro gestor decide.');
    const aprovar = req.body?.aprovar === true;
    const resposta = texto(req.body?.resposta, 300);
    if (!aprovar && resposta.length < 5) throw new Erro(422, 'Escreva por que o desconto foi recusado.');
    const r = await tx(async (db) => {
      let valeu = 0;
      if (aprovar) {
        const linhas = await db.q(`update contribuicoes set valor = valor - desconto_pedido, desconto = desconto + desconto_pedido, valor_cheio = coalesce(valor_cheio, valor),
            desconto_motivo = concat_ws('; ', desconto_motivo, $2::text), desconto_pedido = null
          where id = any($1) and situacao = 'aberta' and desconto_pedido is not null and desconto_pedido < valor returning id`, [d.contribuicoes, d.motivo]);
        valeu = linhas.length;
      }
      await db.q('update contribuicoes set desconto_pedido = null where id = any($1)', [d.contribuicoes]);
      const situacao = aprovar ? (valeu ? 'aprovado' : 'sem_efeito') : 'recusado';
      await db.q(`update contribuicoes_descontos set situacao = $2, decidido_por = $3, decidido_em = now(), resposta = $4 where id = $1`, [d.id, situacao, req.usuario.nome, resposta || null]);
      await anotar(db, req.usuario, d.associado_id, aprovar
        ? (valeu ? `aprovou o desconto de ${fmtPct(Number(d.percentual))} (${fmtValor(d.valor)}) pedido por ${d.pedido_por}` : `aprovou o desconto pedido por ${d.pedido_por}, mas nada estava mais em aberto`)
        : `recusou o desconto de ${fmtPct(Number(d.percentual))} pedido por ${d.pedido_por}: ${resposta}`);
      return situacao;
    });
    res.json({ ok: true, situacao: r });
  });

  // ---------- Ajustes (Diretoria) ----------
  app.get('/api/associados/ajustes', ver, async (req, res) => res.json(await ajustes()));
  app.put('/api/associados/ajustes', gestor, async (req, res) => {
    // Só muda o que veio: salvar a tolerância não apaga o "Como pagar", e vice-versa.
    const b = req.body || {};
    const antes = await ajustes();
    const pausa = !('pausa_dias' in b) ? antes.pausa_dias
      : b.pausa_dias === null || String(b.pausa_dias).trim() === '' ? null : Number(b.pausa_dias);
    if (pausa !== null && (!Number.isInteger(pausa) || pausa < 0 || pausa > 365)) throw new Erro(422, 'A tolerância vai de 0 a 365 dias.');
    const comoPagar = 'como_pagar' in b ? String(b.como_pagar ?? '').trim().slice(0, 1500) : antes.como_pagar;
    const pct = (v, nome) => {
      const n = v === undefined || v === null || String(v).trim() === '' ? 0 : Number(String(v).replace('%', '').replace(',', '.'));
      if (!(n >= 0 && n < 100)) throw new Erro(422, `${nome}: um número de 0 a 99.`);
      return Math.round(n * 100) / 100;
    };
    const padrao = !b.padrao ? antes.padrao : {
      descricao: texto(b.padrao.descricao, 80) || 'Mensalidade',
      valor: b.padrao.valor ? String(lerValor(b.padrao.valor)) : '',
      dia: Math.min(28, Math.max(1, idDe(b.padrao.dia) || 10)),
      anual: b.padrao.anual ? String(lerValor(b.padrao.anual)) : '',
      avista_pct: pct(b.padrao.avista_pct, 'Desconto à vista'),
      parcelas_max: Math.min(12, Math.max(2, idDe(b.padrao.parcelas_max) || 12)),
    };
    const alcadas = !b.alcadas ? antes.alcadas : { financeiro: pct(b.alcadas.financeiro, 'Alçada do financeiro'), gestor: pct(b.alcadas.gestor, 'Alçada do gestor') };
    await tx(async (db) => {
      if (pausa === null) await db.q(`delete from config where chave = 'associados_pausa_dias'`);
      else await db.q(`insert into config (chave, valor) values ('associados_pausa_dias', $1) on conflict (chave) do update set valor = excluded.valor`, [String(pausa)]);
      await db.q(`insert into config (chave, valor) values ('associados_como_pagar', $1) on conflict (chave) do update set valor = excluded.valor`, [comoPagar]);
      await db.q(`insert into config (chave, valor) values ('associados_padrao', $1) on conflict (chave) do update set valor = excluded.valor`, [JSON.stringify(padrao)]);
      await db.q(`insert into config (chave, valor) values ('associados_alcadas', $1) on conflict (chave) do update set valor = excluded.valor`, [JSON.stringify(alcadas)]);
      if (antes.alcadas.financeiro !== alcadas.financeiro || antes.alcadas.gestor !== alcadas.gestor) {
        await anotar(db, req.usuario, null, `definiu as alçadas de desconto: financeiro até ${fmtPct(alcadas.financeiro)}, gestor até ${fmtPct(alcadas.gestor)}`);
      }
      if (antes.padrao.avista_pct !== padrao.avista_pct) await anotar(db, req.usuario, null, `definiu o desconto da anuidade à vista em ${fmtPct(padrao.avista_pct)}`);
      if (antes.pausa_dias !== pausa) {
        await anotar(db, req.usuario, null, pausa === null ? 'tirou a pausa automática dos benefícios por atraso' : `definiu a pausa dos benefícios após ${pausa} dias de atraso`);
      }
    });
    res.json({ ok: true });
  });

  // ---------- Benefícios e orientações (conteúdo da área do associado) ----------
  const conteudoDe = async (id) => {
    const [c] = await q('select * from area_conteudos where id = $1', [idDe(id)]);
    if (!c) throw new Erro(404, 'Conteúdo não encontrado.');
    return c;
  };
  app.get('/api/area-conteudos', ver, async (req, res) => {
    res.json({
      conteudos: await q(`select c.*, (select coalesce(json_agg(json_build_object('id', f.id, 'nome', f.nome, 'tipo', f.tipo, 'tamanho', f.tamanho) order by f.id), '[]'::json)
        from area_arquivos f where f.conteudo_id = c.id) as arquivos from area_conteudos c order by c.secao, c.ordem, c.id`),
    });
  });
  app.post('/api/area-conteudos', cadastra, async (req, res) => {
    const c = lerConteudo(req.body || {});
    const [{ id }] = await q(`insert into area_conteudos (secao, categoria, titulo, resumo, para_quem, passos, documentos, contatos, links, aceita_pedido, rotulo_pedido, so_com_direitos, conferir, ordem, publicado, atualizado_por)
      values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16) returning id`,
    [c.secao, c.categoria, c.titulo, c.resumo, c.para_quem, JSON.stringify(c.passos), JSON.stringify(c.documentos), c.contatos, JSON.stringify(c.links),
      c.aceita_pedido, c.rotulo_pedido, c.so_com_direitos, c.conferir, c.ordem, c.publicado, req.usuario.nome]);
    res.json({ id });
  });
  app.put('/api/area-conteudos/:id', cadastra, async (req, res) => {
    const atual = await conteudoDe(req.params.id);
    const c = lerConteudo(req.body || {});
    await q(`update area_conteudos set secao = $2, categoria = $3, titulo = $4, resumo = $5, para_quem = $6, passos = $7::jsonb, documentos = $8::jsonb, contatos = $9,
      links = $10::jsonb, aceita_pedido = $11, rotulo_pedido = $12, so_com_direitos = $13, conferir = $14, ordem = $15, publicado = $16, atualizado_por = $17, atualizado_em = now() where id = $1`,
    [atual.id, c.secao, c.categoria, c.titulo, c.resumo, c.para_quem, JSON.stringify(c.passos), JSON.stringify(c.documentos), c.contatos, JSON.stringify(c.links),
      c.aceita_pedido, c.rotulo_pedido, c.so_com_direitos, c.conferir, c.ordem, c.publicado, req.usuario.nome]);
    res.json({ ok: true });
  });
  app.delete('/api/area-conteudos/:id', gestor, async (req, res) => {
    const c = await conteudoDe(req.params.id);
    await q('delete from area_conteudos where id = $1', [c.id]);
    res.json({ ok: true });
  });
  app.post('/api/area-conteudos/:id/arquivos', cadastra, limite(60), recebe, async (req, res) => {
    const c = await conteudoDe(req.params.id);
    const f = lerArquivo(req);
    const [{ n }] = await q('select count(*)::int as n from area_arquivos where conteudo_id = $1', [c.id]);
    if (n >= 10) throw new Erro(422, 'Cada benefício ou orientação guarda até 10 arquivos.');
    await q(`insert into area_arquivos (conteudo_id, nome, tipo, tamanho, dados, enviado_por) values ($1,$2,$3,$4,$5,$6)`, [c.id, f.nome, f.tipo, f.dados.length, f.dados, req.usuario.nome]);
    res.json({ ok: true });
  });
  app.delete('/api/area-arquivos/:id', cadastra, async (req, res) => {
    await q('delete from area_arquivos where id = $1', [idDe(req.params.id)]);
    res.json({ ok: true });
  });
  app.get('/api/area-arquivos/:id', ver, async (req, res) => {
    const [f] = await q('select nome, tipo, dados from area_arquivos where id = $1', [idDe(req.params.id)]);
    if (!f) throw new Erro(404, 'Arquivo não encontrado.');
    enviarArquivo(res, f, f.dados, req.query.ver === '1');
  });

  // ---------- Pedidos dos associados ----------
  app.get('/api/associados-pedidos', ver, async (req, res) => {
    const filtro = String(req.query.filtro || 'abertos');
    const onde = { abertos: `p.status in ('aberto','andamento')`, atendido: `p.status = 'atendido'`, recusado: `p.status = 'recusado'`, todos: 'true' }[filtro] || `p.status in ('aberto','andamento')`;
    res.json({
      pedido_status: PEDIDO_STATUS,
      linhas: await q(`select p.id, p.assunto, p.status, p.criado_em, p.respondido_em, p.respondido_por, a.id as associado_id, a.nome, a.documento, a.telefone,
        associado_com_direitos(a.id) as com_direitos, c.titulo as conteudo
        from associados_pedidos p join associados a on a.id = p.associado_id left join area_conteudos c on c.id = p.conteudo_id
        where ${onde} order by p.id ${filtro === 'abertos' ? 'asc' : 'desc'} limit 300`),
    });
  });
  app.get('/api/associados-pedidos/:id', ver, async (req, res) => {
    const [p] = await q(`select p.*, a.nome, a.documento, a.telefone, a.email, a.status as associado_status, associado_com_direitos(a.id) as com_direitos, c.titulo as conteudo
      from associados_pedidos p join associados a on a.id = p.associado_id left join area_conteudos c on c.id = p.conteudo_id where p.id = $1`, [idDe(req.params.id)]);
    if (!p) throw new Erro(404, 'Pedido não encontrado.');
    res.json({ pedido: p, pedido_status: PEDIDO_STATUS, arquivos: await q('select id, nome, tipo, tamanho, enviado_por, criado_em from associados_pedidos_arquivos where pedido_id = $1 order by id', [p.id]) });
  });
  app.post('/api/associados-pedidos/:id/responder', cadastra, async (req, res) => {
    const [p] = await q('select id, associado_id, assunto, status from associados_pedidos where id = $1', [idDe(req.params.id)]);
    if (!p) throw new Erro(404, 'Pedido não encontrado.');
    const status = String(req.body?.status || '');
    if (!PEDIDO_STATUS[status] || status === 'aberto') throw new Erro(422, 'Escolha a situação do pedido.');
    const resposta = String(req.body?.resposta ?? '').trim().slice(0, 3000);
    if (status !== 'andamento' && resposta.length < 3) throw new Erro(422, 'Escreva a resposta para o associado.');
    await tx(async (db) => {
      await db.q('update associados_pedidos set status = $2, resposta = $3, respondido_por = $4, respondido_em = now() where id = $1',
        [p.id, status, resposta || null, req.usuario.nome]);
      await anotar(db, req.usuario, p.associado_id, `${({ andamento: 'pôs em andamento', atendido: 'atendeu', recusado: 'recusou', aberto: 'reabriu' })[status] || 'respondeu'} o pedido "${p.assunto}"`);
    });
    res.json({ ok: true });
  });
  app.get('/api/associados-pedidos/arquivos/:id', ver, async (req, res) => {
    const [f] = await q('select nome, tipo, dados from associados_pedidos_arquivos where id = $1', [idDe(req.params.id)]);
    if (!f) throw new Erro(404, 'Arquivo não encontrado.');
    enviarArquivo(res, f, f.dados, req.query.ver === '1');
  });

  // ---------- Acesso do associado à área (link de convite) ----------
  app.post('/api/associados/ficha/:id/convite', cadastra, async (req, res) => {
    const a = await associadoDe(req.params.id);
    if (a.status === 'desligado') throw new Erro(422, 'Associado desligado não acessa a área.');
    const token = crypto.randomBytes(24).toString('base64url');
    await tx(async (db) => {
      await db.q('delete from associados_convites where associado_id = $1 and usado_em is null', [a.id]);
      await db.q(`insert into associados_convites (token_hash, associado_id, criado_por, expira) values ($1,$2,$3, now() + interval '${PRAZO_CONVITE_DIAS} days')`, [sha(token), a.id, req.usuario.nome]);
      await anotar(db, req.usuario, a.id, a.tem_acesso ? 'gerou link de nova senha da área' : 'gerou o convite da área do associado');
    });
    const link = `${urlBase(req)}/associado#/convite/${token}`;
    const primeiro = a.nome.split(' ')[0];
    const mensagem = `Olá, ${primeiro}! Aqui é o Sincor-GO. Este é o seu link para ${a.tem_acesso ? 'criar uma nova senha' : 'entrar na área do associado'} (benefícios, orientações, contribuições e pedidos). Ele vale por ${PRAZO_CONVITE_DIAS} dias e só pode ser usado uma vez:\n${link}`;
    const fone = soDigitos(a.telefone);
    res.json({ link, mensagem, whatsapp: fone ? `https://wa.me/55${fone}?text=${encodeURIComponent(mensagem)}` : null, dias: PRAZO_CONVITE_DIAS });
  });
  app.post('/api/associados/ficha/:id/bloquear-area', cadastra, async (req, res) => {
    const a = await associadoDe(req.params.id);
    await tx(async (db) => {
      await db.q('update associados set senha = null where id = $1', [a.id]);
      await db.q('delete from associados_sessoes where associado_id = $1', [a.id]);
      await db.q('delete from associados_convites where associado_id = $1 and usado_em is null', [a.id]);
      await anotar(db, req.usuario, a.id, 'tirou o acesso à área do associado');
    });
    res.json({ ok: true });
  });

  app.get('/api/associados/registro', gestor, async (req, res) => {
    res.json(await q(`select r.quando, r.autor_nome, r.acao, a.id as associado_id, a.nome from associados_registro r left join associados a on a.id = r.associado_id
      order by r.id desc limit 300`));
  });

  // ================= Área do associado (sessão própria, cookie sessao_assoc) =================
  const cookie = (req) => {
    const m = (req.headers.cookie || '').match(/(?:^|; )sessao_assoc=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  };
  const daArea = async (req, res, next) => {
    const c = cookie(req);
    const [a] = c ? await q(`select a.id, a.nome, a.documento, a.status from associados_sessoes s join associados a on a.id = s.associado_id
      where s.token_hash = $1 and s.expira > now() and a.status <> 'desligado' and a.senha is not null`, [sha(c)]) : [];
    if (!a) throw new Erro(401, 'Entre com o seu CPF ou CNPJ e a sua senha.');
    req.associado = a;
    next();
  };
  async function abrir(res, id) {
    const token = crypto.randomBytes(32).toString('base64url');
    await q(`insert into associados_sessoes (token_hash, associado_id, expira) values ($1,$2, now() + interval '${SESSAO_DIAS} days')`, [sha(token), id]);
    await q('delete from associados_sessoes where expira < now()');
    await q('update associados set ultimo_acesso = now() where id = $1', [id]);
    res.cookie('sessao_assoc', token, { httpOnly: true, sameSite: 'lax', secure: producao, maxAge: SESSAO_DIAS * 864e5, path: '/' });
  }

  app.post('/api/area/entrar', limite(10), async (req, res) => {
    const doc = soDigitos(req.body?.documento);
    if (await passouDoLimite(`area|${doc}`, 10)) throw new Erro(429, 'Muitas tentativas para este CPF/CNPJ. Espere 15 minutos.');
    const [a] = doc ? await q(`select id, senha from associados where documento = $1 and status <> 'desligado'`, [doc]) : [];
    const confere = senhaConfere(String(req.body?.senha ?? ''), a?.senha || SENHA_FALSA);
    if (!a || !a.senha || !confere) {
      await contarTentativa(`area|${doc}`, 15);
      throw new Erro(401, 'CPF/CNPJ ou senha incorretos. Sem senha ainda? Peça o link de acesso ao Sincor-GO.');
    }
    await abrir(res, a.id);
    res.json({ ok: true });
  });
  app.post('/api/area/sair', async (req, res) => {
    const c = cookie(req);
    if (c) await q('delete from associados_sessoes where token_hash = $1', [sha(c)]);
    res.clearCookie('sessao_assoc', { path: '/' });
    res.json({ ok: true });
  });

  const conviteDe = async (token) => {
    const [c] = await q(`select c.associado_id, a.nome, a.documento from associados_convites c join associados a on a.id = c.associado_id
      where c.token_hash = $1 and c.usado_em is null and c.expira > now() and a.status <> 'desligado'`, [sha(token)]);
    if (!c) throw new Erro(404, 'Este link não vale mais. Peça um novo ao Sincor-GO.');
    return c;
  };
  app.get('/api/area/convite/:token', limite(60), async (req, res) => {
    const c = await conviteDe(req.params.token);
    const d = c.documento;
    res.json({ nome: c.nome, pj: d.length === 14, documento: d.length === 11 ? `***.${d.slice(3, 6)}.***-**` : `**.${d.slice(2, 5)}.***/****-**` });
  });
  app.post('/api/area/convite/:token', limite(20), async (req, res) => {
    const c = await conviteDe(req.params.token);
    const senha = String(req.body?.senha ?? '');
    if (senha.length < 8) throw new Erro(422, 'A senha precisa de pelo menos 8 caracteres.');
    if (soDigitos(senha) === c.documento) throw new Erro(422, 'Não use o CPF/CNPJ como senha.');
    await tx(async (db) => {
      const [usado] = await db.q('update associados_convites set usado_em = now() where token_hash = $1 and usado_em is null returning associado_id', [sha(req.params.token)]);
      if (!usado) throw new Erro(404, 'Este link não vale mais. Peça um novo ao Sincor-GO.');
      await db.q('update associados set senha = $2 where id = $1', [c.associado_id, hashSenha(senha)]);
      await db.q('delete from associados_sessoes where associado_id = $1', [c.associado_id]);
      await anotar(db, { nome: `${c.nome} (associado)` }, c.associado_id, 'criou a senha da área pelo link');
    });
    await abrir(res, c.associado_id);
    res.json({ ok: true });
  });

  app.get('/api/area/eu', daArea, async (req, res) => {
    const a = await associadoDe(req.associado.id);
    const aj = await ajustes();
    res.json({
      associado: {
        nome: a.nome, documento: a.documento, tipo: a.tipo, status: a.status, status_nome: STATUS[a.status], susep: a.susep, email: a.email, telefone: a.telefone,
        cidade: a.cidade, cep: a.cep, rua: a.rua, numero: a.numero, complemento: a.complemento, bairro: a.bairro, uf: a.uf, filiado_em: a.filiado_em, com_direitos: a.com_direitos, atrasadas: a.atrasadas, valor_atrasado: a.valor_atrasado,
        atraso_desde: a.atraso_desde, carteira: a.carteira,
      },
      carteira_url: `${urlBase(req)}/carteira/${a.carteira}`,
      qr: await QRCode.toString(`${urlBase(req)}/carteira/${a.carteira}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }),
      como_pagar: aj.como_pagar, pausa_dias: aj.pausa_dias, hoje: hojeLocal(),
    });
  });
  app.get('/api/area/conteudos', daArea, async (req, res) => {
    const [{ d }] = await q('select associado_com_direitos($1) as d', [req.associado.id]);
    const linhas = await q(`select c.id, c.secao, c.categoria, c.titulo, c.resumo, c.para_quem, c.passos, c.documentos, c.contatos, c.links, c.aceita_pedido, c.rotulo_pedido,
        c.so_com_direitos, c.atualizado_em,
        (select coalesce(json_agg(json_build_object('id', f.id, 'nome', f.nome, 'tipo', f.tipo) order by f.id), '[]'::json) from area_arquivos f where f.conteudo_id = c.id) as arquivos
      from area_conteudos c where c.publicado order by c.secao, c.ordem, c.id`);
    res.json({ com_direitos: d, conteudos: linhas.map((c) => ({ ...c, bloqueado: c.so_com_direitos && !d })) });
  });
  app.get('/api/area/arquivos/:id', daArea, async (req, res) => {
    const [f] = await q('select f.nome, f.tipo, f.dados from area_arquivos f join area_conteudos c on c.id = f.conteudo_id where f.id = $1 and c.publicado', [idDe(req.params.id)]);
    if (!f) throw new Erro(404, 'Arquivo não encontrado.');
    enviarArquivo(res, f, f.dados, req.query.ver === '1');
  });
  app.get('/api/area/contribuicoes', daArea, async (req, res) => {
    // O associado vê valor, parcela e desconto dado; o motivo, quem lançou e o desconto em aprovação ficam com a equipe.
    const linhas = await q(`select ${CONTRIB} from contribuicoes c where c.associado_id = $1 and c.situacao <> 'cancelada' order by c.vencimento desc, c.id desc`, [req.associado.id]);
    res.json({ linhas: linhas.map(({ criada_por, baixa_por, desconto_motivo, desconto_pedido, grupo, ...c }) => c), meios: MEIOS });
  });
  app.get('/api/area/pedidos', daArea, async (req, res) => {
    res.json({
      pedido_status: PEDIDO_STATUS,
      linhas: await q(`select p.id, p.assunto, p.texto, p.status, p.resposta, p.respondido_em, p.criado_em, c.titulo as conteudo,
        (select coalesce(json_agg(json_build_object('id', f.id, 'nome', f.nome) order by f.id), '[]'::json) from associados_pedidos_arquivos f where f.pedido_id = p.id) as arquivos
        from associados_pedidos p left join area_conteudos c on c.id = p.conteudo_id where p.associado_id = $1 order by p.id desc limit 100`, [req.associado.id]),
    });
  });
  app.post('/api/area/pedidos', daArea, limite(20), async (req, res) => {
    const a = req.associado;
    let conteudo = null;
    if (req.body?.conteudo_id) {
      const [c] = await q('select id, titulo, aceita_pedido, so_com_direitos from area_conteudos where id = $1 and publicado', [idDe(req.body.conteudo_id)]);
      if (!c || !c.aceita_pedido) throw new Erro(404, 'Este benefício não recebe pedidos por aqui.');
      const [{ d }] = await q('select associado_com_direitos($1) as d', [a.id]);
      if (c.so_com_direitos && !d) throw new Erro(403, 'Este benefício está pausado na sua conta. Regularize as contribuições ou fale com o Sincor-GO.');
      conteudo = c;
    }
    const assunto = texto(req.body?.assunto, 120) || (conteudo ? conteudo.titulo : '');
    if (assunto.length < 3) throw new Erro(422, 'Diga o assunto do pedido.');
    const t = String(req.body?.texto ?? '').trim().slice(0, 3000);
    if (!conteudo && t.length < 5) throw new Erro(422, 'Explique o que você precisa.');
    const [{ n }] = await q(`select count(*)::int as n from associados_pedidos where associado_id = $1 and status in ('aberto','andamento')`, [a.id]);
    if (n >= 10) throw new Erro(422, 'Você já tem 10 pedidos em aberto. Aguarde a resposta do Sincor-GO.');
    const id = await tx(async (db) => {
      const [{ id }] = await db.q('insert into associados_pedidos (associado_id, conteudo_id, assunto, texto) values ($1,$2,$3,$4) returning id', [a.id, conteudo?.id ?? null, assunto, t || null]);
      await anotar(db, { nome: `${a.nome} (associado)` }, a.id, `fez o pedido "${assunto}" pela área`);
      return id;
    });
    // Aviso no celular de quem atende (gestor e secretaria). Nunca derruba o pedido.
    const quem = await q(`select u.id from usuarios u join acessos x on x.usuario_id = u.id and x.modulo = 'associados' and x.perfil in ('gestor','secretaria') where u.ativo`);
    for (const u of quem) {
      await avisarUsuario(u.id, { titulo: 'Pedido de associado', mensagem: `${a.nome}: ${assunto}`, url: `/admin#/assoc-pedido/${id}` }).catch((e) => console.error('aviso de pedido:', e.message));
    }
    res.json({ id });
  });
  app.post('/api/area/pedidos/:id/arquivos', daArea, limite(30), recebe, async (req, res) => {
    const [p] = await q(`select id from associados_pedidos where id = $1 and associado_id = $2 and status in ('aberto','andamento')`, [idDe(req.params.id), req.associado.id]);
    if (!p) throw new Erro(404, 'Pedido não encontrado ou já respondido.');
    const f = lerArquivo(req);
    const [{ n }] = await q('select count(*)::int as n from associados_pedidos_arquivos where pedido_id = $1', [p.id]);
    if (n >= 6) throw new Erro(422, 'Cada pedido leva até 6 arquivos.');
    await q('insert into associados_pedidos_arquivos (pedido_id, nome, tipo, tamanho, dados, enviado_por) values ($1,$2,$3,$4,$5,$6)', [p.id, f.nome, f.tipo, f.dados.length, f.dados, req.associado.nome]);
    res.json({ ok: true });
  });
  app.get('/api/area/pedidos/arquivos/:id', daArea, async (req, res) => {
    const [f] = await q('select f.nome, f.tipo, f.dados from associados_pedidos_arquivos f join associados_pedidos p on p.id = f.pedido_id where f.id = $1 and p.associado_id = $2',
      [idDe(req.params.id), req.associado.id]);
    if (!f) throw new Erro(404, 'Arquivo não encontrado.');
    enviarArquivo(res, f, f.dados, req.query.ver === '1');
  });
  // O associado atualiza o próprio contato e endereço. Nome, documento e SUSEP só a secretaria muda.
  app.patch('/api/area/dados', daArea, limite(20), async (req, res) => {
    const a = await associadoDe(req.associado.id);
    const b = req.body || {};
    const pode = ['email', 'telefone', 'cep', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];
    const d = camposCadastro(Object.fromEntries(pode.map((k) => [k, b[k]])), a);
    await tx(async (db) => {
      await db.q(`update associados set email = $2, telefone = $3, cidade = $4, cep = $5, rua = $6, numero = $7, complemento = $8, bairro = $9, uf = $10,
        atualizado_em = now() where id = $1`, [a.id, d.email, d.telefone, d.cidade, d.cep, d.rua, d.numero, d.complemento, d.bairro, d.uf]);
      const mudou = [];
      if ((d.email ?? '') !== (a.email ?? '')) mudou.push('e-mail');
      if ((d.telefone ?? '') !== (a.telefone ?? '')) mudou.push('telefone');
      if (pode.slice(2).some((k) => (d[k] ?? '') !== (a[k] ?? ''))) mudou.push('endereço');
      if (mudou.length) await anotar(db, { nome: `${a.nome} (associado)` }, a.id, `atualizou pela área: ${mudou.join(', ')}`);
    });
    res.json({ ok: true });
  });
  app.post('/api/area/senha', daArea, limite(10), async (req, res) => {
    const [a] = await q('select senha, documento from associados where id = $1', [req.associado.id]);
    if (!senhaConfere(String(req.body?.atual ?? ''), a.senha)) throw new Erro(422, 'A senha atual não confere.');
    const nova = String(req.body?.nova ?? '');
    if (nova.length < 8) throw new Erro(422, 'A senha nova precisa de pelo menos 8 caracteres.');
    if (soDigitos(nova) === a.documento) throw new Erro(422, 'Não use o CPF/CNPJ como senha.');
    await q('update associados set senha = $2 where id = $1', [req.associado.id, hashSenha(nova)]);
    await q('delete from associados_sessoes where associado_id = $1 and token_hash <> $2', [req.associado.id, sha(cookie(req))]);
    res.json({ ok: true });
  });

  // Conferência pública da carteirinha: só o nome e se está em dia. Nada de documento ou contato.
  app.get('/api/publico/carteira/:codigo', limite(60), async (req, res) => {
    const codigo = String(req.params.codigo || '').toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 10);
    const [a] = codigo.length === 10 ? await q('select nome, status, associado_com_direitos(id) as com_direitos from associados where carteira = $1', [codigo]) : [];
    if (!a) throw new Erro(404, 'Carteirinha não encontrada.');
    res.json({ nome: a.nome, valida: a.status !== 'desligado' && a.com_direitos, situacao: a.status === 'desligado' ? 'Não é mais associado' : a.com_direitos ? 'Associado em dia' : 'Associado com pendência', hoje: hojeLocal() });
  });
}
