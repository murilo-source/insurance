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

## Regras que o sistema aplica

- **Associado** é quem tem o CPF, ou o CNPJ da empresa, na lista importada em Associados. A conferência é feita na hora, então atualizar a lista vale imediatamente.
- **Uma pessoa, uma inscrição.** A inscrição é pelo CPF da pessoa e cada evento aceita um CPF uma vez. Quem é associado na PF e na PJ concorre uma vez só.
- **Cota de ingressos por associação.** Ingresso a preço de associado sai da cota de um CPF ou CNPJ da lista. A quantidade por associação é definida em cada evento (padrão 2). Quem é associado na PF e na PJ tem uma cota para cada documento. Em cada cota, um ingresso é do próprio associado e os demais são de acompanhantes; tudo fica registrado. Fora da cota, só como "não associado (preço cheio)".
- **Presença pelo QR da entrada** (eventos de inscrição aberta): o código do QR muda a cada minuto e vale por cinco, para ninguém confirmar presença de fora do evento. Quem chega sem inscrição se inscreve na hora e já fica presente.
- **Parceiros:** cada evento pode ter um parceiro (seguradora) com logo e cores. A inscrição, o convite, a presença e o telão assumem essa identidade. O texto sobre a cor da marca é ajustado sozinho para continuar legível.
- O QR Code do ingresso só aparece depois da selfie. O titular não consegue trocar a foto; só a equipe libera uma nova.
- Repasse só pelo painel. O QR antigo deixa de valer, o novo titular envia a própria selfie e o histórico fica registrado.
- Sorteio: só entra quem confirmou presença, ninguém ganha duas vezes no mesmo evento, e o ganhador é escolhido no servidor com gerador aleatório criptográfico.
- Perfil **Portaria** só lê QR e confirma presença. Perfil **Administrador** faz todo o resto.

## Votações

Para prêmios como o Bandeirante. No menu Votações a equipe cria a votação, cola as categorias e os indicados, abre e divulga o link.

- **Quem vota:** quem tem registro de corretor na SUSEP, pessoa física ou jurídica. É um voto por CPF ou CNPJ; quem tem os dois registros vota uma vez com cada.
- **Conferência:** o voto entra na hora, mas só conta depois que a equipe marca o eleitor como válido, consultando o registro na SUSEP. Dá para validar em lote subindo uma planilha de CPFs/CNPJs com registro ativo.
- **Sigilo:** nenhuma tela ou planilha mostra em quem cada eleitor votou. Ao **lacrar** o resultado, os votos de eleitores recusados são descartados e o vínculo entre eleitor e cédula é apagado do banco. Até o lacre, esse vínculo existe no banco de dados (é o que permite descartar o voto de quem for recusado).
- A consulta à SUSEP não é automática: é feita pela equipe.

## Colocar no ar

A portaria usa a câmera do celular, e os navegadores só liberam a câmera em endereço **https**. Qualquer hospedagem de Node.js com Postgres serve (Render, Railway, Fly.io, ou um servidor próprio com o `Dockerfile` daqui).

Variáveis de ambiente:

| Variável | Para quê |
| --- | --- |
| `DATABASE_URL` | Endereço do Postgres. Sem ela, usa o banco embutido na pasta `dados/` |
| `ADMIN_EMAIL`, `ADMIN_SENHA` | Primeiro administrador, criado só quando o banco está vazio |
| `URL_PUBLICA` | Endereço oficial do painel, usado dentro dos QR Codes (ex.: `https://eventos.sincorgo.com.br`) |
| `NODE_ENV=production` | Exige https para o login |
| `PORT` | Porta do servidor (padrão 3000) |

## Dados pessoais (LGPD)

O sistema guarda nome, CPF, celular e, nos eventos com ingresso, a selfie do titular. A inscrição e o envio da foto pedem consentimento. Os textos de consentimento estão em `public/inscricao.html` e `public/convite.html` e devem ser revisados pelo jurídico do sindicato antes do primeiro evento real.
