// Abas do evento: programação e palestrantes, avaliações e custos e patrocínio.
import { api, esc, $, dadosForm } from '/comum.js';

const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const virgula = (v) => (v === null || v === undefined ? '–' : Number(v).toLocaleString('pt-BR'));
// Valores em reais são longos: usam letra menor para caber no celular.
const numero = (valor, rotulo, detalhe) => `<div class="numero ${String(valor).startsWith('R$') || String(valor).startsWith('-R$') ? 'valor' : ''}"><b>${valor}</b><span>${rotulo}</span>${detalhe ? `<small>${detalhe}</small>` : ''}</div>`;

// ---------- Programação ----------
const item = (i = {}) => `
  <fieldset class="item-programa">
    <div class="grade grade-hora">
      <label>Início <input type="time" name="inicio" value="${esc(i.inicio || '')}"></label>
      <label>Fim <input type="time" name="fim" value="${esc(i.fim || '')}"></label>
    </div>
    <label>Tema ou atividade <input type="text" name="titulo" maxlength="140" value="${esc(i.titulo || '')}" placeholder="Ex.: Abertura"></label>
    <div class="grade">
      <label>Palestrante <input type="text" name="palestrante" maxlength="100" value="${esc(i.palestrante || '')}"></label>
      <label>Cargo ou empresa <input type="text" name="apresentacao" maxlength="140" value="${esc(i.apresentacao || '')}"></label>
    </div>
    <button type="button" class="botao perigo mini" data-tirar>Remover item</button>
  </fieldset>`;

export async function abaProgramacao(lugar, ev) {
  const d = await api(`/api/eventos/${ev.id}/programacao`);
  lugar.innerHTML = `
    <form class="cartao" id="f-programa">
      <h2>Programação e palestrantes</h2>
      <p class="suave pequeno">Aparece na página de inscrição e no convite. Sem as horas de palestra informadas no evento, os resultados e o certificado somam os horários daqui.</p>
      <div id="itens-programa">${(d.itens.length ? d.itens : [{}]).map(item).join('')}</div>
      <div class="aviso erro" id="erro-programa" hidden></div>
      <div class="linha">
        <button type="button" class="botao claro" id="mais-item">Adicionar item</button>
        <button type="submit" class="botao">Salvar programação</button>
        <span class="selo verde" id="programa-salvo" hidden></span>
      </div>
    </form>`;
  const itens = $('#itens-programa');
  $('#mais-item').addEventListener('click', () => itens.insertAdjacentHTML('beforeend', item()));
  itens.addEventListener('click', (e) => { if (e.target.closest('[data-tirar]')) e.target.closest('.item-programa').remove(); });
  itens.addEventListener('input', () => { $('#programa-salvo').hidden = true; });
  $('#f-programa').addEventListener('submit', async (e) => {
    e.preventDefault();
    const corpo = [...itens.querySelectorAll('.item-programa')]
      .map((f) => Object.fromEntries([...f.querySelectorAll('input')].map((c) => [c.name, c.value])));
    $('#erro-programa').hidden = true;
    try {
      const r = await api(`/api/eventos/${ev.id}/programacao`, { method: 'PUT', body: { itens: corpo } });
      $('#programa-salvo').textContent = r.horas ? `Salvo · ${virgula(r.horas)} h de programação` : 'Salvo';
      $('#programa-salvo').hidden = false;
    } catch (x) {
      $('#erro-programa').textContent = x.message;
      $('#erro-programa').hidden = false;
    }
  });
}

// ---------- Avaliações ----------
export async function abaAvaliacoes(lugar, ev) {
  const d = await api(`/api/eventos/${ev.id}/avaliacoes`);
  const r = d.resumo;
  lugar.innerHTML = `
    ${r.respostas ? `
      <div class="numeros" style="margin-bottom:16px">
        ${numero(virgula(r.nps), 'NPS', `${r.promotores} recomendam · ${r.neutros} em dúvida · ${r.detratores} não`)}
        ${numero(virgula(r.recomenda), 'nota de 0 a 10')}
        ${numero(virgula(r.conteudo), 'conteúdo, de 1 a 5')}
        ${numero(virgula(r.organizacao), 'organização, de 1 a 5')}
        ${numero(r.respostas, r.respostas === 1 ? 'resposta' : 'respostas', `de ${d.presentes} presentes`)}
      </div>` : ''}
    <div class="cartao">
      <h3>Comentários</h3>
      ${d.comentarios.length
        ? `<ul class="lista-simples">${d.comentarios.map((c) => `<li><span>${esc(c.comentario)}</span><span class="selo">Nota ${c.recomenda}</span></li>`).join('')}</ul>`
        : `<p class="suave" style="margin:0">${r.respostas ? 'Ninguém escreveu comentário.' : 'Nenhuma resposta ainda.'}</p>`}
      <p class="pequeno suave" style="margin:12px 0 0">A avaliação abre no convite de quem teve a presença confirmada, depois do horário de início, e vai por link no e-mail de agradecimento. As respostas aparecem sem nome.</p>
    </div>`;
}

// ---------- Custos e patrocínio ----------
export async function abaFinanceiro(lugar, ev) {
  const desenhar = (d) => {
    lugar.innerHTML = `
      <div class="numeros" style="margin-bottom:16px">
        ${numero(reais(d.custos), 'custos', d.custo_por_presente ? `${reais(d.custo_por_presente)} por presente` : '')}
        ${numero(reais(d.patrocinios), 'patrocínios')}
        ${numero(reais(d.saldo), 'saldo', 'patrocínios menos custos')}
      </div>
      <form class="cartao" id="f-lancamento">
        <h3>Novo lançamento</h3>
        <div class="grade">
          <label>Tipo <select name="tipo"><option value="custo">Custo</option><option value="patrocinio">Patrocínio</option></select></label>
          <label>Descrição <input type="text" name="descricao" maxlength="140" placeholder="Ex.: Café da manhã" required></label>
          <label>Valor em reais <input type="text" name="valor" inputmode="decimal" placeholder="1.250,00" required></label>
        </div>
        <div class="aviso erro aviso-form" hidden></div>
        <button class="botao" type="submit">Adicionar</button>
      </form>
      <div class="cartao">
        <h3>Lançamentos</h3>
        ${d.itens.length ? `<ul class="lista-simples">${d.itens.map((i) => `
          <li><span>${esc(i.descricao)}<br><span class="pequeno suave">${i.tipo === 'custo' ? 'Custo' : 'Patrocínio'} · lançado por ${esc(i.registrado_por || '')}</span></span>
            <b>${reais(i.valor)}</b><button type="button" class="botao perigo mini" data-apagar="${i.id}">Apagar</button></li>`).join('')}</ul>`
          : '<p class="suave" style="margin:0">Nada lançado ainda.</p>'}
      </div>`;
    const form = $('#f-lancamento');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const aviso = form.querySelector('.aviso-form');
      aviso.hidden = true;
      try {
        desenhar(await api(`/api/eventos/${ev.id}/financeiro`, { body: dadosForm(form) }));
      } catch (x) { aviso.textContent = x.message; aviso.hidden = false; }
    });
    lugar.querySelectorAll('[data-apagar]').forEach((b) => b.addEventListener('click', async () => {
      // Segundo toque confirma: apagar não tem volta.
      if (b.dataset.certeza !== '1') { b.dataset.certeza = '1'; b.textContent = 'Toque de novo'; return; }
      desenhar(await api(`/api/financeiro/${b.dataset.apagar}`, { method: 'DELETE' }));
    }));
  };
  desenhar(await api(`/api/eventos/${ev.id}/financeiro`));
}
