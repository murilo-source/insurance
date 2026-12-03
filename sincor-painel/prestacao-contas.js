// Documentos de presença de um evento, na folha ABNT dos documentos do Comitê:
// a prestação de contas (identificação, números, quem esteve, avaliação e certificados) e a lista para assinar na porta.
import { PDFDocument, rgb } from 'pdf-lib';
import { folhasDoComite, quebrar, limpar, AZUL, TINTA, SUAVE, ESQUERDA, UTIL } from './comite-folha.js';
import { q } from './db.js';
import { Erro } from './validar.js';
import { FUSO, diaEm, quandoPorExtenso, dataPorExtenso, horasDaProgramacao } from './datas.js';
import { lerAgradecimento } from './email-modelos.js';
import { resumoDasNotas } from './evento-extras.js';
import { certificadoDe } from './certificado.js';
import { PRESIDENTE } from './diretoria.js';

const VIA = { portaria: 'Recepção', entrada: 'QR da entrada', inscricao: 'Inscrição no local' };
const LINHA = rgb(0.75, 0.78, 0.82);

const naHora = (v) => new Date(v).toLocaleString('pt-BR', { timeZone: FUSO, dateStyle: 'short', timeStyle: 'short' }).replace(',', '');
const numero = (v) => v.toLocaleString('pt-BR');
const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;
const cpfEscrito = (d) => String(d || '').replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');

// Tabela no corpo 10, com o cabeçalho repetido em cada folha. colunas: [[título, largura]].
// minima: altura mínima de cada linha (para caber uma assinatura).
function tabela(f, colunas, linhas, { minima = 0 } = {}) {
  const corpo = 10;
  const passo = 12.5;
  const desenhar = (celulas, fonte, piso = 0) => {
    const quebradas = celulas.map((t, i) => quebrar(t, fonte, corpo, colunas[i][1] - 8));
    const altura = Math.max(piso, Math.max(...quebradas.map((c) => c.length)) * passo + 6);
    let x = ESQUERDA;
    quebradas.forEach((c, i) => {
      c.forEach((t, n) => f.linha(t, { fonte, corpo, x: x + 4, largura: colunas[i][1] - 8, y: f.y - n * passo }));
      x += colunas[i][1];
    });
    f.pagina.drawRectangle({ x: ESQUERDA, y: f.y - altura + passo - 1, width: UTIL, height: 0.6, color: LINHA });
    f.y -= altura;
  };
  const cabecalho = () => {
    f.pagina.drawRectangle({ x: ESQUERDA, y: f.y + 11, width: UTIL, height: 0.9, color: TINTA });
    desenhar(colunas.map(([t]) => t), f.forte);
  };
  f.caber(60);
  cabecalho();
  for (const celulas of linhas) {
    const altura = Math.max(minima, Math.max(...celulas.map((t, i) => quebrar(t, f.normal, corpo, colunas[i][1] - 8).length)) * passo + 6);
    const antes = f.pagina;
    f.caber(altura);
    if (f.pagina !== antes) cabecalho();
    desenhar(celulas, f.normal, minima);
  }
  f.y -= 8;
}

async function dadosDo(eventoId) {
  const [evento] = await q(
    `select e.id, e.slug, e.nome, e.quando, e.local, e.descricao, e.carga_horaria, e.agradecimento, x.nome as parceiro,
       (select count(*)::int from participacoes p where p.evento_id = e.id and p.status = 'ativo') as inscritos
     from eventos e left join parceiros x on x.id = e.parceiro_id where e.id = $1`,
    [eventoId],
  );
  if (!evento) throw new Erro(404, 'Evento não encontrado.');
  const presentes = await q(
    `select nome, cpf, perfil, checkin_em, checkin_via from participacoes
     where evento_id = $1 and status = 'ativo' and checkin_em is not null order by lower(nome), id`,
    [eventoId],
  );
  if (!presentes.length) throw new Erro(409, 'Ainda não há presença confirmada neste evento.');
  const programacao = await q('select inicio, fim, titulo, palestrante from palestras where evento_id = $1 order by ordem', [eventoId]);
  // Como na tela: as respostas saem sem nome e fora da ordem de chegada.
  const notas = await q(
    `select a.recomenda, a.conteudo, a.organizacao, a.comentario from avaliacoes a
     join participacoes p on p.id = a.participacao_id where p.evento_id = $1 and p.status = 'ativo' order by md5(a.id::text)`,
    [eventoId],
  );
  return { evento, presentes, programacao, notas };
}

export async function prestacaoDeContas(eventoId, { geradoPor, comCertificados = false }) {
  const { evento, presentes, programacao, notas } = await dadosDo(eventoId);
  const cfg = lerAgradecimento(evento.agradecimento);
  const horas = Number(cfg.horas) || Number(evento.carga_horaria) || horasDaProgramacao(programacao);

  const exemplo = evento.slug.startsWith('exemplo-');
  const f = await folhasDoComite(null, { cabecalho: 'Prestação de contas', sigilo: exemplo ? 'EXEMPLO COM DADOS FICTÍCIOS' : 'CONTÉM DADOS PESSOAIS' });
  const { forte } = f;
  const item = (texto, opcoes = {}) => f.paragrafo(texto, { alinhar: 'esquerda', entrelinha: 18, depois: 0, ...opcoes });
  const campos = (lista) => {
    for (const [rotulo, valor] of lista.filter(([, v]) => v)) item(String(valor), { rotulo: `${rotulo}:` });
    f.y -= 6;
  };

  f.titulo('Relatório de prestação de contas de evento', { depois: 10 });
  item(evento.nome, { fonte: forte, alinhar: 'centro', cor: AZUL, depois: 14 });

  f.secao('1 O evento');
  campos([
    ['Data', quandoPorExtenso(evento.quando) || 'não informada'],
    ['Local', evento.local || 'não informado'],
    ['Carga horária', horas ? `${numero(horas)} ${horas === 1 ? 'hora' : 'horas'}` : 'não informada'],
    ['Apoio', evento.parceiro],
    ['Realização', 'Sindicato dos Corretores de Seguros de Goiás (SINCOR-GO)'],
  ]);
  if (evento.descricao) f.paragrafo(evento.descricao);
  if (programacao.length) {
    tabela(f, [['Horário', 90], ['Tema', UTIL - 90 - 140], ['Palestrante', 140]],
      programacao.map((p) => [[p.inicio, p.fim].filter(Boolean).join(' a '), p.titulo || '', p.palestrante || '']));
  }

  f.secao('2 Números');
  campos([
    ['Inscrições', numero(evento.inscritos)],
    ['Presenças confirmadas', `${numero(presentes.length)} (${Math.round((presentes.length / evento.inscritos) * 100)}% das inscrições)`],
    ['Avaliações respondidas', numero(notas.length)],
  ]);
  const corretores = presentes.filter((p) => p.perfil !== 'parceiro');
  const parceiros = presentes.filter((p) => p.perfil === 'parceiro');
  if (parceiros.length) {
    campos([
      ['Presenças de corretores', numero(corretores.length)],
      ['Presenças de seguradoras e parceiros', numero(parceiros.length)],
    ]);
  }

  f.secao('3 Lista de presença');
  // Com os dois perfis, a lista sai em duas partes, com numeração corrida.
  const grupos = parceiros.length ? [['Corretores', corretores], ['Seguradoras e parceiros', parceiros]] : [['', presentes]];
  let ordem = 0;
  for (const [titulo, grupo] of grupos.filter(([, g]) => g.length)) {
    if (titulo) {
      f.caber(90);
      item(`${titulo} (${numero(grupo.length)})`, { fonte: forte, depois: 6 });
    }
    tabela(f, [['Nº', 28], ['Nome', UTIL - 28 - 82 - 84 - 96], ['CPF', 82], ['Presença', 84], ['Confirmada por', 96]],
      grupo.map((p) => [String(++ordem), p.nome, cpfEscrito(p.cpf), naHora(p.checkin_em), VIA[p.checkin_via] || 'Equipe']));
  }

  f.secao('4 Avaliação dos participantes');
  if (!notas.length) {
    f.paragrafo('Nenhuma avaliação respondida até a geração deste relatório.');
  } else {
    const r = resumoDasNotas(notas);
    const decimal = (v) => (v === null ? null : v.toLocaleString('pt-BR', { minimumFractionDigits: 1 }));
    f.paragrafo(`Responderam ${plural(r.respostas, 'participante', 'participantes')}, de ${plural(presentes.length, 'presente', 'presentes')}. As respostas não identificam quem respondeu.`);
    campos([
      ['Nota de recomendação (0 a 10), média', decimal(r.recomenda)],
      ['Conteúdo (1 a 5), média', decimal(r.conteudo)],
      ['Organização (1 a 5), média', decimal(r.organizacao)],
      ['NPS', `${r.nps} (${plural(r.promotores, 'nota 9 ou 10', 'notas 9 ou 10')}, ${plural(r.neutros, 'nota 7 ou 8', 'notas 7 ou 8')}, ${plural(r.detratores, 'nota de 0 a 6', 'notas de 0 a 6')})`],
    ]);
    const comentarios = notas.filter((n) => n.comentario);
    if (comentarios.length) {
      item('Comentários:', { fonte: forte, depois: 4 });
      for (const c of comentarios) f.paragrafo(`“${c.comentario.replace(/\s+/g, ' ')}” (nota ${c.recomenda})`, { recuo: 0, margem: 14, depois: 4 });
    }
  }

  f.caber(220); // a última seção vai junto da assinatura, para ela não ficar sozinha numa folha
  f.secao('5 Certificados');
  f.paragrafo(`O certificado de participação é emitido pelo portal para ${presentes.length === 1 ? 'a pessoa relacionada' : `cada uma das ${numero(presentes.length)} pessoas relacionadas`} na seção 3${horas ? `, com carga horária de ${numero(horas)} ${horas === 1 ? 'hora' : 'horas'}` : ''}.${comCertificados ? ' Os certificados seguem anexos a este relatório.' : ''}`);

  f.y -= 10;
  f.paragrafo(`Goiânia, ${dataPorExtenso(diaEm(new Date()))}.`, { alinhar: 'direita', depois: 0 });
  f.assinaturas([[PRESIDENTE.nome, PRESIDENTE.cargo]]);

  const relatorio = await f.fechar(`Prestação de contas - ${evento.nome}`, `Sincor-GO  ·  prestação de contas  ·  gerado em ${naHora(new Date())} por ${limpar(geradoPor)}`);
  if (!comCertificados) return relatorio;

  // Os certificados entram depois de fechar o relatório, para não levarem número de folha nem rodapé.
  const tudo = await PDFDocument.load(relatorio);
  const anexos = await PDFDocument.load(await certificadoDe(evento.id, presentes.map((p) => p.nome)));
  for (const pagina of await tudo.copyPages(anexos, anexos.getPageIndices())) tudo.addPage(pagina);
  return Buffer.from(await tudo.save());
}

// Na lista que passa de mão em mão o CPF vai incompleto: dá para a pessoa se reconhecer sem expor o número dos outros.
const cpfCoberto = (d) => String(d || '').replace(/^\d{3}(\d{3})(\d{3})\d{2}$/, '***.$1.$2-**');
const LINHAS_EM_BRANCO = 12;

// Lista para assinar na porta: todos os inscritos em ordem alfabética e linhas vazias para quem chegar sem inscrição.
export async function listaDeAssinatura(eventoId, { geradoPor }) {
  const [evento] = await q(
    `select e.id, e.slug, e.nome, e.quando, e.local, e.carga_horaria, x.nome as parceiro
     from eventos e left join parceiros x on x.id = e.parceiro_id where e.id = $1`,
    [eventoId],
  );
  if (!evento) throw new Erro(404, 'Evento não encontrado.');
  const inscritos = await q(
    `select nome, cpf, perfil, empresa from participacoes where evento_id = $1 and status = 'ativo' order by lower(nome), id`,
    [eventoId],
  );

  const exemplo = evento.slug.startsWith('exemplo-');
  const f = await folhasDoComite(null, { cabecalho: 'Lista de presença', sigilo: exemplo ? 'EXEMPLO COM DADOS FICTÍCIOS' : 'CONTÉM DADOS PESSOAIS' });
  const item = (texto, opcoes = {}) => f.paragrafo(texto, { alinhar: 'esquerda', entrelinha: 18, depois: 0, ...opcoes });

  f.titulo('Lista de presença', { depois: 10 });
  item(evento.nome, { fonte: f.forte, alinhar: 'centro', cor: AZUL, depois: 14 });
  const horas = Number(evento.carga_horaria);
  for (const [rotulo, valor] of [
    ['Data', quandoPorExtenso(evento.quando) || 'não informada'],
    ['Local', evento.local || 'não informado'],
    ['Carga horária', horas ? `${numero(horas)} ${horas === 1 ? 'hora' : 'horas'}` : null],
    ['Apoio', evento.parceiro],
  ]) if (valor) item(valor, { rotulo: `${rotulo}:` });
  f.y -= 14;

  // A coluna da assinatura fica com o que sobra.
  const colunas = [['Nº', 28], ['Nome', 140], ['CPF', 80], ['Empresa', 90], ['Assinatura', UTIL - 338]];
  const parceiros = inscritos.filter((p) => p.perfil === 'parceiro');
  const grupos = parceiros.length
    ? [['Corretores', inscritos.filter((p) => p.perfil !== 'parceiro')], ['Seguradoras e parceiros', parceiros]]
    : [['', inscritos]];
  let ordem = 0;
  for (const [titulo, grupo] of grupos.filter(([, g]) => g.length)) {
    if (titulo) {
      f.caber(100);
      item(`${titulo} (${numero(grupo.length)})`, { fonte: f.forte, depois: 6 });
    }
    tabela(f, colunas, grupo.map((p) => [String(++ordem), p.nome, cpfCoberto(p.cpf), p.empresa || '', '']), { minima: 28 });
  }

  f.caber(110);
  item('Sem inscrição prévia', { fonte: f.forte, depois: 6 });
  tabela(f, colunas, Array.from({ length: LINHAS_EM_BRANCO }, () => [String(++ordem), '', '', '', '']), { minima: 28 });

  return f.fechar(`Lista de presença - ${evento.nome}`, `Sincor-GO  ·  lista de presença  ·  gerado em ${naHora(new Date())} por ${limpar(geradoPor)}`);
}
