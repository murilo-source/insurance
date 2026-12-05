// Monta o relatório anual em folhas A4 a partir dos resultados. Só entra o que tem dado.
import { api, esc, $ } from '/comum.js';

const POR_FOLHA = 15; // linhas de evento por folha: cabe mesmo com nome em duas linhas e apoio
const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const numero = (v) => Number(v || 0).toLocaleString('pt-BR');
const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;
const data = (q) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(q || ''); return m ? `${m[3]}/${m[2]}` : '–'; };
const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const pedacos = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, (i + 1) * n));

const secao = (sobre, titulo) => `<div class="secao"><small>${sobre}</small><h2>${titulo}</h2></div>`;
const cartao = (valor, rotulo) => `<div class="cartao"><b>${valor}</b><span>${rotulo}</span></div>`;
const tabela = (colunas, linhas, rodape) => `
  <table><thead><tr>${colunas.map((c, i) => `<th class="${i ? 'n' : ''}">${c}</th>`).join('')}</tr></thead>
  <tbody>${linhas.map((l) => `<tr>${l.map((c, i) => `<td class="${i ? 'n' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody>
  ${rodape ? `<tfoot><tr>${rodape.map((c, i) => `<td class="${i ? 'n' : ''}">${c}</td>`).join('')}</tr></tfoot>` : ''}</table>`;
const barras = (itens) => {
  const maior = Math.max(1, ...itens.map((i) => i.valor));
  return `<ul class="barras">${itens.map((i) => `<li><span class="nome">${esc(i.nome)}</span><span class="trilho"><i style="display:block;width:${(i.valor / maior) * 100}%"></i></span><span class="valor">${numero(i.valor)}</span></li>`).join('')}</ul>`;
};

function capa(r) {
  const t = r.totais;
  const realizado = t.eventos_realizados > 0;
  const tres = realizado
    ? [[numero(t.eventos_realizados), 'eventos realizados'], [numero(t.presencas), 'presenças'], [numero(t.horas_pessoa || t.pessoas), t.horas_pessoa ? 'horas de engajamento' : 'pessoas diferentes']]
    : [[numero(t.eventos_programados), 'eventos programados'], [numero(t.inscricoes), 'inscrições até agora'], [numero(r.parceiros.length || new Set(r.eventos.map((e) => e.parceiro).filter(Boolean)).size), 'parceiros envolvidos']];
  return `
    <section class="folha capa">
      <svg class="curvas" viewBox="0 0 210 297" preserveAspectRatio="none" aria-hidden="true">
        <path d="M128 0 H210 V196 C168 168 196 74 128 0 Z" fill="#0a3f78" opacity=".8"/>
        <path d="M121 0 C189 74 161 168 210 203" fill="none" stroke="#d3a94f" stroke-width="1"/>
        <path d="M114 0 C182 74 154 168 210 211" fill="none" stroke="#d3a94f" stroke-width=".35" opacity=".6"/>
      </svg>
      <div class="miolo">
        <img class="marca" src="/marca/sincor-go-40-anos.png" alt="Sincor-GO 40 anos">
        <div class="titulo">
          <div class="sobre">Relatório de eventos</div>
          <h1>${realizado ? 'O engajamento dos corretores de Goiás' : 'A agenda dos corretores de Goiás'}</h1>
          <div class="ano">${esc(r.ano)}</div>
          <div class="periodo">${Number(r.ano) < new Date().getFullYear() ? 'Ano completo' : `Posição em ${hoje}`}</div>
          ${exemplo ? '<div class="marca-exemplo">Exemplo com dados fictícios</div>' : ''}
          <div class="tres">${tres.map(([v, rotulo]) => `<div><b>${v}</b><span>${rotulo}</span></div>`).join('')}</div>
          <div class="assina"><span>Sindicato dos Corretores de Seguros de Goiás<br>www.sincorgo.com.br</span>
            <span style="text-align:right">${esc(r.presidente.nome)}<br>${esc(r.presidente.cargo)}</span></div>
        </div>
      </div>
    </section>`;
}

function folhaResumo(r) {
  const t = r.totais;
  const feitos = r.eventos.filter((e) => e.realizado);
  const maior = [...feitos].sort((a, b) => b.presentes - a.presentes)[0];
  const picoValor = Math.max(0, ...r.por_mes.map((m) => m.presencas));
  const pico = r.por_mes.findIndex((m) => picoValor && m.presencas === picoValor);
  const parceiro = r.parceiros[0];
  return `
    ${secao('Visão geral', 'O ano em números')}
    <p class="frase">Em ${esc(r.ano)}, o Sincor-GO realizou <b>${plural(t.eventos_realizados, 'evento', 'eventos')}</b> e registrou <b>${plural(t.presencas, 'presença', 'presenças')}</b>, de <b>${plural(t.pessoas, 'pessoa', 'pessoas diferentes')}</b>${t.pessoas_parceiros ? `: <b>${plural(t.pessoas_corretores, 'corretor', 'corretores')}</b> de <b>${plural(t.corretoras, 'corretora', 'corretoras')}</b> e <b>${numero(t.pessoas_parceiros)}</b> de seguradoras e parceiros` : ` ligadas a <b>${plural(t.corretoras, 'corretora', 'corretoras')}</b>`}.${t.horas ? ` Foram <b>${plural(t.horas, 'hora', 'horas')} de palestra</b>, que somam <b>${plural(t.horas_pessoa, 'hora', 'horas')} de engajamento</b>.` : ''}</p>
    <div class="grandes">
      <div class="grande"><b>${numero(t.eventos_realizados)}</b><span>eventos realizados</span></div>
      <div class="grande"><b>${numero(t.presencas)}</b><span>presenças confirmadas</span></div>
      <div class="grande"><b>${t.comparecimento === null ? '–' : `${t.comparecimento}%`}</b><span>de comparecimento</span></div>
      <div class="grande"><b>${numero(t.horas_pessoa)}</b><span>horas de engajamento</span></div>
    </div>
    <div class="cartoes">
      ${cartao(numero(t.pessoas), 'pessoas diferentes')}
      ${cartao(numero(t.voltaram), 'voltaram em 2 ou mais eventos')}
      ${cartao(numero(t.associados), 'associados presentes')}
      ${cartao(numero(t.horas), 'horas de palestra')}
    </div>
    <h3>Presenças por mês</h3>
    <div class="meses">${r.por_mes.map((m, i) => `<div class="mes ${i === pico ? 'pico' : ''}"><em>${m.presencas || ''}</em><div><i style="height:${picoValor ? (m.presencas / picoValor) * 100 : 0}%"></i></div><span>${m.mes}</span></div>`).join('')}</div>
    <h3>Destaques</h3>
    <div class="destaques">
      ${maior ? `<div class="destaque"><small>Maior público</small><b>${esc(maior.nome)}</b><span>${plural(maior.presentes, 'presente', 'presentes')} em ${data(maior.quando)}</span></div>` : ''}
      ${pico >= 0 ? `<div class="destaque"><small>Mês mais movimentado</small><b>${MESES_LONGOS[pico].replace(/^./, (c) => c.toUpperCase())}</b><span>${plural(picoValor, 'presença', 'presenças')}</span></div>` : ''}
      ${parceiro ? `<div class="destaque"><small>Parceiro com mais público</small><b>${esc(parceiro.nome)}</b><span>${plural(parceiro.presencas, 'presença', 'presenças')} em ${plural(parceiro.eventos, 'evento', 'eventos')}</span></div>` : ''}
    </div>`;
}

const futurosDe = (r) => r.eventos.filter((e) => !e.realizado).sort((a, b) => String(a.quando || '9').localeCompare(String(b.quando || '9')));
const tabelaDeFuturos = (grupo) => tabela(['Evento', 'Data', 'Formato', 'Inscritos'], grupo.map((e) => [
  `<b>${esc(e.nome)}</b>${e.parceiro || e.local ? `<small>${esc([e.parceiro && `Apoio: ${e.parceiro}`, e.local].filter(Boolean).join(' · '))}</small>` : ''}`,
  data(e.quando), e.tipo === 'ingresso' ? 'Ingresso' : 'Inscrição', numero(e.inscritos)]));
// Com poucos eventos, os programados cabem na mesma folha dos realizados.
const cabemJuntos = (r) => {
  const feitos = r.eventos.filter((e) => e.realizado).length;
  return feitos > 0 && feitos + futurosDe(r).length <= 12;
};

function folhasDeEventos(r) {
  const feitos = r.eventos.filter((e) => e.realizado).sort((a, b) => String(a.quando).localeCompare(String(b.quando)));
  const grupos = pedacos(feitos, POR_FOLHA);
  const futuros = cabemJuntos(r) ? futurosDe(r) : [];
  return grupos.map((grupo, i) => `
    ${secao('Evento por evento', grupos.length > 1 ? `Eventos realizados (${i + 1} de ${grupos.length})` : 'Eventos realizados')}
    ${tabela(['Evento', 'Data', 'Inscritos', 'Presentes', 'Presença', 'Horas', 'NPS'],
      grupo.map((e) => [`<b>${esc(e.nome)}</b>${e.parceiro ? `<small>Apoio: ${esc(e.parceiro)}</small>` : ''}`, data(e.quando), numero(e.inscritos), numero(e.presentes),
        e.inscritos ? `${Math.round((e.presentes / e.inscritos) * 100)}%` : '–', e.horas ? numero(e.horas) : '–', e.respostas ? numero(e.nps) : '–']),
      i === grupos.length - 1 ? ['Total do ano', '', numero(feitos.reduce((s, e) => s + e.inscritos, 0)), numero(r.totais.presencas),
        r.totais.comparecimento === null ? '–' : `${r.totais.comparecimento}%`, numero(r.totais.horas), r.satisfacao.nps === null ? '–' : numero(r.satisfacao.nps)] : null)}
    ${i === grupos.length - 1 ? '<p class="fonte">Presença é a inscrição com entrada confirmada. Horas de engajamento são as horas de palestra de cada evento multiplicadas pelos presentes. NPS: percentual de notas 9 e 10 menos o percentual de notas de 0 a 6.</p>' : ''}
    ${i === grupos.length - 1 && futuros.length ? `<h3>Pela frente</h3>${tabelaDeFuturos(futuros)}` : ''}`);
}

function folhaProgramados(r) {
  const futuros = cabemJuntos(r) ? [] : futurosDe(r);
  if (!futuros.length) return [];
  return pedacos(futuros, POR_FOLHA).map((grupo) => `
    ${secao('Pela frente', 'Eventos programados')}
    ${r.totais.eventos_realizados ? '' : `<p class="frase">Há <b>${plural(r.totais.eventos_programados, 'evento programado', 'eventos programados')}</b> em ${esc(r.ano)}, com <b>${plural(r.totais.inscricoes, 'inscrição', 'inscrições')}</b> até ${hoje}. Os números de presença aparecem a partir do primeiro evento realizado.</p>`}
    ${tabelaDeFuturos(grupo)}`);
}

// Só aparece quando houve gente de seguradora ou parceiro entre os presentes.
function folhaPublico(r) {
  const t = r.totais;
  if (!t.presencas_parceiros) return [];
  const parte = Math.round((t.presencas_corretores / t.presencas) * 100);
  return [`
    ${secao('Quem participou', 'Corretores, seguradoras e parceiros')}
    <div class="grandes">
      <div class="grande"><b>${numero(t.presencas_corretores)}</b><span>presenças de corretores</span></div>
      <div class="grande"><b>${numero(t.presencas_parceiros)}</b><span>presenças de seguradoras e parceiros</span></div>
      <div class="grande"><b>${numero(t.pessoas_corretores)}</b><span>corretores diferentes</span></div>
      <div class="grande"><b>${numero(t.pessoas_parceiros)}</b><span>pessoas de seguradoras e parceiros</span></div>
    </div>
    <p class="frase" style="margin-top:6mm"><b>${parte}%</b> das presenças do ano foram de corretores e <b>${100 - parte}%</b> de seguradoras e parceiros.</p>
    ${r.seguradoras.length ? `<h3>Seguradoras e parceiros presentes</h3>${barras(r.seguradoras.map((c) => ({ nome: c.nome || 'sem nome', valor: c.presencas })))}` : ''}`];
}

function folhaPessoas(r, logos) {
  if (!r.corretoras.length && !r.parceiros.length) return [];
  const t = r.totais;
  const topo = r.parceiros.slice(0, 6);
  return [`
    ${secao('Quem participou', 'Corretoras e apoio')}
    <div class="cartoes tres-colunas" style="margin-top:0">
      ${cartao(numero(t.corretoras), 'corretoras representadas')}
      ${cartao(numero(t.estreantes), 'pessoas na primeira presença')}
      ${cartao(t.pessoas ? `${Math.round((t.voltaram / t.pessoas) * 100)}%` : '–', 'voltaram a outro evento')}
    </div>
    ${r.corretoras.length ? `<h3>Corretoras mais presentes</h3>${barras(r.corretoras.slice(0, topo.length ? 8 : 10).map((c) => ({ nome: c.nome || 'sem nome', valor: c.presencas })))}` : ''}
    ${topo.length ? `<h3>Parceiros que estiveram com a gente</h3><div class="parceiros">${topo.map((p) => `
      <div class="parceiro"><div class="figura">${logos.get(p.nome) ? `<img src="${esc(logos.get(p.nome))}" alt="${esc(p.nome)}">` : `<b>${esc(p.nome)}</b>`}</div>
      <span>${plural(p.eventos, 'evento', 'eventos')} · ${plural(p.presencas, 'presença', 'presenças')}</span></div>`).join('')}</div>` : ''}`];
}

function folhaQualidade(r) {
  const s = r.satisfacao;
  const t = r.totais;
  const v = r.visitas;
  if (!s.respostas && !t.palestras && !v.total) return [];
  const um = (n, singular, varios) => (n === 1 ? singular : varios);
  const partes = [
    [`${um(s.promotores, 'recomenda', 'recomendam')} (9 e 10)`, s.promotores, '#14804a'],
    [`${um(s.neutros, 'neutro', 'neutros')} (7 e 8)`, s.neutros, '#b9c3d0'],
    [`${um(s.detratores, 'não recomenda', 'não recomendam')} (0 a 6)`, s.detratores, '#b3261e'],
  ];
  return [`
    ${secao(v.total ? 'Qualidade e presença na sede' : 'Qualidade', [s.respostas && 'Satisfação', t.palestras && 'conteúdo', v.total && 'visitas'].filter(Boolean).join(', ').replace(/, ([^,]+)$/, ' e $1').replace(/^./, (c) => c.toUpperCase()))}
    ${s.respostas ? `
      <div class="nps">
        <div class="nota"><b>${numero(s.nps)}</b><span>NPS do ano</span></div>
        <div>
          <div class="faixa">${partes.filter(([, n]) => n).map(([, n, cor]) => `<i style="flex:${n};background:${cor}"></i>`).join('')}</div>
          <div class="legenda">${partes.map(([rotulo, n, cor]) => `<span style="--cor:${cor}">${numero(n)} ${rotulo}</span>`).join('')}</div>
        </div>
      </div>
      <div class="cartoes tres-colunas">
        ${cartao(numero(s.recomenda), 'nota média, de 0 a 10')}
        ${cartao(s.conteudo === null ? '–' : numero(s.conteudo), 'conteúdo, de 1 a 5')}
        ${cartao(s.organizacao === null ? '–' : numero(s.organizacao), 'organização, de 1 a 5')}
      </div>
      <p class="fonte" style="margin-top:3mm">${plural(s.respostas, 'resposta', 'respostas')} de ${plural(t.presencas, 'presença', 'presenças')} no ano.</p>` : ''}
    ${t.palestras ? `<h3>Conteúdo levado ao corretor</h3><div class="cartoes tres-colunas" style="margin-top:0">
      ${cartao(numero(t.palestras), t.palestras === 1 ? 'palestra' : 'palestras')}${cartao(numero(t.palestrantes), t.palestrantes === 1 ? 'palestrante' : 'palestrantes')}${cartao(numero(t.horas), 'horas de palestra')}</div>` : ''}
    ${v.total ? `<h3>Visitas à sede</h3><p class="frase" style="font-size:10.5pt;margin-bottom:3mm"><b>${plural(v.total, 'visita', 'visitas')}</b> de ${plural(v.pessoas, 'pessoa', 'pessoas diferentes')}.</p>
      ${barras(v.por_motivo.map((m) => ({ nome: m.motivo, valor: m.n })))}` : ''}`];
}

function folhaValores(r) {
  const com = r.eventos.filter((e) => e.custos || e.patrocinios);
  if (!com.length) return [];
  const f = r.financeiro;
  const grupos = pedacos(com, 14);
  return grupos.map((grupo, i) => `
    ${secao('Uso interno', 'Custos e patrocínio')}
    ${i === 0 ? `<div class="cartoes tres-colunas" style="margin:0 0 6mm">
      ${cartao(reais(f.custos), 'custos dos eventos')}${cartao(reais(f.patrocinios), 'patrocínios')}${cartao(reais(f.saldo), 'saldo (patrocínios menos custos)')}</div>` : ''}
    ${tabela(['Evento', 'Data', 'Custos', 'Patrocínio', 'Saldo'], grupo.map((e) => [`<b>${esc(e.nome)}</b>`, data(e.quando), reais(e.custos), reais(e.patrocinios), reais(e.patrocinios - e.custos)]),
      i === grupos.length - 1 ? ['Total', '', reais(f.custos), reais(f.patrocinios), reais(f.saldo)] : null)}`);
}

let dados;
let logos = new Map();
let exemplo = false; // cópia de demonstração: cada folha sai marcada
function montar() {
  const r = dados;
  const miolos = [
    ...(r.totais.eventos_realizados ? [folhaResumo(r), ...folhasDeEventos(r)] : []),
    ...folhaPublico(r),
    ...folhaPessoas(r, logos),
    ...folhaQualidade(r),
    ...folhaProgramados(r),
    ...($('#com-valores').checked ? folhaValores(r) : []),
  ];
  if (!miolos.length) miolos.push(`${secao('Visão geral', `Eventos de ${esc(r.ano)}`)}<div class="vazio">Nenhum evento cadastrado neste ano.</div>`);
  const total = miolos.length + 1;
  $('#paginas').innerHTML = capa(r) + miolos.map((miolo, i) => `
    <section class="folha">
      <header class="topo-folha"><span>Relatório de eventos ${esc(r.ano)}</span><i class="logo" role="img" aria-label="Sincor-GO"></i></header>
      ${miolo}
      <footer class="rodape-folha"><span>Sincor-GO · gerado em ${hoje}${exemplo ? ' · <b>EXEMPLO COM DADOS FICTÍCIOS</b>' : ''}</span><span>${i + 2} de ${total}</span></footer>
    </section>`).join('');
  document.title = `Sincor-GO · Relatório de eventos ${r.ano}`; // vira o nome do arquivo PDF
}

// Na tela do celular a folha encolhe para caber; na impressão volta ao tamanho A4.
const ajustar = () => document.documentElement.style.setProperty('--zoom', Math.min(1, (window.innerWidth - 20) / 794).toFixed(3));
window.addEventListener('resize', ajustar);
ajustar();

async function carregar(ano) {
  $('#salvar').disabled = true;
  dados = await api(`/api/resultados${ano ? `?ano=${encodeURIComponent(ano)}` : ''}`);
  $('#ano').innerHTML = dados.anos.map((a) => `<option ${a === dados.ano ? 'selected' : ''}>${a}</option>`).join('');
  $('#voltar').href = `/admin#/resultados/${dados.ano}`;
  montar();
  // Só libera o PDF com as fontes e as imagens prontas.
  await Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => {}))]);
  $('#salvar').disabled = false;
}

$('#ano').addEventListener('change', (e) => { history.replaceState(null, '', `?ano=${e.target.value}`); carregar(e.target.value); });
$('#com-valores').addEventListener('change', montar);
$('#salvar').addEventListener('click', () => window.print());

(async () => {
  const eu = await api('/api/eu').catch(() => null);
  if (!['gestor', 'organizador'].includes(eu?.acessos?.eventos)) { location.href = '/admin'; return; }
  const parceiros = await api('/api/parceiros').catch(() => []);
  logos = new Map(parceiros.map((p) => [p.nome, p.logo]));
  exemplo = Boolean((await api('/api/versao').catch(() => null))?.exemplo);
  try {
    await carregar(new URLSearchParams(location.search).get('ano'));
  } catch (e) {
    $('#paginas').innerHTML = `<p class="carregando">${esc(e.message)}</p>`;
  }
})();
