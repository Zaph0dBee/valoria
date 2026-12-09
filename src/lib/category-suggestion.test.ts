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
  it('regra casa só palavra inteira', () => {
    const s = make({ rules: [rule('pet', 'A'), rule('bar', 'B')] });
    expect(s(row('PETROBRAS POSTO 123'))).toBeNull();
    expect(s(row('CIA AEREA EMBARQUE'))).toBeNull();
    expect(s(row('RACAO PET SHOP'))?.category_id).toBe('A');
    expect(s(row('BAR DO ZE'))?.category_id).toBe('B');
  });
  it('regra de várias palavras casa a sequência inteira', () => {
    const s = make({ rules: [rule('uber eats', 'B')] });
    expect(s(row('UBER *EATS SAO PAULO'))?.category_id).toBe('B');
    expect(s(row('UBER TRIP EATS'))).toBeNull();
  });
  it('regra salva sem normalizar continua valendo', () => {
    const s = make({ rules: [rule('Pão de Açúcar', 'A')] });
    expect(s(row('PAO DE ACUCAR 123'))?.category_id).toBe('A');
  });
  it('descrição genérica com categorias misturadas ou poucos lançamentos: só regra', () => {
    const pix = ['A', 'B', 'A'].map((c, i) => hist('PIX ENVIADO', c, `2026-10-0${i + 1}`));
    expect(make({ history: pix })(row('PIX ENVIADO 12/03'))).toBeNull();
    expect(make({ history: [hist('Pagamento efetuado', 'A', '2026-10-01')] })(row('PAGAMENTO EFETUADO'))).toBeNull();
    expect(make({ rules: [rule('pix enviado', 'B')], history: pix })(row('PIX ENVIADO'))?.origem).toBe('regra');
  });
  it('descrição genérica com 3+ lançamentos iguais, todos na mesma categoria: usa o histórico', () => {
    const three = (d: string, c = 'A') => [1, 2, 3].map((n) => hist(d, c, `2026-10-0${n}`));
    expect(make({ history: three('TARIFA') })(row('TARIFA 12/2026'))).toEqual({ category_id: 'A', subcategory_id: null, origem: 'historico' });
    expect(make({ history: three('TARIFA').slice(1) })(row('TARIFA'))).toBeNull();
    expect(make({ history: three('PAG CARTAO CREDITO', 'B') })(row('PAG CARTAO CREDITO'))?.category_id).toBe('B');
    expect(make({ history: three('SAQUE') })(row('SAQUE'))?.category_id).toBe('A');
  });
});

describe('createSuggester aprende pelo trecho principal', () => {
  const three = (descs: string[], cats: string[], subs: (string | null)[] = [null, null, null]) =>
    descs.map((d, i) => hist(d, cats[i], `2026-10-0${i + 1}`, { subcategory_id: subs[i] }));
  const padarias = ['PADARIA X SAO PAULO', 'PADARIA X SAO PAULO', 'PADARIA X OSASCO'];

  it('3 lançamentos com o mesmo trecho e a mesma categoria', () => {
    const s = make({ history: three(padarias, ['A', 'A', 'A']) });
    expect(s(row('PADARIA X BARUERI'))).toEqual({ category_id: 'A', subcategory_id: null, origem: 'historico' });
  });
  it('iFood do mesmo restaurante em lugares diferentes', () => {
    const s = make({ history: three(['IFD*BURGER KING SAO PAULO', 'IFD*BURGER KING OSASCO', 'IFD*BURGER KING'], ['B', 'B', 'B']) });
    expect(s(row('IFD*BURGER KING BARUERI'))?.category_id).toBe('B');
  });
  it('mantém a subcategoria quando todas são iguais', () => {
    const s = make({ history: three(padarias, ['A', 'A', 'A'], ['S', 'S', 'S']), subs: ['S'] });
    expect(s(row('PADARIA X BARUERI'))?.subcategory_id).toBe('S');
  });
  it('menos de 3 não aprende', () => {
    const s = make({ history: three(padarias, ['A', 'A', 'A']).slice(1) });
    expect(s(row('PADARIA X BARUERI'))).toBeNull();
  });
  it('categoria ou subcategoria diferente não aprende', () => {
    expect(make({ history: three(padarias, ['A', 'A', 'B']) })(row('PADARIA X BARUERI'))).toBeNull();
    const subs = make({ history: three(padarias, ['A', 'A', 'A'], ['S', 'S', null]), subs: ['S'] });
    expect(subs(row('PADARIA X BARUERI'))).toBeNull();
  });
  it('lançamento em categoria arquivada não conta', () => {
    const s = make({ history: [...three(padarias, ['A', 'A', 'A']), hist('PADARIA X SANTOS', 'X', '2026-10-09')] });
    expect(s(row('PADARIA X BARUERI'))?.category_id).toBe('A');
  });
  it('respeita o tipo', () => {
    const s = make({ history: three(padarias, ['A', 'A', 'A']).map((h) => ({ ...h, kind: 'receita' as const })) });
    expect(s(row('PADARIA X BARUERI'))).toBeNull();
  });
});
