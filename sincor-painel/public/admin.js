import { api, esc, $, fmtCpf, fmtDoc, fmtTel, fmtQuando, fmtHora, mascaras, dadosForm, contraste, registrarApp, temAvisos, iphoneSemAvisos, assinaturaAtual, ativarAvisos } from '/comum.js';
import { telaComunicacao, cabecalhoComunicacao, previaDeEmail } from '/comunicacao.js';
import { telaPublicacoes } from '/publicacoes.js';
import { telaInicio, telaResultados, telaPessoas, mostrarPessoas } from '/resultados.js';
import { abaProgramacao, abaAvaliacoes, abaFinanceiro } from '/evento-extras.js';
import { telaVisitas } from '/visitas.js';
import { montarMenu, marcarMenu, paginaMais, GLIFO } from '/menu.js';
import {
  prepararComite, telaComite, telaProcessos, telaProcesso, telaDemandas, telaDemanda, telaAgenda, telaReuniao, telaAtas, telaAta, telaCadastros, telaCadastro, telaMembros, telaDocumentos,
  CAMPOS_SENHA, salvarSenha,
} from '/comite.js';
import { telaAjuda } from '/ajuda.js';
import { prepararSuporte, mostrarBotaoSuporte, telaSuporte, telaChamado, GLIFO_SUPORTE } from '/suporte.js';
import { prepararMembros, telaPessoasAcesso, telaPessoaAcesso, telaRegistroAcessos, telaConvite, telaTermo } from '/membros.js';
registrarApp();

const tela = $('#tela');
const janela = $('#janela');
const dentro = $('#janela-dentro');
let eu = null;

// O que a pessoa tem em cada módulo (Membros e acessos). O servidor trava; aqui só se mostra ou esconde.
const acesso = (m) => eu?.acessos?.[m] || null;
const gestor = () => acesso('eventos') === 'gestor';
const organiza = () => ['gestor', 'organizador'].includes(acesso('eventos'));
const financas = () => ['gestor', 'financeiro'].includes(acesso('eventos'));
const atende = () => ['gestor', 'organizador', 'portaria'].includes(acesso('eventos'));
const comunicacaoCompleta = () => acesso('comunicacao') === 'completo';
const perfil = () => ({
  eventos: acesso('eventos'), gestor: gestor(), organiza: organiza(), portaria: acesso('eventos') === 'portaria',
  comunicacao: Boolean(acesso('comunicacao')), comunicacaoCompleta: comunicacaoCompleta(), publicador: ['completo', 'publicador'].includes(acesso('comunicacao')), membros: acesso('membros') === 'administrador',
  comite: Boolean(eu.comite), secretaria: Boolean(eu.comite?.secretaria), gereComite: Boolean(eu.comite?.gere_membros), montar: eu.montar_comite,
});
const erroHtml = (e) => `<div class="aviso erro">${esc(e.message)}</div>`;

function abrirJanela(html) {
  janela.classList.remove('larga');
  dentro.innerHTML = html;
  mascaras(dentro);
  if (!janela.open) janela.showModal();
}
janela.addEventListener('click', (ev) => { if (ev.target === janela) janela.close(); });

// Liga um formulário a uma função; mostra o erro dentro do próprio formulário.
function aoEnviar(form, fn) {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const botao = form.querySelector('button[type=submit]');
    const aviso = form.querySelector('.aviso-form');
    if (aviso) aviso.hidden = true;
    botao.disabled = true;
    try {
      await fn(dadosForm(form));
    } catch (e) {
      if (aviso) { aviso.textContent = e.message; aviso.hidden = false; } else alert(e.message);
    } finally {
      botao.disabled = false;
    }
  });
}

// ---------- Login ----------
const OLHO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const SETA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

function telaLogin() {
  mostrarBotaoSuporte(false);
  $('#topo').hidden = true;
  $('#menu').innerHTML = '';
  tela.classList.remove('comite');
  document.body.classList.add('entrada');
  tela.innerHTML = `
    <div class="login">
      <div class="login-marca">
        <img class="login-logo" src="/marca/sincor-go-40-anos.png" alt="Sincor-GO 40 anos" width="1280" height="344">
        <div class="login-sub">Portal</div>
      </div>
      <form class="login-cartao" id="login">
        <h1>Entrar</h1>
        <label class="login-campo">E-mail
          <input type="email" name="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" required>
        </label>
        <label class="login-campo">Senha
          <span class="login-senha">
            <input type="password" name="senha" autocomplete="current-password" required>
            <button type="button" id="ver-senha" aria-label="Mostrar a senha" aria-pressed="false">${OLHO}</button>
          </span>
        </label>
        <div class="aviso erro aviso-form" hidden></div>
        <button class="login-botao" type="submit"><span>Entrar</span><i>${SETA}</i></button>
      </form>
    </div>`;
  $('#ver-senha').addEventListener('click', (ev) => {
    const campo = $('#login').senha;
    const mostrar = campo.type === 'password';
    campo.type = mostrar ? 'text' : 'password';
    ev.currentTarget.setAttribute('aria-pressed', String(mostrar));
    ev.currentTarget.setAttribute('aria-label', mostrar ? 'Esconder a senha' : 'Mostrar a senha');
  });
  aoEnviar($('#login'), async (d) => {
    await api('/api/login', { body: d });
    await iniciar();
  });
}

// Primeiro acesso com senha entregue por outra pessoa: antes de tudo, criar a própria.
function telaTrocarSenha() {
  mostrarBotaoSuporte(false);
  $('#topo').hidden = true;
  $('#menu').innerHTML = '';
  document.body.classList.remove('entrada');
  tela.innerHTML = `<form class="cartao estreita" id="f-senha" style="margin:8vh auto">
    <h1>Crie a sua senha</h1>
    <p class="suave">A senha que você recebeu vale só para este primeiro acesso. Ninguém mais deve saber a nova: é com ela que você assina.</p>
    ${CAMPOS_SENHA.replace('Senha atual', 'Senha que você recebeu')}
    <div class="aviso erro aviso-form" hidden></div>
    <button class="botao" type="submit">Salvar e entrar</button></form>`;
  aoEnviar($('#f-senha'), async (d) => { await salvarSenha(d); await iniciar(); });
}

// ---------- Início do portal: escolha do módulo ----------
// Cada um vê só os módulos a que tem acesso.
function telaPortal() {
  const p = perfil();
  const EVENTOS = {
    gestor: ['#/inicio', 'Inscrições, portaria, sorteios, votações e resultados'],
    organizador: ['#/inicio', 'Eventos, programação, sorteios e resultados'],
    financeiro: ['#/eventos', 'Custos, patrocínio e prestação de contas'],
    portaria: ['#/eventos', 'Portaria e visitas à sede'],
  }[p.eventos];
  const modulos = [
    EVENTOS && { id: 'eventos', href: EVENTOS[0], icone: GLIFO.eventos, nome: 'Eventos', texto: EVENTOS[1] },
    p.comunicacao && { id: 'comunicacao', href: p.comunicacaoCompleta ? '#/comunicacao' : '#/publicacoes', icone: GLIFO.comunicacao, nome: 'Comunicação',
      texto: p.comunicacaoCompleta ? 'E-mails, WhatsApp e publicações do site' : 'Publicações do site' },
    p.comite && { id: 'comite', href: '#/comite', icone: GLIFO.comite, nome: 'Comitê de Ética', texto: 'Processos, demandas, agenda, atas e documentos' },
    (p.membros || p.gereComite || p.montar) && { id: 'membros', href: p.membros ? '#/membros' : '#/membros-comite', icone: GLIFO.membros, nome: 'Membros e acessos',
      texto: p.membros ? 'Pessoas, módulos e perfis' : 'Composição do Comitê' },
  ].filter(Boolean);
  $('#topo').hidden = true;
  $('#menu').innerHTML = '';
  tela.classList.remove('comite');
  document.body.classList.add('entrada');
  tela.innerHTML = `
    <div class="portal">
      <img class="login-logo" src="/marca/sincor-go-40-anos.png" alt="Sincor-GO 40 anos" width="1280" height="344">
      <div class="login-sub">Portal</div>
      <h1>Olá, ${esc(eu.nome.split(' ')[0])}</h1>
      ${modulos.length ? `<div class="modulos">${modulos.map((m) => `<a class="modulo" href="${m.href}" data-modulo="${m.id}">${m.icone}<b>${m.nome}</b><span>${m.texto}</span><em hidden></em></a>`).join('')}</div>`
        : '<p class="portal-aviso">O seu usuário ainda não tem acesso a nenhum módulo. Procure o Sincor-GO.</p>'}
      <div class="portal-ajuda"><a href="#/ajuda">${GLIFO.ajuda}Ajuda</a><a href="#/suporte" id="portal-suporte">${GLIFO_SUPORTE}Suporte<em hidden></em></a></div>
      <button type="button" class="portal-sair" id="sair-portal">Sair</button>
    </div>`;
  $('#sair-portal').addEventListener('click', sair);
  // Quem atende o suporte vê no portal quantos chamados esperam; os demais, quantos esperam a sua resposta.
  api('/api/suporte/resumo').then((r) => {
    const n = r.atende ? r.abertos : r.aguardando;
    const em = $('#portal-suporte em');
    if (!em || !n) return;
    em.textContent = r.atende ? `${n} em aberto${r.atrasados ? ` · ${r.atrasados} atrasado${r.atrasados > 1 ? 's' : ''}` : ''}` : `${n} esperando você`;
    em.hidden = false;
  }).catch(() => {});
  // Avisa no cartão o que está esperando a pessoa.
  if (p.comite) {
    api('/api/comite/painel').then(({ numeros: n }) => {
      const aviso = $('[data-modulo="comite"] em');
      if (!aviso) return;
      const partes = [n.votar && `${n.votar} ${n.votar === 1 ? 'voto pendente' : 'votos pendentes'}`, n.assinar && `${n.assinar} ${n.assinar === 1 ? 'ata' : 'atas'} para assinar`, n.vencidos && `${n.vencidos} ${n.vencidos === 1 ? 'prazo vencido' : 'prazos vencidos'}`].filter(Boolean);
      aviso.textContent = partes.join(' · ');
      aviso.hidden = !partes.length;
    }).catch(() => {});
  }
}

// ---------- Avisos neste aparelho ----------
async function cartaoAvisos() {
  const lugar = $('#avisos-aparelho');
  if (!lugar) return;
  if (!temAvisos()) {
    if (iphoneSemAvisos()) {
      lugar.innerHTML = '<div class="cartao pequeno suave">Para receber avisos no iPhone: toque em Compartilhar › <b>Adicionar à Tela de Início</b> e abra o painel por lá.</div>';
    }
    return;
  }
  const ativo = Notification.permission === 'granted' && (await assinaturaAtual().catch(() => null));
  // Quem já ativou registra o aparelho de novo no usuário que está logado.
  if (ativo) await api('/api/avisos/assinar', { body: { assinatura: ativo.toJSON() } }).catch(() => {});
  lugar.innerHTML = `
    <div class="cartao linha entre">
      <div style="flex:1;min-width:200px"><b>Avisos neste aparelho</b>
        <div class="pequeno suave" id="avisos-estado">${ativo ? 'Ativados.' : gestor() ? 'Receba um alerta quando um voto for contestado.' : 'Ative para receber alertas do painel.'}</div></div>
      <button class="botao ${ativo ? 'claro' : ''} mini" id="avisos-botao">${ativo ? 'Enviar teste' : 'Ativar avisos'}</button>
    </div>`;
  $('#avisos-botao').addEventListener('click', async (e) => {
    const botao = e.currentTarget;
    botao.disabled = true;
    try {
      if (ativo) {
        const r = await api('/api/avisos/teste', { method: 'POST' });
        $('#avisos-estado').textContent = r.enviados ? 'Teste enviado. Deve aparecer em instantes.' : 'Não consegui enviar para este aparelho.';
      } else {
        await ativarAvisos('/api/avisos/assinar');
        return cartaoAvisos();
      }
    } catch (erro) {
      $('#avisos-estado').textContent = erro.message;
    }
    botao.disabled = false;
  });
}

// Aviso para os participantes de um evento que ativaram o recebimento no convite.
async function formAviso(ev) {
  const c = await api(`/api/eventos/${ev.id}/aviso`);
  abrirJanela(`
    <form id="f-aviso">
      <h2>Enviar aviso</h2>
      <p class="suave">${c.pessoas ? `${c.pessoas} participante(s) ativaram os avisos (${c.aparelhos} aparelho(s)).` : 'Nenhum participante ativou os avisos ainda. O botão para ativar fica no convite de cada um.'}</p>
      <label>Título <input type="text" name="titulo" maxlength="60" placeholder="Ex.: O sorteio vai começar" required></label>
      <label>Mensagem <textarea name="mensagem" rows="3" maxlength="180" required></textarea></label>
      <div class="aviso erro aviso-form" hidden></div>
      <div id="aviso-enviado"></div>
      <div class="linha"><button class="botao" type="submit" ${c.pessoas ? '' : 'disabled'}>Enviar agora</button>
        <button class="botao claro" type="button" id="fechar-aviso">Fechar</button></div>
    </form>`);
  $('#fechar-aviso').addEventListener('click', () => janela.close());
  const form = $('#f-aviso');
  aoEnviar(form, async (d) => {
    if (!confirm(`Enviar este aviso para ${c.pessoas} participante(s)?`)) return;
    const r = await api(`/api/eventos/${ev.id}/aviso`, { body: d });
    $('#aviso-enviado').innerHTML = `<div class="aviso ok">Enviado para ${r.enviados} aparelho(s)${r.falhas ? `; ${r.falhas} não receberam` : ''}.</div>`;
    form.reset();
  });
}

// Copia a mensagem pronta de WhatsApp. A busca vai dentro do próprio toque, como o iPhone exige.
async function copiarMensagem(botao, id) {
  const rotulo = botao.textContent;
  const busca = api(`/api/participantes/${id}/mensagem`);
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': busca.then((m) => new Blob([m.texto], { type: 'text/plain' })) })]);
    } else {
      await navigator.clipboard.writeText((await busca).texto);
    }
    botao.textContent = 'Copiada!';
    setTimeout(() => { botao.textContent = rotulo; }, 1800);
  } catch {
    // Sem acesso à área de transferência (endereço sem https): mostra o texto para copiar à mão.
    try {
      const m = await busca;
      abrirJanela(`<h2>Mensagem pronta</h2><textarea rows="12" readonly id="msg-pronta">${esc(m.texto)}</textarea>
        <div class="linha" style="margin-top:12px"><a class="botao" href="${esc(m.link)}" target="_blank" rel="noopener">Abrir no WhatsApp</a>
        <button class="botao claro" onclick="this.closest('dialog').close()">Fechar</button></div>`);
      $('#msg-pronta').select();
    } catch (e) { alert(e.message); }
  }
}

// ---------- Eventos ----------
const seloTipo = (t) => (t === 'ingresso' ? '<span class="selo ouro">Ingresso nominal</span>' : '<span class="selo">Inscrição aberta</span>');

const opcoesParceiro = (parceiros, atual) =>
  `<option value="">Padrão do Sincor-GO</option>` +
  parceiros.map((p) => `<option value="${p.id}" ${p.id === atual ? 'selected' : ''}>${esc(p.nome)}</option>`).join('');

async function telaEventos() {
  const [eventos, parceiros] = await Promise.all([api('/api/eventos'), api('/api/parceiros')]);
  tela.innerHTML = `
    <div class="linha entre" style="margin-bottom:16px">
      <h1 style="margin:0">Eventos</h1>
      ${organiza() ? '<button class="botao" id="novo">Novo evento</button>' : ''}
    </div>
    <div id="avisos-aparelho"></div>
    ${eventos.length ? '' : '<div class="cartao suave">Nenhum evento ainda. Crie o primeiro.</div>'}
    ${eventos.map((e) => `
      <a class="cartao" href="#/evento/${e.id}" style="display:block;text-decoration:none;color:inherit">
        <div class="linha entre">
          <div>
            <h2 style="margin-bottom:4px">${esc(e.nome)}</h2>
            <div class="suave pequeno">${esc([fmtQuando(e.quando), e.local].filter(Boolean).join(' · ') || 'Sem data definida')}</div>
          </div>
          <div class="linha">${seloTipo(e.tipo)}<span class="selo verde">${e.presentes} de ${e.inscritos} presentes</span></div>
        </div>
      </a>`).join('')}`;
  cartaoAvisos().catch(() => {});
  $('#novo')?.addEventListener('click', () => {
    abrirJanela(`
      <form id="f-evento">
        <h2>Novo evento</h2>
        <label>Nome do evento <input type="text" name="nome" required></label>
        <label>Tipo
          <select name="tipo" required>
            <option value="aberto">Inscrição aberta: o corretor se inscreve pelo link, com check-in e sorteio</option>
            <option value="ingresso">Ingresso nominal: o Sincor emite, com selfie e conferência na portaria</option>
          </select>
        </label>
        <div class="grade">
          <label>Data e hora <input type="datetime-local" name="quando"></label>
          <label>Local <input type="text" name="local"></label>
        </div>
        <label>Enviar o lembrete de presença em <input type="datetime-local" name="lembrete_em"></label>
        <p class="pequeno suave" style="margin:-6px 0 14px">Vai por e-mail e WhatsApp. Já vem na véspera às 9h; mude para o dia que preferir. A confirmação da inscrição sai na hora.</p>
        <div class="grade">
          <label>Horas de palestra <input type="text" name="carga_horaria" inputmode="decimal" placeholder="Ex.: 2"></label>
          <label>Vagas <input type="text" name="vagas" inputmode="numeric" placeholder="Sem limite"></label>
        </div>
        <p class="pequeno suave" style="margin:-6px 0 14px">As horas entram nos resultados e no certificado. Com limite de vagas, quem chega depois vai para a lista de espera.</p>
        <label>Descrição <span class="opcional">(aparece na página de inscrição)</span><textarea name="descricao" rows="2"></textarea></label>
        <label>Parceiro do evento <span class="opcional">(define logo e cores da inscrição, do convite e do telão)</span>
          <select name="parceiro_id">${opcoesParceiro(parceiros)}</select>
        </label>
        <label id="campo-cota" hidden>Ingressos a preço de associado por associação (CPF ou CNPJ)
          <input type="text" name="cota_associado" inputmode="numeric" value="2">
        </label>
        <div class="aviso erro aviso-form" hidden></div>
        <div class="linha"><button class="botao" type="submit">Criar evento</button>
        <button class="botao claro" type="button" onclick="this.closest('dialog').close()">Cancelar</button></div>
      </form>`);
    const f = $('#f-evento');
    f.tipo.addEventListener('change', (e) => { $('#campo-cota').hidden = e.target.value !== 'ingresso'; });
    // O lembrete acompanha a data do evento (véspera às 9h) até a pessoa escolher outro dia.
    let escolheu = false;
    f.lembrete_em.addEventListener('input', () => { escolheu = Boolean(f.lembrete_em.value); });
    f.quando.addEventListener('input', () => {
      if (!escolheu) f.lembrete_em.value = vesperaDe(f.quando.value);
      f.lembrete_em.max = f.quando.value;
    });
    aoEnviar($('#f-evento'), async (d) => {
      const ev = await api('/api/eventos', { body: d });
      janela.close();
      location.hash = `#/evento/${ev.id}`;
    });
  });
}

// ---------- Um evento ----------
async function telaEvento(id) {
  const [ev, parceiros] = await Promise.all([api(`/api/eventos/${id}`), api('/api/parceiros')]);
  const link = `${location.origin}/e/${ev.slug}`;
  tela.innerHTML = `
    <p class="pequeno"><a href="#/eventos">← Todos os eventos</a></p>
    <div class="linha entre">
      <div>
        <h1 style="margin-bottom:4px">${esc(ev.nome)}</h1>
        <div class="suave">${esc([fmtQuando(ev.quando), ev.local].filter(Boolean).join(' · '))} ${seloTipo(ev.tipo)}</div>
      </div>
      <div class="linha">
        ${atende() ? `<a class="botao" href="/admin/portaria/${ev.id}" target="_blank" rel="noopener">Abrir portaria</a>` : ''}
        ${organiza() ? '<button type="button" class="botao claro" id="editar-evento">Editar evento</button>' : ''}
        ${ev.tipo === 'aberto' && atende() ? `<a class="botao claro" href="/admin/entrada/${ev.id}" target="_blank" rel="noopener">QR de presença na entrada</a>` : ''}
        ${organiza() ? `<a class="botao claro" href="/admin/sorteio/${ev.id}" target="_blank" rel="noopener">Abrir sorteio no telão</a>` : ''}
      </div>
    </div>
    <div class="numeros" style="margin:16px 0">
      <div class="numero"><b>${ev.inscritos}</b><span>${ev.tipo === 'ingresso' ? 'ingressos ativos' : 'inscritos'}</span>${ev.vagas ? `<small>de ${ev.vagas} vagas</small>` : ''}</div>
      ${ev.em_espera ? `<div class="numero"><b>${ev.em_espera}</b><span>na lista de espera</span></div>` : ''}
      <div class="numero"><b>${ev.presentes}</b><span>presentes</span></div>
      <div class="numero"><b>${ev.associados_presentes}</b><span>associados presentes</span></div>
    </div>
    ${ev.tipo === 'aberto' ? `
      <div class="cartao">
        <div class="linha entre">
          <div style="flex:1;min-width:240px">
            <h3>Link de inscrição</h3>
            <code class="link">${esc(link)}</code>
            <div class="linha" style="margin-top:10px">
              <button class="botao claro mini" id="copiar">Copiar link</button>
              ${organiza() ? `<button class="botao claro mini" id="alternar">${ev.inscricoes_abertas ? 'Encerrar inscrições' : 'Reabrir inscrições'}</button>` : ''}
              <span class="selo ${ev.inscricoes_abertas ? 'verde' : 'vermelho'}">${ev.inscricoes_abertas ? 'Inscrições abertas' : 'Inscrições encerradas'}</span>
            </div>
          </div>
          <img src="/api/qr?texto=${encodeURIComponent(link)}" alt="QR Code do link de inscrição" width="120" height="120">
        </div>
      </div>` : ''}
    ${organiza() ? `
      <div class="cartao linha" style="align-items:flex-end">
        <label style="flex:1;min-width:220px;margin:0">Parceiro do evento (logo e cores)
          <select id="parceiro">${opcoesParceiro(parceiros, ev.parceiro_id)}</select>
        </label>
        ${ev.tipo === 'ingresso' ? `
          <label style="margin:0;width:230px">Ingressos de associado por associação
            <input type="text" id="cota" inputmode="numeric" value="${ev.cota_associado}">
          </label>
          <button class="botao claro" id="salvar-cota">Salvar cota</button>` : ''}
        <a class="pequeno" href="#/parceiros">Cadastrar parceiros</a>
      </div>` : ''}
    ${organiza() ? cartaoLembrete(ev) : ''}
    ${comunicacaoCompleta() ? '<div id="comunicacao"></div>' : ''}
    <div class="abas">
      <button data-aba="lista" class="ativo">${ev.tipo === 'ingresso' ? 'Ingressos' : 'Inscritos'}</button>
      ${ev.tipo === 'ingresso' && gestor() ? '<button data-aba="venda">Emitir ingresso</button>' : ''}
      <button data-aba="programa">Programação</button>
      ${organiza() ? '<button data-aba="pos">Depois do evento</button><button data-aba="avaliacoes">Avaliações</button>' : ''}
      ${financas() ? '<button data-aba="financeiro">Custos e patrocínio</button>' : ''}
    </div>
    <div id="aba"></div>
    ${gestor() ? zonaDeExclusao('evento') : ''}`;
  $('#excluir')?.addEventListener('click', () => formExcluir('eventos', ev.id, 'evento', '#/eventos'));

  $('#copiar')?.addEventListener('click', async (e) => {
    await navigator.clipboard.writeText(link);
    e.target.textContent = 'Copiado!';
  });
  $('#alternar')?.addEventListener('click', async () => {
    await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { inscricoes_abertas: !ev.inscricoes_abertas } });
    telaEvento(id);
  });
  $('#parceiro')?.addEventListener('change', async (e) => {
    await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { parceiro_id: e.target.value || null } });
  });
  $('#salvar-cota')?.addEventListener('click', async (e) => {
    const r = await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { cota_associado: $('#cota').value } });
    ev.cota_associado = r.cota_associado;
    $('#cota').value = r.cota_associado;
    e.target.textContent = 'Cota salva';
  });
  $('#editar-evento')?.addEventListener('click', () => formEditar(ev));
  const formLembrete = $('#f-lembrete');
  if (formLembrete) {
    aoEnviar(formLembrete, async (d) => {
      await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { lembrete_em: d.lembrete_em || null } });
      await telaEvento(id);
      const salvo = $('#lembrete-salvo');
      if (salvo) salvo.hidden = false;
    });
  }
  const abas = {
    lista: () => abaLista(ev), venda: () => abaVenda(ev), pos: () => abaPosEvento(ev),
    // A portaria e o financeiro veem a programação; quem organiza altera.
    programa: () => (organiza() ? abaProgramacao($('#aba'), ev) : programacaoSimples(ev)),
    avaliacoes: () => abaAvaliacoes($('#aba'), ev),
    financeiro: async () => {
      await abaFinanceiro($('#aba'), ev);
      // Quem só cuida das finanças não abre "Depois do evento": a prestação de contas vem para cá.
      if (!organiza()) {
        $('#aba').insertAdjacentHTML('beforeend', `<div class="cartao"><h2>Prestação de contas</h2>
          <a class="botao" href="/api/eventos/${ev.id}/prestacao-contas.pdf" target="_blank" rel="noopener">Gerar PDF</a></div>`);
      }
    },
  };
  for (const b of tela.querySelectorAll('.abas button')) {
    b.addEventListener('click', () => {
      tela.querySelectorAll('.abas button').forEach((x) => x.classList.toggle('ativo', x === b));
      abas[b.dataset.aba]();
    });
  }
  if (comunicacaoCompleta()) cartaoComunicacao(ev);
  abaLista(ev);
}

async function programacaoSimples(ev) {
  const d = await api(`/api/eventos/${ev.id}/programacao`);
  $('#aba').innerHTML = `<div class="cartao">${d.itens.length
    ? `<ul class="lista-simples">${d.itens.map((i) => `<li><span><b>${esc(i.titulo)}</b><br><span class="pequeno suave">${esc([i.palestrante, i.apresentacao].filter(Boolean).join(' · '))}</span></span><span>${esc([i.inicio, i.fim].filter(Boolean).join(' – '))}</span></li>`).join('')}</ul>`
    : '<p class="suave" style="margin:0">Programação ainda não cadastrada.</p>'}</div>`;
}

// Excluir evento ou votação: fica no fim da página, longe dos botões do dia a dia.
const zonaDeExclusao = (o) => `
  <div class="zona-excluir"><span class="pequeno suave">Criou só para testar ou não vai usar?</span>
    <button type="button" class="botao perigo mini" id="excluir">Excluir ${o}</button></div>`;

async function formExcluir(caminho, id, o, voltar) {
  const d = await api(`/api/${caminho}/${id}/exclusao`);
  abrirJanela(`
    <form id="f-excluir">
      <h2>Excluir ${o}</h2>
      <div class="aviso erro">Não tem volta. ${d.conteudo.length ? `Vai junto: <b>${esc(d.conteudo.join(', '))}</b>.` : 'Não há registros dentro.'}
        ${d.situacao === 'aberta' ? ' A votação está <b>aberta</b>.' : ''}${d.lacrada ? ' O resultado está <b>lacrado</b>.' : ''}</div>
      <p class="pequeno suave">Para confirmar, escreva o nome: <b>${esc(d.nome)}</b></p>
      <label>Nome <input type="text" name="nome" autocomplete="off" autocapitalize="none" spellcheck="false" required></label>
      <div class="aviso erro aviso-form" hidden></div>
      <div class="linha"><button class="botao perigo" type="submit" disabled>Excluir de vez</button>
        <button class="botao claro" type="button" onclick="this.closest('dialog').close()">Cancelar</button></div>
    </form>`);
  const form = $('#f-excluir');
  const botao = form.querySelector('button[type=submit]');
  const igual = (a, b) => a.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR') === b.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  form.nome.addEventListener('input', () => { botao.disabled = !igual(form.nome.value, d.nome); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    botao.disabled = true;
    try {
      await api(`/api/${caminho}/${id}`, { method: 'DELETE', body: { nome: form.nome.value } });
      janela.close();
      location.hash = voltar;
    } catch (x) {
      const aviso = form.querySelector('.aviso-form');
      aviso.textContent = x.message;
      aviso.hidden = false;
      botao.disabled = false;
    }
  });
}

// Muda os dados principais do evento.
function formEditar(ev) {
  abrirJanela(`
    <form id="f-editar">
      <h2>Editar evento</h2>
      <label>Nome do evento <input type="text" name="nome" value="${esc(ev.nome)}" required></label>
      <div class="grade">
        <label>Data e hora <input type="datetime-local" name="quando" value="${esc(ev.quando || '')}"></label>
        <label>Local <input type="text" name="local" value="${esc(ev.local || '')}"></label>
      </div>
      <div class="grade">
        <label>Horas de palestra <input type="text" name="carga_horaria" inputmode="decimal" value="${esc(String(ev.carga_horaria ? Number(ev.carga_horaria) : '').replace('.', ','))}"></label>
        <label>Vagas <input type="text" name="vagas" inputmode="numeric" placeholder="Sem limite" value="${esc(ev.vagas || '')}"></label>
      </div>
      <label>Descrição <textarea name="descricao" rows="2">${esc(ev.descricao || '')}</textarea></label>
      <p class="pequeno suave">Se a data mudar, o lembrete volta para a véspera às 9h. Quem já recebeu o convite não é avisado sozinho.</p>
      <div class="aviso erro aviso-form" hidden></div>
      <div class="linha"><button class="botao" type="submit">Salvar</button>
        <button class="botao claro" type="button" onclick="this.closest('dialog').close()">Cancelar</button></div>
    </form>`);
  aoEnviar($('#f-editar'), async (d) => {
    await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: d });
    janela.close();
    telaEvento(ev.id);
  });
}

// Véspera do evento às 9h, no formato do campo de data e hora.
function vesperaDe(quando) {
  const dia = /^\d{4}-\d{2}-\d{2}/.exec(quando || '')?.[0];
  if (!dia) return '';
  return `${new Date(Date.parse(`${dia}T12:00:00Z`) - 864e5).toISOString().slice(0, 10)}T09:00`;
}

// Dia e hora em que sai o lembrete de presença deste evento.
function cartaoLembrete(ev) {
  if (!ev.lembrete) return '';
  return `
    <form class="cartao" id="f-lembrete">
      <h3 style="margin-bottom:6px">Lembrete de presença</h3>
      <div class="linha" style="align-items:flex-end">
        <label style="flex:1;min-width:220px;margin:0">Enviar em
          <input type="datetime-local" name="lembrete_em" value="${esc(ev.lembrete)}" max="${esc(ev.quando)}" required>
        </label>
        <button class="botao claro" type="submit">Salvar</button>
        <span class="selo verde" id="lembrete-salvo" hidden>Salvo</span>
      </div>
      <p class="pequeno suave" style="margin:8px 0 0">${ev.lembrete_em ? 'Data escolhida pela organização.' : 'Sem escolha: sai na véspera às 9h.'}
        Vai por e-mail e WhatsApp a quem se inscreveu até esse horário.</p>
      <div class="aviso erro aviso-form" hidden></div>
    </form>`;
}

// Situação dos e-mails do evento e envio de aviso para o celular dos participantes.
async function cartaoComunicacao(ev) {
  const e = await api(`/api/eventos/${ev.id}/emails`);
  const lugar = $('#comunicacao');
  if (!lugar) return;
  lugar.innerHTML = `
    <div class="cartao">
      <div class="linha entre">
        <div style="flex:1;min-width:220px">
          <h3 style="margin-bottom:6px">Comunicação com os inscritos</h3>
          <div class="linha" style="gap:6px">
            ${e.ligado ? `<span class="selo verde">${e.enviados} enviados</span>${e.pendentes ? `<span class="selo ouro">${e.pendentes} na fila</span>` : ''}${e.erros ? `<span class="selo vermelho">${e.erros} com erro</span>` : ''}`
              : '<span class="selo vermelho">Envio não configurado</span>'}
            ${e.sem_email ? `<span class="selo">${e.sem_email} sem e-mail</span>` : ''}
          </div>
          <div class="pequeno suave" style="margin-top:6px">${e.ligado ? 'Confirmação na inscrição e lembrete no dia marcado acima.' : 'Falta informar a chave do Resend, o remetente e o endereço do painel no servidor.'}
            ${e.ultimo_erro ? `<br>Último erro: ${esc(e.ultimo_erro)}` : ''}</div>
        </div>
        <div class="linha">
          <a class="botao mini" href="#/comunicacao/${ev.id}">Régua, textos e registro</a>
          <button class="botao claro mini" id="enviar-aviso">Enviar aviso no celular</button>
        </div>
      </div>
    </div>`;
  $('#enviar-aviso').addEventListener('click', () => formAviso(ev));
}

// Mostra como cada e-mail vai chegar, com dados de exemplo.
function verEmails(ev, inicial, ligado) {
  abrirJanela(`
    <div class="linha entre" style="margin-bottom:12px"><h2 style="margin:0">Como o e-mail chega</h2><button class="botao claro mini" id="fechar-modelos">Fechar</button></div>
    <div id="previa-janela"></div>`);
  janela.classList.add('larga');
  janela.addEventListener('close', () => janela.classList.remove('larga'), { once: true });
  $('#fechar-modelos').addEventListener('click', () => janela.close());
  previaDeEmail($('#previa-janela'), ev, inicial, ligado);
}

// Depois do evento: documentos da apresentação, certificado e agradecimento a quem esteve presente.
const tamanho = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1).replace('.', ',')} MB`);
const SUBIR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V5M7.500 9.500L12 5l4.500 4.500"/><path d="M4.500 15v2.500A2.500 2.500 0 0 0 7 20h10a2.500 2.500 0 0 0 2.500-2.500V15"/></svg>';

async function abaPosEvento(ev) {
  const d = await api(`/api/eventos/${ev.id}/agradecimento`);
  const aba = $('#aba');
  if (!aba || !tela.querySelector('.abas [data-aba="pos"].ativo')) return;
  const c = d.config;
  const total = d.materiais.reduce((s, m) => s + m.tamanho, 0);
  const presentes = d.presentes_com_email + d.presentes_sem_email;
  const aEnviar = d.a_enviar + d.erros;
  // Evento grande no servidor em nuvem: os certificados saem em partes.
  const partes = d.certificados_por_parte && presentes > d.certificados_por_parte ? Math.ceil(presentes / d.certificados_por_parte) : 0;
  aba.innerHTML = `${financas() ? `
    <div class="cartao">
      <h2>Prestação de contas</h2>
      <p class="suave">Um PDF com a lista de presença (nome e CPF)${partes ? ' e a avaliação' : ', a avaliação e os certificados'}.</p>
      ${partes ? '' : '<label class="marcar"><input type="checkbox" id="com-certificados"><span>Anexar os certificados</span></label>'}
      <button class="botao" type="button" data-pdf="prestacao-contas.pdf" ${presentes ? '' : 'disabled'}>Gerar PDF</button>
      ${presentes ? '' : '<p class="pequeno suave" style="margin-bottom:0">Disponível depois da primeira presença confirmada.</p>'}
    </div>` : ''}
    <div class="cartao">
      <h2>Documentos da apresentação</h2>
      <p class="suave">O que for anexado aqui segue no e-mail de agradecimento.</p>
      <label class="soltar" id="soltar">${SUBIR}<b>Arraste os arquivos ou toque para escolher</b>
        <span class="pequeno suave">PDF, PowerPoint, Keynote, Word, Excel ou imagem · até 25 MB cada</span>
        <input type="file" id="material" multiple accept=".pdf,.ppt,.pptx,.key,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png" hidden></label>
      <div id="res-material"></div>
      ${d.materiais.map((m) => {
        const ext = m.nome.split('.').pop().toUpperCase().slice(0, 4);
        return `<div class="arquivo"><span class="extensao" data-ext="${esc(ext)}">${esc(ext)}</span>
          <div class="info"><a href="/api/materiais/${m.id}">${esc(m.nome)}</a><span class="suave pequeno">${tamanho(m.tamanho)}</span></div>
          <button type="button" class="botao perigo mini" data-tirar="${m.id}">Remover</button></div>`;
      }).join('')}
      ${total ? `<p class="pequeno suave" style="margin:10px 0 0">${total <= d.anexo_maximo ? 'Os arquivos vão anexados ao e-mail e também como link.' : `Somam ${tamanho(total)}: acima de ${tamanho(d.anexo_maximo)} o e-mail leva só os botões para baixar.`}</p>` : ''}
    </div>
    <form id="f-agradecimento">
      <div class="cartao">
        <h2>Certificado de participação</h2>
        <label class="marcar"><input type="checkbox" name="certificado" ${c.certificado ? 'checked' : ''}><span>Enviar o certificado em PDF junto com o agradecimento</span></label>
        <label style="max-width:220px">Carga horária <span class="opcional">(horas)</span><input type="text" name="horas" inputmode="numeric" value="${c.horas || ''}"></label>
        ${[['', 'Primeira assinatura'], ['2', 'Segunda assinatura']].map(([n, titulo]) => `
          <fieldset class="assinatura">
            <legend>${titulo}${n ? ' <span class="opcional">(opcional)</span>' : ''}</legend>
            <div class="grade">
              <label>Escolher da diretoria
                <select data-assina="${n}"><option value="">Outra pessoa (digitar)</option>
                  ${d.diretoria.map((g) => `<optgroup label="${esc(g.grupo)}">${g.pessoas.map((x) =>
                    `<option value="${esc(x.nome)}" data-cargo="${esc(x.cargo)}" ${x.nome === c[`assinante${n}`] ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</optgroup>`).join('')}
                </select></label>
              <label>Nome <input type="text" name="assinante${n}" maxlength="80" value="${esc(c[`assinante${n}`])}"></label>
              <label>Cargo <input type="text" name="cargo${n}" maxlength="80" value="${esc(c[`cargo${n}`])}"></label>
            </div>
          </fieldset>`).join('')}
        <div class="linha">
          <button class="botao claro" type="button" data-pdf="certificado-previa">Ver modelo em PDF</button>
          ${partes
            ? Array.from({ length: partes }, (_, i) => `<button class="botao claro" type="button" data-pdf="certificados.pdf?parte=${i + 1}">Certificados ${i + 1} de ${partes}</button>`).join('')
            : `<button class="botao claro" type="button" data-pdf="certificados.pdf" ${presentes ? '' : 'disabled'}>Gerar PDF dos ${presentes} presente(s)</button>`}
        </div>
      </div>
      <div class="cartao">
        <div class="linha entre"><h2 style="margin:0">E-mail de agradecimento</h2>
          <span class="linha" style="gap:6px">${d.enviados ? `<span class="selo verde">${d.enviados} enviados</span>` : ''}${d.pendentes ? `<span class="selo ouro">${d.pendentes} na fila</span>` : ''}${d.erros ? `<span class="selo vermelho">${d.erros} com erro</span>` : ''}</span></div>
        <label style="margin-top:14px">Assunto <input type="text" name="assunto" maxlength="120" value="${esc(c.assunto)}" placeholder="Obrigado pela presença: ${esc(ev.nome)}"></label>
        <label>Mensagem <textarea name="mensagem" rows="5" maxlength="2000" placeholder="Foi uma alegria ter você no evento ${esc(ev.nome)}. Obrigado por participar!">${esc(c.mensagem)}</textarea></label>
        <div class="aviso erro aviso-form" hidden></div>
        <div id="res-agradecimento"></div>
        <div class="linha">
          <button class="botao claro" type="submit">Salvar</button>
          <button class="botao claro" type="button" id="ver-agradecimento">Ver como o e-mail fica</button>
          ${gestor() ? `<button class="botao" type="button" id="enviar-agradecimento" ${d.ligado && aEnviar ? '' : 'disabled'}>Enviar para ${aEnviar} presente(s)</button>` : ''}
        </div>
        <p class="pequeno suave" style="margin-bottom:0">${d.ligado ? 'Vai só para quem confirmou presença; cada pessoa recebe uma vez.' : 'O envio de e-mail ainda não está configurado no servidor.'}${d.presentes_sem_email ? ` ${d.presentes_sem_email} presente(s) sem e-mail.` : ''}</p>
      </div>
    </form>`;
  const form = $('#f-agradecimento');
  const erro = (x) => { $('#res-agradecimento').innerHTML = erroHtml(x); };
  const salvar = () => api(`/api/eventos/${ev.id}/agradecimento`, { method: 'PUT', body: { ...dadosForm(form), certificado: form.certificado.checked } });
  aoEnviar(form, async () => { await salvar(); $('#res-agradecimento').innerHTML = '<div class="aviso ok">Salvo.</div>'; });
  // Escolher alguém da diretoria preenche nome e cargo.
  aba.querySelectorAll('[data-assina]').forEach((s) => s.addEventListener('change', () => {
    const n = s.dataset.assina;
    form.elements[`assinante${n}`].value = s.value;
    form.elements[`cargo${n}`].value = s.selectedOptions[0].dataset.cargo || '';
  }));

  // PDF: salva o que está na tela e abre em outra guia (a guia é aberta no próprio toque).
  aba.querySelectorAll('[data-pdf]').forEach((b) => b.addEventListener('click', async () => {
    const guia = window.open('', '_blank');
    const anexos = b.dataset.pdf === 'prestacao-contas.pdf' && $('#com-certificados')?.checked ? '?certificados=1' : '';
    const endereco = `/api/eventos/${ev.id}/${b.dataset.pdf}${anexos}`;
    try { await salvar(); if (guia) guia.location = endereco; else location.href = endereco; } catch (x) { guia?.close(); erro(x); }
  }));
  $('#ver-agradecimento').addEventListener('click', async () => {
    try { await salvar(); verEmails(ev, 'agradecimento', d.ligado); } catch (x) { erro(x); }
  });

  const anexar = async (arquivos) => {
    const aviso = $('#res-material');
    try {
      await salvar();
      for (const [i, f] of [...arquivos].entries()) {
        aviso.innerHTML = `<div class="aviso atencao">Enviando ${i + 1} de ${arquivos.length}: ${esc(f.name)}</div>`;
        await api(`/api/eventos/${ev.id}/materiais?nome=${encodeURIComponent(f.name)}`, { raw: f });
      }
      await abaPosEvento(ev);
    } catch (x) {
      await abaPosEvento(ev);
      $('#res-material').innerHTML = erroHtml(x);
    }
  };
  $('#material').addEventListener('change', (e) => { if (e.target.files.length) anexar(e.target.files); });
  const soltar = $('#soltar');
  for (const nome of ['dragenter', 'dragover']) soltar.addEventListener(nome, (e) => { e.preventDefault(); soltar.classList.add('em-cima'); });
  soltar.addEventListener('dragleave', () => soltar.classList.remove('em-cima'));
  soltar.addEventListener('drop', (e) => {
    e.preventDefault();
    soltar.classList.remove('em-cima');
    if (e.dataTransfer.files.length) anexar(e.dataTransfer.files);
  });
  aba.querySelectorAll('[data-tirar]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Remover este arquivo?')) return;
    try { await salvar(); await api(`/api/materiais/${b.dataset.tirar}`, { method: 'DELETE' }); await abaPosEvento(ev); } catch (x) { erro(x); }
  }));
  $('#enviar-agradecimento')?.addEventListener('click', async () => {
    if (!confirm(`Enviar o agradecimento para ${aEnviar} presente(s)? Confira os documentos e a mensagem antes.`)) return;
    try { await salvar(); await api(`/api/eventos/${ev.id}/agradecimento/enviar`, { method: 'POST' }); await abaPosEvento(ev); } catch (x) { erro(x); }
  });
}

function seloAssociado(p) {
  if (p.categoria === 'associado') {
    if (!p.associacao_ativa) return '<span class="selo vermelho">Associação fora da lista</span>';
    return p.acompanhante ? '<span class="selo ouro">Acompanhante</span>' : '<span class="selo ouro">Associado</span>';
  }
  if (p.categoria === 'nao_associado') return '<span class="selo">Preço cheio</span>';
  return p.associado_hoje ? '<span class="selo ouro">Associado</span>' : '<span class="selo">Não associado</span>';
}

// Por onde a presença foi confirmada.
const VIA = { portaria: 'recepção', entrada: 'QR da entrada', inscricao: 'inscrição no local' };

async function abaLista(ev) {
  const aba = $('#aba');
  aba.innerHTML = `
    <div class="linha" style="margin-bottom:12px">
      <input type="search" id="busca" placeholder="Buscar por nome, empresa ou CPF" style="flex:1;min-width:220px;margin:0">
      ${organiza() ? `<a class="botao claro" href="/api/eventos/${ev.id}/lista-presenca.pdf" target="_blank" rel="noopener">Lista para assinar</a>
      ${gestor() ? `<a class="botao claro" href="/api/eventos/${ev.id}/exportar.csv">Baixar planilha</a>` : ''}` : ''}
    </div>
    <div class="cartao rolagem" style="padding:6px 10px"><table>
      <thead><tr><th>Nome</th><th>CPF</th><th>Empresa</th><th>${ev.tipo === 'ingresso' ? 'Ingresso' : 'Associado'}</th>${ev.tipo === 'ingresso' ? '<th>Cota de</th><th>Selfie</th>' : ''}<th>Presença</th><th>WhatsApp</th></tr></thead>
      <tbody id="linhas"></tbody>
    </table></div>`;
  const carregar = async () => {
    const lista = await api(`/api/eventos/${ev.id}/participantes?busca=${encodeURIComponent($('#busca').value)}`);
    $('#linhas').innerHTML = lista.length
      ? lista.map((p) => `
        <tr class="clicavel ${p.status === 'cancelado' ? 'cancelado' : ''}" data-id="${p.id}">
          <td><b>${esc(p.nome)}</b></td>
          <td>${esc(fmtCpf(p.cpf))}</td>
          <td>${esc(p.empresa || '')}${p.perfil === 'parceiro' ? ' <span class="selo azul">Seguradora/parceiro</span>' : ''}</td>
          <td>${seloAssociado(p)}</td>
          ${ev.tipo === 'ingresso' ? `<td>${esc(p.associacao_nome || '')}</td><td>${p.tem_foto ? '<span class="selo verde">Enviada</span>' : '<span class="selo vermelho">Pendente</span>'}</td>` : ''}
          <td>${p.status === 'cancelado' ? 'Cancelado' : p.status === 'espera' ? '<span class="selo ouro">Lista de espera</span>' : p.checkin_em ? `<span class="selo verde">${esc(fmtHora(p.checkin_em))}</span>${VIA[p.checkin_via] ? ` <span class="suave pequeno">${VIA[p.checkin_via]}</span>` : ''}` : '<span class="suave">—</span>'}</td>
          <td>${p.status !== 'ativo' ? '' : `<button class="botao claro mini" data-copiar-msg="${p.id}">Copiar mensagem</button>`}</td>
        </tr>`).join('')
      : '<tr><td colspan="8" class="suave">Ninguém por aqui ainda.</td></tr>';
  };
  let espera;
  $('#busca').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(carregar, 250); });
  $('#linhas').addEventListener('click', (e) => {
    const msg = e.target.closest('[data-copiar-msg]');
    if (msg) return copiarMensagem(msg, msg.dataset.copiarMsg);
    const tr = e.target.closest('tr[data-id]');
    if (tr) fichaParticipante(tr.dataset.id, ev, carregar);
  });
  await carregar();
}

const camposPessoa = (prefixo = '', perfil = 'corretor') => `
  <div class="grade">
    <label>Perfil
      <select name="${prefixo}perfil">
        <option value="corretor" ${perfil === 'parceiro' ? '' : 'selected'}>Corretor ou equipe de corretora</option>
        <option value="parceiro" ${perfil === 'parceiro' ? 'selected' : ''}>Seguradora ou parceiro</option>
      </select>
    </label>
    <label>Nome completo <input type="text" name="${prefixo}nome" required></label>
    <label>CPF <input type="text" name="${prefixo}cpf" inputmode="numeric" data-mascara="cpf" required></label>
    <label>Celular com DDD <input type="tel" name="${prefixo}telefone" inputmode="numeric" data-mascara="tel" required></label>
    <label>E-mail <input type="email" name="${prefixo}email" required></label>
    <label>CNPJ da empresa <span class="opcional">(opcional, preenche o nome)</span><input type="text" name="${prefixo}cnpj" inputmode="numeric" data-mascara="cnpj" data-preenche="${prefixo}empresa"></label>
    <label>Corretora ou empresa <input type="text" name="${prefixo}empresa" minlength="2" required></label>
  </div>`;
const pessoaDe = (d, prefixo = '') => ({
  nome: d[`${prefixo}nome`], cpf: d[`${prefixo}cpf`], telefone: d[`${prefixo}telefone`],
  email: d[`${prefixo}email`], empresa: d[`${prefixo}empresa`], cnpj: d[`${prefixo}cnpj`], perfil: d[`${prefixo}perfil`],
});
// Categoria do ingresso e, no preço de associado, de qual associação (CPF ou CNPJ) sai a cota.
const seletorCategoria = (atual, p = {}) => `
  <label>Categoria do ingresso
    <select name="categoria" required>
      <option value="associado" ${atual === 'associado' ? 'selected' : ''}>Preço de associado (usa a cota da associação)</option>
      <option value="nao_associado" ${atual === 'nao_associado' ? 'selected' : ''}>Não associado (preço cheio)</option>
    </select>
  </label>
  <div id="bloco-assoc">
    <label>CPF ou CNPJ do associado dono da cota
      <input type="text" name="associacao" inputmode="numeric" data-mascara="doc" value="${esc(fmtDoc(p.associacao_doc || ''))}">
    </label>
    <div id="situacao-cota" class="pequeno suave" style="margin:-6px 0 12px"></div>
    <label class="marcar"><input type="radio" name="vinculo" value="proprio" ${p.acompanhante === false ? 'checked' : ''}><span>O titular é o próprio associado (ou o representante da corretora)</span></label>
    <label class="marcar"><input type="radio" name="vinculo" value="acompanhante" ${p.acompanhante === false ? '' : 'checked'}><span>O titular é acompanhante do associado</span></label>
  </div>`;

function ligarCategoria(form, ev, ignorarId = 0) {
  const bloco = form.querySelector('#bloco-assoc');
  const situacao = form.querySelector('#situacao-cota');
  const alternar = () => { bloco.hidden = form.categoria.value !== 'associado'; };
  form.categoria.addEventListener('change', alternar);
  alternar();
  const consultar = async () => {
    const doc = form.associacao.value.replace(/\D/g, '');
    if (doc.length !== 11 && doc.length !== 14) { situacao.textContent = ''; return; }
    try {
      const c = await api(`/api/eventos/${ev.id}/cota?doc=${doc}&ignorar=${ignorarId}`);
      situacao.innerHTML = c.associado
        ? `<b>${esc(c.nome)}</b>: ${c.usados} de ${c.cota} ingressos usados neste evento${c.tem_proprio ? ' (já tem o ingresso do próprio associado)' : ''}.`
        : '<b style="color:var(--vermelho)">Este documento não está na lista de associados.</b>';
    } catch { situacao.textContent = ''; }
  };
  form.associacao.addEventListener('input', consultar);
  consultar();
}
const vinculoDe = (d) => ({ categoria: d.categoria, associacao: d.associacao, acompanhante: d.vinculo !== 'proprio' });

function abaVenda(ev) {
  const aba = $('#aba');
  aba.innerHTML = `
    <form class="cartao" id="f-venda">
      <h2>Quem vai ao evento (titular do ingresso)</h2>
      ${camposPessoa('t_')}
      ${seletorCategoria('associado', { acompanhante: false })}
      <h2 style="margin-top:12px">Quem comprou</h2>
      <label class="marcar"><input type="checkbox" id="mesmo" checked><span>O comprador é o próprio titular</span></label>
      <div class="grade" id="comprador" hidden>
        <label>Nome do comprador <input type="text" name="c_nome"></label>
        <label>CPF do comprador <span class="opcional">(opcional)</span><input type="text" name="c_cpf" inputmode="numeric" data-mascara="cpf"></label>
        <label>Celular do comprador <span class="opcional">(opcional)</span><input type="tel" name="c_telefone" inputmode="numeric" data-mascara="tel"></label>
      </div>
      <div class="aviso erro aviso-form" hidden></div>
      <button class="botao" type="submit">Emitir ingresso</button>
    </form>
    <div id="emitido"></div>`;
  mascaras(aba);
  ligarCategoria($('#f-venda'), ev);
  // Atalho: ao digitar o CPF do titular, ele vira a associação sugerida.
  $('#f-venda').t_cpf.addEventListener('change', (e) => {
    const f = $('#f-venda');
    if (!f.associacao.value) { f.associacao.value = e.target.value; f.associacao.dispatchEvent(new Event('input')); }
  });
  $('#mesmo').addEventListener('change', (e) => { $('#comprador').hidden = e.target.checked; });
  aoEnviar($('#f-venda'), async (d) => {
    const titular = pessoaDe(d, 't_');
    const comprador = $('#mesmo').checked
      ? { nome: titular.nome, cpf: titular.cpf, telefone: titular.telefone }
      : { nome: d.c_nome, cpf: d.c_cpf, telefone: d.c_telefone };
    const r = await api(`/api/eventos/${ev.id}/ingressos`, { body: { titular, comprador, ...vinculoDe(d) } });
    const convite = `${location.origin}/i/${r.participante.token}`;
    const msg = await api(`/api/participantes/${r.participante.id}/mensagem`);
    $('#f-venda').reset();
    $('#comprador').hidden = true;
    $('#bloco-assoc').hidden = false;
    $('#situacao-cota').textContent = '';
    $('#emitido').innerHTML = `
      <div class="cartao">
        <div class="aviso ok">Ingresso emitido para ${esc(r.participante.nome)}.</div>
        <p>Envie o convite ao titular. Ele abre o link, tira a selfie e recebe o QR Code.</p>
        <code class="link">${esc(convite)}</code>
        <div class="linha" style="margin-top:12px">
          <a class="botao" href="${esc(msg.link)}" target="_blank" rel="noopener">Abrir no WhatsApp</a>
          <button class="botao claro" id="copiar-msg">Copiar mensagem</button>
          <button class="botao claro" id="copiar-convite">Copiar link</button>
        </div>
      </div>`;
    $('#copiar-msg').addEventListener('click', (e) => copiarMensagem(e.currentTarget, r.participante.id));
    $('#copiar-convite').addEventListener('click', async (e) => {
      await navigator.clipboard.writeText(convite);
      e.target.textContent = 'Copiado!';
    });
  });
}

// Ficha completa de um participante, com as ações da equipe.
async function fichaParticipante(id, ev, aoMudar) {
  const f = await api(`/api/participantes/${id}`);
  const p = f.participante;
  const ingresso = ev.tipo === 'ingresso';
  const convite = `${location.origin}/i/${p.token}`;
  const acao = (rotulo, nome, classe = 'claro') => `<button class="botao ${classe} mini" data-acao="${nome}">${rotulo}</button>`;
  abrirJanela(`
    <div class="linha" style="align-items:flex-start;flex-wrap:nowrap">
      ${ingresso ? (p.foto ? `<img class="foto" src="${esc(p.foto)}" alt="Selfie do titular">` : '<div class="foto vazia">Selfie pendente</div>') : ''}
      <div style="min-width:0">
        <h2 style="margin-bottom:6px">${esc(p.nome)}</h2>
        <div class="linha" style="gap:6px;margin-bottom:10px">${seloAssociado(p)}
          ${p.status === 'cancelado' ? '<span class="selo vermelho">Cancelado</span>' : p.status === 'espera' ? '<span class="selo ouro">Lista de espera</span>' : p.checkin_em ? `<span class="selo verde">Presente desde ${esc(fmtHora(p.checkin_em))}</span>` : '<span class="selo">Ainda não entrou</span>'}
        </div>
        <dl class="dados">
          <dt>CPF</dt><dd>${esc(fmtCpf(p.cpf))}</dd>
          <dt>Celular</dt><dd>${esc(fmtTel(p.telefone))}</dd>
          ${p.email ? `<dt>E-mail</dt><dd>${esc(p.email)}</dd>` : ''}
          <dt>Perfil</dt><dd>${p.perfil === 'parceiro' ? 'Seguradora ou parceiro' : 'Corretor'}</dd>
          ${p.empresa ? `<dt>${p.perfil === 'parceiro' ? 'Empresa' : 'Corretora'}</dt><dd>${esc(p.empresa)}</dd>` : ''}
          ${p.cnpj ? `<dt>CNPJ</dt><dd>${esc(fmtDoc(p.cnpj))}</dd>` : ''}
          ${p.associacao_doc ? `<dt>Cota de</dt><dd>${esc(p.associacao_nome || 'fora da lista')} · ${esc(fmtDoc(p.associacao_doc))} · ${p.acompanhante ? 'acompanhante' : 'o próprio'}</dd>` : ''}
          ${ingresso ? `<dt>Comprador</dt><dd>${esc(p.comprador_nome || '')}${p.comprador_cpf ? ` · ${esc(fmtCpf(p.comprador_cpf))}` : ''}</dd>` : ''}
        </dl>
      </div>
    </div>
    ${f.alertas.map((a) => `<div class="aviso atencao">${esc(a)}</div>`).join('')}
    ${f.transferencias.length ? `
      <h3 style="margin-top:14px">Histórico de repasses</h3>
      ${f.transferencias.map((t) => `<div class="pequeno">${esc(fmtHora(t.feito_em))}: de <b>${esc(t.de_nome)}</b> para <b>${esc(t.para_nome)}</b>${t.motivo ? ` (${esc(t.motivo)})` : ''}</div>`).join('')}` : ''}
    ${p.status === 'ativo' ? `
      <h3 style="margin-top:14px">Convite</h3>
      <code class="link">${esc(convite)}</code>
      <div class="linha" style="margin-top:10px">
        <a class="botao mini" id="abrir-whats" target="_blank" rel="noopener">Abrir no WhatsApp</a>
        ${acao('Copiar mensagem', 'mensagem')}
        ${acao('Copiar link', 'copiar')}
        ${gestor() && p.email ? acao('Reenviar e-mail', 'email') : ''}
        ${organiza() && p.checkin_em ? `<a class="botao claro mini" href="/api/participantes/${p.id}/certificado" target="_blank" rel="noopener">Certificado em PDF</a>` : ''}
      </div>` : ''}
    <div id="ficha-erro"></div>
    <div class="linha" style="margin-top:18px;border-top:1px solid var(--borda);padding-top:14px">
      ${atende() && p.status === 'ativo' && !p.checkin_em ? acao('Confirmar presença', 'checkin', '') : ''}
      ${gestor() && p.checkin_em ? acao('Desfazer presença', 'desfazer-checkin') : ''}
      ${gestor() ? acao(p.perfil === 'parceiro' ? 'Mudar para corretor' : 'Mudar para seguradora/parceiro', 'perfil') : ''}
      ${gestor() && ingresso && p.status === 'ativo' && !p.checkin_em ? acao('Repassar para outra pessoa', 'transferir') : ''}
      ${gestor() && ingresso && p.foto ? acao('Pedir nova selfie', 'resetar-foto') : ''}
      ${atende() && p.status === 'espera' ? acao('Dar a vaga', 'dar-vaga', '') : ''}
      ${gestor() && p.status !== 'cancelado' ? acao('Cancelar', 'cancelar', 'perigo') : ''}
      <button class="botao claro mini" style="margin-left:auto" onclick="this.closest('dialog').close()">Fechar</button>
    </div>`);

  if (p.status === 'ativo') {
    api(`/api/participantes/${p.id}/mensagem`).then((m) => { const el = $('#abrir-whats'); if (el) el.href = m.link; }).catch(() => {});
  }
  dentro.querySelectorAll('[data-acao]').forEach((b) => b.addEventListener('click', async () => {
    const a = b.dataset.acao;
    if (a === 'mensagem') return copiarMensagem(b, p.id);
    if (a === 'copiar') { await navigator.clipboard.writeText(convite); b.textContent = 'Copiado!'; return; }
    if (a === 'transferir') return formRepasse(p, ev, aoMudar);
    if (a === 'perfil') {
      try {
        await api(`/api/participantes/${p.id}/perfil`, { body: { perfil: p.perfil === 'parceiro' ? 'corretor' : 'parceiro' } });
        await aoMudar();
        await fichaParticipante(id, ev, aoMudar);
      } catch (e) { $('#ficha-erro').innerHTML = erroHtml(e); }
      return;
    }
    if (a === 'email') {
      try {
        await api(`/api/participantes/${p.id}/email`, { method: 'POST' });
        b.textContent = 'E-mail na fila';
        b.disabled = true;
      } catch (e) { $('#ficha-erro').innerHTML = erroHtml(e); }
      return;
    }
    if (a === 'cancelar' && !confirm(`Cancelar ${ingresso ? 'o ingresso' : 'a inscrição'} de ${p.nome}? O QR Code deixa de valer.`)) return;
    if (a === 'resetar-foto' && !confirm('Apagar a selfie atual? O titular terá de enviar outra para ver o QR Code.')) return;
    try {
      await api(`/api/participantes/${p.id}/${a}`, { method: 'POST' });
      await aoMudar();
      await fichaParticipante(id, ev, aoMudar);
    } catch (e) {
      $('#ficha-erro').innerHTML = erroHtml(e);
    }
  }));
}

function formRepasse(p, ev, aoMudar) {
  abrirJanela(`
    <form id="f-repasse">
      <h2>Repassar ingresso</h2>
      <p class="suave">De <b>${esc(p.nome)}</b> para um novo titular. O QR Code atual deixa de valer e o novo titular precisa enviar a própria selfie.</p>
      ${camposPessoa('', p.perfil)}
      ${seletorCategoria(p.categoria, { associacao_doc: p.associacao_doc, acompanhante: true })}
      <label>Motivo <span class="opcional">(opcional)</span><input type="text" name="motivo"></label>
      <div class="aviso erro aviso-form" hidden></div>
      <div class="linha"><button class="botao" type="submit">Confirmar repasse</button>
      <button class="botao claro" type="button" id="voltar">Voltar</button></div>
    </form>`);
  $('#voltar').addEventListener('click', () => fichaParticipante(p.id, ev, aoMudar));
  ligarCategoria($('#f-repasse'), ev, p.id);
  aoEnviar($('#f-repasse'), async (d) => {
    await api(`/api/participantes/${p.id}/transferir`, { body: { titular: pessoaDe(d), ...vinculoDe(d), motivo: d.motivo } });
    await aoMudar();
    await fichaParticipante(p.id, ev, aoMudar);
  });
}

// ---------- Associados ----------
async function telaAssociados() {
  tela.innerHTML = `
    <h1>Associados</h1>
    <p class="suave">É esta lista que define quem entra no sorteio exclusivo e quem pode ter ingresso de associado. Vale o CPF do corretor ou o CNPJ da empresa.</p>
    <div class="numeros" style="margin-bottom:16px"><div class="numero"><b id="n-ativos">…</b><span>associados ativos</span></div></div>
    <div class="cartao">
      <h2>Importar planilha</h2>
      <p class="suave pequeno">Arquivo .xlsx ou .csv com uma coluna de CPF ou CNPJ e uma de nome. Uma coluna "Tipo" com "Parceiro" marca os parceiros.</p>
      <input type="file" id="arquivo" accept=".xlsx,.csv,.txt">
      <label class="marcar" style="margin-top:12px"><input type="checkbox" id="substituir" checked>
        <span>Esta planilha é a lista completa: quem não estiver nela deixa de ser associado.</span></label>
      <div id="previa"></div>
    </div>
    <div class="cartao">
      <h2>Incluir um associado</h2>
      <form id="f-assoc" class="linha" style="align-items:flex-end">
        <label style="flex:2;min-width:180px;margin:0">Nome <input type="text" name="nome" required></label>
        <label style="flex:1;min-width:160px;margin:0">CPF ou CNPJ <input type="text" name="documento" inputmode="numeric" data-mascara="doc" data-preenche="nome" required></label>
        <label style="margin:0">Tipo <select name="tipo"><option value="corretor">Corretor</option><option value="parceiro">Parceiro</option></select></label>
        <button class="botao" type="submit">Incluir</button>
      </form>
    </div>
    <input type="search" id="busca" placeholder="Buscar por nome, CPF ou CNPJ">
    <div class="cartao rolagem" style="padding:6px 10px;margin-top:12px"><table>
      <thead><tr><th>Nome</th><th>Documento</th><th>Tipo</th><th></th></tr></thead><tbody id="linhas"></tbody>
    </table></div>`;
  mascaras(tela);
  const carregar = async () => {
    const r = await api(`/api/associados?busca=${encodeURIComponent($('#busca').value)}`);
    $('#n-ativos').textContent = r.ativos;
    $('#linhas').innerHTML = r.linhas.length
      ? r.linhas.map((a) => `<tr><td>${esc(a.nome)}</td><td>${esc(fmtDoc(a.documento))}</td><td>${a.tipo === 'parceiro' ? 'Parceiro' : 'Corretor'}</td>
          <td style="text-align:right"><button class="botao perigo mini" data-remover="${a.id}" data-nome="${esc(a.nome)}">Remover</button></td></tr>`).join('')
        + (r.ativos > r.linhas.length ? `<tr><td colspan="4" class="suave">Mostrando ${r.linhas.length} de ${r.ativos}. Use a busca.</td></tr>` : '')
      : '<tr><td colspan="4" class="suave">Nenhum associado encontrado.</td></tr>';
  };
  let espera;
  $('#busca').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(carregar, 250); });
  $('#linhas').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-remover]');
    if (!b || !confirm(`Remover ${b.dataset.nome} da lista de associados?`)) return;
    await api(`/api/associados/${b.dataset.remover}`, { method: 'DELETE' });
    carregar();
  });
  aoEnviar($('#f-assoc'), async (d) => {
    await api('/api/associados', { body: d });
    $('#f-assoc').reset();
    carregar();
  });

  const enviar = (confirmar) => {
    const f = $('#arquivo').files[0];
    const qs = new URLSearchParams({ arquivo: f.name, substituir: $('#substituir').checked ? '1' : '0', confirmar: confirmar ? '1' : '0' });
    return api(`/api/associados/importar?${qs}`, { raw: f });
  };
  $('#arquivo').addEventListener('change', async () => {
    const previa = $('#previa');
    if (!$('#arquivo').files[0]) return;
    try {
      const r = await enviar(false);
      previa.innerHTML = `
        <div class="aviso ${r.ignoradas ? 'atencao' : 'ok'}">
          Encontrei <b>${r.validos}</b> documentos válidos em ${r.linhas} linhas.
          ${r.ignoradas ? `${r.ignoradas} linha(s) sem CPF/CNPJ válido serão ignoradas.` : ''}
        </div>
        <p class="pequeno suave">Exemplos lidos: ${r.amostra.map((a) => `${esc(a.nome)} (${esc(fmtDoc(a.documento))})`).join('; ')}</p>
        <button class="botao" id="confirmar">Gravar lista de associados</button>`;
      $('#confirmar').addEventListener('click', async (e) => {
        e.target.disabled = true;
        try {
          const g = await enviar(true);
          previa.innerHTML = `<div class="aviso ok">Lista gravada: ${g.validos} associados.</div>`;
          $('#arquivo').value = '';
          carregar();
        } catch (err) { previa.innerHTML = erroHtml(err); }
      });
    } catch (e) { previa.innerHTML = erroHtml(e); }
  });
  await carregar();
}

// ---------- Votações ----------
const SELO_STATUS = { rascunho: '<span class="selo">Rascunho</span>', aberta: '<span class="selo verde">Aberta</span>', encerrada: '<span class="selo vermelho">Encerrada</span>' };

async function telaVotacoes() {
  const lista = await api('/api/votacoes');
  tela.innerHTML = `
    <div class="linha entre" style="margin-bottom:16px">
      <h1 style="margin:0">Votações</h1>
      <button class="botao" id="nova">Nova votação</button>
    </div>
    <p class="suave">Para prêmios como o Bandeirante: os corretores votam pelo celular, a equipe confere o registro de cada eleitor e o painel apura. O voto é secreto.</p>
    ${lista.length ? '' : '<div class="cartao suave">Nenhuma votação ainda.</div>'}
    ${lista.map((v) => `
      <a class="cartao" href="#/votacao/${v.id}" style="display:block;text-decoration:none;color:inherit">
        <div class="linha entre"><h2 style="margin:0">${esc(v.nome)}</h2>
        <div class="linha">${SELO_STATUS[v.status]}${v.lacrada ? '<span class="selo ouro">Lacrada</span>' : ''}<span class="selo">${v.eleitores} votos · ${v.pendentes} a conferir</span></div></div>
      </a>`).join('')}`;
  $('#nova').addEventListener('click', () => {
    abrirJanela(`
      <form id="f-votacao">
        <h2>Nova votação</h2>
        <label>Nome <input type="text" name="nome" placeholder="Ex.: Prêmio Bandeirante 2026" required></label>
        <label>Frase de apoio <span class="opcional">(opcional, aparece no topo da cédula)</span><input type="text" name="descricao"></label>
        <div class="aviso erro aviso-form" hidden></div>
        <div class="linha"><button class="botao" type="submit">Criar</button>
        <button class="botao claro" type="button" onclick="this.closest('dialog').close()">Cancelar</button></div>
      </form>`);
    aoEnviar($('#f-votacao'), async (d) => {
      const v = await api('/api/votacoes', { body: d });
      janela.close();
      location.hash = `#/votacao/${v.id}`;
    });
  });
}

// Texto <-> categorias: linha com "#" abre uma categoria; as demais são indicados ("Nome | detalhe").
const categoriasParaTexto = (cats) => cats.map((k) => `# ${k.nome}\n${k.candidatos.map((c) => c.nome + (c.detalhe ? ` | ${c.detalhe}` : '')).join('\n')}`).join('\n\n');
function textoParaCategorias(txt) {
  const cats = [];
  for (const bruta of txt.split('\n')) {
    const linha = bruta.trim();
    if (!linha) continue;
    if (linha.startsWith('#')) cats.push({ nome: linha.replace(/^#+\s*/, ''), candidatos: [] });
    else if (cats.length) {
      const [nome, ...resto] = linha.split('|');
      cats.at(-1).candidatos.push({ nome: nome.trim(), detalhe: resto.join('|').trim() });
    } else throw new Error('Comece com uma linha de categoria, por exemplo: # Seguradora do Ano');
  }
  return cats;
}

async function telaVotacao(id, abaInicial = 'indicados') {
  const [v, parceiros] = await Promise.all([api(`/api/votacoes/${id}`), api('/api/parceiros')]);
  const link = `${location.origin}/v/${v.slug}`;
  const acoes = {
    rascunho: '<button class="botao" data-status="aberta">Abrir votação</button>',
    aberta: '<button class="botao perigo" data-status="encerrada">Encerrar votação</button>',
    encerrada: v.lacrada ? '' : '<button class="botao claro" data-status="aberta">Reabrir</button><button class="botao" id="lacrar">Lacrar resultado</button>',
  }[v.status];
  tela.innerHTML = `
    <p class="pequeno"><a href="#/votacoes">← Todas as votações</a></p>
    <div class="linha entre">
      <div><h1 style="margin-bottom:6px">${esc(v.nome)}</h1>${SELO_STATUS[v.status]} ${v.lacrada ? '<span class="selo ouro">Lacrada</span>' : ''}</div>
      <div class="linha">${acoes}</div>
    </div>
    <div id="erro-topo"></div>
    <div class="numeros" style="margin:16px 0">
      <div class="numero"><b>${v.eleitores}</b><span>votos recebidos</span></div>
      <div class="numero"><b>${v.pendentes}</b><span>aguardando conferência</span></div>
      <div class="numero"><b>${v.validados}</b><span>validados (contam)</span></div>
      <div class="numero"><b>${v.recusados}</b><span>recusados</span></div>
    </div>
    <div class="cartao">
      <div class="linha entre">
        <div style="flex:1;min-width:240px">
          <h3>Link da votação</h3>
          <code class="link">${esc(link)}</code>
          <div class="linha" style="margin-top:10px;align-items:flex-end">
            <button class="botao claro mini" id="copiar">Copiar link</button>
            <label style="margin:0;min-width:220px">Parceiro (logo e cores)
              <select id="parceiro">${opcoesParceiro(parceiros, v.parceiro_id)}</select></label>
          </div>
        </div>
        <img src="/api/qr?texto=${encodeURIComponent(link)}" alt="QR Code da votação" width="120" height="120">
      </div>
    </div>
    <div class="cartao">
      <h3>Quando a apuração abre</h3>
      <p class="suave pequeno" style="margin:0 0 10px">Antes da data e hora marcadas, o portal não mostra a contagem a ninguém, nem ao administrador. Depois do primeiro voto, a data só pode ser adiada. Sem data, a parcial fica visível para o administrador a qualquer momento.</p>
      <div class="linha" style="align-items:flex-end">
        <label style="margin:0;min-width:220px">Liberar a apuração em (horário de Goiânia)
          <input type="datetime-local" id="apurar-em" value="${esc(v.apurar_em || '')}"></label>
        <button class="botao claro" type="button" id="salvar-apuracao">Salvar data</button>
        <span class="pequeno suave" id="res-apuracao" role="status"></span>
      </div>
    </div>
    <div class="abas">
      <button data-aba="indicados">Categorias e indicados</button>
      <button data-aba="eleitores">Conferir eleitores${v.pendentes ? ` (${v.pendentes})` : ''}</button>
      <button data-aba="resultado">Apuração</button>
    </div>
    <div id="aba"></div>
    ${zonaDeExclusao('votação')}`;
  $('#excluir').addEventListener('click', () => formExcluir('votacoes', v.id, 'votação', '#/votacoes'));
  const erroTopo = (e) => { $('#erro-topo').innerHTML = erroHtml(e); };
  $('#copiar').addEventListener('click', async (e) => { await navigator.clipboard.writeText(link); e.target.textContent = 'Copiado!'; });
  $('#parceiro').addEventListener('change', async (e) => {
    await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { parceiro_id: e.target.value || null } });
  });
  $('#salvar-apuracao').addEventListener('click', async () => {
    const data = $('#apurar-em').value;
    const dizer = (t) => { $('#res-apuracao').textContent = t; };
    if (data && v.eleitores && !confirm(`Travar a apuração até ${fmtQuando(data)}?\n\nComo já há votos, depois de salvar não dá para antecipar nem retirar essa data.`)) return;
    try {
      const r = await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { apurar_em: data } });
      v.apurar_em = r.apurar_em;
      dizer(r.apurar_em ? 'Data salva.' : 'Sem data: a apuração fica liberada.');
      if (tela.querySelector('.abas button.ativo')?.dataset.aba === 'resultado') abas.resultado();
    } catch (e) { $('#apurar-em').value = v.apurar_em || ''; dizer(e.message); }
  });
  tela.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { status: b.dataset.status } });
      telaVotacao(id, b.dataset.status === 'encerrada' ? 'eleitores' : abaInicial);
    } catch (e) { erroTopo(e); }
  }));
  $('#lacrar')?.addEventListener('click', async () => {
    if (!confirm('Lacrar o resultado?\n\nOs votos de eleitores recusados são descartados e o vínculo entre cada eleitor e a sua cédula é apagado para sempre. Depois disso a votação não pode ser reaberta nem a conferência alterada.')) return;
    try { await api(`/api/votacoes/${v.id}/lacrar`, { method: 'POST' }); telaVotacao(id, 'resultado'); } catch (e) { erroTopo(e); }
  });

  const abas = {
    indicados() {
      const travada = v.eleitores > 0;
      $('#aba').innerHTML = `
        <div class="cartao">
          <p class="suave">Uma linha começando com <b>#</b> abre uma categoria. Abaixo dela, um indicado por linha. Para mostrar a seguradora do gerente, use <b>Nome | Seguradora</b>.</p>
          <textarea id="texto" rows="16" style="font-family:ui-monospace,monospace;font-size:.9rem" ${travada ? 'disabled' : ''} placeholder="# Seguradora do Ano&#10;Seguradora A&#10;Seguradora B&#10;&#10;# Gerente Comercial do Ano&#10;Fulano de Tal | Seguradora A&#10;Beltrana Silva | Seguradora B">${esc(categoriasParaTexto(v.categorias))}</textarea>
          <div id="aviso-cat"></div>
          ${travada ? '<div class="aviso atencao">Já existem votos: as categorias e os indicados não podem mais ser alterados.</div>' : '<button class="botao" id="salvar" style="margin-top:12px">Salvar categorias e indicados</button>'}
        </div>`;
      $('#salvar')?.addEventListener('click', async () => {
        try {
          const r = await api(`/api/votacoes/${v.id}/categorias`, { method: 'PUT', body: { categorias: textoParaCategorias($('#texto').value) } });
          v.categorias = r.categorias;
          $('#aviso-cat').innerHTML = `<div class="aviso ok">Salvo: ${r.categorias.length} categoria(s), ${r.categorias.reduce((s, k) => s + k.candidatos.length, 0)} indicado(s).</div>`;
        } catch (e) { $('#aviso-cat').innerHTML = erroHtml(e); }
      });
    },
    async eleitores() {
      $('#aba').innerHTML = `
        <div class="cartao">
          <h3>Como conferir</h3>
          <p class="suave" style="margin:0 0 10px">Consulte o CPF ou CNPJ na busca de corretores da SUSEP e marque <b>Válido</b> se o registro estiver ativo. Só votos de eleitores válidos entram na apuração. Esta tela nunca mostra em quem a pessoa votou.</p>
          ${v.contestados ? `<div class="aviso atencao">${v.contestados} voto(s) contestado(s): a pessoa avisou que não reconhece o voto. Ligue no celular informado e escolha <b>Anular</b> ou <b>Manter voto</b>.</div>` : ''}
          <div class="linha" style="align-items:flex-end">
            <label style="margin:0">Ou valide em lote com uma planilha de registros ativos (CPF/CNPJ)
              <input type="file" id="planilha" accept=".xlsx,.csv,.txt" ${v.lacrada ? 'disabled' : ''} style="display:block;margin-top:4px"></label>
            <span id="res-planilha" class="pequeno"></span>
          </div>
        </div>
        <div class="linha" style="margin-bottom:12px">
          <input type="search" id="busca" placeholder="Buscar por nome, CPF ou CNPJ" style="flex:1;min-width:220px;margin:0">
          <select id="filtro" style="width:auto;margin:0"><option value="">Todos</option><option value="pendente">A conferir</option><option value="validado">Válidos</option><option value="recusado">Recusados</option></select>
        </div>
        <div class="cartao rolagem" style="padding:6px 10px"><table>
          <thead><tr><th>Nome</th><th>CPF / CNPJ</th><th>SUSEP</th><th>Celular</th><th>Situação</th><th></th></tr></thead>
          <tbody id="linhas"></tbody></table></div>`;
      const sit = { pendente: '<span class="selo ouro">A conferir</span>', validado: '<span class="selo verde">Válido</span>', recusado: '<span class="selo vermelho">Recusado</span>' };
      const carregar = async () => {
        const lista = await api(`/api/votacoes/${v.id}/eleitores?busca=${encodeURIComponent($('#busca').value)}&situacao=${$('#filtro').value}`);
        $('#linhas').innerHTML = lista.length ? lista.map((e) => `
          <tr><td><b>${esc(e.nome)}</b>${e.associado ? ' <span class="selo">associado</span>' : ''}
              ${e.contestacao ? `<div class="alerta-voto"><span class="selo vermelho">Voto contestado</span> ${esc(e.contestacao.nome)} · ${esc(fmtTel(e.contestacao.telefone))}</div>` : ''}
              ${e.mesmo_celular >= 2 ? `<div class="alerta-voto"><span class="selo ouro">Celular em ${e.mesmo_celular + 1} votos</span></div>` : ''}
              ${e.celular_diferente ? '<div class="alerta-voto"><span class="selo ouro">Celular diferente do cadastro</span></div>' : ''}</td>
            <td><button class="botao claro mini" data-copiar="${esc(e.documento)}" title="Copiar para consultar na SUSEP">${esc(fmtDoc(e.documento))}</button></td>
            <td>${esc(e.susep)}</td><td>${esc(fmtTel(e.telefone))}</td><td>${sit[e.situacao]}</td>
            <td style="text-align:right;white-space:nowrap">${v.lacrada ? '' : `
              ${e.situacao !== 'validado' ? `<button class="botao mini" data-id="${e.id}" data-sit="validado">Válido</button>` : ''}
              ${e.situacao !== 'recusado' ? `<button class="botao perigo mini" data-id="${e.id}" data-sit="recusado">Recusar</button>` : ''}
              ${e.contestacao ? `<button class="botao claro mini" data-id="${e.id}" data-manter>Manter voto</button>` : ''}
              <button class="botao perigo mini" data-id="${e.id}" data-anular="${esc(e.nome)}">Anular</button>`}</td></tr>`).join('')
          : '<tr><td colspan="6" class="suave">Nenhum eleitor aqui.</td></tr>';
      };
      let espera;
      $('#busca').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(carregar, 250); });
      $('#filtro').addEventListener('change', carregar);
      $('#linhas').addEventListener('click', async (ev) => {
        const c = ev.target.closest('[data-copiar]');
        if (c) { await navigator.clipboard.writeText(c.dataset.copiar); return; }
        const an = ev.target.closest('[data-anular]');
        if (an) {
          if (!confirm(`Anular o voto de ${an.dataset.anular}?\n\nA cédula é apagada sem ser mostrada e este CPF/CNPJ fica livre para votar de novo. Não dá para desfazer.`)) return;
          await api(`/api/vot-eleitores/${an.dataset.id}/anular`, { method: 'POST' });
          return telaVotacao(id, 'eleitores');
        }
        const mt = ev.target.closest('[data-manter]');
        if (mt) {
          await api(`/api/vot-eleitores/${mt.dataset.id}/manter`, { method: 'POST' });
          return telaVotacao(id, 'eleitores');
        }
        const b = ev.target.closest('[data-sit]');
        if (!b) return;
        await api(`/api/vot-eleitores/${b.dataset.id}/situacao`, { body: { situacao: b.dataset.sit } });
        carregar();
      });
      $('#planilha').addEventListener('change', async () => {
        const f = $('#planilha').files[0];
        if (!f) return;
        try {
          const r = await api(`/api/votacoes/${v.id}/validar-planilha?arquivo=${encodeURIComponent(f.name)}`, { raw: f });
          $('#res-planilha').innerHTML = `<span class="selo verde">${r.validados} eleitor(es) validados</span> de ${r.na_planilha} documentos na planilha.`;
          carregar();
        } catch (e) { $('#res-planilha').innerHTML = `<span class="selo vermelho">${esc(e.message)}</span>`; }
      });
      await carregar();
    },
    async resultado() {
      const r = await api(`/api/votacoes/${v.id}/resultado`);
      if (r.bloqueada) {
        $('#aba').innerHTML = `<div class="cartao"><h2 style="margin-top:0">Apuração travada</h2>
          <p style="margin:0">A contagem abre em <b>${esc(fmtQuando(r.votacao.apurar_em))}</b>. Até lá a conferência dos eleitores segue normalmente${r.eleitores.pendentes ? `: ${r.eleitores.pendentes} aguardando` : ''}.</p></div>`;
        return;
      }
      $('#aba').innerHTML = `
        ${r.eleitores.pendentes ? `<div class="aviso atencao">Apuração parcial: ${r.eleitores.pendentes} voto(s) ainda aguardam conferência e não estão contados.</div>` : ''}
        ${r.votacao.lacrada ? '<div class="aviso ok">Resultado lacrado e definitivo.</div>' : ''}
        ${r.categorias.map((k) => `
          <div class="cartao">
            <div class="linha entre"><h2 style="margin:0">${esc(k.nome)}</h2><span class="suave pequeno">${k.total} voto(s) válidos</span></div>
            ${k.candidatos.map((c, i) => {
              const pct = k.total ? Math.round((c.votos / k.total) * 100) : 0;
              const lider = i === 0 && c.votos > 0 && c.votos > (k.candidatos[1]?.votos ?? -1);
              return `<div style="margin-top:14px">
                <div class="linha entre"><span><b>${esc(c.nome)}</b>${c.detalhe ? ` <span class="suave">· ${esc(c.detalhe)}</span>` : ''} ${lider ? '<span class="selo ouro">1º lugar</span>' : ''}</span>
                  <span style="font-variant-numeric:tabular-nums"><b>${c.votos}</b> · ${pct}%</span></div>
                <div style="height:10px;border-radius:999px;background:#e8edf3;margin-top:6px;overflow:hidden"><div style="height:100%;width:${pct}%;border-radius:999px;background:${lider ? 'var(--ouro)' : 'var(--azul-claro)'}"></div></div>
              </div>`;
            }).join('')}
          </div>`).join('') || '<div class="cartao suave">Cadastre as categorias e os indicados primeiro.</div>'}`;
    },
  };
  const abrir = (nome) => {
    tela.querySelectorAll('.abas button').forEach((x) => x.classList.toggle('ativo', x.dataset.aba === nome));
    abas[nome]();
  };
  tela.querySelectorAll('.abas button').forEach((b) => b.addEventListener('click', () => abrir(b.dataset.aba)));
  abrir(abaInicial);
}

// ---------- Parceiros ----------
// Reduz o logo no navegador e devolve um PNG pequeno (mantém fundo transparente).
async function lerLogo(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const escala = Math.min(1, 480 / img.naturalWidth, 240 / img.naturalHeight);
    const tela = document.createElement('canvas');
    tela.width = Math.max(1, Math.round(img.naturalWidth * escala));
    tela.height = Math.max(1, Math.round(img.naturalHeight * escala));
    tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height);
    return { logo: tela.toDataURL('image/png'), cores: coresDoLogo(tela) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Sugere as cores do parceiro a partir do logo: agrupa os pixels coloridos por matiz
// e fica com os dois grupos mais presentes.
function coresDoLogo(tela) {
  const { data } = tela.getContext('2d').getImageData(0, 0, tela.width, tela.height);
  const grupos = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (d === 0 || l < 0.12 || l > 0.8) continue;
    if (d / (1 - Math.abs(2 * l - 1)) < 0.35) continue;
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const k = Math.floor((((h * 60) + 360) % 360) / 20);
    const v = grupos.get(k) || [0, 0, 0, 0];
    v[0]++; v[1] += data[i]; v[2] += data[i + 1]; v[3] += data[i + 2];
    grupos.set(k, v);
  }
  const ordem = [...grupos.entries()].sort((a, b) => b[1][0] - a[1][0]);
  if (!ordem.length || ordem[0][1][0] < 40) return null;
  const hexa = (c) => '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
  const media = (v) => [v[1] / v[0], v[2] / v[0], v[3] / v[0]];
  const [k0, v0] = ordem[0];
  const cor = media(v0);
  const outro = ordem.slice(1).find(([k, v]) => Math.min((k - k0 + 18) % 18, (k0 - k + 18) % 18) >= 3 && v[0] >= 0.12 * v0[0]);
  const destaque = outro ? media(outro[1]) : cor.map((c) => c + (255 - c) * 0.62);
  return { cor: hexa(cor), cor_destaque: hexa(destaque) };
}

function previaTema(t) {
  const sobre = contraste(t.cor, '#ffffff') >= 4.5 ? '#ffffff' : '#111827';
  const destaque = contraste(t.cor_destaque, t.cor) >= 3 ? t.cor_destaque : sobre;
  return `
    <div class="previa-tema" style="background:${esc(t.cor)};color:${sobre}">
      <span class="parceiro">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : `<b>${esc(t.nome || 'Parceiro')}</b>`}</span>
      <div style="color:${esc(destaque)};font-weight:700;font-size:.7rem;letter-spacing:.12em;margin-top:8px">SINCOR-GO</div>
      <div style="font-weight:700">Nome do evento</div>
    </div>`;
}

async function telaParceiros() {
  const lista = await api('/api/parceiros');
  tela.innerHTML = `
    <h1>Parceiros</h1>
    <p class="suave">Cadastre as seguradoras e empresas parceiras com logo e cores. Ao escolher o parceiro em um evento, a inscrição, o convite, a tela de presença e o sorteio no telão ficam com a identidade dele.</p>
    <p><button class="botao claro" id="iniciais">Carregar parceiros do Sincor-GO que ainda faltam</button></p>
    <form class="cartao" id="f-parceiro">
      <h2 id="titulo-form">Novo parceiro</h2>
      <input type="hidden" name="id">
      <div class="linha" style="align-items:flex-start">
        <div style="flex:1;min-width:240px">
          <label>Nome <input type="text" name="nome" required></label>
          <div class="linha">
            <label>Cor principal <input type="color" name="cor" value="#0d2b4e" style="display:block;margin-top:4px;width:90px;height:42px"></label>
            <label>Cor de destaque <input type="color" name="cor_destaque" value="#e0a526" style="display:block;margin-top:4px;width:90px;height:42px"></label>
          </div>
          <label>Logo <span class="opcional">(PNG, JPG ou SVG; as cores são sugeridas a partir dele)</span>
            <input type="file" id="logo" accept="image/*" style="display:block;margin-top:4px">
          </label>
        </div>
        <div class="previa-form"><div class="pequeno suave" style="margin-bottom:4px">Prévia</div><div id="previa"></div></div>
      </div>
      <div class="aviso erro aviso-form" hidden></div>
      <div class="linha"><button class="botao" type="submit">Salvar parceiro</button>
      <button class="botao claro" type="button" id="limpar" hidden>Cancelar edição</button></div>
    </form>
    <div class="grade-parceiros">
      ${lista.map((p) => `
        <div class="cartao cartao-parceiro">
          ${previaTema(p)}
          <div class="nome">${esc(p.nome)}</div>
          <div class="acoes"><button class="botao claro mini" data-editar="${p.id}">Editar</button>
            <button class="botao perigo mini" data-remover="${p.id}">Remover</button></div>
        </div>`).join('')}
    </div>`;
  const form = $('#f-parceiro');
  let logo = null;
  let logoAtual = null;
  const prever = () => { $('#previa').innerHTML = previaTema({ nome: form.nome.value, cor: form.cor.value, cor_destaque: form.cor_destaque.value, logo: logo || logoAtual }); };
  form.addEventListener('input', prever);
  $('#logo').addEventListener('change', async () => {
    const aviso = form.querySelector('.aviso-form');
    aviso.hidden = true;
    try {
      const lido = $('#logo').files[0] ? await lerLogo($('#logo').files[0]) : null;
      logo = lido?.logo ?? null;
      // As cores vêm sugeridas do próprio logo; a equipe pode ajustar depois.
      if (lido?.cores) { form.cor.value = lido.cores.cor; form.cor_destaque.value = lido.cores.cor_destaque; }
    }
    catch { logo = null; aviso.textContent = 'Não consegui abrir essa imagem. Use PNG, JPG ou SVG.'; aviso.hidden = false; }
    prever();
  });
  prever();
  tela.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => {
    const p = lista.find((x) => x.id === Number(b.dataset.editar));
    form.elements.id.value = p.id; form.nome.value = p.nome; form.cor.value = p.cor; form.cor_destaque.value = p.cor_destaque;
    logo = null; logoAtual = p.logo; $('#logo').value = '';
    $('#titulo-form').textContent = `Editar ${p.nome}`;
    $('#limpar').hidden = false;
    prever();
    form.scrollIntoView({ behavior: 'smooth' });
  }));
  $('#limpar').addEventListener('click', telaParceiros);
  $('#iniciais').addEventListener('click', async () => {
    const r = await api('/api/parceiros/iniciais', { method: 'POST' });
    if (r.novos || r.completados) telaParceiros(); else $('#iniciais').textContent = 'Todos já estão cadastrados';
  });
  tela.querySelectorAll('[data-remover]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Remover este parceiro? Os eventos que o usam voltam ao visual padrão do Sincor-GO.')) return;
    await api(`/api/parceiros/${b.dataset.remover}`, { method: 'DELETE' });
    telaParceiros();
  }));
  aoEnviar(form, async (d) => {
    await api('/api/parceiros', { body: { ...d, logo } });
    telaParceiros();
  });
}

// ---------- WhatsApp ----------
let relogioWhats;
const ESTADOS_WHATS = {
  open: ['verde', 'Conectado'], connecting: ['ouro', 'Aguardando leitura do QR Code'], close: ['vermelho', 'Desconectado'],
  inexistente: ['vermelho', 'Desconectado'], indisponivel: ['vermelho', 'Sem comunicação com o Evolution'], nao_configurado: ['vermelho', 'Não configurado'],
};
const fmtNumero = (n) => (n ? `+${n.slice(0, 2)} ${fmtTel(n.slice(2))}` : '');
const duracao = (seg) => (seg < 3600 ? `${Math.ceil(seg / 60)} min` : `${Math.floor(seg / 3600)} h ${Math.ceil((seg % 3600) / 60)} min`);

async function telaWhatsApp() {
  clearTimeout(relogioWhats);
  const w = await api('/api/whatsapp');
  const [cor, rotulo] = ESTADOS_WHATS[w.estado] || ESTADOS_WHATS.close;
  tela.innerHTML = `
    ${cabecalhoComunicacao('whatsapp')}
    <h2>WhatsApp do sindicato</h2>
    <p class="suave">O painel envia a confirmação na inscrição e o lembrete no dia marcado em cada evento, uma mensagem a cada ${w.intervalo} segundos, das ${w.janela[0]}h às ${w.janela[1]}h.</p>
    <div class="cartao">
      <div class="linha entre">
        <div><h3 style="margin-bottom:6px">Conexão</h3><span class="selo ${cor}" id="estado-whats">${rotulo}</span>
          ${w.numero ? ` <b>${esc(fmtNumero(w.numero))}</b>` : ''}</div>
        <div class="linha">
          ${w.configurado && w.estado !== 'open' ? '<button class="botao" id="conectar">Gerar QR Code</button>' : ''}
          ${w.estado === 'open' ? '<button class="botao perigo" id="desconectar">Desconectar</button>' : ''}
        </div>
      </div>
      ${w.detalhe ? `<div class="aviso erro">${esc(w.detalhe)}</div>` : ''}
      ${!w.configurado ? '<div class="aviso atencao">Falta informar no servidor o endereço e a chave do Evolution (EVOLUTION_URL e EVOLUTION_API_KEY). Veja o README.</div>' : ''}
      <div id="area-qr"></div>
      <div id="erro-whats"></div>
    </div>
    ${w.configurado ? `
    <div class="cartao">
      <div class="linha entre">
        <div style="flex:1;min-width:220px"><h3 style="margin-bottom:6px">Envio automático</h3>
          <span class="selo ${w.ativo ? 'verde' : 'ouro'}">${w.ativo ? 'Ligado' : 'Pausado'}</span>
          <div class="pequeno suave" style="margin-top:6px">O dia do lembrete é escolhido em cada evento. Limite de ${w.limite_dia} mensagens por dia.</div></div>
        <button class="botao ${w.ativo ? 'claro' : ''}" id="alternar-envio">${w.ativo ? 'Pausar' : 'Ligar envio automático'}</button>
      </div>
      ${!w.url_publica ? '<div class="aviso atencao">Falta o endereço público do painel (URL_PUBLICA): sem ele o link do convite não funciona.</div>' : ''}
      <div class="numeros" style="margin-top:14px">
        <div class="numero"><b>${w.hoje}</b><span>enviadas hoje</span></div>
        <div class="numero"><b>${w.pendentes}</b><span>na fila${w.pendentes ? ` (cerca de ${duracao(w.pendentes * w.intervalo)})` : ''}</span></div>
        <div class="numero"><b>${w.erros}</b><span>com erro</span></div>
      </div>
      ${w.ultimo_erro ? `<p class="pequeno suave">Último erro: ${esc(w.ultimo_erro)}</p>` : ''}
    </div>
    ${w.estado === 'open' ? `
    <form class="cartao" id="f-teste">
      <h3>Mensagem de teste</h3>
      <label>Seu celular com DDD <input type="tel" name="telefone" inputmode="numeric" data-mascara="tel" required></label>
      <div class="aviso erro aviso-form" hidden></div>
      <button class="botao claro" type="submit">Enviar teste</button> <span id="res-teste" class="pequeno"></span>
    </form>` : ''}` : ''}
    <div class="aviso atencao">A conexão por QR Code não é a API oficial do WhatsApp. O intervalo e o limite reduzem o risco de bloqueio, mas não o eliminam. Use um número do sindicato dedicado a isso, que já tenha conversas, e nunca o número pessoal de alguém.</div>`;
  mascaras(tela);
  const erro = (e) => { $('#erro-whats').innerHTML = erroHtml(e); };
  $('#alternar-envio')?.addEventListener('click', async () => {
    if (!w.ativo && w.pendentes && !confirm(`Há ${w.pendentes} mensagem(ns) na fila. Ligar o envio agora?`)) return;
    try { await api('/api/whatsapp/envio', { body: { ativo: !w.ativo } }); telaWhatsApp(); } catch (e) { erro(e); }
  });
  $('#desconectar')?.addEventListener('click', async () => {
    if (!confirm('Desconectar o WhatsApp? O envio automático para e é preciso ler um QR Code novo.')) return;
    try { await api('/api/whatsapp/desconectar', { method: 'POST' }); telaWhatsApp(); } catch (e) { erro(e); }
  });
  const form = $('#f-teste');
  if (form) aoEnviar(form, async (d) => { await api('/api/whatsapp/teste', { body: d }); $('#res-teste').textContent = 'Enviada.'; });

  // Mostra o QR Code, renova a cada 30 segundos e acompanha até conectar.
  $('#conectar')?.addEventListener('click', async (ev) => {
    ev.currentTarget.hidden = true;
    $('#erro-whats').innerHTML = '';
    let tentativa = 0;
    const aqui = () => location.hash === '#/whatsapp' && $('#area-qr');
    const renovar = async () => {
      if (!aqui()) return;
      if (tentativa >= 6) {
        $('#area-qr').innerHTML = '<div class="aviso atencao">O QR Code expirou. <button class="botao claro mini" id="outro">Gerar de novo</button></div>';
        $('#outro').addEventListener('click', () => { tentativa = 0; renovar(); });
        return;
      }
      tentativa++;
      try {
        const r = await api('/api/whatsapp/conectar', { method: 'POST' });
        if (r.estado === 'open') return telaWhatsApp();
        if (!aqui()) return;
        $('#estado-whats').className = 'selo ouro';
        $('#estado-whats').textContent = 'Aguardando leitura do QR Code';
        $('#area-qr').innerHTML = r.qr
          ? `<div class="qr-whats"><img src="${esc(r.qr)}" alt="QR Code para conectar o WhatsApp" width="280" height="280">
              <ol><li>No celular do sindicato, abra o WhatsApp.</li><li>Toque em <b>Aparelhos conectados</b> › <b>Conectar um aparelho</b>.</li><li>Aponte a câmera para este código.</li></ol></div>`
          : '<div class="aviso atencao">Preparando o QR Code…</div>';
      } catch (e) { erro(e); return; }
      const vigiar = async (voltas) => {
        if (!aqui()) return;
        const s = await api('/api/whatsapp').catch(() => null);
        if (s?.estado === 'open') return telaWhatsApp();
        if (voltas >= 10) return renovar();
        relogioWhats = setTimeout(() => vigiar(voltas + 1), 3000);
      };
      relogioWhats = setTimeout(() => vigiar(1), 3000);
    };
    renovar();
  });
}

// ---------- Exclusões ----------
// Pessoas e acessos agora ficam em Membros e acessos; aqui fica o histórico do que foi apagado.
async function telaExclusoes() {
  const excluidos = await api('/api/exclusoes');
  tela.innerHTML = `<h1>Exclusões</h1>
    ${excluidos.length ? `<div class="cartao"><ul class="lista-simples">${excluidos.map((x) => `
      <li><span><b>${esc(x.tipo)}: ${esc(x.nome)}</b><br><span class="pequeno suave">${esc(x.conteudo || '')}</span></span>
        <span class="pequeno suave">${esc(x.excluido_por)} · ${esc(fmtHora(x.criado_em))}</span></li>`).join('')}</ul></div>` : '<p class="suave">Nada foi excluído.</p>'}`;
}

// ---------- Navegação ----------
// Telas que acendem o item de outra no menu.
const PAI = { chamado: 'suporte', membro: 'membros', evento: 'eventos', votacao: 'votacoes', pessoas: 'resultados', processo: 'processos', demanda: 'demandas', reuniao: 'agenda', ata: 'atas' };
const DO_COMUNICACAO = ['comunicacao', 'filiacao', 'whatsapp', 'publicacoes'];
const DO_COMITE = ['comite', 'processos', 'processo', 'demandas', 'demanda', 'agenda', 'reuniao', 'atas', 'ata', 'cadastros', 'cadastro', 'comite-documentos', 'comite-membros'];
const DO_MEMBROS = ['membros', 'membro', 'membros-comite', 'membros-registro'];
// Ajuda e suporte: de todo mundo que entra no portal.
const DA_AJUDA = ['ajuda', 'suporte', 'chamado'];
// Telas de Eventos que cada perfil abre (o gestor abre todas).
const DE_EVENTOS = {
  organizador: ['inicio', 'eventos', 'evento', 'visitas', 'resultados', 'parceiros', 'mais'],
  financeiro: ['eventos', 'evento'],
  portaria: ['eventos', 'evento', 'visitas'],
};

async function rota() {
  if (janela.open) janela.close();
  mostrarBotaoSuporte(true);
  const [, secao, id, ...resto] = location.hash.split('/');
  const telas = {
    portal: telaPortal, 'comite-mais': () => { tela.innerHTML = paginaMais(); },
    inicio: () => telaInicio(tela, eu).then(() => cartaoAvisos().catch(() => {})),
    eventos: telaEventos, evento: () => telaEvento(id), votacoes: telaVotacoes, votacao: () => telaVotacao(id),
    associados: telaAssociados, parceiros: telaParceiros, comunicacao: () => telaComunicacao(tela, id, ...resto), filiacao: () => telaComunicacao(tela, 'filiacao'), whatsapp: telaWhatsApp, publicacoes: () => telaPublicacoes(tela),
    resultados: () => { mostrarPessoas(gestor()); return telaResultados(tela, id); }, pessoas: () => telaPessoas(tela), exclusoes: telaExclusoes, mais: () => { tela.innerHTML = paginaMais(); },
    visitas: () => telaVisitas(tela, gestor()),
    comite: telaComite, processos: telaProcessos, processo: () => telaProcesso(id), demandas: telaDemandas, demanda: () => telaDemanda(id),
    agenda: telaAgenda, reuniao: () => telaReuniao(id), atas: telaAtas, ata: () => telaAta(id), cadastros: telaCadastros, cadastro: () => telaCadastro(id),
    'comite-documentos': telaDocumentos, 'comite-membros': () => telaMembros(atualizarEu),
    membros: telaPessoasAcesso, membro: () => telaPessoaAcesso(id), 'membros-registro': telaRegistroAcessos,
    'membros-comite': () => telaMembros(atualizarEu, { gestao: true }),
    ajuda: () => telaAjuda(tela, perfil()), suporte: () => telaSuporte(tela, id), chamado: () => telaChamado(tela, id),
  };
  const p = perfil();
  const doComite = (x) => x === 'comite-mais' || DO_COMITE.includes(x);
  const pode = (x) => {
    if (x === 'portal' || DA_AJUDA.includes(x)) return true;
    if (DO_COMUNICACAO.includes(x)) return x === 'publicacoes' ? p.comunicacao : p.comunicacaoCompleta;
    if (doComite(x)) return p.comite;
    if (DO_MEMBROS.includes(x)) return x === 'membros-comite' ? p.gereComite || p.montar : p.membros;
    return p.gestor || Boolean(DE_EVENTOS[p.eventos]?.includes(x));
  };
  const atual = telas[secao] && pode(secao) ? secao : 'portal';
  if (atual !== 'portal') {
    // Dentro de um módulo, o menu lateral é só dele.
    const modulo = DA_AJUDA.includes(atual) ? 'ajuda' : doComite(atual) ? 'comite' : DO_COMUNICACAO.includes(atual) ? 'comunicacao' : DO_MEMBROS.includes(atual) ? 'membros' : 'eventos';
    document.body.classList.remove('entrada');
    $('#topo').hidden = false;
    $('#modulo-nome').textContent = { comite: 'Comitê de Ética', comunicacao: 'Comunicação', membros: 'Membros e acessos', ajuda: 'Ajuda e suporte' }[modulo] || 'Eventos';
    montarMenu($('#menu'), p, modulo);
    marcarMenu($('#menu'), atual === 'comunicacao' && id === 'filiacao' ? 'filiacao' : PAI[atual] || atual);
    tela.classList.toggle('comite', modulo === 'comite');
  }
  try {
    await telas[atual]();
  } catch (e) {
    if (e.status === 401) return telaLogin();
    tela.innerHTML = erroHtml(e);
  }
}

// Depois de mexer nos membros, o menu pode mudar (o próprio usuário entrou ou saiu).
async function atualizarEu() {
  eu = await api('/api/eu');
  await rota();
}
async function iniciar() {
  mostrarBotaoSuporte(false);
  // Link de primeiro acesso (ou de nova senha): vale antes de qualquer login.
  const convite = location.hash.match(/^#\/convite\/([\w-]+)/);
  if (convite) return telaConvite(convite[1], iniciar);
  try {
    eu = await api('/api/eu');
  } catch {
    return telaLogin();
  }
  if (eu.trocar_senha) return telaTrocarSenha();
  if (eu.termo_pendente) return telaTermo(iniciar, sair);
  $('#quem').textContent = eu.nome;
  rota();
}
prepararComite({ tela, janela, abrirJanela, aoEnviar, cartaoAvisos });
prepararMembros({ tela, janela, abrirJanela, aoEnviar });
prepararSuporte({ eu: () => eu });
async function sair() {
  const assinatura = await assinaturaAtual().catch(() => null);
  if (assinatura) await api('/api/avisos/sair', { body: { endpoint: assinatura.endpoint } }).catch(() => {});
  await api('/api/logout', { method: 'POST' });
  eu = null;
  location.hash = '';
  telaLogin();
}
$('#sair').addEventListener('click', sair);
window.addEventListener('hashchange', () => {
  if (/^#\/convite\//.test(location.hash)) iniciar();
  else if (eu && !eu.trocar_senha && !eu.termo_pendente) rota();
});
iniciar();
