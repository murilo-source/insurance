// Visitas à sede do sindicato, fora dos eventos: quem entrou, por quê e quando saiu.
import { q } from './db.js';
import { Erro, texto, soDigitos, cpfValido, mascararCpf, celulaCsv } from './validar.js';
import { FUSO, diaEm } from './datas.js';

export const MOTIVOS = ['Atendimento', 'Associação', 'Curso ou treinamento', 'Reunião', 'Documentos', 'Outro'];
const DIA = `to_char(entrada at time zone '${FUSO}', 'YYYY-MM-DD')`;
const COLUNAS = 'id, nome, cpf, empresa, telefone, motivo, observacao, entrada, saida, registrado_por';

async function doMes(consulta) {
  const mes = /^\d{4}-\d{2}$/.test(consulta.mes) ? consulta.mes : diaEm(new Date()).slice(0, 7);
  const busca = texto(consulta.busca, 80).replace(/[\\%_]/g, '\\$&');
  const linhas = await q(
    `select ${COLUNAS} from visitas where left(${DIA}, 7) = $1
       and ($2 = '' or nome ilike '%' || $2 || '%' or coalesce(empresa, '') ilike '%' || $2 || '%')
     order by entrada desc limit 5000`,
    [mes, busca],
  );
  return { mes, linhas };
}
const semCpf = (v) => ({ ...v, cpf: v.cpf ? mascararCpf(v.cpf) : null });

export function rotasVisitas(app, { admin, equipe }) {
  app.get('/api/visitas', equipe, async (req, res) => {
    const { mes, linhas } = await doMes(req.query);
    const hoje = await q(`select ${COLUNAS} from visitas where ${DIA} = $1 or (saida is null and entrada > now() - interval '24 hours') order by saida is not null, entrada desc`, [diaEm(new Date())]);
    res.json({ mes, motivos: MOTIVOS, hoje: hoje.map(semCpf), itens: linhas.map(semCpf) });
  });
  // Quem já veio ou já se inscreveu não precisa ditar tudo de novo.
  app.get('/api/visitas/pessoa', equipe, async (req, res) => {
    const cpf = soDigitos(req.query.cpf);
    if (!cpfValido(cpf)) return res.json({ pessoa: null });
    const [visita] = await q('select nome, empresa, telefone from visitas where cpf = $1 order by id desc limit 1', [cpf]);
    const [inscrito] = visita ? [] : await q('select nome, empresa, telefone from participacoes where cpf = $1 order by id desc limit 1', [cpf]);
    res.json({ pessoa: visita || inscrito || null });
  });
  app.post('/api/visitas', equipe, async (req, res) => {
    const b = req.body || {};
    const nome = texto(b.nome, 120);
    if (nome.length < 3) throw new Erro(422, 'Informe o nome de quem está visitando.');
    const cpf = soDigitos(b.cpf);
    if (cpf && !cpfValido(cpf)) throw new Erro(422, 'CPF inválido.');
    const telefone = soDigitos(b.telefone);
    if (telefone && (telefone.length < 10 || telefone.length > 11)) throw new Erro(422, 'Informe o celular com DDD, ou deixe em branco.');
    if (!MOTIVOS.includes(b.motivo)) throw new Erro(422, 'Escolha o motivo da visita.');
    const [v] = await q(
      'insert into visitas (nome, cpf, empresa, telefone, motivo, observacao, registrado_por) values ($1,$2,$3,$4,$5,$6,$7) returning id',
      [nome, cpf || null, texto(b.empresa, 120) || null, telefone || null, b.motivo, texto(b.observacao, 300) || null, req.usuario.nome],
    );
    res.json({ id: v.id });
  });
  app.post('/api/visitas/:id/saida', equipe, async (req, res) => {
    const r = await q('update visitas set saida = now() where id = $1 and saida is null returning id', [Number(req.params.id) || 0]);
    if (!r.length) throw new Erro(409, 'A saída já estava registrada.');
    res.json({ ok: true });
  });
  app.delete('/api/visitas/:id', admin, async (req, res) => {
    await q('delete from visitas where id = $1', [Number(req.params.id) || 0]);
    res.json({ ok: true });
  });
  app.get('/api/visitas.csv', admin, async (req, res) => {
    const { mes, linhas } = await doMes(req.query);
    const quando = (v) => (v ? new Date(v).toLocaleString('pt-BR', { timeZone: FUSO }) : '');
    const cab = ['Entrada', 'Saída', 'Nome', 'CPF', 'Corretora', 'Celular', 'Motivo', 'Observação', 'Registrado por'];
    const corpo = linhas.map((v) => [quando(v.entrada), quando(v.saida), v.nome, v.cpf, v.empresa, v.telefone, v.motivo, v.observacao, v.registrado_por].map(celulaCsv).join(';'));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="visitas-${mes}.csv"` });
    res.send(`﻿${[cab.map(celulaCsv).join(';'), ...corpo].join('\r\n')}`);
  });
}
