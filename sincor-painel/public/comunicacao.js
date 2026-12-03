// Comunicação com os inscritos: régua do evento, modelos das mensagens e registro dos envios.
import { api, esc, $, fmtQuando, fmtHora, fmtTel } from '/comum.js';

const ABAS = [['regua', 'Régua', '#/comunicacao'], ['modelos', 'Modelos', '#/comunicacao/modelos'], ['registro', 'Registro', '#/comunicacao/registro'], ['filiacao', 'Filiação', '#/comunicacao/filiacao'], ['whatsapp', 'WhatsApp', '#/whatsapp']];
const EMAILS = [['confirmacao', 'Confirmação'], ['lembrete', 'Lembrete'], ['agradecimento', 'Agradecimento']];
const CANAIS = { email: 'E-mail', whatsapp: 'WhatsApp', aviso: 'Aviso no celular' };
const TIPOS = { confirmacao: 'Confirmação', lembrete: 'Lembrete', agradecimento: 'Agradecimento', aviso: 'Aviso' };
const SITUACOES = { enviado: ['verde', 'Enviada'], pendente: ['ouro', 'Na fila'], erro: ['vermelho', 'Com erro'], descartado: ['', 'Não enviada'] };

export const cabecalhoComunicacao = (atual, eventoId = '') => `
  <h1 style="margin-bottom:0">Comunicação</h1>
  <nav class="abas abas-links">${ABAS.map(([a, r, h]) => `<a href="${h}${eventoId && !['whatsapp', 'filiacao'].includes(a) ? `/${eventoId}` : ''}" class="${a === atual ? 'ativo' : ''}">${r}</a>`).join('')}</nav>`;

const opcoes = (mapa, atual, todos) =>
  `<option value="">${todos}</option>${Object.entries(mapa).map(([v, r]) => `<option value="${v}" ${v === atual ? 'selected' : ''}>${Array.isArray(r) ? r[1] : r}</option>`).join('')}`;

// O próximo evento a acontecer; sem nenhum pela frente, o mais recente.
function eventoPadrao(eventos) {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const futuros = eventos.filter((e) => String(e.quando || '').slice(0, 10) >= hoje).sort((a, b) => a.quando.localeCompare(b.quando));
  return futuros[0] || eventos[0];
}
const seletor = (eventos, atual, todos) => `
  <label>Evento <select id="escolher-evento">${todos ? `<option value="">${todos}</option>` : ''}
    ${eventos.map((e) => `<option value="${e.id}" ${String(e.id) === String(atual) ? 'selected' : ''}>${esc([e.nome, fmtQuando(e.quando)].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>`;

// ---------- Prévia dos e-mails ----------
export function previaDeEmail(raiz, ev, inicial, ligado) {
  raiz.innerHTML = `
    <div class="abas" style="margin:0 0 12px">${EMAILS.map(([t, r]) => `<button type="button" data-modelo="${t}">${r}</button>`).join('')}</div>
    <iframe class="modelo-email" title="Prévia do e-mail" sandbox="allow-same-origin"></iframe>
    <div class="linha" style="margin-top:12px">${ligado ? '<button type="button" class="botao claro mini" data-teste>Enviar teste para o meu e-mail</button>' : '<span class="pequeno suave">Prévia com dados de exemplo. O envio ainda não está configurado.</span>'}<span class="pequeno" data-resultado></span></div>`;
  const quadro = raiz.querySelector('iframe');
  const resultado = raiz.querySelector('[data-resultado]');
  let atual = inicial;
  const mostrar = async (tipo) => {
    atual = tipo;
    raiz.querySelectorAll('[data-modelo]').forEach((b) => b.classList.toggle('ativo', b.dataset.modelo === tipo));
    resultado.textContent = '';
    const r = await fetch(`/api/eventos/${ev.id}/email-previa?tipo=${tipo}`);
    if (atual === tipo) quadro.srcdoc = r.ok ? await r.text() : '<p>Não consegui montar a prévia.</p>';
  };
  raiz.querySelectorAll('[data-modelo]').forEach((b) => b.addEventListener('click', () => mostrar(b.dataset.modelo)));
  raiz.querySelector('[data-teste]')?.addEventListener('click', async (e) => {
    const botao = e.currentTarget;
    botao.disabled = true;
    try {
      const r = await api(`/api/eventos/${ev.id}/email-teste`, { body: { tipo: atual } });
      resultado.textContent = `Enviado para ${r.para}.`;
    } catch (x) { resultado.textContent = x.message; }
    botao.disabled = false;
  });
  mostrar(inicial);
}

// ---------- Régua ----------
function numerosDo(contagem, canal, tipo) {
  const linhas = contagem.filter((c) => c.canal === canal && c.tipo === tipo);
  const n = Object.fromEntries(linhas.map((c) => [c.status, c.n]));
  const ultimo = linhas.map((c) => c.ultimo).filter(Boolean).sort().at(-1);
  return { ...n, ultimo, total: linhas.reduce((s, c) => s + c.n, 0) };
}
function linhaDoCanal(contagem, canal, tipo, previsto) {
  const n = numerosDo(contagem, canal, tipo);
  const selos = Object.entries(SITUACOES)
    .filter(([s]) => n[s])
    .map(([s, [cor, rotulo]]) => `<span class="selo ${cor}">${n[s]} · ${rotulo.toLowerCase()}</span>`).join('');
  return `
    <div class="canal">
      <b>${CANAIS[canal]}</b>
      <div class="linha" style="gap:6px">${selos || `<span class="suave pequeno">${previsto ?? 'Nenhuma mensagem até agora.'}</span>`}</div>
      ${n.ultimo ? `<span class="pequeno suave">Último envio: ${fmtHora(n.ultimo)}</span>` : ''}
    </div>`;
}
const etapa = ({ numero, titulo, quando, feita, miolo, acoes }) => `
  <li class="etapa ${feita ? 'feita' : ''}">
    <span class="marcador">${numero}</span>
    <div class="cartao">
      <div class="linha entre" style="gap:6px"><h3 style="margin:0">${titulo}</h3><span class="selo ${feita ? 'verde' : 'ouro'}">${quando}</span></div>
      ${miolo}
      ${acoes ? `<div class="linha" style="margin-top:12px">${acoes}</div>` : ''}
    </div>
  </li>`;

function situacaoDosCanais({ email, whatsapp }) {
  const avisos = [];
  if (!email.ligado) avisos.push('<b>E-mail não configurado:</b> as mensagens ficam na fila e não saem.');
  if (!whatsapp.configurado) avisos.push('<b>WhatsApp não configurado:</b> nada entra na fila.');
  else if (!whatsapp.ativo) avisos.push('<b>Envio automático do WhatsApp pausado:</b> as mensagens esperam na fila.');
  else if (whatsapp.estado !== 'open') avisos.push('<b>WhatsApp desconectado:</b> as mensagens esperam na fila.');
  return avisos.length
    ? `<div class="aviso atencao">${avisos.join('<br>')}<br><span class="pequeno">Confirmação parada há mais de 48 horas deixa de ser enviada.</span></div>`
    : '<div class="aviso ok">E-mail e WhatsApp ligados.</div>';
}

async function regua(lugar, id) {
  const r = await api(`/api/comunicacao/regua?evento=${id}`);
  const { evento: ev, pessoas: p, contagem } = r;
  const ver = (tipo) => `<a class="botao claro mini" href="#/comunicacao/modelos/${ev.id}/${tipo}">Ver o texto</a>
    <a class="botao claro mini" href="#/comunicacao/registro/${ev.id}/${tipo}">Ver no registro</a>`;
  const previsao = (n) => (r.lembrete_venceu ? 'Nenhuma mensagem foi para a fila.' : `Previsão hoje: ${n} ${n === 1 ? 'pessoa' : 'pessoas'}.`);
  const avisos = contagem.filter((c) => c.canal === 'aviso').reduce((s, c) => s + c.n, 0);
  lugar.innerHTML = `
    ${situacaoDosCanais(r.canais)}
    <ol class="regua">
      ${etapa({
        numero: 1, titulo: 'Confirmação da inscrição', quando: 'Na hora', feita: contagem.some((c) => c.tipo === 'confirmacao' && c.status === 'enviado'),
        miolo: `<p class="pequeno suave">${p.inscritos} ${ev.tipo === 'ingresso' ? 'ingresso(s) ativo(s)' : 'inscrito(s)'}${p.sem_email ? `, ${p.sem_email} sem e-mail` : ''}${p.sem_celular ? `, ${p.sem_celular} sem celular` : ''}.</p>
          ${linhaDoCanal(contagem, 'email', 'confirmacao')}${linhaDoCanal(contagem, 'whatsapp', 'confirmacao')}`,
        acoes: ver('confirmacao'),
      })}
      ${etapa({
        numero: 2, titulo: 'Lembrete de presença', quando: ev.lembrete ? fmtQuando(ev.lembrete) : 'Sem data do evento', feita: r.lembrete_venceu,
        miolo: ev.lembrete
          ? `<p class="pequeno suave">${ev.lembrete_escolhido ? 'Data escolhida pela organização.' : 'Data padrão: véspera às 9h.'} Recebe quem se inscreveu até esse horário.</p>
            ${linhaDoCanal(contagem, 'email', 'lembrete', previsao(p.lembrete_email))}${linhaDoCanal(contagem, 'whatsapp', 'lembrete', previsao(p.lembrete_whats))}`
          : '<p class="pequeno suave">Informe a data do evento para programar o lembrete.</p>',
        acoes: `${ver('lembrete')}${!r.comecou && ev.lembrete ? `<a class="botao mini" href="#/evento/${ev.id}">Mudar a data</a>` : ''}`,
      })}
      ${etapa({
        numero: 3, titulo: 'Dia do evento', quando: fmtQuando(ev.quando) || 'Sem data', feita: r.comecou,
        miolo: `<p class="pequeno suave">${p.presentes} de ${p.inscritos} com presença confirmada.${avisos ? ` ${avisos} aviso(s) enviado(s) para o celular.` : ''}</p>`,
        acoes: `<a class="botao claro mini" href="#/comunicacao/registro/${ev.id}/aviso">Ver avisos no registro</a>`,
      })}
      ${etapa({
        numero: 4, titulo: 'Agradecimento', quando: 'Quando a equipe enviar', feita: contagem.some((c) => c.tipo === 'agradecimento' && c.status === 'enviado'),
        miolo: `<p class="pequeno suave">Material e certificado para quem esteve presente: ${p.presentes_com_email} ${p.presentes_com_email === 1 ? 'pessoa' : 'pessoas'} com e-mail.</p>
          ${linhaDoCanal(contagem, 'email', 'agradecimento')}`,
        acoes: `${ver('agradecimento')}<a class="botao mini" href="#/evento/${ev.id}">Abrir o evento</a>`,
      })}
    </ol>`;
}

// ---------- Modelos ----------
// *negrito* do WhatsApp e endereço sem quebrar a tela.
const balao = (texto) => `<div class="balao">${esc(texto).replace(/\*([^*\n]+)\*/g, '<b>$1</b>')}</div>`;

async function modelos(lugar, ev, tipo) {
  const [m, r] = await Promise.all([api(`/api/comunicacao/mensagens?evento=${ev.id}`), api(`/api/eventos/${ev.id}/emails`)]);
  lugar.innerHTML = `
    <p class="pequeno suave">Textos com os dados deste evento e um participante de exemplo.</p>
    <div class="cartao"><h2>E-mails</h2><div id="previa-email"></div></div>
    <div class="cartao"><h2>WhatsApp</h2>
      <div class="grade-mensagens">
        <div><h3>Confirmação da inscrição</h3>${balao(m.confirmacao)}</div>
        <div><h3>Lembrete de presença</h3>${balao(m.lembrete)}</div>
      </div>
      <p class="pequeno suave" style="margin-bottom:0">O agradecimento vai só por e-mail. O texto dele é editado no evento, em Depois do evento.</p>
    </div>`;
  previaDeEmail($('#previa-email'), ev, EMAILS.some(([t]) => t === tipo) ? tipo : 'confirmacao', r.ligado);
}


// ---------- Filiação: e-mails do cadastro do corretor ----------
const SIT_EMAIL = { enviado: ['verde', 'Enviado'], pendente: ['ouro', 'Na fila'], erro: ['vermelho', 'Com erro'], descartado: ['', 'Não enviado'] };
const NOME_EMAIL = { recebido: 'Pedido recebido', assinatura: 'Formulários para assinar', analise: 'Pedido em análise', pendencia: 'Pendência de documentos', aprovado: 'Pedido aprovado', acesso: 'Link de volta ao pedido', lembrete: 'Cadastro incompleto' };

async function filiacao(tela) {
  tela.innerHTML = `${cabecalhoComunicacao('filiacao')}<div id="conteudo-filiacao"><p class="pequeno suave">Carregando…</p></div>`;
  const lugar = $('#conteudo-filiacao');
  const d = await api('/api/comunicacao/filiacao');
  lugar.innerHTML = `
    <p class="pequeno suave" style="max-width:70ch">E-mails que o corretor recebe ao se cadastrar para a filiação. Ligue ou desligue cada um e edite o texto quando precisar: vale já para os próximos envios. Pedido não aprovado ou aprovado com ressalva nunca gera e-mail.</p>
    ${d.ligado ? '' : '<div class="aviso">O envio de e-mails não está ligado neste portal (falta configurar o Resend). Enquanto isso, nenhum destes e-mails sai.</div>'}
    <p class="pequeno suave">Variáveis nos textos: ${d.variaveis.map((v) => `<code>${esc(v)}</code>`).join(' ')}</p>
    ${d.emails.map((e) => `
    <section class="cartao" data-tipo="${e.tipo}">
      <div class="linha entre" style="align-items:flex-start;gap:14px">
        <div><h2 style="margin:0">${esc(e.nome)}</h2><p class="pequeno suave" style="margin:4px 0 0">${esc(e.quando)}</p></div>
        <label class="interruptor" title="Ligar ou desligar este e-mail"><input type="checkbox" data-ativo ${e.ativo ? 'checked' : ''}><span class="trilho"></span><span class="rotulo-int">${e.ativo ? 'Ligado' : 'Desligado'}</span></label>
      </div>
      <p class="pequeno suave" style="margin:8px 0 0">Últimos 30 dias: ${e.enviados} enviado(s)${e.na_fila ? `, ${e.na_fila} na fila` : ''}${e.com_erro ? `, ${e.com_erro} com erro` : ''}.${e.editado ? ' Texto editado.' : ''}</p>
      <details style="margin-top:10px"><summary>Editar o texto e ver a prévia</summary>
        <div class="campos" style="margin-top:10px">
          <label>Assunto <input type="text" data-campo="assunto" maxlength="150" value="${esc(e.assunto)}"></label>
          <label>Título dentro do e-mail <input type="text" data-campo="titulo" maxlength="120" value="${esc(e.titulo)}"></label>
          <label>Mensagem <textarea data-campo="intro" rows="5" maxlength="1500">${esc(e.intro)}</textarea></label>
        </div>
        <div class="linha" style="flex-wrap:wrap;margin:8px 0">
          <button type="button" class="botao" data-salvar>Salvar</button>
          <button type="button" class="botao claro" data-previa>Ver prévia</button>
          ${d.ligado ? '<button type="button" class="botao claro" data-teste>Enviar teste para o meu e-mail</button>' : ''}
          <button type="button" class="botao claro" data-padrao>Voltar ao texto padrão</button>
          <span class="pequeno suave" data-resultado></span>
        </div>
        <iframe class="modelo-email" title="Prévia do e-mail" sandbox="allow-same-origin" hidden></iframe>
      </details>
    </section>`).join('')}
    <section class="cartao"><h2>Últimos e-mails</h2>
      ${d.recentes.length ? `<ul class="documentos">${d.recentes.map((m) => `<li><span>${esc(m.assunto || NOME_EMAIL[m.tipo] || m.tipo)}<br><span class="pequeno suave">${esc(m.nome)} · ${esc(m.para)} · ${esc(fmtHora(m.enviado_em || m.criado_em))}${m.erro ? ` · ${esc(m.erro)}` : ''}</span></span><span class="selo ${(SIT_EMAIL[m.status] || [''])[0]}">${esc((SIT_EMAIL[m.status] || ['', m.status])[1])}</span></li>`).join('')}</ul>` : '<p class="pequeno suave">Nenhum e-mail ainda.</p>'}
    </section>`;

  lugar.querySelectorAll('section[data-tipo]').forEach((cartao) => {
    const tipo = cartao.dataset.tipo;
    const resultado = cartao.querySelector('[data-resultado]');
    const quadro = cartao.querySelector('iframe');
    const lerCampos = () => Object.fromEntries([...cartao.querySelectorAll('[data-campo]')].map((c) => [c.dataset.campo, c.value]));
    const dizer = (t) => { resultado.textContent = t; };
    cartao.querySelector('[data-ativo]').addEventListener('change', async (ev) => {
      const caixa = ev.currentTarget;
      try {
        await api(`/api/comunicacao/filiacao/${tipo}`, { method: 'PUT', body: { ativo: caixa.checked } });
        cartao.querySelector('.rotulo-int').textContent = caixa.checked ? 'Ligado' : 'Desligado';
      } catch (e) { caixa.checked = !caixa.checked; dizer(e.message); cartao.querySelector('details').open = true; }
    });
    cartao.querySelector('[data-salvar]').addEventListener('click', async () => {
      try { await api(`/api/comunicacao/filiacao/${tipo}`, { method: 'PUT', body: lerCampos() }); dizer('Salvo. Vale para os próximos envios.'); } catch (e) { dizer(e.message); }
    });
    cartao.querySelector('[data-previa]').addEventListener('click', async () => {
      try {
        const r = await api(`/api/comunicacao/filiacao/${tipo}/previa`, { body: lerCampos() });
        quadro.hidden = false;
        quadro.srcdoc = r.html;
        dizer(`Assunto: ${r.assunto}`);
      } catch (e) { dizer(e.message); }
    });
    cartao.querySelector('[data-teste]')?.addEventListener('click', async (ev) => {
      ev.currentTarget.disabled = true;
      try { const r = await api(`/api/comunicacao/filiacao/${tipo}/teste`, { body: lerCampos() }); dizer(`Teste enviado para ${r.para}.`); } catch (e) { dizer(e.message); }
      ev.currentTarget.disabled = false;
    });
    cartao.querySelector('[data-padrao]').addEventListener('click', async () => {
      try { await api(`/api/comunicacao/filiacao/${tipo}`, { method: 'PUT', body: { assunto: '', titulo: '', intro: '' } }); await filiacao(tela); } catch (e) { dizer(e.message); }
    });
  });
}

// ---------- Registro ----------
function linhaDoRegistro(m) {
  const [cor, rotulo] = SITUACOES[m.status] || ['', m.status];
  const destino = m.canal === 'whatsapp' && m.destino ? fmtTel(m.destino.replace(/^55(?=\d{10,11}$)/, '')) : m.destino;
  return `
    <li class="registro">
      <div class="linha entre" style="gap:6px"><b>${esc(m.nome || 'Participantes com avisos ativos')}</b><span class="selo ${cor}">${rotulo}</span></div>
      <div class="pequeno">${CANAIS[m.canal]} · ${TIPOS[m.tipo]} · ${esc(destino || 'sem destino')}</div>
      <div class="pequeno suave">${m.enviado_em ? `Enviada em ${fmtHora(m.enviado_em)}` : `Na fila desde ${fmtHora(m.criado_em)}`} · ${esc(m.evento)}</div>
      ${m.motivo ? `<div class="pequeno ${m.status === 'erro' ? 'texto-erro' : 'suave'}">${esc(m.motivo)}</div>` : ''}
      <details class="pequeno"><summary>Detalhes</summary>
        <dl>
          <dt>Entrou na fila</dt><dd>${fmtHora(m.criado_em)}</dd>
          <dt>Pedida por</dt><dd>${esc(m.pedido_por || 'Automático')}</dd>
          <dt>Tentativas com falha</dt><dd>${m.canal === 'aviso' ? 'não se aplica' : m.tentativas}</dd>
          <dt>${m.canal === 'email' ? 'Assunto' : 'Texto'}</dt><dd class="conteudo">${esc(m.conteudo || 'Ainda não saiu.')}</dd>
        </dl>
      </details>
    </li>`;
}

async function registro(lugar, eventoId, tipoInicial) {
  const filtro = { evento: eventoId || '', canal: '', tipo: Object.hasOwn(TIPOS, tipoInicial) ? tipoInicial : '', situacao: '', busca: '' };
  lugar.innerHTML = `
    <div class="cartao">
      <div class="grade">
        <label>Canal <select data-filtro="canal">${opcoes(CANAIS, filtro.canal, 'Todos')}</select></label>
        <label>Mensagem <select data-filtro="tipo">${opcoes(TIPOS, filtro.tipo, 'Todas')}</select></label>
        <label>Situação <select data-filtro="situacao">${opcoes(SITUACOES, filtro.situacao, 'Todas')}</select></label>
        <label>Pessoa, e-mail ou celular <input type="search" data-filtro="busca"></label>
      </div>
      <a class="botao claro mini" id="baixar-registro" download>Baixar planilha</a>
    </div>
    <div class="numeros" id="resumo-registro" style="margin-bottom:16px"></div>
    <ul class="lista-registro" id="itens-registro"></ul>
    <button type="button" class="botao claro grande" id="mais-registro" hidden>Mostrar mais</button>
    <p class="pequeno suave">"Enviada" quer dizer aceita pelo serviço de envio; não confirma entrega nem leitura. Testes e mensagens copiadas à mão não entram no registro.</p>`;
  let pagina = 0;
  let pedido = 0;
  const consulta = () => new URLSearchParams(Object.entries(filtro).filter(([, v]) => v)).toString();
  const carregar = async (continuar = false) => {
    pagina = continuar ? pagina + 1 : 0;
    const meu = ++pedido;
    $('#baixar-registro').href = `/api/comunicacao/registro.csv?${consulta()}`;
    const r = await api(`/api/comunicacao/registro?${consulta()}&pagina=${pagina}`);
    // Resposta atrasada de um filtro antigo, ou a pessoa já saiu da tela.
    if (meu !== pedido || !lugar.isConnected) return;
    $('#resumo-registro').innerHTML = Object.entries(SITUACOES)
      .map(([s, [, rotulo]]) => `<div class="numero"><b>${r.resumo[s] || 0}</b><span>${rotulo.toLowerCase()}${s === 'erro' || s === 'pendente' ? '' : 's'}</span></div>`).join('');
    const html = r.itens.map(linhaDoRegistro).join('');
    if (continuar) $('#itens-registro').insertAdjacentHTML('beforeend', html);
    else $('#itens-registro').innerHTML = html || '<li class="cartao suave">Nenhuma mensagem com esses filtros.</li>';
    $('#mais-registro').hidden = !r.mais;
  };
  let espera;
  lugar.querySelectorAll('[data-filtro]').forEach((campo) => campo.addEventListener(campo.type === 'search' ? 'input' : 'change', () => {
    filtro[campo.dataset.filtro] = campo.value.trim();
    clearTimeout(espera);
    espera = setTimeout(() => carregar(), campo.type === 'search' ? 350 : 0);
  }));
  $('#mais-registro').addEventListener('click', () => carregar(true));
  await carregar();
}

// ---------- A tela ----------
export async function telaComunicacao(tela, parteAba, parteEvento, parteTipo) {
  if (parteAba === 'filiacao') { await filiacao(tela); return; }
  // Endereços: #/comunicacao/<evento>, #/comunicacao/modelos/<evento>/<tipo>, #/comunicacao/registro/<evento>/<tipo>.
  const aba = parteAba === 'modelos' || parteAba === 'registro' ? parteAba : 'regua';
  const pedido = aba === 'regua' ? parteAba : parteEvento;
  const eventos = await api('/api/eventos');
  const escolhido = eventos.find((e) => String(e.id) === String(pedido)) || (aba === 'registro' ? null : eventoPadrao(eventos));
  tela.innerHTML = `
    ${cabecalhoComunicacao(aba, escolhido?.id)}
    ${eventos.length ? `${seletor(eventos, escolhido?.id, aba === 'registro' ? 'Todos os eventos' : '')}<div id="conteudo-comunicacao"></div>` : '<div class="cartao suave">Crie um evento para ver a comunicação dele.</div>'}`;
  if (!eventos.length) return;
  $('#escolher-evento').addEventListener('change', (e) => {
    const base = aba === 'regua' ? '#/comunicacao' : `#/comunicacao/${aba}`;
    location.hash = e.target.value ? `${base}/${e.target.value}` : base;
  });
  const lugar = $('#conteudo-comunicacao');
  if (aba === 'regua') await regua(lugar, escolhido.id);
  else if (aba === 'modelos') await modelos(lugar, escolhido, parteTipo);
  else await registro(lugar, escolhido?.id, parteTipo);
}
