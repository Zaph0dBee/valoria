# Alimentar fácil Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pessoa só confere: a importação e o lançamento manual chegam com categoria sugerida (regra > histórico), há regras "contém X → categoria", botão inverter sinais, e contas fixas viram **contas previstas** em /contas que casam com o extrato.

**Architecture:** Banco: tabela `category_rules`; `recurring_transactions` (já existe) vira conta prevista com `auto_generate = false`; o vínculo lançamento ↔ conta usa as colunas que já existem em `transactions` (`recurring_rule_id`, `recurring_occurrence_date`) com gatilho e unicidade novos (uma por conta por mês). App: funções puras em `src/lib/` (chave da descrição, sugestão, ocorrências e encontro), Server Actions que leem regras/histórico/contas e devolvem sugestões à revisão, tela nova `/contas`.

**Tech Stack:** Next.js 16 (Server Components + Server Actions), Supabase/Postgres, zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-alimentar-facil-design.md` (aprovado em 2026-12-06).

## Global Constraints

- Next.js 16: ler o guia relevante em `node_modules/next/dist/docs/` antes de escrever código de rota/página/ação.
- Supabase `tgtsfodmdoclscklhglz` com usuários reais: a migration **só adiciona/relaxa**; nenhum dado existente muda.
- **O conector MCP do Supabase não tem permissão neste projeto.** Ensaio e aplicação da migration são feitos pelo dono no SQL Editor (ensaio = `begin; <migration>; <testes>; rollback;`, ver `scripts/db-dry-run.md`). Aplicando pelo painel, a migration não fica em `supabase_migrations`; o arquivo local é a fonte.
- Ordem de publicação: migration aplicada **antes** do push do app; depois do push, abrir em produção todas as telas que leem as tabelas tocadas: Painel, Lançamentos, Importar, Relatórios, Categorias e /contas.
- Embed de `transactions` → `financial_profiles` sempre `financial_profiles!transactions_profile_id_fkey(...)`.
- Regras importantes nos dois lugares: Server Action (mensagem amigável em português) **e** gatilho no banco.
- Sugestão: **regra** (pattern contido na chave, categoria do mesmo tipo, a mais longa vence) **>** **histórico** (lançamento categorizado mais recente do mesmo perfil, tipo e chave, últimos 12 meses) **>** nada. Categoria/subcategoria arquivada nunca é sugerida. Transferência não recebe sugestão.
- Encontro com conta prevista: mesmo perfil, mesmo tipo, valor dentro de **±15%** do estimado, data entre **5 dias antes** e **10 dias depois** do vencimento; uma linha ↔ uma ocorrência (a mais próxima em valor, depois em data). Vínculo manual: até **31 dias** do vencimento, sem limite de valor.
- Ocorrência do mês = `day_of_month` limitado ao último dia do mês; só a partir do mês de `starts_on`. "Começa em" padrão = dia 1 do mês atual.
- **Paga** = existe lançamento ligado com `recurring_occurrence_date` dentro do mês. **Atrasada** = ocorrência < hoje e não paga. **A vencer** = ocorrência ≥ hoje e não paga.
- Nada de custo por usuário (sem APIs pagas, sem IA).
- `npm run check` e `npm run build` verdes antes do push direto na `main`.

## Review Focus

1. **Excluir uma conta que tem pagamentos ligados** → a conta some, os lançamentos ficam, só perdem o vínculo (hoje o `on delete set null` deixaria `recurring_occurrence_date` sozinho e o check de par quebraria a exclusão). Teste SQL `ta_10` (Task 1).
2. **Duas linhas do mesmo arquivo parecidas com o mesmo aluguel** → só uma casa; a outra fica sem conta. Teste Vitest `matchPlanned` "uma ocorrência por linha" (Task 3).
3. **Conta já paga no mês e extrato reimportado com outra linha parecida** → não oferece casar de novo; se forçado pela API, o servidor recusa. Teste Vitest (Task 3: ocorrência paga fica fora) + SQL `ta_08` (Task 1).
4. **Trocar o perfil do extrato depois das sugestões** → sugestões e contas recalculadas para o novo perfil; nada de categoria do perfil anterior chega ao servidor. Teste E2E (Task 8).
5. **Regra com trecho que normaliza para vazio ou 1 letra** ("123", "#") → recusada com mensagem; banco recusa `char_length(pattern) < 2`. Teste Vitest `descriptionKey('PIX 123') === 'pix'` (Task 2) + SQL `ta_04b` (Task 1).

---

## File Structure

| arquivo | responsabilidade |
|---|---|
| `supabase/migrations/20261207120000_alimentar_facil.sql` | `category_rules` + RLS + gatilho; novo gatilho do vínculo; unicidade por mês; desvincular ao excluir conta; `auto_generate` padrão false |
| `supabase/tests/alimentar_facil.test.sql` | testes SQL `ta_*` (rodam dentro de `begin … rollback`) |
| `src/types/database.ts` | tipos de `category_rules`, `recurring_transactions` e colunas de vínculo em `transactions` |
| `src/lib/description-key.ts` (+ `.test.ts`) | `normalizeText`, `descriptionKey` |
| `src/lib/category-suggestion.ts` (+ `.test.ts`) | `createSuggester` |
| `src/lib/planned-bills.ts` (+ `.test.ts`) | ocorrências, status, encontro, candidatos, data padrão |
| `src/lib/import-dedupe.ts` | passa a usar `normalizeText` (sem mudar comportamento) |
| `src/actions/suggestions.ts` | `suggestImport`, `suggestOne` |
| `src/actions/category-rules.ts` | `createCategoryRule`, `deleteCategoryRule` |
| `src/actions/planned-bills.ts` | CRUD de conta prevista, candidatos, vincular |
| `src/actions/imports.ts`, `src/actions/transactions.ts` | aceitar/validar o vínculo com conta |
| `src/app/(app)/importar/import-client.tsx` | selos, aplicar às iguais, criar regra, inverter sinais, marcação de conta |
| `src/app/(app)/transacoes/*` | sugestão no blur, "Pago como … · desligar", pré-preenchimento vindo de /contas |
| `src/app/(app)/categorias/*` | lista de regras por perfil com excluir |
| `src/app/(app)/contas/page.tsx`, `contas-client.tsx` | tela Contas fixas |
| `src/components/nav.tsx`, `src/proxy.ts` | menu e rota protegida |
| `e2e/alimentar.spec.ts` | E2E |

---

### Task 1: Banco — regras, vínculo com conta prevista e tipos

**Files:**
- Create: `supabase/migrations/20261207120000_alimentar_facil.sql`
- Create: `supabase/tests/alimentar_facil.test.sql`
- Modify: `src/types/database.ts`

**Interfaces:**
- Produces (SQL):
  - `public.category_rules(id uuid pk default gen_random_uuid(), user_id uuid not null → auth.users on delete cascade, profile_id uuid not null → financial_profiles on delete cascade, pattern text not null check (char_length(pattern) >= 2), category_id uuid not null → categories on delete cascade, subcategory_id uuid null → subcategories on delete set null, created_at timestamptz default now(), unique (profile_id, pattern))`; RLS "category_rules: dono tudo" (`user_id = auth.uid()` em using e with check); sem `trg_00_fill_default_profile` (o perfil é obrigatório); `trg_validate_category_rule` (before insert/update): categoria do mesmo usuário e **mesmo perfil**, não arquivada; subcategoria, se houver, pertence à categoria e não está arquivada; errcode `23514`.
  - `validate_transaction_recurring_relation()` reescrita: se `recurring_rule_id` nulo → ok; senão a conta é do mesmo `user_id`, **mesmo `profile_id`** e **mesmo `kind`** do lançamento; `abs(recurring_occurrence_date - occurred_on) <= 31`; errcode `23514`. Trigger passa a disparar em `insert or update of recurring_rule_id, recurring_occurrence_date, occurred_on, profile_id, kind`.
  - Drop da constraint `transactions_recurring_rule_occurrence_key`; `create unique index uq_transactions_recurring_month on public.transactions (recurring_rule_id, (date_trunc('month', recurring_occurrence_date::timestamp))) where recurring_rule_id is not null`.
  - Função + trigger `trg_unlink_before_bill_delete` (before delete on `recurring_transactions`): `update transactions set recurring_rule_id = null, recurring_occurrence_date = null where recurring_rule_id = old.id`.
  - `alter table recurring_transactions alter column auto_generate set default false`.
- Produces (TS): em `Database['public']['Tables']`: `category_rules` (Row/Insert/Update) e `recurring_transactions` (Row/Insert/Update com `profile_id`); em `transactions` Row/Insert/Update: `recurring_rule_id: string | null`, `recurring_occurrence_date: string | null`. Exportar `type CategoryRule` e `type PlannedBill = Database['public']['Tables']['recurring_transactions']['Row']`.

- [ ] **Step 1: Pré-checagem (dono, SQL Editor).** Pedir ao dono para rodar e colar o resultado:
  `select (select count(*) from recurring_transactions) as contas, (select count(*) from transactions where recurring_rule_id is not null) as ligados;`
  Esperado: `0 | 0`. Se não for zero, parar e reportar (a troca de unicidade pode falhar com dados antigos).

- [ ] **Step 2: Escrever `supabase/tests/alimentar_facil.test.sql`** no estilo de `supabase/tests/profit_registration.test.sql` (usuários fictícios `…@example.invalid`, `set_config('request.jwt.claims', …)`, blocos `do $$ … $$` com `raise exception 'ta_NN: …'`, termina em `select 'ALL PASSED';`). Dois usuários (A com PF + PJ, B com PF). Casos:
  - `ta_01` B não vê a regra de A (select com claims de B retorna 0).
  - `ta_02` regra de A no perfil PJ com categoria da PF → `23514`.
  - `ta_03` subcategoria de outra categoria → `23514`.
  - `ta_04` mesma (`profile_id`, `pattern`) duas vezes → `unique_violation`; `ta_04b` `pattern = 'a'` → `check_violation`.
  - `ta_05` lançamento da PJ ligado a conta da PF → `23514`.
  - `ta_06` lançamento `receita` ligado a conta `despesa` → `23514`.
  - `ta_07` ocorrência `2026-01-05`, lançamento `2026-02-15` (41 dias) → `23514`.
  - `ta_08` dois lançamentos da mesma conta com ocorrências `2026-03-05` e `2026-03-10` → o segundo dá `unique_violation`.
  - `ta_09` ocorrência `2026-04-05`, lançamento `2026-04-08` → aceito; `recurring_occurrence_date` fica `2026-04-05`.
  - `ta_10` excluir a conta de `ta_09` → o lançamento continua, com `recurring_rule_id` e `recurring_occurrence_date` nulos.

- [ ] **Step 3: Escrever a migration** com o que está em "Produces (SQL)". Idempotente (`if not exists`, `drop … if exists`), `set search_path = public` nas funções, `security invoker` (padrão).

- [ ] **Step 4: Ensaio (dono, SQL Editor).** Montar o texto `begin; <migration> <testes> rollback;` e pedir ao dono para rodar. Esperado: última linha `ALL PASSED`. Depois: `select to_regclass('public.category_rules');` → `null`.

- [ ] **Step 5: Atualizar `src/types/database.ts`** com os tipos de "Produces (TS)".

- [ ] **Step 6: Verificar tipos**

Run: `npm run typecheck`
Expected: sem erros.

- [ ] **Step 7: Commit** (a aplicação em produção fica para a Task 8)

```bash
git add supabase/migrations/20261207120000_alimentar_facil.sql supabase/tests/alimentar_facil.test.sql src/types/database.ts
git commit -m "feat(db): regras de categoria e vínculo de lançamento com conta prevista"
```

---

### Task 2: Chave da descrição e sugestão de categoria (funções puras)

**Files:**
- Create: `src/lib/description-key.ts`, `src/lib/description-key.test.ts`
- Create: `src/lib/category-suggestion.ts`, `src/lib/category-suggestion.test.ts`
- Modify: `src/lib/import-dedupe.ts` (usar `normalizeText` no lugar da função privada `normalizeDescription`)

**Interfaces:**
- Produces:
  - `normalizeText(value: string): string` — o que `normalizeDescription` faz hoje (NFD sem acentos, minúsculas, espaços colapsados, trim).
  - `descriptionKey(value: string): string` — `normalizeText`, depois troca dígitos e pontuação por espaço e colapsa espaços.
  - `type SuggestionOrigin = 'regra' | 'historico'`
  - `type CategorySuggestion = { category_id: string; subcategory_id: string | null; origem: SuggestionOrigin }`
  - `type SuggesterRule = { pattern: string; category_id: string; subcategory_id: string | null; category_kind: TransactionKind }`
  - `type SuggesterHistory = { description: string; kind: TransactionKind; category_id: string; subcategory_id: string | null; occurred_on: string }`
  - `createSuggester(input: { rules: SuggesterRule[]; history: SuggesterHistory[]; activeCategoryIds: Set<string>; activeSubcategoryIds: Set<string> }): (row: { kind: TransactionKind; description: string }) => CategorySuggestion | null`

- [ ] **Step 1: Testes de `description-key`**

```ts
expect(descriptionKey('PIX ENVIADO 12/03 João')).toBe('pix enviado joao');
expect(descriptionKey('UBER *TRIP 8812')).toBe('uber trip');
expect(descriptionKey('PIX 123')).toBe('pix');
expect(descriptionKey('123 / 456')).toBe('');
expect(normalizeText('  Açaí   DA Praça ')).toBe('acai da praca');
```

- [ ] **Step 2: Testes de `createSuggester`** (nomes dos `it`):
  - "regra vence histórico" — regra `uber` → Transporte e histórico "UBER TRIP" → Lazer: devolve Transporte, `origem: 'regra'`.
  - "regra mais longa vence" — `uber` → A, `uber eats` → B; "UBER EATS 123" → B.
  - "regra de outro tipo não vale" — regra com `category_kind: 'receita'`, linha `despesa` → cai no histórico ou `null`.
  - "histórico usa o mais recente" — duas entradas da mesma chave (2026-10-01 → A, 2026-11-01 → B) → B, `origem: 'historico'`.
  - "histórico respeita o tipo" — mesma chave com `kind: 'receita'` não serve para `despesa`.
  - "categoria arquivada nunca é sugerida" — id fora de `activeCategoryIds` → ignora e tenta a próxima fonte.
  - "subcategoria arquivada vira null" — sugere a categoria com `subcategory_id: null`.
  - "transferência não recebe sugestão" — `kind: 'transferencia'` → `null`.
  - "chave vazia não sugere" — descrição "12345" → `null`.

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run src/lib/description-key.test.ts src/lib/category-suggestion.test.ts`
Expected: FAIL (módulos não existem).

- [ ] **Step 4: Implementar** `description-key.ts` e `category-suggestion.ts` (índice do histórico por `kind|key` guardando o mais recente; regras ordenadas por `pattern.length` desc). Trocar `normalizeDescription` por `normalizeText` em `import-dedupe.ts`.

- [ ] **Step 5: Rodar todos os testes**

Run: `npm run test`
Expected: PASS, incluindo `src/lib/import-dedupe.test.ts` sem alteração.

- [ ] **Step 6: Commit**

```bash
git add src/lib/description-key.* src/lib/category-suggestion.* src/lib/import-dedupe.ts
git commit -m "feat: chave da descrição e sugestão de categoria por regra e histórico"
```

---

### Task 3: Contas previstas — ocorrências, status e encontro (funções puras)

**Files:**
- Create: `src/lib/planned-bills.ts`, `src/lib/planned-bills.test.ts`

**Interfaces:**
- Produces:
  - Constantes: `MATCH_AMOUNT_TOLERANCE = 0.15`, `MATCH_DAYS_BEFORE = 5`, `MATCH_DAYS_AFTER = 10`, `LINK_MAX_DAYS = 31`.
  - `type BillRule = { id: string; name: string; kind: TransactionKind; amount: number; day_of_month: number; starts_on: string; active: boolean; category_id: string | null; subcategory_id: string | null }`
  - `type Occurrence = { rule_id: string; name: string; kind: TransactionKind; amount: number; date: string; category_id: string | null; subcategory_id: string | null }`
  - `type BillStatus = 'paga' | 'atrasada' | 'a_vencer'`
  - `occurrenceDate(rule: Pick<BillRule, 'day_of_month' | 'starts_on'>, year: number, month: number): string | null`
  - `occurrencesBetween(rules: BillRule[], from: string, to: string): Occurrence[]` — todas as ocorrências de regras ativas com data em `[from, to]`.
  - `monthKey(isoDate: string): string` → `'YYYY-MM'`
  - `billStatus(occurrence: string, paid: boolean, today: string): BillStatus`
  - `matchPlanned<R extends { occurred_on: string; amount: number; kind: TransactionKind }>(rows: R[], occurrences: Occurrence[], paidMonths: Set<string>): Map<number, Occurrence>` — chave = índice da linha; `paidMonths` contém `` `${rule_id}|${monthKey}` ``.
  - `rankLinkCandidates<T extends { id: string; occurred_on: string; amount: number }>(txs: T[], occurrence: Pick<Occurrence, 'date' | 'amount'>): T[]` — só até `LINK_MAX_DAYS`, ordenados por |valor − estimado| e depois |dias|.
  - `defaultPaidDate(occurrence: string, today: string): string` — `today` se a diferença ≤ `LINK_MAX_DAYS`, senão `occurrence`.

- [ ] **Step 1: Testes** (nomes e valores):
  - `occurrenceDate({day_of_month: 31, starts_on: '2026-01-01'}, 2026, 2)` → `'2026-02-28'`; 2028/2 → `'2028-02-29'`.
  - `occurrenceDate({day_of_month: 5, starts_on: '2026-12-01'}, 2026, 11)` → `null`; 2026/12 → `'2026-12-05'`.
  - `occurrencesBetween` ignora `active: false` e cobre dois meses (`'2026-11-25'`..`'2026-12-10'` com dia 1 e dia 28 → 2 ocorrências).
  - `billStatus('2026-12-05', false, '2026-12-06')` → `'atrasada'`; `('2026-12-06', false, '2026-12-06')` → `'a_vencer'`; `(…, true, …)` → `'paga'`.
  - `matchPlanned`: aluguel 1500 dia 5 —
    - linha 1500 em 07/12 casa; 1725 (15%) casa; 1726 não;
    - 30/11 (5 dias antes) casa; 29/11 não; 15/12 (10 depois) casa; 16/12 não;
    - linha `receita` não casa com conta `despesa`;
    - "uma ocorrência por linha": linhas 1500 em 06/12 e 1490 em 05/12 → só a de 1500 casa (mais próxima em valor);
    - "duas contas e uma linha": a linha fica com a ocorrência de valor mais próximo;
    - ocorrência com `paidMonths` contendo `rule|2026-12` não casa.
  - `rankLinkCandidates` exclui o lançamento a 32 dias e ordena 1490 antes de 1300.
  - `defaultPaidDate('2026-10-05', '2026-12-06')` → `'2026-10-05'`; `('2026-11-20', '2026-12-06')` → `'2026-12-06'`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run src/lib/planned-bills.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `planned-bills.ts`.** Datas como string ISO, aritmética de dias igual à de `src/lib/transfers.ts` (`Date.parse(`${iso}T12:00:00Z`)`). Encontro guloso: monte todos os pares válidos (linha, ocorrência), ordene por |valor| e depois |dias|, aceite o par se nem a linha nem a ocorrência já foram usadas.

- [ ] **Step 4: Rodar**

Run: `npm run test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/planned-bills.*
git commit -m "feat: ocorrências, status e encontro de contas previstas"
```

---

### Task 4: Server Actions de sugestão e regras + regras em /categorias

**Files:**
- Create: `src/actions/suggestions.ts`, `src/actions/category-rules.ts`
- Modify: `src/app/(app)/categorias/page.tsx`, `src/app/(app)/categorias/categories-client.tsx`

**Interfaces:**
- Consumes: `createSuggester`, `descriptionKey` (Task 2); `occurrencesBetween`, `matchPlanned`, `monthKey`, `MATCH_DAYS_BEFORE`, `MATCH_DAYS_AFTER` (Task 3).
- Produces:
  - `type RowSuggestion = { category_id: string | null; subcategory_id: string | null; origem: SuggestionOrigin | null; conta: { rule_id: string; name: string; occurrence_date: string; category_id: string | null } | null }`
  - `suggestImport(input: { profile_id: string; rows: { occurred_on: string; amount: number; kind: TransactionKind; description: string }[] }): Promise<{ suggestions: RowSuggestion[] } | { error: string }>` — mesma ordem das linhas; máx. 2000 linhas (mesmo limite de `importTransactions`).
  - `suggestOne(input: { profile_id: string; kind: TransactionKind; description: string }): Promise<{ suggestion: CategorySuggestion | null } | { error: string }>`
  - `createCategoryRule(input: { profile_id: string; text: string; category_id: string; subcategory_id?: string | null }): Promise<{ ok: true; pattern: string } | { error: string }>` — `pattern = descriptionKey(text)`; vazio ou < 2 → `'Escreva pelo menos 2 letras do trecho da descrição'`; upsert em (`profile_id`, `pattern`).
  - `deleteCategoryRule(id: string): Promise<{ ok: true } | { error: string }>`

- [ ] **Step 1: `suggestImport`.** Valida com zod; confere perfil do usuário e não arquivado (mesmas mensagens de `importTransactions`). Lê em paralelo: regras do perfil (join categoria para `kind` e `archived`), categorias e subcategorias ativas do perfil, lançamentos categorizados do perfil com `occurred_on >= hoje − 12 meses` (`description, kind, category_id, subcategory_id, occurred_on`, paginado de 1000 como o dedupe de `imports.ts`), contas ativas do perfil e os meses já pagos (`transactions` com `recurring_rule_id` não nulo do perfil, `recurring_occurrence_date` entre `minData − 10 dias` e `maxData + 5 dias`). Ocorrências = `occurrencesBetween(contas, minData − MATCH_DAYS_AFTER, maxData + MATCH_DAYS_BEFORE)`. Linhas `transferencia` não entram no encontro.

- [ ] **Step 2: `suggestOne`** reaproveita a leitura de regras/histórico (função interna compartilhada no mesmo arquivo); sem contas.

- [ ] **Step 3: `category-rules.ts`** com `revalidatePath('/categorias')` e `revalidatePath('/importar')`.

- [ ] **Step 4: /categorias** — a página lê `category_rules` do perfil ativo (no Consolidado, de todos, com o nome do perfil) com `categories(name)`; o client mostra uma seção "Regras automáticas" com "contém **pattern** → Categoria" e botão excluir (confirmação como as outras exclusões da tela). Lista vazia: "Nenhuma regra ainda. Elas são criadas na importação."

- [ ] **Step 5: Verificar**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/actions/suggestions.ts src/actions/category-rules.ts "src/app/(app)/categorias"
git commit -m "feat: ações de sugestão de categoria e regras automáticas"
```

---

### Task 5: Importação — sugestões, regras, inverter sinais e contas

**Files:**
- Modify: `src/app/(app)/importar/import-client.tsx`
- Modify: `src/actions/imports.ts`

**Interfaces:**
- Consumes: `suggestImport`, `createCategoryRule` (Task 4); `descriptionKey` (Task 2).
- Produces: `ParsedRow` ganha `recurring_rule_id?: string | null` e `recurring_occurrence_date?: string | null` (os dois juntos ou nenhum; o zod recusa só um).

- [ ] **Step 1: `importTransactions` aceita o vínculo.** Para as linhas com conta: a conta é do usuário, do perfil do extrato, ativa, do mesmo `kind` da linha; `recurring_occurrence_date === occurrenceDate(conta, ano, mês da ocorrência)`; o mês não está pago (consulta) e não se repete entre as linhas do arquivo. Erro: `` `"${row.description}": a conta ${nome} já está paga neste mês` ``. Linha sem categoria herda `category_id`/`subcategory_id` da conta. A conta não se aplica a transferências. Duplicadas puladas pelo dedupe não gravam vínculo.

- [ ] **Step 2: Revisão chama `suggestImport`** depois do parse, ao trocar o perfil do extrato e depois de inverter sinais. Enquanto carrega, a tabela mostra as linhas sem selos. A sugestão só preenche linhas **sem** categoria escolhida pela pessoa (manter um conjunto de índices "tocados").

- [ ] **Step 3: Selos e marcação de conta.** Selo "regra" ou "histórico" ao lado da categoria sugerida (some quando a pessoa troca). Linha com `conta`: caixa marcada "Conta: {nome} ({dd/mm})"; desmarcar limpa o vínculo da linha.

- [ ] **Step 4: Aplicar às iguais.** Ao escolher categoria numa linha, as linhas não tocadas com o mesmo `kind` e a mesma `descriptionKey` recebem a mesma categoria.

- [ ] **Step 5: Criar regra.** Depois de a pessoa trocar uma categoria, aparece na linha "Sempre usar {categoria} para descrições com [campo com a `descriptionKey` da linha, editável]" + botão "Criar regra" → `createCategoryRule`; toast de sucesso ou do erro.

- [ ] **Step 6: Inverter sinais.** Botão acima da tabela: em todas as linhas que não são `transferencia`, troca `receita ↔ despesa` e `direction in ↔ out`, limpa categoria, vínculo e "tocados", e chama `suggestImport` de novo.

- [ ] **Step 7: Verificar**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add "src/app/(app)/importar/import-client.tsx" src/actions/imports.ts
git commit -m "feat: importação com categoria sugerida, regras, inverter sinais e contas previstas"
```

---

### Task 6: Lançamento manual — sugestão, vínculo e desvínculo

**Files:**
- Modify: `src/actions/transactions.ts`
- Modify: `src/app/(app)/transacoes/page.tsx`, `src/app/(app)/transacoes/transactions-client.tsx`

**Interfaces:**
- Consumes: `suggestOne` (Task 4); `occurrenceDate` (Task 3).
- Produces: `TransactionSchema` ganha `recurring_rule_id: uuid | null` e `recurring_occurrence_date: date | null` (opcionais, juntos). `updateTransaction` com os dois `null` desliga. `/transacoes?new=1&bill=<rule_id>&occ=<YYYY-MM-DD>` abre o formulário preenchido (consumido pela Task 7).

- [ ] **Step 1: `validateRelations` confere o vínculo** como no Step 1 da Task 5 (conta do usuário e do perfil, mesmo tipo, ocorrência válida da conta, mês não pago por **outro** lançamento, `|ocorrência − data| ≤ 31`; mensagem `'O pagamento precisa estar a até 31 dias do vencimento'`).

- [ ] **Step 2: Página.** O select de lançamentos inclui `recurring_rule_id, recurring_occurrence_date, recurring_transactions(name)`. Com `bill` e `occ` válidos na URL, a página lê a conta e passa ao client `initialBill = { rule_id, name, occurrence_date, amount, kind, category_id, subcategory_id, profile_id, paid_on: defaultPaidDate(occ, hoje) }`.

- [ ] **Step 3: Formulário.**
  - Descrição perde o foco + categoria vazia + tipo não `transferencia` → `suggestOne`; preenche e mostra "sugerida" ao lado do campo; nunca troca categoria já escolhida.
  - Com `initialBill`: abre com tipo, valor, data `paid_on`, categoria, perfil e descrição = nome da conta, e o aviso "Pago como: {nome} de {mês}".
  - Editando lançamento ligado: "Pago como: {nome} de {mês}" + botão "desligar" (envia os dois campos `null` ao salvar).

- [ ] **Step 4: Verificar**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/actions/transactions.ts "src/app/(app)/transacoes"
git commit -m "feat: categoria sugerida no lançamento manual e vínculo com conta prevista"
```

---

### Task 7: Tela Contas fixas (/contas), menu e rota

**Files:**
- Create: `src/actions/planned-bills.ts`
- Create: `src/app/(app)/contas/page.tsx`, `src/app/(app)/contas/contas-client.tsx`
- Modify: `src/components/nav.tsx`, `src/proxy.ts`, `e2e/app.spec.ts` (lista de rotas protegidas)

**Interfaces:**
- Consumes: `occurrenceDate`, `billStatus`, `monthKey`, `rankLinkCandidates`, `LINK_MAX_DAYS` (Task 3); rota de pré-preenchimento (Task 6).
- Produces:
  - `createPlannedBill(input: { profile_id: string; name: string; kind: 'despesa' | 'receita'; amount: number; day_of_month: number; starts_on: string; category_id?: string | null; subcategory_id?: string | null })` → `{ ok: true } | { error }` (grava `frequency: 'monthly'`, `auto_generate: false`; empresa arquivada recusa).
  - `updatePlannedBill(id: string, input: Partial<…mesmos campos sem profile_id>)`, `setPlannedBillActive(id: string, active: boolean)`, `deletePlannedBill(id: string)` (o banco desliga os lançamentos — Task 1).
  - `listLinkCandidates(input: { rule_id: string; occurrence_date: string })` → `{ candidates: { id, occurred_on, amount, description }[] } | { error }` (mesmo perfil e tipo, sem vínculo, até `LINK_MAX_DAYS`, ordenados por `rankLinkCandidates`, máx. 10).
  - `linkTransactionToBill(input: { transaction_id: string; rule_id: string; occurrence_date: string })` → `{ ok: true } | { error }`.

- [ ] **Step 1: Ações** em `planned-bills.ts` com zod (`day_of_month` 1–31, `amount > 0`, `name` 1–80), validações de perfil/categoria como `transactions.ts`, `revalidatePath('/contas')` e `('/transacoes')`.

- [ ] **Step 2: Página `/contas`.** `searchParams` `y`/`m` como o painel (mesma validação). Lê contas do perfil ativo (Consolidado: de todos os perfis ativos, com o nome do perfil) e os lançamentos ligados com `recurring_occurrence_date` no mês. Para cada conta ativa com ocorrência no mês: data, valor estimado, status (`billStatus` com hoje), e se paga: valor e data reais com link para `/transacoes`. Topo: Previsto (soma das despesas previstas), Já pago, Falta pagar; receitas previstas num total separado. Contas pausadas numa seção recolhida no fim.

- [ ] **Step 3: Client.** Botão "Nova conta" (formulário: perfil quando houver mais de um, nome, despesa/receita, valor, dia, categoria do perfil e do tipo, "começa em" mês com padrão o mês atual). Por linha não paga: "Marcar como paga" (link `/transacoes?new=1&bill=…&occ=…`) e "Já está nos lançamentos" (diálogo com `listLinkCandidates` → `linkTransactionToBill`; lista vazia: "Nenhum lançamento parecido a até 31 dias do vencimento"). Menu da linha: editar, pausar/reativar, excluir (confirmação: "Os lançamentos já pagos continuam; só perdem a ligação com a conta"). Estado vazio: "Cadastre aluguel, escola, DAS, salário… e o Valoria avisa o que falta pagar e reconhece no extrato."

- [ ] **Step 4: Menu e rota.** Na barra lateral, "Contas fixas" (ícone `CalendarClock` do lucide) logo depois de "Lançamentos"; no celular a barra inferior continua com 5 itens e "Contas fixas" entra no menu do usuário, como "Relatórios". `proxy.ts`: `pathname.startsWith('/contas')` em `isProtectedRoute`. `e2e/app.spec.ts`: incluir `'/contas'` no teste de rotas protegidas.

- [ ] **Step 5: Verificar**

Run: `npm run check && npm run build`
Expected: PASS e build sem erros.

- [ ] **Step 6: Commit**

```bash
git add src/actions/planned-bills.ts "src/app/(app)/contas" src/components/nav.tsx src/proxy.ts e2e/app.spec.ts
git commit -m "feat: tela Contas fixas com contas previstas, status do mês e vínculo"
```

---

### Task 8: E2E, aplicação da migration e publicação

**Files:**
- Create: `e2e/alimentar.spec.ts`
- Modify: `docs/CONTEXTO.md` (seção "O que já está pronto" e "Pendências")

**Interfaces:**
- Consumes: tudo acima; helpers de `e2e/helpers.ts` (`RUN_ID`, `deleteTransactionsContaining`); fixture `e2e/fixtures/extrato-br.csv` (datas de novembro de 2026).

- [ ] **Step 1: Testes E2E** (marcar tudo com `e2e-${RUN_ID}`; limpar em `afterEach` lançamentos, regras e contas criados):
  - "regra criada na importação vale na próxima": importar a fixture, trocar a categoria de uma linha, criar a regra, cancelar; importar de novo → a linha chega com a categoria e o selo "regra".
  - "trocar o perfil do extrato recalcula as sugestões" (só se a conta de teste tiver empresa; senão `test.skip`): selecionar a PJ → nenhuma categoria da PF aparece sugerida.
  - "inverter sinais": depois do botão, as linhas de despesa da fixture viram receita.
  - "conta prevista casa com o extrato": criar conta com nome `e2e-${RUN_ID}`, valor e dia de uma linha da fixture, "começa em" novembro de 2026; importar → linha marcada "Conta: …"; gravar → em /contas?y=2026&m=11 a conta aparece "paga".
  - "marcar como paga à mão e desligar": conta nova, "Marcar como paga" → salvar → "paga"; editar o lançamento → "desligar" → a conta volta a "atrasada".

- [ ] **Step 2: Rodar E2E local.** Requer `E2E_EMAIL`/`E2E_PASSWORD` da conta de teste no `.env.local` — **pedir ao dono** se ainda faltarem. Com a migration ainda não aplicada em produção, este passo roda depois do Step 3.

Run: `npx playwright test e2e/alimentar.spec.ts e2e/app.spec.ts`
Expected: todos PASS.

- [ ] **Step 3: Aplicar a migration (dono, SQL Editor).** Colar o conteúdo de `supabase/migrations/20261207120000_alimentar_facil.sql` (sem `begin/rollback`). Conferir: `select to_regclass('public.category_rules');` → não nulo; `select column_default from information_schema.columns where table_name='recurring_transactions' and column_name='auto_generate';` → `false`. Abrir Painel, Lançamentos e Importar em produção (app antigo ainda no ar) e confirmar que carregam.

- [ ] **Step 4: Checagem final e push**

Run: `npm run check && npm run build`
Expected: PASS. Então `git push origin main` e esperar o deploy da Vercel ficar pronto.

- [ ] **Step 5: Verificar em produção** (https://valoria-azadi.vercel.app, conta de teste): Painel, Lançamentos (com e sem vínculo), Importar (selos aparecem), Relatórios, Categorias (regras), /contas (mês atual e navegar para o anterior). Rodar `E2E_BASE_URL=https://valoria-azadi.vercel.app npx playwright test`.

- [ ] **Step 6: Atualizar `docs/CONTEXTO.md`** ("Alimentar fácil" no ar; tirar da pendência o "inverter sinais"; pendência nova: projeto 2, painel consultor) e commit + push.

```bash
git add e2e/alimentar.spec.ts docs/CONTEXTO.md
git commit -m "test: e2e do Alimentar fácil; contexto atualizado"
git push origin main
```
