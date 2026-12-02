// Cópia de segurança do banco em um arquivo, e restauração em um banco vazio.
//   npm run backup                      grava backups/sincor-AAAA-MM-DD-HHMM.json.gz
//   npm run restaurar -- <arquivo>      carrega o arquivo em um banco novo
// Com o banco local (pasta dados/), pare o painel antes. O arquivo tem dados pessoais e senhas
// embaralhadas, e os processos sigilosos do Comitê de Ética: guarde em local protegido. Antes do lacre de uma votação ele também guarda o vínculo
// entre eleitor e cédula: apague essas cópias depois de lacrar.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iniciar, q, tx } from './db.js';

// Na ordem em que podem ser recriadas (quem é referenciado vem antes). Sessões ficam de fora.
const TABELAS = ['config', 'usuarios', 'associados', 'parceiros', 'eventos', 'participacoes', 'transferencias', 'sorteios',
  'votacoes', 'vot_categorias', 'vot_candidatos', 'vot_eleitores', 'vot_cedulas', 'vot_votos', 'vot_contestacoes',
  'push_assinaturas', 'emails', 'materiais', 'whats', 'avisos_enviados',
  'palestras', 'avaliacoes', 'lancamentos', 'visitas', 'exclusoes',
  'comite_membros', 'comite_processos', 'comite_demandas', 'comite_reunioes', 'comite_presencas', 'comite_atas', 'comite_signatarios',
  'comite_atos', 'comite_demanda_votos', 'comite_prazos', 'comite_impedimentos', 'comite_convocados', 'comite_pecas', 'comite_documentos', 'comite_cadastros', 'comite_cadastro_arquivos', 'comite_cadastro_emails', 'cadastro_comunicacao', 'comite_registro'];
const SEM_NUMERO = ['config', 'vot_cedulas', 'vot_votos', 'comite_presencas', 'comite_signatarios', 'comite_impedimentos', 'comite_convocados', 'comite_demanda_votos']; // tabelas sem coluna "id" automática

export async function exportar() {
  const tabelas = {};
  for (const t of TABELAS) {
    const [r] = await q(`select coalesce(json_agg(x), '[]'::json) as linhas from ${t} x`);
    tabelas[t] = r.linhas;
  }
  const [v] = await q('select count(*)::int as n from vot_cedulas where eleitor_id is not null');
  return { feito_em: new Date().toISOString(), votos_nao_lacrados: v.n, tabelas };
}

export async function importar(copia) {
  for (const t of ['usuarios', 'eventos', 'associados', 'votacoes', 'visitas']) {
    const [r] = await q(`select count(*)::int as n from ${t}`);
    if (r.n) throw new Error('O banco de destino não está vazio. Restaure apenas em um banco novo.');
  }
  await tx(async (db) => {
    await db.q('delete from parceiros');
    await db.q('delete from config');
    await db.q('delete from comite_membros');
    for (const t of TABELAS) {
      const linhas = copia.tabelas[t] || [];
      for (let i = 0; i < linhas.length; i += 200) {
        await db.q(
          `insert into ${t} ${SEM_NUMERO.includes(t) ? '' : 'overriding system value'} select * from json_populate_recordset(null::${t}, $1::json)`,
          [JSON.stringify(linhas.slice(i, i + 200))],
        );
      }
      if (!SEM_NUMERO.includes(t) && linhas.length) {
        await db.q(`select setval(pg_get_serial_sequence('${t}', 'id'), (select max(id) from ${t}))`);
      }
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [acao, arquivo] = process.argv.slice(2);
  await iniciar();
  if (acao === 'restaurar') {
    if (!arquivo) throw new Error('Informe o arquivo: npm run restaurar -- backups/arquivo.json.gz');
    await importar(JSON.parse(gunzipSync(await readFile(arquivo)).toString('utf8')));
    console.log('Cópia restaurada.');
  } else {
    const copia = await exportar();
    const agora = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
      .format(new Date()).replace(' ', '-').replace(':', '');
    await mkdir('backups', { recursive: true });
    const destino = path.join('backups', `sincor-${agora}.json.gz`);
    await writeFile(destino, gzipSync(JSON.stringify(copia)), { mode: 0o600 });
    console.log(`Cópia gravada em ${destino}`);
    if (copia.votos_nao_lacrados) console.log('Atenção: há votação não lacrada nesta cópia. Apague o arquivo depois do lacre.');
  }
  process.exit(0);
}
