// Assinatura das atas do Comitê pelo Autentique: envia o PDF, acompanha quem assinou e guarda o arquivo assinado.
// Convive com a assinatura pelo portal (senha): a secretaria escolhe o modo ao enviar a ata.
import { q, travarNumeracao, tx } from './db.js';
import { emSegundoPlano } from './execucao.js';
import { agendar } from './tarefas.js';
import { Erro } from './validar.js';
import { desenharAta } from './comite-ata.js';
import {
  autentiqueLigado, modoTeste, webhookLigado, criarDocumento, consultarDocumento, excluirDocumento,
  reenviarAssinaturas, baixarArquivo, webhookConfere,
} from './autentique.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VARREDURA_MS = 10 * 60_000;
const quando = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(); };

// ctx traz o que é do módulo do Comitê: perfis, registro de atividades, avisos e leitura da ata.
export function ligarAutentique(app, { membro, limite, ataDe, signatariosDe, ativos, secretaria, avisarMembros, anotar }) {
  const registrar = (acao, alvo, db = { q }) => db.q('insert into comite_registro (usuario_id, nome, acao, alvo) values (null, $1, $2, $3)', ['Autentique', acao, alvo]);
  const outros = []; // quem mais usa o Autentique (o cadastro do corretor) e quer saber do webhook
  const andamento = new Set(); // uma sincronização por ata de cada vez (varredura, webhook e botão podem coincidir)

  // Envio: cria o documento lá e só então muda a ata. Se algo falhar, nada muda aqui.
  async function enviar(req, a, signatarios, hash) {
    if (!autentiqueLigado()) throw new Erro(409, 'O Autentique ainda não está ligado neste portal. Peça a quem cuida do portal para rodar node ligar-autentique.mjs.');
    const contatos = await q(
      `select s.membro_id, s.nome, coalesce(nullif(trim(x.contato_email), ''), u.email) as email
       from comite_signatarios s join comite_membros x on x.id = s.membro_id left join usuarios u on u.id = x.usuario_id where s.ata_id = $1`,
      [a.id],
    );
    const email = new Map(contatos.map((c) => [c.membro_id, String(c.email || '').trim().toLowerCase()]));
    const semEmail = signatarios.filter((s) => !EMAIL.test(email.get(s.membro_id) || ''));
    if (semEmail.length) throw new Erro(422, `Falta um e-mail válido para: ${semEmail.map((s) => s.nome).join(', ')}. Cadastre em Membros.`);
    const repetidos = [...email.values()].filter((e, i, todos) => todos.indexOf(e) !== i);
    if (repetidos.length) throw new Erro(422, `O mesmo e-mail está em mais de um signatário (${repetidos[0]}). Cada um precisa do seu.`);

    const teste = modoTeste();
    const pdf = await desenharAta({ ata: { ...a, situacao: 'assinatura', assinatura_via: 'autentique', hash }, signatarios });
    const doc = await criarDocumento({
      nome: `${a.numero.replace('/', '-')} - Comitê de Ética Sincor-GO`,
      mensagem: 'Ata do Comitê de Ética do SINCOR-GO para a sua assinatura. Documento sigiloso.',
      pdf, signatarios: signatarios.map((s) => ({ email: email.get(s.membro_id) })), teste,
    });
    try {
      await tx(async (db) => {
        await db.q(`update comite_atas set situacao = 'assinatura', hash = $2, fechada_em = now(), assinatura_via = 'autentique', autentique_id = $3,
                    autentique_teste = $4, autentique_enviado_em = now(), autentique_erro = null where id = $1`, [a.id, hash, doc.id, teste]);
        for (const s of signatarios) {
          const lado = doc.signatures?.find((x) => String(x.email || '').toLowerCase() === email.get(s.membro_id));
          await db.q('update comite_signatarios set autentique_id = $3, email = $4 where ata_id = $1 and membro_id = $2', [a.id, s.membro_id, lado?.public_id ?? null, email.get(s.membro_id)]);
        }
        await anotar(req, `enviou para assinatura pelo Autentique${teste ? ' (modo teste)' : ''}`, a.numero, db);
      });
    } catch (e) {
      await excluirDocumento(doc.id).catch(() => {}); // não deixa documento órfão lá
      throw e;
    }
    await avisarMembros(signatarios.map((s) => s.membro_id), 'Há uma ata aguardando a sua assinatura. O pedido chegou por e-mail, do Autentique.', `/admin#/ata/${a.id}`);
  }

  // Confere no Autentique quem assinou e, quando todos assinaram, guarda o arquivo assinado.
  async function sincronizar(ataId) {
    if (andamento.has(ataId)) return;
    andamento.add(ataId);
    try {
      const [a] = await q('select * from comite_atas where id = $1', [ataId]);
      if (!a?.autentique_id || a.situacao !== 'assinatura') return;
      let doc;
      try {
        doc = await consultarDocumento(a.autentique_id);
      } catch (e) {
        await q('update comite_atas set autentique_erro = $2, autentique_checado_em = now() where id = $1', [a.id, e.message]);
        throw e;
      }
      const recusaram = [];
      for (const s of await signatariosDe(a.id)) {
        const lado = doc.signatures?.find((x) => x.public_id && x.public_id === s.autentique_id);
        if (!lado) continue;
        if (lado.viewed && !s.visto_em) await q('update comite_signatarios set visto_em = $3 where ata_id = $1 and membro_id = $2', [a.id, s.membro_id, quando(lado.viewed.created_at)]);
        if (lado.signed && !s.assinado_em) {
          await q('update comite_signatarios set assinado_em = $3, hash = $4, ip = $5, aparelho = $6, recusou_em = null, recusa_motivo = null where ata_id = $1 and membro_id = $2',
            [a.id, s.membro_id, quando(lado.signed.created_at), a.hash, String(lado.signed.ip || ''), 'Autentique']);
          await registrar(`${s.nome} assinou pelo Autentique`, a.numero);
        }
        if (lado.rejected && !s.recusou_em) {
          await q('update comite_signatarios set recusou_em = $3, recusa_motivo = $4 where ata_id = $1 and membro_id = $2',
            [a.id, s.membro_id, quando(lado.rejected.created_at), String(lado.rejected.reason || '').slice(0, 300) || null]);
          await registrar(`${s.nome} recusou a ata no Autentique`, a.numero);
          recusaram.push(s.nome);
        }
      }
      if (recusaram.length) {
        const equipe = (await ativos()).filter(secretaria).map((m) => m.id);
        await avisarMembros(equipe, `${recusaram.join(', ')} recusou a ata ${a.numero}.`, `/admin#/ata/${a.id}`);
      }
      const faltam = (await signatariosDe(a.id)).filter((s) => !s.assinado_em).length;
      await q('update comite_atas set autentique_checado_em = now(), autentique_erro = $2 where id = $1', [a.id, null]);
      // Teste nunca vira ata assinada: as assinaturas do sandbox não valem.
      if (faltam || a.autentique_teste) return;
      if (!doc.files?.signed) return;
      let arquivo;
      try {
        arquivo = await baixarArquivo(doc.files.signed);
      } catch (e) {
        await q('update comite_atas set autentique_erro = $2 where id = $1', [a.id, `Todos assinaram, mas o arquivo assinado ainda não foi baixado: ${e.message}`]);
        return;
      }
      const sha = (await import('node:crypto')).createHash('sha256').update(arquivo).digest('hex');
      const fechou = await tx(async (db) => {
        await travarNumeracao(db);
        const [feito] = await db.q(`update comite_atas set situacao = 'assinada' where id = $1 and situacao = 'assinatura' returning id`, [a.id]);
        if (!feito) return false;
        const [{ peca }] = await db.q('select coalesce(max(peca), 0) + 1 as peca from comite_documentos where ata_id = $1', [a.id]);
        const [d] = await db.q(
          `insert into comite_documentos (ata_id, peca, nome, tipo, tamanho, sha256, conteudo, autor_nome) values ($1,$2,$3,'application/pdf',$4,$5,$6,'Autentique') returning id`,
          [a.id, peca, `${a.numero.replace('/', '-')} assinada no Autentique.pdf`, arquivo.length, sha, arquivo],
        );
        await db.q('update comite_atas set autentique_arquivo_id = $2 where id = $1', [a.id, d.id]);
        await registrar('todos assinaram; arquivo assinado guardado', a.numero, db);
        return true;
      });
      if (fechou) await avisarMembros((await signatariosDe(a.id)).map((s) => s.membro_id), `A ata ${a.numero} foi assinada por todos.`, `/admin#/ata/${a.id}`);
    } finally {
      andamento.delete(ataId);
    }
  }

  // Reabrir: apaga o documento lá e limpa os dados do Autentique. Devolve um aviso se não conseguiu apagar.
  async function cancelar(a) {
    let aviso = null;
    if (a.autentique_id) {
      try { await excluirDocumento(a.autentique_id); } catch (e) { aviso = `não consegui apagar o documento no Autentique (${e.message}); apague pelo painel de lá`; }
    }
    return aviso;
  }
  const limparDaAta = (db, ataId) => Promise.all([
    db.q(`update comite_atas set assinatura_via = 'portal', autentique_id = null, autentique_teste = false, autentique_enviado_em = null, autentique_checado_em = null, autentique_erro = null where id = $1`, [ataId]),
    db.q('update comite_signatarios set autentique_id = null, visto_em = null, recusou_em = null, recusa_motivo = null where ata_id = $1', [ataId]),
  ]);

  // Estado do Autentique no portal (só a secretaria vê).
  app.get('/api/comite/autentique', membro('secretaria'), (req, res) => {
    res.json({ ligado: autentiqueLigado(), teste: modoTeste(), webhook: webhookLigado() });
  });
  app.post('/api/comite/atas/:id/autentique/atualizar', membro('secretaria'), limite(30), async (req, res) => {
    const a = await ataDe(req.params.id, req.membro);
    if (a.assinatura_via !== 'autentique' || a.situacao !== 'assinatura') throw new Erro(409, 'Esta ata não está esperando assinaturas pelo Autentique.');
    await sincronizar(a.id);
    res.json({ ok: true });
  });
  app.post('/api/comite/atas/:id/autentique/reenviar', membro('secretaria'), limite(10), async (req, res) => {
    const a = await ataDe(req.params.id, req.membro);
    if (a.assinatura_via !== 'autentique' || a.situacao !== 'assinatura') throw new Erro(409, 'Esta ata não está esperando assinaturas pelo Autentique.');
    const pendentes = (await signatariosDe(a.id)).filter((s) => !s.assinado_em && s.autentique_id);
    if (!pendentes.length) throw new Erro(409, 'Ninguém está com assinatura pendente.');
    await reenviarAssinaturas(pendentes.map((s) => s.autentique_id));
    await anotar(req, 'reenviou o pedido de assinatura pelo Autentique', a.numero);
    res.json({ ok: true, reenviados: pendentes.length });
  });

  // Webhook (opcional): o Autentique avisa na hora. Sem ele, a varredura abaixo resolve em até 10 minutos.
  // O aviso só serve de gatilho: o que vale é o que o Autentique responde à consulta.
  app.post('/api/autentique/webhook', limite(120), (req, res) => {
    if (!webhookLigado()) return res.status(404).json({ erro: 'Não encontrado.' });
    if (!webhookConfere(req.get('x-autentique-signature'), req.rawBody)) return res.status(401).json({ erro: 'Assinatura inválida.' });
    res.json({ ok: true });
    const dados = req.body?.event?.data || {};
    const documento = dados.object === 'signature' ? dados.document : dados.id;
    if (typeof documento !== 'string') return;
    emSegundoPlano(q('select id from comite_atas where autentique_id = $1', [documento])
      .then(([a]) => (a ? sincronizar(a.id) : Promise.all(outros.map((f) => f(documento)))))
      .catch((e) => console.error('webhook do Autentique:', e.message)));
  });

  // Varredura: o plano B do webhook. Só consulta atas que estão esperando assinatura pelo Autentique.
  const varrer = async () => {
    if (!autentiqueLigado()) return;
    for (const a of await q(`select id from comite_atas where situacao = 'assinatura' and assinatura_via = 'autentique' and autentique_id is not null`)) {
      await sincronizar(a.id).catch((e) => console.error('varredura do Autentique:', e.message));
    }
  };
  agendar('atas-assinaturas', VARREDURA_MS, varrer);

  return { enviar, cancelar, limparDaAta, sincronizar, tambemAvisar: (f) => outros.push(f) };
}
