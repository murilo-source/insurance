// Regras do Comitê de Ética, tiradas do Regimento Interno de 18/08/2007. Só cálculos, sem banco.
import crypto from 'node:crypto';
import { somarDia } from './datas.js';

export const FUNCOES = {
  presidente: 'Presidente', vice: 'Vice-Presidente', secretario: 'Secretário', conselheiro: 'Conselheiro efetivo',
  suplente: 'Suplente', juridico: 'Consultor jurídico',
};
// A composição atual do sindicato tem seis efetivos (presidente, vice, secretário e três conselheiros) e seis
// suplentes. O Regimento de 2007 (arts. 2º e 8º) fala em cinco e cinco: a norma que ampliou ainda está por conferir.
export const VAGAS = { presidente: 1, vice: 1, secretario: 1, conselheiro: 3, suplente: 6, juridico: 3 };
export const TITULARES = ['presidente', 'vice', 'secretario', 'conselheiro'];
export const PRESIDE = ['presidente', 'vice']; // o vice substitui o presidente
export const SECRETARIA = ['secretario', 'presidente', 'vice']; // art. 12, § 4º

export const PRAZOS = {
  parecer_relator: { nome: 'Parecer do relator', dias: 15, artigo: 'art. 14, § 1º' },
  defesa: { nome: 'Defesa do reclamado', dias: 15, artigo: 'arts. 20 e 21' },
  revisao: { nome: 'Análise do revisor', artigo: 'art. 15, § 2º' },
  recurso: { nome: 'Recurso', dias: 30, artigo: 'art. 25' },
};
export const QUORUM = 3; // art. 4º, § 2º
export const FALTAS_SEGUIDAS = 3; // art. 9º, § 2º

export const FASES = {
  recebido: 'Recebido', autuado: 'Autuado', instrucao: 'Instrução', parecer: 'Com parecer', revisao: 'Em revisão',
  deliberado: 'Deliberado', diretoria: 'Na Diretoria', decidido: 'Decidido', recurso: 'Em recurso', encerrado: 'Encerrado',
};
const ORDEM = Object.keys(FASES);

export const PENALIDADES = {
  advertencia: 'Advertência formal',
  multa: 'Multa de até 12 contribuições sociais',
  suspensao: 'Suspensão temporária do quadro associativo',
  afastamento: 'Afastamento do quadro associativo por no mínimo 2 anos',
  exclusao: 'Exclusão definitiva do quadro associativo',
  susep: 'Encaminhamento de cópia do processo à SUSEP',
};

// Atos do processo: nome, quem pode registrar e a fase a que levam (a fase nunca volta para trás).
export const ATOS = {
  autuacao: { nome: 'Autuação', quem: 'secretaria', fase: 'autuado', artigo: 'art. 19, § 2º' },
  distribuicao: { nome: 'Distribuição ao relator', quem: 'preside', fase: 'instrucao', artigo: 'arts. 12, § 3º, e 14' },
  prorrogacao: { nome: 'Prorrogação do prazo do relator', quem: 'preside', artigo: 'art. 14, § 2º' },
  notificacao: { nome: 'Notificação do reclamado', quem: 'secretaria', fase: 'instrucao', artigo: 'art. 20' },
  recebimento: { nome: 'Recebimento da notificação', quem: 'secretaria', artigo: 'art. 20' },
  defesa: { nome: 'Defesa', quem: 'secretaria', fase: 'instrucao', artigo: 'arts. 20 e 21' },
  termo: { nome: 'Termo de comparecimento ou ajustamento', quem: 'secretaria', artigo: 'arts. 18, 19 e 21' },
  parecer_relator: { nome: 'Parecer do relator', quem: 'relator', fase: 'parecer', artigo: 'art. 14' },
  revisor: { nome: 'Designação de revisor', quem: 'preside', fase: 'revisao', artigo: 'art. 15' },
  parecer_revisor: { nome: 'Análise do revisor', quem: 'revisor', fase: 'revisao', artigo: 'art. 15' },
  deliberacao: { nome: 'Deliberação do Comitê', quem: 'preside', fase: 'deliberado', artigo: 'arts. 16 e 22' },
  remessa: { nome: 'Remessa à Diretoria', quem: 'secretaria', fase: 'diretoria', artigo: 'art. 16, §§ 2º e 3º' },
  decisao: { nome: 'Ciência da decisão', quem: 'secretaria', fase: 'decidido', artigo: 'art. 25' },
  recurso: { nome: 'Recurso interposto', quem: 'secretaria', fase: 'recurso', artigo: 'art. 25' },
  julgamento: { nome: 'Julgamento do recurso', quem: 'secretaria', artigo: 'art. 26' },
  encerramento: { nome: 'Encerramento', quem: 'secretaria', fase: 'encerrado' },
  anotacao: { nome: 'Andamento', quem: 'membro' },
};

export const faseDepois = (atual, ato) => {
  const nova = ATOS[ato]?.fase;
  return nova && ORDEM.indexOf(nova) > ORDEM.indexOf(atual) ? nova : atual;
};

// Prazos em dias corridos a partir do dia informado (o Regimento não fala em dias úteis).
export const vencimento = (dia, dias) => somarDia(dia, dias);

export function situacaoDoPrazo(prazo, hoje) {
  if (prazo.cumprido_em) return { situacao: 'cumprido', dias: 0 };
  const dias = Math.round((Date.parse(`${prazo.vence}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 864e5);
  return { situacao: dias < 0 ? 'vencido' : dias <= 3 ? 'proximo' : 'aberto', dias };
}

// Art. 14: rodízio entre os titulares. Sugere quem há mais tempo não recebe processo.
export function proximoDoRodizio(titulares, ultimas) {
  const quando = (m) => ultimas.get(m.id) ?? 0;
  return [...titulares].sort((a, b) => quando(a) - quando(b) || a.nome.localeCompare(b.nome, 'pt-BR'))[0] || null;
}

// Art. 22 e 16, § 1º: votação aberta; no empate, o presidente dá o voto de qualidade.
export function apurar({ procedente, improcedente, qualidade }) {
  if (procedente > improcedente) return 'procedente';
  if (improcedente > procedente) return 'improcedente';
  return qualidade === 'procedente' || qualidade === 'improcedente' ? qualidade : null;
}

// Membros com três faltas seguidas sem justificativa. "chamadas" vem da reunião mais antiga para a mais nova.
export function faltasSeguidas(chamadas) {
  const seguidas = new Map();
  for (const c of chamadas) {
    if (c.situacao === 'ausente') seguidas.set(c.membro_id, (seguidas.get(c.membro_id) || 0) + 1);
    else if (c.situacao === 'presente' || c.situacao === 'justificado') seguidas.set(c.membro_id, 0);
  }
  return seguidas;
}

// Impressão digital do que está sendo assinado: muda se qualquer letra ou signatário mudar.
export function resumoDaAta({ numero, texto, reuniao, signatarios }) {
  const conteudo = JSON.stringify({
    numero, texto, tipo: reuniao.tipo, quando: reuniao.quando, local: reuniao.local,
    signatarios: signatarios.map((s) => [s.membro_id, s.nome, s.funcao]).sort((a, b) => a[0] - b[0]),
  });
  return crypto.createHash('sha256').update(conteudo, 'utf8').digest('hex');
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const dataLonga = (quando) => {
  const [a, m, d] = quando.slice(0, 10).split('-').map(Number);
  return `${d === 1 ? '1º' : d} de ${MESES[m - 1]} de ${a}`;
};
export const dataCurta = (dia) => (dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}` : '');

// Primeira versão da ata, montada com o que já está na reunião. O secretário completa e corrige.
export function minutaDaAta({ reuniao, pauta, presentes, justificados, ausentes }) {
  const hora = reuniao.quando.slice(11, 16);
  const nomes = (lista) => lista.map((p) => `${p.nome} (${FUNCOES[p.funcao]}${p.substituindo ? ', em substituição' : ''})`).join('; ');
  const tipo = reuniao.tipo === 'ordinaria' ? 'Ordinária' : 'Extraordinária';
  return [
    `Ata da Reunião ${tipo} do Comitê de Ética do SINCOR-GO`,
    '',
    `Em ${dataLonga(reuniao.quando)}${hora ? `, às ${hora}` : ''}, reuniu-se o Comitê de Ética do SINCOR-GO, em sessão fechada e confidencial. Local: ${reuniao.local}${reuniao.hibrida ? ', com participação também a distância, pelo Google Meet' : ''}.`,
    '',
    `Presentes: ${nomes(presentes) || 'nenhum membro'}.`,
    justificados.length ? `Ausências justificadas: ${nomes(justificados)}.` : null,
    ausentes.length ? `Ausências: ${nomes(ausentes)}.` : null,
    reuniao.convidados ? `Convidados: ${reuniao.convidados}.` : null,
    '',
    'Leitura da ata anterior: ',
    '',
    'Pauta e deliberações:',
    ...(pauta.length ? pauta.flatMap((item, i) => [`${i + 1}. ${item}`, 'Deliberação: ', '']) : ['', '']),
    'Nada mais havendo a tratar, a reunião foi encerrada e lavrou-se a presente ata, que segue assinada pelos presentes.',
  ].filter((l) => l !== null).join('\n');
}
