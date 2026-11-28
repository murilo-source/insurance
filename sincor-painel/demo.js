// Preenche o painel com usuários de teste e dados FICTÍCIOS, para experimentar as telas.
// Uso: com o painel rodando (npm run dev), em outro terminal: npm run demo
// Lê do .env: ADMIN_EMAIL, ADMIN_SENHA, TESTE_SENHA e PORT. Pode rodar mais de uma vez.
const base = process.env.URL_DEMO || `http://localhost:${process.env.PORT || 3000}`;
const SENHA_TESTE = process.env.TESTE_SENHA;
if (!process.env.ADMIN_SENHA || !SENHA_TESTE) {
  console.error('Defina ADMIN_SENHA e TESTE_SENHA no arquivo .env (veja .env.example).');
  process.exit(1);
}

let cookie = '';
async function api(caminho, { method, body, anonimo, tolerar = [] } = {}) {
  const r = await fetch(base + caminho, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(anonimo ? {} : { Cookie: cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = r.headers.get('set-cookie');
  if (set?.startsWith('sessao=')) cookie = set.split(';')[0];
  const j = await r.json().catch(() => ({}));
  if (!r.ok && !tolerar.includes(r.status)) throw new Error(`${caminho}: ${j.erro || r.status}`);
  return j;
}

// CPF e CNPJ válidos, gerados a partir de um número (dados de mentira).
function cpf(n) {
  const d = String(100000000 + n * 7919).slice(-9).split('').map(Number);
  for (const t of [10, 11]) {
    const soma = d.reduce((s, v, i) => s + v * (t - i), 0);
    d.push(((soma * 10) % 11) % 10);
  }
  return d.join('');
}
function cnpj(n) {
  const d = `${String(10000000 + n * 104729).slice(-8)}0001`.split('').map(Number);
  for (const pesos of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const resto = d.reduce((s, v, i) => s + v * pesos[i], 0) % 11;
    d.push(resto < 2 ? 0 : 11 - resto);
  }
  return d.join('');
}
const fone = (n) => `6299${String(1000000 + n * 7).slice(-7)}`;

const PESSOAS = [
  'Helena Prado Teste', 'Rafael Moura Teste', 'Beatriz Nunes Teste', 'Gustavo Lima Teste', 'Larissa Campos Teste',
  'Otávio Reis Teste', 'Marina Duarte Teste', 'Caio Barros Teste', 'Juliana Pires Teste', 'Vicente Rocha Teste',
  'Sofia Antunes Teste', 'Danilo Freitas Teste',
].map((nome, i) => ({
  nome, cpf: cpf(i + 1), telefone: fone(i + 1), email: `pessoa${i + 1}@exemplo.test`,
  empresa: `Corretora Exemplo ${i + 1}`, susep: `20${String(2000000 + i * 137)}`,
}));
const CORRETORA = { documento: cnpj(1), nome: 'Corretora Exemplo 1 Ltda (teste)' };

await api('/api/login', { body: { email: process.env.ADMIN_EMAIL || 'admin@sincor.local', senha: process.env.ADMIN_SENHA } });

// 1. Usuários de teste (um de cada perfil).
for (const u of [
  { nome: 'Teste Administrador', email: 'teste@sincor.local', papel: 'admin' },
  { nome: 'Teste Portaria', email: 'portaria@sincor.local', papel: 'portaria' },
]) await api('/api/equipe', { body: { ...u, senha: SENHA_TESTE }, tolerar: [409] });

const eventos = await api('/api/eventos');
if (eventos.some((e) => e.slug.startsWith('encontro-de-corretores-demonstracao'))) {
  console.log('Os dados de demonstração já existem. Usuários de teste conferidos.');
  process.exit(0);
}

// 2. Associados: os seis primeiros e uma corretora (CNPJ).
for (const p of PESSOAS.slice(0, 6)) await api('/api/associados', { body: { documento: p.cpf, nome: p.nome } });
await api('/api/associados', { body: CORRETORA });

const parceiros = await api('/api/parceiros');
const comLogo = parceiros.filter((p) => p.logo);

// 3. Evento de inscrição aberta, com inscritos e parte já presente.
const aberto = await api('/api/eventos', { body: {
  nome: 'Encontro de Corretores (demonstração)', tipo: 'aberto', quando: '2026-12-10T19:00',
  local: 'Auditório do Sincor-GO, Goiânia', descricao: 'Evento fictício para testar o painel.', parceiro_id: comLogo[0]?.id,
} });
for (const p of PESSOAS) {
  await api(`/api/publico/evento/${aberto.slug}/inscricao`, { anonimo: true, body: { ...p, consentimento: true } });
}
const inscritos = await api(`/api/eventos/${aberto.id}/participantes`);
for (const p of inscritos.slice(0, 7)) await api(`/api/participantes/${p.id}/checkin`, { method: 'POST' });

// 4. Evento com ingresso nominal: associado, acompanhante e preço cheio.
const jantar = await api('/api/eventos', { body: {
  nome: 'Jantar de Confraternização (demonstração)', tipo: 'ingresso', quando: '2026-12-18T20:00',
  local: 'Salão de eventos, Goiânia', cota_associado: 2, parceiro_id: comLogo[1]?.id,
} });
const comprador = { nome: PESSOAS[0].nome, cpf: PESSOAS[0].cpf, telefone: PESSOAS[0].telefone };
await api(`/api/eventos/${jantar.id}/ingressos`, { body: { titular: PESSOAS[0], categoria: 'associado', associacao: PESSOAS[0].cpf, acompanhante: false, comprador } });
await api(`/api/eventos/${jantar.id}/ingressos`, { body: { titular: PESSOAS[6], categoria: 'associado', associacao: PESSOAS[0].cpf, acompanhante: true, comprador } });
await api(`/api/eventos/${jantar.id}/ingressos`, { body: { titular: PESSOAS[7], categoria: 'nao_associado', comprador: { nome: PESSOAS[7].nome, cpf: PESSOAS[7].cpf } } });

// 5. Votação aberta, com alguns votos aguardando conferência.
const v = await api('/api/votacoes', { body: { nome: 'Prêmio de Demonstração', descricao: 'Votação fictícia para testar o painel.' } });
const cfg = await api(`/api/votacoes/${v.id}/categorias`, { method: 'PUT', body: { categorias: [
  { nome: 'Seguradora do Ano', candidatos: [{ nome: 'Seguradora Exemplo A' }, { nome: 'Seguradora Exemplo B' }, { nome: 'Seguradora Exemplo C' }] },
  { nome: 'Gerente Comercial do Ano', candidatos: [{ nome: 'Fulano de Tal', detalhe: 'Seguradora Exemplo A' }, { nome: 'Beltrana Silva', detalhe: 'Seguradora Exemplo B' }] },
] } });
await api(`/api/votacoes/${v.id}`, { method: 'PATCH', body: { status: 'aberta', parceiro_id: comLogo[2]?.id ?? null } });
for (const [i, p] of PESSOAS.slice(0, 5).entries()) {
  const votos = Object.fromEntries(cfg.categorias.map((k) => [k.id, k.candidatos[(i + k.id) % k.candidatos.length].id]));
  await api(`/api/publico/votacao/${v.slug}/voto`, { anonimo: true, body: {
    eleitor: { documento: p.cpf, nome: p.nome, susep: p.susep, telefone: p.telefone }, votos, consentimento: true,
  } });
}

console.log(`Pronto. Abra ${base}/admin
  Administrador de teste: teste@sincor.local
  Portaria de teste:      portaria@sincor.local
  Senha dos dois:         a que está em TESTE_SENHA no arquivo .env`);
