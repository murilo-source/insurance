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

// Aplica máscara enquanto a pessoa digita: <input data-mascara="cpf|cnpj|tel|doc|contato|cep">
// O mesmo preenchimento em todas as telas (os atributos dizem quais campos do formulário recebem o quê,
// e nada que a pessoa escreveu é apagado):
//   CPF  -> SUSEP: data-preenche (nome) e data-preenche-susep (registro).
//   CNPJ -> Receita: data-preenche (razão social), data-preenche-contato, data-preenche-endereco (uma linha),
//           data-preenche-telefone, data-preenche-email e data-campos-endereco="prefixo" (cep, rua, numero,
//           complemento, bairro, cidade, uf); e SUSEP da empresa em data-preenche-susep.
//   CEP  -> com data-busca-cep, preenche rua, bairro, cidade e UF do mesmo prefixo (ex.: "cep" -> "rua").
export function mascaras(raiz = document) {
  const mapa = { cep: fmtCep, cpf: fmtCpf, cnpj: fmtCnpj, tel: fmtTel, doc: fmtDoc, contato: fmtContato };
  for (const campo of raiz.querySelectorAll('[data-mascara]')) {
    if (campo.dataset.mascaraLigada) continue;
    campo.dataset.mascaraLigada = '1';
    campo.addEventListener('input', () => {
      const novo = mapa[campo.dataset.mascara](campo.value);
      if (novo !== campo.value) campo.value = novo;
    });
    if (['cpf', 'cnpj', 'doc'].includes(campo.dataset.mascara)) conferirDocumento(campo);
    if (campo.dataset.mascara === 'cep' && 'buscaCep' in campo.dataset) buscarCep(campo);
  }
}
const fmtCep = (v) => { const n = String(v).replace(/\D/g, '').slice(0, 8); return n.length > 5 ? `${n.slice(0, 5)}-${n.slice(5)}` : n; };

// Telas da equipe usam as consultas internas; as abertas ao público, as públicas (com limite menor).
const interno = () => location.pathname.startsWith('/admin');
const consultas = {
  cnpj: (n) => `${interno() ? '/api' : '/api/publico'}/cnpj/${n}`,
  susep: (n) => (interno() ? `/api/susep/${n}` : `/api/publico/cadastro-susep/${n}`),
  cep: (n) => (interno() ? `/api/cep/${n}` : `/api/publico/cadastro-cep/${n}`),
};

// Preenche um campo do formulário só se estiver vazio ou se fomos nós que o preenchemos antes.
function preencherCampo(form, nome, valor) {
  const alvo = nome && form?.elements[nome];
  if (!alvo) return;
  if (alvo.value.trim() && alvo.value !== alvo.dataset.automatico) return;
  alvo.value = valor || '';
  alvo.dataset.automatico = alvo.value;
  if (valor) alvo.dispatchEvent(new Event('change', { bubbles: true }));
}

function avisoDe(campo) {
  let aviso;
  return (texto, tom = '') => {
    if (!aviso && !texto) return;
    if (!aviso) {
      aviso = document.createElement('span');
      aviso.className = 'documento-dados';
      aviso.setAttribute('aria-live', 'polite');
      campo.insertAdjacentElement('afterend', aviso);
    }
    aviso.textContent = texto;
    aviso.hidden = !texto;
    aviso.classList.toggle('erro', tom === 'erro');
    aviso.classList.toggle('neutro', tom === 'neutro');
  };
}

function conferirDocumento(campo) {
  const dizer = avisoDe(campo);
  const ds = campo.dataset;
  let espera;
  let ultimo = '';
  const p = (nome) => preencherCampo(campo.form, nome[0], nome[1]);
  const camposEndereco = (e) => {
    if (ds.camposEndereco === undefined) return;
    const x = ds.camposEndereco;
    const cep = e?.cep && /^\d{8}$/.test(e.cep) ? fmtCep(e.cep) : e?.cep;
    [[`${x}cep`, cep], [`${x}rua`, e?.logradouro || e?.rua], [`${x}numero`, e?.numero], [`${x}complemento`, e?.complemento],
      [`${x}bairro`, e?.bairro], [`${x}cidade`, e?.cidade], [`${x}uf`, e?.uf]].forEach(p);
  };
  const daReceita = (e) => {
    [[ds.preenche, e?.razao_social], [ds.preencheContato, e && (e.telefone ? fmtTel(e.telefone) : e.email)], [ds.preencheEndereco, e?.endereco],
      [ds.preencheTelefone, e?.telefone ? fmtTel(e.telefone) : ''], [ds.preencheEmail, e?.email]].forEach(p);
    camposEndereco(e);
  };
  const daSusep = (s, comNome) => {
    p([ds.preencheSusep, s?.found ? s.numero : '']);
    if (comNome) p([ds.preenche, s?.found ? s.nome : '']);
  };
  const frase = (s) => (s?.found ? `SUSEP ${s.numero}${s.ativo ? '' : ` (${s.situacao || 'sem situação'})`}` : '');
  campo.addEventListener('input', () => {
    const n = d(campo.value);
    if (n === ultimo) return;
    ultimo = n;
    clearTimeout(espera);
    daReceita(null);
    daSusep(null, true);
    const cpf = n.length === 11 && campo.dataset.mascara !== 'cnpj';
    const completo = campo.dataset.mascara === 'cpf' ? n.length === 11 : n.length === 14 || cpf;
    if (!completo) return dizer('');
    if (!documentoValido(n)) return dizer(`${n.length === 14 ? 'CNPJ' : 'CPF'} inválido: confira os números.`, 'erro');
    const querSusep = ds.preencheSusep !== undefined;
    if (cpf) {
      // CPF: a SUSEP é a única fonte pública com o nome (só de quem é corretor).
      if (!querSusep && !ds.preenche) return dizer('');
      dizer('Consultando a SUSEP…', 'neutro');
      espera = setTimeout(async () => {
        try {
          const s = await api(consultas.susep(n));
          if (d(campo.value) !== n) return;
          daSusep(s, true);
          if (s.found) dizer(`${s.nome} · ${frase(s)}`, s.ativo ? '' : 'erro');
          else dizer(querSusep ? 'Sem registro na SUSEP com este CPF: preencha à mão.' : '', 'neutro');
        } catch (erro) {
          if (d(campo.value) === n) dizer(querSusep ? erro.message : '', 'neutro');
        }
      }, 300);
      return;
    }
    dizer('Consultando a Receita…', 'neutro');
    espera = setTimeout(async () => {
      const susep = querSusep ? api(consultas.susep(n)).catch(() => null) : Promise.resolve(null);
      try {
        const e = await api(consultas.cnpj(n));
        if (d(campo.value) !== n) return;
        daReceita(e);
        const s = await susep;
        if (d(campo.value) !== n) return;
        daSusep(s, false);
        dizer([e.razao_social, e.ativa ? 'Ativa' : `Atenção: ${e.situacao || 'sem situação'}`, e.cidade && `${e.cidade}/${e.uf}`, frase(s)].filter(Boolean).join(' · '), e.ativa ? '' : 'erro');
      } catch (erro) {
        if (d(campo.value) === n) dizer(erro.message, 'erro');
      }
    }, 300);
  });
}

// CEP: a rua, o bairro, a cidade e a UF vêm preenchidos; a pessoa completa o número.
function buscarCep(campo) {
  const dizer = avisoDe(campo);
  const x = campo.name.replace(/cep$/, '');
  let espera;
  let ultimo = '';
  const p = (nome, valor) => preencherCampo(campo.form, x + nome, valor);
  campo.addEventListener('input', () => {
    const n = d(campo.value);
    if (n === ultimo) return;
    ultimo = n;
    clearTimeout(espera);
    if (n.length !== 8) return dizer('');
    dizer('Consultando o CEP…', 'neutro');
    espera = setTimeout(async () => {
      try {
        const e = await api(consultas.cep(n));
        if (d(campo.value) !== n) return;
        if (!e.found) return dizer('CEP não encontrado: confira ou preencha à mão.', 'erro');
        p('rua', e.rua); p('bairro', e.bairro); p('cidade', e.cidade); p('uf', e.uf);
        dizer(e.rua ? '' : 'CEP geral da cidade: informe a rua e o bairro.', 'neutro');
        const numero = campo.form?.elements[`${x}numero`];
        if (e.rua && numero && !numero.value) numero.focus();
      } catch (erro) {
        if (d(campo.value) === n) dizer(erro.message, 'erro');
      }
    }, 250);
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
