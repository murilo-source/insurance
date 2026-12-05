// Depois do evento: material da apresentação, certificado e e-mail de agradecimento a quem esteve presente.
import express from 'express';
import { q } from './db.js';
import { Erro, texto } from './validar.js';
import { certificadoDe } from './certificado.js';
import { prestacaoDeContas, listaDeAssinatura } from './prestacao-contas.js';
import { DIRETORIA } from './diretoria.js';
import { lembreteDe } from './datas.js';
import { CERTIFICADOS_POR_PARTE } from './execucao.js';
import {
  emailLigado, enfileirarAgradecimentos, lerAgradecimento, montarEmail, exemploParaPrevia, enviarEmailTeste, ANEXO_MAXIMO,
} from './email.js';

const ARQUIVO_MAXIMO = 25 * 1024 * 1024;
const TOTAL_MAXIMO = 40 * 1024 * 1024;
const TIPOS = {
  pdf: 'application/pdf',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  key: 'application/vnd.apple.keynote',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
};

const listar = (eventoId) => q('select id, nome, tamanho from materiais where evento_id = $1 order by id', [eventoId]);
const nomeDeArquivo = (nome) => `attachment; filename="${nome.normalize('NFD').replace(/[^\w. ()-]/g, '')}"; filename*=UTF-8''${encodeURIComponent(nome)}`;

async function baixar(res, linha) {
  if (!linha) throw new Erro(404, 'Arquivo não encontrado.');
  res.set({ 'Content-Type': linha.tipo, 'Content-Disposition': nomeDeArquivo(linha.nome) });
  res.send(Buffer.from(linha.conteudo));
}

const TIPOS_DE_EMAIL = ['confirmacao', 'lembrete', 'agradecimento'];
const enviarPdf = (res, pdf, nome) => {
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${nome}.pdf"` });
  res.send(pdf);
};

// admin: gestor ou organizador do evento; gestor: só o gestor; financas: gestor ou financeiro.
export function rotasPosEvento(app, { admin, gestor = admin, financas = admin, comunicacao = admin, eventoPorId, limite }) {
  // Logo do apoio para os e-mails (programas de e-mail não aceitam a imagem embutida).
  app.get('/logo/parceiro/:id', async (req, res) => {
    const [p] = await q('select logo from parceiros where id = $1', [Number(req.params.id) || 0]);
    const imagem = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(p?.logo || '');
    if (!imagem) throw new Erro(404, 'Logo não encontrado.');
    res.set({ 'Content-Type': imagem[1], 'Cache-Control': 'public, max-age=86400' });
    res.send(Buffer.from(imagem[2], 'base64'));
  });

  // Modelo de cada e-mail com dados de exemplo, antes mesmo de haver inscritos.
  app.get('/api/eventos/:id/email-previa', comunicacao, async (req, res) => {
    const tipo = TIPOS_DE_EMAIL.includes(req.query.tipo) ? req.query.tipo : 'confirmacao';
    const d = await exemploParaPrevia(Number(req.params.id) || 0);
    if (!d) throw new Erro(404, 'Evento não encontrado.');
    // O lembrete é mostrado como chegaria no dia marcado para o envio.
    const momento = lembreteDe({ quando: d.ev_quando, lembrete_em: d.ev_lembrete_em });
    const agora = tipo === 'lembrete' && momento ? new Date(`${momento.slice(0, 10)}T15:00:00Z`) : new Date();
    // Endereço completo: a prévia abre em um quadro isolado, onde caminho relativo não carrega as imagens.
    res.type('html').send(montarEmail(tipo, d, agora, `${req.protocol}://${req.get('host')}`).html);
  });
  app.post('/api/eventos/:id/email-teste', comunicacao, limite(10), async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    if (!emailLigado()) throw new Erro(409, 'O envio de e-mail ainda não está configurado neste painel.');
    const tipo = TIPOS_DE_EMAIL.includes(req.body?.tipo) ? req.body.tipo : 'confirmacao';
    try {
      await enviarEmailTeste(ev.id, tipo, req.usuario.email); // vai só para quem pediu
    } catch (e) {
      throw new Erro(502, `O teste não saiu: ${e.message}`);
    }
    res.json({ para: req.usuario.email });
  });

  app.get('/api/eventos/:id/agradecimento', admin, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const [c] = await q(
      `select (count(*) filter (where p.checkin_em is not null and p.email is not null))::int as presentes_com_email,
         (count(*) filter (where p.checkin_em is not null and p.email is null))::int as presentes_sem_email,
         (count(*) filter (where m.status = 'enviado'))::int as enviados,
         (count(*) filter (where m.status = 'pendente'))::int as pendentes,
         (count(*) filter (where m.status = 'erro'))::int as erros,
         (count(*) filter (where p.checkin_em is not null and p.email is not null and m.id is null))::int as a_enviar
       from participacoes p left join emails m on m.participacao_id = p.id and m.tipo = 'agradecimento'
       where p.evento_id = $1 and p.status = 'ativo'`,
      [ev.id],
    );
    res.json({
      ligado: emailLigado(), anexo_maximo: ANEXO_MAXIMO, diretoria: DIRETORIA, certificados_por_parte: CERTIFICADOS_POR_PARTE,
      config: lerAgradecimento(ev.agradecimento), materiais: await listar(ev.id), ...c,
    });
  });

  app.put('/api/eventos/:id/agradecimento', admin, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const b = req.body ?? {};
    const cfg = {
      assunto: texto(b.assunto, 120),
      mensagem: String(b.mensagem ?? '').trim().slice(0, 2000),
      certificado: b.certificado === true,
      horas: Math.max(0, Math.min(200, Math.trunc(Number(b.horas)) || 0)),
      assinante: texto(b.assinante, 80),
      cargo: texto(b.cargo, 80),
      assinante2: texto(b.assinante2, 80),
      cargo2: texto(b.cargo2, 80),
    };
    await q('update eventos set agradecimento = $2 where id = $1', [ev.id, JSON.stringify(cfg)]);
    res.json(cfg);
  });

  app.post('/api/eventos/:id/materiais', admin, express.raw({ type: 'application/octet-stream', limit: ARQUIVO_MAXIMO }), async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const nome = texto(req.query.nome, 150).replace(/[\\/]/g, '-');
    const tipo = TIPOS[nome.toLowerCase().split('.').pop()];
    if (!nome.includes('.') || !tipo) throw new Erro(422, 'Anexe PDF, PowerPoint, Keynote, Word, Excel ou imagem.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro(422, 'Arquivo vazio.');
    const [{ total }] = await q('select coalesce(sum(tamanho), 0)::int as total from materiais where evento_id = $1', [ev.id]);
    if (total + req.body.length > TOTAL_MAXIMO) throw new Erro(422, 'O material deste evento passaria de 40 MB. Reduza os arquivos.');
    await q('insert into materiais (evento_id, nome, tipo, tamanho, conteudo) values ($1,$2,$3,$4,$5)', [ev.id, nome, tipo, req.body.length, req.body]);
    res.json(await listar(ev.id));
  });
  app.get('/api/materiais/:id', admin, async (req, res) => {
    const [m] = await q('select nome, tipo, conteudo from materiais where id = $1', [Number(req.params.id) || 0]);
    await baixar(res, m);
  });
  app.delete('/api/materiais/:id', admin, async (req, res) => {
    await q('delete from materiais where id = $1', [Number(req.params.id) || 0]);
    res.json({ ok: true });
  });

  app.get('/api/eventos/:id/certificado-previa', admin, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    enviarPdf(res, await certificadoDe(ev.id, ['Nome do Participante']), 'certificado-modelo');
  });
  // Um PDF com o certificado de todos os presentes, para imprimir ou arquivar.
  app.get('/api/eventos/:id/certificados.pdf', admin, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const presentes = await q(
      `select nome from participacoes where evento_id = $1 and status = 'ativo' and checkin_em is not null order by nome, id`,
      [ev.id],
    );
    if (!presentes.length) throw new Erro(409, 'Ainda não há presença confirmada neste evento.');
    let nomes = presentes.map((p) => p.nome);
    let sufixo = '';
    if (CERTIFICADOS_POR_PARTE && nomes.length > CERTIFICADOS_POR_PARTE) {
      const partes = Math.ceil(nomes.length / CERTIFICADOS_POR_PARTE);
      const parte = Number(req.query.parte);
      if (!Number.isInteger(parte) || parte < 1 || parte > partes) throw new Erro(422, `São ${nomes.length} presentes: baixe os certificados em ${partes} partes.`);
      nomes = nomes.slice((parte - 1) * CERTIFICADOS_POR_PARTE, parte * CERTIFICADOS_POR_PARTE);
      sufixo = `-parte-${parte}-de-${partes}`;
    }
    enviarPdf(res, await certificadoDe(ev.id, nomes), `certificados-${ev.slug}${sufixo}`);
  });
  // Tudo o que a prestação de contas do evento pede, num arquivo só.
  app.get('/api/eventos/:id/prestacao-contas.pdf', financas, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const comCertificados = req.query.certificados === '1';
    if (comCertificados && CERTIFICADOS_POR_PARTE && ev.presentes > CERTIFICADOS_POR_PARTE) {
      throw new Erro(422, `Com mais de ${CERTIFICADOS_POR_PARTE} presentes, gere sem os certificados e baixe-os em partes.`);
    }
    const pdf = await prestacaoDeContas(ev.id, { geradoPor: req.usuario.nome, comCertificados });
    res.set('Cache-Control', 'no-store'); // tem nome e CPF
    enviarPdf(res, pdf, `prestacao-de-contas-${ev.slug}`);
  });
  // Folha para assinar na porta: sai antes do evento, com os inscritos até a hora da impressão.
  app.get('/api/eventos/:id/lista-presenca.pdf', admin, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    const pdf = await listaDeAssinatura(ev.id, { geradoPor: req.usuario.nome });
    res.set('Cache-Control', 'no-store'); // tem nome de pessoas
    enviarPdf(res, pdf, `lista-de-presenca-${ev.slug}`);
  });
  app.get('/api/participantes/:id/certificado', admin, async (req, res) => {
    const [p] = await q(`select nome, evento_id, checkin_em, status from participacoes where id = $1`, [Number(req.params.id) || 0]);
    if (!p) throw new Erro(404, 'Participante não encontrado.');
    if (!p.checkin_em || p.status !== 'ativo') throw new Erro(409, 'O certificado é só para quem confirmou presença.');
    enviarPdf(res, await certificadoDe(p.evento_id, [p.nome]), 'certificado');
  });

  app.post('/api/eventos/:id/agradecimento/enviar', gestor, async (req, res) => {
    const ev = await eventoPorId(req.params.id);
    if (!emailLigado()) throw new Erro(409, 'O envio de e-mail ainda não está configurado neste painel.');
    const novos = await enfileirarAgradecimentos(ev.id, req.usuario.nome);
    if (!novos) throw new Erro(409, 'Não há presentes com e-mail aguardando o agradecimento.');
    res.json({ na_fila: novos });
  });

  // Links do e-mail: o convite da própria pessoa dá acesso ao material e ao certificado.
  async function presente(token) {
    const [p] = await q(
      `select p.nome, e.id as evento_id, e.nome as ev_nome, e.quando, e.local, e.agradecimento from participacoes p
       join eventos e on e.id = p.evento_id where p.token = $1 and p.status = 'ativo' and p.checkin_em is not null`,
      [token],
    );
    // Só depois que a equipe enviar o agradecimento.
    const [enviado] = p
      ? await q(`select 1 as ok from emails m join participacoes x on x.id = m.participacao_id where x.evento_id = $1 and m.tipo = 'agradecimento' limit 1`, [p.evento_id])
      : [];
    if (!enviado) throw new Erro(404, 'Arquivo indisponível.');
    return p;
  }
  app.get('/i/:token/material/:id', async (req, res) => {
    const p = await presente(req.params.token);
    const [m] = await q('select nome, tipo, conteudo from materiais where id = $1 and evento_id = $2', [Number(req.params.id) || 0, p.evento_id]);
    await baixar(res, m);
  });
  app.get('/i/:token/certificado', async (req, res) => {
    const p = await presente(req.params.token);
    const cfg = lerAgradecimento(p.agradecimento);
    if (!cfg.certificado) throw new Erro(404, 'Este evento não emite certificado.');
    enviarPdf(res, await certificadoDe(p.evento_id, [p.nome]), 'certificado');
  });
}
