// Datas no horário de Goiânia. O campo "quando" do evento é texto: "AAAA-MM-DDTHH:MM".
export const FUSO = 'America/Sao_Paulo';

export const diaEm = (data) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(data);
export const horaEm = (data) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', hourCycle: 'h23' }).format(data));
export const horarioEm = (data) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(data);
export const somarDia = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export function quandoPorExtenso(quando) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(quando || '');
  if (!m) return quando || '';
  const texto = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(`${m[1]}T12:00:00Z`));
  return `${texto.charAt(0).toUpperCase()}${texto.slice(1)}${m[2] ? `, às ${m[2]}` : ''}`;
}

// Pedaços da data para o cartão do e-mail e o certificado.
export function partesDaData(quando) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(quando || '');
  if (!m) return null;
  const d = new Date(`${m[1]}T12:00:00Z`);
  const f = (opcoes) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', ...opcoes }).format(d).replace('.', '');
  return { dia: m[1].slice(8), mes: f({ month: 'short' }), semana: f({ weekday: 'short' }), ano: m[1].slice(0, 4), hora: m[2] || null };
}
export const dataPorExtenso = (quando) =>
  /^\d{4}-\d{2}-\d{2}/.test(quando || '')
    ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${quando.slice(0, 10)}T12:00:00Z`))
    : '';

// "hoje", "amanhã" ou "em breve", em relação a agora.
export function proximidadeDe(quando, agora = new Date()) {
  const dia = String(quando || '').slice(0, 10);
  const hoje = diaEm(agora);
  return dia === hoje ? 'hoje' : dia === somarDia(hoje, 1) ? 'amanhã' : 'em breve';
}
