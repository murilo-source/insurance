// Área do associado: entra com CPF ou CNPJ e a senha criada pelo link do Sincor-GO.
// Início com a carteirinha, benefícios, orientações e normas, contribuições, pedidos e os próprios dados.
import { api, esc, $, fmtDoc, fmtTel, mascaras, dadosForm } from '/comum.js';

const tela = $('#tela');
const janela = $('#janela');
const dentro = $('#janela-dentro');
let eu = null;

const g = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const GLIFO = {
  inicio: g('<path d="M4 11l8-6.500 8 6.500"/><path d="M6 9.800V19a1 1 0 0 0 1 1h3.500v-5h3v5H17a1 1 0 0 0 1-1V9.800"/>'),
  beneficios: g('<rect x="3.500" y="9" width="17" height="11" rx="1.500"/><path d="M2.500 9h19v-.5A1.500 1.500 0 0 0 20 7H4a1.500 1.500 0 0 0-1.500 1.500z"/><path d="M12 7v13"/><path d="M12 7c-1.800-3.300-5.500-3.300-5.500-1 0 1 1 1 5.500 1zM12 7c1.800-3.300 5.500-3.300 5.500-1 0 1-1 1-5.500 1z"/>'),
  orientacoes: g('<path d="M5 4.500h10.500L19 8v11.500a1 1 0 0 1-1 1H5z"/><path d="M15.500 4.500V8H19"/><path d="M8 12h8M8 15h8M8 18h5"/>'),
  contribuicoes: g('<rect x="3" y="6" width="18" height="12.500" rx="2.500"/><path d="M3 10h18"/><path d="M7 14.500h4"/><circle cx="16.500" cy="14.500" r="1.200"/>'),
  pedidos: g('<path d="M4.500 5.500h15A1.500 1.500 0 0 1 21 7v8.500a1.500 1.500 0 0 1-1.500 1.500H10l-4.500 3.500V17h-1A1.500 1.500 0 0 1 3 15.500V7a1.500 1.500 0 0 1 1.500-1.500z"/><path d="M7.500 9.500h9M7.500 13h5.500"/>'),
  dados: g('<circle cx="12" cy="8.500" r="3.500"/><path d="M5 20c.9-3.600 3.600-5.300 7-5.300s6.100 1.700 7 5.300"/>'),
  ok: g('<circle cx="12" cy="12" r="8.500"/><path d="M8 12.300l2.700 2.700L16 9.500"/>'),
  alerta: g('<path d="M12 4l9 16H3z"/><path d="M12 10v4.500M12 17.300v.2"/>'),
  seta: g('<path d="M9 6l6 6-6 6"/>'),
  link: g('<path d="M10 14l4-4"/><path d="M8.500 11.500l-2 2a3.200 3.200 0 0 0 4.500 4.500l2-2M15.500 12.500l2-2A3.200 3.200 0 0 0 13 6l-2 2"/>'),
  arquivo: g('<path d="M6 3.500h8.500L19 8v12.500H6z"/><path d="M14.500 3.500V8H19"/>'),
  fone: g('<path d="M5 4.500h3.500l1.500 4-2 1.300a10 10 0 0 0 6.200 6.200l1.300-2 4 1.500V19a1.500 1.500 0 0 1-1.500 1.500C10.500 20.500 3.500 13.500 3.500 6A1.500 1.500 0 0 1 5 4.500z"/>'),
  sair: g('<path d="M14 4.500h4A1.500 1.500 0 0 1 19.500 6v12a1.500 1.500 0 0 1-1.500 1.500h-4"/><path d="M10 12H3.500M7 8.500L3.500 12 7 15.500"/>'),
  olho: g('<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>'),
  ir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};
// [rota, nome, nome curto da barra do celular]
const ABAS = [['inicio', 'Início'], ['beneficios', 'Benefícios'], ['orientacoes', 'Orientações', 'Normas'], ['contribuicoes', 'Contribuições', 'Pagamentos'], ['pedidos', 'Pedidos']];

const dia = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '');
const real = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const competencia = (c) => (/^\d{4}-\d{2}$/.test(c) ? `${MESES[Number(c.slice(5)) - 1]} de ${c.slice(0, 4)}` : c);
const docMascarado = (d) => (d.length === 11 ? `${d.slice(0, 3)}.***.***-${d.slice(9)}` : fmtDoc(d));
const primeiro = (n) => String(n || '').split(' ')[0];
const iniciais = (n) => String(n || '').trim().split(/\s+/).filter(Boolean).map((p) => p[0]).filter((c) => /\p{L}/u.test(c)).slice(0, 2).join('').toUpperCase();
// Texto com links: e-mail, telefone e endereços viram toque direto.
const comLinks = (t) => esc(t)
  .replace(/\b([\w.+-]+@[\w-]+\.[\w.-]+)\b/g, '<a href="mailto:$1">$1</a>')
  .replace(/(WhatsApp\s*)?\((\d{2})\)\s*(\d{4,5})-(\d{4})/g, (m, w, a, b, c) => (w
    ? `<a href="https://wa.me/55${a}${b}${c}" target="_blank" rel="noopener">${w}(${a}) ${b}-${c}</a>`
    : `<a href="tel:+55${a}${b}${c}">(${a}) ${b}-${c}</a>`))
  .replace(/\n/g, '<br>');

function abrirJanela(html) {
  dentro.innerHTML = html;
  mascaras(dentro);
  if (!janela.open) janela.showModal();
  dentro.querySelector('[data-fechar]')?.addEventListener('click', () => janela.close());
}
janela.addEventListener('click', (ev) => { if (ev.target === janela) janela.close(); });

function aoEnviar(form, fn) {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const botao = form.querySelector('button[type=submit]');
    const aviso = form.querySelector('.aviso-form');
    if (aviso) aviso.hidden = true;
    botao.disabled = true;
    try {
      await fn(dadosForm(form), form);
    } catch (e) {
      if (aviso) { aviso.textContent = e.message; aviso.hidden = false; } else alert(e.message);
    } finally {
      botao.disabled = false;
    }
  });
}

const marca = '<div class="login-marca"><img class="login-logo" src="/marca/sincor-go-40-anos.png" alt="Sincor-GO 40 anos" width="1280" height="344"><div class="login-sub">Área do associado</div></div>';

// ---------- Entrar ----------
function telaEntrar() {
  $('#topo').hidden = true;
  document.body.classList.add('fora');
  tela.innerHTML = `<div class="login">${marca}
    <form class="login-cartao" id="f-entrar">
      <h1>Entrar</h1>
      <label class="login-campo">CPF ou CNPJ <input type="text" name="documento" inputmode="numeric" data-mascara="doc" autocomplete="username" required></label>
      <label class="login-campo">Senha
        <span class="login-senha"><input type="password" name="senha" autocomplete="current-password" required>
        <button type="button" id="ver-senha" aria-label="Mostrar a senha" aria-pressed="false">${GLIFO.olho}</button></span></label>
      <div class="aviso erro aviso-form" hidden></div>
      <button class="login-botao" type="submit"><span>Entrar</span><i>${GLIFO.ir}</i></button>
      <p class="area-fora-dica">Primeiro acesso ou esqueceu a senha? Peça o link ao Sincor-GO: <a href="https://wa.me/5562998633326" target="_blank" rel="noopener">WhatsApp (62) 99863-3326</a>.</p>
    </form></div>`;
  mascaras(tela);
  ligarOlho($('#f-entrar'));
  aoEnviar($('#f-entrar'), async (d) => { await api('/api/area/entrar', { body: d }); await iniciar(); });
}
function ligarOlho(f) {
  $('#ver-senha', f).addEventListener('click', (ev) => {
    const mostrar = f.senha.type === 'password';
    f.senha.type = mostrar ? 'text' : 'password';
    if (f.repetir) f.repetir.type = f.senha.type;
    ev.currentTarget.setAttribute('aria-pressed', String(mostrar));
  });
}

async function telaConvite(token) {
  $('#topo').hidden = true;
  document.body.classList.add('fora');
  let c;
  try {
    c = await api(`/api/area/convite/${encodeURIComponent(token)}`);
  } catch (e) {
    tela.innerHTML = `<div class="login">${marca}<div class="login-cartao"><h1>Link sem validade</h1><p>${esc(e.message)}</p>
      <a class="login-botao" href="/associado"><span>Ir para a entrada</span><i>${GLIFO.ir}</i></a></div></div>`;
    return;
  }
  tela.innerHTML = `<div class="login">${marca}
    <form class="login-cartao" id="f-convite">
      <h1>${c.pj ? 'Olá!' : `Olá, ${esc(primeiro(c.nome))}`}</h1>
      <p class="login-texto">${c.pj ? `Acesso de <b>${esc(c.nome)}</b>. ` : ''}Crie a sua senha. Depois, você entra com o ${c.pj ? 'CNPJ' : 'CPF'} <b>${esc(c.documento)}</b> e esta senha.</p>
      <label class="login-campo">Nova senha (mínimo 8 caracteres)
        <span class="login-senha"><input type="password" name="senha" minlength="8" autocomplete="new-password" required>
        <button type="button" id="ver-senha" aria-label="Mostrar a senha" aria-pressed="false">${GLIFO.olho}</button></span></label>
      <label class="login-campo">Repita a senha <input type="password" name="repetir" minlength="8" autocomplete="new-password" required></label>
      <div class="aviso erro aviso-form" hidden></div>
      <button class="login-botao" type="submit"><span>Criar senha e entrar</span><i>${GLIFO.ir}</i></button>
    </form></div>`;
  ligarOlho($('#f-convite'));
  aoEnviar($('#f-convite'), async (v) => {
    if (v.senha !== v.repetir) throw new Error('As duas senhas não são iguais.');
    await api(`/api/area/convite/${encodeURIComponent(token)}`, { body: { senha: v.senha } });
    history.replaceState(null, '', '/associado#/inicio');
    await iniciar();
  });
}

// ---------- Início ----------
function seloSituacao(a) {
  if (a.status === 'suspenso') return `<span class="area-situacao ruim">${GLIFO.alerta}Associação suspensa</span>`;
  if (!a.com_direitos) return `<span class="area-situacao ruim">${GLIFO.alerta}Benefícios pausados</span>`;
  if (a.atrasadas) return `<span class="area-situacao atencao">${GLIFO.alerta}Contribuição em atraso</span>`;
  return `<span class="area-situacao boa">${GLIFO.ok}Associado em dia</span>`;
}

function carteirinha() {
  const a = eu.associado;
  return `<div class="carteirinha ${a.com_direitos ? '' : 'pausada'}">
    <div class="carteirinha-topo"><img src="/marca/sincor-go.png" alt="Sincor-GO" width="797" height="285"><span>Carteira de associado</span></div>
    <div class="carteirinha-corpo">
      <div class="carteirinha-dados">
        <b>${esc(a.nome)}</b>
        <span>${a.documento.length === 11 ? 'CPF' : 'CNPJ'} ${esc(docMascarado(a.documento))}</span>
        ${a.susep ? `<span>SUSEP ${esc(a.susep)}</span>` : ''}
        ${a.filiado_em ? `<span>Associado desde ${dia(a.filiado_em)}</span>` : ''}
      </div>
      <div class="carteirinha-qr" aria-label="Código para conferir a carteirinha">${eu.qr}</div>
    </div>
    <div class="carteirinha-pe">${seloSituacao(a)}<span class="carteirinha-codigo">${esc(a.carteira)}</span></div>
  </div>`;
}

async function telaInicio() {
  eu = await api('/api/area/eu');
  const a = eu.associado;
  const [ped, contrib] = await Promise.all([api('/api/area/pedidos'), api('/api/area/contribuicoes')]);
  const abertas = contrib.linhas.filter((c) => c.situacao === 'aberta');
  const proxima = abertas.filter((c) => !c.atrasada).sort((x, y) => x.vencimento.localeCompare(y.vencimento))[0];
  const respondidos = ped.linhas.filter((p) => p.resposta && ['atendido', 'recusado'].includes(p.status)).slice(0, 2);
  tela.innerHTML = `
    <h1 class="area-ola">${String(a.documento || '').replace(/\D/g, '').length === 14 ? esc(a.nome) : `Olá, ${esc(primeiro(a.nome))}`}</h1>
    ${carteirinha()}
    ${a.status === 'suspenso' ? '<div class="area-cartao area-alerta"><b>Sua associação está suspensa.</b> Fale com o Sincor-GO para regularizar.</div>'
      : a.atrasadas ? `<a class="area-cartao area-alerta" href="#/contribuicoes"><b>${real(a.valor_atrasado)} em atraso desde ${dia(a.atraso_desde)}.</b>
        ${a.com_direitos ? (eu.pausa_dias !== null ? ` Regularize para não pausar os benefícios (após ${eu.pausa_dias} dias de atraso).` : ' Regularize para manter tudo em dia.') : ' Os benefícios voltam assim que o pagamento for registrado.'}</a>` : ''}
    <div class="area-atalhos">
      <a class="area-atalho" href="#/beneficios">${GLIFO.beneficios}<b>Benefícios</b><span>Convênios, assessoria e como usar</span></a>
      <a class="area-atalho" href="#/orientacoes">${GLIFO.orientacoes}<b>Orientações</b><span>Normas, tributos e documentos</span></a>
      <a class="area-atalho" href="#/contribuicoes">${GLIFO.contribuicoes}<b>Contribuições</b><span>${proxima ? `Próxima: ${dia(proxima.vencimento)}, ${real(proxima.valor)}` : abertas.length ? `${abertas.length} em aberto` : 'Tudo pago'}</span></a>
      <a class="area-atalho" href="#/pedidos">${GLIFO.pedidos}<b>Pedidos</b><span>${ped.linhas.filter((p) => ['aberto', 'andamento'].includes(p.status)).length || 'Nenhum'} em aberto</span></a>
    </div>
    ${respondidos.length ? `<h2 class="area-titulo">Respostas do Sincor-GO</h2>${respondidos.map((p) => `<a class="area-cartao" href="#/pedidos"><b>${esc(p.assunto)}</b><p>${esc(p.resposta)}</p></a>`).join('')}` : ''}`;
}

// ---------- Benefícios e orientações ----------
let conteudos = null;
async function carregarConteudos() {
  conteudos = await api('/api/area/conteudos');
  return conteudos;
}

function itemConteudo(c) {
  const passos = c.passos.length ? `<h4>Como fazer</h4><ol class="area-passos">${c.passos.map((p) => `<li>${comLinks(p)}</li>`).join('')}</ol>` : '';
  const docs = c.documentos.length ? `<h4>Documentos</h4><ul>${c.documentos.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '';
  const links = c.links.length || c.arquivos.length ? `<div class="area-links">${c.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${GLIFO.link}${esc(l.rotulo)}</a>`).join('')}
    ${c.arquivos.map((f) => `<a href="/api/area/arquivos/${f.id}?ver=1" target="_blank" rel="noopener">${GLIFO.arquivo}${esc(f.nome)}</a>`).join('')}</div>` : '';
  const pedido = c.aceita_pedido
    ? (c.bloqueado ? '<p class="area-bloqueado">Este benefício está pausado na sua conta. Regularize as contribuições ou fale com o Sincor-GO.</p>'
      : `<button class="area-botao" data-pedir="${c.id}">${esc(c.rotulo_pedido || 'Fazer pedido')}</button>`) : '';
  return `<details class="area-item" id="c${c.id}">
    <summary><span><b>${esc(c.titulo)}</b>${c.resumo ? `<small>${esc(c.resumo)}</small>` : ''}</span>${c.bloqueado ? '<em class="area-pausado">Pausado</em>' : ''}${GLIFO.seta}</summary>
    <div class="area-item-corpo">
      <p>${comLinks(c.resumo)}</p>
      ${c.para_quem ? `<h4>Quem tem direito</h4><p>${comLinks(c.para_quem)}</p>` : ''}
      ${passos}${docs}
      ${c.contatos ? `<h4>Contato</h4><p>${comLinks(c.contatos)}</p>` : ''}
      ${links}${pedido}
    </div></details>`;
}

async function telaConteudos(secao) {
  const d = await carregarConteudos();
  const itens = d.conteudos.filter((c) => c.secao === secao);
  const categorias = [...new Set(itens.map((c) => c.categoria))];
  const titulo = secao === 'beneficio' ? 'Benefícios' : 'Orientações e normas';
  tela.innerHTML = `<h1 class="area-ola">${titulo}</h1>
    ${secao === 'beneficio' && !d.com_direitos ? '<div class="area-cartao area-alerta">Os seus benefícios estão pausados. Você continua vendo tudo, mas os pedidos voltam quando a situação for regularizada.</div>' : ''}
    ${secao === 'orientacao' ? '<p class="area-sub">Como fazer tudo certinho: normas do sindicato, tributos, convenção coletiva e materiais do mercado.</p>' : '<p class="area-sub">Toque em cada um para ver quem tem direito, o passo a passo e os contatos.</p>'}
    <input type="search" class="area-busca" id="busca" placeholder="Buscar">
    ${categorias.map((cat) => `<h2 class="area-titulo" data-cat>${esc(cat)}</h2>${itens.filter((c) => c.categoria === cat).map(itemConteudo).join('')}`).join('') || '<div class="area-cartao">Nada publicado ainda.</div>'}`;
  $('#busca').addEventListener('input', (ev) => {
    const t = ev.target.value.trim().toLowerCase();
    tela.querySelectorAll('.area-item').forEach((el) => { el.hidden = Boolean(t) && !el.textContent.toLowerCase().includes(t); });
    tela.querySelectorAll('[data-cat]').forEach((h) => {
      let n = h.nextElementSibling;
      let algum = false;
      while (n && !n.matches('[data-cat]')) { if (n.matches('.area-item') && !n.hidden) algum = true; n = n.nextElementSibling; }
      h.hidden = !algum;
    });
  });
  const alvo = location.hash.split('?')[1]?.match(/item=(\d+)/)?.[1];
  if (alvo) { const el = $(`#c${alvo}`); if (el) { el.open = true; el.scrollIntoView({ block: 'start' }); } }
  tela.querySelectorAll('[data-pedir]').forEach((b) => b.addEventListener('click', () => {
    const c = itens.find((x) => String(x.id) === b.dataset.pedir);
    formPedido(c);
  }));
}

function formPedido(c = null) {
  abrirJanela(`<form id="f-pedido">
    <h2>${c ? esc(c.rotulo_pedido || 'Fazer pedido') : 'Novo pedido'}</h2>
    ${c ? `<p class="suave">${esc(c.titulo)}</p>` : '<label>Assunto <input type="text" name="assunto" maxlength="120" required></label>'}
    <label>${c ? 'Observações' : 'O que você precisa'} ${c ? '<span class="opcional">(opcional)</span>' : ''}<textarea name="texto" rows="4" maxlength="3000" ${c ? '' : 'required'}
      placeholder="${c ? 'Ex.: nomes dos dependentes, melhor dia e horário' : ''}"></textarea></label>
    <label>Anexar arquivo <span class="opcional">(opcional: PDF ou foto)</span><input type="file" name="arquivo" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"></label>
    <div class="aviso erro aviso-form" hidden></div>
    <div class="linha"><button class="botao verde" type="submit">Enviar pedido</button><button class="botao claro" type="button" data-fechar>Voltar</button></div>
  </form>`);
  aoEnviar($('#f-pedido'), async (v, form) => {
    const r = await api('/api/area/pedidos', { body: { conteudo_id: c?.id, assunto: v.assunto, texto: v.texto } });
    const f = form.arquivo.files[0];
    if (f) await api(`/api/area/pedidos/${r.id}/arquivos?nome=${encodeURIComponent(f.name)}`, { raw: f }).catch((e) => alert(`O pedido foi enviado, mas o arquivo não: ${e.message}`));
    janela.close();
    location.hash = '#/pedidos';
  });
}

// ---------- Contribuições ----------
async function telaContribuicoes() {
  eu = await api('/api/area/eu');
  const d = await api('/api/area/contribuicoes');
  const a = eu.associado;
  const sit = (c) => (c.situacao === 'paga' ? `<span class="area-selo bom">Paga em ${dia(c.pago_em)}</span>`
    : c.atrasada ? '<span class="area-selo ruim">Atrasada</span>' : '<span class="area-selo">Em aberto</span>');
  tela.innerHTML = `<h1 class="area-ola">Contribuições</h1>
    ${a.atrasadas ? `<div class="area-cartao area-alerta"><b>${real(a.valor_atrasado)} em atraso</b> desde ${dia(a.atraso_desde)}. Se já pagou, mande o comprovante.</div>` : ''}
    <div class="area-cartao">${eu.como_pagar ? `<h2>Como pagar</h2><p>${comLinks(eu.como_pagar)}</p>` : ''}
      <button class="area-botao mini" id="comprovante" style="margin-top:${eu.como_pagar ? '6px' : '0'}">Enviar comprovante de pagamento</button></div>
    ${d.linhas.length ? `<div class="area-cartao area-lista">${d.linhas.map((c) => `<div class="area-linha">
      <span><b>${esc(c.descricao)}${c.parcela ? ` · ${c.parcela}/${c.parcelas}` : ''}</b><small>${esc(/^\d{4}-\d{2}$/.test(c.competencia) ? `${competencia(c.competencia)} · ` : '')}vence ${dia(c.vencimento)}${Number(c.desconto) > 0 && c.situacao !== 'paga' ? ` · desconto de ${real(c.desconto)}` : ''}</small></span>
      <span class="area-valor">${real(c.valor_pago || c.valor)}${sit(c)}</span></div>`).join('')}</div>` : '<div class="area-cartao">Nenhuma contribuição lançada.</div>'}`;
  $('#comprovante').addEventListener('click', () => {
    formPedido();
    const f = $('#f-pedido');
    f.assunto.value = 'Comprovante de pagamento';
    f.texto.value = 'Segue o comprovante de pagamento.';
  });
}

// ---------- Pedidos ----------
async function telaPedidos() {
  const d = await api('/api/area/pedidos');
  const selo = (s) => `<span class="area-selo ${s === 'atendido' ? 'bom' : s === 'recusado' ? 'ruim' : ''}">${esc(d.pedido_status[s])}</span>`;
  tela.innerHTML = `<div class="linha entre"><h1 class="area-ola">Pedidos</h1><button class="area-botao mini" id="novo">Novo pedido</button></div>
    <p class="area-sub">A resposta do Sincor-GO aparece aqui.</p>
    ${d.linhas.length ? d.linhas.map((p) => `<div class="area-cartao">
      <div class="linha entre"><b>${esc(p.assunto)}</b>${selo(p.status)}</div>
      <small class="area-quando">${new Date(p.criado_em).toLocaleDateString('pt-BR')}${p.conteudo && p.conteudo !== p.assunto ? ` · ${esc(p.conteudo)}` : ''}</small>
      ${p.texto ? `<p>${esc(p.texto)}</p>` : ''}
      ${p.arquivos.length ? `<div class="area-links">${p.arquivos.map((f) => `<a href="/api/area/pedidos/arquivos/${f.id}?ver=1" target="_blank" rel="noopener">${GLIFO.arquivo}${esc(f.nome)}</a>`).join('')}</div>` : ''}
      ${p.resposta ? `<div class="area-resposta"><b>Sincor-GO</b><p>${comLinks(p.resposta)}</p></div>` : ''}
    </div>`).join('') : '<div class="area-cartao">Você ainda não fez pedidos.</div>'}`;
  $('#novo').addEventListener('click', () => formPedido());
}

// ---------- Meus dados ----------
function telaDados() {
  const a = eu.associado;
  tela.innerHTML = `<h1 class="area-ola">Meus dados</h1>
    <div class="area-cartao"><dl class="dados">
      <dt>Nome</dt><dd>${esc(a.nome)}</dd>
      <dt>${a.documento.length === 11 ? 'CPF' : 'CNPJ'}</dt><dd>${esc(fmtDoc(a.documento))}</dd>
      ${a.susep ? `<dt>SUSEP</dt><dd>${esc(a.susep)}</dd>` : ''}
      <dt>Situação</dt><dd>${esc(a.status_nome)}</dd>
      ${a.filiado_em ? `<dt>Associado desde</dt><dd>${dia(a.filiado_em)}</dd>` : ''}
    </dl><p class="pequeno suave" style="margin:10px 0 0">Para mudar nome, documento ou SUSEP, faça um pedido.</p></div>
    <form class="area-cartao" id="f-dados"><h2>Contato</h2>
      <label>E-mail <input type="email" name="email" maxlength="160" autocapitalize="none" value="${esc(a.email || '')}"></label>
      <label>Celular <input type="tel" name="telefone" data-mascara="tel" value="${esc(a.telefone ? fmtTel(a.telefone) : '')}"></label>
      <h2 style="margin-top:14px">Endereço</h2>
      <div class="grade endereco">
        <label class="e-cep">CEP <input type="text" name="cep" inputmode="numeric" autocomplete="postal-code" data-mascara="cep" data-busca-cep value="${esc(a.cep ? `${a.cep.slice(0, 5)}-${a.cep.slice(5)}` : '')}"></label>
        <label class="e-rua">Rua <input type="text" name="rua" maxlength="160" autocomplete="address-line1" value="${esc(a.rua || '')}"></label>
        <label class="e-num">Número <input type="text" name="numero" maxlength="20" value="${esc(a.numero || '')}"></label>
        <label class="e-comp">Complemento <input type="text" name="complemento" maxlength="80" autocomplete="address-line2" value="${esc(a.complemento || '')}"></label>
        <label class="e-bairro">Bairro <input type="text" name="bairro" maxlength="80" value="${esc(a.bairro || '')}"></label>
        <label class="e-cidade">Cidade <input type="text" name="cidade" maxlength="80" autocomplete="address-level2" value="${esc(a.cidade || '')}"></label>
        <label class="e-uf">UF <input type="text" name="uf" maxlength="2" autocapitalize="characters" autocomplete="address-level1" value="${esc(a.uf || '')}"></label>
      </div>
      <div class="aviso erro aviso-form" hidden></div><div class="aviso ok" id="dados-ok" hidden>Salvo.</div>
      <button class="botao" type="submit">Salvar</button></form>
    <form class="area-cartao" id="f-senha"><h2>Trocar a senha</h2>
      <label>Senha atual <input type="password" name="atual" autocomplete="current-password" required></label>
      <label>Nova senha (mínimo 8 caracteres) <input type="password" name="nova" minlength="8" autocomplete="new-password" required></label>
      <div class="aviso erro aviso-form" hidden></div><div class="aviso ok" id="senha-ok" hidden>Senha trocada. Os outros aparelhos saíram.</div>
      <button class="botao" type="submit">Trocar</button></form>
    <button class="area-botao claro" id="sair">${GLIFO.sair}Sair</button>`;
  mascaras(tela);
  aoEnviar($('#f-dados'), async (v) => { $('#dados-ok').hidden = true; await api('/api/area/dados', { method: 'PATCH', body: v }); eu = await api('/api/area/eu'); $('#dados-ok').hidden = false; });
  aoEnviar($('#f-senha'), async (v, f) => { $('#senha-ok').hidden = true; await api('/api/area/senha', { body: v }); f.reset(); $('#senha-ok').hidden = false; });
  $('#sair').addEventListener('click', async () => { await api('/api/area/sair', { method: 'POST' }); eu = null; location.hash = ''; telaEntrar(); });
}

// ---------- Navegação ----------
async function rota() {
  if (janela.open) janela.close();
  const secao = location.hash.split('?')[0].split('/')[1] || 'inicio';
  const telas = { inicio: telaInicio, beneficios: () => telaConteudos('beneficio'), orientacoes: () => telaConteudos('orientacao'), contribuicoes: telaContribuicoes, pedidos: telaPedidos, dados: telaDados };
  const atual = telas[secao] ? secao : 'inicio';
  document.body.classList.remove('fora');
  $('#topo').hidden = false;
  $('#abas').innerHTML = ABAS.map(([t, n, curto]) => `<a href="#/${t}" class="${t === atual ? 'ativo' : ''}" ${t === atual ? 'aria-current="page"' : ''} aria-label="${n}">${GLIFO[t]}<span class="aba-longo">${n}</span><span class="aba-curto">${curto || n}</span></a>`).join('');
  $('#eu').innerHTML = `<span>${esc(iniciais(eu.associado.nome))}</span>`;
  $('#eu').classList.toggle('ativo', atual === 'dados');
  try {
    await telas[atual]();
    window.scrollTo(0, 0);
  } catch (e) {
    if (e.status === 401) return telaEntrar();
    tela.innerHTML = `<div class="area-cartao area-alerta">${esc(e.message)}</div>`;
  }
}

async function iniciar() {
  const convite = location.hash.match(/^#\/convite\/([\w-]+)/);
  if (convite) return telaConvite(convite[1]);
  try {
    eu = await api('/api/area/eu');
  } catch {
    return telaEntrar();
  }
  rota();
}
window.addEventListener('hashchange', () => {
  if (/^#\/convite\//.test(location.hash)) iniciar();
  else if (eu) rota();
});
iniciar();
