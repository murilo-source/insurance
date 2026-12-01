// Liga o portal ao script da agenda (google-agenda/Codigo.gs) já publicado como app da Web:
//   node ligar-agenda.mjs https://script.google.com/macros/s/…/exec
// Pede a chave sem mostrá-la, confere qual conta Google responde e grava no .env.
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { pedirAgenda } from './agenda-google.js';

const [endereco] = process.argv.slice(2);
const sair = (msg) => { console.error(`\n${msg}\nNada foi gravado.`); process.exit(1); };
if (!/^https:\/\/script\.google\.com\/[^\s]+\/exec$/.test(String(endereco || ''))) sair('Informe o endereço do app da Web, que começa com https://script.google.com/ e termina em /exec');

function perguntarEscondido(pergunta) {
  const mudo = new Writable({ write: (_p, _c, feito) => feito() });
  const rl = createInterface({ input: process.stdin, output: mudo, terminal: Boolean(process.stdin.isTTY) });
  process.stdout.write(pergunta);
  return new Promise((resolve) => {
    let respondeu = false;
    rl.question('', (v) => { respondeu = true; rl.close(); process.stdout.write('\n'); resolve(v.trim()); });
    rl.on('close', () => { if (!respondeu) resolve(''); });
  });
}

const chave = await perguntarEscondido('Cole a chave criada pelo script e aperte Enter (ela não aparece na tela): ');
if (!/^[A-Za-z0-9]{32,128}$/.test(chave)) sair('Isso não parece a chave do script.');

let teste;
try {
  teste = await pedirAgenda({ acao: 'testar' }, { url: endereco, chave });
} catch (e) {
  sair(e.message);
}

const arquivo = new URL('./.env', import.meta.url);
const antes = await readFile(arquivo, 'utf8').catch((e) => { if (e.code === 'ENOENT') return ''; throw e; });
const novas = { GOOGLE_AGENDA_URL: endereco, GOOGLE_AGENDA_CHAVE: chave };
const mantidas = antes.split('\n').filter((l) => !Object.keys(novas).some((n) => l.startsWith(`${n}=`)));
while (mantidas.length && !mantidas.at(-1).trim()) mantidas.pop();
await writeFile(arquivo, `${[...mantidas, ...Object.entries(novas).map(([n, v]) => `${n}=${v}`)].join('\n')}\n`, { mode: 0o600 });
await chmod(arquivo, 0o600);
// Tira a chave da área de transferência.
if (process.platform === 'darwin' && process.stdin.isTTY) spawnSync('pbcopy', { input: '' });

console.log(`Pronto: os convites sairão pela conta ${teste.conta}. Reinicie o portal.`);
