# Integração com o Sicoob Credseguro (segunda fase)

Situação em 05/12/2026: **o portal não tem nenhuma integração com o Sicoob.** As contribuições são lançadas e baixadas à mão no módulo Associados. O sindicato emite os boletos, dá as baixas e acompanha tudo pelo Sicoob Credseguro. A integração fica para um segundo momento.

O que segue é uma pesquisa preliminar. O portal oficial (developers.sicoob.com.br) só abre com JavaScript e não pôde ser lido. Quase tudo veio de integradores (Kobana, Omie, ACBr, TOTVS, CIGAM) e de um SDK comunitário. **Nada aqui está confirmado:** precisa ser conferido com a cooperativa antes de qualquer decisão.

## Caminho 1: API de Cobrança Bancária (v3)

- Endereço citado em produção: `https://api.sicoob.com.br/cobranca-bancaria/v3`. A sandbox é citada com dados fixos de exemplo.
- Acesso por OAuth2 *client_credentials*, com escopos como `boletos_inclusao` e `boletos_consulta`. No SDK, o token dura 300 s.
- As fontes divergem quanto ao certificado. O SDK usa certificado e chave privada; Omie e Mais Controle pedem só o *Client ID* e o *Secret*. Não está confirmado se é preciso um certificado A1 ICP-Brasil.
- Operações citadas: registrar boleto, consultar, mudar o vencimento, baixar/cancelar e protestar.
- A baixa automática seria lida por uma consulta de movimentos, já que não se achou webhook de boleto (só de Pix).
- Também há divergência sobre o fim da v2: há fonte dizendo que ela foi desligada em 30/04/2025 e fonte dizendo que não.

## Caminho 2: Pix

- Integradores listam cobrança imediata e com vencimento, copia e cola, webhook de confirmação e devolução.
- Não se confirmou Pix Automático nem boleto com Pix (híbrido).

## Caminho 3, sem API: arquivos CNAB 240/400

- Arquivo de remessa gerado pelo portal, arquivo de retorno lido para dar as baixas.
- Exige convênio de cobrança ativo (código no Sicoobnet Empresarial), além de agência e conta.

## Perguntas para o gerente do Credseguro

1. A conta PJ do sindicato tem convênio de cobrança ativo? Qual o código?
2. A cooperativa libera a API de Cobrança v3 e a de Pix para essa conta? Quem pede e como?
3. Precisa de certificado digital (A1) ou só *Client ID* e *Secret*?
4. Existe sandbox e um manual de criação do aplicativo?
5. Tem boleto com Pix (QR no boleto)? E aviso automático (webhook) quando o boleto é pago?
6. Quais as tarifas: emissão, liquidação, baixa e uso da API?
7. Se a API não sair agora, a cobrança por CNAB 240 (remessa e retorno) está disponível?

## Como ligaria no portal (quando chegar a hora)

- A contribuição em aberto gera o boleto ou o Pix. O número e a linha digitável ficam na própria linha da contribuição.
- Uma rotina agendada consulta as liquidações (ou lê o retorno CNAB) e faz a baixa com a data e o valor pagos. Vale a mesma regra de hoje: pagar menos que o valor conta como desconto e respeita a alçada.
- As credenciais ficam só no `.env` do servidor, nunca no banco nem no repositório.
