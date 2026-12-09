'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import type { TransactionKind } from '@/types/database';
import { todayISO } from '@/lib/format';
import { descriptionKey } from '@/lib/description-key';
import { seenBy, splitDuplicates, type SavedTx } from '@/lib/import-dedupe';
import { isCardBillPayment } from '@/lib/import-review';
import { TRANSFER_MATCH_DAYS, suggestTransfers, type TransferSuggestion } from '@/lib/transfers';
import {
  createSuggester,
  type CategorySuggestion,
  type SuggesterHistory,
  type SuggestionOrigin,
} from '@/lib/category-suggestion';
import {
  MATCH_DAYS_AFTER,
  MATCH_DAYS_BEFORE,
  matchPlanned,
  monthEnd,
  monthKey,
  occurrencesBetween,
  type BillRule,
} from '@/lib/planned-bills';

export type RowSuggestion = {
  category_id: string | null;
  subcategory_id: string | null;
  origem: SuggestionOrigin | null;
  /** Categoria/subcategoria da conta só quando ativas; ligada à conta, ela vence a sugerida. */
  conta: {
    rule_id: string;
    name: string;
    occurrence_date: string;
    category_id: string | null;
    subcategory_id: string | null;
  } | null;
  /** Repete um lançamento já gravado: o servidor a descarta ao salvar. Sempre false em transferência. */
  duplicada: boolean;
  /** O outro perfil já lançou esta transferência; salva como transferência, conta como "já existente". */
  transferencia: TransferSuggestion | null;
};

const KindSchema = z.enum(['receita', 'despesa', 'reserva', 'transferencia']);
const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const ImportInputSchema = z.object({
  profile_id: z.string().uuid(),
  rows: z
    .array(
      z.object({
        occurred_on: DateSchema,
        // Em centavos, como importTransactions grava: "já existe" e transferência comparam o mesmo valor.
        amount: z.coerce.number().finite().transform((n) => Math.round(n * 100) / 100).pipe(z.number().positive()),
        kind: KindSchema,
        description: z.string().trim().min(1).max(200),
      }),
    )
    .min(1)
    .max(2000),
});

const OneInputSchema = z.object({
  profile_id: z.string().uuid(),
  kind: KindSchema,
  description: z.string().trim().min(1).max(200),
});

const PAGE = 1000;

type Supabase = Awaited<ReturnType<typeof createClient>>;

function shiftDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Mesmo dia de um ano atrás (29/02 vira 28/02), a partir da data local. */
function oneYearBefore(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${Number(y) - 1}-${m}-${m === '02' && d === '29' ? '28' : d}`;
}

type Loaded = {
  suggest: ReturnType<typeof createSuggester>;
  activeCategoryIds: Set<string>;
  activeSubcategoryIds: Set<string>;
  /** 1ª categoria de despesa (por nome) fora do resultado: destino do pagamento de fatura. */
  billPaymentCategoryId: string | null;
};

async function loadSuggester(
  supabase: Supabase,
  userId: string,
  profileId: string,
): Promise<{ error: string } | Loaded> {
  const since = oneYearBefore(todayISO());

  const history: SuggesterHistory[] = [];
  const readHistory = async (): Promise<string | null> => {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('transactions')
        .select('description, kind, category_id, subcategory_id, occurred_on')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .not('category_id', 'is', null)
        .gte('occurred_on', since)
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) return error.message;
      history.push(...((data ?? []) as SuggesterHistory[]));
      if (!data || data.length < PAGE) return null;
    }
  };

  const [rulesRes, catsRes, subsRes, historyError] = await Promise.all([
    supabase
      .from('category_rules')
      .select('pattern, category_id, subcategory_id, categories(kind)')
      .eq('user_id', userId)
      .eq('profile_id', profileId),
    supabase
      .from('categories')
      .select('id, kind, exclude_from_result')
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .eq('archived', false)
      .order('name'),
    supabase
      .from('subcategories')
      .select('id, categories!inner(profile_id)')
      .eq('archived', false)
      .eq('categories.profile_id', profileId),
    readHistory(),
  ]);
  const failure = rulesRes.error?.message ?? catsRes.error?.message ?? subsRes.error?.message ?? historyError;
  if (failure) return { error: failure };

  const rules = (rulesRes.data ?? []).flatMap((r) => {
    const cat = r.categories as { kind: TransactionKind } | null;
    return cat
      ? [{ pattern: r.pattern, category_id: r.category_id, subcategory_id: r.subcategory_id, category_kind: cat.kind }]
      : [];
  });

  const cats = catsRes.data ?? [];
  const activeCategoryIds = new Set(cats.map((c) => c.id));
  const activeSubcategoryIds = new Set((subsRes.data ?? []).map((s) => s.id));
  return {
    suggest: createSuggester({ rules, history, activeCategoryIds, activeSubcategoryIds }),
    activeCategoryIds,
    activeSubcategoryIds,
    billPaymentCategoryId: cats.find((c) => c.kind === 'despesa' && c.exclude_from_result)?.id ?? null,
  };
}

async function authedProfile(
  supabase: Supabase,
  profileId: string,
): Promise<{ error: string } | { userId: string }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Não autenticado' };
  const { data: profile, error } = await supabase
    .from('financial_profiles')
    .select('id, archived')
    .eq('id', profileId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) return { error: error.message };
  if (!profile) return { error: 'Escolha de quem é este extrato' };
  if (profile.archived) return { error: 'Este perfil está arquivado' };
  return { userId: user.id };
}

export async function suggestImport(input: {
  profile_id: string;
  rows: { occurred_on: string; amount: number; kind: TransactionKind; description: string }[];
}): Promise<{ suggestions: RowSuggestion[] } | { error: string }> {
  const parsed = ImportInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      error:
        input.rows?.length > 2000
          ? 'O arquivo tem mais de 2.000 lançamentos. Divida-o em partes menores.'
          : 'Arquivo ou lançamentos inválidos',
    };
  }
  const { profile_id, rows } = parsed.data;

  const supabase = await createClient();
  const auth = await authedProfile(supabase, profile_id);
  if ('error' in auth) return { error: auth.error };

  const dates = rows.map((r) => r.occurred_on).sort();
  const minDate = dates[0];
  const maxDate = dates[dates.length - 1];

  const [loaded, billsRes, paidRes, lastPaidRes, profilesRes] = await Promise.all([
    loadSuggester(supabase, auth.userId, profile_id),
    supabase
      .from('recurring_transactions')
      .select('id, name, kind, amount, day_of_month, starts_on, active, category_id, subcategory_id')
      .eq('user_id', auth.userId)
      .eq('profile_id', profile_id)
      .eq('active', true),
    supabase
      .from('transactions')
      .select('recurring_rule_id, recurring_occurrence_date')
      .eq('user_id', auth.userId)
      .eq('profile_id', profile_id)
      .not('recurring_rule_id', 'is', null)
      // "Paga" é por mês: busca os meses inteiros das ocorrências possíveis.
      .gte('recurring_occurrence_date', `${monthKey(shiftDays(minDate, -10))}-01`)
      .lte('recurring_occurrence_date', monthEnd(shiftDays(maxDate, 5))),
    // Descrição do último pagamento IMPORTADO ligado a cada conta (mais recente primeiro): o lançado à mão
    // ("Conta de luz") não é como o banco escreve, e impediria casar o "DEB AUT CEMIG" de sempre.
    // shortcut: só os 1.000 pagamentos importados ligados mais recentes; conta sem pagamento entre eles precisa
    // do nome na descrição ou valor a ±3%.
    supabase
      .from('transactions')
      .select('recurring_rule_id, description')
      .eq('user_id', auth.userId)
      .eq('profile_id', profile_id)
      .not('recurring_rule_id', 'is', null)
      .in('source', ['csv', 'ofx'])
      .order('occurred_on', { ascending: false })
      .limit(PAGE),
    supabase.from('financial_profiles').select('id').eq('user_id', auth.userId).eq('archived', false),
  ]);
  if ('error' in loaded) return { error: loaded.error };
  // Já gravados no período (com folga para a transferência lançada pelo outro perfil): os do perfil
  // e as transferências que ele recebeu, com a direção vista por ele.
  const existing: SavedTx[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('occurred_on, amount, kind, description, profile_id, counterpart_profile_id, transfer_reason')
      .eq('user_id', auth.userId)
      .or(`profile_id.eq.${profile_id},counterpart_profile_id.eq.${profile_id}`)
      .gte('occurred_on', shiftDays(minDate, -TRANSFER_MATCH_DAYS))
      .lte('occurred_on', shiftDays(maxDate, TRANSFER_MATCH_DAYS))
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) return { error: error.message };
    existing.push(...(data ?? []).map((t) => seenBy(t, profile_id)));
    if (!data || data.length < PAGE) break;
  }
  const failure = billsRes.error ?? paidRes.error ?? lastPaidRes.error ?? profilesRes.error;
  if (failure) return { error: failure.message };

  const bills: BillRule[] = (billsRes.data ?? []).flatMap((b) =>
    b.day_of_month ? [{ ...b, day_of_month: b.day_of_month, amount: Number(b.amount) }] : [],
  );
  const occurrences = occurrencesBetween(
    bills,
    shiftDays(minDate, -MATCH_DAYS_AFTER),
    shiftDays(maxDate, MATCH_DAYS_BEFORE),
  );
  const paidMonths = new Set(
    (paidRes.data ?? []).flatMap((t) =>
      t.recurring_rule_id && t.recurring_occurrence_date
        ? [`${t.recurring_rule_id}|${monthKey(t.recurring_occurrence_date)}`]
        : [],
    ),
  );

  const lastKeys = new Map<string, string>();
  for (const t of lastPaidRes.data ?? []) {
    if (t.recurring_rule_id && !lastKeys.has(t.recurring_rule_id)) {
      lastKeys.set(t.recurring_rule_id, descriptionKey(t.description));
    }
  }

  // Duplicada: igual a um lançamento já salvo; é descartada ao salvar. Linha que já é
  // transferência fica de fora (ao salvar ela passa pelo casamento de transferências).
  // `i` = índice na lista original.
  const plain = rows.flatMap((r, i) => (r.kind === 'transferencia' ? [] : [{ ...r, i }]));
  const { fresh, duplicates, matched } = splitDuplicates(plain, existing);
  const duplicated = new Set(duplicates.map((r) => r.i));

  // Transferência gravada que nenhuma linha idêntica já absorveu, com o outro perfil ativo.
  const used = new Set(matched);
  const active = new Set((profilesRes.data ?? []).map((p) => p.id));
  const pool = existing.flatMap((t) => {
    const other = t.profile_id === profile_id ? t.counterpart_profile_id : t.profile_id;
    return t.kind === 'transferencia' && t.counterpart_profile_id && t.transfer_reason && other && active.has(other) && !used.has(t)
      ? [{ ...t, counterpart_profile_id: t.counterpart_profile_id, transfer_reason: t.transfer_reason }]
      : [];
  });
  // Candidatas: linhas novas sem categoria vinda de regra da pessoa (a regra é decisão dela) e as que já são
  // transferência no arquivo, que só ocupam a gravada com que vão casar ao salvar.
  const categoryByRow = rows.map((row) => loaded.suggest(row));
  const candidates = [
    ...fresh.filter((r) => categoryByRow[r.i]?.origem !== 'regra'),
    ...rows.flatMap((r, i) => (r.kind === 'transferencia' ? [{ ...r, i }] : [])),
  ];
  const transferByRow = new Map(
    [...suggestTransfers(candidates, pool, profile_id)].map(([k, t]) => [candidates[k].i, t]),
  );

  // Conta prevista: só linha nova que não vai virar transferência.
  const billRows = fresh.filter((r) => !transferByRow.has(r.i));
  const matchByRow = new Map(
    [...matchPlanned(billRows, occurrences, paidMonths, lastKeys)].map(([k, o]) => [billRows[k].i, o]),
  );

  const faturaCategoryId = loaded.billPaymentCategoryId;
  const suggestions = rows.map((row, i): RowSuggestion => {
    const s = categoryByRow[i];
    // Pagamento de fatura vai para "fora do resultado" (as compras já contam pela fatura);
    // regra ou histórico da pessoa vencem (ex.: "PAG CARTAO CREDITO" que ela sempre põe na mesma categoria).
    const c =
      row.kind === 'despesa' && faturaCategoryId && !s && isCardBillPayment(row.description)
        ? { category_id: faturaCategoryId, subcategory_id: null, origem: 'regra' as const }
        : s;
    const o = matchByRow.get(i);
    const billCategory = o?.category_id && loaded.activeCategoryIds.has(o.category_id) ? o.category_id : null;
    return {
      category_id: c?.category_id ?? null,
      subcategory_id: c?.subcategory_id ?? null,
      origem: c?.origem ?? null,
      conta: o
        ? {
            rule_id: o.rule_id,
            name: o.name,
            occurrence_date: o.date,
            category_id: billCategory,
            subcategory_id:
              billCategory && o.subcategory_id && loaded.activeSubcategoryIds.has(o.subcategory_id)
                ? o.subcategory_id
                : null,
          }
        : null,
      duplicada: duplicated.has(i),
      transferencia: transferByRow.get(i) ?? null,
    };
  });
  return { suggestions };
}

export async function suggestOne(input: {
  profile_id: string;
  kind: TransactionKind;
  description: string;
}): Promise<{ suggestion: CategorySuggestion | null } | { error: string }> {
  const parsed = OneInputSchema.safeParse(input);
  if (!parsed.success) return { error: 'Descrição inválida' };

  const supabase = await createClient();
  const auth = await authedProfile(supabase, parsed.data.profile_id);
  if ('error' in auth) return { error: auth.error };

  const loaded = await loadSuggester(supabase, auth.userId, parsed.data.profile_id);
  if ('error' in loaded) return { error: loaded.error };
  return { suggestion: loaded.suggest(parsed.data) };
}
