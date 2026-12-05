// Telas do Comitê de Ética. O servidor decide o que cada membro vê; aqui só se mostra.
import { api, esc, $, fmtHora, fmtTel, fmtDoc, fmtContato, dadosForm } from '/comum.js';
import { abrirVisor, podeAbrir } from '/visor.js';
import { janelaLink } from '/membros.js';

let ui; // { tela, abrirJanela, aoEnviar, janela, cartaoAvisos }

// Documentos só na sede: o servidor é quem trava; aqui o leitor some com Baixar e Imprimir e põe a marca d'água.
let sede = null;
let sedeEm = 0;
function estadoSede(novo = false) {
  if (novo || !sede || Date.now() - sedeEm > 60_000) {
    sedeEm = Date.now();
    sede = api('/api/comite/sede').catch(() => ({ ativo: false }));
    sede.then((s) => document.documentElement.classList.toggle('comite-so-sede', Boolean(s.ativo)));
  }
  return sede;
}
const agoraTexto = () => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
async function abrir(lista, indice = 0) {
  const s = await estadoSede();
  abrirVisor(lista, indice, s.ativo ? { protegido: { marca: `${s.nome} · ${agoraTexto()}` } } : {});
}

export function prepararComite(u) {
  ui = u;
  // "Abrir" de qualquer tela: o leitor recebe todos os documentos da mesma lista, para passar de um ao outro.
  ui.tela.addEventListener('click', (ev) => {
    const baixar = ev.target.closest('a[download][href^="/api/comite/"]:not([href$=".ics"])');
    if (baixar && document.documentElement.classList.contains('comite-so-sede')) { ev.preventDefault(); return; }
    const botao = ev.target.closest('[data-abrir]');
    if (!botao) return;
    const lista = [...(botao.closest('ul') || botao.parentElement).querySelectorAll('[data-abrir]')];
    abrir(lista.map((b) => ({ nome: b.dataset.nome, ver: b.dataset.abrir, baixar: b.dataset.baixar })), lista.indexOf(botao));
  });
}

const dia = (v) => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '');
const quando = (v) => (v ? `${dia(v)}${v.length > 10 ? ` às ${v.slice(11, 16)}` : ''}` : '');
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
// Documento gravado só com números ganha a pontuação na tela.
const documentoNaTela = (v) => ([11, 14].includes(String(v || '').replace(/\D/g, '').length) ? fmtDoc(v) : v);
const mesCurto = (v) => MESES[Number(v.slice(5, 7)) - 1].slice(0, 3);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const vazio = (t) => `<div class="cartao suave">${esc(t)}</div>`;
const opcoes = (pares, escolhido) => pares.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(escolhido ?? '') ? 'selected' : ''}>${esc(n)}</option>`).join('');

const SITUACAO_REUNIAO = { convocada: ['ouro', 'Convocada'], realizada: ['verde', 'Realizada'], sem_quorum: ['vermelho', 'Sem quórum'], cancelada: ['', 'Cancelada'] };
const SITUACAO_ATA = { rascunho: ['', 'Rascunho'], assinatura: ['ouro', 'Em assinatura'], assinada: ['verde', 'Assinada'], arquivada: ['azul', 'Arquivada'] };
const SITUACAO_DEMANDA = { aberta: 'ouro', analise: 'ouro', concluida: 'verde', cancelada: '' };
const selo = ([cor, nome]) => `<span class="selo ${cor}">${esc(nome)}</span>`;
const tipoReuniao = (t) => (t === 'ordinaria' ? 'Ordinária' : 'Extraordinária');

function seloPrazo(p) {
  if (!p) return '';
  if (p.situacao === 'cumprido') return '<span class="selo verde">Cumprido</span>';
  if (p.situacao === 'vencido') return `<span class="selo vermelho">Venceu há ${plural(-p.dias, 'dia', 'dias')}</span>`;
  const texto = p.dias === 0 ? 'Vence hoje' : `Faltam ${plural(p.dias, 'dia', 'dias')}`;
  return `<span class="selo ${p.situacao === 'proximo' ? 'ouro' : ''}">${texto}</span>`;
}
const linhaPrazo = (p, comProcesso) => `
  <li><span><b>${esc(p.nome)}</b>${comProcesso ? ` · <a href="#/processo/${p.processo_id}">${esc(p.processo)}</a>` : ''}<br>
    <span class="pequeno suave">Até ${dia(p.vence)}${p.responsavel ? ` · ${esc(p.responsavel)}` : ''} · ${esc(p.artigo)}</span></span>${seloPrazo(p)}</li>`;
const cartaoData = (v) => `<span class="folhinha" aria-hidden="true"><b>${v.slice(8, 10)}</b><small>${mesCurto(v)}</small></span>`;

// Janela com formulário: abre, liga o envio e fecha ao terminar.
function formulario(titulo, campos, botao, enviar, { perigo = false } = {}) {
  ui.abrirJanela(`<form id="f-janela">
    <h2>${esc(titulo)}</h2>${campos}
    <div class="aviso erro aviso-form" hidden></div>
    <div class="linha"><button class="botao ${perigo ? 'perigo' : ''}" type="submit">${esc(botao)}</button><button class="botao claro" type="button" data-fechar>Voltar</button></div>
  </form>`);
  const form = $('#f-janela');
  form.querySelector('[data-fechar]').addEventListener('click', () => ui.janela.close());
  ui.aoEnviar(form, async () => {
    await enviar(dadosForm(form), new FormData(form));
    ui.janela.close();
  });
  return form;
}
const ligar = (seletor, fn) => ui.tela.querySelectorAll(seletor).forEach((el) => el.addEventListener('click', () => fn(el)));
const erroNaTela = (e) => ui.tela.insertAdjacentHTML('afterbegin', `<div class="aviso erro">${esc(e.message)}</div>`);
// Botão do painel que leva a outra tela já com o formulário aberto.
let pedido = null;
function atenderPedido(qual, seletor) {
  if (pedido !== qual) return;
  pedido = null;
  $(seletor)?.click();
}
const LANCAR = [['demanda', 'demandas', 'Nova demanda ou filiação'], ['processo', 'processos', 'Registrar processo'], ['reuniao', 'agenda', 'Convocar reunião'],
  ['ata', 'atas', 'Inserir ata pronta'], ['documento', 'comite-documentos', 'Enviar documento']];

// ---------- Documentos (processo, demanda ou ata) ----------
const ACEITOS = '.pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.odt,.eml,.mp3,.m4a,.aac,.wav,.ogg,.opus,.p7s';
const verEBaixar = (x) => `${podeAbrir(x.nome) ? `<button type="button" class="botao mini" data-abrir="/api/comite/documentos/${x.id}?ver=1" data-baixar="/api/comite/documentos/${x.id}" data-nome="${esc(x.nome)}">Abrir</button>` : ''}
  <a class="botao claro mini" href="/api/comite/documentos/${x.id}" download>Baixar</a>`;
const tamanho = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const blocoDocumentos = (docs, anexar, rotulo = 'Anexar documento', { geral = false } = {}) => `
  ${docs.length ? `<ul class="lista-simples cartao">${docs.map((d) => `<li>
    <span><b>${geral ? '' : `Peça ${d.peca} · `}${esc(d.nome)}</b><br><span class="pequeno suave">${tamanho(d.tamanho)} · ${esc(d.autor_nome)} · ${fmtHora(d.criado_em)}</span>
    <br><span class="pequeno suave codigo" title="Impressão digital do arquivo">${esc(d.sha256.slice(0, 16))}</span></span>
    <span class="linha">${verEBaixar(d)}${geral && anexar ? `<button type="button" class="botao perigo mini" data-retirar-doc="${d.id}">Retirar</button>` : ''}</span></li>`).join('')}</ul>` : vazio('Nenhum documento anexado.')}
  ${anexar ? `<div class="linha"><label class="botao claro">${esc(rotulo)}<input type="file" id="arquivo-comite" hidden accept="${ACEITOS}"></label>
    <span class="pequeno suave" id="envio-estado">PDF, imagem, Word, Excel, áudio ou e-mail salvo, até 20 MB.</span></div>` : ''}`;
function ligarEnvio(alvo, depois) {
  $('#arquivo-comite')?.addEventListener('change', async (ev) => {
    const arquivo = ev.target.files[0];
    if (!arquivo) return;
    $('#envio-estado').textContent = 'Enviando…';
    try {
      if (arquivo.size > 20 * 1024 * 1024) throw new Error('Arquivo acima de 20 MB.');
      await api(`/api/comite/documentos?${alvo}&nome=${encodeURIComponent(arquivo.name)}`, { raw: arquivo });
      await depois();
    } catch (e) {
      $('#envio-estado').textContent = e.message;
      $('#envio-estado').classList.add('texto-erro');
      ev.target.value = '';
    }
  });
}
const abas = (lista, atual) => `<div class="abas">${lista.map(([k, n]) => `<button type="button" data-aba="${k}" class="${k === atual ? 'ativo' : ''}">${esc(n)}</button>`).join('')}</div><div id="aba"></div>`;
function ligarAbas(telas, atual, guardar) {
  const mostrar = (k) => {
    ui.tela.querySelectorAll('[data-aba]').forEach((b) => b.classList.toggle('ativo', b.dataset.aba === k));
    guardar(k);
    telas[k]();
  };
  ui.tela.querySelectorAll('[data-aba]').forEach((b) => b.addEventListener('click', () => mostrar(b.dataset.aba)));
  mostrar(telas[atual] ? atual : Object.keys(telas)[0]);
}

// ---------- Painel ----------
export async function telaComite() {
  estadoSede(true);
  const d = await api('/api/comite/painel');
  const n = d.numeros;
  ui.tela.innerHTML = `
    <h1>Comitê de Ética</h1>
    <p class="suave">${esc(d.eu.nome)} · ${esc(d.eu.funcao)}. Sessões e documentos são sigilosos, e o que se abre aqui fica registrado.</p>
    ${d.pode.lancar ? `<div class="lancar">${LANCAR.map(([k, , n], i) => `<button type="button" class="botao ${i ? 'claro' : ''}" data-lancar="${k}">+ ${n}</button>`).join('')}</div>` : ''}
    <div id="avisos-aparelho"></div>
    <div class="numeros">
      <a class="numero" href="#/processos"><b>${n.em_andamento}</b><span>processos em andamento</span></a>
      <a class="numero ${n.vencidos ? 'alerta' : ''}" href="#/agenda"><b>${n.vencidos}</b><span>prazos vencidos</span></a>
      <a class="numero" href="#/demandas"><b>${n.demandas}</b><span>demandas abertas</span></a>
      <a class="numero ${n.assinar ? 'chamando' : ''}" href="#/atas"><b>${n.assinar}</b><span>atas para você assinar</span></a>
    </div>
    ${d.assinar.length ? `<div class="destaque" style="margin-top:16px"><span class="pequeno">Aguardando você</span>
      ${d.assinar.map((a) => `<div class="linha entre"><h2>${esc(a.numero)} · reunião de ${dia(a.quando)}</h2><a class="botao claro" href="#/ata/${a.id}">Ler e assinar</a></div>`).join('')}</div>` : ''}
    ${d.votar.length ? `<div class="destaque" style="margin-top:16px"><span class="pequeno">Aguardando o seu voto</span>
      ${d.votar.map((v) => `<div class="linha entre"><h2>${esc(v.numero)} · ${esc(v.assunto)}</h2><a class="botao claro" href="#/demanda/${v.id}">Analisar e votar</a></div>`).join('')}</div>` : ''}
    ${d.faltas.map((f) => `<div class="aviso atencao">${esc(f.nome)} tem ${f.faltas} faltas seguidas sem justificativa. O Regimento (art. 9º, § 2º) prevê pedido de destituição à Diretoria.</div>`).join('')}
    <h2>Prazos em aberto</h2>
    ${d.prazos.length ? `<ul class="lista-simples cartao">${d.prazos.map((p) => linhaPrazo(p, true)).join('')}</ul>` : vazio('Nenhum prazo em aberto.')}
    <h2>Próximas reuniões</h2>
    ${d.reunioes.length ? d.reunioes.map((r) => `<a class="cartao reuniao" href="#/reuniao/${r.id}">${cartaoData(r.quando)}
      <span><b>Reunião ${tipoReuniao(r.tipo).toLowerCase()}</b><br><span class="pequeno suave">${quando(r.quando)} · ${esc(r.local)}${r.pauta?.length ? ` · ${plural(r.pauta.length, 'item', 'itens')} na pauta` : ''}</span></span></a>`).join('') : vazio('Nenhuma reunião convocada.')}
    ${d.fases.length ? `<h2>Processos por fase</h2><div class="numeros">${d.fases.map((f) => `<div class="numero"><b>${f.n}</b><span>${esc(f.nome)}</span></div>`).join('')}</div>` : ''}
    <p style="margin-top:22px"><button type="button" class="botao claro mini" id="trocar-minha">Trocar minha senha</button></p>`;
  $('#trocar-minha').addEventListener('click', () => formulario('Trocar minha senha', CAMPOS_SENHA, 'Salvar senha', (v) => salvarSenha(v)));
  ligar('[data-lancar]', (b) => {
    pedido = b.dataset.lancar;
    location.hash = `#/${LANCAR.find(([k]) => k === pedido)[1]}`;
  });
  await ui.cartaoAvisos().catch(() => {});
}

export const CAMPOS_SENHA = `
  <label>Senha atual <input type="password" name="atual" autocomplete="current-password" required></label>
  <label>Senha nova (mínimo 8 caracteres) <input type="password" name="nova" autocomplete="new-password" minlength="8" required></label>
  <label>Repita a senha nova <input type="password" name="repetir" autocomplete="new-password" minlength="8" required></label>`;
export async function salvarSenha(v) {
  if (v.nova !== v.repetir) throw new Error('As duas senhas novas não são iguais.');
  await api('/api/minha-senha', { body: { atual: v.atual, nova: v.nova } });
}

// ---------- Processos ----------
const filtro = { texto: '', fase: '' };
export async function telaProcessos() {
  const d = await api('/api/comite/processos');
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Processos</h1>${d.pode_criar ? '<button class="botao" id="novo">Registrar recebimento</button>' : ''}</div>
    <div class="grade">
      <label>Buscar <input type="search" id="busca" value="${esc(filtro.texto)}" placeholder="Número, assunto ou nome"></label>
      <label>Fase <select id="fase"><option value="">Todas</option>${opcoes(Object.entries(d.fases), filtro.fase)}</select></label>
    </div>
    <div id="lista"></div>`;
  const listar = () => {
    const busca = filtro.texto.toLocaleLowerCase('pt-BR');
    const itens = d.processos.filter((p) => (!filtro.fase || p.fase === filtro.fase)
      && (!busca || [p.numero, p.assunto, p.reclamado, p.reclamante].join(' ').toLocaleLowerCase('pt-BR').includes(busca)));
    $('#lista').innerHTML = itens.length ? itens.map((p) => `
      <a class="cartao processo" href="#/processo/${p.id}">
        <div class="linha entre"><b class="numero-processo">${esc(p.numero)}</b>
          <span class="linha">${p.origem === 'oficio' ? '<span class="selo">De ofício</span>' : ''}<span class="selo ${p.fase === 'encerrado' ? '' : 'azul'}">${esc(p.fase_nome)}</span>${seloPrazo(p.prazo)}</span></div>
        <div class="assunto">${esc(p.assunto)}</div>
        <div class="pequeno suave">${esc([`Reclamado: ${p.reclamado}`, p.relator && `Relator: ${p.relator}`, `Recebido em ${dia(p.recebido_em)}`].filter(Boolean).join(' · '))}</div>
      </a>`).join('') : vazio(d.processos.length ? 'Nada com esse filtro.' : 'Nenhum processo disponível para você.');
  };
  $('#busca').addEventListener('input', (e) => { filtro.texto = e.target.value; listar(); });
  $('#fase').addEventListener('change', (e) => { filtro.fase = e.target.value; listar(); });
  listar();
  $('#novo')?.addEventListener('click', () => novoProcesso(d.formas));
  atenderPedido('processo', '#novo');
}

function novoProcesso(formas) {
  const form = formulario('Registrar recebimento', `
    <label>Origem <select name="origem"><option value="denuncia">Reclamação ou denúncia por escrito (art. 17)</option><option value="oficio">Atuação do próprio Comitê (arts. 18 e 19)</option></select></label>
    <div class="grade">
      <label>Recebido em <input type="datetime-local" name="recebido_em" max="${hoje()}T23:59" required></label>
      <label>Como chegou <select name="forma" required><option value="">Escolha</option>${formas.map((f) => `<option>${esc(f)}</option>`).join('')}</select></label>
    </div>
    <label>Quem recebeu <input type="text" name="recebido_por" required maxlength="120"></label>
    <label>Assunto <input type="text" name="assunto" required maxlength="160"></label>
    <fieldset class="bloco"><legend>Reclamante</legend>
      <label>CPF ou CNPJ <span class="opcional">(preenche o resto)</span><input type="text" name="reclamante_doc" inputmode="numeric" data-mascara="doc" maxlength="20" data-preenche="reclamante_nome" data-preenche-contato="reclamante_contato"></label>
      <label>Nome ou razão social <input type="text" name="reclamante_nome" maxlength="160"></label>
      <label>Contato <span class="opcional">(telefone ou e-mail)</span><input type="text" name="reclamante_contato" data-mascara="contato" maxlength="160"></label></fieldset>
    <fieldset class="bloco"><legend>Reclamado</legend>
      <label>CPF ou CNPJ <span class="opcional">(preenche o resto)</span><input type="text" name="reclamado_doc" inputmode="numeric" data-mascara="doc" maxlength="20" data-preenche="reclamado_nome" data-preenche-susep="reclamado_susep" data-preenche-endereco="reclamado_contato"></label>
      <label>Nome ou razão social <input type="text" name="reclamado_nome" required maxlength="160"></label>
      <label>Registro SUSEP <input type="text" name="reclamado_susep" maxlength="30"></label>
      <label>Endereço ou contato <input type="text" name="reclamado_contato" data-mascara="contato" maxlength="160"></label></fieldset>
    <label>Relato <textarea name="relato" rows="5" maxlength="8000"></textarea></label>`,
  'Registrar', async (v) => {
    const p = await api('/api/comite/processos', { body: v });
    location.hash = `#/processo/${p.id}`;
  });
  form.closest('dialog').classList.add('larga');
}

const abaDoProcesso = new Map();
export async function telaProcesso(id) {
  estadoSede();
  const p = await api(`/api/comite/processos/${Number(id)}`);
  const recarregar = () => telaProcesso(id);
  const pessoa = (titulo, campos) => `<div><h3>${titulo}</h3><dl class="dados">${campos.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('') || '<dd>Não identificado</dd>'}</dl></div>`;
  ui.tela.innerHTML = `
    <p class="pequeno"><a href="#/processos">← Processos</a></p>
    <div class="linha entre"><h1>${esc(p.numero)}</h1>${p.permitidos.length ? '<button class="botao" id="registrar">Registrar ato</button>' : ''}</div>
    <div class="linha" style="margin-bottom:10px"><span class="selo ${p.fase === 'encerrado' ? '' : 'azul'}">${esc(p.fase_nome)}</span>
      ${p.origem === 'oficio' ? '<span class="selo">De ofício</span>' : ''}${p.resultado ? `<span class="selo ${p.resultado === 'procedente' ? 'vermelho' : 'verde'}">${p.resultado === 'procedente' ? 'Procedente' : 'Improcedente'}</span>` : ''}</div>
    <div class="cartao">
      <h2 style="margin-top:0">${esc(p.assunto)}</h2>
      <div class="duas">
        ${pessoa('Reclamante', [['Nome', p.reclamante_nome], ['CPF/CNPJ', documentoNaTela(p.reclamante_doc)], ['Contato', fmtContato(p.reclamante_contato)]])}
        ${pessoa('Reclamado', [['Nome', p.reclamado_nome], ['CPF/CNPJ', documentoNaTela(p.reclamado_doc)], ['SUSEP', p.reclamado_susep], ['Contato', fmtContato(p.reclamado_contato)]])}
      </div>
      <dl class="dados" style="margin-top:12px"><dt>Recebido</dt><dd>${quando(p.recebido_em)} · ${esc(p.forma)} · ${esc(p.recebido_por)}</dd>
        <dt>Relator</dt><dd>${esc(p.relator || 'A designar')}${podeDistribuir(p) ? ` <button type="button" class="botao ${p.relator ? 'claro' : ''} mini" data-relator>${p.relator ? 'Trocar' : 'Designar relator'}</button>` : ''}</dd>${p.revisor ? `<dt>Revisor</dt><dd>${esc(p.revisor)}</dd>` : ''}</dl>
      ${p.relato ? `<details><summary>Relato</summary><p class="pre">${esc(p.relato)}</p></details>` : ''}
    </div>
    ${notificacaoHtml(p)}
    ${modelosHtml(p)}
    ${abas([['andamentos', 'Andamentos'], ['documentos', `Documentos (${p.documentos.length})`], ['prazos', 'Prazos'], ['acesso', 'Quem acessa']], abaDoProcesso.get(p.id))}
    ${p.pode.excluir ? '<p style="margin-top:22px"><button type="button" class="botao perigo mini" id="excluir">Apagar registro feito por engano</button></p>' : ''}`;
  const aba = $('#aba');
  ligarAbas({
    andamentos() {
      // Do mais recente para o mais antigo, pela data do ato.
      const emOrdem = [...p.atos].sort((x, y) => y.data.localeCompare(x.data) || y.id - x.id);
      aba.innerHTML = p.atos.length ? `<ol class="regua">${emOrdem.map((a, i) => `<li class="etapa feita"><span class="marcador">${p.atos.length - i}</span>
        <div class="cartao"><div class="linha entre"><b>${esc(a.nome)}</b><span class="pequeno suave">${dia(a.data)}</span></div>
          ${detalhesDoAto(a, p.escolhas.penalidades)}${a.texto ? `<p class="pre">${esc(a.texto)}</p>` : ''}
          <div class="pequeno suave">Registrado por ${esc(a.autor_nome)} em ${fmtHora(a.criado_em)}${a.artigo ? ` · ${esc(a.artigo)}` : ''}</div></div></li>`).join('')}</ol>`
        : vazio('Nenhum andamento. O primeiro passo é a autuação.');
    },
    documentos() {
      aba.innerHTML = blocoDocumentos(p.documentos, p.pode.anexar);
      ligarEnvio(`processo=${p.id}`, recarregar);
    },
    prazos() {
      aba.innerHTML = p.prazos.length ? `<ul class="lista-simples cartao">${p.prazos.map((x) => linhaPrazo(x)).join('')}</ul><p class="pequeno suave">Contagem em dias corridos.</p>` : vazio('Nenhum prazo aberto neste processo.');
    },
    acesso() { abaAcesso(p, aba, recarregar); },
  }, abaDoProcesso.get(p.id), (k) => abaDoProcesso.set(p.id, k));
  $('#registrar')?.addEventListener('click', () => registrarAto(p, recarregar));
  $('#preparar-notificacao')?.addEventListener('click', () => prepararNotificacao(p, recarregar));
  ligar('[data-ato]', (b) => registrarAto(p, recarregar, b.dataset.ato));
  ligar('[data-relator]', () => designarRelator(p, recarregar));
  const peca = (id) => p.modelos.pecas.find((x) => String(x.id) === String(id));
  ligar('[data-novo]', (b) => (b.dataset.novo === 'termo' ? formularioTermo : formularioParecer)(p, null, recarregar));
  ligar('[data-alterar]', (b) => { const x = peca(b.dataset.alterar); (x.tipo === 'termo' ? formularioTermo : formularioParecer)(p, x, recarregar); });
  ligar('[data-apagar-peca]', (b) => formulario('Apagar minuta', '<p>A minuta ainda não faz parte do processo e será apagada.</p>', 'Apagar minuta',
    async () => { await api(`/api/comite/processos/${p.id}/pecas/${b.dataset.apagarPeca}`, { method: 'DELETE' }); await recarregar(); }, { perigo: true }));
  $('#excluir')?.addEventListener('click', () => formulario('Apagar registro', `
    <p>Só vale para registro feito por engano, sem atos nem documentos.</p>
    <label>Escreva <b>${esc(p.numero)}</b> para confirmar <input type="text" name="numero" required autocomplete="off"></label>`,
  'Apagar', async (v) => {
    await api(`/api/comite/processos/${p.id}`, { method: 'DELETE', body: v });
    location.hash = '#/processos';
  }, { perigo: true }));
}

function detalhesDoAto(a, penalidades) {
  const d = a.dados;
  const linhas = [
    d.membro && ['Membro', d.membro], d.meio && ['Meio', d.meio], d.recebida_em && ['Recebida em', dia(d.recebida_em)],
    d.forma && ['Forma', { escrita: 'Escrita', oral: 'Oral', revelia: 'Revelia' }[d.forma]], d.especie && ['Termo', d.especie === 'ajustamento' ? 'Ajustamento de conduta' : 'Comparecimento'],
    d.dias && ['Prorrogação', plural(d.dias, 'dia', 'dias')], d.reuniao && ['Reunião', quando(d.reuniao)],
    d.votos && ['Votos', `${d.votos.procedente} pela procedência, ${d.votos.improcedente} pela improcedência, ${plural(d.votos.abstencao, 'abstenção', 'abstenções')} (${d.votantes} em condições de votar)`],
    d.qualidade && ['Desempate', 'Voto de qualidade do presidente'], d.resultado && ['Resultado', d.resultado === 'procedente' ? 'Procedente' : 'Improcedente'],
    d.penalidades?.length && ['Sugestão à Diretoria', d.penalidades.map((x) => `${penalidades[x]}${x === 'multa' ? ` (${d.multa})` : ''}${x === 'afastamento' ? ` (${d.anos} anos)` : ''}`).join('; ')],
    d.ciencia_em && ['Ciência em', dia(d.ciencia_em)], d.orgao && ['Julga o recurso', `${d.orgao}. Sem efeito suspensivo (art. 25, § 2º)`],
    d.vence && ['Prazo', `até ${dia(d.vence)}`], d.parecer && ['Sentido', d.parecer], d.responsavel && ['Responsável', d.responsavel], d.prazo && ['Prazo', dia(d.prazo)],
  ].filter(Boolean);
  return `${d.fora_do_prazo ? '<div class="aviso atencao">Apresentado depois do prazo.</div>' : ''}${linhas.length ? `<dl class="dados">${linhas.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}`;
}

// Notificação ao denunciado: o PDF do modelo do Comitê e o acompanhamento do envio e do prazo.
const pdfDaNotificacao = (p) => ({ url: `/api/comite/processos/${p.id}/notificacao.pdf`, nome: `Notificacao-${p.numero.replace('/', '-')}.pdf` });
function notificacaoHtml(p) {
  const n = p.notificacao;
  if (!n) return '';
  const envio = p.atos.filter((a) => a.tipo === 'notificacao').pop();
  const prazo = p.prazos.filter((x) => x.tipo === 'defesa').pop();
  const pode = (tipo) => p.permitidos.some((x) => x.tipo === tipo);
  const { url, nome } = pdfDaNotificacao(p);
  const situacao = prazo ? (prazo.cumprido_em ? 'Defesa registrada.' : `Recebida pelo denunciado. Defesa até <b>${dia(prazo.vence)}</b>.`)
    : envio ? `Enviada em ${dia(envio.data)}${envio.dados.meio ? ` (${esc(envio.dados.meio)})` : ''}. Registre o recebimento para começar o prazo de 15 dias.`
      : n.salva ? `Imprima, colha a assinatura, envie com AR ou outro meio que comprove e registre o envio.${pode('autuacao') ? ' Antes do registro, autue o processo.' : ''}`
        : 'Prepare o ofício para o denunciado, com as cópias da reclamação (art. 20).';
  return `<div class="cartao relatorio-voto"><div><b>Notificação ao denunciado</b>${n.salva ? ` <span class="pequeno suave">Ofício nº ${esc(n.salva.oficio)}</span>` : ''}<br><span class="pequeno">${situacao}</span></div>
    <span class="linha">${n.salva ? `<button type="button" class="botao" data-abrir="${url}" data-baixar="${url}?baixar=1" data-nome="${esc(nome)}">Abrir PDF</button>` : ''}
      <button type="button" class="botao ${n.salva ? 'claro' : ''}" id="preparar-notificacao">${n.salva ? 'Alterar' : 'Preparar notificação'}</button>
      ${n.salva && !envio && pode('notificacao') ? '<button type="button" class="botao claro" data-ato="notificacao">Registrar envio</button>' : ''}
      ${n.salva && !envio && pode('autuacao') ? '<button type="button" class="botao claro" data-ato="autuacao">Autuar o processo</button>' : ''}
      ${envio && !prazo && pode('recebimento') ? '<button type="button" class="botao" data-ato="recebimento">Registrar recebimento</button>' : ''}</span></div>`;
}
function prepararNotificacao(p, recarregar) {
  const n = p.notificacao;
  const v = n.salva || { ...n.sugestao, juntar: true, controle: false, documentos: p.documentos.map((x) => x.id) };
  const endereco = v.endereco ?? p.reclamado_contato ?? '';
  const form = formulario('Notificação ao denunciado', `
    <p class="pequeno suave">Sai com o texto do modelo do Comitê. Confira os campos abaixo.</p>
    <div class="grade"><label>Ofício nº <input type="text" name="oficio" required maxlength="30" value="${esc(v.oficio)}"></label>
      <label>Data <input type="date" name="data" required value="${esc(v.data)}"></label></div>
    <label>Resumo objetivo dos fatos <span class="opcional">(completa a frase "referente a…")</span><textarea name="resumo" rows="3" required minlength="10" maxlength="900" placeholder="Ex.: suposta cobrança indevida em apólice de seguro de automóvel">${esc(v.resumo)}</textarea></label>
    <label>Endereço do denunciado <span class="opcional">(vai no ofício)</span><input type="text" name="endereco" maxlength="250" value="${esc(endereco)}"></label>
    <label>Quem assina <select name="assina" required>${opcoes(n.assinam.map((a) => [a.funcao, `${a.nome} (${a.funcao_nome})`]), v.assina)}</select></label>
    <label>A defesa deverá ser entregue na… <input type="text" name="entrega" required maxlength="250" value="${esc(v.entrega)}"></label>
    <label>E-mail do Comitê <span class="opcional">(opcional)</span><input type="email" name="email" maxlength="160" value="${esc(v.email)}"></label>
    <fieldset class="bloco"><legend>Cópias que acompanham</legend>
      ${p.documentos.length ? p.documentos.map((x) => `<label class="marcar"><input type="checkbox" name="documentos" value="${x.id}" ${v.documentos.includes(x.id) ? 'checked' : ''}> Peça ${x.peca} · ${esc(x.nome)}</label>`).join('')
        + `<label class="marcar"><input type="checkbox" name="juntar" ${v.juntar ? 'checked' : ''}> <span><b>Juntar as cópias no mesmo PDF</b> (PDF e imagem)</span></label>`
        : '<div class="aviso atencao pequeno">Nenhum documento neste processo. Anexe a cópia da reclamação na aba Documentos: ela deve ir junto (art. 20).</div>'}
      <p class="pequeno suave">Vai ao denunciado só o que estiver marcado.</p></fieldset>
    <label class="marcar"><input type="checkbox" name="controle" ${v.controle ? 'checked' : ''}> Imprimir a linha de controle interno (envio e prazo), para a via do Comitê</label>`,
  'Gerar PDF', async (dados, brutos) => {
    await api(`/api/comite/processos/${p.id}/notificacao`, { body: { ...dados, documentos: brutos.getAll('documentos'), juntar: dados.juntar === 'on', controle: dados.controle === 'on' } });
    const { url, nome } = pdfDaNotificacao(p);
    await recarregar();
    abrir([{ nome, ver: url, baixar: `${url}?baixar=1` }]);
  });
  form.closest('dialog').classList.add('larga');
  // Sem endereço no processo, o da Receita entra como sugestão quando o denunciado é empresa.
  const cnpj = String(p.reclamado_doc || '').replace(/\D/g, '');
  if (!endereco && cnpj.length === 14) {
    api(`/api/cnpj/${cnpj}`).then((e) => { if (form.isConnected && !form.endereco.value) form.endereco.value = e.endereco; }).catch(() => {});
  }
}

// Quem preside escolhe o relator direto na ficha. Processo ainda não autuado é autuado junto.
const podeDistribuir = (p) => p.pode.preside && p.permitidos.some((x) => x.tipo === 'distribuicao' || x.tipo === 'autuacao');
function designarRelator(p, recarregar) {
  const e = p.escolhas;
  const novo = p.fase === 'recebido';
  const marcado = p.relator ? null : e.rodizio;
  const form = formulario(p.relator ? 'Trocar o relator' : 'Designar relator', `
    <label>Relator <select name="membro_id" required><option value="">Escolha</option>${opcoes(e.efetivos.map((m) => [m.id, `${m.nome} (${m.funcao})${m.id === marcado ? ' · sugerido pelo rodízio' : ''}${m.acesso ? '' : ' · sem acesso ao portal'}`]), marcado)}</select></label>
    <p class="pequeno suave">O relator é um membro efetivo, em rodízio (art. 14). Sem acesso ao portal, ele não escreve o parecer por aqui: libere em Membros.</p>
    <label>Entregue ao relator em <input type="date" name="data" value="${hoje()}" max="${hoje()}" required></label>
    ${novo ? '<label class="marcar"><input type="checkbox" name="autuar" checked required> <span>Autuar o processo nesta mesma data (art. 19, § 2º)</span></label>' : ''}
    <label>Observação <span class="opcional">(opcional)</span><textarea name="texto" rows="3" maxlength="8000"></textarea></label>
    <p class="pequeno suave">O prazo de 15 dias do parecer começa nesta data.</p>`,
  p.relator ? 'Trocar' : 'Designar', async (v) => {
    await api(`/api/comite/processos/${p.id}/atos`, { body: { ...v, tipo: 'distribuicao', autuar: v.autuar === 'on' } });
    await recarregar();
  });
  form.closest('dialog').classList.add('larga');
}

// Termo de Comparecimento e Parecer do Relator, pelos modelos do Comitê.
function modelosHtml(p) {
  const m = p.modelos;
  if (!m) return '';
  const linha = (x, titulo, detalhe) => {
    const url = `/api/comite/processos/${p.id}/pecas/${x.id}/pdf`;
    return `<li><span><b>${esc(titulo)}</b> ${selo(x.registrado_em ? ['verde', 'No processo'] : ['ouro', 'Minuta'])}<br><span class="pequeno suave">${esc(detalhe)}</span></span>
      <span class="linha"><button type="button" class="botao mini" data-abrir="${url}" data-baixar="${url}?baixar=1" data-nome="${x.tipo === 'termo' ? 'Termo' : 'Parecer'}-${esc(p.numero.replace('/', '-'))}.pdf">Abrir PDF</button>
      ${x.editavel ? `<button type="button" class="botao claro mini" data-alterar="${x.id}">Alterar</button><button type="button" class="botao perigo mini" data-apagar-peca="${x.id}">Apagar</button>` : ''}</span></li>`;
  };
  const caixa = (tipo, titulo, explica, pode, rotulo, extra = '') => {
    const lista = m.pecas.filter((x) => x.tipo === tipo);
    if (!pode && !lista.length && !extra) return '';
    return `<div class="cartao peca"><div class="linha entre"><div><b>${titulo}</b><br><span class="pequeno suave">${explica}</span></div>${pode ? `<button type="button" class="botao claro" data-novo="${tipo}">${rotulo}</button>` : extra}</div>
      ${lista.length ? `<ul class="lista-simples">${lista.map((x) => (tipo === 'termo'
        ? linha(x, x.dados.nome, `${x.dados.condicao} · ${dia(x.dados.data)} às ${x.dados.hora}`)
        : linha(x, 'Parecer do Relator', `${dia(x.dados.data)}${x.dados.conclusao ? ` · ${x.dados.conclusao}` : ' · sem conclusão'}`))).join('')}</ul>` : ''}</div>`;
  };
  const distribuir = !p.relator && p.fase !== 'encerrado';
  const temMinuta = m.pecas.some((x) => x.tipo === 'parecer' && !x.registrado_em);
  return caixa('termo', 'Termo de Comparecimento', 'Defesa oral ou esclarecimentos (art. 21).', m.termo, 'Novo termo')
    + caixa('parecer', 'Parecer do Relator', distribuir ? 'Disponível depois de distribuir o processo ao relator.' : `Relator: ${esc(p.relator || '—')}. Prazo de 15 dias (art. 14).`,
      m.parecer && !temMinuta, 'Escrever parecer', distribuir && podeDistribuir(p) ? '<button type="button" class="botao claro" data-relator>Designar relator</button>' : '');
}
const guardarPeca = (p, tipo, x, dados, registrar) => api(`/api/comite/processos/${p.id}/pecas`, { body: { tipo, id: x?.id, dados, registrar } });
async function mostrarPeca(p, tipo, id, recarregar) {
  await recarregar();
  const url = `/api/comite/processos/${p.id}/pecas/${id}/pdf`;
  abrir([{ nome: `${tipo === 'termo' ? 'Termo' : 'Parecer'}-${p.numero.replace('/', '-')}.pdf`, ver: url, baixar: `${url}?baixar=1` }]);
}
const marcarRegistro = (rotulo) => `<label class="marcar"><input type="checkbox" name="registrar"> <span><b>${rotulo}</b> Depois disso não dá para alterar.</span></label>`;

function formularioTermo(p, x, recarregar) {
  const cpfDe = (v) => (String(v || '').replace(/\D/g, '').length === 11 ? fmtDoc(v) : '');
  const PARTES = {
    denunciado: { nome: p.reclamado_nome, cpf: cpfDe(p.reclamado_doc), susep: p.reclamado_susep || '' },
    denunciante: { nome: p.reclamante_nome, cpf: cpfDe(p.reclamante_doc), susep: '' },
    convidado: { nome: '', cpf: '', susep: '' },
  };
  const v = x?.dados || { condicao: 'denunciado', finalidade: 'defesa', data: hoje(), hora: '', ...PARTES.denunciado,
    presentes: p.modelos.membros.filter((m) => ['presidente', 'secretario'].includes(m.funcao)) };
  const presentes = new Set(v.presentes.map((m) => m.id));
  const form = formulario('Termo de Comparecimento', `
    <div class="grade"><label>Condição <select name="condicao">${opcoes([['denunciado', 'Denunciado'], ['denunciante', 'Denunciante'], ['convidado', 'Convidado']], v.condicao)}</select></label>
      <label>Para <select name="finalidade">${opcoes([['defesa', 'Apresentar defesa oral'], ['esclarecimentos', 'Prestar esclarecimentos']], v.finalidade)}</select></label></div>
    <div class="grade"><label>Dia <input type="date" name="data" required value="${esc(v.data)}"></label><label>Hora <input type="time" name="hora" required value="${esc(v.hora)}"></label></div>
    <label>Quem compareceu <input type="text" name="nome" required maxlength="160" value="${esc(v.nome || '')}"></label>
    <div class="grade"><label>CPF <input type="text" name="cpf" inputmode="numeric" data-mascara="cpf" data-preenche="nome" data-preenche-susep="susep" value="${esc(v.cpf || '')}"></label>
      <label>Registro SUSEP <input type="text" name="susep" maxlength="30" value="${esc(v.susep || '')}"></label></div>
    <label>Acompanhado de <span class="opcional">(se houver)</span><input type="text" name="acompanhante" maxlength="160" value="${esc(v.acompanhante || '')}"></label>
    <fieldset class="bloco"><legend>Membros presentes</legend>${p.modelos.membros.map((m) => `<label class="marcar"><input type="checkbox" name="presentes" value="${m.id}" ${presentes.has(m.id) ? 'checked' : ''}> ${esc(m.nome)} (${esc(m.funcao_nome)})</label>`).join('')}</fieldset>
    <label>Declarações <span class="opcional">(em branco, o PDF sai com linhas para escrever)</span><textarea name="declaracoes" rows="5" maxlength="6000">${esc(v.declaracoes || '')}</textarea></label>
    <label>Documentos apresentados <span class="opcional">(em branco: nenhum)</span><textarea name="documentos" rows="2" maxlength="1000">${esc(v.documentos || '')}</textarea></label>
    ${marcarRegistro('Registrar o termo no processo.')}`,
  'Salvar e abrir PDF', async (dados, brutos) => {
    const r = await guardarPeca(p, 'termo', x, { ...dados, presentes: brutos.getAll('presentes') }, dados.registrar === 'on');
    await mostrarPeca(p, 'termo', r.id, recarregar);
  });
  form.closest('dialog').classList.add('larga');
  // Trocar a condição traz os dados da parte, enquanto ninguém mudou o que veio preenchido.
  let atual = v.condicao;
  form.condicao.addEventListener('change', () => {
    const antes = PARTES[atual];
    atual = form.condicao.value;
    for (const k of ['nome', 'cpf', 'susep']) if (form[k].value === (antes[k] || '')) form[k].value = PARTES[atual][k] || '';
  });
}

function formularioParecer(p, x, recarregar) {
  const v = x?.dados || { data: hoje(), penas: [] };
  const NOMES = p.escolhas.penalidades;
  const form = formulario('Parecer do Relator', `
    <p class="pequeno suave">Reclamante, reclamado, relator e prazo saem do processo.</p>
    <label>Data <input type="date" name="data" required value="${esc(v.data)}"></label>
    <label>1. Relatório <span class="opcional">(reclamação, defesa ou ausência dela e diligências: art. 14, §§ 3º e 4º)</span><textarea name="relatorio" rows="6" maxlength="3500">${esc(v.relatorio || '')}</textarea></label>
    <label>2. Fundamentação <span class="opcional">(fatos, provas, Código de Ética, Estatuto, Lei nº 4.594/1964 e Código de Defesa do Consumidor: art. 24)</span><textarea name="fundamentacao" rows="6" maxlength="3500">${esc(v.fundamentacao || '')}</textarea></label>
    <label>3. Conclusão <select name="conclusao">${opcoes([['', 'A definir'], ['procedente', 'Procedente'], ['improcedente', 'Improcedente, com sugestão de arquivamento']], v.conclusao || '')}</select></label>
    <fieldset class="bloco"><legend>Penalidade sugerida, se procedente (art. 22)</legend>
      ${Object.entries(NOMES).map(([k, n]) => `<label class="marcar"><input type="checkbox" name="penas" value="${k}" ${v.penas.includes(k) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}
      <div class="grade"><label>Multa: contribuições <input type="number" name="multa" min="1" max="12" value="${v.multa || ''}"></label>
        <label>Suspensão: por quanto tempo <input type="text" name="suspensao" maxlength="80" value="${esc(v.suspensao || '')}" placeholder="Ex.: 90 dias"></label>
        <label>Afastamento: anos <input type="number" name="afastamento" min="2" max="20" value="${v.afastamento || ''}"></label></div></fieldset>
    <label>Justificativa da penalidade <span class="opcional">(gravidade, circunstâncias, antecedentes)</span><textarea name="justificativa" rows="3" maxlength="2000">${esc(v.justificativa || '')}</textarea></label>
    ${marcarRegistro('Registrar como parecer do relator.')}`,
  'Salvar e abrir PDF', async (dados, brutos) => {
    const r = await guardarPeca(p, 'parecer', x, { ...dados, penas: brutos.getAll('penas') }, dados.registrar === 'on');
    await mostrarPeca(p, 'parecer', r.id, recarregar);
  });
  form.closest('dialog').classList.add('larga');
}

function registrarAto(p, recarregar, tipoInicial) {
  const e = p.escolhas;
  const efetivos = (marcado) => opcoes(e.efetivos.map((m) => [m.id, `${m.nome} (${m.funcao})${m.id === marcado ? ' · sugerido pelo rodízio' : ''}`]), marcado);
  const data = (rotulo = 'Data') => `<label>${rotulo} <input type="date" name="data" value="${hoje()}" max="${hoje()}" required></label>`;
  const area = (rotulo, obrigatorio = true) => `<label>${rotulo} <textarea name="texto" rows="5" maxlength="8000" ${obrigatorio ? 'required' : ''}></textarea></label>`;
  const campos = {
    autuacao: () => `${data()}${area('Observação (folhas, pasta)', false)}`,
    distribuicao: () => `<label>Relator <select name="membro_id" required><option value="">Escolha</option>${efetivos(e.rodizio)}</select></label>${data('Entregue ao relator em')}${area('Observação', false)}<p class="pequeno suave">O prazo de 15 dias começa nesta data.</p>`,
    prorrogacao: () => `${data()}<label>Mais quantos dias <input type="number" name="dias" min="1" max="60" required></label>${area('Justificativa')}`,
    notificacao: () => `<label>Meio <select name="meio"><option>Correio com aviso de recebimento</option><option>E-mail</option><option>Entrega pessoal</option><option>Outro meio</option></select></label>
      ${data('Enviada em')}<label>Recebida em <span class="opcional">(se já souber)</span><input type="date" name="recebida_em" max="${hoje()}"></label>${area('Observação', false)}<p class="pequeno suave">O prazo de defesa, de 15 dias, começa no recebimento.</p>`,
    recebimento: () => `${data('Recebida em')}${area('Observação (número do AR)', false)}`,
    defesa: () => `<label>Como foi <select name="forma"><option value="escrita">Defesa escrita</option><option value="oral">Defesa oral em reunião</option><option value="revelia">Revelia (prazo encerrado sem defesa)</option></select></label>${data()}${area('Observação', false)}`,
    termo: () => `<label>Termo <select name="especie"><option value="comparecimento">Comparecimento</option><option value="ajustamento">Ajustamento de conduta</option></select></label>${data()}${area('O que ficou registrado')}`,
    parecer_relator: () => `${data()}${area('Parecer fundamentado')}<p class="pequeno suave">Anexe o arquivo na aba Documentos, se houver.</p>`,
    revisor: () => `<label>Revisor <select name="membro_id" required><option value="">Escolha</option>${efetivos()}</select></label>${data()}<label>Prazo concedido <input type="date" name="vence" min="${hoje()}" required></label>${area('Observação', false)}`,
    parecer_revisor: () => `${data()}${area('Análise do revisor')}`,
    deliberacao: () => (e.reunioes.length ? `
      <label>Reunião <select name="reuniao_id" required>${opcoes(e.reunioes.map((r) => [r.id, `${tipoReuniao(r.tipo)} de ${quando(r.quando)}`]))}</select></label>
      ${data('Data da deliberação')}
      <fieldset class="bloco"><legend>Votação aberta</legend><div class="grade">
        <label>Procedente <input type="number" name="procedente" min="0" value="0" required></label>
        <label>Improcedente <input type="number" name="improcedente" min="0" value="0" required></label>
        <label>Abstenção <input type="number" name="abstencao" min="0" value="0" required></label></div>
        <label>Voto de qualidade, só se empatar <select name="qualidade"><option value="">Não houve empate</option><option value="procedente">Procedente</option><option value="improcedente">Improcedente</option></select></label></fieldset>
      <fieldset class="bloco"><legend>Penalidades sugeridas, se procedente (art. 22)</legend>
        ${Object.entries(e.penalidades).map(([k, n]) => `<label class="marcar"><input type="checkbox" name="penalidades" value="${k}"> ${esc(n)}</label>`).join('')}
        <div class="grade"><label>Multa: quantas contribuições <input type="number" name="multa" min="1" max="12"></label><label>Afastamento: anos <input type="number" name="anos" min="2" max="20"></label></div></fieldset>
      ${area('Fundamentação')}` : '<div class="aviso atencao">Faça antes a chamada de uma reunião com quórum, na Agenda.</div>'),
    remessa: () => `${data('Enviado à Diretoria em')}${area('Observação (protocolo)', false)}`,
    decisao: () => `${data('Data da decisão')}${area('O que a Diretoria decidiu')}<label>Ciência da parte em <input type="date" name="ciencia_em" max="${hoje()}" required></label><p class="pequeno suave">O prazo de recurso, de 30 dias, começa na ciência.</p>`,
    recurso: () => `${data('Recebido em')}${area('Observação', false)}`,
    julgamento: () => `${data()}${area('Resultado do recurso')}`,
    encerramento: () => `${data()}${area('Motivo (arquivado, penalidade aplicada, acordo)')}`,
    anotacao: () => `${data()}${area('Andamento')}`,
  };
  const primeiro = p.permitidos.some((x) => x.tipo === tipoInicial) ? tipoInicial : p.permitidos[0].tipo;
  const form = formulario('Registrar ato', `
    <label>Ato <select name="tipo">${opcoes(p.permitidos.map((x) => [x.tipo, `${x.nome}${x.artigo ? ` · ${x.artigo}` : ''}`]), primeiro)}</select></label>
    <div id="campos-ato">${campos[primeiro]()}</div>
    <p class="pequeno suave">Ato registrado não se edita nem se apaga: para corrigir, registre um novo andamento.</p>`,
  'Registrar', async (v, dadosBrutos) => {
    await api(`/api/comite/processos/${p.id}/atos`, { body: { ...v, penalidades: dadosBrutos.getAll('penalidades') } });
    abaDoProcesso.set(p.id, 'andamentos');
    await recarregar();
  });
  form.closest('dialog').classList.add('larga');
  form.tipo.addEventListener('change', () => { $('#campos-ato').innerHTML = campos[form.tipo.value](); });
}

function abaAcesso(p, aba, recarregar) {
  const impedidos = new Set(p.impedimentos.map((i) => i.membro_id));
  const convocados = new Set(p.convocados.map((c) => c.membro_id));
  aba.innerHTML = `
    <div class="cartao"><ul class="lista-simples">${p.escolhas.membros.map((m) => {
      const imp = p.impedimentos.find((i) => i.membro_id === m.id);
      const estado = imp ? ['vermelho', 'Impedido'] : m.titular ? ['verde', 'Efetivo'] : m.apoio ? ['verde', 'Apoio'] : convocados.has(m.id) || m.nome === p.relator || m.nome === p.revisor ? ['verde', 'Incluído'] : ['', 'Sem acesso'];
      return `<li><span><b>${esc(m.nome)}</b><br><span class="pequeno suave">${esc(m.funcao)}${imp ? ` · ${esc(imp.motivo)}` : ''}</span></span>
        <span class="linha">${selo(estado)}${p.pode.preside ? `${!m.titular && !m.apoio && !impedidos.has(m.id) ? `<button type="button" class="botao claro mini" data-incluir="${m.id}" data-retirar="${convocados.has(m.id)}">${convocados.has(m.id) ? 'Retirar' : 'Dar acesso'}</button>` : ''}
        <button type="button" class="botao claro mini" data-impedir="${m.id}" data-retirar="${Boolean(imp)}">${imp ? 'Retirar impedimento' : 'Impedir'}</button>` : ''}</span></li>`;
    }).join('')}</ul></div>
    <p class="pequeno suave">Efetivos e quem apoia a secretaria acessam todos os processos. Suplente e consultor jurídico, só quando incluídos. Suplente que substitui só vota neste processo depois de incluído. Impedido não vê o processo, a pauta nem a ata que o cite (art. 23).</p>
    ${p.pode.secretaria ? '<details class="cartao" id="registro-acesso"><summary>Registro de quem acessou</summary><div></div></details>' : ''}`;
  aba.querySelectorAll('[data-incluir]').forEach((b) => b.addEventListener('click', async () => {
    try { await api(`/api/comite/processos/${p.id}/convocados`, { body: { membro_id: b.dataset.incluir, retirar: b.dataset.retirar === 'true' } }); await recarregar(); } catch (e) { erroNaTela(e); }
  }));
  aba.querySelectorAll('[data-impedir]').forEach((b) => b.addEventListener('click', () => {
    const retirar = b.dataset.retirar === 'true';
    formulario(retirar ? 'Retirar impedimento' : 'Registrar impedimento',
      retirar ? '<p>A pessoa volta a ter o acesso que a função dela dá.</p>' : '<label>Motivo (impedimento ou suspeição) <input type="text" name="motivo" required minlength="5" maxlength="300"></label>',
      'Confirmar', async (v) => {
        await api(`/api/comite/processos/${p.id}/impedimentos`, { body: { ...v, membro_id: b.dataset.impedir, retirar } });
        await recarregar();
      });
  }));
  $('#registro-acesso')?.addEventListener('toggle', async (ev) => {
    if (!ev.target.open) return;
    const linhas = await api(`/api/comite/registro?alvo=${encodeURIComponent(p.numero)}`);
    ev.target.querySelector('div').innerHTML = `<ul class="lista-simples">${linhas.map((l) => `<li><span>${esc(l.nome)} ${esc(l.acao)}</span><span class="pequeno suave">${fmtHora(l.criado_em)}</span></li>`).join('')}</ul>`;
  });
}

// ---------- Demandas ----------
export async function telaDemandas() {
  const d = await api('/api/comite/demandas');
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Demandas</h1>${d.pode_criar ? '<button class="botao" id="nova">Nova demanda</button>' : ''}</div>
    <p class="suave">Filiação, renovação, seguro de responsabilidade civil do corretor, orientação preventiva e consultas.</p>
    ${d.demandas.length ? d.demandas.map((x) => `<a class="cartao processo" href="#/demanda/${x.id}">
      <div class="linha entre"><b class="numero-processo">${esc(x.numero)}</b><span class="linha"><span class="selo ${SITUACAO_DEMANDA[x.situacao]}">${esc(x.situacao_nome)}</span>${x.atrasada ? '<span class="selo vermelho">Atrasada</span>' : ''}${x.parecer_nome ? `<span class="selo">${esc(x.parecer_nome)}</span>` : ''}${x.votacao === 'aberta' ? '<span class="selo azul">Em votação</span>' : ''}${x.falta_eu ? '<span class="selo vermelho">Falta o seu voto</span>' : ''}</span></div>
      <div class="assunto">${esc(x.assunto)}</div>
      <div class="pequeno suave">${esc([x.tipo_nome, x.solicitante, x.responsavel && `Com ${x.responsavel}`, x.prazo && `Prazo ${dia(x.prazo)}`].filter(Boolean).join(' · '))}</div></a>`).join('') : vazio('Nenhuma demanda.')}`;
  $('#nova')?.addEventListener('click', () => {
    const form = formulario('Nova demanda', `
      <label>Tipo <select name="tipo" required><option value="">Escolha</option>${opcoes(Object.entries(d.tipos))}</select></label>
      <label>CPF ou CNPJ de quem pediu <span class="opcional">(o CNPJ preenche o nome)</span><input type="text" name="documento" inputmode="numeric" data-mascara="doc" data-preenche="solicitante" maxlength="20"></label>
      <label>Quem pediu <input type="text" name="solicitante" required maxlength="160"></label>
      <label>Assunto <input type="text" name="assunto" required maxlength="160"></label>
      <div class="grade"><label>Recebida em <input type="date" name="recebida_em" value="${hoje()}" max="${hoje()}" required></label>
        <label>Prazo <span class="opcional">(opcional)</span><input type="date" name="prazo"></label></div>
      <label>Responsável <select name="responsavel_id"><option value="">A definir</option>${opcoes(d.efetivos.map((m) => [m.id, m.nome]))}</select></label>
      <label>Descrição <textarea name="descricao" rows="4" maxlength="8000"></textarea></label>`,
    'Abrir demanda', async (v) => {
      const nova = await api('/api/comite/demandas', { body: v });
      location.hash = `#/demanda/${nova.id}`;
    });
    form.closest('dialog').classList.add('larga');
  });
  atenderPedido('demanda', '#nova');
}

export async function telaDemanda(id) {
  const d = await api(`/api/comite/demandas/${Number(id)}`);
  const recarregar = () => telaDemanda(id);
  const aberta = !['concluida', 'cancelada'].includes(d.situacao);
  ui.tela.innerHTML = `
    <p class="pequeno"><a href="#/demandas">← Demandas</a></p>
    <h1>${esc(d.numero)}</h1>
    <div class="linha" style="margin-bottom:10px"><span class="selo ${SITUACAO_DEMANDA[d.situacao]}">${esc(d.situacao_nome)}</span>${d.atrasada ? '<span class="selo vermelho">Atrasada</span>' : ''}</div>
    <div class="cartao"><h2 style="margin-top:0">${esc(d.assunto)}</h2>
      <dl class="dados"><dt>Tipo</dt><dd>${esc(d.tipo_nome)}</dd><dt>Pedido por</dt><dd>${esc(d.solicitante)}</dd>${receitaHtml(d)}<dt>Recebida</dt><dd>${dia(d.recebida_em)}</dd>
        <dt>Responsável</dt><dd>${esc(d.responsavel || 'A definir')}</dd>${d.prazo ? `<dt>Prazo</dt><dd>${dia(d.prazo)}</dd>` : ''}</dl>
      ${d.descricao ? `<p class="pre">${esc(d.descricao)}</p>` : ''}</div>
    ${d.parecer ? `<div class="aviso ${d.parecer === 'desfavoravel' ? 'atencao' : 'ok'}"><b>Parecer ${esc(d.parecer_nome.toLowerCase())}</b> em ${dia(d.concluida_em)}<p class="pre">${esc(d.parecer_texto)}</p></div>` : ''}
    <h2>${d.voto ? '1 · ' : ''}Documentos${d.documentos.length ? ' e análise' : ''}</h2>
    ${documentosDaDemanda(d)}
    ${d.voto ? votacaoHtml(d) : ''}
    <div class="linha" style="margin:18px 0">
      ${d.pode.anotar ? '<button class="botao claro" data-fazer="anotacao">Registrar andamento</button>' : ''}
      ${aberta && d.pode.secretaria ? '<button class="botao claro" data-fazer="atribuicao">Responsável e prazo</button>' : ''}
      ${aberta && d.pode.secretaria ? `<button type="button" class="botao claro" id="receita">${d.documento?.length === 14 ? 'Atualizar dados da Receita' : 'Informar CPF ou CNPJ'}</button>` : ''}
      ${aberta && d.pode.parecer && (!d.voto || d.voto.situacao === 'encerrada') ? '<button class="botao" data-fazer="parecer">Dar parecer</button>' : ''}
      ${aberta && d.pode.secretaria ? '<button class="botao perigo" data-fazer="cancelamento">Cancelar demanda</button>' : ''}
    </div>
    <h2>Andamentos</h2>
    ${d.atos.length ? [...d.atos].reverse().map((a) => `<div class="cartao"><div class="linha entre"><b>${esc(a.nome)}</b><span class="pequeno suave">${fmtHora(a.criado_em)}</span></div>
      ${detalhesDoAto(a, {})}${a.texto ? `<p class="pre">${esc(a.texto)}</p>` : ''}<div class="pequeno suave">${esc(a.autor_nome)}</div></div>`).join('') : vazio('Nenhum andamento.')}`;
  ligarEnvio(`demanda=${d.id}`, recarregar);
  $('#receita')?.addEventListener('click', () => formulario('CPF ou CNPJ de quem pediu',
    `<label>CPF ou CNPJ <input type="text" name="documento" inputmode="numeric" data-mascara="doc" maxlength="20" required value="${esc(d.documento ? fmtDoc(d.documento) : '')}"></label>`,
    'Salvar e consultar', async (v) => { await api(`/api/comite/demandas/${d.id}/receita`, { body: v }); await recarregar(); }));
  ligar('[data-analise]', async (b) => {
    const doc = d.documentos.find((x) => String(x.id) === b.dataset.analise);
    const enviar = (corpo) => api(`/api/comite/documentos/${doc.id}/analise`, { body: corpo });
    if (b.dataset.valor === 'ok') {
      try { await enviar({ situacao: 'ok' }); await recarregar(); } catch (e) { erroNaTela(e); }
      return;
    }
    formulario('Documento com pendência', `<p><b>${esc(doc.nome)}</b></p><label>Qual é a pendência <textarea name="obs" rows="3" required minlength="5" maxlength="500">${esc(doc.analise_obs || '')}</textarea></label>`,
      'Registrar pendência', async (v) => { await enviar({ situacao: 'pendencia', obs: v.obs }); await recarregar(); });
  });
  ligar('[data-votacao]', (b) => {
    const abrir = b.dataset.votacao === 'abrir';
    const pend = d.voto.pendencias;
    formulario(abrir ? 'Abrir votação' : 'Encerrar votação',
      abrir ? `<p>Todos os membros poderão votar.${pend ? ` <b>Atenção: há ${plural(pend, 'documento com pendência', 'documentos com pendência')}.</b>` : ''}</p>`
        : `<p>${plural(d.voto.votos.length, 'voto registrado', 'votos registrados')} de ${d.voto.apuracao.total}. Depois de encerrar, ninguém mais vota${d.voto.apuracao.efetivos < 3 ? `. <b>Só ${plural(d.voto.apuracao.efetivos, 'membro efetivo votou', 'membros efetivos votaram')}</b>` : ''}.</p>`,
      abrir ? 'Abrir votação' : 'Encerrar votação', async () => { await api(`/api/comite/demandas/${d.id}/votacao`, { body: { abrir } }); await recarregar(); });
  });
  ligar('[data-voto]', (b) => {
    const voto = b.dataset.voto;
    formulario(`Seu voto: ${d.voto.opcoes[voto]}`, `
      <label>${voto === 'nao' ? 'Motivo' : 'Observação <span class="opcional">(opcional)</span>'} <textarea name="comentario" rows="3" maxlength="1000" ${voto === 'nao' ? 'required minlength="5"' : ''}>${esc(d.voto.meu?.voto === voto ? d.voto.meu.comentario || '' : '')}</textarea></label>
      <p class="pequeno suave">A votação é aberta: os membros veem o seu nome e o seu voto. Dá para mudar enquanto ela estiver aberta.</p>`,
    'Confirmar voto', async (v) => { await api(`/api/comite/demandas/${d.id}/voto`, { body: { voto, comentario: v.comentario } }); await recarregar(); });
  });
  const area = (rotulo) => `<label>${rotulo} <textarea name="texto" rows="5" required maxlength="8000"></textarea></label>`;
  const FAZER = {
    anotacao: ['Registrar andamento', area('Andamento'), 'Registrar'],
    atribuicao: ['Responsável e prazo', `<label>Responsável <select name="responsavel_id" required>${opcoes(d.efetivos.map((m) => [m.id, m.nome]), d.responsavel_id)}</select></label><label>Prazo <span class="opcional">(opcional)</span><input type="date" name="prazo" value="${d.prazo || ''}"></label>`, 'Salvar'],
    parecer: ['Dar parecer', `<label>Sentido <select name="parecer" required><option value="">Escolha</option><option value="favoravel">Favorável</option><option value="desfavoravel">Desfavorável</option><option value="orientacao">Orientação</option></select></label>${area('Justificativa')}<p class="pequeno suave">O parecer conclui a demanda.</p>`, 'Registrar parecer'],
    cancelamento: ['Cancelar demanda', area('Motivo'), 'Cancelar demanda'],
  };
  ligar('[data-fazer]', (b) => {
    const [titulo, campos, botao] = FAZER[b.dataset.fazer];
    formulario(titulo, campos, botao, async (v) => {
      await api(`/api/comite/demandas/${d.id}/atos`, { body: { ...v, tipo: b.dataset.fazer } });
      await recarregar();
    }, { perigo: b.dataset.fazer === 'cancelamento' });
  });
}

// CPF/CNPJ de quem pediu e, na empresa, o que a Receita informou.
function receitaHtml(d) {
  if (!d.documento) return '';
  const r = d.receita;
  const linha = (rotulo, valor) => (valor ? `<dt>${rotulo}</dt><dd>${valor}</dd>` : '');
  return linha(d.documento.length === 14 ? 'CNPJ' : 'CPF', esc(fmtDoc(d.documento)))
    + (r ? linha('Razão social', esc(r.razao_social)) + linha('Situação', `${selo([r.ativa ? 'verde' : 'vermelho', r.situacao || 'Não informada'])} <span class="pequeno suave">Receita, ${fmtHora(r.consultado_em)}</span>`)
      + linha('Endereço', esc(r.endereco)) + linha('Atividade', esc(r.atividade)) : '');
}

const SELO_ANALISE = { ok: ['verde', 'Documento certo'], pendencia: ['vermelho', 'Com pendência'] };
function documentosDaDemanda(d) {
  const lista = d.documentos.length ? `<ul class="lista-simples cartao">${d.documentos.map((x) => `<li class="documento">
    <span><b>${esc(x.nome)}</b> ${selo(SELO_ANALISE[x.analise] || ['ouro', 'A analisar'])}<br>
      <span class="pequeno suave">${tamanho(x.tamanho)} · anexado por ${esc(x.autor_nome)} em ${fmtHora(x.criado_em)}${x.analisado_por ? ` · analisado por ${esc(x.analisado_por)} em ${fmtHora(x.analisado_em)}` : ''}</span>
      ${x.analise_obs ? `<br><span class="pequeno">${esc(x.analise_obs)}</span>` : ''}</span>
    <span class="linha">${verEBaixar(x)}
      ${d.pode.analisar ? `<button type="button" class="botao mini ${x.analise === 'ok' ? 'escolhido sim' : 'claro'}" data-analise="${x.id}" data-valor="ok" aria-pressed="${x.analise === 'ok'}">Está certo</button>
      <button type="button" class="botao mini ${x.analise === 'pendencia' ? 'escolhido nao' : 'claro'}" data-analise="${x.id}" data-valor="pendencia" aria-pressed="${x.analise === 'pendencia'}">Tem pendência</button>` : ''}</span></li>`).join('')}</ul>` : vazio('Nenhum documento anexado.');
  return `${lista}${d.pode.anotar ? `<div class="linha anexar"><label class="botao claro">Anexar documento<input type="file" id="arquivo-comite" hidden accept="${ACEITOS}"></label>
    <span class="pequeno suave" id="envio-estado">PDF, imagem, Word, Excel, áudio ou e-mail salvo, até 20 MB.</span></div>` : ''}`;
}

// Depois de encerrada a votação: o PDF que vai à Diretoria.
function relatorioHtml(d) {
  const url = `/api/comite/demandas/${d.id}/relatorio.pdf`;
  return `<div class="cartao relatorio-voto"><div><b>Relatório para a Diretoria</b><br>
      <span class="pequeno suave">O pedido, os documentos analisados e os votos, para anexar ao processo de filiação.${d.parecer ? ' Já sai com o parecer.' : ' Se der o parecer antes de baixar, ele sai no relatório.'}</span></div>
    <span class="linha"><button type="button" class="botao" data-abrir="${url}" data-baixar="${url}?baixar=1" data-nome="Relatorio-${esc(d.numero.replace('/', '-'))}.pdf">Ver relatório</button>
      <a class="botao claro" href="${url}?baixar=1" download>Baixar PDF</a></span></div>`;
}

function votacaoHtml(d) {
  const v = d.voto;
  const a = v.apuracao;
  const COR = { sim: 'verde', nao: 'vermelho', abstencao: '' };
  const titulo = `<h2>2 · Votação dos membros ${selo(v.situacao === 'aberta' ? ['azul', 'Aberta'] : v.situacao === 'encerrada' ? ['verde', 'Encerrada'] : ['', 'Ainda não aberta'])}</h2>`;
  if (v.situacao === 'fechada') {
    return `${titulo}<div class="cartao">${v.impede ? `<p>${esc(v.impede)} Depois a votação pode ser aberta.</p>` : '<p>Documentos analisados. A votação pode ser aberta.</p>'}
      ${v.pode.conduzir ? `<button type="button" class="botao" data-votacao="abrir" ${v.impede ? 'disabled' : ''}>Abrir votação</button>` : ''}</div>`;
  }
  const placar = `<div class="numeros placar"><div class="numero"><b class="sim">${a.sim}</b><span>aprovam</span></div><div class="numero"><b class="nao">${a.nao}</b><span>não aprovam</span></div>
    <div class="numero"><b>${a.abstencao}</b><span>abstenções</span></div><div class="numero"><b>${v.votos.length}/${a.total}</b><span>votaram</span></div></div>`;
  return `${titulo}
    ${v.pode.votar ? `<div class="cartao"><b>${v.meu ? `Você votou: ${esc(v.opcoes[v.meu.voto])}. Pode mudar enquanto a votação estiver aberta.` : 'Qual é o seu voto?'}</b>
      <div class="votar">${Object.entries(v.opcoes).map(([k, n]) => `<button type="button" class="botao ${v.meu?.voto === k ? `escolhido ${k}` : 'claro'}" data-voto="${k}">${esc(n)}</button>`).join('')}</div></div>` : ''}
    ${v.situacao === 'encerrada' ? `<div class="aviso ${a.sim > a.nao ? 'ok' : 'atencao'}">${a.sim > a.nao ? 'A maioria aprova o pedido.' : a.nao > a.sim ? 'A maioria não aprova o pedido.' : 'Empate: a presidência decide no parecer.'}${a.efetivos < 3 ? ` Atenção: só ${plural(a.efetivos, 'membro efetivo votou', 'membros efetivos votaram')}.` : ''}</div>` : ''}
    ${v.pode.relatorio ? relatorioHtml(d) : ''}
    ${placar}
    ${v.votos.length ? `<ul class="lista-simples cartao">${v.votos.map((x) => `<li><span><b>${esc(x.nome)}</b><br><span class="pequeno suave">${esc(x.funcao_nome)} · ${fmtHora(x.votado_em)}${x.comentario ? ` · ${esc(x.comentario)}` : ''}</span></span>${selo([COR[x.voto], v.opcoes[x.voto]])}</li>`).join('')}</ul>` : ''}
    ${v.situacao === 'aberta' && v.faltam.length ? `<details class="cartao"><summary>Faltam votar: ${v.faltam.length}</summary><ul class="lista-simples">${v.faltam.map((x) => `<li><span>${esc(x.nome)} <span class="pequeno suave">${esc(x.funcao_nome)}</span></span>${x.acesso ? '' : '<span class="selo ouro">Sem acesso ao portal</span>'}</li>`).join('')}</ul></details>` : ''}
    ${v.pode.conduzir ? `<p class="linha">${v.situacao === 'aberta' ? '<button type="button" class="botao" data-votacao="encerrar">Encerrar votação</button>' : '<button type="button" class="botao claro mini" data-votacao="abrir">Reabrir votação</button>'}</p>` : ''}`;
}

// ---------- Agenda ----------
let mesNaTela = null;
let diaEscolhido = null;
let convitesGoogle = null; // se o envio automático está ligado e quem tem e-mail
export async function telaAgenda() {
  const d = await api('/api/comite/agenda');
  convitesGoogle = d.google;
  mesNaTela ||= hoje().slice(0, 7);
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Agenda</h1>${d.pode_criar ? '<button class="botao" id="convocar">Convocar reunião</button>' : ''}</div>
    <div class="cartao" id="calendario"></div>
    <div id="itens"></div>`;
  const doDia = (iso) => ({
    reunioes: d.reunioes.filter((r) => r.quando.slice(0, 10) === iso && r.situacao !== 'cancelada'),
    prazos: d.prazos.filter((p) => p.vence === iso),
  });
  const cartaoReuniao = (r) => `<a class="cartao reuniao" href="#/reuniao/${r.id}">${cartaoData(r.quando)}<span><b>Reunião ${tipoReuniao(r.tipo).toLowerCase()}</b> ${selo(SITUACAO_REUNIAO[r.situacao])}<br>
    <span class="pequeno suave">${quando(r.quando)} · ${esc(r.local)}${r.hibrida ? ' · Híbrida (Google Meet)' : ''}${r.ata ? ` · ${esc(r.ata.numero)}` : ''}</span></span></a>`;
  const listar = () => {
    if (diaEscolhido) {
      const x = doDia(diaEscolhido);
      $('#itens').innerHTML = `<div class="linha entre"><h2>${dia(diaEscolhido)}</h2><button type="button" class="botao claro mini" id="limpar">Ver tudo</button></div>
        ${x.reunioes.map(cartaoReuniao).join('')}${x.prazos.length ? `<ul class="lista-simples cartao">${x.prazos.map((p) => linhaPrazo(p, true)).join('')}</ul>` : ''}
        ${x.reunioes.length || x.prazos.length ? '' : vazio('Nada neste dia.')}`;
      $('#limpar').addEventListener('click', () => { diaEscolhido = null; desenhar(); listar(); });
      if (d.pode_criar && diaEscolhido >= hoje()) {
        $('#itens').insertAdjacentHTML('beforeend', '<p><button type="button" class="botao" id="neste-dia">Convocar reunião neste dia</button></p>');
        $('#neste-dia').addEventListener('click', () => formularioReuniao(null, null, `${diaEscolhido}T09:00`));
      }
      return;
    }
    const futuras = d.reunioes.filter((r) => r.situacao === 'convocada').reverse();
    const feitas = d.reunioes.filter((r) => r.situacao !== 'convocada');
    $('#itens').innerHTML = `
      <h2>Reuniões convocadas</h2>${futuras.map(cartaoReuniao).join('') || vazio('Nenhuma reunião convocada. A ordinária é mensal (art. 4º).')}
      <h2>Prazos</h2>${d.prazos.length ? `<ul class="lista-simples cartao">${d.prazos.map((p) => linhaPrazo(p, true)).join('')}</ul>` : vazio('Nenhum prazo em aberto.')}
      ${feitas.length ? `<h2>Anteriores</h2>${feitas.map(cartaoReuniao).join('')}` : ''}`;
  };
  const desenhar = () => {
    const [a, m] = mesNaTela.split('-').map(Number);
    const primeiro = new Date(Date.UTC(a, m - 1, 1)).getUTCDay();
    const total = new Date(Date.UTC(a, m, 0)).getUTCDate();
    const casas = Array.from({ length: primeiro }, () => '<span></span>');
    for (let n = 1; n <= total; n++) {
      const iso = `${mesNaTela}-${String(n).padStart(2, '0')}`;
      const x = doDia(iso);
      const rotulo = [x.reunioes.length && plural(x.reunioes.length, 'reunião', 'reuniões'), x.prazos.length && plural(x.prazos.length, 'prazo', 'prazos')].filter(Boolean).join(' e ');
      casas.push(`<button type="button" data-dia="${iso}" class="${iso === hoje() ? 'hoje' : ''} ${iso === diaEscolhido ? 'escolhido' : ''}" aria-label="${n}${rotulo ? `: ${rotulo}` : ''}">${n}
        <i>${x.reunioes.length ? '<em class="r"></em>' : ''}${x.prazos.length ? `<em class="${x.prazos.some((p) => p.situacao === 'vencido') ? 'v' : 'p'}"></em>` : ''}</i></button>`);
    }
    $('#calendario').innerHTML = `<div class="linha entre"><button type="button" class="botao claro mini" data-mes="-1" aria-label="Mês anterior">‹</button>
        <b>${MESES[m - 1][0].toUpperCase()}${MESES[m - 1].slice(1)} de ${a}</b><button type="button" class="botao claro mini" data-mes="1" aria-label="Próximo mês">›</button></div>
      <div class="calendario">${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((s) => `<small>${s}</small>`).join('')}${casas.join('')}</div>
      <div class="legenda-agenda pequeno suave"><span><em class="r"></em>Reunião</span><span><em class="p"></em>Prazo</span><span><em class="v"></em>Prazo vencido</span></div>`;
    $('#calendario').querySelectorAll('[data-mes]').forEach((b) => b.addEventListener('click', () => {
      mesNaTela = new Date(Date.UTC(a, m - 1 + Number(b.dataset.mes), 1)).toISOString().slice(0, 7);
      desenhar();
    }));
    $('#calendario').querySelectorAll('[data-dia]').forEach((b) => b.addEventListener('click', () => {
      diaEscolhido = diaEscolhido === b.dataset.dia ? null : b.dataset.dia;
      desenhar(); listar();
    }));
  };
  desenhar();
  listar();
  $('#convocar')?.addEventListener('click', () => formularioReuniao(null));
  atenderPedido('reuniao', '#convocar');
}

function formularioReuniao(r, depois, sugerido = '') {
  const form = formulario(r ? 'Alterar reunião' : 'Convocar reunião', `
    <div class="grade"><label>Tipo <select name="tipo">${opcoes([['ordinaria', 'Ordinária'], ['extraordinaria', 'Extraordinária']], r?.tipo)}</select></label>
      <label>Dia e hora <input type="datetime-local" name="quando" value="${esc(r?.quando || sugerido)}" required></label></div>
    <label>Local <input type="text" name="local" value="${esc(r?.local || 'Sede do SINCOR-GO')}" required maxlength="160"></label>
    ${r && r.pauta_texto === null ? '' : `<label>Pauta, um item por linha <textarea name="pauta" rows="5">${esc(r?.pauta_texto || '')}</textarea></label>
    <p class="pequeno suave">Cite o processo pelo número (PED-001/2026): quem não pode vê-lo lê "Assunto reservado".</p>`}
    <label>Convidados <span class="opcional">(opcional)</span><input type="text" name="convidados" value="${esc(r?.convidados || '')}" maxlength="300"></label>
    <label class="marcar"><input type="checkbox" name="hibrida" id="hibrida" ${r?.hibrida ? 'checked' : ''}> <span><b>Reunião híbrida</b>: presencial e pelo Google Meet</span></label>
    <div id="bloco-hibrida" hidden>${blocoHibrida(r)}</div>
    ${r ? '' : '<p class="pequeno"><b>A convocação vai para todos os membros</b>, efetivos e suplentes.</p>'}`,
  r ? 'Salvar' : 'Convocar todos', async (v) => {
    if (r) {
      await api(`/api/comite/reunioes/${r.id}`, { body: v });
      await depois();
    } else {
      const nova = await api('/api/comite/reunioes', { body: v });
      location.hash = `#/reuniao/${nova.id}`;
    }
  });
  form.closest('dialog').classList.add('larga');
  const caixa = $('#hibrida');
  const mostrar = () => {
    $('#bloco-hibrida').hidden = !caixa.checked;
    if (!r) form.querySelector('button[type=submit]').textContent = caixa.checked && convitesGoogle?.ligada ? 'Convocar e enviar convite' : 'Convocar todos';
  };
  caixa.addEventListener('change', mostrar);
  mostrar();
}
function blocoHibrida(r) {
  const g = convitesGoogle;
  if (!g?.ligada) {
    return `<label>Link da sala do Meet <span class="opcional">(se já tiver)</span><input type="url" name="meet_link" value="${esc(r?.meet_link || '')}" maxlength="120" placeholder="https://meet.google.com/…"></label>
      <p class="pequeno suave">O envio automático pelo Google ainda não está ligado. Depois de ${r ? 'salvar' : 'convocar'}, a tela da reunião leva ao convite no Google Agenda.</p>`;
  }
  return `<p class="pequeno">Ao ${r ? 'salvar' : 'convocar'}, o Google cria a sala do Meet e envia o convite para ${plural(g.com_email, 'membro com e-mail cadastrado', 'membros com e-mail cadastrado')}.</p>
    ${g.sem_email.length ? `<div class="aviso atencao pequeno">Não recebem, por falta de e-mail: ${esc(g.sem_email.join(', '))}. <a href="#/comite-membros">Cadastrar contatos</a></div>` : ''}`;
}

export async function telaReuniao(id) {
  const r = await api(`/api/comite/reunioes/${Number(id)}`);
  convitesGoogle = r.google;
  const recarregar = () => telaReuniao(id);
  ui.tela.innerHTML = `
    <p class="pequeno"><a href="#/agenda">← Agenda</a></p>
    <h1>Reunião ${tipoReuniao(r.tipo).toLowerCase()}</h1>
    <div class="linha" style="margin-bottom:10px">${selo(SITUACAO_REUNIAO[r.situacao])}${r.hibrida ? selo(['azul', 'Híbrida']) : ''}</div>
    <div class="cartao"><dl class="dados"><dt>Quando</dt><dd>${quando(r.quando)}</dd><dt>Local</dt><dd>${esc(r.local)}</dd>${r.hibrida ? `<dt>Google Meet</dt><dd>${r.meet_link && r.situacao !== 'cancelada' ? `<a class="botao mini" href="${esc(r.meet_link)}" target="_blank" rel="noopener noreferrer">Entrar na sala</a>` : r.situacao === 'convocada' ? 'Sala ainda não criada' : '—'}</dd>` : ''}${r.convidados ? `<dt>Convidados</dt><dd>${esc(r.convidados)}</dd>` : ''}</dl>
      <div class="linha" style="margin-top:12px"><a class="botao claro mini" href="/api/comite/reunioes/${r.id}/agenda.ics" download>Pôr na minha agenda</a>
        ${r.pode.editar ? '<button type="button" class="botao claro mini" id="alterar">Alterar</button><button type="button" class="botao perigo mini" id="cancelar-reuniao">Cancelar reunião</button>' : ''}
        ${r.ata ? `<a class="botao mini" href="#/ata/${r.ata.id}">Abrir ${esc(r.ata.numero)}</a>` : ''}
        ${!r.ata && r.situacao === 'realizada' && r.pode.secretaria ? '<button type="button" class="botao mini" id="abrir-ata">Lavrar a ata</button>' : ''}</div></div>
    ${r.chamar ? chamarHtml(r.chamar, r.hibrida) : ''}
    <h2>Pauta</h2>
    ${r.pauta === null ? vazio('A pauta é mostrada a quem foi convocado.') : r.pauta.length ? `<ol class="cartao pauta">${r.pauta.map((i) => `<li>${esc(i)}</li>`).join('')}</ol>` : vazio('Sem itens na pauta.')}
    <h2>${r.pode.chamada ? 'Chamada' : 'Convocados'}</h2>
    ${r.situacao === 'sem_quorum' ? `<div class="aviso atencao">Sem quórum: ${plural(r.efetivos, 'membro efetivo presente', 'membros efetivos presentes')}, e são necessários ${r.quorum} (art. 4º, § 2º). Convoque nova data.</div>` : ''}
    ${r.situacao === 'realizada' ? `<div class="aviso ok">Com quórum: ${r.efetivos} membros efetivos presentes.</div>` : ''}
    ${r.pode.chamada ? chamadaHtml(r) : `<ul class="lista-simples cartao">${r.presencas.map((c) => `<li><span><b>${esc(c.nome)}</b><br><span class="pequeno suave">${esc(c.funcao_nome)}${c.substituindo ? ' · em substituição' : ''}</span></span>
      ${selo({ presente: ['verde', 'Presente'], justificado: ['ouro', 'Justificou'], ausente: ['vermelho', 'Faltou'], convocado: ['', 'Convocado'] }[c.situacao])}</li>`).join('')}</ul>`}`;
  $('#alterar')?.addEventListener('click', () => formularioReuniao(r, recarregar));
  $('#copiar-convocacao')?.addEventListener('click', async (ev) => {
    try {
      await navigator.clipboard.writeText(r.chamar.mensagem);
      ev.target.textContent = 'Convocação copiada';
    } catch {
      $('#texto-convocacao').hidden = false;
    }
  });
  $('#enviar-convite')?.addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    ev.target.textContent = 'Enviando pelo Google…';
    try { await api(`/api/comite/reunioes/${r.id}/convite`, { body: {} }); await recarregar(); } catch (e) { erroNaTela(e); ev.target.disabled = false; ev.target.textContent = 'Tentar de novo'; }
  });
  $('#informar-sala')?.addEventListener('click', () => formulario('Sala do Google Meet', `<label>Link da sala <input type="url" name="meet_link" required maxlength="120" value="${esc(r.meet_link || '')}" placeholder="https://meet.google.com/…"></label>
    <p class="pequeno suave">O link aparece para os membros e entra na mensagem de convocação.</p>`, 'Guardar link', async (v) => { await api(`/api/comite/reunioes/${r.id}/sala`, { body: v }); await recarregar(); }));
  $('#cancelar-reuniao')?.addEventListener('click', () => formulario('Cancelar reunião', `<p>Os convocados que ativaram os avisos serão avisados.${r.chamar?.enviado_em ? ' O Google também avisa o cancelamento a quem recebeu o convite.' : ''}</p>`, 'Cancelar reunião', async () => {
    await api(`/api/comite/reunioes/${r.id}`, { body: { cancelar: true } });
    await recarregar();
  }, { perigo: true }));
  $('#abrir-ata')?.addEventListener('click', async () => {
    try { const a = await api('/api/comite/atas', { body: { reuniao_id: r.id } }); location.hash = `#/ata/${a.id}`; } catch (e) { erroNaTela(e); }
  });
  const form = $('#f-chamada');
  if (form) {
    ui.aoEnviar(form, async () => {
      const dados = new FormData(form);
      const ids = [...form.querySelectorAll('[data-membro]')].map((el) => el.dataset.membro);
      const presencas = ids.map((m) => ({ membro_id: Number(m), situacao: dados.get(`s-${m}`), substituindo: dados.get(`sub-${m}`) === 'on' })).filter((x) => x.situacao);
      if (!presencas.length) throw new Error('Marque a presença de cada convocado.');
      await api(`/api/comite/reunioes/${r.id}/chamada`, { body: { presencas } });
      await recarregar();
    });
  }
}

// Chamar os membros. Híbrida com a agenda ligada: o Google envia o convite com o Meet. Nos outros casos o
// convite abre no Google Agenda da própria pessoa, que salva e envia.
function chamarHtml(c, hibrida) {
  const falhou = c.erro ? `<div class="aviso erro">${esc(c.erro)}</div>` : '';
  const semEmail = c.sem_email.length ? `<p class="pequeno">Sem e-mail: ${esc(c.sem_email.join(', '))}. <a href="#/comite-membros">Cadastrar contatos</a></p>` : '';
  const copiar = '<button type="button" class="botao claro" id="copiar-convocacao">Copiar convocação</button>';
  const agenda = (rotulo) => `<a class="botao" href="${esc(c.google)}" target="_blank" rel="noopener noreferrer">${rotulo}</a>`;
  let convite;
  if (c.automatico) {
    convite = `${falhou}${c.enviado_em ? `<div class="aviso ok">Convite com Google Meet enviado em ${fmtHora(c.enviado_em)}. Cada um responde na própria agenda.</div>` : c.erro ? '' : '<div class="aviso atencao">O convite com o Meet ainda não foi enviado.</div>'}
      <div class="linha"><button type="button" class="botao ${c.enviado_em ? 'claro' : ''}" id="enviar-convite">${c.enviado_em ? 'Reenviar convite' : 'Enviar convite com Meet'}</button>${copiar}</div>
      <p class="pequeno suave">Vai dia, hora, local e a sala; a pauta fica no portal.</p>`;
  } else {
    convite = `${falhou}<div class="linha">${agenda('Convidar pelo Google Agenda')}${hibrida ? '<button type="button" class="botao claro" id="informar-sala">Informar link do Meet</button>' : ''}${copiar}</div>
      ${hibrida ? '<ol class="pequeno passos"><li>No Google Agenda, toque em <b>Adicionar videoconferência do Google Meet</b>.</li><li>Clique em <b>Salvar</b> e aceite <b>enviar</b> aos convidados.</li><li>Copie o link da sala e guarde aqui em <b>Informar link do Meet</b>.</li></ol>' : ''}
      <p class="pequeno suave">${c.com_email ? `O convite abre com ${plural(c.com_email, 'e-mail já preenchido', 'e-mails já preenchidos')}. Confira a conta antes de salvar.` : 'Ninguém tem e-mail cadastrado: o evento abre sem convidados.'} A pauta fica no portal.</p>`;
  }
  return `
  <h2>Chamar os membros</h2>
  <div class="cartao">
    ${convite}
    ${semEmail}
    <pre class="pre" id="texto-convocacao" hidden>${esc(c.mensagem)}</pre>
    <ul class="lista-simples">${c.pessoas.map((p) => `<li><span>${esc(p.nome)}</span>${p.whatsapp ? `<a class="botao claro mini" href="${esc(p.whatsapp)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : '<span class="pequeno suave">sem WhatsApp</span>'}</li>`).join('')}</ul>
  </div>`;
}

function chamadaHtml(r) {
  const linha = (c, convocado) => `<li data-membro="${c.membro_id ?? c.id}"><span><b>${esc(c.nome)}</b><br><span class="pequeno suave">${esc(c.funcao_nome ?? c.funcao)}${convocado ? '' : ' · não convocado'}</span></span>
    <span class="escolha-presenca" role="radiogroup" aria-label="Presença de ${esc(c.nome)}">${[['presente', 'Presente'], ['justificado', 'Justificou'], ['ausente', 'Faltou']].map(([v, n]) => `<label><input type="radio" name="s-${c.membro_id ?? c.id}" value="${v}" ${c.situacao === v ? 'checked' : ''}><span>${n}</span></label>`).join('')}</span>
    ${(c.funcao_nome ?? c.funcao) === 'Suplente' ? `<label class="marcar"><input type="checkbox" name="sub-${c.membro_id ?? c.id}" ${c.substituindo ? 'checked' : ''}> Substitui um efetivo</label>` : ''}</li>`;
  return `<form class="cartao" id="f-chamada"><ul class="lista-simples">${r.presencas.map((c) => linha(c, true)).join('')}${r.fora.map((m) => linha(m, false)).join('')}</ul>
    <div class="aviso erro aviso-form" hidden></div><button class="botao" type="submit">${r.situacao === 'convocada' ? 'Registrar presença' : 'Corrigir presença'}</button></form>`;
}

// ---------- Atas ----------
export async function telaAtas() {
  const d = await api('/api/comite/atas');
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Atas</h1>${d.pode_inserir ? '<button class="botao" id="inserir-ata">Inserir ata pronta</button>' : ''}</div>
    <p class="suave">Ata nova nasce de uma reunião da Agenda, depois da chamada. Ata que já existe em arquivo entra por "Inserir ata pronta".</p>
    ${d.sem_ata.map((r) => `<div class="cartao linha entre"><span>Reunião de ${quando(r.quando)} ainda sem ata</span><button type="button" class="botao mini" data-lavrar="${r.id}">Lavrar a ata</button></div>`).join('')}
    ${d.atas.length ? d.atas.map((a) => `<a class="cartao reuniao ${a.falta_eu ? 'minha-vez' : ''}" href="#/ata/${a.id}">${cartaoData(a.quando)}<span><b>${esc(a.numero)}</b> ${selo(SITUACAO_ATA[a.situacao])}${a.falta_eu ? ' <span class="selo vermelho">Falta a sua assinatura</span>' : ''}<br>
      <span class="pequeno suave">Reunião ${tipoReuniao(a.tipo).toLowerCase()} de ${dia(a.quando)}${a.situacao === 'rascunho' ? '' : ` · ${a.assinadas} de ${plural(a.total, 'assinatura', 'assinaturas')}`}</span></span></a>`).join('')
      : vazio('Nenhuma ata ainda.')}`;
  $('#inserir-ata')?.addEventListener('click', () => formulario('Inserir ata pronta', `
    <div class="grade"><label>Dia e hora da reunião <input type="datetime-local" name="quando" max="${hoje()}T23:59" required></label>
      <label>Tipo <select name="tipo"><option value="ordinaria">Ordinária</option><option value="extraordinaria">Extraordinária</option></select></label></div>
    <label>Local <input type="text" name="local" value="Sede do SINCOR-GO" maxlength="160"></label>
    <label>Arquivo da ata (PDF, imagem ou Word, até 20 MB) <input type="file" name="arquivo" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.odt,.p7s" required></label>`,
  'Inserir', async (v, brutos) => {
    const arquivo = brutos.get('arquivo');
    if (!arquivo?.size) throw new Error('Escolha o arquivo.');
    if (arquivo.size > 20 * 1024 * 1024) throw new Error('Arquivo acima de 20 MB.');
    const consulta = new URLSearchParams({ quando: v.quando, tipo: v.tipo, local: v.local, nome: arquivo.name });
    const nova = await api(`/api/comite/atas/pronta?${consulta}`, { raw: arquivo });
    location.hash = `#/ata/${nova.id}`;
  }));
  atenderPedido('ata', '#inserir-ata');
  ligar('[data-lavrar]', async (b) => {
    try { const a = await api('/api/comite/atas', { body: { reuniao_id: b.dataset.lavrar } }); location.hash = `#/ata/${a.id}`; } catch (e) { erroNaTela(e); }
  });
}

export async function telaAta(id) {
  const a = await api(`/api/comite/atas/${Number(id)}`);
  const recarregar = () => telaAta(id);
  const editando = a.situacao === 'rascunho' && a.pode.secretaria;
  const assinadas = a.signatarios.filter((s) => s.assinado_em).length;
  const arquivada = a.situacao === 'arquivada';
  ui.tela.innerHTML = `
    <p class="pequeno"><a href="#/atas">← Atas</a></p>
    <div class="linha entre"><h1>${esc(a.numero)}</h1>${arquivada ? '' : `<button type="button" class="botao claro" data-abrir="/api/comite/atas/${a.id}/pdf" data-baixar="/api/comite/atas/${a.id}/pdf" data-nome="${esc(a.numero.replace('/', '-'))}.pdf">Ver PDF</button>`}</div>
    <div class="linha" style="margin-bottom:10px">${selo(SITUACAO_ATA[a.situacao])}<a class="pequeno" href="#/reuniao/${a.reuniao.id}">Reunião de ${quando(a.reuniao.quando)}</a>
      ${a.integra === true ? '<span class="selo verde">Conteúdo íntegro</span>' : ''}</div>
    ${a.integra === false ? '<div class="aviso erro">O texto guardado não confere com o que foi assinado. Não use esta ata e avise quem cuida do portal.</div>' : ''}
    ${a.pode.assinar ? '<div class="destaque"><span class="pequeno">Aguardando você</span><div class="linha entre"><h2>Leia a ata e assine</h2><button type="button" class="botao claro" id="assinar">Assinar</button></div></div>' : ''}
    ${editando ? `<form id="f-ata" class="cartao">
        <label>Texto da ata <textarea name="texto" id="texto-ata" rows="22" required>${esc(a.texto)}</textarea></label>
        <fieldset class="bloco"><legend>Quem assina</legend>${a.candidatos.map((c) => `<label class="marcar"><input type="checkbox" name="signatarios" value="${c.membro_id}" ${c.assina ? 'checked' : ''}> ${esc(c.nome)} (${esc(c.funcao_nome)})${c.acesso ? '' : ' · sem acesso para assinar'}</label>`).join('')}</fieldset>
        ${a.modos ? `<fieldset class="bloco"><legend>Assinatura</legend>
          <label class="marcar"><input type="radio" name="via" value="portal" checked> Pelo portal, com a senha de cada um</label>
          <label class="marcar"><input type="radio" name="via" value="autentique" ${a.modos.autentique ? '' : 'disabled'}> Pelo Autentique, por e-mail${a.modos.autentique ? (a.modos.teste ? ' · modo teste' : '') : ' · ainda não ligado'}</label></fieldset>` : ''}
        <div class="aviso erro aviso-form" hidden></div>
        <div class="linha"><button class="botao claro" type="submit">Salvar rascunho</button><button class="botao" type="button" id="enviar-ata">Salvar e enviar para assinatura</button><span class="pequeno" id="salvo"></span></div></form>`
      : arquivada ? '' : `<article class="papel-ata">${esc(a.texto)}</article>`}
    ${a.autentique && a.situacao === 'assinatura' ? `<div class="destaque"><span class="pequeno">Assinatura pelo Autentique${a.autentique.teste ? ' · MODO TESTE' : ''}</span>
      <div class="linha entre"><h2>${a.autentique.teste_concluido ? 'Teste concluído: estas assinaturas não valem' : 'Cada um assina pelo e-mail que recebeu'}</h2>
      ${a.pode.secretaria ? '<span class="linha"><button type="button" class="botao claro mini" id="autentique-atualizar">Atualizar</button><button type="button" class="botao claro mini" id="autentique-reenviar">Reenviar pedido</button></span>' : ''}</div>
      ${a.autentique.erro ? `<div class="aviso erro">${esc(a.autentique.erro)}</div>` : ''}
      ${a.autentique.teste_concluido ? '<p class="pequeno suave">Reabra a ata e envie de novo, sem o modo teste, para valer.</p>' : ''}</div>` : ''}
    ${a.autentique && a.situacao === 'assinada' && a.autentique.arquivo_id ? `<div class="destaque"><span class="pequeno">Assinada pelo Autentique</span><div class="linha entre"><h2>Arquivo assinado guardado</h2><button type="button" class="botao claro" data-abrir="/api/comite/atas/${a.id}/pdf" data-baixar="/api/comite/atas/${a.id}/pdf" data-nome="${esc(a.numero.replace('/', '-'))}-assinada.pdf">Abrir PDF assinado</button></div></div>` : ''}
    ${arquivada ? `<h2>Arquivo da ata</h2>${blocoDocumentos(a.documentos, a.pode.secretaria, 'Anexar outro arquivo')}` : `<h2>Assinaturas${a.situacao === 'rascunho' ? '' : ` (${assinadas} de ${a.signatarios.length})`}</h2>
    ${a.signatarios.length ? `<ul class="lista-simples cartao">${a.signatarios.map((s) => `<li><span><b>${esc(s.nome)}</b><br><span class="pequeno suave">${esc(s.funcao_nome)}</span></span>
      ${s.assinado_em ? `<span class="selo verde">Assinou ${fmtHora(s.assinado_em)}</span>`
        : s.recusou_em ? `<span class="selo vermelho">Recusou${s.recusa_motivo ? `: ${esc(s.recusa_motivo)}` : ''}</span>`
        : `<span class="selo ${a.situacao === 'assinatura' ? 'ouro' : ''}">${a.situacao === 'assinatura' ? (s.visto_em ? 'Viu, falta assinar' : 'Pendente') : 'A assinar'}</span>`}</li>`).join('')}</ul>` : vazio('Marque quem assina.')}
    ${a.hash ? `<p class="pequeno suave">Código de conferência: <span class="codigo">${esc(a.hash)}</span></p>` : ''}
    ${a.situacao === 'assinatura' && a.pode.secretaria ? '<p><button type="button" class="botao claro mini" id="reabrir">Reabrir para corrigir</button></p>' : ''}
    ${a.situacao !== 'rascunho' && (a.documentos.length || a.pode.secretaria) ? `<h2>Versão assinada por fora</h2><p class="pequeno suave">Se a ata também for assinada no gov.br ou com certificado digital, guarde o arquivo aqui.</p>${blocoDocumentos(a.documentos, a.pode.secretaria, 'Anexar arquivo assinado')}` : ''}`}`;
  ligarEnvio(`ata=${a.id}`, recarregar);
  const form = $('#f-ata');
  if (form) {
    const salvar = () => api(`/api/comite/atas/${a.id}`, { body: { texto: form.texto.value, signatarios: new FormData(form).getAll('signatarios') } });
    ui.aoEnviar(form, async () => { await salvar(); $('#salvo').textContent = 'Salvo.'; });
    form.addEventListener('input', () => { $('#salvo').textContent = ''; });
    $('#enviar-ata').addEventListener('click', async (ev) => {
      const aviso = form.querySelector('.aviso-form');
      aviso.hidden = true;
      ev.target.disabled = true;
      try {
        await salvar();
        await api(`/api/comite/atas/${a.id}/enviar`, { body: { via: new FormData(form).get('via') || 'portal' } });
        await recarregar();
      } catch (e) {
        aviso.textContent = e.message;
        aviso.hidden = false;
        ev.target.disabled = false;
      }
    });
  }
  $('#assinar')?.addEventListener('click', () => formulario(`Assinar ${a.numero}`, `
    <label class="marcar"><input type="checkbox" name="li" required> Li a ata por inteiro e concordo em assiná-la</label>
    <label>Sua senha do portal <input type="password" name="senha" autocomplete="current-password" required></label>
    <p class="pequeno suave">Ficam registrados seu nome, data, hora e o código do texto. É assinatura eletrônica do portal, sem certificado ICP-Brasil.</p>`,
  'Assinar', async (v) => {
    await api(`/api/comite/atas/${a.id}/assinar`, { body: { senha: v.senha, li: v.li === 'on' } });
    await recarregar();
  }));
  $('#autentique-atualizar')?.addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    try { await api(`/api/comite/atas/${a.id}/autentique/atualizar`, { method: 'POST' }); await recarregar(); } catch (e) { erroNaTela(e); ev.target.disabled = false; }
  });
  $('#autentique-reenviar')?.addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    try { await api(`/api/comite/atas/${a.id}/autentique/reenviar`, { method: 'POST' }); ev.target.textContent = 'Reenviado'; } catch (e) { erroNaTela(e); ev.target.disabled = false; }
  });
  $('#reabrir')?.addEventListener('click', () => formulario('Reabrir a ata', `
    <p>As assinaturas já colhidas são anuladas e o motivo fica registrado.</p>
    <label>Motivo <input type="text" name="motivo" required minlength="5" maxlength="300"></label>`,
  'Reabrir', async (v) => { await api(`/api/comite/atas/${a.id}/reabrir`, { body: v }); await recarregar(); }, { perigo: true }));
}

// ---------- Membros ----------
// No Comitê a composição é só para consulta; quem cuida dela faz isso em Membros e acessos (gestao).
export async function telaMembros(aoMudar, { gestao = false } = {}) {
  const d = await api('/api/comite/membros');
  const gerir = gestao && d.pode_gerir;
  const ativos = d.membros.filter((m) => m.ativo);
  const inativos = d.membros.filter((m) => !m.ativo);
  const semAcesso = ativos.filter((m) => !m.acesso).length;
  const dirigenteSemAcesso = ativos.some((m) => ['presidente', 'secretario'].includes(m.funcao) && !m.acesso);
  const linha = (m) => `<li><span><b>${esc(m.nome)}</b>${m.eu ? ' <span class="selo">você</span>' : ''}${m.apoio ? ' <span class="selo azul">Apoio</span>' : ''}${gerir && m.ativo && !m.acesso ? ' <span class="selo ouro">Sem acesso</span>' : ''}<br>
    <span class="pequeno suave">${esc([m.funcao_nome, m.email || m.contato_email, m.telefone && fmtTel(m.telefone)].filter(Boolean).join(' · '))}</span></span>
    ${gerir ? `<span class="linha">${m.ativo && !m.acesso ? `<button type="button" class="botao mini" data-acesso="${m.id}">Liberar acesso</button>` : ''}
      <button type="button" class="botao claro mini" data-contato="${m.id}">Contato</button>
      ${d.pode_apoio && m.ativo ? `<button type="button" class="botao claro mini" data-apoio="${m.id}" data-tem="${m.apoio}">${m.apoio ? 'Retirar apoio' : 'Dar apoio'}</button>` : ''}
      ${m.eu ? '' : `<button type="button" class="botao claro mini" data-editar="${m.id}">Mudar função</button>
      <button type="button" class="botao claro mini" data-ligar="${m.id}" data-ativo="${m.ativo}">${m.ativo ? 'Desligar' : 'Reativar'}</button>`}</span>` : ''}</li>`;
  const campoPleno = '<label class="marcar" id="campo-pleno" hidden><input type="checkbox" name="pleno"> É corretor habilitado em todos os ramos (art. 8º, parágrafo único)</label>';
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>${gestao ? 'Comitê de Ética' : 'Membros do Comitê'}</h1>${!gestao && d.pode_gerir ? '<a class="botao claro" href="#/membros-comite">Gerir em Membros e acessos</a>' : ''}</div>
    <p class="suave">Seis efetivos e seis suplentes.${gerir && semAcesso ? ` ${plural(semAcesso, 'membro ainda não entra', 'membros ainda não entram')} no portal.` : ''}</p>
    ${gerir && d.montando && dirigenteSemAcesso ? '<div class="aviso atencao">Libere o Presidente e o Secretário por último: depois que um deles tiver acesso, só o Comitê cuida dos membros.</div>' : ''}
    ${ativos.length ? `<ul class="lista-simples cartao">${ativos.map(linha).join('')}</ul>` : vazio('Nenhum membro ativo.')}
    ${inativos.length ? `<h2>Desligados</h2><ul class="lista-simples cartao">${inativos.map(linha).join('')}</ul>` : ''}
    ${gerir ? `<details class="cartao" id="outro-membro"><summary><b>Incluir outra pessoa</b></summary><form id="f-membro" style="margin-top:12px">
      <div class="grade">
        <label>Nome <input type="text" name="nome" required maxlength="120"></label>
        <label>Função <select name="funcao" required><option value="">Escolha</option>${opcoes(Object.entries(d.funcoes))}</select></label>
        <label>E-mail <span class="opcional">(libera o acesso)</span><input type="email" name="email" maxlength="160"></label>
      </div>${campoPleno}
      <div class="aviso erro aviso-form" hidden></div><button class="botao" type="submit">Incluir</button></form></details>` : ''}`;
  if (!gerir) return;
  const depois = async () => { await aoMudar(); };
  const form = $('#f-membro');
  if (form) {
    form.funcao.addEventListener('change', () => { $('#campo-pleno').hidden = form.funcao.value !== 'presidente'; });
    ui.aoEnviar(form, async (v) => {
      const r = await api('/api/comite/membros', { body: v });
      await depois();
      if (r.link) janelaLink(ui, r.link, v.nome);
    });
  }
  const doBotao = (b, chave) => d.membros.find((x) => String(x.id) === b.dataset[chave]);
  ligar('[data-acesso]', (b) => {
    const m = doBotao(b, 'acesso');
    formulario(`Liberar acesso de ${m.nome}`, `
      <label>E-mail <input type="email" name="email" required maxlength="160" autocomplete="off"></label>
      <p class="pequeno suave">Sai um link para a pessoa criar a própria senha. Se o e-mail já tem usuário no portal, o Comitê entra no acesso que ela já tem.</p>`,
    'Liberar acesso', async (v) => {
      const r = await api(`/api/comite/membros/${m.id}/acesso`, { body: v });
      await depois();
      if (r.link) janelaLink(ui, r.link, m.nome);
    });
  });
  ligar('[data-contato]', (b) => {
    const m = doBotao(b, 'contato');
    formulario(`Contato de ${m.nome}`, `
      <label>E-mail para convocação <span class="opcional">(se for diferente do de acesso)</span><input type="email" name="email" maxlength="160" value="${esc(m.contato_email || '')}"></label>
      <label>WhatsApp com DDD <input type="tel" name="telefone" inputmode="numeric" data-mascara="tel" maxlength="19" value="${esc(m.telefone ? fmtTel(m.telefone) : '')}"></label>`,
    'Salvar', async (v) => { await api(`/api/comite/membros/${m.id}/contato`, { body: v }); await depois(); });
  });
  ligar('[data-apoio]', (b) => {
    const m = doBotao(b, 'apoio');
    const tem = b.dataset.tem === 'true';
    formulario(tem ? 'Retirar apoio' : 'Dar apoio à secretaria', `<p>${tem ? `${esc(m.nome)} volta a ver e fazer só o que a função dá.` : `${esc(m.nome)} passa a ver todos os processos (menos onde estiver impedido) e a lançar tudo do Comitê. Não vota nem conta no quórum por causa disso.`}</p>`,
      'Confirmar', async () => { await api(`/api/comite/membros/${m.id}/apoio`, { body: { apoio: !tem } }); await depois(); }, { perigo: tem });
  });
  ligar('[data-ligar]', (b) => {
    const ativo = b.dataset.ativo === 'true';
    formulario(ativo ? 'Desligar do Comitê' : 'Reativar no Comitê', `<p>${ativo ? 'A pessoa perde o acesso ao Comitê. O que ela registrou e assinou continua.' : 'A pessoa volta à função que tinha.'}</p>`,
      'Confirmar', async () => { await api(`/api/comite/membros/${b.dataset.ligar}`, { body: { ativo: !ativo } }); await depois(); }, { perigo: ativo });
  });
  ligar('[data-editar]', (b) => {
    const m = doBotao(b, 'editar');
    formulario(`Função de ${m.nome}`, `<label>Função <select name="funcao">${opcoes(Object.entries(d.funcoes), m.funcao)}</select></label>
      <label class="marcar"><input type="checkbox" name="pleno"> Para Presidente: é corretor habilitado em todos os ramos</label>`,
    'Salvar', async (v) => { await api(`/api/comite/membros/${m.id}`, { body: { funcao: v.funcao, pleno: v.pleno === 'on' } }); await depois(); });
  });
}

function cartaoSede(s) {
  const linha = (x) => `<li><span><b>${esc(x.nome)}</b>${s.este?.id === x.id ? ' <span class="selo verde">este</span>' : ''}<br>
    <span class="pequeno suave">${esc(x.autorizado_por)} · ${fmtHora(x.criado_em)}${x.ultimo_uso ? ` · último uso ${fmtHora(x.ultimo_uso)}` : ''}</span></span>
    <button type="button" class="botao perigo mini" data-sede-revogar="${x.id}" data-nome="${esc(x.nome)}">Retirar</button></li>`;
  return `<div class="cartao" id="cartao-sede">
    <div class="linha entre"><h2>Documentos só na sede</h2><span class="selo ${s.ativo ? 'verde' : ''}">${s.ativo ? 'Ligado' : 'Desligado'}</span></div>
    ${s.aparelhos.length ? `<ul class="lista-simples">${s.aparelhos.map(linha).join('')}</ul>` : '<p class="pequeno suave">Nenhum computador autorizado.</p>'}
    <div class="linha">
      ${s.este ? '' : '<button type="button" class="botao claro" data-sede-autorizar>Autorizar este computador</button>'}
      <button type="button" class="botao ${s.ativo ? 'claro' : ''}" data-sede-ligar="${s.ativo ? '0' : '1'}">${s.ativo ? 'Desligar' : 'Ligar'}</button>
    </div></div>`;
}

// ---------- Arquivo geral ----------
export async function telaDocumentos() {
  const [d, s] = await Promise.all([api('/api/comite/arquivo'), estadoSede(true)]);
  ui.tela.innerHTML = `
    <h1>Documentos</h1>
    <p class="suave">Regimento, ofícios, modelos e o que for do Comitê. <b>Todos os membros veem.</b> Peça de um caso vai dentro do processo, da demanda ou da ata.</p>
    ${blocoDocumentos(d.documentos, d.pode_anexar, 'Enviar documento', { geral: true })}
    ${s.pode_gerir ? cartaoSede(s) : ''}`;
  ligarEnvio('geral=1', telaDocumentos);
  const depois = telaDocumentos;
  ligar('[data-sede-ligar]', (b) => {
    const ativo = b.dataset.sedeLigar === '1';
    formulario(ativo ? 'Documentos só na sede' : 'Liberar os documentos fora da sede', ativo
      ? '<p>Peças, atas, notificações e documentos de filiação passam a abrir só nos computadores autorizados, no leitor do portal, com marca d\'água e sem baixar nem imprimir.</p>'
      : '<p>Os documentos voltam a abrir em qualquer aparelho dos membros e podem ser baixados. Fica registrado.</p>',
    'Confirmar', async () => { await api('/api/comite/sede', { body: { ativo } }); await depois(); }, { perigo: !ativo });
  });
  ligar('[data-sede-autorizar]', () => {
    formulario('Autorizar este computador', `<label>Nome do computador <input type="text" name="nome" required minlength="3" maxlength="60" placeholder="Ex.: Sala do Comitê"></label>
      <p class="pequeno suave">Vale para este navegador, neste computador. Faça isso na sede.</p>`,
    'Autorizar', async (v) => { await api('/api/comite/sede/autorizar', { body: v }); await depois(); });
  });
  ligar('[data-sede-revogar]', (b) => {
    formulario('Retirar a autorização', `<p>${esc(b.dataset.nome)} deixa de abrir os documentos do Comitê.</p>`,
      'Retirar', async () => { await api(`/api/comite/sede/aparelhos/${b.dataset.sedeRevogar}/revogar`, { method: 'POST' }); await depois(); }, { perigo: true });
  });
  ligar('[data-retirar-doc]', (b) => formulario('Retirar do arquivo', '<p>O documento sai do arquivo geral. A retirada fica registrada.</p>', 'Retirar', async () => {
    await api(`/api/comite/arquivo/${b.dataset.retirarDoc}`, { method: 'DELETE' });
    await telaDocumentos();
  }, { perigo: true }));
}

// ---------- Admissões: cadastros de corretor feitos pelo site ----------
const EMAIL_SITUACAO = { enviado: ['verde', 'Enviado'], pendente: ['ouro', 'Na fila'], erro: ['vermelho', 'Com erro'], descartado: ['', 'Não enviado'] };
const SITUACAO_CADASTRO = { rascunho: ['', 'Preenchendo'], enviado: ['ouro', 'Recebido'], assinatura: ['ouro', 'Aguardando assinatura'], no_comite: ['verde', 'No Comitê'] };
const tamanhoArq = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export async function telaCadastros() {
  const d = await api('/api/comite/cadastros');
  const link = `${location.origin}/cadastro`;
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Admissões</h1><button type="button" class="botao claro" id="copiar-link">Copiar link do cadastro</button></div>
    ${d.autentique.ligado ? '' : '<div class="aviso">Autentique desligado: a assinatura dos formulários é feita à mão.</div>'}
    ${d.cadastros.length ? d.cadastros.map((c) => `<a class="cartao processo" href="#/cadastro/${c.id}">
      <div class="linha entre"><b class="numero-processo">${esc(c.numero)}</b><span class="linha">${c.recusou ? '<span class="selo vermelho">Recusou assinar</span>' : ''}${c.assinou ? `<span class="selo ${c.teste ? '' : 'verde'}">${c.teste ? 'Assinou (teste)' : 'Assinou'}</span>` : ''}${selo(SITUACAO_CADASTRO[c.situacao])}</span></div>
      <div class="assunto">${esc(c.nome)}</div>
      <div class="pequeno suave">${esc([c.tipo_nome, fmtDoc(c.documento), c.email, c.demanda_numero && `Demanda ${c.demanda_numero}`].filter(Boolean).join(' · '))}</div></a>`).join('') : vazio('Nenhum cadastro ainda.')}`;
  $('#copiar-link').addEventListener('click', async (ev) => {
    try { await navigator.clipboard.writeText(link); ev.target.textContent = 'Link copiado'; } catch { ev.target.textContent = link; }
  });
}

export async function telaCadastro(id) {
  const c = await api(`/api/comite/cadastros/${Number(id)}`);
  const recarregar = () => telaCadastro(id);
  const a = c.autentique;
  const d = c.dados;
  const pj = c.tipo === 'pj';
  const linhaDado = (rotulo, valor) => (valor ? `<dt class="pequeno suave">${esc(rotulo)}</dt><dd style="margin:0;overflow-wrap:anywhere">${esc(valor)}</dd>` : '');
  ui.tela.innerHTML = `
    <p class="pequeno"><a href="#/cadastros">← Admissões</a></p>
    <div class="linha entre"><h1>${esc(c.numero)}</h1>${c.pacote ? `<button type="button" class="botao claro" data-abrir="/api/comite/cadastros/${c.id}/pacote.pdf" data-baixar="/api/comite/cadastros/${c.id}/pacote.pdf" data-nome="${esc(c.numero.replace('/', '-'))}.pdf">Ver formulários</button>` : ''}</div>
    <div class="linha" style="margin-bottom:10px">${selo(SITUACAO_CADASTRO[c.situacao])}<span class="pequeno suave">${esc(c.tipo_nome)}</span></div>
    ${c.demanda ? `<div class="destaque"><span class="pequeno">Esteira do Comitê</span><div class="linha entre"><h2>Pedido em análise</h2><a class="botao claro" href="#/demanda/${c.demanda.id}">${esc(c.demanda.numero)}</a></div>
      <p class="pequeno suave">${c.levado_por === 'Autentique' ? 'Chegou assinado pelo Autentique.' : `Levado pela secretaria (${esc(c.levado_por)}), sem assinatura eletrônica.`}</p></div>` : ''}
    ${c.situacao === 'assinatura' || (a.enviado && !c.demanda) ? `<div class="destaque"><span class="pequeno">Assinatura pelo Autentique${a.teste ? ' · MODO TESTE' : ''}</span>
      <div class="linha entre"><h2>${a.teste_concluido ? 'Teste concluído: a assinatura não vale' : a.recusou_em ? 'Recusou assinar' : a.assinado_em ? 'Assinou' : a.visto_em ? 'Viu, falta assinar' : 'Pedido enviado por e-mail'}</h2>
      <span class="linha">${c.pode.atualizar ? '<button type="button" class="botao claro mini" id="atualizar">Atualizar</button>' : ''}${c.pode.atualizar && !a.assinado_em && !a.recusou_em ? '<button type="button" class="botao claro mini" id="reenviar">Reenviar pedido</button>' : ''}</span></div>
      ${a.recusa_motivo ? `<p class="pequeno">Motivo: ${esc(a.recusa_motivo)}</p>` : ''}
      ${a.erro ? `<div class="aviso erro">${esc(a.erro)}</div>` : ''}</div>` : ''}
    ${!c.demanda && c.situacao === 'enviado' && !a.enviado ? `<div class="destaque"><span class="pequeno">Assinatura</span><div class="linha entre"><h2>${a.ligado ? 'Pronto para enviar ao corretor' : 'Autentique desligado'}</h2>
      ${c.pode.enviar_assinatura ? `<button type="button" class="botao" id="enviar-assinatura">Enviar para assinar${a.teste_agora ? ' (teste)' : ''}</button>` : ''}</div>
      ${a.erro ? `<div class="aviso erro">${esc(a.erro)}</div>` : ''}</div>` : ''}
    ${c.modelos_provisorios.proposta || c.modelos_provisorios.vida ? `<div class="aviso">O pacote leva texto provisório ${[c.modelos_provisorios.proposta && 'na proposta de admissão', c.modelos_provisorios.vida && 'no termo do seguro de vida'].filter(Boolean).join(' e ')}, até chegarem os modelos oficiais.</div>` : ''}
    <section class="cartao"><h2>Dados</h2><dl style="display:grid;grid-template-columns:minmax(96px,30%) minmax(0,1fr);gap:8px 12px;margin:0">
      ${linhaDado(pj ? 'Razão social' : 'Nome', c.nome)}${linhaDado(pj ? 'Nome fantasia' : '', d.nome_fantasia)}${linhaDado(pj ? 'CNPJ' : 'CPF', fmtDoc(c.documento))}
      ${linhaDado('Registro na SUSEP', d.susep)}${linhaDado('RG', d.rg)}${linhaDado('Nascimento', d.nascimento && dia(d.nascimento))}
      ${linhaDado('E-mail', c.email)}${linhaDado('Celular', fmtTel(c.telefone))}${linhaDado('Endereço', `${d.endereco}, ${d.cidade}/${d.uf}`)}
      ${linhaDado('Sócio titular', pj && `${d.titular_nome} · CPF ${fmtDoc(d.titular_cpf)}`)}${linhaDado('Responsável técnico', pj && `${d.rt_nome} · CPF ${fmtDoc(d.rt_cpf)}${d.rt_susep ? ` · SUSEP ${d.rt_susep}` : ''}`)}${linhaDado('Demais sócios', pj && (d.socios || []).map((x) => `${x.nome} · CPF ${fmtDoc(x.cpf)}`).join('; '))}
      ${linhaDado('Cônjuge', d.tem_conjuge ? d.conjuge_nome : 'não inclui')}${linhaDado('Filhos', d.tem_filhos ? d.filhos_nomes : 'não inclui')}
      ${linhaDado('Pedido criado', fmtHora(c.criado_em))}</dl></section>
    ${c.pendencia ? `<div class="destaque"><span class="pequeno">Pendência de documentos</span>
      <div class="linha entre"><h2>${c.pendencia.aberta ? 'Aguardando o corretor' : 'Respondida'}</h2>${c.pendencia.aberta ? '<button type="button" class="botao claro mini" id="cancelar-pendencia">Cancelar pendência</button>' : ''}</div>
      <p class="pequeno" style="white-space:pre-line">${esc(c.pendencia.texto)}</p>
      <p class="pequeno suave">Pedida em ${esc(fmtHora(c.pendencia.em))}${c.pendencia.resolvida_em ? ` · ${c.pendencia.aberta ? 'cancelada' : 'respondida'} em ${esc(fmtHora(c.pendencia.resolvida_em))}` : ''}</p></div>` : ''}
    <section class="cartao"><h2>Documentos anexados</h2>
      ${c.documentos.map((s) => `<div style="margin:8px 0"><b>${esc(s.grupo)} · ${esc(s.nome)}</b>
        ${s.enviados.length ? `<ul class="documentos">${s.enviados.map((f) => `<li><span>${esc(f.nome)} <span class="pequeno suave">${tamanhoArq(f.tamanho)}</span></span><a class="botao claro mini" target="_blank" rel="noopener" href="/api/comite/cadastros/${c.id}/arquivos/${f.id}">Abrir</a></li>`).join('')}</ul>` : '<div class="pequeno" style="color:#a3231b">Não enviado</div>'}</div>`).join('')}</section>
    <div class="linha" style="margin-top:14px;flex-wrap:wrap">
      ${c.pode.lembrar ? '<button type="button" class="botao" id="lembrar">Enviar lembrete por e-mail</button>' : ''}
      ${c.pode.pedir_documentos ? '<button type="button" class="botao claro" id="pedir-documentos">Pedir documentos</button>' : ''}
      ${c.aprovacao.favoravel && !c.aprovacao.avisada_em ? '<button type="button" class="botao" id="avisar-aprovacao">Avisar a aprovação ao corretor</button>' : ''}
      ${c.pode.levar ? '<button type="button" class="botao claro" id="levar">Levar ao Comitê sem assinatura eletrônica</button>' : ''}
      ${c.pode.refazer_envio ? '<button type="button" class="botao claro" id="refazer">Cancelar o envio e enviar de novo</button>' : ''}
      ${c.pode.excluir ? '<button type="button" class="botao perigo" id="excluir">Excluir o cadastro</button>' : ''}</div>
    ${c.aprovacao.avisada_em ? `<p class="pequeno suave">Aprovação avisada ao corretor em ${esc(fmtHora(c.aprovacao.avisada_em))}.</p>` : ''}
    ${!c.emails.ligado ? '<div class="aviso">O envio de e-mails não está ligado neste portal: o corretor não recebe protocolo nem avisos.</div>' : ''}
    <section class="cartao"><div class="linha entre"><h2>E-mails ao corretor</h2>${c.emails.editar ? '<a class="botao claro mini" href="#/comunicacao/filiacao">Ligar, desligar e editar</a>' : ''}</div>
      ${c.emails.enviados.length ? `<ul class="documentos">${c.emails.enviados.map((m) => `<li><span>${esc(m.assunto || m.tipo)} <span class="pequeno suave">${esc(fmtHora(m.enviado_em || m.criado_em))}</span>${m.erro ? `<br><span class="pequeno">${esc(m.erro)}</span>` : ''}</span>${selo(EMAIL_SITUACAO[m.status] || ['', m.status])}</li>`).join('')}</ul>` : '<p class="pequeno suave" style="margin:6px 0 0">Nenhum e-mail enviado ainda.</p>'}</section>`;
  const chamar = (rota, botao, depois = recarregar) => async (ev) => {
    ev.target.disabled = true;
    try { await api(`/api/comite/cadastros/${c.id}/${rota}`, { method: 'POST', body: botao?.() ?? {} }); await depois(); } catch (e) { erroNaTela(e); ev.target.disabled = false; }
  };
  $('#atualizar')?.addEventListener('click', chamar('autentique/atualizar'));
  $('#reenviar')?.addEventListener('click', async (ev) => { await chamar('autentique/reenviar', null, async () => { ev.target.textContent = 'Reenviado'; })(ev); });
  $('#enviar-assinatura')?.addEventListener('click', chamar('autentique/enviar'));
  $('#refazer')?.addEventListener('click', () => formulario('Enviar de novo', '<p>O pedido atual é apagado no Autentique e um novo chega ao e-mail do corretor.</p>', 'Enviar de novo', async () => {
    await api(`/api/comite/cadastros/${c.id}/autentique/enviar`, { body: { refazer: true } });
    await recarregar();
  }));
  $('#levar')?.addEventListener('click', () => formulario('Levar ao Comitê', `
    <p>O pedido vira uma demanda de filiação, com o pacote <b>sem assinatura eletrônica</b>. Use quando o corretor assinou em papel ou a assinatura foi conferida de outro jeito.</p>
    <label>Como a assinatura foi conferida <input type="text" name="motivo" required minlength="10" maxlength="300" placeholder="Ex.: assinado em papel, conferido pela secretaria"></label>`,
  'Levar ao Comitê', async (v) => {
    const r = await api(`/api/comite/cadastros/${c.id}/enviar-ao-comite`, { body: v });
    location.hash = `#/demanda/${r.demanda_id}`;
  }));
  $('#lembrar')?.addEventListener('click', () => {
    if (!c.emails.ligado) { erroNaTela(new Error('O envio de e-mails não está ligado neste portal.')); return; }
    if (!c.emails.lembrete_ativo) { erroNaTela(new Error('O e-mail de cadastro incompleto está desativado em Comunicação › Filiação.')); return; }
    formulario('Enviar lembrete', `<p>O corretor recebe um e-mail avisando que o pedido ${esc(c.numero)} ainda não foi enviado, com o link para continuar de onde parou.</p>`, 'Enviar e-mail', async () => {
      await api(`/api/comite/cadastros/${c.id}/lembrete`, { method: 'POST', body: {} });
      await recarregar();
    });
  });
  $('#pedir-documentos')?.addEventListener('click', () => {
    if (!c.emails.ligado) { erroNaTela(new Error('O envio de e-mails não está ligado neste portal.')); return; }
    if (!c.emails.pendencia_ativo) { erroNaTela(new Error('O e-mail de pendência está desativado em Comunicação › Filiação.')); return; }
    formulario('Pedir documentos', `
      <p>O corretor recebe um e-mail com o que você escrever e um link para anexar só o que foi pedido. Marque os documentos:</p>
      <div style="display:grid;gap:6px;margin:8px 0">${c.documentos.map((s) => `<label class="linha" style="gap:8px;font-weight:500"><input type="checkbox" name="slot" value="${esc(s.chave)}" style="width:auto"> ${esc(s.grupo)} · ${esc(s.nome)}</label>`).join('')}</div>
      <label>O que precisa ser enviado ou corrigido <textarea name="texto" required minlength="10" maxlength="1000" rows="4" placeholder="Ex.: o RG está cortado; envie frente e verso inteiros, em foco."></textarea></label>`,
    'Enviar ao corretor', async (_v, fd) => {
      await api(`/api/comite/cadastros/${c.id}/pendencia`, { body: { slots: fd.getAll('slot'), texto: fd.get('texto') } });
      await recarregar();
    });
  });
  $('#cancelar-pendencia')?.addEventListener('click', () => formulario('Cancelar a pendência', '<p>O corretor deixa de poder anexar arquivos. Nenhum e-mail é enviado.</p>', 'Cancelar pendência', async () => {
    await api(`/api/comite/cadastros/${c.id}/pendencia`, { method: 'DELETE' });
    await recarregar();
  }, { perigo: true }));
  $('#avisar-aprovacao')?.addEventListener('click', () => {
    if (!c.emails.aprovado_ativo) { erroNaTela(new Error('O e-mail de aprovação está desativado em Comunicação › Filiação.')); return; }
    formulario('Avisar a aprovação', `<p>O corretor recebe um e-mail dizendo que o Comitê aprovou o pedido ${esc(c.numero)}. Use só quando a aprovação for plena, sem ressalva.</p>`, 'Enviar e-mail', async () => {
      await api(`/api/comite/cadastros/${c.id}/avisar-aprovacao`, { method: 'POST', body: {} });
      await recarregar();
    });
  });
  $('#excluir')?.addEventListener('click', () => formulario('Excluir o cadastro', '<p>Os dados e os documentos anexados são apagados. Esta ação não volta.</p>', 'Excluir', async () => {
    await api(`/api/comite/cadastros/${c.id}`, { method: 'DELETE' });
    location.hash = '#/cadastros';
  }, { perigo: true }));
}
