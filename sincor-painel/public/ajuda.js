// Ajuda: o passo a passo de cada módulo, só do que a pessoa usa (o administrador vê tudo).
// Busca por palavra e, no fim, o caminho para abrir um chamado no Suporte.
import { esc, $ } from '/comum.js';
import { GLIFO } from '/menu.js';
import { GLIFO_SUPORTE, PRIORIDADES, abrirSuporte } from '/suporte.js';

// Cada tópico: [título, quem vê (perfil => bool), passos[], dica?]
const todos = () => true;
const SECOES = [
  {
    id: 'comeco', nome: 'Primeiros passos', icone: 'inicio', ve: todos,
    topicos: [
      ['Entrar pela primeira vez', todos, [
        'Abra o link de acesso que o Sincor-GO enviou (vale 7 dias e uma vez só).',
        'Crie a sua senha, com pelo menos 8 caracteres, e repita.',
        'Se você é de empresa parceira, leia e aceite o termo de sigilo.',
        'Toque em <b>Criar senha e entrar</b>. Da próxima vez, entre com e-mail e senha.',
      ], 'Link vencido ou já usado? Peça um novo a quem administra os acessos.'],
      ['Esqueci a senha', todos, [
        'Peça a quem administra os acessos um <b>Link de nova senha</b>.',
        'Abra o link e crie a senha nova. Os outros aparelhos saem sozinhos.',
      ]],
      ['Escolher o módulo', todos, [
        'Depois de entrar, o portal mostra só os módulos liberados para você.',
        'Toque no cartão do módulo. Para trocar, use <b>‹ Portal</b> no alto.',
      ]],
      ['Usar no celular como aplicativo', todos, [
        'iPhone: no Safari, toque em Compartilhar › <b>Adicionar à Tela de Início</b>.',
        'Android: no Chrome, menu ⋮ › <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.',
        'Abra pelo ícone novo: o portal ocupa a tela inteira e pode receber avisos.',
      ]],
      ['Receber avisos no celular', todos, [
        'No Início (ou no Painel do Comitê), toque em <b>Ativar avisos</b> e permita.',
        'Use <b>Enviar teste</b> para conferir.',
        'No iPhone, os avisos só funcionam com o portal instalado na Tela de Início.',
      ]],
      ['Versão do portal', todos, [
        'O número no canto de baixo é a versão em uso.',
        'Quando sair uma nova, aparece <b>Nova versão</b> com o botão <b>Atualizar</b>.',
      ]],
    ],
  },
  {
    id: 'eventos', nome: 'Eventos', icone: 'eventos', ve: (p) => Boolean(p.eventos),
    topicos: [
      ['Criar um evento', (p) => p.organiza, [
        'Em <b>Eventos</b>, toque em <b>Novo evento</b>.',
        'Preencha nome, tipo (inscrição aberta ou ingresso nominal), data e hora, local, vagas e horas de palestra.',
        'Escolha quando vai o lembrete de presença (padrão: véspera, 9h) e o parceiro, se houver.',
        'Toque em <b>Criar evento</b>. O link de inscrição já fica pronto no evento.',
      ]],
      ['Divulgar a inscrição', (p) => p.organiza, [
        'No evento, cartão <b>Link de inscrição</b>: <b>Copiar link</b> ou mostre o QR.',
        'Quando lotar ou acabar o prazo, toque em <b>Encerrar inscrições</b> (dá para reabrir).',
      ]],
      ['Emitir ingresso nominal', (p) => p.gestor, [
        'No evento de ingresso, aba <b>Emitir ingresso</b>.',
        'Informe quem vai ao evento, a categoria e quem comprou. Toque em <b>Emitir ingresso</b>.',
        'Envie pelo WhatsApp ou copie o link. O titular abre, tira a selfie e recebe o QR.',
      ]],
      ['Inscritos e ficha do participante', todos, [
        'Aba <b>Inscritos</b>: busque pelo nome. Toque na linha para abrir a ficha.',
        'Na ficha: reenviar o convite pelo WhatsApp, copiar o link e, conforme o perfil, confirmar presença ou dar a vaga.',
      ], 'O CPF aparece completo só para o gestor.'],
      ['Portaria: receber na entrada', (p) => p.eventos !== 'financeiro', [
        'No evento, toque em <b>Abrir portaria</b>.',
        'Toque em <b>Ligar câmera para ler QR Code</b> e aponte para o convite.',
        'Sem QR? Use <b>Busque por nome ou CPF</b> e confirme.',
        'Ingresso nominal: confira a selfie e toque em <b>A pessoa confere: liberar entrada</b>.',
      ], '“QR Code já utilizado” indica que a entrada já foi registrada.'],
      ['QR de presença no telão', (p) => p.eventos !== 'financeiro', [
        'No evento aberto, toque em <b>QR de presença na entrada</b> e mostre no telão.',
        'Quem chega aponta a câmera, digita CPF e celular e pronto. O QR muda a cada minuto.',
      ]],
      ['Lista de espera', (p) => p.eventos !== 'financeiro', [
        'Com o evento lotado, novas inscrições entram em espera.',
        'Abra a ficha de quem está em espera e toque em <b>Dar a vaga</b>.',
      ]],
      ['Sorteio no telão', (p) => p.organiza, [
        'No evento, toque em <b>Abrir sorteio no telão</b>.',
        'Escreva o prêmio, escolha todos os presentes ou só associados e toque em <b>Sortear</b>.',
      ]],
      ['Programação e avaliações', (p) => p.organiza, [
        'Aba <b>Programação</b>: <b>Adicionar item</b> e <b>Salvar programação</b>.',
        'Aba <b>Avaliações</b>: notas e comentários, que abrem no convite depois do início.',
      ]],
      ['Custos, patrocínio e prestação de contas', (p) => p.eventos === 'gestor' || p.eventos === 'financeiro', [
        'Aba <b>Custos e patrocínio</b>: <b>Novo lançamento</b>, escolha custo ou patrocínio e toque em <b>Adicionar</b>.',
        'Para apagar, toque em <b>Apagar</b> e confirme tocando de novo.',
        'Depois do evento: <b>Prestação de contas</b> › <b>Gerar PDF</b>.',
      ]],
      ['Depois do evento: certificados e agradecimento', (p) => p.organiza, [
        'Aba <b>Depois do evento</b>.',
        'Certificado: confira a carga horária e as assinaturas, <b>Ver modelo em PDF</b> e gere para os presentes.',
        'Documentos da apresentação: arraste os arquivos para o participante baixar.',
        'Agradecimento (gestor): escreva, <b>Ver como o e-mail fica</b> e <b>Enviar</b> aos presentes.',
      ]],
      ['Visitas à sede', (p) => p.eventos !== 'financeiro', [
        'Em <b>Visitas</b>, <b>Registrar chegada</b>: o CPF preenche o resto.',
        'Escolha o motivo e toque em <b>Registrar entrada</b>. Na saída, <b>Registrar saída</b>.',
      ]],
      ['Votações', (p) => p.gestor, [
        'Em <b>Votações</b>, <b>Nova votação</b>. Cadastre as categorias e os indicados.',
        'Toque em <b>Abrir votação</b> e divulgue o link. Em <b>Conferir eleitores</b>, valide ou recuse.',
        'Ao fim, <b>Encerrar votação</b> e <b>Lacrar resultado</b>.',
      ], 'Depois do primeiro voto, categorias e indicados ficam travados.'],
      ['Resultados do ano', (p) => p.organiza, [
        'Em <b>Resultados</b>, escolha o ano e toque em <b>Gerar relatório em PDF</b>.',
      ]],
      ['Parceiros', (p) => p.organiza, [
        'Em <b>Parceiros</b>, <b>Novo parceiro</b> com nome, cores e logo.',
      ]],
      ['Preço de associado e sorteio de associados', (p) => p.organiza, [
        'Vale quem está no quadro de <b>Associados</b>, ativo e com os benefícios liberados.',
        'Suspenso ou com os benefícios pausados por atraso paga o preço cheio e fica fora do sorteio exclusivo.',
      ]],
    ],
  },
  {
    id: 'associados', nome: 'Associados', icone: 'associados', ve: (p) => Boolean(p.associados),
    topicos: [
      ['Ver como está o quadro', todos, [
        'O <b>Painel</b> mostra ativos, em atraso, suspensos e quantos usam a área do associado.',
        'Toque em um número para abrir a lista já filtrada.',
        'O gráfico mostra o que foi recebido mês a mês; ao lado, os pedidos esperando resposta.',
      ]],
      ['Cadastrar um associado', (p) => ['gestor', 'secretaria'].includes(p.associados), [
        'Em <b>Quadro</b>, toque em <b>Novo associado</b> e digite o CPF ou CNPJ (o CNPJ puxa a razão social).',
        'Preencha SUSEP, contato, cidade e a data de filiação. Toque em <b>Cadastrar</b>.',
        'Filiação aprovada pelo Comitê aparece no <b>Painel</b>: <b>Cadastrar como associado</b> traz os dados e os documentos.',
      ]],
      ['Importar a planilha do quadro', (p) => ['gestor', 'secretaria'].includes(p.associados), [
        'Em <b>Quadro</b>, <b>Importar planilha</b> (.xlsx ou .csv com CPF/CNPJ e nome).',
        'Confira a prévia: quantos são novos e, se marcar "quadro completo", quantos serão desligados.',
        'Toque em <b>Gravar no quadro</b>.',
      ], 'Marque "quadro completo" só quando a planilha tiver todo mundo: quem ficar de fora é desligado.'],
      ['Suspender, desligar ou reativar', (p) => ['gestor', 'secretaria'].includes(p.associados), [
        'Na ficha, toque em <b>Suspender ou desligar</b> (ou <b>Mudar situação</b>).',
        'Escolha a situação e escreva o motivo. Fica no registro da ficha.',
        'Suspenso continua no quadro sem benefícios; desligado sai do quadro e perde o acesso à área.',
      ]],
      ['Lançar contribuições', (p) => ['gestor', 'financeiro'].includes(p.associados), [
        'Um associado: na ficha, <b>Lançar</b>, com descrição, competência, vencimento e valor.',
        'Todo o quadro: em <b>Contribuições</b>, <b>Lançar em lote</b>. Toque em <b>Conferir</b> para ver quantos entram e o total, depois em <b>Lançar</b>.',
        'Quem já tem a mesma contribuição na competência fica de fora: não há lançamento em dobro.',
      ]],
      ['Dar baixa, estornar ou cancelar', (p) => ['gestor', 'financeiro'].includes(p.associados), [
        'Em <b>Contribuições</b> ou na ficha, <b>Dar baixa</b>: data, valor pago e como foi pago.',
        '<b>Estornar</b> desfaz uma baixa feita por engano; <b>Cancelar</b> tira uma contribuição em aberto. Os dois pedem o motivo.',
        '<b>Lembrar</b> abre o WhatsApp com a mensagem pronta para quem está em atraso.',
        '<b>Baixar planilha</b> leva a lista que está na tela para o Excel.',
      ]],
      ['Adimplência e pausa dos benefícios', todos, [
        'Em atraso é a contribuição em aberto com vencimento passado.',
        'A pausa automática dos benefícios só vale depois que a Diretoria define os dias de tolerância em <b>Ajustes</b>.',
        'Com a pausa ligada, quem passa da tolerância perde os benefícios e o preço de associado; volta sozinho quando a baixa é dada.',
      ]],
      ['Convidar o associado para a área dele', (p) => ['gestor', 'secretaria'].includes(p.associados), [
        'Na ficha, toque em <b>Convidar para a área</b>.',
        'Envie a mensagem pelo WhatsApp ou copie. O link vale 7 dias e uma vez só.',
        'O associado cria a senha e passa a entrar em <b>/associado</b> com o CPF ou CNPJ.',
        'Esqueceu a senha? Na ficha, <b>Nova senha da área</b> gera outro link.',
      ]],
      ['Responder pedidos', (p) => ['gestor', 'secretaria'].includes(p.associados), [
        'Em <b>Pedidos</b>, abra o pedido: mostra o associado, o benefício e os arquivos.',
        'Escolha <b>Atendido</b>, <b>Em andamento</b> ou <b>Recusado</b> e escreva a resposta. Ela aparece na área do associado.',
      ], 'Ative os avisos no celular para saber na hora quando chega um pedido.'],
      ['Benefícios e orientações da área', (p) => ['gestor', 'secretaria'].includes(p.associados), [
        'Em <b>Benefícios</b>, toque em <b>Editar</b> ou <b>Novo</b>.',
        'Escreva o que é, quem tem direito, o passo a passo (um por linha), documentos, contatos e links.',
        'Marque se o associado pode pedir por ali e se é só para quem está em dia.',
        'Salve e anexe os PDFs. Só aparece na área o que estiver marcado como <b>Publicado</b>.',
      ], 'Os itens com "Conferir" vieram do site atual e têm pontos para o sindicato confirmar.'],
      ['Ajustes da Diretoria', (p) => p.associados === 'gestor', [
        'Em <b>Ajustes</b>: dias de tolerância da pausa, o texto de <b>Como pagar</b> e a contribuição padrão.',
        'O registro geral mostra tudo o que foi feito no módulo.',
      ]],
    ],
  },
  {
    id: 'comunicacao', nome: 'Comunicação', icone: 'comunicacao', ve: (p) => p.comunicacao,
    topicos: [
      ['Escrever uma publicação para o site', todos, [
        'Em <b>Publicações</b>, escreva o título, o texto e a imagem.',
        'Quem só escreve toca em <b>Enviar para aprovação</b>; o selo fica <b>Aguardando aprovação</b>.',
        'Quem publica toca em <b>Publicar no site</b>.',
      ]],
      ['Aprovar publicações', (p) => p.comunicacaoCompleta || p.publicador, [
        'O aviso <b>publicações aguardam aprovação</b> aparece no alto de Publicações.',
        'Abra, revise e toque em <b>Publicar no site</b>. Para tirar do ar, <b>Tirar do site</b>.',
      ]],
      ['E-mails dos eventos', (p) => p.comunicacaoCompleta, [
        'Em <b>E-mails</b>, escolha o evento. A régua mostra confirmação, lembrete, dia do evento e agradecimento.',
        'Use <b>Ver o texto</b>, <b>Mudar a data</b> e <b>Ver no registro</b> para acompanhar cada envio.',
        'Em <b>Modelos</b>, <b>Enviar teste para o meu e-mail</b> antes de ligar.',
      ]],
      ['E-mails da filiação', (p) => p.comunicacaoCompleta, [
        'Em <b>Filiação</b>, ligue ou desligue cada e-mail.',
        '<b>Editar o texto e ver a prévia</b>, <b>Salvar</b> e mande um teste para você.',
      ]],
      ['WhatsApp do sindicato', (p) => p.comunicacaoCompleta, [
        'Em <b>WhatsApp</b>, toque em <b>Gerar QR Code</b>.',
        'No celular do sindicato: Aparelhos conectados › <b>Conectar um aparelho</b> e leia o QR.',
        'Mande uma <b>Mensagem de teste</b> antes de ligar o envio automático.',
      ]],
    ],
  },
  {
    id: 'comite', nome: 'Comitê de Ética', icone: 'comite', ve: (p) => p.comite,
    topicos: [
      ['Painel do Comitê', todos, [
        'O <b>Painel</b> mostra o que espera por você: atas para assinar, votos e prazos.',
        'Toque em <b>Ler e assinar</b> ou <b>Analisar e votar</b> para resolver.',
      ]],
      ['Processos', todos, [
        'Em <b>Processos</b>, <b>Registrar recebimento</b> com origem, data, reclamante e reclamado.',
        'No processo, <b>Registrar ato</b> conforme a etapa (autuação, notificação, defesa, parecer, decisão…).',
        'Aba <b>Documentos</b>: <b>Anexar documento</b> (até 20 MB). Aba <b>Prazos</b>: o que vence.',
      ], 'Os prazos de defesa começam no registro do recebimento da notificação.'],
      ['Demandas e filiações', todos, [
        'Em <b>Demandas</b>, abra a demanda e confira os documentos (<b>Está certo</b> ou <b>Tem pendência</b>).',
        'Na votação, cada membro vota; ao fim, <b>Encerrar votação</b> e <b>Dar parecer</b>.',
      ]],
      ['Reuniões e agenda', todos, [
        'Em <b>Agenda</b>, <b>Convocar reunião</b> e <b>Convocar todos</b>.',
        'Na reunião: <b>Pôr na minha agenda</b>, chamada de presença e <b>Lavrar a ata</b>.',
      ]],
      ['Atas e assinatura', todos, [
        'A secretaria escreve a ata, escolhe quem assina e toca em <b>Salvar e enviar para assinatura</b>.',
        'Para assinar: abra a ata, marque que leu e digite a sua senha do portal.',
        'Pelo Autentique, a assinatura chega por e-mail; o portal atualiza sozinho.',
      ]],
      ['Documentos do Comitê', todos, [
        'Em <b>Documentos</b> ficam regimento, ofícios e modelos. A secretaria envia e retira.',
        'Com <b>Documentos só na sede</b>, os arquivos abrem só nos computadores autorizados.',
      ]],
      ['Admissões', (p) => p.secretaria, [
        'Em <b>Admissões</b>, <b>Copiar link do cadastro</b> para o corretor preencher.',
        'Confira os dados, peça documentos se faltar e envie para assinar.',
        'Assinado, leve ao Comitê: a demanda nasce pronta.',
      ]],
      ['Trocar a minha senha', todos, ['No Painel do Comitê, toque em <b>Trocar minha senha</b>.']],
    ],
  },
  {
    id: 'membros', nome: 'Membros e acessos', icone: 'membros', ve: (p) => p.membros || p.gereComite || p.montar,
    topicos: [
      ['Dar acesso a uma pessoa', (p) => p.membros, [
        'Em <b>Pessoas</b>, toque em <b>Nova pessoa</b>: nome, e-mail e vínculo.',
        'Terceiro (agência, fornecedor): informe a empresa e até quando vale o acesso.',
        'Toque em <b>Cadastrar</b> e envie o link pelo WhatsApp ou copie.',
        'Na ficha, ligue os módulos e escolha o perfil de cada um.',
      ], 'O link vale 7 dias e uma vez só. Terceiros aceitam o termo de sigilo ao entrar.'],
      ['Perfis de cada módulo', (p) => p.membros, [
        'Eventos: <b>Gestor</b> (tudo), <b>Organizador</b> (monta os eventos, sem CPF), <b>Financeiro</b> (contas), <b>Portaria</b> (entrada e visitas).',
        'Comunicação: <b>Completa</b> (site, e-mails e WhatsApp), <b>Publicador</b> (escreve e publica), <b>Editor</b> (escreve e pede aprovação).',
        'Membros e acessos: <b>Administrador</b>.',
      ]],
      ['Suspender, reativar e nova senha', (p) => p.membros, [
        'Na ficha da pessoa: <b>Suspender</b> corta o acesso na hora; <b>Reativar</b> devolve.',
        '<b>Link de nova senha</b> gera um link para a pessoa criar outra senha.',
      ]],
      ['Composição do Comitê', (p) => p.gereComite || p.montar, [
        'Em <b>Comitê</b>, inclua membros, mude funções e libere o acesso (gera o link).',
      ]],
      ['Registro', (p) => p.membros, ['Em <b>Registro</b> fica cada acesso dado ou retirado, com quem fez e quando.']],
      ['Atender o suporte', (p) => p.membros, [
        'Em <b>Ajuda e suporte › Chamados</b> fica a fila, com os atrasados primeiro.',
        'Abra o chamado: veja a foto da tela e as informações do sistema.',
        'Mude o status, a prioridade e o responsável. Para encerrar, escreva a resposta e <b>Marcar como resolvido</b>.',
      ], 'Quem abriu recebe o aviso no celular a cada resposta.'],
    ],
  },
];

const busca = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const semTags = (s) => s.replace(/<[^>]+>/g, '');

export function telaAjuda(tela, p) {
  const ehAdm = p.membros;
  const secoes = SECOES.filter((s) => ehAdm || s.ve(p)).map((s) => ({ ...s, topicos: s.topicos.filter(([, ve]) => ehAdm || ve(p)) })).filter((s) => s.topicos.length);
  tela.innerHTML = `<div class="ajuda">
    <div class="ajuda-topo">
      <div><h1>Ajuda</h1><p class="suave">Passo a passo do que você usa no portal.</p></div>
      <label class="ajuda-busca"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/></svg>
        <input type="search" id="ajuda-busca" placeholder="Buscar na ajuda" aria-label="Buscar na ajuda" autocomplete="off"></label>
    </div>
    <div class="ajuda-atalhos">
      <button type="button" class="atalho-suporte" id="ajuda-chamado">${GLIFO_SUPORTE}<span><b>Abrir chamado</b><small>Com a foto da tela</small></span></button>
      <a class="atalho-suporte claro" href="#/suporte">${GLIFO.processos}<span><b>${ehAdm ? 'Fila do suporte' : 'Meus chamados'}</b><small>Acompanhar respostas</small></span></a>
      ${secoes.map((s) => `<a class="atalho-secao" href="#ajuda-${s.id}" data-ir="${s.id}">${GLIFO[s.icone]}<span>${s.nome}</span></a>`).join('')}
    </div>
    ${secoes.map((s) => `<section class="ajuda-secao" id="ajuda-${s.id}">
      <h2>${GLIFO[s.icone]}${s.nome}</h2>
      ${s.topicos.map(([titulo, , passos, dica]) => `<details class="ajuda-topico" data-busca="${esc(busca(`${titulo} ${s.nome} ${semTags(passos.join(' '))} ${dica || ''}`))}">
        <summary>${esc(titulo)}</summary>
        <ol>${passos.map((t) => `<li>${t}</li>`).join('')}</ol>
        ${dica ? `<p class="ajuda-dica">${esc(dica)}</p>` : ''}
      </details>`).join('')}
    </section>`).join('')}
    <p class="ajuda-nada suave" id="ajuda-nada" hidden>Nada encontrado. Abra um chamado e o suporte responde.</p>
    <section class="ajuda-secao" id="ajuda-suporte">
      <h2>${GLIFO_SUPORTE}Suporte</h2>
      <details class="ajuda-topico" open data-busca="${esc(busca('suporte chamado erro problema foto tela prazo ajuda'))}">
        <summary>Como abrir um chamado</summary>
        <ol>
          <li>Em qualquer tela, toque no botão redondo do canto (${GLIFO_SUPORTE.replace('<svg', '<svg class="em-linha"')}).</li>
          <li>O portal tira a foto da tela sozinho. Se quiser, tire outra ou remova.</li>
          <li>Escreva o resumo, conte o que estava fazendo e diga quanto isso atrapalha.</li>
          <li>Cole prints (Ctrl+V) ou anexe arquivos e toque em <b>Abrir chamado</b>.</li>
        </ol>
        <table class="ajuda-prazos"><thead><tr><th>Quanto atrapalha</th><th>Resposta em até</th></tr></thead>
          <tbody>${Object.values(PRIORIDADES).map(([nome, h]) => `<tr><td>${nome}</td><td>${h} h úteis</td></tr>`).join('')}</tbody></table>
        <p class="ajuda-dica">Horas úteis: segunda a sexta, das 8h às 18h. A tela, a versão e os erros recentes vão junto, sem CPF, e-mail ou senha.</p>
      </details>
    </section>
  </div>`;
  $('#ajuda-chamado').onclick = () => abrirSuporte({ tipo: 'duvida' });
  tela.querySelectorAll('[data-ir]').forEach((a) => {
    a.onclick = (e) => { e.preventDefault(); document.getElementById(`ajuda-${a.dataset.ir}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  });
  const campo = $('#ajuda-busca');
  campo.oninput = () => {
    const termo = busca(campo.value.trim());
    let achou = 0;
    tela.querySelectorAll('.ajuda-topico').forEach((d) => {
      const bate = !termo || d.dataset.busca.includes(termo);
      d.hidden = !bate;
      if (termo && bate) { d.open = true; achou++; }
      if (!termo) d.open = d.closest('#ajuda-suporte') !== null;
      if (bate && !termo) achou++;
    });
    tela.querySelectorAll('.ajuda-secao').forEach((s) => { s.hidden = ![...s.querySelectorAll('.ajuda-topico')].some((d) => !d.hidden); });
    $('#ajuda-nada').hidden = achou > 0;
  };
}
