// Monta em publicar/ o que vai para o ar: a função e o banco (Supabase) e as telas (Cloudflare Pages).
// Uso: node montar-supabase.mjs. Não publica nada. O passo a passo está em publicacao/PUBLICAR.md.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const na = (...p) => path.join(RAIZ, ...p);
const texto = (...p) => readFile(na(...p), 'utf8');

// De quanto em quanto tempo o banco chama cada rotina (os nomes vêm de agendar() no código).
// Envios saem em lotes pequenos e frequentes, para um evento grande ir saindo aos poucos.
export const AGENDA = {
  emails: '30 seconds',
  'cadastro-emails': '* * * * *',
  whatsapp: '30 seconds',
  'whatsapp-lembretes': '* * * * *',
  'cadastro-lembretes': '*/10 * * * *',
  'cadastro-assinaturas': '*/10 * * * *',
  'atas-assinaturas': '*/10 * * * *',
  'cadastro-limpeza': '17 6 * * *',
  'limpar-limites': '7 * * * *',
  instagram: '*/30 * * * *',
};

// Segue os imports a partir do servidor: só vai para a função o que ela usa.
async function codigoDoServidor() {
  const achados = new Set();
  const fila = ['server.js'];
  while (fila.length) {
    const nome = fila.pop();
    if (achados.has(nome)) continue;
    achados.add(nome);
    const fonte = await texto(nome);
    for (const [, alvo] of fonte.matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([^'"]+)['"]/g)) fila.push(alvo);
  }
  return [...achados].sort();
}

async function pacotes(arquivos) {
  const usados = new Set();
  for (const nome of arquivos) {
    const fonte = await texto(nome);
    for (const [, alvo] of fonte.matchAll(/(?:^import[^'"]*?from\s*|^import\s*|\bimport\(\s*)['"]([^'"./][^'"]*)['"]/gm)) {
      if (!alvo.startsWith('node:')) usados.add(alvo);
    }
  }
  const mapa = {};
  for (const alvo of [...usados].sort()) {
    const partes = alvo.split('/');
    const pacote = alvo.startsWith('@') ? partes.slice(0, 2).join('/') : partes[0];
    const resto = alvo.slice(pacote.length);
    const { version } = JSON.parse(await texto('node_modules', pacote, 'package.json'));
    mapa[alvo] = `npm:${pacote}@${version}${resto}`;
  }
  return mapa;
}

async function embutidos() {
  const lista = ['package.json', 'parceiros-iniciais.json'];
  for (const nome of await readdir(na('public'))) if (nome.endsWith('.html')) lista.push(`public/${nome}`);
  for (const nome of await readdir(na('public/marca'))) if (!nome.startsWith('.')) lista.push(`public/marca/${nome}`);
  const partes = [];
  for (const nome of lista.sort()) partes.push(`  ${JSON.stringify(nome)}: '${(await readFile(na(nome))).toString('base64')}',`);
  return `// Gerado por montar-supabase.mjs. Não editar.
import { Buffer } from 'node:buffer';

const GUARDADOS = {
${partes.join('\n')}
};

export async function lerArquivo(caminho, codificacao) {
  if (!Object.hasOwn(GUARDADOS, caminho)) throw new Error(\`Arquivo fora do pacote: \${caminho}\`);
  const dados = Buffer.from(GUARDADOS[caminho], 'base64');
  return codificacao ? dados.toString(codificacao) : dados;
}
`;
}

// Tabelas, mais a tranca: no Supabase, tabela sem RLS pode ser lida com a chave pública do projeto.
// O portal entra no banco como dono das tabelas, então a tranca não o atinge.
async function banco() {
  const { ESQUEMA, MARCA_ESQUEMA } = await import('./db.js');
  return `-- Gerado por montar-supabase.mjs. Pode ser rodado de novo a cada atualização: nada é apagado.
begin;
${ESQUEMA.trim()}

-- Versão das tabelas: a função só atende se esta marca bater com a dela.
insert into config (chave, valor) values ('esquema', '${MARCA_ESQUEMA}') on conflict (chave) do update set valor = excluded.valor;

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') and exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on all tables in schema public from anon, authenticated;
    revoke all on all sequences in schema public from anon, authenticated;
    alter default privileges in schema public revoke all on tables from anon, authenticated;
    alter default privileges in schema public revoke all on sequences from anon, authenticated;
  end if;
end $$;
commit;
`;
}

function rotinas() {
  const agendas = Object.entries(AGENDA).map(([nome, quando]) => `select cron.schedule('portal-${nome}', '${quando}', $$select public.portal_chamar('${nome}')$$);`);
  return `-- Gerado por montar-supabase.mjs. Rodar depois de banco.sql e de publicar a função.
-- Antes, uma única vez, gravar no cofre do banco (os valores NÃO vão para este arquivo):
--   select vault.create_secret('https://<projeto>.supabase.co/functions/v1/portal', 'portal_funcao');
--   select vault.create_secret('<a mesma TAREFAS_CHAVE da função>', 'portal_tarefas_chave');
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.portal_chamar(rotina text) returns bigint
language sql security definer set search_path = '' as $f$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'portal_funcao') || '/api/tarefas/' || rotina,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-tarefas-chave', (select decrypted_secret from vault.decrypted_secrets where name = 'portal_tarefas_chave')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000);
$f$;
-- Só o próprio banco chama: sem isto, a chave pública do projeto conseguiria disparar as rotinas.
revoke all on function public.portal_chamar(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.portal_chamar(text) from anon, authenticated;
  end if;
end $$;

-- Primeiro administrador e dados fixos (não repete o que já existe).
select public.portal_chamar('preparar');

${agendas.join('\n')}

-- O histórico das rotinas cresce depressa: fica só o dos últimos 3 dias.
select cron.schedule('portal-limpar-historico', '41 5 * * *', $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$);
`;
}

const SEGREDOS = `# Segredos da função (Supabase > Edge Functions > Secrets). Nunca colocar os valores no git.
# Obrigatórios
PORTAL_CHAVE=
TAREFAS_CHAVE=
ADMIN_EMAIL=
ADMIN_SENHA=
URL_PUBLICA=
# Envio automático começa desligado; apague o 0 só depois de conferido.
EMAIL_AUTOMATICO=0
WHATS_AUTOMATICO=0
# Opcionais
URL_SITE=
RESEND_API_KEY=
EMAIL_REMETENTE=
EMAIL_RESPOSTA=
# Quantos e-mails saem a cada 30 segundos (padrão 10) e quantos com anexo (padrão 4)
EMAIL_LOTE=
ANEXOS_POR_PASSADA=
CERTIFICADOS_POR_PARTE=
# Código de acesso gerado na Meta para o Instagram do sindicato (o portal renova sozinho)
INSTAGRAM_TOKEN=
EVOLUTION_URL=
EVOLUTION_API_KEY=
EVOLUTION_INSTANCIA=
GOOGLE_AGENDA_URL=
GOOGLE_AGENDA_CHAVE=
AUTENTIQUE_TOKEN=
AUTENTIQUE_SANDBOX=
AUTENTIQUE_WEBHOOK_SECRET=
PG_CA=
`;

export async function montar(destino = na('publicar')) {
  await rm(destino, { recursive: true, force: true });
  const funcao = path.join(destino, 'supabase/functions/portal');
  const site = path.join(destino, 'cloudflare');
  await mkdir(funcao, { recursive: true });
  await mkdir(path.join(site, 'vendor/human/models'), { recursive: true });

  const arquivos = await codigoDoServidor();
  for (const nome of arquivos) if (nome !== 'arquivos.js') await cp(na(nome), path.join(funcao, nome));
  await writeFile(path.join(funcao, 'arquivos.js'), await embutidos());
  await writeFile(path.join(funcao, 'modo.js'), 'globalThis.PORTAL_FUNCAO = true; // precisa valer antes de o servidor ser lido\n');
  await writeFile(path.join(funcao, 'index.ts'), "import './modo.js';\nimport { subir } from './server.js';\n\nawait subir(8000);\n");
  await writeFile(path.join(funcao, 'sem-pglite.js'), "export class PGlite {\n  constructor() {\n    throw new Error('Na função o banco é o do Supabase.');\n  }\n}\n");
  const imports = { ...(await pacotes(arquivos)), '@electric-sql/pglite': './sem-pglite.js' };
  await writeFile(path.join(funcao, 'deno.json'), `${JSON.stringify({ imports }, null, 2)}\n`);

  await writeFile(path.join(destino, 'supabase/config.toml'), '# O portal tem o próprio login e a própria chave de entrada.\n[functions.portal]\nverify_jwt = false\n');
  await writeFile(path.join(destino, 'supabase/banco.sql'), await banco());
  await writeFile(path.join(destino, 'supabase/rotinas.sql'), rotinas());
  await writeFile(path.join(destino, 'supabase/segredos.exemplo'), SEGREDOS);

  await cp(na('public'), site, { recursive: true, filter: (de) => !path.basename(de).startsWith('.') });
  await cp(na('vendor'), path.join(site, 'vendor/leitor'), { recursive: true, filter: (de) => !path.basename(de).startsWith('.') });
  await cp(na('node_modules/jsqr/dist/jsQR.js'), path.join(site, 'vendor/jsQR.js'));
  await cp(na('node_modules/html2canvas-pro/dist/html2canvas-pro.esm.js'), path.join(site, 'vendor/html2canvas-pro.js'));
  const human = 'node_modules/@vladmandic/human';
  await cp(na(human, 'dist/human.esm.js'), path.join(site, 'vendor/human/human.esm.js'));
  for (const modelo of ['blazeface', 'facemesh', 'faceres', 'antispoof', 'liveness']) {
    for (const ext of ['json', 'bin']) await cp(na(human, 'models', `${modelo}.${ext}`), path.join(site, 'vendor/human/models', `${modelo}.${ext}`));
  }
  await cp(na('publicacao/_worker.js'), path.join(site, '_worker.js'));
  // Arquivos pesados saem direto, sem passar pelo programa da porta.
  await writeFile(path.join(site, '_routes.json'), `${JSON.stringify({ version: 1, include: ['/*'], exclude: ['/vendor/*', '/marca/*', '/icones/*'] })}\n`);
  await writeFile(path.join(site, '_headers'), `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer

/vendor/*
  Cache-Control: public, max-age=86400
`);
  return { destino, arquivos, imports };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await montar();
  console.log(`Montado em ${r.destino}\n  função: ${r.arquivos.length} arquivos\n  pacotes: ${Object.values(r.imports).join(', ')}`);
}
