// Liga o portal ao Autentique (assinatura eletrônica das atas). Roda no computador de quem cuida do portal.
//   node ligar-autentique.mjs            pede a chave de API (sem mostrá-la), confere a conta e grava no .env
//   node ligar-autentique.mjs status     mostra o que já está ligado, sem mostrar valores
//   node ligar-autentique.mjs webhook    pede o segredo do webhook (opcional) e grava no .env
//   node ligar-autentique.mjs teste      volta para o modo teste (documentos de mentira, sem crédito)
//   node ligar-autentique.mjs producao   libera documentos de verdade (pede confirmação)
// Depois de qualquer mudança, reinicie o portal. Passo a passo completo: docs/AUTENTIQUE.md
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

const arquivo = process.env.ARQUIVO_ENV ? new URL(`file://${process.env.ARQUIVO_ENV}`) : new URL('./.env', import.meta.url);
const [comando = 'ligar'] = process.argv.slice(2);
const sair = (msg) => { console.error(`\n${msg}\nNada foi gravado.`); process.exit(1); };

function perguntar(pergunta, { escondido = false } = {}) {
  const saida = escondido ? new Writable({ write: (_p, _c, feito) => feito() }) : process.stdout;
  const rl = createInterface({ input: process.stdin, output: saida, terminal: Boolean(process.stdin.isTTY) });
  process.stdout.write(pergunta);
  return new Promise((resolve) => {
    let respondeu = false;
    rl.question('', (v) => { respondeu = true; rl.close(); if (escondido) process.stdout.write('\n'); resolve(v.trim()); });
    rl.on('close', () => { if (!respondeu) resolve(''); });
  });
}
const ler = () => readFile(arquivo, 'utf8').catch((e) => { if (e.code === 'ENOENT') return ''; throw e; });
async function gravar(novas) {
  const mantidas = (await ler()).split('\n').filter((l) => !Object.keys(novas).some((n) => l.startsWith(`${n}=`)));
  while (mantidas.length && !mantidas.at(-1).trim()) mantidas.pop();
  await writeFile(arquivo, `${[...mantidas, ...Object.entries(novas).map(([n, v]) => `${n}=${v}`)].join('\n')}\n`, { mode: 0o600 });
  await chmod(arquivo, 0o600);
}
const limparAreaDeTransferencia = () => { if (process.platform === 'darwin' && process.stdin.isTTY) spawnSync('pbcopy', { input: '' }); };
const tem = (texto, nome) => new RegExp(`^${nome}=\\S`, 'm').test(texto);

if (comando === 'status') {
  const env = await ler();
  const sandbox = /^AUTENTIQUE_SANDBOX=(\S*)/m.exec(env)?.[1];
  console.log(`Chave do Autentique:   ${tem(env, 'AUTENTIQUE_TOKEN') ? 'gravada' : 'NÃO gravada'}`);
  console.log(`Modo:                  ${sandbox === '0' ? 'PRODUÇÃO (documentos de verdade)' : 'teste (documentos de mentira)'}`);
  console.log(`Segredo do webhook:    ${tem(env, 'AUTENTIQUE_WEBHOOK_SECRET') ? 'gravado' : 'não gravado (opcional)'}`);
} else if (comando === 'teste') {
  await gravar({ AUTENTIQUE_SANDBOX: '1' });
  console.log('Modo teste: os documentos saem como teste, não gastam crédito e não valem como assinatura. Reinicie o portal.');
} else if (comando === 'producao') {
  if (!tem(await ler(), 'AUTENTIQUE_TOKEN')) sair('Grave primeiro a chave: node ligar-autentique.mjs');
  const resposta = await perguntar('As atas passam a sair de verdade, com valor de assinatura e gasto de crédito. Digite PRODUCAO para confirmar: ');
  if (resposta !== 'PRODUCAO') sair('Não confirmado.');
  await gravar({ AUTENTIQUE_SANDBOX: '0' });
  console.log('Modo produção ligado. Reinicie o portal.');
} else if (comando === 'webhook') {
  const segredo = await perguntar('Cole o segredo do webhook e aperte Enter (ele não aparece na tela): ', { escondido: true });
  if (segredo.length < 16 || /\s/.test(segredo)) sair('Isso não parece o segredo do webhook.');
  await gravar({ AUTENTIQUE_WEBHOOK_SECRET: segredo });
  limparAreaDeTransferencia();
  console.log('Segredo gravado. O endereço a cadastrar no Autentique é  <endereço do portal>/api/autentique/webhook  (eventos: signature.accepted, signature.rejected, document.finished). Reinicie o portal.');
} else if (comando === 'ligar') {
  const chave = await perguntar('Cole a chave de API do Autentique e aperte Enter (ela não aparece na tela): ', { escondido: true });
  if (chave.length < 20 || /\s/.test(chave)) sair('Isso não parece a chave de API do Autentique.');
  process.env.AUTENTIQUE_TOKEN = chave;
  const { testar } = await import('./autentique.js');
  let conta;
  try { conta = await testar(); } catch (e) { sair(e.message); }
  const env = await ler();
  // Por segurança, quem liga pela primeira vez fica em modo teste. Se já escolheu o modo, ele é mantido.
  await gravar({ AUTENTIQUE_TOKEN: chave, AUTENTIQUE_SANDBOX: /^AUTENTIQUE_SANDBOX=0$/m.test(env) ? '0' : '1' });
  limparAreaDeTransferencia();
  console.log(`Pronto: a chave é da conta ${conta.name} (${conta.email}). Modo atual: ${/^AUTENTIQUE_SANDBOX=0$/m.test(env) ? 'produção' : 'teste'}. Reinicie o portal.`);
} else {
  sair('Comando desconhecido. Use: ligar (padrão), status, webhook, teste ou producao.');
}
