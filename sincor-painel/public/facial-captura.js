// Regras de captura do teste facial: o que um quadro precisa ter para valer, a piscada e a
// junção das notas de várias amostras. Só números, sem câmera.
//
// Os pontos do rosto são os da malha de 468 pontos (x, y no quadro que a câmera entrega, sem espelhar).
const P = { testa: 10, queixo: 152, nariz: 1, bordaA: 234, bordaB: 454,
  olhoA: { fora: 33, dentro: 133, cima: 159, baixo: 145 }, olhoB: { fora: 263, dentro: 362, cima: 386, baixo: 374 } };

export const LIMITES = {
  larguraMin: 0.34, larguraMax: 0.68, // largura do rosto em relação ao lado menor do quadro
  centroX: 0.10, centroY: 0.12, // distância do centro, em relação ao quadro
  frenteMin: 0.42, frenteMax: 0.58, // posição do nariz entre as bordas do rosto
  viradaLeve: 0.42, viradaForte: 0.30, viradaDemais: 0.08,
  relevoMin: 0.025, // abaixo disso o movimento é de superfície plana (foto)
  inclinacao: 0.26, // radianos
  verticalMin: 0.22, verticalMax: 0.62, // nariz entre os olhos e o queixo
  luzMin: 55, luzMax: 205,
  nitidez: 12,
};

const distancia = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function medidasDoRosto(malha) {
  if (!Array.isArray(malha) || malha.length < 468) return null;
  const p = (i) => malha[i];
  const esq = Math.min(p(P.bordaA)[0], p(P.bordaB)[0]);
  const dir = Math.max(p(P.bordaA)[0], p(P.bordaB)[0]);
  const largura = dir - esq;
  const [oa, ob] = [p(P.olhoA.fora), p(P.olhoB.fora)];
  const olhosY = (oa[1] + ob[1]) / 2;
  const [primeiro, segundo] = oa[0] <= ob[0] ? [oa, ob] : [ob, oa];
  const abertura = (o) => distancia(p(o.cima), p(o.baixo)) / (distancia(p(o.fora), p(o.dentro)) || 1);
  return {
    largura,
    centro: { x: (esq + dir) / 2, y: (p(P.testa)[1] + p(P.queixo)[1]) / 2 },
    nariz: largura ? (p(P.nariz)[0] - esq) / largura : 0.5,
    inclinacao: Math.atan2(segundo[1] - primeiro[1], segundo[0] - primeiro[0]),
    vertical: (p(P.nariz)[1] - olhosY) / ((p(P.queixo)[1] - olhosY) || 1),
    olhos: (abertura(P.olhoA) + abertura(P.olhoB)) / 2,
  };
}

const nao = (mensagem) => ({ ok: false, mensagem });

// pose: 'frente' ou 'virar' (com lado 'direita' ou 'esquerda', do ponto de vista da pessoa).
export function avaliarQuadro(q, { pose = 'frente', lado = null, forte = false, arquivo = false } = {}) {
  const { rostos, medidas: m, largura: w, altura: h } = q;
  if (!rostos) return nao('Não vejo um rosto. Fique de frente para a câmera.');
  if (rostos > 1) return nao('Deixe só uma pessoa na imagem.');
  if (!m) return nao('Não consegui ler o rosto. Olhe para a câmera.');
  const proporcao = m.largura / Math.min(w, h);
  if (arquivo) {
    if (m.largura < 90) return nao('O rosto está pequeno na foto.');
  } else {
    // Ao virar, o rosto fica mais estreito: a folga é maior.
    if (proporcao < LIMITES.larguraMin * (pose === 'virar' ? 0.75 : 1)) return nao('Chegue mais perto.');
    if (proporcao > LIMITES.larguraMax) return nao('Afaste um pouco.');
    if (pose === 'frente' && (Math.abs(m.centro.x - w / 2) / w > LIMITES.centroX || Math.abs(m.centro.y - h / 2) / h > LIMITES.centroY)) {
      return nao('Centralize o rosto no oval.');
    }
  }
  if (pose === 'virar') {
    const limite = forte ? LIMITES.viradaForte : LIMITES.viradaLeve;
    // Virar para a direita da pessoa leva o nariz para a esquerda do quadro.
    const quanto = lado === 'direita' ? m.nariz : 1 - m.nariz;
    if (quanto > limite) return nao(`Vire ${forte ? 'mais ' : 'um pouco '}o rosto para a sua ${lado}.`);
    if (quanto < LIMITES.viradaDemais) return nao('Virou demais. Volte um pouco.');
  } else {
    if (m.nariz < LIMITES.frenteMin || m.nariz > LIMITES.frenteMax) return nao('Olhe de frente para a câmera.');
    if (Math.abs(m.inclinacao) > LIMITES.inclinacao) return nao('Deixe a cabeça reta.');
    if (m.vertical < LIMITES.verticalMin || m.vertical > LIMITES.verticalMax) return nao('Levante ou abaixe o queixo até olhar de frente.');
  }
  if (q.luz !== undefined && q.luz < LIMITES.luzMin) return nao('Está escuro. Procure mais luz.');
  if (q.luz !== undefined && q.luz > LIMITES.luzMax) return nao('Há luz demais no rosto.');
  if (q.nitidez !== undefined && q.nitidez < LIMITES.nitidez) return nao('A imagem está tremida. Fique parado.');
  return { ok: true, mensagem: 'Isso. Fique assim.' };
}

// ---------- Foto ou rosto de verdade ----------
// Uma foto é plana: por mais que se incline, os pontos se movem como uma superfície só (uma
// "homografia"). Um rosto de verdade, ao virar, não: o nariz anda mais que as bochechas.
const PONTOS_3D = [1, 6, 168, 10, 152, 33, 133, 362, 263, 61, 291, 13, 98, 327, 70, 300, 50, 280, 93, 323, 234, 454, 172, 397];

function resolver(matriz, vetor) {
  const n = vetor.length;
  const m = matriz.map((l, i) => [...l, vetor[i]]);
  for (let c = 0; c < n; c++) {
    let pivo = c;
    for (let l = c + 1; l < n; l++) if (Math.abs(m[l][c]) > Math.abs(m[pivo][c])) pivo = l;
    if (Math.abs(m[pivo][c]) < 1e-12) return null;
    [m[c], m[pivo]] = [m[pivo], m[c]];
    for (let l = 0; l < n; l++) {
      if (l === c) continue;
      const f = m[l][c] / m[c][c];
      for (let k = c; k <= n; k++) m[l][k] -= f * m[c][k];
    }
  }
  return m.map((l, i) => l[n] / l[i]);
}
// Centraliza e põe em escala parecida, para a conta ficar estável.
function normalizar(pontos) {
  const cx = pontos.reduce((s, p) => s + p[0], 0) / pontos.length;
  const cy = pontos.reduce((s, p) => s + p[1], 0) / pontos.length;
  const esc = pontos.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pontos.length || 1;
  return { pontos: pontos.map((p) => [(p[0] - cx) / esc, (p[1] - cy) / esc]), esc };
}

// Quanto o segundo quadro foge do que uma foto plana conseguiria fazer a partir do primeiro,
// em relação à largura do rosto. Perto de zero: parece foto.
export function relevo(malhaDeFrente, malhaVirada) {
  const a = normalizar(PONTOS_3D.map((i) => malhaDeFrente[i]));
  const b = normalizar(PONTOS_3D.map((i) => malhaVirada[i]));
  const linhas = [];
  const alvos = [];
  a.pontos.forEach(([x, y], i) => {
    const [u, v] = b.pontos[i];
    linhas.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]);
    alvos.push(u, v);
  });
  const ata = Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => linhas.reduce((s, l) => s + l[i] * l[j], 0)));
  const atb = Array.from({ length: 8 }, (_, i) => linhas.reduce((s, l, k) => s + l[i] * alvos[k], 0));
  const h = resolver(ata, atb);
  if (!h) return 0;
  const erro = a.pontos.reduce((s, [x, y], i) => {
    const d = h[6] * x + h[7] * y + 1;
    return s + ((h[0] * x + h[1] * y + h[2]) / d - b.pontos[i][0]) ** 2 + ((h[3] * x + h[4] * y + h[5]) / d - b.pontos[i][1]) ** 2;
  }, 0) / a.pontos.length;
  const largura = Math.abs(malhaVirada[454][0] - malhaVirada[234][0]) / b.esc || 1;
  return Math.sqrt(erro) / largura;
}

// Brilho médio e nitidez (variação do contorno) de um recorte em tons de cinza.
export function luzENitidez(rgba, largura, altura) {
  const cinza = new Float32Array(largura * altura);
  let soma = 0;
  for (let i = 0; i < cinza.length; i++) {
    cinza[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    soma += cinza[i];
  }
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let y = 1; y < altura - 1; y++) {
    for (let x = 1; x < largura - 1; x++) {
      const i = y * largura + x;
      const v = 4 * cinza[i] - cinza[i - 1] - cinza[i + 1] - cinza[i - largura] - cinza[i + largura];
      s += v;
      s2 += v * v;
      n++;
    }
  }
  return { luz: soma / cinza.length, nitidez: n ? s2 / n - (s / n) ** 2 : 0 };
}

// Piscada: olhos abertos, fechados e abertos de novo. Devolve true quando completa.
// A referência de "aberto" é a mediana dos primeiros quadros, para um quadro estranho não valer.
export function detectorDePiscada() {
  const iniciais = [];
  let base = 0;
  let fechou = false;
  return (abertura) => {
    if (iniciais.length < 4) {
      iniciais.push(abertura);
      if (iniciais.length === 4) base = mediana(iniciais);
      return false;
    }
    if (base < 0.12) return false;
    if (!fechou) {
      // A malha não leva o olho fechado até zero: cair 30% já conta.
      if (abertura < base * 0.7) fechou = true;
      else if (abertura > base && abertura < base * 1.15) base = abertura;
      return false;
    }
    return abertura > base * 0.85;
  };
}

const mediana = (lista) => {
  const o = [...lista].sort((a, b) => a - b);
  const meio = Math.floor(o.length / 2);
  return o.length % 2 ? o[meio] : (o[meio - 1] + o[meio]) / 2;
};

// Nota de cada voluntário: para cada quadro capturado, a melhor amostra dele; no fim, a mediana dos quadros.
// Um quadro ruim ou sortudo não decide sozinho.
export function juntarNotas(quadros, voluntarios, semelhanca) {
  return Object.fromEntries(voluntarios.map((v) => [
    String(v.id),
    Math.round(mediana(quadros.map((medida) => Math.max(...v.medidas.map((m) => semelhanca(medida, m))))) * 100) / 100,
  ]));
}
