// Modelos 2 e 3 do Comitê (Modelos de Documentos - Denúncias): Termo de Comparecimento e Parecer do Relator,
// com o texto do arquivo, os trechos entre colchetes preenchidos pelo processo e pelo formulário, no padrão ABNT.
import { folhasDoComite, RECUO, ESQUERDA, UTIL, TINTA } from './comite-folha.js';
import { dataLonga, dataCurta } from './comite-regras.js';

export const CONDICOES = { denunciado: 'denunciado', denunciante: 'denunciante', convidado: 'convidado' };
export const FINALIDADES = { defesa: 'apresentar defesa oral', esclarecimentos: 'prestar esclarecimentos' };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const BRANCO = '______________________';

// Linhas para preencher à mão.
function pautas(f, n) {
  for (let i = 0; i < n; i++) {
    f.caber(22);
    f.pagina.drawRectangle({ x: ESQUERDA, y: f.y - 6, width: UTIL, height: 0.5, color: TINTA });
    f.y -= 22;
  }
  f.y -= 4;
}
const data = (f, dia) => f.paragrafo(`Goiânia, ${dataLonga(dia)}.`, { alinhar: 'direita', depois: 0 });

export async function desenharTermo({ processo, termo }) {
  const f = await folhasDoComite(processo.numero);
  const [ano, mes, dia] = termo.data.split('-').map(Number);
  f.titulo(`Termo de Comparecimento — Processo Ético Disciplinar nº ${processo.numero}`);
  const detalhes = [
    `compareceu o(a) Sr.(a) ${termo.nome || BRANCO}`, `CPF nº ${termo.cpf || BRANCO}`, termo.susep && `registro SUSEP nº ${termo.susep}`,
    `na condição de ${CONDICOES[termo.condicao]}`, termo.acompanhante && `acompanhado(a) de ${termo.acompanhante}`,
    `para ${FINALIDADES[termo.finalidade]}, nos termos do Art. 21 do Regimento Interno.`,
  ].filter(Boolean).join(', ');
  f.paragrafo(`${dia === 1 ? 'Ao primeiro dia' : `Aos ${dia} dias`} do mês de ${MESES[mes - 1]} de ${ano}, às ${termo.hora.replace(':', 'h')}, na sede do SINCOR-GO, perante o Comitê de Ética, ${detalhes}`);
  f.paragrafo(termo.presentes.length ? `${termo.presentes.map((p) => `${p.nome} (${p.funcao_nome})`).join('; ')}.` : BRANCO, { rotulo: 'Membros do Comitê presentes:' });
  if (termo.declaracoes) f.paragrafo(termo.declaracoes, { rotulo: 'Declarações:' });
  else { f.paragrafo('', { rotulo: 'Declarações:', depois: 0 }); pautas(f, 5); }
  f.paragrafo(termo.documentos || 'nenhum.', { rotulo: 'Documentos apresentados:' });
  // O fecho, a data e todas as assinaturas ficam juntos: assinatura sozinha em outra folha não serve.
  const pessoas = [[termo.nome || 'Quem compareceu'], ...termo.presentes.map((p) => [p.nome, p.funcao_nome])];
  const linhas = pessoas.length > 5 ? Math.ceil(pessoas.length / 2) : pessoas.length;
  f.caber(78 + linhas * (pessoas.length > 3 ? 58 : 66));
  f.paragrafo('Nada mais havendo, foi lavrado o presente termo, que, lido e achado conforme, vai assinado por quem compareceu e pelos membros presentes.');
  data(f, termo.data);
  f.assinaturas(pessoas, { espaco: pessoas.length > 3 ? 26 : 34 });
  return f.fechar(`Termo de Comparecimento ${processo.numero} - Comitê de Ética Sincor-GO`, `Sincor-GO  ·  ${processo.numero}  ·  termo confidencial`);
}

export async function desenharParecer({ processo, parecer, relator, nomeado, prazo, prorrogacao, registrado }) {
  const f = await folhasDoComite(processo.numero, registrado ? {} : { marca: 'MINUTA', marcaCorpo: 120 });
  const marca = (sim) => (sim ? '(\u00a0X\u00a0)' : '(\u00a0\u00a0\u00a0\u00a0)'); // espaço que a quebra de linha não come
  f.titulo(`Parecer do Relator — Processo Ético Disciplinar nº ${processo.numero}`);
  const dado = (rotulo, texto) => f.paragrafo(texto, { rotulo, alinhar: 'esquerda', entrelinha: 15, depois: 1 });
  dado('Reclamante:', processo.reclamante_nome || 'Não identificado');
  dado('Reclamado:', [processo.reclamado_nome, processo.reclamado_susep && `registro SUSEP nº ${processo.reclamado_susep}`].filter(Boolean).join(', '));
  dado('Relator:', `${relator || BRANCO}${nomeado ? `, nomeado em ${dataCurta(nomeado)}` : ''}`);
  dado('Prazo:', `${prazo ? dataCurta(prazo) : BRANCO}${prorrogacao ? `, prorrogado até ${dataCurta(prorrogacao.ate)}, conforme justificativa de ${dataCurta(prorrogacao.data)}` : ''}`);
  f.y -= 6;

  for (const [titulo, texto] of [['1 Relatório', parecer.relatorio], ['2 Fundamentação', parecer.fundamentacao]]) {
    f.secao(titulo);
    if (texto) f.paragrafo(texto);
    else pautas(f, 6);
  }
  f.secao('3 Conclusão');
  const opcao = (sim, texto) => f.paragrafo(`${marca(sim)} ${texto}`, { alinhar: 'esquerda', margem: RECUO, entrelinha: 15, depois: 1 });
  opcao(parecer.conclusao === 'procedente', 'Procedente');
  opcao(parecer.conclusao === 'improcedente', 'Improcedente, com sugestão de arquivamento (Regimento, Art. 16, § 3º)');
  f.y -= 10;
  const tem = (k) => parecer.penas.includes(k);
  f.caber(120);
  f.paragrafo('Penalidade sugerida, se procedente (Regimento, Art. 22):', { fonte: f.forte, alinhar: 'esquerda', depois: 2 });
  for (const [k, texto] of [
    ['advertencia', 'Advertência formal'],
    ['multa', `Multa de ${tem('multa') && parecer.multa ? parecer.multa : '____'} contribuições sociais (até 12)`],
    ['suspensao', `Suspensão temporária do quadro de associados por ${tem('suspensao') && parecer.suspensao ? parecer.suspensao : '____________'}`],
    ['afastamento', `Afastamento do quadro de associados por ${tem('afastamento') && parecer.afastamento ? `${parecer.afastamento} anos` : '____________'} (mínimo de 2 anos)`],
    ['exclusao', 'Exclusão definitiva do quadro de associados'],
    ['susep', 'Envio de cópia do processo à SUSEP'],
  ]) opcao(tem(k), texto);
  f.y -= 10;
  f.caber(150); // a justificativa leva a data e a assinatura junto: assinatura não fica sozinha
  f.paragrafo(parecer.justificativa || (parecer.conclusao === 'improcedente' ? 'não se aplica.' : BRANCO), { rotulo: 'Justificativa da penalidade:' });
  data(f, parecer.data);
  f.assinaturas([[relator || 'Relator', 'Relator do Comitê de Ética do SINCOR-GO']]);
  return f.fechar(`Parecer do Relator ${processo.numero} - Comitê de Ética Sincor-GO`, `Sincor-GO  ·  ${processo.numero}  ·  parecer confidencial`);
}
