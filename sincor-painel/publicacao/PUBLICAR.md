# Colocar o portal no ar (Supabase + Cloudflare)

Tudo nas contas **do sindicato**. Do que é da MG, só o servidor do conector de WhatsApp, com uma instância separada para o sindicato.

Montar os arquivos: `npm run montar` (gera `publicar/`, que não vai para o git). Antes de publicar: `npm test` e `npm run ensaio`.

Com um Postgres de teste neste computador (nunca o do sindicato: o ensaio cria e apaga bancos):

- `BANCO=postgres://postgres@127.0.0.1:55432/postgres npm run simultaneo` (muita gente ao mesmo tempo, duas cópias da função);
- `BANCO=<banco de teste já com banco.sql> npm run ensaio`.

## 0. Antes de tudo (revisão de 04/12/2026)

- Contas no CNPJ do sindicato, com dois administradores e verificação em duas etapas. Murilo entra como convidado.
- O DNS do `sincorgo.com.br` está na **Locaweb** (ns1/2/3.locaweb.com.br), com e-mail (MX) lá. Não cancelar a Locaweb antes de copiar todos os registros para a Cloudflare e conferir com `dig`. O SPF cita `kmitd.com`: perguntar ao sindicato o que é antes de mexer.
- O código está num repositório pessoal e público. Decidir com o sindicato: repositório privado em nome dele.
- Desligar `EMAIL_AUTOMATICO` e `WHATS_AUTOMATICO` no portal deste computador antes de tirar a cópia final: os dois portais não podem processar as mesmas filas.

## 1. Supabase (banco e função)

1. Criar o projeto (plano Pro, região **São Paulo, sa-east-1**). Em Settings: ligar "Enforce SSL" e **desligar a Data API** (o portal não usa; menos uma porta aberta).
2. SQL Editor (aba nova, conferindo o nome do projeto no topo): rodar `publicar/supabase/banco.sql`. Pode ser repetido. **A cada versão nova, o `banco.sql` vem antes da função**: ele grava a marca da versão das tabelas, e a função recusa atender (erro 503 com aviso claro) se a marca não bater.
3. Edge Functions > Secrets: preencher o que está em `publicar/supabase/segredos.exemplo`. `PORTAL_CHAVE` e `TAREFAS_CHAVE` são duas senhas longas e aleatórias, diferentes entre si. `DATABASE_URL`: o endereço do **Transaction pooler** (porta 6543), sempre: a conexão direta é só IPv6. `PG_CA`: o certificado do banco (Settings > Database > SSL), para a conexão conferir com quem fala.
4. Publicar a função (de dentro de `publicar/`): `supabase functions deploy portal --project-ref <projeto>`. Com `--use-api` o limite do pacote é 5 MB; sem ele (montagem local com Docker) é 20 MB. Se a publicação recusar pelo tamanho, usar a montagem local. Conferir que a verificação de JWT está desligada para esta função (a porta é a `PORTAL_CHAVE`).
5. SQL Editor: gravar os dois valores no cofre (comandos no começo de `rotinas.sql`; para trocar depois, `vault.update_secret`) e rodar `publicar/supabase/rotinas.sql`.
6. Conferir que a rotina chegou à função: `select status_code, content from net._http_response order by created desc limit 5;` (tem de ser 200).

### Levar os dados que já existem (antes do passo 5 acima)

A base limpa de 04/12/2026 (usuário administrador, parceiros, membros do Comitê, o processo em andamento, documentos e histórico) está fora do git, em `~/Projetos/sincor-copias/`. Se algo mudar no portal local até lá, gerar uma cópia nova com o portal parado (`npm run backup`).

1. Depois do `banco.sql` e **antes** do `rotinas.sql` (ele criaria um administrador e a restauração recusaria o banco por não estar vazio).
2. `DATABASE_URL="<endereço do banco do sindicato>" npm run restaurar -- <arquivo.json.gz>` (o endereço tem a senha do banco: não gravar em arquivo).
3. No SQL Editor, apagar as chaves de aviso do computador, para o portal no ar gerar as dele: `delete from config where chave = 'avisos'; delete from push_assinaturas;`
4. Cada pessoa reativa os avisos no celular.

Ensaiado em um Postgres 17 neste computador: contagens iguais e o início do portal não duplica nada.

## 2. Cloudflare (telas)

1. Criar o projeto na Pages e publicar a pasta: `wrangler pages deploy publicar/cloudflare --project-name <nome>`.
2. `PORTAL_FUNCAO_URL` = `https://<projeto>.supabase.co/functions/v1/portal` e `PORTAL_CHAVE` (segredo, igual à da função; `wrangler pages secret put PORTAL_CHAVE`). Publicar de novo.
3. Ligar o domínio `portal.sincorgo.com.br` pelo painel da Pages (CNAME feito à mão antes dá erro 522) e colocar esse endereço em `URL_PUBLICA` na função.
4. **Cota**: no plano grátis do Workers, 100 mil pedidos por dia, e cada pedido à porta conta (erro 1027 quando passa). Em dia de evento grande ou com o site novo no ar, assinar o Workers Paid (US$ 5/mês) antes. A porta guarda por alguns segundos o que é público (`/api/site`, fotos do site, logos de parceiros), o que poupa a função, mas não a cota da porta.

## 3. Site e Instagram

- Gerar o site com o endereço do portal (pasta `SINCOR-GO - Site/fonte`): `SINCOR_PORTAL=https://<portal> python3 gerar.py`.
- Colocar o endereço do site em `URL_SITE` na função.
- Publicações: no portal, Comunicação > Publicações. Quem tem o módulo Comunicação publica no site aberto.
- Instagram (feito pelo sindicato, na conta dele):
  1. Conta do Instagram profissional (comercial ou criador). Não precisa de página no Facebook.
  2. Em developers.facebook.com, criar um app do tipo Business, abrir Instagram > API setup with Instagram business login e usar "Generate token" na conta do sindicato.
  3. Gravar o código no segredo `INSTAGRAM_TOKEN` da função. O portal confere a cada 30 minutos e renova o código sozinho.
  4. Em Comunicação > Publicações, "Conferir agora" e olhar se as fotos e as legendas vieram.
- Se ficar mais de 60 dias sem conferir (função desligada), o código vence: gerar outro.

## 4. Conferir antes de liberar

- Entrar no portal, criar um evento de teste, inscrever, fazer o check-in e gerar os PDFs.
- Ver em Edge Functions > Logs se algum pedido bate no limite de processamento.
- No banco: `select jobname, status, return_message from cron.job_run_details join cron.job using (jobid) order by start_time desc limit 20;`
- Com a chave pública (anon) do projeto, tentar ler uma tabela: tem de ser recusado.
- Só depois disso, apagar o `0` de `EMAIL_AUTOMATICO` e `WHATS_AUTOMATICO`. Enquanto estiverem em 0, as rotinas de envio respondem "não encontrada": é esperado.

## O que muda em relação ao computador

- Neste computador o portal agora atende só o próprio Mac (`127.0.0.1`). Para abrir de outro aparelho na rede, `HOST=0.0.0.0` (e de preferência atrás de HTTPS). Atrás de um proxy conhecido, `TRUST_PROXY=1`; sem isso o portal ignora `X-Forwarded-For`, para ninguém escapar do limite de senha trocando o cabeçalho.

- E-mails saem em lotes a cada 30 segundos (10 por vez; com anexo, 4 por vez).
- Com mais de 250 presentes, os certificados são baixados em partes.
- A cópia de segurança é a diária do Supabase (7 dias). A segunda cópia, fora do Supabase, ainda não foi feita.
- Os programas `ligar-*.mjs` e `npm run senha` mexem em arquivos do computador: no ar, os valores vão direto nos segredos da função.

## Ainda não testado

O Instagram foi testado só com um servidor de imitação, nunca com a conta real. A documentação da Meta é contraditória sobre a legenda neste tipo de acesso: conferir no primeiro uso. Publicações fixadas no perfil não são diferenciadas: a faixa segue a data.

Nada foi publicado. Testado em um Postgres 17 neste computador e no Deno: falta conferir no Supabase (pg_cron, pg_net e o cofre não existem aqui), na rede da Cloudflare, os avisos no celular (web push) e o tempo de processamento real.
