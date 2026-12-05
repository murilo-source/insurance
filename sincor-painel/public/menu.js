// Menu do painel: um só, igual em todas as telas.
// Tela larga: coluna à esquerda, em grupos. Celular e tablet: barra embaixo com o principal
// e o resto em "Mais", nos mesmos grupos e na mesma ordem.
const glifo = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const GLIFO = {
  inicio: glifo('<path d="M4 11l8-6.500 8 6.500"/><path d="M6 9.800V19a1 1 0 0 0 1 1h3.500v-5h3v5H17a1 1 0 0 0 1-1V9.800"/>'),
  eventos: glifo('<rect x="3.500" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.500 10h17"/>'),
  visitas: glifo('<path d="M14 4.500h4A1.500 1.500 0 0 1 19.500 6v12a1.500 1.500 0 0 1-1.500 1.500h-4"/><path d="M4 12h10M10.500 8.500L14 12l-3.500 3.500"/>'),
  votacoes: glifo('<path d="M5 13.500V19a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 19v-5.500"/><path d="M3.500 13.500h17"/><path d="M9 9.500l2.200 2.200L15.500 7"/><rect x="7" y="3.500" width="10" height="10" rx="1.500"/>'),
  comunicacao: glifo('<path d="M4.500 5.500h15A1.500 1.500 0 0 1 21 7v8.500a1.500 1.500 0 0 1-1.500 1.500H10l-4.500 3.500V17h-1A1.500 1.500 0 0 1 3 15.500V7a1.500 1.500 0 0 1 1.500-1.500z"/><path d="M7.500 9.500h9M7.500 13h5.500"/>'),
  resultados: glifo('<path d="M4 20h16"/><path d="M7 20v-6M12 20V6M17 20v-9"/>'),
  associados: glifo('<circle cx="9" cy="9" r="3.500"/><path d="M2.500 19.500c.8-3.200 3.300-4.800 6.500-4.800s5.700 1.600 6.500 4.800"/><path d="M16 5.800a3.300 3.300 0 0 1 0 6.400M18.500 15.200c1.600.7 2.600 2.100 3 4.300"/>'),
  parceiros: glifo('<path d="M12 3.500l7 2.800v5.200c0 4.300-2.900 7.600-7 9-4.100-1.400-7-4.700-7-9V6.300z"/><path d="M9 12l2.200 2.200L15 10.300"/>'),
  equipe: glifo('<circle cx="12" cy="8.500" r="3.500"/><path d="M5 20c.9-3.600 3.600-5.300 7-5.300s6.100 1.700 7 5.300"/>'),
  facial: glifo('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 10v1M15 10v1M9.500 15.500c1.500 1 3.500 1 5 0"/>'),
  comite: glifo('<path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-2.500 6a2.700 2.700 0 0 0 5 0zM19 7l-2.500 6a2.700 2.700 0 0 0 5 0z"/>'),
  processos: glifo('<path d="M3.500 7A1.500 1.500 0 0 1 5 5.500h4l2 2h8A1.500 1.500 0 0 1 20.500 9v8.500A1.500 1.500 0 0 1 19 19H5a1.500 1.500 0 0 1-1.500-1.500z"/><path d="M7.500 12.500h9M7.500 15.500h5"/>'),
  demandas: glifo('<path d="M4 13l2.500-7.500h11L20 13v5.500a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 13h5l1 2.500h4L15 13h5"/>'),
  agenda: glifo('<rect x="3.500" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.500 10h17M8.500 15l2.200 2.200 4.800-4.400"/>'),
  atas: glifo('<path d="M6 3.500h8.500L19 8v12.500H6z"/><path d="M14.500 3.500V8H19"/><path d="M9 16c1.500-3 2.500-3 2.500-1s1 2 2 .500 1.500-.500 2 .500"/>'),
  'comite-documentos': glifo('<path d="M4 6.500A1.500 1.500 0 0 1 5.500 5H9l2 2h7.500A1.500 1.500 0 0 1 20 8.500V18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M12 16v-5M9.500 13l2.500-2.500 2.500 2.500"/>'),
  cadastros: glifo('<path d="M6 3.500h8.500L19 8v12.500H6z"/><path d="M14.500 3.500V8H19"/><circle cx="12.500" cy="12.500" r="2"/><path d="M8.800 18c.5-1.700 1.800-2.500 3.700-2.500s3.200.8 3.700 2.500"/>'),
  filiacao: glifo('<path d="M6 3.500h8.500L19 8v12.500H6z"/><path d="M14.500 3.500V8H19"/><circle cx="12.500" cy="12.500" r="2"/><path d="M8.800 18c.5-1.700 1.800-2.500 3.700-2.500s3.200.8 3.700 2.500"/>'),
  emails: glifo('<rect x="3" y="5.500" width="18" height="13" rx="2.500"/><path d="M3.500 7.500l8.500 6 8.500-6"/>'),
  whatsapp: glifo('<path d="M4 20l1.200-4A8 8 0 1 1 8.300 18.900z"/><path d="M9.200 9.200c.3 2.700 2.900 5.300 5.600 5.600l1.100-1.300-2-1-.9.6c-.8-.4-1.600-1.200-2-2l.6-.9-1-2z"/>'),
  'comite-membros': glifo('<circle cx="9" cy="9" r="3.500"/><path d="M2.500 19.500c.8-3.200 3.300-4.800 6.500-4.800s5.700 1.600 6.500 4.800"/><path d="M17 8v6M14 11h6"/>'),
  publicacoes: glifo('<rect x="3.500" y="4.500" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.700"/><path d="M5 17.500l4.500-4.200 3 2.700 3-3 4 4"/>'),
  membros: glifo('<circle cx="9" cy="8.500" r="3.200"/><path d="M3 19.500c.8-3.300 3.200-5 6-5s5.200 1.700 6 5"/><rect x="15" y="9.500" width="6" height="5" rx="1.200"/><path d="M16.300 9.500V8a1.700 1.700 0 0 1 3.400 0v1.500"/>'),
  'membros-comite': glifo('<path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-2.500 6a2.700 2.700 0 0 0 5 0zM19 7l-2.500 6a2.700 2.700 0 0 0 5 0z"/>'),
  'membros-registro': glifo('<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>'),
  exclusoes: glifo('<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500"/><path d="M10.500 11v5M13.500 11v5"/>'),
  ajuda: glifo('<circle cx="12" cy="12" r="8.500"/><path d="M9.600 9.300a2.500 2.500 0 0 1 4.800.9c0 1.700-2.400 2.200-2.400 3.600"/><path d="M12 16.800v.2"/>'),
  suporte: glifo('<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3.500"/><path d="M6 6l3.500 3.500M18 6l-3.500 3.500M6 18l3.500-3.500M18 18l-3.500-3.500"/>'),
  'assoc-painel': glifo('<path d="M4 15.500a8 8 0 1 1 16 0"/><path d="M12 15.500l3.500-4.500"/><circle cx="12" cy="15.500" r="1.300"/><path d="M4 19.500h16"/>'),
  contribuicoes: glifo('<rect x="3" y="6" width="18" height="12.500" rx="2.500"/><path d="M3 10h18"/><path d="M7 14.500h4"/><circle cx="16.500" cy="14.500" r="1.200"/>'),
  'assoc-pedidos': glifo('<path d="M4 13l2.500-7.500h11L20 13v5.500a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 13h5l1 2.500h4L15 13h5"/>'),
  beneficios: glifo('<rect x="3.500" y="9" width="17" height="11" rx="1.500"/><path d="M2.500 9h19v-.5A1.500 1.500 0 0 0 20 7H4a1.500 1.500 0 0 0-1.500 1.500z"/><path d="M12 7v13"/><path d="M12 7c-1.800-3.300-5.500-3.300-5.500-1 0 1 1 1 5.500 1zM12 7c1.800-3.300 5.500-3.300 5.500-1 0 1-1 1-5.500 1z"/>'),
  'assoc-ajustes': glifo('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  mais: glifo('<circle cx="5.500" cy="12" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="18.500" cy="12" r="1.500"/>'),
};

// O portal tem dois módulos, cada um com o seu menu. [tela, nome, na barra do celular?]
export const GRUPOS = [
  { titulo: 'Dia a dia', itens: [['inicio', 'Início', true], ['eventos', 'Eventos', true], ['visitas', 'Visitas'], ['votacoes', 'Votações']] },
  { titulo: 'Acompanhamento', itens: [['resultados', 'Resultados', true]] },
  { titulo: 'Cadastros', itens: [['parceiros', 'Parceiros'], ['exclusoes', 'Exclusões']] },
  { titulo: 'Em teste', itens: [['facial', 'Teste facial']] },
];
// Cada perfil de Eventos vê só o que usa.
const PORTARIA = [{ titulo: 'Dia a dia', itens: [['eventos', 'Eventos', true], ['visitas', 'Visitas', true]] }];
const ORGANIZADOR = [
  { titulo: 'Dia a dia', itens: [['inicio', 'Início', true], ['eventos', 'Eventos', true], ['visitas', 'Visitas', true]] },
  { titulo: 'Acompanhamento', itens: [['resultados', 'Resultados', true]] },
  { titulo: 'Cadastros', itens: [['parceiros', 'Parceiros']] },
];
const FINANCEIRO = [{ titulo: 'Dia a dia', itens: [['eventos', 'Eventos', true]] }];
// E-mails e WhatsApp dos dois lados (eventos e Comitê). Editor e publicador só cuidam das publicações do site.
const COMUNICACAO = [
  { titulo: 'Mensagens', itens: [['comunicacao', 'E-mails', true], ['filiacao', 'Filiação', true], ['whatsapp', 'WhatsApp', true]] },
  { titulo: 'Site', itens: [['publicacoes', 'Publicações', true]] },
];
const SO_PUBLICACOES = [{ titulo: 'Site', itens: [['publicacoes', 'Publicações', true]] }];
// Membros e acessos: pessoas e módulos; a composição do Comitê é de quem preside ou secretaria.
const MEMBROS = [{ titulo: 'Acessos', itens: [['membros', 'Pessoas', true], ['membros-comite', 'Comitê', true], ['membros-registro', 'Registro', true]] }];
const COMITE = [
  { titulo: 'Dia a dia', itens: [['comite', 'Painel', true], ['processos', 'Processos', true], ['demandas', 'Demandas'], ['agenda', 'Agenda', true], ['atas', 'Atas', true]] },
  { titulo: 'Cadastros', itens: [['comite-documentos', 'Documentos'], ['comite-membros', 'Membros']] },
];

// Associados: quadro, contribuições e pedidos no dia a dia; benefícios da área; ajustes só do gestor.
const ASSOCIADOS = [
  { titulo: 'Dia a dia', itens: [['assoc-painel', 'Painel', true], ['associados', 'Quadro', true], ['contribuicoes', 'Contribuições', true], ['assoc-pedidos', 'Pedidos', true]] },
  { titulo: 'Área do associado', itens: [['beneficios', 'Benefícios']] },
  { titulo: 'Gestão', itens: [['assoc-ajustes', 'Ajustes']] },
];

// Ajuda e suporte: iguais para todos.
const AJUDA = [{ titulo: 'Ajuda e suporte', itens: [['ajuda', 'Instruções', true], ['suporte', 'Chamados', true]] }];

// perfil: o que eu tenho em cada módulo (montado em admin.js a partir de /api/eu).
export function gruposDe(p, modulo = 'eventos') {
  if (modulo === 'ajuda') return AJUDA;
  if (modulo === 'associados') {
    if (!p.associados) return [];
    return ASSOCIADOS.map((g) => ({ ...g, itens: g.itens.filter(([t]) => t !== 'assoc-ajustes' || p.associados === 'gestor') })).filter((g) => g.itens.length);
  }
  if (modulo === 'comunicacao') return p.comunicacaoCompleta ? COMUNICACAO : p.comunicacao ? SO_PUBLICACOES : [];
  if (modulo === 'membros') {
    return MEMBROS.map((g) => ({ ...g, itens: g.itens.filter(([t]) => (t === 'membros-comite' ? p.gereComite || p.montar : p.membros)) }))
      .filter((g) => g.itens.length);
  }
  if (modulo !== 'comite') return { gestor: GRUPOS, organizador: ORGANIZADOR, financeiro: FINANCEIRO, portaria: PORTARIA }[p.eventos] || [];
  // Os cadastros de corretor (pedidos ainda sem decisão) são da secretaria.
  if (p.comite) return p.secretaria ? COMITE.map((g) => (g.titulo === 'Dia a dia' ? { ...g, itens: [...g.itens, ['cadastros', 'Admissões']] } : g)) : COMITE;
  return [];
}
let atuais = GRUPOS;
const TELA_MAIS = { eventos: 'mais', comite: 'comite-mais', associados: 'assoc-mais' };

const endereco = (tela) => (tela === 'facial' ? '/admin/facial' : `/admin#/${tela}`);
const link = ([tela, nome, naBarra], classe = '') =>
  `<a href="${endereco(tela)}" data-secao="${tela}" class="${naBarra ? '' : 'extra'} ${classe}">${GLIFO[tela]}<span>${nome}</span></a>`;

export function montarMenu(nav, perfil, modulo = 'eventos') {
  atuais = gruposDe(perfil, modulo);
  const sobra = atuais.some((g) => g.itens.some(([, , naBarra]) => !naBarra));
  const mais = TELA_MAIS[modulo];
  nav.innerHTML = atuais.map((g) => `<span class="grupo">${g.titulo}</span>${g.itens.map((i) => link(i)).join('')}`).join('')
    + (sobra ? `<a href="/admin#/${mais}" data-secao="${mais}" class="so-celular">${GLIFO.mais}<span>Mais</span></a>` : '');
}

// Acende o item da tela; no celular, o que está dentro de "Mais" acende "Mais".
export function marcarMenu(nav, tela) {
  const eMais = Object.values(TELA_MAIS);
  const fora = eMais.includes(tela) || atuais.some((g) => g.itens.some(([t, , naBarra]) => t === tela && !naBarra));
  nav.querySelectorAll('a').forEach((a) => {
    const ativo = a.dataset.secao === tela || (eMais.includes(a.dataset.secao) && fora);
    a.classList.toggle('ativo', ativo);
    if (a.dataset.secao === tela) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

// Tela "Mais" do celular: o que não coube na barra, nos mesmos grupos.
export const paginaMais = () => `<h1>Mais</h1>${atuais
  .map((g) => ({ ...g, itens: g.itens.filter(([, , naBarra]) => !naBarra) }))
  .filter((g) => g.itens.length)
  .map((g) => `<h2 class="titulo-grupo">${g.titulo}</h2><div class="atalhos">${g.itens
    .map(([t, nome]) => `<a class="cartao atalho" href="${endereco(t)}">${GLIFO[t]}<b>${nome}</b></a>`).join('')}</div>`).join('')}`;
