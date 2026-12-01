// Relatório da votação de um pedido de filiação: o PDF que vai à Diretoria para anexar ao processo.
import { rgb } from 'pdf-lib';
import { folhasDoComite, limpar, quebrar, AZUL, OURO, TINTA, SUAVE, ESQUERDA, UTIL } from './comite-folha.js';
import { dataCurta, dataLonga } from './comite-regras.js';

const VERDE = rgb(0.08, 0.5, 0.29);
const VERMELHO = rgb(0.7, 0.15, 0.12);
const FUNDO = rgb(0.953, 0.961, 0.973);

const naHora = (v) => new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const documentoEscrito = (d) => (!d ? '' : d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'));
export const resultadoDaVotacao = ({ sim, nao }) => (sim > nao ? 'A maioria dos votos aprova o pedido.' : nao > sim ? 'A maioria dos votos não aprova o pedido.'
  : sim ? 'Empate entre os votos a favor e contra o pedido.' : 'Não houve voto a favor nem contra o pedido.');

export async function desenharRelatorio({ demanda, documentos, votos, naoVotaram, votacao, efetivos, assinam, geradoPor }) {
  const f = await folhasDoComite(demanda.numero);
  const { normal, forte } = f;
  // Texto corrido (justificado) e linhas de lista (à esquerda, entrelinha simples).
  const corrido = (texto, opcoes = {}) => f.paragrafo(texto, opcoes);
  const item = (texto, opcoes = {}) => f.paragrafo(texto, { alinhar: 'esquerda', entrelinha: 15, depois: 0, ...opcoes });
  const nota = (texto, opcoes = {}) => item(texto, { corpo: 10, entrelinha: 12.5, cor: SUAVE, ...opcoes });

  f.titulo('Relatório do pedido de filiação', { depois: 6 });
  item('À Diretoria do SINCOR-GO, para anexar ao processo do pedido de filiação.', { alinhar: 'centro', depois: 12 });

  // Quadro com o resultado, logo no começo.
  const { sim, nao, abstencao } = votacao.apuracao;
  const linhas = [
    ...quebrar(resultadoDaVotacao(votacao.apuracao), forte, 13, UTIL - 36).map((t) => ({ t, fonte: forte, corpo: 13, cor: TINTA })),
    { t: `${plural(sim, 'aprova', 'aprovam')}  ·  ${plural(nao, 'não aprova', 'não aprovam')}  ·  ${plural(abstencao, 'abstenção', 'abstenções')}`, fonte: normal, corpo: 12, cor: TINTA },
    { t: demanda.parecer ? `Parecer do Comitê: ${demanda.parecer_nome}, em ${dataCurta(demanda.concluida_em)}.` : 'Parecer do Comitê: ainda não registrado.', fonte: forte, corpo: 12, cor: AZUL },
  ];
  const altura = linhas.reduce((s, l) => s + l.corpo * 1.5, 0) + 16;
  f.caber(altura);
  f.pagina.drawRectangle({ x: ESQUERDA, y: f.y - altura + 14, width: UTIL, height: altura, color: FUNDO });
  f.pagina.drawRectangle({ x: ESQUERDA, y: f.y - altura + 14, width: 4, height: altura, color: sim > nao ? VERDE : nao > sim ? VERMELHO : OURO });
  f.y -= 6;
  for (const l of linhas) {
    f.linha(l.t, { x: ESQUERDA + 18, largura: UTIL - 36, fonte: l.fonte, corpo: l.corpo, cor: l.cor });
    f.y -= l.corpo * 1.5;
  }
  f.y -= 12;
  if (demanda.situacao === 'cancelada') item('Atenção: esta demanda foi cancelada.', { fonte: forte, cor: VERMELHO, depois: 6 });

  f.secao('1 O pedido');
  const r = demanda.receita;
  for (const [rotulo, valor] of [
    ['Demanda', demanda.numero], ['Pedido por', demanda.solicitante],
    [demanda.documento?.length === 14 ? 'CNPJ' : 'CPF', documentoEscrito(demanda.documento)],
    ['Razão social', r?.razao_social], ['Situação', r && `${r.situacao || 'Não informada'} na Receita Federal, em ${naHora(r.consultado_em)}`],
    ['Endereço', r?.endereco], ['Atividade', r?.atividade],
    ['Assunto', demanda.assunto], ['Recebido em', dataCurta(demanda.recebida_em)], ['Responsável', demanda.responsavel || 'Não definido'],
  ].filter(([, valor]) => valor)) {
    f.caber(18);
    f.linha(rotulo, { fonte: forte, corpo: 11 });
    item(valor, { margem: 96, corpo: 11, entrelinha: 15 });
  }
  if (demanda.descricao) { f.y -= 6; corrido(demanda.descricao); }

  f.secao('2 Documentos analisados');
  if (!documentos.length) item('Nenhum documento anexado.');
  documentos.forEach((d, i) => {
    const situacao = d.depois ? 'Anexado depois da votação' : d.analise === 'ok' ? 'Está certo' : d.analise === 'pendencia' ? 'Com pendência' : 'Não analisado';
    f.caber(50);
    f.linha(situacao, { fonte: forte, corpo: 11, alinhar: 'direita', cor: d.depois ? SUAVE : d.analise === 'ok' ? VERDE : d.analise === 'pendencia' ? VERMELHO : SUAVE });
    item(`${i + 1}. ${d.nome}`, { fonte: forte, largura: UTIL - 145 });
    if (d.analise_obs) corrido(d.analise_obs, { recuo: 0, margem: 16, depois: 0 });
    nota([d.analisado_por && `Analisado por ${d.analisado_por} em ${naHora(d.analisado_em)}`, `código do arquivo ${d.sha256.slice(0, 16)}`].filter(Boolean).join('  ·  '), { margem: 16, depois: 6 });
  });

  f.secao('3 Votação');
  corrido(`A votação foi ${votacao.aberta ? `aberta em ${naHora(votacao.aberta)} e ` : ''}encerrada em ${naHora(votacao.encerrada)}. Houve ${plural(votos.length, 'voto', 'votos')} de ${votos.length + naoVotaram.length} membros com direito a voto, dos quais ${efetivos} ${efetivos === 1 ? 'membro efetivo' : 'membros efetivos'}. A votação é aberta e foi registrada no portal do Sincor-GO: cada membro votou com o próprio acesso.`);
  for (const v of votos) {
    f.caber(46);
    f.linha(v.voto_nome, { fonte: forte, corpo: 11, alinhar: 'direita', cor: v.voto === 'sim' ? VERDE : v.voto === 'nao' ? VERMELHO : SUAVE });
    item(v.nome, { fonte: forte, largura: UTIL - 100 });
    nota(`${v.funcao_nome}  ·  votou em ${naHora(v.votado_em)}`);
    if (v.comentario) f.y -= 3;
    if (v.comentario) corrido(v.comentario, { rotulo: v.voto === 'nao' ? 'Motivo:' : 'Observação:', recuo: 0, margem: 16, depois: 0 });
    f.y -= 7;
  }
  if (!votos.length) item('Nenhum voto registrado.');
  if (naoVotaram.length) corrido(naoVotaram.map((x) => `${x.nome} (${x.funcao_nome})`).join('; ') + '.', { rotulo: 'Não votaram:', recuo: 0 });

  if (demanda.parecer) {
    f.secao('4 Parecer do Comitê');
    item(`${demanda.parecer_nome}  ·  ${dataCurta(demanda.concluida_em)}${demanda.parecer_por ? `  ·  registrado por ${demanda.parecer_por}` : ''}`, { fonte: forte, depois: 6 });
    corrido(demanda.parecer_texto || '');
  }

  // Assinaturas à mão (ou pelo gov.br) e o recibo da Diretoria, sempre juntos na mesma folha.
  f.caber(160);
  f.y -= 8;
  f.paragrafo(`Goiânia, ${dataLonga(votacao.hoje)}.`, { alinhar: 'direita', depois: 0 });
  f.assinaturas(assinam.map((a) => [a.nome || `${a.funcao_nome} do Comitê`, `${a.funcao_nome} do Comitê de Ética`]));
  f.y -= 18;
  item('Recebido pela Diretoria em ____/____/________   por __________________________________', { corpo: 11 });

  return f.fechar(`Relatório ${demanda.numero} - Comitê de Ética Sincor-GO`,
    `Sincor-GO  ·  ${demanda.numero}  ·  gerado em ${naHora(new Date())} por ${geradoPor}`);
}
