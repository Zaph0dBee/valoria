'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import type { TransactionKind } from '@/types/database';
import { todayISO } from '@/lib/format';
import { freshIndexes, type DedupeRow } from '@/lib/import-dedupe';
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
  conta: { rule_id: string; name: string; occurrence_date: string; category_id: string | null } | null;
};

const KindSchema = z.enum(['receita', 'despesa', 'reserva', 'transferencia']);
const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const ImportInputSchema = z.object({
  profile_id: z.string().uuid(),
  rows: z
    .array(
      z.object({
        occurred_on: DateSchema,
        amount: z.coerce.number().finite().positive(),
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

async function loadSuggester(
  supabase: Supabase,
  userId: string,
  profileId: string,
): Promise<{ error: string } | { suggest: ReturnType<typeof createSuggester> }> {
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
    supabase.from('categories').select('id').eq('user_id', userId).eq('profile_id', profileId).eq('archived', false),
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

  return {
    suggest: createSuggester({
      rules,
      history,
      activeCategoryIds: new Set((catsRes.data ?? []).map((c) => c.id)),
      activeSubcategoryIds: new Set((subsRes.data ?? []).map((s) => s.id)),
    }),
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

  const [loaded, billsRes, paidRes] = await Promise.all([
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
  ]);
  if ('error' in loaded) return { error: loaded.error };
  const existing: DedupeRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('occurred_on, amount, kind, description')
      .eq('user_id', auth.userId)
      .eq('profile_id', profile_id)
      .gte('occurred_on', minDate)
      .lte('occurred_on', maxDate)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) return { error: error.message };
    existing.push(...((data ?? []) as DedupeRow[]));
    if (!data || data.length < PAGE) break;
  }
  if (billsRes.error) return { error: billsRes.error.message };
  if (paidRes.error) return { error: paidRes.error.message };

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

  // Só linhas novas entram no encontro: transferência e duplicata de lançamento já salvo
  // ficam de fora (a duplicata seria descartada ao salvar). Índices voltam para a lista original.
  const fresh = freshIndexes(rows, existing);
  const candidateIdx = rows.flatMap((r, i) => (r.kind !== 'transferencia' && fresh.has(i) ? [i] : []));
  const matched = matchPlanned(candidateIdx.map((i) => rows[i]), occurrences, paidMonths);
  const matchByRow = new Map(candidateIdx.map((rowIdx, c) => [rowIdx, matched.get(c)]));

  const suggestions = rows.map((row, i): RowSuggestion => {
    const s = loaded.suggest(row);
    const o = matchByRow.get(i);
    return {
      category_id: s?.category_id ?? null,
      subcategory_id: s?.subcategory_id ?? null,
      origem: s?.origem ?? null,
      conta: o
        ? { rule_id: o.rule_id, name: o.name, occurrence_date: o.date, category_id: o.category_id }
        : null,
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
