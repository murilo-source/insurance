// Cliente do Autentique (assinatura eletrônica), API GraphQL v2: https://docs.autentique.com.br/api
// Ligado só quando AUTENTIQUE_TOKEN está no .env (node ligar-autentique.mjs). A chave nunca vai para tela, log ou erro.
// Por padrão tudo sai em modo TESTE (sandbox: não gasta crédito, não vale como assinatura e some em poucos dias);
// só AUTENTIQUE_SANDBOX=0 libera documentos de verdade (node ligar-autentique.mjs producao).
import crypto from 'node:crypto';
import { Erro } from './validar.js';

const URL_PADRAO = 'https://api.autentique.com.br/v2/graphql';
const ARQUIVO_MAXIMO = 25 * 1024 * 1024;

export const autentiqueLigado = () => Boolean(process.env.AUTENTIQUE_TOKEN);
export const modoTeste = () => process.env.AUTENTIQUE_SANDBOX !== '0';
export const webhookLigado = () => Boolean(process.env.AUTENTIQUE_WEBHOOK_SECRET);
const endereco = () => process.env.AUTENTIQUE_URL || URL_PADRAO;

// Identificadores vão dentro do texto da consulta: só aceita o que um identificador real tem.
const idSeguro = (id) => {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(String(id ?? ''))) throw new Erro(500, 'Identificador do Autentique inválido.');
  return String(id);
};

async function chamar(query, variaveis = {}, arquivo = null) {
  if (!autentiqueLigado()) throw new Erro(409, 'O Autentique não está ligado neste portal.');
  const cabecalho = { Authorization: `Bearer ${process.env.AUTENTIQUE_TOKEN}` };
  let init;
  if (arquivo) {
    // Envio de arquivo: GraphQL multipart (https://github.com/jaydenseric/graphql-multipart-request-spec).
    const f = new FormData();
    f.set('operations', JSON.stringify({ query, variables: { ...variaveis, file: null } }));
    f.set('map', JSON.stringify({ 0: ['variables.file'] }));
    f.set('0', new Blob([arquivo.conteudo], { type: 'application/pdf' }), arquivo.nome);
    init = { method: 'POST', headers: cabecalho, body: f };
  } else {
    init = { method: 'POST', headers: { ...cabecalho, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables: variaveis }) };
  }
  let r;
  try {
    r = await fetch(endereco(), { ...init, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new Erro(502, e.name === 'TimeoutError' ? 'O Autentique demorou demais para responder.' : 'Não consegui falar com o Autentique.');
  }
  if (r.status === 401 || r.status === 403) throw new Erro(502, 'O Autentique recusou a chave. Gere uma nova e rode node ligar-autentique.mjs.');
  if (r.status === 429) throw new Erro(502, 'O Autentique pediu para esperar um pouco (limite de 60 pedidos por minuto).');
  const corpo = await r.json().catch(() => null);
  if (!corpo) throw new Erro(502, `O Autentique respondeu de um jeito inesperado (${r.status}).`);
  if (corpo.errors?.length) throw new Erro(502, `O Autentique recusou o pedido: ${String(corpo.errors[0].message || 'erro sem detalhe').slice(0, 200)}`);
  return corpo.data;
}

// Confere a chave e diz de quem é a conta.
export async function testar() {
  const d = await chamar('query { me { id name email } }');
  if (!d?.me) throw new Erro(502, 'O Autentique não reconheceu a chave.');
  return d.me;
}

// signatarios: [{ email }]. O próprio Autentique manda o e-mail de assinatura a cada um.
// Cada signatário preenche o próprio nome e CPF ao assinar.
export async function criarDocumento({ nome, mensagem, pdf, signatarios, teste = modoTeste() }) {
  const d = await chamar(
    `mutation($document: DocumentInput!, $signers: [SignerInput!]!, $file: Upload!, $sandbox: Boolean) {
       createDocument(sandbox: $sandbox, document: $document, signers: $signers, file: $file) {
         id name signatures { public_id email }
       }
     }`,
    {
      sandbox: Boolean(teste),
      document: { name: nome, ...(mensagem ? { message: mensagem } : {}), refusable: true },
      signers: signatarios.map((s) => ({ email: s.email, action: 'SIGN' })),
    },
    { conteudo: pdf, nome: `${nome}.pdf` },
  );
  const doc = d?.createDocument;
  if (!doc?.id) throw new Erro(502, 'O Autentique não devolveu o documento criado.');
  return doc;
}

const EVENTO = '{ ip reason created_at }';
export async function consultarDocumento(id) {
  const d = await chamar(`query { document(id: "${idSeguro(id)}") {
    id name files { original signed }
    signatures { public_id email viewed ${EVENTO} signed ${EVENTO} rejected ${EVENTO} }
  } }`);
  if (!d?.document) throw new Erro(502, 'O Autentique não encontrou o documento.');
  return d.document;
}

export async function excluirDocumento(id) {
  await chamar(`mutation { deleteDocument(id: "${idSeguro(id)}") }`);
}

export async function reenviarAssinaturas(publicIds) {
  await chamar(`mutation { resendSignatures(public_ids: [${publicIds.map((p) => JSON.stringify(idSeguro(p))).join(', ')}]) }`);
}

// O arquivo assinado fica num endereço do próprio Autentique (ou do armazenamento dele).
// A chave só acompanha o pedido quando o endereço é do Autentique.
export async function baixarArquivo(url) {
  let alvo;
  try { alvo = new URL(url); } catch { throw new Erro(502, 'Endereço do arquivo assinado inválido.'); }
  const proprio = alvo.host === new URL(endereco()).host;
  const dele = alvo.protocol === 'https:' && (alvo.hostname === 'autentique.com.br' || alvo.hostname.endsWith('.autentique.com.br'));
  const nuvem = alvo.protocol === 'https:' && alvo.hostname === 'storage.googleapis.com';
  if (!proprio && !dele && !nuvem) throw new Erro(502, 'O arquivo assinado está em um endereço que não é do Autentique.');
  let r;
  try {
    r = await fetch(alvo, { headers: dele || proprio ? { Authorization: `Bearer ${process.env.AUTENTIQUE_TOKEN}` } : {}, signal: AbortSignal.timeout(60_000), redirect: 'follow' });
  } catch { throw new Erro(502, 'Não consegui baixar o arquivo assinado.'); }
  if (!r.ok) throw new Erro(502, `O Autentique ainda não liberou o arquivo assinado (${r.status}).`);
  const conteudo = Buffer.from(await r.arrayBuffer());
  if (conteudo.length > ARQUIVO_MAXIMO || conteudo.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Erro(502, 'O arquivo assinado veio em formato inesperado.');
  return conteudo;
}

// Webhook: o Autentique assina o corpo bruto com HMAC SHA-256 (cabeçalho X-Autentique-Signature).
export function webhookConfere(assinatura, corpoBruto, segredo = process.env.AUTENTIQUE_WEBHOOK_SECRET) {
  if (!segredo || !assinatura || !Buffer.isBuffer(corpoBruto)) return false;
  const esperado = crypto.createHmac('sha256', segredo).update(corpoBruto).digest();
  const recebido = /^[0-9a-f]{64}$/i.test(String(assinatura).trim()) ? Buffer.from(String(assinatura).trim(), 'hex') : null;
  return Boolean(recebido) && recebido.length === esperado.length && crypto.timingSafeEqual(esperado, recebido);
}
