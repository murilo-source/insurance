// Troca a senha de um usuário quando ela se perde. Só para quem cuida do computador do portal.
//   npm run senha                       pergunta o e-mail e a senha nova (que não aparece na tela)
//   npm run senha -- pessoa@exemplo.com
// Com o banco local (pasta dados/), desligue o portal antes: o banco aceita um programa por vez.
import net from 'node:net';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { iniciar, q, fechar } from './db.js';
import { hashSenha } from './senhas.js';

let escondido = false;
const saida = new Writable({ write: (pedaco, codificacao, feito) => { if (!escondido) process.stdout.write(pedaco, codificacao); feito(); } });
const rl = createInterface({ input: process.stdin, output: saida, terminal: Boolean(process.stdin.isTTY) });
const linhas = rl[Symbol.asyncIterator]();
async function perguntar(pergunta, { segredo = false } = {}) {
  process.stdout.write(pergunta);
  escondido = segredo;
  const { value = '' } = await linhas.next();
  escondido = false;
  if (segredo) process.stdout.write('\n');
  return value;
}

let aberto = false;
async function sair(mensagem, codigo = 1) {
  console.log(`\n${mensagem}`);
  rl.close();
  if (aberto) await fechar();
  process.exit(codigo);
}

const ocupada = (porta) => new Promise((resolve) => {
  const teste = net.connect({ port: porta, host: 'localhost' });
  teste.once('connect', () => { teste.destroy(); resolve(true); });
  teste.once('error', () => resolve(false));
});
if (!process.env.DATABASE_URL && await ocupada(Number(process.env.PORT) || 3000)) {
  await sair('O portal está ligado. Desligue-o antes e rode de novo. Nada foi alterado.');
}

await iniciar().catch((e) => sair(`${e.message} Nada foi alterado.`));
aberto = true;
const email = (process.argv[2] || await perguntar('E-mail do usuário: ')).trim().toLowerCase();
const [usuario] = await q('select id, nome, ativo from usuarios where email = $1', [email]);
if (!usuario) await sair(`Não há usuário com o e-mail ${email}. Nada foi alterado.`);
console.log(`Trocando a senha de ${usuario.nome} (${email}).`);
const nova = await perguntar('Senha nova, com 8 caracteres ou mais (não aparece na tela): ', { segredo: true });
if (nova.length < 8) await sair('A senha precisa de pelo menos 8 caracteres. Nada foi alterado.');
if (nova !== await perguntar('Repita a senha nova: ', { segredo: true })) await sair('As duas não são iguais. Nada foi alterado.');

// Membro do Comitê assina com a senha: como outra pessoa pode ter rodado isto, ele cria outra ao entrar.
const [membro] = await q('select 1 as ok from comite_membros where usuario_id = $1 and ativo', [usuario.id]);
await q('update usuarios set senha = $2, trocar_senha = $3 where id = $1', [usuario.id, hashSenha(nova), Boolean(membro)]);
await q('delete from sessoes where usuario_id = $1', [usuario.id]);
if (membro) await q('insert into comite_registro (nome, acao, alvo) values ($1,$2,$3)', ['Servidor', 'redefiniu a senha fora do portal', usuario.nome]);
await sair([
  'Senha trocada.',
  membro ? 'Por ser membro do Comitê, o portal vai pedir mais uma senha nova no próximo acesso.' : null,
  usuario.ativo ? null : 'Atenção: este usuário está desativado e não consegue entrar.',
].filter(Boolean).join(' '), 0);
