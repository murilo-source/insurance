// A folha dos documentos do Comitê no padrão ABNT: A4, margens de 3 cm (esquerda e topo) e 2 cm (direita e pé),
// fonte Times 12, entrelinha 1,5, recuo de 1,25 cm no parágrafo, texto justificado e página numerada no alto à direita.
import { PDFDocument, StandardFonts, rgb, degrees, setWordSpacing } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
export const AZUL = rgb(0, 0.18, 0.365);
export const OURO = rgb(0.827, 0.663, 0.31);
export const TINTA = rgb(0.08, 0.125, 0.18);
export const SUAVE = rgb(0.365, 0.42, 0.486);
export const CM = 72 / 2.54;
export const LARGURA = 595.28;
const ALTURA = 841.89;
export const ESQUERDA = 3 * CM;
export const DIREITA = 2 * CM;
const PE = 2 * CM;
export const UTIL = LARGURA - ESQUERDA - DIREITA;
export const RECUO = 1.25 * CM;
export const CORPO = 12;
export const ENTRELINHA = 18; // 1,5 para o corpo 12

// As fontes padrão do PDF só têm o alfabeto latino: o que não couber vira "?".
export const limpar = (t) => String(t ?? '').normalize('NFC').replace(/\t/g, '    ')
  .replace(/[^\x20-\x7E\xA0-\xFF–—‘’“”•…€\n]/g, '?');

// Largura do texto como ele é desenhado: letra por letra. A medida pronta da biblioteca desconta o ajuste entre
// pares de letras (kerning), que o desenho não aplica, e a linha justificada passaria da margem.
const larguras = new WeakMap();
export function largo(fonte, texto, corpo) {
  let tabela = larguras.get(fonte);
  if (!tabela) larguras.set(fonte, tabela = new Map());
  let soma = 0;
  for (const letra of texto) {
    if (!tabela.has(letra)) tabela.set(letra, fonte.widthOfTextAtSize(letra, 1000));
    soma += tabela.get(letra);
  }
  return (soma * corpo) / 1000;
}

// Quebra um parágrafo em linhas; a primeira pode ser mais curta (recuo ou rótulo). Palavra maior que a linha é cortada.
function compor(paragrafo, fonte, corpo, primeira, demais) {
  const medir = (t) => largo(fonte, t, corpo);
  const linhas = [];
  let atual = [];
  let largura = primeira;
  const virar = () => { linhas.push(atual); atual = []; largura = demais; };
  for (let palavra of paragrafo.split(' ').filter(Boolean)) {
    if (atual.length && medir(`${atual.join(' ')} ${palavra}`) > largura) virar();
    while (!atual.length && medir(palavra) > largura && palavra.length > 1) {
      let corte = palavra.length - 1;
      while (corte > 1 && medir(palavra.slice(0, corte)) > largura) corte--;
      atual = [palavra.slice(0, corte)];
      palavra = palavra.slice(corte);
      virar();
      if (atual.length) break;
    }
    atual.push(palavra);
  }
  linhas.push(atual);
  return linhas.map((p) => p.join(' '));
}

export const quebrar = (texto, fonte, corpo, largura) => limpar(texto).split('\n').flatMap((p) => compor(p, fonte, corpo, largura, largura));

// A mesma folha serve a outros documentos do portal, trocando o que vai escrito na faixa.
export async function folhasDoComite(numero, { marca, marcaCorpo = 46, cabecalho = `Comitê de Ética  ·  ${numero}`, sigilo = 'DOCUMENTO CONFIDENCIAL' } = {}) {
  const pdf = await PDFDocument.create();
  const fontes = {
    normal: await pdf.embedFont(StandardFonts.TimesRoman),
    forte: await pdf.embedFont(StandardFonts.TimesRomanBold),
    sem: await pdf.embedFont(StandardFonts.Helvetica),
    semForte: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  };
  const { normal, forte, sem, semForte } = fontes;
  // O logo do sindicato é branco e dourado: vai sobre uma faixa azul, dentro da margem de cima.
  const logo = await pdf.embedPng(await readFile(path.join(RAIZ, 'public/marca/sincor-go.png')));

  const f = { pdf, ...fontes, pagina: null, y: 0 };
  f.nova = () => {
    f.pagina = pdf.addPage([LARGURA, ALTURA]);
    f.pagina.drawRectangle({ x: 0, y: ALTURA - 66, width: LARGURA, height: 66, color: AZUL });
    f.pagina.drawRectangle({ x: 0, y: ALTURA - 68.5, width: LARGURA, height: 2.5, color: OURO });
    f.pagina.drawImage(logo, { x: ESQUERDA, y: ALTURA - 54, width: (40 * logo.width) / logo.height, height: 40 });
    const titulo = limpar(cabecalho);
    f.pagina.drawText(titulo, { x: LARGURA - DIREITA - semForte.widthOfTextAtSize(titulo, 11), y: ALTURA - 32, size: 11, font: semForte, color: rgb(1, 1, 1) });
    f.pagina.drawText(sigilo, { x: LARGURA - DIREITA - sem.widthOfTextAtSize(sigilo, 8), y: ALTURA - 48, size: 8, font: sem, color: OURO });
    if (marca) f.pagina.drawText(marca, { x: 120, y: 230, size: marcaCorpo, font: semForte, color: SUAVE, opacity: 0.1, rotate: degrees(45) });
    f.y = ALTURA - 3 * CM - 14;
  };
  f.caber = (altura) => { if (f.y - altura < PE) f.nova(); };

  // Uma linha solta, alinhada dentro da área de texto.
  f.linha = (texto, { fonte = normal, corpo = CORPO, cor = TINTA, x = ESQUERDA, largura = UTIL, alinhar = 'esquerda', y = f.y } = {}) => {
    const t = limpar(texto);
    const sobra = largura - largo(fonte, t, corpo);
    f.pagina.drawText(t, { x: x + (alinhar === 'direita' ? sobra : alinhar === 'centro' ? sobra / 2 : 0), y, size: corpo, font: fonte, color: cor });
  };

  // Parágrafos (separados por quebra de linha). "justificado" é o padrão; "rotulo" abre o primeiro em negrito.
  f.paragrafo = (texto, { fonte = normal, corpo = CORPO, cor = TINTA, alinhar = 'justificado', recuo = alinhar === 'justificado' ? RECUO : 0, margem = 0, largura = UTIL - margem, entrelinha = corpo * 1.5, depois = 6, rotulo = '' } = {}) => {
    const x = ESQUERDA + margem;
    limpar(texto).split('\n').forEach((paragrafo, i) => {
      if (!paragrafo.trim() && !(i === 0 && rotulo)) { f.y -= entrelinha / 2; return; }
      const nome = i === 0 && rotulo ? limpar(`${rotulo} `) : '';
      const ocupado = recuo + (nome ? largo(forte, nome, corpo) : 0);
      const linhas = compor(paragrafo, fonte, corpo, largura - ocupado, largura);
      linhas.forEach((linha, n) => {
        f.caber(entrelinha);
        const inicio = n === 0 ? ocupado : 0;
        if (n === 0 && nome) f.pagina.drawText(nome, { x: x + recuo, y: f.y, size: corpo, font: forte, color: cor });
        const sobra = largura - inicio - largo(fonte, linha, corpo);
        const vaos = linha.split(' ').length - 1;
        // Justifica todas as linhas menos a última; linha com pouca coisa fica à esquerda para não abrir buracos.
        const esticar = alinhar === 'justificado' && n < linhas.length - 1 && vaos > 0 && sobra / vaos < corpo * 1.4 ? sobra / vaos : 0;
        const desvio = alinhar === 'direita' ? sobra : alinhar === 'centro' ? sobra / 2 : 0;
        if (esticar) f.pagina.pushOperators(setWordSpacing(esticar));
        if (linha) f.pagina.drawText(linha, { x: x + inicio + desvio, y: f.y, size: corpo, font: fonte, color: cor });
        if (esticar) f.pagina.pushOperators(setWordSpacing(0));
        f.y -= entrelinha;
      });
      f.y -= depois;
    });
  };
  // Título do documento: centralizado, em maiúsculas e negrito. O que vem depois do travessão vai para a linha de baixo.
  f.titulo = (texto, { depois = 18 } = {}) => {
    for (const parte of texto.toLocaleUpperCase('pt-BR').split(' — ')) f.paragrafo(parte, { fonte: forte, alinhar: 'centro', entrelinha: 16, depois: 0 });
    f.y -= depois;
  };
  // Seção numerada (NBR 6024): número, espaço e o nome em maiúsculas.
  f.secao = (texto) => {
    f.y -= 6;
    f.caber(60); // o título não fica sozinho no pé da folha
    f.paragrafo(texto.toLocaleUpperCase('pt-BR'), { fonte: forte, alinhar: 'esquerda', depois: 6 });
  };

  // Assinaturas centralizadas; com muita gente, duas por linha para caber na mesma folha.
  f.assinaturas = (pessoas, { espaco = 34 } = {}) => {
    const colunas = pessoas.length === 1 ? 1 : pessoas.length > 5 || pessoas.every((p) => p.length > 1) ? 2 : 1;
    const largura = colunas === 2 ? (UTIL - 24) / 2 : 270;
    const recuo = colunas === 2 ? 0 : (UTIL - largura) / 2;
    for (let i = 0; i < pessoas.length; i += colunas) {
      const grupo = pessoas.slice(i, i + colunas).map(([nome, cargo]) => [...quebrar(nome, normal, 11, largura), ...(cargo ? quebrar(cargo, normal, 10, largura).map((t) => ({ t })) : [])]);
      const altura = espaco + 14 + Math.max(...grupo.map((l) => l.length)) * 13;
      f.caber(altura);
      grupo.forEach((linhas, c) => {
        const x = ESQUERDA + recuo + c * (largura + 24);
        f.pagina.drawRectangle({ x, y: f.y - espaco, width: largura, height: 0.8, color: TINTA });
        linhas.forEach((l, n) => f.linha(l.t ?? l, { corpo: l.t === undefined ? 11 : 10, x, largura, alinhar: 'centro', y: f.y - espaco - 13 - n * 13 }));
      });
      f.y -= altura;
    }
  };

  // Número da folha no alto à direita (quando há mais de uma) e identificação no pé. Entrega o arquivo.
  f.fechar = async (titulo, rodape) => {
    const paginas = pdf.getPages();
    paginas.forEach((p, i) => {
      if (paginas.length > 1) p.drawText(String(i + 1), { x: LARGURA - DIREITA - normal.widthOfTextAtSize(String(i + 1), 10), y: ALTURA - 82, size: 10, font: normal, color: TINTA });
      const linha = limpar(rodape);
      p.drawText(linha, { x: ESQUERDA + (UTIL - sem.widthOfTextAtSize(linha, 8)) / 2, y: 30, size: 8, font: sem, color: SUAVE });
    });
    pdf.setTitle(limpar(titulo));
    pdf.setAuthor('Sincor-GO');
    return Buffer.from(await pdf.save());
  };
  f.nova();
  return f;
}
