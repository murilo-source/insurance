// A ata em PDF: texto, quadro de assinaturas e o código que permite conferir se algo mudou.
import { folhasDoComite, limpar, UTIL, ESQUERDA, OURO, SUAVE, TINTA } from './comite-folha.js';
import { FUNCOES } from './comite-regras.js';

const quandoAssinou = (v) => new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' });

export async function desenharAta({ ata, signatarios }) {
  // Pelo Autentique, a folha segue limpa: as assinaturas e a página de registro são do próprio Autentique.
  const externa = ata.assinatura_via === 'autentique' && ata.situacao !== 'rascunho';
  const f = await folhasDoComite(ata.numero, externa || ata.situacao === 'assinada' ? {}
    : { marca: ata.situacao === 'rascunho' ? 'MINUTA' : 'AGUARDA ASSINATURAS', marcaCorpo: ata.situacao === 'rascunho' ? 120 : 40 });
  const { normal, forte, mono } = f;

  // A primeira linha do texto é o título; o resto são os parágrafos da ata.
  const [titulo, ...corpo] = limpar(ata.texto).split('\n');
  f.titulo(titulo);
  while (corpo.length && !corpo[0].trim()) corpo.shift();
  if (corpo.length) f.paragrafo(corpo.join('\n'), { depois: 0 });

  if (ata.situacao !== 'rascunho') {
    f.y -= 18;
    f.caber(100);
    f.paragrafo(externa ? 'SIGNATÁRIOS' : 'ASSINATURAS ELETRÔNICAS', { fonte: forte, alinhar: 'esquerda', depois: 0 });
    f.pagina.drawRectangle({ x: ESQUERDA, y: f.y + 11, width: UTIL, height: 0.8, color: OURO });
    f.y -= 6;
    for (const s of signatarios) {
      f.caber(36);
      f.linha(s.nome, { fonte: forte, corpo: 11 });
      if (!externa) f.linha(s.assinado_em ? `Assinou em ${quandoAssinou(s.assinado_em)}` : 'Ainda não assinou', { corpo: 10, alinhar: 'direita', cor: s.assinado_em ? TINTA : SUAVE });
      f.y -= 13;
      f.linha(FUNCOES[s.funcao] || s.funcao, { corpo: 10, cor: SUAVE });
      f.y -= 19;
    }
    f.caber(70);
    f.paragrafo(externa
      ? 'As assinaturas eletrônicas são colhidas e registradas pela plataforma Autentique; o registro de cada signatário acompanha o arquivo assinado. Código de conferência do conteúdo (SHA-256):'
      : 'Assinatura eletrônica registrada no portal do Sincor-GO: cada signatário entrou com o próprio usuário e repetiu a senha. Não é assinatura com certificado ICP-Brasil. Código de conferência do conteúdo (SHA-256):',
      { fonte: normal, corpo: 10, entrelinha: 12, recuo: 0, cor: SUAVE, depois: 2 });
    f.linha(ata.hash || '', { fonte: mono, corpo: 8.5 });
  }

  return f.fechar(`${ata.numero} - Comitê de Ética Sincor-GO`, `Sincor-GO  ·  ${ata.numero}`);
}
