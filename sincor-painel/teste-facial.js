// Contas do teste de bancada da leitura facial.
import test from 'node:test';
import assert from 'node:assert/strict';
import { placar, julgar, limiarSemConfusao, MINIMO_TENTATIVAS, MINIMO_VOLUNTARIOS } from './public/facial-calculo.js';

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
