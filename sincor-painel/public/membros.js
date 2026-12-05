// Membros e acessos: pessoas, módulos e perfis; convite de primeiro acesso e termo de sigilo.
import { api, esc, $, fmtHora, dadosForm } from '/comum.js';
import { GLIFO } from '/menu.js';

let ui; // { tela, abrirJanela, aoEnviar, janela }
export function prepararMembros(u) { ui = u; }

const iniciais = (n) => String(n || '').trim().split(/\s+/).filter(Boolean).map((p) => p[0]).filter((c) => /\p{L}/u.test(c)).slice(0, 2).join('').toUpperCase();
const dia = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '');
const diasAte = (v, hoje) => Math.round((Date.parse(`${v}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 864e5);
const maiuscula = (t) => String(t || '').replace(/^./, (c) => c.toUpperCase());
const opcoes = (pares, atual) => pares.map(([v, t]) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(t)}</option>`).join('');

function formulario(titulo, campos, botao, enviar, { perigo = false } = {}) {
  ui.abrirJanela(`<form id="f-janela">
    <h2>${esc(titulo)}</h2>${campos}
    <div class="aviso erro aviso-form" hidden></div>
    <div class="linha"><button class="botao ${perigo ? 'perigo' : ''}" type="submit">${esc(botao)}</button><button class="botao claro" type="button" data-fechar>Voltar</button></div>
  </form>`);
  const form = $('#f-janela');
  form.querySelector('[data-fechar]').addEventListener('click', () => ui.janela.close());
  ui.aoEnviar(form, async () => {
    const r = await enviar(dadosForm(form));
    if (r !== false) ui.janela.close();
  });
  return form;
}

// Link de uso único: o portal não manda e-mail sozinho; quem libera copia ou manda pelo WhatsApp.
export function janelaLink(u, link, nome) {
  const url = `${location.origin}${link}`;
  const texto = `Olá, ${String(nome).split(' ')[0]}! Este é o seu link para criar a senha do portal do Sincor-GO: ${url}`;
  u.abrirJanela(`<h2>Link de acesso</h2>
    <p>Envie para <b>${esc(nome)}</b>. Vale por 7 dias e uma vez só.</p>
    <input type="text" readonly value="${esc(url)}" id="link-convite" style="width:100%">
    <div class="linha" style="margin-top:12px">
      <button type="button" class="botao" id="copiar-convite">Copiar link</button>
      <a class="botao claro" href="https://wa.me/?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">Enviar pelo WhatsApp</a>
      <button type="button" class="botao claro" data-fechar>Fechar</button>
    </div>`);
  $('#copiar-convite').addEventListener('click', async (ev) => {
    try { await navigator.clipboard.writeText(url); ev.target.textContent = 'Link copiado'; } catch { $('#link-convite').select(); }
  });
  u.janela.querySelector('[data-fechar]').addEventListener('click', () => u.janela.close());
}

function selos(p, hoje) {
  const s = [];
  if (!p.ativo) s.push('<span class="selo vermelho">Suspensa</span>');
  else if (p.valido_ate && p.valido_ate < hoje) s.push(`<span class="selo vermelho">Venceu ${dia(p.valido_ate)}</span>`);
  else if (p.valido_ate && diasAte(p.valido_ate, hoje) <= 7) s.push(`<span class="selo ouro">Vence ${dia(p.valido_ate)}</span>`);
  if (p.ativo && p.trocar_senha) s.push(`<span class="selo ${p.convite_aberto ? 'ouro' : ''}">${p.convite_aberto ? 'Convite enviado' : 'Ainda não entrou'}</span>`);
  return s.join(' ');
}
function chips(p, d) {
  const c = Object.entries(p.acessos).map(([m, perfil]) => `<span class="chip">${esc(d.modulos[m])} · ${esc(d.perfis[m]?.[perfil]?.[0] || perfil)}</span>`);
  if (p.comite_funcao) c.push(`<span class="chip">Comitê · ${esc(d.funcoes[p.comite_funcao] || p.comite_funcao)}</span>`);
  return c.length ? c.join('') : '<span class="chip cinza">Sem módulos</span>';
}

// ---------- Pessoas ----------
export async function telaPessoasAcesso() {
  const d = await api('/api/membros/pessoas');
  const vencendo = d.pessoas.filter((p) => p.ativo && p.valido_ate && p.valido_ate >= d.hoje && diasAte(p.valido_ate, d.hoje) <= 7).length;
  const linha = (p) => `<a class="cartao pessoa-acesso" href="#/membro/${p.id}" data-busca="${esc(`${p.nome} ${p.email} ${p.organizacao || ''}`.toLowerCase())}">
    <span class="avatar">${esc(iniciais(p.nome))}</span>
    <span class="pessoa-texto"><span class="linha entre"><b>${esc(p.nome)}</b><span class="linha">${selos(p, d.hoje)}</span></span>
      <span class="pequeno suave">${esc([p.email, d.vinculos[p.vinculo], p.organizacao].filter(Boolean).join(' · '))}</span>
      <span class="chips">${chips(p, d)}</span></span></a>`;
  ui.tela.innerHTML = `
    <div class="linha entre"><h1>Pessoas</h1><button type="button" class="botao" id="nova-pessoa">Nova pessoa</button></div>
    ${vencendo ? `<div class="aviso atencao">${vencendo === 1 ? '1 acesso vence' : `${vencendo} acessos vencem`} nos próximos 7 dias.</div>` : ''}
    <input type="search" id="busca-pessoa" placeholder="Buscar por nome, e-mail ou empresa" style="width:100%;margin-bottom:14px">
    <div id="lista-pessoas">${d.pessoas.map(linha).join('')}</div>`;
  $('#busca-pessoa').addEventListener('input', (ev) => {
    const t = ev.target.value.trim().toLowerCase();
    ui.tela.querySelectorAll('.pessoa-acesso').forEach((a) => { a.hidden = Boolean(t) && !a.dataset.busca.includes(t); });
  });
  $('#nova-pessoa').addEventListener('click', () => {
    const form = formulario('Nova pessoa', `
      <label>Nome <input type="text" name="nome" required maxlength="120"></label>
      <label>E-mail <input type="email" name="email" required maxlength="160" autocapitalize="none"></label>
      <label>Vínculo <select name="vinculo">${opcoes(Object.entries(d.vinculos), 'funcionario')}</select></label>
      <div class="grade" id="campos-terceiro" hidden>
        <label>Empresa <input type="text" name="organizacao" maxlength="120" placeholder="Ex.: agência de marketing"></label>
        <label>Acesso até <input type="date" name="valido_ate" min="${d.hoje}"></label>
      </div>
      <p class="pequeno suave">A pessoa recebe um link para criar a própria senha. Os módulos são liberados na ficha.</p>`,
    'Cadastrar', async (v) => {
      const r = await api('/api/membros/pessoas', { body: v });
      location.hash = `#/membro/${r.id}`;
      setTimeout(() => janelaLink(ui, r.link, v.nome), 60);
      return false;
    });
    const terceiro = () => {
      const sim = form.vinculo.value === 'terceiro';
      $('#campos-terceiro').hidden = !sim;
      form.organizacao.required = sim;
      form.valido_ate.required = sim;
    };
    form.vinculo.addEventListener('change', terceiro);
  });
}

// ---------- Ficha da pessoa ----------
export async function telaPessoaAcesso(id) {
  const d = await api(`/api/membros/pessoas/${Number(id)}`);
  const p = d.pessoa;
  const terceiro = p.vinculo === 'terceiro';
  const travado = d.eu || !p.ativo;
  const recarregar = () => telaPessoaAcesso(id);
  const linhaModulo = (m) => {
    const perfis = Object.entries(d.perfis[m]);
    const atual = p.acessos[m];
    const fechado = terceiro && m === 'membros';
    const sub = fechado ? 'Fechado para terceiros' : atual ? d.perfis[m][atual][1] : 'Sem acesso';
    return `<div class="modulo-acesso ${fechado ? 'travado' : ''}">
      <label class="interruptor" title="${atual ? 'Retirar o acesso' : 'Liberar o acesso'}"><input type="checkbox" data-modulo="${m}" ${atual ? 'checked' : ''} ${travado || fechado ? 'disabled' : ''}><span class="trilho"></span></label>
      <span class="nome">${GLIFO[m === 'membros' ? 'membros' : m]}<span><b>${esc(d.modulos[m])}</b><small>${esc(sub)}</small></span></span>
      ${fechado ? '<span></span>' : `<select data-perfil="${m}" ${!atual || travado ? 'disabled' : ''} aria-label="Perfil em ${esc(d.modulos[m])}">${opcoes(perfis.map(([k, [nome]]) => [k, nome]), atual || perfis[perfis.length - 1][0])}</select>`}
    </div>`;
  };
  const comite = `<div class="modulo-acesso travado">
      <label class="interruptor"><input type="checkbox" ${p.comite_funcao ? 'checked' : ''} disabled><span class="trilho"></span></label>
      <span class="nome">${GLIFO.comite}<span><b>Comitê de Ética</b><small>${p.comite_funcao ? esc(d.funcoes[p.comite_funcao]) : terceiro ? 'Fechado para terceiros' : 'Não é membro'}</small></span></span>
      <span></span></div>`;
  ui.tela.innerHTML = `
    <p class="pequeno" style="margin:0 0 12px"><a href="#/membros">‹ Pessoas</a></p>
    <div class="cartao"><div class="cabeca-ficha"><span class="avatar grande">${esc(iniciais(p.nome))}</span>
      <div style="flex:1;min-width:0"><h1 style="margin:0">${esc(p.nome)}</h1>
        <div class="suave">${esc([p.email, d.vinculos[p.vinculo], p.organizacao].filter(Boolean).join(' · '))}</div>
        <div class="chips" style="margin-top:8px">${chips(p, d)}${terceiro && p.termo_aceito_em ? `<span class="chip cinza">Termo de sigilo aceito em ${fmtHora(p.termo_aceito_em)}</span>` : ''} ${selos(p, d.hoje)}</div></div>
      ${d.eu ? '<span class="selo">Você</span>' : `<div class="linha">
        <button type="button" class="botao claro" id="editar-pessoa">Editar</button>
        ${p.ativo ? `<button type="button" class="botao claro" id="link-pessoa">${p.trocar_senha ? 'Novo convite' : 'Link de nova senha'}</button>` : ''}
        <button type="button" class="botao ${p.ativo ? 'perigo' : ''}" id="ativo-pessoa">${p.ativo ? 'Suspender' : 'Reativar'}</button></div>`}
    </div></div>
    <div class="duas-colunas">
      <div class="cartao"><h2>Módulos</h2>
        ${d.eu ? '<p class="pequeno suave">Os seus acessos são alterados por outro administrador.</p>' : ''}
        ${Object.keys(d.perfis).map(linhaModulo).join('')}${comite}</div>
      <div class="cartao"><h2>Acesso</h2>
        <dl class="dados">
          <dt>Último acesso</dt><dd>${p.ultimo_acesso ? fmtHora(p.ultimo_acesso) : 'Nunca entrou'}</dd>
          <dt>Aparelhos abertos</dt><dd>${d.aparelhos}</dd>
          <dt>Validade</dt><dd>${p.valido_ate ? dia(p.valido_ate) : 'Sem prazo'}</dd>
          <dt>Cadastro</dt><dd>${fmtHora(p.criado_em)}</dd>
        </dl>
        <h3 style="margin-top:16px">Registro</h3>
        ${d.registro.length ? `<ul class="regua-acessos">${d.registro.map((r) => `<li><span>${esc(maiuscula(r.acao))}</span><small>${esc(r.autor_nome)} · ${fmtHora(r.quando)}</small></li>`).join('')}</ul>` : '<p class="pequeno suave">Nada registrado ainda.</p>'}
      </div>
    </div>`;
  const mudar = async (m, perfil) => {
    try { await api(`/api/membros/pessoas/${p.id}/acessos/${m}`, { method: 'PUT', body: { perfil } }); } catch (e) { alert(e.message); }
    await recarregar();
  };
  ui.tela.querySelectorAll('[data-modulo]').forEach((c) => c.addEventListener('change', () => {
    const perfis = Object.keys(d.perfis[c.dataset.modulo]);
    mudar(c.dataset.modulo, c.checked ? perfis[perfis.length - 1] : null);
  }));
  ui.tela.querySelectorAll('[data-perfil]').forEach((s) => s.addEventListener('change', () => mudar(s.dataset.perfil, s.value)));
  $('#editar-pessoa')?.addEventListener('click', () => {
    const form = formulario('Editar cadastro', `
      <label>Nome <input type="text" name="nome" required maxlength="120" value="${esc(p.nome)}"></label>
      <label>Vínculo <select name="vinculo">${opcoes(Object.entries(d.vinculos), p.vinculo)}</select></label>
      <div class="grade">
        <label>Empresa <span class="opcional">(terceiros)</span><input type="text" name="organizacao" maxlength="120" value="${esc(p.organizacao || '')}"></label>
        <label>Acesso até <span class="opcional">(obrigatório para terceiros)</span><input type="date" name="valido_ate" value="${esc(p.valido_ate || '')}" min="${d.hoje}"></label>
      </div>`,
    'Salvar', async (v) => { await api(`/api/membros/pessoas/${p.id}`, { method: 'PATCH', body: v }); await recarregar(); });
    form.nome.focus();
  });
  $('#link-pessoa')?.addEventListener('click', async () => {
    const r = await api(`/api/membros/pessoas/${p.id}/convite`, { method: 'POST' });
    await recarregar();
    janelaLink(ui, r.link, p.nome);
  });
  $('#ativo-pessoa')?.addEventListener('click', () => {
    formulario(p.ativo ? `Suspender ${p.nome}` : `Reativar ${p.nome}`, p.ativo
      ? '<p>A pessoa sai de todos os aparelhos na hora e não entra mais em nenhum módulo. O histórico fica.</p>'
      : '<p>A pessoa volta a entrar com os módulos que estão marcados.</p>',
    p.ativo ? 'Suspender' : 'Reativar', async () => { await api(`/api/membros/pessoas/${p.id}/ativo`, { body: { ativo: !p.ativo } }); await recarregar(); }, { perigo: p.ativo });
  });
}

// ---------- Registro geral ----------
export async function telaRegistroAcessos() {
  const r = await api('/api/membros/registro');
  ui.tela.innerHTML = `<h1>Registro</h1>
    ${r.length ? `<div class="cartao"><ul class="regua-acessos">${r.map((x) => `<li><span>${x.alvo_id ? `<a href="#/membro/${x.alvo_id}">${esc(x.alvo_nome || '')}</a>: ` : ''}${esc(x.alvo_id ? x.acao : maiuscula(x.acao))}</span>
      <small>${esc(x.autor_nome)} · ${fmtHora(x.quando)}</small></li>`).join('')}</ul></div>` : '<p class="suave">Nada registrado ainda.</p>'}`;
}

// ---------- Convite: criar a senha (antes do login) ----------
const OLHO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const termoHtml = (itens) => `<div class="termo-sigilo"><b>Termo de sigilo</b><ol>${itens.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
  <label class="marcar"><input type="checkbox" name="termo" required> Li e aceito o termo de sigilo</label></div>`;

export async function telaConvite(token, depois) {
  $('#topo').hidden = true;
  $('#menu').innerHTML = '';
  document.body.classList.add('entrada');
  let c;
  try {
    c = await api(`/api/acesso/convite/${encodeURIComponent(token)}`);
  } catch (e) {
    ui.tela.innerHTML = `<div class="login"><div class="login-marca"><img class="login-logo" src="/marca/sincor-go-40-anos.png" alt="Sincor-GO 40 anos" width="1280" height="344"><div class="login-sub">Portal</div></div>
      <div class="login-cartao"><h1>Link sem validade</h1><p>${esc(e.message)}</p><a class="login-botao" href="/admin"><span>Ir para o login</span></a></div></div>`;
    return;
  }
  ui.tela.innerHTML = `<div class="login">
    <div class="login-marca"><img class="login-logo" src="/marca/sincor-go-40-anos.png" alt="Sincor-GO 40 anos" width="1280" height="344"><div class="login-sub">Portal</div></div>
    <form class="login-cartao" id="f-convite">
      <h1>Olá, ${esc(c.nome.split(' ')[0])}</h1>
      <p class="login-texto">Crie a sua senha para entrar com <b>${esc(c.email)}</b>.</p>
      <label class="login-campo">Nova senha (mínimo 8 caracteres)
        <span class="login-senha"><input type="password" name="senha" minlength="8" autocomplete="new-password" required>
        <button type="button" id="ver-senha" aria-label="Mostrar a senha" aria-pressed="false">${OLHO}</button></span></label>
      <label class="login-campo">Repita a senha <input type="password" name="repetir" minlength="8" autocomplete="new-password" required></label>
      ${c.termo ? termoHtml(c.termo) : ''}
      <div class="aviso erro aviso-form" hidden></div>
      <button class="login-botao" type="submit"><span>Criar senha e entrar</span></button>
    </form></div>`;
  $('#ver-senha').addEventListener('click', (ev) => {
    const f = $('#f-convite');
    const mostrar = f.senha.type === 'password';
    f.senha.type = f.repetir.type = mostrar ? 'text' : 'password';
    ev.currentTarget.setAttribute('aria-pressed', String(mostrar));
  });
  ui.aoEnviar($('#f-convite'), async (v) => {
    if (v.senha !== v.repetir) throw new Error('As duas senhas não são iguais.');
    await api(`/api/acesso/convite/${encodeURIComponent(token)}`, { body: { senha: v.senha, termo: v.termo === 'on' } });
    history.replaceState(null, '', '/admin#/portal');
    await depois();
  });
}

// Terceiro que já tinha senha e ainda não aceitou o termo.
export async function telaTermo(depois, sair) {
  $('#topo').hidden = true;
  $('#menu').innerHTML = '';
  document.body.classList.add('entrada');
  const t = await api('/api/termo');
  ui.tela.innerHTML = `<div class="login"><form class="login-cartao" id="f-termo">
    <h1>Antes de entrar</h1>${termoHtml(t.termo)}
    <div class="aviso erro aviso-form" hidden></div>
    <button class="login-botao" type="submit"><span>Aceitar e entrar</span></button>
    <button type="button" class="portal-sair" id="sair-termo">Sair</button></form></div>`;
  $('#sair-termo').addEventListener('click', sair);
  ui.aoEnviar($('#f-termo'), async () => { await api('/api/termo', { body: { aceito: true } }); await depois(); });
}
