// Suporte: botão flutuante em toda tela, foto automática da tela, chamado com prazo e a fila de quem atende.
// Igual ao do MG Negócios, no jeito do painel. Nada vai por e-mail: o aviso chega no celular de quem atende.
import { api, esc, $ } from '/comum.js';

const glifo = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const GLIFO_SUPORTE = glifo('<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3.500"/><path d="M6 6l3.500 3.500M18 6l-3.500 3.500M6 18l3.500-3.500M18 18l-3.500-3.500"/>');
const G = {
  camera: glifo('<path d="M4 8.500A1.500 1.500 0 0 1 5.500 7H8l1.500-2h5L16 7h2.500A1.500 1.500 0 0 1 20 8.500v9a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17.500z"/><circle cx="12" cy="13" r="3.500"/>'),
  tela: glifo('<rect x="3" y="4.500" width="18" height="12" rx="2"/><path d="M8.500 20h7M12 16.500V20"/>'),
  lixo: glifo('<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500"/>'),
  clipe: glifo('<path d="M15.500 7.500l-6.200 6.200a1.800 1.800 0 0 0 2.500 2.500l6.600-6.600a3.500 3.500 0 0 0-5-5L6.800 11.200a5.200 5.200 0 0 0 7.400 7.400l5.300-5.300"/>'),
  enviar: glifo('<path d="M4 12l16-7.500-6 16-2.500-6.500z"/><path d="M11.500 14l8.500-9.500"/>'),
  ok: glifo('<circle cx="12" cy="12" r="8.500"/><path d="M8 12.300l2.700 2.700L16 9.500"/>'),
};

export const TIPOS = { erro: 'Erro ou algo quebrado', duvida: 'Dúvida de como fazer', melhoria: 'Sugestão de melhoria', acesso: 'Acesso ou permissão', outro: 'Outro assunto' };
export const PRIORIDADES = {
  urgente: ['Não consigo trabalhar', 2], alta: ['Atrapalha muito o meu trabalho', 4], normal: ['Consigo trabalhar, mas precisa de ajuste', 8], baixa: ['Sem pressa', 24],
};
const NOME_PRIORIDADE = { urgente: 'Urgente', alta: 'Alta', normal: 'Normal', baixa: 'Baixa' };
const STATUS = { aberto: 'Aberto', em_andamento: 'Em andamento', aguardando: 'Aguardando retorno', resolvido: 'Resolvido' };
const COR_STATUS = { aberto: 'azul', em_andamento: 'ouro', aguardando: 'roxo', resolvido: 'verde' };
const COR_PRIORIDADE = { urgente: 'vermelho', alta: 'ouro', normal: 'azul', baixa: 'cinza' };
const MAX_ARQUIVO = 10 * 1024 * 1024;
const MAX_ARQUIVOS = 8;

export const fmtHoras = (h) => {
  const v = Math.abs(Number(h) || 0);
  if (v < 1) return `${Math.max(1, Math.round(v * 60))} min`;
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
};
const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).replace(',', ' ·');
const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export const seloStatus = (s) => `<span class="selo ${COR_STATUS[s] || ''}">${esc(STATUS[s] || s)}</span>`;
export const seloPrioridade = (p) => `<span class="selo ${COR_PRIORIDADE[p] || ''}">${esc(NOME_PRIORIDADE[p] || p)}</span>`;
export function seloSla(c) {
  if (c.resolvido_em) return `<span class="selo cinza">Resolvido em ${fmtHoras(c.horas_gastas)}</span>`;
  if (c.atrasado) return `<span class="selo vermelho">Atrasado ${fmtHoras(-c.restante)}</span>`;
  if (c.restante <= c.sla_horas / 4) return `<span class="selo ouro">Vence em ${fmtHoras(c.restante)}</span>`;
  return `<span class="selo verde">${fmtHoras(c.restante)} restantes</span>`;
}

// ---------- Diagnóstico: o que aconteceu na tela antes do chamado ----------
// Fica só na memória desta aba. Antes de sair, tira CPF, CNPJ, e-mail e códigos de acesso.
const erros = [];
const rede = [];
const trilha = [];
export function limparTexto(s, max = 300) {
  return String(s ?? '')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g, '[token]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[cnpj]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
    .replace(/[A-Za-z0-9_-]{40,}/g, '[código]')
    .slice(0, max);
}
const agoraCurto = () => new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const guardar = (lista, item, max) => { lista.push(item); if (lista.length > max) lista.shift(); };
const rotaLimpa = () => limparTexto((location.hash || '#/').replace(/^(#\/(convite|i))\/.*/, '$1/[código]'), 120);
let diagnosticoLigado = false;
export function ligarDiagnostico() {
  if (diagnosticoLigado) return;
  diagnosticoLigado = true;
  window.addEventListener('error', (e) => guardar(erros, { quando: agoraCurto(), tipo: 'erro', texto: limparTexto(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno || ''})`) }, 20));
  window.addEventListener('unhandledrejection', (e) => guardar(erros, { quando: agoraCurto(), tipo: 'promessa', texto: limparTexto(e.reason?.message || e.reason) }, 20));
  const original = console.error.bind(console);
  console.error = (...a) => { guardar(erros, { quando: agoraCurto(), tipo: 'console', texto: limparTexto(a.map((x) => x?.message || x).join(' ')) }, 20); original(...a); };
  const buscar = window.fetch.bind(window);
  window.fetch = async (url, op) => {
    const caminho = limparTexto(String(url?.url || url).split('?')[0], 120);
    const metodo = (op?.method || 'GET').toUpperCase();
    try {
      const r = await buscar(url, op);
      if (r.status >= 500 || r.status === 0) guardar(rede, { quando: agoraCurto(), tipo: `${metodo} ${r.status}`, texto: caminho }, 15);
      return r;
    } catch (e) {
      guardar(rede, { quando: agoraCurto(), tipo: `${metodo} sem resposta`, texto: caminho }, 15);
      throw e;
    }
  };
  const anotarTela = () => { if (trilha.at(-1)?.rota !== rotaLimpa()) guardar(trilha, { quando: agoraCurto(), rota: rotaLimpa() }, 12); };
  window.addEventListener('hashchange', anotarTela);
  anotarTela();
}

let quem = () => null;
function contexto() {
  const eu = quem();
  const erroNaTela = [...document.querySelectorAll('#tela .aviso.erro')].map((e) => e.textContent.trim()).filter(Boolean).pop();
  return {
    rota: rotaLimpa(),
    titulo: limparTexto($('#tela h1')?.textContent || document.title, 120),
    portal: { versao: ($('#versao')?.textContent || '').replace(/^v/, '') || '?' },
    pessoa: eu ? { nome: eu.nome, acessos: eu.acessos, comite: eu.comite ? (eu.comite.funcao || 'membro') : null } : null,
    navegador: navigator.userAgent,
    tela: { janela: `${innerWidth} × ${innerHeight}`, densidade: devicePixelRatio, toque: navigator.maxTouchPoints > 0, app: matchMedia('(display-mode: standalone)').matches },
    horario: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
    erro_na_tela: erroNaTela ? limparTexto(erroNaTela) : null,
    erros_recentes: erros.slice(-5),
    falhas_de_rede: rede.slice(-5),
    trilha_de_telas: trilha.slice(),
  };
}

// ---------- Foto da tela ----------
// Fotografa o que está visível (sem o botão do suporte), até 1920 px de largura. PNG até 2,5 MB; acima disso, JPEG.
async function paraArquivo(canvas) {
  const blob = (tipo, qualidade) => new Promise((ok) => canvas.toBlob(ok, tipo, qualidade));
  const png = await blob('image/png');
  if (png && png.size <= 2.5 * 1024 * 1024) return new File([png], 'tela.png', { type: 'image/png' });
  const jpg = await blob('image/jpeg', 0.9);
  return jpg ? new File([jpg], 'tela.jpg', { type: 'image/jpeg' }) : null;
}
export async function capturarPagina() {
  const { default: html2canvas } = await import('/vendor/html2canvas-pro.js');
  const escala = Math.min(devicePixelRatio || 1, 1920 / innerWidth, 2);
  const canvas = await html2canvas(document.body, {
    x: scrollX, y: scrollY, width: innerWidth, height: innerHeight, windowWidth: innerWidth, windowHeight: innerHeight,
    scale: escala, logging: false, useCORS: true, backgroundColor: getComputedStyle(document.body).backgroundColor || '#f3f5f8',
    ignoreElements: (el) => el.hasAttribute?.('data-sem-captura') || el.id === 'atualizar',
  });
  return paraArquivo(canvas);
}
const podeTelaReal = () => Boolean(navigator.mediaDevices?.getDisplayMedia) && !matchMedia('(pointer: coarse)').matches;
// A foto "de verdade": o navegador pede para compartilhar esta aba; a janela some um instante e volta.
async function capturarTelaReal(esconder) {
  const fluxo = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
  try {
    esconder(true);
    await new Promise((r) => setTimeout(r, 350));
    const video = document.createElement('video');
    video.srcObject = fluxo;
    video.muted = true;
    await video.play();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const canvas = document.createElement('canvas');
    const largura = Math.min(video.videoWidth, 1920);
    canvas.width = largura;
    canvas.height = Math.round(video.videoHeight * (largura / video.videoWidth));
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return await paraArquivo(canvas);
  } finally {
    fluxo.getTracks().forEach((t) => t.stop());
    esconder(false);
  }
}

// ---------- Janela do chamado novo ----------
let janela;
function janelaSuporte() {
  if (janela) return janela;
  janela = document.createElement('dialog');
  janela.className = 'janela-suporte';
  janela.setAttribute('data-sem-captura', '');
  janela.setAttribute('aria-label', 'Chamado de suporte');
  document.body.append(janela);
  janela.addEventListener('click', (e) => { if (e.target === janela && !janela.dataset.ocupado) janela.close(); });
  return janela;
}
function avisoCurto(texto) {
  const el = document.createElement('div');
  el.className = 'suporte-fotografando';
  el.setAttribute('data-sem-captura', '');
  el.setAttribute('role', 'status');
  el.innerHTML = `${G.camera}<span>${esc(texto)}</span>`;
  document.body.append(el);
  return () => el.remove();
}

let abrindo = false;
export async function abrirSuporte({ tipo } = {}) {
  if (abrindo || janela?.open) return;
  abrindo = true;
  let foto = null;
  const tirar = avisoCurto('Fotografando a tela para o suporte…');
  try { foto = await capturarPagina(); } catch (e) { console.warn('foto da tela:', e?.message || e); }
  tirar();
  abrindo = false;
  formularioChamado({ foto, tipo, ctx: contexto() });
}

function formularioChamado({ foto, tipo = 'erro', ctx }) {
  const j = janelaSuporte();
  let arquivos = [];
  let urlFoto = null;
  const desenharFoto = () => {
    if (urlFoto) URL.revokeObjectURL(urlFoto);
    urlFoto = foto ? URL.createObjectURL(foto) : null;
    $('#sup-foto', j).innerHTML = foto
      ? `<a href="${urlFoto}" target="_blank" rel="noopener" title="Ver em tamanho real"><img src="${urlFoto}" alt="Foto da tela"></a><span class="pequeno suave">${esc(foto.name)} · ${kb(foto.size)}</span>`
      : '<div class="sup-sem-foto">Sem foto da tela</div>';
    $('#sup-remover', j).hidden = !foto;
  };
  const desenharArquivos = () => {
    $('#sup-lista', j).innerHTML = arquivos.map((f, i) => `<li><span>${G.clipe}${esc(f.name)} <small>${kb(f.size)}</small></span>
      <button type="button" class="link-apagar" data-tirar="${i}" aria-label="Tirar ${esc(f.name)}">Tirar</button></li>`).join('');
  };
  const juntar = (lista) => {
    const aviso = $('#sup-aviso', j);
    aviso.hidden = true;
    for (const f of lista) {
      if (f.size > MAX_ARQUIVO) { aviso.textContent = `${f.name}: cada arquivo pode ter até 10 MB.`; aviso.hidden = false; continue; }
      if (arquivos.length >= MAX_ARQUIVOS) { aviso.textContent = `Até ${MAX_ARQUIVOS} arquivos por chamado.`; aviso.hidden = false; break; }
      arquivos.push(f.name && f.name !== 'image.png' ? f : new File([f], `colado-${arquivos.length + 1}.png`, { type: f.type || 'image/png' }));
    }
    desenharArquivos();
  };
  const itens = (lista) => lista.map((e) => (e ? `<li><span class="suave">${esc(e.quando)} ${esc(e.tipo || '')}</span> ${esc(e.texto || e.rota)}</li>` : '')).join('');

  j.classList.remove('feito');
  j.innerHTML = `<form class="dentro suporte-form" id="sup-form" novalidate>
    <header class="sup-cabeca"><span class="sup-icone">${GLIFO_SUPORTE}</span><div><small>Suporte</small><h2>Abrir chamado</h2></div>
      <button type="button" class="fechar-x" id="sup-fechar" aria-label="Fechar">×</button></header>
    <div class="sup-grade">
      <section class="sup-lado">
        <div class="sup-foto" id="sup-foto"></div>
        <div class="sup-botoes">
          <button type="button" class="botao claro mini" id="sup-outra">${G.camera}Tirar outra foto</button>
          ${podeTelaReal() ? `<button type="button" class="botao claro mini" id="sup-real">${G.tela}Capturar a tela de verdade</button>` : ''}
          <button type="button" class="botao perigo mini" id="sup-remover">${G.lixo}Remover foto</button>
        </div>
        <details class="sup-junto"><summary>O que vai junto automaticamente</summary>
          <dl>
            <dt>Tela</dt><dd>${esc(ctx.rota)}${ctx.titulo ? ` · ${esc(ctx.titulo)}` : ''}</dd>
            <dt>Versão</dt><dd>${esc(ctx.portal.versao)}</dd>
            <dt>Quem</dt><dd>${esc(ctx.pessoa?.nome || '—')}</dd>
            <dt>Aparelho</dt><dd>${esc(ctx.tela.janela)}${ctx.tela.toque ? ' · toque' : ''}${ctx.tela.app ? ' · app' : ''}</dd>
            <dt>Horário</dt><dd>${esc(ctx.horario)}</dd>
            ${ctx.erro_na_tela ? `<dt>Erro na tela</dt><dd class="vermelho">${esc(ctx.erro_na_tela)}</dd>` : ''}
            <dt>Erros</dt><dd>${ctx.erros_recentes.length || 'nenhum'}</dd>
            <dt>Rede</dt><dd>${ctx.falhas_de_rede.length ? `${ctx.falhas_de_rede.length} falha(s)` : 'sem falhas'}</dd>
          </dl>
          ${ctx.erros_recentes.length ? `<ul class="sup-log">${itens(ctx.erros_recentes)}</ul>` : ''}
          <p class="pequeno suave">CPF, CNPJ, e-mails e senhas saem antes do envio.</p>
        </details>
      </section>
      <section class="sup-campos">
        <label>Resumo do problema *<input type="text" name="titulo" maxlength="140" required autocomplete="off" placeholder="Ex.: o QR da portaria não abre"></label>
        <label>O que você estava fazendo e o que apareceu<textarea name="descricao" rows="4" maxlength="4000"></textarea></label>
        <label>Tipo<select name="tipo">${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}" ${k === tipo ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <fieldset class="sup-prioridade"><legend>Quanto isso atrapalha?</legend>
          ${Object.entries(PRIORIDADES).map(([k, [nome, h]]) => `<label class="sup-opcao ${k}"><input type="radio" name="prioridade" value="${k}" ${k === 'normal' ? 'checked' : ''}>
            <span><b>${nome}</b><small>resposta em até ${h} h úteis</small></span></label>`).join('')}
        </fieldset>
        <div class="sup-soltar" id="sup-soltar" tabindex="0" role="button" aria-label="Anexar arquivos">
          ${G.clipe}<span>Anexar arquivos <small>escolha, arraste ou cole (Ctrl+V) · até 10 MB</small></span>
          <input type="file" id="sup-arquivo" multiple hidden accept="image/*,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.mp4,.mov">
        </div>
        <ul class="sup-arquivos" id="sup-lista"></ul>
        <div class="aviso erro" id="sup-aviso" hidden></div>
      </section>
    </div>
    <footer class="sup-pe"><button type="button" class="botao claro" id="sup-cancelar">Cancelar</button>
      <button type="submit" class="botao" id="sup-enviar">${G.enviar}Abrir chamado</button></footer>
  </form>`;
  desenharFoto();
  desenharArquivos();
  const fechar = () => { if (!j.dataset.ocupado) j.close(); };
  $('#sup-fechar', j).onclick = fechar;
  $('#sup-cancelar', j).onclick = fechar;
  $('#sup-remover', j).onclick = () => { foto = null; desenharFoto(); };
  $('#sup-outra', j).onclick = async () => {
    j.close();
    const tirar = avisoCurto('Fotografando a tela…');
    try { foto = await capturarPagina(); } catch { /* fica sem */ }
    tirar();
    j.showModal();
    desenharFoto();
  };
  const real = $('#sup-real', j);
  if (real) {
    real.onclick = async () => {
      try {
        foto = (await capturarTelaReal((sumir) => j.classList.toggle('sumida', sumir))) || foto;
        desenharFoto();
      } catch { /* a pessoa cancelou */ }
    };
  }
  const escolher = $('#sup-arquivo', j);
  const soltar = $('#sup-soltar', j);
  soltar.onclick = () => escolher.click();
  soltar.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); escolher.click(); } };
  escolher.onchange = () => { juntar([...escolher.files]); escolher.value = ''; };
  soltar.ondragover = (e) => { e.preventDefault(); soltar.classList.add('sobre'); };
  soltar.ondragleave = () => soltar.classList.remove('sobre');
  soltar.ondrop = (e) => { e.preventDefault(); soltar.classList.remove('sobre'); juntar([...e.dataTransfer.files]); };
  j.onpaste = (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); juntar(f); } };
  $('#sup-lista', j).onclick = (e) => { const b = e.target.closest('[data-tirar]'); if (b) { arquivos.splice(Number(b.dataset.tirar), 1); desenharArquivos(); } };

  $('#sup-form', j).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const aviso = $('#sup-aviso', j);
    aviso.hidden = true;
    const titulo = f.titulo.value.trim();
    if (titulo.length < 3) { aviso.textContent = 'Escreva em poucas palavras qual é o problema.'; aviso.hidden = false; f.titulo.focus(); return; }
    const botao = $('#sup-enviar', j);
    botao.disabled = true;
    j.dataset.ocupado = '1';
    botao.lastChild.textContent = 'Enviando…';
    try {
      const c = await api('/api/suporte/chamados', { body: { titulo, descricao: f.descricao.value, tipo: f.tipo.value, prioridade: f.prioridade.value, contexto: ctx } });
      const falhas = [];
      const subir = async (arq, origem) => {
        try { await api(`/api/suporte/chamados/${c.id}/anexos?origem=${origem}&nome=${encodeURIComponent(arq.name)}`, { raw: arq }); } catch (erro) { falhas.push(`${arq.name}: ${erro.message}`); }
      };
      if (foto) await subir(foto, 'captura');
      for (const arq of arquivos) await subir(arq, 'anexo');
      delete j.dataset.ocupado;
      chamadoAberto(c, falhas);
      atualizarSelo();
    } catch (erro) {
      delete j.dataset.ocupado;
      aviso.textContent = erro.message;
      aviso.hidden = false;
      botao.disabled = false;
      botao.lastChild.textContent = 'Abrir chamado';
    }
  };
  j.addEventListener('close', () => { if (urlFoto) URL.revokeObjectURL(urlFoto); }, { once: true });
  j.showModal();
  setTimeout(() => $('input[name=titulo]', j)?.focus(), 50);
}

function chamadoAberto(c, falhas) {
  const j = janelaSuporte();
  j.classList.add('feito');
  j.innerHTML = `<div class="dentro sup-feito">
    <span class="sup-ok">${G.ok}</span>
    <small>Chamado aberto</small>
    <h2>${esc(c.numero_txt)}</h2>
    <p>Resposta em até <b>${c.sla_horas} h úteis</b>. Você recebe o aviso aqui no portal.</p>
    ${falhas.length ? `<div class="aviso atencao">Não foi possível anexar: ${esc(falhas.join('; '))}</div>` : ''}
    <div class="linha" style="justify-content:center">
      <button type="button" class="botao claro" id="sup-fechar2">Fechar</button>
      <a class="botao" href="#/chamado/${c.id}" id="sup-ver">Acompanhar o chamado</a>
    </div></div>`;
  $('#sup-fechar2', j).onclick = () => j.close();
  $('#sup-ver', j).onclick = () => j.close();
}

// ---------- Botão flutuante ----------
let botao;
export function prepararSuporte({ eu }) {
  quem = eu;
  ligarDiagnostico();
  botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'suporte-flutuante';
  botao.hidden = true;
  botao.setAttribute('data-sem-captura', '');
  botao.setAttribute('aria-label', 'Pedir ajuda ao suporte');
  botao.innerHTML = `${GLIFO_SUPORTE}<span class="dica">Pedir ajuda ao suporte</span><em hidden></em>`;
  botao.addEventListener('click', () => abrirSuporte());
  document.body.append(botao);
}
let ultimoSelo = 0;
export function mostrarBotaoSuporte(visivel) {
  if (!botao) return;
  botao.hidden = !visivel;
  if (visivel && Date.now() - ultimoSelo > 60_000) atualizarSelo();
}
// Bolinha no botão: para quem atende, chamados sem resposta; para os demais, chamados esperando a resposta da pessoa.
async function atualizarSelo() {
  ultimoSelo = Date.now();
  try {
    const r = await api('/api/suporte/resumo');
    const n = r.atende ? r.sem_resposta : r.aguardando;
    const em = botao.querySelector('em');
    em.textContent = n > 9 ? '9+' : String(n);
    em.hidden = !n;
    botao.setAttribute('aria-label', n ? `Suporte: ${n} ${r.atende ? 'sem resposta' : 'esperando você'}` : 'Pedir ajuda ao suporte');
  } catch { /* sem login ainda */ }
}

// ---------- Telas: fila e chamado ----------
const FILTROS = [['abertos', 'Em aberto'], ['atrasados', 'Atrasados'], ['em_andamento', 'Em andamento'], ['aguardando', 'Aguardando retorno'], ['resolvido', 'Resolvidos'], ['todos', 'Todos']];
const filtrar = (lista, f) => lista.filter((c) => (f === 'todos' ? true : f === 'abertos' ? c.status !== 'resolvido' : f === 'atrasados' ? c.atrasado : c.status === f));
// Atrasados primeiro, depois o que vence antes; resolvidos no fim, do mais recente.
const ordenar = (lista) => [...lista].sort((a, b) => (a.status === 'resolvido') - (b.status === 'resolvido')
  || (a.status === 'resolvido' ? b.id - a.id : (b.atrasado - a.atrasado) || (a.restante - b.restante)));

const linhaChamado = (c, atende) => `<li><a class="chamado-linha" href="#/chamado/${c.id}">
  <span class="num">${esc(c.numero_txt)}</span>
  <span class="texto"><b>${esc(c.titulo)}</b><small>${atende ? `${esc(c.aberto_por_nome)} · ` : ''}${esc(TIPOS[c.tipo] || c.tipo)} · ${esc(quando(c.aberto_em))}${c.mensagens ? ` · ${c.mensagens} ${c.mensagens === 1 ? 'mensagem' : 'mensagens'}` : ''}</small></span>
  <span class="selos">${seloPrioridade(c.prioridade)}${seloStatus(c.status)}${seloSla(c)}</span></a></li>`;

export async function telaSuporte(tela, filtro) {
  const r = await api('/api/suporte/chamados');
  const lista = r.chamados;
  const f = r.atende ? (FILTROS.some(([k]) => k === filtro) ? filtro : 'abertos') : 'todos';
  const vendo = ordenar(filtrar(lista, f));
  const abertos = lista.filter((c) => c.status !== 'resolvido');
  tela.innerHTML = `<div class="linha entre"><h1>${r.atende ? 'Suporte' : 'Meus chamados'}</h1>
      <button class="botao" id="sup-novo">${GLIFO_SUPORTE}Abrir chamado</button></div>
    ${r.atende ? `<div class="sup-numeros">
        <div class="cartao"><b>${abertos.length}</b><span>em aberto</span></div>
        <div class="cartao ${abertos.some((c) => c.atrasado) ? 'alerta' : ''}"><b>${abertos.filter((c) => c.atrasado).length}</b><span>atrasados</span></div>
        <div class="cartao"><b>${abertos.filter((c) => !c.primeira_resposta_em).length}</b><span>sem resposta</span></div>
        <div class="cartao"><b>${lista.filter((c) => c.status === 'resolvido').length}</b><span>resolvidos</span></div>
      </div>
      <nav class="abas-links sup-filtros">${FILTROS.map(([k, nome]) => `<a href="#/suporte/${k}" class="${k === f ? 'ativo' : ''}">${nome}</a>`).join('')}</nav>` : ''}
    ${vendo.length ? `<ul class="cartao lista-chamados">${vendo.map((c) => linhaChamado(c, r.atende)).join('')}</ul>`
      : `<div class="cartao vazio-suporte">${GLIFO_SUPORTE}<p>${r.atende ? 'Nenhum chamado aqui.' : 'Você ainda não abriu chamados.'}</p></div>`}`;
  $('#sup-novo').onclick = () => abrirSuporte();
}

const textoEvento = (e, nomes) => {
  const nome = esc(String(e.autor_nome || 'Sistema').split(' ')[0]);
  if (e.tipo === 'abertura') return `${nome} abriu o chamado`;
  if (e.tipo === 'comentario') return `${nome} escreveu`;
  if (e.tipo === 'status') return `${nome} mudou de ${esc(nomes.status[e.de] || e.de)} para ${esc(nomes.status[e.para] || e.para)}`;
  if (e.tipo === 'prioridade') return `${nome} mudou a prioridade de ${esc(NOME_PRIORIDADE[e.de] || e.de)} para ${esc(NOME_PRIORIDADE[e.para] || e.para)}`;
  return e.para ? `${nome} passou o chamado para ${esc(e.para)}` : `${nome} tirou o responsável`;
};

export async function telaChamado(tela, id) {
  const d = await api(`/api/suporte/chamados/${Number(id) || 0}`);
  const c = d.chamado;
  const ctx = c.contexto || {};
  const foto = d.anexos.find((a) => a.origem === 'captura');
  const soltos = d.anexos.filter((a) => a.origem === 'anexo' && !a.evento_id);
  const linkAnexo = (a) => `<a class="anexo-chip" href="/api/suporte/anexos/${a.id}${a.tipo === 'application/pdf' ? '?ver=1' : ''}" target="_blank" rel="noopener">${G.clipe}${esc(a.nome)} <small>${kb(a.tamanho)}</small></a>`;
  const lista = (v, campo = 'texto') => (Array.isArray(v) && v.length ? `<ul class="sup-log">${v.map((e) => `<li><span class="suave">${esc(e.quando)} ${esc(e.tipo || '')}</span> ${esc(e[campo] ?? '')}</li>`).join('')}</ul>` : '');
  tela.innerHTML = `<a class="voltar" href="#/suporte">‹ ${d.atende ? 'Suporte' : 'Meus chamados'}</a>
    <div class="cabeca-chamado"><small>${esc(c.numero_txt)}</small><h1>${esc(c.titulo)}</h1>
      <div class="selos">${seloStatus(c.status)}${seloPrioridade(c.prioridade)}${seloSla(c)}</div></div>
    <div class="duas-colunas">
      <div>
        <div class="cartao">
          <dl class="ficha-chamado">
            <dt>Aberto por</dt><dd><b>${esc(c.aberto_por_nome)}</b></dd>
            <dt>Aberto em</dt><dd>${esc(quando(c.aberto_em))}</dd>
            <dt>Tipo</dt><dd>${esc(TIPOS[c.tipo] || c.tipo)}</dd>
            <dt>Prazo</dt><dd>${c.sla_horas} h úteis${c.prazo_em && !c.resolvido_em ? ` · ${c.atrasado ? 'venceu' : 'vence'} ${esc(quando(c.prazo_em))}` : ''}</dd>
            <dt>Responsável</dt><dd>${c.responsavel_nome ? esc(c.responsavel_nome) : '<span class="suave">ninguém ainda</span>'}</dd>
            ${c.primeira_resposta_em ? `<dt>1ª resposta</dt><dd>${esc(quando(c.primeira_resposta_em))}</dd>` : ''}
            ${c.resolvido_em ? `<dt>Resolvido</dt><dd>${esc(quando(c.resolvido_em))}</dd>` : ''}
          </dl>
          ${c.descricao ? `<h3>O que aconteceu</h3><p class="texto-chamado">${esc(c.descricao)}</p>` : ''}
          ${foto ? `<h3>Foto da tela</h3><a href="/api/suporte/anexos/${foto.id}" target="_blank" rel="noopener" class="foto-chamado"><img src="/api/suporte/anexos/${foto.id}" alt="Foto da tela no momento do chamado" loading="lazy"></a>` : ''}
          ${soltos.length ? `<h3>Arquivos</h3><div class="chips">${soltos.map(linkAnexo).join('')}</div>` : ''}
        </div>
        <details class="cartao sup-junto" ${d.atende ? 'open' : ''}><summary>Informações do sistema</summary>
          <dl class="ficha-chamado">
            <dt>Tela</dt><dd>${esc(ctx.rota || '—')}${ctx.titulo ? ` · ${esc(ctx.titulo)}` : ''}</dd>
            <dt>Versão</dt><dd>${esc(ctx.portal?.versao || '?')}</dd>
            <dt>Acessos</dt><dd>${esc(Object.entries(ctx.pessoa?.acessos || {}).map(([m, p]) => `${m}: ${p}`).join(' · ') || '—')}${ctx.pessoa?.comite ? ` · Comitê: ${esc(ctx.pessoa.comite)}` : ''}</dd>
            <dt>Navegador</dt><dd class="quebra">${esc(ctx.navegador || '?')}</dd>
            <dt>Janela</dt><dd>${esc(ctx.tela?.janela || '?')}${ctx.tela?.toque ? ' · toque' : ''}${ctx.tela?.app ? ' · app instalado' : ''}</dd>
            <dt>Horário</dt><dd>${esc(ctx.horario || '?')}</dd>
            ${ctx.erro_na_tela ? `<dt>Erro na tela</dt><dd class="vermelho">${esc(ctx.erro_na_tela)}</dd>` : ''}
          </dl>
          ${ctx.erros_recentes?.length ? `<h3>Erros recentes</h3>${lista(ctx.erros_recentes)}` : ''}
          ${ctx.falhas_de_rede?.length ? `<h3>Falhas de rede</h3>${lista(ctx.falhas_de_rede)}` : ''}
          ${ctx.trilha_de_telas?.length ? `<h3>Telas visitadas</h3>${lista(ctx.trilha_de_telas, 'rota')}` : ''}
        </details>
      </div>
      <div>
        ${d.atende ? `<div class="cartao atendimento">
          <h3>Atendimento</h3>
          <div class="campos-atendimento">
            <label>Status<select id="at-status">${Object.entries(d.status).map(([k, v]) => `<option value="${k}" ${k === c.status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
            <label>Prioridade<select id="at-prioridade">${Object.keys(d.prioridades).map((k) => `<option value="${k}" ${k === c.prioridade ? 'selected' : ''}>${NOME_PRIORIDADE[k]}</option>`).join('')}</select></label>
            <label>Responsável<select id="at-resp"><option value="">Ninguém</option>${d.pessoas.map((p) => `<option value="${p.id}" ${p.id === c.responsavel_id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
          </div>
          <form id="at-resolver" ${c.status === 'resolvido' ? 'hidden' : ''}>
            <label>Resposta para quem abriu<textarea name="texto" rows="2" placeholder="Ex.: Corrigido na versão nova. Pode atualizar e testar."></textarea></label>
            <button class="botao verde mini" type="submit">${G.ok}Marcar como resolvido</button>
          </form>
          <div class="aviso erro" id="at-aviso" hidden></div>
        </div>` : ''}
        <div class="cartao">
          <h3>Histórico</h3>
          <ol class="historico-chamado">${d.eventos.map((e) => {
            const anexos = d.anexos.filter((a) => a.evento_id === e.id);
            const fala = e.tipo === 'comentario' || (e.tipo === 'status' && e.texto);
            return `<li class="${fala ? 'fala' : ''} ${e.autor_id === c.usuario_id ? 'de-quem-abriu' : ''}">
              <p><b>${textoEvento(e, d)}</b> <small>${esc(quando(e.criado_em))}</small></p>
              ${e.texto ? `<p class="texto-chamado">${esc(e.texto)}</p>` : ''}
              ${anexos.length ? `<div class="chips">${anexos.map(linkAnexo).join('')}</div>` : ''}</li>`;
          }).join('')}</ol>
          <form id="sup-mensagem" class="nova-mensagem">
            <textarea name="texto" rows="3" maxlength="4000" placeholder="${c.status === 'resolvido' && !d.atende ? 'Escrever de novo reabre o chamado' : 'Escreva uma mensagem'}"></textarea>
            <ul class="sup-arquivos" id="msg-lista"></ul>
            <div class="linha entre">
              <label class="botao claro mini">${G.clipe}Anexar<input type="file" id="msg-arquivo" multiple hidden accept="image/*,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.mp4,.mov"></label>
              <button class="botao mini" type="submit">${G.enviar}Enviar</button>
            </div>
            <div class="aviso erro" id="msg-aviso" hidden></div>
          </form>
        </div>
      </div>
    </div>`;

  const recarregar = () => telaChamado(tela, id);
  if (d.atende) {
    const avisoAt = $('#at-aviso');
    const mudar = async (corpo) => {
      avisoAt.hidden = true;
      try { await api(`/api/suporte/chamados/${c.id}`, { method: 'PATCH', body: corpo }); await recarregar(); } catch (e) { avisoAt.textContent = e.message; avisoAt.hidden = false; }
    };
    $('#at-status').onchange = (e) => {
      if (e.target.value === 'resolvido') { $('#at-resolver').hidden = false; $('#at-resolver').texto.focus(); e.target.value = c.status; return; }
      mudar({ status: e.target.value });
    };
    $('#at-prioridade').onchange = (e) => mudar({ prioridade: e.target.value });
    $('#at-resp').onchange = (e) => mudar({ responsavel_id: e.target.value || null });
    $('#at-resolver').onsubmit = (e) => { e.preventDefault(); mudar({ status: 'resolvido', texto: e.currentTarget.texto.value }); };
  }
  let anexos = [];
  const desenhar = () => { $('#msg-lista').innerHTML = anexos.map((f, i) => `<li><span>${G.clipe}${esc(f.name)} <small>${kb(f.size)}</small></span><button type="button" class="link-apagar" data-tirar="${i}">Tirar</button></li>`).join(''); };
  $('#msg-arquivo').onchange = (e) => { anexos = [...anexos, ...[...e.target.files].filter((f) => f.size <= MAX_ARQUIVO)].slice(0, MAX_ARQUIVOS); e.target.value = ''; desenhar(); };
  $('#msg-lista').onclick = (e) => { const b = e.target.closest('[data-tirar]'); if (b) { anexos.splice(Number(b.dataset.tirar), 1); desenhar(); } };
  $('#sup-mensagem').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const aviso = $('#msg-aviso');
    aviso.hidden = true;
    const texto = f.texto.value.trim();
    if (!texto && !anexos.length) return;
    f.querySelector('button[type=submit]').disabled = true;
    try {
      const r = await api(`/api/suporte/chamados/${c.id}/mensagens`, { body: { texto, com_arquivo: anexos.length > 0 } });
      for (const arq of anexos) await api(`/api/suporte/chamados/${c.id}/anexos?origem=anexo&evento=${r.evento_id}&nome=${encodeURIComponent(arq.name)}`, { raw: arq });
      await recarregar();
      atualizarSelo();
    } catch (erro) {
      aviso.textContent = erro.message;
      aviso.hidden = false;
      f.querySelector('button[type=submit]').disabled = false;
    }
  };
}
