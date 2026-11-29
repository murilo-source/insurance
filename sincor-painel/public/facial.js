// Teste de bancada da leitura facial (fase 0 do piloto). Tudo acontece neste aparelho:
// as fotos e as medidas dos rostos ficam só em variáveis desta página.
import { api, esc, $, registrarApp } from '/comum.js';
import { placar, julgar, limiarSemConfusao, META_ACERTO } from '/facial-calculo.js';

registrarApp();
const voluntarios = []; // { id, nome, foto, medida }
const tentativas = [];
let proximo = 1;
let humano = null;
let fluxo = null;
let lado = 'user';
let ocupado = false;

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
        detector: { maxDetected: 3, rotation: true, minConfidence: 0.5 },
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

// Reduz a imagem e devolve um quadro pronto para análise.
function quadro(origem, largura, altura) {
  const escala = Math.min(1, 720 / Math.max(largura, altura));
  const tela = document.createElement('canvas');
  tela.width = Math.round(largura * escala);
  tela.height = Math.round(altura * escala);
  tela.getContext('2d').drawImage(origem, 0, 0, tela.width, tela.height);
  return tela;
}
async function capturar(fonte, arquivo) {
  if (fonte === 'arquivo') {
    const img = await createImageBitmap(arquivo, { imageOrientation: 'from-image' }).catch(() => null);
    if (!img) throw new Error('Não consegui abrir essa imagem.');
    return quadro(img, img.width, img.height);
  }
  if (!video.videoWidth) throw new Error('Ligue a câmera primeiro.');
  return quadro(video, video.videoWidth, video.videoHeight);
}
// Exige exatamente um rosto, grande o bastante.
async function medir(tela) {
  const inicio = performance.now();
  const r = await humano.detect(tela);
  const ms = Math.round(performance.now() - inicio);
  if (!r.face.length) throw new Error('Não achei um rosto na imagem. Aproxime e melhore a luz.');
  if (r.face.length > 1) throw new Error('Apareceu mais de um rosto. Deixe só uma pessoa na imagem.');
  const rosto = r.face[0];
  if (!rosto.embedding?.length) throw new Error('Não consegui medir este rosto. Tente de frente.');
  const [x, y, w, h] = rosto.box;
  if (w < 90) throw new Error('O rosto está pequeno. Chegue mais perto.');
  const folga = w * 0.25;
  const recorte = document.createElement('canvas');
  recorte.width = 180;
  recorte.height = 220;
  recorte.getContext('2d').drawImage(tela, x - folga, y - folga, w + folga * 2, (w + folga * 2) * (220 / 180), 0, 0, 180, 220);
  return {
    medida: rosto.embedding, foto: recorte.toDataURL('image/jpeg', 0.8), ms,
    real: rosto.real ?? null, vivo: rosto.live ?? null,
  };
}

// Uma análise por vez.
async function comTrava(ondeErro, fn) {
  if (ocupado || !humano) return;
  ocupado = true;
  mostrarErro(ondeErro, '');
  atualizarBotoes();
  try {
    await fn();
  } catch (e) {
    mostrarErro(ondeErro, e.message);
  } finally {
    ocupado = false;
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
    $('#sem-camera').hidden = true;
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
  $('#sem-camera').hidden = false;
  $('#ligar').textContent = 'Ligar câmera';
  $('#virar').hidden = true;
}

// ---------- Telas ----------
function atualizarBotoes() {
  const pronto = Boolean(humano?.models) && !ocupado;
  const aceito = $('#aceite').checked && $('#nome').value.trim().length >= 2;
  document.querySelector('[data-cadastrar=camera]').disabled = !(pronto && fluxo && aceito);
  document.querySelector('input[data-cadastrar=arquivo]').disabled = !(pronto && aceito);
  const podeComparar = pronto && voluntarios.length > 0 && $('#quem').value !== '';
  document.querySelector('[data-comparar=camera]').disabled = !(podeComparar && fluxo);
  document.querySelector('input[data-comparar=arquivo]').disabled = !podeComparar;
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
  falso_aceite: ['erro', 'Sugeriu a pessoa ERRADA'],
  recusa_correta: ['ok', 'Recusou quem não é cadastrado'],
  foto_recusada: ['ok', 'A foto não foi aceita'],
  foto_passou: ['erro', 'A FOTO foi aceita'],
};
function desenharUltima(t, capturada) {
  const { melhor, resultado } = julgar(t, limiar());
  const [classe, texto] = RESULTADOS[resultado];
  const parecido = voluntarios.find((v) => String(v.id) === melhor?.id);
  $('#ultima').innerHTML = `
    <div class="aviso ${classe}">${texto}</div>
    <div class="comparacao">
      <figure><img src="${capturada}" alt="Imagem capturada"><figcaption>Capturada agora</figcaption></figure>
      ${parecido ? `<figure><img src="${parecido.foto}" alt="Cadastro mais parecido"><figcaption>Mais parecido: ${esc(parecido.nome)}</figcaption></figure>` : ''}
    </div>
    <p class="pequeno">Semelhança ${virgula(melhor?.nota)} · foto real: ${virgula(t.real)} · presença ao vivo: ${virgula(t.vivo)} · ${t.ms} ms
      <br><span class="suave">As duas notas de "real" e "ao vivo" são da biblioteca e ainda estão em avaliação: não decidem nada aqui.</span></p>`;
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
      ${numero(p.tempo === null ? '–' : `${virgula(p.tempo / 1000, 1)} s`, 'tempo por análise')}
    </div>`;
}

// ---------- Ações ----------
async function cadastrar(fonte, arquivo) {
  await comTrava('#erro-cadastro', async () => {
    const nome = $('#nome').value.trim();
    const m = await medir(await capturar(fonte, arquivo));
    const id = proximo++;
    voluntarios.push({ id, nome, foto: m.foto, medida: m.medida });
    $('#nome').value = '';
    $('#aceite').checked = false;
    desenharVoluntarios();
    desenharPlacar();
  });
}
async function comparar(fonte, arquivo) {
  await comTrava('#erro-tentativa', async () => {
    const [tipo, pessoa] = $('#quem').value.split(':');
    const m = await medir(await capturar(fonte, arquivo));
    const notas = Object.fromEntries(voluntarios.map((v) => [String(v.id), humano.match.similarity(m.medida, v.medida)]));
    const t = { tipo, pessoa: pessoa || null, quem: $('#quem').selectedOptions[0].textContent, notas, real: m.real, vivo: m.vivo, ms: m.ms, fonte };
    tentativas.push(t);
    desenharUltima(t, m.foto);
    desenharPlacar();
  });
}

// Planilha só com números e nomes: nenhuma imagem sai do aparelho.
function baixar() {
  const celula = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const cab = ['Tentativa', 'Quem estava', 'Origem', 'Mais parecido', 'Semelhança', 'Mínimo usado', 'Resultado', 'Foto real', 'Ao vivo', 'Milissegundos'];
  const linhas = tentativas.map((t, i) => {
    const { melhor, resultado } = julgar(t, limiar());
    return [i + 1, t.quem, t.fonte === 'camera' ? 'Câmera' : 'Arquivo', melhor ? nomeDe(melhor.id) : '', virgula(melhor?.nota), virgula(limiar()), RESULTADOS[resultado][1], virgula(t.real), virgula(t.vivo), t.ms];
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
document.querySelector('[data-comparar=camera]').addEventListener('click', () => comparar('camera'));
for (const [seletor, acao] of [['input[data-cadastrar=arquivo]', cadastrar], ['input[data-comparar=arquivo]', comparar]]) {
  document.querySelector(seletor).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) await acao('arquivo', f);
  });
}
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
  desenharVoluntarios();
  desenharPlacar();
  atualizarBotoes();
  await carregarModelo();
})();
