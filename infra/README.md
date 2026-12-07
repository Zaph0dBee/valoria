# Infra do Valoria na VPS arvanolix

Nenhum segredo neste arquivo.

## Nomes (padrao `<cliente>-<sistema>`)
| Item | Nome |
|---|---|
| Projeto no Dokploy | `valoria-financas` (servico compose `supabase`) |
| API + Studio | `https://api-valoria.srv.arvanolix.tech` (Studio na raiz, com usuario e senha) |
| App (futuro) | `https://app-valoria.srv.arvanolix.tech` |
| Segredos (VPS) | `~/segredos/valoria-supabase.env` (modo 600) |
| Supabase (Studio) | `Valoria Financas - Prod` |
| Branch de deploy | `main` (a `vps` foi juntada na `main` em 2026-12-07 e apagada); autodeploy pela `main` verificado nos dois servicos |

## O que e
Supabase proprio (Postgres 17 + Auth, REST, Realtime, Storage, Meta, Studio, gateway) em
`infra/supabase/docker-compose.yml`, gerado por `gerar-compose.py` a partir do repositorio oficial
(commit `fa9594b2`). Molde do Legacy Essence, com diferencas: sem Edge Functions, sem imgproxy e sem pooler;
nenhuma porta publicada; dados em volumes nomeados; so o gateway entra na `dokploy-network`.
Cadastro por e-mail aberto, com confirmacao automatica ate existir SMTP.

## Subir (Dokploy)
1. Projeto `valoria-financas` > Create Service > Compose, fonte GitHub `Zaph0dBee/valoria`, branch `main`,
   Compose Path `./infra/supabase/docker-compose.yml`.
2. Aba Environment: colar o conteudo de `~/segredos/valoria-supabase.env`
   (PowerShell: `ssh arvanolix "cat ~/segredos/valoria-supabase.env" | Set-Clipboard`).
3. Deploy. Depois, aplicar `supabase/migrations/*.sql` em ordem no banco (container `db`).

## Fora desta etapa
Dados de producao (hoje no Supabase nuvem), o app na VPS e a virada do dominio. O app em producao
continua na Vercel + Supabase nuvem.

## Verificado
2026-11-30: pilha no ar (8 servicos saudaveis, HTTPS ok); 20 migrations aplicadas em banco vazio sem erro;
10 tabelas, todas com RLS; as duas FKs de `transactions` para `financial_profiles` presentes; RPCs presentes;
cadastro e login pela API ok, com perfil e 24 categorias criados pelo gatilho `handle_new_user` (usuario de teste apagado).
Projeto no Dokploy criado como `valoriafinancas-valoriafinancas-cpehcm` (nome gerado pelo painel).

## Backup
- `infra/scripts/backup.sh` roda todo dia as 04:30 (crontab do `zaphod`); copia em `~/valoria/scripts/`.
  Grava `~/valoria/backups/valoria-AAAAMMDD-HHMMSS.tar.gz` (modo 600) com `banco.dump` (pg_dump -Fc, inclui `auth`),
  `arquivos.tar.gz` (storage) e `segredos.env`. Guarda 14 dias. Log em `~/valoria/backup.log`.
- `testar-restauracao.sh` restaura o ultimo backup num Postgres temporario e mostra contagens
  (2026-11-30: 1 usuario, 24 categorias, 1 perfil, iguais a origem).
- Recuperar de verdade: extrair o `.tar.gz`, subir a pilha com o `segredos.env` do backup e
  `pg_restore --clean --if-exists -d postgres banco.dump` no container `db`.
- **Pendente:** copia fora da VPS (os backups guardam os segredos, entao a copia deve ser criptografada) e monitor
  de falha no Uptime Kuma (URL em `~/segredos/valoria-kuma.url`).

## App (Next.js)
- `Dockerfile` na raiz + `infra/app/docker-compose.yml` (Traefik, dominio `app-valoria.srv.arvanolix.tech`, healthcheck).
  `output: 'standalone'` so liga com `BUILD_STANDALONE=1` (o Dockerfile define; a Vercel nao).
- `NEXT_PUBLIC_*` sao embutidas no build: mudou a URL ou a chave, precisa rebuildar.
- Dokploy: no projeto `valoria-financas`, Create Service > Compose, fonte Git `Zaph0dBee/valoria`, branch `main`,
  Compose Path `./infra/app/docker-compose.yml`, Environment = `~/segredos/valoria-app.env`.
- **No ar desde 2026-12-07** pelo Dokploy (Compose `valoriafinancas-valoriafinancas-4yij0g`, autodeploy da `main`):
  cada push na `main` republica o app e o Supabase. A Vercel tambem builda a `main`, mas o `vercel.json` so redireciona.

## E-mail (SMTP)
- Gmail `yoru3570@gmail.com` (senha de app em `~/segredos/valoria-gmail.senha`), porta 587, remetente "Valoria".
  Limite do Gmail: ~500 e-mails/dia. Confirmacao de cadastro continua desligada (`ENABLE_EMAIL_AUTOCONFIRM=true`).
- "Esqueci minha senha": `/recuperar-senha` -> e-mail (modelo em `/emails/recuperar-senha`, servido pelo app) ->
  `/auth/callback?next=/nova-senha`. O link precisa ser aberto no mesmo navegador (PKCE).
- Testado em 2026-11-30 (build 1m11s): `/` 200, `/login` 200, `/dashboard` redireciona para o login,
  chunks apontam so para `api-valoria...` (nenhuma referencia a nuvem antiga).
