// Comunicação > Publicações: o que vai para o site do sindicato.
import { api, esc, $ } from '/comum.js';

const quando = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const TAMANHO = 900_000;

// Reduz a foto no próprio aparelho: pesa menos e sai sem a localização gravada pela câmera.
async function lerFoto(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (const [lado, qualidade] of [[1600, 0.85], [1600, 0.72], [1200, 0.72], [900, 0.7]]) {
      const escala = Math.min(1, lado / img.naturalWidth, lado / img.naturalHeight);
      const tela = document.createElement('canvas');
      tela.width = Math.max(1, Math.round(img.naturalWidth * escala));
      tela.height = Math.max(1, Math.round(img.naturalHeight * escala));
      const ctx = tela.getContext('2d');
      ctx.fillStyle = '#fff'; // imagem com fundo transparente não fica preta
      ctx.fillRect(0, 0, tela.width, tela.height);
      ctx.drawImage(img, 0, 0, tela.width, tela.height);
      const dados = tela.toDataURL('image/jpeg', qualidade);
      if (dados.length <= TAMANHO) return dados;
    }
    throw new Error('Essa imagem é grande demais.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function cartaoInstagram(i) {
  if (!i.ligado) {
    return `<div class="cartao"><h2>Instagram</h2>
      <p class="suave">Ainda não ligado. Quando a conta do sindicato autorizar, as publicações novas aparecem no site sozinhas, conferidas a cada 30 minutos.</p></div>`;
  }
  return `<div class="cartao"><h2>Instagram${i.perfil ? ` · @${esc(i.perfil)}` : ''}</h2>
    <p class="suave">${i.guardadas} publicações no site${i.conferido_em ? ` · conferido em ${quando(i.conferido_em)}` : ' · ainda não conferido'}. O portal confere sozinho a cada 30 minutos.</p>
    ${i.erro ? `<div class="aviso erro">${esc(i.erro)}</div>` : ''}
    <button type="button" class="botao claro mini" id="conferir-ig">Conferir agora</button>
    <span class="pequeno suave" id="resposta-ig"></span></div>`;
}

export async function telaPublicacoes(tela) {
  const { itens, instagram, no_site: noSite, site, pode_publicar: publica } = await api('/api/publicacoes');
  const publicadas = itens.filter((p) => p.publicada_em);
  const esperando = itens.filter((p) => !p.publicada_em && p.para_aprovar).length;
  // Editor: escreve e manda para aprovação; o que já está no site é de quem publica.
  const mexe = (p) => publica || !p.publicada_em;
  const situacao = (p) => (p.publicada_em ? [aparecem.has(p.id) ? 'verde' : '', aparecem.has(p.id) ? 'No site' : 'Publicada, fora das mais recentes']
    : p.para_aprovar ? ['ouro', 'Aguardando aprovação'] : ['', 'Rascunho']);
  const aparecem = new Set(publicadas.slice(0, noSite).map((p) => p.id));
  tela.innerHTML = `
    <h1>Publicações do site</h1>
    <p class="suave">Aparecem no site as ${noSite} mais recentes.${site ? ` <a href="${esc(site)}" target="_blank" rel="noopener">Abrir o site</a>` : ''}</p>
    ${publica && esperando ? `<div class="aviso atencao">${esperando === 1 ? '1 publicação aguarda' : `${esperando} publicações aguardam`} aprovação.</div>` : ''}
    <form class="cartao" id="f-publicacao" novalidate>
      <h2 id="titulo-form">Nova publicação</h2>
      <label>Título <input type="text" name="titulo" maxlength="140" required></label>
      <label>Texto <textarea name="texto" rows="8" maxlength="6000" required></textarea></label>
      <label>Foto <span class="opcional">(opcional)</span>
        <input type="file" id="foto" accept="image/jpeg,image/png,image/webp" style="display:block;margin-top:4px;max-width:100%"></label>
      <div id="previa-foto" hidden>
        <img alt="Foto escolhida" style="display:block;max-width:min(360px,100%);max-height:260px;border-radius:12px">
        <button type="button" class="botao claro mini" id="tirar-foto" style="margin-top:8px">Tirar a foto</button>
      </div>
      <div class="aviso erro aviso-form" hidden></div>
      <div class="linha">
        ${publica ? '<button class="botao" type="submit" data-publicar="1">Publicar no site</button>' : '<button class="botao" type="submit" data-aprovar="1" id="aprovar">Enviar para aprovação</button>'}
        <button class="botao claro" type="submit" data-publicar="" id="rascunho">Salvar rascunho</button>
        <button class="botao claro" type="button" id="cancelar" hidden>Cancelar edição</button>
      </div>
    </form>
    ${itens.length ? itens.map((p) => `
      <article class="cartao">
        <div class="linha" style="align-items:flex-start">
          ${p.foto ? `<img src="${esc(p.foto)}" alt="" style="width:96px;height:96px;object-fit:cover;border-radius:12px">` : ''}
          <div style="flex:1;min-width:0">
            <span class="selo ${situacao(p)[0]}">${situacao(p)[1]}</span>
            <h3 style="margin:8px 0 4px;overflow-wrap:anywhere">${esc(p.titulo)}</h3>
            <div class="pequeno suave">${p.publicada_em ? `Publicada em ${quando(p.publicada_em)}` : 'Ainda não publicada'} · ${esc(p.autor_nome)}</div>
          </div>
        </div>
        <p class="pequeno" style="white-space:pre-line;overflow-wrap:anywhere">${esc(p.texto.length > 220 ? `${p.texto.slice(0, 220)}…` : p.texto)}</p>
        ${mexe(p) ? `<div class="linha">
          <button type="button" class="botao claro mini" data-editar="${p.id}">Editar</button>
          ${publica ? `<button type="button" class="botao ${p.para_aprovar && !p.publicada_em ? '' : 'claro'} mini" data-no-site="${p.id}" data-ativo="${p.publicada_em ? '' : '1'}">${p.publicada_em ? 'Tirar do site' : 'Publicar no site'}</button>` : ''}
          <button type="button" class="botao perigo mini" data-excluir="${p.id}">Excluir</button>
        </div>` : ''}
      </article>`).join('') : '<p class="suave">Nenhuma publicação ainda.</p>'}
    ${publica ? cartaoInstagram(instagram) : ''}`;

  const form = $('#f-publicacao');
  const aviso = form.querySelector('.aviso-form');
  const previa = $('#previa-foto');
  let editando = null; // a publicação aberta para editar
  let fotoNova = null;
  let tirar = false;
  const avisar = (m) => { aviso.textContent = m; aviso.hidden = !m; };
  const prever = () => {
    const origem = fotoNova || (!tirar && editando?.foto) || '';
    previa.hidden = !origem;
    if (origem) previa.querySelector('img').src = origem;
  };
  const redesenhar = () => telaPublicacoes(tela);

  $('#foto').addEventListener('change', async () => {
    avisar('');
    const arquivo = $('#foto').files[0];
    try {
      fotoNova = arquivo ? await lerFoto(arquivo) : null;
      if (fotoNova) tirar = false;
    } catch (e) {
      fotoNova = null;
      avisar(/grande/.test(e.message) ? e.message : 'Não consegui abrir essa imagem. Use JPG ou PNG.');
    }
    prever();
  });
  $('#tirar-foto').addEventListener('click', () => { fotoNova = null; tirar = true; $('#foto').value = ''; prever(); });
  $('#cancelar').addEventListener('click', redesenhar);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    avisar('');
    const publicar = publica && Boolean(e.submitter?.dataset.publicar);
    const aprovar = Boolean(e.submitter?.dataset.aprovar);
    const botoes = form.querySelectorAll('button');
    botoes.forEach((b) => { b.disabled = true; });
    try {
      const corpo = { titulo: form.titulo.value, texto: form.texto.value, foto: fotoNova, tirar_foto: tirar, publicar, aprovar };
      if (editando) {
        await api(`/api/publicacoes/${editando.id}`, { method: 'PUT', body: corpo });
        // Rascunho aberto para editar: o botão de publicar salva e põe no ar.
        if (publicar && !editando.publicada_em) await api(`/api/publicacoes/${editando.id}/no-site`, { body: { ativo: true } });
      } else await api('/api/publicacoes', { body: corpo });
      await redesenhar();
    } catch (x) {
      avisar(x.message);
      botoes.forEach((b) => { b.disabled = false; });
    }
  });

  tela.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => {
    editando = itens.find((p) => p.id === Number(b.dataset.editar));
    fotoNova = null; tirar = false;
    form.titulo.value = editando.titulo; form.texto.value = editando.texto; $('#foto').value = '';
    $('#titulo-form').textContent = 'Editar publicação';
    // Quem está no ar continua no ar: aqui só se salva. Tirar do site é no botão do cartão.
    const principal = form.querySelector('[data-publicar="1"], [data-aprovar="1"]');
    if (principal) principal.hidden = Boolean(editando.publicada_em);
    $('#rascunho').textContent = editando.publicada_em ? 'Salvar alterações' : 'Salvar rascunho';
    $('#cancelar').hidden = false;
    avisar('');
    prever();
    form.scrollIntoView({ behavior: 'smooth' });
  }));
  tela.querySelectorAll('[data-no-site]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await api(`/api/publicacoes/${b.dataset.noSite}/no-site`, { body: { ativo: Boolean(b.dataset.ativo) } });
      await redesenhar();
    } catch (x) { alert(x.message); b.disabled = false; }
  }));
  tela.querySelectorAll('[data-excluir]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Excluir esta publicação? Ela sai do site e não dá para desfazer.')) return;
    try {
      await api(`/api/publicacoes/${b.dataset.excluir}`, { method: 'DELETE' });
      await redesenhar();
    } catch (x) { alert(x.message); }
  }));
  $('#conferir-ig')?.addEventListener('click', async (e) => {
    const botao = e.currentTarget;
    botao.disabled = true;
    $('#resposta-ig').textContent = 'Conferindo…';
    try {
      await api('/api/publicacoes/instagram', { method: 'POST' });
      await redesenhar();
    } catch (x) {
      $('#resposta-ig').textContent = x.message;
      botao.disabled = false;
    }
  });
}
