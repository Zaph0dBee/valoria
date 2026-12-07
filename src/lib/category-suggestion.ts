import type { TransactionKind } from '@/types/database';
import { descriptionKey } from './description-key';

export type SuggestionOrigin = 'regra' | 'historico';
export type CategorySuggestion = {
  category_id: string;
  subcategory_id: string | null;
  origem: SuggestionOrigin;
};
export type SuggesterRule = {
  pattern: string;
  category_id: string;
  subcategory_id: string | null;
  category_kind: TransactionKind;
};
export type SuggesterHistory = {
  description: string;
  kind: TransactionKind;
  category_id: string;
  subcategory_id: string | null;
  occurred_on: string;
};

type Target = { category_id: string; subcategory_id: string | null };

/** Regra (mais longa vence) > histórico mais recente > nada. Só categorias ativas. */
export function createSuggester(input: {
  rules: SuggesterRule[];
  history: SuggesterHistory[];
  activeCategoryIds: Set<string>;
  activeSubcategoryIds: Set<string>;
}): (row: { kind: TransactionKind; description: string }) => CategorySuggestion | null {
  const { activeCategoryIds, activeSubcategoryIds } = input;

  const pick = (t: Target, origem: SuggestionOrigin): CategorySuggestion | null =>
    activeCategoryIds.has(t.category_id)
      ? {
          category_id: t.category_id,
          subcategory_id:
            t.subcategory_id && activeSubcategoryIds.has(t.subcategory_id) ? t.subcategory_id : null,
          origem,
        }
      : null;

  const rules = input.rules
    .map((r) => ({ ...r, pattern: descriptionKey(r.pattern) }))
    .filter((r) => r.pattern && activeCategoryIds.has(r.category_id))
    .sort((a, b) => b.pattern.length - a.pattern.length);

  // kind|chave -> lançamento ativo mais recente
  const latest = new Map<string, SuggesterHistory>();
  for (const h of input.history) {
    const key = descriptionKey(h.description);
    if (!key || !activeCategoryIds.has(h.category_id)) continue;
    const k = `${h.kind}|${key}`;
    const cur = latest.get(k);
    if (!cur || h.occurred_on > cur.occurred_on) latest.set(k, h);
  }

  return (row) => {
    if (row.kind === 'transferencia') return null;
    const key = descriptionKey(row.description);
    if (!key) return null;
    const rule = rules.find((r) => r.category_kind === row.kind && key.includes(r.pattern));
    if (rule) return pick(rule, 'regra');
    const h = latest.get(`${row.kind}|${key}`);
    return h ? pick(h, 'historico') : null;
  };
}
