// Funções usadas por todas as telas.
import { d, fmtCpf, fmtCnpj, fmtDoc, fmtTel, fmtContato, documentoValido } from '/formatos.js';
export { fmtCpf, fmtCnpj, fmtDoc, fmtTel, fmtContato, documentoValido };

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

// "2026-12-10T19:00" -> "10/12/2026 às 19:00"
export function fmtQuando(q) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(q || '');
  if (!m) return String(q || '').replace(/[<>&"']/g, '');
  return `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` às ${m[4]}` : ''}`;
}
export const fmtHora = (iso) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

// Aplica máscara enquanto a pessoa digita: <input data-mascara="cpf|cnpj|tel|doc|contato">
// Nos campos de CNPJ, os dados da Receita preenchem os campos indicados em data-preenche (nome),
// data-preenche-contato e data-preenche-endereco, sem apagar o que a pessoa escreveu.
export function mascaras(raiz = document) {
  const mapa = { cep: (v) => { const n = String(v).replace(/\D/g, '').slice(0, 8); return n.length > 5 ? `${n.slice(0, 5)}-${n.slice(5)}` : n; }, cpf: fmtCpf, cnpj: fmtCnpj, tel: fmtTel, doc: fmtDoc, contato: fmtContato };
  for (const campo of raiz.querySelectorAll('[data-mascara]')) {
    campo.addEventListener('input', () => {
      const novo = mapa[campo.dataset.mascara](campo.value);
      if (novo !== campo.value) campo.value = novo;
    });
    if (['cpf', 'cnpj', 'doc'].includes(campo.dataset.mascara)) conferirDocumento(campo);
  }
}

// Confere os dígitos do CPF/CNPJ e, no CNPJ, busca a empresa na Receita (pelo servidor do portal).
function conferirDocumento(campo) {
  let aviso;
  let espera;
  let ultimo = '';
  const dizer = (texto, erro = false) => {
    if (!aviso && !texto) return;
    if (!aviso) {
      aviso = document.createElement('span');
      aviso.className = 'documento-dados';
      aviso.setAttribute('aria-live', 'polite');
      campo.insertAdjacentElement('afterend', aviso);
    }
    aviso.textContent = texto;
    aviso.hidden = !texto;
    aviso.classList.toggle('erro', erro);
  };
  const preencher = (nomeDoCampo, valor) => {
    const alvo = nomeDoCampo && campo.form?.elements[nomeDoCampo];
    if (!alvo) return;
    // Só preenche campo vazio ou que nós mesmos preenchemos antes.
    if (alvo.value.trim() && alvo.value !== alvo.dataset.automatico) return;
    alvo.value = valor || '';
    alvo.dataset.automatico = alvo.value;
  };
  const preencherTudo = (e) => {
    preencher(campo.dataset.preenche, e?.razao_social);
    preencher(campo.dataset.preencheContato, e && (e.telefone ? fmtTel(e.telefone) : e.email));
    preencher(campo.dataset.preencheEndereco, e?.endereco);
  };
  campo.addEventListener('input', () => {
    const n = d(campo.value);
    if (n === ultimo) return;
    ultimo = n;
    clearTimeout(espera);
    preencherTudo(null);
    const completo = campo.dataset.mascara === 'cpf' ? n.length === 11 : n.length === 14 || (campo.dataset.mascara === 'doc' && n.length === 11);
    if (!completo) return dizer('');
    if (!documentoValido(n)) return dizer(`${n.length === 14 ? 'CNPJ' : 'CPF'} inválido: confira os números.`, true);
    if (n.length !== 14) return dizer('');
    dizer('Consultando a Receita…');
    espera = setTimeout(async () => {
      try {
        const e = await api(`${location.pathname.startsWith('/admin') ? '/api' : '/api/publico'}/cnpj/${n}`);
        if (d(campo.value) !== n) return;
        preencherTudo(e);
        dizer(`${e.razao_social} · ${e.ativa ? 'Ativa' : `Atenção: ${e.situacao || 'sem situação'}`}${e.cidade ? ` · ${e.cidade}/${e.uf}` : ''}`, !e.ativa);
      } catch (erro) {
        if (d(campo.value) === n) dizer(erro.message, true);
      }
    }, 300);
  });
}

export const dadosForm = (form) => Object.fromEntries(new FormData(form).entries());

// Programação do evento nas páginas públicas.
export const listaDaProgramacao = (itens = []) => (itens.length
  ? `<section class="programa"><h3>Programação</h3><ol>${itens.map((i) => `<li>
      <span class="horario">${esc([i.inicio, i.fim].filter(Boolean).join(' – '))}</span>
      <div><b>${esc(i.titulo)}</b>${i.palestrante || i.apresentacao ? `<span>${esc([i.palestrante, i.apresentacao].filter(Boolean).join(' · '))}</span>` : ''}</div></li>`).join('')}</ol></section>`
  : '');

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
  const marca = tema.logo ? `<img src="${esc(tema.logo)}" alt="${esc(tema.nome)}">` : esc(tema.nome);
  const publico = document.body.classList.contains('pub') || document.body.classList.contains('telao');
  for (const el of document.querySelectorAll('[data-parceiro]')) {
    el.innerHTML = publico
      ? `<span class="selo-parceiro"><span>${marca}</span></span>`
      : `<span class="parceiro">${tema.logo ? marca : `<b>${marca}</b>`}</span><span class="parceiro-rotulo">Oferecimento ${esc(tema.nome)}</span>`;
    el.hidden = false;
  }
  for (const el of document.querySelectorAll('[data-eyebrow]')) el.innerHTML = `Sincor-GO <i>×</i> ${esc(tema.nome)}`;
}

// ---------- Peças das telas públicas ----------
const TRACOS = {
  data: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  local: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  seta: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  camera: '<path d="M4 8.500A2.500 2.500 0 0 1 6.500 6h1.600l1.200-2h5.400l1.200 2h1.600A2.500 2.500 0 0 1 20 8.500v8A2.500 2.500 0 0 1 17.500 19h-11A2.500 2.500 0 0 1 4 16.500z"/><circle cx="12" cy="12.500" r="3.500"/>',
  certo: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  rosto: '<circle cx="12" cy="9" r="4"/><path d="M4.500 20c1.200-3.600 4.100-5 7.500-5s6.300 1.400 7.500 5"/>',
};
export const icone = (nome) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TRACOS[nome]}</svg>`;

export const ilha = (nome = 'seta') => `<span class="ilha">${icone(nome)}</span>`;

// Preenche o cabeçalho comum (tema, título, data e local) das telas públicas.
export function cabecalhoEvento(ev) {
  aplicarTema(ev.tema);
  document.querySelector('#nome').textContent = ev.nome;
  const itens = [];
  if (ev.quando) itens.push(`<li>${icone('data')}${esc(fmtQuando(ev.quando))}</li>`);
  if (ev.local) itens.push(`<li>${icone('local')}${esc(ev.local)}</li>`);
  document.querySelector('#meta').innerHTML = itens.join('');
}

// ---------- Versão no canto e aviso de atualização ----------
// Toda tela mostra a versão em uso. Quando o servidor passa a responder outra versão,
// aparece um aviso com o botão "Atualizar", que busca os arquivos novos e recarrega.
let versaoEmUso = null;
function mostrarVersao(versao) {
  const el = document.createElement('div');
  el.id = 'versao';
  el.textContent = `v${versao}`;
  el.style.cssText = `position:fixed;right:10px;bottom:calc(8px + env(safe-area-inset-bottom, 0px) + var(--folga-rodape, 0px));
    z-index:40;pointer-events:none;padding:3px 9px;border-radius:999px;font:600 11px/1.4 Poppins,system-ui,sans-serif;
    letter-spacing:.02em;color:rgba(255,255,255,.92);background:rgba(0,26,56,.58);`;
  document.body.append(el);
}
function mostrarExemplo() {
  const el = document.createElement('div');
  el.id = 'faixa-exemplo';
  el.textContent = 'Há dados de exemplo (fictícios)';
  el.style.cssText = `position:fixed;right:10px;bottom:calc(34px + env(safe-area-inset-bottom, 0px) + var(--folga-rodape, 0px));
    z-index:40;pointer-events:none;padding:4px 11px;border-radius:999px;font:700 11px/1.4 Poppins,system-ui,sans-serif;
    letter-spacing:.02em;color:#1c2a3f;background:#e0b653;box-shadow:0 6px 18px -8px rgba(0,0,0,.5);`;
  document.body.append(el);
}
function avisarAtualizacao(versao) {
  if (document.getElementById('atualizar')) return;
  const el = document.createElement('div');
  el.id = 'atualizar';
  el.setAttribute('role', 'status');
  el.style.cssText = `position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom, 0px) + var(--folga-rodape, 0px));
    z-index:60;margin:0 auto;max-width:420px;display:flex;align-items:center;justify-content:space-between;gap:12px;
    padding:10px 10px 10px 18px;border-radius:999px;background:#001a38;color:#fff;font:600 14px/1.3 Poppins,system-ui,sans-serif;
    box-shadow:0 18px 40px -14px rgba(0,0,0,.6),inset 0 0 0 1px rgba(255,255,255,.16);`;
  el.innerHTML = `<span>Nova versão ${esc(versao)}</span>
    <button type="button" style="border:0;border-radius:999px;padding:9px 18px;background:#d3a94f;color:#1c2a3f;font:inherit;font-weight:700;cursor:pointer">Atualizar</button>`;
  el.querySelector('button').addEventListener('click', async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
    } catch { /* sem service worker, basta recarregar */ }
    location.reload();
  });
  document.body.append(el);
}
async function conferirVersao() {
  try {
    const r = await fetch('/api/versao', { cache: 'no-store' });
    if (!r.ok) return;
    const { versao, exemplo } = await r.json();
    if (!versaoEmUso) { versaoEmUso = versao; mostrarVersao(versao); if (exemplo && location.pathname.startsWith('/admin')) mostrarExemplo(); }
    else if (versao !== versaoEmUso) avisarAtualizacao(versao);
  } catch { /* sem sinal: tenta de novo depois */ }
}
conferirVersao();
setInterval(conferirVersao, 5 * 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) conferirVersao(); });

// Painel instalável no celular (tela de início). Chamado só pelas telas da equipe.
export function registrarApp() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
}

// ---------- Avisos no celular (push) ----------
export const temAvisos = () => window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// No iPhone os avisos só existem com a página adicionada à tela de início.
export const iphoneSemAvisos = () => !temAvisos() && /iPhone|iPad|iPod/.test(navigator.userAgent);
const emBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function assinaturaAtual() {
  if (!temAvisos()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}
// Pede a permissão (precisa partir de um toque) e registra o aparelho no destino informado.
export async function ativarAvisos(destino) {
  if (!temAvisos()) throw new Error('Este navegador não recebe avisos.');
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('A permissão de notificações não foi dada. Libere nas configurações do navegador.');
  }
  await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  const reg = await navigator.serviceWorker.ready;
  const { chave } = await api('/api/avisos/chave');
  const assinatura = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: emBytes(chave) }));
  await api(destino, { body: { assinatura: assinatura.toJSON() } });
}
