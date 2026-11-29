// Camada de banco. Com DATABASE_URL usa um Postgres de verdade (produção).
// Sem DATABASE_URL usa o PGlite, um Postgres embutido que grava na pasta ./dados
// (bom para testar no computador sem instalar nada).
import pg from 'pg';

const ESQUEMA = `
create table if not exists usuarios (
  id integer generated always as identity primary key,
  nome text not null,
  email text not null unique,
  senha text not null,
  papel text not null default 'portaria' check (papel in ('admin','portaria')),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create table if not exists sessoes (
  token_hash text primary key,
  usuario_id integer not null references usuarios(id) on delete cascade,
  expira timestamptz not null
);
create table if not exists associados (
  id integer generated always as identity primary key,
  documento text not null unique,
  nome text not null,
  tipo text not null default 'corretor',
  ativo boolean not null default true,
  atualizado_em timestamptz not null default now()
);
create table if not exists eventos (
  id integer generated always as identity primary key,
  slug text not null unique,
  nome text not null,
  quando text,
  local text,
  descricao text,
  tipo text not null check (tipo in ('aberto','ingresso')),
  inscricoes_abertas boolean not null default true,
  criado_em timestamptz not null default now()
);
create table if not exists participacoes (
  id integer generated always as identity primary key,
  evento_id integer not null references eventos(id) on delete cascade,
  token text not null unique,
  nome text not null,
  cpf text not null,
  cnpj text,
  email text,
  telefone text,
  empresa text,
  susep text,
  categoria text check (categoria in ('associado','nao_associado')),
  comprador_nome text,
  comprador_cpf text,
  comprador_telefone text,
  foto text,
  consentimento_em timestamptz,
  checkin_em timestamptz,
  checkin_por integer references usuarios(id),
  status text not null default 'ativo' check (status in ('ativo','cancelado')),
  criado_em timestamptz not null default now()
);
create table if not exists transferencias (
  id integer generated always as identity primary key,
  participacao_id integer not null references participacoes(id) on delete cascade,
  de_nome text not null,
  de_cpf text not null,
  para_nome text not null,
  para_cpf text not null,
  motivo text,
  feito_por integer references usuarios(id),
  feito_em timestamptz not null default now()
);
create table if not exists sorteios (
  id integer generated always as identity primary key,
  evento_id integer not null references eventos(id) on delete cascade,
  titulo text not null,
  publico text not null check (publico in ('todos','associados')),
  ganhador_id integer not null references participacoes(id),
  ausente boolean not null default false,
  feito_por integer references usuarios(id),
  sorteado_em timestamptz not null default now()
);
create table if not exists parceiros (
  id integer generated always as identity primary key,
  nome text not null,
  logo text,
  cor text not null default '#0d2b4e',
  cor_destaque text not null default '#e0a526',
  criado_em timestamptz not null default now()
);
alter table eventos add column if not exists parceiro_id integer references parceiros(id) on delete set null;
alter table eventos add column if not exists cota_associado integer not null default 2;
create table if not exists votacoes (
  id integer generated always as identity primary key,
  slug text not null unique,
  nome text not null,
  descricao text,
  status text not null default 'rascunho' check (status in ('rascunho','aberta','encerrada')),
  lacrada boolean not null default false,
  parceiro_id integer references parceiros(id) on delete set null,
  criado_em timestamptz not null default now()
);
create table if not exists vot_categorias (
  id integer generated always as identity primary key,
  votacao_id integer not null references votacoes(id) on delete cascade,
  nome text not null,
  ordem integer not null default 0
);
create table if not exists vot_candidatos (
  id integer generated always as identity primary key,
  categoria_id integer not null references vot_categorias(id) on delete cascade,
  nome text not null,
  detalhe text,
  ordem integer not null default 0
);
create table if not exists vot_eleitores (
  id integer generated always as identity primary key,
  votacao_id integer not null references votacoes(id) on delete cascade,
  documento text not null,
  nome text not null,
  susep text not null,
  telefone text,
  situacao text not null default 'pendente' check (situacao in ('pendente','validado','recusado')),
  conferido_por integer references usuarios(id),
  conferido_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (votacao_id, documento)
);
-- A cédula tem identificador aleatório e não guarda data: depois de lacrada a votação,
-- nada liga uma cédula ao eleitor que a preencheu.
create table if not exists vot_cedulas (
  id text primary key,
  votacao_id integer not null references votacoes(id) on delete cascade,
  eleitor_id integer references vot_eleitores(id) on delete set null
);
create table if not exists vot_votos (
  cedula_id text not null references vot_cedulas(id) on delete cascade,
  categoria_id integer not null references vot_categorias(id) on delete cascade,
  candidato_id integer not null references vot_candidatos(id) on delete cascade,
  primary key (cedula_id, categoria_id)
);
alter table eventos add column if not exists segredo text;
alter table participacoes add column if not exists associacao_doc text;
alter table participacoes add column if not exists acompanhante boolean not null default false;
-- Como a presença foi confirmada: 'portaria' (equipe), 'entrada' (QR da entrada) ou 'inscricao' (inscrição feita no local).
alter table participacoes add column if not exists checkin_via text;
-- Quem encontra um voto já registrado no próprio CPF/CNPJ avisa a equipe por aqui.
create table if not exists vot_contestacoes (
  id integer generated always as identity primary key,
  votacao_id integer not null references votacoes(id) on delete cascade,
  documento text not null,
  nome text not null,
  telefone text not null,
  resolvida boolean not null default false,
  criado_em timestamptz not null default now()
);
-- Avisos no celular: chaves do serviço e um registro por aparelho que aceitou receber.
create table if not exists config (
  chave text primary key,
  valor text not null
);
create table if not exists push_assinaturas (
  id integer generated always as identity primary key,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  usuario_id integer references usuarios(id) on delete cascade,
  participacao_id integer references participacoes(id) on delete cascade,
  criado_em timestamptz not null default now(),
  check ((usuario_id is null) <> (participacao_id is null))
);
-- Fila dos e-mails de confirmação e de lembrete. "chave" impede o envio em dobro.
create table if not exists emails (
  id integer generated always as identity primary key,
  participacao_id integer not null references participacoes(id) on delete cascade,
  tipo text not null check (tipo in ('confirmacao','lembrete','agradecimento')),
  para text not null,
  chave text not null unique,
  status text not null default 'pendente' check (status in ('pendente','enviado','erro','descartado')),
  tentativas integer not null default 0,
  erro text,
  proxima_em timestamptz not null default now(),
  criado_em timestamptz not null default now(),
  enviado_em timestamptz
);
-- Depois do evento: texto do agradecimento (JSON) e arquivos para os presentes.
alter table eventos add column if not exists agradecimento text;
create table if not exists materiais (
  id integer generated always as identity primary key,
  evento_id integer not null references eventos(id) on delete cascade,
  nome text not null,
  tipo text not null,
  tamanho integer not null,
  conteudo bytea not null,
  criado_em timestamptz not null default now()
);
-- Dia e hora (de Goiânia) escolhidos para o lembrete de presença. Vazio: véspera às 9h.
alter table eventos add column if not exists lembrete_em text;
-- Fila das mensagens de WhatsApp (confirmação e lembrete).
create table if not exists whats (
  id integer generated always as identity primary key,
  participacao_id integer not null references participacoes(id) on delete cascade,
  tipo text not null check (tipo in ('confirmacao','lembrete')),
  chave text not null unique,
  status text not null default 'pendente' check (status in ('pendente','enviando','enviado','erro','descartado')),
  tentativas integer not null default 0,
  erro text,
  proxima_em timestamptz not null default now(),
  criado_em timestamptz not null default now(),
  enviado_em timestamptz
);
-- Horas de palestra de cada evento (entram nos resultados e no certificado).
alter table eventos add column if not exists carga_horaria numeric(5,1);
-- Vagas e lista de espera. A pessoa tem no máximo uma inscrição viva por evento.
alter table eventos add column if not exists vagas integer;
alter table participacoes add column if not exists promovido_em timestamptz;
alter table participacoes drop constraint if exists participacoes_status_check;
alter table participacoes add constraint participacoes_status_check check (status in ('ativo','cancelado','espera'));
drop index if exists participacoes_cpf_unico;
create unique index if not exists participacoes_cpf_vivo on participacoes (evento_id, cpf) where status <> 'cancelado';
-- Programação, avaliação, custos e patrocínio de cada evento.
create table if not exists palestras (
  id integer generated always as identity primary key,
  evento_id integer not null references eventos(id) on delete cascade,
  ordem integer not null,
  inicio text,
  fim text,
  titulo text not null,
  palestrante text,
  apresentacao text
);
create table if not exists avaliacoes (
  id integer generated always as identity primary key,
  participacao_id integer not null unique references participacoes(id) on delete cascade,
  recomenda integer not null check (recomenda between 0 and 10),
  conteudo integer check (conteudo between 1 and 5),
  organizacao integer check (organizacao between 1 and 5),
  comentario text,
  criado_em timestamptz not null default now()
);
create table if not exists lancamentos (
  id integer generated always as identity primary key,
  evento_id integer not null references eventos(id) on delete cascade,
  tipo text not null check (tipo in ('custo','patrocinio')),
  descricao text not null,
  valor numeric(12,2) not null check (valor > 0),
  registrado_por text,
  criado_em timestamptz not null default now()
);
-- Visitas à sede do sindicato, fora dos eventos.
create table if not exists visitas (
  id integer generated always as identity primary key,
  nome text not null,
  cpf text,
  empresa text,
  telefone text,
  motivo text not null,
  observacao text,
  entrada timestamptz not null default now(),
  saida timestamptz,
  registrado_por text
);
-- Quem excluiu o quê (votação ou evento).
create table if not exists exclusoes (
  id integer generated always as identity primary key,
  tipo text not null,
  nome text not null,
  conteudo text,
  excluido_por text not null,
  criado_em timestamptz not null default now()
);
-- Registro para conferência: o que saiu, para onde e a pedido de quem.
alter table emails add column if not exists assunto text;
alter table emails add column if not exists pedido_por text;
alter table whats add column if not exists para text;
alter table whats add column if not exists texto text;
create table if not exists avisos_enviados (
  id integer generated always as identity primary key,
  evento_id integer not null references eventos(id) on delete cascade,
  titulo text not null,
  mensagem text not null,
  enviados integer not null,
  falhas integer not null,
  pedido_por text,
  criado_em timestamptz not null default now()
);
`;

let consultar; // (sql, params) => linhas
let transacionar; // (fn) => resultado

export async function iniciar() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const local = /localhost|127\.0\.0\.1|sslmode=disable/.test(url);
    const pool = new pg.Pool({
      connectionString: url,
      ssl: local ? false : { rejectUnauthorized: false },
      max: 10,
    });
    consultar = async (sql, params = []) => (await pool.query(sql, params)).rows;
    transacionar = async (fn) => {
      const c = await pool.connect();
      try {
        await c.query('begin');
        const r = await fn({ q: async (sql, params = []) => (await c.query(sql, params)).rows });
        await c.query('commit');
        return r;
      } catch (e) {
        await c.query('rollback').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    };
    await pool.query(ESQUEMA);
    return 'postgres';
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const pasta = process.env.DADOS === 'memoria' ? undefined : process.env.DADOS || './dados';
  const db = new PGlite(pasta);
  consultar = async (sql, params = []) => (await db.query(sql, params)).rows;
  transacionar = (fn) =>
    db.transaction((t) => fn({ q: async (sql, params = []) => (await t.query(sql, params)).rows }));
  await db.exec(ESQUEMA);
  return pasta ? `pglite (${pasta})` : 'pglite (memória)';
}

export const q = (sql, params) => consultar(sql, params);
export const tx = (fn) => transacionar(fn);
