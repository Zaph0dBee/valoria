# Avaliação do Valoria — 2026-12-08

Seis frentes em paralelo: código da importação, banco, qualidade/segurança, produto (planilha × app),
pesquisa de automação e teste de uso real. O teste de uso real **não rodou** (navegador sem login na
conta de teste). `npm run check` (147 testes) e `npm run build` passaram.

Meta do dono: a pessoa só **confere**; o app alimenta o máximo sozinho.

## Bugs confirmados no código (corrigir primeiro)

| # | Onde | O que acontece |
|---|---|---|
| 1 | `src/lib/ofx-parser.ts:42` | `-1.234,56` vira **-1,234** (valor errado, sem aviso). Usar `parseMoney` de `money.ts`. |
| 2 | `src/lib/category-suggestion.ts:64` | Regra casa pedaço de palavra: "pet" pega "petrobras", "bar" pega "embarque". |
| 3 | `src/lib/description-key.ts:24-27` | Trecho sugerido para regra é ruim: "COMPRA CARTAO DEB MC PADARIA" → "deb" (casa todo débito); "UBER *EATS" → "uber". |
| 4 | `src/lib/import-dedupe.ts:13` + `actions/imports.ts:248` | Reimportar o mesmo extrato duplica linhas que mudaram de tipo ou viraram transferência. |
| 5 | `src/lib/csv-parser.ts:21` | Descarta estabelecimentos que começam com "Total" (ex.: TOTAL ATACADO). |
| 6 | `importar/import-client.tsx:240` | Diz "Arraste um arquivo aqui", mas não há `onDrop`: o navegador abre o arquivo e sai da página. |
| 7 | `importar/import-client.tsx:321` | Dá para importar antes das sugestões chegarem → linhas sem categoria. |
| 8 | `importar/import-client.tsx:283-299` | Trocar o perfil com transferência marcada → "Perfis inválidos". |
| 9 | `planned-bills.ts:103` + `import-review.ts:79` | Conta fixa casa só por valor/data (compra de R$1.900 vira "Aluguel"); categoria sugerida vence a da conta. |
| 10 | `transacoes/page.tsx:60` | Só os 200 últimos lançamentos; os antigos não podem ser vistos/editados. |
| 11 | `delete_company` (`20261125190916:409`) | Empresa com aportes recebidos dá erro de FK ao excluir. |
| 12 | `actions/profiles.ts:59-72` | `createCompany` não é atômica; repetir duplica a empresa. |
| 13 | `actions/categories.ts:96` | Recriar nome de categoria arquivada dá erro cru (23505). |
| 14 | `actions/imports.ts:85-92` | Importação aceita categoria arquivada. |
| 15 | Páginas `(app)` | Erro do Supabase vira lista vazia (`data ?? []`); não há `error.tsx` nem `loading.tsx`. |

Outros: favicon 404; "agosto · 2026" fixo em `login/page.tsx:17`; botão de arquivo não abre pelo
teclado; faltam headers de segurança (clickjacking/HSTS) em `next.config.mjs`; `ensure_pf_profile`
devolve o UUID do PF de outro usuário antes de checar quem chama (baixo risco).

## Planilha × app

Cobre: fluxo do mês, categorias da planilha, realizado por categoria, NCE, metas, contas fixas.
**Falta o coração da planilha: planejado × realizado por categoria** (`planned_amount` existe, mas só
aparece como texto). Falta projeção ("faltam R$ X/mês para a meta") e "o seu normal" (média).
Planilha original não foi encontrada no disco.

## Automação: o que dá e quanto custa

- **IA é quase de graça:** < R$ 10/mês para os 28 usuários (categorizar o que sobra, ler foto/PDF).
- **Open Finance:** Pluggy a partir de R$ 2.500/mês (500 conexões) ≈ R$ 90/usuário hoje. Só com plano
  pago ou > ~100 usuários. MeuPluggy é grátis, mas é "para uso pessoal": perguntar à Pluggy antes.
- **WhatsApp com Evolution + n8n (já na VPS):** "50 mercado", áudio ou foto → "R$ 50 · Mercado · PF — ok?".
  Risco: número banido (Evolution não é oficial); usar número dedicado.
- **E-mail encaminhado → lançamento** pelo n8n (IMAP): custo zero, cobertura irregular.

Princípio para tudo que entra sozinho: cai numa **caixa "a conferir"** e passa pelas mesmas sugestões;
nada é gravado sem a pessoa ver (anti-meta do spec).

## Roadmap

### Fase 1 — Agora (só código, sem custo; ~1–2 dias)
1. Corrigir bugs 1–10 e 13–15 acima (com testes).
2. Sugestão mais esperta: regra só por palavra inteira, mais palavras de banco ignoradas, trecho de 2
   palavras ("uber eats", "joao silva"), **aprender sozinho** depois de 3 lançamentos iguais com a mesma
   categoria, não sugerir por descrição genérica ("pix enviado").
3. Sugerir **transferência** quando o outro perfil já a lançou (pró-labore não entra em dobro).
4. Importar: arrastar e soltar, **vários arquivos de uma vez**, **colar texto** do internet banking,
   lembrar o último perfil, duplicadas visíveis na revisão, pagamento de fatura sugerido como "fora do resultado".
5. Lançamentos: filtro **"Sem categoria (N)"**, categoria em massa, paginação/filtro por mês.

### Fase 2 — Próximo (1 migration aditiva + painel)
6. **Painel consultor mínimo** no /dashboard: "pode gastar até o fim do mês: R$ X", contas a vencer em
   7 dias/atrasadas, 3 categorias fora do normal (média de 3 meses).
7. **Planejado × realizado** usando `planned_amount`, com botão "sugerir planejado pela média de 3 meses".
8. Meta com "faltam R$ X/mês até o prazo".
9. Gatilho no banco aplicando `category_rules` em todo lançamento sem categoria (manual, bot, futuro Open Finance).
10. Correções de banco: `delete_company`, `create_company` atômica, importação atômica + "desfazer importação".
11. Lembrete diário por e-mail (pg_cron + pg_net → rota do app → Gmail): contas vencendo e "7 dias sem lançar".

### Fase 3 — Depois
12. **Caixa "a conferir"** + IA como 3º nível de sugestão + importar foto/PDF de fatura.
13. **Bot de WhatsApp** (Evolution + n8n) alimentando a caixa "a conferir".
14. Visão do consultor (só leitura, convite e revogação pelo cliente; exige testes de RLS por tabela).
15. Open Finance pago, num plano "Conectado".

### Limpeza (a qualquer momento, pequena)
- Apagar do banco o que está morto (`budgets` e RPCs, `generate_recurring_transactions`,
  `seed_default_categories`, `ensure_pf_profiles`, view `monthly_summary`) — dump antes.
- Enxugar o formulário de categoria (recorrência/dia de vencimento duplicam /contas).
- Raiz do repo: `valoria-fase1/`, `PARTE1_*`, `CORRECOES_*`, `INSTRUCOES*`, `LEIA-ME.txt`, `MEMORIA.md`;
  dependências sem uso (`react-hook-form`, `@hookform/resolvers`, `date-fns`, `next-themes`,
  `@radix-ui/react-popover`); nome "norte" no package.json; `eslint-config-next` 15 → 16.

## Não verificado
Uso real no navegador (sem login); nada no banco ao vivo (dados em `budgets`, pg_cron disponível,
duplicatas de empresa); preços de Klavi/Celcoin são relatos.
