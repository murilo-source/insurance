// A ata em PDF: texto, quadro de assinaturas e o código que permite conferir se algo mudou.
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FUNCOES } from './comite-regras.js';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const AZUL = rgb(0, 0.18, 0.365);
const OURO = rgb(0.827, 0.663, 0.31);
const TINTA = rgb(0.08, 0.125, 0.18);
const SUAVE = rgb(0.365, 0.42, 0.486);
const LARGURA = 595.28;
const ALTURA = 841.89;
const MARGEM = 62;
const UTIL = LARGURA - MARGEM * 2;

// As fontes padrão do PDF só têm o alfabeto latino: o que não couber vira "?".
const limpar = (t) => String(t ?? '').normalize('NFC').replace(/\t/g, '    ')
  .replace(/[^\x20-\x7E\xA0-\xFF–—‘’“”•…€\n]/g, '?');

function quebrar(texto, fonte, corpo, largura) {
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

export async function desenharAta({ ata, signatarios }) {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.TimesRoman);
  const forte = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const sem = await pdf.embedFont(StandardFonts.Helvetica);
  const semForte = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  // O logo do sindicato é branco e dourado: vai sobre uma faixa azul.
  const logo = await pdf.embedPng(await readFile(path.join(RAIZ, 'public/marca/sincor-go.png')));

  let pagina;
  let y;
  const novaPagina = () => {
    pagina = pdf.addPage([LARGURA, ALTURA]);
    pagina.drawRectangle({ x: 0, y: ALTURA - 72, width: LARGURA, height: 72, color: AZUL });
    pagina.drawRectangle({ x: 0, y: ALTURA - 74.5, width: LARGURA, height: 2.5, color: OURO });
    pagina.drawImage(logo, { x: MARGEM, y: ALTURA - 61, width: (50 * logo.width) / logo.height / 1.2, height: 50 / 1.2 });
    const titulo = limpar(`Comitê de Ética  ·  ${ata.numero}`);
    pagina.drawText(titulo, { x: LARGURA - MARGEM - semForte.widthOfTextAtSize(titulo, 11), y: ALTURA - 36, size: 11, font: semForte, color: rgb(1, 1, 1) });
    const sigilo = 'DOCUMENTO CONFIDENCIAL';
    pagina.drawText(sigilo, { x: LARGURA - MARGEM - sem.widthOfTextAtSize(sigilo, 8), y: ALTURA - 52, size: 8, font: sem, color: OURO });
    if (ata.situacao !== 'assinada') {
      pagina.drawText(ata.situacao === 'rascunho' ? 'MINUTA' : 'AGUARDA ASSINATURAS', {
        x: 110, y: 230, size: ata.situacao === 'rascunho' ? 120 : 46, font: semForte, color: SUAVE, opacity: 0.1, rotate: degrees(45),
      });
    }
    y = ALTURA - 110;
  };
  const caber = (altura) => { if (y - altura < 70) novaPagina(); };
  novaPagina();

  const linhasTexto = limpar(ata.texto).split('\n');
  linhasTexto.forEach((paragrafo, i) => {
    const titulo = i === 0;
    const fonte = titulo ? forte : normal;
    const corpo = titulo ? 14 : 11.5;
    if (!paragrafo.trim()) { y -= 9; return; }
    for (const linha of quebrar(paragrafo, fonte, corpo, UTIL)) {
      caber(16);
      pagina.drawText(linha, { x: MARGEM, y, size: corpo, font: fonte, color: titulo ? AZUL : TINTA });
      y -= corpo * 1.45;
    }
    if (titulo) y -= 4;
  });

  if (ata.situacao !== 'rascunho') {
    y -= 18;
    caber(90);
    pagina.drawText('ASSINATURAS ELETRÔNICAS', { x: MARGEM, y, size: 10, font: semForte, color: AZUL });
    pagina.drawRectangle({ x: MARGEM, y: y - 6, width: UTIL, height: 1, color: OURO });
    y -= 26;
    for (const s of signatarios) {
      caber(44);
      pagina.drawText(limpar(s.nome), { x: MARGEM, y, size: 11, font: semForte, color: TINTA });
      pagina.drawText(limpar(FUNCOES[s.funcao] || s.funcao), { x: MARGEM, y: y - 13, size: 9, font: sem, color: SUAVE });
      const estado = s.assinado_em ? `Assinou em ${quandoAssinou(s.assinado_em)}` : 'Ainda não assinou';
      pagina.drawText(limpar(estado), { x: LARGURA - MARGEM - sem.widthOfTextAtSize(estado, 9.5), y, size: 9.5, font: sem, color: s.assinado_em ? TINTA : SUAVE });
      y -= 34;
    }
    caber(70);
    y -= 4;
    for (const linha of quebrar('Assinatura eletrônica registrada no portal do Sincor-GO: cada signatário entrou com o próprio usuário e repetiu a senha. Não é assinatura com certificado ICP-Brasil. Código de conferência do conteúdo (SHA-256):', sem, 8.5, UTIL)) {
      pagina.drawText(linha, { x: MARGEM, y, size: 8.5, font: sem, color: SUAVE });
      y -= 12;
    }
    pagina.drawText(ata.hash || '', { x: MARGEM, y: y - 2, size: 8.5, font: mono, color: TINTA });
  }

  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    const rodape = `Sincor-GO  ·  ${ata.numero}  ·  página ${i + 1} de ${paginas.length}`;
    p.drawText(limpar(rodape), { x: (LARGURA - sem.widthOfTextAtSize(limpar(rodape), 8)) / 2, y: 36, size: 8, font: sem, color: SUAVE });
  });
  pdf.setTitle(limpar(`${ata.numero} - Comitê de Ética Sincor-GO`));
  pdf.setAuthor('Sincor-GO');
  return Buffer.from(await pdf.save());
}
