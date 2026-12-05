// Rotinas que rodam sozinhas (fila de e-mails, WhatsApp, varreduras).
// Ligado o tempo todo: um relógio aqui dentro. No Supabase: o banco chama cada rotina pelo nome.
import crypto from 'node:crypto';
import { q } from './db.js';
import { MODO_FUNCAO } from './execucao.js';

const lista = new Map();

export function agendar(nome, cadaMs, fn, { aoSubirMs } = {}) {
  lista.set(nome, fn);
  if (MODO_FUNCAO) return;
  const rodar = () => Promise.resolve().then(fn).catch((e) => console.error(`${nome}:`, e.message));
  setInterval(rodar, cadaMs).unref();
  if (aoSubirMs != null) setTimeout(rodar, aoSubirMs).unref();
}

export const tarefasRegistradas = () => [...lista.keys()];

export async function rodarTarefa(nome) {
  const fn = lista.get(nome);
  if (!fn) return { achou: false };
  return { achou: true, resultado: await fn() };
}

// Só uma passada por vez em cada fila, mesmo com várias cópias da função no ar (senão sairia mensagem em dobro).
// A trava vence sozinha, para uma cópia que morreu no meio não parar a fila.
export async function comTrava(nome, segundos, seOcupada, fn) {
  const dono = crypto.randomUUID();
  const [minha] = await q(
    `insert into travas (nome, dono, ate) values ($1, $2, now() + make_interval(secs => $3))
     on conflict (nome) do update set dono = excluded.dono, ate = excluded.ate where travas.ate < now()
     returning nome`,
    [nome, dono, segundos],
  );
  if (!minha) return seOcupada;
  try {
    return await fn();
  } finally {
    await q('delete from travas where nome = $1 and dono = $2', [nome, dono]);
  }
}
