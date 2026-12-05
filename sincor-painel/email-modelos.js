// Desenho dos e-mails. Tudo em tabelas e estilo na própria tag, que é o que Gmail e Outlook respeitam.
// d: dados do participante e do evento (veja dadosDoEmail, em email.js). site: endereço do painel.
import { diaEm, quandoPorExtenso, proximidadeDe, partesDaData } from './datas.js';
import { PRESIDENTE } from './diretoria.js';

const AZUL = '#002e5d';
const NOITE = '#001a38';
const OURO = '#d3a94f';
const TINTA = '#0e1622';
const SUAVE = '#667085';
const FONTE = "Poppins,'Segoe UI',Helvetica,Arial,sans-serif";

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function lerAgradecimento(valor) {
  let c = {};
  try { c = JSON.parse(valor || '{}'); } catch { /* usa o padrão */ }
  // Sem nada salvo, o certificado já sai com a assinatura do presidente.
  return {
    assunto: '', mensagem: '', certificado: false, horas: 0,
    assinante: PRESIDENTE.nome, cargo: PRESIDENTE.cargo, assinante2: '', cargo2: '', ...c,
  };
}

export const tamanhoLegivel = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1).replace('.', ',')} MB`);

// ---------- Peças ----------
export const rotulo = (texto, cor = OURO) =>
  `<div style="font-size:11px;font-weight:700;letter-spacing:2.5px;text-transform:uppercase;color:${cor}">${esc(texto)}</div>`;

export const paragrafo = (html, extra = '') => `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#344054;${extra}">${html}</p>`;

export function botao(link, texto, { fundo = OURO, cor = '#14213d' } = {}) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:6px 0 4px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="${fundo}" style="background:${fundo};border-radius:999px">
<a href="${esc(link)}" style="display:inline-block;padding:16px 42px;font-family:${FONTE};font-size:16px;font-weight:700;color:${cor};text-decoration:none">${esc(texto)}&nbsp;&nbsp;&rarr;</a>
</td></tr></table></td></tr></table>`;
}

// Cartão do evento, no formato de ingresso: bloco da data à esquerda, nome e local à direita.
function cartaoEvento(d) {
  const p = partesDaData(d.ev_quando);
  const data = p
    ? `<td width="112" align="center" valign="middle" bgcolor="${AZUL}" style="background:${AZUL};border-radius:18px 0 0 18px;padding:18px 6px;color:#ffffff">
<div style="font-size:11px;font-weight:700;letter-spacing:2px;color:${OURO};text-transform:uppercase">${esc(p.semana)}</div>
<div style="font-size:42px;font-weight:800;line-height:1.05;margin:2px 0">${esc(p.dia)}</div>
<div style="font-size:13px;font-weight:700;letter-spacing:3px;text-transform:uppercase">${esc(p.mes)}</div></td>`
    : '';
  const detalhe = [p?.hora ? `${p.hora} h` : '', d.ev_local].filter(Boolean);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:4px 0 22px"><tr>
${data}<td valign="middle" style="background:#f4f6fa;border:1px solid #e3e8f0;${p ? 'border-left:2px dashed #cfd7e4;border-radius:0 18px 18px 0;' : 'border-radius:18px;'}padding:18px 20px">
<div style="font-size:17px;font-weight:700;line-height:1.35;color:${TINTA}">${esc(d.ev_nome)}</div>
${detalhe.map((t) => `<div style="font-size:13.5px;line-height:1.5;color:${SUAVE};margin-top:6px">${esc(t)}</div>`).join('')}
</td></tr></table>`;
}

export const passos = (lista) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">
${lista.map((t, i) => `<tr><td width="44" valign="top" style="padding:0 0 12px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="30" height="30" align="center" valign="middle" bgcolor="#fbf1da" style="background:#fbf1da;border-radius:15px;font-size:13px;font-weight:700;color:#7a5200">${i + 1}</td></tr></table></td>
<td valign="middle" style="padding:0 0 12px;font-size:14.5px;line-height:1.55;color:#344054">${esc(t)}</td></tr>`).join('')}</table>`;

const CORES_ARQUIVO = { PDF: '#c4322b', PPT: '#d35230', PPTX: '#d35230', KEY: '#1673e6', DOC: '#2b579a', DOCX: '#2b579a', XLS: '#217346', XLSX: '#217346' };
function arquivo(m, url) {
  const tipo = (m.nome.split('.').pop() || '').toUpperCase().slice(0, 4);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:#ffffff;border:1px solid #e3e8f0;border-radius:14px;margin:0 0 10px"><tr>
<td width="66" align="center" valign="middle" style="padding:12px 0 12px 12px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="46" height="52" align="center" valign="middle" bgcolor="${CORES_ARQUIVO[tipo] || '#475467'}" style="background:${CORES_ARQUIVO[tipo] || '#475467'};border-radius:8px;font-size:11px;font-weight:700;color:#ffffff">${esc(tipo)}</td></tr></table></td>
<td valign="middle" style="padding:12px 10px">
<a href="${esc(url)}" style="font-size:14.5px;font-weight:700;color:${TINTA};text-decoration:none;word-break:break-word">${esc(m.nome)}</a>
<div style="font-size:12px;color:${SUAVE};margin-top:2px">${esc(tamanhoLegivel(m.tamanho))}</div></td>
<td width="86" align="right" valign="middle" style="padding:12px 16px 12px 0"><a href="${esc(url)}" style="font-size:13px;font-weight:700;color:#1a5296;text-decoration:none">Baixar</a></td>
</tr></table>`;
}

const blocoCertificado = (url) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:22px 0 6px"><tr>
<td align="center" bgcolor="${AZUL}" style="background:${AZUL};border-radius:20px;padding:28px 24px 26px">
${rotulo('Certificado')}
<div style="font-size:21px;font-weight:700;color:#ffffff;margin:8px 0 6px">Seu certificado está pronto</div>
<div style="font-size:13.5px;line-height:1.6;color:#c7d6ea;margin:0 0 16px">Ele segue em anexo, em PDF. Você também pode baixar pelo botão.</div>
${botao(url, 'Baixar certificado')}</td></tr></table>`;

// ---------- Moldura ----------
export function moldura({ site, d, previa, chapeu, titulo, miolo, motivo }) {
  const parceiro = d.parceiro_id && d.parceiro_logo
    ? `<tr><td align="center" style="background:#ffffff;padding:20px 24px 0">
<div style="font-size:10px;font-weight:700;letter-spacing:2.5px;text-transform:uppercase;color:#98a2b3;margin-bottom:10px">Apoio</div>
<img src="${esc(site)}/logo/parceiro/${Number(d.parceiro_id)}" alt="${esc(d.parceiro_nome)}" height="44" style="display:block;height:44px;width:auto;max-width:200px;border:0"></td></tr>`
    : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700;800&display=swap" rel="stylesheet"><title>${esc(titulo)}</title></head>
<body style="margin:0;padding:0;background:#e8ecf3;font-family:${FONTE};color:${TINTA};-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(previa)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#e8ecf3" style="background:#e8ecf3"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;border-collapse:separate;background:#ffffff;border-radius:26px;overflow:hidden;box-shadow:0 24px 60px -30px rgba(0,26,56,.45)">
<tr><td align="center" bgcolor="${AZUL}" style="background:${AZUL};background-image:linear-gradient(150deg,#0d4a8c 0%,${AZUL} 45%,${NOITE} 100%);padding:36px 24px 30px">
<img src="${esc(site)}/marca/sincor-go-40-anos.png" width="290" alt="Sincor-GO 40 anos" style="display:block;width:100%;max-width:290px;height:auto;border:0;color:#ffffff;font-size:22px;font-weight:700">
</td></tr>
<tr><td height="4" bgcolor="${OURO}" style="background:${OURO};background-image:linear-gradient(90deg,#a9802f,#f0d48f 50%,#a9802f);font-size:0;line-height:0">&nbsp;</td></tr>
${parceiro}
<tr><td style="padding:30px 32px 6px">
${rotulo(chapeu, '#a07a2a')}
<h1 style="margin:10px 0 20px;font-size:27px;line-height:1.22;font-weight:800;letter-spacing:-.4px;color:${TINTA}">${esc(titulo)}</h1>
${miolo}</td></tr>
<tr><td style="padding:22px 32px 0"><div style="border-top:1px solid #e6eaf1;font-size:0">&nbsp;</div></td></tr>
<tr><td style="padding:0 32px 26px;font-size:12px;line-height:1.6;color:#8a94a6">${esc(motivo)}</td></tr>
<tr><td align="center" bgcolor="${NOITE}" style="background:${NOITE};padding:24px">
<div style="font-size:13px;font-weight:700;color:#ffffff">Sindicato dos Corretores de Seguros de Goiás</div>
<div style="font-size:12px;margin-top:8px"><a href="https://www.sincorgo.com.br" style="color:${OURO};text-decoration:none">www.sincorgo.com.br</a>
<span style="color:#4b6286">&nbsp;&nbsp;|&nbsp;&nbsp;</span><a href="https://www.instagram.com/sincorgoias/" style="color:${OURO};text-decoration:none">@sincorgoias</a></div>
</td></tr></table></td></tr></table></body></html>`;
}

// ---------- Os quatro e-mails ----------
// tipo: 'confirmacao' (inscrição ou ingresso), 'lembrete' ou 'agradecimento'.
export function montarEmail(tipo, d, { site = '', agora = new Date() } = {}) {
  return tipo === 'agradecimento' ? agradecimento(d, site) : convite(tipo, d, site, agora);
}

function convite(tipo, d, site, agora) {
  const primeiro = String(d.nome).split(' ')[0];
  const ingresso = d.ev_tipo === 'ingresso';
  const faltaFoto = ingresso && !d.tem_foto;
  const lembrete = tipo === 'lembrete';
  const link = `${site}/i/${d.token}`;
  const proximidade = proximidadeDe(d.ev_quando, agora);
  const espera = d.status === 'espera';
  const vaga = !lembrete && !espera && Boolean(d.promovido_em);
  const assunto = lembrete
    ? `É ${proximidade}: ${d.ev_nome}`
    : espera ? `Lista de espera: ${d.ev_nome}`
      : vaga ? `Abriu uma vaga: ${d.ev_nome}` : ingresso ? `Seu ingresso: ${d.ev_nome}` : `Inscrição confirmada: ${d.ev_nome}`;
  const chapeu = lembrete ? 'Lembrete do evento' : espera ? 'Lista de espera' : ingresso ? 'Ingresso nominal' : 'Inscrição confirmada';
  const titulo = lembrete ? `${primeiro}, é ${proximidade}!`
    : espera ? `${primeiro}, você está na lista de espera`
      : vaga ? `${primeiro}, abriu uma vaga para você` : ingresso ? `${primeiro}, seu ingresso foi emitido` : `${primeiro}, seu lugar está garantido`;
  const abertura = lembrete
    ? 'Estamos esperando você. Confira os dados e deixe o seu convite à mão.'
    : espera ? 'As vagas deste evento acabaram. Se abrir uma, avisamos por este e-mail.'
      : vaga ? 'A sua inscrição está confirmada. Veja os dados do evento.'
        : ingresso ? 'Guarde este e-mail: é por ele que você chega ao seu ingresso.' : 'Que bom ter você com a gente. Veja os dados do evento.';
  const roteiro = espera ? ['Não precisa fazer nada agora.', 'Se abrir uma vaga, você recebe a confirmação.', 'Sem a confirmação, a entrada não está garantida.'] : faltaFoto
    ? ['Abra o seu convite pelo botão abaixo.', 'Envie uma selfie: ela libera o QR Code do seu ingresso.', 'Na entrada, apresente o QR Code. O ingresso é pessoal e de uso único.']
    : ingresso
      ? ['Abra o seu convite pelo botão abaixo.', 'Na entrada, apresente o QR Code.', 'O ingresso é pessoal, intransferível e vale uma única vez.']
      : ['Abra o seu convite pelo botão abaixo.', 'Na recepção, mostre o QR Code para confirmar a presença.', 'Com a presença confirmada, você concorre aos sorteios.'];
  const botaoTexto = espera ? 'Ver minha inscrição' : faltaFoto ? 'Enviar minha foto' : 'Abrir meu convite';
  const miolo = `${paragrafo(esc(abertura))}${cartaoEvento(d)}${passos(roteiro)}${botao(link, botaoTexto)}
<p style="margin:14px 0 0;font-size:12px;line-height:1.5;color:#98a2b3;text-align:center">Se o botão não abrir, copie este endereço:<br><a href="${esc(link)}" style="color:#1a5296;word-break:break-all">${esc(link)}</a></p>`;
  const html = moldura({
    site, d, chapeu, titulo, miolo,
    previa: [d.ev_nome, quandoPorExtenso(d.ev_quando)].filter(Boolean).join(' · '),
    motivo: `Você recebeu este e-mail porque há ${ingresso ? 'um ingresso' : 'uma inscrição'} em seu nome neste evento do Sincor-GO. O link do convite é pessoal: não repasse.`,
  });
  const texto = [titulo, '', abertura, '', `Evento: ${d.ev_nome}`, d.ev_quando ? `Quando: ${quandoPorExtenso(d.ev_quando)}` : null, d.ev_local ? `Local: ${d.ev_local}` : null,
    '', ...roteiro.map((t, i) => `${i + 1}. ${t}`), '', `${botaoTexto}: ${link}`, '', 'Sincor-GO. O link do convite é pessoal: não repasse.']
    .filter((l) => l !== null).join('\n');
  return { assunto, html, texto };
}

function agradecimento(d, site) {
  const cfg = lerAgradecimento(d.ev_agradecimento);
  const primeiro = String(d.nome).split(' ')[0];
  const materiais = d.materiais || [];
  const assunto = cfg.assunto || `Obrigado pela presença: ${d.ev_nome}`;
  const titulo = `${primeiro}, obrigado pela presença!`;
  const mensagem = cfg.mensagem || `Foi uma alegria ter você no evento ${d.ev_nome}. Obrigado por participar!`;
  const links = materiais.map((m) => ({ ...m, url: `${site}/i/${d.token}/material/${m.id}` }));
  const certificado = cfg.certificado ? `${site}/i/${d.token}/certificado` : null;
  const miolo = `${mensagem.split(/\n{2,}/).map((p) => paragrafo(esc(p).replace(/\n/g, '<br>'))).join('')}
${cartaoEvento(d)}
${links.length ? `${rotulo('Material da apresentação', '#a07a2a')}<div style="height:12px;font-size:0">&nbsp;</div>${links.map((m) => arquivo(m, m.url)).join('')}` : ''}
${certificado ? blocoCertificado(certificado) : ''}
<div style="height:18px;font-size:0">&nbsp;</div>
${paragrafo('Conte para a gente o que achou. Leva menos de um minuto.', 'text-align:center')}${botao(`${site}/i/${d.token}#avaliar`, 'Avaliar o evento', { fundo: '#002e5d', cor: '#ffffff' })}`;
  const html = moldura({
    site, d, chapeu: 'Depois do evento', titulo, miolo,
    previa: links.length ? `O material de ${d.ev_nome} está aqui.` : mensagem.slice(0, 90),
    motivo: 'Você recebeu este e-mail porque confirmou presença neste evento do Sincor-GO. Os links são pessoais: não repasse.',
  });
  const texto = [titulo, '', mensagem, '', ...links.map((m) => `${m.nome}: ${m.url}`), certificado ? `Certificado: ${certificado}` : null, `Avaliar o evento: ${site}/i/${d.token}#avaliar`, '', 'Sincor-GO']
    .filter((l) => l !== null).join('\n');
  return { assunto, html, texto };
}

// Participante de mentira, para mostrar os modelos antes de haver inscritos.
export const exemploDe = (ev, materiais = []) => ({
  nome: 'Maria Exemplo da Silva', token: 'exemplo', tem_foto: false, checkin_em: new Date(),
  ev_id: ev.id, ev_nome: ev.nome, ev_quando: ev.quando || `${diaEm(new Date())}T19:00`, ev_local: ev.local, ev_tipo: ev.tipo,
  ev_agradecimento: ev.agradecimento, ev_lembrete_em: ev.lembrete_em, parceiro_id: ev.parceiro_id, parceiro_nome: ev.parceiro_nome, parceiro_logo: ev.parceiro_logo, materiais,
});
