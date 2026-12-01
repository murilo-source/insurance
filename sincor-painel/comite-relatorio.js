// Relatório da votação de um pedido de filiação: o PDF que vai à Diretoria para anexar ao processo.
import { rgb } from 'pdf-lib';
import { folhasDoComite, limpar, quebrar, AZUL, OURO, TINTA, SUAVE, LARGURA, MARGEM, UTIL } from './comite-ata.js';
import { dataCurta, dataLonga } from './comite-regras.js';

const VERDE = rgb(0.08, 0.5, 0.29);
const VERMELHO = rgb(0.7, 0.15, 0.12);
const FUNDO = rgb(0.953, 0.961, 0.973);

const naHora = (v) => new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
export const resultadoDaVotacao = ({ sim, nao }) => (sim > nao ? 'A maioria dos votos aprova o pedido.' : nao > sim ? 'A maioria dos votos não aprova o pedido.'
  : sim ? 'Empate entre os votos a favor e contra o pedido.' : 'Não houve voto a favor nem contra o pedido.');

export async function desenharRelatorio({ demanda, documentos, votos, naoVotaram, votacao, efetivos, assinam, geradoPor }) {
  const f = await folhasDoComite(demanda.numero);
  const { normal, sem, semForte } = f;

  // Escreve um parágrafo quebrando linhas e páginas.
  const escrever = (texto, { fonte = normal, corpo = 11, cor = TINTA, recuo = 0, largura = UTIL - recuo, depois = 0 } = {}) => {
    for (const linha of quebrar(texto, fonte, corpo, largura)) {
      f.caber(corpo * 1.5);
      f.pagina.drawText(linha, { x: MARGEM + recuo, y: f.y, size: corpo, font: fonte, color: cor });
      f.y -= corpo * 1.42;
    }
    f.y -= depois;
  };
  const aDireita = (texto, y, { fonte = semForte, corpo = 10, cor = TINTA } = {}) => {
    const t = limpar(texto);
    f.pagina.drawText(t, { x: LARGURA - MARGEM - fonte.widthOfTextAtSize(t, corpo), y, size: corpo, font: fonte, color: cor });
  };
  const secao = (titulo) => {
    f.y -= 12;
    f.caber(70); // o título não fica sozinho no pé da página
    f.pagina.drawText(limpar(titulo.toUpperCase()), { x: MARGEM, y: f.y, size: 10, font: semForte, color: AZUL });
    f.pagina.drawRectangle({ x: MARGEM, y: f.y - 6, width: UTIL, height: 1, color: OURO });
    f.y -= 24;
  };

  escrever('Relatório do pedido de filiação', { fonte: semForte, corpo: 17, cor: AZUL });
  escrever('À Diretoria do SINCOR-GO, para anexar ao processo do pedido de filiação.', { fonte: sem, corpo: 10, cor: SUAVE, depois: 12 });

  // Quadro com o resultado, logo no começo.
  const { sim, nao, abstencao } = votacao.apuracao;
  const linhas = [
    ...quebrar(resultadoDaVotacao(votacao.apuracao), semForte, 13, UTIL - 36).map((t) => ({ t, fonte: semForte, corpo: 13, cor: TINTA })),
    { t: `${plural(sim, 'aprova', 'aprovam')}  ·  ${plural(nao, 'não aprova', 'não aprovam')}  ·  ${plural(abstencao, 'abstenção', 'abstenções')}`, fonte: sem, corpo: 10.5, cor: TINTA },
    { t: demanda.parecer ? `Parecer do Comitê: ${demanda.parecer_nome}, em ${dataCurta(demanda.concluida_em)}.` : 'Parecer do Comitê: ainda não registrado.', fonte: semForte, corpo: 10.5, cor: AZUL },
  ];
  const altura = linhas.reduce((s, l) => s + l.corpo * 1.6, 0) + 16;
  f.caber(altura);
  f.pagina.drawRectangle({ x: MARGEM, y: f.y - altura + 14, width: UTIL, height: altura, color: FUNDO });
  f.pagina.drawRectangle({ x: MARGEM, y: f.y - altura + 14, width: 4, height: altura, color: sim > nao ? VERDE : nao > sim ? VERMELHO : OURO });
  f.y -= 6;
  for (const l of linhas) {
    f.pagina.drawText(limpar(l.t), { x: MARGEM + 18, y: f.y, size: l.corpo, font: l.fonte, color: l.cor });
    f.y -= l.corpo * 1.6;
  }
  f.y -= 10;
  if (demanda.situacao === 'cancelada') escrever('Atenção: esta demanda foi cancelada.', { fonte: semForte, cor: VERMELHO });

  secao('O pedido');
  for (const [rotulo, valor] of [
    ['Demanda', demanda.numero], ['Pedido por', demanda.solicitante], ['Assunto', demanda.assunto], ['Recebido em', dataCurta(demanda.recebida_em)],
    ['Responsável', demanda.responsavel || 'Não definido'],
  ]) {
    f.caber(16);
    f.pagina.drawText(rotulo, { x: MARGEM, y: f.y, size: 10, font: sem, color: SUAVE });
    escrever(valor, { recuo: 92 });
  }
  if (demanda.descricao) { f.y -= 4; escrever(demanda.descricao); }

  secao('Documentos analisados');
  if (!documentos.length) escrever('Nenhum documento anexado.');
  documentos.forEach((d, i) => {
    const situacao = d.depois ? 'Anexado depois da votação' : d.analise === 'ok' ? 'Está certo' : d.analise === 'pendencia' ? 'Com pendência' : 'Não analisado';
    f.caber(48);
    aDireita(situacao, f.y, { cor: d.depois ? SUAVE : d.analise === 'ok' ? VERDE : d.analise === 'pendencia' ? VERMELHO : SUAVE });
    escrever(`${i + 1}. ${d.nome}`, { fonte: semForte, corpo: 10.5, largura: UTIL - 150 });
    if (d.analise_obs) escrever(d.analise_obs, { corpo: 10.5, recuo: 14 });
    escrever([d.analisado_por && `Analisado por ${d.analisado_por} em ${naHora(d.analisado_em)}`, `código do arquivo ${d.sha256.slice(0, 16)}`].filter(Boolean).join('  ·  '),
      { fonte: sem, corpo: 8.5, cor: SUAVE, recuo: 14, depois: 6 });
  });

  secao('Votação');
  escrever([votacao.aberta && `Aberta em ${naHora(votacao.aberta)}`, `encerrada em ${naHora(votacao.encerrada)}`].filter(Boolean).join('  ·  '), { fonte: sem, corpo: 10 });
  escrever(`${plural(votos.length, 'voto', 'votos')} de ${votos.length + naoVotaram.length} membros com direito a voto  ·  membros efetivos que votaram: ${efetivos}`,
    { fonte: sem, corpo: 10, depois: 10 });
  for (const v of votos) {
    f.caber(46);
    aDireita(v.voto_nome, f.y, { cor: v.voto === 'sim' ? VERDE : v.voto === 'nao' ? VERMELHO : SUAVE });
    escrever(v.nome, { fonte: semForte, corpo: 10.5, largura: UTIL - 100 });
    escrever(`${v.funcao_nome}  ·  votou em ${naHora(v.votado_em)}`, { fonte: sem, corpo: 8.5, cor: SUAVE });
    if (v.comentario) escrever(`${v.voto === 'nao' ? 'Motivo' : 'Observação'}: ${v.comentario}`, { corpo: 10.5, recuo: 14 });
    f.y -= 7;
  }
  if (!votos.length) escrever('Nenhum voto registrado.');
  if (naoVotaram.length) escrever(`Não votaram: ${naoVotaram.map((x) => `${x.nome} (${x.funcao_nome})`).join('; ')}.`, { fonte: sem, corpo: 9.5, cor: SUAVE });
  escrever('Votação aberta, registrada no portal do Sincor-GO: cada membro votou com o próprio acesso.', { fonte: sem, corpo: 8.5, cor: SUAVE, depois: 4 });

  if (demanda.parecer) {
    secao('Parecer do Comitê');
    escrever(`${demanda.parecer_nome}  ·  ${dataCurta(demanda.concluida_em)}${demanda.parecer_por ? `  ·  registrado por ${demanda.parecer_por}` : ''}`, { fonte: semForte, corpo: 10.5, depois: 4 });
    escrever(demanda.parecer_texto || '');
  }

  // Assinaturas à mão (ou pelo gov.br) e o recibo da Diretoria, sempre juntos na mesma página.
  f.y -= 12;
  f.caber(150);
  escrever(`Goiânia, ${dataLonga(votacao.hoje)}.`, { depois: 38 });
  const meio = (UTIL - 30) / 2;
  assinam.forEach((a, i) => {
    const x = MARGEM + i * (meio + 30);
    f.pagina.drawRectangle({ x, y: f.y + 12, width: meio, height: 0.8, color: TINTA });
    if (a.nome) f.pagina.drawText(limpar(a.nome), { x, y: f.y, size: 10, font: semForte, color: TINTA });
    f.pagina.drawText(limpar(`${a.funcao_nome} do Comitê de Ética`), { x, y: f.y - 13, size: 9, font: sem, color: SUAVE });
  });
  f.y -= 52;
  escrever('Recebido pela Diretoria em ____/____/________   por _______________________________________', { fonte: sem, corpo: 10 });

  return f.fechar(`Relatório ${demanda.numero} - Comitê de Ética Sincor-GO`,
    `Sincor-GO  ·  ${demanda.numero}  ·  gerado em ${naHora(new Date())} por ${geradoPor}`);
}
