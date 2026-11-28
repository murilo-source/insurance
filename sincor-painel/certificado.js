// Certificado de participação em PDF (A4 deitado), com a logo do Sincor-GO.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { quandoPorExtenso } from './datas.js';

const LOGO = fileURLToPath(new URL('./public/marca/sincor-go-40-anos.png', import.meta.url));
const AZUL = rgb(0, 0.18, 0.365);
const OURO = rgb(0.827, 0.663, 0.31);
const TINTA = rgb(0.055, 0.086, 0.133);
const SUAVE = rgb(0.35, 0.4, 0.47);

// A fonte padrão do PDF cobre os acentos do português; outros símbolos saem do texto.
const limpar = (v) => String(v ?? '').normalize('NFC').replace(/[^\x20-\x7E -ÿ–—‘’“”]/g, '').trim();

function quebrar(texto, fonte, corpo, largura) {
  const linhas = [];
  let atual = '';
  for (const palavra of texto.split(/\s+/)) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (atual && fonte.widthOfTextAtSize(tentativa, corpo) > largura) {
      linhas.push(atual);
      atual = palavra;
    } else atual = tentativa;
  }
  if (atual) linhas.push(atual);
  return linhas;
}

// dados: { nome, evento, quando, local, horas, assinante, cargo }
export async function gerarCertificado(dados) {
  const pdf = await PDFDocument.create();
  const pagina = pdf.addPage([841.89, 595.28]);
  const { width: L, height: A } = pagina.getSize();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const forte = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(await readFile(LOGO));

  pagina.drawRectangle({ x: 0, y: A - 150, width: L, height: 150, color: AZUL });
  pagina.drawRectangle({ x: 0, y: A - 156, width: L, height: 6, color: OURO });
  const larguraLogo = 300;
  const alturaLogo = (larguraLogo * logo.height) / logo.width;
  pagina.drawImage(logo, { x: (L - larguraLogo) / 2, y: A - 75 - alturaLogo / 2, width: larguraLogo, height: alturaLogo });

  const centro = (texto, y, fonte, corpo, cor = TINTA) =>
    pagina.drawText(texto, { x: (L - fonte.widthOfTextAtSize(texto, corpo)) / 2, y, size: corpo, font: fonte, color: cor });

  centro('CERTIFICADO DE PARTICIPAÇÃO', A - 212, forte, 24, AZUL);
  centro('Certificamos que', A - 252, normal, 14, SUAVE);

  const nome = limpar(dados.nome) || 'Participante';
  let corpoNome = 32;
  while (corpoNome > 18 && forte.widthOfTextAtSize(nome, corpoNome) > L - 140) corpoNome -= 1;
  centro(nome, A - 298, forte, corpoNome);
  pagina.drawRectangle({ x: L / 2 - 110, y: A - 314, width: 220, height: 1.5, color: OURO });

  const quando = quandoPorExtenso(String(dados.quando || '').slice(0, 10));
  const frase = limpar(
    `participou do evento “${dados.evento}”, promovido pelo Sincor-GO`
    + `${quando ? `, realizado em ${quando.charAt(0).toLowerCase()}${quando.slice(1)}` : ''}`
    + `${dados.local ? `, no local ${dados.local}` : ''}`
    + `${dados.horas ? `, com carga horária de ${dados.horas} hora(s)` : ''}.`,
  );
  quebrar(frase, normal, 15, L - 200).slice(0, 5).forEach((linha, i) => centro(linha, A - 348 - i * 23, normal, 15));

  if (dados.assinante) {
    pagina.drawRectangle({ x: L / 2 - 130, y: 104, width: 260, height: 0.8, color: TINTA });
    centro(limpar(dados.assinante), 87, forte, 12);
    if (dados.cargo) centro(limpar(dados.cargo), 71, normal, 10.5, SUAVE);
  }
  centro('Sindicato dos Corretores de Seguros de Goiás', 34, normal, 10, SUAVE);
  pagina.drawRectangle({ x: 0, y: 0, width: L, height: 12, color: AZUL });

  pdf.setTitle(limpar(`Certificado - ${nome}`));
  pdf.setAuthor('Sincor-GO');
  return Buffer.from(await pdf.save());
}
