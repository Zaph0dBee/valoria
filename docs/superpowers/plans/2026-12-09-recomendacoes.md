# Recomendações (Substituir / Diminuir / Cortar) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** /transacoes agrupado por categoria com recomendações Substituir/Diminuir/Cortar, "Feito"/"Mantenho", economia medida e cartão no Painel.

**Architecture:** Regras e análise em funções puras de `src/lib` (testadas com vitest); uma tabela nova `spending_actions` guarda as decisões; um carregador server-side monta a análise para /transacoes e /dashboard; uma Server Action grava Feito/Mantenho recalculando a média no servidor.

**Tech Stack:** Next.js 16 (App Router, Server Actions), Supabase (Postgres self-hosted, RLS), TypeScript, Tailwind, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-recomendacoes-design.md` (ler inteiro, inclusive "Decisões do Claude após a revisão").

## Global Constraints

- Ler `AGENTS.md` e o guia relevante em `node_modules/next/dist/docs/` antes de código Next.
- Migration só acrescenta (28 usuários reais); aplicada na VPS como `supabase_admin` ANTES do push do app.
- Embed transactions → financial_profiles sempre `financial_profiles!transactions_profile_id_fkey(...)`.
- Não criar `loading.tsx` em `src/app/(app)`.
- Constantes: 3 meses fechados de base; Diminuir em ≥ 1,3× média **e** diferença ≥ R$ 50; Diminuir exige 2 meses com dados.
- Textos em português; valores com `formatMoney` de `src/lib/format.ts`; dinheiro arredondado a centavos.
- Não quebrar /transacoes da fase 1: `?m=`, `?q=`, `?sem_categoria=1`, `?p=`, seleção em massa, "criar regra".
- `npm run check` e `npm run build` verdes ao fim de cada task.

## Review Focus

1. Perfil novo com 1 mês importado: nenhuma economia inventada (baseline null → sem número; Diminuir não aparece). Teste na Task 2.
2. Mês visto em andamento (hoje = dia 5): Diminuir só se já passou do limite; economia usa o último mês **fechado com dados**. Teste na Task 2.
3. Consolidado (profileId null): agrupamento sem coluna de ação, sem chamadas à action. Teste e2e na Task 5.
4. Mesmo alvo (Uber) em duas categorias no mês: uma linha em cada, mesma decisão. Teste na Task 2.
5. Lançamento estornado/receita com descrição "UBER" (kind receita): nunca entra em recomendação. Teste na Task 1/2.

---

### Task 1: Regras do método

**Files:**
- Create: `src/lib/recommendation-rules.ts`
- Test: `src/lib/recommendation-rules.test.ts`

**Interfaces:**
- Consumes: `normalizeText` de `src/lib/description-key.ts`.
- Produces:
  - `type RuleAction = 'substituir' | 'cortar'`
  - `type RecRule = { id: string; action: RuleAction; label: string; text: string; patterns: string[] }`
  - `const RECOMMENDATION_RULES: RecRule[]` (tabela da spec, com os ajustes da decisão 7)
  - `matchRecommendationRule(description: string): { rule: RecRule; pattern: string; targetKey: string; label: string } | null` — casa por palavra inteira sobre `normalizeText(description)` com pontuação trocada por espaço e **dígitos mantidos**; padrão com mais palavras vence; `targetKey = \`${rule.id}:${pattern}\``; `label` = padrão com iniciais maiúsculas ("Uber", "Clube Ifood").
  - `isEssentialSubcategory(name: string): boolean` — lista da decisão 1, comparação por `normalizeText`.

- [ ] **Step 1: Testes que falham** — `recommendation-rules.test.ts`:
  - `matchRecommendationRule('UBER *TRIP HELP.UBER.COM')` → `targetKey 'app-transporte:uber'`, action `substituir`, text `'Ônibus, metrô ou caminhada'`.
  - `'99APP *99POP'` e `'99 TECNOLOGIA'` casam `app-transporte`; `'PADARIA 99 GRAUS'`? casa (aceito; documentar no teste).
  - `'IFD*CLUBE IFOOD'` → `clubes:clube ifood` (vence `delivery`).
  - `'NETFLIX.COM'` → `streaming:netflix`, action `cortar`.
  - `'MAX ATACADISTA'` → null; `'HBO MAX'` → streaming; `'CESTA BASICA MERCADO'` → null; `'TARIFA CESTA SERVICOS'` → `tarifas`.
  - `'PETROBRAS'`, `'SUPERMERCADO'` → null.
  - `isEssentialSubcategory('Aluguel / Financiamento')`, `('Remédios')`, `('IPVA')` true; `('Restaurantes')` false.
- [ ] **Step 2:** `npx vitest run src/lib/recommendation-rules.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mesmo comando → PASS.
- [ ] **Step 5:** `git commit -m "feat: regras de recomendação (substituir/cortar)"`.

### Task 2: Análise e economia (pura)

**Files:**
- Create: `src/lib/recommendations.ts`
- Test: `src/lib/recommendations.test.ts`

**Interfaces:**
- Consumes: Task 1 (`matchRecommendationRule`, `isEssentialSubcategory`); `shiftMonth` de `src/lib/report-period.ts` (ou equivalente existente).
- Produces:
  ```ts
  export type RecAction = 'substituir' | 'diminuir' | 'cortar';
  export type TargetType = 'estabelecimento' | 'categoria';
  export type RecTx = { id: string; occurred_on: string; amount: number; kind: string; description: string;
    category_id: string | null; subcategory_id: string | null; recurring_rule_id: string | null };
  export type RecCategory = { id: string; name: string; is_tax: boolean; exclude_from_result: boolean; planned: number };
  export type RecDecision = { action: RecAction; target_type: TargetType; target_key: string; rule_id: string;
    category_id: string | null; label: string; status: 'feito' | 'mantenho'; baseline_monthly: number | null; decided_at: string };
  export type Recommendation = { action: RecAction; target_type: TargetType; target_key: string; rule_id: string;
    category_id: string | null; label: string; text: string; total: number; count: number; txIds: string[];
    returned: boolean };            // true = já foi "feito" e voltou
  export type DoneView = RecDecision & { savings: number | null; state: 'economizando' | 'aguardando' | 'voltou' | 'previsto'; refMonth: string | null };
  export type Analysis = { recommendations: Recommendation[]; done: DoneView[]; totalSavings: number };
  export function analyzeSpending(input: { txs: RecTx[]; categories: RecCategory[]; subcategoryNames: Record<string, string>;
    decisions: RecDecision[]; month: string /* YYYY-MM visto */; today: string /* YYYY-MM-DD */ }): Analysis;
  export function baselineFor(input: { txs: RecTx[]; target_type: TargetType; target_key: string; category_id: string | null;
    excludeTargetKeys: string[]; subcategoryNames: Record<string, string>; before: string /* YYYY-MM-DD */ }): number | null;
  ```
  Regras (da spec + decisões): só `kind === 'despesa'`; alvo de estabelecimento = `matchRecommendationRule(description).targetKey`, um por (alvo, categoria) no mês visto; Diminuir por categoria excluindo subcategorias essenciais, `recurring_rule_id` não nulo, `is_tax`, `exclude_from_result` e lançamentos de alvos com decisão "feito"; "mês com dados" = ≥ 1 despesa do perfil no mês; baseline = média dos meses com dados entre os 3 fechados antes de `before`; Mantenho oculta para sempre; Feito oculta até "voltar" (decisão 4); economia = max(0, baseline − gasto do alvo no último mês fechado com dados após `decided_at`), `null` se baseline null; `totalSavings` = soma das `savings` não nulas.

- [ ] **Step 1: Testes que falham** (`recommendations.test.ts`, com fixtures pequenas em código):
  - Uber em Transporte 4×/mês no mês visto → 1 recomendação `substituir`, `count 4`, `total` somado, `txIds` com os 4.
  - Uber em Transporte e em "Sem categoria" (category_id null) → 2 recomendações com o mesmo `target_key`.
  - Receita "UBER ESTORNO" → nenhuma recomendação.
  - Diminuir: Lazer com 3 meses fechados de 100, 100, 100 e mês visto 200 → `diminuir`, text com "R$ 100,00 a mais"; com 120 (≥1,3× mas diferença < 50) → nada; Lazer com só 1 mês de dados antes → nada.
  - Diminuir ignora subcategoria "Aluguel / Financiamento" e lançamento com `recurring_rule_id`.
  - Planejado: categoria com `planned 300` e gasto 350 → `diminuir` "acima do planejado".
  - Mês em andamento (today = mês visto, dia 05): gasto 90 com média 100 → nada; gasto 200 → `diminuir`.
  - Decisão "mantenho" para `streaming:netflix` → Netflix não aparece.
  - Decisão "feito" Netflix (baseline 55,90, decidida em nov) e dezembro fechado sem Netflix mas com outras despesas → `done` com `savings 55.9`, `state 'economizando'`; com Netflix em dezembro → recomendação `returned: true` e `done.state 'voltou'`.
  - Perfil novo: só o mês visto tem dados, decisão feita hoje → `baselineFor` null → `done.savings null`, `state 'previsto'` não mostra número (`savings null`).
  - Mês seguinte à decisão sem nenhuma despesa → `state 'aguardando'`.
  - Sem dobro: Alimentação "feito" diminuir + iFood "feito" substituir; total soma só o que é real (cenário da pergunta 5 da revisão: 600, não 1.200).
- [ ] **Step 2:** `npx vitest run src/lib/recommendations.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS; `npm run check`.
- [ ] **Step 5:** `git commit -m "feat: análise de recomendações e economia"`.

### Task 3: Tabela, action e carregador

**Files:**
- Create: `supabase/migrations/20261209120000_spending_actions.sql`
- Create: `supabase/tests/spending_actions.test.sql`
- Create: `src/actions/spending-actions.ts`
- Create: `src/lib/recommendations-data.ts`
- Modify: `src/types/database.ts` (tipo da tabela, se o projeto mantém tipos à mão ali)

**Interfaces:**
- Consumes: Task 2 (`analyzeSpending`, `baselineFor`, tipos).
- Produces:
  - Tabela `public.spending_actions` (colunas da spec + decisão 3: `category_id uuid null references categories(id) on delete set null`, `label text not null`, `profile_id` e `user_id` com `on delete cascade`), `unique (profile_id, action, target_type, target_key)`, RLS "dono" igual às tabelas da migration `20261207120000_alimentar_facil.sql`, gatilho validando que `profile_id` é do `user_id` (reusar o padrão `validate_*` existente), `check` nos enums de texto.
  - `loadRecommendations(supabase, userId: string, profileId: string, month: string): Promise<Analysis>` — busca despesas do perfil de `primeiro dia de (month − 4)` até o fim de `month` (paginado como `suggestions.ts`), categorias (planejado = mesmo cálculo de /categorias), nomes de subcategorias, decisões; chama `analyzeSpending` com `today` em America/Sao_Paulo (usar `todayISO` de `src/lib/format.ts`).
  - Server Action `decideRecommendation(input: { profile_id: string; action: RecAction; target_type: TargetType; target_key: string; rule_id: string; category_id: string | null; label: string; status: 'feito' | 'mantenho' }): Promise<{ ok: true } | { error: string }>` — zod, `getUser`, perfil do usuário e não arquivado, recalcula `baseline_monthly` com `baselineFor` no servidor (nunca confiar no cliente), `upsert` por `(profile_id, action, target_type, target_key)` com `decided_at = now()`, `revalidatePath('/transacoes')` e `('/dashboard')`.

- [ ] **Step 1:** Escrever a migration e `spending_actions.test.sql` (dentro de `begin; … rollback;`: dono insere; outro usuário não vê nem insere; perfil de outro usuário recusado; unique impede duplicata; apagar categoria zera `category_id`).
- [ ] **Step 2:** Implementar `loadRecommendations` e `decideRecommendation`. Não aplicar a migration (o controlador aplica na VPS).
- [ ] **Step 3:** `npm run check` → verde.
- [ ] **Step 4:** `git commit -m "feat: tabela spending_actions, action e carregador de recomendações"`.

### Task 4: /transacoes agrupado com recomendações

**Files:**
- Modify: `src/app/(app)/transacoes/page.tsx`, `src/app/(app)/transacoes/transactions-client.tsx`
- Create: `src/app/(app)/transacoes/grouped-view.tsx` (e helper puro `src/lib/group-transactions.ts` + teste, se o agrupamento não couber trivialmente no componente)

**Interfaces:**
- Consumes: Task 3 (`loadRecommendations`, `decideRecommendation`), tipos da Task 2.
- Produces: `?vista=lista` alterna para a lista atual; padrão agrupado quando não há `?q=` nem `?sem_categoria=1`.

Comportamento (spec "Telas" + decisões 3 e 6): grupos fechados por padrão; ordem "Sem categoria", despesas por maior total, receitas, "Transferências"; linha da categoria com nome, quantidade, total, selo Diminuir quando houver, aviso "N recomendações" quando houver pendentes dentro; dentro, alvos de regra viram linha-resumo (total, quantidade, selo + texto, Feito/Mantenho) com os lançamentos embaixo; resto solto; bloco recolhível "O que você já mudou" no topo com `done` + total economizado; sem perfil (Consolidado) → sem coluna de ação nem bloco; seleção em massa funciona nos lançamentos visíveis; botões com `aria-label` e estado de envio com try/finally; 360px sem rolagem lateral (selo e botões quebram linha).

- [ ] **Step 1:** Se criar `group-transactions.ts`, testes: ordem dos grupos; "Sem categoria" primeiro; transferências à parte; totais em centavos.
- [ ] **Step 2:** Implementar a vista agrupada e a alternância.
- [ ] **Step 3:** `npm run check` e `npm run build` → verdes.
- [ ] **Step 4:** `git commit -m "feat: lançamentos agrupados por categoria com recomendações"`.

### Task 5: Cartão no Painel e e2e

**Files:**
- Create: `src/components/dashboard/recommendations-card.tsx`
- Modify: `src/app/(app)/dashboard/page.tsx` (render abaixo do resumo do mês, só com perfil escolhido)
- Create: `e2e/recomendacoes.spec.ts`

**Interfaces:**
- Consumes: Task 3 (`loadRecommendations`, `decideRecommendation`).

Cartão: total economizado/mês, até 3 pendentes (selo, label, texto), Feito/Mantenho inline, link "ver todas" → `/transacoes?m=<mês>`; vazio → "Nenhuma recomendação neste mês".

- [ ] **Step 1:** e2e (`RUN_ID` nas descrições; limpar no fim com `deleteTransactionsContaining`): criar 2 despesas "NETFLIX.COM e2e-…" em meses fechados anteriores e 1 no mês atual → /transacoes mostra grupo da categoria com aviso de recomendação; abrir → "Cortar" no alvo Netflix; clicar "Mantenho" → some; Painel não mostra a Netflix; Consolidado não mostra coluna de ação. Como `target_key` ("streaming:netflix") não é único por execução e "Mantenho" é para sempre, o teste roda num perfil de empresa criado no próprio spec (padrão de `companies.spec.ts`) e apaga a empresa no fim (o `on delete cascade` leva as decisões).
- [ ] **Step 2:** Implementar o cartão.
- [ ] **Step 3:** `npm run check`, `npm run build` → verdes.
- [ ] **Step 4:** `git commit -m "feat: cartão de recomendações no painel"`.

### Task 6 (controlador): banco, deploy e produção

- [ ] Aplicar `20261209120000_spending_actions.sql` na VPS como `supabase_admin` (pedir ao usuário se o acesso for bloqueado) e rodar `spending_actions.test.sql` em `begin; … rollback;`.
- [ ] Rodar e2e local contra o banco da VPS; push na `main`; esperar o deploy; e2e contra produção; conferir /transacoes, /dashboard, /importar, /relatorios, /categorias, /contas.
- [ ] Atualizar `docs/CONTEXTO.md`.
