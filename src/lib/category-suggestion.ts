import type { TransactionKind } from '@/types/database';
import { descriptionKey, isGeneric, ruleHint } from './description-key';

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

/**
 * Regra (palavra inteira; mais longa vence) > histórico com a mesma descrição (mais recente) >
 * histórico com o mesmo trecho (ruleHint) quando 3+ lançamentos têm todos a mesma categoria > nada.
 * Descrição genérica ("Pix enviado", "TARIFA") pula o "mais recente": só regra ou 3+ iguais na mesma
 * categoria. Só categorias ativas.
 */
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

  // kind|chave -> lançamento ativo mais recente; kind|trecho -> categoria em comum e quantos
  const latest = new Map<string, SuggesterHistory>();
  const byHint = new Map<string, Target & { n: number }>();
  for (const h of input.history) {
    const key = descriptionKey(h.description);
    if (!key || !activeCategoryIds.has(h.category_id)) continue;
    const k = `${h.kind}|${key}`;
    const cur = latest.get(k);
    if (!cur || h.occurred_on > cur.occurred_on) latest.set(k, h);

    const hk = `${h.kind}|${ruleHint(key)}`;
    const g = byHint.get(hk);
    if (!g) byHint.set(hk, { category_id: h.category_id, subcategory_id: h.subcategory_id, n: 1 });
    else if (g.category_id === h.category_id && g.subcategory_id === h.subcategory_id) g.n++;
    else g.n = -Infinity; // categorias diferentes: nunca chega a 3
  }

  return (row) => {
    if (row.kind === 'transferencia') return null;
    const key = descriptionKey(row.description);
    if (!key) return null;
    // Palavra inteira: "pet" não pega "petrobras", "bar" não pega "embarque".
    const rule = rules.find((r) => r.category_kind === row.kind && ` ${key} `.includes(` ${r.pattern} `));
    if (rule) return pick(rule, 'regra');
    // Genérica: pelo último, todo "Pix enviado" herdaria a mesma categoria. Ela só segue o grupo abaixo,
    // que para chave genérica é a própria chave: 3+ lançamentos, todos iguais ("TARIFA" → Tarifas).
    const h = isGeneric(key) ? undefined : latest.get(`${row.kind}|${key}`);
    if (h) return pick(h, 'historico');
    const g = byHint.get(`${row.kind}|${ruleHint(key)}`);
    return g && g.n >= 3 ? pick(g, 'historico') : null;
  };
}
