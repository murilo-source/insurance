// Recepção da sede: registra quem chega, o motivo e a saída.
import { api, esc, $, fmtHora, fmtTel, mascaras, dadosForm } from '/comum.js';

const linha = (v, admin) => `
  <li class="registro">
    <div class="linha entre" style="gap:6px"><b>${esc(v.nome)}</b><span class="selo ${v.saida ? '' : 'verde'}">${v.saida ? `Saiu ${fmtHora(v.saida)}` : 'Na sede'}</span></div>
    <div class="pequeno">${esc([v.motivo, v.empresa].filter(Boolean).join(' · '))}</div>
    <div class="pequeno suave">${esc([`Entrou ${fmtHora(v.entrada)}`, v.cpf, v.telefone && fmtTel(v.telefone), v.registrado_por && `por ${v.registrado_por}`].filter(Boolean).join(' · '))}</div>
    ${v.observacao ? `<div class="pequeno">${esc(v.observacao)}</div>` : ''}
    <div class="linha" style="margin-top:8px">
      ${v.saida ? '' : `<button type="button" class="botao mini" data-saida="${v.id}">Registrar saída</button>`}
      ${admin ? `<button type="button" class="botao perigo mini" data-apagar="${v.id}">Apagar</button>` : ''}
    </div>
  </li>`;

export async function telaVisitas(tela, admin) {
  const mesAtual = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
  const filtro = { mes: mesAtual, busca: '' };
  const inicial = await api('/api/visitas');
  tela.innerHTML = `
    <h1>Visitas</h1>
    <form class="cartao" id="f-visita">
      <h3>Registrar chegada</h3>
      <div class="grade">
        <label>CPF <span class="opcional">(opcional, preenche o resto)</span><input type="text" name="cpf" inputmode="numeric" data-mascara="cpf" data-preenche="nome"></label>
        <label>Nome <input type="text" name="nome" required></label>
        <label>Corretora <span class="opcional">(opcional)</span><input type="text" name="empresa"></label>
        <label>Celular <span class="opcional">(opcional)</span><input type="tel" name="telefone" inputmode="numeric" data-mascara="tel"></label>
        <label>Motivo <select name="motivo" required><option value="">Escolha</option>${inicial.motivos.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
        <label>Observação <span class="opcional">(opcional)</span><input type="text" name="observacao" maxlength="300"></label>
      </div>
      <p class="pequeno suave" style="margin-top:0">Estes dados servem para o controle de acesso à sede. Avise a pessoa.</p>
      <div class="aviso erro aviso-form" hidden></div>
      <button class="botao" type="submit">Registrar entrada</button>
    </form>
    <h2>Hoje e quem ainda está</h2>
    <ul class="lista-registro" id="visitas-hoje"></ul>
    <h2 style="margin-top:24px">Histórico</h2>
    <div class="cartao">
      <div class="grade">
        <label>Mês <input type="month" data-filtro="mes" value="${mesAtual}"></label>
        <label>Nome ou corretora <input type="search" data-filtro="busca"></label>
      </div>
      <div class="linha entre"><span class="pequeno suave" id="total-visitas"></span>${admin ? '<a class="botao claro mini" id="baixar-visitas" download>Baixar planilha</a>' : ''}</div>
    </div>
    <ul class="lista-registro" id="visitas-mes"></ul>`;
  mascaras(tela);

  const consulta = () => new URLSearchParams(Object.entries(filtro).filter(([, v]) => v)).toString();
  let pedido = 0;
  const carregar = async () => {
    const meu = ++pedido;
    const r = await api(`/api/visitas?${consulta()}`);
    if (meu !== pedido || !$('#visitas-hoje')) return;
    $('#visitas-hoje').innerHTML = r.hoje.map((v) => linha(v, admin)).join('') || '<li class="cartao suave">Ninguém registrado hoje.</li>';
    $('#visitas-mes').innerHTML = r.itens.map((v) => linha(v, admin)).join('') || '<li class="cartao suave">Nenhuma visita neste mês.</li>';
    $('#total-visitas').textContent = `${r.itens.length} ${r.itens.length === 1 ? 'visita' : 'visitas'}`;
    if (admin) $('#baixar-visitas').href = `/api/visitas.csv?${consulta()}`;
  };

  const form = $('#f-visita');
  form.cpf.addEventListener('input', async () => {
    const cpf = form.cpf.value.replace(/\D/g, '');
    if (cpf.length !== 11) return;
    const { pessoa } = await api(`/api/visitas/pessoa?cpf=${cpf}`).catch(() => ({}));
    if (!pessoa || form.cpf.value.replace(/\D/g, '') !== cpf) return;
    if (!form.nome.value) form.nome.value = pessoa.nome || '';
    if (!form.empresa.value) form.empresa.value = pessoa.empresa || '';
    if (!form.telefone.value && pessoa.telefone) form.telefone.value = fmtTel(pessoa.telefone);
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const aviso = form.querySelector('.aviso-form');
    const botao = form.querySelector('button[type=submit]');
    aviso.hidden = true;
    botao.disabled = true;
    try {
      await api('/api/visitas', { body: dadosForm(form) });
      form.reset();
      await carregar();
    } catch (x) { aviso.textContent = x.message; aviso.hidden = false; }
    botao.disabled = false;
  });
  let espera;
  tela.querySelectorAll('[data-filtro]').forEach((c) => c.addEventListener(c.type === 'search' ? 'input' : 'change', () => {
    filtro[c.dataset.filtro] = c.value.trim();
    clearTimeout(espera);
    espera = setTimeout(carregar, c.type === 'search' ? 350 : 0);
  }));
  // Um só ouvinte para as duas listas.
  for (const id of ['#visitas-hoje', '#visitas-mes']) {
    $(id).addEventListener('click', async (e) => {
      const saida = e.target.closest('[data-saida]');
      const apagar = e.target.closest('[data-apagar]');
      if (apagar && apagar.dataset.certeza !== '1') { apagar.dataset.certeza = '1'; apagar.textContent = 'Toque de novo'; return; }
      if (saida) await api(`/api/visitas/${saida.dataset.saida}/saida`, { method: 'POST' }).catch(() => {});
      if (apagar) await api(`/api/visitas/${apagar.dataset.apagar}`, { method: 'DELETE' });
      if (saida || apagar) carregar();
    });
  }
  await carregar();
}
