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
| `/admin/portaria/ID` | Recepção | Leitura do QR pelo celular e busca por nome/CPF |
| `/admin/sorteio/ID` | Telão | Roleta do sorteio |

## Regras que o sistema aplica

- **Associado** é quem tem o CPF, ou o CNPJ da empresa, na lista importada em Associados. A conferência é feita na hora, então atualizar a lista vale imediatamente.
- Ingresso de categoria "associado" só é emitido ou repassado para quem está na lista. Para os demais, só como "não associado (preço cheio)".
- O QR Code do ingresso só aparece depois da selfie. O titular não consegue trocar a foto; só a equipe libera uma nova.
- Repasse só pelo painel. O QR antigo deixa de valer, o novo titular envia a própria selfie e o histórico fica registrado.
- Sorteio: só entra quem confirmou presença, ninguém ganha duas vezes no mesmo evento, e o ganhador é escolhido no servidor com gerador aleatório criptográfico.
- Perfil **Portaria** só lê QR e confirma presença. Perfil **Administrador** faz todo o resto.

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
