// E-mails, WhatsApp, avisos no celular, pós-evento e cópia de segurança.
// Nada sai para a internet: os envios são trocados por registradores.
import test from 'node:test';
import assert from 'node:assert/strict';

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

test('WhatsApp: conexão por QR Code, uma mensagem por intervalo e lembrete no dia', async () => {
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

  // No dia do evento: lembrete só para quem não chegou e antes do horário.
  const dia = somarDia(hoje, 3);
  await q(`update participacoes set checkin_em = now() where cpf = '11144477735' and evento_id = $1`, [ev.id]);
  assert.equal(await whats.enfileirarLembretesWhats(new Date(`${dia}T09:00:00Z`)), 0); // 6h
  assert.equal(await whats.enfileirarLembretesWhats(new Date(`${dia}T12:00:00Z`)), 1); // 9h
  assert.equal(await whats.enfileirarLembretesWhats(new Date(`${dia}T12:01:00Z`)), 0);
  estado = 'close';
  assert.match(await whats.passoDaFila({ agora: new Date(`${dia}T12:02:00Z`), sorteio: () => 0 }), /^desconectado/);
  estado = 'open';
  assert.equal(await whats.passoDaFila({ agora: new Date(`${dia}T12:10:00Z`), sorteio: () => 0 }), 'enviado');
  assert.match(enviados.at(-1).text, /o evento é hoje/);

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
  const copia = JSON.parse(JSON.stringify(await exportar()));
  const contar = async () => Object.fromEntries(await Promise.all(['usuarios', 'eventos', 'participacoes', 'parceiros', 'materiais', 'emails']
    .map(async (t) => [t, (await q(`select count(*)::int as n from ${t}`))[0].n])));
  const antes = await contar();
  await assert.rejects(() => importar(copia), /não está vazio/);
  for (const t of ['whats', 'emails', 'materiais', 'push_assinaturas', 'vot_contestacoes', 'votacoes', 'sorteios', 'transferencias', 'participacoes', 'eventos', 'associados', 'sessoes', 'usuarios']) await q(`delete from ${t}`);
  await importar(copia);
  assert.deepEqual(await contar(), antes);
  const [m] = await q('select conteudo from materiais limit 1');
  assert.equal(Buffer.from(m.conteudo).toString(), '%PDF-1.4 material de teste');
  // A numeração continua de onde parou.
  assert.equal((await api('/api/login', { body: { email: 'admin@teste.local', senha: 'senha-de-teste' } })).status, 200);
  assert.ok((await criarEvento('Depois da restauração', `${somarDia(hoje, 9)}T10:00`)).id);
});
