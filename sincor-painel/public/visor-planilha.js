// Lê o Excel fora da tela principal (worker) e devolve só texto: nada do arquivo vira código na página.
importScripts('/vendor/leitor/xlsx/xlsx.full.min.js');

const LINHAS = 1500;
const COLUNAS = 60;

// Números no padrão brasileiro (1.234,56). Datas e formatos com ponto ou vírgula escritos à mão ficam como estão.
function mostrado(celula) {
  if (celula.t === 'b') return celula.v ? 'VERDADEIRO' : 'FALSO';
  const texto = String(celula.w ?? celula.v ?? '');
  if (celula.t !== 'n') return texto;
  const formato = String(celula.z ?? 'General');
  if (XLSX.SSF.is_date(formato) || /\\|"[^"]*[.,][^"]*"/.test(formato)) return texto;
  return texto.replace(/[.,]/g, (p) => (p === '.' ? ',' : '.'));
}

function lerAba(nome, folha) {
  const vazia = { nome, linhas: [], larguras: [], unioes: [], primeiraLinha: 0, primeiraColuna: 0, cortada: false };
  if (!folha?.['!ref']) return vazia;
  const area = XLSX.utils.decode_range(folha['!ref']);
  const inteira = XLSX.utils.decode_range(folha['!fullref'] || folha['!ref']);
  const ultimaLinha = Math.min(area.e.r, area.s.r + LINHAS - 1);
  const ultimaColuna = Math.min(area.e.c, area.s.c + COLUNAS - 1);
  const linhas = [];
  let comTexto = 0;
  let colunasComTexto = 0;
  for (let r = area.s.r; r <= ultimaLinha; r++) {
    const linha = [];
    for (let c = area.s.c; c <= ultimaColuna; c++) {
      const celula = folha[XLSX.utils.encode_cell({ r, c })];
      const texto = celula ? mostrado(celula) : '';
      linha.push(texto ? [texto, celula.t === 'n' ? 1 : 0] : null);
      if (texto) { comTexto = linhas.length + 1; colunasComTexto = Math.max(colunasComTexto, c - area.s.c + 1); }
    }
    linhas.push(linha);
  }
  if (!comTexto) return vazia;
  linhas.length = comTexto;
  const unidas = new Set((folha['!merges'] || []).filter((m) => m.e.c > m.s.c).map((m) => `${m.s.r - area.s.r}:${m.s.c - area.s.c}`));
  // Cada coluna fica com a largura do arquivo, alargada quando uma data ou um número não caberia.
  const larguras = Array.from({ length: colunasComTexto }, (_, i) => {
    const c = folha['!cols']?.[area.s.c + i];
    const doArquivo = c?.wpx || (c?.wch ? c.wch * 7 + 10 : 64);
    let maior = 0;
    for (let l = 0; l < comTexto; l++) if (linhas[l][i] && !unidas.has(`${l}:${i}`)) maior = Math.max(maior, linhas[l][i][0].length);
    return Math.round(Math.min(420, Math.max(48, doArquivo, Math.min(280, maior * 8.5 + 22))));
  });
  const unioes = (folha['!merges'] || [])
    .map((m) => ({ l: m.s.r - area.s.r, c: m.s.c - area.s.c, altura: m.e.r - m.s.r + 1, largura: m.e.c - m.s.c + 1 }))
    .filter((m) => m.l >= 0 && m.c >= 0 && m.l < comTexto && m.c < colunasComTexto)
    .map((m) => ({ ...m, altura: Math.min(m.altura, comTexto - m.l), largura: Math.min(m.largura, colunasComTexto - m.c) }));
  const cortada = inteira.e.r > ultimaLinha || area.e.c > ultimaColuna;
  return { nome, linhas: linhas.map((l) => l.slice(0, colunasComTexto)), larguras, unioes, primeiraLinha: area.s.r, primeiraColuna: area.s.c, cortada };
}

onmessage = ({ data }) => {
  try {
    const livro = XLSX.read(data, { type: 'array', sheetRows: LINHAS + 1, cellNF: true, cellStyles: true, dateNF: 'dd/mm/yyyy' });
    postMessage({ abas: livro.SheetNames.map((nome) => lerAba(nome, livro.Sheets[nome])) });
  } catch (e) {
    postMessage({ erro: /password|encrypt/i.test(String(e?.message)) ? 'A planilha tem senha. Baixe o arquivo para abrir.' : 'A planilha parece estar com defeito.' });
  }
};
