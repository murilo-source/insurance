// Contagem de tentativas (login, formulários públicos). Fica no banco para valer
// mesmo quando o portal reinicia ou roda em várias cópias.
import { q } from './db.js';

export async function contarTentativa(chave, janelaMin) {
  const [r] = await q(
    `insert into limites (chave, n, ate) values ($1, 1, now() + make_interval(mins => $2))
     on conflict (chave) do update set
       n = case when limites.ate < now() then 1 else limites.n + 1 end,
       ate = case when limites.ate < now() then excluded.ate else limites.ate end
     returning n`,
    [chave, janelaMin],
  );
  return r.n;
}

export async function passouDoLimite(chave, maximo) {
  const [r] = await q('select 1 as ok from limites where chave = $1 and ate >= now() and n >= $2', [chave, maximo]);
  return Boolean(r);
}

export const limparLimites = () => q('delete from limites where ate < now()');
