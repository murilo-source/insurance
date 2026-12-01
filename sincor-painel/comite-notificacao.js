// Notificação ao denunciado, com o texto do "Modelo 1" do Comitê (Modelos de Documentos - Denúncias),
// preenchido com os dados do processo. Sai pronta para imprimir e assinar, com as cópias dos documentos
// que acompanham a reclamação no mesmo PDF.
import { PDFDocument } from 'pdf-lib';
import { folhasDoComite, RECUO, SUAVE } from './comite-folha.js';
import { PRAZOS, dataLonga, dataCurta } from './comite-regras.js';

export const ENTREGA_PADRAO = 'sede do SINCOR-GO, Rua C-145, Qd. 337, nº 1.036, Jardim América, Goiânia-GO';
const A4 = [595.28, 841.89];

// Abre a cópia de um anexo (PDF ou imagem). O que não der para juntar segue em separado.
async function copiaDe(doc) {
  try {
    if (doc.tipo === 'application/pdf') return await PDFDocument.load(doc.conteudo);
    if (doc.tipo === 'image/jpeg' || doc.tipo === 'image/png') {
      const pdf = await PDFDocument.create();
      const imagem = doc.tipo === 'image/png' ? await pdf.embedPng(doc.conteudo) : await pdf.embedJpg(doc.conteudo);
      const escala = Math.min(1, (A4[0] - 60) / imagem.width, (A4[1] - 60) / imagem.height);
      const largura = imagem.width * escala;
      const altura = imagem.height * escala;
      pdf.addPage(A4).drawImage(imagem, { x: (A4[0] - largura) / 2, y: (A4[1] - altura) / 2, width: largura, height: altura });
      return pdf;
    }
  } catch { /* arquivo com senha ou com defeito */ }
  return null;
}

export async function desenharNotificacao({ processo, oficio, data, resumo, entrega, email, assina, documentos, juntar, controle }) {
  const anexos = [];
  for (const d of documentos) anexos.push({ nome: d.nome, copia: juntar ? await copiaDe(d) : null });

  const f = await folhasDoComite(processo.numero);
  const { forte } = f;
  const bloco = (texto, opcoes = {}) => f.paragrafo(texto, { alinhar: 'esquerda', entrelinha: 15, ...opcoes });
  const corpo = (texto) => f.paragrafo(texto, { depois: 4 });

  bloco(`Ofício nº ${oficio} — Comitê de Ética do SINCOR-GO`, { fonte: forte, depois: 4 });
  f.paragrafo(`Goiânia, ${dataLonga(data)}.`, { alinhar: 'direita', entrelinha: 15, depois: 12 });
  const empresa = String(processo.reclamado_doc || '').replace(/\D/g, '').length === 14;
  bloco(`${[
    `${empresa ? 'À' : 'Ao(À) Sr.(a)'} ${processo.reclamado_nome}`,
    empresa && `CNPJ nº ${processo.reclamado_doc}`,
    processo.reclamado_susep && `registro SUSEP nº ${processo.reclamado_susep}`,
    processo.reclamado_contato,
  ].filter(Boolean).join(', ').replace(/\.$/, '')}.`, { depois: 12 });
  bloco(`Assunto: Notificação — Processo Ético Disciplinar nº ${processo.numero}`, { fonte: forte, depois: 12 });
  bloco('Prezado(a) Senhor(a),', { recuo: RECUO, depois: 8 });
  corpo(`O Comitê de Ética do SINCOR-GO, no uso das atribuições previstas no Art. 34 do Estatuto Social e no seu Regimento Interno, NOTIFICA Vossa Senhoria do recebimento de reclamação apresentada por ${processo.reclamante_nome}, em ${dataCurta(processo.recebido_em)}, referente a ${resumo.replace(/[.\s]+$/, '')}.${anexos.length ? ' A cópia da reclamação e dos documentos que a acompanham segue anexa.' : ''}`);
  corpo(`Em respeito ao princípio constitucional da ampla defesa e do contraditório, fica concedido o prazo de ${PRAZOS.defesa.dias} (quinze) dias, contados do recebimento desta notificação, para a apresentação de defesa escrita, acompanhada dos documentos que julgar pertinentes (Regimento Interno, Art. 20).`);
  corpo('No mesmo prazo, Vossa Senhoria poderá requerer a apresentação de defesa oral, em reunião a ser agendada pelo Comitê de Ética (Regimento Interno, Art. 21).');
  corpo('A falta de defesa no prazo poderá levar ao julgamento do processo à revelia, presumindo-se verdadeiros os fatos não contestados (Regimento Interno, Art. 20, parágrafo único).');
  f.caber(200); // o último parágrafo acompanha a assinatura se a folha acabar
  corpo(`A defesa deverá ser entregue na ${entrega.replace(/\.$/, '')}${email ? `, ou enviada para ${email}` : ''}, aos cuidados do Secretário do Comitê de Ética. Este processo tramita em caráter confidencial.`);

  // Assinatura do Presidente ou, na falta, do Secretário (art. 12, § 4º).
  f.y -= 6;
  bloco('Atenciosamente,', { recuo: RECUO, depois: 0 });
  f.assinaturas([[assina.nome || `${assina.funcao_nome} do Comitê de Ética`, `${assina.funcao_nome} do Comitê de Ética do SINCOR-GO`]], { espaco: 32 });

  const nota = { corpo: 10, entrelinha: 12, cor: SUAVE };
  if (anexos.length) {
    f.y -= 10;
    bloco(`Anexos:\n${anexos.map((a, i) => `${i + 1}. ${a.nome}${a.copia ? '' : ' (segue em separado)'}`).join('\n')}`, { ...nota, depois: 0 });
  }
  if (controle) {
    const traco = '____/____/______';
    f.y -= 8;
    f.paragrafo(`Controle interno: enviado em ${controle.enviado ? dataCurta(controle.enviado) : traco}, por ${controle.meio || '______________________'}. Recebido pelo denunciado em ${controle.recebido ? dataCurta(controle.recebido) : traco}, início do prazo de ${PRAZOS.defesa.dias} dias, que termina em ${controle.vence ? dataCurta(controle.vence) : traco}.`,
      { ...nota, recuo: 0 });
  }

  const carta = await f.fechar(`Notificação ${processo.numero} - Comitê de Ética Sincor-GO`, `Sincor-GO  ·  Ofício nº ${oficio}  ·  confidencial`);
  if (!anexos.some((a) => a.copia)) return carta;
  const tudo = await PDFDocument.load(carta);
  for (const { copia } of anexos) {
    if (copia) for (const pagina of await tudo.copyPages(copia, copia.getPageIndices())) tudo.addPage(pagina);
  }
  return Buffer.from(await tudo.save());
}
