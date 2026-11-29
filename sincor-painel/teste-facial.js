// Contas do teste de bancada da leitura facial.
import test from 'node:test';
import assert from 'node:assert/strict';
import { placar, julgar, limiarSemConfusao, MINIMO_TENTATIVAS, MINIMO_VOLUNTARIOS } from './public/facial-calculo.js';
import { medidasDoRosto, avaliarQuadro, luzENitidez, detectorDePiscada, juntarNotas, relevo, LIMITES } from './public/facial-captura.js';

const tentativa = (tipo, pessoa, notas, ms = 500) => ({ tipo, pessoa, notas, ms });

test('facial: acerto, recusa, pessoa errada e foto', () => {
  const notas = { 1: 0.82, 2: 0.41 };
  assert.equal(julgar(tentativa('cadastrado', '1', notas), 0.6).resultado, 'acerto');
  assert.equal(julgar(tentativa('cadastrado', '1', notas), 0.9).resultado, 'nao_reconheceu');
  assert.equal(julgar(tentativa('cadastrado', '2', notas), 0.6).resultado, 'falso_aceite');
  assert.equal(julgar(tentativa('fora', null, notas), 0.6).resultado, 'falso_aceite');
  assert.equal(julgar(tentativa('fora', null, notas), 0.85).resultado, 'recusa_correta');
  assert.equal(julgar(tentativa('foto', '1', notas), 0.6).resultado, 'foto_passou');
});

test('facial: placar só aprova com dados suficientes e nenhuma confusão', () => {
  const certas = Array.from({ length: MINIMO_TENTATIVAS }, () => tentativa('cadastrado', '1', { 1: 0.8, 2: 0.3 }));
  assert.equal(placar(certas, 0.6, MINIMO_VOLUNTARIOS - 1).veredito, 'faltam_dados');
  assert.equal(placar(certas.slice(1), 0.6, MINIMO_VOLUNTARIOS).veredito, 'faltam_dados');
  const p = placar(certas, 0.6, MINIMO_VOLUNTARIOS);
  assert.deepEqual([p.veredito, p.acerto, p.confereCerto, p.falsos, p.comparacoesAlheias, p.alheiasAceitas, p.tempo], ['passa', 1, 1, 0, 20, 0, 500]);
  // Duas falhas em vinte ficam abaixo de 95%.
  const falhas = [...certas.slice(2), tentativa('cadastrado', '1', { 1: 0.5 }), tentativa('cadastrado', '1', { 1: 0.4 })];
  assert.equal(placar(falhas, 0.6, MINIMO_VOLUNTARIOS).veredito, 'nao_passa');
  // Uma única pessoa errada reprova, mesmo faltando dados.
  assert.equal(placar([tentativa('fora', null, { 1: 0.7 })], 0.6, 2).veredito, 'nao_passa');
  // Na conferência um com um, nota alta contra outra pessoa também reprova.
  assert.equal(placar([...certas, tentativa('cadastrado', '1', { 1: 0.9, 2: 0.65 })], 0.6, MINIMO_VOLUNTARIOS).veredito, 'nao_passa');
  // Foto não entra na conta de confusão.
  const comFoto = placar([...certas, tentativa('foto', '2', { 1: 0.2, 2: 0.9 })], 0.6, MINIMO_VOLUNTARIOS);
  assert.deepEqual([comFoto.veredito, comFoto.fotos, comFoto.fotosAceitas], ['passa', 1, 1]);
});

test('facial: sugere o menor mínimo sem confusão', () => {
  assert.equal(limiarSemConfusao([]), null);
  assert.equal(limiarSemConfusao([tentativa('cadastrado', '1', { 1: 0.9, 2: 0.57 }), tentativa('fora', null, { 1: 0.49 })]), 0.58);
  assert.equal(limiarSemConfusao([tentativa('cadastrado', '1', { 1: 0.9 })]), null);
});

test('facial: sem prova de presença não sugere, e cadastros muito próximos ficam em dúvida', () => {
  const notas = { 1: 0.9, 2: 0.3 };
  assert.equal(julgar({ ...tentativa('cadastrado', '1', notas), presenca: false }, 0.6).resultado, 'sem_presenca');
  assert.equal(julgar({ ...tentativa('foto', '1', notas), presenca: false }, 0.6).resultado, 'foto_recusada');
  assert.equal(julgar(tentativa('cadastrado', '1', { 1: 0.72, 2: 0.69 }), 0.6).resultado, 'em_duvida');
  assert.equal(julgar(tentativa('cadastrado', '1', { 1: 0.72, 2: 0.67 }), 0.6).resultado, 'acerto');
  assert.equal(placar([{ ...tentativa('cadastrado', '1', {}), presenca: false }], 0.6, 1).semPresenca, 1);
});

// Rosto de mentira, de frente, no centro de um quadro 640 x 640.
function malha({ nariz = 0.5, largura = 320, cx = 320, cy = 320, abertura = 0.3 } = {}) {
  const m = Array.from({ length: 468 }, () => [cx, cy, 0]);
  const esq = cx - largura / 2;
  const ponto = (i, x, y) => { m[i] = [x, y, 0]; };
  ponto(234, esq, cy); ponto(454, esq + largura, cy);
  ponto(10, cx, cy - 180); ponto(152, cx, cy + 180);
  ponto(1, esq + largura * nariz, cy + 40);
  for (const [fora, dentro, cima, baixo, x] of [[33, 133, 159, 145, cx - 90], [263, 362, 386, 374, cx + 90]]) {
    ponto(fora, x - 30, cy - 50); ponto(dentro, x + 30, cy - 50);
    ponto(cima, x, cy - 50 - 30 * abertura); ponto(baixo, x, cy - 50 + 30 * abertura);
  }
  return m;
}
const quadroDe = (opcoes, extra = {}) => ({ rostos: 1, largura: 640, altura: 640, medidas: medidasDoRosto(malha(opcoes)), luz: 120, nitidez: 60, ...extra });

test('facial: o quadro precisa de um rosto, no tamanho, no centro, de frente e com luz', () => {
  assert.equal(avaliarQuadro(quadroDe()).ok, true);
  for (const [q, motivo] of [
    [{ rostos: 0, largura: 640, altura: 640 }, /Não vejo um rosto/],
    [quadroDe({}, { rostos: 2 }), /uma pessoa/],
    [quadroDe({ largura: 150 }), /Chegue mais perto/],
    [quadroDe({ largura: 500 }), /Afaste/],
    [quadroDe({ cx: 450 }), /Centralize/],
    [quadroDe({ nariz: 0.3 }), /Olhe de frente/],
    [quadroDe({}, { luz: 20 }), /escuro/],
    [quadroDe({}, { luz: 240 }), /luz demais/],
    [quadroDe({}, { nitidez: 3 }), /tremida/],
  ]) {
    const r = avaliarQuadro(q);
    assert.equal(r.ok, false);
    assert.match(r.mensagem, motivo);
  }
});

test('facial: virar para o lado pedido, e foto achatada não conta como virar', () => {
  const virar = (nariz, lado) => avaliarQuadro(quadroDe({ nariz }), { pose: 'virar', lado, forte: true }).ok;
  assert.deepEqual([virar(0.28, 'direita'), virar(0.28, 'esquerda'), virar(0.72, 'esquerda'), virar(0.5, 'direita'), virar(0.05, 'direita')], [true, false, true, false, false]);
  // Girar uma foto estreita o rosto, mas o nariz continua no meio.
  assert.equal(avaliarQuadro(quadroDe({ largura: 230 }), { pose: 'virar', lado: 'direita', forte: true }).ok, false);
});

test('facial: piscada precisa abrir, fechar e abrir', () => {
  const rodar = (serie) => { const d = detectorDePiscada(); return serie.some((v) => d(v)); };
  assert.equal(rodar([0.3, 0.31, 0.29, 0.3, 0.08, 0.1, 0.29]), true);
  assert.equal(rodar([0.3, 0.3, 0.3, 0.29, 0.28, 0.3, 0.31]), false);
  assert.equal(rodar([0.3, 0.3, 0.3, 0.3, 0.19, 0.3]), true); // queda parcial, como a malha costuma ver
  assert.equal(rodar([0.3, 0.3, 0.3, 0.3, 0.23, 0.3]), false); // oscilação pequena não conta
  assert.equal(rodar([0.3, 0.3, 0.3, 0.08, 0.08, 0.09]), false); // fechou e não abriu
  assert.equal(rodar([0.05, 0.05, 0.05, 0.05, 0.01, 0.05]), false); // olhos nunca abertos
  assert.equal(rodar([0.42, 0.3, 0.3, 0.3, 0.15, 0.3]), true); // um quadro estranho no começo não atrapalha
});

test('facial: nota é a mediana dos quadros, cada um contra a melhor amostra', () => {
  const semelhanca = (a, b) => 1 - Math.abs(a - b);
  const notas = juntarNotas([0.5, 0.52, 0.9], [{ id: 1, medidas: [0.5, 0.1] }, { id: 2, medidas: [0.9] }], semelhanca);
  assert.deepEqual(notas, { 1: 0.98, 2: 0.62 });
});

test('facial: imagem lisa é pouco nítida e a luz é a média', () => {
  const lisa = new Uint8ClampedArray(16 * 16 * 4).fill(100);
  assert.deepEqual(luzENitidez(lisa, 16, 16).nitidez, 0);
  assert.ok(Math.abs(luzENitidez(lisa, 16, 16).luz - 100) < 0.01);
  const xadrez = lisa.map((v, i) => ((Math.floor(i / 4) + Math.floor(i / 64)) % 2 ? 200 : 20));
  assert.ok(luzENitidez(xadrez, 16, 16).nitidez > 1000);
});

test('facial: superfície plana não tem relevo; rosto que vira tem', () => {
  // Nuvem de pontos com profundidade: o centro (nariz) fica à frente das bordas.
  const pontos = Array.from({ length: 468 }, (_, i) => {
    const x = Math.sin(i * 12.9898) * 150;
    const y = Math.sin(i * 78.233) * 180;
    return [x, y, 90 * Math.max(0, 1 - (x / 150) ** 2)];
  });
  pontos[234] = [-160, 0, 0];
  pontos[454] = [160, 0, 0];
  const projetar = (giro, plano) => pontos.map(([x, y, z]) => {
    const zz = plano ? 0 : z;
    const xr = x * Math.cos(giro) + zz * Math.sin(giro);
    const f = 900 / (900 + x * Math.sin(giro) - zz * Math.cos(giro)); // perspectiva
    return [320 + xr * f, 320 + y * f, 0];
  });
  const foto = relevo(projetar(0, true), projetar(0.6, true));
  const rosto = relevo(projetar(0, false), projetar(0.6, false));
  assert.ok(foto < 0.001, `foto ${foto}`);
  assert.ok(rosto > LIMITES.relevoMin, `rosto ${rosto}`);
});
