# Contexto do projeto Valoria (para o Claude)

Atualizado em 2026-11-30. Carregado automaticamente pelo `CLAUDE.md`.

## O que é

App de finanças pessoais e empresariais (método de consultoria Valoria, grupos NCE:
necessidades / construção / estilo / livre). Next.js 16 + Supabase. Pessoa física (PF)
e empresas (PJ) separadas e consolidadas, com relatórios.

## Infra e deploy

- GitHub `Zaph0dBee/valoria`. **Push direto na `main`** (aprovado pelo usuário, sem PR),
  depois de `npm run check` (typecheck + lint + vitest) e `npm run build` verdes.
- Vercel: projeto `prj_mORoCGPi3AAky1UR7QIeb0CtjCAN`, time `team_hdjluXa0PTLOD0ukkWXy0lm6`;
  cada push na main publica em produção: https://valoria-azadi.vercel.app
- Banco: **Supabase na nuvem**, projeto `tgtsfodmdoclscklhglz`. **Tem usuários reais**
  (27 em 2026-11-25): migrations precisam preservar dados.
- **O Valoria ainda NÃO está na VPS.** O Supabase self-hosted da VPS arvanolix
  (`legacy-api.srv.arvanolix.tech`) é de outro sistema (Legacy Essence). Migrar o
  Valoria para a VPS é um projeto futuro.
- Se o conector (MCP) do Supabase não enxergar o projeto, o usuário pode rodar o SQL
  no SQL Editor do painel (foi assim em 2026-11-30). Rodando pelo painel, a migration
  não fica registrada em `supabase_migrations`; o arquivo em `supabase/migrations/` é a fonte.
- Com `apply_migration` do MCP, a versão registrada é o horário atual: renomear o arquivo
  local para bater.
- E2E (Playwright) precisa de `E2E_EMAIL`/`E2E_PASSWORD` no `.env.local` (hoje não estão lá).
  A conta logada no navegador do Playwright é **conta de teste**: pode importar e criar
  dados à vontade, sem precisar apagar.

## Regras aprendidas (não repetir erros)

- Depois de qualquer migration, testar em produção **todas as telas que leem as tabelas
  tocadas** (não só o painel). Em 2026-11-25 uma segunda FK entre `transactions` e
  `financial_profiles` deixou a lista de lançamentos vazia por ~3 min.
- Embed de `transactions` → `financial_profiles` **sempre** com
  `financial_profiles!transactions_profile_id_fkey(...)`.
- Mudança de banco que o app novo depende: aplicar a migration **antes** do push do app.

## O que já está pronto

- **PF + PJ (fases 1–4), no ar:** perfis financeiros (1 PF + N empresas), seletor de
  perfil, categorias/lançamentos/importação/saldo por perfil, transferências entre perfis
  (pró-labore, lucros, aporte; dedupe entre os dois extratos), painel da empresa com
  imposto (`is_tax`) e lucro sugerido em 1 clique (RPC `register_profit_distribution`,
  com trava por empresa+mês), página /relatorios e exportação CSV.
  Design: `docs/superpowers/specs/2026-11-25-pf-pj-perfis-design.md`; planos em
  `docs/superpowers/plans/`.
- Decisões do usuário: pró-labore lançado uma vez no lado da empresa (custo da PJ,
  receita da PF, fora do consolidado); lucro não é puxado sozinho — o app sugere
  "disponível para distribuir" e o usuário confirma; nome da empresa rotula tudo.
- **Importar CSV de qualquer banco (2026-11-30):** `src/lib/csv-parser.ts` acha data,
  valor e descrição pelo conteúdo (cabeçalho só desempata), aceita linhas de título antes
  da tabela, qualquer separador, sem cabeçalho, C/D ou Entrada/Saída, débito/crédito
  separados, datas dd/mm/aa, com hora ou americanas; pula linhas de saldo. Testes em
  `src/lib/csv-parser.test.ts`; testado em produção com formatos Inter, BB, Nubank,
  sem cabeçalho e débito/crédito.
- **Categorias padrão para todas as contas (2026-11-30):** migration
  `supabase/migrations/20261130120000_default_categories_for_all.sql` (já aplicada).
  `handle_new_user` aplica `apply_financial_template` no cadastro; a opção do formulário
  saiu. O modelo segue a planilha de orçamento familiar do usuário (grupos Casa,
  Transporte, Alimentação, Crianças, Saúde, Lazer, Gastos Pessoais, Férias/Viagens, Pet,
  Custos Financeiros) e ganhou: Vendas; Faxina/Diarista, Segurança, Serviços/Reparos;
  Aplicativos (Uber/99), Lavagem; Terapia; Joias, Compras online, Dízimo/Oferta; Ração;
  Consórcios, Impostos, Acordos judiciais.

## Pendências

- Testar um **cadastro novo** em produção (categorias criadas pelo banco) — pedir ao
  usuário permissão e um e-mail antes de criar conta.
- Conferir no SQL Editor: `select count(*) from profiles where onboarded_at is null;` → esperado 0.
- CSV de **fatura de cartão**: valor positivo é compra, mas entra como receita (o usuário
  troca na revisão). Possível melhoria: botão "inverter sinais".
- Pequenos problemas adiados do PF+PJ: empresa arquivada só com aportes some dos
  relatórios; erro da exportação salvo como .csv; `createCategory` não checa categoria
  arquivada; `createCompany` pode duplicar ao repetir; "Minhas empresas" aparece para
  quem só tem PF; excluir empresa com aportes recebidos dá erro de FK no `delete_company`.
- Orçamentos e lançamentos recorrentes existem no banco (migrations 20260822000004–06),
  mas a interface nunca foi feita.
- Futuro: Open Finance (ex.: Pluggy); migrar app + banco para a VPS.
