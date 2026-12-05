// Cadastro público do corretor (PF ou PJ) para se filiar ao SINCOR-GO.
// O corretor preenche os dados e anexa os documentos obrigatórios; o portal monta os formulários já preenchidos, manda
// para ele assinar pelo Autentique e, assinado, abre a demanda de filiação do Comitê de Ética com tudo anexado.
// Sem o Autentique ligado, a secretaria baixa o pacote e leva o pedido ao Comitê à mão.
import express from 'express';
import crypto from 'node:crypto';
import { q, travarNumeracao, tx } from './db.js';
import { agendar } from './tarefas.js';
import { Erro, texto, soDigitos } from './validar.js';
import { diaEm } from './datas.js';
import { consultarCnpj } from './cnpj.js';
import { consultarSusep } from './susep.js';
import { consultarCep } from './cep.js';
import { emailLigado } from './email.js';
import { enfileirar, emailAtivo, emailsDe, lembrarIncompletos, processarFila as enviarEmails } from './cadastro-email.js';
import {
  autentiqueLigado, modoTeste, criarDocumento, consultarDocumento, excluirDocumento, reenviarAssinaturas, baixarArquivo,
} from './autentique.js';
import { TIPOS, FORMATOS, MAXIMO_ARQUIVO, MODELOS_OFICIAIS, documentosExigidos, validarDados, desenharPacote } from './cadastro-pacote.js';

const COLUNAS = `id, numero, ano, seq, tipo, nome, documento, email, telefone, dados, situacao, aceite_em, finalizado_em, pacote_hash,
  autentique_id, autentique_signer, autentique_teste, autentique_enviado_em, autentique_checado_em, autentique_erro,
  visto_em, assinado_em, recusou_em, recusa_motivo, demanda_id, levado_por, criado_em, token,
  pendencia, pendencia_slots, pendencia_em, pendencia_resolvida_em, aprovacao_avisada_em`;
const LIMITE_RASCUNHOS = 300;
const LIMITE_ARQUIVOS = 40;
const LIMITE_BYTES = 60 * 1024 * 1024; // todos os anexos de um pedido juntos
const VARREDURA_MS = 10 * 60_000;
const hoje = () => diaEm(new Date());
const json = (v, vazio) => { try { return JSON.parse(v) ?? vazio; } catch { return vazio; } };
const sim = (v) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1;
const quando = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(); };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const IDENTIFICA = {
  pdf: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
};
const SITUACAO = { rascunho: 'Em preenchimento', enviado: 'Recebido', assinatura: 'Aguardando assinatura', no_comite: 'No Comitê' };
const pendenciaAberta = (c) => Boolean(c.pendencia && c.pendencia_em && !c.pendencia_resolvida_em);
const pronto = (c) => ({ ...c, dados: json(c.dados, {}), tipo_nome: TIPOS[c.tipo], situacao_nome: SITUACAO[c.situacao] });

// ctx traz o que é do módulo do Comitê: perfis, registro, avisos e a numeração das demandas.
export function ligarCadastro(app, { membro, arquivo, limite, anotar, ativos, secretaria, avisarMembros, numeroDe }) {
  const registrar = (acao, alvo, db = { q }) => db.q('insert into comite_registro (usuario_id, nome, acao, alvo) values (null, $1, $2, $3)', ['Cadastro público', acao, alvo]);
  const avisarSecretaria = async (mensagem, url) => avisarMembros((await ativos()).filter(secretaria).map((m) => m.id), mensagem, url);
  const andamento = new Set();

  async function porToken(token) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token ?? ''))) throw new Erro(404, 'Pedido não encontrado.');
    const [c] = await q(`select ${COLUNAS} from comite_cadastros where token = $1`, [token]);
    if (!c) throw new Erro(404, 'Pedido não encontrado.');
    return pronto(c);
  }
  async function porId(id) {
    const [c] = await q(`select ${COLUNAS} from comite_cadastros where id = $1`, [Math.trunc(Number(id)) || 0]);
    if (!c) throw new Erro(404, 'Cadastro não encontrado.');
    return pronto(c);
  }
  const arquivosDe = (id) => q('select id, slot, nome, tipo, tamanho, sha256, criado_em from comite_cadastro_arquivos where cadastro_id = $1 order by id', [id]);
  async function documentosDe(c) {
    const arq = await arquivosDe(c.id);
    const pedidos = pendenciaAberta(c) ? json(c.pendencia_slots, []) : [];
    return documentosExigidos(c.tipo, c.dados).map((s) => ({ ...s, enviados: arq.filter((a) => a.slot === s.chave), pendente: pedidos.includes(s.chave) }));
  }

  // Um CPF/CNPJ não abre dois pedidos ao mesmo tempo (o pedido já decidido pelo Comitê não impede um novo).
  async function conferirRepetido(documento, exceto = 0, consultar = q) {
    const [r] = await consultar(
      `select 1 as ok from comite_cadastros c left join comite_demandas d on d.id = c.demanda_id
       where c.documento = $1 and c.id <> $2 and (c.situacao <> 'no_comite' or d.situacao in ('aberta','analise')) limit 1`,
      [documento, exceto],
    );
    if (r) throw new Erro(409, 'Já existe um pedido em andamento para este documento. Fale com a secretaria do SINCOR-GO.');
  }

  // ---------- Parte pública ----------
  const visao = async (c) => ({
    numero: c.numero, tipo: c.tipo, tipo_nome: c.tipo_nome, situacao: c.situacao, nome: c.nome, documento: c.documento, email: c.email,
    telefone: c.telefone, dados: c.dados, documentos: await documentosDe(c),
    assinatura: { via: c.autentique_id ? 'autentique' : 'secretaria', teste: c.autentique_teste, recusou: Boolean(c.recusou_em), assinou: Boolean(c.assinado_em), visto: Boolean(c.visto_em) },
    pacote: Boolean(c.pacote_hash), email_ligado: emailLigado(),
    pendencia: pendenciaAberta(c) ? { texto: c.pendencia, desde: c.pendencia_em } : null,
  });

  // Dados públicos da Receita para já deixar o cadastro da empresa preenchido (endereço, contato e sócios).
  app.get('/api/publico/cadastro-cnpj/:cnpj', limite(40), async (req, res) => {
    const e = await consultarCnpj(req.params.cnpj);
    res.json({
      razao_social: e.razao_social, nome_fantasia: e.nome_fantasia, situacao: e.situacao, ativa: e.ativa, rua: e.rua, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento, bairro: e.bairro, cep: e.cep,
      cidade: e.cidade, uf: e.uf, telefone: e.telefone, email: e.email, socios: e.socios || [],
    });
  });

  // Registro na SUSEP de uma corretora (CNPJ) ou de um corretor pessoa física (CPF): número, situação e ramos.
  app.get('/api/publico/cadastro-susep/:doc', limite(40), async (req, res) => {
    const e = await consultarSusep(req.params.doc);
    res.json(e.found ? { found: true, numero: e.numero, situacao: e.situacao, ativo: e.ativo, produtos: e.produtos, nome: e.nome } : { found: false });
  });

  // Endereço pelo CEP (rua, bairro, cidade e UF).
  app.get('/api/publico/cadastro-cep/:cep', limite(60), async (req, res) => res.json(await consultarCep(req.params.cep)));

  app.post('/api/publico/cadastro', limite(8), async (req, res) => {
    const b = req.body ?? {};
    if (!sim(b.aceite)) throw new Erro(422, 'Para continuar, autorize o uso dos seus dados no pedido.');
    const v = validarDados(b.tipo, b);
    await conferirRepetido(v.documento);
    const [{ n }] = await q("select count(*)::int as n from comite_cadastros where situacao = 'rascunho'");
    if (n >= LIMITE_RASCUNHOS) throw new Erro(503, 'Muitos cadastros em andamento. Tente de novo mais tarde.');
    const ano = Number(hoje().slice(0, 4));
    const token = crypto.randomBytes(24).toString('base64url');
    const novo = await tx(async (db) => {
      await travarNumeracao(db);
      await conferirRepetido(v.documento, 0, db.q); // dois cliques juntos não abrem dois pedidos
      const [{ seq }] = await db.q('select coalesce(max(seq), 0) + 1 as seq from comite_cadastros where ano = $1', [ano]);
      const numero = numeroDe('CAD', seq, ano);
      const [c] = await db.q(
        `insert into comite_cadastros (numero, ano, seq, token, tipo, nome, documento, email, telefone, dados, aceite_em)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now()) returning numero`,
        [numero, ano, seq, token, b.tipo, v.nome, v.documento, v.email, v.telefone, JSON.stringify(v.dados)],
      );
      return c;
    });
    res.json({ token, numero: novo.numero });
  });

  app.get('/api/publico/cadastro/:token', limite(240), async (req, res) => {
    res.json(await visao(await porToken(req.params.token)));
  });

  app.put('/api/publico/cadastro/:token', limite(30), async (req, res) => {
    const c = await porToken(req.params.token);
    if (c.situacao !== 'rascunho') throw new Erro(409, 'O pedido já foi enviado e não pode mais ser alterado. Fale com a secretaria.');
    // A escolha pela CNH é feita na tela de documentos: o formulário de dados não a perde.
    const v = validarDados(c.tipo, { ...(req.body ?? {}), titular_cnh: c.dados?.titular_cnh, conjuge_cnh: c.dados?.conjuge_cnh });
    await conferirRepetido(v.documento, c.id);
    await tx(async (db) => {
      await db.q('update comite_cadastros set nome = $2, documento = $3, email = $4, telefone = $5, dados = $6 where id = $1 and situacao = $7',
        [c.id, v.nome, v.documento, v.email, v.telefone, JSON.stringify(v.dados), 'rascunho']);
      // Se tirou o cônjuge ou os filhos, os arquivos desses documentos saem junto.
      const validos = documentosExigidos(c.tipo, v.dados).map((s) => s.chave);
      await db.q('delete from comite_cadastro_arquivos where cadastro_id = $1 and not (slot = any($2::text[]))', [c.id, validos]);
    });
    res.json(await visao(await porToken(req.params.token)));
  });

  // Marca (ou desmarca) que o documento de identidade é a CNH: ela vale como RG e CPF e some um dos envios.
  app.post('/api/publico/cadastro/:token/cnh', limite(30), async (req, res) => {
    const c = await porToken(req.params.token);
    if (c.situacao !== 'rascunho') throw new Erro(409, 'O pedido já foi enviado e não pode mais ser alterado.');
    const pessoa = req.body?.pessoa === 'conjuge' ? 'conjuge' : req.body?.pessoa === 'titular' ? 'titular' : null;
    if (!pessoa) throw new Erro(422, 'Pessoa desconhecida.');
    const dados = { ...(c.dados ?? {}), [`${pessoa}_cnh`]: req.body?.cnh === true };
    await tx(async (db) => {
      await db.q('update comite_cadastros set dados = $2 where id = $1 and situacao = $3', [c.id, JSON.stringify(dados), 'rascunho']);
      const validos = documentosExigidos(c.tipo, dados).map((x) => x.chave);
      await db.q('delete from comite_cadastro_arquivos where cadastro_id = $1 and not (slot = any($2::text[]))', [c.id, validos]);
    });
    res.json(await visao(await porToken(req.params.token)));
  });

  app.post('/api/publico/cadastro/:token/arquivo', limite(80), express.raw({ type: 'application/octet-stream', limit: MAXIMO_ARQUIVO }), async (req, res) => {
    const c = await porToken(req.params.token);
    const slot = documentosExigidos(c.tipo, c.dados).find((s) => s.chave === req.query.slot);
    if (!slot) throw new Erro(422, 'Documento desconhecido.');
    // Depois de enviado, só aceita arquivo dos documentos que a secretaria pediu na pendência.
    if (c.situacao !== 'rascunho' && !(pendenciaAberta(c) && json(c.pendencia_slots, []).includes(slot.chave))) {
      throw new Erro(409, 'O pedido já foi enviado e não aceita mais arquivos.');
    }
    const nome = texto(req.query.nome, 120).replace(/[\\/"\r\n]/g, '-');
    const ext = (nome.toLowerCase().split('.').pop() || '').replace('jpeg', 'jpg');
    if (!nome.includes('.') || !FORMATOS[ext] || !slot.formatos.includes(ext)) {
      throw new Erro(422, `Para este documento, envie ${slot.formatos.map((f) => f.toUpperCase()).join(' ou ')}.`);
    }
    const corpo = req.body;
    if (!Buffer.isBuffer(corpo) || !corpo.length) throw new Erro(422, 'Arquivo vazio.');
    if (!IDENTIFICA[ext](corpo)) throw new Erro(422, 'O arquivo não é do tipo que o nome diz. Envie o PDF, JPG ou PNG original.');
    await tx(async (db) => {
      const ja = await db.q('select id from comite_cadastro_arquivos where cadastro_id = $1 and slot = $2 order by id', [c.id, slot.chave]);
      if (slot.max === 1) await db.q('delete from comite_cadastro_arquivos where cadastro_id = $1 and slot = $2', [c.id, slot.chave]);
      else if (ja.length >= slot.max) throw new Erro(422, `Este documento aceita até ${slot.max} arquivos.`);
      const [{ n, bytes }] = await db.q('select count(*)::int as n, coalesce(sum(tamanho), 0)::bigint as bytes from comite_cadastro_arquivos where cadastro_id = $1', [c.id]);
      if (n >= LIMITE_ARQUIVOS) throw new Erro(422, 'Arquivos demais neste pedido.');
      if (Number(bytes) + corpo.length > LIMITE_BYTES) throw new Erro(422, 'Os arquivos deste pedido passaram de 60 MB. Reduza o tamanho dos PDFs ou das fotos.');
      await db.q('insert into comite_cadastro_arquivos (cadastro_id, slot, nome, tipo, tamanho, sha256, conteudo) values ($1,$2,$3,$4,$5,$6,$7)',
        [c.id, slot.chave, nome, FORMATOS[ext], corpo.length, sha(corpo), corpo]);
    });
    res.json({ documentos: await documentosDe(c) });
  });

  app.delete('/api/publico/cadastro/:token/arquivo/:id', limite(80), async (req, res) => {
    const c = await porToken(req.params.token);
    const id = Math.trunc(Number(req.params.id)) || 0;
    const [arq] = await q('select slot from comite_cadastro_arquivos where id = $1 and cadastro_id = $2', [id, c.id]);
    if (c.situacao !== 'rascunho' && !(arq && pendenciaAberta(c) && json(c.pendencia_slots, []).includes(arq.slot))) throw new Erro(409, 'O pedido já foi enviado.');
    await q('delete from comite_cadastro_arquivos where id = $1 and cadastro_id = $2', [id, c.id]);
    res.json({ documentos: await documentosDe(c) });
  });

  // Fecha o preenchimento: confere os documentos, monta o pacote e, com o Autentique ligado, manda assinar.
  app.post('/api/publico/cadastro/:token/finalizar', limite(10), async (req, res) => {
    const c = await porToken(req.params.token);
    if (c.situacao !== 'rascunho') throw new Erro(409, 'Este pedido já foi enviado.');
    const faltam = (await documentosDe(c)).filter((s) => !s.enviados.length);
    if (faltam.length) throw new Erro(422, `Faltam documentos: ${faltam.map((s) => `${s.grupo} · ${s.nome}`).join('; ')}.`);
    await finalizar(c);
    res.json(await visao(await porToken(req.params.token)));
  });

  // Quem perdeu o link pede de volta: vai sempre para o e-mail do cadastro, nunca para o que foi digitado.
  app.post('/api/publico/cadastro-recuperar', limite(6), async (req, res) => {
    if (!emailLigado() || !(await emailAtivo('acesso'))) throw new Erro(503, 'O envio de e-mail não está disponível agora. Fale com a secretaria do SINCOR-GO.');
    const documento = soDigitos(req.body?.documento);
    const email = texto(req.body?.email, 160).toLowerCase();
    if (documento.length !== 11 && documento.length !== 14) throw new Erro(422, 'Informe o CPF ou o CNPJ do cadastro.');
    if (!email.includes('@')) throw new Erro(422, 'Informe o e-mail do cadastro.');
    const [c] = await q('select id from comite_cadastros where documento = $1 and lower(email) = $2 order by criado_em desc limit 1', [documento, email]);
    if (c) {
      const [{ n }] = await q(`select count(*)::int as n from comite_cadastro_emails where cadastro_id = $1 and tipo = 'acesso' and criado_em > now() - interval '24 hours'`, [c.id]);
      if (n < 3) await enfileirar(c.id, 'acesso', String(Date.now())).catch(() => {});
    }
    res.json({ ok: true });
  });

  // O corretor responde a pendência: anexou os documentos pedidos e avisa a secretaria.
  app.post('/api/publico/cadastro/:token/pendencia/responder', limite(10), async (req, res) => {
    const c = await porToken(req.params.token);
    if (!pendenciaAberta(c)) throw new Erro(409, 'Não há pendência aberta neste pedido.');
    const pedidos = json(c.pendencia_slots, []);
    const novos = await q('select slot from comite_cadastro_arquivos where cadastro_id = $1 and criado_em >= $2', [c.id, c.pendencia_em]);
    const faltam = pedidos.filter((k) => !novos.some((a) => a.slot === k));
    if (faltam.length) {
      const nomes = new Map(documentosExigidos(c.tipo, c.dados).map((x) => [x.chave, `${x.grupo} · ${x.nome}`]));
      throw new Erro(422, `Falta anexar: ${faltam.map((k) => nomes.get(k) || k).join('; ')}.`);
    }
    await q('update comite_cadastros set pendencia_resolvida_em = now() where id = $1 and pendencia_resolvida_em is null', [c.id]);
    // Se o pedido já está no Comitê, os arquivos novos entram como peças do processo, sem apagar os antigos.
    if (c.demanda_id) {
      const arquivos = await q('select slot, nome, tipo, tamanho, sha256, conteudo from comite_cadastro_arquivos where cadastro_id = $1 and criado_em >= $2 order by id', [c.id, c.pendencia_em]);
      const docs = documentosExigidos(c.tipo, c.dados);
      await tx(async (db) => {
        await travarNumeracao(db);
        let [{ peca }] = await db.q('select coalesce(max(peca), 0) as peca from comite_documentos where demanda_id = $1', [c.demanda_id]);
        for (const a of arquivos) {
          const sl = docs.find((x) => x.chave === a.slot);
          const ext = a.nome.toLowerCase().split('.').pop();
          await db.q(`insert into comite_documentos (demanda_id, peca, nome, tipo, tamanho, sha256, conteudo, autor_nome) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [c.demanda_id, ++peca, `${sl ? `${sl.grupo} - ${sl.nome}` : a.slot} (reenvio).${ext}`.slice(0, 150), a.tipo, a.tamanho, a.sha256, Buffer.from(a.conteudo), c.nome]);
        }
      });
    }
    await registrar('respondeu a pendência de documentos', c.numero);
    await avisarSecretaria(`${c.nome} respondeu a pendência de documentos do cadastro ${c.numero}.`, '/admin#/cadastro/' + c.id).catch(() => {});
    res.json(await visao(await porToken(req.params.token)));
  });

  // O corretor pode baixar o pacote que vai assinar.
  app.get('/api/publico/cadastro/:token/pacote.pdf', limite(60), async (req, res) => {
    const c = await porToken(req.params.token);
    const [r] = await q('select pacote from comite_cadastros where id = $1', [c.id]);
    if (!r?.pacote) throw new Erro(404, 'O pacote ainda não foi montado.');
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${c.numero.replace('/', '-')}.pdf"`, 'X-Content-Type-Options': 'nosniff' });
    res.send(Buffer.from(r.pacote));
  });

  async function finalizar(c) {
    const docs = await documentosDe(c);
    const rotulo = new Map(docs.map((s) => [s.chave, `${s.grupo} · ${s.nome}`]));
    const arquivos = (await arquivosDe(c.id)).map((a) => ({ rotulo: rotulo.get(a.slot) || a.slot, nome: a.nome, tamanho: a.tamanho, sha256: a.sha256 }));
    const pacote = Buffer.from(await desenharPacote(c, arquivos, hoje()));
    const [feito] = await q(
      `update comite_cadastros set situacao = 'enviado', finalizado_em = now(), pacote = $2, pacote_hash = $3 where id = $1 and situacao = 'rascunho' returning id`,
      [c.id, pacote, sha(pacote)],
    );
    if (!feito) throw new Erro(409, 'Este pedido já foi enviado.');
    await registrar('recebeu o cadastro do corretor', c.numero);
    await avisarSecretaria('Chegou um cadastro de corretor.', '/admin#/cadastro/' + c.id).catch(() => {});
    if (autentiqueLigado()) {
      // Se o Autentique falhar, o pedido fica recebido e a secretaria envia de novo pela tela.
      await enviarAssinatura(await porId(c.id)).catch((e) => q('update comite_cadastros set autentique_erro = $2 where id = $1', [c.id, String(e.message).slice(0, 300)]));
    }
    await enfileirar(c.id, 'recebido').catch(() => {});
  }

  // ---------- Assinatura pelo Autentique ----------
  async function enviarAssinatura(c, { recomecar = false } = {}) {
    if (!autentiqueLigado()) throw new Erro(409, 'O Autentique ainda não está ligado neste portal.');
    if (!['enviado', 'assinatura'].includes(c.situacao)) throw new Erro(409, 'Este cadastro não está esperando assinatura.');
    if (c.autentique_id && !recomecar) throw new Erro(409, 'O pacote já foi enviado para assinatura.');
    const [r] = await q('select pacote from comite_cadastros where id = $1', [c.id]);
    if (!r?.pacote) throw new Erro(409, 'O pacote ainda não foi montado.');
    const teste = modoTeste();
    const doc = await criarDocumento({
      nome: `${c.numero.replace('/', '-')} - Pedido de filiação ao SINCOR-GO`,
      mensagem: 'Pedido de filiação ao SINCOR-GO: proposta de admissão e termos de adesão para a sua assinatura.',
      pdf: Buffer.from(r.pacote), signatarios: [{ email: c.email }], teste,
    });
    try {
      await q(
        `update comite_cadastros set situacao = 'assinatura', autentique_id = $2, autentique_signer = $3, autentique_teste = $4, autentique_enviado_em = now(), autentique_erro = null,
         visto_em = null, assinado_em = null, recusou_em = null, recusa_motivo = null where id = $1 and situacao in ('enviado','assinatura')`,
        [c.id, doc.id, doc.signatures?.[0]?.public_id ?? null, teste],
      );
    } catch (e) {
      await excluirDocumento(doc.id).catch(() => {});
      throw e;
    }
    if (recomecar && c.autentique_id) await excluirDocumento(c.autentique_id).catch(() => {});
  }

  async function sincronizar(id) {
    if (andamento.has(id)) return;
    andamento.add(id);
    try {
      const c = await porId(id).catch(() => null);
      if (!c?.autentique_id || c.situacao !== 'assinatura') return;
      let doc;
      try {
        doc = await consultarDocumento(c.autentique_id);
      } catch (e) {
        await q('update comite_cadastros set autentique_erro = $2, autentique_checado_em = now() where id = $1', [c.id, e.message]);
        throw e;
      }
      const lado = doc.signatures?.find((x) => x.public_id && x.public_id === c.autentique_signer) ?? doc.signatures?.[0];
      if (!lado) return;
      if (lado.viewed && !c.visto_em) await q('update comite_cadastros set visto_em = $2 where id = $1', [c.id, quando(lado.viewed.created_at)]);
      if (lado.signed && !c.assinado_em) {
        await q('update comite_cadastros set assinado_em = $2, recusou_em = null, recusa_motivo = null where id = $1', [c.id, quando(lado.signed.created_at)]);
        await registrar('assinou o pacote pelo Autentique', c.numero);
      }
      if (lado.rejected && !c.recusou_em && !lado.signed) {
        await q('update comite_cadastros set recusou_em = $2, recusa_motivo = $3 where id = $1', [c.id, quando(lado.rejected.created_at), String(lado.rejected.reason || '').slice(0, 300) || null]);
        await registrar('recusou o pacote no Autentique', c.numero);
        await avisarSecretaria(`${c.nome} recusou assinar o cadastro ${c.numero}.`, '/admin#/cadastro/' + c.id).catch(() => {});
      }
      await q('update comite_cadastros set autentique_checado_em = now(), autentique_erro = null where id = $1', [c.id]);
      // Documento de teste nunca vai ao Comitê: a assinatura do sandbox não vale.
      if (!lado.signed || c.autentique_teste) return;
      if (!doc.files?.signed) return;
      let arquivo;
      try {
        arquivo = await baixarArquivo(doc.files.signed);
      } catch (e) {
        await q('update comite_cadastros set autentique_erro = $2 where id = $1', [c.id, `Assinou, mas o arquivo assinado ainda não foi baixado: ${e.message}`]);
        return;
      }
      await levarAoComite(c.id, { assinado: arquivo, por: 'Autentique' });
    } finally {
      andamento.delete(id);
    }
  }

  // ---------- Cai na esteira do Comitê ----------
  // Abre a demanda de filiação com o pacote e todos os documentos. Devolve null se o cadastro já tinha ido.
  async function levarAoComite(id, { assinado = null, por, observacao = '' }) {
    const c = await porId(id);
    const [r] = await q('select pacote from comite_cadastros where id = $1', [id]);
    const arquivos = await q('select slot, nome, tipo, tamanho, sha256, conteudo from comite_cadastro_arquivos where cadastro_id = $1 order by id', [id]);
    const docs = documentosExigidos(c.tipo, c.dados);
    // A consulta na Receita não impede a abertura da demanda.
    const receita = c.tipo === 'pj' ? await consultarCnpj(c.documento).catch(() => null) : null;
    const pj = c.tipo === 'pj';
    const descricao = [
      `Cadastro ${c.numero}, recebido pelo site do SINCOR-GO (${TIPOS[c.tipo].toLowerCase()}).`,
      `Registro na SUSEP: ${c.dados.susep}. Contato: ${c.email}, telefone ${c.telefone}.`,
      pj ? `Sócio titular: ${c.dados.titular_nome}. Responsável técnico: ${c.dados.rt_nome}.` : '',
      `Cônjuge: ${c.dados.tem_conjuge ? c.dados.conjuge_nome : 'não inclui'}. Filhos: ${c.dados.tem_filhos ? c.dados.filhos_nomes : 'não inclui'}.`,
      assinado ? 'Os formulários foram assinados pelo corretor, por assinatura eletrônica (Autentique).' : `Os formulários seguem SEM assinatura eletrônica. ${observacao}`.trim(),
      MODELOS_OFICIAIS.proposta && MODELOS_OFICIAIS.vida ? '' : 'Atenção: a proposta de admissão e o termo do seguro de vida desse pacote usam texto provisório (modelos oficiais pendentes).',
    ].filter(Boolean).join('\n');
    const ano = Number(hoje().slice(0, 4));
    const nova = await tx(async (db) => {
      await travarNumeracao(db);
      const [feito] = await db.q(
        `update comite_cadastros set situacao = 'no_comite', assinado_arquivo = $2, levado_por = $3 where id = $1 and situacao in ('enviado','assinatura') returning id`,
        [id, assinado, por],
      );
      if (!feito) return null;
      const [{ seq }] = await db.q('select coalesce(max(seq), 0) + 1 as seq from comite_demandas where ano = $1', [ano]);
      const numero = numeroDe('DEM', seq, ano);
      const [d] = await db.q(
        `insert into comite_demandas (numero, ano, seq, tipo, solicitante, assunto, descricao, recebida_em, documento, receita)
         values ($1,$2,$3,'filiacao',$4,$5,$6,$7,$8,$9) returning id, numero`,
        [numero, ano, seq, c.nome, `Pedido de filiação · ${c.nome}`, descricao, hoje(), c.documento, receita && JSON.stringify(receita)],
      );
      let peca = 0;
      const anexar = (nome, tipo, conteudo, hash, autor) => db.q(
        `insert into comite_documentos (demanda_id, peca, nome, tipo, tamanho, sha256, conteudo, autor_nome) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [d.id, ++peca, nome.slice(0, 150), tipo, conteudo.length, hash, conteudo, autor],
      );
      const base = c.numero.replace('/', '-');
      if (assinado) await anexar(`${base} - Formulários assinados.pdf`, 'application/pdf', assinado, sha(assinado), 'Autentique');
      else if (r?.pacote) await anexar(`${base} - Formulários sem assinatura eletrônica.pdf`, 'application/pdf', Buffer.from(r.pacote), c.pacote_hash, 'Cadastro público');
      const contagem = new Map();
      for (const a of arquivos) {
        const s = docs.find((x) => x.chave === a.slot);
        const n = (contagem.get(a.slot) ?? 0) + 1;
        contagem.set(a.slot, n);
        const ext = a.nome.toLowerCase().split('.').pop();
        const mais = s?.max > 1 ? ` ${n}` : '';
        await anexar(`${s ? `${s.grupo} - ${s.nome}` : a.slot}${mais}.${ext}`, a.tipo, Buffer.from(a.conteudo), a.sha256, c.nome);
      }
      await db.q('update comite_cadastros set demanda_id = $2 where id = $1', [id, d.id]);
      await registrar(`abriu a demanda ${d.numero} (${por})`, c.numero, db);
      return d;
    });
    if (nova) {
      await avisarSecretaria('Chegou um pedido de filiação para análise do Comitê.', `/admin#/demanda/${nova.id}`).catch(() => {});
      await enfileirar(id, 'analise').catch(() => {});
    }
    return nova;
  }

  // ---------- Secretaria ----------
  app.get('/api/comite/cadastros', membro('secretaria'), async (req, res) => {
    const linhas = await q(
      `select c.id, c.numero, c.tipo, c.nome, c.documento, c.email, c.situacao, c.criado_em, c.finalizado_em, c.demanda_id, c.assinado_em, c.recusou_em, c.autentique_id, c.autentique_teste,
              d.numero as demanda_numero
       from comite_cadastros c left join comite_demandas d on d.id = c.demanda_id order by c.criado_em desc limit 500`,
    );
    res.json({
      autentique: { ligado: autentiqueLigado(), teste: modoTeste() },
      cadastros: linhas.map((c) => ({
        id: c.id, numero: c.numero, tipo: c.tipo, tipo_nome: TIPOS[c.tipo], nome: c.nome, documento: c.documento, email: c.email,
        situacao: c.situacao, situacao_nome: SITUACAO[c.situacao], criado_em: c.criado_em, finalizado_em: c.finalizado_em,
        demanda_id: c.demanda_id, demanda_numero: c.demanda_numero, assinou: Boolean(c.assinado_em), recusou: Boolean(c.recusou_em), teste: c.autentique_teste && Boolean(c.autentique_id),
      })),
    });
  });

  app.get('/api/comite/cadastros/:id', membro('secretaria'), async (req, res) => {
    const c = await porId(req.params.id);
    const [d] = c.demanda_id ? await q('select id, numero, situacao, parecer from comite_demandas where id = $1', [c.demanda_id]) : [];
    const aberto = ['enviado', 'assinatura'].includes(c.situacao);
    await anotar(req, 'abriu o cadastro', c.numero);
    res.json({
      id: c.id, numero: c.numero, tipo: c.tipo, tipo_nome: c.tipo_nome, nome: c.nome, documento: c.documento, email: c.email, telefone: c.telefone,
      dados: c.dados, situacao: c.situacao, situacao_nome: c.situacao_nome, criado_em: c.criado_em, finalizado_em: c.finalizado_em, aceite_em: c.aceite_em,
      pacote: Boolean(c.pacote_hash), pacote_hash: c.pacote_hash, levado_por: c.levado_por, demanda: d ? { id: d.id, numero: d.numero } : null,
      pendencia: c.pendencia ? { texto: c.pendencia, slots: json(c.pendencia_slots, []), em: c.pendencia_em, resolvida_em: c.pendencia_resolvida_em, aberta: pendenciaAberta(c) } : null,
      aprovacao: { favoravel: d?.parecer === 'favoravel' && d?.situacao === 'concluida', avisada_em: c.aprovacao_avisada_em },
      emails: { editar: req.usuario?.papel === 'admin' || Boolean(req.usuario?.comunicacao), ligado: emailLigado(), pendencia_ativo: await emailAtivo('pendencia'), aprovado_ativo: await emailAtivo('aprovado'), lembrete_ativo: await emailAtivo('lembrete'), enviados: await emailsDe(c.id) },
      documentos: await documentosDe(c),
      modelos_provisorios: { proposta: !MODELOS_OFICIAIS.proposta, vida: !MODELOS_OFICIAIS.vida },
      autentique: {
        ligado: autentiqueLigado(), teste_agora: modoTeste(), teste: c.autentique_teste, enviado: Boolean(c.autentique_id), enviado_em: c.autentique_enviado_em,
        checado_em: c.autentique_checado_em, erro: c.autentique_erro, visto_em: c.visto_em, assinado_em: c.assinado_em, recusou_em: c.recusou_em, recusa_motivo: c.recusa_motivo,
        teste_concluido: Boolean(c.assinado_em && c.autentique_teste),
      },
      pode: { lembrar: c.situacao === 'rascunho', enviar_assinatura: aberto && autentiqueLigado() && !c.autentique_id, refazer_envio: aberto && autentiqueLigado() && Boolean(c.autentique_id), atualizar: c.situacao === 'assinatura' && autentiqueLigado(),
        levar: aberto, excluir: c.situacao !== 'no_comite', pedir_documentos: ['enviado', 'assinatura', 'no_comite'].includes(c.situacao) },
    });
  });

  app.get('/api/comite/cadastros/:id/arquivos/:arquivo', arquivo('secretaria'), async (req, res) => {
    const c = await porId(req.params.id);
    const [a] = await q('select nome, tipo, conteudo from comite_cadastro_arquivos where id = $1 and cadastro_id = $2', [Math.trunc(Number(req.params.arquivo)) || 0, c.id]);
    if (!a) throw new Erro(404, 'Arquivo não encontrado.');
    await anotar(req, `abriu o arquivo ${a.nome}`, c.numero);
    res.set({ 'Content-Type': a.tipo, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(a.nome)}`, 'X-Content-Type-Options': 'nosniff' });
    res.send(Buffer.from(a.conteudo));
  });
  app.get('/api/comite/cadastros/:id/pacote.pdf', arquivo('secretaria'), async (req, res) => {
    const c = await porId(req.params.id);
    const [r] = await q('select pacote from comite_cadastros where id = $1', [c.id]);
    if (!r?.pacote) throw new Erro(404, 'O pacote ainda não foi montado.');
    await anotar(req, 'baixou o pacote para assinatura', c.numero);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${c.numero.replace('/', '-')}.pdf"`, 'X-Content-Type-Options': 'nosniff' });
    res.send(Buffer.from(r.pacote));
  });

  app.post('/api/comite/cadastros/:id/autentique/enviar', membro('secretaria'), limite(10), async (req, res) => {
    const c = await porId(req.params.id);
    await enviarAssinatura(c, { recomecar: sim(req.body?.refazer) });
    await enfileirar(c.id, 'assinatura', String(Date.now())).catch(() => {});
    await anotar(req, `enviou o pacote para assinatura pelo Autentique${modoTeste() ? ' (modo teste)' : ''}`, c.numero);
    res.json({ ok: true });
  });
  app.post('/api/comite/cadastros/:id/autentique/atualizar', membro('secretaria'), limite(30), async (req, res) => {
    const c = await porId(req.params.id);
    if (c.situacao !== 'assinatura') throw new Erro(409, 'Este cadastro não está esperando assinatura.');
    await sincronizar(c.id);
    res.json({ ok: true });
  });
  app.post('/api/comite/cadastros/:id/autentique/reenviar', membro('secretaria'), limite(10), async (req, res) => {
    const c = await porId(req.params.id);
    if (c.situacao !== 'assinatura' || !c.autentique_signer || c.assinado_em) throw new Erro(409, 'Não há assinatura pendente.');
    await reenviarAssinaturas([c.autentique_signer]);
    await anotar(req, 'reenviou o pedido de assinatura pelo Autentique', c.numero);
    res.json({ ok: true });
  });

  // Sem o Autentique (ou com assinatura em papel conferida), a secretaria leva o pedido ao Comitê dizendo por quê.
  app.post('/api/comite/cadastros/:id/enviar-ao-comite', membro('secretaria'), limite(10), async (req, res) => {
    const c = await porId(req.params.id);
    if (!['enviado', 'assinatura'].includes(c.situacao)) throw new Erro(409, 'Este cadastro não está esperando.');
    const motivo = texto(req.body?.motivo, 300);
    if (motivo.length < 10) throw new Erro(422, 'Diga como a assinatura foi conferida (por exemplo, assinado em papel e conferido).');
    const nova = await levarAoComite(c.id, { assinado: null, por: req.usuario.nome, observacao: `Motivo: ${motivo}` });
    if (!nova) throw new Erro(409, 'Este cadastro já foi ao Comitê.');
    if (c.autentique_id) await excluirDocumento(c.autentique_id).catch(() => {});
    await anotar(req, `levou o cadastro ao Comitê sem assinatura eletrônica: ${motivo}`, c.numero);
    res.json({ ok: true, demanda_id: nova.id });
  });

  // Pendência de documentos: a secretaria diz o que falta e o corretor recebe por e-mail (se o aviso estiver ligado em Comunicação).
  app.post('/api/comite/cadastros/:id/pendencia', membro('secretaria'), limite(20), async (req, res) => {
    const c = await porId(req.params.id);
    if (!['enviado', 'assinatura', 'no_comite'].includes(c.situacao)) throw new Erro(409, 'O cadastro ainda está em preenchimento: o corretor ainda pode anexar tudo.');
    const validos = new Set(documentosExigidos(c.tipo, c.dados).map((x) => x.chave));
    const slots = [...new Set([].concat(req.body?.slots ?? []).map(String))].filter((k) => validos.has(k));
    if (!slots.length) throw new Erro(422, 'Marque ao menos um documento.');
    const motivo = String(req.body?.texto ?? '').replace(/\r/g, '').trim().slice(0, 1000);
    if (motivo.length < 10) throw new Erro(422, 'Explique o que precisa ser enviado ou corrigido (ao menos 10 letras).');
    if (!emailLigado()) throw new Erro(409, 'O envio de e-mails não está ligado neste portal.');
    if (!(await emailAtivo('pendencia'))) throw new Erro(409, 'O e-mail de pendência está desativado em Comunicação › Filiação.');
    const [r] = await q('update comite_cadastros set pendencia = $2, pendencia_slots = $3, pendencia_em = now(), pendencia_resolvida_em = null where id = $1 returning pendencia_em', [c.id, motivo, JSON.stringify(slots)]);
    await enfileirar(c.id, 'pendencia', String(new Date(r.pendencia_em).getTime()));
    await anotar(req, `pediu documentos ao corretor (${slots.length}): ${motivo.slice(0, 120)}`, c.numero);
    res.json({ ok: true });
  });
  app.delete('/api/comite/cadastros/:id/pendencia', membro('secretaria'), async (req, res) => {
    const c = await porId(req.params.id);
    if (!pendenciaAberta(c)) throw new Erro(409, 'Não há pendência aberta.');
    await q('update comite_cadastros set pendencia_resolvida_em = now() where id = $1', [c.id]);
    await anotar(req, 'cancelou a pendência de documentos', c.numero);
    res.json({ ok: true });
  });

  // Só a aprovação gera e-mail ao corretor. Não aprovado ou aprovado com ressalva: a secretaria trata por fora, sem aviso.
  app.post('/api/comite/cadastros/:id/avisar-aprovacao', membro('secretaria'), limite(10), async (req, res) => {
    const c = await porId(req.params.id);
    const [d] = c.demanda_id ? await q('select situacao, parecer from comite_demandas where id = $1', [c.demanda_id]) : [];
    if (!d || d.situacao !== 'concluida' || d.parecer !== 'favoravel') throw new Erro(409, 'O aviso só sai depois do parecer favorável do Comitê.');
    if (c.aprovacao_avisada_em) throw new Erro(409, 'A aprovação já foi avisada ao corretor.');
    if (!emailLigado()) throw new Erro(409, 'O envio de e-mails não está ligado neste portal.');
    if (!(await emailAtivo('aprovado'))) throw new Erro(409, 'O e-mail de aprovação está desativado em Comunicação › Filiação.');
    await enfileirar(c.id, 'aprovado');
    await q('update comite_cadastros set aprovacao_avisada_em = now() where id = $1', [c.id]);
    await anotar(req, 'avisou o corretor da aprovação do pedido', c.numero);
    res.json({ ok: true });
  });

  // Cadastro parado: a secretaria cutuca na hora, sem esperar o lembrete automático. No máximo um por dia.
  app.post('/api/comite/cadastros/:id/lembrete', membro('secretaria'), limite(20), async (req, res) => {
    const c = await porId(req.params.id);
    if (c.situacao !== 'rascunho') throw new Erro(409, 'Este pedido já foi enviado.');
    if (!c.email) throw new Erro(422, 'Este cadastro não tem e-mail.');
    if (!emailLigado()) throw new Erro(409, 'O envio de e-mails não está ligado neste portal.');
    if (!(await emailAtivo('lembrete'))) throw new Erro(409, 'O e-mail de cadastro incompleto está desativado em Comunicação › Filiação.');
    const [recente] = await q(`select 1 as ok from comite_cadastro_emails where cadastro_id = $1 and tipo = 'lembrete' and status <> 'descartado' and criado_em > now() - interval '24 hours' limit 1`, [c.id]);
    if (recente) throw new Erro(409, 'Já saiu um lembrete para este cadastro nas últimas 24 horas.');
    await enfileirar(c.id, 'lembrete', String(Date.now()));
    await anotar(req, 'enviou o lembrete de cadastro incompleto', c.numero);
    res.json({ ok: true });
  });

  app.delete('/api/comite/cadastros/:id', membro('secretaria'), async (req, res) => {
    const c = await porId(req.params.id);
    if (c.situacao === 'no_comite') throw new Erro(409, 'O pedido já está no Comitê e fica no registro.');
    if (c.autentique_id) await excluirDocumento(c.autentique_id).catch(() => {});
    await q('delete from comite_cadastros where id = $1 and situacao <> $2', [c.id, 'no_comite']);
    await anotar(req, 'excluiu o cadastro', c.numero);
    res.json({ ok: true });
  });

  // ---------- Rotinas ----------
  const varrer = async () => {
    if (autentiqueLigado()) {
      for (const c of await q(`select id from comite_cadastros where situacao = 'assinatura' and autentique_id is not null and recusou_em is null and not (autentique_teste and assinado_em is not null)`)) {
        await sincronizar(c.id).catch((e) => console.error('varredura do cadastro:', e.message));
      }
    }
  };
  agendar('cadastro-assinaturas', VARREDURA_MS, varrer);
  if (process.env.EMAIL_AUTOMATICO !== '0') {
    agendar('cadastro-emails', 60_000, () => enviarEmails());
    agendar('cadastro-lembretes', VARREDURA_MS, () => lembrarIncompletos());
  }
  // Cadastro que ninguém terminou em 30 dias é apagado (tem documentos pessoais).
  const limpar = () => q(`delete from comite_cadastros where situacao = 'rascunho' and criado_em < now() - interval '30 days'`);
  agendar('cadastro-limpeza', 24 * 3600_000, limpar, { aoSubirMs: 60_000 }); // a primeira, depois de o banco subir

  return {
    // O webhook do Autentique avisa de um documento: se for de um cadastro, confere.
    aoReceberDocumento: async (documento) => {
      const [c] = await q('select id from comite_cadastros where autentique_id = $1', [String(documento)]);
      if (c) await sincronizar(c.id);
      return Boolean(c);
    },
    sincronizar, levarAoComite,
  };
}
