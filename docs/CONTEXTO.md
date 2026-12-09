# Contexto do projeto Valoria (para o Claude)

Atualizado em 2026-12-09. Carregado automaticamente pelo `CLAUDE.md`.

## O que é

App de finanças pessoais e empresariais (método de consultoria Valoria, grupos NCE:
necessidades / construção / estilo / livre). Next.js 16 + Supabase. Pessoa física (PF)
e empresas (PJ) separadas e consolidadas, com relatórios.

## Infra e deploy

- **Produção na VPS desde 2026-12-07:** https://app-valoria.srv.arvanolix.tech (Dokploy, projeto
  `valoria-financas`: Compose do Supabase + Compose "site" do app). Detalhes em `infra/README.md`.
- GitHub `Zaph0dBee/valoria`. **Branch de produção: `main`** (autodeploy no Dokploy a cada push;
  push direto, aprovado pelo usuário) depois de `npm run check` e `npm run build` verdes.
- Banco: Supabase self-hosted na VPS (container `valoriafinancas-valoriafinancas-cpehcm-db-1`,
  objetos de `supabase_admin`). **Tem usuários reais** (28): migrations precisam preservar dados;
  aplicar como `supabase_admin` antes do push do app.
- A Vercel (https://valoria-azadi.vercel.app, branch `main`) só redireciona para a VPS (`vercel.json`).
  O Supabase da nuvem (`tgtsfodmdoclscklhglz`) ficou congelado como cópia de 2026-12-07; ninguém mais
  escreve lá. Não recopiar a nuvem por cima da VPS.
- E-mail (esqueci minha senha) sai pelo Gmail do usuário; cadastro sem confirmação de e-mail.
- E2E (Playwright): passar `E2E_EMAIL`/`E2E_PASSWORD` da conta de teste na linha de comando (a senha
  não fica salva; pedir ao usuário). A conta de teste pode importar e criar dados à vontade.
  O `.env.local` aponta para o Supabase da VPS (`api-valoria.srv.arvanolix.tech`), não para a nuvem.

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

- **Fatura de cartão (2026-12-07):** botão "Inverter sinais" na revisão da importação; a tela
  sugere inverter quando >= 80% das linhas vêm como receita (`looksLikeCardBill`).

- **Fora do resultado (2026-12-07):** `categories.exclude_from_result` (receita/despesa). Sai de
  receita/despesa/resultado no resumo mensal, NCE e gráfico por categoria; o saldo continua somando.
  Migration `20261207200000_exclude_from_result.sql` (aplicada na VPS), teste `supabase/tests/exclude_from_result.test.sql`.
  Testes SQL: rodar cada arquivo dentro de `begin; ... rollback;` como `supabase_admin`;
  `phase1_financial_profiles` falha desde que existem lançamentos em PJ (supõe tudo no PF).

- **Fase 1 da avaliação (2026-12-09)** — ver `docs/avaliacao-2026-12-08.md`: sugestão por palavra
  inteira, trecho de regra com 2 palavras, aprende sozinho com 3+ iguais, descrição genérica só com
  histórico unânime; dedupe pela direção do dinheiro (inclui transferências recebidas); sugere
  transferência que o outro perfil já lançou (data mais próxima, ±2 dias); conta prevista exige nome
  ou valor ±3% (sem histórico importado); pagamento de fatura vai para categoria "fora do resultado"
  se existir; importar vários arquivos, colar texto, arrastar; /transacoes por mês (?m=), busca sem
  acento (?q=), "Sem categoria (N)", categoria em massa; OFX com milhar; headers de segurança;
  `error.tsx`. **Não usar `loading.tsx` em (app)**: duplicava a tela no HTML (e2e pegou).

- **Recomendações Substituir / Diminuir / Cortar (2026-12-09)** — spec
  `docs/superpowers/specs/2026-12-09-recomendacoes-design.md`. /transacoes abre **agrupado por
  categoria** (setinha abre; `?vista=lista`, `?q=`, `?sem_categoria=1`, `?p>1` ou >500 no mês = lista).
  Regras fixas em `src/lib/recommendation-rules.ts` (Uber/99 → ônibus; iFood → cozinhar; streaming,
  clubes, tarifas, juros → cortar); Diminuir = gasto do dia a dia ≥ 1,3× a média de 3 meses fechados
  com dados e ≥ R$ 50 (ou acima do planejado), sem essenciais nem contas fixas. "Feito" guarda a média
  de antes (calculada no servidor) e mostra a economia por mês; "Mantenho" esconde para sempre.
  Tabela `spending_actions` (migration `20261209120000_spending_actions.sql`, aplicada na VPS; teste
  `supabase/tests/spending_actions.test.sql`). Cartão no Painel (só com perfil escolhido). Análise em
  `src/lib/recommendations.ts`; carregador `loadRecommendationsSafe` (falha vira "sem cartão", não
  derruba a tela); UI compartilhada em `src/components/recommendations/rec-ui.tsx`. e2e
  `e2e/recomendacoes.spec.ts` cria e apaga a própria empresa de teste.

## Pendências

- Testar um **cadastro novo** em produção (categorias criadas pelo banco) — pedir ao
  usuário permissão e um e-mail antes de criar conta.
- Conferir no SQL Editor: `select count(*) from profiles where onboarded_at is null;` → esperado 0.
- Pequenos problemas adiados do PF+PJ: empresa arquivada só com aportes some dos
  relatórios; erro da exportação salvo como .csv; `createCompany` pode duplicar ao repetir; "Minhas empresas" aparece para
  quem só tem PF; excluir empresa com aportes recebidos dá erro de FK no `delete_company`.
- Orçamentos (`budgets`) existem no banco sem interface; os recorrentes viraram as contas fixas (/contas).
- Próximo (fase 2 da avaliação): painel "pode gastar R$ X", planejado × realizado, lembrete por e-mail,
  categoria padrão "Pagamento de fatura" (fora do resultado) no modelo, correções de banco.
- Recomendações, adiado: total economizado no Consolidado (precisa da análise por perfil);
  "Selecionar todos" no modo agrupado; regras com falso positivo possível ('99' em descrições,
  'mora' sobrenome, 'iof' em compra internacional) — o "Mantenho" dispensa.
- WhatsApp (Evolution já conectada): notificação ficou em conversa, sem decisão do que a pessoa faz
  ao receber.
- Futuro: Open Finance (ex.: Pluggy); migrar app + banco para a VPS.
