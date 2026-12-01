// A ata em PDF: texto, quadro de assinaturas e o código que permite conferir se algo mudou.
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FUNCOES } from './comite-regras.js';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
export const AZUL = rgb(0, 0.18, 0.365);
export const OURO = rgb(0.827, 0.663, 0.31);
export const TINTA = rgb(0.08, 0.125, 0.18);
export const SUAVE = rgb(0.365, 0.42, 0.486);
export const LARGURA = 595.28;
const ALTURA = 841.89;
export const MARGEM = 62;
export const UTIL = LARGURA - MARGEM * 2;

// As fontes padrão do PDF só têm o alfabeto latino: o que não couber vira "?".
export const limpar = (t) => String(t ?? '').normalize('NFC').replace(/\t/g, '    ')
  .replace(/[^\x20-\x7E\xA0-\xFF–—‘’“”•…€\n]/g, '?');

export function quebrar(texto, fonte, corpo, largura) {
  const linhas = [];
  for (const paragrafo of limpar(texto).split('\n')) {
    let atual = '';
    for (let palavra of paragrafo.split(' ')) {
      while (fonte.widthOfTextAtSize(palavra, corpo) > largura) {
        let corte = palavra.length - 1;
        while (corte > 1 && fonte.widthOfTextAtSize(palavra.slice(0, corte), corpo) > largura) corte--;
        if (atual) { linhas.push(atual); atual = ''; }
        linhas.push(palavra.slice(0, corte));
        palavra = palavra.slice(corte);
      }
      const junto = atual ? `${atual} ${palavra}` : palavra;
      if (fonte.widthOfTextAtSize(junto, corpo) <= largura) atual = junto;
      else { linhas.push(atual); atual = palavra; }
    }
    linhas.push(atual);
  }
  return linhas;
}

const quandoAssinou = (v) => new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' });

// Folha do Comitê (faixa com o logo, marca de sigilo e rodapé numerado), usada na ata e no relatório.
export async function folhasDoComite(numero, { marca, marcaCorpo = 46 } = {}) {
  const pdf = await PDFDocument.create();
  const fontes = {
    normal: await pdf.embedFont(StandardFonts.TimesRoman),
    forte: await pdf.embedFont(StandardFonts.TimesRomanBold),
    sem: await pdf.embedFont(StandardFonts.Helvetica),
    semForte: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  };
  const { sem, semForte } = fontes;
  // O logo do sindicato é branco e dourado: vai sobre uma faixa azul.
  const logo = await pdf.embedPng(await readFile(path.join(RAIZ, 'public/marca/sincor-go.png')));

  const f = { pdf, ...fontes, pagina: null, y: 0 };
  f.nova = () => {
    f.pagina = pdf.addPage([LARGURA, ALTURA]);
    f.pagina.drawRectangle({ x: 0, y: ALTURA - 72, width: LARGURA, height: 72, color: AZUL });
    f.pagina.drawRectangle({ x: 0, y: ALTURA - 74.5, width: LARGURA, height: 2.5, color: OURO });
    f.pagina.drawImage(logo, { x: MARGEM, y: ALTURA - 61, width: (50 * logo.width) / logo.height / 1.2, height: 50 / 1.2 });
    const titulo = limpar(`Comitê de Ética  ·  ${numero}`);
    f.pagina.drawText(titulo, { x: LARGURA - MARGEM - semForte.widthOfTextAtSize(titulo, 11), y: ALTURA - 36, size: 11, font: semForte, color: rgb(1, 1, 1) });
    const sigilo = 'DOCUMENTO CONFIDENCIAL';
    f.pagina.drawText(sigilo, { x: LARGURA - MARGEM - sem.widthOfTextAtSize(sigilo, 8), y: ALTURA - 52, size: 8, font: sem, color: OURO });
    if (marca) f.pagina.drawText(marca, { x: 110, y: 230, size: marcaCorpo, font: semForte, color: SUAVE, opacity: 0.1, rotate: degrees(45) });
    f.y = ALTURA - 110;
  };
  f.caber = (altura) => { if (f.y - altura < 70) f.nova(); };
  // Põe o rodapé em todas as páginas e entrega o arquivo.
  f.fechar = async (titulo, rodape) => {
    const paginas = pdf.getPages();
    paginas.forEach((p, i) => {
      const linha = limpar(`${rodape}  ·  página ${i + 1} de ${paginas.length}`);
      p.drawText(linha, { x: (LARGURA - sem.widthOfTextAtSize(linha, 8)) / 2, y: 36, size: 8, font: sem, color: SUAVE });
    });
    pdf.setTitle(limpar(titulo));
    pdf.setAuthor('Sincor-GO');
    return Buffer.from(await pdf.save());
  };
  f.nova();
  return f;
}

export async function desenharAta({ ata, signatarios }) {
  const f = await folhasDoComite(ata.numero, ata.situacao === 'assinada' ? {}
    : { marca: ata.situacao === 'rascunho' ? 'MINUTA' : 'AGUARDA ASSINATURAS', marcaCorpo: ata.situacao === 'rascunho' ? 120 : 46 });
  const { normal, forte, sem, semForte, mono, caber } = f;

  const linhasTexto = limpar(ata.texto).split('\n');
  linhasTexto.forEach((paragrafo, i) => {
    const titulo = i === 0;
    const fonte = titulo ? forte : normal;
    const corpo = titulo ? 14 : 11.5;
    if (!paragrafo.trim()) { f.y -= 9; return; }
    for (const linha of quebrar(paragrafo, fonte, corpo, UTIL)) {
      caber(16);
      f.pagina.drawText(linha, { x: MARGEM, y: f.y, size: corpo, font: fonte, color: titulo ? AZUL : TINTA });
      f.y -= corpo * 1.45;
    }
    if (titulo) f.y -= 4;
  });

  if (ata.situacao !== 'rascunho') {
    f.y -= 18;
    caber(90);
    f.pagina.drawText('ASSINATURAS ELETRÔNICAS', { x: MARGEM, y: f.y, size: 10, font: semForte, color: AZUL });
    f.pagina.drawRectangle({ x: MARGEM, y: f.y - 6, width: UTIL, height: 1, color: OURO });
    f.y -= 26;
    for (const s of signatarios) {
      caber(44);
      f.pagina.drawText(limpar(s.nome), { x: MARGEM, y: f.y, size: 11, font: semForte, color: TINTA });
      f.pagina.drawText(limpar(FUNCOES[s.funcao] || s.funcao), { x: MARGEM, y: f.y - 13, size: 9, font: sem, color: SUAVE });
      const estado = s.assinado_em ? `Assinou em ${quandoAssinou(s.assinado_em)}` : 'Ainda não assinou';
      f.pagina.drawText(limpar(estado), { x: LARGURA - MARGEM - sem.widthOfTextAtSize(estado, 9.5), y: f.y, size: 9.5, font: sem, color: s.assinado_em ? TINTA : SUAVE });
      f.y -= 34;
    }
    caber(70);
    f.y -= 4;
    for (const linha of quebrar('Assinatura eletrônica registrada no portal do Sincor-GO: cada signatário entrou com o próprio usuário e repetiu a senha. Não é assinatura com certificado ICP-Brasil. Código de conferência do conteúdo (SHA-256):', sem, 8.5, UTIL)) {
      f.pagina.drawText(linha, { x: MARGEM, y: f.y, size: 8.5, font: sem, color: SUAVE });
      f.y -= 12;
    }
    f.pagina.drawText(ata.hash || '', { x: MARGEM, y: f.y - 2, size: 8.5, font: mono, color: TINTA });
  }

  return f.fechar(`${ata.numero} - Comitê de Ética Sincor-GO`, `Sincor-GO  ·  ${ata.numero}`);
}
