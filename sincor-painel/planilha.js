// Lê a planilha de associados (.xlsx ou .csv) e devolve a lista de documentos válidos.
import { readSheet } from 'read-excel-file/node';
import { soDigitos, cpfValido, cnpjValido } from './validar.js';

function lerCsv(buffer) {
  let texto = buffer.toString('utf8');
  if (texto.includes('�')) texto = buffer.toString('latin1');
  texto = texto.replace(/^﻿/, '');
  const primeira = texto.split(/\r?\n/, 1)[0] || '';
  const sep = (primeira.match(/;/g) || []).length >= (primeira.match(/,/g) || []).length ? ';' : ',';
  const linhas = [];
  let linha = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ''; }
    else if (c === '\n') { linha.push(campo); linhas.push(linha); linha = []; campo = ''; }
    else if (c !== '\r') campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

// O Excel costuma comer os zeros à esquerda de CPF/CNPJ guardados como número.
function normalizarDocumento(valor) {
  let d = soDigitos(valor);
  if (!d) return null;
  if (d.length <= 11) {
    d = d.padStart(11, '0');
    return cpfValido(d) ? d : null;
  }
  if (d.length <= 14) {
    d = d.padStart(14, '0');
    return cnpjValido(d) ? d : null;
  }
  return null;
}

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export async function lerAssociados(buffer, nomeArquivo = '') {
  const ehCsv = /\.(csv|txt)$/i.test(nomeArquivo) || buffer.subarray(0, 2).toString('latin1') !== 'PK';
  const linhas = ehCsv ? lerCsv(buffer) : await readSheet(buffer);
  if (!linhas.length) return { associados: [], ignoradas: 0, total: 0 };

  // Procura a linha de cabeçalho nas primeiras linhas.
  let inicio = 0;
  let colDocs = [];
  let colNome = -1;
  let colTipo = -1;
  for (let i = 0; i < Math.min(linhas.length, 10); i++) {
    const cab = linhas[i].map(semAcento);
    const docs = cab.map((c, j) => (/cpf|cnpj|documento/.test(c) ? j : -1)).filter((j) => j >= 0);
    if (docs.length) {
      colDocs = docs;
      colNome = cab.findIndex((c) => /nome|razao/.test(c));
      colTipo = cab.findIndex((c) => /tipo|categoria/.test(c));
      inicio = i + 1;
      break;
    }
  }

  const vistos = new Map();
  let ignoradas = 0;
  let total = 0;
  for (const linha of linhas.slice(inicio)) {
    if (!linha || linha.every((c) => c === null || String(c).trim() === '')) continue;
    total++;
    const candidatas = colDocs.length ? colDocs.map((j) => linha[j]) : linha;
    const docs = [...new Set(candidatas.map(normalizarDocumento).filter(Boolean))];
    if (!docs.length) { ignoradas++; continue; }
    let nome = colNome >= 0 ? linha[colNome] : null;
    if (!nome) {
      // Sem coluna de nome identificada: pega o texto mais longo da linha.
      nome = linha
        .filter((c) => typeof c === 'string' && /[a-zA-ZÀ-ú]{3}/.test(c))
        .sort((a, b) => b.length - a.length)[0];
    }
    nome = String(nome || 'Sem nome').trim().slice(0, 200);
    const tipoBruto = colTipo >= 0 ? semAcento(linha[colTipo]) : '';
    for (const documento of docs) {
      const tipo = /parceir/.test(tipoBruto) ? 'parceiro' : 'corretor';
      vistos.set(documento, { documento, nome, tipo });
    }
  }
  return { associados: [...vistos.values()], ignoradas, total };
}
