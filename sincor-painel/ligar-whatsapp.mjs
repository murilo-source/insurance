// Liga o painel a uma instância já criada no Evolution:
//   node ligar-whatsapp.mjs https://endereco-do-evolution [nome-da-instancia]
// Pede a chave sem mostrá-la, confere se ela enxerga SÓ essa instância e grava no .env.
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

const [endereco, instancia = 'sincor-eventos'] = process.argv.slice(2);
const sair = (msg) => { console.error(`\n${msg}\nNada foi gravado.`); process.exit(1); };

const base = String(endereco || '').replace(/\/$/, '');
if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base)) sair('Informe o endereço do Evolution começando com https://');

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

const chave = await perguntarEscondido(`Cole a chave da instância "${instancia}" e aperte Enter (ela não aparece na tela): `);
if (!/^[A-Za-z0-9._-]{16,200}$/.test(chave)) sair('Isso não parece uma chave do Evolution.');

let resposta;
try {
  resposta = await fetch(`${base}/instance/fetchInstances`, { headers: { apikey: chave }, signal: AbortSignal.timeout(20_000) });
} catch (e) {
  sair(`Não consegui falar com o Evolution: ${e.message}`);
}
if (resposta.status === 401 || resposta.status === 403) sair('O Evolution recusou essa chave.');
if (!resposta.ok) sair(`O Evolution respondeu ${resposta.status}.`);
const lista = await resposta.json().catch(() => null);
const nomes = (Array.isArray(lista) ? lista : [lista]).map((i) => i?.name || i?.instance?.instanceName).filter(Boolean);
if (nomes.length !== 1 || nomes[0] !== instancia) {
  sair(nomes.length > 1
    ? `Essa chave enxerga ${nomes.length} instâncias: é a chave geral do servidor. Use a chave que aparece no cartão de "${instancia}".`
    : `Essa chave não é a de "${instancia}". Use a chave que aparece no cartão dela.`);
}

const arquivo = new URL('./.env', import.meta.url);
const antes = await readFile(arquivo, 'utf8').catch((e) => { if (e.code === 'ENOENT') return ''; throw e; });
const novas = { EVOLUTION_URL: base, EVOLUTION_API_KEY: chave, EVOLUTION_INSTANCIA: instancia };
const mantidas = antes.split('\n').filter((l) => !Object.keys(novas).some((n) => l.startsWith(`${n}=`)));
while (mantidas.length && !mantidas.at(-1).trim()) mantidas.pop();
await writeFile(arquivo, `${[...mantidas, ...Object.entries(novas).map(([n, v]) => `${n}=${v}`)].join('\n')}\n`, { mode: 0o600 });
await chmod(arquivo, 0o600);
// Tira a chave da área de transferência.
if (process.platform === 'darwin' && process.stdin.isTTY) spawnSync('pbcopy', { input: '' });

console.log(`Pronto: a chave enxerga só "${instancia}" e foi gravada no .env. Reinicie o painel.`);
