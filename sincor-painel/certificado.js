// Certificado de participação em PDF (A4 deitado), com a marca do Sincor-GO e o logo do apoio.
// Um arquivo pode ter vários certificados (uma página por pessoa).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { q } from './db.js';
import { Erro } from './validar.js';
import { dataPorExtenso, horasDaProgramacao } from './datas.js';
import { lerAgradecimento } from './email-modelos.js';

const marca = (arquivo) => readFile(fileURLToPath(new URL(`./public/marca/${arquivo}`, import.meta.url)));
const AZUL = rgb(0, 0.18, 0.365);
const OURO = rgb(0.827, 0.663, 0.31);
const OURO_ESCURO = rgb(0.627, 0.478, 0.165);
const TINTA = rgb(0.055, 0.086, 0.133);
const SUAVE = rgb(0.4, 0.44, 0.52);

// A fonte padrão do PDF cobre os acentos do português; outros símbolos saem do texto.
const limpar = (v) => String(v ?? '').normalize('NFC').replace(/[^\x20-\x7E -ÿ–—‘’“”]/g, '').replace(/\s+/g, ' ').trim();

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

// dados: { nomes, evento, quando, local, horas, assinaturas: [{ nome, cargo }], apoio: Buffer PNG|JPG }
export async function desenharCertificados(dados) {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const forte = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serifa = await pdf.embedFont(StandardFonts.TimesRoman);
  const nomeFonte = await pdf.embedFont(StandardFonts.TimesRomanBoldItalic);
  const logo = await pdf.embedPng(await marca('sincor-go-40-anos.png'));
  const asa = await pdf.embedPng(await marca('asa.png'));
  let apoio = null;
  if (dados.apoio) {
    // Logo em formato que o PDF não aceita simplesmente fica de fora.
    apoio = await (dados.apoio[0] === 0x89 ? pdf.embedPng(dados.apoio) : pdf.embedJpg(dados.apoio)).catch(() => null);
  }

  for (const bruto of dados.nomes) {
    const pagina = pdf.addPage([841.89, 595.28]);
    const { width: L, height: A } = pagina.getSize();

    // Faixa azul à esquerda, com a borda em curva e um fio dourado, como no convite do sindicato.
    pagina.drawSvgPath(`M-2 -2 L238 -2 L238 0 C274 150 204 340 256 ${A} L256 ${A + 3} L-2 ${A + 3} Z`, { x: 0, y: A, color: AZUL });
    pagina.drawSvgPath(`M247 0 C283 150 213 340 265 ${A}`, { x: 0, y: A, borderColor: OURO, borderWidth: 2.4 });
    pagina.drawSvgPath(`M262 0 C292 170 232 330 272 ${A}`, { x: 0, y: A, borderColor: OURO, borderWidth: 0.6, borderOpacity: 0.55 });
    const larguraLogo = 188;
    pagina.drawImage(logo, { x: 22, y: A - 96, width: larguraLogo, height: (larguraLogo * logo.height) / logo.width });
    pagina.drawImage(asa, { x: 6, y: 26, width: 214, height: (214 * asa.height) / asa.width, opacity: 0.14 });

    const meio = 560;
    const larguraUtil = 470;
    const centro = (texto, y, fonte, corpo, cor = TINTA, cx = meio) =>
      pagina.drawText(texto, { x: cx - fonte.widthOfTextAtSize(texto, corpo) / 2, y, size: corpo, font: fonte, color: cor });
    // Texto com as letras espaçadas.
    const espacado = (texto, y, fonte, corpo, espaco, cor) => {
      const letras = [...texto];
      const total = letras.reduce((s, c) => s + fonte.widthOfTextAtSize(c, corpo) + espaco, -espaco);
      let x = meio - total / 2;
      for (const c of letras) {
        pagina.drawText(c, { x, y, size: corpo, font: fonte, color: cor });
        x += fonte.widthOfTextAtSize(c, corpo) + espaco;
      }
    };

    espacado('CERTIFICADO', A - 112, serifa, 40, 6, AZUL);
    espacado('DE PARTICIPAÇÃO', A - 138, forte, 10.5, 4.5, OURO_ESCURO);
    centro('Certificamos que', A - 192, normal, 13, SUAVE);

    const nome = limpar(bruto) || 'Participante';
    let corpoNome = 36;
    while (corpoNome > 18 && nomeFonte.widthOfTextAtSize(nome, corpoNome) > larguraUtil) corpoNome -= 1;
    centro(nome, A - 238, nomeFonte, corpoNome, AZUL);
    pagina.drawRectangle({ x: meio - 90, y: A - 256, width: 180, height: 1.4, color: OURO });

    const frase = limpar(
      `participou do evento “${dados.evento}”, promovido pelo Sindicato dos Corretores de Seguros de Goiás`
      + `${dados.local ? `, realizado em ${dados.local}` : ''}`
      + `${dados.horas ? `, com carga horária de ${dados.horas.toLocaleString('pt-BR')} ${dados.horas === 1 ? 'hora' : 'horas'}` : ''}.`,
    );
    quebrar(frase, normal, 13.5, larguraUtil - 20).slice(0, 5).forEach((linha, i) => centro(linha, A - 290 - i * 21, normal, 13.5));
    const data = dataPorExtenso(dados.quando);
    if (data) centro(`Goiânia, ${data}.`, 186, normal, 12, SUAVE);

    const assinaturas = (dados.assinaturas || []).filter((s) => s.nome);
    const posicoes = assinaturas.length > 1 ? [meio - 122, meio + 122] : [meio];
    assinaturas.slice(0, 2).forEach((s, i) => {
      const cx = posicoes[i];
      pagina.drawRectangle({ x: cx - 105, y: 112, width: 210, height: 0.8, color: TINTA });
      centro(limpar(s.nome), 96, forte, 11, TINTA, cx);
      if (s.cargo) centro(limpar(s.cargo), 81, normal, 9.5, SUAVE, cx);
    });

    if (apoio) {
      const escala = Math.min(92 / apoio.width, 30 / apoio.height);
      const w = apoio.width * escala;
      const h = apoio.height * escala;
      pagina.drawText('APOIO', { x: L - 34 - w, y: 28 + h + 5, size: 7, font: forte, color: SUAVE });
      pagina.drawImage(apoio, { x: L - 34 - w, y: 28, width: w, height: h });
    }
    pagina.drawText('Sincor-GO  ·  www.sincorgo.com', { x: 300, y: 30, size: 9, font: normal, color: SUAVE });
  }

  pdf.setTitle(limpar(dados.nomes.length === 1 ? `Certificado - ${dados.nomes[0]}` : `Certificados - ${dados.evento}`));
  pdf.setAuthor('Sincor-GO');
  return Buffer.from(await pdf.save());
}

// Certificados de um evento, com o que a equipe preencheu na aba "Depois do evento".
export async function certificadoDe(eventoId, nomes) {
  const [e] = await q(
    `select e.nome, e.quando, e.local, e.agradecimento, e.carga_horaria, x.logo from eventos e left join parceiros x on x.id = e.parceiro_id where e.id = $1`,
    [eventoId],
  );
  if (!e) throw new Erro(404, 'Evento não encontrado.');
  const cfg = lerAgradecimento(e.agradecimento);
  const programacao = await q('select inicio, fim from palestras where evento_id = $1', [eventoId]);
  const imagem = /^data:image\/(png|jpeg);base64,(.+)$/.exec(e.logo || '');
  return desenharCertificados({
    nomes, evento: e.nome, quando: e.quando, local: e.local, horas: Number(cfg.horas) || Number(e.carga_horaria) || horasDaProgramacao(programacao),
    assinaturas: [{ nome: cfg.assinante, cargo: cfg.cargo }, { nome: cfg.assinante2, cargo: cfg.cargo2 }],
    apoio: imagem ? Buffer.from(imagem[2], 'base64') : null,
  });
}
