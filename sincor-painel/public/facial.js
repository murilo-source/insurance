// Teste de bancada da leitura facial (fase 0 do piloto). Tudo acontece neste aparelho:
// as fotos e as medidas dos rostos ficam só em variáveis desta página.
import { api, esc, $, registrarApp } from '/comum.js';
import { montarMenu, marcarMenu } from '/menu.js';
import { placar, julgar, limiarSemConfusao, META_ACERTO } from '/facial-calculo.js';
import { medidasDoRosto, avaliarQuadro, luzENitidez, detectorDePiscada, juntarNotas, relevo, LIMITES } from '/facial-captura.js';

registrarApp();
const voluntarios = []; // { id, nome, foto, medidas: [uma por amostra] }
const tentativas = [];
let proximo = 1;
let humano = null;
let fluxo = null;
let lado = 'user';
let ocupado = false;
let cancelado = false;

const video = $('#video');
const mostrarErro = (onde, msg) => { const el = $(onde); el.textContent = msg || ''; el.hidden = !msg; };
const pct = (v) => (v === null ? '–' : `${Math.round(v * 100)}%`);
const virgula = (v, casas = 2) => (v === null || v === undefined ? '–' : Number(v).toFixed(casas).replace('.', ','));
const limiar = () => Number($('#limiar').value);
const nomeDe = (id) => voluntarios.find((v) => String(v.id) === String(id))?.nome ?? 'removido';

// ---------- Leitura facial ----------
async function carregarModelo() {
  try {
    const { Human } = await import('/vendor/human/human.esm.js');
    humano = new Human({
      backend: 'webgl',
      modelBasePath: '/vendor/human/models/',
      cacheSensitivity: 0, // cada captura é analisada de novo
      face: {
        enabled: true,
        detector: { maxDetected: 3, rotation: true, minConfidence: 0.6 },
        mesh: { enabled: true },
        iris: { enabled: false },
        emotion: { enabled: false },
        description: { enabled: true },
        antispoof: { enabled: true },
        liveness: { enabled: true },
      },
      body: { enabled: false }, hand: { enabled: false }, object: { enabled: false },
      gesture: { enabled: false }, segmentation: { enabled: false },
    });
    await humano.load();
    $('#estado-modelo').textContent = 'Leitura facial pronta.';
    atualizarBotoes();
  } catch (e) {
    $('#estado-modelo').textContent = 'Não consegui carregar a leitura facial neste aparelho.';
    mostrarErro('#erro-geral', e.message);
  }
}

// ---------- Quadros ----------
// Reduz a imagem e devolve um quadro pronto para análise.
function quadro(origem, largura, altura) {
  const escala = Math.min(1, 960 / Math.max(largura, altura));
  const tela = document.createElement('canvas');
  tela.width = Math.round(largura * escala);
  tela.height = Math.round(altura * escala);
  tela.getContext('2d').drawImage(origem, 0, 0, tela.width, tela.height);
  return tela;
}
const amostraDeLuz = document.createElement('canvas');
amostraDeLuz.width = 96;
amostraDeLuz.height = 96;
// Analisa um quadro. "completa" calcula também a medida do rosto (mais lenta).
async function analisar(tela, completa = false) {
  const r = await humano.detect(tela, {
    face: { description: { enabled: completa }, antispoof: { enabled: completa }, liveness: { enabled: completa } },
  });
  const rosto = r.face[0];
  const q = { rostos: r.face.length, largura: tela.width, altura: tela.height, rosto, medidas: rosto ? medidasDoRosto(rosto.mesh) : null };
  if (rosto) {
    const [x, y, w, h] = rosto.box;
    const c = amostraDeLuz.getContext('2d', { willReadFrequently: true });
    c.drawImage(tela, x, y, w, h, 0, 0, 96, 96);
    Object.assign(q, luzENitidez(c.getImageData(0, 0, 96, 96).data, 96, 96));
  }
  return q;
}
function retrato(tela, rosto) {
  const [x, y, w] = rosto.box;
  const folga = w * 0.25;
  const recorte = document.createElement('canvas');
  recorte.width = 180;
  recorte.height = 220;
  recorte.getContext('2d').drawImage(tela, x - folga, y - folga, w + folga * 2, (w + folga * 2) * (220 / 180), 0, 0, 180, 220);
  return recorte.toDataURL('image/jpeg', 0.8);
}

// ---------- Captura guiada ----------
class Cancelada extends Error {}
class SemPresenca extends Error {}
const instruir = (texto, passo = '', bom = false) => {
  const i = $('#instrucao');
  i.hidden = !texto;
  i.innerHTML = texto ? `${passo ? `<small>${esc(passo)}</small>` : ''}${esc(texto)}` : '';
  $('#oval').classList.toggle('bom', bom);
};
const proximoQuadro = () => new Promise((r) => setTimeout(r, 30));

// Fica analisando a câmera até o passo ser cumprido: "seguidos" quadros bons em sequência.
async function passo({ rotulo, pedido, opcoes, seguidos = 4, colher = 0, piscar = false, segundos = 15, exigir = null }) {
  const fim = performance.now() + segundos * 1000;
  const piscou = piscar ? detectorDePiscada() : null;
  const amostras = [];
  let bons = 0;
  let anterior = null;
  instruir(pedido, rotulo);
  for (;;) {
    if (cancelado || !fluxo) throw new Cancelada();
    if (performance.now() > fim) throw new Error(`${pedido} Não consegui a tempo: tente de novo.`);
    await proximoQuadro();
    if (!video.videoWidth) continue;
    const tela = quadro(video, video.videoWidth, video.videoHeight);
    const q = await analisar(tela);
    let a = avaliarQuadro(q, opcoes);
    // Exigência a mais do passo (por exemplo, o relevo do rosto ao virar).
    const falta = a.ok && exigir ? exigir(q) : null;
    if (falta) a = { ok: false, mensagem: falta };
    // Para a captura, o rosto precisa estar parado entre um quadro e outro.
    const mexeu = anterior && q.medidas && Math.hypot(q.medidas.centro.x - anterior.x, q.medidas.centro.y - anterior.y) > q.largura * 0.05;
    anterior = q.medidas?.centro ?? null;
    if (piscar) {
      // Só quadros de frente entram na conta: com a cabeça virada a medida dos olhos não vale.
      if (a.ok && piscou(q.medidas.olhos)) return amostras;
      instruir(a.ok ? pedido : a.mensagem, rotulo, a.ok);
      continue;
    }
    bons = a.ok && !(colher && mexeu) ? bons + 1 : 0;
    instruir(a.ok ? (mexeu && colher ? 'Fique parado.' : 'Isso. Fique assim.') : a.mensagem, rotulo, a.ok);
    if (bons < seguidos) continue;
    if (!colher) return Object.assign(amostras, { malha: q.rosto.mesh });
    const completo = await analisar(tela, true);
    if (completo.rostos === 1 && completo.rosto.embedding?.length) {
      amostras.push({ medida: completo.rosto.embedding, foto: retrato(tela, completo.rosto), real: completo.rosto.real ?? null, vivo: completo.rosto.live ?? null });
    }
    if (amostras.length >= colher) return amostras;
  }
}

// Cadastro pela câmera: frente e um pouco para cada lado.
async function capturarCadastro() {
  const frente = await passo({ rotulo: 'Passo 1 de 3', pedido: 'Olhe de frente.', opcoes: { pose: 'frente' }, colher: 2 });
  const direita = await passo({ rotulo: 'Passo 2 de 3', pedido: 'Vire um pouco para a sua direita.', opcoes: { pose: 'virar', lado: 'direita' }, seguidos: 3, colher: 1 });
  const esquerda = await passo({ rotulo: 'Passo 3 de 3', pedido: 'Vire um pouco para a sua esquerda.', opcoes: { pose: 'virar', lado: 'esquerda' }, seguidos: 3, colher: 1 });
  return [...frente, ...direita, ...esquerda];
}
// Comparação: prova de presença (se marcada) e depois cinco quadros de frente.
async function capturarComparacao(exigirPresenca, medidasDaProva) {
  const total = exigirPresenca ? 4 : 2;
  const { malha: deFrente } = await passo({ rotulo: `Passo 1 de ${total}`, pedido: 'Olhe de frente.', opcoes: { pose: 'frente' }, seguidos: 4 });
  if (exigirPresenca) {
    // O lado é sorteado, para um vídeo gravado antes não servir.
    const lado = crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? 'direita' : 'esquerda';
    try {
      await passo({
        rotulo: 'Passo 2 de 4', pedido: `Vire o rosto para a sua ${lado}.`, opcoes: { pose: 'virar', lado, forte: true }, seguidos: 2, segundos: 10,
        // Foto inclinada não tem relevo: o nariz não anda mais que as bochechas.
        exigir: (q) => {
          const r = relevo(deFrente, q.rosto.mesh);
          medidasDaProva.relevo = Math.max(medidasDaProva.relevo ?? 0, r);
          return r >= LIMITES.relevoMin ? null : 'Vire a cabeça, sem mover o aparelho.';
        },
      });
      await passo({ rotulo: 'Passo 3 de 4', pedido: 'Olhe de frente, feche os olhos por um instante e abra.', opcoes: { pose: 'frente' }, piscar: true, segundos: 10 });
    } catch (e) {
      if (e instanceof Cancelada) throw e;
      throw new SemPresenca(e.message);
    }
  }
  return passo({ rotulo: `Passo ${total} de ${total}`, pedido: 'Olhe de frente e fique parado.', opcoes: { pose: 'frente' }, seguidos: 2, colher: 5 });
}

// Foto de arquivo: uma amostra só, de frente.
async function amostraDoArquivo(arquivo) {
  const img = await createImageBitmap(arquivo, { imageOrientation: 'from-image' }).catch(() => null);
  if (!img) throw new Error('Não consegui abrir essa imagem.');
  const tela = quadro(img, img.width, img.height);
  const q = await analisar(tela, true);
  const a = avaliarQuadro(q, { pose: 'frente', arquivo: true });
  if (!a.ok) throw new Error(a.mensagem);
  if (!q.rosto.embedding?.length) throw new Error('Não consegui medir este rosto. Tente de frente.');
  return [{ medida: q.rosto.embedding, foto: retrato(tela, q.rosto) }];
}

// Uma análise por vez.
async function comTrava(ondeErro, fn) {
  if (ocupado || !humano) return;
  ocupado = true;
  cancelado = false;
  mostrarErro(ondeErro, '');
  atualizarBotoes();
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof Cancelada)) mostrarErro(ondeErro, e.message);
  } finally {
    ocupado = false;
    instruir('');
    atualizarBotoes();
  }
}

// ---------- Câmera ----------
async function ligarCamera() {
  mostrarErro('#erro-geral', '');
  try {
    desligarCamera();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem acesso à câmera');
    fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: lado, width: { ideal: 960 } }, audio: false });
    video.srcObject = fluxo;
    video.classList.toggle('espelhado', lado === 'user');
    await video.play();
    ajustarVisor();
    $('#sem-camera').hidden = true;
    $('#oval').hidden = false;
    $('#ligar').textContent = 'Desligar câmera';
    $('#virar').hidden = false;
  } catch {
    desligarCamera();
    mostrarErro('#erro-geral', 'Não consegui abrir a câmera. Libere a permissão no navegador; fora deste computador, o painel precisa estar em endereço com https.');
  }
  atualizarBotoes();
}
function desligarCamera() {
  fluxo?.getTracks().forEach((t) => t.stop());
  fluxo = null;
  video.srcObject = null;
  $('#visor').classList.remove('ligada');
  $('#visor').removeAttribute('style');
  $('#oval').hidden = true;
  instruir('');
  $('#sem-camera').hidden = false;
  $('#ligar').textContent = 'Ligar câmera';
  $('#virar').hidden = true;
}

// O quadro na tela tem o mesmo formato da câmera, para o oval cair no lugar certo.
function ajustarVisor() {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return;
  const visor = $('#visor');
  visor.classList.add('ligada');
  visor.style.aspectRatio = `${w} / ${h}`;
  visor.style.maxWidth = `${Math.round((window.innerHeight * 0.62 * w) / h)}px`;
  // O oval tem a largura ideal do rosto: metade do lado menor.
  $('#oval').style.width = `${(Math.min(w, h) * 0.52 * 100) / w}%`;
}
video.addEventListener('resize', ajustarVisor);

// ---------- Telas ----------
function atualizarBotoes() {
  const pronto = Boolean(humano?.models) && !ocupado;
  const aceito = $('#aceite').checked && $('#nome').value.trim().length >= 2;
  document.querySelector('[data-cadastrar=camera]').disabled = !(pronto && fluxo && aceito);
  document.querySelector('input[data-cadastrar=arquivo]').disabled = !(pronto && aceito);
  const podeComparar = pronto && voluntarios.length > 0 && $('#quem').value !== '';
  document.querySelector('[data-comparar=camera]').disabled = !(podeComparar && fluxo);
  $('#cancelar').hidden = !(ocupado && fluxo);
  for (const c of document.querySelectorAll('.arquivo-facial')) c.classList.toggle('apagado', c.querySelector('input').disabled);
}

function desenharVoluntarios() {
  $('#voluntarios').innerHTML = voluntarios.map((v) => `
    <li><img src="${v.foto}" alt="Rosto de ${esc(v.nome)}"><span>${esc(v.nome)}</span>
      <button type="button" class="botao perigo mini" data-remover="${v.id}">Remover</button></li>`).join('');
  const escolhido = $('#quem').value;
  $('#quem').innerHTML = `<option value="">Escolha</option>
    ${voluntarios.map((v) => `<option value="cadastrado:${v.id}">${esc(v.nome)}</option>`).join('')}
    <option value="fora:">Pessoa não cadastrada</option>
    ${voluntarios.map((v) => `<option value="foto:${v.id}">Foto de ${esc(v.nome)} em outra tela ou impressa</option>`).join('')}`;
  $('#quem').value = [...$('#quem').options].some((o) => o.value === escolhido) ? escolhido : '';
}

const RESULTADOS = {
  acerto: ['ok', 'Reconheceu a pessoa certa'],
  nao_reconheceu: ['atencao', 'Não reconheceu (iria para o QR Code)'],
  em_duvida: ['atencao', 'Dois cadastros muito parecidos: não sugeriu ninguém'],
  sem_presenca: ['atencao', 'Não completou a prova de presença (iria para o QR Code)'],
  falso_aceite: ['erro', 'Sugeriu a pessoa ERRADA'],
  recusa_correta: ['ok', 'Recusou quem não é cadastrado'],
  foto_recusada: ['ok', 'A foto não foi aceita'],
  foto_passou: ['erro', 'A FOTO foi aceita'],
};
function desenharUltima(t, capturada) {
  const { melhor, resultado } = julgar(t, limiar());
  const [classe, texto] = RESULTADOS[resultado];
  const parecido = t.presenca === false ? null : voluntarios.find((v) => String(v.id) === melhor?.id);
  $('#ultima').innerHTML = `
    <div class="aviso ${classe}">${texto}</div>
    ${capturada ? `<div class="comparacao">
      <figure><img src="${capturada}" alt="Imagem capturada"><figcaption>Capturada agora</figcaption></figure>
      ${parecido ? `<figure><img src="${parecido.foto}" alt="Cadastro mais parecido"><figcaption>Mais parecido: ${esc(parecido.nome)}</figcaption></figure>` : ''}
    </div>` : ''}
    <p class="pequeno">${t.presenca === false ? '' : `Semelhança ${virgula(melhor?.nota)}${melhor?.segundo !== null && melhor ? ` (segundo: ${virgula(melhor.segundo)})` : ''} · mediana de ${t.amostras} quadros · `}${virgula(t.ms / 1000, 1)} s no total
      ${t.presenca === true ? '<br>Prova de presença: <b>cumprida</b>.' : t.presenca === null ? '<br><span class="suave">Sem prova de presença nesta tentativa.</span>' : ''}</p>`;
}

function desenharPlacar() {
  $('#limiar-valor').textContent = virgula(limiar());
  const p = placar(tentativas, limiar(), voluntarios.length);
  const sugestao = limiarSemConfusao(tentativas);
  $('#dica-limiar').textContent = sugestao === null ? '' : `Com os dados até agora, a partir de ${virgula(sugestao)} ninguém foi confundido com outra pessoa.`;
  $('#baixar').disabled = !tentativas.length;
  const VEREDITOS = {
    passa: ['ok', `Passa: ao menos ${pct(META_ACERTO)} de acerto de primeira e nenhuma pessoa errada.`],
    nao_passa: ['erro', p.falsos || p.alheiasAceitas ? 'Não passa: alguém foi aceito como outra pessoa com este mínimo.' : `Não passa: acerto abaixo de ${pct(META_ACERTO)}.`],
    faltam_dados: ['atencao', `Ainda faltam ${p.faltam.join(' e ')}.`],
  };
  const [classe, texto] = VEREDITOS[p.veredito];
  const numero = (valor, rotulo, detalhe) => `<div class="numero"><b>${valor}</b><span>${rotulo}</span>${detalhe ? `<small>${detalhe}</small>` : ''}</div>`;
  $('#placar').innerHTML = `
    <div class="aviso ${classe}">${texto}</div>
    <div class="numeros" style="margin-bottom:14px">
      ${numero(voluntarios.length, 'voluntários')}
      ${numero(p.tentativas, 'tentativas', `${p.cadastrados} de cadastrados`)}
      ${numero(pct(p.acerto), 'acerto de primeira', 'entrada só pelo rosto')}
      ${numero(pct(p.confereCerto), 'conferência certa', 'QR Code e rosto')}
      ${numero(p.falsos, 'pessoa errada sugerida')}
      ${numero(`${p.alheiasAceitas}/${p.comparacoesAlheias}`, 'comparações alheias aceitas')}
      ${numero(`${p.fotosAceitas}/${p.fotos}`, 'fotos que passaram')}
      ${numero(p.semPresenca, 'sem prova de presença', 'de cadastrados')}
      ${numero(p.tempo === null ? '–' : `${virgula(p.tempo / 1000, 1)} s`, 'tempo por pessoa')}
    </div>`;
}

// ---------- Ações ----------
async function cadastrar(fonte, arquivo) {
  await comTrava('#erro-cadastro', async () => {
    const nome = $('#nome').value.trim();
    if (fonte === 'camera') $('#visor').scrollIntoView({ block: 'center' });
    const amostras = fonte === 'camera' ? await capturarCadastro() : await amostraDoArquivo(arquivo);
    const id = proximo++;
    voluntarios.push({ id, nome, foto: amostras[0].foto, medidas: amostras.map((a) => a.medida) });
    $('#nome').value = '';
    $('#aceite').checked = false;
    desenharVoluntarios();
    desenharPlacar();
    $('#voluntarios').scrollIntoView({ block: 'center' });
  });
}
async function comparar() {
  await comTrava('#erro-tentativa', async () => {
    const [tipo, pessoa] = $('#quem').value.split(':');
    const quem = $('#quem').selectedOptions[0].textContent;
    const exigir = $('#presenca').checked;
    const inicio = performance.now();
    $('#ultima').innerHTML = '';
    $('#visor').scrollIntoView({ block: 'center' });
    let amostras = [];
    let presenca = exigir ? true : null;
    const prova = {};
    try {
      amostras = await capturarComparacao(exigir, prova);
    } catch (e) {
      if (!(e instanceof SemPresenca)) throw e;
      presenca = false;
    }
    const notas = amostras.length ? juntarNotas(amostras.map((a) => a.medida), voluntarios, (a, b) => humano.match.similarity(a, b)) : {};
    const t = { tipo, pessoa: pessoa || null, quem, notas, presenca, relevo: prova.relevo ?? null, amostras: amostras.length, ms: Math.round(performance.now() - inicio) };
    tentativas.push(t);
    desenharUltima(t, amostras[0]?.foto);
    desenharPlacar();
    $('#ultima').scrollIntoView({ block: 'center' });
  });
}

// Planilha só com números e nomes: nenhuma imagem sai do aparelho.
function baixar() {
  const celula = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const cab = ['Tentativa', 'Quem estava', 'Prova de presença', 'Quadros', 'Mais parecido', 'Semelhança', 'Segundo', 'Mínimo usado', 'Resultado', 'Segundos', 'Relevo ao virar'];
  const linhas = tentativas.map((t, i) => {
    const { melhor, resultado } = julgar(t, limiar());
    return [i + 1, t.quem, t.presenca === null ? 'Não exigida' : t.presenca ? 'Cumprida' : 'Não cumprida', t.amostras, melhor ? nomeDe(melhor.id) : '', virgula(melhor?.nota), virgula(melhor?.segundo), virgula(limiar()), RESULTADOS[resultado][1], virgula(t.ms / 1000, 1), virgula(t.relevo, 3)];
  });
  const arquivo = new Blob([`﻿${[cab, ...linhas].map((l) => l.map(celula).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(arquivo);
  a.download = 'teste-facial.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

$('#ligar').addEventListener('click', () => (fluxo ? (desligarCamera(), atualizarBotoes()) : ligarCamera()));
$('#virar').addEventListener('click', () => { lado = lado === 'user' ? 'environment' : 'user'; ligarCamera(); });
$('#nome').addEventListener('input', atualizarBotoes);
$('#aceite').addEventListener('change', atualizarBotoes);
$('#quem').addEventListener('change', atualizarBotoes);
$('#limiar').addEventListener('input', desenharPlacar);
$('#baixar').addEventListener('click', baixar);
document.querySelector('[data-cadastrar=camera]').addEventListener('click', () => cadastrar('camera'));
document.querySelector('[data-comparar=camera]').addEventListener('click', comparar);
$('#cancelar').addEventListener('click', () => { cancelado = true; });
document.querySelector('input[data-cadastrar=arquivo]').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) await cadastrar('arquivo', f);
});
$('#voluntarios').addEventListener('click', (e) => {
  const b = e.target.closest('[data-remover]');
  if (!b) return;
  const id = String(b.dataset.remover);
  voluntarios.splice(voluntarios.findIndex((v) => String(v.id) === id), 1);
  // Sai a pessoa, saem as tentativas dela e as notas contra ela.
  for (let i = tentativas.length - 1; i >= 0; i--) {
    if (tentativas[i].pessoa === id) tentativas.splice(i, 1);
    else delete tentativas[i].notas[id];
  }
  $('#ultima').innerHTML = '';
  desenharVoluntarios();
  desenharPlacar();
  atualizarBotoes();
});
$('#apagar').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (b.dataset.certeza !== '1') { b.dataset.certeza = '1'; b.textContent = 'Toque de novo para apagar'; return; }
  voluntarios.length = 0;
  tentativas.length = 0;
  b.dataset.certeza = '';
  b.textContent = 'Apagar tudo';
  $('#ultima').innerHTML = '';
  desenharVoluntarios();
  desenharPlacar();
  atualizarBotoes();
});
window.addEventListener('beforeunload', (e) => { if (voluntarios.length) e.preventDefault(); });
window.addEventListener('pagehide', desligarCamera);

(async () => {
  const eu = await api('/api/eu').catch(() => null);
  if (eu?.papel !== 'admin') { location.href = '/admin'; return; }
  montarMenu($('#menu'), { admin: true, comite: Boolean(eu.comite), montar: eu.montar_comite });
  marcarMenu($('#menu'), 'facial');
  $('#usuario').textContent = eu.nome;
  $('#sair').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); location.href = '/admin'; });
  desenharVoluntarios();
  desenharPlacar();
  atualizarBotoes();
  await carregarModelo();
})();
