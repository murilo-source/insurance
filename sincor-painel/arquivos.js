// Arquivos que o portal lê enquanto roda (páginas com prévia, logotipos, versão).
// No computador vêm da pasta; no Supabase este arquivo é trocado na montagem por um com tudo embutido.
import { readFile } from 'node:fs/promises';

export const lerArquivo = (caminho, codificacao) => readFile(new URL(`./${caminho}`, import.meta.url), codificacao);
