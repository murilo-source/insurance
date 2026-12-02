// Consulta de CNPJ nos dados públicos da Receita Federal, com as mesmas fontes do portal da MG Riscos:
// BrasilAPI, a minhareceita.org como reserva e a OpenCNPJ para completar endereço, e-mail e telefone. Sem chave.
import { Erro, soDigitos, cnpjValido } from './validar.js';

const GUARDAR = 24 * 3600 * 1000;
const MAXIMO = 500;
const guardados = new Map();
let buscar = (url) => fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'portal-sincor' }, signal: AbortSignal.timeout(8000) });
// Para os testes: troca a busca na internet por uma de mentira.
export function trocarBusca(nova) { buscar = nova; guardados.clear(); }

const limpo = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

async function pedir(url) {
  try {
    const r = await buscar(url);
    if (r.status === 404) return { falta: true };
    if (!r.ok) return {};
    return { dados: await r.json() };
  } catch {
    return {};
  }
}

// Logradouro (com o tipo: RUA, AVENIDA), número e complemento, cada um no seu campo.
function partesDe(j, tipo) {
  const nome = limpo(j.logradouro);
  if (!nome) return null;
  const prefixo = limpo(tipo);
  return { logradouro: prefixo && !nome.toUpperCase().startsWith(prefixo.toUpperCase()) ? `${prefixo} ${nome}` : nome, numero: limpo(j.numero), complemento: limpo(j.complemento) };
}
const ruaDe = (j, tipo) => {
  const p = partesDe(j, tipo);
  return p ? [p.logradouro, p.numero].filter(Boolean).join(', ') + (p.complemento ? ` ${p.complemento}` : '') : '';
};

export async function consultarCnpj(valor) {
  const cnpj = soDigitos(valor);
  if (!cnpjValido(cnpj)) throw new Erro(422, 'CNPJ inválido: confira os números.');
  const antes = guardados.get(cnpj);
  if (antes && Date.now() - antes.em < GUARDAR) return antes.dados;

  let resposta = await pedir(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
  if (!resposta.dados) {
    const reserva = await pedir(`https://minhareceita.org/${cnpj}`);
    if (reserva.dados) resposta = reserva;
    else if (resposta.falta && reserva.falta) throw new Erro(404, 'CNPJ não encontrado na Receita Federal.');
  }
  const j = resposta.dados;
  if (!j?.razao_social) throw new Erro(502, 'Não consegui consultar a Receita agora. Preencha à mão.');

  let partes = partesDe(j, j.descricao_tipo_de_logradouro);
  let rua = ruaDe(j, j.descricao_tipo_de_logradouro);
  let email = limpo(j.email).toLowerCase();
  let telefone = soDigitos(j.ddd_telefone_1);
  // A BrasilAPI e a minhareceita vêm sem o e-mail (e às vezes sem logradouro ou telefone): a OpenCNPJ completa.
  if (!rua || !email || !telefone) {
    const outra = (await pedir(`https://api.opencnpj.org/${cnpj}`)).dados;
    if (outra) {
      if (!rua) { rua = ruaDe(outra, outra.tipo_logradouro); partes = partesDe(outra, outra.tipo_logradouro); }
      if (!email) email = limpo(outra.email).toLowerCase();
      if (!telefone) { const t = Array.isArray(outra.telefones) ? outra.telefones.find((x) => x && !x.is_fax && x.numero) : null; if (t) telefone = soDigitos(`${t.ddd ?? ''}${t.numero}`); }
    }
  }
  const cep = soDigitos(j.cep);
  const situacao = limpo(j.descricao_situacao_cadastral);
  const dados = {
    cnpj,
    razao_social: limpo(j.razao_social),
    nome_fantasia: limpo(j.nome_fantasia),
    situacao,
    ativa: /^ativa$/i.test(situacao),
    abertura: limpo(j.data_inicio_atividade).slice(0, 10),
    atividade: limpo(j.cnae_fiscal_descricao),
    endereco: [rua, limpo(j.bairro), [limpo(j.municipio), limpo(j.uf)].filter(Boolean).join('/'), cep.length === 8 ? `CEP ${cep.slice(0, 5)}-${cep.slice(5)}` : ''].filter(Boolean).join(' - '),
    rua,
    logradouro: partes?.logradouro ?? '',
    numero: partes?.numero ?? '',
    complemento: partes?.complemento ?? '',
    bairro: limpo(j.bairro),
    cep: cep.length === 8 ? cep : '',
    cidade: limpo(j.municipio),
    uf: limpo(j.uf),
    // Quadro de sócios e administradores (público na Receita; o CPF vem mascarado e não é guardado).
    socios: (Array.isArray(j.qsa) ? j.qsa : []).map((x) => ({ nome: limpo(x.nome_socio), qualificacao: limpo(x.qualificacao_socio) })).filter((x) => x.nome).slice(0, 12),
    telefone,
    email,
    consultado_em: new Date().toISOString(),
  };
  if (guardados.size >= MAXIMO) guardados.delete(guardados.keys().next().value);
  guardados.set(cnpj, { em: Date.now(), dados });
  return dados;
}

// Nas páginas abertas ao público vai só o necessário para conferir a empresa.
export const paraPublico = ({ razao_social, nome_fantasia, situacao, ativa, cidade, uf }) => ({ razao_social, nome_fantasia, situacao, ativa, cidade, uf });
