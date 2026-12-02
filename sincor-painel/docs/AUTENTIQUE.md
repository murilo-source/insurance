# Assinatura das atas pelo Autentique

O portal já vem pronto: falta só a conta no Autentique e a chave de API. Enquanto a chave não existe, o portal segue
assinando as atas pelo próprio portal (senha de cada membro) e a opção "Pelo Autentique" aparece desativada.

## O que é preciso (uma vez)

1. **Conta no Autentique.** Criar em autentique.com.br com o e-mail de quem vai responder pela assinatura das atas
   (decisão do sindicato: em nome do SINCOR-GO ou de quem cuida do portal). Conta grátis serve para começar.
2. **Chave de API.** No painel do Autentique, em *Perfil → Chaves de API* (painel.autentique.com.br/perfil/api), gerar uma
   chave. Ela aparece uma vez: não colar em conversa, e-mail ou nota.
3. **Ligar no portal**, no computador que roda o portal:

   ```bash
   node ligar-autentique.mjs
   ```

   O script pede a chave sem mostrá-la, confere de quem é a conta e grava no `.env` (permissão 600), em **modo teste**.
   Depois, reiniciar o portal. Em produção (servidor), a chave vai como variável de ambiente `AUTENTIQUE_TOKEN`
   (e `AUTENTIQUE_SANDBOX=1` até o teste passar).
4. **Testar em modo teste.** Abrir uma ata em rascunho → *Assinatura → Pelo Autentique* → enviar. Os e-mails de teste chegam
   aos membros, cada um assina, e a ata mostra "Teste concluído: estas assinaturas não valem". Documentos de teste não
   gastam crédito, não valem como assinatura e o Autentique apaga em poucos dias. A ata de teste nunca vira "assinada":
   reabrir e enviar de novo, já em produção.
5. **Produção:**

   ```bash
   node ligar-autentique.mjs producao
   ```

   Pede a confirmação digitada `PRODUCAO`. Reiniciar o portal. Para voltar ao teste: `node ligar-autentique.mjs teste`.
6. **Webhook (opcional).** O portal já confere sozinho, a cada 10 minutos, as atas que esperam assinatura, e o botão
   *Atualizar* da ata faz na hora. O webhook faz o aviso chegar na hora: cadastrar no painel do Autentique o endereço
   `https://<endereço do portal>/api/autentique/webhook`, com os eventos `signature.accepted`, `signature.rejected` e
   `document.finished`, e gravar o segredo com `node ligar-autentique.mjs webhook`. A documentação do Autentique descreve o
   cadastro de endpoints na área do plano Corporativo; se a conta comum não tiver, a conferência automática basta.

`node ligar-autentique.mjs status` mostra o que está ligado, sem mostrar valores.

## Como funciona

- A secretaria escolhe *Pelo Autentique* ao enviar a ata. O portal gera o PDF e cria o documento no Autentique com um
  signatário por membro (o e-mail de contato do cadastro do membro, ou o e-mail do acesso). O Autentique manda o pedido
  de assinatura por e-mail; cada um assina por lá (e informa nome e CPF ao assinar).
- O portal acompanha: quem viu, quem assinou, quem recusou (com o motivo). Recusa avisa a secretaria.
- Quando todos assinam, o portal baixa o arquivo assinado, guarda junto da ata e marca a ata como assinada. "Ver PDF"
  passa a abrir o arquivo assinado.
- *Reabrir para corrigir* apaga o documento no Autentique e devolve a ata ao rascunho (as assinaturas colhidas são anuladas,
  como já era no portal).
- Sem a chave, nada disso aparece como opção e o fluxo antigo continua igual.

## Cadastro do corretor (mesma conta, mesmo modo)

O pacote de filiação do corretor (página pública `/cadastro`) usa o mesmo Autentique e o mesmo modo: em teste, vai como sandbox e não segue ao Comitê; em produção, o signatário é o e-mail do corretor e, quando ele assina, o portal baixa o arquivo assinado e abre a demanda de filiação. Conta no plano gratuito: 10 documentos por mês, e cada pedido de filiação usa 1.

## Referências

Documentação oficial: docs.autentique.com.br/api (endpoint `https://api.autentique.com.br/v2/graphql`, `Authorization: Bearer <chave>`).
Cliente do portal: `autentique.js`. Atas: `comite-autentique.js`. Cadastro do corretor: `cadastro-corretor.js` e `cadastro-pacote.js`.
