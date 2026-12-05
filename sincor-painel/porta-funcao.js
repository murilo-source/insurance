// A porta de entrada quando o portal roda no Supabase. Quem o público acessa é a Cloudflare,
// que repassa o pedido para a função junto com uma chave que só os dois conhecem.
// Sem a chave, ninguém fala direto com a função (senão daria para pular o limite de tentativas).
import crypto from 'node:crypto';

export function mesmaChave(dada, certa) {
  if (!certa || typeof dada !== 'string') return false;
  const a = crypto.createHash('sha256').update(dada).digest();
  const b = crypto.createHash('sha256').update(certa).digest();
  return crypto.timingSafeEqual(a, b);
}

export function portaDaFuncao(req, res, next) {
  // O Supabase entrega o caminho começando com o nome da função.
  req.url = req.url.replace(/^\/portal(?=\/|\?|$)/, '') || '/';
  if (!req.url.startsWith('/')) req.url = `/${req.url}`;

  // As rotinas agendadas vêm do próprio banco e têm chave própria, conferida na rota.
  if (!req.url.startsWith('/api/tarefas/')) {
    if (!mesmaChave(req.headers['x-portal-chave'], process.env.PORTAL_CHAVE)) {
      res.status(403).json({ erro: 'Acesse pelo endereço do portal.' });
      return;
    }
    // Endereço do portal e de quem está acessando, como a Cloudflare viu.
    req.headers.host = req.headers['x-portal-host'] || req.headers.host;
    req.headers['x-forwarded-for'] = req.headers['x-portal-ip'] || '';
    req.headers['x-forwarded-proto'] = 'https';
    delete req.headers['x-forwarded-host'];
  }

  // Sem domínio próprio o Supabase troca páginas HTML por texto puro. A Cloudflare usa este
  // cabeçalho para devolver o tipo certo.
  const escrever = res.writeHead;
  res.writeHead = function (...args) {
    const tipo = res.getHeader('content-type');
    if (tipo && !res.headersSent) res.setHeader('x-portal-tipo', tipo);
    return escrever.apply(this, args);
  };
  next();
}
