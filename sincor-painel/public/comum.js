// Funções usadas por todas as telas.
export async function api(url, { method, body, raw } = {}) {
  const r = await fetch(url, {
    method: method || (body || raw ? 'POST' : 'GET'),
    headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(j.erro || 'Erro inesperado. Tente de novo.');
    e.status = r.status;
    throw e;
  }
  return j;
}

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const $ = (seletor, raiz = document) => raiz.querySelector(seletor);

const d = (v) => String(v ?? '').replace(/\D/g, '');
export const fmtCpf = (v) => d(v).slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
export const fmtCnpj = (v) => d(v).slice(0, 14).replace(/(\d{2})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2');
export const fmtDoc = (v) => (d(v).length > 11 ? fmtCnpj(v) : fmtCpf(v));
export const fmtTel = (v) => {
  const n = d(v).slice(0, 11);
  if (n.length <= 2) return n;
  if (n.length <= 6) return `(${n.slice(0, 2)}) ${n.slice(2)}`;
  const corte = n.length === 11 ? 7 : 6;
  return `(${n.slice(0, 2)}) ${n.slice(2, corte)}-${n.slice(corte)}`;
};

// "2026-12-10T19:00" -> "10/12/2026 às 19:00"
export function fmtQuando(q) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(q || '');
  if (!m) return q || '';
  return `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` às ${m[4]}` : ''}`;
}
export const fmtHora = (iso) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

// Aplica máscara enquanto a pessoa digita: <input data-mascara="cpf|cnpj|tel">
export function mascaras(raiz = document) {
  const mapa = { cpf: fmtCpf, cnpj: fmtCnpj, tel: fmtTel, doc: fmtDoc };
  for (const campo of raiz.querySelectorAll('[data-mascara]')) {
    campo.addEventListener('input', () => { campo.value = mapa[campo.dataset.mascara](campo.value); });
  }
}

export const dadosForm = (form) => Object.fromEntries(new FormData(form).entries());

// ---------- Tema do parceiro (seguradora) ----------
function luminancia(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contraste(a, b) {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}

// Aplica as cores e o logo do parceiro na página. O texto sobre a cor da marca
// é escolhido (branco ou escuro) para continuar legível com qualquer cor.
export function aplicarTema(tema) {
  if (!tema) return;
  const raiz = document.documentElement.style;
  const sobre = contraste(tema.cor, '#ffffff') >= 4.5 ? '#ffffff' : '#111827';
  raiz.setProperty('--marca', tema.cor);
  raiz.setProperty('--sobre-marca', sobre);
  raiz.setProperty('--marca-destaque', contraste(tema.cor_destaque, tema.cor) >= 3 ? tema.cor_destaque : sobre);
  // No telão o fundo é sempre escuro: o destaque só entra se aparecer bem sobre ele.
  if (contraste(tema.cor_destaque, '#101010') >= 4.5) raiz.setProperty('--destaque-telao', tema.cor_destaque);
  document.body.classList.add('tematico');
  for (const el of document.querySelectorAll('[data-parceiro]')) {
    el.innerHTML = `<span class="parceiro">${tema.logo ? `<img src="${esc(tema.logo)}" alt="${esc(tema.nome)}">` : `<b>${esc(tema.nome)}</b>`}</span>
      <span class="parceiro-rotulo">Oferecimento ${esc(tema.nome)}</span>`;
    el.hidden = false;
  }
}
