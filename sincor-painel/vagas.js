// Vagas do evento e lista de espera. Quem chega depois de lotado entra na espera;
// quando abre uma vaga, a pessoa mais antiga é chamada e recebe a confirmação.
import { q } from './db.js';
import { jaComecou } from './datas.js';
import { enfileirarConfirmacao } from './email.js';
import * as whats from './whatsapp.js';

export async function lotado(consulta, eventoId) {
  // Dentro de uma transação, o "for update" impede que duas inscrições ocupem a mesma vaga.
  const [ev] = await consulta('select vagas from eventos where id = $1 for update', [eventoId]);
  if (!ev?.vagas) return false;
  const [{ n }] = await consulta(`select count(*)::int as n from participacoes where evento_id = $1 and status = 'ativo'`, [eventoId]);
  return n >= ev.vagas;
}

// Dá a vaga a quem está na espera e avisa.
export async function darVaga(participacaoId, por = null) {
  const [p] = await q(
    `update participacoes set status = 'ativo', promovido_em = now() where id = $1 and status = 'espera' returning id`,
    [participacaoId],
  );
  if (!p) return false;
  // O aviso de lista de espera que ainda não saiu perdeu o sentido.
  for (const fila of ['emails', 'whats']) {
    await q(`update ${fila} set status = 'descartado', erro = 'Abriu vaga antes do envio' where participacao_id = $1 and status = 'pendente'`, [p.id]);
  }
  await enfileirarConfirmacao(p.id, { reenvio: true, por }).catch((e) => console.error('vaga, e-mail:', e.message));
  await whats.enfileirarWhats(p.id, 'confirmacao', 'vaga').catch((e) => console.error('vaga, WhatsApp:', e.message));
  return true;
}

// Chama quem couber, na ordem de chegada. Depois que o evento começa, só a equipe chama.
export async function preencherVagas(eventoId, por = null) {
  const [ev] = await q('select quando, vagas from eventos where id = $1', [eventoId]);
  if (!ev || jaComecou(ev.quando)) return 0;
  let chamados = 0;
  for (;;) {
    if (await lotado(q, eventoId)) break;
    const [proximo] = await q(`select id from participacoes where evento_id = $1 and status = 'espera' order by criado_em, id limit 1`, [eventoId]);
    if (!proximo || !(await darVaga(proximo.id, por))) break;
    chamados += 1;
  }
  return chamados;
}
