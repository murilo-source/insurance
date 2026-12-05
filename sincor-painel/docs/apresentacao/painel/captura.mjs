// Apresentação completa do painel: sobe o portal em memória e fotografa portal, Membros e acessos,
// Publicações, Associados (gestão e área do associado), Ajuda e Suporte com pessoas fictícias. O chamado é aberto pela tela, com a foto automática.
// Nada é enviado e o banco de verdade não é tocado.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');
const aqui = fileURLToPath(new URL('.', import.meta.url));
const PORTA = 3004;
const CDP = 9336;
const base = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-so-desta-captura';
Object.assign(process.env, {
  DADOS: 'memoria', ADMIN_EMAIL: 'admin@exemplo.test', ADMIN_SENHA: SENHA, PORT: String(PORTA),
  EMAIL_AUTOMATICO: '0', WHATS_AUTOMATICO: '0', GOOGLE_AGENDA_URL: '', GOOGLE_AGENDA_CHAVE: '',
});
process.chdir(raiz);
const { subir } = await import(`${raiz}/server.js`);
const { q } = await import(`${raiz}/db.js`);
const servidor = await subir(PORTA);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

let aparelho = 0;
async function chamar(cookie, caminho, body, method) {
  const r = await fetch(base + caminho, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), 'X-Forwarded-For': `10.1.0.${++aparelho % 250}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${caminho}: ${j.erro || r.status}`);
  const set = r.headers.get('set-cookie');
  return set?.startsWith('sessao') ? { ...j, cookie: set.split(';')[0] } : j;
}

// ---------- Pessoas fictícias ----------
const c = { adm: (await chamar(null, '/api/login', { email: 'admin@exemplo.test', senha: SENHA })).cookie };
await q("update usuarios set nome = 'Marina Alves' where email = 'admin@exemplo.test'");
// Marina também apoia o Comitê, para o portal mostrar os quatro módulos.
await q("insert into comite_membros (usuario_id, nome, funcao, apoio) select id, 'Marina Alves', 'suplente', true from usuarios where email = 'admin@exemplo.test'");
const ids = {};
async function pessoa(k, nome, vinculo, acessos, extra = {}) {
  const r = await chamar(c.adm, '/api/membros/pessoas', { nome, email: `${k}@exemplo.test`, vinculo, ...extra });
  const token = r.link.split('#/convite/')[1];
  c[k] = (await chamar(null, `/api/acesso/convite/${token}`, { senha: SENHA, termo: vinculo === 'terceiro' })).cookie;
  for (const [modulo, perfil] of acessos) await chamar(c.adm, `/api/membros/pessoas/${r.id}/acessos/${modulo}`, { perfil }, 'PUT');
  ids[k] = r.id;
}
const daqui = (dias) => new Date(Date.now() + dias * 864e5).toISOString().slice(0, 10);
await pessoa('rita', 'Rita Albuquerque', 'funcionario', [['eventos', 'organizador']]);
await pessoa('joana', 'Joana Teles', 'funcionario', [['eventos', 'portaria']]);
await pessoa('pedro', 'Pedro Lacerda', 'diretoria', [['eventos', 'financeiro']]);
await pessoa('lucia', 'Lúcia Fontes Rocha', 'funcionario', [['comunicacao', 'publicador'], ['eventos', 'organizador']]);
await pessoa('caio', 'Caio Menezes', 'terceiro', [['comunicacao', 'editor']], { organizacao: 'Agência Ponto Criativo', valido_ate: daqui(120) });
await pessoa('bruno', 'Bruno Carvalho', 'voluntario', [['eventos', 'portaria']]);
// Convite ainda não usado, para a lista mostrar quem não entrou.
await chamar(c.adm, '/api/membros/pessoas', { nome: 'Eduarda Teles', email: 'eduarda@exemplo.test', vinculo: 'funcionario' });

// ---------- Um evento, para a portaria ter o que abrir ----------
await chamar(c.adm, '/api/eventos', { nome: 'Encontro de Corretores 2026', quando: `${daqui(5)}T08:30`, tipo: 'aberto', local: 'Auditório do Sincor-GO, Goiânia', carga_horaria: '3', vagas: 120 });

// ---------- Publicações: uma no site, uma esperando aprovação ----------
const pub = await chamar(c.lucia, '/api/publicacoes', { titulo: 'Sincor-GO abre as inscrições do Encontro de Corretores', texto: 'Uma manhã para falar de mercado, vendas e do que vem em 2027. Vagas limitadas.', publicar: true });
await chamar(c.caio, '/api/publicacoes', { titulo: 'Dicas para renovar o seguro do carro sem susto', texto: 'Antes de renovar, confira as coberturas, o bônus e os dados do condutor. O corretor ajuda a comparar.', aprovar: true });
await chamar(c.caio, '/api/publicacoes', { titulo: 'Cinco perguntas sobre seguro de vida', texto: 'Rascunho em revisão pela agência.', aprovar: false });
void pub;

// ---------- Chamados de suporte ----------
const ctx = (rota, titulo, janela = '390 × 844') => ({
  rota, titulo, portal: { versao: '0.17.1' }, navegador: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
  tela: { janela, densidade: 3, toque: true, app: true }, horario: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
  erros_recentes: [], falhas_de_rede: [], trilha_de_telas: [{ quando: '09:58:10', rota: '#/eventos' }, { quando: '10:02:31', rota }],
});
const duvida = await chamar(c.caio, '/api/suporte/chamados', { titulo: 'Onde coloco a imagem da publicação?', descricao: 'Escrevi o texto da semana e não achei o campo da foto.', tipo: 'duvida', prioridade: 'normal', contexto: ctx('#/publicacoes', 'Publicações do site', '1440 × 900') });
await chamar(c.adm, `/api/suporte/chamados/${duvida.id}/mensagens`, { texto: 'Logo abaixo do texto fica o campo Foto. Toque nele e escolha a imagem.' });
await chamar(c.adm, `/api/suporte/chamados/${duvida.id}`, { status: 'resolvido', texto: 'Respondido. Se precisar, escreva aqui de novo.' }, 'PATCH');
const ideia = await chamar(c.rita, '/api/suporte/chamados', { titulo: 'Sugestão: filtrar inscritos por cidade', descricao: 'Ajudaria a montar a lista dos corretores do interior.', tipo: 'melhoria', prioridade: 'baixa', contexto: ctx('#/evento/1', 'Encontro de Corretores 2026', '1440 × 900') });
await chamar(c.adm, `/api/suporte/chamados/${ideia.id}`, { status: 'em_andamento', responsavel_id: (await q("select id from usuarios where email = 'admin@exemplo.test'"))[0].id }, 'PATCH');
const acesso = await chamar(c.pedro, '/api/suporte/chamados', { titulo: 'Não acho a prestação de contas do evento', descricao: 'Entrei em Eventos e não vi o botão do PDF.', tipo: 'acesso', prioridade: 'alta', contexto: ctx('#/evento/1', 'Encontro de Corretores 2026') });
await chamar(c.adm, `/api/suporte/chamados/${acesso.id}/mensagens`, { texto: 'Fica na aba Custos e patrocínio, no fim da página. Consegue ver por lá?' });
await chamar(c.adm, `/api/suporte/chamados/${acesso.id}`, { status: 'aguardando' }, 'PATCH');
// ---------- Associados: quadro, um ano de mensalidades, atrasos e a área do associado ----------
const cpf = (n) => { const d = String(n).padStart(9, '0').split('').map(Number); for (const t of [10, 11]) { let s = 0; d.forEach((x, i) => { s += x * (t - i); }); d.push((s * 10) % 11 % 10); } return d.join(''); };
const cnpj = (n) => { const d = (String(n).padStart(8, '0') + '0001').split('').map(Number); for (const p of [[5,4,3,2,9,8,7,6,5,4,3,2],[6,5,4,3,2,9,8,7,6,5,4,3,2]]) { const r = d.reduce((a, x, i) => a + x * p[i], 0) % 11; d.push(r < 2 ? 0 : 11 - r); } return d.join(''); };
const mesDe = (k) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return d.toISOString().slice(0, 7); };
await chamar(c.adm, '/api/associados/ajustes', { pausa_dias: 30, como_pagar: 'Pix ou boleto na secretaria.\nDepois, envie o comprovante por aqui.', padrao: { descricao: 'Mensalidade', valor: '80', dia: 10, anual: '900', avista_pct: '10', parcelas_max: 10 }, alcadas: { financeiro: '5', gestor: '15' } }, 'PUT');
const quadro = [
  [cpf(123456781), 'Helena Duarte Campos', 'Goiânia', '62999990101'], [cpf(223456782), 'Otávio Prado Reis', 'Anápolis', '62999990102'],
  [cnpj(11222333), 'Horizonte Corretora de Seguros Ltda', 'Goiânia', '62999990103'], [cpf(323456783), 'Larissa Nunes Faria', 'Rio Verde', '62999990104'],
  [cpf(423456784), 'Renato Siqueira Melo', 'Aparecida de Goiânia', '62999990105'], [cnpj(44555666), 'Proteção Total Corretora de Seguros', 'Catalão', '62999990106'],
  [cpf(523456785), 'Sílvia Moura Batista', 'Goiânia', '62999990107'], [cpf(623456786), 'Tiago Rezende Lopes', 'Jataí', '62999990108'],
  [cpf(723456787), 'Vanessa Queiroz Lima', 'Itumbiara', '62999990109'], [cpf(823456788), 'Wagner Fonseca Dias', 'Goiânia', '62999990110'],
];
const assoc = [];
for (const [i, [documento, nome, cidade, telefone]] of quadro.entries()) {
  assoc.push((await chamar(c.adm, '/api/associados', { documento, nome, cidade, telefone, susep: String(100300 + i), email: `assoc${i}@exemplo.test` })).id);
}
for (let k = -11; k <= 0; k++) {
  const comp = mesDe(k);
  await chamar(c.adm, '/api/contribuicoes/lote', { competencia: comp, descricao: 'Mensalidade', vencimento: `${comp}-10`, valor: '80,00', publico: 'todos', confirmar: true });
}
const hojeTxt = new Date().toISOString().slice(0, 10);
// Otávio deve os dois últimos meses (benefícios pausados); Renato, só o último (ainda na tolerância).
const atrasos = { [assoc[1]]: 2, [assoc[4]]: 1 };
const vencidas = (await chamar(c.adm, '/api/contribuicoes?filtro=todas')).linhas.filter((x) => x.vencimento <= hojeTxt).sort((a, b) => b.vencimento.localeCompare(a.vencimento));
const pulou = {};
for (const x of vencidas) {
  if ((pulou[x.associado_id] || 0) < (atrasos[x.associado_id] || 0)) { pulou[x.associado_id] = (pulou[x.associado_id] || 0) + 1; continue; }
  await chamar(c.adm, `/api/contribuicoes/${x.id}/baixa`, { pago_em: x.vencimento, valor_pago: x.valor, meio: x.associado_id % 3 ? 'pix' : 'boleto' });
}
const anoQueVem = String(new Date().getFullYear() + 1);
await chamar(c.adm, `/api/associados/ficha/${assoc[9]}/contribuicoes`, { plano: 'anual', ano: anoQueVem, vencimento: `${anoQueVem}-01-10`, valor: '900,00' });
await chamar(c.adm, `/api/associados/ficha/${assoc[2]}/contribuicoes`, { plano: 'parcelado', ano: anoQueVem, parcelas: 10, vencimento: `${anoQueVem}-01-10`, valor: '900,00' });
await pessoa('sonia', 'Sônia Barros', 'funcionario', [['associados', 'financeiro']]);
await chamar(c.sonia, `/api/associados/ficha/${assoc[3]}/contribuicoes`, { plano: 'parcelado', ano: anoQueVem, parcelas: 4, vencimento: `${anoQueVem}-01-10`, valor: '900,00', desconto: '20', desconto_tipo: 'pct', desconto_motivo: 'Corretora nova no quadro: proposta para a Diretoria' });
await chamar(c.adm, `/api/associados/ficha/${assoc[6]}/situacao`, { status: 'suspenso', motivo: 'Afastamento temporário, a pedido' });
await chamar(c.adm, `/api/associados/ficha/${assoc[7]}/situacao`, { status: 'desligado', motivo: 'Encerrou a atividade' });
// Helena e a Horizonte entram na área; Helena tem um pedido respondido e outro aberto.
const entrar = async (i) => {
  const conv = await chamar(c.adm, `/api/associados/ficha/${assoc[i]}/convite`, {});
  await chamar(null, `/api/area/convite/${conv.link.split('#/convite/')[1]}`, { senha: SENHA });
  return (await chamar(null, '/api/area/entrar', { documento: quadro[i][0], senha: SENHA })).cookie;
};
c.helena = await entrar(0);
await entrar(2);
const conteudos = (await chamar(c.helena, '/api/area/conteudos')).conteudos;
const sesc = conteudos.find((x) => x.titulo === 'Sesc Goiás');
const juridica = conteudos.find((x) => x.titulo === 'Assessoria jurídica');
const p1 = await chamar(c.helena, '/api/area/pedidos', { conteudo_id: juridica.id, texto: 'Preciso de orientação sobre um contrato de locação da corretora.' });
await chamar(c.adm, `/api/associados-pedidos/${p1.id}/responder`, { status: 'atendido', resposta: 'Agendado com a assessoria jurídica. A advogada liga para você amanhã de manhã.' });
await chamar(c.helena, '/api/area/pedidos', { conteudo_id: sesc.id, texto: 'Autorização para mim e minha filha de 15 anos.' });
console.log('dados prontos');

// ---------- Chrome ----------
fs.mkdirSync(`${aqui}telas`, { recursive: true });
fs.mkdirSync(`${aqui}img`, { recursive: true });
const perfil = fs.mkdtempSync(`${aqui}chrome-`);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
try {
  let alvo;
  for (let i = 0; i < 60 && !alvo; i++) { alvo = await fetch(`http://127.0.0.1:${CDP}/json/list`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => null); await esperar(250); }
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let seq = 0; const pendentes = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { pendentes.get(d.id)(d); pendentes.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((r, f) => { const id = ++seq; pendentes.set(id, (d) => (d.error ? f(new Error(`${method}: ${d.error.message}`)) : r(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description} em ${expression}`); return r.result.value; };
  await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('Page.enable');
  const como = async (k) => { await cdp('Network.clearBrowserCookies'); await cdp('Network.setCookie', { name: 'sessao', value: c[k].split('=')[1], url: base }); };
  const comoAssociado = async (k) => { await cdp('Network.clearBrowserCookies'); await cdp('Network.setCookie', { name: 'sessao_assoc', value: c[k].split('=')[1], url: base }); };
  const abrirArea = async (rota, ms = 2600) => { await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: `${base}/associado#/${rota}` }); await esperar(ms); await limpar(); };
  const tela = (modo) => cdp('Emulation.setDeviceMetricsOverride', modo === 'celular' ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  const limpar = () => js(`document.querySelector('#versao')?.remove(); document.querySelector('#avisos-aparelho')?.remove(); document.fonts.ready.then(() => true)`);
  const abrir = async (rota, ms = 2600) => { await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: `${base}/admin#/${rota}` }); await esperar(ms); await limpar(); };
  const foto = async (nome) => {
    await limpar(); await esperar(300);
    const s = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${aqui}telas/${nome}.png`, Buffer.from(s.data, 'base64'));
    console.log('foto', nome);
  };
  const rolar = (seletor, folga = 20) => js(`(() => { const e = document.querySelector(${JSON.stringify(seletor)}); if (!e) throw new Error('sem ' + ${JSON.stringify(seletor)}); scrollTo(0, e.getBoundingClientRect().top + scrollY - ${folga}); })()`);

  // Computador: o administrador.
  await tela('computador');
  await como('adm');
  await abrir('portal', 3200); await foto('portal');
  await abrir('membros'); await foto('membros');
  await abrir(`membro/${ids.caio}`); await foto('ficha');
  await abrir('membros-registro'); await foto('registro');
  await abrir('ajuda'); await foto('ajuda');
  await como('lucia');
  await abrir('publicacoes'); await foto('publicacoes');

  // Celular: a portaria abre um chamado pela tela, com a foto automática.
  await tela('celular');
  await como('joana');
  await abrir('portal', 3200); await foto('m-portal');
  await abrir('ajuda'); await foto('m-ajuda');
  await abrir('eventos');
  await js(`document.querySelector('.suporte-flutuante').click()`); await esperar(5500);
  await js(`(() => { const f = document.querySelector('#sup-form'); f.titulo.value = 'A câmera da portaria não liga'; f.descricao.value = 'Toquei em Ligar câmera e a tela ficou preta. O evento começa às 8h30.'; f.querySelector('input[value=urgente]').checked = true; })()`);
  await esperar(400); await foto('m-chamado-novo');
  await js(`document.querySelector('.janela-suporte .dentro').scrollTo(0, 9999); document.querySelector('.janela-suporte').scrollTo(0, 9999)`); await esperar(500); await foto('m-chamado-foto');
  await js(`document.querySelector('#sup-form').requestSubmit()`); await esperar(3000); await foto('m-chamado-ok');
  const [urgente] = await q("select id from suporte_chamados where titulo like 'A câmera%'");
  await chamar(c.adm, `/api/suporte/chamados/${urgente.id}/mensagens`, { texto: 'Recebido. Enquanto isso, use a busca por nome ou CPF na portaria. Já estou olhando a câmera.' });
  await chamar(c.adm, `/api/suporte/chamados/${urgente.id}`, { status: 'em_andamento' }, 'PATCH');
  await abrir(`chamado/${urgente.id}`); await rolar('.historico-chamado', 120); await foto('m-meu-chamado');
  await como('caio');
  await abrir('publicacoes'); await foto('m-publicacao');

  // Computador: a fila de quem atende.
  await tela('computador');
  await como('adm');
  await abrir('suporte'); await foto('fila');
  await abrir(`chamado/${urgente.id}`); await foto('chamado');
  // Associados: a gestão no computador e a área do associado no celular.
  await tela('computador');
  await como('adm');
  await abrir('portal', 3200); await foto('portal');
  await abrir('assoc-painel', 3000); await foto('assoc-painel');
  await abrir('associados'); await foto('assoc-quadro');
  await abrir(`associado/${assoc[1]}`); await foto('assoc-ficha');
  await abrir(`associado/${assoc[4]}`);
  await js(`document.querySelector('#lancar').click()`); await esperar(1200);
  await js(`(() => { const f = document.querySelector('#f-janela'); f.querySelector('[name=plano][value=parcelado]').click(); f.parcelas.value = '4'; f.querySelector('details.bloco-desconto').open = true; f.desconto.value = '20'; f.desconto_motivo.value = 'Acordo da Diretoria'; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await esperar(1800); await foto('assoc-lancar');
  await abrir('assoc-painel', 3000);
  // Só o quadro dos descontos, recortado, para o slide não cobrir o aviso da alçada.
  await rolar('.cartao.destaque-ouro', 140); await limpar(); await esperar(300);
  const caixa = await js(`(() => { const b = document.querySelector('.cartao.destaque-ouro').getBoundingClientRect(); return { x: b.left + scrollX - 2, y: b.top + scrollY - 2, width: b.width + 4, height: b.height + 4, scale: 1 }; })()`);
  fs.writeFileSync(`${aqui}telas/assoc-descontos.png`, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', clip: caixa })).data, 'base64'));
  console.log('foto', 'assoc-descontos');
  await tela('celular');
  await comoAssociado('helena');
  await abrirArea('inicio', 3200); await foto('m-area-inicio');
  await abrirArea('beneficios');
  await js(`(() => { const d = [...document.querySelectorAll('details.area-item')].find((x) => x.textContent.includes('Sesc Goiás')); d.open = true; scrollTo(0, d.getBoundingClientRect().top + scrollY - 90); })()`);
  await esperar(500); await foto('m-area-beneficio');
  await abrirArea('contribuicoes'); await foto('m-area-contrib');
  await abrirArea('pedidos'); await foto('m-area-pedidos');
  await cdp('Page.navigate', { url: `${base}/carteira/${(await q(`select carteira from associados where id = ${assoc[0]}`))[0].carteira}` }); await esperar(2600); await limpar(); await foto('m-carteira');
  ws.close();
} finally {
  chrome.kill(); servidor.close();
  await esperar(800);
  fs.rmSync(perfil, { recursive: true, force: true });
  process.exit(0);
}
