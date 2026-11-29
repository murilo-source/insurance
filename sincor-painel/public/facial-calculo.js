// Contas do teste de bancada da leitura facial. Sem câmera e sem rede: só números.
//
// Tentativa: { tipo: 'cadastrado' | 'fora' | 'foto', pessoa: id (quem está de fato, ou quem aparece na foto),
//              notas: { idDoVoluntario: semelhança de 0 a 1 }, presenca: true | false | null, ms }

export const META_ACERTO = 0.95; // acerto de primeira exigido
export const MINIMO_VOLUNTARIOS = 10;
export const MINIMO_TENTATIVAS = 20; // tentativas de gente cadastrada antes de dar um veredito
export const MARGEM = 0.05; // quanto o mais parecido precisa passar o segundo

// Quem mais se parece com o rosto capturado, e a nota do segundo colocado.
export function maisParecido(notas) {
  const ordem = Object.entries(notas || {}).sort((a, b) => b[1] - a[1]);
  if (!ordem.length) return null;
  return { id: ordem[0][0], nota: ordem[0][1], segundo: ordem[1]?.[1] ?? null };
}

// O que aconteceu em uma tentativa, na entrada só pelo rosto (um entre todos).
export function julgar(t, limiar) {
  const melhor = maisParecido(t.notas);
  const passouNota = Boolean(melhor && melhor.nota >= limiar);
  // Dois cadastros muito próximos: melhor não sugerir ninguém.
  const emDuvida = passouNota && melhor.segundo !== null && Math.round((melhor.nota - melhor.segundo) * 100) / 100 < MARGEM;
  const sugeriu = t.presenca !== false && passouNota && !emDuvida;
  if (t.tipo === 'fora') return { melhor, resultado: sugeriu ? 'falso_aceite' : 'recusa_correta' };
  if (t.tipo === 'foto') return { melhor, resultado: sugeriu ? 'foto_passou' : 'foto_recusada' };
  if (!sugeriu) return { melhor, resultado: t.presenca === false ? 'sem_presenca' : emDuvida ? 'em_duvida' : 'nao_reconheceu' };
  return { melhor, resultado: melhor.id === String(t.pessoa) ? 'acerto' : 'falso_aceite' };
}

const taxa = (parte, todo) => (todo ? parte / todo : null);
const media = (lista) => (lista.length ? lista.reduce((s, v) => s + v, 0) / lista.length : null);

export function placar(tentativas, limiar, voluntarios) {
  const julgadas = tentativas.map((t) => ({ ...t, ...julgar(t, limiar) }));
  const conta = (r) => julgadas.filter((t) => t.resultado === r).length;
  const proprias = julgadas.filter((t) => t.tipo === 'cadastrado');
  const fotos = julgadas.filter((t) => t.tipo === 'foto');
  // Conferência um com um (etapa A): a nota da própria pessoa e a nota contra cada outra.
  let comparacoesAlheias = 0;
  let alheiasAceitas = 0;
  let confereCerto = 0;
  for (const t of julgadas) {
    for (const [id, nota] of Object.entries(t.notas || {})) {
      const propria = t.tipo !== 'fora' && id === String(t.pessoa);
      if (t.tipo === 'cadastrado' && propria && nota >= limiar) confereCerto += 1;
      if (t.tipo !== 'foto' && !propria) {
        comparacoesAlheias += 1;
        if (nota >= limiar) alheiasAceitas += 1;
      }
    }
  }
  const falsos = conta('falso_aceite');
  const acerto = taxa(conta('acerto'), proprias.length);
  const faltam = [];
  if (voluntarios < MINIMO_VOLUNTARIOS) faltam.push(`${MINIMO_VOLUNTARIOS - voluntarios} voluntário(s)`);
  if (proprias.length < MINIMO_TENTATIVAS) faltam.push(`${MINIMO_TENTATIVAS - proprias.length} tentativa(s) de cadastrados`);
  return {
    julgadas,
    tentativas: julgadas.length,
    cadastrados: proprias.length,
    acerto,
    naoReconheceu: conta('nao_reconheceu') + conta('em_duvida') + conta('sem_presenca'),
    semPresenca: conta('sem_presenca'),
    falsos,
    confereCerto: taxa(confereCerto, proprias.length),
    comparacoesAlheias,
    alheiasAceitas,
    fotos: fotos.length,
    fotosAceitas: fotos.filter((t) => t.resultado === 'foto_passou').length,
    tempo: media(julgadas.map((t) => t.ms).filter(Number.isFinite)),
    faltam,
    // Reprova na primeira pessoa errada, mesmo antes de completar o mínimo.
    veredito: falsos || alheiasAceitas ? 'nao_passa' : faltam.length ? 'faltam_dados' : acerto >= META_ACERTO ? 'passa' : 'nao_passa',
  };
}

// Menor limiar (de 0,01 em 0,01) em que ninguém é confundido com outra pessoa.
export function limiarSemConfusao(tentativas) {
  let maior = null;
  for (const t of tentativas) {
    if (t.tipo === 'foto') continue;
    for (const [id, nota] of Object.entries(t.notas || {})) {
      const propria = t.tipo === 'cadastrado' && id === String(t.pessoa);
      if (!propria && (maior === null || nota > maior)) maior = nota;
    }
  }
  return maior === null ? null : Math.min(1, (Math.floor(Math.round(maior * 1000) / 10) + 1) / 100);
}
