// Formatação e conferência de CPF, CNPJ e telefone. Sem nada do navegador, para os testes usarem também.
export const d = (v) => String(v ?? '').replace(/\D/g, '');
export const fmtCpf = (v) => d(v).slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
export const fmtCnpj = (v) => d(v).slice(0, 14).replace(/(\d{2})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2');
export const fmtDoc = (v) => (d(v).length > 11 ? fmtCnpj(v) : fmtCpf(v));
export const fmtTel = (v) => {
  let n = d(v);
  if (n.length > 11 && n.startsWith('55')) n = n.slice(2); // colado com o código do Brasil
  n = n.slice(0, 11);
  if (n.length <= 2) return n;
  if (n.length <= 6) return `(${n.slice(0, 2)}) ${n.slice(2)}`;
  const corte = n.length === 11 ? 7 : 6;
  return `(${n.slice(0, 2)}) ${n.slice(2, corte)}-${n.slice(corte)}`;
};

// Campo livre ("contato"): vira telefone quando só há um número com DDD; e-mail e endereço ficam como estão.
export const fmtContato = (v) => {
  const t = String(v ?? '');
  const n = d(t);
  return /^[\d\s().-]+$/.test(t) && (n.length === 10 || n.length === 11) ? fmtTel(n) : t;
};

const digitos = (n, pesos) => { const r = pesos.reduce((s, p, i) => s + Number(n[i]) * p, 0) % 11; return r < 2 ? 0 : 11 - r; };
export function documentoValido(v) {
  const n = d(v);
  if (/^(\d)\1+$/.test(n)) return false;
  if (n.length === 11) return [9, 10].every((t) => digitos(n, Array.from({ length: t }, (_, i) => t + 1 - i)) === Number(n[t]));
  if (n.length !== 14) return false;
  const base = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  return digitos(n, base.slice(1)) === Number(n[12]) && digitos(n, base) === Number(n[13]);
}
