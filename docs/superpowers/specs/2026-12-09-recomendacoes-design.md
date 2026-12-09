# Recomendações (Substituir / Diminuir / Cortar) — design

Data: 2026-12-09. Pedido do dono (consultor Valoria).

## Intenção e porquê

O app já anota e soma; agora deve **aconselhar**, como o consultor faria olhando o extrato:
para cada gasto, dizer se dá para **Substituir** por algo mais barato, **Diminuir** porque está
alto, ou **Cortar** porque não traz benefício. A pessoa marca "Feito" e vê quanto está
economizando por mês. Junto, a lista de lançamentos fica **agrupada por categoria** (uma linha por
categoria com total e setinha para abrir), para enxergar o mês por onde o dinheiro vai.

Palavras do dono: Cortar = "gastos que nem trazem benefício ou nem são utilizados, como Netflix,
clube iFood e outros tipos de assinatura"; Substituir = Uber → "ônibus, metrô, caminhada".

## Metas

1. **/transacoes agrupado por categoria** (no mês escolhido): uma linha por categoria com nome,
   quantidade de lançamentos e total; setinha abre/fecha os lançamentos dela (fechado por padrão).
   Grupos à parte: "Sem categoria" (primeiro), "Transferências", receitas por categoria depois das
   despesas. Ordem das despesas: maior total primeiro.
2. **Coluna de recomendação** com selo Substituir / Diminuir / Cortar + texto curto
   (ex.: "Substituir: ônibus, metrô ou caminhada") e botões **Feito** e **Mantenho**.
   - Substituir e Cortar ficam na linha do **estabelecimento** (lançamentos com a mesma chave de
     descrição dentro da categoria aberta) — ver "Alvos".
   - Diminuir fica na linha da **categoria**.
3. **Economia**: depois de "Feito", o app mostra "economizando R$ X/mês" naquela linha e o **total
   economizado** no topo de /transacoes e num cartão novo do **Painel** (/dashboard), que também
   lista as recomendações pendentes (até 3, com link para /transacoes).
4. **Regras do método no código** (`src/lib/recommendation-rules.ts`), com testes: lista
   "padrão de descrição → ação → texto". O dono pede mudanças e uma versão nova é publicada.

## Não-metas

- Tela para editar as regras (abordagem B, descartada por ora).
- IA gerando recomendação (descartada: o consultor quer controlar o texto).
- Notificações (WhatsApp/e-mail) — projeto separado, depois.
- Visão do consultor sobre os clientes.
- Recomendações em receitas, transferências e aportes (só despesas).

## Anti-metas (falharia mesmo funcionando)

- Recomendação sobre gasto essencial que não faz sentido cortar (aluguel, escola, remédio,
  impostos) → regras de Cortar/Substituir só por padrões explícitos; Diminuir nunca em categorias
  marcadas como imposto, fora do resultado, ou que tenham conta fixa ativa.
- Economia inventada: o número tem de sair de lançamentos reais (ver cálculo).
- Ruído mensal: algo marcado "Mantenho" não volta a ser recomendado.
- Perder/alterar dados dos 28 usuários: a migration só acrescenta.
- Quebrar o que a fase 1 entregou em /transacoes (busca ?q=, "Sem categoria (N)", seleção em massa,
  paginação, ?m=).

## Abordagens

- **A) Regras no código, decisões no banco — ESCOLHIDA pelo dono.** Lista de regras num arquivo TS
  testado; tabela nova só para "Feito/Mantenho" e a média de antes; análise ao abrir a página com os
  últimos 4 meses. Simples, grátis, testável; mudar regra = publicar versão.
- B) Regras numa tabela + tela de administração. Mais que o dobro do trabalho para uma lista que muda
  pouco. Migração A→B é possível depois (mesmo formato de regra).
- C) IA gerando recomendações. Descartada (controle do texto; previsibilidade).

## Como funciona

### Alvos (o "o quê" de cada recomendação)
- **Estabelecimento**: `target_key = descriptionKey(description)` reduzida ao trecho da regra que
  casou (ex.: regra "uber" casa "uber trip help uber com" → alvo `uber`), dentro do perfil. Assim
  todos os Ubers do mês formam um alvo só.
- **Categoria**: `target_key = category_id`.

### Regras (src/lib/recommendation-rules.ts) — conteúdo inicial (call do Claude, dono edita)
Casamento por **palavra inteira** sobre `descriptionKey`, como as regras de categoria (fase 1).
| id | padrões | ação | texto |
|---|---|---|---|
| app-transporte | uber, 99, 99app, cabify, indrive | Substituir | Ônibus, metrô ou caminhada |
| delivery | ifood, ifd, rappi, ze delivery, aiqfome | Substituir | Cozinhar em casa ou levar marmita |
| streaming | netflix, spotify, deezer, prime video, amazon prime, disney, hbo, max, globoplay, paramount, youtube premium, apple com bill, crunchyroll | Cortar | Se não usa toda semana, cancele |
| clubes | clube ifood, uber one, rappi prime, meli mais, ifood clube | Cortar | Só vale se o desconto passa do preço; senão, cancele |
| tarifas | tarifa, cesta, anuidade, manutencao conta | Cortar | Conta digital sem tarifa resolve |
| juros | juros, iof, multa, mora, encargos | Cortar | Pague em dia ou renegocie a dívida |
Regra que casa mais palavras vence (ex.: "clube ifood" vence "ifood").

### Diminuir (por categoria)
Para cada categoria de despesa do perfil (exceto `is_tax`, `exclude_from_result` e categorias com
conta fixa ativa em `recurring_transactions`):
- média = média mensal da categoria nos **3 meses fechados anteriores** ao mês visto (meses sem gasto
  contam como 0; exige pelo menos 2 desses meses com gasto, senão não há base);
- recomenda se gasto do mês ≥ média × 1,3 **e** gasto − média ≥ R$ 50; ou se a categoria tem
  `planned_amount` > 0 e o gasto passou dele. Mês ainda em andamento só recomenda se já passou do
  limite (sem projetar).
- Texto: "Você gastou R$ X a mais que o seu normal (R$ média/mês)" ou "… acima do planejado (R$ p)".

### Decisões e economia
Tabela nova `spending_actions` (migration aditiva, RLS dono, gatilho de dono do perfil como as outras):
`id, user_id, profile_id, action ('substituir'|'diminuir'|'cortar'), target_type ('estabelecimento'|'categoria'),
target_key text, rule_id text, category_id uuid null, label text, status ('feito'|'mantenho'), baseline_monthly numeric(12,2),
decided_at timestamptz default now()`; único `(profile_id, action, target_type, target_key)`.
- **Feito**: grava `baseline_monthly` = média mensal do alvo nos 3 meses fechados antes de hoje.
  Economia do mês M (M ≥ mês seguinte ao `decided_at`) = max(0, baseline − gasto do alvo em M).
  O número mostrado ("economizando R$ X/mês") usa o **último mês fechado** após a decisão; antes
  disso mostra "a partir de <mês>: previsto R$ baseline".
- **Cortar feito, cobrança volta** (gasto > 0 no último mês fechado): economia daquele mês cai e a
  recomendação volta como pendente com o selo "voltou a cobrar" (o registro "feito" é atualizado
  ao clicar de novo).
- **Mantenho**: some para sempre (sem "desfazer" nesta versão).
- Total economizado = soma das economias dos registros "feito" do perfil (no Consolidado, de todos).

### Telas
- **/transacoes**: modo agrupado é o padrão quando não há `?q=` nem `?sem_categoria=1` (com filtro,
  lista simples como hoje). Botão "Ver em lista" alterna (`?vista=lista`). Seleção em massa
  funciona nos lançamentos de grupos abertos e na lista. Paginação: o modo agrupado carrega o mês
  inteiro (até o limite atual; se passar, cai para lista com aviso). Recomendações só aparecem com um
  perfil escolhido (PF ou empresa); no Consolidado o agrupamento aparece sem a coluna de ação.
- **Painel**: cartão "Recomendações" abaixo do resumo do mês: total economizado/mês, até 3 pendentes
  (selo + alvo + texto) e link "ver todas" → /transacoes?m=<mês>.
- Celular (360px): selo e botões quebram para baixo da linha; nada de rolagem lateral.

## Restrições

Next.js 16 (ler `node_modules/next/dist/docs/` antes); Supabase self-hosted com 28 usuários reais:
migration aplicada como `supabase_admin` **antes** do push, só acrescenta; depois testar em produção
todas as telas que leem `transactions`/`categories` e a nova tabela. Embed transactions →
financial_profiles sempre com `!transactions_profile_id_fkey`. Não usar `loading.tsx` em (app).
Lógica (regras, Diminuir, economia, agrupamento) em funções puras de `src/lib` com testes.
Server Action para Feito/Mantenho com zod, user_id, dono do perfil.

## Decisões do Claude após a revisão (2026-12-09; o dono autorizou seguir)

1. **Diminuir sem essenciais**: continua por categoria, mas o gasto considerado exclui (a) subcategorias
   essenciais de uma lista fixa em `recommendation-rules.ts` (Aluguel/Financiamento, Condomínio, IPTU,
   IPVA, Parcelas do Carro, Seguro, Mensalidade/Escola, Material Escolar, Remédios, Plano de Saúde,
   Impostos, Parcelas de Empréstimos, Pensão — casar por nome normalizado da subcategoria) e
   (b) lançamentos ligados a conta prevista (`recurring_rule_id` não nulo). A exclusão por "categoria
   com conta fixa ativa" sai (b substitui). Em PF `is_tax` não existe; tudo bem.
2. **Meses com dados**: um mês "tem dados" se o perfil tem ao menos 1 lançamento de despesa nele.
   Média de antes = média dos meses COM dados entre os 3 fechados anteriores (mínimo 1; com 0 não há
   número: "sem histórico para comparar"). Diminuir exige 2 meses com dados. Economia de um mês sem
   dados não é calculada: mostra "aguardando o extrato de <mês>". Último mês fechado sem dados →
   usa o anterior com dados após a decisão; se nenhum, "previsto R$ baseline" com o aviso.
3. **"O que você já mudou"**: bloco no topo de /transacoes (recolhível) e no cartão do Painel, com cada
   decisão "feito": alvo, ação, economia/mês (ou estado: aguardando/voltou a cobrar). A tabela guarda
   também `category_id uuid null` (categoria do alvo no momento da decisão, `on delete set null`) e
   `label text` (nome mostrado, ex.: "Uber", "Lazer").
4. **Voltar a pendente**: Cortar volta se gasto > 0 no último mês com dados; Substituir volta se gasto ≥
   baseline; Diminuir volta se cair de novo na regra. Clicar Feito de novo atualiza o registro
   (`baseline_monthly` recalculado, `decided_at` = agora). Mantenho nunca volta.
5. **Sem economia em dobro**: o gasto da categoria usado no Diminuir (baseline e meses seguintes)
   desconta os lançamentos de alvos de estabelecimento com registro próprio "feito". Não se oferece
   Diminuir numa categoria cujo único gasto acima da média vem de um alvo com recomendação própria.
6. **Linha do estabelecimento**: dentro da categoria aberta, só alvos de regra ganham linha-resumo
   (total, quantidade, selo, Feito/Mantenho) com seus lançamentos embaixo; o resto fica solto. Mesmo
   alvo em duas categorias → uma linha em cada, mesma decisão (a chave não inclui categoria). A linha
   da categoria mostra um aviso "N recomendações" quando há pendentes dentro, e Diminuir no próprio selo.
7. **Chave das regras**: casar contra o texto normalizado **com dígitos** (normalizeText sem pontuação),
   palavra inteira — para "99", "99app", "99pop". `target_key` = id da regra + ":" + padrão que casou
   normalizado (ex.: `app-transporte:uber`), estável entre meses. Padrões ajustados: "max" só como
   "hbo max"/"max com"; "cesta" só como "cesta de servicos"/"cesta tarifa"/"tarifa cesta".
8. **Planejado** = mesmo cálculo de /categorias (planejado da categoria ou soma das subcategorias).

## Fica para quem constrói

Nomes de componentes; consulta exata dos 4 meses (pode ser uma só, paginada); visual dos selos
seguindo os selos existentes ("regra"/"histórico"); textos finais de botões e vazios.
