import crypto from 'node:crypto';
// Camada de banco. Com DATABASE_URL usa um Postgres de verdade (produção).
// Sem DATABASE_URL usa o PGlite, um Postgres embutido que grava na pasta ./dados
// (bom para testar no computador sem instalar nada).
import pg from 'pg';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MODO_FUNCAO } from './execucao.js';
import { SQL_CONTEUDO_INICIAL } from './area-conteudo-inicial.js';

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// O banco local aceita um programa por vez: dois ao mesmo tempo podem estragar os dados.
// Um arquivo ao lado da pasta guarda quem está usando; se o programa caiu, a vaga é retomada.
function reservar(pasta) {
  const trava = `${pasta.replace(/\/+$/, '')}.em-uso`;
  mkdirSync(path.dirname(trava), { recursive: true });
  for (;;) {
    try {
      writeFileSync(trava, String(process.pid), { flag: 'wx' });
      process.once('exit', () => rmSync(trava, { force: true }));
      return;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const dono = Number(readFileSync(trava, 'utf8'));
      if (dono === process.pid) return;
      if (dono > 0 && vivo(dono)) throw new Error(`O banco local já está aberto por outro programa (processo ${dono}). Desligue o portal ou feche a outra janela antes.`);
      rmSync(trava, { force: true });
    }
  }
}

export const ESQUEMA = `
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
-- Quem é a pessoa no evento: de corretora ou de seguradora/parceiro. Separa as contagens.
alter table participacoes add column if not exists perfil text not null default 'corretor' check (perfil in ('corretor','parceiro'));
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
-- ---------- Comitê de Ética (Regimento Interno de 18/08/2007) ----------
alter table usuarios add column if not exists trocar_senha boolean not null default false;
alter table usuarios drop constraint if exists usuarios_papel_check;
-- "equipe": conta criada em Membros e acessos, que vale pelos perfis da tabela acessos.
alter table usuarios add constraint usuarios_papel_check check (papel in ('admin','portaria','comite','equipe'));
-- Acesso ao módulo Comunicação, marcado pelo administrador na tela Equipe (antes de Membros e acessos).
alter table usuarios add column if not exists comunicacao boolean not null default false;
create table if not exists comite_membros (
  id integer generated always as identity primary key,
  usuario_id integer not null unique references usuarios(id) on delete cascade,
  funcao text not null check (funcao in ('presidente','vice','secretario','conselheiro','suplente','juridico')),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
-- A composição do Comitê existe antes do acesso: o membro pode ainda não ter usuário.
alter table comite_membros alter column usuario_id drop not null;
alter table comite_membros add column if not exists nome text;
update comite_membros m set nome = u.nome from usuarios u where u.id = m.usuario_id and m.nome is null;
-- Apoio: quem ajuda na secretaria e na presidência, com acesso a tudo (menos onde estiver impedido).
-- Contato: para convocar mesmo quem ainda não entra no portal.
alter table comite_membros add column if not exists apoio boolean not null default false;
alter table comite_membros add column if not exists contato_email text;
alter table comite_membros add column if not exists telefone text;
create table if not exists comite_processos (
  id integer generated always as identity primary key,
  numero text not null unique,
  ano integer not null,
  seq integer not null,
  origem text not null check (origem in ('denuncia','oficio')),
  recebido_em text not null,
  recebido_por text not null,
  forma text not null,
  reclamante_nome text,
  reclamante_doc text,
  reclamante_contato text,
  reclamado_nome text not null,
  reclamado_doc text,
  reclamado_susep text,
  reclamado_contato text,
  assunto text not null,
  relato text,
  fase text not null default 'recebido',
  relator_id integer references comite_membros(id),
  revisor_id integer references comite_membros(id),
  resultado text,
  criado_por integer references usuarios(id),
  criado_em timestamptz not null default now()
);
create table if not exists comite_demandas (
  id integer generated always as identity primary key,
  numero text not null unique,
  ano integer not null,
  seq integer not null,
  tipo text not null,
  solicitante text not null,
  assunto text not null,
  descricao text,
  recebida_em text not null,
  prazo text,
  responsavel_id integer references comite_membros(id),
  situacao text not null default 'aberta' check (situacao in ('aberta','analise','concluida','cancelada')),
  parecer text check (parecer in ('favoravel','desfavoravel','orientacao')),
  parecer_texto text,
  concluida_em text,
  criado_por integer references usuarios(id),
  criado_em timestamptz not null default now()
);
create table if not exists comite_reunioes (
  id integer generated always as identity primary key,
  tipo text not null check (tipo in ('ordinaria','extraordinaria')),
  quando text not null,
  local text not null,
  pauta text not null default '[]',
  convidados text,
  situacao text not null default 'convocada' check (situacao in ('convocada','realizada','sem_quorum','cancelada')),
  criado_por integer references usuarios(id),
  criado_em timestamptz not null default now()
);
create table if not exists comite_presencas (
  reuniao_id integer not null references comite_reunioes(id) on delete cascade,
  membro_id integer not null references comite_membros(id) on delete cascade,
  situacao text not null default 'convocado' check (situacao in ('convocado','presente','justificado','ausente')),
  substituindo boolean not null default false,
  primary key (reuniao_id, membro_id)
);
create table if not exists comite_atas (
  id integer generated always as identity primary key,
  numero text not null unique,
  ano integer not null,
  seq integer not null,
  reuniao_id integer not null unique references comite_reunioes(id),
  texto text not null,
  situacao text not null default 'rascunho' check (situacao in ('rascunho','assinatura','assinada')),
  hash text,
  fechada_em timestamptz,
  criado_por integer references usuarios(id),
  criado_em timestamptz not null default now()
);
alter table comite_atas drop constraint if exists comite_atas_situacao_check;
alter table comite_atas add constraint comite_atas_situacao_check check (situacao in ('rascunho','assinatura','assinada','arquivada'));
create table if not exists comite_signatarios (
  ata_id integer not null references comite_atas(id) on delete cascade,
  membro_id integer not null references comite_membros(id),
  nome text not null,
  funcao text not null,
  assinado_em timestamptz,
  hash text,
  ip text,
  aparelho text,
  primary key (ata_id, membro_id)
);
-- Assinatura da ata pelo Autentique (autentique.js): cada ata guarda como foi assinada e o documento lá.
alter table comite_atas add column if not exists assinatura_via text not null default 'portal' check (assinatura_via in ('portal','autentique'));
alter table comite_atas add column if not exists autentique_id text;
alter table comite_atas add column if not exists autentique_teste boolean not null default false;
alter table comite_atas add column if not exists autentique_enviado_em timestamptz;
alter table comite_atas add column if not exists autentique_checado_em timestamptz;
alter table comite_atas add column if not exists autentique_erro text;
alter table comite_atas add column if not exists autentique_arquivo_id integer;
create unique index if not exists comite_atas_autentique_id on comite_atas (autentique_id) where autentique_id is not null;
alter table comite_signatarios add column if not exists autentique_id text;
alter table comite_signatarios add column if not exists email text;
alter table comite_signatarios add column if not exists visto_em timestamptz;
alter table comite_signatarios add column if not exists recusou_em timestamptz;
alter table comite_signatarios add column if not exists recusa_motivo text;
create table if not exists comite_atos (
  id integer generated always as identity primary key,
  processo_id integer references comite_processos(id) on delete cascade,
  demanda_id integer references comite_demandas(id) on delete cascade,
  tipo text not null,
  data text not null,
  texto text,
  dados text,
  autor_id integer references usuarios(id),
  autor_nome text not null,
  criado_em timestamptz not null default now()
);
create table if not exists comite_prazos (
  id integer generated always as identity primary key,
  processo_id integer not null references comite_processos(id) on delete cascade,
  tipo text not null,
  vence text not null,
  membro_id integer references comite_membros(id),
  cumprido_em text
);
create table if not exists comite_impedimentos (
  processo_id integer not null references comite_processos(id) on delete cascade,
  membro_id integer not null references comite_membros(id) on delete cascade,
  motivo text not null,
  registrado_por text not null,
  criado_em timestamptz not null default now(),
  primary key (processo_id, membro_id)
);
create table if not exists comite_convocados (
  processo_id integer not null references comite_processos(id) on delete cascade,
  membro_id integer not null references comite_membros(id) on delete cascade,
  primary key (processo_id, membro_id)
);
create table if not exists comite_documentos (
  id integer generated always as identity primary key,
  processo_id integer references comite_processos(id) on delete cascade,
  demanda_id integer references comite_demandas(id) on delete cascade,
  ata_id integer references comite_atas(id) on delete cascade,
  peca integer not null,
  nome text not null,
  tipo text not null,
  tamanho integer not null,
  sha256 text not null,
  conteudo bytea not null,
  autor_nome text not null,
  criado_em timestamptz not null default now()
);
create table if not exists comite_registro (
  id integer generated always as identity primary key,
  usuario_id integer references usuarios(id) on delete set null,
  nome text not null,
  acao text not null,
  alvo text,
  criado_em timestamptz not null default now()
);
-- Análise dos documentos anexados e votação dos membros nas demandas de filiação.
alter table comite_documentos add column if not exists analise text check (analise in ('ok','pendencia'));
alter table comite_documentos add column if not exists analise_obs text;
alter table comite_documentos add column if not exists analisado_por text;
alter table comite_documentos add column if not exists analisado_em timestamptz;
alter table comite_demandas add column if not exists votacao text not null default 'fechada' check (votacao in ('fechada','aberta','encerrada'));
create table if not exists comite_demanda_votos (
  demanda_id integer not null references comite_demandas(id) on delete cascade,
  membro_id integer not null references comite_membros(id),
  voto text not null check (voto in ('sim','nao','abstencao')),
  comentario text,
  nome text not null,
  funcao text not null,
  votado_em timestamptz not null default now(),
  primary key (demanda_id, membro_id)
);
-- Reunião híbrida: sala do Google Meet e o convite enviado pelo Google Agenda.
alter table comite_reunioes add column if not exists hibrida boolean not null default false;
alter table comite_reunioes add column if not exists meet_link text;
alter table comite_reunioes add column if not exists google_chave text;
alter table comite_reunioes add column if not exists google_em timestamptz;
alter table comite_reunioes add column if not exists google_erro text;
-- CPF ou CNPJ de quem pediu e o retrato dos dados da Receita na hora da consulta.
alter table comite_demandas add column if not exists documento text;
alter table comite_demandas add column if not exists receita text;
-- Cadastro público do corretor (PF ou PJ): dados, documentos, assinatura pelo Autentique e a demanda de filiação que ele gera.
create table if not exists comite_cadastros (
  id integer generated always as identity primary key,
  numero text not null unique,
  ano integer not null,
  seq integer not null,
  token text not null unique,
  tipo text not null check (tipo in ('pf','pj')),
  nome text not null,
  documento text not null,
  email text not null,
  telefone text not null,
  dados text not null,
  situacao text not null default 'rascunho' check (situacao in ('rascunho','enviado','assinatura','no_comite')),
  aceite_em timestamptz,
  finalizado_em timestamptz,
  pacote bytea,
  pacote_hash text,
  autentique_id text,
  autentique_signer text,
  autentique_teste boolean not null default false,
  autentique_enviado_em timestamptz,
  autentique_checado_em timestamptz,
  autentique_erro text,
  visto_em timestamptz,
  assinado_em timestamptz,
  recusou_em timestamptz,
  recusa_motivo text,
  assinado_arquivo bytea,
  demanda_id integer references comite_demandas(id) on delete set null,
  levado_por text,
  criado_em timestamptz not null default now()
);
create unique index if not exists comite_cadastros_autentique on comite_cadastros (autentique_id) where autentique_id is not null;
create index if not exists comite_cadastros_documento on comite_cadastros (documento);
create table if not exists comite_cadastro_arquivos (
  id integer generated always as identity primary key,
  cadastro_id integer not null references comite_cadastros(id) on delete cascade,
  slot text not null,
  nome text not null,
  tipo text not null,
  tamanho integer not null,
  sha256 text not null,
  conteudo bytea not null,
  criado_em timestamptz not null default now()
);
create index if not exists comite_cadastro_arquivos_cadastro on comite_cadastro_arquivos (cadastro_id);
-- Pendência de documentos pedida pela secretaria (o corretor responde pelo link do pedido) e aviso de aprovação.
alter table comite_cadastros add column if not exists pendencia text;
alter table comite_cadastros add column if not exists pendencia_slots text;
alter table comite_cadastros add column if not exists pendencia_em timestamptz;
alter table comite_cadastros add column if not exists pendencia_resolvida_em timestamptz;
alter table comite_cadastros add column if not exists aprovacao_avisada_em timestamptz;
-- E-mails do cadastro do corretor (protocolo, assinatura, análise, pendência, aprovação e recuperação do link).
create table if not exists comite_cadastro_emails (
  id integer generated always as identity primary key,
  cadastro_id integer not null references comite_cadastros(id) on delete cascade,
  tipo text not null,
  para text not null,
  chave text not null unique,
  assunto text,
  status text not null default 'pendente' check (status in ('pendente','enviado','erro','descartado')),
  tentativas integer not null default 0,
  erro text,
  proxima_em timestamptz not null default now(),
  criado_em timestamptz not null default now(),
  enviado_em timestamptz
);
create index if not exists comite_cadastro_emails_cadastro on comite_cadastro_emails (cadastro_id);
-- Liga/desliga e textos editáveis de cada e-mail do cadastro (Comunicação › Filiação). Sem linha = padrão e ligado.
create table if not exists cadastro_comunicacao (
  tipo text primary key,
  ativo boolean not null default true,
  assunto text,
  titulo text,
  intro text,
  atualizado_em timestamptz not null default now()
);
-- Dados da notificação ao denunciado (ofício, data, resumo, quem assina, anexos).
alter table comite_processos add column if not exists notificacao text;
-- Votação: antes desta data e hora ("AAAA-MM-DDTHH:MM", horário de Goiânia) a contagem não aparece para ninguém.
alter table votacoes add column if not exists apurar_em text;
-- Termos de comparecimento e parecer do relator feitos pelos modelos; depois de registrados, não mudam.
create table if not exists comite_pecas (
  id integer generated always as identity primary key,
  processo_id integer not null references comite_processos(id) on delete cascade,
  tipo text not null check (tipo in ('termo','parecer')),
  dados text not null,
  registrado_em timestamptz,
  autor_nome text not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
-- Site do sindicato: o que a Comunicação publica e a cópia das últimas publicações do Instagram.
create table if not exists site_publicacoes (
  id integer generated always as identity primary key,
  titulo text not null,
  texto text not null,
  foto text,
  publicada_em timestamptz,
  autor_nome text not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create table if not exists site_instagram (
  midia text primary key,
  tipo text not null,
  legenda text not null default '',
  link text not null,
  publicada_em timestamptz not null,
  curtidas integer,
  comentarios integer,
  foto text not null,
  atualizado_em timestamptz not null default now()
);
-- Computadores da sede autorizados a abrir os documentos do Comitê (modo "só na sede").
-- O aparelho guarda um selo num cookie; aqui fica só o hash do selo.
create table if not exists comite_aparelhos (
  id integer generated always as identity primary key,
  nome text not null,
  token_hash text not null unique,
  autorizado_por text not null,
  criado_em timestamptz not null default now(),
  ultimo_uso timestamptz,
  revogado_em timestamptz,
  revogado_por text
);
-- Índices das consultas frequentes: filas, apagar evento (cascata) e busca por documento.
create index if not exists emails_participacao on emails (participacao_id);
create index if not exists emails_pendentes on emails (proxima_em) where status = 'pendente';
create index if not exists whats_participacao on whats (participacao_id);
create index if not exists whats_pendentes on whats (proxima_em) where status = 'pendente';
create index if not exists participacoes_cpf on participacoes (cpf);
create index if not exists participacoes_cnpj on participacoes (cnpj) where cnpj is not null;
create index if not exists push_participacao on push_assinaturas (participacao_id) where participacao_id is not null;
create index if not exists comite_documentos_processo on comite_documentos (processo_id) where processo_id is not null;
create index if not exists comite_documentos_demanda on comite_documentos (demanda_id) where demanda_id is not null;
create index if not exists comite_documentos_ata on comite_documentos (ata_id) where ata_id is not null;
-- Uma passada por vez em cada fila de envio, mesmo com várias cópias do portal no ar.
create table if not exists travas (
  nome text primary key,
  dono text not null,
  ate timestamptz not null
);
-- Tentativas por endereço (login e formulários públicos).
create table if not exists limites (
  chave text primary key,
  n integer not null,
  ate timestamptz not null
);
-- ---------- Membros e acessos ----------
-- Quem é a pessoa para o sindicato, até quando entra e se já aceitou o termo de sigilo (terceiros).
alter table usuarios add column if not exists vinculo text not null default 'funcionario';
alter table usuarios add column if not exists organizacao text;
alter table usuarios add column if not exists valido_ate date;
alter table usuarios add column if not exists termo_aceito_em timestamptz;
alter table usuarios add column if not exists ultimo_acesso timestamptz;
-- Um perfil por módulo. Retirar o acesso apaga a linha; o histórico fica em acessos_registro.
create table if not exists acessos (
  usuario_id integer not null references usuarios(id) on delete cascade,
  modulo text not null check (modulo in ('eventos','comunicacao','membros')),
  perfil text not null,
  concedido_por text not null,
  concedido_em timestamptz not null default now(),
  primary key (usuario_id, modulo)
);
-- Link de primeiro acesso (ou de nova senha): uso único, com prazo. Só o hash fica guardado.
create table if not exists convites_acesso (
  token_hash text primary key,
  usuario_id integer not null references usuarios(id) on delete cascade,
  criado_por text not null,
  criado_em timestamptz not null default now(),
  expira timestamptz not null,
  usado_em timestamptz
);
create index if not exists convites_acesso_usuario on convites_acesso (usuario_id);
create table if not exists acessos_registro (
  id integer generated always as identity primary key,
  quando timestamptz not null default now(),
  autor_id integer,
  autor_nome text not null,
  alvo_id integer,
  alvo_nome text,
  acao text not null
);
create index if not exists acessos_registro_alvo on acessos_registro (alvo_id, quando desc);
-- Publicação escrita por quem não publica (agência): espera a aprovação de quem publica.
alter table site_publicacoes add column if not exists para_aprovar boolean not null default false;
-- Passagem única dos acessos antigos (papel e chave da Comunicação) para os perfis por módulo.
insert into acessos (usuario_id, modulo, perfil, concedido_por)
  select id, 'eventos', case papel when 'admin' then 'gestor' else 'portaria' end, 'Passagem para Membros e acessos'
  from usuarios where papel in ('admin','portaria') and not exists (select 1 from config where chave = 'acessos_v1')
  on conflict do nothing;
insert into acessos (usuario_id, modulo, perfil, concedido_por)
  select id, 'comunicacao', 'completo', 'Passagem para Membros e acessos'
  from usuarios where (papel = 'admin' or comunicacao) and not exists (select 1 from config where chave = 'acessos_v1')
  on conflict do nothing;
insert into acessos (usuario_id, modulo, perfil, concedido_por)
  select id, 'membros', 'administrador', 'Passagem para Membros e acessos'
  from usuarios where papel = 'admin' and not exists (select 1 from config where chave = 'acessos_v1')
  on conflict do nothing;
update usuarios set vinculo = 'comite'
  where papel = 'comite' and vinculo = 'funcionario' and not exists (select 1 from config where chave = 'acessos_v1');
insert into config (chave, valor) values ('acessos_v1', '1') on conflict (chave) do nothing;
-- Suporte: chamados abertos por quem usa o portal, com a foto da tela e as informações do sistema.
create table if not exists suporte_chamados (
  id integer generated always as identity primary key,
  numero integer not null unique,
  usuario_id integer references usuarios(id) on delete set null,
  aberto_por_nome text not null,
  titulo text not null,
  descricao text,
  tipo text not null check (tipo in ('erro','duvida','melhoria','acesso','outro')),
  prioridade text not null check (prioridade in ('urgente','alta','normal','baixa')),
  status text not null default 'aberto' check (status in ('aberto','em_andamento','aguardando','resolvido')),
  responsavel_id integer references usuarios(id) on delete set null,
  contexto jsonb not null default '{}'::jsonb,
  aberto_em timestamptz not null default now(),
  prazo_em timestamptz,
  primeira_resposta_em timestamptz,
  resolvido_em timestamptz,
  atualizado_em timestamptz not null default now()
);
create index if not exists suporte_chamados_usuario on suporte_chamados (usuario_id, id desc);
create table if not exists suporte_eventos (
  id integer generated always as identity primary key,
  chamado_id integer not null references suporte_chamados(id) on delete cascade,
  autor_id integer,
  autor_nome text not null,
  tipo text not null check (tipo in ('abertura','comentario','status','prioridade','responsavel')),
  de text,
  para text,
  texto text,
  criado_em timestamptz not null default now()
);
create index if not exists suporte_eventos_chamado on suporte_eventos (chamado_id, id);
create table if not exists suporte_anexos (
  id integer generated always as identity primary key,
  chamado_id integer not null references suporte_chamados(id) on delete cascade,
  evento_id integer references suporte_eventos(id) on delete cascade,
  origem text not null check (origem in ('captura','anexo')),
  nome text not null,
  tipo text not null,
  tamanho integer not null,
  conteudo bytea not null,
  criado_em timestamptz not null default now()
);
create index if not exists suporte_anexos_chamado on suporte_anexos (chamado_id);
-- ---------- Associados ----------
-- A lista que vinha da planilha vira cadastro: contatos, SUSEP, filiação e situação.
-- "status" diz se está ativo, suspenso ou desligado; "ativo" continua valendo "está no quadro" (não desligado).
alter table associados add column if not exists susep text;
alter table associados add column if not exists email text;
alter table associados add column if not exists telefone text;
alter table associados add column if not exists cidade text;
-- Endereço completo (o CEP preenche rua, bairro, cidade e UF).
alter table associados add column if not exists cep text;
alter table associados add column if not exists rua text;
alter table associados add column if not exists numero text;
alter table associados add column if not exists complemento text;
alter table associados add column if not exists bairro text;
alter table associados add column if not exists uf text;
alter table associados add column if not exists filiado_em date;
alter table associados add column if not exists status text not null default 'ativo';
alter table associados add column if not exists status_motivo text;
alter table associados add column if not exists observacoes text;
alter table associados add column if not exists cadastro_id integer references comite_cadastros(id) on delete set null;
alter table associados add column if not exists criado_em timestamptz not null default now();
-- Área do associado: senha própria (criada pelo link de convite) e o código da carteirinha (conferência pública).
alter table associados add column if not exists senha text;
alter table associados add column if not exists ultimo_acesso timestamptz;
alter table associados add column if not exists carteira text not null default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 10));
update associados set status = 'desligado' where not ativo and status = 'ativo';
do $$ begin
  alter table associados add constraint associados_status_check check (status in ('ativo','suspenso','desligado'));
exception when duplicate_object then null; end $$;
create unique index if not exists associados_carteira on associados (carteira);
create table if not exists associados_registro (
  id integer generated always as identity primary key,
  associado_id integer references associados(id) on delete cascade,
  autor_id integer,
  autor_nome text not null,
  acao text not null,
  quando timestamptz not null default now()
);
create index if not exists associados_registro_assoc on associados_registro (associado_id, id desc);
-- Contribuições lançadas e baixadas pelo financeiro (a cobrança automática pelo banco fica para depois).
create table if not exists contribuicoes (
  id integer generated always as identity primary key,
  associado_id integer not null references associados(id) on delete cascade,
  competencia text not null,
  descricao text not null,
  vencimento date not null,
  valor numeric(12,2) not null check (valor > 0),
  situacao text not null default 'aberta' check (situacao in ('aberta','paga','cancelada')),
  pago_em date,
  valor_pago numeric(12,2),
  meio text,
  baixa_por text,
  baixa_em timestamptz,
  motivo text,
  criada_por text not null,
  criada_em timestamptz not null default now()
);
create unique index if not exists contribuicoes_unica on contribuicoes (associado_id, competencia, descricao) where situacao <> 'cancelada';
create index if not exists contribuicoes_abertas on contribuicoes (associado_id, vencimento) where situacao = 'aberta';
-- Formas de lançamento: mensal, anuidade à vista ou parcelada (parcela k de n, ligadas pelo grupo).
-- valor_cheio e desconto mostram o que foi abatido; desconto_pedido é o que espera um gestor aprovar (alçada).
alter table contribuicoes add column if not exists plano text;
alter table contribuicoes add column if not exists parcela integer;
alter table contribuicoes add column if not exists parcelas integer;
alter table contribuicoes add column if not exists grupo text;
alter table contribuicoes add column if not exists valor_cheio numeric(12,2);
alter table contribuicoes add column if not exists desconto numeric(12,2) not null default 0;
alter table contribuicoes add column if not exists desconto_motivo text;
alter table contribuicoes add column if not exists desconto_pedido numeric(12,2);
update contribuicoes set plano = case when length(competencia) = 7 then 'mensal' else 'anual' end where plano is null;
drop index if exists contribuicoes_unica;
create unique index if not exists contribuicoes_unica_parcela on contribuicoes (associado_id, competencia, descricao, coalesce(parcela, 0)) where situacao <> 'cancelada';
create table if not exists contribuicoes_descontos (
  id integer generated always as identity primary key,
  associado_id integer not null references associados(id) on delete cascade,
  contribuicoes integer[] not null,
  valor numeric(12,2) not null check (valor > 0),
  percentual numeric(6,2) not null,
  base numeric(12,2) not null,
  motivo text not null,
  pedido_por_id integer,
  pedido_por text not null,
  pedido_em timestamptz not null default now(),
  situacao text not null default 'pendente' check (situacao in ('pendente','aprovado','recusado','sem_efeito')),
  decidido_por text,
  decidido_em timestamptz,
  resposta text
);
create index if not exists contribuicoes_descontos_pendentes on contribuicoes_descontos (situacao) where situacao = 'pendente';
-- Com direito aos benefícios e ao preço de associado: no quadro, ativo e sem contribuição vencida além da tolerância
-- (dias) que a Diretoria definir em config.associados_pausa_dias. Sem esse número, o atraso aparece mas não pausa nada.
create or replace function associado_com_direitos(p_id integer) returns boolean language sql stable as $f$
  select coalesce((
    select a.ativo and a.status = 'ativo' and (
      not exists (select 1 from config where chave = 'associados_pausa_dias')
      or not exists (select 1 from contribuicoes c where c.associado_id = a.id and c.situacao = 'aberta'
        and c.vencimento < (now() at time zone 'America/Sao_Paulo')::date - (select valor::int from config where chave = 'associados_pausa_dias')))
    from associados a where a.id = p_id), false)
$f$;
create table if not exists associados_documentos (
  id integer generated always as identity primary key,
  associado_id integer not null references associados(id) on delete cascade,
  origem text not null check (origem in ('filiacao','secretaria')),
  nome text not null,
  tipo text not null,
  tamanho integer not null,
  conteudo bytea not null,
  enviado_por text not null,
  criado_em timestamptz not null default now()
);
create index if not exists associados_documentos_assoc on associados_documentos (associado_id);
create table if not exists associados_convites (
  token_hash text primary key,
  associado_id integer not null references associados(id) on delete cascade,
  criado_por text not null,
  expira timestamptz not null,
  usado_em timestamptz
);
create index if not exists associados_convites_assoc on associados_convites (associado_id);
create table if not exists associados_sessoes (
  token_hash text primary key,
  associado_id integer not null references associados(id) on delete cascade,
  expira timestamptz not null
);
-- Benefícios e orientações que o associado lê na área dele; a secretaria escreve e publica.
create table if not exists area_conteudos (
  id integer generated always as identity primary key,
  secao text not null check (secao in ('beneficio','orientacao')),
  categoria text not null,
  titulo text not null,
  resumo text not null,
  para_quem text,
  passos jsonb not null default '[]'::jsonb,
  documentos jsonb not null default '[]'::jsonb,
  contatos text,
  links jsonb not null default '[]'::jsonb,
  aceita_pedido boolean not null default false,
  rotulo_pedido text,
  so_com_direitos boolean not null default true,
  conferir text,
  ordem integer not null default 100,
  publicado boolean not null default false,
  atualizado_por text not null,
  atualizado_em timestamptz not null default now()
);
create table if not exists area_arquivos (
  id integer generated always as identity primary key,
  conteudo_id integer not null references area_conteudos(id) on delete cascade,
  nome text not null,
  tipo text not null,
  tamanho integer not null,
  dados bytea not null,
  enviado_por text not null,
  criado_em timestamptz not null default now()
);
create index if not exists area_arquivos_conteudo on area_arquivos (conteudo_id);
-- Pedidos do associado (autorização do Sesc, agendamento, cadastro em convênio ou outro assunto).
create table if not exists associados_pedidos (
  id integer generated always as identity primary key,
  associado_id integer not null references associados(id) on delete cascade,
  conteudo_id integer references area_conteudos(id) on delete set null,
  assunto text not null,
  texto text,
  status text not null default 'aberto' check (status in ('aberto','andamento','atendido','recusado')),
  resposta text,
  respondido_por text,
  respondido_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists associados_pedidos_status on associados_pedidos (status, id);
create index if not exists associados_pedidos_assoc on associados_pedidos (associado_id, id desc);
create table if not exists associados_pedidos_arquivos (
  id integer generated always as identity primary key,
  pedido_id integer not null references associados_pedidos(id) on delete cascade,
  nome text not null,
  tipo text not null,
  tamanho integer not null,
  dados bytea not null,
  enviado_por text not null,
  criado_em timestamptz not null default now()
);
create index if not exists associados_pedidos_arquivos_pedido on associados_pedidos_arquivos (pedido_id);
${SQL_CONTEUDO_INICIAL}
-- Novo módulo nos acessos. Passagem: quem era gestor de Eventos (e cuidava da lista de associados) vira gestor de Associados.
alter table acessos drop constraint if exists acessos_modulo_check;
alter table acessos add constraint acessos_modulo_check check (modulo in ('eventos','comunicacao','membros','associados'));
insert into acessos (usuario_id, modulo, perfil, concedido_por)
  select usuario_id, 'associados', 'gestor', 'Passagem para o módulo Associados'
  from acessos where modulo = 'eventos' and perfil = 'gestor' and not exists (select 1 from config where chave = 'associados_v1')
  on conflict do nothing;
insert into config (chave, valor) values ('associados_v1', '1') on conflict (chave) do nothing;
`;

let consultar; // (sql, params) => linhas
let transacionar; // (fn) => resultado
let encerrar = async () => {};

// Marca da versão das tabelas: o banco.sql grava, a função confere. Publicar a função antes de
// atualizar o banco daria erro em telas soltas; assim o portal avisa de uma vez.
export const MARCA_ESQUEMA = crypto.createHash('sha256').update(ESQUEMA).digest('hex').slice(0, 16);
async function conferirEsquema(pool) {
  const { rows: [r] } = await pool.query(`select valor from config where chave = 'esquema'`).catch(() => ({ rows: [] }));
  if (r?.valor !== MARCA_ESQUEMA) {
    const e = new Error('O banco está numa versão diferente do portal. Rode o banco.sql desta versão antes de publicar a função.');
    e.status = 503;
    throw e;
  }
}

export async function iniciar() {
  // No Supabase o endereço do banco já vem pronto em SUPABASE_DB_URL.
  const url = process.env.DATABASE_URL || (MODO_FUNCAO ? process.env.SUPABASE_DB_URL : '');
  if (MODO_FUNCAO && !url && !process.env.DADOS) throw new Error('Falta o endereço do banco (SUPABASE_DB_URL ou DATABASE_URL).');
  if (url) {
    const local = /localhost|127\.0\.0\.1|sslmode=disable/.test(url);
    const pool = new pg.Pool({
      connectionString: url,
      // Com o certificado do Supabase em PG_CA, a conexão também confere quem está do outro lado.
      ssl: local ? false : process.env.PG_CA ? { ca: process.env.PG_CA } : { rejectUnauthorized: false },
      max: MODO_FUNCAO ? 3 : 10,
    });
    // Conexão ociosa que cai (manutenção do Supabase) não pode derrubar o portal.
    pool.on('error', (e) => console.error('banco:', e.message));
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
    // Na função, as tabelas são criadas uma vez pela migração, não a cada vez que ela acorda.
    if (!MODO_FUNCAO) await pool.query(ESQUEMA);
    else await conferirEsquema(pool);
    encerrar = () => pool.end();
    return 'postgres';
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const pasta = process.env.DADOS === 'memoria' ? undefined : process.env.DADOS || './dados';
  if (pasta) reservar(pasta);
  const db = new PGlite(pasta);
  consultar = async (sql, params = []) => (await db.query(sql, params)).rows;
  transacionar = (fn) =>
    db.transaction((t) => fn({ q: async (sql, params = []) => (await t.query(sql, params)).rows }));
  await db.exec(ESQUEMA);
  encerrar = () => db.close();
  return pasta ? `pglite (${pasta})` : 'pglite (memória)';
}

export const q = (sql, params) => consultar(sql, params);
export const tx = (fn) => transacionar(fn);
// Numeração em série (CAD-001, peça 3...): dentro da transação, quem vai numerar entra um de cada vez.
// Chamar antes de qualquer outra coisa da transação, para duas nunca ficarem esperando uma pela outra.
export const travarNumeracao = (db) => db.q('select pg_advisory_xact_lock(1, 1)');
// Para os programas de linha de comando fecharem o banco com tudo gravado.
export const fechar = () => encerrar();
