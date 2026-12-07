import { describe, expect, it } from 'vitest';
import { createSuggester, type SuggesterHistory, type SuggesterRule } from './category-suggestion';

const rule = (pattern: string, category_id: string, extra: Partial<SuggesterRule> = {}): SuggesterRule => ({
  pattern, category_id, subcategory_id: null, category_kind: 'despesa', ...extra,
});
const hist = (description: string, category_id: string, occurred_on: string, extra: Partial<SuggesterHistory> = {}): SuggesterHistory => ({
  description, kind: 'despesa', category_id, subcategory_id: null, occurred_on, ...extra,
});
const make = (o: { rules?: SuggesterRule[]; history?: SuggesterHistory[]; cats?: string[]; subs?: string[] }) =>
  createSuggester({
    rules: o.rules ?? [],
    history: o.history ?? [],
    activeCategoryIds: new Set(o.cats ?? ['A', 'B', 'T', 'L']),
    activeSubcategoryIds: new Set(o.subs ?? []),
  });
const row = (description: string, kind: 'despesa' | 'receita' | 'transferencia' = 'despesa') => ({ kind, description });

describe('createSuggester', () => {
  it('regra vence histórico', () => {
    const s = make({ rules: [rule('uber', 'T')], history: [hist('UBER TRIP', 'L', '2026-11-01')] });
    expect(s(row('UBER TRIP 99'))).toEqual({ category_id: 'T', subcategory_id: null, origem: 'regra' });
  });
  it('regra mais longa vence', () => {
    const s = make({ rules: [rule('uber', 'A'), rule('uber eats', 'B')] });
    expect(s(row('UBER EATS 123'))?.category_id).toBe('B');
  });
  it('regra de outro tipo não vale', () => {
    const s = make({ rules: [rule('uber', 'A', { category_kind: 'receita' })] });
    expect(s(row('UBER'))).toBeNull();
  });
  it('histórico usa o mais recente', () => {
    const s = make({ history: [hist('UBER 1', 'A', '2026-10-01'), hist('UBER 2', 'B', '2026-11-01')] });
    expect(s(row('uber 3'))).toEqual({ category_id: 'B', subcategory_id: null, origem: 'historico' });
  });
  it('histórico respeita o tipo', () => {
    const s = make({ history: [hist('UBER', 'A', '2026-10-01', { kind: 'receita' })] });
    expect(s(row('UBER'))).toBeNull();
  });
  it('categoria arquivada nunca é sugerida', () => {
    const s = make({ rules: [rule('uber', 'X')], history: [hist('UBER', 'B', '2026-10-01')] });
    expect(s(row('UBER'))).toEqual({ category_id: 'B', subcategory_id: null, origem: 'historico' });
  });
  it('subcategoria arquivada vira null', () => {
    const s = make({ rules: [rule('uber', 'A', { subcategory_id: 'S' })] });
    expect(s(row('UBER'))).toEqual({ category_id: 'A', subcategory_id: null, origem: 'regra' });
  });
  it('transferência não recebe sugestão', () => {
    const s = make({ rules: [rule('uber', 'A')] });
    expect(s(row('UBER', 'transferencia'))).toBeNull();
  });
  it('chave vazia não sugere', () => {
    const s = make({ rules: [rule('uber', 'A')], history: [hist('12345', 'A', '2026-10-01')] });
    expect(s(row('12345'))).toBeNull();
  });
});
