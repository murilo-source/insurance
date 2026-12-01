/**
 * Convites do Comitê de Ética pelo Google Agenda, com sala do Google Meet.
 *
 * Este script roda na conta Google que será a organizadora das reuniões. O portal pede, ele cria o
 * evento com o Meet e o próprio Google envia o convite (com o "Sim / Não / Talvez") a cada membro.
 *
 * Como instalar (uma vez só): veja "Reunião híbrida" no README do projeto.
 * Precisa do serviço avançado "Google Calendar API" ligado em Serviços.
 */
const FUSO = 'America/Sao_Paulo';

/** Rode uma vez pelo editor: cria a chave que o portal vai usar e a mostra no registro de execução. */
function criarChave() {
  const chave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('CHAVE', chave);
  Logger.log(chave);
}

/** Rode uma vez pelo editor para autorizar o acesso à agenda. */
function autorizar() {
  Calendar.Events.list('primary', { maxResults: 1 });
  Logger.log('Agenda autorizada para ' + Session.getEffectiveUser().getEmail());
}

function doPost(e) {
  try {
    const pedido = JSON.parse(e.postData.contents);
    const chave = PropertiesService.getScriptProperties().getProperty('CHAVE');
    if (!chave || pedido.chave !== chave) return responder({ erro: 'Chave recusada.' });
    if (pedido.acao === 'testar') return responder({ ok: true, conta: Session.getEffectiveUser().getEmail() });
    const trava = LockService.getScriptLock(); // dois cliques seguidos não criam dois eventos
    trava.waitLock(20000);
    try {
      if (pedido.acao === 'convidar') return responder(convidar(pedido));
      if (pedido.acao === 'cancelar') return responder(cancelar(pedido));
    } finally {
      trava.releaseLock();
    }
    return responder({ erro: 'Pedido desconhecido.' });
  } catch (erro) {
    return responder({ erro: String((erro && erro.message) || erro) });
  }
}

function convidar(p) {
  const guardados = PropertiesService.getScriptProperties();
  const nome = 'reuniao_' + p.reuniao;
  const dados = {
    summary: p.titulo,
    description: p.descricao,
    location: p.local,
    start: { dateTime: p.inicio + ':00', timeZone: FUSO },
    end: { dateTime: p.fim + ':00', timeZone: FUSO },
    attendees: p.convidados.map(function (email) { return { email: email }; }),
    guestsCanInviteOthers: false,
    guestsCanModify: false,
  };
  const opcoes = { sendUpdates: 'all', conferenceDataVersion: 1 };
  const guardado = guardados.getProperty(nome);
  if (guardado) {
    const atual = Calendar.Events.get('primary', guardado);
    if (atual.status !== 'cancelled') {
      const respostas = {}; // quem já respondeu continua com a resposta
      (atual.attendees || []).forEach(function (a) { respostas[a.email.toLowerCase()] = a; });
      dados.attendees = dados.attendees.map(function (a) { return respostas[a.email.toLowerCase()] || a; });
      return pronto(Calendar.Events.patch(dados, 'primary', guardado, opcoes));
    }
  }
  dados.conferenceData = { createRequest: { requestId: Utilities.getUuid(), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  const novo = Calendar.Events.insert(dados, 'primary', opcoes);
  guardados.setProperty(nome, novo.id);
  return pronto(novo);
}

function pronto(evento) {
  // A sala do Meet às vezes leva alguns segundos para nascer.
  for (let i = 0; i < 5 && !evento.hangoutLink; i++) {
    Utilities.sleep(1500);
    evento = Calendar.Events.get('primary', evento.id);
  }
  return { ok: true, meet: evento.hangoutLink || null, evento: evento.htmlLink || null };
}

function cancelar(p) {
  const guardados = PropertiesService.getScriptProperties();
  const nome = 'reuniao_' + p.reuniao;
  const guardado = guardados.getProperty(nome);
  if (guardado) {
    if (Calendar.Events.get('primary', guardado).status !== 'cancelled') Calendar.Events.remove('primary', guardado, { sendUpdates: 'all' });
    guardados.deleteProperty(nome);
  }
  return { ok: true };
}

function responder(corpo) {
  return ContentService.createTextOutput(JSON.stringify(corpo)).setMimeType(ContentService.MimeType.JSON);
}
