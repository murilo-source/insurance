// Associados: painel, quadro, ficha, contribuições (adimplência), pedidos, benefícios e ajustes.
// O servidor trava cada ação pelo perfil; aqui só se mostra ou esconde o botão.
import { api, esc, $, fmtDoc, fmtTel, fmtHora, mascaras, dadosForm } from '/comum.js';
import { GLIFO } from '/menu.js';

let ui; // { tela, janela, abrirJanela, aoEnviar, perfil: () => 'gestor' | 'secretaria' | 'financeiro' | 'consulta' }
export function prepararAssociados(u) { ui = u; }

const perfil = () => ui.perfil();
const cadastra = () => ['gestor', 'secretaria'].includes(perfil());
const lanca = () => ['gestor', 'financeiro'].includes(perfil());
const dirige = () => perfil() === 'gestor';

const iniciais = (n) => String(n || '').trim().split(/\s+/).filter(Boolean).map((p) => p[0]).filter((c) => /\p{L}/u.test(c)).slice(0, 2).join('').toUpperCase();
const dia = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '');
const real = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const maiuscula = (t) => String(t || '').replace(/^./, (c) => c.toUpperCase());
const opcoes = (pares, atual) => pares.map(([v, t]) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(t)}</option>`).join('');
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const competencia = (c) => (/^\d{4}-\d{2}$/.test(c) ? `${MESES[Number(c.slice(5)) - 1]}/${c.slice(0, 4)}` : c);
const mesAtual = (hoje) => hoje.slice(0, 7);
const pct = (v) => `${String(Number(v)).replace('.', ',')}%`;
const parcelaDe = (c) => (c.parcela ? ` · ${c.parcela}/${c.parcelas}` : '');
const nomeContrib = (c) => `${c.descricao}${c.plano === 'mensal' || /^\d{4}-\d{2}$/.test(c.competencia) ? ` ${competencia(c.competencia)}` : ''}${parcelaDe(c)}`;
// Abaixo do valor: o cheio riscado e o que já foi abatido.
const valorComDesconto = (c) => (Number(c.desconto) > 0 && c.valor_cheio
  ? `<br><span class="pequeno suave" title="${esc(c.desconto_motivo ? `Desconto: ${c.desconto_motivo}` : 'Desconto')}"><s>${real(c.valor_cheio)}</s> · −${real(c.desconto)}</span>` : '');

function formulario(titulo, campos, botao, enviar, { perigo = false, verde = false, larga = false } = {}) {
  ui.abrirJanela(`<form id="f-janela">
    <h2>${esc(titulo)}</h2>${campos}
    <div class="aviso erro aviso-form" hidden></div>
    <div class="linha"><button class="botao ${perigo ? 'perigo' : verde ? 'verde' : ''}" type="submit">${esc(botao)}</button><button class="botao claro" type="button" data-fechar>Voltar</button></div>
  </form>`);
  if (larga) ui.janela.classList.add('larga');
  const form = $('#f-janela');
  form.querySelector('[data-fechar]').addEventListener('click', () => ui.janela.close());
  ui.aoEnviar(form, async () => {
    const r = await enviar(dadosForm(form), form);
    if (r !== false) ui.janela.close();
  });
  return form;
}

// Situação do associado em selos: quadro, atraso e direitos.
function selos(a) {
  const s = [];
  if (a.status === 'desligado') s.push('<span class="selo cinza">Desligado</span>');
  else if (a.status === 'suspenso') s.push('<span class="selo vermelho">Suspenso</span>');
  else s.push('<span class="selo verde">Ativo</span>');
  if (a.status !== 'desligado') {
    if (a.atrasadas) s.push(`<span class="selo ouro">${a.atrasadas === 1 ? '1 em atraso' : `${a.atrasadas} em atraso`}</span>`);
    if (a.status === 'ativo' && !a.com_direitos) s.push('<span class="selo vermelho">Benefícios pausados</span>');
    if (!a.tem_acesso) s.push('<span class="selo cinza">Sem acesso à área</span>');
  }
  return s.join(' ');
}

// ================= Descontos e alçadas =================
const SIT_DESCONTO = { pendente: ['ouro', 'Aguardando gestor'], aprovado: ['verde', 'Aprovado'], recusado: ['vermelho', 'Recusado'], sem_efeito: ['cinza', 'Sem efeito'] };
// Pedido de desconto acima da alçada: quem pediu, quanto, por quê; o gestor (outro, não quem pediu) aprova ou recusa.
function listaDescontos(lista, eu, { comNome = false } = {}) {
  return `<ul class="lista-descontos">${lista.map((x) => {
    const [cor, nome] = SIT_DESCONTO[x.situacao];
    const decide = dirige() && x.situacao === 'pendente' && x.pedido_por_id !== eu;
    return `<li><div class="linha entre" style="gap:8px"><span><b>${pct(x.percentual)} · ${real(x.valor)}</b>${comNome ? ` · <a href="#/associado/${x.associado_id}">${esc(x.nome)}</a>` : ''}</span><span class="selo ${cor}">${nome}</span></div>
      <span class="pequeno">${x.sobre ? `${esc(x.sobre)} · ` : ''}${esc(x.motivo)}</span>
      <span class="pequeno suave">Pedido por ${esc(x.pedido_por)} em ${fmtHora(x.pedido_em)}${x.decidido_por ? ` · ${x.situacao === 'recusado' ? 'recusado' : 'decidido'} por ${esc(x.decidido_por)}${x.resposta ? `: ${esc(x.resposta)}` : ''}` : ''}</span>
      ${decide ? `<div class="linha" style="gap:6px;margin-top:6px"><button class="botao verde mini" data-aprovar-desc="${x.id}">Aprovar</button><button class="botao perigo mini" data-recusar-desc="${x.id}">Recusar</button></div>`
        : dirige() && x.situacao === 'pendente' ? '<span class="pequeno suave">Seu pedido: outro gestor decide.</span>' : ''}</li>`;
  }).join('')}</ul>`;
}
function ligarDescontos(raiz, lista, eu, depois) {
  const de = (id) => lista.find((x) => String(x.id) === String(id));
  raiz.querySelectorAll('[data-aprovar-desc]').forEach((b) => b.addEventListener('click', () => {
    const x = de(b.dataset.aprovarDesc);
    formulario('Aprovar desconto', `<p>Desconto de <b>${pct(x.percentual)} (${real(x.valor)})</b>${x.nome ? ` para <b>${esc(x.nome)}</b>` : ''}, pedido por ${esc(x.pedido_por)}.</p>
      <p class="pequeno">Motivo: ${esc(x.motivo)}</p><label>Observação <span class="opcional">(opcional)</span><input type="text" name="resposta" maxlength="300"></label>`,
    'Aprovar', async (v) => { await api(`/api/associados/descontos/${x.id}/decidir`, { body: { aprovar: true, resposta: v.resposta } }); await depois(); }, { verde: true });
  }));
  raiz.querySelectorAll('[data-recusar-desc]').forEach((b) => b.addEventListener('click', () => {
    const x = de(b.dataset.recusarDesc);
    formulario('Recusar desconto', `<p>A contribuição continua pelo valor sem esse desconto.</p><label>Por quê <textarea name="resposta" rows="2" maxlength="300" required></textarea></label>`,
      'Recusar', async (v) => { await api(`/api/associados/descontos/${x.id}/decidir`, { body: { aprovar: false, resposta: v.resposta } }); await depois(); }, { perigo: true });
  }));
}

// ================= Painel =================
export async function telaPainelAssociados() {
  const d = await api('/api/associados/painel');
  const [filiacoes, pedidos, descontos, eu] = await Promise.all([
    cadastra() ? api('/api/associados/filiacoes') : Promise.resolve([]),
    api('/api/associados-pedidos?filtro=abertos'),
    d.descontos_pendentes ? api('/api/associados/descontos?situacao=pendente') : Promise.resolve([]),
    api('/api/eu'),
  ]);
  const maior = Math.max(1, ...d.meses.map((m) => Number(m.valor)));
  const meses = [];
  for (let i = 11; i >= 0; i--) {
    const t = new Date(`${d.hoje.slice(0, 7)}-15T12:00:00Z`);
    t.setUTCMonth(t.getUTCMonth() - i);
    const chave = t.toISOString().slice(0, 7);
    meses.push({ chave, valor: Number(d.meses.find((m) => m.mes === chave)?.valor || 0) });
  }
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Associados</h1>
      <div class="linha">${cadastra() ? '<a class="botao" href="#/associados?novo=1">Novo associado</a>' : ''}${lanca() ? '<a class="botao verde" href="#/contribuicoes?lote=1">Lançar contribuições</a>' : ''}</div></div>
    ${d.ajustes.pausa_dias === null ? `<div class="aviso atencao">Atraso ainda não pausa os benefícios: a Diretoria não definiu a tolerância.${dirige() ? ' <a href="#/assoc-ajustes">Definir</a>' : ''}</div>` : ''}
    <div class="sup-numeros assoc-numeros">
      <a class="cartao" href="#/associados?filtro=ativo"><b>${d.ativos}</b><span>Ativos</span></a>
      <a class="cartao ${d.em_atraso ? 'alerta' : ''}" href="#/associados?filtro=atraso"><b>${d.em_atraso}</b><span>Em atraso · ${real(d.valor_atrasado)}</span></a>
      <a class="cartao ${d.suspensos ? 'alerta' : ''}" href="#/associados?filtro=suspenso"><b>${d.suspensos}</b><span>Suspensos</span></a>
      <a class="cartao" href="#/associados?filtro=sem_acesso"><b>${d.com_acesso}</b><span>Usam a área do associado</span></a>
    </div>
    <div class="duas-colunas" style="margin-top:16px">
      <div class="cartao"><div class="linha entre"><h2 style="margin:0">Recebido</h2><span class="pequeno suave">Mês ${real(d.recebido_mes)} · Ano ${real(d.recebido_ano)} · A vencer ${real(d.a_vencer)}</span></div>
        <div class="grafico" style="margin-top:14px" role="img" aria-label="Contribuições recebidas nos últimos 12 meses">${meses.map((m) => `
          <div class="coluna" title="${competencia(m.chave)}: ${real(m.valor)}"><span class="valor">${m.valor ? (m.valor >= 1000 ? `${Math.round(m.valor / 100) / 10}k` : Math.round(m.valor)) : ''}</span>
            <span class="trilho"><i style="height:${Math.round((m.valor / maior) * 100)}%"></i></span><span class="rotulo">${MESES[Number(m.chave.slice(5)) - 1]}</span></div>`).join('')}</div>
      </div>
      <div class="cartao"><div class="linha entre"><h2 style="margin:0">Pedidos</h2><a class="pequeno" href="#/assoc-pedidos">Ver todos</a></div>
        ${pedidos.linhas.length ? `<ul class="regua-acessos" style="margin-top:8px">${pedidos.linhas.slice(0, 6).map((p) => `<li><a href="#/assoc-pedido/${p.id}"><b>${esc(p.assunto)}</b></a>
          <small>${esc(p.nome)} · ${fmtHora(p.criado_em)}${p.status === 'andamento' ? ' · em andamento' : ''}</small></li>`).join('')}</ul>` : '<p class="pequeno suave" style="margin-top:8px">Nenhum pedido esperando.</p>'}
      </div>
    </div>
    ${descontos.length ? `<div class="cartao destaque-ouro"><h2>Descontos aguardando aprovação</h2>
      <p class="pequeno suave">Pedidos acima da alçada de quem lançou.${dirige() ? '' : ' Só um gestor decide.'}</p>${listaDescontos(descontos, eu.id, { comNome: true })}</div>` : ''}
    ${filiacoes.length ? `<div class="cartao"><h2>Filiações aprovadas pelo Comitê</h2>
      <p class="pequeno suave">Cadastre como associado para trazer os dados e os documentos da filiação.</p>
      <ul class="lista-simples">${filiacoes.map((f) => `<li><span><b>${esc(f.nome)}</b><br><span class="pequeno suave">${esc(fmtDoc(f.documento))} · ${esc(f.numero)} · aprovada em ${dia(f.concluida_em)}</span></span>
        <button class="botao verde mini" data-filiacao="${f.id}" data-nome="${esc(f.nome)}">Cadastrar como associado</button></li>`).join('')}</ul></div>` : ''}`;
  ligarDescontos(ui.tela, descontos, eu.id, telaPainelAssociados);
  ui.tela.querySelectorAll('[data-filiacao]').forEach((b) => b.addEventListener('click', () => {
    formulario(`Cadastrar ${b.dataset.nome}`, '<p>Entra no quadro como ativo, com a data da aprovação como filiação, e os documentos do cadastro vão para a ficha.</p>', 'Cadastrar', async () => {
      const r = await api(`/api/associados/filiacoes/${b.dataset.filiacao}`, { method: 'POST' });
      location.hash = `#/associado/${r.id}`;
    }, { verde: true });
  }));
}

// ================= Quadro (lista) =================
const FILTROS = [['quadro', 'Quadro'], ['ativo', 'Ativos'], ['atraso', 'Em atraso'], ['sem_direitos', 'Benefícios pausados'], ['suspenso', 'Suspensos'], ['sem_acesso', 'Sem acesso à área'], ['desligado', 'Desligados']];

export async function telaListaAssociados() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const filtro = FILTROS.some(([f]) => f === qs.get('filtro')) ? qs.get('filtro') : 'quadro';
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Quadro de associados</h1>
      <div class="linha">${cadastra() ? '<button class="botao claro" id="importar">Importar planilha</button><button class="botao" id="novo">Novo associado</button>' : ''}</div></div>
    <nav class="sup-filtros abas-links">${FILTROS.map(([f, t]) => `<a href="#/associados?filtro=${f}" class="${f === filtro ? 'ativo' : ''}">${t}</a>`).join('')}</nav>
    <input type="search" id="busca" placeholder="Buscar por nome, CPF, CNPJ ou SUSEP" style="width:100%;margin-bottom:14px">
    <div id="lista"><p class="suave">Carregando…</p></div>`;
  const carregar = async () => {
    const r = await api(`/api/associados?filtro=${filtro}&busca=${encodeURIComponent($('#busca').value)}`);
    $('#lista').innerHTML = r.linhas.length ? `${r.linhas.map((a) => `
      <a class="cartao pessoa-acesso" href="#/associado/${a.id}">
        <span class="avatar">${esc(iniciais(a.nome))}</span>
        <span class="pessoa-texto"><span class="linha entre"><b>${esc(a.nome)}</b><span class="linha">${selos(a)}</span></span>
          <span class="pequeno suave">${esc([fmtDoc(a.documento), a.susep && `SUSEP ${a.susep}`, a.cidade, a.atrasadas ? `${real(a.valor_atrasado)} desde ${dia(a.atraso_desde)}` : a.ultimo_pagamento && `pagou em ${dia(a.ultimo_pagamento)}`].filter(Boolean).join(' · '))}</span></span>
      </a>`).join('')}${r.total > r.linhas.length ? `<p class="pequeno suave">Mostrando ${r.linhas.length} de ${r.total}. Use a busca.</p>` : ''}`
      : '<div class="cartao suave">Ninguém nesta lista.</div>';
  };
  let espera;
  $('#busca').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(carregar, 250); });
  $('#novo')?.addEventListener('click', novoAssociado);
  $('#importar')?.addEventListener('click', importar);
  await carregar();
  if (qs.get('novo') === '1' && cadastra()) { history.replaceState(null, '', '#/associados'); novoAssociado(); }
}

const camposCadastro = (a = {}) => `
  <div class="grade">
    <label>Nome ou razão social <input type="text" name="nome" required maxlength="200" value="${esc(a.nome || '')}"></label>
    <label>Tipo <select name="tipo">${opcoes([['corretor', 'Corretor ou corretora'], ['parceiro', 'Parceiro']], a.tipo || 'corretor')}</select></label>
  </div>
  <div class="grade">
    <label>Registro SUSEP <span class="opcional">(opcional)</span><input type="text" name="susep" maxlength="40" value="${esc(a.susep || '')}"></label>
    <label>Filiado em <input type="date" name="filiado_em" value="${esc(a.filiado_em || '')}"></label>
  </div>
  <div class="grade">
    <label>E-mail <span class="opcional">(opcional)</span><input type="email" name="email" maxlength="160" autocapitalize="none" value="${esc(a.email || '')}"></label>
    <label>Celular <span class="opcional">(opcional)</span><input type="tel" name="telefone" data-mascara="tel" value="${esc(a.telefone ? fmtTel(a.telefone) : '')}"></label>
  </div>
  ${camposEndereco(a)}
  <label>Observações <span class="opcional">(só a equipe vê)</span><textarea name="observacoes" rows="2" maxlength="2000">${esc(a.observacoes || '')}</textarea></label>`;

// "Rua X, 10, sala 2 · Setor Y · Goiânia/GO · CEP 74000-000"
export const enderecoLinha = (a) => [[a.rua, a.numero, a.complemento].filter(Boolean).join(', '), a.bairro,
  [a.cidade, a.uf].filter(Boolean).join('/'), a.cep && `CEP ${a.cep.slice(0, 5)}-${a.cep.slice(5)}`].filter(Boolean).join(' · ');
// Endereço: o CEP preenche rua, bairro, cidade e UF (o mesmo em todas as telas).
export const camposEndereco = (a = {}) => `
  <fieldset class="bloco-endereco"><legend>Endereço <span class="opcional">(opcional)</span></legend>
    <div class="grade endereco">
      <label class="e-cep">CEP <input type="text" name="cep" inputmode="numeric" autocomplete="postal-code" data-mascara="cep" data-busca-cep value="${esc(a.cep ? `${a.cep.slice(0, 5)}-${a.cep.slice(5)}` : '')}"></label>
      <label class="e-rua">Rua <input type="text" name="rua" maxlength="160" autocomplete="address-line1" value="${esc(a.rua || '')}"></label>
      <label class="e-num">Número <input type="text" name="numero" maxlength="20" value="${esc(a.numero || '')}"></label>
      <label class="e-comp">Complemento <input type="text" name="complemento" maxlength="80" autocomplete="address-line2" value="${esc(a.complemento || '')}"></label>
      <label class="e-bairro">Bairro <input type="text" name="bairro" maxlength="80" value="${esc(a.bairro || '')}"></label>
      <label class="e-cidade">Cidade <input type="text" name="cidade" maxlength="80" autocomplete="address-level2" value="${esc(a.cidade || '')}"></label>
      <label class="e-uf">UF <input type="text" name="uf" maxlength="2" autocapitalize="characters" autocomplete="address-level1" value="${esc(a.uf || '')}"></label>
    </div>
  </fieldset>`;

function novoAssociado() {
  const form = formulario('Novo associado', `
    <label>CPF ou CNPJ <input type="text" name="documento" inputmode="numeric" data-mascara="doc" data-preenche="nome" data-preenche-susep="susep"
      data-preenche-telefone="telefone" data-preenche-email="email" data-campos-endereco="" required></label>
    ${camposCadastro()}`, 'Cadastrar', async (v) => {
    const r = await api('/api/associados', { body: v });
    location.hash = `#/associado/${r.id}`;
  }, { larga: true });
  mascaras(form);
  form.documento.focus();
}

function importar() {
  ui.abrirJanela(`<h2>Importar planilha</h2>
    <p class="pequeno suave">Arquivo .xlsx ou .csv com uma coluna de CPF ou CNPJ e uma de nome. Uma coluna "Tipo" com "Parceiro" marca os parceiros. Quem já está no quadro tem o nome atualizado.</p>
    <input type="file" id="arquivo" accept=".xlsx,.csv,.txt">
    <label class="marcar" style="margin-top:12px"><input type="checkbox" id="substituir">
      <span>Esta planilha é o quadro completo: quem não estiver nela é desligado (fica registrado).</span></label>
    <div id="previa"></div>
    <div class="linha" style="margin-top:12px"><button class="botao claro" type="button" data-fechar>Fechar</button></div>`);
  ui.janela.querySelector('[data-fechar]').addEventListener('click', () => ui.janela.close());
  const enviar = (confirmar) => {
    const f = $('#arquivo').files[0];
    const qs = new URLSearchParams({ arquivo: f.name, substituir: $('#substituir').checked ? '1' : '0', confirmar: confirmar ? '1' : '0' });
    return api(`/api/associados/importar?${qs}`, { raw: f });
  };
  const previa = async () => {
    if (!$('#arquivo').files[0]) return;
    const lugar = $('#previa');
    try {
      const r = await enviar(false);
      lugar.innerHTML = `<div class="aviso ${r.ignoradas || r.sairiam ? 'atencao' : 'ok'}">
          ${r.validos} documentos válidos em ${r.linhas} linhas: ${r.novos} novos${r.ignoradas ? `; ${r.ignoradas} linha(s) sem CPF/CNPJ válido ficam de fora` : ''}.
          ${r.sairiam ? `<br><b>${r.sairiam} associado(s) do quadro não estão na planilha e serão desligados.</b>` : ''}</div>
        <p class="pequeno suave">Exemplos lidos: ${r.amostra.map((a) => `${esc(a.nome)} (${esc(fmtDoc(a.documento))})`).join('; ')}</p>
        <button class="botao ${r.sairiam ? 'perigo' : 'verde'}" id="gravar">Gravar no quadro</button>`;
      $('#gravar').addEventListener('click', async (e) => {
        e.target.disabled = true;
        try {
          const g = await enviar(true);
          lugar.innerHTML = `<div class="aviso ok">Gravado: ${g.validos} associados (${g.novos} novos).</div>`;
          if (location.hash.startsWith('#/associados')) telaListaAssociados();
        } catch (err) { lugar.innerHTML = `<div class="aviso erro">${esc(err.message)}</div>`; }
      });
    } catch (e) { lugar.innerHTML = `<div class="aviso erro">${esc(e.message)}</div>`; }
  };
  $('#arquivo').addEventListener('change', previa);
  $('#substituir').addEventListener('change', previa);
}

// ================= Ficha =================
export async function telaFichaAssociado(id) {
  const d = await api(`/api/associados/ficha/${Number(id)}`);
  const a = d.associado;
  const recarregar = () => telaFichaAssociado(id);
  const ativo = a.status !== 'desligado';
  const contrib = (c) => {
    const sit = c.situacao === 'paga' ? `<span class="selo verde">Paga ${dia(c.pago_em)}</span>`
      : c.situacao === 'cancelada' ? '<span class="selo cinza">Cancelada</span>'
        : c.atrasada ? '<span class="selo vermelho">Atrasada</span>' : '<span class="selo azul">Em aberto</span>';
    const acoes = !lanca() ? '' : c.situacao === 'aberta'
      ? `<button class="botao verde mini" data-baixa="${c.id}">Dar baixa</button>${c.desconto_pedido ? '' : `<button class="botao roxo mini" data-desconto="${c.id}">Desconto</button>`}<button class="botao perigo mini" data-cancelar="${c.id}">Cancelar</button>`
      : c.situacao === 'paga' ? `<button class="botao claro mini" data-estorno="${c.id}">Estornar</button>` : '';
    return `<tr class="${c.situacao === 'cancelada' ? 'cancelado' : ''}"><td><b>${esc(c.descricao)}${esc(parcelaDe(c))}</b><br><span class="pequeno suave">${esc(c.plano === 'mensal' ? competencia(c.competencia) : (d.planos?.[c.plano] || c.competencia))}</span></td>
      <td data-rotulo="Vence">${dia(c.vencimento)}</td><td data-rotulo="Valor" style="text-align:right">${real(c.valor_pago || c.valor)}${c.meio ? `<br><span class="pequeno suave">${esc(d.meios[c.meio] || c.meio)}</span>` : valorComDesconto(c)}</td>
      <td data-rotulo="Situação">${sit}${c.desconto_pedido ? `<br><span class="selo ouro">Desconto de ${real(c.desconto_pedido)} aguardando</span>` : ''}${c.motivo ? `<br><span class="pequeno suave">${esc(c.motivo)}</span>` : ''}</td><td data-rotulo=""><div class="linha" style="justify-content:flex-end;gap:6px">${acoes}</div></td></tr>`;
  };
  ui.tela.innerHTML = `
    <p class="pequeno" style="margin:0 0 12px"><a href="#/associados">‹ Quadro</a></p>
    <div class="cartao"><div class="cabeca-ficha"><span class="avatar grande">${esc(iniciais(a.nome))}</span>
      <div style="flex:1;min-width:0"><h1 style="margin:0">${esc(a.nome)}</h1>
        <div class="suave">${esc([fmtDoc(a.documento), a.susep && `SUSEP ${a.susep}`, a.tipo === 'parceiro' ? 'Parceiro' : null].filter(Boolean).join(' · '))}</div>
        <div class="chips" style="margin-top:8px">${selos(a)}</div>
        ${a.status_motivo ? `<p class="pequeno suave" style="margin:6px 0 0">${esc(a.status_motivo)}</p>` : ''}</div>
      <div class="linha">
        ${cadastra() ? '<button type="button" class="botao claro" id="editar">Editar</button>' : ''}
        ${cadastra() && ativo ? `<button type="button" class="botao claro" id="convite">${a.tem_acesso ? 'Nova senha da área' : d.convite_aberto ? 'Novo convite da área' : 'Convidar para a área'}</button>` : ''}
        ${cadastra() ? `<button type="button" class="botao ${a.status === 'ativo' ? 'perigo' : 'verde'}" id="situacao">${a.status === 'ativo' ? 'Suspender ou desligar' : 'Mudar situação'}</button>` : ''}
      </div>
    </div></div>
    <div class="duas-colunas">
      <div>
        <div class="cartao"><div class="linha entre"><h2 style="margin:0">Contribuições</h2>${lanca() && ativo ? '<button class="botao verde mini" id="lancar">Lançar</button>' : ''}</div>
          ${a.atrasadas ? `<div class="aviso atencao">${real(a.valor_atrasado)} em atraso desde ${dia(a.atraso_desde)}.</div>` : ''}
          ${d.contribuicoes.length ? `<div class="rolagem"><table class="empilha"><thead><tr><th>Contribuição</th><th>Vence</th><th style="text-align:right">Valor</th><th>Situação</th><th></th></tr></thead>
            <tbody>${d.contribuicoes.map(contrib).join('')}</tbody></table></div>` : '<p class="pequeno suave">Nenhuma contribuição lançada.</p>'}
        </div>
        ${d.descontos.length ? `<div class="cartao"><h2>Descontos</h2>${listaDescontos(d.descontos.slice(0, 8), d.eu)}</div>` : ''}
        <div class="cartao"><h2>Pedidos</h2>
          ${d.pedidos.length ? `<ul class="regua-acessos">${d.pedidos.map((p) => `<li><span><a href="#/assoc-pedido/${p.id}">${esc(p.assunto)}</a> <span class="selo ${p.status === 'atendido' ? 'verde' : p.status === 'recusado' ? 'vermelho' : 'ouro'}">${esc(d.pedido_status[p.status])}</span></span>
            <small>${fmtHora(p.criado_em)}</small></li>`).join('')}</ul>` : '<p class="pequeno suave">Nenhum pedido.</p>'}
        </div>
        ${perfil() !== 'consulta' ? `<div class="cartao"><div class="linha entre"><h2 style="margin:0">Documentos</h2>${cadastra() ? '<label class="botao claro mini" style="margin:0">Anexar<input type="file" id="anexar" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx"></label>' : ''}</div>
          ${d.documentos.length ? `<ul class="lista-simples" style="margin-top:8px">${d.documentos.map((x) => `<li><span><a href="/api/associados/documentos/${x.id}?ver=1" target="_blank" rel="noopener">${esc(x.nome)}</a><br>
            <span class="pequeno suave">${x.origem === 'filiacao' ? 'Da filiação' : esc(x.enviado_por)} · ${fmtHora(x.criado_em)}</span></span>
            ${cadastra() && x.origem !== 'filiacao' ? `<button class="link-apagar" data-apagar-doc="${x.id}" data-nome="${esc(x.nome)}">Apagar</button>` : ''}</li>`).join('')}</ul>` : '<p class="pequeno suave" style="margin-top:8px">Nenhum documento.</p>'}
        </div>` : ''}
      </div>
      <div class="cartao"><h2>Dados</h2>
        <dl class="dados">
          <dt>Situação</dt><dd>${esc(d.status[a.status])}${a.status !== 'desligado' ? (a.com_direitos ? ' · benefícios liberados' : ' · benefícios pausados') : ''}</dd>
          <dt>Filiado em</dt><dd>${a.filiado_em ? dia(a.filiado_em) : '—'}</dd>
          <dt>E-mail</dt><dd>${esc(a.email || '—')}</dd>
          <dt>Celular</dt><dd>${a.telefone ? esc(fmtTel(a.telefone)) : '—'}</dd>
          <dt>Endereço</dt><dd>${esc(enderecoLinha(a) || '—')}</dd>
          <dt>Área do associado</dt><dd>${a.tem_acesso ? (a.ultimo_acesso ? `Entrou em ${fmtHora(a.ultimo_acesso)}` : 'Senha criada') : d.convite_aberto ? 'Convite enviado' : 'Sem acesso'}</dd>
          <dt>Último pagamento</dt><dd>${a.ultimo_pagamento ? dia(a.ultimo_pagamento) : '—'}</dd>
          <dt>Carteirinha</dt><dd><a href="/carteira/${esc(a.carteira)}" target="_blank" rel="noopener">${esc(a.carteira)}</a></dd>
        </dl>
        ${a.observacoes ? `<p class="pequeno" style="margin-top:12px;white-space:pre-line">${esc(a.observacoes)}</p>` : ''}
        ${cadastra() && a.tem_acesso ? '<p style="margin-top:12px"><button class="link-apagar" id="bloquear">Tirar o acesso à área</button></p>' : ''}
        <h3 style="margin-top:16px">Registro</h3>
        ${d.registro.length ? `<ul class="regua-acessos">${d.registro.map((r) => `<li><span>${esc(maiuscula(r.acao))}</span><small>${esc(r.autor_nome)} · ${fmtHora(r.quando)}</small></li>`).join('')}</ul>` : '<p class="pequeno suave">Nada registrado ainda.</p>'}
      </div>
    </div>`;

  $('#editar')?.addEventListener('click', () => {
    const form = formulario('Editar cadastro', camposCadastro(a), 'Salvar', async (v) => {
      await api(`/api/associados/ficha/${a.id}`, { method: 'PATCH', body: v });
      await recarregar();
    }, { larga: true });
    mascaras(form);
  });
  $('#situacao')?.addEventListener('click', () => {
    const pares = Object.entries(d.status).filter(([k]) => k !== a.status);
    const form = formulario('Situação no quadro', `
      <label>Nova situação <select name="status">${opcoes(pares, pares[0][0])}</select></label>
      <label id="campo-motivo">Motivo <span class="opcional">(fica no registro)</span><textarea name="motivo" rows="2" maxlength="300"></textarea></label>
      <p class="pequeno suave" id="explica-situacao"></p>`, 'Confirmar', async (v) => {
      await api(`/api/associados/ficha/${a.id}/situacao`, { body: v });
      await recarregar();
    });
    const explica = () => {
      const s = form.status.value;
      $('#explica-situacao').textContent = {
        ativo: 'Volta a ter os benefícios e o preço de associado (se não houver atraso além da tolerância).',
        suspenso: 'Continua no quadro e entra na área, mas perde os benefícios e o preço de associado nos eventos.',
        desligado: 'Sai do quadro e perde o acesso à área. As contribuições e o histórico ficam guardados.',
      }[s];
      form.motivo.required = s !== 'ativo';
    };
    form.status.addEventListener('change', explica);
    explica();
  });
  $('#convite')?.addEventListener('click', async () => {
    const r = await api(`/api/associados/ficha/${a.id}/convite`, { method: 'POST' });
    ui.abrirJanela(`<h2>Link da área do associado</h2>
      <p>Envie para <b>${esc(a.nome)}</b>. Vale por ${r.dias} dias e uma vez só. O associado cria a senha e entra com o CPF ou CNPJ.</p>
      <textarea rows="5" readonly id="msg-convite">${esc(r.mensagem)}</textarea>
      <div class="linha" style="margin-top:12px">
        <button type="button" class="botao" id="copiar-convite">Copiar mensagem</button>
        <a class="botao verde" href="${esc(r.whatsapp || `https://wa.me/?text=${encodeURIComponent(r.mensagem)}`)}" target="_blank" rel="noopener">Enviar pelo WhatsApp</a>
        <button type="button" class="botao claro" data-fechar>Fechar</button>
      </div>`);
    $('#copiar-convite').addEventListener('click', async (ev) => {
      try { await navigator.clipboard.writeText(r.mensagem); ev.target.textContent = 'Copiada'; } catch { $('#msg-convite').select(); }
    });
    ui.janela.querySelector('[data-fechar]').addEventListener('click', () => { ui.janela.close(); recarregar(); });
  });
  $('#bloquear')?.addEventListener('click', () => formulario('Tirar o acesso à área', '<p>A senha é apagada e o associado sai de todos os aparelhos. Para voltar, gere um novo convite.</p>', 'Tirar o acesso', async () => {
    await api(`/api/associados/ficha/${a.id}/bloquear-area`, { method: 'POST' });
    await recarregar();
  }, { perigo: true }));
  $('#anexar')?.addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try { await api(`/api/associados/ficha/${a.id}/documentos?nome=${encodeURIComponent(f.name)}`, { raw: f }); } catch (e) { alert(e.message); }
    recarregar();
  });
  ui.tela.querySelectorAll('[data-apagar-doc]').forEach((b) => b.addEventListener('click', () => formulario('Apagar documento', `<p>Apagar <b>${esc(b.dataset.nome)}</b>? Fica no registro.</p>`, 'Apagar', async () => {
    await api(`/api/associados/documentos/${b.dataset.apagarDoc}`, { method: 'DELETE' });
    await recarregar();
  }, { perigo: true })));
  $('#lancar')?.addEventListener('click', async () => {
    const aj = await api('/api/associados/ajustes');
    const form = formulario('Lançar contribuição', `${camposContribuicao(aj, d.hoje)}${camposDesconto(d.alcada)}<div id="previa-lanc" aria-live="polite"></div>`, 'Lançar', async (v) => {
      const r = await api(`/api/associados/ficha/${a.id}/contribuicoes`, { body: v });
      await recarregar();
      if (r.precisa_aprovacao) setTimeout(() => alert('Lançado pelo valor sem o desconto extra. O desconto ficou esperando a aprovação de um gestor.'), 50);
    }, { verde: true, larga: true });
    ligarFormaLancamento(form, aj);
    let espera;
    const previa = async () => {
      const v = dadosForm(form);
      if (!v.valor || !v.vencimento) { $('#previa-lanc').innerHTML = ''; return; }
      try {
        const r = await api(`/api/associados/ficha/${a.id}/contribuicoes`, { body: { ...v, previa: true } });
        $('#previa-lanc').innerHTML = `<div class="previa-plano">
          <table><tbody>${r.linhas.map((l) => `<tr><td>${esc(l.descricao)}${l.parcela ? ` · ${l.parcela}/${l.parcelas}` : ''}</td><td>${dia(l.vencimento)}</td><td style="text-align:right"><b>${real(l.valor)}</b></td></tr>`).join('')}</tbody></table>
          <p class="pequeno" style="margin:8px 0 0">Total <b>${real(r.total)}</b>${Number(r.regra) ? ` · desconto à vista ${real(r.regra)}` : ''}${Number(r.desconto) && !r.precisa_aprovacao ? ` · desconto ${pct(r.percentual)} (${real(r.desconto)})` : ''}</p>
          ${r.precisa_aprovacao ? `<div class="aviso atencao" style="margin-top:8px">Desconto de ${pct(r.percentual)} passa da sua alçada (${pct(r.alcada)}). Sai pelo valor acima e o desconto de ${real(r.desconto)} espera um gestor aprovar.</div>` : ''}
          ${r.aviso ? `<div class="aviso erro" style="margin-top:8px">${esc(r.aviso)}</div>` : ''}</div>`;
      } catch (e) { $('#previa-lanc').innerHTML = `<div class="aviso erro">${esc(e.message)}</div>`; }
    };
    form.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(previa, 350); });
    form.addEventListener('change', () => { clearTimeout(espera); espera = setTimeout(previa, 100); });
    previa();
  });
  ligarAcoesContribuicao(ui.tela, d.contribuicoes, d.meios, d.hoje, recarregar);
  ligarDescontos(ui.tela, d.descontos, d.eu, recarregar);
}

// Mensal, anuidade à vista ou anuidade parcelada. Os campos de cada forma aparecem conforme a escolha.
function camposContribuicao(aj, hoje) {
  const mes = mesAtual(hoje);
  const venc = `${mes}-${String(aj.padrao.dia).padStart(2, '0')}`;
  const ano = Number(hoje.slice(0, 4)) + (Number(hoje.slice(5, 7)) >= 11 ? 1 : 0);
  const reaisDe = (v) => (v ? String(v).replace('.', ',') : '');
  const formas = [['mensal', 'Mensal', 'Um mês'], ['anual', 'Anuidade à vista', aj.padrao.avista_pct ? `${pct(aj.padrao.avista_pct)} de desconto` : 'Ano inteiro'], ['parcelado', 'Anuidade parcelada', `Até ${aj.padrao.parcelas_max}x`]];
  return `<fieldset class="formas"><legend>Forma</legend>${formas.map(([v, t, sub], i) => `<label class="forma"><input type="radio" name="plano" value="${v}" ${i ? '' : 'checked'}><span><b>${t}</b><small>${esc(sub)}</small></span></label>`).join('')}</fieldset>
    <div class="grade" data-so="mensal">
      <label>Descrição <input type="text" name="descricao" maxlength="80" value="${esc(aj.padrao.descricao)}" list="descricoes"></label>
      <label>Competência <input type="month" name="competencia" value="${mes}"></label>
    </div>
    <datalist id="descricoes"><option value="Mensalidade"><option value="Contribuição associativa"><option value="Taxa"></datalist>
    <div class="grade" data-so="anual parcelado" hidden>
      <label>Ano <input type="number" name="ano" min="2020" max="2099" value="${ano}"></label>
      <label data-so="parcelado" hidden>Parcelas <input type="number" name="parcelas" min="2" max="${aj.padrao.parcelas_max}" value="${Math.min(10, aj.padrao.parcelas_max)}"></label>
    </div>
    <div class="grade">
      <label><span data-so="mensal anual">Vencimento</span><span data-so="parcelado" hidden>Vencimento da 1ª parcela</span> <input type="date" name="vencimento" required value="${venc}"></label>
      <label><span data-so="mensal">Valor (R$)</span><span data-so="anual parcelado" hidden>Valor da anuidade, sem desconto (R$)</span>
        <input type="text" name="valor" inputmode="decimal" required value="${esc(reaisDe(aj.padrao.valor))}" placeholder="0,00" data-mensal="${esc(reaisDe(aj.padrao.valor))}" data-anual="${esc(reaisDe(aj.padrao.anual))}"></label>
    </div>`;
}
// Desconto do lançamento individual: em % ou R$, sempre com motivo. A alçada de quem lança aparece junto.
const camposDesconto = (alcada) => `
    <details class="bloco-desconto"><summary>Dar desconto <span class="pequeno suave">(sua alçada: até ${pct(alcada)})</span></summary>
      <div class="grade">
        <label>Desconto <span class="campo-com-tipo"><input type="text" name="desconto" inputmode="decimal" placeholder="0"><select name="desconto_tipo" aria-label="Tipo do desconto"><option value="pct">%</option><option value="valor">R$</option></select></span></label>
        <label>Motivo <input type="text" name="desconto_motivo" maxlength="300" placeholder="Ex.: acordo da Diretoria"></label>
      </div>
    </details>`;
function ligarFormaLancamento(form, aj) {
  const valor = form.valor;
  const venc = form.vencimento;
  const dia = String(aj.padrao.dia).padStart(2, '0');
  let anterior = 'mensal';
  let vencAuto = venc.value;
  // Vencimento sugerido: o do mês da competência (mensal) ou janeiro do ano (anuidade), enquanto a pessoa não mudar.
  const sugerir = () => {
    if (venc.value !== vencAuto) return;
    const p = form.querySelector('[name=plano]:checked').value;
    const novo = p === 'mensal' ? (form.competencia.value ? `${form.competencia.value}-${dia}` : '') : (/^\d{4}$/.test(form.ano.value) ? `${form.ano.value}-01-${dia}` : '');
    if (novo) { venc.value = novo; vencAuto = novo; }
  };
  form.competencia.addEventListener('change', sugerir);
  form.ano.addEventListener('input', sugerir);
  const mostrar = () => {
    const p = form.querySelector('[name=plano]:checked').value;
    form.querySelectorAll('[data-so]').forEach((el) => { el.hidden = !el.dataset.so.split(' ').includes(p); });
    // Troca o valor sugerido entre mensal e anual, sem apagar o que a pessoa escreveu.
    const de = anterior === 'mensal' ? 'mensal' : 'anual';
    const para = p === 'mensal' ? 'mensal' : 'anual';
    if (de !== para && (!valor.value || valor.value === valor.dataset[de])) valor.value = valor.dataset[para] || '';
    anterior = p;
    sugerir();
  };
  form.querySelectorAll('[name=plano]').forEach((r) => r.addEventListener('change', mostrar));
  mostrar();
}

// Baixa, estorno e cancelamento: iguais na ficha e na lista de contribuições.
function ligarAcoesContribuicao(raiz, linhas, meios, hoje, depois) {
  const de = (id) => linhas.find((c) => String(c.id) === String(id));
  raiz.querySelectorAll('[data-baixa]').forEach((b) => b.addEventListener('click', () => {
    const c = de(b.dataset.baixa);
    formulario(`Baixa: ${c.descricao} ${competencia(c.competencia)}`, `
      ${c.nome ? `<p><b>${esc(c.nome)}</b></p>` : ''}
      <div class="grade">
        <label>Pago em <input type="date" name="pago_em" required value="${hoje}" max="${hoje}"></label>
        <label>Valor pago (R$) <input type="text" name="valor_pago" inputmode="decimal" value="${esc(String(c.valor).replace('.', ','))}"></label>
      </div>
      <label>Como foi pago <select name="meio" required><option value="">Escolha</option>${opcoes(Object.entries(meios), '')}</select></label>
      <label id="motivo-menor" hidden>Motivo do desconto <span class="opcional">(pagou menos que ${real(c.valor)})</span><input type="text" name="desconto_motivo" maxlength="300"></label>`,
    'Dar baixa', async (v) => { await api(`/api/contribuicoes/${c.id}/baixa`, { body: v }); await depois(); }, { verde: true });
    const f = $('#f-janela');
    const confere = () => {
      let n = String(f.valor_pago.value).replace(/[R$\s]/g, '');
      n = n.includes(',') ? Number(n.replace(/\./g, '').replace(',', '.')) : Number(n);
      const menor = n > 0 && n < Number(c.valor);
      $('#motivo-menor').hidden = !menor;
      f.desconto_motivo.required = menor;
    };
    f.valor_pago.addEventListener('input', confere);
  }));
  raiz.querySelectorAll('[data-desconto]').forEach((b) => b.addEventListener('click', async () => {
    const c = de(b.dataset.desconto);
    const { alcada } = await api(`/api/associados/ficha/${c.associado_id}`).catch(() => ({ alcada: 0 }));
    formulario(`Desconto: ${nomeContrib(c)}`, `<p>Em aberto: <b>${real(c.valor)}</b>${c.nome ? ` · ${esc(c.nome)}` : ''}</p>
      <div class="grade">
        <label>Desconto <span class="campo-com-tipo"><input type="text" name="desconto" inputmode="decimal" required placeholder="0"><select name="desconto_tipo" aria-label="Tipo do desconto"><option value="pct">%</option><option value="valor">R$</option></select></span></label>
        <label>Motivo <input type="text" name="desconto_motivo" maxlength="300" required></label>
      </div>
      <p class="pequeno suave">Sua alçada: até ${pct(alcada)}. Acima disso, o desconto espera um gestor aprovar.</p>`,
    'Dar desconto', async (v) => {
      const r = await api(`/api/contribuicoes/${c.id}/desconto`, { body: v });
      await depois();
      if (r.precisa_aprovacao) setTimeout(() => alert('Desconto acima da sua alçada: ficou esperando a aprovação de um gestor.'), 50);
    });
  }));
  raiz.querySelectorAll('[data-cancelar]').forEach((b) => b.addEventListener('click', () => {
    const c = de(b.dataset.cancelar);
    formulario(`Cancelar ${c.descricao} ${competencia(c.competencia)}`, '<label>Motivo <textarea name="motivo" rows="2" maxlength="300" required></textarea></label>',
      'Cancelar contribuição', async (v) => { await api(`/api/contribuicoes/${c.id}/cancelar`, { body: v }); await depois(); }, { perigo: true });
  }));
  raiz.querySelectorAll('[data-estorno]').forEach((b) => b.addEventListener('click', () => {
    const c = de(b.dataset.estorno);
    formulario(`Estornar a baixa de ${c.descricao} ${competencia(c.competencia)}`, '<p>A contribuição volta a ficar em aberto.</p><label>Motivo <textarea name="motivo" rows="2" maxlength="300" required></textarea></label>',
      'Estornar', async (v) => { await api(`/api/contribuicoes/${c.id}/estorno`, { body: v }); await depois(); }, { perigo: true });
  }));
}

// ================= Contribuições =================
const FILTROS_C = [['atraso', 'Em atraso'], ['aberta', 'Em aberto'], ['paga', 'Pagas'], ['cancelada', 'Canceladas'], ['todas', 'Todas']];

export async function telaContribuicoes() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const filtro = FILTROS_C.some(([f]) => f === qs.get('filtro')) ? qs.get('filtro') : 'atraso';
  const comp = qs.get('competencia') || '';
  const d = await api(`/api/contribuicoes?filtro=${filtro}&competencia=${encodeURIComponent(comp)}`);
  const total = d.linhas.reduce((s, c) => s + Number(c.situacao === 'paga' ? c.valor_pago : c.valor), 0);
  const recarregar = () => telaContribuicoes();
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Contribuições</h1>
      <div class="linha"><button class="botao claro" id="planilha" ${d.linhas.length ? '' : 'disabled'}>Baixar planilha</button>${lanca() ? '<button class="botao verde" id="lote">Lançar em lote</button>' : ''}</div></div>
    <nav class="sup-filtros abas-links">${FILTROS_C.map(([f, t]) => `<a href="#/contribuicoes?filtro=${f}${comp ? `&competencia=${comp}` : ''}" class="${f === filtro ? 'ativo' : ''}">${t}</a>`).join('')}</nav>
    <div class="linha entre" style="margin-bottom:12px">
      <label style="margin:0;min-width:200px">Competência <select id="competencia"><option value="">Todas</option>${opcoes(d.competencias.map((c) => [c, competencia(c)]), comp)}</select></label>
      <span class="suave"><b>${d.linhas.length}</b> ${d.linhas.length === 1 ? 'contribuição' : 'contribuições'} · <b>${real(total)}</b></span>
    </div>
    ${d.linhas.length ? `<div class="cartao rolagem" style="padding:6px 10px"><table class="empilha"><thead><tr><th>Associado</th><th>Contribuição</th><th>Vence</th><th style="text-align:right">Valor</th><th>Situação</th><th></th></tr></thead><tbody>
      ${d.linhas.map((c) => `<tr class="${c.situacao === 'cancelada' ? 'cancelado' : ''}"><td><a href="#/associado/${c.associado_id}"><b>${esc(c.nome)}</b></a><br><span class="pequeno suave">${esc(fmtDoc(c.documento))}</span></td>
        <td data-rotulo="Contribuição">${esc(nomeContrib(c))}${c.desconto_pedido ? '<br><span class="selo ouro">Desconto aguardando</span>' : ''}</td><td data-rotulo="Vence">${dia(c.vencimento)}</td>
        <td data-rotulo="Valor" style="text-align:right">${real(c.valor_pago || c.valor)}${c.situacao === 'paga' ? '' : valorComDesconto(c)}</td>
        <td data-rotulo="Situação">${c.situacao === 'paga' ? `<span class="selo verde">Paga ${dia(c.pago_em)}</span>` : c.situacao === 'cancelada' ? '<span class="selo cinza">Cancelada</span>' : c.atrasada ? '<span class="selo vermelho">Atrasada</span>' : '<span class="selo azul">Em aberto</span>'}</td>
        <td data-rotulo=""><div class="linha" style="justify-content:flex-end;gap:6px">${lanca() && c.situacao === 'aberta' ? `<button class="botao verde mini" data-baixa="${c.id}">Dar baixa</button>` : ''}
          ${c.situacao === 'aberta' && c.atrasada && c.telefone ? `<a class="botao claro mini" target="_blank" rel="noopener" href="https://wa.me/55${esc(c.telefone)}?text=${encodeURIComponent(`Olá${String(c.documento).length === 14 ? '' : `, ${c.nome.split(' ')[0]}`}! Aqui é o Sincor-GO. Consta em aberto a ${c.descricao.toLowerCase()} de ${competencia(c.competencia)} (${real(c.valor)}), vencida em ${dia(c.vencimento)}. Se já pagou, desconsidere e nos mande o comprovante.`)}">Lembrar</a>` : ''}</div></td></tr>`).join('')}
    </tbody></table></div>` : `<div class="cartao suave">${filtro === 'atraso' ? 'Nenhuma contribuição em atraso.' : 'Nada nesta lista.'}</div>`}`;
  $('#competencia').addEventListener('change', (e) => { location.hash = `#/contribuicoes?filtro=${filtro}${e.target.value ? `&competencia=${e.target.value}` : ''}`; });
  $('#lote')?.addEventListener('click', lote);
  $('#planilha').addEventListener('click', () => {
    const csv = [['Associado', 'CPF/CNPJ', 'Descrição', 'Competência', 'Parcela', 'Vencimento', 'Valor', 'Desconto', 'Situação', 'Pago em', 'Valor pago', 'Meio']]
      .concat(d.linhas.map((c) => [c.nome, fmtDoc(c.documento), c.descricao, competencia(c.competencia), c.parcela ? `${c.parcela}/${c.parcelas}` : '', dia(c.vencimento), String(c.valor).replace('.', ','), Number(c.desconto) ? String(c.desconto).replace('.', ',') : '',
        c.situacao === 'aberta' && c.atrasada ? 'atrasada' : c.situacao, dia(c.pago_em), c.valor_pago ? String(c.valor_pago).replace('.', ',') : '', d.meios[c.meio] || '']))
      .map((l) => l.map((x) => `"${String(x ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
    a.download = `contribuicoes-${filtro}${comp ? `-${comp}` : ''}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  ligarAcoesContribuicao(ui.tela, d.linhas, d.meios, d.hoje, recarregar);
  if (qs.get('lote') === '1' && lanca()) { history.replaceState(null, '', '#/contribuicoes'); lote(); }

  async function lote() {
    const aj = await api('/api/associados/ajustes');
    let confirmado = false;
    const form = formulario('Lançar em lote', `${camposContribuicao(aj, d.hoje)}<p class="pequeno suave">Desconto individual se dá na ficha de cada associado.</p>
      <label>Para quem <select name="publico">${opcoes([['todos', 'Todo o quadro (ativos e suspensos)'], ['pf', 'Só pessoas físicas (CPF)'], ['pj', 'Só corretoras (CNPJ)']], 'todos')}</select></label>
      <div id="previa-lote"></div>`, 'Conferir', async (v) => {
      if (!confirmado) {
        const r = await api('/api/contribuicoes/lote', { body: v });
        $('#previa-lote').innerHTML = `<div class="aviso ${r.entram ? 'ok' : 'atencao'}">${r.entram ? `Entram <b>${r.entram}</b> associados, <b>${esc(r.por_associado)}</b> cada${r.parcela ? ` (${r.parcelas} parcelas de ${esc(r.parcela)})` : ''}${Number(r.regra) ? `, já com o desconto à vista de ${real(r.regra)}` : ''}: total de <b>${esc(r.total)}</b>.` : 'Ninguém para lançar.'}${r.ja_lancados ? ` ${r.ja_lancados} já têm esta contribuição ou o ano coberto e ficam de fora.` : ''}</div>`;
        if (r.entram) { confirmado = true; form.querySelector('button[type=submit]').textContent = `Lançar para ${r.entram}`; }
        return false;
      }
      const r = await api('/api/contribuicoes/lote', { body: { ...v, confirmar: true } });
      location.hash = `#/contribuicoes?filtro=aberta&competencia=${v.plano === 'mensal' ? v.competencia : v.ano}`;
      setTimeout(() => alert(`${r.criadas} associados com contribuição lançada.`), 50);
    }, { verde: true, larga: true });
    ligarFormaLancamento(form, aj);
    // Mudou qualquer campo: confere de novo antes de lançar.
    const desfaz = () => { confirmado = false; form.querySelector('button[type=submit]').textContent = 'Conferir'; $('#previa-lote').innerHTML = ''; };
    form.addEventListener('input', desfaz);
    form.addEventListener('change', desfaz);
  }
}

// ================= Pedidos =================
const FILTROS_P = [['abertos', 'Abertos'], ['atendido', 'Atendidos'], ['recusado', 'Recusados'], ['todos', 'Todos']];
const seloPedido = (s, nomes) => `<span class="selo ${s === 'atendido' ? 'verde' : s === 'recusado' ? 'vermelho' : s === 'andamento' ? 'azul' : 'ouro'}">${esc(nomes[s])}</span>`;

export async function telaPedidosAssociados() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const filtro = FILTROS_P.some(([f]) => f === qs.get('filtro')) ? qs.get('filtro') : 'abertos';
  const d = await api(`/api/associados-pedidos?filtro=${filtro}`);
  ui.tela.innerHTML = `<h1>Pedidos dos associados</h1>
    <nav class="sup-filtros abas-links">${FILTROS_P.map(([f, t]) => `<a href="#/assoc-pedidos?filtro=${f}" class="${f === filtro ? 'ativo' : ''}">${t}</a>`).join('')}</nav>
    ${d.linhas.length ? d.linhas.map((p) => `<a class="cartao pessoa-acesso" href="#/assoc-pedido/${p.id}">
      <span class="avatar">${esc(iniciais(p.nome))}</span>
      <span class="pessoa-texto"><span class="linha entre"><b>${esc(p.assunto)}</b><span class="linha">${seloPedido(p.status, d.pedido_status)}${p.com_direitos ? '' : '<span class="selo vermelho">Benefícios pausados</span>'}</span></span>
        <span class="pequeno suave">${esc(p.nome)} · ${fmtHora(p.criado_em)}${p.respondido_por ? ` · ${esc(p.respondido_por)}` : ''}</span></span></a>`).join('')
    : '<div class="cartao suave">Nenhum pedido nesta lista.</div>'}`;
}

export async function telaPedidoAssociado(id) {
  const d = await api(`/api/associados-pedidos/${Number(id)}`);
  const p = d.pedido;
  const aberto = ['aberto', 'andamento'].includes(p.status);
  const fone = String(p.telefone || '');
  ui.tela.innerHTML = `
    <p class="pequeno" style="margin:0 0 12px"><a href="#/assoc-pedidos">‹ Pedidos</a></p>
    <div class="cartao"><div class="linha entre"><h1 style="margin:0">${esc(p.assunto)}</h1>${seloPedido(p.status, d.pedido_status)}</div>
      <p class="suave" style="margin:6px 0 0"><a href="#/associado/${p.associado_id}">${esc(p.nome)}</a> · ${esc(fmtDoc(p.documento))} · ${fmtHora(p.criado_em)}</p>
      ${p.com_direitos ? '' : '<div class="aviso atencao">Os benefícios deste associado estão pausados (situação ou contribuição atrasada).</div>'}
      ${p.conteudo && p.conteudo !== p.assunto ? `<p class="pequeno"><b>Benefício:</b> ${esc(p.conteudo)}</p>` : ''}
      ${p.texto ? `<p style="white-space:pre-line">${esc(p.texto)}</p>` : ''}
      ${d.arquivos.length ? `<ul class="lista-simples">${d.arquivos.map((f) => `<li><a href="/api/associados-pedidos/arquivos/${f.id}?ver=1" target="_blank" rel="noopener">${esc(f.nome)}</a></li>`).join('')}</ul>` : ''}
      <div class="linha" style="margin-top:12px">${fone ? `<a class="botao claro mini" href="https://wa.me/55${esc(fone)}" target="_blank" rel="noopener">WhatsApp ${esc(fmtTel(fone))}</a>` : ''}${p.email ? `<a class="botao claro mini" href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ''}</div>
    </div>
    ${p.resposta ? `<div class="cartao"><h2>Resposta</h2><p style="white-space:pre-line">${esc(p.resposta)}</p><p class="pequeno suave">${esc(p.respondido_por || '')} · ${fmtHora(p.respondido_em)}</p></div>` : ''}
    ${aberto && cadastra() ? `<form class="cartao" id="f-resposta"><h2>Responder</h2>
      <label>Situação <select name="status">${opcoes([['atendido', 'Atendido'], ['andamento', 'Em andamento'], ['recusado', 'Recusado']], 'atendido')}</select></label>
      <label>Resposta para o associado <span class="opcional">(aparece na área dele)</span><textarea name="resposta" rows="4" maxlength="3000">${esc(p.resposta || '')}</textarea></label>
      <div class="aviso erro aviso-form" hidden></div>
      <button class="botao verde" type="submit">Salvar resposta</button></form>` : ''}`;
  const f = $('#f-resposta');
  if (f) ui.aoEnviar(f, async (v) => { await api(`/api/associados-pedidos/${p.id}/responder`, { body: v }); await telaPedidoAssociado(id); });
}

// ================= Benefícios e orientações =================
export async function telaBeneficios() {
  const d = await api('/api/area-conteudos');
  const grupo = (secao, titulo) => {
    const itens = d.conteudos.filter((c) => c.secao === secao);
    return `<h2 class="titulo-grupo">${titulo}</h2>${itens.length ? itens.map((c) => `
      <div class="cartao conteudo-area">
        <div class="linha entre"><span><b>${esc(c.titulo)}</b> <span class="pequeno suave">· ${esc(c.categoria)}</span></span>
          <span class="linha">${c.publicado ? '<span class="selo verde">Publicado</span>' : '<span class="selo cinza">Rascunho</span>'}${c.aceita_pedido ? `<span class="selo azul">${esc(c.rotulo_pedido)}</span>` : ''}${c.conferir ? '<span class="selo ouro">Conferir</span>' : ''}</span></div>
        <p class="pequeno" style="margin:6px 0">${esc(c.resumo)}</p>
        ${c.conferir ? `<div class="aviso atencao pequeno" style="margin:6px 0">${esc(c.conferir)}</div>` : ''}
        <div class="linha pequeno suave">${[c.links.length ? `${c.links.length} link(s)` : '', c.arquivos.length ? `${c.arquivos.length} arquivo(s)` : '', `${esc(c.atualizado_por)}, ${fmtHora(c.atualizado_em)}`].filter(Boolean).join(' · ')}
          ${cadastra() ? `<button class="botao claro mini" data-editar="${c.id}" style="margin-left:auto">Editar</button>` : ''}</div>
      </div>`).join('') : '<p class="suave">Nada ainda.</p>'}`;
  };
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Benefícios e orientações</h1>
      <div class="linha"><a class="botao claro" href="/associado" target="_blank" rel="noopener">Ver a área do associado</a>${cadastra() ? '<button class="botao" id="novo">Novo</button>' : ''}</div></div>
    <p class="suave">Itens "Conferir" vieram do site e aguardam a confirmação do sindicato.</p>
    ${grupo('beneficio', 'Benefícios')}${grupo('orientacao', 'Orientações e normas')}`;
  $('#novo')?.addEventListener('click', () => editarConteudo(null));
  ui.tela.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => editarConteudo(d.conteudos.find((c) => String(c.id) === b.dataset.editar))));
}

function editarConteudo(c) {
  const x = c || { secao: 'beneficio', passos: [], documentos: [], links: [], arquivos: [], so_com_direitos: true, publicado: false, ordem: 100 };
  const form = formulario(c ? 'Editar' : 'Novo benefício ou orientação', `
    <div class="grade">
      <label>Seção <select name="secao">${opcoes([['beneficio', 'Benefício'], ['orientacao', 'Orientação ou norma']], x.secao)}</select></label>
      <label>Categoria <input type="text" name="categoria" maxlength="60" value="${esc(x.categoria || '')}" placeholder="Ex.: Convênios"></label>
    </div>
    <label>Título <input type="text" name="titulo" required maxlength="120" value="${esc(x.titulo || '')}"></label>
    <label>O que é <textarea name="resumo" rows="3" required maxlength="3000">${esc(x.resumo || '')}</textarea></label>
    <label>Quem tem direito <textarea name="para_quem" rows="2" maxlength="1500">${esc(x.para_quem || '')}</textarea></label>
    <label>Passo a passo <span class="opcional">(um passo por linha)</span><textarea name="passos" rows="4">${esc(x.passos.join('\n'))}</textarea></label>
    <label>Documentos necessários <span class="opcional">(um por linha)</span><textarea name="documentos" rows="2">${esc(x.documentos.join('\n'))}</textarea></label>
    <label>Contatos <textarea name="contatos" rows="2" maxlength="800">${esc(x.contatos || '')}</textarea></label>
    <label>Links <span class="opcional">(um por linha: nome | https://endereço)</span><textarea name="links" rows="3">${esc(x.links.map((l) => `${l.rotulo} | ${l.url}`).join('\n'))}</textarea></label>
    <div class="grade">
      <label class="marcar"><input type="checkbox" name="aceita_pedido" ${x.aceita_pedido ? 'checked' : ''}><span>Associado pode pedir por aqui</span></label>
      <label>Texto do botão <input type="text" name="rotulo_pedido" maxlength="40" value="${esc(x.rotulo_pedido || '')}" placeholder="Ex.: Pedir a autorização"></label>
    </div>
    <label class="marcar"><input type="checkbox" name="so_com_direitos" ${x.so_com_direitos ? 'checked' : ''}><span>Só para quem está com os benefícios liberados (em dia)</span></label>
    <label>Para conferir <span class="opcional">(nota interna, o associado não vê)</span><textarea name="conferir" rows="2" maxlength="1500">${esc(x.conferir || '')}</textarea></label>
    <div class="grade">
      <label>Ordem <input type="number" name="ordem" min="0" max="9999" value="${esc(x.ordem)}"></label>
      <label class="marcar" style="align-self:end"><input type="checkbox" name="publicado" ${x.publicado ? 'checked' : ''}><span>Publicado na área do associado</span></label>
    </div>
    ${c ? `<h3>Arquivos</h3>${x.arquivos.length ? `<ul class="lista-simples">${x.arquivos.map((f) => `<li><a href="/api/area-arquivos/${f.id}?ver=1" target="_blank" rel="noopener">${esc(f.nome)}</a>
      <button type="button" class="link-apagar" data-apagar-arquivo="${f.id}">Apagar</button></li>`).join('')}</ul>` : ''}
      <label class="botao claro mini" style="display:inline-flex;margin:4px 0 14px">Anexar arquivo<input type="file" id="arquivo-conteudo" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx"></label>` : '<p class="pequeno suave">Os arquivos (PDF, imagem) são anexados depois de salvar.</p>'}
    ${c && dirige() ? '<p><button type="button" class="link-apagar" id="apagar-conteudo">Apagar este item</button></p>' : ''}`,
  'Salvar', async (v) => {
    const corpo = {
      ...v,
      aceita_pedido: v.aceita_pedido === 'on', so_com_direitos: v.so_com_direitos === 'on', publicado: v.publicado === 'on',
      passos: v.passos.split('\n'), documentos: v.documentos.split('\n'),
      links: v.links.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const i = l.lastIndexOf('|');
        return i < 0 ? { rotulo: '', url: l } : { rotulo: l.slice(0, i).trim(), url: l.slice(i + 1).trim() };
      }),
    };
    if (c) await api(`/api/area-conteudos/${c.id}`, { method: 'PUT', body: corpo });
    else await api('/api/area-conteudos', { body: corpo });
    await telaBeneficios();
  }, { larga: true });
  $('#arquivo-conteudo')?.addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try { await api(`/api/area-conteudos/${c.id}/arquivos?nome=${encodeURIComponent(f.name)}`, { raw: f }); } catch (e) { alert(e.message); return; }
    const d = await api('/api/area-conteudos');
    await telaBeneficios();
    editarConteudo(d.conteudos.find((y) => y.id === c.id));
  });
  form.querySelectorAll('[data-apagar-arquivo]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Apagar este arquivo?')) return;
    await api(`/api/area-arquivos/${b.dataset.apagarArquivo}`, { method: 'DELETE' });
    const d = await api('/api/area-conteudos');
    await telaBeneficios();
    editarConteudo(d.conteudos.find((y) => y.id === c.id));
  }));
  $('#apagar-conteudo')?.addEventListener('click', async () => {
    if (!confirm(`Apagar "${c.titulo}" da área do associado? Os pedidos já feitos continuam.`)) return;
    await api(`/api/area-conteudos/${c.id}`, { method: 'DELETE' });
    ui.janela.close();
    await telaBeneficios();
  });
}

// ================= Ajustes (gestor) =================
export async function telaAjustesAssociados() {
  const [aj, reg] = await Promise.all([api('/api/associados/ajustes'), api('/api/associados/registro')]);
  ui.tela.innerHTML = `<h1>Ajustes</h1>
    <form class="cartao" id="f-ajustes">
      <h2>Pausa dos benefícios por atraso</h2>
      <p class="pequeno suave">Decisão da Diretoria. Em branco, o atraso aparece mas não pausa nada. Com um número, quem passar desse atraso perde os benefícios e o preço de associado até pagar; volta sozinho ao dar baixa.</p>
      <label style="max-width:280px">Dias de tolerância <input type="number" name="pausa_dias" min="0" max="365" value="${aj.pausa_dias ?? ''}" placeholder="Sem pausa automática"></label>
      <h2>Como pagar</h2>
      <p class="pequeno suave">Aparece na área do associado, junto das contribuições (Pix, conta, contato do financeiro).</p>
      <label><textarea name="como_pagar" rows="4" maxlength="1500">${esc(aj.como_pagar)}</textarea></label>
      <h2>Contribuição padrão</h2>
      <div class="grade">
        <label>Descrição <input type="text" name="descricao" maxlength="80" value="${esc(aj.padrao.descricao)}"></label>
        <label>Valor (R$) <input type="text" name="valor" inputmode="decimal" value="${esc(aj.padrao.valor ? String(aj.padrao.valor).replace('.', ',') : '')}" placeholder="0,00"></label>
        <label>Dia do vencimento <input type="number" name="dia" min="1" max="28" value="${esc(aj.padrao.dia)}"></label>
      </div>
      <h2>Anuidade</h2>
      <div class="grade">
        <label>Valor da anuidade (R$) <input type="text" name="anual" inputmode="decimal" value="${esc(aj.padrao.anual ? String(aj.padrao.anual).replace('.', ',') : '')}" placeholder="0,00"></label>
        <label>Desconto à vista (%) <input type="text" name="avista_pct" inputmode="decimal" value="${esc(aj.padrao.avista_pct ? String(aj.padrao.avista_pct).replace('.', ',') : '')}" placeholder="0"></label>
        <label>Máximo de parcelas <input type="number" name="parcelas_max" min="2" max="12" value="${esc(aj.padrao.parcelas_max)}"></label>
      </div>
      <h2>Alçadas de desconto</h2>
      <p class="pequeno suave">Desconto máximo que cada perfil dá sozinho, em %. Acima disso, o lançamento sai sem o desconto e o pedido espera outro gestor aprovar. O desconto à vista acima é regra e não conta.</p>
      <div class="grade">
        <label>Financeiro até (%) <input type="text" name="alcada_financeiro" inputmode="decimal" value="${esc(String(aj.alcadas.financeiro).replace('.', ','))}"></label>
        <label>Gestor até (%) <input type="text" name="alcada_gestor" inputmode="decimal" value="${esc(String(aj.alcadas.gestor).replace('.', ','))}"></label>
      </div>
      <div class="aviso erro aviso-form" hidden></div>
      <div class="aviso ok" id="salvo" hidden>Salvo.</div>
      <button class="botao" type="submit">Salvar</button>
    </form>
    <div class="cartao"><h2>Registro</h2>
      ${reg.length ? `<ul class="regua-acessos">${reg.map((r) => `<li><span>${r.associado_id ? `<a href="#/associado/${r.associado_id}">${esc(r.nome)}</a>: ${esc(r.acao)}` : esc(maiuscula(r.acao))}</span><small>${esc(r.autor_nome)} · ${fmtHora(r.quando)}</small></li>`).join('')}</ul>` : '<p class="pequeno suave">Nada registrado ainda.</p>'}
    </div>`;
  ui.aoEnviar($('#f-ajustes'), async (v) => {
    $('#salvo').hidden = true;
    await api('/api/associados/ajustes', { method: 'PUT', body: {
      pausa_dias: v.pausa_dias, como_pagar: v.como_pagar,
      padrao: { descricao: v.descricao, valor: v.valor, dia: v.dia, anual: v.anual, avista_pct: v.avista_pct, parcelas_max: v.parcelas_max },
      alcadas: { financeiro: v.alcada_financeiro, gestor: v.alcada_gestor },
    } });
    $('#salvo').hidden = false;
  });
}

export const GLIFO_ASSOCIADOS = GLIFO.associados;
