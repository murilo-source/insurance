// Consulta de CEP: BrasilAPI e, de reserva, ViaCEP. Sem chave. O corretor digita o CEP e o endereço vem preenchido.
import { Erro, soDigitos } from './validar.js';

const GUARDAR = 24 * 3600 * 1000;
const MAXIMO = 500;
const guardados = new Map();
let buscar = (url) => fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'portal-sincor' }, signal: AbortSignal.timeout(7000) });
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

export async function consultarCep(valor) {
  const cep = soDigitos(valor);
  if (cep.length !== 8) throw new Erro(422, 'CEP inválido: são 8 números.');
  const antes = guardados.get(cep);
  if (antes && Date.now() - antes.em < GUARDAR) return antes.dados;

  let dados = null;
  const a = await pedir(`https://brasilapi.com.br/api/cep/v2/${cep}`);
  if (a.dados?.city) dados = { rua: limpo(a.dados.street), bairro: limpo(a.dados.neighborhood), cidade: limpo(a.dados.city), uf: limpo(a.dados.state).toUpperCase() };
  let naoExiste = Boolean(a.falta);
  if (!dados) {
    const b = await pedir(`https://viacep.com.br/ws/${cep}/json/`);
    if (b.dados?.localidade) dados = { rua: limpo(b.dados.logradouro), bairro: limpo(b.dados.bairro), cidade: limpo(b.dados.localidade), uf: limpo(b.dados.uf).toUpperCase() };
    else if (b.dados?.erro || b.falta) naoExiste = naoExiste || true;
    else if (!naoExiste) throw new Erro(502, 'Não consegui consultar o CEP agora. Preencha à mão.');
  }
  const resposta = dados ? { found: true, cep, ...dados } : { found: false };
  if (guardados.size >= MAXIMO) guardados.delete(guardados.keys().next().value);
  guardados.set(cep, { em: Date.now(), dados: resposta });
  return resposta;
}
