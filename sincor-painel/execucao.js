// Onde o portal está rodando. Num computador ou servidor ele fica ligado o tempo todo;
// no Supabase ele é uma função que só vive enquanto atende um pedido.
export const MODO_FUNCAO = globalThis.PORTAL_FUNCAO === true || process.env.PORTAL_MODO === 'funcao';

// Trabalho que continua depois de a resposta sair. Sem avisar o Supabase, a função seria desligada no meio.
export function emSegundoPlano(promessa) {
  globalThis.EdgeRuntime?.waitUntil?.(promessa);
  return promessa;
}

// Quantos envios cada passada faz. A função tem pouco tempo de processamento por pedido
// (2 segundos no Supabase), então manda poucos de cada vez e volta logo.
export const lote = (nome, normal, naFuncao) => Number(process.env[nome]) || (MODO_FUNCAO ? naFuncao : normal);

// Cada certificado custa cerca de um décimo de segundo de processamento. Na função, o arquivo com
// todos sai em partes e o e-mail com anexo sai poucos por vez. Zero = sem dividir.
export const CERTIFICADOS_POR_PARTE = lote('CERTIFICADOS_POR_PARTE', 0, 250);
export const ANEXOS_POR_PASSADA = lote('ANEXOS_POR_PASSADA', Infinity, 4);
