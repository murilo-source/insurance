// E-mails, WhatsApp, avisos no celular, pós-evento e cópia de segurança.
// Nada sai para a internet: os envios são trocados por registradores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';

Object.assign(process.env, {
  DADOS: 'memoria', ADMIN_EMAIL: 'admin@teste.local', ADMIN_SENHA: 'senha-de-teste',
  EMAIL_AUTOMATICO: '0', WHATS_AUTOMATICO: '0', AVISO_SORTEIO_MS: '0',
});
for (const v of ['RESEND_API_KEY', 'EMAIL_REMETENTE', 'URL_PUBLICA', 'EVOLUTION_URL', 'EVOLUTION_API_KEY']) delete process.env[v];

const { subir } = await import('./server.js');
const { q } = await import('./db.js');
const email = await import('./email.js');
const whats = await import('./whatsapp.js');
const avisos = await import('./avisos.js');
const { exportar, importar } = await import('./backup.js');
const { diaEm, somarDia } = await import('./datas.js');

const servidor = await subir(0);
const base = `http://localhost:${servidor.address().port}`;
test.after(() => servidor.close());

let sessao = '';
async function api(caminho, { method, body, raw, anonimo } = {}) {
  const r = await fetch(base + caminho, {
    method: method || (body || raw ? 'POST' : 'GET'),
    headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', ...(anonimo ? {} : { Cookie: sessao }) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const set = r.headers.get('set-cookie');
  if (set?.startsWith('sessao=')) sessao = set.split(';')[0];
  const tipo = r.headers.get('content-type') || '';
  const corpo = tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
  return { status: r.status, json: corpo, tipo, cabecalho: r.headers };
}

const pessoa = (nome, cpf, telefone) => ({ nome, cpf, telefone, email: `${telefone}@exemplo.test`, empresa: 'Corretora Teste', consentimento: true });
const ana = pessoa('Ana Souza Lima', '529.982.247-25', '62999991111');
const bruno = pessoa('Bruno Alves Costa', '111.444.777-35', '62988882222');
const carla = pessoa('Carla Dias Rocha', '123.456.789-09', '62977773333');
// Meio-dia em Goiânia do dia informado.
const meioDia = (dia) => new Date(`${dia}T15:00:00Z`);
const hoje = diaEm(new Date());
const criarEvento = async (nome, quando) => (await api('/api/eventos', { body: { nome, tipo: 'aberto', quando, local: 'Goiânia' } })).json;
const inscrever = (ev, p) => api(`/api/publico/evento/${ev.slug}/inscricao`, { body: p, anonimo: true });
const limpar = () => q('delete from emails').then(() => q('delete from whats'));

const emails = [];
email.trocarEnvioEmail(async (corpo, chave) => { emails.push({ ...corpo, chave }); });

test.before(async () => {
  await api('/api/login', { body: { email: 'admin@teste.local', senha: 'senha-de-teste' } });
});

test('e-mail: confirmação na inscrição e lembrete na véspera, uma vez cada', async () => {
  const ev = await criarEvento('Café da Manhã', `${somarDia(hoje, 2)}T08:00`);
  await inscrever(ev, ana);
  // Sem configuração nada sai, mas fica na fila.
  assert.equal((await email.processarFila({ pausaMs: 0 })).enviados, 0);
  assert.equal((await api(`/api/eventos/${ev.id}/emails`)).json.ligado, false);
  Object.assign(process.env, { RESEND_API_KEY: 'chave-de-teste', EMAIL_REMETENTE: 'Sincor <eventos@exemplo.test>', URL_PUBLICA: 'https://eventos.exemplo.test' });
  assert.equal((await email.processarFila({ pausaMs: 0 })).enviados, 1);
  assert.equal(emails[0].to[0], ana.email);
  assert.match(emails[0].subject, /Inscrição confirmada: Café da Manhã/);
  assert.match(emails[0].html, /https:\/\/eventos\.exemplo\.test\/i\//);
  assert.equal((await email.processarFila({ pausaMs: 0 })).enviados, 0);

  // Dois dias antes não há lembrete; na véspera, cedo demais também não.
  assert.equal(await email.enfileirarLembretes(meioDia(hoje)), 0);
  const vespera = somarDia(hoje, 1);
  assert.equal(await email.enfileirarLembretes(new Date(`${vespera}T09:00:00Z`)), 0); // 6h em Goiânia
  assert.equal(await email.enfileirarLembretes(meioDia(vespera)), 1);
  assert.equal(await email.enfileirarLembretes(meioDia(vespera)), 0);
  await email.processarFila({ pausaMs: 0, agora: meioDia(vespera) });
  assert.match(emails.at(-1).subject, /^É amanhã: Café da Manhã/);
  assert.equal((await api(`/api/eventos/${ev.id}/emails`)).json.enviados, 2);
});

test('e-mail: falha temporária tenta de novo, cota espera e endereço repetido tem limite', async () => {
  await limpar();
  const ev = await criarEvento('Outro Café', `${somarDia(hoje, 5)}T08:00`);
  let erro = Object.assign(new Error('fora do ar'), { status: 503 });
  email.trocarEnvioEmail(async (corpo) => { if (erro) throw erro; emails.push(corpo); });
  await inscrever(ev, bruno);
  await email.processarFila({ pausaMs: 0 });
  let [m] = await q('select * from emails');
  assert.deepEqual([m.status, m.tentativas], ['pendente', 1]);
  await q('update emails set proxima_em = now()');
  erro = Object.assign(new Error('daily_quota_exceeded: cota'), { status: 429, nome: 'daily_quota_exceeded' });
  await email.processarFila({ pausaMs: 0 });
  [m] = await q('select *, (proxima_em > now() + interval \'50 minutes\') as longe from emails');
  assert.deepEqual([m.status, m.tentativas, m.longe], ['pendente', 1, true]);
  await q('update emails set proxima_em = now()');
  erro = Object.assign(new Error('endereço inválido'), { status: 422 });
  await email.processarFila({ pausaMs: 0 });
  assert.equal((await q('select status from emails'))[0].status, 'erro');
  email.trocarEnvioEmail(async (corpo, chave) => { emails.push({ ...corpo, chave }); });
  // Ninguém consegue usar o formulário para lotar a caixa de outra pessoa.
  for (let i = 0; i < 4; i++) {
    const outro = await criarEvento(`Repetido ${i}`, `${somarDia(hoje, 6)}T08:00`);
    await inscrever(outro, { ...carla, email: 'alvo@exemplo.test' });
  }
  assert.equal((await q(`select count(*)::int as n from emails where para = 'alvo@exemplo.test'`))[0].n, 3);
});

test('WhatsApp: conexão por QR Code, uma mensagem por intervalo e lembrete na véspera', async () => {
  await limpar();
  assert.equal((await api('/api/whatsapp')).json.estado, 'nao_configurado');
  Object.assign(process.env, { EVOLUTION_URL: 'https://evolution.exemplo.test', EVOLUTION_API_KEY: 'chave-secreta-de-teste' });
  let estado = null;
  const enviados = [];
  let falha = null;
  whats.trocarEvolution(async (metodo, caminho, corpo) => {
    if (caminho.startsWith('/instance/connectionState/')) {
      if (!estado) throw Object.assign(new Error('não existe'), { status: 404 });
      return { instance: { state: estado } };
    }
    if (caminho === '/instance/create') { estado = 'connecting'; return { qrcode: { base64: 'data:image/png;base64,iVBORw0KGgo=' } }; }
    if (caminho.startsWith('/instance/fetchInstances')) return [{ name: 'sincor-eventos', ownerJid: '5562911112222@s.whatsapp.net' }];
    if (caminho.startsWith('/instance/logout/')) { estado = 'close'; return {}; }
    if (caminho.startsWith('/message/sendText/')) { if (falha) throw falha; enviados.push(corpo); return {}; }
    throw new Error(`rota inesperada ${caminho}`);
  });
  const conectar = await api('/api/whatsapp/conectar', { method: 'POST' });
  assert.deepEqual(conectar.json, { estado: 'connecting', qr: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.equal((await api('/api/whatsapp/conectar', { anonimo: true, method: 'POST' })).status, 401);
  estado = 'open';
  const painel = (await api('/api/whatsapp')).json;
  assert.deepEqual([painel.estado, painel.numero, painel.ativo, painel.intervalo], ['open', '5562911112222', false, 60]);
  assert.ok(!JSON.stringify(painel).includes('chave-secreta'));

  const ev = await criarEvento('Almoço', `${somarDia(hoje, 3)}T12:30`);
  await inscrever(ev, ana);
  await inscrever(ev, bruno);
  const t0 = meioDia(hoje);
  const passo = (ms = 0) => whats.passoDaFila({ agora: new Date(t0.getTime() + ms), sorteio: () => 0 });
  assert.equal(await passo(), 'pausado');
  assert.equal((await api('/api/whatsapp/envio', { body: { ativo: true } })).status, 200);
  assert.equal(await whats.passoDaFila({ agora: new Date(`${hoje}T08:00:00Z`) }), 'fora_do_horario'); // 5h
  assert.equal(await passo(), 'enviado');
  assert.equal(await passo(30_000), 'esperando'); // menos de um minuto
  assert.equal(await passo(60_000), 'enviado');
  assert.equal(enviados.length, 2);
  assert.equal(enviados[0].number, '5562999991111');
  assert.match(enviados[0].text, /Olá, Ana! Sua inscrição está confirmada\.[\s\S]*\*Almoço\*[\s\S]*https:\/\/eventos\.exemplo\.test\/i\//);

  // Sem escolha de data, o lembrete sai na véspera às 9h, só para quem ainda não chegou.
  const vespera = somarDia(hoje, 2);
  await q(`update participacoes set checkin_em = now() where cpf = '11144477735' and evento_id = $1`, [ev.id]);
  assert.equal(await whats.enfileirarLembretesWhats(new Date(`${vespera}T11:59:00Z`)), 0); // 8h59
  assert.equal(await whats.enfileirarLembretesWhats(new Date(`${vespera}T12:00:00Z`)), 1); // 9h
  assert.equal(await whats.enfileirarLembretesWhats(new Date(`${vespera}T12:01:00Z`)), 0);
  estado = 'close';
  assert.match(await whats.passoDaFila({ agora: new Date(`${vespera}T12:02:00Z`), sorteio: () => 0 }), /^desconectado/);
  estado = 'open';
  assert.equal(await whats.passoDaFila({ agora: new Date(`${vespera}T12:10:00Z`), sorteio: () => 0 }), 'enviado');
  assert.match(enviados.at(-1).text, /o evento é amanhã/);

  // Sem resposta do servidor, a mensagem não é repetida.
  const outro = await criarEvento('Jantar', `${somarDia(hoje, 4)}T20:00`);
  await inscrever(outro, carla);
  falha = new Error('tempo esgotado');
  const depois = 3 * 864e5 + 2 * 3600e3; // dia do primeiro evento, 14h
  assert.equal(await passo(depois), 'falhou');
  assert.equal((await q(`select status from whats order by id desc limit 1`))[0].status, 'erro');
  assert.equal(await passo(depois + 10 * 60_000), 'fila_vazia');
  falha = null;
  // Mensagem pronta para copiar, mesmo sem envio automático.
  const [p] = await q(`select id from participacoes where evento_id = $1`, [outro.id]);
  const msg = (await api(`/api/participantes/${p.id}/mensagem`)).json;
  assert.ok(msg.link.startsWith('https://wa.me/5562977773333?text='));
  assert.match(msg.texto, /Jantar/);
  await api('/api/whatsapp/desconectar', { method: 'POST' });
  assert.equal((await api('/api/whatsapp')).json.ativo, false);
});

test('lembrete: quem organiza escolhe o dia, e o que não saiu acompanha a mudança', async () => {
  await limpar();
  const dia = somarDia(hoje, 12);
  const criar = (quando, lembrete_em) => api('/api/eventos', { body: { nome: 'Café com data', tipo: 'aberto', quando, lembrete_em } });
  for (const [quando, lembrete, motivo] of [
    [`${dia}T08:30`, `${dia}T08:30`, /antes de o evento começar/],
    [`${dia}T08:30`, `${somarDia(dia, 1)}T09:00`, /antes de o evento começar/],
    [`${dia}T08:30`, `${somarDia(dia, -1)}T06:00`, /entre 8h e 21h/],
    [`${dia}T08:30`, `${somarDia(hoje, -1)}T09:00`, /já passou/],
    [`${dia}T08:30`, '2026-13-40T09:00', /dia e a hora/],
    ['', `${somarDia(dia, -1)}T09:00`, /data do evento/],
  ]) {
    const r = await criar(quando, lembrete);
    assert.equal(r.status, 422, lembrete);
    assert.match(r.json.erro, motivo);
  }
  assert.equal((await criar(`${dia}T08:30`)).json.lembrete, `${somarDia(dia, -1)}T09:00`);
  const doisAntes = somarDia(dia, -2);
  const ev = (await criar(`${dia}T08:30`, `${doisAntes}T14:00`)).json;
  assert.deepEqual([ev.lembrete_em, ev.lembrete], [`${doisAntes}T14:00`, `${doisAntes}T14:00`]);
  await inscrever(ev, ana);
  await inscrever(ev, bruno);
  // Quem se inscreve depois do horário marcado não recebe lembrete (acabou de receber a confirmação).
  await q(`update participacoes set criado_em = $2::timestamptz where evento_id = $1 and cpf = '11144477735'`, [ev.id, `${doisAntes}T18:00:00Z`]);
  const quando = (d, hora) => new Date(`${d}T${hora}:00-03:00`);
  assert.equal(await email.enfileirarLembretes(quando(doisAntes, '13:59')), 0);
  assert.equal(await email.enfileirarLembretes(quando(doisAntes, '14:00')), 1);
  assert.equal(await whats.enfileirarLembretesWhats(quando(doisAntes, '14:00')), 1);

  // Adiando o envio, o que estava na fila sai dela e volta no novo horário.
  const umAntes = somarDia(dia, -1);
  const mudou = await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { lembrete_em: `${umAntes}T19:00` } });
  assert.equal(mudou.json.lembrete, `${umAntes}T19:00`);
  const pendentes = async () => (await q(`select (select count(*) from emails where tipo = 'lembrete' and status = 'pendente')::int as e,
    (select count(*) from whats where tipo = 'lembrete' and status = 'pendente')::int as w`))[0];
  assert.deepEqual(await pendentes(), { e: 0, w: 0 });
  assert.equal(await email.enfileirarLembretes(quando(doisAntes, '15:00')), 0);
  assert.equal(await email.enfileirarLembretes(quando(umAntes, '19:00')), 2);
  // Quem já recebeu não recebe outra vez se a data do envio mudar.
  await q(`update emails set status = 'enviado' where tipo = 'lembrete'`);
  await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { lembrete_em: `${umAntes}T20:00` } });
  assert.equal(await email.enfileirarLembretes(quando(umAntes, '20:00')), 0);
  // Outras alterações no evento não mexem na data escolhida; limpar o campo volta à véspera.
  assert.equal((await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { inscricoes_abertas: false } })).json.lembrete, `${umAntes}T20:00`);
  assert.equal((await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { lembrete_em: null } })).json.lembrete, `${umAntes}T09:00`);
  // Lembrete que não saiu até o começo do evento é descartado.
  // Os dois entram: no novo horário, ambos já estavam inscritos.
  assert.equal(await whats.enfileirarLembretesWhats(quando(umAntes, '09:00')), 2);
  await q(`delete from whats where tipo = 'confirmacao'`);
  await q(`update config set valor = '{"ativo":true,"proximo":0}' where chave = 'whatsapp'`);
  assert.equal(await whats.passoDaFila({ agora: quando(dia, '08:31'), sorteio: () => 0 }), 'fila_vazia');
  // O que foi substituído continua no registro, com o motivo.
  const mensagens = await q(`select status, erro from whats order by id`);
  assert.ok(mensagens.every((m) => m.status === 'descartado' && m.erro), JSON.stringify(mensagens));
  assert.ok(mensagens.some((m) => /Data alterada por .+ antes do envio/.test(m.erro)));
  assert.ok(mensagens.some((m) => m.erro === 'O evento já tinha começado'));
});

test('comunicação: régua, textos e registro conferem com o que saiu', async () => {
  await limpar();
  await q('delete from avisos_enviados');
  const dia = somarDia(hoje, 9);
  const ev = (await api('/api/eventos', { body: { nome: 'Fórum do Registro', tipo: 'aberto', quando: `${dia}T09:00` } })).json;
  await inscrever(ev, { ...ana, nome: '=SOMA(Ana) Lima' });
  await inscrever(ev, bruno);
  email.trocarEnvioEmail(async (corpo, chave) => { emails.push({ ...corpo, chave }); });
  await email.processarFila({ pausaMs: 0 });
  assert.equal((await api(`/api/eventos/${ev.id}/aviso`, { body: { titulo: 'Atenção', mensagem: 'O café começa em instantes.' } })).status, 200);

  const regua = (await api(`/api/comunicacao/regua?evento=${ev.id}`)).json;
  assert.deepEqual([regua.pessoas.inscritos, regua.pessoas.lembrete_email, regua.evento.lembrete], [2, 2, `${somarDia(dia, -1)}T09:00`]);
  const n = (canal, status) => regua.contagem.filter((c) => c.canal === canal && c.tipo === 'confirmacao' && c.status === status).reduce((s, c) => s + c.n, 0);
  assert.deepEqual([n('email', 'enviado'), n('whatsapp', 'pendente')], [2, 2]);

  const textos = (await api(`/api/comunicacao/mensagens?evento=${ev.id}`)).json;
  assert.match(textos.confirmacao, /Sua inscrição está confirmada[\s\S]*Fórum do Registro/);
  assert.match(textos.lembrete, /o evento é amanhã/);

  const tudo = (await api(`/api/comunicacao/registro?evento=${ev.id}`)).json;
  assert.deepEqual([tudo.total, tudo.resumo.enviado, tudo.resumo.pendente], [5, 3, 2]);
  const um = tudo.itens.find((m) => m.canal === 'email');
  assert.equal(um.conteudo, 'Inscrição confirmada: Fórum do Registro');
  assert.ok(um.enviado_em && um.destino.endsWith('@exemplo.test'));
  assert.match(tudo.itens.find((m) => m.canal === 'aviso').pedido_por, /\S/);
  assert.equal((await api(`/api/comunicacao/registro?evento=${ev.id}&canal=whatsapp&situacao=pendente`)).json.total, 2);
  assert.equal((await api(`/api/comunicacao/registro?evento=${ev.id}&busca=bruno`)).json.total, 2);
  assert.equal((await api(`/api/comunicacao/registro?evento=${ev.id}&busca=%25`)).json.total, 0);
  const planilha = await api(`/api/comunicacao/registro.csv?evento=${ev.id}`);
  const csv = planilha.json.toString();
  assert.equal(csv.trim().split('\r\n').length, 6);
  assert.match(csv, /"'=SOMA\(Ana\) Lima"/);
  for (const rota of ['regua', 'mensagens', 'registro', 'registro.csv']) {
    assert.equal((await api(`/api/comunicacao/${rota}?evento=${ev.id}`, { anonimo: true })).status, 401, rota);
  }
});

test('resultados: presenças, horas, pessoas que voltaram e banco de pessoas', async () => {
  const criar = async (nome, quando, carga_horaria) => (await api('/api/eventos', { body: { nome, tipo: 'aberto', quando, carga_horaria } })).json;
  assert.equal((await api('/api/eventos', { body: { nome: 'Horas erradas', tipo: 'aberto', carga_horaria: 'muitas' } })).status, 422);
  const marco = await criar('Palestra de Março', '2025-03-10T08:30', '1,5');
  const abril = await criar('Palestra de Abril', '2025-04-12T09:00', '3');
  for (const [ev, p] of [[marco, ana], [marco, bruno], [abril, ana], [abril, carla]]) assert.equal((await inscrever(ev, p)).status, 200);
  await q(`update participacoes set checkin_em = '2025-03-10T11:40:00Z' where evento_id = $1`, [marco.id]);
  await q(`update participacoes set checkin_em = '2025-04-12T12:05:00Z' where evento_id = $1 and cpf = '52998224725'`, [abril.id]);

  const r = (await api('/api/resultados?ano=2025')).json;
  const t = r.totais;
  assert.deepEqual(
    [t.eventos_realizados, t.inscricoes, t.presencas, t.comparecimento, t.pessoas, t.voltaram, t.estreantes, t.corretoras, t.horas, t.horas_pessoa],
    [2, 4, 3, 75, 2, 1, 2, 1, 4.5, 6],
  );
  assert.deepEqual([r.por_mes[2].presencas, r.por_mes[3].presencas, r.corretoras[0].presencas], [2, 1, 3]);

  const pessoas = (await api('/api/pessoas?ano=2025')).json;
  assert.equal(pessoas.total, 3);
  assert.deepEqual([pessoas.itens[0].nome, pessoas.itens[0].presencas, pessoas.itens[0].horas, pessoas.itens[0].cpf], [ana.nome, 2, 4.5, '***.982.247-**']);
  assert.equal((await api('/api/pessoas?ano=2025&busca=529982')).json.total, 1);
  assert.equal((await api('/api/pessoas?ano=2025&busca=carla')).json.itens[0].presencas, 0);
  const planilha = (await api('/api/pessoas.csv?ano=2025')).json.toString();
  assert.equal(planilha.trim().split('\r\n').length, 4);
  assert.match(planilha, /"4,5"/);

  const inicio = (await api('/api/inicio')).json;
  assert.ok(inicio.proximos.every((e) => !e.realizado) && inicio.pendencias.length);
  // Editar o evento muda os dados sem mexer no que não foi enviado.
  const editado = (await api(`/api/eventos/${marco.id}`, { method: 'PATCH', body: { nome: 'Palestra de Março (revista)', quando: marco.quando, carga_horaria: '2' } })).json;
  assert.deepEqual([editado.nome, Number(editado.carga_horaria), editado.quando], ['Palestra de Março (revista)', 2, marco.quando]);
  for (const rota of ['/api/inicio', '/api/resultados', '/api/pessoas', '/api/pessoas.csv']) {
    assert.equal((await api(rota, { anonimo: true })).status, 401, rota);
  }
});

test('vagas: lota, entra na espera e a próxima pessoa é chamada', async () => {
  await limpar();
  const ev = (await api('/api/eventos', { body: { nome: 'Sala pequena', tipo: 'aberto', quando: `${somarDia(hoje, 8)}T08:30`, vagas: '1' } })).json;
  assert.equal(ev.vagas, 1);
  assert.equal((await inscrever(ev, ana)).json.espera, undefined);
  const segundo = (await inscrever(ev, bruno)).json;
  assert.equal(segundo.espera, true);
  await inscrever(ev, carla);
  // Quem espera pode recuperar o link, mas não tem QR nem entra.
  assert.equal((await inscrever(ev, bruno)).json.token, segundo.token);
  const convite = (await api(`/api/publico/convite/${segundo.token}`, { anonimo: true })).json;
  assert.deepEqual([convite.status, convite.posicao, convite.qr], ['espera', 1, null]);
  assert.equal((await api(`/api/publico/evento/${ev.slug}`, { anonimo: true })).json.vagas_restantes, 0);
  const lista = (await api(`/api/eventos/${ev.id}/participantes`)).json;
  const de = (p) => lista.find((x) => x.nome === p.nome);
  assert.equal((await api(`/api/participantes/${de(bruno).id}/checkin`, { method: 'POST' })).status, 409);
  assert.equal((await api('/api/eventos/' + ev.id + '/verificar', { body: { id: de(bruno).id } })).json.situacao, 'bloqueado');
  const [aviso] = await q(`select * from whats where participacao_id = $1`, [de(bruno).id]);
  assert.ok(aviso, 'quem espera recebe o aviso');
  assert.match((await api(`/api/eventos/${ev.id}`)).json.em_espera + '', /^2$/);
  // Lembrete não vai para quem está na espera.
  assert.equal(await email.enfileirarLembretes(new Date(`${somarDia(hoje, 7)}T12:00:00Z`)), 1);
  await q(`delete from emails where tipo = 'lembrete'`);

  await api(`/api/participantes/${de(ana).id}/cancelar`, { method: 'POST' });
  const situacao = async () => Object.fromEntries((await q('select cpf, status from participacoes where evento_id = $1', [ev.id])).map((p) => [p.cpf.slice(0, 3), p.status]));
  assert.deepEqual(await situacao(), { 529: 'cancelado', 111: 'ativo', 123: 'espera' });
  const mensagens = await q(`select status from whats where participacao_id = $1 order by id`, [de(bruno).id]);
  assert.deepEqual(mensagens.map((m) => m.status), ['descartado', 'pendente']);
  assert.match((await api(`/api/participantes/${de(bruno).id}/mensagem`)).json.texto, /Abriu uma vaga/);
  // Mais vagas chamam quem espera; e a equipe pode chamar mesmo lotado.
  await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { vagas: 2 } });
  assert.equal((await situacao())['123'], 'ativo');
  const extra = (await inscrever(ev, ana)).json;
  assert.equal(extra.espera, true);
  const [fila] = await q(`select id from participacoes where evento_id = $1 and status = 'espera'`, [ev.id]);
  assert.equal((await api(`/api/participantes/${fila.id}/dar-vaga`, { method: 'POST' })).json.participante.status, 'ativo');
  // Ingresso nominal lotado não emite.
  const jantar = (await api('/api/eventos', { body: { nome: 'Jantar lotado', tipo: 'ingresso', quando: `${somarDia(hoje, 9)}T20:00`, vagas: 1 } })).json;
  const emitir = (p) => api(`/api/eventos/${jantar.id}/ingressos`, { body: { titular: p, categoria: 'nao_associado', comprador: { nome: p.nome, cpf: p.cpf } } });
  assert.equal((await emitir(ana)).status, 200);
  assert.match((await emitir(bruno)).json.erro, /vagas já foram emitidas/);
});

test('programação, avaliação, custos e visitas entram nos resultados', async () => {
  const ev = (await api('/api/eventos', { body: { nome: 'Seminário 2024', tipo: 'aberto', quando: '2024-05-10T08:30' } })).json;
  const programa = (itens) => api(`/api/eventos/${ev.id}/programacao`, { method: 'PUT', body: { itens } });
  assert.equal((await programa([{ titulo: 'Ao contrário', inicio: '10:00', fim: '09:00' }])).status, 422);
  const salvo = await programa([
    { inicio: '09:00', fim: '10:30', titulo: 'Mercado', palestrante: 'Pessoa Um', apresentacao: 'Seguradora' },
    { inicio: '10:45', fim: '11:45', titulo: 'Vendas', palestrante: 'Pessoa Dois' }, { titulo: '' },
  ]);
  assert.deepEqual([salvo.json.itens.length, salvo.json.horas], [2, 2.5]);
  assert.equal((await api(`/api/publico/evento/${ev.slug}`, { anonimo: true })).json.programacao[0].palestrante, 'Pessoa Um');

  const tokens = [];
  for (const p of [ana, bruno, carla]) tokens.push((await inscrever(ev, p)).json.token);
  const avaliar = (token, corpo) => api(`/api/publico/convite/${token}/avaliacao`, { body: corpo, anonimo: true });
  assert.equal((await avaliar(tokens[0], { recomenda: 10 })).status, 403); // sem presença
  await q('update participacoes set checkin_em = now() where evento_id = $1', [ev.id]);
  assert.equal((await avaliar(tokens[0], { recomenda: 11 })).status, 422);
  await avaliar(tokens[0], { recomenda: 3 });
  await avaliar(tokens[0], { recomenda: 10, conteudo: 5, organizacao: 4, comentario: 'Muito bom' }); // corrige a própria resposta
  await avaliar(tokens[1], { recomenda: 9, conteudo: 4 });
  await avaliar(tokens[2], { recomenda: 5, comentario: 'Começou tarde' });
  const notas = (await api(`/api/eventos/${ev.id}/avaliacoes`)).json;
  assert.deepEqual([notas.resumo.respostas, notas.resumo.nps, notas.resumo.recomenda, notas.resumo.conteudo], [3, 33, 8, 4.5]);
  assert.ok(!JSON.stringify(notas).includes('Ana Souza'));

  const lancar = (tipo, descricao, valor) => api(`/api/eventos/${ev.id}/financeiro`, { body: { tipo, descricao, valor } });
  assert.equal((await lancar('custo', 'Errado', 'abc')).status, 422);
  await lancar('custo', 'Café', '1.250,50');
  await lancar('custo', 'Sala', '300');
  const contas = (await lancar('patrocinio', 'Cota ouro', 'R$ 2.000,00')).json;
  assert.deepEqual([contas.custos, contas.patrocinios, contas.saldo, contas.custo_por_presente], [1550.5, 2000, 449.5, 516.83]);
  assert.equal((await api(`/api/financeiro/${contas.itens[0].id}`, { method: 'DELETE' })).json.itens.length, 2);

  const visita = (corpo) => api('/api/visitas', { body: corpo });
  assert.equal((await visita({ nome: 'Sem motivo' })).status, 422);
  const v = (await visita({ nome: 'Visitante Um', cpf: ana.cpf, motivo: 'Atendimento' })).json;
  await visita({ nome: 'Visitante Dois', motivo: 'Reunião' });
  assert.equal((await api(`/api/visitas/${v.id}/saida`, { method: 'POST' })).status, 200);
  assert.equal((await api(`/api/visitas/${v.id}/saida`, { method: 'POST' })).status, 409);
  assert.equal((await api(`/api/visitas/pessoa?cpf=${bruno.cpf}`)).json.pessoa.nome, bruno.nome);
  const doMes = (await api('/api/visitas')).json;
  assert.deepEqual([doMes.itens.length, doMes.hoje.length], [2, 2]);
  assert.ok(doMes.itens.some((i) => i.cpf === '***.982.247-**'));
  assert.equal((await api('/api/visitas.csv')).json.toString().trim().split('\r\n').length, 3);

  const r = (await api('/api/resultados?ano=2024')).json;
  assert.deepEqual([r.totais.horas, r.totais.palestras, r.totais.palestrantes, r.satisfacao.nps], [2.5, 2, 2, 33]);
  assert.equal(r.eventos[0].custos + r.eventos[0].patrocinios > 0, true);
  const ano = (await api(`/api/resultados?ano=${hoje.slice(0, 4)}`)).json;
  assert.equal(ano.visitas.total, 2);
  for (const rota of [`/api/eventos/${ev.id}/avaliacoes`, `/api/eventos/${ev.id}/financeiro`, '/api/visitas', '/api/visitas.csv', `/api/eventos/${ev.id}/programacao`]) {
    assert.equal((await api(rota, { anonimo: true })).status, 401, rota);
  }
});

test('exclusão: só administrador, com o nome escrito, leva tudo junto e fica registrada', async () => {
  const ev = (await api('/api/eventos', { body: { nome: 'Evento de Ensaio', tipo: 'aberto', quando: '2023-03-01T08:30' } })).json;
  const { token } = (await inscrever(ev, ana)).json;
  await q('update participacoes set checkin_em = now() where evento_id = $1', [ev.id]);
  await api(`/api/publico/convite/${token}/avaliacao`, { body: { recomenda: 8 }, anonimo: true });
  await api(`/api/eventos/${ev.id}/financeiro`, { body: { tipo: 'custo', descricao: 'Teste', valor: '10' } });
  await api(`/api/eventos/${ev.id}/programacao`, { method: 'PUT', body: { itens: [{ titulo: 'Abertura' }] } });
  assert.equal((await api(`/api/eventos/${ev.id}/sorteios`, { body: { titulo: 'Brinde', publico: 'todos' } })).status, 200);
  const antes = (await api(`/api/eventos/${ev.id}/exclusao`)).json;
  assert.ok(antes.conteudo.includes('1 inscrição') && antes.conteudo.includes('1 avaliação'), antes.conteudo.join());
  const apagar = (caminho, nome, extra = {}) => api(caminho, { method: 'DELETE', body: { nome }, ...extra });
  assert.equal((await apagar(`/api/eventos/${ev.id}`, 'outro nome')).status, 422);
  assert.equal((await apagar(`/api/eventos/${ev.id}`, ev.nome, { anonimo: true })).status, 401);
  assert.equal((await apagar(`/api/eventos/${ev.id}`, ' evento de ensaio ')).status, 200);
  assert.equal((await api(`/api/eventos/${ev.id}`)).status, 404);
  for (const t of ['participacoes', 'palestras', 'lancamentos', 'sorteios']) {
    assert.equal((await q(`select count(*)::int as n from ${t} where evento_id = $1`, [ev.id]))[0].n, 0, t);
  }
  const v = (await api('/api/votacoes', { body: { nome: 'Votação de Ensaio' } })).json;
  const cfg = (await api(`/api/votacoes/${v.id}/categorias`, { method: 'PUT', body: { categorias: [{ nome: 'Categoria', candidatos: [{ nome: 'Pessoa A' }, { nome: 'Pessoa B' }] }] } })).json;
  await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { status: 'aberta' } });
  const voto = await api(`/api/publico/votacao/${v.slug}/voto`, { anonimo: true, body: {
    eleitor: { documento: ana.cpf, nome: ana.nome, susep: '202000000', telefone: ana.telefone },
    votos: { [cfg.categorias[0].id]: cfg.categorias[0].candidatos[0].id }, consentimento: true,
  } });
  assert.equal(voto.status, 200, JSON.stringify(voto.json));
  assert.equal((await apagar(`/api/votacoes/${v.id}`, v.nome)).status, 200);
  assert.equal((await api(`/api/votacoes/${v.id}`)).status, 404);
  const registro = (await api('/api/exclusoes')).json;
  assert.deepEqual(registro.slice(0, 2).map((x) => [x.tipo, x.nome]), [['Votação', 'Votação de Ensaio'], ['Evento', 'Evento de Ensaio']]);
  assert.ok(registro[0].excluido_por && registro[0].conteudo.includes('1 voto'));
});

test('avisos no celular: só serviços conhecidos, envio, limpeza e repasse', async () => {
  const recebidos = [];
  let status = null;
  avisos.trocarEnvio(async (assinatura, corpo) => {
    if (status) throw Object.assign(new Error('saiu'), { statusCode: status });
    recebidos.push({ endpoint: assinatura.endpoint, ...JSON.parse(corpo) });
  });
  const assinatura = (endpoint) => ({ endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });
  assert.match((await api('/api/avisos/chave', { anonimo: true })).json.chave, /^[A-Za-z0-9_-]{80,}$/);
  for (const ruim of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://fcm.googleapis.com.exemplo.test/x', 'https://fcm.googleapis.com:8443/x']) {
    assert.equal((await api('/api/avisos/assinar', { body: { assinatura: assinatura(ruim) } })).status, 422, ruim);
  }
  assert.equal((await api('/api/avisos/assinar', { body: { assinatura: assinatura('https://fcm.googleapis.com/fcm/send/equipe') } })).status, 200);
  assert.equal((await api('/api/avisos/teste', { method: 'POST' })).json.enviados, 1);

  const ev = await criarEvento('Workshop', `${somarDia(hoje, 7)}T09:00`);
  const { token } = (await inscrever(ev, ana)).json;
  const doAparelho = await api(`/api/publico/convite/${token}/avisos`, { anonimo: true, body: { assinatura: assinatura('https://web.push.apple.com/ana') } });
  assert.equal(doAparelho.status, 200);
  assert.deepEqual((await api(`/api/eventos/${ev.id}/aviso`)).json, { aparelhos: 1, pessoas: 1 });
  assert.equal((await api(`/api/eventos/${ev.id}/aviso`, { body: { titulo: 'Mudou a sala', mensagem: 'Agora é no 2º andar.' } })).json.enviados, 1);
  assert.deepEqual([recebidos.at(-1).titulo, recebidos.at(-1).url], ['Mudou a sala', `/i/${token}`]);
  // O ganhador do sorteio é avisado.
  await q('update participacoes set checkin_em = now() where evento_id = $1', [ev.id]);
  const antes = recebidos.length;
  const sorteio = await api(`/api/eventos/${ev.id}/sorteios`, { body: { publico: 'todos', titulo: 'Brinde' } });
  assert.equal(sorteio.json.ganhadorId, undefined);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(recebidos[antes].titulo, 'Você foi sorteado!');
  // Aparelho que cancelou os avisos é apagado.
  status = 410;
  assert.equal((await api('/api/avisos/teste', { method: 'POST' })).json.falhas, 1);
  assert.equal((await q('select count(*)::int as n from push_assinaturas where usuario_id is not null'))[0].n, 0);
});

test('pós-evento: material, certificado e agradecimento só para quem esteve presente', async () => {
  await limpar();
  emails.length = 0;
  const ev = await criarEvento('Palestra de Vida', `${somarDia(hoje, -1)}T19:00`);
  const t = {};
  for (const [k, p] of Object.entries({ ana, bruno })) t[k] = (await inscrever(ev, p)).json.token;
  await limpar();
  const [pAna] = await q('select id from participacoes where evento_id = $1 and token = $2', [ev.id, t.ana]);
  await api(`/api/participantes/${pAna.id}/checkin`, { method: 'POST' });

  const arquivo = Buffer.from('%PDF-1.4 material de teste');
  assert.equal((await api(`/api/eventos/${ev.id}/materiais?nome=virus.exe`, { raw: arquivo })).status, 422);
  assert.equal((await api(`/api/eventos/${ev.id}/materiais?nome=x.pdf`, { raw: arquivo, anonimo: true })).status, 401);
  const [m] = (await api(`/api/eventos/${ev.id}/materiais?nome=${encodeURIComponent('Apresentação.pdf')}`, { raw: arquivo })).json;
  assert.deepEqual([m.nome, m.tamanho], ['Apresentação.pdf', arquivo.length]);
  // Evento novo já vem com o presidente como assinatura; a diretoria vai para a tela escolher.
  const inicial = (await api(`/api/eventos/${ev.id}/agradecimento`)).json;
  assert.deepEqual([inicial.config.assinante, inicial.config.cargo], ['Vinícius de Araújo Porto', 'Presidente do Sincor-GO']);
  assert.equal(inicial.diretoria[0].pessoas.length, 7);
  await api(`/api/eventos/${ev.id}/agradecimento`, { method: 'PUT', body: { mensagem: 'Obrigado!\n\nSegue o material.', certificado: true, horas: 2, assinante: 'Pessoa Que Assina', cargo: 'Presidência' } });
  const previa = await api(`/api/eventos/${ev.id}/certificado-previa`);
  assert.equal(previa.json.subarray(0, 5).toString(), '%PDF-');
  // Um PDF só com o certificado de cada presente; e um por pessoa na ficha.
  const todos = await api(`/api/eventos/${ev.id}/certificados.pdf`);
  assert.equal(todos.status, 200);
  assert.equal(todos.json.subarray(0, 5).toString(), '%PDF-');
  const [pBruno] = await q('select id from participacoes where evento_id = $1 and token = $2', [ev.id, t.bruno]);
  assert.equal((await api(`/api/participantes/${pAna.id}/certificado`)).status, 200);
  assert.equal((await api(`/api/participantes/${pBruno.id}/certificado`)).status, 409);
  assert.equal((await api(`/api/eventos/${ev.id}/certificados.pdf`, { anonimo: true })).status, 401);

  // Prestação de contas: só o administrador; com os certificados, um anexo por presente.
  const contas = `/api/eventos/${ev.id}/prestacao-contas.pdf`;
  assert.equal((await api(contas, { anonimo: true })).status, 401);
  const folhas = async (caminho) => {
    const r = await api(caminho);
    assert.equal(r.status, 200);
    return (await PDFDocument.load(r.json)).getPageCount();
  };
  assert.equal(await folhas(`${contas}?certificados=1`), (await folhas(contas)) + 1);
  const vazio = await criarEvento('Sem presença', `${somarDia(hoje, -1)}T19:00`);
  assert.equal((await api(`/api/eventos/${vazio.id}/prestacao-contas.pdf`)).status, 409);
  // Lista para assinar: sai mesmo sem presença (e sem inscrito, só com as linhas em branco), e só para o administrador.
  const lista = (id) => `/api/eventos/${id}/lista-presenca.pdf`;
  assert.equal((await api(lista(ev.id), { anonimo: true })).status, 401);
  assert.ok(await folhas(lista(ev.id)) >= 1);
  assert.ok(await folhas(lista(vazio.id)) >= 1);
  // Modelos dos três e-mails, com o apoio do parceiro.
  const [parceiro] = (await api('/api/parceiros')).json.filter((x) => x.logo);
  await api(`/api/eventos/${ev.id}`, { method: 'PATCH', body: { parceiro_id: parceiro.id } });
  for (const [tipo, trecho] of [['confirmacao', /Inscrição confirmada/], ['lembrete', /é amanhã/], ['agradecimento', /obrigado pela presença/]]) {
    const r = await api(`/api/eventos/${ev.id}/email-previa?tipo=${tipo}`);
    const html = r.json.toString();
    assert.match(html, trecho, tipo);
    assert.match(html, new RegExp(`/logo/parceiro/${parceiro.id}`));
    assert.ok(!html.includes('undefined') && !html.includes('NaN'), tipo);
  }
  assert.match((await api(`/api/eventos/${ev.id}/email-previa?tipo=agradecimento`)).json.toString(), /Apresentação\.pdf[\s\S]*Seu certificado está pronto/);
  const logo = await api(`/logo/parceiro/${parceiro.id}`, { anonimo: true });
  assert.deepEqual([logo.status, logo.tipo], [200, 'image/png']);
  assert.equal((await api('/logo/parceiro/999999', { anonimo: true })).status, 404);
  assert.equal((await api(`/api/eventos/${ev.id}/certificado-previa`)).status, 200);
  // Data escrita fora do padrão não derruba a prévia.
  const solto = await criarEvento('Sem data certa', 'dezembro');
  assert.equal((await api(`/api/eventos/${solto.id}/email-previa?tipo=lembrete`)).status, 200);
  // O teste de e-mail vai só para quem está logado.
  const teste = await api(`/api/eventos/${ev.id}/email-teste`, { body: { tipo: 'agradecimento', para: 'outra@pessoa.test' } });
  assert.deepEqual(teste.json, { para: 'admin@teste.local' });
  assert.deepEqual(emails.pop().to, ['admin@teste.local']);
  // Antes do envio o link do material não abre.
  assert.equal((await api(`/i/${t.ana}/material/${m.id}`, { anonimo: true })).status, 404);

  const situacao = (await api(`/api/eventos/${ev.id}/agradecimento`)).json;
  assert.deepEqual([situacao.presentes_com_email, situacao.a_enviar], [1, 1]);
  assert.equal((await api(`/api/eventos/${ev.id}/agradecimento/enviar`, { method: 'POST' })).json.na_fila, 1);
  await email.processarFila({ pausaMs: 0 });
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to[0], ana.email);
  assert.deepEqual(emails[0].attachments.map((a) => a.filename), ['Certificado de participacao.pdf', 'Apresentação.pdf']);
  assert.equal(Buffer.from(emails[0].attachments[1].content, 'base64').toString(), arquivo.toString());
  assert.match(emails[0].html, new RegExp(`/i/${t.ana}/material/${m.id}`));
  assert.equal((await api(`/api/eventos/${ev.id}/agradecimento/enviar`, { method: 'POST' })).status, 409);

  const baixado = await api(`/i/${t.ana}/material/${m.id}`, { anonimo: true });
  assert.equal(baixado.json.toString(), arquivo.toString());
  assert.match(baixado.cabecalho.get('content-disposition'), /^attachment/);
  assert.equal((await api(`/i/${t.ana}/certificado`, { anonimo: true })).json.subarray(0, 5).toString(), '%PDF-');
  // Quem não confirmou presença não baixa nada.
  assert.equal((await api(`/i/${t.bruno}/certificado`, { anonimo: true })).status, 404);
  assert.equal((await api(`/i/${t.bruno}/material/${m.id}`, { anonimo: true })).status, 404);
});

test('cópia de segurança: exporta e restaura em banco vazio', async () => {
  // Tabela sem coluna de número e a marca da versão do banco também passam pela cópia.
  await q(`insert into cadastro_comunicacao (tipo, assunto) values ('teste-copia', 'Assunto de teste') on conflict (tipo) do nothing`);
  await q(`insert into config (chave, valor) values ('esquema', 'marca-do-destino') on conflict (chave) do update set valor = excluded.valor`);
  const copia = JSON.parse(JSON.stringify(await exportar()));
  assert.ok(!(copia.tabelas.config || []).some((c) => c.chave === 'esquema'), 'a marca do banco não vai na cópia');
  // Cópia de versão anterior: sem uma coluna que hoje é obrigatória com valor padrão.
  for (const l of copia.tabelas.cadastro_comunicacao || []) delete l.atualizado_em;
  const contar = async () => Object.fromEntries(await Promise.all(['usuarios', 'eventos', 'participacoes', 'parceiros', 'materiais', 'emails', 'visitas', 'avaliacoes', 'lancamentos', 'palestras', 'exclusoes']
    .map(async (t) => [t, (await q(`select count(*)::int as n from ${t}`))[0].n])));
  const antes = await contar();
  await assert.rejects(() => importar(copia), /não está vazio/);
  for (const t of ['exclusoes', 'visitas', 'avaliacoes', 'lancamentos', 'palestras', 'whats', 'emails', 'materiais', 'push_assinaturas', 'vot_contestacoes', 'votacoes', 'sorteios', 'transferencias', 'participacoes', 'eventos', 'associados', 'sessoes', 'usuarios', 'cadastro_comunicacao']) await q(`delete from ${t}`);
  await importar(copia);
  assert.deepEqual(await contar(), antes);
  assert.equal((await q(`select assunto from cadastro_comunicacao where tipo = 'teste-copia'`))[0]?.assunto, 'Assunto de teste');
  assert.equal((await q(`select valor from config where chave = 'esquema'`))[0]?.valor, 'marca-do-destino');
  const [m] = await q('select conteudo from materiais limit 1');
  assert.equal(Buffer.from(m.conteudo).toString(), '%PDF-1.4 material de teste');
  // A numeração continua de onde parou.
  assert.equal((await api('/api/login', { body: { email: 'admin@teste.local', senha: 'senha-de-teste' } })).status, 200);
  assert.ok((await criarEvento('Depois da restauração', `${somarDia(hoje, 9)}T10:00`)).id);
});
