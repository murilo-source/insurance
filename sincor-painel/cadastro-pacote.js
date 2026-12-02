// Cadastro público do corretor (PF ou PJ): o que ele informa, os documentos obrigatórios e o pacote de formulários
// já preenchidos que segue para assinatura eletrônica.
import { Erro, texto, soDigitos, cpfValido, cnpjValido } from './validar.js';
import { folhasDoComite } from './comite-folha.js';
import { dataLonga, dataCurta } from './comite-regras.js';

export const TIPOS = { pf: 'Pessoa física', pj: 'Pessoa jurídica' };

// Os textos oficiais da proposta de admissão e do termo do seguro de vida em grupo ainda não chegaram
// (os modelos .doc do sindicato saíram do ar). Enquanto estiverem em false, o pacote leva um texto provisório,
// avisado no próprio papel. Para trocar: coloque o texto oficial em PROPOSTA/VIDA abaixo e vire a chave.
export const MODELOS_OFICIAIS = { proposta: false, vida: false };
const AVISO_PROVISORIO = 'Texto provisório, montado antes do modelo oficial do SINCOR-GO. Será substituído pelo modelo oficial.';

const FOTO = ['jpg', 'png'];
const DOCUMENTO = ['pdf', 'jpg', 'png'];
export const FORMATOS = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
export const MAXIMO_ARQUIVO = 8 * 1024 * 1024;

// Documentos obrigatórios (lista do sindicato). Cônjuge e filhos só entram quando o corretor os inclui.
export function documentosExigidos(tipo, dados = {}) {
  const t = (chave, grupo, nome, ajuda, extra = {}) => ({ chave, grupo, nome, ajuda, formatos: DOCUMENTO, max: 1, ...extra });
  const lista = [];
  if (tipo === 'pj') lista.push(t('contrato_social', 'Empresa', 'Contrato social consolidado', 'Cópia do contrato social com todas as alterações.', { max: 3 }));
  const quem = tipo === 'pj' ? 'Sócio titular' : 'Titular';
  // RG e CPF, ou a CNH sozinha (vale como os dois): quem marca a CNH não manda o mesmo documento duas vezes.
  const identidade = (pessoa, grupo, cnh) => (cnh
    ? [t(`${pessoa}_cnh`, grupo, 'CNH', 'Frente e verso, em um só arquivo. Vale como RG e CPF.', { identidade: pessoa })]
    : [t(`${pessoa}_rg`, grupo, 'RG', 'Frente e verso, em um só arquivo.', { identidade: pessoa }),
      t(`${pessoa}_cpf`, grupo, 'CPF', 'Cópia do CPF. Se for a CNH, marque “Meu documento é a CNH” acima.', { identidade: pessoa })]);
  lista.push(
    ...identidade('titular', quem, dados.titular_cnh),
    t('titular_endereco', quem, 'Comprovante de endereço', 'Conta de luz, água ou telefone dos últimos 3 meses.'),
    t('titular_foto', quem, 'Foto 3x4', 'Fundo branco, rosto centralizado. Anexe ou tire agora.', { formatos: FOTO, foto: true }),
  );
  if (tipo === 'pj') lista.push(t('rt_foto', 'Responsável técnico', 'Foto 3x4', 'Fundo branco, rosto centralizado. Anexe ou tire agora.', { formatos: FOTO, foto: true }));
  if (dados.tem_conjuge) {
    lista.push(
      ...identidade('conjuge', 'Cônjuge', dados.conjuge_cnh),
      t('conjuge_certidao', 'Cônjuge', 'Certidão de casamento', 'Cópia da certidão.'),
    );
  }
  if (dados.tem_filhos) lista.push(t('filhos', 'Filhos', 'RG, CPF ou certidão de nascimento', 'Um documento de cada filho (RG, CPF ou certidão).', { max: 12 }));
  return lista;
}

const sim = (v) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1;

// Valida o que o corretor preencheu e devolve os dados limpos (e as colunas de busca).
export function validarDados(tipo, b = {}) {
  if (!TIPOS[tipo]) throw new Erro(422, 'Escolha entre pessoa física e pessoa jurídica.');
  const pj = tipo === 'pj';
  const nome = texto(b.nome, 160);
  if (nome.length < 5 || (!pj && !nome.includes(' '))) throw new Erro(422, pj ? 'Informe a razão social.' : 'Informe o nome completo.');
  const documento = soDigitos(b.documento);
  if (pj ? !cnpjValido(documento) : !cpfValido(documento)) throw new Erro(422, pj ? 'CNPJ inválido.' : 'CPF inválido.');
  const email = texto(b.email, 160).toLowerCase();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(email)) throw new Erro(422, 'Informe um e-mail válido: é por ele que vem o pedido de assinatura.');
  const telefone = soDigitos(b.telefone);
  if (telefone.length < 10 || telefone.length > 11) throw new Erro(422, 'Informe o celular com DDD.');
  const susep = texto(b.susep, 40);
  if (susep.length < 3) throw new Erro(422, 'Informe o número do registro na SUSEP.');
  // Rua, número, complemento e bairro vêm em campos separados e formam o endereço da ficha.
  const separado = b.rua !== undefined;
  const partes = separado ? { rua: texto(b.rua, 120), numero: texto(b.numero, 20), complemento: texto(b.complemento, 80), bairro: texto(b.bairro, 80) } : {};
  if (separado) {
    if (partes.rua.length < 3) throw new Erro(422, 'Informe a rua.');
    if (!partes.numero) throw new Erro(422, 'Informe o número do endereço (ou S/N, se não tiver).');
  }
  const endereco = separado ? [partes.rua, partes.numero, partes.complemento, partes.bairro].filter(Boolean).join(', ') : texto(b.endereco, 200);
  const cidade = texto(b.cidade, 80);
  const uf = texto(b.uf, 2).toUpperCase();
  if (endereco.length < 5 || cidade.length < 2 || !/^[A-Z]{2}$/.test(uf)) throw new Erro(422, 'Informe o endereço completo, com cidade e UF.');
  const dados = {
    susep, endereco, ...partes, cidade, uf, cep: soDigitos(b.cep).slice(0, 8),
    tem_conjuge: sim(b.tem_conjuge), tem_filhos: sim(b.tem_filhos), titular_cnh: sim(b.titular_cnh), conjuge_cnh: sim(b.conjuge_cnh),
  };
  if (dados.tem_conjuge) {
    dados.conjuge_nome = texto(b.conjuge_nome, 120);
    if (dados.conjuge_nome.length < 5) throw new Erro(422, 'Informe o nome do cônjuge.');
  }
  if (dados.tem_filhos) {
    dados.filhos_nomes = texto(b.filhos_nomes, 400);
    if (dados.filhos_nomes.length < 3) throw new Erro(422, 'Informe o nome dos filhos.');
  }
  if (pj) {
    dados.nome_fantasia = texto(b.nome_fantasia, 160);
    dados.titular_nome = texto(b.titular_nome, 120);
    dados.titular_cpf = soDigitos(b.titular_cpf);
    dados.rt_nome = texto(b.rt_nome, 120);
    dados.rt_cpf = soDigitos(b.rt_cpf);
    dados.rt_susep = texto(b.rt_susep, 40);
    if (dados.titular_nome.length < 5) throw new Erro(422, 'Informe o nome do sócio titular.');
    if (!cpfValido(dados.titular_cpf)) throw new Erro(422, 'CPF do sócio titular inválido.');
    if (dados.rt_nome.length < 5) throw new Erro(422, 'Informe o nome do responsável técnico.');
    if (!cpfValido(dados.rt_cpf)) throw new Erro(422, 'CPF do responsável técnico inválido.');
    // Demais sócios: corretora pode ter vários. Só nome e CPF de cada um.
    const lista = (Array.isArray(b.socios) ? b.socios : []).map((x) => ({ nome: texto(x?.nome, 120), cpf: soDigitos(x?.cpf) })).filter((x) => x.nome || x.cpf);
    if (lista.length > 30) throw new Erro(422, 'Informe no máximo 30 sócios.');
    const vistos = new Set([dados.titular_cpf]);
    for (const x of lista) {
      if (x.nome.length < 5) throw new Erro(422, 'Informe o nome completo de cada sócio.');
      if (!cpfValido(x.cpf)) throw new Erro(422, `CPF inválido para o sócio ${x.nome}.`);
      if (vistos.has(x.cpf)) throw new Erro(422, `O CPF de ${x.nome} aparece repetido nos sócios.`);
      vistos.add(x.cpf);
    }
    dados.socios = lista;
  } else {
    const nasc = texto(b.nascimento, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nasc) || Number.isNaN(Date.parse(`${nasc}T12:00:00Z`)) || nasc > new Date().toISOString().slice(0, 10) || nasc < '1900-01-01') throw new Erro(422, 'Informe a data de nascimento.');
    dados.nascimento = nasc;
    dados.rg = texto(b.rg, 30);
    if (dados.rg.length < 4) throw new Erro(422, 'Informe o número do RG.');
  }
  return { nome, documento, email, telefone, dados };
}

// ---------- O pacote para assinatura ----------
const cpfFmt = (v) => (v?.length === 11 ? `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6, 9)}-${v.slice(9)}` : v || '');
const cnpjFmt = (v) => (v?.length === 14 ? `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8, 12)}-${v.slice(12)}` : v || '');
const docFmt = (v) => (v?.length === 14 ? cnpjFmt(v) : cpfFmt(v));
const telFmt = (v) => (v?.length === 11 ? `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}` : v?.length === 10 ? `(${v.slice(0, 2)}) ${v.slice(2, 6)}-${v.slice(6)}` : v || '');

const campo = (f, rotulo, valor) => f.paragrafo(valor || '—', { rotulo: `${rotulo}:`, alinhar: 'esquerda', recuo: 0, depois: 0, entrelinha: 16 });
const aviso = (f) => f.paragrafo(AVISO_PROVISORIO, { alinhar: 'centro', corpo: 9, entrelinha: 12, depois: 8, fonte: f.sem });
const assinar = (f, quem, cargo) => {
  f.caber(150);
  f.paragrafo('Assinatura eletrônica, colhida e registrada pela plataforma Autentique (data, hora, e-mail e endereço de IP de quem assina).', { alinhar: 'esquerda', recuo: 0, corpo: 10, entrelinha: 14, depois: 6 });
  f.assinaturas([[quem, cargo]]);
};

// Termo de adesão ao Código de Ética: texto idêntico ao modelo nacional da FENACOR enviado pelo sindicato.
function termoFenacor(f, c, hoje) {
  const d = c.dados;
  f.titulo('Termo de adesão ao Código de Ética dos Corretores de Seguros', { depois: 14 });
  f.paragrafo(
    `Por este instrumento, ${c.nome} (nome do Corretor ou Corretora), registrado(a) na SUSEP sob o nº ${d.susep}, declara e reconhece ter conhecimento do inteiro teor do Código de Ética Profissional dos Corretores de Seguros Privados, de Resseguros, de Capitalização, de Previdência Privada, de Seguros de Pessoas, de Planos e de Seguros de Saúde, de 28/2/2008, da FENACOR, instituído em consonância com as disposições contidas no artigo 119, do Decreto 60.459, de 13/3/1967, e no Ato Declaratório nº 11 do Conselho Nacional de Seguros Privados – CNSP, de 15/4/2008, a ele aderindo e se sujeitando, comprometendo-se a cumpri-lo integralmente, a partir desta data.`,
  );
  f.y -= 6;
  campo(f, 'CPF/CNPJ', docFmt(c.documento));
  campo(f, 'Tel', telFmt(c.telefone));
  campo(f, 'Email', c.email);
  f.y -= 6;
  f.paragrafo(`${d.cidade}, ${dataLonga(hoje)}.`, { alinhar: 'esquerda', recuo: 0 });
  assinar(f, c.tipo === 'pj' ? (d.titular_nome || c.nome) : c.nome, c.tipo === 'pj' ? `Sócio titular · ${c.nome}` : '');
}

// Termo do Comitê de Ética do SINCOR-GO, com o texto do modelo enviado pelo sindicato (decisão do Murilo: entra sempre).
function termoGo(f, c, hoje) {
  const d = c.dados;
  f.paragrafo('MISSÃO DO COMITÊ DE ÉTICA DO SINCOR/GO: “Orientar, disciplinar, e fiscalizar a conduta pela qual deve se conduzir o Corretor de Seguros e as Empresas Corretoras de Seguros de Capitalização de Previdência Privada e de Resseguros e aplicar o Código de Ética dentro de normas legais e princípios morais, na busca constante do aprimoramento no relacionamento profissional”.', { alinhar: 'esquerda', recuo: 0, corpo: 10, entrelinha: 14, depois: 10, fonte: f.sem });
  f.titulo('Termo de adesão ao Código de Ética dos corretores de seguros não associados', { depois: 14 });
  f.paragrafo(
    `Por este instrumento, ${c.nome} (nome do Corretor ou Corretora), registrado(a) na SUSEP sob o nº ${d.susep}, declara ter conhecimento prévio do inteiro teor do CÓDIGO DE ÉTICA Profissional dos Corretores de Seguros, das Empresas Corretoras de Seguros, de Capitalização, de Previdência Privada e de Resseguros, como também do REGIMENTO INTERNO DO COMITÊ DE ÉTICA do SINCOR-GO, pelos quais assume o compromisso fiel e solene de cumprir bem como respeitar e zelar pelos princípios, normas e condutas neles contidos e que tem conhecimento pleno da Legislação pertinente que regula a profissão de Corretor de Seguros, mesmo não sendo associado ao SINCOR-GO, conforme preceitua o CAPÍTULO VI Aline “B” do referido CÓDIGO DE ÉTICA do SINCOR-GO, a partir desta data.`,
  );
  f.paragrafo('*Responsabilizando-se ainda pelas informações acima prestadas.', { alinhar: 'esquerda', recuo: 0 });
  f.y -= 6;
  campo(f, 'CPF/CNPJ', docFmt(c.documento));
  campo(f, 'Tel', telFmt(c.telefone));
  campo(f, 'Email', c.email);
  f.y -= 6;
  f.paragrafo(`${d.cidade}, ${dataLonga(hoje)}.`, { alinhar: 'esquerda', recuo: 0 });
  assinar(f, c.tipo === 'pj' ? (d.titular_nome || c.nome) : c.nome, c.tipo === 'pj' ? `Sócio titular · ${c.nome}` : '');
}

function dadosDoProponente(f, c) {
  const d = c.dados;
  const pj = c.tipo === 'pj';
  f.secao('1 Dados do proponente');
  campo(f, pj ? 'Razão social' : 'Nome', c.nome);
  if (pj && d.nome_fantasia) campo(f, 'Nome fantasia', d.nome_fantasia);
  campo(f, pj ? 'CNPJ' : 'CPF', docFmt(c.documento));
  campo(f, 'Registro na SUSEP', d.susep);
  if (!pj) { campo(f, 'RG', d.rg); campo(f, 'Data de nascimento', dataCurta(d.nascimento)); }
  campo(f, 'Endereço', `${d.endereco}, ${d.cidade}/${d.uf}${d.cep ? `, CEP ${d.cep.slice(0, 5)}-${d.cep.slice(5)}` : ''}`);
  campo(f, 'Telefone', telFmt(c.telefone));
  campo(f, 'E-mail', c.email);
  if (pj) {
    f.secao('2 Sócio titular e responsável técnico');
    campo(f, 'Sócio titular', `${d.titular_nome} · CPF ${cpfFmt(d.titular_cpf)}`);
    campo(f, 'Responsável técnico', `${d.rt_nome} · CPF ${cpfFmt(d.rt_cpf)}${d.rt_susep ? ` · SUSEP ${d.rt_susep}` : ''}`);
    for (const x of d.socios || []) campo(f, 'Sócio', `${x.nome} · CPF ${cpfFmt(x.cpf)}`);
  }
  f.secao(`${pj ? 3 : 2} Cônjuge e filhos`);
  campo(f, 'Cônjuge', d.tem_conjuge ? d.conjuge_nome : 'não inclui');
  campo(f, 'Filhos', d.tem_filhos ? d.filhos_nomes : 'não inclui');
}

function proposta(f, c, hoje) {
  const pj = c.tipo === 'pj';
  f.titulo(`Proposta para admissão de sócio contribuinte — ${pj ? 'pessoa jurídica' : 'pessoa física'}`, { depois: 12 });
  if (!MODELOS_OFICIAIS.proposta) aviso(f);
  dadosDoProponente(f, c);
  f.secao(`${pj ? 4 : 3} Declaração e termo de compromisso`);
  f.paragrafo(
    `${pj ? 'A empresa acima identificada, por seu sócio titular' : 'O proponente acima identificado'}, solicita a sua admissão como sócio contribuinte do Sindicato dos Corretores de Seguros do Estado de Goiás (SINCOR-GO). Declara que as informações e os documentos apresentados são verdadeiros, que conhece o Estatuto do sindicato e o Código de Ética da profissão e que se compromete a cumpri-los e a pagar as contribuições devidas. Está ciente de que a admissão depende da análise e da aprovação do Comitê de Ética.`,
  );
  f.paragrafo(`${c.dados.cidade}, ${dataLonga(hoje)}.`, { alinhar: 'esquerda', recuo: 0 });
  assinar(f, pj ? c.dados.titular_nome : c.nome, pj ? `Sócio titular · ${c.nome}` : '');
}

function vida(f, c, hoje) {
  const dd = c.dados;
  f.titulo('Termo de adesão ao seguro de vida em grupo', { depois: 12 });
  if (!MODELOS_OFICIAIS.vida) aviso(f);
  f.secao('1 Segurado');
  campo(f, 'Nome', c.tipo === 'pj' ? dd.titular_nome : c.nome);
  campo(f, 'CPF', cpfFmt(c.tipo === 'pj' ? dd.titular_cpf : c.documento));
  campo(f, 'Cônjuge', dd.tem_conjuge ? dd.conjuge_nome : 'não inclui');
  campo(f, 'Filhos', dd.tem_filhos ? dd.filhos_nomes : 'não inclui');
  f.secao('2 Adesão');
  f.paragrafo('O segurado manifesta a sua adesão ao seguro de vida em grupo oferecido aos associados do SINCOR-GO, nos termos e condições da apólice coletiva, de que pode obter cópia na secretaria do sindicato. A adesão passa a valer com a admissão como sócio contribuinte.');
  f.paragrafo(`${dd.cidade}, ${dataLonga(hoje)}.`, { alinhar: 'esquerda', recuo: 0 });
  assinar(f, c.tipo === 'pj' ? dd.titular_nome : c.nome, c.tipo === 'pj' ? `Sócio titular · ${c.nome}` : '');
}

function relacao(f, arquivos) {
  f.titulo('Relação dos documentos anexados ao pedido', { depois: 12 });
  f.paragrafo('Os arquivos abaixo foram enviados junto com este pedido. A impressão digital (SHA-256, primeiros 16 caracteres) permite conferir depois que são os mesmos arquivos.', { alinhar: 'esquerda', recuo: 0, corpo: 11, entrelinha: 15 });
  for (const a of arquivos) {
    f.caber(34);
    f.paragrafo(`${a.rotulo}`, { fonte: f.forte, alinhar: 'esquerda', recuo: 0, corpo: 11, entrelinha: 15, depois: 0 });
    f.paragrafo(`${a.nome} · ${Math.max(1, Math.round(a.tamanho / 1024))} KB · ${a.sha256.slice(0, 16)}`, { alinhar: 'esquerda', recuo: 0, corpo: 10, entrelinha: 13, depois: 4, fonte: f.sem });
  }
}

// c: { numero, tipo, nome, documento, email, telefone, dados }; arquivos: [{ rotulo, nome, tamanho, sha256 }]; hoje: AAAA-MM-DD.
export async function desenharPacote(c, arquivos, hoje) {
  const f = await folhasDoComite(c.numero);
  proposta(f, c, hoje);
  f.nova();
  termoGo(f, c, hoje);
  f.nova();
  termoFenacor(f, c, hoje);
  f.nova();
  vida(f, c, hoje);
  f.nova();
  relacao(f, arquivos);
  return f.fechar(`Pedido de filiação ${c.numero}`, `Pedido de filiação ${c.numero} · ${c.nome}`);
}
