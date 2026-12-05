// Início, resultados do ano e banco de pessoas.
import { api, esc, $, fmtQuando, fmtHora, fmtTel } from '/comum.js';

const numero = (v) => Number(v || 0).toLocaleString('pt-BR');
const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;
const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const indicador = (valor, rotulo, detalhe) => `
  <div class="numero ${String(valor).includes('R$') ? 'valor' : ''}"><b>${valor}</b><span>${rotulo}</span>${detalhe ? `<small>${detalhe}</small>` : ''}</div>`;

// "hoje", "amanhã" ou "em 12 dias".
function faltam(quando) {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dias = Math.round((Date.parse(`${quando.slice(0, 10)}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 864e5);
  return dias <= 0 ? 'hoje' : dias === 1 ? 'amanhã' : `em ${dias} dias`;
}

const principais = (t) => `
  <div class="numeros">
    ${indicador(numero(t.eventos_realizados), 'eventos realizados', t.eventos_programados ? `${numero(t.eventos_programados)} pela frente` : '')}
    ${indicador(numero(t.presencas), 'presenças', t.comparecimento === null ? '' : `${t.comparecimento}% dos inscritos`)}
    ${indicador(numero(t.pessoas), 'pessoas diferentes', plural(t.corretoras, 'corretora', 'corretoras'))}
    ${indicador(numero(t.horas), 'horas de palestra', t.sem_horas ? `${plural(t.sem_horas, 'evento', 'eventos')} sem informar` : '')}
    ${indicador(numero(t.horas_pessoa), 'horas de engajamento', 'horas × presentes')}
  </div>`;

// ---------- Início ----------
export async function telaInicio(tela, eu) {
  const d = await api('/api/inicio');
  const [prox, ...depois] = d.proximos;
  tela.innerHTML = `
    <div class="linha entre" style="margin-bottom:16px">
      <h1 style="margin:0">Olá, ${esc(String(eu.nome).split(' ')[0])}</h1>
      <a class="botao" href="#/eventos">Todos os eventos</a>
    </div>
    <div id="avisos-aparelho"></div>
    ${prox ? `
      <section class="destaque">
        <div class="pequeno">Próximo evento · ${faltam(prox.quando)}</div>
        <h2>${esc(prox.nome)}</h2>
        <div>${esc([fmtQuando(prox.quando), prox.local].filter(Boolean).join(' · '))}</div>
        <div class="destaque-numeros">
          <span><b>${numero(prox.inscritos)}</b> ${prox.tipo === 'ingresso' ? (prox.inscritos === 1 ? 'ingresso' : 'ingressos') : (prox.inscritos === 1 ? 'inscrito' : 'inscritos')}</span>
          <span><b>${numero(prox.presentes)}</b> ${prox.presentes === 1 ? 'presente' : 'presentes'}</span>
          ${prox.lembrete ? `<span>Lembrete: <b>${fmtQuando(prox.lembrete)}</b></span>` : ''}
        </div>
        <div class="linha">
          <a class="botao claro" href="#/evento/${prox.id}">Abrir o evento</a>
          <a class="botao claro" href="/admin/portaria/${prox.id}" target="_blank" rel="noopener">Portaria</a>
          <a class="botao claro" href="#/comunicacao/${prox.id}">Comunicação</a>
        </div>
      </section>` : '<div class="cartao suave">Nenhum evento programado. Crie o próximo em Eventos.</div>'}
    ${depois.length ? `
      <div class="cartao"><h3>Na sequência</h3>
        <ul class="lista-simples">${depois.map((e) => `<li><a href="#/evento/${e.id}">${esc(e.nome)}</a><span class="pequeno suave">${fmtQuando(e.quando)} · ${plural(e.inscritos, 'inscrito', 'inscritos')}</span></li>`).join('')}</ul>
      </div>` : ''}
    <div class="cartao"><h3>Precisa de atenção</h3>
      ${d.pendencias.length
        ? `<ul class="lista-simples">${d.pendencias.map((p) => `<li><span>${esc(p.texto)}</span><a class="botao claro mini" href="${esc(p.link)}">${esc(p.acao)}</a></li>`).join('')}</ul>`
        : '<p class="suave" style="margin:0">Nada pendente.</p>'}
    </div>
    <div class="linha entre" style="margin:24px 0 12px"><h2 style="margin:0">${esc(d.ano)} até agora</h2><a class="botao claro mini" href="#/resultados">Ver resultados</a></div>
    ${principais(d.totais)}`;
}

// ---------- Resultados ----------
// O banco de pessoas (com contatos) é só do gestor de Eventos; quem organiza vê os números.
let verPessoas = true;
export const mostrarPessoas = (sim) => { verPessoas = sim; };
const abas = (atual) => `
  <h1 style="margin-bottom:0">Resultados</h1>
  ${verPessoas ? `<nav class="abas abas-links"><a href="#/resultados" class="${atual === 'ano' ? 'ativo' : ''}">Números do ano</a><a href="#/pessoas" class="${atual === 'pessoas' ? 'ativo' : ''}">Pessoas</a></nav>` : ''}`;

// Uma série só: presenças por mês, com o valor escrito em cima de cada coluna.
function grafico(meses) {
  const maior = Math.max(1, ...meses.map((m) => m.presencas));
  return `
    <div class="grafico" role="img" aria-label="Presenças por mês: ${meses.filter((m) => m.eventos).map((m) => `${m.mes} ${m.presencas}`).join(', ') || 'nenhuma'}">
      ${meses.map((m) => `
        <div class="coluna" title="${m.mes}: ${plural(m.presencas, 'presença', 'presenças')} em ${plural(m.eventos, 'evento', 'eventos')}">
          <span class="valor">${m.presencas || ''}</span>
          <div class="trilho"><i style="height:${m.presencas ? Math.max(2, (m.presencas / maior) * 100) : 0}%"></i></div>
          <span class="rotulo">${m.mes}</span>
        </div>`).join('')}
    </div>`;
}
const tabela = (titulos, linhas, vazio) => (linhas.length
  ? `<div class="rolagem"><table class="empilha"><thead><tr>${titulos.map((t, i) => `<th class="${i ? 'num' : ''}">${t}</th>`).join('')}</tr></thead>
      <tbody>${linhas.map((l) => `<tr>${l.map((c, i) => `<td class="${i ? 'num' : ''}" data-rotulo="${titulos[i]}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : `<p class="suave" style="margin:0">${vazio}</p>`);

export async function telaResultados(tela, ano) {
  const r = await api(`/api/resultados${ano ? `?ano=${encodeURIComponent(ano)}` : ''}`);
  const t = r.totais;
  tela.innerHTML = `
    ${abas('ano')}
    <div class="linha entre" style="align-items:flex-end;margin-bottom:16px">
      <label style="margin:0;min-width:140px">Ano <select id="ano">${r.anos.map((a) => `<option ${a === r.ano ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
      <a class="botao" href="/admin/relatorio?ano=${encodeURIComponent(r.ano)}">Gerar relatório em PDF</a>
    </div>
    <section class="destaque">
      <div class="pequeno">Engajamento em ${r.ano}</div>
      <h2>${t.eventos_realizados
        ? `${plural(t.presencas, 'presença', 'presenças')} em ${plural(t.eventos_realizados, 'evento', 'eventos')}`
        : 'Nenhum evento realizado ainda'}</h2>
      ${t.eventos_realizados ? `<div>${plural(t.pessoas, 'pessoa diferente', 'pessoas diferentes')}${t.pessoas_parceiros ? `: ${numero(t.pessoas_corretores)} de ${plural(t.corretoras, 'corretora', 'corretoras')} e ${numero(t.pessoas_parceiros)} de seguradoras e parceiros` : ` de ${plural(t.corretoras, 'corretora', 'corretoras')}`}, com ${plural(t.horas, 'hora', 'horas')} de palestra e ${plural(t.horas_pessoa, 'hora', 'horas')} de engajamento somadas.</div>` : ''}
    </section>
    ${principais(t)}
    <div class="numeros" style="margin-top:12px">
      ${indicador(numero(t.inscricoes), 'inscrições no ano')}
      ${indicador(numero(t.estreantes), 'estreantes', 'primeira presença neste ano')}
      ${indicador(numero(t.voltaram), 'voltaram', '2 ou mais eventos no ano')}
      ${indicador(numero(t.associados), 'associados presentes')}
      ${indicador(numero(t.mensagens), 'mensagens enviadas')}
    </div>
    ${t.presencas_parceiros ? `<h2 style="margin-top:24px">Quem esteve</h2>
    <div class="numeros">
      ${indicador(numero(t.presencas_corretores), 'presenças de corretores')}
      ${indicador(numero(t.presencas_parceiros), 'presenças de seguradoras e parceiros')}
      ${indicador(numero(t.pessoas_corretores), 'corretores diferentes', plural(t.corretoras, 'corretora', 'corretoras'))}
      ${indicador(numero(t.pessoas_parceiros), 'pessoas de seguradoras e parceiros', plural(t.empresas_parceiras, 'empresa', 'empresas'))}
    </div>` : ''}
    <div class="cartao" style="margin-top:16px"><h3>Presenças por mês</h3>${grafico(r.por_mes)}</div>
    <h2 style="margin-top:24px">Satisfação</h2>
    ${r.satisfacao.respostas ? `<div class="numeros">
      ${indicador(numero(r.satisfacao.nps), 'NPS do ano', `${numero(r.satisfacao.promotores)} recomendam · ${numero(r.satisfacao.detratores)} não`)}
      ${indicador(numero(r.satisfacao.recomenda), 'nota de 0 a 10')}
      ${indicador(numero(r.satisfacao.conteudo), 'conteúdo, de 1 a 5')}
      ${indicador(numero(r.satisfacao.organizacao), 'organização, de 1 a 5')}
      ${indicador(numero(r.satisfacao.respostas), r.satisfacao.respostas === 1 ? 'resposta' : 'respostas')}
    </div>` : '<div class="cartao suave">Nenhuma avaliação respondida neste ano.</div>'}
    <h2 style="margin-top:24px">Conteúdo, sede e dinheiro</h2>
    <div class="numeros" style="margin-bottom:16px">
      ${indicador(numero(t.palestrantes), t.palestrantes === 1 ? 'palestrante' : 'palestrantes', plural(t.palestras, 'palestra', 'palestras'))}
      ${indicador(numero(r.visitas.total), r.visitas.total === 1 ? 'visita à sede' : 'visitas à sede', plural(r.visitas.pessoas, 'pessoa diferente', 'pessoas diferentes'))}
      ${indicador(reais(r.financeiro.custos), 'custos dos eventos')}
      ${indicador(reais(r.financeiro.patrocinios), 'patrocínios')}
      ${indicador(reais(r.financeiro.saldo), 'saldo')}
    </div>
    ${r.visitas.por_motivo.length ? `<div class="cartao"><h3>Visitas por motivo</h3>${tabela(['Motivo', 'Visitas'], r.visitas.por_motivo.map((m) => [esc(m.motivo), numero(m.n)]), '')}</div>` : ''}
    <div class="cartao"><h3>Evento por evento</h3>
      ${tabela(['Evento', 'Data', 'Inscritos', 'Presentes', 'Comparecimento', 'Horas', 'NPS', 'Custos', 'Patrocínio'],
        r.eventos.map((e) => [`<a href="#/evento/${e.id}">${esc(e.nome)}</a>`, fmtQuando(e.quando) || 'sem data', numero(e.inscritos),
          e.realizado ? numero(e.presentes) : 'programado', e.realizado && e.inscritos ? `${Math.round((e.presentes / e.inscritos) * 100)}%` : '–', e.horas ? numero(e.horas) : '–',
          e.respostas ? numero(e.nps) : '–', e.custos ? reais(e.custos) : '–', e.patrocinios ? reais(e.patrocinios) : '–']),
        'Nenhum evento neste ano.')}
    </div>
    <div class="grade-mensagens">
      <div class="cartao" style="margin:0"><h3>Corretoras mais presentes</h3>
        ${tabela(['Corretora', 'Presenças', 'Pessoas'], r.corretoras.map((c) => [esc(c.nome || 'sem nome'), numero(c.presencas), numero(c.pessoas)]), 'Sem presenças ainda.')}</div>
      ${r.seguradoras.length ? `<div class="cartao" style="margin:0"><h3>Seguradoras e parceiros presentes</h3>
        ${tabela(['Empresa', 'Presenças', 'Pessoas'], r.seguradoras.map((c) => [esc(c.nome || 'sem nome'), numero(c.presencas), numero(c.pessoas)]), '')}</div>` : ''}
      <div class="cartao" style="margin:0"><h3>Apoio aos eventos</h3>
        ${tabela(['Parceiro', 'Eventos', 'Presenças'], r.parceiros.map((p) => [esc(p.nome), numero(p.eventos), numero(p.presencas)]), 'Nenhum evento com parceiro neste ano.')}</div>
    </div>
    <p class="pequeno suave">Presença é a inscrição com entrada confirmada. Entram nas somas os eventos que já começaram. Horas de engajamento: horas de palestra de cada evento multiplicadas pelos presentes.</p>`;
  $('#ano').addEventListener('change', (e) => { location.hash = `#/resultados/${e.target.value}`; });
}

// ---------- Pessoas ----------
function cartaoPessoa(p) {
  const contato = [p.telefone && fmtTel(p.telefone), p.email].filter(Boolean).join(' · ');
  return `
    <li class="registro">
      <div class="linha entre" style="gap:6px"><b>${esc(p.nome)}</b>${p.perfil === 'parceiro' ? '<span class="selo azul">Seguradora/parceiro</span>' : ''}<span class="selo ${p.presencas ? 'verde' : ''}">${plural(p.presencas, 'presença', 'presenças')}</span></div>
      <div class="pequeno">${esc([p.cpf, p.empresa].filter(Boolean).join(' · '))}${p.associado ? ' · <b>associado</b>' : ''}</div>
      <div class="pequeno suave">${esc(contato)}</div>
      <details class="pequeno"><summary>Histórico: ${plural(p.inscricoes, 'inscrição', 'inscrições')}, ${plural(p.horas, 'hora', 'horas')} de palestra</summary>
        <ul class="lista-simples">${p.eventos.map((e) => `<li><span>${esc(e.evento)}<br><span class="suave">${fmtQuando(e.quando)}</span></span><span class="selo ${e.entrada ? 'verde' : ''}">${e.entrada ? `Entrou ${fmtHora(e.entrada)}` : 'Sem entrada'}</span></li>`).join('')}</ul>
      </details>
    </li>`;
}

export async function telaPessoas(tela) {
  const { anos } = await api('/api/resultados');
  const filtro = { ano: '', busca: '' };
  tela.innerHTML = `
    ${abas('pessoas')}
    <div class="cartao">
      <div class="grade">
        <label>Ano <select data-filtro="ano"><option value="">Todos os anos</option>${anos.map((a) => `<option>${a}</option>`).join('')}</select></label>
        <label>Nome, corretora, e-mail ou CPF <input type="search" data-filtro="busca"></label>
      </div>
      <div class="linha entre"><span class="pequeno suave" id="total-pessoas"></span><a class="botao claro mini" id="baixar-pessoas" download>Baixar planilha</a></div>
      <p class="pequeno suave" style="margin:8px 0 0">A planilha tem CPF e contatos: use só para os eventos do Sincor-GO e guarde com cuidado.</p>
    </div>
    <ul class="lista-registro" id="lista-pessoas"></ul>
    <button type="button" class="botao claro grande" id="mais-pessoas" hidden>Mostrar mais</button>`;
  let pagina = 0;
  let pedido = 0;
  const consulta = () => new URLSearchParams(Object.entries(filtro).filter(([, v]) => v)).toString();
  const carregar = async (continuar = false) => {
    pagina = continuar ? pagina + 1 : 0;
    const meu = ++pedido;
    $('#baixar-pessoas').href = `/api/pessoas.csv?${consulta()}`;
    const r = await api(`/api/pessoas?${consulta()}&pagina=${pagina}`);
    if (meu !== pedido || !$('#lista-pessoas')) return;
    if (!continuar) $('#total-pessoas').textContent = plural(r.total, 'pessoa', 'pessoas');
    const html = r.itens.map(cartaoPessoa).join('');
    if (continuar) $('#lista-pessoas').insertAdjacentHTML('beforeend', html);
    else $('#lista-pessoas').innerHTML = html || '<li class="cartao suave">Ninguém encontrado.</li>';
    $('#mais-pessoas').hidden = !r.mais;
  };
  let espera;
  tela.querySelectorAll('[data-filtro]').forEach((campo) => campo.addEventListener(campo.type === 'search' ? 'input' : 'change', () => {
    filtro[campo.dataset.filtro] = campo.value.trim();
    clearTimeout(espera);
    espera = setTimeout(() => carregar(), campo.type === 'search' ? 350 : 0);
  }));
  $('#mais-pessoas').addEventListener('click', () => carregar(true));
  await carregar();
}
