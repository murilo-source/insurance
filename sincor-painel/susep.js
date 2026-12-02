// Consulta pública de corretor (pessoa física ou jurídica) no cadastro da SUSEP: número do registro, situação e ramos.
// É a mesma consulta que o site da SUSEP usa. Sem chave. A consulta por CPF devolve o CPF mascarado (***123456**),
// então o registro só é aceito quando os seis dígitos do meio batem com o CPF digitado.
import { Erro, soDigitos, cpfValido, cnpjValido } from './validar.js';

const GUARDAR = 24 * 3600 * 1000;
const MAXIMO = 500;
const guardados = new Map();
const ENDERECO = 'https://www2.susep.gov.br/safe/corretoresapig/dadospublicos/pesquisar?page=1&cpfCnpj=';
let buscar = (url) => fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'portal-sincor' }, signal: AbortSignal.timeout(10000) });
// Para os testes: troca a busca na internet por uma de mentira.
export function trocarBusca(nova) { buscar = nova; guardados.clear(); }

const limpo = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

export async function consultarSusep(valor) {
  const doc = soDigitos(valor);
  const cpf = doc.length === 11;
  if (!(cpf ? cpfValido(doc) : cnpjValido(doc))) throw new Erro(422, 'CPF ou CNPJ inválido: confira os números.');
  const antes = guardados.get(doc);
  if (antes && Date.now() - antes.em < GUARDAR) return antes.dados;

  let j;
  try {
    const r = await buscar(ENDERECO + doc);
    if (!r.ok) throw new Error(String(r.status));
    j = await r.json();
  } catch {
    throw new Erro(502, 'Não consegui consultar a SUSEP agora. Preencha à mão.');
  }
  const registros = Array.isArray(j?.retorno?.registros) ? j.retorno.registros : [];
  const meio = doc.slice(3, 9);
  const r = registros.find((x) => {
    const d = soDigitos(x.cpfCnpj);
    return cpf ? d === doc || (d.length === 6 && d === meio) : d === doc;
  });
  const dados = r
    ? {
        found: true,
        numero: limpo(r.protocolo),
        situacao: limpo(r.situacao),
        ativo: /^ativo$/i.test(limpo(r.situacao)),
        produtos: limpo(r.produtos),
        nome: limpo(r.nome),
      }
    : { found: false };
  if (guardados.size >= MAXIMO) guardados.delete(guardados.keys().next().value);
  guardados.set(doc, { em: Date.now(), dados });
  return dados;
}
