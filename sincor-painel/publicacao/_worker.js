// Porta pública do portal na Cloudflare Pages. As telas são arquivos fixos; o que precisa do
// banco é repassado para a função no Supabase, junto com a chave que só os dois conhecem.
// Variáveis no projeto da Pages: PORTAL_FUNCAO_URL (https://<projeto>.supabase.co/functions/v1/portal)
// e PORTAL_CHAVE (segredo, o mesmo gravado na função).

const PARA_O_PORTAL = [/^\/api\//, /^\/logo\//, /^\/e\//, /^\/c\//, /^\/i\//, /^\/v\//, /^\/cadastro(\/|$)/, /^\/site\//];

// Endereço bonito -> tela. A Pages já entrega "x.html" no endereço "/x".
const TELAS = [
  [/^\/admin\/?$/, '/admin'],
  [/^\/admin\/entrada\/[^/]+$/, '/entrada'],
  [/^\/admin\/portaria\/[^/]+$/, '/portaria'],
  [/^\/admin\/sorteio\/[^/]+$/, '/sorteio'],
  [/^\/admin\/facial$/, '/facial'],
  [/^\/admin\/relatorio$/, '/relatorio'],
];

const PROTECAO = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer', // os links de convite carregam o token
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
};

// O que é público e igual para todos fica guardado na Cloudflare por alguns segundos:
// o site do sindicato pode ter muitos visitantes sem cada um acordar a função no Supabase.
const GUARDAR = [[/^\/api\/site$/, 60], [/^\/site\/foto\//, 300], [/^\/logo\/parceiro\//, 3600]];

function devolver(resposta, ajustar) {
  const cabecalhos = new Headers(resposta.headers);
  for (const [nome, valor] of Object.entries(PROTECAO)) cabecalhos.set(nome, valor);
  ajustar?.(cabecalhos);
  return new Response(resposta.body, { status: resposta.status, statusText: resposta.statusText, headers: cabecalhos });
}

const naoEncontrado = () => devolver(Response.json({ erro: 'Não encontrado.' }, { status: 404 }));

async function repassar(request, env, url) {
  const cabecalhos = new Headers(request.headers);
  // Quem acessa não escolhe o que a função vai acreditar.
  for (const nome of [...cabecalhos.keys()]) if (nome.startsWith('x-portal-') || nome === 'x-tarefas-chave') cabecalhos.delete(nome);
  cabecalhos.delete('host');
  cabecalhos.set('x-portal-chave', env.PORTAL_CHAVE);
  cabecalhos.set('x-portal-host', url.host);
  cabecalhos.set('x-portal-ip', request.headers.get('cf-connecting-ip') || '');

  const semCorpo = request.method === 'GET' || request.method === 'HEAD';
  let resposta;
  try {
    resposta = await fetch(env.PORTAL_FUNCAO_URL.replace(/\/$/, '') + url.pathname + url.search, {
      method: request.method,
      headers: cabecalhos,
      body: semCorpo ? undefined : request.body,
      duplex: semCorpo ? undefined : 'half',
      redirect: 'manual',
    });
  } catch {
    return devolver(Response.json({ erro: 'O portal está fora do ar. Tente de novo em instantes.' }, { status: 502 }));
  }
  return devolver(resposta, (h) => {
    const tipo = h.get('x-portal-tipo');
    if (tipo) {
      h.set('content-type', tipo);
      h.delete('content-security-policy'); // o Supabase prende HTML sem domínio próprio; o portal não usa esse cabeçalho
    }
    h.delete('x-portal-tipo');
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const caminho = url.pathname;
    if (caminho === '/') return Response.redirect(new URL('/admin', url), 302);
    if (caminho.startsWith('/api/tarefas/')) return naoEncontrado(); // as rotinas são chamadas só pelo banco
    if (PARA_O_PORTAL.some((r) => r.test(caminho))) {
      if (!env.PORTAL_FUNCAO_URL || !env.PORTAL_CHAVE) {
        return devolver(Response.json({ erro: 'Portal sem configuração.' }, { status: 503 }));
      }
      const segundos = request.method === 'GET' && GUARDAR.find(([r]) => r.test(caminho))?.[1];
      if (!segundos || typeof caches === 'undefined') return repassar(request, env, url);
      const chave = new Request(url.toString(), { method: 'GET' });
      const guardada = await caches.default.match(chave);
      if (guardada) return guardada;
      const resposta = await repassar(request, env, url);
      if (resposta.status !== 200) return resposta;
      const copia = new Response(resposta.body, resposta);
      copia.headers.set('Cache-Control', `public, max-age=${segundos}`);
      await caches.default.put(chave, copia.clone());
      return copia;
    }
    const tela = TELAS.find(([r]) => r.test(caminho));
    if (tela) return devolver(await env.ASSETS.fetch(new Request(new URL(tela[1], url), request)));
    return devolver(await env.ASSETS.fetch(request));
  },
};
