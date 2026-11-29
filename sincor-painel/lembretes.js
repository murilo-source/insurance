// Quem deve receber o lembrete de presença agora (vale para o e-mail e para o WhatsApp).
import { q } from './db.js';
import { FUSO, diaEm, agoraLocal, lembreteDe, jaComecou } from './datas.js';

// Eventos que ainda não começaram e cujo horário de envio já chegou: todos os inscritos até aquele horário.
export async function lembretesDevidos(agora = new Date()) {
  const eventos = await q(`select id, quando, lembrete_em from eventos where left(coalesce(quando, ''), 10) >= $1`, [diaEm(agora)]);
  const lista = [];
  for (const ev of eventos) {
    const momento = lembreteDe(ev);
    if (!momento || momento > agoraLocal(agora) || jaComecou(ev.quando, agora)) continue;
    const pessoas = await q(
      `select id, token, email, telefone, checkin_em from participacoes
       where evento_id = $1 and status = 'ativo' and (criado_em at time zone '${FUSO}') < $2::timestamp`,
      [ev.id, momento.replace('T', ' ')],
    );
    lista.push(...pessoas.map((p) => ({ ...p, dia: ev.quando.slice(0, 10) })));
  }
  return lista;
}
