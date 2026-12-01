// Convite automático das reuniões: um script na conta Google do organizador (google-agenda/Codigo.gs)
// cria o evento com a sala do Google Meet, e o próprio Google envia o convite a cada membro.
// Ligado só quando GOOGLE_AGENDA_URL e GOOGLE_AGENDA_CHAVE estão definidos (node ligar-agenda.mjs).
export const agendaLigada = () => Boolean(process.env.GOOGLE_AGENDA_URL && process.env.GOOGLE_AGENDA_CHAVE);

export const MEET = /^https:\/\/meet\.google\.com\/[a-z0-9-]{5,40}$/;

export async function pedirAgenda(pedido, { url = process.env.GOOGLE_AGENDA_URL, chave = process.env.GOOGLE_AGENDA_CHAVE } = {}) {
  let resposta;
  try {
    // O Apps Script responde com um redirecionamento, que o fetch segue sozinho.
    resposta = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...pedido, chave }), signal: AbortSignal.timeout(45_000) });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'O Google demorou demais para responder.' : 'Não consegui falar com o Google.');
  }
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok || !corpo) throw new Error(`O Google respondeu de um jeito inesperado (${resposta.status}). Confira a publicação do script.`);
  if (corpo.erro) throw new Error(corpo.erro);
  return corpo;
}
