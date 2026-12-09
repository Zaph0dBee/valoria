import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { todayISO } from './format';
import { plannedAmountForCategory } from './category-planned';
import { shiftMonth } from './report-period';
import { analyzeSpending, type Analysis, type RecCategory, type RecDecision, type RecTx } from './recommendations';

type Supabase = SupabaseClient<Database>;
const PAGE = 1000;

function lastDay(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** Todas as despesas do perfil em [from, to] (meses com dados dependem de não filtrar por categoria). */
export async function loadExpenses(supabase: Supabase, userId: string, profileId: string, from: string, to: string): Promise<RecTx[]> {
  const txs: RecTx[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data } = await supabase
      .from('transactions')
      .select('id, occurred_on, amount, kind, description, category_id, subcategory_id, recurring_rule_id')
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .eq('kind', 'despesa')
      .gte('occurred_on', from)
      .lte('occurred_on', to)
      .order('id')
      .range(start, start + PAGE - 1)
      .throwOnError();
    txs.push(...(data ?? []).map((t) => ({ ...t, amount: Number(t.amount), description: t.description ?? '' })));
    if (!data || data.length < PAGE) return txs;
  }
}

/** Nomes de todas as subcategorias do perfil (inclusive arquivadas: lançamentos antigos ainda as usam). */
export async function loadSubcategories(supabase: Supabase, profileId: string) {
  const { data } = await supabase
    .from('subcategories')
    .select('id, name, category_id, planned_amount, include_in_budget, archived, categories!inner(profile_id)')
    .eq('categories.profile_id', profileId)
    .throwOnError();
  const subs = data ?? [];
  return { subs, names: Object.fromEntries(subs.map((s) => [s.id, s.name])) as Record<string, string> };
}

/** Falha ao carregar recomendações não derruba a tela: vira null (sem cartão). */
export async function loadRecommendationsSafe(supabase: Supabase, userId: string, profileId: string, month: string): Promise<Analysis | null> {
  try {
    return await loadRecommendations(supabase, userId, profileId, month);
  } catch (err) {
    console.error('recomendações:', err);
    return null;
  }
}

/** Recomendações e economia do perfil para o mês `month` (YYYY-MM). */
export async function loadRecommendations(supabase: Supabase, userId: string, profileId: string, month: string): Promise<Analysis> {
  const today = todayISO();
  const current = today.slice(0, 7);
  // Base do Diminuir (3 meses antes do visto) e economia (meses depois das decisões, até hoje).
  // shortcut: mês visto antigo carrega tudo dele até hoje; se pesar, buscar a base e o recente em duas faixas.
  // shortcut: a economia volta mês a mês até a decisão; decisão mais antiga que `from` vê os meses antes de `from`
  // como sem dados (fica "previsto" em vez de usar um mês velho). Se incomodar, começar `from` no menor decided_at.
  const from = `${shiftMonth(month < current ? month : current, -4)}-01`;
  const to = lastDay(month > current ? month : current);

  const [txs, { subs, names }, catsRes, decisionsRes] = await Promise.all([
    loadExpenses(supabase, userId, profileId, from, to),
    loadSubcategories(supabase, profileId),
    supabase
      .from('categories')
      .select('id, name, is_tax, exclude_from_result, planned_amount, include_in_budget')
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .eq('kind', 'despesa')
      .eq('archived', false)
      .throwOnError(),
    supabase
      .from('spending_actions')
      .select('action, target_type, target_key, rule_id, category_id, label, status, baseline_monthly, decided_at')
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .throwOnError(),
  ]);

  const activeSubs = subs.filter((s) => !s.archived);
  const categories: RecCategory[] = (catsRes.data ?? []).map((c) => {
    const planned = plannedAmountForCategory(
      { include_in_budget: c.include_in_budget, planned_amount: c.planned_amount === null ? null : Number(c.planned_amount) },
      activeSubs
        .filter((s) => s.category_id === c.id)
        .map((s) => ({ include_in_budget: s.include_in_budget, planned_amount: s.planned_amount === null ? null : Number(s.planned_amount) })),
    );
    return { id: c.id, name: c.name, is_tax: c.is_tax, exclude_from_result: c.exclude_from_result, planned: planned ?? 0 };
  });
  const decisions: RecDecision[] = (decisionsRes.data ?? []).map((d) => ({
    ...d,
    baseline_monthly: d.baseline_monthly === null ? null : Number(d.baseline_monthly),
  }));

  return analyzeSpending({ txs, categories, subcategoryNames: names, decisions, month, today });
}
