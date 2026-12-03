export const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');

export function cpfValido(cpf) {
  cpf = soDigitos(cpf);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(cpf[i]) * (n + 1 - i);
    const digito = ((soma * 10) % 11) % 10;
    if (digito !== Number(cpf[n])) return false;
  }
  return true;
}

export function cnpjValido(cnpj) {
  cnpj = soDigitos(cnpj);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  for (const n of [12, 13]) {
    let soma = 0;
    let peso = n - 7;
    for (let i = 0; i < n; i++) {
      soma += Number(cnpj[i]) * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const resto = soma % 11;
    const digito = resto < 2 ? 0 : 11 - resto;
    if (digito !== Number(cnpj[n])) return false;
  }
  return true;
}

export const mascararCpf = (cpf) => (cpf ? `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**` : '');

export class Erro extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

const texto = (v, max = 200) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

// Valida os dados de uma pessoa (inscrito ou titular de ingresso).
export function validarPessoa(b = {}) {
  const nome = texto(b.nome, 120);
  if (nome.length < 5 || !nome.includes(' ')) throw new Erro(422, 'Informe o nome completo.');
  const cpf = soDigitos(b.cpf);
  if (!cpfValido(cpf)) throw new Erro(422, 'CPF inválido.');
  const telefone = soDigitos(b.telefone);
  if (telefone.length < 10 || telefone.length > 11) throw new Erro(422, 'Informe o celular com DDD.');
  const email = texto(b.email, 160).toLowerCase();
  if (!email) throw new Erro(422, 'Informe o e-mail.');
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(email)) throw new Erro(422, 'E-mail inválido.');
  // Sem o campo, vale corretor: é o público dos eventos.
  const perfil = b.perfil || 'corretor';
  if (!['corretor', 'parceiro'].includes(perfil)) throw new Erro(422, 'Escolha se você é de corretora ou de seguradora e parceiros.');
  const empresa = texto(b.empresa, 160);
  if (empresa.length < 2) throw new Erro(422, perfil === 'parceiro' ? 'Informe a seguradora ou empresa.' : 'Informe a corretora.');
  const cnpj = soDigitos(b.cnpj);
  if (cnpj && !cnpjValido(cnpj)) throw new Erro(422, 'CNPJ inválido.');
  return {
    nome,
    cpf,
    telefone,
    email,
    cnpj: cnpj || null,
    empresa,
    perfil,
    susep: texto(b.susep, 40) || null,
  };
}

export { texto };

// Célula de planilha CSV. O apóstrofo evita que um texto vire fórmula ao abrir no Excel.
export function celulaCsv(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
