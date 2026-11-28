// Quem pode assinar pelo sindicato. Fonte: https://www.sincorgo.com/about-8 (Diretoria, gestão
// 2026/2029) e /about-1 (Diretorias Territoriais), conferidos em 28/11/2026. Atualize na troca de gestão.
export const PRESIDENTE = { nome: 'Vinícius de Araújo Porto', cargo: 'Presidente do Sincor-GO' };

export const DIRETORIA = [
  {
    grupo: 'Diretoria Efetiva',
    pessoas: [
      PRESIDENTE,
      { nome: 'Roney Almeida Macedo', cargo: 'Vice-Presidente Administrativo' },
      { nome: 'Deivid Pereira', cargo: 'Vice-Presidente Financeiro' },
      { nome: 'Anderson Pires Costa Cardoso', cargo: 'Vice-Presidente Técnico' },
      { nome: 'Carmen Lucy Silva', cargo: 'Vice-Presidente Social e de Benefícios' },
      { nome: 'Sérgio José de Melo', cargo: 'Vice-Presidente de Marketing e Relações com o Mercado' },
      { nome: 'Leonardo de Miranda Almeida', cargo: 'Vice-Presidente Institucional e de Relações com o Corretor de Seguros' },
    ],
  },
  {
    grupo: 'Conselhos e comitê',
    pessoas: [
      { nome: 'Amaury Gonçalves da Luz', cargo: 'Presidente do Conselho Fiscal' },
      { nome: 'Raimundo Dionísio Ribeiro', cargo: 'Presidente do Comitê de Ética' },
    ],
  },
  {
    grupo: 'Diretorias territoriais',
    pessoas: [
      { nome: 'Jacqueline Fernandes Tavares de Oliveira', cargo: 'Diretora Territorial de Anápolis' },
      { nome: 'Mário de Pádua Castro', cargo: 'Diretor Territorial de Catalão' },
      { nome: 'Samuel Borges Coelho', cargo: 'Diretor Territorial de Rio Verde' },
    ],
  },
];
