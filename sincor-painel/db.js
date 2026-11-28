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
create unique index if not exists participacoes_cpf_unico
  on participacoes (evento_id, cpf) where status = 'ativo';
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
