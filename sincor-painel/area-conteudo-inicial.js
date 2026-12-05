// Primeira carga dos Benefícios e das Orientações da área do associado.
// Tudo veio do site do Sincor-GO (sincorgo.com, lido em 05/12/2026). O que o próprio site traz de forma
// contraditória ou quebrada vai em "conferir": só a equipe vê, para a secretaria acertar antes de mexer.
// Entra uma vez só (config.area_conteudos_v1); depois, quem cuida é a secretaria pelo portal.

const SEDE = 'Sede do Sincor-GO: Rua C-145, nº 1036, Qd. 337, Lt. 21/22, Setor Jardim América, Goiânia (GO), CEP 74255-500.';

export const CONTEUDO_INICIAL = [
  // ---------- Benefícios ----------
  {
    secao: 'beneficio', categoria: 'Jurídico e contábil', titulo: 'Assessoria jurídica',
    resumo: 'Orientação e consultoria jurídica em quase todas as áreas do Direito (família, consumidor, criminal, processual e outras) e representação administrativa junto a empresas e órgãos, principalmente as seguradoras, sem custo.',
    para_quem: 'Associados em dia com as obrigações sociais.',
    passos: [
      'Agende a visita pelo telefone (62) 3945-0808 ou pelo e-mail juridico@sincorgo.com.br. Se preferir, peça o agendamento por aqui.',
      'Compareça à sede do Sincor-GO no dia marcado, de segunda a sexta-feira, das 8h às 12h.',
      'Leve os documentos do assunto que quer tratar.',
    ],
    documentos: [],
    contatos: `(62) 3945-0808 · juridico@sincorgo.com.br\n${SEDE}`,
    links: [],
    aceita_pedido: true, rotulo_pedido: 'Pedir agendamento',
    conferir: 'O e-mail juridico@ aparece só na página da Assessoria Jurídica; a página Contato do site não o lista.',
  },
  {
    secao: 'beneficio', categoria: 'Jurídico e contábil', titulo: 'Consultoria fiscal e contábil',
    resumo: 'Consultoria e orientação fiscal e contábil pela Estratégia Consultoria Organizacional e Contábil, com o consultor técnico Pedro da Silva Pita, contador. Não inclui representação administrativa ou judicial.',
    para_quem: 'Associados em dia com as obrigações junto ao sindicato.',
    passos: [
      'Agende pelo telefone (62) 3294-2683.',
      'Seja atendido na sede do Sincor-GO, das 8h às 12h, pessoalmente ou por telefone, ou no escritório da Estratégia (Rua 235, nº 284, Setor Coimbra, Goiânia).',
    ],
    documentos: [],
    contatos: '(62) 3294-2683 (agendamento)',
    links: [],
    aceita_pedido: false,
    conferir: 'O site diz "segunda-feira e sexta-feira" (pode ser "de segunda a sexta"). O e-mail da consultoria está quebrado no site (o link aponta para gia.contabil@uol.com.br) e ficou de fora até a confirmação.',
  },
  {
    secao: 'beneficio', categoria: 'Convênios', titulo: 'Sesc Goiás',
    resumo: 'Convênio com o Sesc Goiás para o corretor associado e os dependentes.',
    para_quem: 'Corretores associados adimplentes, pessoa física ou jurídica, e dependentes: cônjuge ou companheiro(a) em união estável; filho(a) ou enteado(a) até 24 anos, comprovando que estuda; menor sob guarda ou tutela (ou de 18 a 24 anos com a guarda ou tutela extinta); curatelado; pai, mãe, padrasto e madrasta.',
    passos: [
      'Peça a autorização ao Sincor-GO: pelo botão abaixo, por e-mail ou pelo WhatsApp.',
      'Com a autorização em mãos, procure uma das unidades do Sesc Goiás.',
    ],
    documentos: [],
    contatos: 'cadastro@sincorgo.com.br ou beneficios@sincorgo.com.br · (62) 3945-0808 · WhatsApp (62) 99863-3326',
    links: [],
    aceita_pedido: true, rotulo_pedido: 'Pedir a autorização',
    conferir: 'beneficios@ aparece na página do Sesc, mas não na página Contato do site. Falta dizer quais documentos o Sesc pede.',
  },
  {
    secao: 'beneficio', categoria: 'Convênios', titulo: 'Postos Z+Z',
    resumo: 'Desconto de até R$ 0,20 no abastecimento na rede de postos Z+Z, pelo aplicativo. As compras viram crédito no clube de benefícios da rede, que pode ser trocado por produtos ou serviços.',
    para_quem: 'Associados adimplentes. Pessoa física: também ascendentes e descendentes. Pessoa jurídica: sócios e colaboradores.',
    passos: [
      'Peça ao Sincor-GO o seu cadastro no convênio, mandando nome e CPF (pelo botão abaixo, pelo WhatsApp ou por e-mail).',
      'Crie o seu usuário no aplicativo da rede (link abaixo).',
      'No aplicativo, toque em "Abastecimento": aparecem os postos e os endereços mais próximos.',
      'O aplicativo aplica o desconto e gera um código promocional.',
      'Mostre o código ao frentista e escolha a forma de pagamento.',
    ],
    documentos: ['Nome e CPF de quem vai usar'],
    contatos: 'WhatsApp (62) 99863-3326 · administrativo@sincorgo.com.br',
    links: [{ rotulo: 'Aplicativo da rede (Google Play)', url: 'https://play.google.com/store/apps/details?id=com.coffeeincode.postoaki.rede20' }],
    aceita_pedido: true, rotulo_pedido: 'Pedir o cadastro',
    conferir: 'O site diz que o cadastro é de pessoa física, mas que o benefício vale para sócios e colaboradores de PJ. Só há link para Android.',
  },
  {
    secao: 'beneficio', categoria: 'Fenacor', titulo: 'Benefícios Fenacor',
    resumo: 'Condições para os associados do Sincor-GO nos serviços da Fenacor e dos parceiros dela.',
    para_quem: 'Associados do Sincor-GO.',
    passos: ['Abra o serviço que interessa pelos links abaixo e siga as instruções do parceiro.'],
    documentos: [],
    contatos: '',
    links: [
      { rotulo: 'Certificado digital (Certisign)', url: 'https://loja.certisign.com.br/fenacor' },
      { rotulo: 'LGPDCor', url: 'https://www.fenacor.org.br/Servicos/LgpdCor' },
      { rotulo: 'Vida Corretor', url: 'https://www.fenacor.org.br/Servicos/VidaCorretor' },
      { rotulo: 'Seguro Corretor', url: 'https://www.segurocomcorretor.com.br/' },
      { rotulo: 'Cofry', url: 'https://www.cofry.com.br/' },
    ],
    aceita_pedido: false,
    conferir: 'No site, os botões CBCOR e Cofry levam ao mesmo endereço (cofry.com.br); o da CBCOR ficou de fora. O link da Certisign abre a página inicial da loja, não a da parceria.',
  },
  {
    secao: 'beneficio', categoria: 'Capacitação', titulo: 'ENS: capacitação',
    resumo: 'A escola do mercado de seguros, parceira do Sincor-GO, fundada em 1971 pelo próprio setor.',
    para_quem: 'Associados do Sincor-GO.',
    passos: ['Veja os cursos no site da ENS.'],
    documentos: [],
    contatos: '',
    links: [{ rotulo: 'Site da ENS', url: 'https://www.ens.edu.br/' }],
    aceita_pedido: false,
    conferir: 'O site do sindicato aponta "Benefícios ENS" para fidelidade.ens.edu.br/admin, que é uma tela administrativa. Falta saber qual é a condição do associado e o link certo.',
  },
  {
    secao: 'beneficio', categoria: 'Crédito', titulo: 'Sicoob Credseguro',
    resumo: 'Cooperativa de crédito que nasceu voltada aos corretores de seguros e securitários (antes Credicor-GO). Desde 2009 é de livre admissão. O cooperado é dono, participa das decisões e dos resultados.',
    para_quem: 'Corretores e securitários, e o público em geral (livre admissão).',
    passos: [],
    documentos: [],
    contatos: '',
    links: [],
    aceita_pedido: false,
    conferir: 'O site não traz como aderir, endereço, telefone nem link da cooperativa.',
  },
  // ---------- Orientações e normas ----------
  {
    secao: 'orientacao', categoria: 'Tributos', titulo: 'ISSQN das corretoras em Goiânia',
    resumo: 'A Lei Complementar nº 146, de 16 de dezembro de 2005, reduziu em 60% a base de cálculo do ISSQN das corretoras de seguros pessoa jurídica de Goiânia. A redução vale enquanto a arrecadação do ISSQN da categoria não cair em relação ao ano anterior: se cair, a base volta a ser integral automaticamente.',
    para_quem: 'Corretoras pessoa jurídica de Goiânia.',
    passos: [
      'As seguradoras são substitutas tributárias: são elas que retêm e repassam o ISSQN ao município.',
      'Cobre das seguradoras os comprovantes de retenção e de repasse.',
      'Cumpra as obrigações de nota fiscal, Declaração Mensal de Serviços Prestados (DMS) e Relação de Serviços de Terceiros (RST). Oriente-se com o seu contador.',
      'Se houver indício de que o imposto não foi retido ou repassado, avise o Sincor-GO imediatamente.',
      'Avise também, com comprovação, sobre contratos vendidos em Goiânia por grandes corretoras de fora (concessionárias, bancos e outras).',
    ],
    documentos: [],
    contatos: '(62) 3945-0808',
    links: [],
    aceita_pedido: true, rotulo_pedido: 'Avisar o sindicato',
    conferir: 'O texto do site é de 2005/2006 e não diz se a redução segue em vigor hoje.',
  },
  {
    secao: 'orientacao', categoria: 'Trabalhista', titulo: 'Convenção Coletiva de Trabalho 2026',
    resumo: 'Convenção firmada pelo Sincor-GO e pelo sindicato dos empregados das corretoras de seguros em Goiás, registrada no Ministério do Trabalho e Emprego. Vale para quem tem funcionários na corretora.',
    para_quem: 'Corretoras com empregados.',
    passos: ['Abra o documento e confira pisos, reajustes e regras com o seu contador.'],
    documentos: [],
    contatos: '',
    links: [{ rotulo: 'CCT 2026 (PDF)', url: 'https://2969a695-9b1c-4d08-a20c-523d42e43c28.usrfiles.com/ugd/2969a6_5190e31a6c174ebe85ecc1a511aa5006.pdf' }],
    aceita_pedido: false,
    conferir: 'A página do site ainda mostra uma imagem com link para a CCT de 2022. Ao publicar o site novo, guardar o PDF no próprio portal.',
  },
  {
    secao: 'orientacao', categoria: 'Normas do sindicato', titulo: 'Estatuto, Código de Ética e Regimento',
    resumo: 'As regras do Sincor-GO e da conduta do corretor de seguros: o Estatuto aprovado em Assembleia Geral Extraordinária de 03/08/2021, o Código de Ética e o Regimento Interno, além dos termos de adesão.',
    para_quem: 'Todos os associados.',
    passos: [],
    documentos: [],
    contatos: '',
    links: [
      { rotulo: 'Estatuto (PDF)', url: 'https://a525514d-e8c9-4528-91b8-e160228150f2.usrfiles.com/ugd/a52551_a6654dc8876649fc990443076b1aa6aa.pdf' },
      { rotulo: 'Código de Ética (PDF)', url: 'https://a525514d-e8c9-4528-91b8-e160228150f2.usrfiles.com/ugd/a52551_c1d07d60b55a4fd38b03b1e31ed692bc.pdf' },
      { rotulo: 'Regimento Interno (PDF)', url: 'https://a525514d-e8c9-4528-91b8-e160228150f2.usrfiles.com/ugd/a52551_a6a1f3912e35457d9bad8a1227f24d7e.pdf' },
      { rotulo: 'Termo de Adesão Nacional (PDF)', url: 'https://a525514d-e8c9-4528-91b8-e160228150f2.usrfiles.com/ugd/a52551_0e390602adef4484957d6878a07aaa30.pdf' },
      { rotulo: 'Termo de Adesão Regional (PDF)', url: 'https://a525514d-e8c9-4528-91b8-e160228150f2.usrfiles.com/ugd/a52551_148be2ac30e5499cb0d49f1cb951808d.pdf' },
    ],
    aceita_pedido: false,
    conferir: 'Os PDFs estão no site atual (Wix). Ao trocar o site, anexar os arquivos aqui para não perder os links.',
  },
  {
    secao: 'orientacao', categoria: 'Mercado', titulo: 'Reforma tributária e Nova Lei do Seguro',
    resumo: 'Materiais das entidades do setor, já divulgados pelo Sincor-GO: as perguntas e respostas da Fenacor sobre a reforma tributária e a cartilha da ENS sobre a Nova Lei do Seguro.',
    para_quem: 'Todos os associados.',
    passos: [],
    documentos: [],
    contatos: '',
    links: [
      { rotulo: 'Reforma tributária: perguntas e respostas (Fenacor)', url: 'https://www.fenacor.org.br/Servicos/ArtigosDetalhes?Slug=faq-reforma-tributaria' },
      { rotulo: 'Cartilha da Nova Lei do Seguro (ENS, PDF)', url: 'https://prdapi.ens.edu.br/media/downloads/Cartilha-Nova-Lei-do-Seguros.pdf' },
    ],
    aceita_pedido: false,
    conferir: '',
  },
];

// Texto seguro dentro do SQL: cada valor vai entre $c$...$c$ (o conteúdo nunca tem "$c$").
const lit = (v) => {
  const s = String(v ?? '');
  if (s.includes('$c$')) throw new Error('Conteúdo inicial com "$c$".');
  return `$c$${s}$c$`;
};

export const SQL_CONTEUDO_INICIAL = `${CONTEUDO_INICIAL.map((c, i) => `insert into area_conteudos (secao, categoria, titulo, resumo, para_quem, passos, documentos, contatos, links, aceita_pedido, rotulo_pedido, so_com_direitos, conferir, ordem, publicado, atualizado_por)
  select ${lit(c.secao)}, ${lit(c.categoria)}, ${lit(c.titulo)}, ${lit(c.resumo)}, ${lit(c.para_quem)}, ${lit(JSON.stringify(c.passos))}::jsonb, ${lit(JSON.stringify(c.documentos))}::jsonb,
    ${lit(c.contatos)}, ${lit(JSON.stringify(c.links))}::jsonb, ${c.aceita_pedido ? 'true' : 'false'}, ${c.rotulo_pedido ? lit(c.rotulo_pedido) : 'null'},
    ${c.secao === 'beneficio' ? 'true' : 'false'}, ${c.conferir ? lit(c.conferir) : 'null'}, ${(i + 1) * 10}, true, 'Carga inicial (site do Sincor-GO)'
  where not exists (select 1 from config where chave = 'area_conteudos_v1');`).join('\n')}
insert into config (chave, valor) values ('area_conteudos_v1', '1') on conflict (chave) do nothing;`;
