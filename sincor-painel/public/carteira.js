// Conferência pública da carteirinha (QR code): mostra só o nome e se o associado está em dia.
import { api, esc } from '/comum.js';

const g = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const OK = g('<circle cx="12" cy="12" r="8.500"/><path d="M8 12.300l2.700 2.700L16 9.500"/>');
const NAO = g('<circle cx="12" cy="12" r="8.500"/><path d="M9 9l6 6M15 9l-6 6"/>');
const tela = document.getElementById('tela');
const codigo = location.pathname.split('/').pop();
const marca = '<div class="login-marca"><img class="login-logo" src="/marca/sincor-go-40-anos.png" alt="Sincor-GO 40 anos" width="1280" height="344"><div class="login-sub">Carteira de associado</div></div>';

try {
  const c = await api(`/api/publico/carteira/${encodeURIComponent(codigo)}`);
  const agora = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  tela.innerHTML = `<div class="login">${marca}<div class="login-cartao conferencia ${c.valida ? 'valida' : 'invalida'}">
    ${c.valida ? OK : NAO}<h1>${esc(c.situacao)}</h1><p class="conferencia-nome">${esc(c.nome)}</p>
    <p class="conferencia-quando">Conferido em ${agora}</p></div></div>`;
} catch (e) {
  tela.innerHTML = `<div class="login">${marca}<div class="login-cartao conferencia invalida">${NAO}<h1>${esc(e.message)}</h1></div></div>`;
}
