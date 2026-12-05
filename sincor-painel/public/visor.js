// Leitor de documentos dentro do portal: PDF, Word, Excel, imagem (com zoom) e áudio (com player).
// Tudo é desenhado no próprio aparelho, com bibliotecas servidas por este servidor: o arquivo não vai a nenhum serviço de fora.
// Uso: abrirVisor([{ nome, ver, baixar }], indice) — "ver" entrega o arquivo para leitura e "baixar" grava no aparelho.
import { esc, $ } from '/comum.js';

const BIB = '/vendor/leitor';
const TIPOS = {
  pdf: 'pdf', jpg: 'imagem', jpeg: 'imagem', png: 'imagem', docx: 'word', xls: 'planilha', xlsx: 'planilha',
  mp3: 'audio', m4a: 'audio', aac: 'audio', wav: 'audio', ogg: 'audio', opus: 'audio',
};
const MIME_AUDIO = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg' };
const PASSOS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]; // 1 = página ajustada à largura da janela
const COM_ZOOM = new Set(['pdf', 'imagem', 'word', 'planilha']);

const extensao = (nome) => String(nome).toLowerCase().split('.').pop();
export const podeAbrir = (nome) => Boolean(TIPOS[extensao(nome)]);

let janela;
let itens = [];
let atual = 0;
let zoom = 1;
let vez = 0; // muda a cada arquivo aberto: o que chegar atrasado é descartado
let leitor = null; // { zoom(z), fechar() } do arquivo na tela
let protegido = null; // { marca } quando os documentos só abrem na sede: sem baixar, sem imprimir, com marca d'água

// Marca d'água repetida por cima de tudo: quem fotografar a tela leva junto o nome e a hora.
function marcaDagua(texto) {
  const xml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="220"><g transform="rotate(-24 210 110)" fill="rgba(11,45,91,.16)" font-family="Arial,sans-serif" font-size="15" text-anchor="middle"><text x="210" y="104">${xml(texto)}</text><text x="210" y="126" font-size="12">Comitê de Ética · Sincor-GO · uso restrito</text></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
function protecao() {
  document.documentElement.classList.toggle('visor-protegido', Boolean(protegido));
  let capa = $('#visor-marca', janela);
  if (!protegido) { capa?.remove(); return; }
  if (!capa) {
    capa = document.createElement('div');
    capa.id = 'visor-marca';
    capa.setAttribute('aria-hidden', 'true');
    janela.append(capa);
  }
  capa.style.backgroundImage = marcaDagua(protegido.marca);
}

const proximo = (d) => (d > 0 ? PASSOS.find((p) => p > zoom + 0.01) : [...PASSOS].reverse().find((p) => p < zoom - 0.01)) ?? zoom;

function mudarZoom(z) {
  if (!leitor?.zoom) return;
  zoom = z;
  leitor.zoom(z);
  desenharZoom();
}
function desenharZoom() {
  $('#visor-zoom-valor', janela).textContent = `${Math.round(zoom * 100)}%`;
  $('#visor-menos', janela).disabled = zoom <= PASSOS[0];
  $('#visor-mais', janela).disabled = zoom >= PASSOS[PASSOS.length - 1];
}

function montar() {
  if (janela) return;
  janela = document.createElement('dialog');
  janela.id = 'visor';
  janela.setAttribute('aria-labelledby', 'visor-nome');
  janela.innerHTML = `
    <div class="visor-topo"><b id="visor-nome"></b>
      <a class="botao claro mini" id="visor-imprimir" target="_blank" rel="noopener" title="Abre em outra aba para imprimir">Imprimir</a>
      <a class="botao claro mini" id="visor-baixar" download>Baixar</a>
      <button type="button" class="botao mini" id="visor-fechar">Fechar</button></div>
    <div class="visor-corpo" id="visor-corpo" tabindex="-1"></div>
    <div class="visor-pe" id="visor-pe">
      <span class="visor-grupo" id="visor-nav"><button type="button" class="botao claro mini" id="visor-antes" aria-label="Arquivo anterior">‹</button>
        <span id="visor-posicao"></span><button type="button" class="botao claro mini" id="visor-depois" aria-label="Próximo arquivo">›</button></span>
      <span id="visor-pagina"></span>
      <span class="visor-grupo" id="visor-zoom"><button type="button" class="botao claro mini" id="visor-menos" aria-label="Diminuir o zoom">−</button>
        <button type="button" class="botao claro mini" id="visor-zoom-valor" title="Ajustar à largura">100%</button>
        <button type="button" class="botao claro mini" id="visor-mais" aria-label="Aumentar o zoom">+</button></span>
    </div>`;
  document.body.append(janela);
  $('#visor-fechar', janela).addEventListener('click', () => janela.close());
  $('#visor-antes', janela).addEventListener('click', () => mostrar(atual - 1));
  $('#visor-depois', janela).addEventListener('click', () => mostrar(atual + 1));
  $('#visor-menos', janela).addEventListener('click', () => mudarZoom(proximo(-1)));
  $('#visor-mais', janela).addEventListener('click', () => mudarZoom(proximo(1)));
  $('#visor-zoom-valor', janela).addEventListener('click', () => mudarZoom(1));
  // O aviso de fechamento chega um instante depois: se outro arquivo já foi aberto, ele fica na tela.
  janela.addEventListener('close', () => { if (!janela.open) { limpar(); document.documentElement.classList.remove('visor-protegido'); } });
  janela.addEventListener('contextmenu', (ev) => { if (protegido) ev.preventDefault(); });
  janela.addEventListener('keydown', (ev) => {
    // Protegido: sem imprimir e sem salvar pelo teclado.
    if (protegido && (ev.metaKey || ev.ctrlKey) && ['p', 's'].includes(ev.key.toLowerCase())) { ev.preventDefault(); return; }
    if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.target.closest('audio')) return;
    const acoes = {
      ArrowLeft: () => mostrar(atual - 1), ArrowRight: () => mostrar(atual + 1),
      '+': () => mudarZoom(proximo(1)), '=': () => mudarZoom(proximo(1)), '-': () => mudarZoom(proximo(-1)), 0: () => mudarZoom(1),
    };
    if (acoes[ev.key]) { ev.preventDefault(); acoes[ev.key](); }
  });
  // Ctrl/⌘ + rolagem (no Mac, a pinça do trackpad chega assim): um passo de cada vez.
  let ultimo = 0;
  $('#visor-corpo', janela).addEventListener('wheel', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || !leitor?.zoom) return;
    ev.preventDefault();
    if (Date.now() - ultimo < 160) return;
    ultimo = Date.now();
    mudarZoom(proximo(ev.deltaY < 0 ? 1 : -1));
  }, { passive: false });
  window.addEventListener('hashchange', () => { if (janela.open) janela.close(); });
}

function limpar() {
  vez += 1;
  leitor?.fechar?.();
  leitor = null;
  $('#visor-corpo', janela).replaceChildren();
  $('#visor-pagina', janela).textContent = '';
}

// opcoes.protegido = { marca: 'Nome · data e hora' }: documentos que só se leem, sem baixar nem imprimir.
export function abrirVisor(lista, indice = 0, opcoes = {}) {
  montar();
  itens = lista;
  protegido = opcoes.protegido || null;
  protecao();
  if (!janela.open) janela.showModal();
  mostrar(indice);
}

function falha(corpo, item, mensagem) {
  corpo.innerHTML = `<div class="visor-recado"><p><b>Não consegui abrir este arquivo aqui.</b></p>
    ${mensagem ? `<p class="pequeno suave">${esc(mensagem)}</p>` : ''}${protegido ? '' : `<a class="botao" href="${esc(item.baixar)}" download>Baixar o arquivo</a>`}</div>`;
  $('#visor-zoom', janela).hidden = true;
}

async function mostrar(indice) {
  if (indice < 0 || indice >= itens.length) return;
  limpar();
  atual = indice;
  zoom = 1;
  const minha = vez;
  const item = itens[indice];
  const tipo = TIPOS[extensao(item.nome)];
  const corpo = document.createElement('div');
  corpo.className = `visor-area visor-${tipo}`;
  $('#visor-corpo', janela).append(corpo);
  $('#visor-nome', janela).textContent = item.nome;
  $('#visor-nome', janela).title = item.nome;
  $('#visor-baixar', janela).href = item.baixar;
  $('#visor-baixar', janela).hidden = Boolean(protegido);
  // Imprimir: o PDF ou a imagem abre no leitor do próprio navegador, de onde sai para a impressora.
  $('#visor-imprimir', janela).hidden = Boolean(protegido) || !['pdf', 'imagem'].includes(tipo);
  $('#visor-imprimir', janela).href = item.ver;
  $('#visor-nav', janela).hidden = itens.length < 2;
  $('#visor-posicao', janela).textContent = `${indice + 1} de ${itens.length}`;
  $('#visor-antes', janela).disabled = indice === 0;
  $('#visor-depois', janela).disabled = indice === itens.length - 1;
  $('#visor-zoom', janela).hidden = !COM_ZOOM.has(tipo);
  $('#visor-pe', janela).hidden = itens.length < 2 && !COM_ZOOM.has(tipo);
  desenharZoom();
  corpo.innerHTML = '<div class="visor-recado suave">Abrindo o arquivo…</div>';
  const contexto = { vivo: () => minha === vez, pagina: (t) => { if (minha === vez) $('#visor-pagina', janela).textContent = t; } };
  try {
    const aberto = await LEITORES[tipo](corpo, item, contexto);
    if (minha !== vez) { aberto?.fechar?.(); return; }
    leitor = aberto;
  } catch (e) {
    if (minha === vez) falha(corpo, item, e.message);
  }
}

async function buscar(url) {
  const r = await fetch(url);
  if (r.ok) return r;
  const j = await r.json().catch(() => ({}));
  throw new Error(j.erro || `O servidor respondeu ${r.status}.`);
}

// ---------- PDF ----------
let pdfPronto;
const pdfjs = () => {
  pdfPronto ??= import(`${BIB}/pdfjs/pdf.min.mjs`).then((m) => {
    m.GlobalWorkerOptions.workerSrc = `${BIB}/pdfjs/pdf.worker.min.mjs`;
    return m;
  }).catch((e) => { pdfPronto = null; throw e; });
  return pdfPronto;
};

// Cada página vira um desenho (canvas). Só as que estão perto da tela são desenhadas, na nitidez do zoom:
// um documento digitalizado grande não cabe inteiro na memória do celular.
async function mostrarPdf(corpo, item, contexto) {
  const [lib, dados] = await Promise.all([pdfjs(), buscar(item.ver).then((r) => r.arrayBuffer())]);
  const tarefa = lib.getDocument({
    data: new Uint8Array(dados), cMapUrl: `${BIB}/pdfjs/cmaps/`, cMapPacked: true,
    standardFontDataUrl: `${BIB}/pdfjs/standard_fonts/`, wasmUrl: `${BIB}/pdfjs/wasm/`, iccUrl: `${BIB}/pdfjs/iccs/`,
  });
  let observador;
  let medidor;
  let folhas = [];
  const fechar = () => {
    observador?.disconnect();
    medidor?.disconnect();
    folhas.forEach((f) => f.desenho?.cancel());
    folhas = [];
    tarefa.destroy();
  };
  try {
    const doc = await tarefa.promise;
    const lista = document.createElement('div');
    lista.className = 'visor-folhas';
    for (let n = 1; n <= doc.numPages; n++) {
      const base = (await doc.getPage(n)).getViewport({ scale: 1 });
      if (!contexto.vivo()) return { fechar };
      const el = document.createElement('div');
      el.className = 'visor-folha';
      lista.append(el);
      folhas.push({ n, el, largura: base.width, altura: base.height, desenhada: false });
    }
    corpo.replaceChildren(lista);
    let escala = 1;
    let largura = 0;
    let medida = 0;

    const apagar = (f) => { f.desenho?.cancel(); f.desenho = null; f.el.replaceChildren(); f.desenhada = false; };
    async function desenhar(f) {
      if (f.desenhada) return;
      f.desenhada = true;
      const rodada = medida;
      try {
        const pagina = await doc.getPage(f.n);
        if (rodada !== medida || !f.desenhada) return;
        const nitidez = Math.min(window.devicePixelRatio || 1, 2);
        const vista = pagina.getViewport({ scale: Math.max(0.5, Math.min((largura * nitidez) / f.largura, 3200 / f.largura)) });
        const tela = document.createElement('canvas');
        tela.width = Math.floor(vista.width);
        tela.height = Math.floor(vista.height);
        f.desenho = pagina.render({ canvas: tela, viewport: vista });
        await f.desenho.promise;
        if (rodada !== medida || !f.desenhada) return;
        const texto = document.createElement('div'); // camada invisível por cima: permite selecionar e copiar
        texto.className = 'visor-texto';
        texto.style.setProperty('--total-scale-factor', String(vista.scale));
        const medidas = () => Object.assign(texto.style, { width: `${vista.width}px`, height: `${vista.height}px`, transform: `scale(${largura / vista.width})` });
        medidas();
        f.el.replaceChildren(tela, texto);
        try {
          await new lib.TextLayer({ textContentSource: pagina.streamTextContent(), container: texto, viewport: vista }).render();
          medidas();
        } catch { /* sem texto selecionável: o desenho continua */ }
      } catch { if (rodada === medida) f.desenhada = false; }
    }
    function pagina() {
      const meio = corpo.scrollTop + corpo.clientHeight / 2;
      let n = 1;
      for (const f of folhas) { if (f.el.offsetTop <= meio) n = f.n; else break; }
      contexto.pagina(`Página ${n} de ${doc.numPages}`);
    }
    function arrumar() {
      // Guarda o ponto do meio da tela para o zoom não pular de lugar.
      const y = corpo.scrollHeight ? (corpo.scrollTop + corpo.clientHeight / 2) / corpo.scrollHeight : 0;
      const x = corpo.scrollWidth ? (corpo.scrollLeft + corpo.clientWidth / 2) / corpo.scrollWidth : 0.5;
      const eraNoTopo = corpo.scrollTop === 0;
      medida += 1;
      largura = Math.min(Math.max(200, corpo.clientWidth - 24), 1000) * escala;
      for (const f of folhas) {
        apagar(f);
        f.el.style.width = `${largura}px`;
        f.el.style.height = `${(largura * f.altura) / f.largura}px`;
      }
      corpo.scrollTop = eraNoTopo ? 0 : y * corpo.scrollHeight - corpo.clientHeight / 2;
      corpo.scrollLeft = x * corpo.scrollWidth - corpo.clientWidth / 2;
      observador?.disconnect();
      observador = new IntersectionObserver((vistas) => {
        for (const v of vistas) {
          const f = folhas.find((i) => i.el === v.target);
          if (!f) continue;
          if (v.isIntersecting) desenhar(f); else apagar(f);
        }
      }, { root: corpo, rootMargin: '900px 0px' });
      folhas.forEach((f) => observador.observe(f.el));
      pagina();
    }
    arrumar();
    corpo.addEventListener('scroll', pagina, { passive: true });
    let antes = corpo.clientWidth;
    medidor = new ResizeObserver(() => {
      if (Math.abs(corpo.clientWidth - antes) > 20) { antes = corpo.clientWidth; arrumar(); } // celular virado
    });
    medidor.observe(corpo);
    return { zoom: (z) => { escala = z; arrumar(); }, fechar };
  } catch (e) {
    fechar();
    throw new Error(e?.name === 'PasswordException' ? 'O PDF tem senha. Baixe o arquivo para abrir.' : 'O PDF parece estar com defeito.');
  }
}

// ---------- Imagem ----------
function mostrarImagem(corpo, item) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.alt = item.nome;
    img.onload = () => {
      corpo.replaceChildren(img);
      resolve({ zoom: (z) => { img.classList.toggle('ampliada', z !== 1); img.style.width = z === 1 ? '' : `${z * 100}%`; } });
    };
    img.onerror = () => reject(new Error('A imagem não carregou.'));
    img.src = item.ver;
  });
}

// ---------- Word (.docx) ----------
const roteiros = new Map();
function roteiro(src) {
  if (!roteiros.has(src)) {
    roteiros.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { roteiros.delete(src); s.remove(); reject(new Error('Não carreguei o leitor. Confira a internet.')); };
      document.head.append(s);
    }));
  }
  return roteiros.get(src);
}

// O Word é montado dentro de uma moldura fechada: sem rodar código, sem links ativos e sem buscar nada fora.
const MOLDURA = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">
<style>html,body{margin:0;overflow:hidden;background:transparent}#conteudo{transform-origin:0 0}
.docx-wrapper{background:transparent!important;padding:0!important}
.docx-wrapper>section.docx{margin:0 auto 12px!important;box-shadow:0 1px 8px rgba(0,0,0,.2)!important;min-width:794px;box-sizing:border-box}
.docx-wrapper>section.docx:not([style*="padding"]){padding:72px}</style>
</head><body><div id="estilos"></div><div id="conteudo"></div></body></html>`;

async function mostrarWord(corpo, item, contexto) {
  await roteiro(`${BIB}/jszip/jszip.min.js`);
  await roteiro(`${BIB}/docx/docx-preview.min.js`);
  const blob = await (await buscar(item.ver)).blob();
  if (!contexto.vivo()) return null;
  const quadro = document.createElement('iframe');
  quadro.title = item.nome;
  quadro.setAttribute('sandbox', 'allow-same-origin');
  quadro.style.width = '1200px';
  const carregada = new Promise((r) => quadro.addEventListener('load', r, { once: true }));
  quadro.srcdoc = MOLDURA;
  const recado = corpo.firstElementChild;
  quadro.style.visibility = 'hidden';
  corpo.append(quadro);
  await carregada;
  const doc = quadro.contentDocument;
  const alvo = doc.getElementById('conteudo');
  try {
    await window.docx.renderAsync(blob, alvo, doc.getElementById('estilos'),
      { inWrapper: true, ignoreLastRenderedPageBreak: false, renderAltChunks: false, useBase64URL: true });
  } catch { throw new Error('O arquivo do Word parece estar com defeito.'); }
  for (const a of alvo.querySelectorAll('a[href]')) {
    if (a.getAttribute('href').startsWith('#')) continue;
    a.title = a.getAttribute('href');
    a.removeAttribute('href');
  }
  await Promise.all([...alvo.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  const paginas = [...alvo.querySelectorAll('section.docx')];
  const natural = Math.max(200, ...paginas.map((p) => Math.max(p.offsetWidth, p.scrollWidth))) + 4;
  alvo.style.width = `${natural}px`;
  recado?.remove();
  quadro.style.visibility = '';
  let escala = 1;
  const arrumar = () => {
    if (!contexto.vivo()) return;
    const fator = Math.min(1, Math.max(200, corpo.clientWidth - 24) / natural) * escala;
    alvo.style.transform = `scale(${fator})`;
    quadro.style.width = `${Math.ceil(natural * fator)}px`;
    quadro.style.height = `${Math.ceil(alvo.offsetHeight * fator) + 4}px`;
  };
  arrumar();
  const depois = setTimeout(arrumar, 800); // fontes embutidas podem mudar a altura
  window.addEventListener('resize', arrumar);
  return { zoom: (z) => { escala = z; arrumar(); }, fechar: () => { clearTimeout(depois); window.removeEventListener('resize', arrumar); } };
}

// ---------- Excel ----------
const coluna = (n) => { let s = ''; for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

// A planilha é lida em um processo separado (worker): um arquivo malfeito não trava nem altera a tela do portal.
function lerPlanilha(dados) {
  const worker = new Worker('/visor-planilha.js');
  let prazo;
  const resposta = new Promise((resolve, reject) => {
    prazo = setTimeout(() => reject(new Error('A planilha demorou demais para abrir.')), 25000);
    worker.onmessage = ({ data }) => (data.erro ? reject(new Error(data.erro)) : resolve(data.abas));
    worker.onerror = () => reject(new Error('Não carreguei o leitor de planilhas.'));
    worker.postMessage(dados, [dados]);
  });
  return resposta.finally(() => { clearTimeout(prazo); worker.terminate(); });
}

function tabelaDe(aba) {
  const tabela = document.createElement('table');
  const total = aba.larguras.length;
  const grupo = tabela.appendChild(document.createElement('colgroup'));
  grupo.appendChild(document.createElement('col')).style.width = '46px';
  for (const l of aba.larguras) grupo.appendChild(document.createElement('col')).style.width = `${l}px`;
  tabela.style.width = `${46 + aba.larguras.reduce((s, l) => s + l, 0)}px`;
  const topo = tabela.createTHead().insertRow();
  for (let c = -1; c < total; c++) topo.appendChild(document.createElement('th')).textContent = c < 0 ? '' : coluna(aba.primeiraColuna + c);
  const cobertas = new Set();
  const uniao = new Map();
  for (const m of aba.unioes) {
    uniao.set(`${m.l}:${m.c}`, m);
    for (let l = m.l; l < m.l + m.altura; l++) for (let c = m.c; c < m.c + m.largura; c++) if (l !== m.l || c !== m.c) cobertas.add(`${l}:${c}`);
  }
  const corpo = tabela.createTBody();
  aba.linhas.forEach((linha, l) => {
    const tr = corpo.insertRow();
    tr.appendChild(document.createElement('th')).textContent = aba.primeiraLinha + l + 1;
    for (let c = 0; c < total; c++) {
      if (cobertas.has(`${l}:${c}`)) continue;
      const td = tr.insertCell();
      const valor = linha[c];
      if (valor) { td.textContent = valor[0]; if (valor[1]) td.className = 'numero-celula'; }
      const m = uniao.get(`${l}:${c}`);
      if (m) { td.rowSpan = m.altura; td.colSpan = m.largura; }
    }
  });
  return tabela;
}

async function mostrarPlanilha(corpo, item, contexto) {
  const abas = await lerPlanilha(await (await buscar(item.ver)).arrayBuffer());
  if (!contexto.vivo()) return null;
  const barra = document.createElement('div');
  barra.className = 'visor-abas';
  barra.hidden = abas.length < 2;
  const folha = document.createElement('div');
  folha.className = 'visor-planilha-folha';
  let escala = 1;
  const abrirAba = (i) => {
    [...barra.children].forEach((b, n) => { b.className = `botao mini ${n === i ? '' : 'claro'}`; b.setAttribute('aria-pressed', n === i); });
    const aba = abas[i];
    const partes = [];
    if (aba.cortada) {
      const aviso = document.createElement('p');
      aviso.className = 'aviso atencao';
      aviso.textContent = 'A planilha é grande: aqui aparece só o começo. Baixe o arquivo para ver tudo.';
      partes.push(aviso);
    }
    if (aba.linhas.length) { const t = tabelaDe(aba); t.style.zoom = escala; partes.push(t); } else {
      const nada = document.createElement('p');
      nada.className = 'visor-recado suave';
      nada.textContent = 'Esta aba está vazia.';
      partes.push(nada);
    }
    folha.replaceChildren(...partes);
    folha.scrollTo(0, 0);
  };
  abas.forEach((a, i) => {
    const b = barra.appendChild(document.createElement('button'));
    b.type = 'button';
    b.textContent = a.nome;
    b.addEventListener('click', () => abrirAba(i));
  });
  corpo.replaceChildren(barra, folha);
  abrirAba(0);
  return { zoom: (z) => { escala = z; const t = folha.querySelector('table'); if (t) t.style.zoom = z; } };
}

// ---------- Áudio ----------
// Toca direto do endereço (o navegador pede por partes, o que o iPhone aceita melhor). Se falhar, baixa e toca pela memória.
function mostrarAudio(corpo, item) {
  corpo.innerHTML = `<div class="visor-som"><b>${esc(item.nome)}</b><audio controls preload="metadata" playsinline></audio>
    <div class="linha"><button type="button" class="botao claro mini" data-pular="-15">− 15 s</button><button type="button" class="botao claro mini" data-pular="15">+ 15 s</button></div>
    <div class="linha" role="group" aria-label="Velocidade">${[1, 1.25, 1.5, 2].map((v) => `<button type="button" class="botao mini ${v === 1 ? '' : 'claro'}" data-velocidade="${v}" aria-pressed="${v === 1}">${String(v).replace('.', ',')}×</button>`).join('')}</div></div>`;
  const som = corpo.querySelector('audio');
  let velocidade = 1;
  let naMemoria = null;
  let tentou = false;
  let vigia;
  let encerrado = false;
  async function falhou() {
    clearTimeout(vigia);
    if (encerrado) return;
    const codigo = som.error?.code;
    if (!tentou) {
      tentou = true;
      try {
        const bytes = await (await buscar(item.ver)).arrayBuffer();
        if (encerrado) return;
        naMemoria = URL.createObjectURL(new Blob([bytes], { type: MIME_AUDIO[extensao(item.nome)] }));
        som.src = naMemoria;
        return;
      } catch (e) { falha(corpo, item, e.message); return; }
    }
    falha(corpo, item, `Alguns formatos de gravação não tocam neste navegador${codigo ? ` (erro ${codigo})` : ''}.`);
  }
  som.addEventListener('error', falhou);
  som.addEventListener('loadedmetadata', () => { clearTimeout(vigia); som.playbackRate = velocidade; });
  som.src = item.ver;
  // O Safari do iPhone às vezes mostra "Erro" sem avisar: se em 6 s nada carregou, tenta pela memória.
  vigia = setTimeout(() => { if (!tentou && som.readyState === 0) falhou(); }, 6000);
  corpo.querySelectorAll('[data-pular]').forEach((b) => b.addEventListener('click', () => {
    const fim = Number.isFinite(som.duration) ? som.duration : Infinity;
    som.currentTime = Math.min(Math.max(0, som.currentTime + Number(b.dataset.pular)), fim);
  }));
  corpo.querySelectorAll('[data-velocidade]').forEach((b) => b.addEventListener('click', () => {
    velocidade = Number(b.dataset.velocidade);
    som.playbackRate = velocidade;
    corpo.querySelectorAll('[data-velocidade]').forEach((o) => { o.classList.toggle('claro', o !== b); o.setAttribute('aria-pressed', o === b); });
  }));
  return { fechar: () => { encerrado = true; clearTimeout(vigia); som.pause(); som.removeAttribute('src'); som.load(); if (naMemoria) URL.revokeObjectURL(naMemoria); } };
}

const LEITORES = { pdf: mostrarPdf, imagem: mostrarImagem, word: mostrarWord, planilha: mostrarPlanilha, audio: mostrarAudio };
