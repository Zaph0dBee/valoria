# Alimentar fácil — design

Data: 2026-12-06. Projeto 1 de 2 (o 2 é o "painel consultor": "você pode gastar R$ X",
comparação com o normal da pessoa, contas a vencer em destaque; fica para depois).

## Intenção e porquê

Hoje o Valoria anota e soma, mas dá trabalho alimentar: a pessoa baixa o extrato, importa e
escolhe a categoria linha por linha, todo mês, e o app não aprende nada. Esse é o maior
gargalo (palavras do dono: "a parte do trabalho de alimentar é um dos grandes gargalos").
Sem dados entrando, nenhuma tela de análise adianta.

Objetivo: a pessoa só **confere**. O app sugere a categoria (pelo que ela já fez e por regras
que ela cria), lembra das contas fixas como **contas previstas** e as reconhece quando o
extrato chega. Sem custo por usuário.

## Metas

1. **Sugestão de categoria na importação.** Depois de ler o arquivo, cada linha chega com
   categoria sugerida e um selo dizendo de onde veio ("regra" ou "histórico"). A pessoa
   confere e grava.
2. **Sugestão no lançamento manual.** No formulário de /transacoes, ao digitar a descrição
   com a categoria vazia, a categoria é preenchida com a sugestão (marcada como sugerida).
   Nunca sobrescreve uma categoria que a pessoa escolheu.
3. **Regras de categoria.** "Descrição contém X → categoria Y" por perfil. Criadas a partir
   da revisão (ao trocar a categoria de uma linha, oferecer "sempre usar Y para descrições
   com [trecho editável]") e listadas em /categorias para ver e apagar.
4. **Aplicar às linhas iguais.** Na revisão, ao escolher a categoria de uma linha, as outras
   linhas do mesmo arquivo com a mesma descrição normalizada e sem categoria recebem a mesma.
5. **Inverter sinais.** Botão na revisão que troca receita ↔ despesa (e a direção) em todas
   as linhas que não são transferência, limpa as categorias e pede as sugestões de novo.
   Resolve a fatura de cartão em que compra vem positiva.
6. **Contas previstas.** Tela nova "Contas fixas" (/contas) para cadastrar contas que se
   repetem todo mês (aluguel, DAS, salário, escola): nome, tipo (despesa ou receita), valor
   estimado, dia do vencimento, categoria, perfil. Para o mês escolhido, cada conta aparece
   como **a vencer**, **atrasada** ou **paga** (com link para o lançamento). Totais do mês:
   previsto, já pago, falta pagar.
7. **Reconhecer a conta no extrato.** Na revisão da importação, a linha que bate com uma
   conta prevista ainda não paga aparece marcada ("parece Aluguel de dezembro"), com a
   marcação ligada por padrão e podendo ser desligada. Ao gravar, o lançamento fica ligado
   à conta e aquele mês dela passa a "paga". Se a linha estiver sem categoria, herda a da conta.
8. **Marcar como paga à mão.** Em /contas, "marcar como paga" abre o formulário de
   lançamento já preenchido e ligado à conta (para quem não importa extrato).
9. **Ligar a um lançamento que já existe, e desligar.** *(decisão do Claude, após a revisão)*
   Em /contas, cada ocorrência não paga tem "já está nos lançamentos", que lista os
   candidatos (mesmo perfil e tipo, sem vínculo, até 31 dias do vencimento, ordenados por
   proximidade de valor e data, sem o limite de ±15%) e liga o escolhido. Na edição do
   lançamento, quando ligado, aparece "Pago como: Aluguel de dezembro" com "desligar".
   Cobre: extrato importado antes de a conta existir, linha que caiu como duplicada,
   marcação desligada sem querer e conta de valor variável (luz). Sem isso a pessoa
   duplicaria o pagamento.

## Fora do escopo (não-metas)

- Open Finance / conexão com banco (depois, por cima deste projeto).
- Categorizar com IA (custo por uso; talvez depois, só para o que regra e histórico não resolverem).
- O painel consultor (projeto 2), orçamento planejado × realizado, notificações e e-mails.
- Frequências além de mensal na tela de contas (a tabela aceita semanal/anual; a interface v1 só mensal).
- Mexer nos campos de planejamento que as categorias já têm (`planned_amount`, `recurrence`,
  `day_of_month`); continuam como estão.
- A função `generate_recurring_transactions` continua sem uso; o app nunca a chama.

## Anti-metas (falharia mesmo funcionando)

- Gravar categoria ou ligar conta sem a pessoa ver antes (na importação, tudo passa pela revisão).
- Uma conta aparecer como paga sem existir lançamento real.
- Lançamento duplicado (conta prevista nunca vira lançamento sozinha).
- Perder ou alterar dados dos usuários reais (27+); a migration só adiciona.
- Qualquer custo por usuário.

## Restrições

- Next.js 16 (ler `node_modules/next/dist/docs/` antes de escrever código) + Supabase na
  nuvem com usuários reais. Migration aplicada **antes** do push do app; depois, testar em
  produção todas as telas que leem as tabelas tocadas (painel, lançamentos, importar,
  relatórios, categorias, a nova /contas).
- Tudo é por perfil (PF e cada empresa); no Consolidado, /contas mostra as contas de todos
  os perfis com o nome do perfil, e a importação continua exigindo um perfil.
- Regras importantes ficam nos dois lugares: na Server Action (mensagem amigável) e no banco
  (gatilho), como o resto do app. RLS "dono" em tabela nova.
- Embed de `transactions` → `financial_profiles` sempre com
  `financial_profiles!transactions_profile_id_fkey(...)`.
- Lógica nova em funções puras em `src/lib/` com teste Vitest, como `csv-parser`.
- `npm run check` e `npm run build` verdes antes do push na main.

## Abordagens consideradas

- **A — Sugestões na revisão, antes de gravar (escolhida).** O servidor calcula sugestões e
  encontros com contas previstas e devolve à tela de revisão; a pessoa confere. Funções
  puras testáveis; o formulário manual usa a mesma sugestão. Contra: o que não passa pela
  revisão não é categorizado sozinho (o Open Finance futuro terá de chamar a mesma função).
- **B — O banco categoriza ao gravar (gatilho).** Vale para qualquer origem, mas a pessoa só
  vê o palpite depois de gravado (contra o "só confere"), é mais difícil de testar e mexe
  direto no banco com usuários reais. Descartada.
- **Contas fixas como lançamento automático** (gerar o lançamento no dia e pular o repetido
  na importação). Mais simples, mas mostra como pago o que não foi pago. Descartada pelo
  dono em favor de **conta prevista**.
- **IA para categorizar.** Descartada por custo por uso.

## Como funciona (decidido)

### Chave da descrição
Função pura `descriptionKey(desc)`: minúsculas, sem acentos, sem dígitos e pontuação,
espaços colapsados. Serve para histórico, "aplicar às linhas iguais" e regras. Reaproveita a
normalização que já existe (privada) em `src/lib/import-dedupe.ts`, sem mudar o comportamento
da deduplicação (que continua usando a descrição com dígitos).

### Ordem da sugestão
Para cada linha (perfil + tipo + descrição):
1. **Regra** do perfil cujo `pattern` está contido na chave e cuja categoria é do mesmo tipo
   da linha; se várias, a de `pattern` mais longo.
2. **Histórico:** o lançamento categorizado mais recente do mesmo perfil, mesmo tipo e mesma
   chave → sua categoria (e subcategoria, se ainda ativa).
3. Nada → sem sugestão.
Categorias arquivadas nunca são sugeridas. Transferências não recebem sugestão.

### Regras (tabela nova `category_rules`)
`id, user_id, profile_id, pattern (texto já normalizado), category_id, subcategory_id null,
created_at`. Único por (`profile_id`, `pattern`) — criar de novo com o mesmo trecho troca a
categoria. RLS dono. Gatilho valida: categoria do mesmo usuário e perfil, não arquivada;
subcategoria pertence à categoria. Categoria arquivada ou apagada: a regra deixa de valer
(apagada → cascade).

### Contas previstas
Usam a tabela existente `recurring_transactions` (já tem `profile_id`, valor, dia, categoria,
`active`), com `frequency = 'monthly'` e `auto_generate = false`. Na tela: criar, editar,
pausar (`active = false`) e excluir.

**Ocorrência do mês** = dia de vencimento limitado ao último dia do mês (dia 31 em fevereiro
→ 28/29). Uma conta só tem ocorrências a partir do mês de `starts_on`. *(Decisão do Claude:)*
o formulário tem o campo "começa em" (mês), com padrão **dia 1 do mês atual** — assim uma
conta cadastrada no dia 6 com vencimento dia 5 já vale para este mês e casa com o extrato
atual. O E2E escolhe o mês das datas do arquivo de teste.

**Paga** *(decisão do Claude: por mês, não por data exata)* = existe lançamento com
`recurring_rule_id = conta` e `recurring_occurrence_date` **dentro daquele mês**. Assim,
mudar o dia de vencimento de uma conta não faz os meses já pagos virarem "atrasada". A
ocorrência gravada é o vencimento daquele mês; a data do lançamento (`occurred_on`) é a data
real do pagamento. A migration:
- troca o gatilho `validate_transaction_recurring_relation`, que hoje exige ocorrência = data
  do lançamento, por "ocorrência a no máximo 31 dias da data do lançamento" e passa a exigir
  que a conta seja do **mesmo perfil** e do **mesmo tipo** do lançamento;
- troca a unicidade (conta, ocorrência) por **uma por conta por mês** (índice único sobre a
  conta e o mês da ocorrência), para que mudar o dia não permita pagar o mesmo mês de novo.

**Marcar como paga uma conta atrasada há mais de 31 dias** *(decisão do Claude)*: o
formulário abre com a data de hoje quando o vencimento está a até 31 dias, senão com a data
do vencimento; a pessoa pode editar, e se sair da janela recebe a mensagem do servidor.

**Atrasada** = ocorrência antes de hoje e não paga. **A vencer** = hoje ou depois e não paga.

### Encontro na importação
Uma linha nova (não duplicada) encontra uma ocorrência não paga quando: mesmo perfil, mesmo
tipo, valor dentro de ±15% do estimado e data entre 5 dias antes e 10 dias depois do
vencimento. Cada ocorrência casa com no máximo uma linha (a mais próxima em valor, depois em
data) e cada linha com no máximo uma ocorrência. Os limites ficam em constantes num só lugar.

### Fluxo da importação
1. O navegador lê o arquivo como hoje (`parseCSV`/`parseOFX`).
2. Chama a nova Server Action `suggestImport({ profile_id, rows })`, que lê regras, histórico
   (lançamentos categorizados do perfil nos últimos 12 meses) e contas ativas do perfil, e
   devolve por linha: `category_id`, `subcategory_id`, `origem` ('regra' | 'historico' | null),
   `conta` ({ id, nome, ocorrência } | null). Chamada de novo ao trocar o perfil do extrato
   e depois de "inverter sinais".
3. A revisão mostra os selos; a pessoa confere, troca, cria regras.
4. `importTransactions` recebe também `recurring_rule_id` e `recurring_occurrence_date` por
   linha e revalida no servidor (conta do perfil, ocorrência não paga); grava como hoje.

### Lançamento manual
O formulário chama uma Server Action de sugestão para uma linha quando a descrição perde o
foco e a categoria está vazia. "Marcar como paga" em /contas abre o mesmo formulário com
valor, data (hoje), categoria e o vínculo com a conta preenchidos; `createTransaction` passa a
aceitar `recurring_rule_id` + `recurring_occurrence_date` com as mesmas validações.

### Navegação
"Contas fixas" entra no menu lateral (depois de Lançamentos) e em `proxy.ts` como rota
protegida. A tela tem navegação por mês como o painel.

### Antes da migration
O conector do Supabase não tem permissão neste projeto; pedir ao dono para rodar no SQL Editor
e conferir que dá zero (ou ajustar a migration ao que existir):
`select (select count(*) from recurring_transactions) as contas,
(select count(*) from transactions where recurring_rule_id is not null) as ligados;`

## Testes

- Vitest: `descriptionKey`, ordem da sugestão (regra > histórico, mais longa vence, tipo,
  arquivada), ocorrência do mês (dia 31, `starts_on`), status (paga/atrasada/a vencer),
  encontro (limites, uma por uma, desempate).
- SQL (`supabase/tests/`): RLS de `category_rules`, gatilho da regra, novo gatilho do vínculo
  conta ↔ lançamento (perfil diferente recusa; ocorrência a 40 dias recusa; repetida recusa).
- E2E: importar o `extrato-br.csv` duas vezes trocando categoria e criando regra; na segunda,
  as linhas chegam sugeridas. Cadastrar uma conta e vê-la casar.

## Fica a critério de quem construir

Visual dos selos e da tela /contas (seguir os componentes de `src/components/ui`), textos,
debounce/blur no formulário, organização em arquivos, como mostrar a criação de regra na
revisão sem poluir a tabela.
