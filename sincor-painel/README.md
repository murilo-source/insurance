# Painel de eventos do Sincor-GO

Um sistema só para os dois tipos de evento do sindicato:

- **Inscrição aberta**: o corretor se inscreve pelo link, recebe um QR Code, confirma presença na recepção e concorre aos sorteios. O sorteio pode ser para todos os presentes ou exclusivo para associados.
- **Ingresso nominal**: o Sincor emite o ingresso no nome de quem vai. O titular envia uma selfie e recebe o QR Code. Na portaria, a leitura mostra foto, nome, CPF, categoria e quem comprou. O QR vale uma única vez.

## Como rodar no computador

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

```bash
npm install
npm start
```

Abra http://localhost:3000/admin. No primeiro uso o terminal mostra o e-mail e a senha do administrador. Sem configuração nenhuma, os dados ficam na pasta `dados/`.

`npm test` roda o teste automático do fluxo inteiro.

### Usuários de teste e dados de demonstração

Copie `.env.example` para `.env`, preencha `ADMIN_SENHA` e `TESTE_SENHA`, e use:

```bash
npm run dev    # sobe o painel lendo o .env
npm run demo   # em outro terminal: cria os usuários de teste e dados fictícios
```

O `npm run demo` cria `teste@sincor.local` (Administrador) e `portaria@sincor.local` (Portaria), com a senha de `TESTE_SENHA`, mais dois eventos e uma votação de mentira. Pode rodar mais de uma vez.

### Versão e atualização

A versão do `package.json` aparece no canto de todas as telas. Ao publicar uma versão nova, quem está com o painel aberto vê o aviso "Nova versão" com o botão **Atualizar**. Suba o número a cada entrega.

### No celular

`/admin` e a portaria podem ser instalados na tela de início (no iPhone: Compartilhar › Adicionar à Tela de Início). No celular o menu vira uma barra na parte de baixo. A instalação e a câmera exigem https, então isso vale para o painel hospedado.

## Módulos do portal

Ao entrar, a tela inicial mostra os módulos a que o usuário tem acesso: **Eventos** (administrador e portaria) e **Comitê de Ética** (membros). Dentro de cada um, o menu lateral é só dele, com **‹ Portal** para voltar. Os grupos de cada menu ficam em `public/menu.js`.

## Telas

| Endereço | Quem usa | Para quê |
| --- | --- | --- |
| `/admin` | Equipe | Eventos, inscritos, emissão de ingresso, associados, usuários |
| `/e/nome-do-evento` | Corretor | Inscrição em evento aberto |
| `/i/código` | Corretor | Convite ou ingresso com QR Code (e envio da selfie) |
| `/v/nome-da-votacao` | Corretor | Cédula de votação (ex.: Prêmio Bandeirante) |
| `/admin/portaria/ID` | Recepção | Leitura do QR pelo celular e busca por nome/CPF |
| `/admin/entrada/ID` | Monitor na entrada | QR único de presença, que cada pessoa lê com o próprio celular |
| `/c/nome-do-evento` | Corretor | Confirmação de presença pelo CPF, aberta pelo QR da entrada |
| `/admin/sorteio/ID` | Telão | Roleta do sorteio |

## Início, comunicação e resultados

- **Início** (administrador): próximo evento com inscritos, presentes e dia do lembrete; os seguintes; o que precisa de atenção (envio desligado, mensagens com erro, votos a conferir, agradecimento pendente, evento sem horas) e os números do ano.
- **Comunicação**: **Régua** de cada evento (confirmação, lembrete, dia do evento e agradecimento, com o que saiu, o que está na fila e o que falhou); **Modelos** dos e-mails e das mensagens de WhatsApp; **Registro** de cada mensagem (situação, horários, destino, assunto ou texto, motivo de não envio e quem pediu), com planilha. "Enviada" é aceita pelo serviço de envio; não confirma entrega nem leitura. Mensagens de teste e as copiadas à mão não entram.
- **Resultados**: presenças, comparecimento, pessoas diferentes, corretoras, estreantes e quem voltou, horas de palestra e horas de engajamento (horas × presentes), por mês, por evento, por corretora e por parceiro; o botão **Gerar relatório em PDF** abre o relatório do ano em folhas A4 (`/admin/relatorio`), com capa, visão geral, eventos, corretoras e parceiros, satisfação, visitas e programação; custos e patrocínio só entram se marcados. Seções sem dado ficam de fora. Presença é a inscrição com entrada confirmada, nos eventos que já começaram.
- **Pessoas**: quem se inscreveu e quem esteve, com o histórico de cada um e planilha. A planilha tem CPF e contatos.
- Cada evento tem **horas de palestra** (também usadas no certificado quando a carga horária não é informada) e o botão **Editar evento**.
- **Menu** (`public/menu.js`), igual em todas as telas e em grupos: Dia a dia (Início, Eventos, Visitas, Votações), Acompanhamento (Comunicação, Resultados), Cadastros (Associados, Parceiros, Equipe) e Em teste (Teste facial). Em telas a partir de 1.024 px fica em coluna à esquerda; abaixo disso, barra com Início, Eventos, Comunicação, Resultados e **Mais**, que repete os grupos.

## Vagas, programação, avaliação, contas e visitas

- **Vagas e lista de espera:** com limite de vagas, quem chega depois entra na espera (sem QR Code e sem lembrete) e recebe o aviso. Cancelamento ou mais vagas chamam a pessoa mais antiga, que recebe a confirmação; depois do início do evento, só a equipe chama (**Dar a vaga** na ficha, mesmo com o evento lotado). Em evento com ingresso, não se emite além das vagas.
- **Programação e palestrantes:** aba do evento; aparece na inscrição e no convite. Sem horas informadas, resultados e certificado somam os horários.
- **Avaliação:** abre no convite de quem teve a presença confirmada, a partir do horário de início, e vai por link no agradecimento. Nota de 0 a 10 (NPS), conteúdo, organização e comentário. A equipe vê sem o nome (no banco a resposta fica ligada à inscrição).
- **Custos e patrocínio:** aba do evento, só administrador.
- **Visitas à sede:** menu Visitas (administrador e portaria): chegada, motivo, saída, histórico do mês e planilha (só administrador).

- **Excluir:** no fim da página do evento ou da votação, o administrador usa **Excluir**. A tela mostra o que vai junto e pede o nome escrito. Não tem volta; quem excluiu e quando fica registrado em **Equipe**. Inscrição se **cancela** na ficha da pessoa; parceiro, associado, visita, arquivo e lançamento têm o próprio botão de remover.

## Teste facial (piloto, fase 0)

**Mais › Teste facial** (só administrador, `/admin/facial`): cadastra voluntários e compara rostos para medir acerto, confusões, fotos que passam e tempo, com o veredito de bancada (ao menos 95% de acerto de primeira e ninguém confundido, com no mínimo 10 voluntários e 20 tentativas).

- **Captura guiada:** só vale um rosto, no tamanho do oval, centralizado, de frente, com luz e parado.
- **Cadastro:** quatro amostras pela câmera (duas de frente e uma virando um pouco para cada lado). Por arquivo, uma só.
- **Comparação:** prova de presença (virar para um lado sorteado, com o relevo do rosto conferido, e fechar e abrir os olhos) e cinco quadros de frente; vale a mediana. Se o segundo colocado ficar a menos de 0,05, não sugere ninguém.
- **Limites:** a prova de presença foi feita para barrar foto, impressa ou em tela. Vídeo da pessoa e outras fraudes elaboradas podem passar; quem libera a entrada continua sendo a portaria. Os limites (em `public/facial-captura.js`) são de partida e precisam ser calibrados com pessoas.
- As fotos e medidas ficam só na memória do aparelho; a planilha sai sem imagens. Usa a biblioteca `@vladmandic/human` (MIT), servida pelo próprio painel; o navegador guarda os modelos em cache. Fora de `localhost`, a câmera exige https. **A entrada do evento não usa o rosto**: ver o desenho do piloto em `docs/piloto-facial.html`.

## Regras que o sistema aplica

- **Associado** é quem tem o CPF, ou o CNPJ da empresa, na lista importada em Associados. A conferência é feita na hora, então atualizar a lista vale imediatamente.
- **Uma pessoa, uma inscrição.** A inscrição é pelo CPF da pessoa e cada evento aceita um CPF uma vez. Quem é associado na PF e na PJ concorre uma vez só.
- **Cota de ingressos por associação.** Ingresso a preço de associado sai da cota de um CPF ou CNPJ da lista. A quantidade por associação é definida em cada evento (padrão 2). Quem é associado na PF e na PJ tem uma cota para cada documento. Em cada cota, um ingresso é do próprio associado e os demais são de acompanhantes; tudo fica registrado. Fora da cota, só como "não associado (preço cheio)".
- **Presença pelo QR da entrada** (eventos de inscrição aberta): o código do QR muda a cada minuto e vale por cinco, para ninguém confirmar presença de fora do evento. A pessoa informa o CPF e o celular usados na inscrição, e cada aparelho confirma uma pessoa só por evento; quem precisar confirmar outra pessoa vai à recepção. Quem chega sem inscrição se inscreve na hora e já fica presente. A lista mostra por onde veio cada presença (recepção, QR da entrada ou inscrição no local).
- **Parceiros:** cada evento pode ter um parceiro (seguradora) com logo e cores. A inscrição, o convite, a presença e o telão assumem essa identidade. O texto sobre a cor da marca é ajustado sozinho para continuar legível.
- O QR Code do ingresso só aparece depois da selfie. O titular não consegue trocar a foto; só a equipe libera uma nova.
- Repasse só pelo painel. O QR antigo deixa de valer, o novo titular envia a própria selfie e o histórico fica registrado.
- Sorteio: só entra quem confirmou presença, ninguém ganha duas vezes no mesmo evento, e o ganhador é escolhido no servidor com gerador aleatório criptográfico.
- Perfil **Portaria** só lê QR e confirma presença. Perfil **Administrador** faz todo o resto.

## Mensagens aos inscritos

E-mail e corretora são obrigatórios na inscrição e na emissão de ingresso.

### Lembrete de presença

Na criação do evento, o campo **Enviar o lembrete de presença em** já vem preenchido com a véspera às 9h; quem organiza escolhe outro dia e hora. Na página do evento, o cartão **Lembrete de presença** permite mudar depois: o que ainda não saiu passa para a nova data, e quem já recebeu não recebe de novo. O horário precisa estar na janela de envio do WhatsApp (8h às 21h) e antes do início do evento. Vale para o e-mail e para o WhatsApp.

### E-mail (Resend)

- **Confirmação** assim que a pessoa se inscreve ou o ingresso é emitido (e para o novo titular no repasse).
- **Lembrete de presença** no dia e hora marcados em cada evento (veja abaixo), para quem se inscreveu até aquele horário.
- Ligado quando `RESEND_API_KEY`, `EMAIL_REMETENTE` e `URL_PUBLICA` estão definidos. O domínio do remetente precisa estar verificado no Resend. O plano gratuito do Resend limita a 100 e-mails por dia e 3.000 por mês; acima disso os e-mails esperam na fila.
- Os envios entram em uma fila: falha temporária é repetida, e o evento mostra quantos saíram, quantos esperam e o último erro. A ficha da pessoa tem **Reenviar e-mail**.

### WhatsApp do sindicato (Evolution API v2)

- Menu **WhatsApp**: gera o QR Code, o celular do sindicato lê em *Aparelhos conectados*, e a tela mostra o número conectado.
- O envio automático começa **pausado**. Ligado, manda a confirmação na inscrição e o **lembrete de presença** no dia e hora marcados no evento, a quem se inscreveu até ali e ainda não chegou.
- Uma mensagem por vez, com pelo menos 60 segundos de intervalo (mais alguns segundos sorteados), das 8h às 21h, no máximo 300 por dia. Ajuste em `WHATS_INTERVALO_SEG`, `WHATS_HORARIO`, e `WHATS_LIMITE_DIA`.
- **Atenção ao prazo:** a uma por minuto, 200 lembretes levam cerca de 3h30. Lembrete que não sair antes do início do evento é descartado; para eventos de manhã, marque o envio na véspera ou antes.
- Se o envio ficar sem resposta, a mensagem não é repetida, para não chegar em dobro.
- **A conexão por QR Code não é a API oficial do WhatsApp.** O intervalo e o limite reduzem o risco de bloqueio, mas não o eliminam. Use um número do sindicato dedicado a isso.
- Configuração: `EVOLUTION_URL` e `EVOLUTION_API_KEY`. Se o servidor Evolution atende outras empresas, crie a instância no Evolution e informe a **chave da instância**, nunca a chave geral do servidor; o nome vai em `EVOLUTION_INSTANCIA`.
- Sem Evolution, continua valendo o botão **Copiar mensagem** (na lista e na ficha) e **Abrir no WhatsApp**.

### Avisos no celular (push)

A equipe ativa em **Eventos** e o participante no próprio convite. A equipe é avisada de voto contestado; o ganhador do sorteio é avisado depois que a roleta para; o administrador manda avisos aos participantes pela tela do evento. Precisa de https. No iPhone só funciona com a página adicionada à tela de início.

## Depois do evento

Na tela do evento, aba **Depois do evento**:

- **Documentos da apresentação:** arraste ou escolha os arquivos (até 25 MB cada, 40 MB por evento).
- **Certificado em PDF:** carga horária e até duas assinaturas, com a marca do sindicato e o logo do apoio. **Ver modelo**, **Gerar PDF dos presentes** (um arquivo com todos) e, na ficha da pessoa, o certificado individual.
- **E-mail de agradecimento:** assunto, mensagem, prévia e envio. Vai só para quem confirmou presença, uma vez cada. Anexos até 10 MB no total seguem junto; acima disso vão como botões para baixar. Os links só abrem para quem esteve presente.

O certificado já vem assinado pelo presidente; a segunda assinatura é opcional. Os nomes e cargos para escolher estão em `diretoria.js` (gestão 2026/2029, conforme o site do sindicato) e precisam ser atualizados na troca de gestão. O desenho dos e-mails fica em `email-modelos.js` e o do certificado em `certificado.js`.

**Ver os e-mails**, no mesmo evento, mostra como chegam a confirmação, o lembrete e o agradecimento. Com o envio configurado, dá para mandar um teste para o próprio e-mail de quem está logado.

**Lista para assinar**, na aba **Inscritos** (administrador): PDF para a porta, com os inscritos em ordem alfabética, o CPF incompleto, espaço para assinatura e 12 linhas em branco para quem chegar sem inscrição.

## Cópia de segurança

```bash
npm run backup
npm run restaurar -- backups/sincor-AAAA-MM-DD-HHMM.json.gz
```

A cópia leva também os processos sigilosos do Comitê de Ética. A restauração só funciona em banco vazio. Com o banco local (`dados/`), pare o painel antes. O arquivo tem dados pessoais: guarde em local protegido. Cópias feitas antes do lacre de uma votação guardam o vínculo entre eleitor e cédula; apague-as depois de lacrar. No `docker compose`, rode `docker compose exec painel npm run backup` e traga o arquivo com `docker compose cp painel:/app/backups .`.

## Votações

Para prêmios como o Bandeirante. No menu Votações a equipe cria a votação, cola as categorias e os indicados, abre e divulga o link.

- **Quem vota:** quem tem registro de corretor na SUSEP, pessoa física ou jurídica. É um voto por CPF ou CNPJ; quem tem os dois registros vota uma vez com cada.
- **Conferência:** o voto entra na hora, mas só conta depois que a equipe marca o eleitor como válido, consultando o registro na SUSEP. Dá para validar em lote subindo uma planilha de CPFs/CNPJs com registro ativo.
- **Sigilo:** nenhuma tela ou planilha mostra em quem cada eleitor votou. Ao **lacrar** o resultado, os votos de eleitores recusados são descartados e o vínculo entre eleitor e cédula é apagado do banco. Até o lacre, esse vínculo existe no banco de dados (é o que permite descartar o voto de quem for recusado).
- **Data da apuração:** opcional. Marcada, o portal não mostra contagem nenhuma antes da data e hora, nem ao administrador; depois do primeiro voto ela só pode ser adiada. A trava vale nas telas: quem tem acesso ao banco de dados ou a uma cópia de segurança consegue contar.
- **Voto não reconhecido:** quem encontra um voto já registrado no próprio CPF/CNPJ toca em "Não fui eu que votei" e deixa nome e celular. A equipe vê o aviso na conferência, liga para a pessoa e escolhe **Anular** (apaga a cédula sem mostrá-la e libera um voto novo) ou **Manter voto**. Enquanto houver aviso sem decisão, a votação não pode ser lacrada.
- **Sinais na conferência:** a lista destaca quando o mesmo celular aparece em três votos ou mais e quando o celular do voto é diferente do que aquele CPF/CNPJ usou nos eventos.
- **Limite conhecido:** o painel não envia código por SMS ou e-mail, então não prova quem digitou o voto. A conferência valida o registro; a identidade depende dos sinais acima e do aviso da própria pessoa.
- A consulta à SUSEP não é automática: é feita pela equipe.

## Comitê de Ética

Processos, andamentos, demandas, agenda e atas com assinatura, no rito do Regimento Interno de 18/08/2007 (`comite-regras.js` guarda os prazos, o quórum e as penalidades; o artigo aparece junto de cada ato).

### Primeiro acesso
O portal nasce com a composição publicada pelo sindicato (`comite-composicao.js`, seis efetivos e seis suplentes), **sem acesso para ninguém**; o Regimento de 2007 fala em cinco e cinco, ponto a conferir. No menu **Membros**, o administrador toca em **Liberar acesso** e informa o e-mail e uma senha provisória. Quando o Presidente ou o Secretário passa a ter acesso, só o Comitê cuida dos membros, e o administrador deixa de ver o Comitê (a menos que seja membro). Quem recebe uma senha provisória, ou já tinha usuário no portal e foi incluído por outra pessoa, cria uma senha nova no próximo acesso.

Membro sem acesso entra na agenda, na chamada e na distribuição, mas não assina: a ata só sai para assinatura quando todos os marcados já entram no portal.

### Quem vê o quê
| Quem | Vê |
| --- | --- |
| Presidente, Vice, Secretário e conselheiros | Todos os processos e demandas, menos aqueles em que estiver impedido |
| Suplente e consultor jurídico | Só o que lhes for passado; a agenda mostra a pauta das reuniões em que foram convocados. O suplente que substitui um efetivo só conta no quórum e no voto de um processo depois de ter acesso a ele |
| Membro impedido (art. 23) | Nada daquele processo; na pauta lê "Assunto reservado" e não abre a ata que o cite |
| Apoio à secretaria | Tudo o que um efetivo vê e tudo o que presidência e secretaria lançam. Não vota nem conta no quórum. Quem dá ou retira: Presidente, Vice ou Secretário (ou o administrador, antes de eles terem acesso) |
| Quem é só do Comitê | Nada de eventos, visitas ou associados |

A pauta e a ata são protegidas pelo **número do processo** (ex.: `PED-001/2026`) escrito na pauta: cite sempre pelo número, sem nomes.

### Onde lançar
O painel do Comitê tem os botões **Nova demanda ou filiação**, **Registrar processo**, **Convocar reunião**, **Inserir ata pronta** e **Enviar documento** para quem é da secretaria, da presidência ou do apoio.

- **Convocação:** vai sempre para todos os membros ativos, efetivos e suplentes. Suplente convocado lê a pauta, com os processos que não pode ver como "Assunto reservado".
- **Reunião híbrida:** marcando a opção na convocação, a reunião ganha uma sala do Google Meet. Com a agenda do Google ligada, o próprio Google cria a sala e envia o convite (com Sim, Não ou Talvez) a cada membro com e-mail cadastrado; mudar dia, hora ou local atualiza o convite, e cancelar a reunião avisa o cancelamento. Sem a ligação, a tela da reunião abre o Google Agenda preenchido e guarda o link do Meet colado à mão.
- **Relatório para a Diretoria:** encerrada a votação de uma filiação, a secretaria ou a presidência baixa o PDF com o pedido, os documentos analisados, cada voto, quem não votou, o parecer (se já dado), espaço para as assinaturas e o recibo da Diretoria.
- **CPF, CNPJ e telefone:** todos os campos se formatam durante a digitação. Ao completar um CNPJ, o portal consulta os dados públicos da Receita (BrasilAPI, com a minhareceita.org e a OpenCNPJ como reserva) e preenche nome, contato ou endereço sem apagar o que já foi escrito; número errado é avisado na hora. Na demanda do Comitê, os dados consultados ficam guardados e entram no relatório.
- **Notificação ao denunciado:** no processo aberto por reclamação, **Preparar notificação** gera o ofício com o texto do modelo do Comitê, preenchido com o processo, com as cópias dos documentos marcados no mesmo PDF, para imprimir e assinar. Depois a mesma caixa registra o envio e o recebimento, que abre o prazo de 15 dias.
- **Termo de Comparecimento e Parecer do Relator:** no processo aberto por reclamação, saem em PDF pelos modelos do Comitê, preenchidos com os dados do processo. Ficam como minuta (o parecer com a marca MINUTA) até a pessoa marcar o registro; registrado, vira andamento do processo e não muda mais. A minuta do parecer é vista só pelo relator e pela secretaria.
- **PDFs do Comitê no padrão ABNT:** A4 com margens de 3 e 2 cm, Times 12, entrelinha 1,5, recuo de 1,25 cm, texto justificado e folha numerada no alto à direita (`comite-folha.js`).
- **Relator:** quem preside escolhe na própria ficha do processo; se ele ainda não foi autuado, a autuação é registrada junto.
- **Chamar os membros:** na reunião convocada, **Convidar pelo Google Agenda** abre o evento na conta Google de quem clicou, com os e-mails preenchidos; salvar e enviar é com a pessoa. Há também o texto para copiar e um link de WhatsApp por membro. Vai só dia, hora e local. Cadastre e-mail e WhatsApp em **Membros › Contato**.
- **Filiação:** cada documento anexado é marcado como certo ou com pendência. Com todos analisados, a secretaria ou a presidência abre a votação; todos os membros veem o pedido e votam com o próprio acesso (aprovo, não aprovo com motivo, ou abstenção). A votação é aberta, o consultor jurídico não vota e o parecer só sai depois de encerrada. As outras demandas, como a renovação de associado, não vão a voto.
- **Ata pronta:** guarda a ata antiga ou assinada em papel como arquivo, sem assinaturas do portal.
- **Documentos:** arquivo geral do Comitê, visto por todos os membros; é o único lugar de onde um documento pode ser retirado.
- **Leitor no próprio portal:** o botão **Abrir** mostra PDF, Word (.docx), Excel (.xlsx e .xls) e imagem com zoom, toca áudio (MP3, M4A, AAC, WAV, OGG e Opus) com pulo de 15 s e velocidade, e passa de um documento da lista para o outro. A ata abre no mesmo leitor. Word antigo (.doc), ODT, e-mail salvo e P7S só se baixam. O arquivo não vai a serviço de fora: os leitores (pdf.js, docx-preview, JSZip e SheetJS) ficam na pasta `vendor`, com as licenças. Abrir e baixar entram no registro.

### Assinar as atas pelo Autentique (opcional)

A secretaria pode enviar a ata para assinatura por e-mail, pelo Autentique, em vez de pela senha do portal. Fica pronto, mas só liga com a chave de API: `node ligar-autentique.mjs` (começa em modo teste). Passo a passo, modo teste, produção e webhook em [docs/AUTENTIQUE.md](docs/AUTENTIQUE.md).

### Filie-se: cadastro do corretor (PF ou PJ)

Página pública em `/cadastro` (o link para divulgar e o destino do botão "Filie-se" do site). Com `URL_SITE` definida, a página mostra "Voltar ao site". O corretor escolhe pessoa física ou jurídica, preenche os dados, anexa os documentos obrigatórios (RG, CPF, comprovante de endereço e foto 3x4 do titular; contrato social e foto do responsável técnico na PJ; cônjuge e filhos quando incluídos) e finaliza. O portal monta o pacote já preenchido (proposta de admissão, termos de adesão ao Código de Ética (SINCOR-GO e FENACOR), termo do seguro de vida em grupo e a relação dos arquivos) e o manda por e-mail para ele assinar pelo Autentique. Assinado, o pedido cai na esteira do Comitê como demanda de filiação, com o pacote assinado e todos os documentos anexados (análise e voto como em qualquer filiação). Os pedidos aparecem para a secretaria em **Admissões**.

- Sem o Autentique ligado, o pedido fica *Recebido*: a secretaria baixa o pacote e usa **Levar ao Comitê sem assinatura eletrônica**, dizendo como a assinatura foi conferida (fica no registro e na demanda).
- Em modo teste do Autentique, a assinatura não vale e o pedido nunca segue ao Comitê sozinho.
- Textos provisórios: a proposta de admissão e o termo do seguro de vida usam texto provisório (os modelos oficiais do sindicato ainda não chegaram) e o PDF avisa isso. Para trocar, edite `cadastro-pacote.js` e vire `MODELOS_OFICIAIS` para `true`.
- Segurança: envio só de PDF, JPG e PNG (conferidos pelo conteúdo) de até 8 MB; no máximo 40 arquivos; um CPF/CNPJ não abre dois pedidos; cadastro que ninguém termina em 30 dias é apagado; o acompanhamento é por um endereço com código secreto.
- Cadastro incompleto: o e-mail de lembrete vem **desligado** (Comunicação › Filiação). Ligado, sai uma vez, entre 9h e 18h, para quem começou há 3 dias ou mais e não enviou; a secretaria também pode mandar pela ficha em **Admissões**, no máximo um por dia. O servidor precisa estar ligado.

### Ligar o convite pelo Google Agenda (uma vez)
1. Entre em [script.google.com](https://script.google.com) com a conta que vai aparecer como organizadora e crie um projeto novo.
2. Cole o conteúdo de `google-agenda/Codigo.gs` e, em **Serviços**, adicione **Google Calendar API**.
3. No editor, rode `autorizar` (aceite o acesso à agenda) e depois `criarChave`; a chave aparece no registro de execução.
4. **Implantar › Nova implantação › App da Web**: executar como **Eu**, acesso **Qualquer pessoa**. Copie o endereço que termina em `/exec`. Quem protege o script é a chave: não a envie a ninguém.
5. No computador do portal: `node ligar-agenda.mjs <endereço>`, cole a chave quando pedir e reinicie o portal.

### O que não se apaga
Atos do processo, documentos e ata assinada por todos não têm edição nem exclusão: corrige-se com novo andamento ou na ata seguinte. Só um processo registrado por engano, sem ato e sem documento, pode ser apagado pelo Presidente. Cada abertura de processo, download e assinatura fica registrada.

### Assinatura das atas
O signatário entra com o próprio usuário, marca que leu e digita a senha de novo. Ficam gravados nome, função, data, hora, endereço de rede, aparelho e o código SHA-256 do conteúdo; o painel avisa se o texto guardado deixar de conferir. **Não é assinatura ICP-Brasil nem gov.br.** Para isso, baixe o PDF, assine por fora e anexe o arquivo na própria ata.

### Limites
- Quem administra o servidor ou guarda a cópia de segurança alcança o banco de dados, inclusive o Comitê: os arquivos não são cifrados dentro do banco.
- Prazos contados em dias corridos; o Regimento não fala em dias úteis.
- Os avisos no celular não levam nome, número nem assunto de processo.
- A notificação ao reclamado é feita fora do portal (art. 20); aqui se registram o envio e o recebimento.

## Esqueceu a senha

O portal ainda não tem "esqueci a senha". Quem cuida do computador desliga o portal e roda:

```bash
npm run senha -- pessoa@exemplo.com
```

A senha nova é digitada ali e não aparece na tela. Os aparelhos já conectados dessa pessoa saem. Se ela for membro do Comitê de Ética, o portal pede outra senha no próximo acesso, e a troca fica registrada.

## Colocar no ar

A portaria usa a câmera do celular, e os navegadores só liberam a câmera em endereço **https**. Qualquer hospedagem de Node.js com Postgres serve (Render, Railway, Fly.io, ou um servidor próprio com o `Dockerfile` daqui).

**O servidor precisa ficar ligado o tempo todo:** os lembretes e a fila do WhatsApp rodam dentro dele. Evite planos que adormecem sem acesso.

Em um servidor próprio, o `docker-compose.yml` sobe o painel e o Postgres: preencha o `.env`, acrescente `BANCO_SENHA` e rode `docker compose up -d --build`. Coloque um proxy com https na frente da porta 3000.

Variáveis de ambiente (a lista completa, com e-mail e WhatsApp, está em `.env.example`):

| Variável | Para quê |
| --- | --- |
| `DATABASE_URL` | Endereço do Postgres. Sem ela, usa o banco embutido na pasta `dados/` |
| `ADMIN_EMAIL`, `ADMIN_SENHA` | Primeiro administrador, criado só quando o banco está vazio |
| `URL_PUBLICA` | Endereço oficial do painel, usado dentro dos QR Codes (ex.: `https://eventos.sincorgo.com.br`) |
| `URL_SITE` | Endereço do site do sindicato, para o botão "Voltar ao site" da página de filiação |
| `NODE_ENV=production` | Exige https para o login |
| `PORT` | Porta do servidor (padrão 3000) |

## Marca e logos

- A logo do Sincor-GO vem do site do sindicato (www.sincorgo.com), com as cores do convite oficial (dourado e branco). Os arquivos estão em `public/marca/`; o ícone do painel é a asa da marca.
- Os links que circulam (inscrição, convite, presença e votação) levam título, descrição e imagem de prévia, que aparecem no WhatsApp quando o painel está hospedado.
- Logos dos parceiros (`parceiros-iniciais.json`), em alta resolução e todos em PNG (é o que o e-mail e o certificado conseguem mostrar): sites oficiais (Sicoob Credseguro, Sindseg, Sompo, Maxpar, Fenacor, ENS, Icatu, Ibracor via Fenacor, Consórcio Bancorbrás, Capemisa por relatório publicado pela própria seguradora, HDI), Wikimedia Commons (HDI, Tokio Marine) e o acervo da MG (Allianz, Bradesco, Junto, Mapfre, Porto, Pottencial, Sancor, Yelum, Zurich). Em Sicoob Credseguro e Bancorbrás o arquivo oficial era para fundo escuro e foi colorido para fundo claro; o da Tokio Marine, empilhado, foi remontado na horizontal.
- **Assessorias** (28/11/2026, dos endereços indicados pela organização): Cerrado (símbolo do site dela, com o nome composto ao lado como a página mostra), Nuvo (página de links), Machado's & Ferreira's (símbolo do perfil, sem o nome escrito) e Pac (foto do perfil no Instagram). Se alguma mandar o arquivo original, envie na tela Parceiros.
- Antes do primeiro evento real, vale confirmar com cada parceiro se o arquivo é o da identidade atual dele.

## Dados pessoais (LGPD)

O sistema guarda nome, CPF, celular, e-mail, corretora e, nos eventos com ingresso, a selfie do titular. E-mails passam pelo Resend e as mensagens de WhatsApp pelo servidor Evolution configurado. A inscrição e o envio da foto pedem consentimento. Os textos de consentimento estão em `public/inscricao.html` e `public/convite.html` e devem ser revisados pelo jurídico do sindicato antes do primeiro evento real.
